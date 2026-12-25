/**
 * D-PROD-878 — campos criados no MAK Studio na entrada de animais (tela Lotes), pelas rotas reais e contra PostgreSQL: lançar,
 * listar, sincronizar, corrigir só eles ou junto com a entrada, depois da movimentação, o reenvio, o campo restrito, o
 * aplicativo antigo, a lixeira, o relatório e a conversa. O rebanho fica igual com ou sem os campos.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { criarCamposDosCadastros } from '../src/modules/assistente/construtor/camposDosCadastros.js';
import { LANCAMENTOS } from '../src/plataforma/porta/acessoStudio.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma } from './makStudioApoio.mjs';

/** @type {any} */ let app; /** @type {any} */ let studio; /** @type {any} */ let c;

const DOCUMENTO = {
  formato: 1, tipo: 'extensao', alvo: 'entrada_animais', nome: 'Campos da entrada', grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
  campos: [
    { id: 'c_placa', tipo: 'texto_curto', rotulo: 'Placa do caminhão' },
    { id: 'c_viagem', tipo: 'decimal', rotulo: 'Horas de viagem' },
    { id: 'c_acerto', tipo: 'monetario', rotulo: 'Acerto por fora', grupo_acesso: 'g_valores' },
  ],
};
const TUDO = { c_placa: 'QBC1D23', c_viagem: '7.5', c_acerto: '987.65' };
const VISTOS = { c_placa: TUDO.c_placa, c_viagem: TUDO.c_viagem };
const com = (extras, versao = 1) => ({ extras, extras_versao: versao });

