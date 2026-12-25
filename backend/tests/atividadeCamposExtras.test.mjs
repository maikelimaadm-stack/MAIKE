/**
 * D-PROD-877 — campos criados no MAK Studio no lançamento da atividade, pelas rotas reais e contra PostgreSQL: a avulsa, a
 * de vários pastos e a do planejamento; lançar, listar, corrigir só eles ou junto com o resto, a etapa terminada, o
 * reenvio, o campo restrito, a tela de quem usa, o aplicativo antigo, a lixeira, o relatório e a conversa. Estoque, custo
 * e medidor ficam iguais com ou sem os campos.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { criarCamposDosCadastros } from '../src/modules/assistente/construtor/camposDosCadastros.js';
import { LANCAMENTOS } from '../src/plataforma/porta/acessoStudio.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { acoesAbastecimento, montarAbastecimento, opId, prisma } from './patrimonioP1AbastecimentoCenario.mjs';
import { CHAVE, cenarioDoStudio, certo } from './makStudioApoio.mjs';

/** @type {any} */ let app; /** @type {any} */ let A; /** @type {any} */ let x; /** @type {any} */ let studio; /** @type {any} */ let tipo;

const DOCUMENTO = {
  formato: 1, tipo: 'extensao', alvo: 'atividade', nome: 'Campos da atividade', grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
  campos: [
    { id: 'c_tempo', tipo: 'texto_curto', rotulo: 'Condição do tempo' },
    { id: 'c_vento', tipo: 'decimal', rotulo: 'Vento' },
    { id: 'c_empreita', tipo: 'monetario', rotulo: 'Valor da empreita', grupo_acesso: 'g_valores' },
  ],
};
const TUDO = { c_tempo: 'nublado cedo', c_vento: '123456789', c_empreita: '987.65' };
const VISTOS = { c_tempo: TUDO.c_tempo, c_vento: TUDO.c_vento };
const com = (extras, versao = 1) => ({ extras, extras_versao: versao });
const AVULSOS = '/processos-area/avulsos';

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
  const g = await A.ok(A.req('POST', '/grupos-atividade', x.token, { nome_grupo: 'Trato do pasto' }), 201);
  tipo = await A.ok(A.req('POST', '/tipos-atividade', x.token, { nome: 'Adubação', grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true, pede_maquina: true }), 201);
  await prisma().areaPastagem.updateMany({ where: { cliente_id: x.c }, data: { tamanho_hectares: 30 } });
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

