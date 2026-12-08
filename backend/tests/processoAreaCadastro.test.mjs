/**
 * ATIVIDADES-C — Processo na área (um Modelo de processo aplicado num pasto), contra PostgreSQL real e HTTP
 * autenticado (`app.inject`).
 *
 * - o exemplo do proprietário: Reforma completa de pastagem começando em 05/01/2027 → datas previstas, fim previsto
 *   24/02/2027 e próxima etapa Dessecação em 05/01/2027;
 * - 3 áreas → 3 processos; 1 área inválida → nenhum (mesma transação);
 * - só 1 processo ABERTO por área (serviço e índice único parcial do banco); depois de cancelar, aceita outro;
 * - modelo inativo, sem etapa ou com tipo inativo → 422 dizendo o motivo/a etapa;
 * - área incompatível, inativa ou de outro cliente → 422 dizendo QUAL área;
 * - área trabalhada 0, negativa ou maior que o pasto → 422;
 * - editar o modelo não muda o processo; mudar a data de início recalcula as datas;
 * - cancelar sem motivo → 422; cancelado não é editado;
 * - excluir leva as etapas (CASCADE); modelo e área com processo → DELETE_BLOCKED;
 * - isolamento por cliente e por empresa.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, garantirEmpresaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { areaServeParaModelo } from '../src/modules/processosArea/processoAreaService.js';
import { comRelogioDeTeste } from '../src/modules/rebanhoLedger/rebanhoLedgerTempo.js';

/** @type {import('fastify').FastifyInstance} */
let app;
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

const EXEMPLO = Object.freeze([
  ['Dessecação', 0],
  ['Calagem', 15],
  ['Gradagem pesada', 15],
  ['Gradagem niveladora', 15],
  ['Adubação', 5],
  ['Semeadura de capim', 0],
  ['Vedação do pasto', 0],
]);

let sequencia = 0;

