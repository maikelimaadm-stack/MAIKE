/**
 * D-PROD-875 — campos criados no MAK Studio no lançamento de abastecimento, pelas rotas reais e contra PostgreSQL: lançar,
 * listar, abrir, corrigir só eles ou junto com o resto, a versão anterior, o posto externo e a atividade concluída, o
 * reenvio, o campo restrito, o aplicativo antigo, a lixeira, o relatório e o isolamento. Estoque, custo, medidor e lotes
 * ficam iguais com ou sem os campos.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { LANCAMENTOS } from '../src/plataforma/porta/acessoStudio.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { acoesAbastecimento, corpoAbastecimento, erro, montarAbastecimento, opId, prisma } from './patrimonioP1AbastecimentoCenario.mjs';
import { CHAVE, cenarioDoStudio, certo } from './makStudioApoio.mjs';

/** @type {any} */ let app; /** @type {any} */ let A; /** @type {any} */ let x; /** @type {any} */ let studio;

const DOCUMENTO = {
  formato: 1, tipo: 'extensao', alvo: 'abastecimento', nome: 'Campos do abastecimento', grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
  campos: [
    { id: 'c_bomba', tipo: 'texto_curto', rotulo: 'Número da bomba' },
    { id: 'c_nivel', tipo: 'decimal', rotulo: 'Nível do tanque da fazenda' },
    { id: 'c_combinado', tipo: 'monetario', rotulo: 'Valor combinado', grupo_acesso: 'g_valores' },
  ],
};
const TUDO = { c_bomba: 'bomba 7', c_nivel: '123456789', c_combinado: '987.65' };
const com = (extras, versao = 1) => ({ extras, extras_versao: versao });

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  process.env[CHAVE] = '*';
  A = acoesAbastecimento(app);
  studio = cenarioDoStudio(app);
});
beforeEach(async () => {
  await limparBanco();
  process.env[CHAVE] = '*';
  x = await montarAbastecimento(app);
  let d = await studio.criar(x.token, { documento: DOCUMENTO });
  d = certo(await studio.publicar(x.token, d)).definicao;
  certo(await studio.publicar(x.token, d, 'todos'));
});
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

