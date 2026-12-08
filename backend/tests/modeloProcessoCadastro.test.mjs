/**
 * ATIVIDADES-B — Modelo de processo (a "receita" de um serviço em etapas), contra PostgreSQL real e HTTP
 * autenticado (`app.inject`).
 *
 * - o exemplo do proprietário (Reforma completa de pastagem, 7 etapas) devolve os dias 0, 15, 30, 45, 50, 50, 50;
 * - sem etapa → 422; nome repetido no cliente → 409; isolamento por cliente;
 * - tipo inativo, incompatível ou de outro cliente → 422 dizendo o número da etapa;
 * - etapa 1 com dias 10 é gravada com 0; reordenar e remover do meio renumeram sem buraco;
 * - editar troca a lista inteira na mesma transação (falha no meio não deixa metade);
 * - excluir o modelo apaga as etapas; excluir tipo de atividade usado em etapa → 409 TIPO_ATIVIDADE_DELETE_BLOCKED;
 * - tipo inativado depois continua no modelo, mas editar o modelo exige trocar a etapa (só ligar/desligar "ativo" passa).
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { substituirEtapas } from '../src/modules/modelosProcesso/modeloProcessoRepository.js';
import { tipoServeParaModelo } from '../src/modules/modelosProcesso/modeloProcessoService.js';
import { diasPrevistosDasEtapas, duracaoPrevista } from '../src/modules/modelosProcesso/diasPrevistos.js';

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

const tenant = async () => {
  const { credenciais, cliente } = await criarTenant();
  const { corpo } = await autenticarNoApp(app, credenciais);
  const token = corpo.token;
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
  return { req, tipo, clienteId: cliente.id };
};

const EXEMPLO = Object.freeze([
  ['Dessecação', 0],
  ['Calagem', 15],
  ['Gradagem pesada', 15],
  ['Gradagem niveladora', 15],
  ['Adubação', 5],
  ['Semeadura de capim', 0],
  ['Vedação do pasto', 0],
]);

/** @param {Awaited<ReturnType<typeof tenant>>} t */
const criarExemplo = async (t) => {
  const tipos = [];
  for (const [nome] of EXEMPLO) tipos.push(await t.tipo(nome));
  const etapas = EXEMPLO.map(([, dias], i) => ({ tipo_atividade_id: tipos[i].id, dias_apos_anterior: dias }));
  const r = await t.req('POST', '/modelos-processo', { nome: 'Reforma completa de pastagem', vale_para: 'PASTAGEM', etapas });
  assert.equal(r.statusCode, 201, r.body);
  return { modelo: r.json(), tipos };
};

/** @param {string} clienteId @param {string} modeloId */
const etapasNoBanco = async (clienteId, modeloId) =>
  getPrismaClient().modeloProcessoEtapa.findMany({
    where: { cliente_id: clienteId, modelo_processo_id: modeloId },
    orderBy: { ordem: 'asc' },
    select: { ordem: true, tipo_atividade_nome: true, dias_apos_anterior: true },
  });

describe('ATIVIDADES-B — dias previstos (função pura)', () => {
  test('soma dos dias depois da anterior; etapa 1 é sempre 0; vazio dá 0', () => {
    assert.deepEqual(diasPrevistosDasEtapas(EXEMPLO.map(([, d]) => ({ dias_apos_anterior: d }))), [0, 15, 30, 45, 50, 50, 50]);
    assert.deepEqual(diasPrevistosDasEtapas([{ dias_apos_anterior: 10 }, { dias_apos_anterior: 3 }]), [0, 3]);
    assert.deepEqual(diasPrevistosDasEtapas([]), []);
    assert.equal(duracaoPrevista([]), 0);
    assert.equal(duracaoPrevista([{ dias_apos_anterior: 0 }, { dias_apos_anterior: 7 }, { dias_apos_anterior: null }]), 7);
  });

  test('uso compatível: PASTAGEM e LAVOURA aceitam o seu e AMBOS; AMBOS aceita só AMBOS', () => {
    assert.deepEqual(
      ['PASTAGEM', 'LAVOURA', 'AMBOS'].map((m) => ['PASTAGEM', 'LAVOURA', 'AMBOS'].map((tp) => tipoServeParaModelo(m, tp))),
      [[true, false, true], [false, true, true], [false, false, true]],
    );
  });
});

