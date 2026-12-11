/**
 * ATIVIDADES-D — Lançar a etapa (apontamento do dia), contra PostgreSQL real e HTTP autenticado (`app.inject`).
 *
 * - os dois cenários do proprietário (Reforma completa de pastagem, início 05/01/2027) devolvem as datas da tabela;
 * - 60 ha em 3 apontamentos de 20: EM_ANDAMENTO, EM_ANDAMENTO, FEITA no terceiro com "terminou";
 * - soma em ha acima da área trabalhada recusa dizendo quanto falta; data futura e antes do início recusam;
 * - segundo concluinte e concluinte com data menor recusam;
 * - excluir o concluinte → EM_ANDAMENTO; excluir o único → PENDENTE;
 * - pular com apontamento / sem motivo recusa; desfazer pulo → PENDENTE;
 * - última etapa feita → CONCLUIDO e a área aceita processo novo; todas puladas → continua ABERTO;
 * - reabrir etapa de processo CONCLUIDO com outro processo aberto na área recusa dizendo qual;
 * - CANCELADO recusa tudo; excluir processo com apontamento → DELETE_BLOCKED;
 * - editar processo: início depois do primeiro apontamento e área menor que o já lançado recusam;
 * - usuário e empresa vêm da sessão e do processo; isolamento por cliente e por empresa;
 * - etapas criadas antes (fatia C, situação vazia no banco) aparecem como PENDENTE.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, garantirEmpresaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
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

/** [nome, dias depois da anterior, medido em] */
const REFORMA = Object.freeze([
  ['Dessecação', 0, 'HA'],
  ['Calagem', 15, 'HA'],
  ['Gradagem pesada', 15, 'HA'],
  ['Gradagem niveladora', 15, 'HA'],
  ['Adubação', 5, 'HA'],
  ['Semeadura de capim', 0, 'HA'],
  ['Vedação do pasto', 0, 'UNIDADE'],
]);

let sequencia = 0;

const tenant = async () => {
  const { credenciais, cliente, usuario } = await criarTenant();
  const { corpo } = await autenticarNoApp(app, credenciais);
  const token = corpo.token;
  const prisma = getPrismaClient();
  /** @param {string} method @param {string} url @param {unknown} [payload] */
  const req = (method, url, payload) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  let grupoId = '';
  /** @param {string} nome @param {string} medidoEm */
  const tipo = async (nome, medidoEm) => {
    if (!grupoId) {
      const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Preparo de solo' });
      assert.equal(g.statusCode, 201, g.body);
      grupoId = g.json().id;
    }
    const r = await req('POST', '/tipos-atividade', { nome, grupo_atividade_id: grupoId, vale_para: 'AMBOS', medido_em: medidoEm });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  /** @type {Map<string, string>} */
  const setores = new Map();
  /** @param {string} nome @param {{empresa?: string, tamanho?: number}} [opcoes] */
  const area = async (nome, { empresa = 'emp-a', tamanho = 60 } = {}) => {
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
      data: { cliente_id: cliente.id, empresa_id: empresaId, setor_id: setorId, setor_nome: 'SETOR', numero_area: `PT-${sequencia}`, nome, tamanho_hectares: tamanho, tipo_cultura: 'Pastagem', ativo: true },
      select: { id: true, nome: true, empresa_id: true },
    });
  };
  let modeloId = '';
  /** Aplica a Reforma completa de pastagem na área e devolve o processo público. */
  const processo = async (areaId, dataInicio = '2027-01-05') => {
    if (!modeloId) {
      const tipos = [];
      for (const [nome, , medido] of REFORMA) tipos.push(await tipo(nome, medido));
      const etapas = REFORMA.map(([, dias], i) => ({ tipo_atividade_id: tipos[i].id, dias_apos_anterior: dias }));
      const m = await req('POST', '/modelos-processo', { nome: 'Reforma completa de pastagem', vale_para: 'PASTAGEM', etapas });
      assert.equal(m.statusCode, 201, m.body);
      modeloId = m.json().id;
    }
    const r = await req('POST', '/processos-area', { modelo_processo_id: modeloId, area_ids: [areaId], data_inicio: dataInicio });
    assert.equal(r.statusCode, 201, r.body);
    return r.json()[0];
  };
  return { req, area, processo, clienteId: cliente.id, usuario };
};