before(async () => {
  app = await criarApp();
  await app.ready();
  studio = cenarioDoStudio(app);
});
beforeEach(async () => {
  await limparBanco();
  process.env[CHAVE] = '*';
  c = await studio.montar();
  const dona = { cliente_id: c.c, empresa_id: c.empresa.id };
  c.setor = await prisma().setor.create({ data: { ...dona, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n, nome) => prisma().areaPastagem.create({ data: { ...dona, setor_id: c.setor.id, setor_nome: 'Setor 1', numero_area: n, nome, tamanho_hectares: 10 } });
  [c.A, c.B] = [await area('1', 'PASTO A'), await area('2', 'PASTO B')];
  let d = await studio.criar(c.admin, { documento: DOCUMENTO });
  d = certo(await studio.publicar(c.admin, d)).definicao;
  certo(await studio.publicar(c.admin, d, 'todos'));
});
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

const req = (method, url, payload, token = c.admin) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
const ok = async (r, status = 200) => { const x = await r; assert.equal(x.statusCode, status, x.body); return x.json(); };
const corpo = (extra = {}) => ({
  empresa_id: c.empresa.id, setor_id: c.setor.id, area_destino_id: c.A.id, data_entrada: '2027-06-01', tipo: 'Compra', valor_frete: 100,
  linhas: [{ categoria: 'Boi 25 a 36 meses', sexo: 'Macho', cabecas: 40, peso_medio_kg: 400 }], ...extra,
});
const lancar = (extra = {}, token = c.admin) => ok(req('POST', '/lotes', corpo(extra), token), 201);
const patch = (id, mudancas, token = c.admin) => req('PATCH', `/lotes/${id}`, mudancas, token);
const corrigir = (l, mais, chave = op()) => req('POST', `/lotes/${l.id}/correcao-entrada`, { operation_id: chave, motivo: 'digitei errado', estado_esperado: { updated_date: l.updated_date }, campos: { quantidade: 41 }, ...mais });
const gravado = async (id) => (await prisma().entradaAnimais.findUnique({ where: { id }, select: { extras: true } })).extras;
const motivo = (r) => [r.statusCode, r.json().reason ?? r.json().details?.reason ?? r.json().code];
const historico = () => prisma().auditLog.findMany({ where: { cliente_id: c.c, entidade: 'Lote' }, orderBy: { createdAt: 'asc' } });
const transferir = async () => {
  const g = await prisma().posicaoRebanho.findFirst({ where: { cliente_id: c.c, area_id: c.A.id } });
  return ok(req('POST', '/rebanho/comandos/transferencia', { operation_id: op(), empresa_id: c.empresa.id, area_destino_id: c.B.id, data_movimentacao: '2027-06-05', itens: [{ posicao_id: g.id, quantidade: 10 }] }), 201);
};
/** Tudo do rebanho, como o banco escreve, menos a entrada. */
const TABELAS = ['MovimentacaoMapa', 'EventoRebanho', 'PartidaRebanho', 'PesoRebanho', 'PosicaoRebanho', 'CADANIMAISLINHA', 'OperacaoFinanceira'];
const rebanho = async () => {
  const foto = {};
  for (const t of TABELAS) foto[t] = (await prisma().$queryRawUnsafe(`SELECT to_jsonb(x)::text AS r FROM "${t}" x WHERE x."cliente_id" = $1 ORDER BY x."id"`, c.c)).map((l) => l.r);
  return foto;
};
const verLotes = (acoes, extra = {}) => c.pessoa([{ modulo_id: 'manejo', tela_id: 'pec-lotes', ...Object.fromEntries(acoes.map((a) => [a, true])), ...extra }]);

describe('D-PROD-878 — campos criados na entrada de animais', () => {
  test('nasce com eles, aparece na lista, na ficha e na sincronização; muda sozinha e o histórico não guarda o restrito', async () => {
    const l = await lancar(com(TUDO));
    assert.deepEqual([l.extras, l.extras_versao], [TUDO, 1]);
    assert.deepEqual((await ok(req('GET', '/lotes'))).map((i) => i.extras), [TUDO]);
    assert.deepEqual((await ok(req('GET', `/lotes/${l.id}`))).extras, TUDO);
    assert.deepEqual((await ok(req('GET', '/lotes/mudancas'))).itens.map((i) => i.extras), [TUDO]);
    const antes = await rebanho();
    const m = await ok(patch(l.id, { ...com({ c_placa: 'NOVA123' }), versao_esperada: l.updated_date }));
    assert.deepEqual([m.extras, m.quantidade_entrada, m.valor_frete], [{ ...TUDO, c_placa: 'NOVA123' }, 40, l.valor_frete]);
    assert.notEqual(m.updated_date, l.updated_date, 'o outro aparelho recebe a mudança');
    assert.deepEqual(await rebanho(), antes);
    const h = await historico();
    assert.deepEqual([h.at(-1).acao, h.at(-1).dados_anteriores.campos_extras, h.at(-1).dados_novos.campos_extras], ['update', { 'Placa do caminhão': 'QBC1D23' }, { 'Placa do caminhão': 'NOVA123' }]);
    assert.doesNotMatch(JSON.stringify(h), /987\.65/, 'do restrito, só que mudou');
    // A resposta se perdeu e o aparelho manda de novo, com a versão de antes: nada a gravar, nenhum conflito.
    const de_novo = await ok(patch(l.id, { ...com({ c_placa: 'NOVA123' }), versao_esperada: l.updated_date }));
    assert.deepEqual([de_novo.updated_date, (await historico()).length], [m.updated_date, h.length]);
    // Outra pessoa, com a versão velha e outro valor: conflito, e o que estava fica.
    assert.equal((await patch(l.id, { ...com({ c_placa: 'OUTRA' }), versao_esperada: l.updated_date })).statusCode, 409);
    assert.equal((await gravado(l.id)).c_placa, 'NOVA123');
  });

  test('com os campos ou sem eles, o rebanho é o mesmo', async () => {
    const semId = (foto) => JSON.stringify(foto).replace(/\b(c[a-z0-9]{24}|[0-9a-f-]{36}|emp-[0-9a-f]{8})\b/g, 'id').replace(/\d{4}-\d\d-\d\dT[\d:.]+/g, 'hora');
    await lancar(com(TUDO));
    const um = semId(await rebanho());
    await limparBanco();
    c = await studio.montar();
    const dona = { cliente_id: c.c, empresa_id: c.empresa.id };
    c.setor = await prisma().setor.create({ data: { ...dona, numero_setor: '1', nome: 'Setor 1' } });
    c.A = await prisma().areaPastagem.create({ data: { ...dona, setor_id: c.setor.id, setor_nome: 'Setor 1', numero_area: '1', nome: 'PASTO A', tamanho_hectares: 10 } });
    const sem = await lancar();
    assert.equal(semId(await rebanho()), um);
    assert.deepEqual(['extras' in sem, await gravado(sem.id)], [false, null]);
  });

  test('na correção da entrada vão junto, o recibo não os guarda e o reenvio devolve o mesmo', async () => {
    const l = await lancar(com(TUDO));
    const chave = op();
    const r = await ok(corrigir(l, com({ c_viagem: '9' }), chave));
    assert.deepEqual([r.lote.quantidade_entrada, r.lote.extras, r.lote.extras_versao], [41, { ...TUDO, c_viagem: '9' }, 1]);
    const outra = await ok(corrigir(l, com({ c_viagem: '9' }), chave));
    assert.deepEqual([outra.replay, outra.lote.extras], [true, r.lote.extras]);
    assert.equal((await corrigir(l, com({ c_viagem: '10' }), chave)).statusCode, 409, 'mesma chave, outro pedido');
    const recibos = await prisma().operacaoIdempotente.findMany({ where: { cliente_id: c.c } });
    assert.ok(recibos.length);
    assert.doesNotMatch(JSON.stringify(recibos, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)), /QBC1D23|987\.65/);
    assert.deepEqual((await historico()).at(-1).dados_novos.campos_extras, { 'Horas de viagem': '9' });
    // Sem os campos no pedido (aplicativo antigo), a correção não mexe neles.
    await ok(corrigir(r.lote, { campos: { quantidade: 42 } }));
    assert.deepEqual(await gravado(l.id), { ...TUDO, c_viagem: '9' });
  });

  test('depois de movimentar o gado, só eles ainda mudam; e isso não impede excluir nem corrigir depois', async () => {
    const l = await lancar(com(TUDO));
    await ok(patch(l.id, com({ c_placa: 'ANTES' })));
    assert.equal((await ok(req('GET', `/lotes/${l.id}/elegibilidade-correcao-entrada`))).elegivel, true);
    assert.equal((await ok(req('GET', `/lotes/${l.id}/elegibilidade-exclusao`))).motivo, null);
    await transferir();
    const antes = await rebanho();
    const d = await ok(patch(l.id, com({ c_placa: 'DEPOIS' })));
    assert.deepEqual(d.extras, { ...TUDO, c_placa: 'DEPOIS' });
    assert.equal((await corrigir(d, com({ c_placa: 'x' }))).statusCode, 409, 'as cabeças não se corrigem mais, e a recusa não grava os campos');
    assert.equal((await gravado(l.id)).c_placa, 'DEPOIS');
    assert.deepEqual(await rebanho(), antes);
  });

  test('sem o grupo, o campo restrito não aparece nem muda, e o valor não se perde; sem ver a tela, nada aparece', async () => {
    const dela = await verLotes(['visualizar', 'novo', 'editar']);
    const l = await lancar(com(TUDO));
    for (const url of ['/lotes', '/lotes/mudancas', `/lotes/${l.id}`]) {
      const r = await req('GET', url, undefined, dela.token);
      assert.match(r.body, /QBC1D23/);
      assert.doesNotMatch(r.body, /987\.65/);
    }
    const m = await ok(patch(l.id, com({ c_placa: 'DELA' }), dela.token));
    assert.deepEqual([m.extras, (await gravado(l.id)).c_acerto], [{ ...VISTOS, c_placa: 'DELA' }, '987.65']);
    assert.deepEqual(motivo(await patch(l.id, com({ c_acerto: '1' }), dela.token)), [400, 'extras_invalidos']);
    const soVe = await verLotes(['visualizar']);
    assert.equal((await patch(l.id, com({ c_placa: 'x' }), soVe.token)).statusCode, 403);
    const outraTela = await c.pessoa([{ modulo_id: 'manejo', tela_id: 'pec-lancar-atividade', visualizar: true }]);
    assert.doesNotMatch((await req('GET', '/lotes', undefined, outraTela.token)).body, /QBC1D23|DELA/);
  });

  test('as ações do lançamento são as das rotas', () => {
    assert.match(readFileSync('backend/src/shared/auth/guardasRotas.js', 'utf8'), /loteEntrada: \{ criar: porTela\(T\.LOTES, 'novo'\) \}/);
    const rotas = readFileSync('backend/src/modules/lotes/loteRoutes.js', 'utf8');
    assert.match(rotas, /telaPermite\(aut, TELAS\.LOTES, 'editar'\)/);
    assert.match(rotas, /correcao-entrada', .*porTela\(TELAS\.LOTES, 'editar'\)/);
    assert.deepEqual(LANCAMENTOS.entrada_animais, { visualizar: [['LOTES', 'visualizar']], novo: [['LOTES', 'novo']], editar: [['LOTES', 'editar']] });
  });

  test('desligado para a pessoa, noutra organização ou no aplicativo antigo, a entrada é a de sempre', async () => {
    const l = await lancar(com(TUDO));
    const outra = await studio.montar();
    assert.equal((await patch(l.id, com({ c_placa: 'x' }), outra.admin)).statusCode, 404);
    delete process.env[CHAVE];
    assert.ok((await ok(req('GET', '/lotes'))).every((i) => !('extras' in i)));
    assert.deepEqual(motivo(await patch(l.id, com({ c_placa: 'x' }))), [400, 'extras_indisponiveis']);
    await ok(patch(l.id, { observacoes: 'aplicativo antigo' }));
    assert.deepEqual(await gravado(l.id), TUDO);
    process.env[CHAVE] = '*';
    const antes = await rebanho();
    for (const [extra, m] of [[{ extras: { c_placa: 'x' } }, 'extras_sem_versao'], [com({ c_placa: 'x' }, 9), 'versao_desconhecida'], [com({ c_nada: 'x' }), 'extras_invalidos']]) {
      assert.deepEqual(motivo(await req('POST', '/lotes', corpo(extra))), [400, m]);
    }
    assert.deepEqual(await rebanho(), antes, 'a recusa desfaz tudo');
  });

  test('repetir o lançamento do aparelho devolve a mesma entrada, com os campos dela', async () => {
    const id = randomUUID();
    const um = await lancar({ id, ...com(TUDO) });
    const dois = await lancar({ id, ...com(TUDO) });
    assert.deepEqual([dois.id, dois.extras, await prisma().entradaAnimais.count({ where: { cliente_id: c.c } })], [um.id, TUDO, 1]);
  });

  test('excluída e restaurada, é a mesma entrada, com os campos', async () => {
    const l = await lancar(com(TUDO));
    assert.equal((await req('DELETE', `/lotes/${l.id}`)).statusCode, 204);
    const lixeira = await req('GET', '/lixeira');
    assert.doesNotMatch(lixeira.body, /QBC1D23|987\.65/);
    const item = lixeira.json().itens.find((i) => i.registro_id === l.id);
    await ok(req('POST', `/lixeira/${item.id}/restaurar`));
    assert.deepEqual((await ok(req('GET', '/lotes'))).map((i) => [i.id, i.extras]), [[l.id, TUDO]]);
  });

  test('viram coluna no relatório de entradas, só para quem vê; e a conversa os preenche pelo nome', async () => {
    await lancar(com(TUDO));
    const gerar = (tok) => studio.chamar(tok, 'POST', '/plataforma/relatorios/gerar', {
      empresa_id: c.empresa.id,
      documento: { ...relatorioVazio('x'), fonte: 'rebanho.entradas', periodo: { tipo: 'intervalo', de: '2027-06-01', ate: '2027-06-30' }, colunas: ['numero', 'x_c_placa', 'x_c_acerto'].map((campo) => ({ id: campo, campo })) },
    });
    const linhas = JSON.stringify(certo(await gerar(c.admin)).linhas);
    assert.ok(linhas.includes('QBC1D23') && linhas.includes('987.65'), linhas);
    const dela = await verLotes(['visualizar']);
    assert.doesNotMatch(JSON.stringify((await gerar(dela.token)).corpo), /987\.65/);
    const chamarRota = async (_m, url, query) => req('GET', `${url}?${new URLSearchParams(query)}`);
    const conversa = criarCamposDosCadastros({ auth: { clienteId: c.c, usuarioId: 'u' } }, c.empresa.id, /** @type {any} */ (chamarRota));
    assert.deepEqual((await conversa.separar('cadastros.lote.criar', { tipo: 'Compra', campos_criados: { 'Placa do caminhão': 'ABC' } })).extras, com({ c_placa: 'ABC' }));
  });
});
