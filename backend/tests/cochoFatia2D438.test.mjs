/**
 * D-PROD-438 — cocho, fatia 2 (contas): o FATOR DO GRUPO gravado na posição do rebanho, aprendido no fechamento do
 * ciclo pelo comando `lancamento-com-lotes` e desfeito quando o período reabre. PostgreSQL real + HTTP autenticado.
 *
 * Relógio de teste: MAIKE_TESTE_AGORA = 2027-06-15T15:00:00Z (12:00 em São Paulo) — o runner o define; rodando este
 * arquivo sozinho, o próprio arquivo fixa o mesmo instante.
 *
 * T2-01        E2: o grupo aprende no comando (nulo = 1,00 → 1,0833), a lista vai no evento fechado e na resposta
 * T2-02..T2-04 quem não aprende: fora do pasto ou sem cabeças, sem esperado, cocho compartilhado sem relação
 * T2-05        replay com a mesma chave não reaprende
 * T2-06..T2-07 desfazer: cancelamento do lançamento que fechou e PATCH de reabertura (e o fator que mudou depois fica)
 * T2-08        isolamento por cliente
 * T2-09        a posição pública traz o fator
 * T2-10        o cliente não grava o fator (rebanho, evento, comando) e `dias_consumo` é inteiro ≥ 1
 * T2-11        a migration: coluna anulável DECIMAL(6,4), sem DEFAULT
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { chaveDoGrupo } from '../src/modules/rebanhoLedger/rebanhoLedgerGrupo.js';
import { MIGRATIONS_APROVADAS } from '../../scripts/deploy/premergeMigrateLib.mjs';

process.env.MAIKE_TESTE_AGORA ??= '2027-06-15T15:00:00.000Z';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();

before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const COMANDO = '/suplementacao-eventos/comandos/lancamento-com-lotes';
const chamar = (method, url, token, payload) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const op = (p = 'op') => `${p}-${randomUUID()}`;
const ok = (r, status = 201) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
const codigo = (r) => r.json().code;
const motivo = (r) => r.json().reason ?? r.json().details?.reason ?? null;

let seq = 0;
/**
 * Tenant administrador com uma fazenda (fuso São Paulo, no ledger), dois pastos (A, o do cocho; B, fora dele), um cocho
 * e três grupos: G1 (pasto A, 50 cab), G2 (pasto B, 30 cab) e G0 (pasto A, sem cabeças).
 */
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  seq += 1;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: 'ST-1', nome: 'SETOR' } });
  const area = (numero, nome) => prisma().areaPastagem.create({
    data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: numero, nome, tamanho_hectares: 10 },
  });
  const A = await area('PT-A', 'PASTO A');
  const B = await area('PT-B', 'PASTO B');
  const cocho = await prisma().pontoSuplementacao.create({
    data: { cliente_id: c, empresa_id: e.id, numero_ponto: `F2-${seq}-${randomUUID().slice(0, 6)}`, nome_ponto: `COCHO ${seq}`, categoria_ponto: 'COCHO' },
  });
  const grupo = (pasto, categoria, cabecas, fator = null) => prisma().posicaoRebanho.create({
    data: {
      cliente_id: c, empresa_id: e.id, area_id: pasto.id, chave_identidade: chaveDoGrupo({ categoria, sexo: 'Macho' }), nome: `${categoria} ${pasto.nome}`,
      categoria, sexo: 'Macho', quantidade_cabecas: cabecas, fator_consumo: fator,
    },
  });
  const G1 = await grupo(A, 'Boi', 50);
  const G2 = await grupo(B, 'Garrote', 30);
  const G0 = await grupo(A, 'Bezerro', 0);
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { adm, c, e, A, B, G1, G2, G0, cocho, token: corpo.token, ponto: cocho.id };
};

/** Evento como o formulário manda (sem estoque: o comando não exige a baixa); o cocho fica no pasto A. */
const eventoBase = (x, { data, ...extra }) => ({
  empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, ponto_nome: 'Cocho 1', area_id: x.A.id, area_ids: [x.A.id], data_lancamento: data,
  produto: 'Proteinado', quantidade_total_kg: 350, dias_periodo: null, consumo_diario_grupo_kg: null, total_cabecas_afetadas: 50, ...extra,
});
/** Linha do lançamento de um grupo (a posição), com o fator que a tela manda (fica só no documento). */
const linha = (x, posicao, data, percentual = 1) => ({
  empresa_id: x.e.id, posicao_id: posicao.id, lote_id: null, lote_nome: posicao.nome, data_lancamento: data, percentual_consumo_lote: percentual,
  fator_consumo: 1, dias_periodo: null, dias_ativos_periodo: null, animal_dias_periodo: null, consumo_unitario_dia: null, consumo_por_cabeca_dia_kg: null,
  consumo_total_lote_periodo_kg: null,
});