/** @param {any} t @param {any} p @param {number} ordem @param {Record<string, unknown>} corpo */
const lancar = (t, p, ordem, corpo) => t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[ordem - 1].id}/apontamentos`, corpo);
/** @param {any} r */
const ok = (r, status = 200) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
/** @param {any} r @param {number} status @param {string} reason */
const recusa = (r, status, reason) => {
  assert.equal(r.statusCode, status, r.body);
  if (reason) assert.equal(r.json().reason ?? r.json().details?.reason, reason, r.body);
  return r.json();
};
/** @param {any} p */
const situacoes = (p) => p.etapas.map((e) => e.situacao);

describe('ATIVIDADES-D — os dois cenários do proprietário', () => {
  test('cenário 1: Dessecação terminou em 08/01/2027; hoje = 08/01/2027', () =>
    comRelogioDeTeste('2027-01-08T15:00:00.000Z', async () => {
      const t = await tenant();
      const p = await t.processo((await t.area('Pasto 1')).id);
      const depois = ok(await lancar(t, p, 1, { data: '2027-01-08', quantidade: 60, concluiu_etapa: true }), 201);
      assert.deepEqual(
        depois.etapas.map((e) => [e.ordem, e.situacao, e.situacao === 'FEITA' ? e.data_conclusao : e.data_prevista]),
        [
          [1, 'FEITA', '2027-01-08'],
          [2, 'PENDENTE', '2027-01-23'],
          [3, 'PENDENTE', '2027-02-07'],
          [4, 'PENDENTE', '2027-02-22'],
          [5, 'PENDENTE', '2027-02-27'],
          [6, 'PENDENTE', '2027-02-27'],
          [7, 'PENDENTE', '2027-02-27'],
        ],
      );
      assert.equal(depois.hoje, '2027-01-08');
      assert.deepEqual([depois.proxima_etapa.ordem, depois.proxima_etapa.data_prevista], [2, '2027-01-23']);
      assert.match(depois.proxima_etapa.tipo_atividade_nome, /^CALAGEM/);
      assert.equal(depois.fim_previsto, '2027-02-27');
      assert.equal(depois.atraso_dias, 0);
      assert.ok(depois.etapas.every((e) => e.atraso_dias === null));
    }));

  test('cenário 2: Calagem ainda não feita; hoje = 30/01/2027 (a atrasada empurra as seguintes)', async () => {
    const t = await tenant();
    const p = await comRelogioDeTeste('2027-01-08T15:00:00.000Z', async () => {
      const novo = await t.processo((await t.area('Pasto 1')).id);
      ok(await lancar(t, novo, 1, { data: '2027-01-08', quantidade: 60, concluiu_etapa: true }), 201);
      return novo;
    });
    await comRelogioDeTeste('2027-01-30T15:00:00.000Z', async () => {
      const [lido] = ok(await t.req('GET', '/processos-area'));
      assert.equal(lido.id, p.id);
      assert.deepEqual(
        lido.etapas.slice(1).map((e) => [e.ordem, e.situacao, e.data_prevista, e.atraso_dias]),
        [
          [2, 'PENDENTE', '2027-01-23', 7],
          [3, 'PENDENTE', '2027-02-14', null],
          [4, 'PENDENTE', '2027-03-01', null],
          [5, 'PENDENTE', '2027-03-06', null],
          [6, 'PENDENTE', '2027-03-06', null],
          [7, 'PENDENTE', '2027-03-06', null],
        ],
      );
      assert.equal(lido.fim_previsto, '2027-03-06');
      assert.equal(lido.atraso_dias, 7);
      assert.deepEqual([lido.proxima_etapa.ordem, lido.proxima_etapa.atraso_dias], [2, 7]);
    });
  });
});

describe('ATIVIDADES-D — apontamento e situação da etapa', () => {
  test('etapas criadas antes aparecem PENDENTE; 60 ha em 3 de 20: EM_ANDAMENTO, EM_ANDAMENTO, FEITA', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    assert.ok(situacoes(p).every((s) => s === 'PENDENTE'));
    assert.deepEqual([p.etapas[0].pode, p.etapas[0].falta_ha, p.etapas[0].medido_em], [{ lancar: true, pular: true, reabrir: false, desfazer_pulo: false }, 60, 'HA']);

    let r = ok(await lancar(t, p, 3, { data: '2027-02-01', quantidade: 20 }), 201);
    assert.equal(r.etapas[2].situacao, 'EM_ANDAMENTO');
    r = ok(await lancar(t, p, 3, { data: '2027-02-02', quantidade: 20, observacao: 'chuva à tarde' }), 201);
    assert.deepEqual([r.etapas[2].situacao, r.etapas[2].feito_total, r.etapas[2].falta_ha], ['EM_ANDAMENTO', 40, 20]);
    r = ok(await lancar(t, p, 3, { data: '2027-02-03', quantidade: 20, concluiu_etapa: true }), 201);
    assert.deepEqual([r.etapas[2].situacao, r.etapas[2].data_conclusao, r.etapas[2].feito_total, r.etapas[2].falta_ha], ['FEITA', '2027-02-03', 60, 0]);
    assert.deepEqual(r.etapas[2].apontamentos.map((a) => [a.data, a.quantidade, a.medido_em, a.concluiu_etapa, a.observacao]), [
      ['2027-02-01', 20, 'HA', false, null],
      ['2027-02-02', 20, 'HA', false, 'CHUVA À TARDE'],
      ['2027-02-03', 20, 'HA', true, null],
    ]);
    // Ordem livre: a etapa 3 foi lançada antes da 1; a próxima continua a 1.
    assert.equal(r.proxima_etapa.ordem, 1);
    assert.equal(r.situacao, 'ABERTO');
    // Etapa FEITA não recebe apontamento novo.
    recusa(await lancar(t, p, 3, { data: '2027-02-04', quantidade: 1 }), 422, 'etapa_feita');
    assert.equal(await getPrismaClient().apontamentoAtividade.count({ where: { cliente_id: t.clienteId } }), 3);
  });

  test('soma em ha acima da área trabalhada recusa dizendo quanto falta; outras unidades sem teto', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    ok(await lancar(t, p, 2, { data: '2027-02-01', quantidade: 40 }), 201);
    const e = recusa(await lancar(t, p, 2, { data: '2027-02-02', quantidade: 25 }), 422, 'quantidade_passou_area');
    assert.match(e.message, /etapa 2: a soma em ha passa da área trabalhada \(60 ha\): falta 20 ha/);
    assert.equal(e.details.falta_ha, 20);
    recusa(await lancar(t, p, 2, { data: '2027-02-02', quantidade: 0 }), 422, 'quantidade_invalida');
    recusa(await lancar(t, p, 2, { data: '2027-02-02', quantidade: -3 }), 422, 'quantidade_invalida');
    // Vedação do pasto é em UNIDADE: sem teto.
    const r = ok(await lancar(t, p, 7, { data: '2027-02-02', quantidade: 500 }), 201);
    assert.deepEqual([r.etapas[6].medido_em, r.etapas[6].feito_total, r.etapas[6].falta_ha], ['UNIDADE', 500, null]);
  });

  test('data futura recusa; data antes do início recusa pedindo para corrigir o início', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    const f = recusa(await lancar(t, p, 1, { data: '2027-06-16', quantidade: 1 }), 422, 'data_futura');
    assert.match(f.message, /16\/06\/2027 é depois de hoje \(15\/06\/2027\)/);
    const a = recusa(await lancar(t, p, 1, { data: '2027-01-04', quantidade: 1 }), 422, 'data_antes_inicio');
    assert.match(a.message, /corrija a data de início do planejamento/);
    ok(await lancar(t, p, 1, { data: '2027-06-15', quantidade: 1 }), 201);
  });

  test('segundo concluinte recusa; concluinte com data menor que outro recusa', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    ok(await lancar(t, p, 1, { data: '2027-01-10', quantidade: 10 }), 201);
    recusa(await lancar(t, p, 1, { data: '2027-01-09', quantidade: 10, concluiu_etapa: true }), 422, 'concluinte_nao_ultimo');
    const r = ok(await lancar(t, p, 1, { data: '2027-01-10', quantidade: 10, concluiu_etapa: true }), 201);
    const [, concluinte] = r.etapas[0].apontamentos;
    const [primeiro] = r.etapas[0].apontamentos;
    // Editar o outro para virar concluinte também → recusa; levar a data dele para depois do concluinte → recusa.
    recusa(await t.req('PATCH', `/processos-area/${p.id}/apontamentos/${primeiro.id}`, { concluiu_etapa: true }), 422, 'concluinte_duplicado');
    recusa(await t.req('PATCH', `/processos-area/${p.id}/apontamentos/${primeiro.id}`, { data: '2027-01-11' }), 422, 'concluinte_nao_ultimo');
    // Editar quantidade e observação do concluinte: ok, continua FEITA.
    const e = ok(await t.req('PATCH', `/processos-area/${p.id}/apontamentos/${concluinte.id}`, { quantidade: 15, observacao: 'acerto' }));
    assert.deepEqual([e.etapas[0].situacao, e.etapas[0].feito_total], ['FEITA', 25]);
    // Tirar o "terminou" pela edição → EM_ANDAMENTO.
    const s = ok(await t.req('PATCH', `/processos-area/${p.id}/apontamentos/${concluinte.id}`, { concluiu_etapa: false }));
    assert.deepEqual([s.etapas[0].situacao, s.etapas[0].data_conclusao], ['EM_ANDAMENTO', null]);
  });

  test('excluir o concluinte → EM_ANDAMENTO; excluir o único → PENDENTE; reabrir FEITA → EM_ANDAMENTO', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    ok(await lancar(t, p, 1, { data: '2027-01-06', quantidade: 30 }), 201);
    let r = ok(await lancar(t, p, 1, { data: '2027-01-07', quantidade: 30, concluiu_etapa: true }), 201);
    const [a1, a2] = r.etapas[0].apontamentos;
    r = ok(await t.req('DELETE', `/processos-area/${p.id}/apontamentos/${a2.id}`));
    assert.deepEqual([r.etapas[0].situacao, r.etapas[0].data_conclusao], ['EM_ANDAMENTO', null]);
    r = ok(await t.req('DELETE', `/processos-area/${p.id}/apontamentos/${a1.id}`));
    assert.equal(r.etapas[0].situacao, 'PENDENTE');
    recusa(await t.req('DELETE', `/processos-area/${p.id}/apontamentos/${a1.id}`), 404, '');

    r = ok(await lancar(t, p, 2, { data: '2027-01-20', quantidade: 60, concluiu_etapa: true }), 201);
    assert.equal(r.etapas[1].situacao, 'FEITA');
    recusa(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/reabrir`, {}), 422, 'etapa_nao_feita');
    r = ok(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[1].id}/reabrir`, {}));
    assert.deepEqual([r.etapas[1].situacao, r.etapas[1].apontamentos[0].concluiu_etapa], ['EM_ANDAMENTO', false]);
  });

  test('pular com apontamento recusa; pular sem motivo recusa; desfazer pulo → PENDENTE; pulada não conta os dias', () =>
    comRelogioDeTeste('2027-01-05T15:00:00.000Z', async () => {
      const t = await tenant();
      const p = await t.processo((await t.area('Pasto 1')).id);
      ok(await lancar(t, p, 1, { data: '2027-01-05', quantidade: 5 }), 201);
      recusa(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/pular`, { motivo: 'não precisa' }), 422, 'pular_nao_pendente');
      recusa(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[1].id}/pular`, { motivo: '  ' }), 422, 'motivo_pulo_obrigatorio');
      const r = ok(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[1].id}/pular`, { motivo: 'solo já corrigido' }));
      assert.deepEqual([r.etapas[1].situacao, r.etapas[1].motivo_pulo, r.etapas[1].pode], ['PULADA', 'SOLO JÁ CORRIGIDO', { lancar: false, pular: false, reabrir: false, desfazer_pulo: true }]);
      // Sem a Calagem (15 dias), a Gradagem pesada fica 15 dias depois da referência (hoje = início).
      assert.equal(r.etapas[2].data_prevista, '2027-01-20');
      recusa(await lancar(t, p, 2, { data: '2027-01-05', quantidade: 1 }), 422, 'etapa_pulada');
      recusa(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[2].id}/desfazer-pulo`, {}), 422, 'etapa_nao_pulada');
      const d = ok(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[1].id}/desfazer-pulo`, {}));
      assert.deepEqual([d.etapas[1].situacao, d.etapas[1].motivo_pulo], ['PENDENTE', null]);
    }));
});

