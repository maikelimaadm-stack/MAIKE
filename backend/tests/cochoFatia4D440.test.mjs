/**
 * D-PROD-440 — cocho, fatia 4 (movimentação de gado): as PASSAGENS do cocho abertas e fechadas na MESMA transação da
 * movimentação, o saldo que fica aberto, o reajuste pela leitura no pasto vazio e o fechamento do ciclo pelas passagens
 * no comando `lancamento-com-lotes`. PostgreSQL real + HTTP autenticado.
 *
 * Relógio de teste: MAIKE_TESTE_AGORA = 2027-06-15T15:00:00Z (12:00 em São Paulo) — o runner o define; rodando este
 * arquivo sozinho, o próprio arquivo fixa o mesmo instante.
 *
 * Montagem: o rebanho entra pelo cadastro (POST /lotes, linha do tempo das partidas); o cocho fica no pasto A
 * (`area_ids` do lançamento); B e D são pastos sem cocho. Esperado: a linha do lançamento traz o do grupo que já está
 * (A: 120 cab × 0,33 = 39,6 kg/dia); quem entra usa a meta do ciclo (300 g/cab/dia → C: 100 cab = 30 kg/dia).
 *
 * T4-01  M1: A sai no dia 3 (118,8 estimado, saldo 301,2), dias 3–6 sem gado, C entra no dia 6 com 301,2 (começou
 *        estimado); o abastecimento do dia 12 (sobra medida 90) fecha: C = 211,2, rel 1,104418, 9 dias de consumo e
 *        o fator de C gravado em 1,0348 (A não aprende)
 * T4-02  M3: 50 de 120 saem no dia 3 → passagem dos 50 = 49,5; os 70 seguem na passagem de abertura
 * T4-03  M4: o teto — saldo disponível 20 → a passagem dos 50 fecha 20 (limitada pelo saldo)
 * T4-04  M2: leitura no dia 5 com o pasto vazio — 280 mantém o estimado; 220 reajusta A para 200 (+81,2) e C entra
 *        com 220 medido; o aprendizado segue o gado ao destino (BOI no pasto B → 1,25; a origem, sem cabeças, não)
 * T4-10  M2 com 220 e a transferência de A cancelada: o fator do destino volta a nulo e A fica sem reajuste
 * T4-05  replay do mesmo operation_id da movimentação não duplica passagens
 * T4-06  cancelar a transferência desfaz a passagem aberta por ela e a mistura de fator
 * T4-07  regra 7: movimentação atrasada dentro de ciclo fechado marca `recalculado_por: 'movimentacao'` e refaz o
 *        rateio, sem mexer em estoque, quantidades ou fator
 * T4-08  isolamento por cliente
 * T4-09  PATCH de app antigo com `fechado_por_tipo = 'movimentacao_gado'` → 409 "Atualize o app"
 * T4-11  leitores: lançamento atrasado (a saída parcial já estava gravada) → a parte que saiu é linha do servidor; o
 *        cancelamento do lançamento conta só as linhas do lançamento (não recusa por `rateio_divergente`)
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, posicaoDaEntrada } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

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
const motivo = (r) => r.json().reason ?? r.json().details?.reason ?? null;

const BOI = 'Boi 25 a 36 meses';
const GARROTE = 'Garrote 13 a 24 meses';
/** Os dias da missão (dia 0 = o abastecimento). */
const D = { 0: '2027-06-01', 3: '2027-06-04', 5: '2027-06-06', 6: '2027-06-07', 7: '2027-06-08', 12: '2027-06-13' };

let seq = 0;
/** Tenant administrador, fazenda (São Paulo, no ledger), pastos A (do cocho), B e D (sem cocho) e um cocho. */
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
  const Dp = await area('PT-D', 'PASTO D');
  const cocho = await prisma().pontoSuplementacao.create({
    data: { cliente_id: c, empresa_id: e.id, numero_ponto: `F4-${seq}-${randomUUID().slice(0, 6)}`, nome_ponto: `COCHO ${seq}`, categoria_ponto: 'COCHO' },
  });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { adm, c, e, setor, A, B, D: Dp, ponto: cocho.id, token: corpo.token };
};