const lancar = (x, { data, evento = {}, grupos = [x.G1], chave = op('lanc'), anterior, fechamento }) => chamar('POST', COMANDO, x.token, {
  operation_id: chave,
  evento: eventoBase(x, { data, ...evento }),
  lotes: grupos.map((g) => linha(x, g, data, 1 / grupos.length)),
  ...(anterior !== undefined ? { evento_anterior_id: anterior } : {}),
  ...(fechamento !== undefined ? { fechamento_anterior: fechamento } : {}),
});

const eventoDb = (id) => prisma().suplementacaoEvento.findUnique({ where: { id } });
const lotesDoEvento = async (x, eventoId) =>
  (await prisma().suplementacaoLote.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' } })).filter((l) => l.dados?.suplementacao_evento_id === eventoId);
const fatorDe = async (posicao) => {
  const p = await prisma().posicaoRebanho.findUnique({ where: { id: posicao.id } });
  return p.fator_consumo === null ? null : Number(p.fator_consumo);
};

/**
 * E2 do proprietário: grupo de 60 kg/dia esperados, base 350 (sobra que ficava 0), 7 dias com 2 de cocho vazio →
 * 5 dias de consumo → 70 kg/dia → relação 350 ÷ 300 = 1,166667 (6 casas, emenda 1).
 */
const PATCH_E2 = Object.freeze({
  sobra_kg: 0, dias_periodo: 7, dias_consumo: 5, consumo_diario_grupo_kg: 70, consumo_esperado_fechamento_kg_dia: 60,
  consumo_relacao_esperado: 1.166667, farol_consumo: 'acima', faixa_tolerancia_aplicada: 15, sobra_herdada_kg: 0,
});
const PATCH_LINHA = Object.freeze({
  dias_periodo: 7, consumo_unitario_dia: 1.4, consumo_por_cabeca_dia_kg: 1.4, consumo_total_lote_periodo_kg: 350, percentual_consumo_lote: 1, animal_dias_periodo: 250, dias_ativos_periodo: 5,
});
/** Novo lançamento (06-08): o cocho estava vazio havia 2 dias (sobra medida 0). */
const NOVO = Object.freeze({ sobra_medida_kg: 0, vazio_dias: 2 });

/** A (06-01, aberto) com as linhas dos grupos; devolve o evento e as linhas. */
const anteriorAberto = async (x, grupos = [x.G1]) => {
  const a = ok(await lancar(x, { data: '2027-06-01', evento: { sobra_kg: 0 }, grupos }));
  const linhas = await lotesDoEvento(x, a.evento.id);
  assert.equal(linhas.length, grupos.length);
  return { evento: a.evento, linhas };
};
const fechamento = (a, patch = PATCH_E2) => ({
  evento_id: a.evento.id,
  patch_evento: { ...patch },
  patches_lote: a.linhas.map((l) => ({ id: l.id, patch: { ...PATCH_LINHA } })),
});
/** B (06-08) fechando A. */
const fecharComB = (x, a, { patch = PATCH_E2, chave = op('lanc'), grupos = [x.G1] } = {}) =>
  lancar(x, { data: '2027-06-08', evento: { ...NOVO }, grupos, chave, anterior: a.evento.id, fechamento: fechamento(a, patch) });

describe('D-PROD-438 — o fator do grupo aprende no fechamento feito pelo comando', () => {
  test('T2-01 E2: nulo (1,00) → 1,0833 na mesma transação; fatores_aprendidos no evento fechado e na resposta; auditoria da posição', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    const r = ok(await fecharComB(x, a));
    assert.equal(r.fechamento, 'feito');
    const esperado = [{ posicao_id: x.G1.id, antes: null, depois: 1.0833 }];
    assert.deepEqual(r.fatores_aprendidos, esperado);
    assert.equal(await fatorDe(x.G1), 1.0833);
    const ant = await eventoDb(a.evento.id);
    assert.deepEqual(ant.dados.fatores_aprendidos, esperado);
    assert.equal(ant.dados.dias_consumo, 5);
    assert.equal(ant.dados.consumo_relacao_esperado, 1.166667);
    const auditoria = await prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'PosicaoRebanho', entidade_id: x.G1.id, acao: 'update' } });
    assert.equal(auditoria.length, 1);
    assert.equal(auditoria[0].dados_anteriores.fator_consumo, null);
    assert.equal(auditoria[0].dados_novos.fator_consumo, 1.0833);
    assert.equal(auditoria[0].dados_novos.comando, 'aprender_fator_consumo');
    // Os outros grupos não mudam.
    assert.equal(await fatorDe(x.G2), null);
    assert.equal(await fatorDe(x.G0), null);
    // Lançamento sem fechamento do anterior: fechamento 'nenhum' e lista vazia.
    const c = ok(await lancar(x, { data: '2027-06-09', evento: { sobra_kg: 0 }, anterior: r.evento.id }));
    assert.deepEqual([c.fechamento, c.fatores_aprendidos], ['nenhum', []]);
  });

  test('T2-02 grupo fora do pasto do cocho ou sem cabeças não aprende; o do pasto aprende (sem dias_consumo usa dias_periodo)', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x, [x.G1, x.G2, x.G0]);
    const patch = { ...PATCH_E2, dias_consumo: null };
    const r = ok(await fecharComB(x, a, { patch }));
    assert.deepEqual(r.fatores_aprendidos, [{ posicao_id: x.G1.id, antes: null, depois: 1.0833 }]);
    assert.equal(await fatorDe(x.G2), null, 'G2 está no pasto B, fora do cocho');
    assert.equal(await fatorDe(x.G0), null, 'G0 não tem cabeças');
  });

  test('T2-03 sem esperado (relação nula) ninguém aprende; o fechamento acontece', async () => {
    const x = await cenario();
    await prisma().posicaoRebanho.update({ where: { id: x.G1.id }, data: { fator_consumo: 0.9 } });
    const a = await anteriorAberto(x);
    const patch = { ...PATCH_E2, consumo_relacao_esperado: null, consumo_esperado_fechamento_kg_dia: null, farol_consumo: 'sem_referencia', farol_consumo_motivo: 'sem_esperado' };
    const r = ok(await fecharComB(x, a, { patch }));
    assert.equal(r.fechamento, 'feito');
    assert.deepEqual(r.fatores_aprendidos, []);
    assert.equal(await fatorDe(x.G1), 0.9);
    assert.deepEqual((await eventoDb(a.evento.id)).dados.fatores_aprendidos, []);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: x.c, entidade: 'PosicaoRebanho' } }), 0);
  });

  test('T2-04 cocho compartilhado sem relação não aprende', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    const patch = { ...PATCH_E2, consumo_relacao_esperado: null, farol_consumo: 'sem_referencia', farol_consumo_motivo: 'cocho_compartilhado' };
    const r = ok(await fecharComB(x, a, { patch }));
    assert.deepEqual(r.fatores_aprendidos, []);
    assert.equal(await fatorDe(x.G1), null);
  });

  test('T2-05 replay com a mesma chave devolve a resposta gravada e não reaprende', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    const chave = op('lanc');
    const primeiro = ok(await fecharComB(x, a, { chave }));
    const segundo = ok(await fecharComB(x, a, { chave }), 200);
    assert.equal(segundo.replay, true);
    assert.deepEqual(segundo.fatores_aprendidos, primeiro.fatores_aprendidos);
    assert.equal(await fatorDe(x.G1), 1.0833, 'não foi para 1,1250 (aprender de novo)');
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: x.c, entidade: 'PosicaoRebanho' } }), 1);
  });
});

