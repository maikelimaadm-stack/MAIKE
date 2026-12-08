/**
 * ATIVIDADES-F2 — carência do processo e dos pastos.
 *
 * - a carência de um lançamento é a MAIOR entre a do tipo de atividade (quando `tem_carencia`) e a dos produtos gastos;
 * - vai do dia do lançamento até `data + dias` (inclusive); o processo mostra a última;
 * - `GET /processos-area/carencias` lista os pastos ainda em carência hoje, para qualquer usuário logado, sem valores.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { carenciaDoApontamento, carenciaDoProcesso } from '../src/modules/processosArea/processoAreaService.js';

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

const op = () => `op-${randomUUID()}`;
let seq = 0;

// MAIKE_TESTE_AGORA = 2027-06-15 (hoje da fazenda em America/Sao_Paulo).
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const chamar = (token) => (method, url, payload) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const req = chamar(corpo.token);

  const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Controle' });
  assert.equal(g.statusCode, 201, g.body);
  const tipo = async (nome, extra) => {
    const t = await req('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.json().id, vale_para: 'AMBOS', medido_em: 'HA', ...extra });
    assert.equal(t.statusCode, 201, t.body);
    return t.json();
  };
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const pasto = (nome) =>
    prisma().areaPastagem.create({
      data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome, tamanho_hectares: 50, tipo_cultura: 'Pastagem', ativo: true },
    });
  const processo = async (tipoId, areaId) => {
    const m = await req('POST', '/modelos-processo', { nome: `Modelo ${++seq}`, vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: tipoId }] });
    assert.equal(m.statusCode, 201, m.body);
    const p = await req('POST', '/processos-area', { modelo_processo_id: m.json().id, area_ids: [areaId], data_inicio: '2027-05-01', area_trabalhada_ha: 40 });
    assert.equal(p.statusCode, 201, p.body);
    return p.json()[0];
  };
  const lancar = (p, data) =>
    req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/apontamentos`, { data, quantidade: 5, operation_id: op() });

  /** Um usuário comum sem nenhuma tela (só move gado no mapa). */
  const usuarioSemTela = async () => {
    const hash = (await prisma().usuario.findUnique({ where: { id: adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    await prisma().permissao.create({ data: { cliente_id: c, user_email: login, user_nome: 'Op', modulos_permitidos: ['mapa'], permissoes_telas: [] } });
    const { corpo: c2 } = await autenticarNoApp(app, { login, senha: adm.credenciais.senha });
    assert.ok(c2.token);
    return chamar(c2.token);
  };
  return { e, req, tipo, pasto, processo, lancar, usuarioSemTela };
};

describe('ATIVIDADES-F2 — carência', () => {
  test('o tipo com carência marca o lançamento, o processo e a lista de pastos em carência', async () => {
    const x = await cenario();
    const herbicida = await x.tipo('Herbicida', { tem_carencia: true, dias_carencia: 30 });
    const semCarencia = await x.tipo('Roçada', { tem_carencia: false });
    const p1 = await x.pasto('Pasto A');
    const p2 = await x.pasto('Pasto B');
    const p3 = await x.pasto('Pasto C');
    const pr1 = await x.processo(herbicida.id, p1.id);
    const pr2 = await x.processo(semCarencia.id, p2.id);
    const pr3 = await x.processo(herbicida.id, p3.id);

    // Dois lançamentos: vale a carência que termina por último (06-01 + 30 = 07-01).
    assert.equal((await x.lancar(pr1, '2027-05-20')).statusCode, 201);
    const r = await x.lancar(pr1, '2027-06-01');
    assert.equal(r.statusCode, 201, r.body);
    const proc = r.json();
    assert.deepEqual(proc.etapas[0].apontamentos.map((a) => a.carencia), [
      { dias: 30, ate: '2027-06-19' },
      { dias: 30, ate: '2027-07-01' },
    ]);
    assert.equal(proc.etapas[0].dias_carencia, 30);
    assert.deepEqual(proc.carencia, { ate: '2027-07-01', ativa: true });

    // Sem carência no tipo: nada.
    const r2 = await x.lancar(pr2, '2027-06-10');
    assert.equal(r2.statusCode, 201, r2.body);
    assert.equal(r2.json().etapas[0].apontamentos[0].carencia, null);
    assert.equal(r2.json().carencia, null);

    // Carência já vencida (05-01 + 30 = 05-31 < 06-15): o processo mostra, o pasto não está mais em carência.
    const r3 = await x.lancar(pr3, '2027-05-01');
    assert.equal(r3.statusCode, 201, r3.body);
    assert.deepEqual(r3.json().carencia, { ate: '2027-05-31', ativa: false });

    // A lista de pastos em carência: qualquer usuário logado, só área, nome e data.
    const op = await x.usuarioSemTela();
    const lista = await op('GET', `/processos-area/carencias?empresa_id=${x.e.id}`);
    assert.equal(lista.statusCode, 200, lista.body);
    assert.deepEqual(lista.json(), [{ area_id: p1.id, area_nome: 'Pasto A', ate: '2027-07-01' }]);

    // Sem a fazenda: recusa.
    assert.equal((await op('GET', '/processos-area/carencias')).statusCode, 400);

    // Excluir o lançamento que dava a carência mais longa volta para a anterior.
    const ultimo = proc.etapas[0].apontamentos[1];
    const ex = await x.req('DELETE', `/processos-area/${pr1.id}/apontamentos/${ultimo.id}`);
    assert.equal(ex.statusCode, 200, ex.body);
    assert.deepEqual(ex.json().carencia, { ate: '2027-06-19', ativa: true });
  });

  test('isolamento: outro cliente não vê os pastos em carência desta fazenda', async () => {
    const x = await cenario();
    const herbicida = await x.tipo('Herbicida', { tem_carencia: true, dias_carencia: 30 });
    const p1 = await x.pasto('Pasto A');
    const pr1 = await x.processo(herbicida.id, p1.id);
    assert.equal((await x.lancar(pr1, '2027-06-10')).statusCode, 201);
    assert.equal((await x.req('GET', `/processos-area/carencias?empresa_id=${x.e.id}`)).json().length, 1);

    const outro = await criarTenant({ papelTenant: 'administrador' });
    const { corpo } = await autenticarNoApp(app, outro.credenciais);
    const r = await app.inject({ method: 'GET', url: `/processos-area/carencias?empresa_id=${x.e.id}`, headers: { authorization: `Bearer ${corpo.token}` } });
    assert.ok(r.statusCode === 200 ? r.json().length === 0 : r.statusCode === 404, `${r.statusCode} ${r.body}`);
    if (r.statusCode === 200) assert.deepEqual(r.json(), []);
  });

  test('a carência é a maior entre a do tipo e a dos produtos gastos (pura)', () => {
    const tipo = { tem_carencia: true, dias_carencia: 10 };
    assert.deepEqual(carenciaDoApontamento({ data: '2027-01-01', produtos: [{ carencia_dias: 45 }, { carencia_dias: null }] }, tipo), { dias: 45, ate: '2027-02-15' });
    assert.deepEqual(carenciaDoApontamento({ data: '2027-01-01', produtos: [{ carencia_dias: 3 }] }, tipo), { dias: 10, ate: '2027-01-11' });
    // Tipo sem carência ligada: só o produto conta.
    assert.deepEqual(carenciaDoApontamento({ data: '2027-01-01', produtos: [{ carencia_dias: 7 }] }, { tem_carencia: false, dias_carencia: 90 }), { dias: 7, ate: '2027-01-08' });
    assert.equal(carenciaDoApontamento({ data: '2027-01-01', produtos: [{ carencia_dias: 0 }] }, null), null);
    // O processo: a última data; sem hoje (fazenda sem fuso), `ativa` nulo.
    const etapas = [{ apontamentos: [{ carencia: { ate: '2027-02-15' } }, { carencia: null }] }, { apontamentos: [{ carencia: { ate: '2027-01-11' } }] }];
    assert.deepEqual(carenciaDoProcesso(etapas, '2027-02-15'), { ate: '2027-02-15', ativa: true });
    assert.deepEqual(carenciaDoProcesso(etapas, '2027-02-16'), { ate: '2027-02-15', ativa: false });
    assert.deepEqual(carenciaDoProcesso(etapas, null), { ate: '2027-02-15', ativa: null });
    assert.equal(carenciaDoProcesso([{ apontamentos: [] }], '2027-02-16'), null);
  });
});