/** Entrada de gado pelo cadastro (cria a partida na linha do tempo); devolve a posição (pasto × categoria). */
const entrada = async (x, { area, cabecas, categoria = BOI, peso = 330, nome = 'LOTE' }) => {
  const r = await chamar('POST', '/lotes', x.token, {
    empresa_id: x.e.id, nome, quantidade_cabecas: cabecas, categoria, sexo: 'Macho', setor_id: x.setor.id, area_destino_id: area.id, area_atual_id: area.id,
    data_entrada: '2027-05-01', tipo: 'Compra', status: 'Ativo', peso_medio_kg: peso,
  });
  assert.equal(r.statusCode, 201, r.body);
  const lote = r.json();
  const posicao = await posicaoDaEntrada(x.c, lote.id, area.id);
  assert.ok(posicao, 'posição da entrada');
  return { lote, posicao };
};

/** Transferência do rebanho (o comando do mapa); devolve a movimentação e o id do fato (EventoRebanho). */
const transferir = async (x, { posicao, cabecas, destino, dia, chave = op('transf'), status = 201 }) => {
  const r = await chamar('POST', '/rebanho/comandos/transferencia', x.token, {
    operation_id: chave, empresa_id: x.e.id, area_destino_id: destino.id, data_movimentacao: dia, itens: [{ posicao_id: posicao.id, quantidade: cabecas }],
  });
  const corpo = ok(r, status);
  const mov = await prisma().movimentacaoMapa.findUnique({ where: { id: corpo.movimentacao.id } });
  return { corpo, mov: corpo.movimentacao, fato: mov.dados.efeito_servidor.evento_id };
};

/** Lançamento do cocho no pasto A (meta de quem entra: 300 g/cab/dia). */
const lancar = (x, { data, kg, grupos, evento = {}, anterior, fechamento, chave = op('lanc') }) => chamar('POST', COMANDO, x.token, {
  operation_id: chave,
  evento: {
    empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, ponto_nome: 'Cocho 1', area_id: x.A.id, area_ids: [x.A.id], data_lancamento: data,
    produto: 'Proteinado', quantidade_total_kg: kg, dias_periodo: null, consumo_diario_grupo_kg: null,
    total_cabecas_afetadas: grupos.reduce((t, g) => t + g.cabecas, 0),
    base_consumo: 'G_CAB_DIA', consumo_esperado_g_cab_dia: 300, ...evento,
  },
  lotes: grupos.map((g) => ({
    empresa_id: x.e.id, posicao_id: g.posicao.id, lote_id: null, lote_nome: g.posicao.nome, data_lancamento: data,
    percentual_consumo_lote: 1 / grupos.length, fator_consumo: 1, cabecas_na_area: g.cabecas, consumo_esperado_pv_lote_kg: g.esperadoKgDia,
    dias_periodo: null, dias_ativos_periodo: null, animal_dias_periodo: null, consumo_unitario_dia: null, consumo_por_cabeca_dia_kg: null,
    consumo_total_lote_periodo_kg: null,
  })),
  ...(anterior !== undefined ? { evento_anterior_id: anterior } : {}),
  ...(fechamento !== undefined ? { fechamento_anterior: fechamento } : {}),
});

/** O fechamento que o app manda (o servidor sobrescreve o rateio, a relação e os dias de consumo pelas passagens). */
const fechamentoDoApp = (anteriorId, { dias, sobra }) => ({
  evento_id: anteriorId,
  patch_evento: {
    sobra_kg: sobra, dias_periodo: dias, dias_consumo: dias, consumo_diario_grupo_kg: Number(((420 - sobra) / dias).toFixed(4)),
    consumo_esperado_fechamento_kg_dia: 39.6, consumo_relacao_esperado: 0.8, farol_consumo: 'abaixo', faixa_tolerancia_aplicada: 15, sobra_herdada_kg: 0,
  },
  patches_lote: [],
});