const tenant = async () => {
  const { credenciais, cliente } = await criarTenant();
  const { corpo } = await autenticarNoApp(app, credenciais);
  const token = corpo.token;
  const prisma = getPrismaClient();
  /** @param {string} method @param {string} url @param {unknown} [payload] */
  const req = (method, url, payload) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  let grupoId = '';
  /** @param {string} nome @param {string} [valePara] */
  const tipo = async (nome, valePara = 'PASTAGEM') => {
    if (!grupoId) {
      const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Preparo de solo' });
      assert.equal(g.statusCode, 201, g.body);
      grupoId = g.json().id;
    }
    const r = await req('POST', '/tipos-atividade', { nome, grupo_atividade_id: grupoId, vale_para: valePara });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  /** @type {Map<string, string>} */
  const setores = new Map();
  /**
   * @param {string} nome
   * @param {{empresa?: string, tamanho?: number, tipo_cultura?: string, ativo?: boolean}} [opcoes]
   */
  const area = async (nome, { empresa = 'emp-a', tamanho = 10, tipo_cultura = 'Pastagem', ativo = true } = {}) => {
    const empresaId = `${empresa}-${cliente.id}`.slice(0, 64);
    await garantirEmpresaDeTeste(prisma, cliente.id, empresaId);
    let setorId = setores.get(empresaId);
    if (!setorId) {
      sequencia += 1;
      const setor = await prisma.setor.create({ data: { cliente_id: cliente.id, empresa_id: empresaId, numero_setor: `ST-${sequencia}`, nome: `SETOR ${empresa.toUpperCase()}` } });
      setorId = setor.id;
      setores.set(empresaId, setorId);
    }
    sequencia += 1;
    return prisma.areaPastagem.create({
      data: { cliente_id: cliente.id, empresa_id: empresaId, setor_id: setorId, setor_nome: `SETOR ${empresa.toUpperCase()}`, numero_area: `PT-${sequencia}`, nome, tamanho_hectares: tamanho, tipo_cultura, ativo },
      select: { id: true, nome: true, empresa_id: true },
    });
  };
  return { req, tipo, area, clienteId: cliente.id };
};

/** @param {Awaited<ReturnType<typeof tenant>>} t @param {{valePara?: string, nome?: string}} [opcoes] */
const criarModelo = async (t, { valePara = 'PASTAGEM', nome = 'Reforma completa de pastagem' } = {}) => {
  const tipos = [];
  for (const [nomeTipo] of EXEMPLO) tipos.push(await t.tipo(`${nomeTipo} ${nome}`.slice(0, 200), valePara === 'LAVOURA' ? 'LAVOURA' : 'AMBOS'));
  const etapas = EXEMPLO.map(([, dias], i) => ({ tipo_atividade_id: tipos[i].id, dias_apos_anterior: dias }));
  const r = await t.req('POST', '/modelos-processo', { nome, vale_para: valePara, etapas });
  assert.equal(r.statusCode, 201, r.body);
  return { modelo: r.json(), tipos };
};

/** @param {Awaited<ReturnType<typeof tenant>>} t @param {Record<string, unknown>} corpo */
const aplicar = (t, corpo) => t.req('POST', '/processos-area', corpo);

const contarNoBanco = async (clienteId) => ({
  processos: await getPrismaClient().processoArea.count({ where: { cliente_id: clienteId } }),
  etapas: await getPrismaClient().processoAreaEtapa.count({ where: { cliente_id: clienteId } }),
});

describe('ATIVIDADES-C — uso compatível da área', () => {
  test('pastagem aceita PASTAGEM e AMBOS; agricultura aceita LAVOURA e AMBOS; reserva, APP e infraestrutura nada', () => {
    const vp = ['PASTAGEM', 'LAVOURA', 'AMBOS'];
    assert.deepEqual(
      ['Pastagem', 'Agricultura', 'Reserva', 'APP', 'Infraestrutura', null].map((c) => vp.map((v) => areaServeParaModelo(c, v))),
      [[true, false, true], [false, true, true], [false, false, false], [false, false, false], [false, false, false], [true, false, true]],
    );
  });
});

describe('ATIVIDADES-C — Processo na área', () => {
  test('GET sem token → 401', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/processos-area' })).statusCode, 401);
  });

  // ATIVIDADES-D: o andamento usa o hoje da fazenda; aqui o hoje é o dia do início (nada atrasado).
  test('o exemplo do proprietário: Reforma completa de pastagem começando em 05/01/2027', () => comRelogioDeTeste('2027-01-05T15:00:00.000Z', async () => {
    const t = await tenant();
    const { modelo } = await criarModelo(t);
    const pasto = await t.area('Pasto 1', { tamanho: 12.5 });
    const r = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-01-05', observacao: 'primeira reforma' });
    assert.equal(r.statusCode, 201, r.body);
    const [p] = r.json();
    assert.deepEqual(
      [p.area_nome, p.setor_nome, p.modelo_processo_nome, p.data_inicio, p.area_trabalhada_ha, p.situacao, p.observacao, p.empresa_id],
      ['Pasto 1', 'SETOR EMP-A', 'REFORMA COMPLETA DE PASTAGEM', '2027-01-05', 12.5, 'ABERTO', 'PRIMEIRA REFORMA', pasto.empresa_id],
    );
    assert.deepEqual(
      p.etapas.map((e) => [e.ordem, e.dias_apos_anterior, e.data_prevista]),
      [
        [1, 0, '2027-01-05'],
        [2, 15, '2027-01-20'],
        [3, 15, '2027-02-04'],
        [4, 15, '2027-02-19'],
        [5, 5, '2027-02-24'],
        [6, 0, '2027-02-24'],
        [7, 0, '2027-02-24'],
      ],
    );
    assert.match(p.etapas[0].tipo_atividade_nome, /^DESSECAÇÃO/);
    assert.equal(p.fim_previsto, '2027-02-24');
    assert.deepEqual([p.proxima_etapa.ordem, p.proxima_etapa.data_prevista], [1, '2027-01-05']);
    assert.match(p.proxima_etapa.tipo_atividade_nome, /^DESSECAÇÃO/);
    const lista = (await t.req('GET', '/processos-area')).json();
    assert.equal(lista.length, 1);
    assert.equal(lista[0].fim_previsto, '2027-02-24');
    // Datas previstas não são gravadas: a etapa só tem a cópia (ordem, tipo, dias, observação).
    assert.deepEqual(await contarNoBanco(t.clienteId), { processos: 1, etapas: 7 });
  }));

  test('3 áreas → 3 processos; 1 área inválida no meio → nenhum, e a recusa diz qual área', async () => {
    const t = await tenant();
    const { modelo } = await criarModelo(t);
    const [a, b, c] = [await t.area('A1'), await t.area('A2'), await t.area('A3')];
    const r = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [a.id, b.id, c.id], data_inicio: '2027-01-05' });
    assert.equal(r.statusCode, 201, r.body);
    assert.deepEqual(r.json().map((p) => [p.area_nome, p.area_trabalhada_ha]), [['A1', 10], ['A2', 10], ['A3', 10]]);
    assert.deepEqual(await contarNoBanco(t.clienteId), { processos: 3, etapas: 21 });

    const t2 = await tenant();
    const { modelo: m2 } = await criarModelo(t2);
    const ok1 = await t2.area('B1');
    const ruim = await t2.area('RESERVA LEGAL', { tipo_cultura: 'Reserva' });
    const ok2 = await t2.area('B3');
    const r2 = await aplicar(t2, { modelo_processo_id: m2.id, area_ids: [ok1.id, ruim.id, ok2.id], data_inicio: '2027-01-05' });
    assert.equal(r2.statusCode, 422, r2.body);
    assert.deepEqual([r2.json().code, r2.json().reason, r2.json().details.area], ['PROCESSO_AREA_INVALIDO', 'area_incompativel', 'RESERVA LEGAL']);
    assert.match(r2.json().message, /área RESERVA LEGAL: .*nada foi gravado/);
    assert.deepEqual(await contarNoBanco(t2.clienteId), { processos: 0, etapas: 0 });
  });

  test('segundo processo ABERTO na mesma área → 409 dizendo qual está aberto; depois de cancelar, aceita', async () => {
    const t = await tenant();
    const { modelo } = await criarModelo(t);
    const pasto = await t.area('Pasto 1');
    const primeiro = (await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-01-05' })).json()[0];
    const r = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-03-01' });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'PROCESSO_AREA_ABERTO_CONFLITO');
    assert.match(r.json().message, /a área Pasto 1 já tem planejamento aberto: REFORMA COMPLETA DE PASTAGEM, início 05\/01\/2027/);
    assert.equal(r.json().details.processo_id, primeiro.id);

    // O banco também segura (índice único parcial), mesmo sem passar pelo serviço.
    await assert.rejects(
      getPrismaClient().processoArea.create({
        data: {
          cliente_id: t.clienteId, empresa_id: pasto.empresa_id, area_id: pasto.id, area_nome: 'x', modelo_processo_id: modelo.id,
          modelo_processo_nome: 'x', data_inicio: new Date('2027-04-01T00:00:00Z'), area_trabalhada_ha: 1,
        },
      }),
      (erro) => /** @type {any} */ (erro).code === 'P2002',
    );

    const c = await t.req('POST', `/processos-area/${primeiro.id}/cancelar`, { motivo: 'chuva atrasou' });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual([c.json().situacao, c.json().motivo_cancelamento, c.json().proxima_etapa], ['CANCELADO', 'CHUVA ATRASOU', null]);
    const depois = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-03-01' });
    assert.equal(depois.statusCode, 201, depois.body);
  });

  test('modelo inativo, sem etapa e com tipo inativo → 422 com o motivo e a etapa', async () => {
    const t = await tenant();
    const { modelo, tipos } = await criarModelo(t);
    const pasto = await t.area('Pasto 1');
    const corpo = { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-01-05' };

    assert.equal((await t.req('PATCH', `/tipos-atividade/${tipos[2].id}`, { ativo: false })).statusCode, 200);
    const tipoInativo = await aplicar(t, corpo);
    assert.equal(tipoInativo.statusCode, 422, tipoInativo.body);
    assert.deepEqual([tipoInativo.json().reason, tipoInativo.json().details.etapa], ['tipo_inativo', 3]);
    assert.match(tipoInativo.json().message, /^etapa 3: o tipo de atividade está inativo/);
    assert.equal((await t.req('PATCH', `/tipos-atividade/${tipos[2].id}`, { ativo: true })).statusCode, 200);

    assert.equal((await t.req('PATCH', `/modelos-processo/${modelo.id}`, { ativo: false })).statusCode, 200);
    const inativo = await aplicar(t, corpo);
    assert.deepEqual([inativo.statusCode, inativo.json().reason], [422, 'modelo_inativo']);
    assert.equal((await t.req('PATCH', `/modelos-processo/${modelo.id}`, { ativo: true })).statusCode, 200);

    // Sem etapa: só por fora da API (a API não grava modelo sem etapa).
    await getPrismaClient().modeloProcessoEtapa.deleteMany({ where: { cliente_id: t.clienteId, modelo_processo_id: modelo.id } });
    const semEtapa = await aplicar(t, corpo);
    assert.deepEqual([semEtapa.statusCode, semEtapa.json().reason], [422, 'modelo_sem_etapas']);
    assert.deepEqual(await contarNoBanco(t.clienteId), { processos: 0, etapas: 0 });
  });

  test('área incompatível, inativa, de outro cliente ou de outra fazenda → 422 dizendo qual', async () => {
    const t = await tenant();
    const { modelo } = await criarModelo(t);
    const { modelo: lavoura } = await criarModelo(t, { valePara: 'LAVOURA', nome: 'Plantio de soja' });
    const pasto = await t.area('Pasto 1');
    const roca = await t.area('Roça 1', { tipo_cultura: 'Agricultura' });
    const inativa = await t.area('Pasto velho', { ativo: false });
    const outraFazenda = await t.area('Pasto B', { empresa: 'emp-b' });
    const outro = await tenant();
    const alheia = await outro.area('Pasto alheio');

    const casos = [
      [{ modelo_processo_id: modelo.id, area_ids: [roca.id] }, 'area_incompativel', 'Roça 1'],
      [{ modelo_processo_id: lavoura.id, area_ids: [pasto.id] }, 'area_incompativel', 'Pasto 1'],
      [{ modelo_processo_id: modelo.id, area_ids: [inativa.id] }, 'area_inativa', 'Pasto velho'],
      [{ modelo_processo_id: modelo.id, area_ids: [pasto.id, outraFazenda.id] }, 'area_outra_empresa', 'Pasto B'],
    ];
    for (const [corpo, reason, nome] of casos) {
      const r = await aplicar(t, { ...corpo, data_inicio: '2027-01-05' });
      assert.equal(r.statusCode, 422, r.body);
      assert.deepEqual([r.json().reason, r.json().details.area], [reason, nome]);
    }
    const r = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [alheia.id], data_inicio: '2027-01-05' });
    assert.deepEqual([r.statusCode, r.json().reason, r.json().details.area_id], [422, 'area_nao_encontrada', alheia.id]);
    // Modelo de outro cliente: não encontrado (sem oráculo).
    const { modelo: alheio } = await criarModelo(outro);
    const m = await aplicar(t, { modelo_processo_id: alheio.id, area_ids: [pasto.id], data_inicio: '2027-01-05' });
    assert.deepEqual([m.statusCode, m.json().reason], [422, 'modelo_nao_encontrado']);
    // Lavoura na roça passa.
    assert.equal((await aplicar(t, { modelo_processo_id: lavoura.id, area_ids: [roca.id], data_inicio: '2027-01-05' })).statusCode, 201);
    assert.deepEqual(await contarNoBanco(t.clienteId), { processos: 1, etapas: 7 });
  });

  test('área trabalhada 0, negativa ou maior que o pasto → 422; com várias áreas não se informa', async () => {
    const t = await tenant();
    const { modelo } = await criarModelo(t);
    const pasto = await t.area('Pasto 1', { tamanho: 8 });
    const outro = await t.area('Pasto 2');
    for (const valor of [0, -1, 8.0001]) {
      const r = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-01-05', area_trabalhada_ha: valor });
      assert.deepEqual([r.statusCode, r.json().reason, r.json().details.area], [422, 'area_trabalhada_invalida', 'Pasto 1'], String(valor));
    }
    const varias = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id, outro.id], data_inicio: '2027-01-05', area_trabalhada_ha: 3 });
    assert.deepEqual([varias.statusCode, varias.json().reason], [422, 'area_trabalhada_varias']);
    const ok = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-01-05', area_trabalhada_ha: 8 });
    assert.equal(ok.statusCode, 201, ok.body);
    const id = ok.json()[0].id;
    for (const valor of [0, -2, 9]) {
      const e = await t.req('PATCH', `/processos-area/${id}`, { area_trabalhada_ha: valor });
      assert.deepEqual([e.statusCode, e.json().reason], [422, 'area_trabalhada_invalida'], String(valor));
    }
    const e = await t.req('PATCH', `/processos-area/${id}`, { area_trabalhada_ha: 4.25 });
    assert.deepEqual([e.statusCode, e.json().area_trabalhada_ha], [200, 4.25]);
  });

  test('data de início: inválida → 400; passada e futura valem', async () => {
    const t = await tenant();
    const { modelo } = await criarModelo(t);
    const [a, b] = [await t.area('P1'), await t.area('P2')];
    for (const data of ['2027-02-30', '05/01/2027', '2027-1-5', '']) {
      const r = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [a.id], data_inicio: data });
      assert.equal(r.statusCode, 400, `${data} ${r.body}`);
    }
    assert.equal((await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [a.id], data_inicio: '2020-01-31' })).statusCode, 201);
    const r = await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [b.id], data_inicio: '2030-12-25' });
    assert.equal(r.statusCode, 201);
    assert.deepEqual(r.json()[0].etapas.map((e) => e.data_prevista).slice(0, 3), ['2030-12-25', '2031-01-09', '2031-01-24']);
  });

  // ATIVIDADES-D: o andamento usa o hoje da fazenda; aqui o hoje é o dia do início (nada atrasado).
  test('editar o modelo não muda o processo; mudar a data de início recalcula as datas', () => comRelogioDeTeste('2027-01-31T15:00:00.000Z', async () => {
    const t = await tenant();
    const { modelo, tipos } = await criarModelo(t);
    const pasto = await t.area('Pasto 1');
    const [p] = (await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-01-31' })).json();
    assert.equal(p.etapas[1].data_prevista, '2027-02-15');

    const nova = await t.req('PATCH', `/modelos-processo/${modelo.id}`, {
      nome: 'Reforma rápida',
      etapas: [{ tipo_atividade_id: tipos[0].id }, { tipo_atividade_id: tipos[4].id, dias_apos_anterior: 2 }],
    });
    assert.equal(nova.statusCode, 200, nova.body);
    const [mesmo] = (await t.req('GET', '/processos-area')).json();
    assert.deepEqual([mesmo.modelo_processo_nome, mesmo.quantidade_etapas, mesmo.fim_previsto], ['REFORMA COMPLETA DE PASTAGEM', 7, '2027-03-22']);

    const e = await t.req('PATCH', `/processos-area/${p.id}`, { data_inicio: '2027-12-25', observacao: 'nova data' });
    assert.equal(e.statusCode, 200, e.body);
    assert.deepEqual(
      e.json().etapas.map((x) => x.data_prevista),
      ['2027-12-25', '2028-01-09', '2028-01-24', '2028-02-08', '2028-02-13', '2028-02-13', '2028-02-13'],
    );
    assert.deepEqual([e.json().fim_previsto, e.json().observacao], ['2028-02-13', 'NOVA DATA']);
    // Só data de início, área trabalhada e observação mudam.
    assert.equal((await t.req('PATCH', `/processos-area/${p.id}`, { situacao: 'CANCELADO' })).statusCode, 400);
    assert.equal((await t.req('PATCH', `/processos-area/${p.id}`, { modelo_processo_id: modelo.id })).statusCode, 400);
  }));

  test('cancelar sem motivo → 422; cancelado não é editado nem cancelado de novo', async () => {
    const t = await tenant();
    const { modelo } = await criarModelo(t);
    const pasto = await t.area('Pasto 1');
    const [p] = (await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-01-05' })).json();
    for (const motivo of ['', '   ', null]) {
      const r = await t.req('POST', `/processos-area/${p.id}/cancelar`, { motivo });
      assert.deepEqual([r.statusCode, r.json().reason], [422, 'motivo_obrigatorio'], String(motivo));
    }
    assert.equal((await t.req('POST', `/processos-area/${p.id}/cancelar`, {})).statusCode, 400);
    assert.equal((await t.req('POST', `/processos-area/${p.id}/cancelar`, { motivo: 'mudou o plano' })).statusCode, 200);
    const e = await t.req('PATCH', `/processos-area/${p.id}`, { observacao: 'x' });
    assert.deepEqual([e.statusCode, e.json().reason], [422, 'cancelado']);
    const c = await t.req('POST', `/processos-area/${p.id}/cancelar`, { motivo: 'de novo' });
    assert.deepEqual([c.statusCode, c.json().reason], [422, 'cancelado']);
  });

  test('excluir leva as etapas; modelo e área com processo → DELETE_BLOCKED; sem processo, saem', async () => {
    const t = await tenant();
    const { modelo } = await criarModelo(t);
    const pasto = await t.area('Pasto 1');
    const [p] = (await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-01-05' })).json();

    const m = await t.req('DELETE', `/modelos-processo/${modelo.id}`);
    assert.deepEqual([m.statusCode, m.json().code], [409, 'MODELO_PROCESSO_DELETE_BLOCKED']);
    assert.match(m.json().message, /inative-o/);
    const a = await t.req('PATCH', `/areas-pastagem/${pasto.id}`, { ativo: false });
    assert.deepEqual([a.statusCode, a.json().code], [409, 'AREA_PASTAGEM_DELETE_BLOCKED']);
    // Inativar o modelo não mexe no processo.
    assert.equal((await t.req('PATCH', `/modelos-processo/${modelo.id}`, { ativo: false })).statusCode, 200);
    assert.equal((await t.req('GET', '/processos-area')).json()[0].situacao, 'ABERTO');

    assert.equal((await t.req('DELETE', `/processos-area/${p.id}`)).statusCode, 204);
    assert.deepEqual(await contarNoBanco(t.clienteId), { processos: 0, etapas: 0 });
    assert.equal((await t.req('DELETE', `/processos-area/${p.id}`)).statusCode, 404);
    assert.equal((await t.req('PATCH', `/areas-pastagem/${pasto.id}`, { ativo: false })).statusCode, 200);
    assert.equal((await t.req('DELETE', `/modelos-processo/${modelo.id}`)).statusCode, 204);
  });

  test('isolamento por cliente e por fazenda', async () => {
    const t = await tenant();
    const { modelo } = await criarModelo(t);
    const a = await t.area('Pasto A');
    const b = await t.area('Pasto B', { empresa: 'emp-b' });
    const [pa] = (await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [a.id], data_inicio: '2027-01-05' })).json();
    const [pb] = (await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [b.id], data_inicio: '2027-01-05' })).json();
    assert.equal(pb.empresa_id, b.empresa_id);
    assert.deepEqual((await t.req('GET', `/processos-area?empresa_id=${encodeURIComponent(a.empresa_id)}`)).json().map((x) => x.id), [pa.id]);
    assert.deepEqual((await t.req('GET', `/processos-area?empresa_id=${encodeURIComponent(b.empresa_id)}`)).json().map((x) => x.id), [pb.id]);
    assert.equal((await t.req('GET', '/processos-area')).json().length, 2);
    // empresa_id no corpo não é aceito: a fazenda vem da área.
    assert.equal((await aplicar(t, { modelo_processo_id: modelo.id, area_ids: [a.id], data_inicio: '2027-01-05', empresa_id: b.empresa_id })).statusCode, 400);

    const outro = await tenant();
    assert.deepEqual((await outro.req('GET', '/processos-area')).json(), []);
    for (const [metodo, url, corpo] of [
      ['PATCH', `/processos-area/${pa.id}`, { observacao: 'x' }],
      ['POST', `/processos-area/${pa.id}/cancelar`, { motivo: 'x' }],
      ['DELETE', `/processos-area/${pa.id}`, undefined],
    ]) {
      const r = await outro.req(metodo, url, corpo);
      assert.deepEqual([r.statusCode, r.json().code], [404, 'PROCESSO_AREA_NOT_FOUND'], `${metodo} ${url}`);
    }
    assert.deepEqual(await contarNoBanco(t.clienteId), { processos: 2, etapas: 14 });
  });
});