/** Com produto e máquina, para o estoque, o custo e o medidor entrarem na conta. */
const linhas = () => ({
  produtos: [{ produto_id: x.diesel.id, local_estoque_id: x.local.id, unidade: 'L', quantidade: '20' }],
  maquinas: [{ bem_id: x.trator.id, leitura_final: '1545', confirmar_salto: true }],
});
const corpo = (extra = {}) => ({ empresa_id: x.e1.id, area_id: x.area1.id, tipo_atividade_id: tipo.id, data: '2027-06-10', quantidade: 5, operation_id: opId(), ...linhas(), ...extra });
const lancar = (extra = {}, tok = x.token) => A.ok(A.req('POST', AVULSOS, tok, corpo(extra)), 201);
const patch = (id, mudancas, tok = x.token) => A.req('PATCH', `${AVULSOS}/${id}`, tok, mudancas);
const listar = (tok = x.token) => A.ok(A.req('GET', `${AVULSOS}?empresa_id=${x.e1.id}`, tok));
const gravado = async (id) => (await prisma().apontamentoAtividade.findUnique({ where: { id }, select: { extras: true } })).extras;
const motivo = (r) => [r.statusCode, r.json().reason ?? r.json().details?.reason ?? r.json().code];
const historico = () => prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'ApontamentoAtividade' }, orderBy: { createdAt: 'asc' } });
const planejar = async () => {
  const m = await A.ok(A.req('POST', '/modelos-processo', x.token, { nome: 'Reforma', vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: tipo.id, dias_apos_anterior: 0 }] }), 201);
  return (await A.ok(A.req('POST', '/processos-area', x.token, { modelo_processo_id: m.id, area_ids: [x.area1.id], data_inicio: '2027-06-01' }), 201))[0];
};
const naEtapa = (p, extra = {}, tok = x.token) => {
  const c = /** @type {any} */ (corpo(extra));
  for (const k of ['empresa_id', 'area_id', 'tipo_atividade_id']) delete c[k];
  return A.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/apontamentos`, tok, c);
};
const camposDe = (processo) => processo.etapas.flatMap((e) => e.apontamentos.map((a) => a.extras));
/** Tudo o que a atividade mexe, sem os campos criados. */
const retrato = async () => {
  const onde = { where: { cliente_id: x.c }, orderBy: { id: 'asc' } };
  const p = /** @type {any} */ (prisma());
  return JSON.stringify([
    await p.estoqueLoteNota.findMany(onde), await p.movimentacaoEstoque.findMany(onde), await p.apontamentoAtividadeProduto.findMany(onde), await p.apontamentoAtividadeMaquina.findMany(onde),
    await p.apontamentoAtividadeMaoObra.findMany(onde), await p.bemPatrimonial.findMany(onde), await p.operacaoFinanceira.count({ where: onde.where }),
    (await p.apontamentoAtividade.findMany(onde)).map((a) => ({ ...a, updatedAt: null })), await p.processoArea.findMany({ ...onde, select: { id: true, situacao: true } }),
    await p.produto.findMany({ ...onde, select: { id: true, estoque_atual: true, preco_custo: true } }),
  ], (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
};

describe('D-PROD-877 — campos criados na atividade', () => {
  test('a avulsa nasce com eles, aparece na lista, muda sozinha e o histórico guarda o antes e o depois, menos do restrito', async () => {
    const a = await lancar(com(TUDO));
    assert.deepEqual([a.extras, a.extras_versao], [TUDO, 1]);
    assert.deepEqual((await listar()).map((i) => i.extras), [TUDO]);
    // O pasto encolheu depois: a quantidade não caberia mais, mas os campos criados não dependem dela.
    await prisma().areaPastagem.updateMany({ where: { cliente_id: x.c }, data: { tamanho_hectares: 1 } });
    const antes = await retrato();
    const b = await A.ok(patch(a.id, com({ c_tempo: 'sol' })));
    assert.deepEqual([b.extras, b.quantidade, b.custo], [{ ...TUDO, c_tempo: 'sol' }, a.quantidade, a.custo]);
    assert.equal(await retrato(), antes, 'nada de estoque, custo ou medidor mudou');
    const quantos = (await historico()).length;
    await A.ok(patch(a.id, com({ c_tempo: 'sol' })));
    const h = await historico();
    assert.equal(h.length, quantos, 'sem mudança, nada é gravado');
    assert.deepEqual([h[1].acao, h[1].dados_anteriores.campos_extras, h[1].dados_novos.campos_extras], ['update', { 'Condição do tempo': 'nublado cedo' }, { 'Condição do tempo': 'sol' }]);
    assert.doesNotMatch(JSON.stringify(h), /987\.65/, 'do restrito, só que mudou');
  });

  test('com os campos ou sem eles, a atividade é a mesma: estoque, custo e medidor', async () => {
    const semId = (a) => JSON.stringify(a, (k, v) => (/(^|_)id$|^extras|_em$|_date$|^createdAt$|^movimento_numero$/.test(k) ? undefined : v));
    const um = await lancar(com(TUDO));
    assert.equal((await A.req('DELETE', `${AVULSOS}/${um.id}`, x.token)).statusCode, 204);
    const dois = await lancar();
    assert.equal(semId(dois), semId(um));
    assert.deepEqual([dois.extras, await gravado(dois.id)], [{}, null]);
  });

  test('em vários pastos o valor se repete igual em cada um, também o número', async () => {
    const igual = await prisma().areaPastagem.findUnique({ where: { id: x.area1.id } });
    const outro = await prisma().areaPastagem.create({ data: { ...igual, id: undefined, numero_area: 'PT-OUTRO', nome: 'PASTO OUTRO', coordenadas: undefined } });
    const r = await A.ok(A.req('POST', `${AVULSOS}/lote`, x.token, { empresa_id: x.e1.id, area_ids: [x.area1.id, outro.id], tipo_atividade_id: tipo.id, data: '2027-06-10', quantidade: 10, operation_id: opId(), produtos: linhas().produtos, ...com(TUDO) }), 201);
    assert.deepEqual(r.apontamentos.map((a) => a.extras), [TUDO, TUDO]);
    assert.deepEqual(r.apontamentos.map((a) => a.quantidade), [5, 5], 'só a quantidade se reparte');
    assert.equal((await listar()).length, 2);
  });

  test('no planejamento: nas respostas, na lista e nas páginas; corrige junto com o resto e, terminado, só eles', async () => {
    const p = await planejar();
    const r = await naEtapa(p, { concluiu_etapa: false, ...com(TUDO) });
    assert.equal(r.statusCode, 201, r.body);
    assert.deepEqual(camposDe(r.json()), [TUDO]);
    const id = r.json().etapas[0].apontamentos[0].id;
    const mudar = (m, tok = x.token) => A.req('PATCH', `/processos-area/${p.id}/apontamentos/${id}`, tok, m);
    const junto = await A.ok(mudar({ quantidade: 6, concluiu_etapa: true, ...com({ c_vento: '7' }) }));
    assert.deepEqual([junto.situacao, junto.etapas[0].apontamentos[0].quantidade, camposDe(junto)], ['CONCLUIDO', 6, [{ ...TUDO, c_vento: '7' }]]);
    const antes = await retrato();
    assert.equal((await mudar({ quantidade: 1 })).statusCode, 422, 'terminado, o resto não se corrige');
    const so = await A.ok(mudar(com({ c_tempo: 'chuva' })));
    assert.deepEqual([so.situacao, camposDe(so)], ['CONCLUIDO', [{ c_tempo: 'chuva', c_vento: '7', c_empreita: '987.65' }]]);
    assert.equal(await retrato(), antes);
    assert.deepEqual(camposDe((await A.ok(A.req('GET', `/processos-area?empresa_id=${x.e1.id}`, x.token)))[0]), camposDe(so));
    assert.deepEqual(camposDe((await A.ok(A.req('GET', `/processos-area/pagina?empresa_id=${x.e1.id}&situacao=TODAS`, x.token))).items[0]), camposDe(so));
    const quantos = (await historico()).length;
    await A.ok(mudar(com({ c_tempo: 'chuva' })));
    assert.equal((await historico()).length, quantos, 'sem mudança, nada no histórico');
    // Desfazer a etapa e cancelar: aí nem eles mudam.
    await A.ok(A.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/reabrir`, x.token));
    await A.ok(A.req('POST', `/processos-area/${p.id}/cancelar`, x.token, { motivo: 'engano' }));
    assert.equal((await mudar(com({ c_tempo: 'x' }))).statusCode, 422);
  });

  test('reenviar o mesmo pedido não repete; mudar só um campo criado com a mesma chave é outro pedido; o recibo não os guarda', async () => {
    const c = corpo(com(TUDO));
    const um = await A.ok(A.req('POST', AVULSOS, x.token, c), 201);
    const r = await A.ok(A.req('POST', AVULSOS, x.token, c), 201);
    assert.deepEqual([r.id, r.extras, (await listar()).length], [um.id, TUDO, 1]);
    assert.equal((await A.req('POST', AVULSOS, x.token, { ...c, extras: { ...TUDO, c_tempo: 'outro' } })).statusCode, 409);
    const p = await planejar();
    const e = await naEtapa(p, { maquinas: [], ...com(TUDO) });
    assert.equal(e.statusCode, 201, e.body);
    const recibos = await prisma().operacaoIdempotente.findMany({ where: { cliente_id: x.c } });
    assert.ok(recibos.length >= 2);
    assert.doesNotMatch(JSON.stringify(recibos, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)), /nublado cedo|987\.65/);
  });

  test('sem o grupo, o campo restrito não aparece nem muda, em nenhuma resposta, e o valor dele não se perde', async () => {
    const dela = await x.conta({ modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-lancar-atividade', visualizar: true, novo: true, editar: true }] });
    const a = await lancar(com(TUDO));
    const p = await planejar();
    assert.equal((await naEtapa(p, { maquinas: [], ...com(TUDO) })).statusCode, 201);
    assert.deepEqual((await listar(dela.token)).map((i) => i.extras), [VISTOS]);
    const lista = await A.req('GET', `/processos-area?empresa_id=${x.e1.id}`, dela.token);
    assert.deepEqual(camposDe(lista.json()[0]), [VISTOS]);
    assert.doesNotMatch(lista.body, /987\.65/);
    const b = await A.ok(patch(a.id, { observacao: 'visto', ...com({ c_tempo: 'dela' }) }, dela.token));
    assert.deepEqual([b.observacao, b.extras, (await gravado(a.id)).c_empreita], ['VISTO', { ...VISTOS, c_tempo: 'dela' }, '987.65']);
    assert.deepEqual(motivo(await patch(a.id, com({ c_empreita: '1' }), dela.token)), [400, 'extras_invalidos']);
    const soVe = await x.conta({ modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-lancar-atividade', visualizar: true }] });
    assert.equal((await patch(a.id, com({ c_tempo: 'x' }), soVe.token)).statusCode, 403);
  });

  test('quem só usa os Planejamentos também preenche; as ações do lançamento são as das rotas', async () => {
    const dele = await x.conta({ modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-processos', visualizar: true, novo: true, editar: true }] });
    const p = await planejar();
    const r = await naEtapa(p, { maquinas: [], ...com({ c_tempo: 'dele' }) }, dele.token);
    assert.equal(r.statusCode, 201, r.body);
    assert.deepEqual(camposDe(r.json()), [{ c_tempo: 'dele' }]);
    const guardas = readFileSync('backend/src/shared/auth/guardasRotas.js', 'utf8');
    assert.match(guardas, /processoArea: cadastro\(T\.PROCESSOS_AREA\)/);
    const daRota = (nome) => /\bT\.(\w+), '(\w+)'/.exec(new RegExp(`lancarAtividade: .*?\\b${nome}: porTela\\(([^)]*)\\)`).exec(guardas)?.[1] ?? '')?.slice(1);
    assert.deepEqual(LANCAMENTOS.atividade, {
      visualizar: [daRota('ver'), ['PROCESSOS_AREA', 'visualizar']],
      novo: [daRota('criar'), ['PROCESSOS_AREA', 'novo'], ['PROCESSOS_AREA', 'salvar']],
      editar: [daRota('editar'), ['PROCESSOS_AREA', 'editar'], ['PROCESSOS_AREA', 'salvar']],
    });
  });

  test('desligado para a pessoa, noutra organização ou no aplicativo antigo, a atividade é a de sempre', async () => {
    const a = await lancar(com(TUDO));
    const y = await montarAbastecimento(app);
    assert.equal((await patch(a.id, com({ c_tempo: 'x' }), y.token)).statusCode, 404);
    delete process.env[CHAVE];
    assert.ok((await listar()).every((i) => !('extras' in i)));
    assert.deepEqual(motivo(await patch(a.id, com({ c_tempo: 'x' }))), [400, 'extras_indisponiveis']);
    await A.ok(patch(a.id, { observacao: 'aplicativo antigo' }));
    assert.deepEqual(await gravado(a.id), TUDO);
    process.env[CHAVE] = '*';
    const saldo = await retrato();
    for (const [extra, m] of [[{ extras: { c_tempo: 'x' } }, 'extras_sem_versao'], [com({ c_tempo: 'x' }, 9), 'versao_desconhecida'], [com({ c_nada: 'x' }), 'extras_invalidos']]) {
      assert.deepEqual(motivo(await A.req('POST', AVULSOS, x.token, corpo({ maquinas: [], ...extra }))), [400, m]);
    }
    assert.equal(await retrato(), saldo, 'a recusa desfaz tudo');
  });

  test('excluída e restaurada, volta com os campos, também o restrito: a avulsa, a da etapa e a que saiu de vez do banco', async () => {
    const voltar = async (registro) => {
      const item = await prisma().itemLixeira.findFirst({ where: { cliente_id: x.c, registro_id: registro } });
      assert.doesNotMatch((await A.req('GET', '/lixeira', x.token)).body, /nublado cedo|987\.65/);
      return (await A.ok(A.req('POST', `/lixeira/${item.id}/restaurar`, x.token))).item.restaurado_como_id;
    };
    const a = await lancar(com(TUDO));
    assert.equal((await A.req('DELETE', `${AVULSOS}/${a.id}`, x.token)).statusCode, 204);
    assert.deepEqual(await gravado(await voltar(a.id)), TUDO);
    const p = await planejar();
    for (const semLinhas of [{ maquinas: [] }, { maquinas: [], produtos: [] }]) {
      const r = await naEtapa(p, { ...semLinhas, ...com(TUDO) });
      const id = r.json().etapas[0].apontamentos[0].id;
      await A.ok(A.req('DELETE', `/processos-area/${p.id}/apontamentos/${id}`, x.token));
      const novo = await voltar(id);
      assert.deepEqual(await gravado(novo), TUDO);
      await A.ok(A.req('DELETE', `/processos-area/${p.id}/apontamentos/${novo}`, x.token));
    }
  });

  test('viram coluna no relatório de Atividades no pasto, só para quem vê; e a conversa os lê pelo nome', async () => {
    await lancar(com(TUDO));
    const gerar = (tok) => studio.chamar(tok, 'POST', '/plataforma/relatorios/gerar', { empresa_id: x.e1.id, documento: { ...relatorioVazio('x'), fonte: 'atividades.lancamentos', periodo: { tipo: 'intervalo', de: '2027-06-01', ate: '2027-06-30' }, colunas: ['atividade', 'x_c_tempo', 'x_c_empreita'].map((campo, i) => ({ id: `c${i}`, campo })) } });
    const doRelatorio = JSON.stringify(certo(await gerar(x.token)).linhas);
    assert.ok(doRelatorio.includes('nublado cedo') && doRelatorio.includes('987.65'), doRelatorio);
    const dela = await x.conta({ modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-lancar-atividade', visualizar: true }] });
    assert.doesNotMatch(JSON.stringify((await gerar(dela.token)).corpo), /987\.65/);

    const chamarRota = async (_m, url, query) => app.inject({ method: 'GET', url: `${url}?${new URLSearchParams(query)}`, headers: { authorization: `Bearer ${x.token}` } });
    const conversa = criarCamposDosCadastros({ auth: { clienteId: x.c, usuarioId: 'u' } }, x.e1.id, /** @type {any} */ (chamarRota));
    const [lida] = await conversa.traduzir('atividades.consultar', await listar());
    assert.deepEqual([lida.campos_criados['Condição do tempo'], 'extras' in lida], ['nublado cedo', false]);
    const { extras } = await conversa.separar('cadastros.atividade.confirmar', { data: '2027-06-10', campos_criados: { 'Condição do tempo': 'sereno' } });
    assert.deepEqual(extras, com({ c_tempo: 'sereno' }));
  });
});