describe('ATIVIDADES-B — Modelo de processo', () => {
  test('GET sem token → 401', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/modelos-processo' })).statusCode, 401);
  });

  test('o exemplo do proprietário: Reforma completa de pastagem devolve os dias 0, 15, 30, 45, 50, 50, 50', async () => {
    const t = await tenant();
    const { modelo } = await criarExemplo(t);
    assert.deepEqual([modelo.nome, modelo.vale_para, modelo.ativo, modelo.quantidade_etapas, modelo.duracao_prevista], ['REFORMA COMPLETA DE PASTAGEM', 'PASTAGEM', true, 7, 50]);
    assert.deepEqual(
      modelo.etapas.map((e) => [e.ordem, e.tipo_atividade_nome, e.dias_apos_anterior, e.dia_previsto]),
      [
        [1, 'DESSECAÇÃO', 0, 0],
        [2, 'CALAGEM', 15, 15],
        [3, 'GRADAGEM PESADA', 15, 30],
        [4, 'GRADAGEM NIVELADORA', 15, 45],
        [5, 'ADUBAÇÃO', 5, 50],
        [6, 'SEMEADURA DE CAPIM', 0, 50],
        [7, 'VEDAÇÃO DO PASTO', 0, 50],
      ],
    );
    const lista = (await t.req('GET', '/modelos-processo')).json();
    assert.equal(lista.length, 1);
    assert.deepEqual(lista[0].etapas.map((e) => e.dia_previsto), [0, 15, 30, 45, 50, 50, 50]);
    // O dia previsto é calculado: não há coluna para ele.
    assert.deepEqual((await etapasNoBanco(t.clienteId, modelo.id)).map((e) => e.dias_apos_anterior), [0, 15, 15, 15, 5, 0, 0]);
  });

  test('sem etapa → 422 MODELO_PROCESSO_INVALIDO (criar e editar); nada gravado', async () => {
    const t = await tenant();
    const r = await t.req('POST', '/modelos-processo', { nome: 'Vazio', etapas: [] });
    assert.equal(r.statusCode, 422, r.body);
    assert.deepEqual([r.json().code, r.json().reason], ['MODELO_PROCESSO_INVALIDO', 'sem_etapas']);
    assert.match(r.json().message, /pelo menos uma etapa/);
    assert.equal((await t.req('POST', '/modelos-processo', { nome: 'Sem lista' })).statusCode, 400);
    assert.equal((await t.req('GET', '/modelos-processo')).json().length, 0);

    const { modelo } = await criarExemplo(t);
    const e = await t.req('PATCH', `/modelos-processo/${modelo.id}`, { etapas: [] });
    assert.equal(e.statusCode, 422, e.body);
    assert.equal((await etapasNoBanco(t.clienteId, modelo.id)).length, 7);
  });

  test('nome repetido no cliente → 409 (também ao renomear); dias fora de 0..365 → 400', async () => {
    const t = await tenant();
    const a = await t.tipo('Roçada');
    const um = await t.req('POST', '/modelos-processo', { nome: 'Manutenção', etapas: [{ tipo_atividade_id: a.id }] });
    assert.equal(um.statusCode, 201, um.body);
    const dois = await t.req('POST', '/modelos-processo', { nome: ' manutenção ', etapas: [{ tipo_atividade_id: a.id }] });
    assert.equal(dois.statusCode, 409, dois.body);
    assert.equal(dois.json().code, 'MODELO_PROCESSO_NAME_CONFLICT');
    const outro = await t.req('POST', '/modelos-processo', { nome: 'Outro', etapas: [{ tipo_atividade_id: a.id }] });
    assert.equal((await t.req('PATCH', `/modelos-processo/${outro.json().id}`, { nome: 'MANUTENÇÃO' })).statusCode, 409);
    const fora = await t.req('POST', '/modelos-processo', { nome: 'Fora', etapas: [{ tipo_atividade_id: a.id }, { tipo_atividade_id: a.id, dias_apos_anterior: 366 }] });
    assert.equal(fora.statusCode, 400, fora.body);
  });

  test('isolamento por cliente: outro tenant não vê, não edita, não exclui e não usa o tipo de atividade dele', async () => {
    const t1 = await tenant();
    const t2 = await tenant();
    const { modelo, tipos } = await criarExemplo(t1);
    assert.equal((await t2.req('GET', '/modelos-processo')).json().length, 0);
    assert.equal((await t2.req('PATCH', `/modelos-processo/${modelo.id}`, { nome: 'X' })).json().code, 'MODELO_PROCESSO_NOT_FOUND');
    assert.equal((await t2.req('DELETE', `/modelos-processo/${modelo.id}`)).json().code, 'MODELO_PROCESSO_NOT_FOUND');
    // O mesmo nome em outro cliente passa.
    const proprio = await t2.tipo('Dessecação');
    const r = await t2.req('POST', '/modelos-processo', {
      nome: 'Reforma completa de pastagem',
      etapas: [{ tipo_atividade_id: proprio.id }, { tipo_atividade_id: tipos[1].id, dias_apos_anterior: 3 }],
    });
    assert.equal(r.statusCode, 422, r.body);
    assert.deepEqual([r.json().reason, r.json().details.etapa], ['nao_encontrado', 2]);
    assert.match(r.json().message, /^etapa 2: /);
    const ok = await t2.req('POST', '/modelos-processo', { nome: 'Reforma completa de pastagem', etapas: [{ tipo_atividade_id: proprio.id }] });
    assert.equal(ok.statusCode, 201, ok.body);
  });

  test('tipo inativo ou incompatível → 422 dizendo o número da etapa', async () => {
    const t = await tenant();
    const pasto = await t.tipo('Roçada', 'PASTAGEM');
    const lavoura = await t.tipo('Plantio de soja', 'LAVOURA');
    const ambos = await t.tipo('Calagem', 'AMBOS');
    const inativo = await t.tipo('Velho', 'PASTAGEM');
    assert.equal((await t.req('PATCH', `/tipos-atividade/${inativo.id}`, { ativo: false })).statusCode, 200);

    const casos = [
      ['PASTAGEM', [ambos, pasto, inativo], 'inativo', 3],
      ['PASTAGEM', [pasto, ambos, lavoura], 'incompativel', 3],
      ['LAVOURA', [lavoura, pasto], 'incompativel', 2],
      ['AMBOS', [ambos, pasto], 'incompativel', 2],
      ['AMBOS', [lavoura], 'incompativel', 1],
    ];
    for (const [valePara, lista, reason, etapa] of casos) {
      const r = await t.req('POST', '/modelos-processo', { nome: `M ${valePara} ${reason} ${etapa}`, vale_para: valePara, etapas: lista.map((x) => ({ tipo_atividade_id: x.id })) });
      assert.equal(r.statusCode, 422, `${valePara} ${reason}: ${r.body}`);
      assert.deepEqual([r.json().code, r.json().reason, r.json().details.etapa], ['MODELO_PROCESSO_INVALIDO', reason, etapa]);
      assert.ok(r.json().message.startsWith(`etapa ${etapa}: `), r.json().message);
    }
    assert.equal((await t.req('GET', '/modelos-processo')).json().length, 0);
    // Os aceitos: PASTAGEM com PASTAGEM e AMBOS; LAVOURA com LAVOURA e AMBOS; AMBOS só com AMBOS.
    for (const [valePara, lista] of [['PASTAGEM', [pasto, ambos]], ['LAVOURA', [lavoura, ambos]], ['AMBOS', [ambos]]]) {
      const r = await t.req('POST', '/modelos-processo', { nome: `OK ${valePara}`, vale_para: valePara, etapas: lista.map((x) => ({ tipo_atividade_id: x.id })) });
      assert.equal(r.statusCode, 201, r.body);
    }
  });

  test('etapa 1 com dias 10 é gravada com 0; o mesmo tipo pode aparecer em mais de uma etapa', async () => {
    const t = await tenant();
    const grade = await t.tipo('Gradagem');
    const r = await t.req('POST', '/modelos-processo', {
      nome: 'Duas gradagens',
      etapas: [{ tipo_atividade_id: grade.id, dias_apos_anterior: 10 }, { tipo_atividade_id: grade.id, dias_apos_anterior: 7 }],
    });
    assert.equal(r.statusCode, 201, r.body);
    assert.deepEqual(r.json().etapas.map((e) => [e.ordem, e.dias_apos_anterior, e.dia_previsto]), [[1, 0, 0], [2, 7, 7]]);
    assert.deepEqual((await etapasNoBanco(t.clienteId, r.json().id)).map((e) => e.dias_apos_anterior), [0, 7]);
  });

  test('reordenar (subir/descer) e remover do meio renumeram sem buraco', async () => {
    const t = await tenant();
    const { modelo } = await criarExemplo(t);
    const [e1, e2, e3, e4, e5, e6, e7] = modelo.etapas.map((e) => ({ tipo_atividade_id: e.tipo_atividade_id, dias_apos_anterior: e.dias_apos_anterior }));
    // Desce a Calagem para depois da Gradagem pesada e tira a Gradagem niveladora (a do meio).
    const r = await t.req('PATCH', `/modelos-processo/${modelo.id}`, { etapas: [e1, e3, e2, e5, e6, e7] });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(
      r.json().etapas.map((e) => [e.ordem, e.tipo_atividade_nome, e.dia_previsto]),
      [[1, 'DESSECAÇÃO', 0], [2, 'GRADAGEM PESADA', 15], [3, 'CALAGEM', 30], [4, 'ADUBAÇÃO', 35], [5, 'SEMEADURA DE CAPIM', 35], [6, 'VEDAÇÃO DO PASTO', 35]],
    );
    assert.deepEqual((await etapasNoBanco(t.clienteId, modelo.id)).map((e) => e.ordem), [1, 2, 3, 4, 5, 6]);
    // A que sobe para a etapa 1 perde os dias (fica 0).
    const s = await t.req('PATCH', `/modelos-processo/${modelo.id}`, { etapas: [e4, e1] });
    assert.deepEqual(s.json().etapas.map((e) => [e.ordem, e.tipo_atividade_nome, e.dias_apos_anterior]), [[1, 'GRADAGEM NIVELADORA', 0], [2, 'DESSECAÇÃO', 0]]);
  });

  test('editar troca a lista inteira na mesma transação: recusa no meio da lista ou falha no banco não deixa metade', async () => {
    const t = await tenant();
    const { modelo, tipos } = await criarExemplo(t);
    const lavoura = await t.tipo('Plantio de soja', 'LAVOURA');
    const antes = await etapasNoBanco(t.clienteId, modelo.id);

    // Recusa na etapa 3 de 4: nome, descrição e etapas ficam como estavam.
    const r = await t.req('PATCH', `/modelos-processo/${modelo.id}`, {
      nome: 'Mudou',
      descricao: 'nova',
      etapas: [{ tipo_atividade_id: tipos[0].id }, { tipo_atividade_id: tipos[1].id }, { tipo_atividade_id: lavoura.id }, { tipo_atividade_id: tipos[2].id }],
    });
    assert.equal(r.statusCode, 422, r.body);
    assert.equal(r.json().details.etapa, 3);
    assert.deepEqual(await etapasNoBanco(t.clienteId, modelo.id), antes);
    const lido = (await t.req('GET', '/modelos-processo')).json()[0];
    assert.deepEqual([lido.nome, lido.descricao], ['REFORMA COMPLETA DE PASTAGEM', null]);

    // Falha no banco depois de apagar a lista antiga: a transação volta tudo.
    const prisma = getPrismaClient();
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        await substituirEtapas(tx, t.clienteId, modelo.id, [
          { ordem: 1, tipo_atividade_id: tipos[0].id, tipo_atividade_nome: 'X', dias_apos_anterior: 0, observacao: null },
          { ordem: 2, tipo_atividade_id: tipos[1].id, tipo_atividade_nome: 'Y', dias_apos_anterior: 999, observacao: null },
        ]);
      }),
    );
    assert.deepEqual(await etapasNoBanco(t.clienteId, modelo.id), antes);

    // Editar sem `etapas` mantém a lista; com `etapas`, troca inteira.
    const d = await t.req('PATCH', `/modelos-processo/${modelo.id}`, { descricao: 'reforma no fim das águas' });
    assert.equal(d.statusCode, 200, d.body);
    assert.equal(d.json().quantidade_etapas, 7);
    const troca = await t.req('PATCH', `/modelos-processo/${modelo.id}`, { etapas: [{ tipo_atividade_id: tipos[6].id, observacao: 'só vedar' }] });
    assert.deepEqual(troca.json().etapas.map((e) => [e.ordem, e.tipo_atividade_nome, e.observacao]), [[1, 'VEDAÇÃO DO PASTO', 'SÓ VEDAR']]);
    assert.equal((await etapasNoBanco(t.clienteId, modelo.id)).length, 1);
  });

  test('tipo inativado depois: o modelo continua salvo; editar exige trocar a etapa; só ligar/desligar "ativo" passa', async () => {
    const t = await tenant();
    const { modelo, tipos } = await criarExemplo(t);
    assert.equal((await t.req('PATCH', `/tipos-atividade/${tipos[3].id}`, { ativo: false })).statusCode, 200);
    const lido = (await t.req('GET', '/modelos-processo')).json()[0];
    assert.equal(lido.quantidade_etapas, 7);
    assert.deepEqual(lido.etapas.map((e) => e.tipo_atividade_ativo), [true, true, true, false, true, true, true]);

    const e = await t.req('PATCH', `/modelos-processo/${modelo.id}`, { descricao: 'qualquer' });
    assert.equal(e.statusCode, 422, e.body);
    assert.deepEqual([e.json().reason, e.json().details.etapa], ['inativo', 4]);
    assert.match(e.json().message, /^etapa 4: o tipo de atividade está inativo/);

    assert.equal((await t.req('PATCH', `/modelos-processo/${modelo.id}`, { ativo: false })).json().ativo, false);

    // Trocar a etapa 4 resolve.
    const etapas = lido.etapas.map((x) => ({ tipo_atividade_id: x.tipo_atividade_id, dias_apos_anterior: x.dias_apos_anterior }));
    etapas[3].tipo_atividade_id = tipos[2].id;
    const ok = await t.req('PATCH', `/modelos-processo/${modelo.id}`, { etapas, ativo: true });
    assert.equal(ok.statusCode, 200, ok.body);

    // Mudar o "Vale para" confere as etapas gravadas.
    const v = await t.req('PATCH', `/modelos-processo/${modelo.id}`, { vale_para: 'LAVOURA' });
    assert.deepEqual([v.statusCode, v.json().reason, v.json().details?.etapa], [422, 'incompativel', 1]);
  });

  test('renomear o tipo de atividade chega ao nome da etapa', async () => {
    const t = await tenant();
    const { modelo, tipos } = await criarExemplo(t);
    assert.equal((await t.req('PATCH', `/tipos-atividade/${tipos[0].id}`, { nome: 'Dessecação química' })).statusCode, 200);
    assert.equal((await etapasNoBanco(t.clienteId, modelo.id))[0].tipo_atividade_nome, 'DESSECAÇÃO QUÍMICA');
  });

  test('excluir o modelo apaga as etapas; tipo de atividade usado em etapa → 409 DELETE_BLOCKED (inative)', async () => {
    const t = await tenant();
    const { modelo, tipos } = await criarExemplo(t);
    const bloqueado = await t.req('DELETE', `/tipos-atividade/${tipos[2].id}`);
    assert.equal(bloqueado.statusCode, 409, bloqueado.body);
    assert.equal(bloqueado.json().code, 'TIPO_ATIVIDADE_DELETE_BLOCKED');
    assert.match(bloqueado.json().message, /modelo de processo.*inative-o/);
    // Inativar continua permitido.
    assert.equal((await t.req('PATCH', `/tipos-atividade/${tipos[2].id}`, { ativo: false })).statusCode, 200);

    assert.equal((await t.req('DELETE', `/modelos-processo/${modelo.id}`)).statusCode, 204);
    assert.equal(await getPrismaClient().modeloProcessoEtapa.count({ where: { cliente_id: t.clienteId } }), 0);
    assert.equal((await t.req('GET', '/modelos-processo')).json().length, 0);
    assert.equal((await t.req('DELETE', `/modelos-processo/${modelo.id}`)).json().code, 'MODELO_PROCESSO_NOT_FOUND');
    // Sem etapa ligada, o tipo sai.
    assert.equal((await t.req('DELETE', `/tipos-atividade/${tipos[2].id}`)).statusCode, 204);
  });
});