describe('ATIVIDADES-D — conclusão e reabertura do processo', () => {
  /** Lança 60 ha (ou 1 un) concluindo cada etapa pedida, em dias seguidos a partir de 06/01/2027. */
  const concluirEtapas = async (t, p, ordens) => {
    let r = p;
    for (const ordem of ordens) {
      r = ok(await lancar(t, p, ordem, { data: `2027-01-${String(5 + ordem).padStart(2, '0')}`, quantidade: ordem === 7 ? 1 : 60, concluiu_etapa: true }), 201);
    }
    return r;
  };

  test('última etapa feita → CONCLUIDO na mesma transação, e a área aceita processo novo', async () => {
    const t = await tenant();
    const pasto = await t.area('Pasto 1');
    const p = await t.processo(pasto.id);
    let r = await concluirEtapas(t, p, [1, 2, 3, 4, 5]);
    r = ok(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[5].id}/pular`, { motivo: 'semeado junto com a adubação' }));
    assert.equal(r.situacao, 'ABERTO');
    r = await concluirEtapas(t, p, [7]);
    assert.deepEqual([r.situacao, r.proxima_etapa, r.atraso_dias, r.fim_previsto], ['CONCLUIDO', null, 0, '2027-01-12']);
    assert.deepEqual([r.pode_editar_apontamentos, r.pode_excluir_apontamentos], [false, true]);
    assert.equal((await getPrismaClient().processoArea.findUnique({ where: { cliente_id_id: { cliente_id: t.clienteId, id: p.id } } })).situacao, 'CONCLUIDO');
    // Concluído: não edita apontamento, não edita processo, não cancela.
    recusa(await t.req('PATCH', `/processos-area/${p.id}/apontamentos/${r.etapas[0].apontamentos[0].id}`, { quantidade: 50 }), 422, 'concluido');
    recusa(await t.req('PATCH', `/processos-area/${p.id}`, { observacao: 'x' }), 422, 'concluido');
    recusa(await t.req('POST', `/processos-area/${p.id}/cancelar`, { motivo: 'x' }), 422, 'concluido');
    // A área está livre: aceita outro processo.
    const novo = await t.processo(pasto.id, '2027-03-01');
    assert.equal(novo.situacao, 'ABERTO');
    const lista = ok(await t.req('GET', '/processos-area'));
    assert.deepEqual(lista.map((x) => x.situacao).sort(), ['ABERTO', 'CONCLUIDO']);

    // Reabrir etapa do processo CONCLUIDO com outro aberto na área → recusa dizendo qual.
    const e = recusa(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[6].id}/reabrir`, {}), 409, '');
    assert.equal(e.code, 'PROCESSO_AREA_ABERTO_CONFLITO');
    assert.equal(e.details.processo_id, novo.id);
    assert.match(e.message, /início 01\/03\/2027/);
    // Excluir apontamento do CONCLUIDO também reabriria → mesma recusa; nada muda.
    recusa(await t.req('DELETE', `/processos-area/${p.id}/apontamentos/${r.etapas[0].apontamentos[0].id}`), 409, '');
    assert.equal(await getPrismaClient().apontamentoAtividade.count({ where: { cliente_id: t.clienteId } }), 6);

    // Sem o outro aberto, reabrir volta o processo para ABERTO.
    ok(await t.req('POST', `/processos-area/${novo.id}/cancelar`, { motivo: 'errado' }));
    const re = ok(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[6].id}/reabrir`, {}));
    assert.deepEqual([re.situacao, re.etapas[6].situacao, re.proxima_etapa.ordem], ['ABERTO', 'EM_ANDAMENTO', 7]);
  });

  test('todas puladas → continua ABERTO (o caminho é cancelar)', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    let r = p;
    for (const etapa of p.etapas) r = ok(await t.req('POST', `/processos-area/${p.id}/etapas/${etapa.id}/pular`, { motivo: 'desisti' }));
    assert.deepEqual([r.situacao, r.proxima_etapa, r.fim_previsto], ['ABERTO', null, null]);
    assert.ok(situacoes(r).every((s) => s === 'PULADA'));
  });

  test('processo CANCELADO recusa tudo; excluir processo com apontamento → DELETE_BLOCKED', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    const r = ok(await lancar(t, p, 1, { data: '2027-01-06', quantidade: 20 }), 201);
    const apId = r.etapas[0].apontamentos[0].id;
    const ex = recusa(await t.req('DELETE', `/processos-area/${p.id}`), 409, '');
    assert.equal(ex.code, 'PROCESSO_AREA_DELETE_BLOCKED');
    assert.match(ex.message, /cancele/);
    // Cancelar com apontamento é permitido; o histórico fica.
    const c = ok(await t.req('POST', `/processos-area/${p.id}/cancelar`, { motivo: 'vendeu a área' }));
    assert.deepEqual([c.situacao, c.etapas[0].apontamentos.length, c.proxima_etapa, c.atraso_dias], ['CANCELADO', 1, null, 0]);
    assert.ok(c.etapas.every((e) => !e.pode.lancar && !e.pode.pular && !e.pode.reabrir && !e.pode.desfazer_pulo));
    recusa(await lancar(t, p, 2, { data: '2027-01-06', quantidade: 1 }), 422, 'cancelado');
    recusa(await t.req('PATCH', `/processos-area/${p.id}/apontamentos/${apId}`, { quantidade: 1 }), 422, 'cancelado');
    recusa(await t.req('DELETE', `/processos-area/${p.id}/apontamentos/${apId}`), 422, 'cancelado');
    recusa(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[1].id}/pular`, { motivo: 'x' }), 422, 'cancelado');
    recusa(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/reabrir`, {}), 422, 'cancelado');
    recusa(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/desfazer-pulo`, {}), 422, 'cancelado');
    recusa(await t.req('DELETE', `/processos-area/${p.id}`), 409, '');
    // Processo sem apontamento continua podendo ser excluído.
    const outro = await t.processo((await t.area('Pasto 2')).id);
    assert.equal((await t.req('DELETE', `/processos-area/${outro.id}`)).statusCode, 204);
  });

  test('editar processo: início depois do primeiro apontamento recusa; área menor que o já lançado recusa', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    ok(await lancar(t, p, 1, { data: '2027-01-10', quantidade: 30 }), 201);
    ok(await lancar(t, p, 1, { data: '2027-01-11', quantidade: 15 }), 201);
    ok(await lancar(t, p, 2, { data: '2027-01-12', quantidade: 40 }), 201);
    const i = recusa(await t.req('PATCH', `/processos-area/${p.id}`, { data_inicio: '2027-01-11' }), 422, 'inicio_depois_apontamento');
    assert.match(i.message, /primeiro apontamento \(10\/01\/2027\)/);
    ok(await t.req('PATCH', `/processos-area/${p.id}`, { data_inicio: '2027-01-10' }));
    const a = recusa(await t.req('PATCH', `/processos-area/${p.id}`, { area_trabalhada_ha: 44 }), 422, 'area_trabalhada_abaixo_lancado');
    assert.match(a.message, /\(45 ha\)/);
    const r = ok(await t.req('PATCH', `/processos-area/${p.id}`, { area_trabalhada_ha: 45 }));
    assert.deepEqual([r.area_trabalhada_ha, r.etapas[0].falta_ha, r.etapas[1].falta_ha], [45, 0, 5]);
  });
});