const eventoDb = async (id) => (await prisma().suplementacaoEvento.findUnique({ where: { id } })).dados;
/** Linhas (passagens) do evento, com o id, em ordem de início e de cabeças. */
const linhasDoEvento = async (x, eventoId, { canceladas = false } = {}) =>
  (await prisma().suplementacaoLote.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' } }))
    .filter((l) => l.dados?.suplementacao_evento_id === eventoId && (canceladas || l.dados?.situacao !== 'cancelado'))
    .map((l) => ({ id: l.id, ...l.dados }))
    .sort((a, b) => String(a.passagem_de).localeCompare(String(b.passagem_de)) || Number(b.passagem_cabecas) - Number(a.passagem_cabecas));
const fatorDe = async (posicao) => {
  const p = await prisma().posicaoRebanho.findUnique({ where: { id: posicao.id } });
  return p.fator_consumo === null ? null : Number(p.fator_consumo);
};
/** O grupo BOI no pasto B (destino de A). */
const posicaoBoiEmB = async (x) => {
  const p = await prisma().posicaoRebanho.findFirst({ where: { cliente_id: x.c, area_id: x.B.id, categoria: BOI } });
  assert.ok(p, 'grupo BOI no pasto B');
  return p;
};
const proximo = (v, esperado, msg, tol = 1e-4) => assert.ok(Math.abs(Number(v) - esperado) <= tol, `${msg ?? ''} ${v} ≉ ${esperado}`);

/** M1 até a entrada de C: A (120 cab, 39,6 kg/dia) no pasto A, C (100 cab de garrote) no pasto D; lançamento de 420 no dia 0. */
const montarM1 = async (x, { kg = 420 } = {}) => {
  const a = await entrada(x, { area: x.A, cabecas: 120, nome: 'BOIS' });
  const cgr = await entrada(x, { area: x.D, cabecas: 100, categoria: GARROTE, peso: 300, nome: 'GARROTES' });
  const l = ok(await lancar(x, { data: D[0], kg, evento: { sobra_kg: 0 }, grupos: [{ posicao: a.posicao, cabecas: 120, esperadoKgDia: 39.6 }] }));
  return { posA: a.posicao, posC0: cgr.posicao, evento: l.evento };
};

describe('D-PROD-440 — M1: as passagens abertas e fechadas pela movimentação e o fechamento pelo comando', () => {
  test('T4-01 M1: A = 118,8 estimado, saldo 301,2, nível parado, C entra com 301,2; fechamento → C = 211,2, rel 1,104418, fator C 1,0348', async () => {
    const x = await cenario();
    const m = await montarM1(x);
    // A abertura: a linha do lançamento é a passagem de abertura (carimbada pelo servidor).
    let linhas = await linhasDoEvento(x, m.evento.id);
    assert.equal(linhas.length, 1);
    assert.deepEqual([linhas[0].passagem_de, linhas[0].passagem_ate, linhas[0].passagem_cabecas], [D[0], null, 120]);

    // Dia 3: A sai todo para o pasto B (sem cocho) — fecha estimada na mesma transação.
    const saida = await transferir(x, { posicao: m.posA, cabecas: 120, destino: x.B, dia: D[3] });
    linhas = await linhasDoEvento(x, m.evento.id);
    assert.equal(linhas.length, 1, 'a passagem inteira fecha na própria linha');
    const a = linhas[0];
    assert.deepEqual([a.passagem_ate, a.passagem_estimada, a.passagem_fim], [D[3], true, 'saiu']);
    proximo(a.passagem_consumo_kg, 118.8, 'A');
    assert.deepEqual(a.passagem_fechada_por, { tipo: 'evento_rebanho', id: saida.fato });
    let ev = await eventoDb(m.evento.id);
    assert.equal(ev.dias_periodo, null, 'o ciclo NÃO fecha');
    assert.deepEqual(ev.ritmo_trechos, [{ de: D[0], ritmo_kg_dia: 39.6 }, { de: D[3], ritmo_kg_dia: 0 }], 'pasto vazio: o nível para');
    assert.deepEqual(ev.saldo_ponto, { dia: D[0], kg: 420, origem: 'abastecimento' });

    // Dia 6: entra C (100 garrotes do pasto D) — abre a passagem com o saldo estimado 301,2.
    const chegada = await transferir(x, { posicao: m.posC0, cabecas: 100, destino: x.A, dia: D[6] });
    const posC = await prisma().posicaoRebanho.findFirst({ where: { cliente_id: x.c, area_id: x.A.id, categoria: GARROTE } });
    assert.ok(posC, 'grupo de garrotes no pasto A');
    linhas = await linhasDoEvento(x, m.evento.id);
    assert.equal(linhas.length, 2);
    const c = linhas.find((l) => l.posicao_id === posC.id);
    assert.ok(c, JSON.stringify(linhas));
    assert.deepEqual([c.passagem_de, c.passagem_ate, c.passagem_cabecas, c.passagem_comecou_saldo_estimado], [D[6], null, 100, true]);
    proximo(c.passagem_esperado_cab_dia_kg, 0.3, 'esperado/cab de C');
    proximo(c.passagem_saldo_inicial_kg, 301.2, 'saldo de entrada de C');
    assert.equal(c.data_lancamento, D[0], 'a linha criada pelo servidor guarda a data do CICLO');
    assert.deepEqual(c.passagem_aberta_por, { tipo: 'evento_rebanho', id: chegada.fato });
    ev = await eventoDb(m.evento.id);
    assert.deepEqual(ev.ritmo_trechos, [{ de: D[0], ritmo_kg_dia: 39.6 }, { de: D[3], ritmo_kg_dia: 0 }, { de: D[6], ritmo_kg_dia: 30 }]);
    assert.equal(ev.dias_sem_grupo, 3);
    assert.equal(await fatorDe(posC), null, 'destino vazio + quem chega sem fator: continua sem fator');

    // Dia 12: abastece; sobra medida 90 — o comando fecha o ciclo pelas passagens.
    const r = ok(await lancar(x, {
      data: D[12], kg: 300, evento: { sobra_medida_kg: 90, sobra_kg: 90 }, grupos: [{ posicao: posC, cabecas: 100, esperadoKgDia: 30 }],
      anterior: m.evento.id, fechamento: fechamentoDoApp(m.evento.id, { dias: 12, sobra: 90 }),
    }));
    assert.equal(r.fechamento, 'feito');
    assert.deepEqual(r.fatores_aprendidos, [{ posicao_id: posC.id, antes: null, depois: 1.0348 }], 'só C aprende');
    assert.equal(await fatorDe(posC), 1.0348);
    assert.equal(await fatorDe(m.posA), null, 'quem saiu não aprende');
    ev = await eventoDb(m.evento.id);
    assert.equal(ev.dias_periodo, 12);
    assert.equal(ev.dias_consumo, 9, '12 − 3 dias sem gado');
    assert.equal(ev.consumo_relacao_esperado, 1.104418, 'rel 330 ÷ 298,8 (o servidor sobrescreve o que o app mandou)');
    assert.equal(Number(ev.consumo_relacao_esperado.toFixed(4)), 1.1044);
    assert.equal(Number(ev.base_ciclo_kg), 420);
    assert.equal(Number(ev.sobra_medida_fechamento_kg), 90);
    linhas = await linhasDoEvento(x, m.evento.id);
    const aFim = linhas.find((l) => l.posicao_id === m.posA.id);
    const cFim = linhas.find((l) => l.posicao_id === posC.id);
    proximo(aFim.passagem_consumo_kg, 118.8, 'A fica com o estimado');
    proximo(aFim.consumo_total_lote_periodo_kg, 118.8, 'rateio de A');
    proximo(cFim.passagem_consumo_kg, 211.2, 'C = 330 − 118,8');
    proximo(cFim.consumo_total_lote_periodo_kg, 211.2, 'rateio de C');
    assert.deepEqual([cFim.passagem_ate, cFim.passagem_fim], [D[12], 'fechamento_ciclo']);
  });
});

describe('D-PROD-440 — M3/M4: saída parcial e teto', () => {
  test('T4-02 M3: 50 de 120 saem no dia 3 → passagem dos 50 = 49,5 (estimada); os 70 continuam na de abertura', async () => {
    const x = await cenario();
    const m = await montarM1(x);
    await transferir(x, { posicao: m.posA, cabecas: 50, destino: x.B, dia: D[3] });
    const linhas = await linhasDoEvento(x, m.evento.id);
    assert.equal(linhas.length, 2, JSON.stringify(linhas));
    const abertura = linhas.find((l) => l.passagem_ate === null);
    const saiu = linhas.find((l) => l.passagem_ate === D[3]);
    assert.deepEqual([abertura.passagem_de, abertura.passagem_cabecas, abertura.posicao_id], [D[0], 70, m.posA.id]);
    assert.deepEqual([saiu.passagem_de, saiu.passagem_cabecas, saiu.passagem_estimada, saiu.passagem_fim, saiu.posicao_id], [D[0], 50, true, 'saiu', m.posA.id]);
    proximo(saiu.passagem_consumo_kg, 49.5, 'passagem dos 50');
    assert.notEqual(saiu.passagem_limitada_pelo_saldo, true);
    const ev = await eventoDb(m.evento.id);
    assert.deepEqual(ev.ritmo_trechos, [{ de: D[0], ritmo_kg_dia: 39.6 }, { de: D[3], ritmo_kg_dia: 23.1 }]);
    assert.equal(ev.dias_periodo, null);
  });

  test('T4-03 M4: saldo disponível 20 (base 89,3 − 69,3 dos 70 que ficam) → a passagem dos 50 fecha 20, limitada pelo saldo', async () => {
    const x = await cenario();
    const m = await montarM1(x, { kg: 89.3 });
    await transferir(x, { posicao: m.posA, cabecas: 50, destino: x.B, dia: D[3] });
    const saiu = (await linhasDoEvento(x, m.evento.id)).find((l) => l.passagem_ate === D[3]);
    assert.ok(saiu);
    proximo(saiu.passagem_consumo_kg, 20, 'teto');
    assert.deepEqual([saiu.passagem_limitada_pelo_saldo, saiu.passagem_estimada, saiu.passagem_cabecas], [true, true, 50]);
  });
});

describe('D-PROD-440 — M2: medição no pasto vazio', () => {
  const ler = (x, kg) => chamar('POST', '/leituras-cocho', x.token, {
    empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, data_leitura: D[5], escore: 'ADEQUADO', sobra_estimada_kg: kg,
  });

  test('T4-10 M2 com leitura 220 → cancelar a transferência de A: o fator do destino volta a nulo e A fica sem reajuste', async () => {
    const x = await cenario();
    const m = await montarM1(x);
    const t = await transferir(x, { posicao: m.posA, cabecas: 120, destino: x.B, dia: D[3] });
    ok(await ler(x, 220));
    const destino = await posicaoBoiEmB(x);
    assert.equal(await fatorDe(destino), 1.25);
    const c = await chamar('POST', `/movimentacoes-mapa/${t.mov.id}/cancelamento`, x.token, { operation_id: op('canc'), motivo: 'lançado por engano' });
    assert.ok(c.statusCode === 200 || c.statusCode === 201, c.body);
    assert.equal(await fatorDe(destino), null, 'o aprendizado do destino é desfeito');
    assert.equal(await fatorDe(m.posA), null);
    const linhas = await linhasDoEvento(x, m.evento.id);
    assert.equal(linhas.length, 1, JSON.stringify(linhas));
    const a = linhas[0];
    assert.deepEqual([a.posicao_id, a.passagem_ate, a.passagem_cabecas], [m.posA.id, null, 120], 'A volta a estar no cocho');
    assert.equal(a.passagem_reajuste ?? null, null, 'sem reajuste');
    assert.ok(!Array.isArray(a.passagem_reajuste_fator) || a.passagem_reajuste_fator.length === 0, 'sem aprendizado anotado');
  });

  test('T4-04 M2: leitura 280 no dia 5 mantém A = 118,8; leitura 220 reajusta A para 200 (+81,2); C entra com o medido', async () => {
    for (const [kg, consumoA, reajuste] of [[280, 118.8, null], [220, 200, { de_kg: 118.8, para_kg: 200, diferenca_kg: 81.2 }]]) {
      const x = await cenario();
      const m = await montarM1(x);
      await transferir(x, { posicao: m.posA, cabecas: 120, destino: x.B, dia: D[3] });
      const leitura = ok(await ler(x, kg));
      let a = (await linhasDoEvento(x, m.evento.id)).find((l) => l.posicao_id === m.posA.id);
      proximo(a.passagem_consumo_kg, consumoA, `leitura ${kg}: A`);
      if (reajuste === null) {
        assert.equal(a.passagem_reajuste ?? null, null, `leitura ${kg}: dentro de 15% de 420 (63) mantém`);
      } else {
        assert.ok(a.passagem_reajuste, `leitura ${kg}: reajuste gravado`);
        proximo(a.passagem_reajuste.de_kg, reajuste.de_kg, 'de');
        proximo(a.passagem_reajuste.para_kg, reajuste.para_kg, 'para');
        proximo(a.passagem_reajuste.diferenca_kg, reajuste.diferenca_kg, 'diferença');
        assert.deepEqual([a.passagem_reajuste.dia, a.passagem_reajuste.por, a.passagem_reajuste.ref_id], [D[5], 'leitura', leitura.id]);
        // O aprendizado segue o gado ao destino: rel 200 ÷ 118,8 = 1,6835 → limitada a 1,5; α = 0,5 × 3/3 → 1,25.
        const destino = await posicaoBoiEmB(x);
        assert.equal(await fatorDe(destino), 1.25, 'o grupo de destino (BOI no pasto B) aprende');
        assert.deepEqual(a.passagem_reajuste_fator, [{ posicao_id: destino.id, antes: null, depois: 1.25, papel: 'destino' }]);
      }
      assert.equal(await fatorDe(m.posA), null, `leitura ${kg}: a posição de origem ficou sem cabeças: não aprende`);
      if (reajuste === null) assert.equal(await fatorDe(await posicaoBoiEmB(x)), null, 'dentro da tolerância: o destino não aprende');
      const ev = await eventoDb(m.evento.id);
      assert.deepEqual(ev.saldo_ponto, { dia: D[5], kg, origem: 'leitura' });

      await transferir(x, { posicao: m.posC0, cabecas: 100, destino: x.A, dia: D[6] });
      const c = (await linhasDoEvento(x, m.evento.id)).find((l) => l.passagem_de === D[6]);
      assert.ok(c);
      proximo(c.passagem_saldo_inicial_kg, kg, `C entra com ${kg}`);
      assert.equal(c.passagem_comecou_saldo_estimado, false, 'houve medição no pasto vazio');
      // A passagem anterior fica definitiva: a entrada de C não mexe nela.
      a = (await linhasDoEvento(x, m.evento.id)).find((l) => l.posicao_id === m.posA.id);
      proximo(a.passagem_consumo_kg, consumoA, `leitura ${kg}: A definitiva`);
    }
  });
});

describe('D-PROD-440 — replay, cancelamento e regra 7', () => {
  test('T4-05 o replay do mesmo operation_id da movimentação não duplica passagens', async () => {
    const x = await cenario();
    const m = await montarM1(x);
    const chave = op('transf');
    await transferir(x, { posicao: m.posA, cabecas: 50, destino: x.B, dia: D[3], chave });
    const antes = await linhasDoEvento(x, m.evento.id, { canceladas: true });
    const eventoAntes = await eventoDb(m.evento.id);
    const r = await chamar('POST', '/rebanho/comandos/transferencia', x.token, {
      operation_id: chave, empresa_id: x.e.id, area_destino_id: x.B.id, data_movimentacao: D[3], itens: [{ posicao_id: m.posA.id, quantidade: 50 }],
    });
    assert.ok(r.statusCode === 200 || r.statusCode === 201, r.body);
    assert.equal(r.json().replay, true, r.body);
    assert.deepEqual(await linhasDoEvento(x, m.evento.id, { canceladas: true }), antes, 'nenhuma passagem nova ou mudada');
    assert.deepEqual(await eventoDb(m.evento.id), eventoAntes);
    assert.equal((await prisma().posicaoRebanho.findUnique({ where: { id: m.posA.id } })).quantidade_cabecas, 70);
  });

  test('T4-06 cancelar a transferência desfaz a passagem que ela abriu e a mistura de fator', async () => {
    const x = await cenario();
    const a = await entrada(x, { area: x.A, cabecas: 120, nome: 'BOIS A' });
    const d = await entrada(x, { area: x.D, cabecas: 60, nome: 'BOIS D' });
    await prisma().posicaoRebanho.update({ where: { id: a.posicao.id }, data: { fator_consumo: 0.9 } });
    await prisma().posicaoRebanho.update({ where: { id: d.posicao.id }, data: { fator_consumo: 0.6 } });
    const l = ok(await lancar(x, { data: D[0], kg: 420, evento: { sobra_kg: 0 }, grupos: [{ posicao: a.posicao, cabecas: 120, esperadoKgDia: 39.6 }] }));
    const ritmoAntes = (await eventoDb(l.evento.id)).ritmo_trechos;

    // 60 bois (fator 0,6) entram no grupo de 120 (fator 0,9): destino → (120 × 0,9 + 60 × 0,6) ÷ 180 = 0,8.
    const t = await transferir(x, { posicao: d.posicao, cabecas: 60, destino: x.A, dia: D[3] });
    assert.equal(await fatorDe(a.posicao), 0.8);
    const fato = await prisma().eventoRebanho.findUnique({ where: { id: t.fato } });
    assert.deepEqual(fato.dados.fatores_misturados, [{ posicao_id: a.posicao.id, antes: 0.9, depois: 0.8 }]);
    let linhas = await linhasDoEvento(x, l.evento.id);
    const nova = linhas.find((p) => p.passagem_de === D[3]);
    assert.ok(nova, JSON.stringify(linhas));
    assert.deepEqual([nova.posicao_id, nova.passagem_cabecas], [a.posicao.id, 60]);
    proximo(nova.passagem_fator, 0.6, 'o fator anda com o gado');

    const c = await chamar('POST', `/movimentacoes-mapa/${t.mov.id}/cancelamento`, x.token, { operation_id: op('canc'), motivo: 'lançado por engano' });
    assert.ok(c.statusCode === 200 || c.statusCode === 201, c.body);
    assert.equal(await fatorDe(a.posicao), 0.9, 'a mistura de fator é desfeita');
    linhas = await linhasDoEvento(x, l.evento.id);
    assert.equal(linhas.length, 1, 'a passagem aberta pela transferência sai');
    assert.deepEqual([linhas[0].passagem_de, linhas[0].passagem_ate, linhas[0].passagem_cabecas], [D[0], null, 120]);
    const canceladas = (await linhasDoEvento(x, l.evento.id, { canceladas: true })).filter((p) => p.situacao === 'cancelado');
    assert.equal(canceladas.length, 1, 'a linha do servidor é cancelada (não apagada)');
    assert.deepEqual((await eventoDb(l.evento.id)).ritmo_trechos, ritmoAntes);
  });

  test('T4-07 regra 7: movimentação atrasada dentro de ciclo fechado refaz o rateio e marca recalculado_por movimentacao; estoque, quantidades e fator ficam', async () => {
    const x = await cenario();
    const a = await entrada(x, { area: x.A, cabecas: 120, nome: 'BOIS' });
    const l1 = ok(await lancar(x, { data: D[0], kg: 420, evento: { sobra_kg: 0 }, grupos: [{ posicao: a.posicao, cabecas: 120, esperadoKgDia: 39.6 }] }));
    const l2 = ok(await lancar(x, {
      data: D[7], kg: 300, evento: { sobra_medida_kg: 90, sobra_kg: 90 }, grupos: [{ posicao: a.posicao, cabecas: 120, esperadoKgDia: 39.6 }],
      anterior: l1.evento.id, fechamento: fechamentoDoApp(l1.evento.id, { dias: 7, sobra: 90 }),
    }));
    assert.equal(l2.fechamento, 'feito');
    // 330 ÷ (39,6 × 7 = 277,2) = 1,190476 → fator 1 + 0,5 × 0,190476 = 1,0952.
    let ev = await eventoDb(l1.evento.id);
    assert.equal(ev.consumo_relacao_esperado, 1.190476);
    const fator = await fatorDe(a.posicao);
    assert.equal(fator, 1.0952);
    const estoqueAntes = await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } });
    const fatoresAntes = ev.fatores_aprendidos;

    // Lançada hoje, com data 06-04 (dentro do ciclo fechado 06-01 → 06-08): 50 saíram no dia 3.
    await transferir(x, { posicao: a.posicao, cabecas: 50, destino: x.B, dia: D[3] });
    ev = await eventoDb(l1.evento.id);
    assert.equal(ev.recalculado_por, 'movimentacao');
    assert.equal(typeof ev.recalculado_em, 'string');
    // Esperado: 50 × 0,33 × 3 = 49,5 + 70 × 0,33 × 7 = 161,7 → 211,2; rel 330 ÷ 211,2 = 1,5625.
    assert.equal(ev.consumo_relacao_esperado, 1.5625);
    assert.equal(ev.dias_consumo, 7);
    assert.equal(Number(ev.quantidade_total_kg), 420, 'quantidade lançada não muda');
    assert.equal(ev.dias_periodo, 7);
    assert.deepEqual(ev.fatores_aprendidos, fatoresAntes, 'não reaprende');
    assert.equal(await fatorDe(a.posicao), fator, 'o fator não muda');
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } }), estoqueAntes, 'estoque intocado');
    const linhas = await linhasDoEvento(x, l1.evento.id);
    const saiu = linhas.find((p) => p.passagem_ate === D[3]);
    const ficou = linhas.find((p) => p.passagem_fim === 'fechamento_ciclo');
    assert.ok(saiu && ficou, JSON.stringify(linhas));
    proximo(saiu.passagem_consumo_kg, 49.5, 'os 50 que saíram');
    proximo(ficou.consumo_total_lote_periodo_kg, 280.5, 'os 70 que ficaram: 330 − 49,5');
    assert.equal(Number((await eventoDb(l2.evento.id)).quantidade_total_kg), 300, 'o lançamento seguinte não muda de quantidade');
  });
});