/** O corpo sem tanque escolhido e sem encher, para lançar várias vezes. */
const corpo = (extra = {}) => {
  const c = /** @type {Record<string, any>} */ (corpoAbastecimento(x, { tanque_cheio: false, ...extra }));
  delete c.tanque_id;
  if (c.origem === 'EXTERNO') delete c.local_estoque_id;
  return c;
};
const lancar = (extra = {}, tok = x.token) => A.confirmarOk(tok, corpo(extra));
const patch = (a, mudancas, tok = x.token) => A.req('PATCH', `/patrimonio-abastecimentos/${a.id}`, tok, { empresa_id: x.e1.id, versao: a.versao, operation_id: opId(), ...mudancas });
const corrigir = (a, mudancas, tok) => A.ok(patch(a, mudancas, tok));
const gravado = async (id) => (await prisma().abastecimentoBem.findUnique({ where: { id }, select: { extras: true } })).extras;
const motivo = (r) => [r.statusCode, r.json().reason ?? r.json().details?.reason ?? r.json().code];
const historico = () => prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'AbastecimentoBem' }, orderBy: { createdAt: 'asc' } });
/** Tudo o que o abastecimento mexe, sem os campos criados nem a versão do registro. */
const retrato = async () => {
  const onde = { where: { cliente_id: x.c }, orderBy: { id: 'asc' } };
  const p = /** @type {any} */ (prisma());
  return JSON.stringify([
    await p.estoqueLoteNota.findMany(onde), await p.movimentacaoEstoque.findMany(onde), await p.abastecimentoBemConsumoLote.findMany(onde), await p.tanqueBemProduto.findMany(onde), await p.bemPatrimonial.findMany(onde),
    await p.operacaoFinanceira.count({ where: onde.where }), (await p.abastecimentoBem.findMany(onde)).map((a) => ({ ...a, versao: null, updatedAt: null })),
    await p.produto.findMany({ ...onde, select: { id: true, estoque_atual: true, preco_custo: true } }),
  ], (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
};

describe('D-PROD-875 — campos criados no abastecimento', () => {
  test('nasce com eles, aparece na lista e no detalhe, muda sozinho e o histórico guarda só o nome do campo', async () => {
    const a = await lancar(com(TUDO));
    assert.deepEqual([a.extras, a.extras_versao], [TUDO, 1]);
    assert.deepEqual((await A.ok(A.lista(x.token, x.e1.id))).items.map((i) => i.extras), [TUDO]);
    assert.deepEqual((await A.ok(A.detalhe(x.token, a.id, x.e1.id))).extras, TUDO);
    const antes = await retrato();
    const b = await corrigir(a, com({ c_bomba: 'bomba 8' }));
    assert.deepEqual([b.extras, b.versao], [{ ...TUDO, c_bomba: 'bomba 8' }, a.versao + 1]);
    assert.equal(await retrato(), antes, 'nada de estoque, custo, medidor ou lote mudou');
    const igual = await corrigir(b, com({ c_bomba: 'bomba 8' }));
    assert.equal(igual.versao, b.versao, 'sem mudança, nada é gravado');
    const h = await historico();
    assert.deepEqual(h.map((e) => [e.acao, e.dados_novos.campos_extras]), [['abastecimento_bem.confirmar', ['Número da bomba', 'Nível do tanque da fazenda', 'Valor combinado']], ['abastecimento_bem.corrigir', ['Número da bomba']]]);
    assert.doesNotMatch(JSON.stringify(h), /bomba 7|bomba 8|987\.65/, 'este histórico não guarda texto livre');
  });

  test('com os campos ou sem eles, o abastecimento é o mesmo: quantidade, lotes, custo, medidor e consumo', async () => {
    const semId = (a) => JSON.stringify(a, (k, v) => (/(^|_)id$|^numero$|^extras|_em$|_date$|^versao$/.test(k) ? undefined : v));
    const um = await lancar({ ...com(TUDO), quantidade: '60' });
    await A.ok(A.cancelar(x.token, um.id, { empresa_id: x.e1.id, versao: um.versao, operation_id: opId(), motivo: 'refazer' }));
    const dois = await lancar({ quantidade: '60' });
    assert.equal(semId(dois), semId(um));
    assert.deepEqual([dois.extras, await gravado(dois.id)], [{}, null]);
  });

  test('corrigir a quantidade junto: o valor novo fica no registro e o de antes na versão guardada', async () => {
    const a = await lancar(com(TUDO));
    const b = await corrigir(a, { quantidade: '60', ...com({ c_bomba: 'bomba 9' }) });
    assert.deepEqual([b.quantidade, b.extras], ['60.0000', { ...TUDO, c_bomba: 'bomba 9' }]);
    const guardadas = async () => (await prisma().abastecimentoBem.findMany({ where: { cliente_id: x.c, versao_de_id: a.id }, orderBy: { quantidade: 'desc' }, select: { extras: true } })).map((v) => v.extras);
    assert.deepEqual(await guardadas(), [TUDO]);
    // O aplicativo antigo corrige sem conhecer os campos: ficam no registro e vão também para a versão guardada.
    const c = await corrigir(b, { quantidade: '50' });
    assert.deepEqual([c.extras, await guardadas()], [b.extras, [TUDO, b.extras]]);
    const d = await corrigir(c, { observacao: 'visto', ...com({ c_nivel: '5' }) });
    assert.deepEqual([d.observacao, d.extras.c_nivel], ['visto', '5']);
    assert.equal((await A.ok(A.lista(x.token, x.e1.id))).total, 1);
  });

  test('no posto externo só os campos criados mudam; o cancelado, a versão velha e o de outra fazenda recusam', async () => {
    const e = await lancar({ origem: 'EXTERNO', custo_total: '100.00', ...com(TUDO) });
    assert.equal(erro(await patch(e, { quantidade: '10', ...com({ c_bomba: 'z' }) }))[1], 'ABASTECIMENTO_CORRECAO_BLOQUEADA');
    const f = await corrigir(e, com({ c_bomba: 'posto' }));
    assert.deepEqual([f.extras.c_bomba, f.custo_total], ['posto', e.custo_total]);
    assert.equal((await patch(e, com({ c_bomba: 'velha' }))).statusCode, 409);
    assert.equal((await patch(f, { empresa_id: x.e2.id, ...com({ c_bomba: 'outra' }) })).statusCode, 404);
    const k = await A.ok(A.cancelar(x.token, f.id, { empresa_id: x.e1.id, versao: f.versao, operation_id: opId(), motivo: 'engano' }));
    assert.deepEqual(k.extras, f.extras, 'o cancelado continua mostrando o que tinha');
    assert.equal(erro(await patch(k, com({ c_bomba: 'x' })))[1], 'ABASTECIMENTO_STATUS_INVALIDO');
    assert.equal((await gravado(e.id)).c_bomba, 'posto');
  });

  test('duas pessoas ao mesmo tempo: a segunda recebe o aviso de versão e nada se perde', async () => {
    const a = await lancar(com(TUDO));
    const r = await Promise.all([patch(a, com({ c_bomba: 'um' })), patch(a, com({ c_nivel: '2' }))]);
    assert.deepEqual(r.map((y) => y.statusCode).sort(), [200, 409]);
    assert.equal((await prisma().abastecimentoBem.findUnique({ where: { id: a.id } })).versao, a.versao + 1);
  });

  test('reenviar o mesmo pedido não repete; mudar só um campo criado com a mesma chave é outro pedido; o recibo não os guarda', async () => {
    const c = corpo(com(TUDO));
    const um = await A.confirmarOk(x.token, c);
    const r = await A.confirmar(x.token, c);
    assert.deepEqual([r.json().id, r.json().extras, await prisma().abastecimentoBem.count({ where: { cliente_id: x.c } })], [um.id, TUDO, 1]);
    assert.equal((await A.confirmar(x.token, { ...c, extras: { ...TUDO, c_bomba: 'outra' } })).statusCode, 409);
    const correcao = { empresa_id: x.e1.id, versao: um.versao, operation_id: opId(), ...com({ c_bomba: 'nova' }) };
    const [p1, p2] = [await A.ok(A.req('PATCH', `/patrimonio-abastecimentos/${um.id}`, x.token, correcao)), await A.ok(A.req('PATCH', `/patrimonio-abastecimentos/${um.id}`, x.token, correcao))];
    assert.deepEqual([p2.versao, p2.extras], [p1.versao, p1.extras]);
    const recibos = await prisma().operacaoIdempotente.findMany({ where: { cliente_id: x.c } });
    assert.doesNotMatch(JSON.stringify(recibos, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)), /bomba 7|987\.65|"nova"/);
  });

  test('sem o grupo, o campo restrito não aparece nem muda, em nenhuma resposta, e o valor dele não se perde', async () => {
    const semGrupo = await x.contaAbastecimento({ novo: true, cancelar: true });
    const c = corpo(com(TUDO));
    const a = await A.confirmarOk(x.token, c);
    const vistos = { c_bomba: TUDO.c_bomba, c_nivel: TUDO.c_nivel };
    assert.deepEqual((await A.ok(A.lista(semGrupo.token, x.e1.id))).items[0].extras, vistos);
    assert.deepEqual((await A.ok(A.detalhe(semGrupo.token, a.id, x.e1.id))).extras, vistos);
    const b = await corrigir(a, { quantidade: '60', ...com({ c_bomba: 'dele' }) }, semGrupo.token);
    assert.deepEqual([b.extras, (await gravado(a.id)).c_combinado], [{ ...vistos, c_bomba: 'dele' }, '987.65']);
    const negado = await patch(b, com({ c_combinado: '1' }), semGrupo.token);
    assert.deepEqual(motivo(negado), [400, 'extras_invalidos']);
    assert.doesNotMatch((await A.lista(semGrupo.token, x.e1.id)).body, /987\.65/);
    const soVe = await x.contaAbastecimento({});
    assert.equal((await patch(b, com({ c_bomba: 'x' }), soVe.token)).statusCode, 403);
  });

  test('quem só lança pelo mapa também preenche; as ações do lançamento são as das rotas', async () => {
    const doMapa = await x.conta({ modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-lancar-atividade', visualizar: true, novo: true, editar: true }] });
    const a = await lancar(com({ c_bomba: 'do mapa' }), doMapa.token);
    assert.equal(a.extras.c_bomba, 'do mapa');
    assert.equal((await corrigir(a, com({ c_bomba: 'corrigida' }), doMapa.token)).extras.c_bomba, 'corrigida');
    const meu = certo(await studio.chamar(doMapa.token, 'GET', `/studio/disponiveis?empresa_id=${x.e1.id}`));
    assert.match(JSON.stringify(meu), /Número da bomba/, 'recebe a definição dos campos');
    const guardas = readFileSync('backend/src/shared/auth/guardasRotas.js', 'utf8').split('patrimonioAbastecimentos: {')[1];
    const daRota = (nome) => [...(new RegExp(`\\n    ${nome}: porQualquer\\((.*)\\)`).exec(guardas)?.[1] ?? '').matchAll(/T\.(\w+), '(\w+)'/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(LANCAMENTOS.abastecimento, { visualizar: daRota('detalhar'), novo: daRota('criar'), editar: daRota('corrigir') });
  });

  test('desligado para a pessoa, noutra organização ou no aplicativo antigo, o abastecimento é o de sempre', async () => {
    const a = await lancar(com(TUDO));
    const y = await montarAbastecimento(app);
    assert.ok(!('extras' in await A.confirmarOk(y.token, corpoAbastecimento(y))));
    assert.equal((await A.req('PATCH', `/patrimonio-abastecimentos/${a.id}`, y.token, { empresa_id: y.e1.id, versao: a.versao, operation_id: opId(), ...com({ c_bomba: 'x' }) })).statusCode, 404);
    delete process.env[CHAVE];
    assert.ok((await A.ok(A.lista(x.token, x.e1.id))).items.every((i) => !('extras' in i)));
    assert.deepEqual(motivo(await patch(a, com({ c_bomba: 'x' }))), [400, 'extras_indisponiveis']);
    await corrigir(a, { observacao: 'aplicativo antigo' });
    assert.deepEqual(await gravado(a.id), TUDO);
    const recusas = [[{ extras: { c_bomba: 'x' } }, 'extras_sem_versao'], [com({ c_bomba: 'x' }, 9), 'versao_desconhecida'], [com({ c_nada: 'x' }), 'extras_invalidos']];
    process.env[CHAVE] = '*';
    const saldo = await retrato();
    for (const [extra, m] of recusas) assert.deepEqual(motivo(await A.confirmar(x.token, corpo({ data_operacional: '2027-06-12', medidor_leitura: '1600', quantidade: '10', ...extra }))), [400, m]);
    assert.equal(await retrato(), saldo, 'a recusa desfaz tudo');
  });

  test('excluído pela atividade e restaurado da lixeira, volta com os campos, também o restrito', async () => {
    const g = await A.ok(A.req('POST', '/grupos-atividade', x.token, { nome_grupo: 'Trato do pasto' }), 201);
    const tipo = await A.ok(A.req('POST', '/tipos-atividade', x.token, { nome: 'Adubação', grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true }), 201);
    const s = await A.ok(A.req('POST', '/processos-area/avulsos', x.token, { empresa_id: x.e1.id, area_id: x.area1.id, tipo_atividade_id: tipo.id, data: '2027-06-05', quantidade: 5 }), 201);
    const joao = await prisma().fornecedor.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, numero_cadastro: 'F-J', tipo_pessoa: 'Física', nome: 'João', tipos: ['funcionario'], funcionario_tipo: 'MENSALISTA' } });
    const ms = await A.ok(A.req('POST', '/processos-area/maquinas-servico', x.token, { servico_id: s.id, area_id: x.area1.id, tipo_atividade_id: tipo.id, bem_id: x.trator.id, operador_id: joao.id }), 201);
    const a = await lancar({ maquina_servico_id: ms.id, responsavel_id: joao.id, ...com(TUDO) });
    await A.ok(A.req('DELETE', `/processos-area/diario-maquina/${a.id}`, x.token));
    const item = await prisma().itemLixeira.findFirst({ where: { cliente_id: x.c, registro_id: a.id } });
    assert.doesNotMatch((await A.req('GET', '/lixeira', x.token)).body, /bomba 7|987\.65/);
    const volta = await A.ok(A.req('POST', `/lixeira/${item.id}/restaurar`, x.token));
    assert.deepEqual(await gravado(volta.item.restaurado_como_id), TUDO);

    // Com a atividade concluída, o resto não se corrige mais; os campos criados sim.
    await A.ok(A.req('POST', '/processos-area/servicos-concluidos', x.token, { servico_id: s.id, area_id: x.area1.id, tipo_atividade_id: tipo.id, data: '2027-06-12' }), 201);
    const b = await A.ok(A.detalhe(x.token, volta.item.restaurado_como_id, x.e1.id));
    const recusa = await patch(b, { quantidade: '10' });
    assert.ok(recusa.statusCode >= 400 && recusa.statusCode < 500, recusa.body);
    assert.equal((await corrigir(b, com({ c_bomba: 'depois' }))).extras.c_bomba, 'depois');
  });

  test('viram coluna no relatório de Abastecimentos, só para quem vê', async () => {
    await lancar(com(TUDO));
    const gerar = (tok) => studio.chamar(tok, 'POST', '/plataforma/relatorios/gerar', { empresa_id: x.e1.id, documento: { ...relatorioVazio('x'), fonte: 'patrimonio.abastecimentos', periodo: { tipo: 'intervalo', de: '2027-06-01', ate: '2027-06-30' }, colunas: ['quantidade', 'x_c_bomba', 'x_c_combinado'].map((campo, i) => ({ id: `c${i}`, campo })) } });
    const linhas = certo(await gerar(x.token)).linhas.map((l) => Object.values(l.valores));
    assert.equal(linhas.length, 1);
    assert.ok(linhas[0].includes('bomba 7') && JSON.stringify(linhas).includes('987.65'), JSON.stringify(linhas));
    const semGrupo = await x.contaAbastecimento({});
    assert.doesNotMatch(JSON.stringify((await gerar(semGrupo.token)).corpo), /987\.65/);
  });

  test('cada tabela pergunta pela própria coluna: a falta de uma não desliga os campos das outras', async () => {
    const consultas = [];
    const db = { $queryRaw: async (partes) => { consultas.push(partes.join('?')); return consultas.length === 1 ? [{ nome: 'Produto' }] : [{ cru: '{}' }]; } };
    const { extrasCrus } = await import('../src/plataforma/porta/camposExtras.js?isolado');
    assert.equal(await extrasCrus(db, 'abastecimento', { clienteId: 'c', id: 'i' }), null, 'sem a coluna, nada é lido');
    assert.equal(consultas.length, 1);
    assert.equal(await extrasCrus(db, 'produto', { clienteId: 'c', id: 'i' }), '{}');
  });
});