describe('D-PROD-438 — o período reaberto desfaz o que o fechamento ensinou', () => {
  test('T2-06 cancelar o lançamento que fechou: o fator volta ao de antes (nulo e 0,9) e fatores_aprendidos sai do evento', async () => {
    const x = await cenario();
    await prisma().posicaoRebanho.update({ where: { id: x.G1.id }, data: { fator_consumo: 0.9 } });
    const a = await anteriorAberto(x);
    const b = ok(await fecharComB(x, a));
    // 0,9 + 0,5 × (1,166667 − 0,9) = 1,0333335 → 1,0333
    assert.deepEqual(b.fatores_aprendidos, [{ posicao_id: x.G1.id, antes: 0.9, depois: 1.0333 }]);
    assert.equal(await fatorDe(x.G1), 1.0333);

    const r = ok(await chamar('POST', `/suplementacao-eventos/${b.evento.id}/cancelamento`, x.token, { empresa_id: x.e.id, operation_id: op('canc'), motivo: 'lançado em dobro' }), 200);
    assert.equal(r.periodo_reaberto.evento_id, a.evento.id);
    assert.deepEqual(r.periodo_reaberto.fatores_desfeitos, [{ posicao_id: x.G1.id, de: 1.0333, para: 0.9 }]);
    assert.equal(await fatorDe(x.G1), 0.9);
    const ant = await eventoDb(a.evento.id);
    assert.equal(ant.dados.dias_periodo, null);
    assert.ok(!Object.hasOwn(ant.dados, 'fatores_aprendidos'), 'fatores_aprendidos sai do evento reaberto');
    assert.ok(!Object.hasOwn(ant.dados, 'dias_consumo'), 'dias_consumo volta ao de antes (ausente)');
    const desfez = await prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'PosicaoRebanho', acao: 'update' }, orderBy: { createdAt: 'asc' } });
    assert.equal(desfez.length, 2);
    assert.equal(desfez[1].dados_novos.comando, 'desfazer_fator_consumo');

    // Grupo que nunca tinha aprendido volta a nulo.
    const y = await cenario();
    const ay = await anteriorAberto(y);
    const by = ok(await fecharComB(y, ay));
    ok(await chamar('POST', `/suplementacao-eventos/${by.evento.id}/cancelamento`, y.token, { empresa_id: y.e.id, operation_id: op('canc'), motivo: 'lançado em dobro' }), 200);
    assert.equal(await fatorDe(y.G1), null);
  });

  test('T2-07 PATCH de reabertura desfaz; se o fator mudou depois (outro fechamento), ele fica', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    ok(await fecharComB(x, a));
    assert.equal(await fatorDe(x.G1), 1.0833);
    const reabrir = { dias_periodo: null, dias_consumo: null, consumo_diario_grupo_kg: null, consumo_relacao_esperado: null, farol_consumo: null };
    const reaberto = ok(await chamar('PATCH', `/suplementacao-eventos/${a.evento.id}`, x.token, reabrir), 200);
    assert.ok(!Object.hasOwn(reaberto, 'fatores_aprendidos'));
    assert.equal(await fatorDe(x.G1), null);
    assert.ok(!Object.hasOwn((await eventoDb(a.evento.id)).dados, 'fatores_aprendidos'));

    const y = await cenario();
    const ay = await anteriorAberto(y);
    ok(await fecharComB(y, ay));
    // Outro fechamento ensinou depois (simulado): o desfazer não volta por cima dele.
    await prisma().posicaoRebanho.update({ where: { id: y.G1.id }, data: { fator_consumo: 1.2 } });
    ok(await chamar('PATCH', `/suplementacao-eventos/${ay.evento.id}`, y.token, reabrir), 200);
    assert.equal(await fatorDe(y.G1), 1.2);
    assert.ok(!Object.hasOwn((await eventoDb(ay.evento.id)).dados, 'fatores_aprendidos'));
  });
});