describe('D-PROD-440 — tenant e app antigo', () => {
  test('T4-08 isolamento por cliente: a movimentação de um cliente não toca o cocho do outro (nem citando a área dele)', async () => {
    const x = await cenario();
    const y = await cenario();
    const mx = await montarM1(x);
    // Y lança no próprio cocho citando a área de X (id de outro tenant) e o próprio grupo.
    const gy = await entrada(y, { area: y.A, cabecas: 40, nome: 'BOIS Y' });
    const ly = ok(await chamar('POST', COMANDO, y.token, {
      operation_id: op('lanc'),
      evento: {
        empresa_id: y.e.id, ponto_suplementacao_id: y.ponto, ponto_nome: 'Cocho Y', area_id: x.A.id, area_ids: [x.A.id], data_lancamento: D[0],
        produto: 'Proteinado', quantidade_total_kg: 200, sobra_kg: 0, dias_periodo: null, consumo_diario_grupo_kg: null, total_cabecas_afetadas: 40,
      },
      lotes: [{ empresa_id: y.e.id, posicao_id: gy.posicao.id, lote_id: null, lote_nome: 'Y', data_lancamento: D[0], percentual_consumo_lote: 1, cabecas_na_area: 40, consumo_esperado_pv_lote_kg: 13.2 }],
    }));
    const linhasY = await linhasDoEvento(y, ly.evento.id, { canceladas: true });
    const eventoY = await eventoDb(ly.evento.id);

    await transferir(x, { posicao: mx.posA, cabecas: 120, destino: x.B, dia: D[3] });
    assert.equal((await linhasDoEvento(x, mx.evento.id))[0].passagem_fim, 'saiu', 'o cocho de X fecha a passagem');
    assert.deepEqual(await linhasDoEvento(y, ly.evento.id, { canceladas: true }), linhasY, 'as linhas de Y não mudam');
    assert.deepEqual(await eventoDb(ly.evento.id), eventoY, 'o evento de Y não muda');
    assert.equal((await prisma().suplementacaoLote.findMany({ where: { cliente_id: y.c } })).filter((l) => l.dados?.suplementacao_evento_id === mx.evento.id).length, 0);
    // E Y não lê nem a lista de eventos de X.
    const listaY = ok(await chamar('GET', `/suplementacao-eventos?empresa_id=${y.e.id}`, y.token), 200);
    const itens = Array.isArray(listaY) ? listaY : listaY.items ?? listaY.itens ?? [];
    assert.ok(!itens.some((i) => i.id === mx.evento.id));
  });

  test('T4-09 PATCH de fechamento com fechado_por_tipo movimentacao_gado (app antigo) → 409 "Atualize o app"; o ciclo continua aberto', async () => {
    const x = await cenario();
    const m = await montarM1(x);
    await transferir(x, { posicao: m.posA, cabecas: 120, destino: x.B, dia: D[3] });
    const antes = await eventoDb(m.evento.id);
    const r = await chamar('PATCH', `/suplementacao-eventos/${m.evento.id}`, x.token, {
      sobra_kg: 301.2, dias_periodo: 3, consumo_diario_grupo_kg: 39.6, fechado_por_tipo: 'movimentacao_gado',
    });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(motivo(r), 'app_desatualizado');
    assert.match(r.json().message ?? r.body, /Atualize o app/);
    assert.deepEqual(await eventoDb(m.evento.id), antes, 'nada gravado no cocho');
    assert.equal((await prisma().posicaoRebanho.findUnique({ where: { id: m.posA.id } })).quantidade_cabecas, 0, 'a movimentação já gravada continua');
  });
});

