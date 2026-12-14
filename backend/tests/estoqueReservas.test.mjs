/**
 * D-PROD-577 — reserva de insumos pelo planejamento (GET /estoque/reservas), contra PostgreSQL real e HTTP autenticado.
 *
 * - etapa em aberto reserva dose × área trabalhada; o gasto lançado abate; saldo − reservado = disponível; falta;
 * - etapa concluída e processo cancelado não reservam; `ate` corta pela data prevista; `produto_id` filtra;
 * - dose numa unidade de conversão vai para a unidade de estoque; conversão tirada do cadastro volta `sem_conversao`;
 * - nada é gravado (só leitura) e a querystring é fechada.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { calcularReservas, previstoNaUnidadeDeEstoque } from '../src/modules/estoqueConsulta/estoqueReservas.js';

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

const hojeReal = () => new Date().toISOString().slice(0, 10);
let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const produto = (nome) =>
    prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: 'KG' } });
  const ureia = await produto('Ureia');
  const calcario = await produto('Calcario');
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const req = (method, url, payload) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${corpo.token}` }, ...(payload === undefined ? {} : { payload }) });
  const compra = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = async (p, kg) => {
    const r = await req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: `op-${randomUUID()}`, motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: p.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: kg, custo_unitario: '2' }],
    });
    assert.equal(r.statusCode, 201, r.body);
  };
  const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Preparo de solo' });
  const tipo = async (nome, pede_produto) => {
    const r = await req('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.json().id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const tipoAdubacao = await tipo('Adubação', true);
  const tipoCalagem = await tipo('Calagem', true);
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const area = (nome) =>
    prisma().areaPastagem.create({
      data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome, tamanho_hectares: 60, tipo_cultura: 'Pastagem', ativo: true },
      select: { id: true },
    });
  /** Adubação (dia 0) → Calagem (+30 dias), 60 ha, a partir de `inicio`. */
  const planejar = async (inicio, produtos) => {
    const m = await req('POST', '/modelos-processo', {
      nome: `Reforma ${++seq}`, vale_para: 'PASTAGEM',
      etapas: [{ tipo_atividade_id: tipoAdubacao.id }, { tipo_atividade_id: tipoCalagem.id, dias_apos_anterior: 30 }],
    });
    assert.equal(m.statusCode, 201, m.body);
    const a = await area(`Pasto ${seq}`);
    const p = await req('POST', '/processos-area', { modelo_processo_id: m.json().id, area_ids: [a.id], data_inicio: inicio, produtos });
    assert.equal(p.statusCode, 201, p.body);
    return p.json()[0];
  };
  const reservas = async (extra = '') => {
    const r = await req('GET', `/estoque/reservas?empresa_id=${e.id}${extra}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  return { c, e, ureia, calcario, galpao, req, entrar, planejar, reservas };
};

const resumo = (corpo) => corpo.items.map((i) => [i.produto_nome, i.saldo, i.reservado, i.disponivel, i.falta]);

describe('D-PROD-577 — reserva de insumos pelo planejamento', () => {
  test('etapa em aberto reserva dose × área; o gasto lançado abate; disponível e falta; a etapa concluída solta a reserva', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, '100');
    await x.entrar(x.calcario, '5000');
    const processo = await x.planejar('2027-01-05', [
      { etapa: 1, produto_id: x.ureia.id, dose_por_ha: '2' },
      { etapa: 2, produto_id: x.calcario.id, dose_por_ha: '50' },
    ]);
    let r = await x.reservas();
    assert.equal(r.faltando, 1);
    assert.deepEqual(resumo(r), [
      ['Ureia', '100.0000', '120.0000', '-20.0000', '20.0000'],
      ['Calcario', '5000.0000', '3000.0000', '2000.0000', '0.0000'],
    ]);
    const linha = r.items[0].reservas[0];
    assert.deepEqual(
      [linha.processo_area_id, linha.etapa_ordem, linha.tipo_atividade_nome, linha.previsto, linha.gasto, linha.reservado, linha.sem_conversao],
      [processo.id, 1, 'ADUBAÇÃO', '120.0000', '0.0000', '120.0000', false],
    );

    const lancado = await x.req('POST', `/processos-area/${processo.id}/etapas/${processo.etapas[0].id}/apontamentos`, {
      data: '2027-01-06', quantidade: 20, operation_id: `op-${randomUUID()}`,
      produtos: [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '40' }],
    });
    assert.equal(lancado.statusCode, 201, lancado.body);
    r = await x.reservas();
    assert.deepEqual(resumo(r)[0], ['Ureia', '60.0000', '80.0000', '-20.0000', '20.0000']);
    assert.equal(r.items[0].reservas[0].gasto, '40.0000');

    // Só leitura: nada mudou no banco por consultar.
    const antes = await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } });
    await x.reservas();
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } }), antes);

    // Concluir a etapa solta o que faltava dela; a Calagem continua reservando.
    const fim = await x.req('POST', `/processos-area/${processo.id}/etapas/${processo.etapas[0].id}/apontamentos`, {
      data: '2027-01-07', quantidade: 40, concluiu_etapa: true, operation_id: `op-${randomUUID()}`,
      produtos: [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '10' }],
    });
    assert.equal(fim.statusCode, 201, fim.body);
    r = await x.reservas();
    assert.deepEqual(resumo(r), [['Calcario', '5000.0000', '3000.0000', '2000.0000', '0.0000']]);
    assert.equal(r.faltando, 0);
  });

  test('processo cancelado não reserva; `ate` corta pela data prevista; `produto_id` filtra; querystring fechada', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, '1000');
    const um = await x.planejar('2027-01-05', [{ etapa: 1, produto_id: x.ureia.id, dose_por_ha: '1' }, { etapa: 2, produto_id: x.calcario.id, dose_por_ha: '10' }]);
    const dois = await x.planejar('2027-03-01', [{ etapa: 1, produto_id: x.ureia.id, dose_por_ha: '2' }]);
    let r = await x.reservas();
    assert.deepEqual(resumo(r), [
      ['Calcario', '0.0000', '600.0000', '-600.0000', '600.0000'],
      ['Ureia', '1000.0000', '180.0000', '820.0000', '0.0000'],
    ]);
    const ureia = r.items.find((i) => i.produto_id === x.ureia.id);
    assert.deepEqual(ureia.reservas.map((l) => [l.processo_area_id, l.data_prevista]), [[um.id, '2027-01-05'], [dois.id, '2027-03-01']]);
    assert.equal(ureia.proxima_data, '2027-01-05');

    // Até 31/01: só a Adubação do primeiro (a Calagem é 04/02, o segundo processo começa em março).
    r = await x.reservas('&ate=2027-01-31');
    assert.deepEqual(resumo(r), [['Ureia', '1000.0000', '60.0000', '940.0000', '0.0000']]);
    r = await x.reservas(`&produto_id=${x.calcario.id}`);
    assert.deepEqual(r.items.map((i) => i.produto_nome), ['Calcario']);

    const cancel = await x.req('POST', `/processos-area/${dois.id}/cancelar`, { motivo: 'mudou o plano' });
    assert.equal(cancel.statusCode, 200, cancel.body);
    r = await x.reservas(`&produto_id=${x.ureia.id}`);
    assert.deepEqual(resumo(r), [['Ureia', '1000.0000', '60.0000', '940.0000', '0.0000']]);

    assert.equal((await x.req('GET', `/estoque/reservas?empresa_id=${x.e.id}&cliente_id=outro`)).statusCode, 400);
    assert.equal((await x.req('GET', `/estoque/reservas?empresa_id=${x.e.id}&ate=31-01-2027`)).statusCode, 400);
    assert.equal((await x.req('GET', '/estoque/reservas')).statusCode, 400);
    const outra = await x.req('GET', '/estoque/reservas?empresa_id=nao-existe');
    assert.equal(outra.statusCode, 404, outra.body);
  });

  test('dose numa unidade de conversão vai para a unidade de estoque; conversão tirada volta sem_conversao (fora da conta)', () => {
    const produto = {
      id: 'p1', nome_produto: 'Calcario', unidade_principal_estoque: 'KG',
      unidadesConversao: [{ sigla: 'TON', operacao: 'MULTIPLICA', fator: '1000', ativa: true, uso_compra: true, uso_venda: true, excluido_em: null }],
    };
    assert.equal(String(previstoNaUnidadeDeEstoque(produto, { dose_por_ha: '1.5', unidade: 'TON' }, '10')), '15000');
    const processo = (unidade) => ({
      id: 'pr', area_id: 'a', area_nome: 'Pasto', modelo_processo_nome: 'Reforma', data_inicio: '2027-01-05', area_trabalhada_ha: '10', situacao: 'ABERTO',
      etapas: [{ id: 'e1', ordem: 1, tipo_atividade_nome: 'Calagem', dias_apos_anterior: 0, situacao: null, produtos: [{ produto_id: 'p1', unidade, dose_por_ha: '1.5' }], apontamentos: [] }],
    });
    const comum = { produtos: new Map([['p1', produto]]), saldos: new Map([['p1', '20000']]), hoje: '2027-01-01' };
    const [ok] = calcularReservas({ ...comum, processos: [processo('TON')] });
    assert.deepEqual([ok.unidade, ok.reservado, ok.disponivel, ok.linhas_sem_conversao], ['KG', '15000.0000', '5000.0000', 0]);
    const [sem] = calcularReservas({ ...comum, processos: [processo('SACO')] });
    assert.deepEqual([sem.reservado, sem.disponivel, sem.linhas_sem_conversao, sem.reservas[0].reservado, sem.reservas[0].sem_conversao], ['0.0000', '20000.0000', 1, null, true]);
  });
});