describe('ATIVIDADES-D — etapas de antes da coluna', () => {
  test('etapa com situação vazia no banco (criada na fatia C) aparece PENDENTE, recebe apontamento e pode ser pulada', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    const prisma = getPrismaClient();
    assert.deepEqual([...new Set((await prisma.processoAreaEtapa.findMany({ where: { cliente_id: t.clienteId } })).map((e) => e.situacao))], ['PENDENTE']);
    await prisma.processoAreaEtapa.updateMany({ where: { cliente_id: t.clienteId }, data: { situacao: null } });
    const [lido] = ok(await t.req('GET', '/processos-area'));
    assert.ok(situacoes(lido).every((s) => s === 'PENDENTE'));
    assert.deepEqual(lido.etapas[1].pode, { lancar: true, pular: true, reabrir: false, desfazer_pulo: false });
    ok(await t.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[1].id}/pular`, { motivo: 'não precisa' }));
    const r = ok(await lancar(t, p, 1, { data: '2027-01-06', quantidade: 10 }), 201);
    assert.deepEqual(situacoes(r).slice(0, 3), ['EM_ANDAMENTO', 'PULADA', 'PENDENTE']);
  });
});

describe('ATIVIDADES-D — quem, onde e isolamento', () => {
  test('usuário e empresa vêm da sessão e do processo; o corpo não manda situação, empresa nem usuário', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    for (const extra of [{ usuario_id: 'outro' }, { usuario_nome: 'Fulano' }, { empresa_id: 'x' }, { situacao: 'FEITA' }, { medido_em: 'HORA' }]) {
      assert.equal((await lancar(t, p, 1, { data: '2027-01-06', quantidade: 1, ...extra })).statusCode, 400, JSON.stringify(extra));
    }
    const r = ok(await lancar(t, p, 1, { data: '2027-01-06', quantidade: 1 }), 201);
    const [a] = r.etapas[0].apontamentos;
    assert.equal(a.usuario_id, t.usuario.id);
    assert.equal(a.usuario_nome, t.usuario.nome);
    const gravado = await getPrismaClient().apontamentoAtividade.findFirst({ where: { cliente_id: t.clienteId } });
    assert.deepEqual([gravado.empresa_id, gravado.usuario_id, gravado.medido_em], [p.empresa_id, t.usuario.id, 'HA']);
    assert.equal((await t.req('PATCH', `/processos-area/${p.id}/apontamentos/${a.id}`, { usuario_id: 'outro' })).statusCode, 400);
  });

  test('isolamento por cliente e por empresa', async () => {
    const t = await tenant();
    const outro = await tenant();
    const pa = await t.processo((await t.area('Pasto A')).id);
    const pb = await t.processo((await t.area('Pasto B', { empresa: 'emp-b' })).id);
    const r = ok(await lancar(t, pa, 1, { data: '2027-01-06', quantidade: 1 }), 201);
    const apId = r.etapas[0].apontamentos[0].id;
    // Outro cliente: nada é encontrado.
    assert.equal((await lancar(outro, pa, 1, { data: '2027-01-06', quantidade: 1 })).statusCode, 404);
    assert.equal((await outro.req('PATCH', `/processos-area/${pa.id}/apontamentos/${apId}`, { quantidade: 2 })).statusCode, 404);
    assert.equal((await outro.req('DELETE', `/processos-area/${pa.id}/apontamentos/${apId}`)).statusCode, 404);
    assert.equal((await outro.req('POST', `/processos-area/${pa.id}/etapas/${pa.etapas[1].id}/pular`, { motivo: 'x' })).statusCode, 404);
    // Etapa de outro processo (outra fazenda) no caminho deste: não encontrada.
    assert.equal((await t.req('POST', `/processos-area/${pa.id}/etapas/${pb.etapas[0].id}/apontamentos`, { data: '2027-01-06', quantidade: 1 })).statusCode, 404);
    // Apontamento de um processo pelo caminho de outro: não encontrado.
    assert.equal((await t.req('DELETE', `/processos-area/${pb.id}/apontamentos/${apId}`)).statusCode, 404);
    const lb = ok(await lancar(t, pb, 1, { data: '2027-01-06', quantidade: 2 }), 201);
    const gravados = await getPrismaClient().apontamentoAtividade.findMany({ where: { cliente_id: t.clienteId }, orderBy: { quantidade: 'asc' } });
    assert.deepEqual(gravados.map((g) => g.empresa_id), [pa.empresa_id, pb.empresa_id]);
    assert.equal(lb.etapas[0].feito_total, 2);
    assert.equal(await getPrismaClient().apontamentoAtividade.count({ where: { cliente_id: outro.clienteId } }), 0);
  });
});

describe('D-PROD-530 — área opcional no lançamento do planejamento', () => {
  test('sem quantidade (ou nula) grava nula e conta 0 ha: o feito e o que falta não mudam; pode terminar a etapa; editar põe e tira', async () => {
    const t = await tenant();
    const p = await t.processo((await t.area('Pasto 1')).id);
    let r = ok(await lancar(t, p, 1, { data: '2027-01-06' }), 201);
    assert.deepEqual([r.etapas[0].situacao, r.etapas[0].feito_total, r.etapas[0].falta_ha, r.etapas[0].apontamentos[0].quantidade], ['EM_ANDAMENTO', 0, 60, null]);
    r = ok(await lancar(t, p, 1, { data: '2027-01-07', quantidade: 60 }), 201);
    assert.deepEqual([r.etapas[0].feito_total, r.etapas[0].falta_ha], [60, 0]);
    // A área cheia não impede o lançamento sem área (nada passa do teto) e ele pode terminar a etapa.
    r = ok(await lancar(t, p, 1, { data: '2027-01-08', quantidade: null, concluiu_etapa: true }), 201);
    assert.deepEqual([r.etapas[0].situacao, r.etapas[0].data_conclusao, r.etapas[0].feito_total], ['FEITA', '2027-01-08', 60]);
    const [primeiro] = r.etapas[0].apontamentos;
    const url = `/processos-area/${p.id}/apontamentos/${primeiro.id}`;
    recusa(await t.req('PATCH', url, { quantidade: 1 }), 422, 'quantidade_passou_area');
    r = ok(await t.req('PATCH', url, { observacao: 'sem área' }));
    assert.equal(r.etapas[0].apontamentos[0].quantidade, null, 'sem o campo, fica a gravada (nula)');
    const segundo = r.etapas[0].apontamentos[1];
    r = ok(await t.req('PATCH', `/processos-area/${p.id}/apontamentos/${segundo.id}`, { quantidade: null }));
    assert.deepEqual([r.etapas[0].feito_total, r.etapas[0].falta_ha, r.etapas[0].apontamentos[1].quantidade], [0, 60, null]);
    r = ok(await t.req('PATCH', url, { quantidade: 25 }));
    assert.deepEqual([r.etapas[0].feito_total, r.etapas[0].falta_ha], [25, 35]);
    recusa(await lancar(t, p, 2, { data: '2027-01-08', quantidade: 0 }), 422, 'quantidade_invalida');
    // Em outra medida (UNIDADE), também opcional.
    r = ok(await lancar(t, p, 7, { data: '2027-01-08' }), 201);
    assert.deepEqual([r.etapas[6].feito_total, r.etapas[6].falta_ha], [0, null]);
    // O processo continua editável: a área trabalhada não fica abaixo do maior lançado (25 ha); nulo não conta.
    recusa(await t.req('PATCH', `/processos-area/${p.id}`, { area_trabalhada_ha: 20 }), 422);
    ok(await t.req('PATCH', `/processos-area/${p.id}`, { area_trabalhada_ha: 30 }));
    const gravados = await getPrismaClient().apontamentoAtividade.findMany({ where: { cliente_id: t.clienteId }, orderBy: { data: 'asc' } });
    assert.deepEqual(gravados.map((g) => (g.quantidade === null ? null : Number(g.quantidade))), [25, null, null, null]);
  });
});