describe('D-PROD-440 — leitores das linhas', () => {
  test('T4-11 lançamento atrasado com saída parcial já gravada: o cancelamento conta só as linhas do lançamento', async () => {
    const x = await cenario();
    const a = await entrada(x, { area: x.A, cabecas: 120, nome: 'BOIS' });
    // A saída parcial (50 de 120 no dia 3) é gravada ANTES do lançamento do dia 0 (lançamento atrasado).
    await transferir(x, { posicao: a.posicao, cabecas: 50, destino: x.B, dia: D[3] });
    const l = ok(await lancar(x, { data: D[0], kg: 420, evento: { sobra_kg: 0 }, grupos: [{ posicao: a.posicao, cabecas: 120, esperadoKgDia: 39.6 }] }));
    const linhas = await linhasDoEvento(x, l.evento.id);
    assert.equal(linhas.length, 2, JSON.stringify(linhas));
    const doLancamento = linhas.find((p) => p.passagem_chave === `l:${p.id}`);
    const saiu = linhas.find((p) => p.passagem_chave !== `l:${p.id}`);
    // A linha do lançamento guarda as 120 cabeças lançadas; a passagem dela tem as 70 que ficaram.
    assert.deepEqual([doLancamento.cabecas_na_area, doLancamento.passagem_cabecas, saiu.cabecas_na_area], [120, 70, 50]);

    const r = await chamar('POST', `/suplementacao-eventos/${l.evento.id}/cancelamento`, x.token, { empresa_id: x.e.id, operation_id: op('canc'), motivo: 'lançado por engano' });
    assert.ok(r.statusCode === 200 || r.statusCode === 201, r.body);
    assert.equal((await eventoDb(l.evento.id)).situacao, 'cancelado');
    assert.equal((await linhasDoEvento(x, l.evento.id)).length, 0, 'as linhas do lançamento cancelado saem');
  });
});