describe('D-PROD-438 — tenant, forma pública, escrita só do servidor e a migration', () => {
  test('T2-08 isolamento por cliente: a linha que cita a posição de outro cliente não ensina nada a ela', async () => {
    const x = await cenario();
    const y = await cenario();
    // A de Y cita o grupo de X (id de outro tenant).
    const a = ok(await chamar('POST', COMANDO, y.token, {
      operation_id: op('lanc'), evento: eventoBase(y, { data: '2027-06-01', sobra_kg: 0 }), lotes: [{ ...linha(y, x.G1, '2027-06-01'), posicao_id: x.G1.id }],
    }));
    const linhas = await lotesDoEvento(y, a.evento.id);
    const r = ok(await fecharComB(y, { evento: a.evento, linhas }));
    assert.deepEqual(r.fatores_aprendidos, []);
    assert.equal(await fatorDe(x.G1), null);
    assert.equal(await prisma().auditLog.count({ where: { entidade: 'PosicaoRebanho', entidade_id: x.G1.id } }), 0);
    // E o fator aprendido em X não aparece para Y.
    const ax = await anteriorAberto(x);
    ok(await fecharComB(x, ax));
    const listaY = ok(await chamar('GET', `/rebanho/posicoes?empresa_id=${y.e.id}`, y.token), 200);
    assert.ok(!listaY.itens.some((i) => i.id === x.G1.id));
  });

  test('T2-09 a posição pública traz fator_consumo (4 casas ou null) e fator_consumo_aprendido', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    ok(await fecharComB(x, a));
    const lista = ok(await chamar('GET', `/rebanho/posicoes?empresa_id=${x.e.id}`, x.token), 200);
    const g1 = lista.itens.find((i) => i.id === x.G1.id);
    const g2 = lista.itens.find((i) => i.id === x.G2.id);
    assert.deepEqual([g1.fator_consumo, g1.fator_consumo_aprendido], [1.0833, true]);
    assert.deepEqual([g2.fator_consumo, g2.fator_consumo_aprendido], [null, false]);
    // A resposta do editar informação (mesma forma do grupo) também.
    const editado = ok(await chamar('PATCH', `/rebanho/posicoes/${x.G1.id}/informacoes`, x.token, { empresa_id: x.e.id, nome: 'BOIS DO A' }), 200);
    assert.deepEqual([editado.posicao.fator_consumo, editado.posicao.fator_consumo_aprendido], [1.0833, true]);
  });

  test('T2-10 o cliente não grava o fator nem fatores_aprendidos; dias_consumo inteiro ≥ 1', async () => {
    const x = await cenario();
    const r1 = await chamar('PATCH', `/rebanho/posicoes/${x.G1.id}/informacoes`, x.token, { empresa_id: x.e.id, nome: 'X', fator_consumo: 1.4 });
    assert.equal(r1.statusCode, 400, r1.body);
    assert.equal(await fatorDe(x.G1), null);

    const r2 = await lancar(x, { data: '2027-06-01', evento: { sobra_kg: 0, fatores_aprendidos: [{ posicao_id: x.G1.id, antes: null, depois: 1.4 }] } });
    assert.equal(r2.statusCode, 400, r2.body);
    assert.equal(codigo(r2), 'CAMPO_RESERVADO_CANCELAMENTO');

    const a = await anteriorAberto(x);
    const r3 = await chamar('PATCH', `/suplementacao-eventos/${a.evento.id}`, x.token, { fatores_aprendidos: [] });
    assert.ok(r3.statusCode >= 400 && r3.statusCode < 500, r3.body);
    assert.ok(!Object.hasOwn((await eventoDb(a.evento.id)).dados, 'fatores_aprendidos'));

    for (const dias of [0, 2.5, -1]) {
      const r = await fecharComB(x, a, { patch: { ...PATCH_E2, dias_consumo: dias } });
      assert.equal(r.statusCode, 400, `${dias}: ${r.body}`);
      assert.equal(motivo(r), 'range');
    }
    assert.equal(await fatorDe(x.G1), null, 'recusa desfaz o aprendizado (mesma transação)');
    assert.equal((await eventoDb(a.evento.id)).dados.dias_periodo, null);
  });

  test('T2-11 a migration: PosicaoRebanho.fator_consumo anulável, DECIMAL(6,4), sem DEFAULT; checksum no manifesto', async () => {
    const [col] = /** @type {any[]} */ (await prisma().$queryRaw`SELECT is_nullable, data_type, numeric_precision, numeric_scale, column_default
      FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'PosicaoRebanho' AND column_name = 'fator_consumo'`);
    assert.ok(col, 'coluna existe');
    assert.deepEqual([col.is_nullable, col.data_type, col.numeric_precision, col.numeric_scale, col.column_default], ['YES', 'numeric', 6, 4, null]);
    const nome = '20261207100000_posicao_rebanho_fator_consumo';
    const sql = readFileSync(new URL(`../prisma/migrations/${nome}/migration.sql`, import.meta.url), 'utf8');
    assert.equal(MIGRATIONS_APROVADAS[nome], createHash('sha256').update(sql).digest('hex'));
  });
});
