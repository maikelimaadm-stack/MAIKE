/**
 * Produtos previstos no Planejamento (o Modelo de processo aplicado numa área com data), contra PostgreSQL real e HTTP
 * autenticado (`app.inject`).
 *
 * - o modelo é só a atividade: criar o planejamento NÃO copia produto do modelo (nem de linhas antigas do modelo);
 * - os produtos previstos vêm do corpo do criar (`produtos: [{etapa, produto_id, dose_por_ha}]`) e valem para todas as
 *   áreas escolhidas; se uma área falhar, nenhum planejamento e nenhum produto previsto é gravado;
 * - recusas (422, dizendo a etapa): etapa que não pede produto, etapa inexistente, produto repetido, dose zero / com
 *   mais de 4 casas / não numérica, produto de outra fazenda, de outro cliente ou inativo, mais de 20 na etapa;
 * - trocar a lista da etapa (`PUT /processos-area/:id/etapas/:etapaId/produtos`): com planejamento ABERTO e etapa
 *   pendente ou em andamento; recusa com etapa FEITA ou PULADA e com planejamento CONCLUIDO ou CANCELADO; os
 *   apontamentos já lançados não mudam; auditoria registrada;
 * - planejamento antigo (produtos previstos gravados antes) continua com os que tinha, nada recalculado;
 * - o lançamento sugere/usa os produtos previstos da etapa do planejamento;
 * - isolamento por cliente.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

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

const razao = (r) => r.json().reason ?? r.json().details?.reason;
const hojeReal = () => new Date().toISOString().slice(0, 10);
let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
  const produto = (empresaId, nome, unidade = 'KG', extra = {}) =>
    prisma().produto.create({ data: { cliente_id: c, empresa_id: empresaId, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: unidade, ...extra } });
  const ureia = await produto(e.id, 'Ureia');
  const calcario = await produto(e.id, 'Calcario', 'TON');
  const inativo = await produto(e.id, 'Velho', 'KG', { ativo: false });
  const deOutraFazenda = await produto(e2.id, 'Ureia');
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Preparo de solo' });
  assert.equal(g.statusCode, 201, g.body);
  const tipo = async (nome, pede_produto) => {
    const r = await req('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.json().id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const tipoAdubacao = await tipo('Adubação', true);
  const tipoGradagem = await tipo('Gradagem', false);
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const area = (nome, tamanho = 60) =>
    prisma().areaPastagem.create({
      data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome, tamanho_hectares: tamanho, tipo_cultura: 'Pastagem', ativo: true },
      select: { id: true },
    });
  /** Modelo Adubação (pede produto) → Gradagem (não pede): só a atividade. */
  const modelo = async () => {
    const m = await req('POST', '/modelos-processo', {
      nome: `Reforma ${++seq}`, vale_para: 'PASTAGEM',
      etapas: [{ tipo_atividade_id: tipoAdubacao.id }, { tipo_atividade_id: tipoGradagem.id, dias_apos_anterior: 5 }],
    });
    assert.equal(m.statusCode, 201, m.body);
    return m.json();
  };
  const contar = async () => ({
    processos: await prisma().processoArea.count({ where: { cliente_id: c } }),
    previstos: await prisma().processoAreaEtapaProduto.count({ where: { cliente_id: c } }),
  });
  return { c, e, e2, ureia, calcario, inativo, deOutraFazenda, galpao, req, area, modelo, contar, tipoAdubacao };
};

/** Um planejamento numa área de 60 ha, com os produtos dados na etapa 1. */
const planejamento = async (x, produtos = []) => {
  const m = await x.modelo();
  const a = await x.area(`Pasto ${++seq}`);
  const r = await x.req('POST', '/processos-area', {
    modelo_processo_id: m.id, area_ids: [a.id], data_inicio: '2027-01-05', produtos: produtos.map((p) => ({ etapa: 1, ...p })),
  });
  assert.equal(r.statusCode, 201, r.body);
  return r.json()[0];
};

const trocar = (x, p, ordem, produtos) => x.req('PUT', `/processos-area/${p.id}/etapas/${p.etapas[ordem - 1].id}/produtos`, { produtos });
const previstos = (etapa) => etapa.produtos_previstos.map((p) => [p.ordem, p.produto_nome, p.unidade, p.dose_por_ha]);

describe('Planejamento — produtos previstos no criar', () => {
  test('3 áreas com 2 produtos na etapa: cada área fica com os 2; se uma área falhar, nada é gravado', async () => {
    const x = await cenario();
    const m = await x.modelo();
    const areas = [await x.area('Pasto A', 10), await x.area('Pasto B', 20), await x.area('Pasto C', 30)];
    const produtos = [
      { etapa: 1, produto_id: x.ureia.id, dose_por_ha: '2.5' },
      { etapa: 1, produto_id: x.calcario.id, dose_por_ha: '1' },
    ];
    const r = await x.req('POST', '/processos-area', { modelo_processo_id: m.id, area_ids: areas.map((a) => a.id), data_inicio: '2027-01-05', produtos });
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().length, 3);
    for (const p of r.json()) {
      assert.deepEqual(previstos(p.etapas[0]), [[1, 'Ureia', 'KG', 2.5], [2, 'Calcario', 'TON', 1]]);
      assert.deepEqual(p.etapas[1].produtos_previstos, []);
      assert.equal(p.avisos, undefined);
    }
    assert.deepEqual(await x.contar(), { processos: 3, previstos: 6 });

    // Uma das áreas já tem planejamento aberto: nenhum é criado e nenhum produto previsto é gravado.
    const novas = [await x.area('Pasto D'), await x.area('Pasto E')];
    const falha = await x.req('POST', '/processos-area', {
      modelo_processo_id: m.id, area_ids: [...novas.map((a) => a.id), areas[0].id], data_inicio: '2027-02-01', produtos,
    });
    assert.deepEqual([falha.statusCode, falha.json().code], [409, 'PROCESSO_AREA_ABERTO_CONFLITO']);
    assert.deepEqual(await x.contar(), { processos: 3, previstos: 6 });
  });

  test('recusas dizendo a etapa: não pede produto, etapa inexistente, repetido, dose zero/4+ casas/texto, outra fazenda, inativo, mais de 20', async () => {
    const x = await cenario();
    const m = await x.modelo();
    const a = await x.area('Pasto');
    const criar = (produtos) => x.req('POST', '/processos-area', { modelo_processo_id: m.id, area_ids: [a.id], data_inicio: '2027-01-05', produtos });
    const ureia = (etapa, dose = '2') => ({ etapa, produto_id: x.ureia.id, dose_por_ha: dose });

    const naoPede = await criar([ureia(2)]);
    assert.deepEqual([naoPede.statusCode, razao(naoPede), naoPede.json().details?.etapa], [422, 'produto_nao_pedido', 2]);
    assert.match(naoPede.json().message, /^etapa 2: /);
    const semEtapa = await criar([ureia(3)]);
    assert.deepEqual([semEtapa.statusCode, razao(semEtapa), semEtapa.json().details?.etapa], [422, 'produto_etapa_inexistente', 3]);
    const repetido = await criar([ureia(1, '2'), ureia(1, '3')]);
    assert.deepEqual([repetido.statusCode, razao(repetido)], [422, 'produto_repetido']);
    for (const dose of ['0', '0.0000', '1.23456', 'abc', '-1']) {
      const r = await criar([ureia(1, dose)]);
      assert.deepEqual([r.statusCode, razao(r)], [422, 'produto_dose_invalida'], `dose ${dose}`);
    }
    const doseNumero = await criar([{ ...ureia(1), dose_por_ha: 2 }]);
    assert.equal(doseNumero.statusCode, 400, doseNumero.body);
    const outraFazenda = await criar([{ etapa: 1, produto_id: x.deOutraFazenda.id, dose_por_ha: '2' }]);
    assert.deepEqual([outraFazenda.statusCode, razao(outraFazenda)], [422, 'produto_inexistente']);
    const inativo = await criar([{ etapa: 1, produto_id: x.inativo.id, dose_por_ha: '2' }]);
    assert.deepEqual([inativo.statusCode, razao(inativo)], [422, 'produto_inativo']);
    const muitos = [];
    for (let i = 0; i < 21; i += 1) {
      const p = await prisma().produto.create({ data: { cliente_id: x.c, empresa_id: x.e.id, numero_produto: String(++seq + 9000), nome_produto: `P${i}`, unidade_principal_estoque: 'KG' } });
      muitos.push({ etapa: 1, produto_id: p.id, dose_por_ha: '1' });
    }
    const demais = await criar(muitos);
    assert.deepEqual([demais.statusCode, razao(demais)], [422, 'produtos_previstos_demais']);
    assert.deepEqual(await x.contar(), { processos: 0, previstos: 0 });

    // Sem `produtos`, o planejamento começa vazio.
    const vazio = await criar(undefined);
    assert.equal(vazio.statusCode, 201, vazio.body);
    assert.deepEqual(vazio.json()[0].etapas.map((e) => e.produtos_previstos), [[], []]);
  });

  test('o modelo não passa produto: linhas antigas do modelo não são copiadas', async () => {
    const x = await cenario();
    const m = await x.modelo();
    // Uma linha antiga, gravada quando o modelo ainda tinha produto (tabela parada).
    const etapaModelo = await prisma().modeloProcessoEtapa.findFirst({ where: { cliente_id: x.c, modelo_processo_id: m.id, ordem: 1 } });
    await prisma().modeloProcessoEtapaProduto.create({
      data: { cliente_id: x.c, modelo_processo_etapa_id: etapaModelo.id, ordem: 1, produto_id: x.ureia.id, dose_por_ha: '9' },
    });
    const a = await x.area('Pasto');
    const r = await x.req('POST', '/processos-area', { modelo_processo_id: m.id, area_ids: [a.id], data_inicio: '2027-01-05' });
    assert.equal(r.statusCode, 201, r.body);
    assert.deepEqual(r.json()[0].etapas[0].produtos_previstos, []);
    assert.equal((await x.contar()).previstos, 0);
  });
});

describe('Planejamento — trocar os produtos previstos da etapa', () => {
  test('incluir, trocar a dose e tirar com ABERTO e etapa pendente; em andamento também; o lançamento não muda; auditoria', async () => {
    const x = await cenario();
    const p = await planejamento(x, [{ produto_id: x.ureia.id, dose_por_ha: '2' }]);

    const r1 = await trocar(x, p, 1, [{ produto_id: x.ureia.id, dose_por_ha: '3.25' }, { produto_id: x.calcario.id, dose_por_ha: '1' }]);
    assert.equal(r1.statusCode, 200, r1.body);
    assert.equal(r1.json().id, p.id);
    assert.deepEqual(previstos(r1.json().etapas[0]), [[1, 'Ureia', 'KG', 3.25], [2, 'Calcario', 'TON', 1]]);
    const evento = await prisma().auditLog.findFirst({ where: { cliente_id: x.c, entidade: 'ProcessoAreaEtapa', entidade_id: p.etapas[0].id } });
    assert.ok(evento, 'a troca registra auditoria');

    // Em andamento (um lançamento sem terminar): ainda troca; o lançamento fica como estava.
    const l = await x.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/apontamentos`, { data: '2027-01-10', quantidade: 20 });
    assert.equal(l.statusCode, 201, l.body);
    assert.equal(l.json().etapas[0].situacao, 'EM_ANDAMENTO');
    const antes = l.json().etapas[0].apontamentos;
    const r2 = await trocar(x, p, 1, [{ produto_id: x.calcario.id, dose_por_ha: '0.5' }]);
    assert.equal(r2.statusCode, 200, r2.body);
    assert.deepEqual(previstos(r2.json().etapas[0]), [[1, 'Calcario', 'TON', 0.5]]);
    assert.deepEqual(r2.json().etapas[0].apontamentos, antes);

    // Lista vazia tira todos.
    const r3 = await trocar(x, p, 1, []);
    assert.equal(r3.statusCode, 200, r3.body);
    assert.deepEqual(r3.json().etapas[0].produtos_previstos, []);
    assert.equal((await x.contar()).previstos, 0);
  });

  test('mesmas regras do criar: não pede produto, repetido, dose zero, outra fazenda, inativo novo', async () => {
    const x = await cenario();
    const p = await planejamento(x);
    const naoPede = await trocar(x, p, 2, [{ produto_id: x.ureia.id, dose_por_ha: '2' }]);
    assert.deepEqual([naoPede.statusCode, razao(naoPede), naoPede.json().details?.etapa], [422, 'produto_nao_pedido', 2]);
    const rep = await trocar(x, p, 1, [{ produto_id: x.ureia.id, dose_por_ha: '2' }, { produto_id: x.ureia.id, dose_por_ha: '3' }]);
    assert.deepEqual([rep.statusCode, razao(rep)], [422, 'produto_repetido']);
    const zero = await trocar(x, p, 1, [{ produto_id: x.ureia.id, dose_por_ha: '0' }]);
    assert.deepEqual([zero.statusCode, razao(zero)], [422, 'produto_dose_invalida']);
    const fora = await trocar(x, p, 1, [{ produto_id: x.deOutraFazenda.id, dose_por_ha: '1' }]);
    assert.deepEqual([fora.statusCode, razao(fora)], [422, 'produto_inexistente']);
    const inativo = await trocar(x, p, 1, [{ produto_id: x.inativo.id, dose_por_ha: '1' }]);
    assert.deepEqual([inativo.statusCode, razao(inativo)], [422, 'produto_inativo']);
    const etapaFalsa = await x.req('PUT', `/processos-area/${p.id}/etapas/nao-existe/produtos`, { produtos: [] });
    assert.equal(etapaFalsa.statusCode, 404, etapaFalsa.body);
    assert.equal((await x.contar()).previstos, 0);
  });

  test('recusa com etapa FEITA ou PULADA e com planejamento CONCLUIDO ou CANCELADO', async () => {
    const x = await cenario();
    const ureia = [{ produto_id: x.ureia.id, dose_por_ha: '2' }];
    const p = await planejamento(x, ureia);
    const feita = await x.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/apontamentos`, { data: '2027-01-10', quantidade: 60, concluiu_etapa: true });
    assert.equal(feita.statusCode, 201, feita.body);
    assert.equal(feita.json().etapas[0].situacao, 'FEITA');
    const rFeita = await trocar(x, p, 1, []);
    assert.deepEqual([rFeita.statusCode, razao(rFeita), rFeita.json().details?.etapa], [422, 'produtos_etapa_feita', 1]);

    // Etapa 2 pulada (não pede produto, mas a regra da situação vem antes da lista).
    const p2 = await planejamento(x);
    const pulo = await x.req('POST', `/processos-area/${p2.id}/etapas/${p2.etapas[1].id}/pular`, { motivo: 'não precisa' });
    assert.equal(pulo.statusCode, 200, pulo.body);
    const rPulada = await trocar(x, p2, 2, []);
    assert.deepEqual([rPulada.statusCode, razao(rPulada)], [422, 'produtos_etapa_pulada']);

    // Concluído: etapa 1 feita e etapa 2 pulada.
    const pulo2 = await x.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[1].id}/pular`, { motivo: 'não precisa' });
    assert.equal(pulo2.statusCode, 200, pulo2.body);
    assert.equal(pulo2.json().situacao, 'CONCLUIDO');
    const rConcluido = await trocar(x, p, 1, []);
    assert.deepEqual([rConcluido.statusCode, razao(rConcluido)], [422, 'concluido']);

    const p3 = await planejamento(x, ureia);
    const canc = await x.req('POST', `/processos-area/${p3.id}/cancelar`, { motivo: 'chuva' });
    assert.equal(canc.statusCode, 200, canc.body);
    const rCancelado = await trocar(x, p3, 1, []);
    assert.deepEqual([rCancelado.statusCode, razao(rCancelado)], [422, 'cancelado']);
    // Nada mudou nos produtos previstos dos recusados.
    assert.equal((await x.contar()).previstos, 2);
  });

  test('planejamento antigo: continua com os produtos previstos que tinha; a troca mantém o inativo já previsto sem recalcular', async () => {
    const x = await cenario();
    const p = await planejamento(x);
    // Linhas gravadas antes (ex.: cópia antiga do modelo), com nome e unidade de então e um produto hoje inativo.
    await prisma().processoAreaEtapaProduto.createMany({
      data: [
        { cliente_id: x.c, processo_area_etapa_id: p.etapas[0].id, ordem: 1, produto_id: x.ureia.id, produto_nome: 'UREIA ANTIGA', unidade: 'SC', dose_por_ha: '1.5' },
        { cliente_id: x.c, processo_area_etapa_id: p.etapas[0].id, ordem: 2, produto_id: x.inativo.id, produto_nome: 'Velho', unidade: 'KG', dose_por_ha: '4' },
      ],
    });
    const lista = await x.req('GET', `/processos-area?empresa_id=${x.e.id}`);
    assert.equal(lista.statusCode, 200, lista.body);
    const doLista = lista.json().find((i) => i.id === p.id);
    assert.deepEqual(previstos(doLista.etapas[0]), [[1, 'UREIA ANTIGA', 'SC', 1.5], [2, 'Velho', 'KG', 4]]);

    // Trocar só a dose do inativo: aceita (já estava previsto) e guarda o nome e a unidade de antes.
    const r = await trocar(x, p, 1, [{ produto_id: x.ureia.id, dose_por_ha: '1.5' }, { produto_id: x.inativo.id, dose_por_ha: '5' }]);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(previstos(r.json().etapas[0]), [[1, 'UREIA ANTIGA', 'SC', 1.5], [2, 'Velho', 'KG', 5]]);
  });
});

describe('Planejamento — o lançamento usa os produtos previstos da etapa do planejamento', () => {
  test('a etapa traz os previstos do planejamento e o lançamento com o produto previsto baixa o estoque', async () => {
    const x = await cenario();
    const compra = (await x.req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
    const entrada = await x.req('POST', '/estoque/entradas', {
      empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '200', custo_unitario: '2' }],
    });
    assert.equal(entrada.statusCode, 201, entrada.body);
    const p = await planejamento(x, [{ produto_id: x.ureia.id, dose_por_ha: '2' }]);
    const etapa = p.etapas[0];
    assert.deepEqual(etapa.produtos_previstos.map((l) => [l.produto_id, l.dose_por_ha, l.unidade]), [[x.ureia.id, 2, 'KG']]);
    // O app sugere dose × ha lançados: 2 kg/ha × 20 ha = 40 kg.
    const r = await x.req('POST', `/processos-area/${p.id}/etapas/${etapa.id}/apontamentos`, {
      data: '2027-01-10', quantidade: 20, operation_id: `op-${randomUUID()}`,
      produtos: [{ produto_id: etapa.produtos_previstos[0].produto_id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '40' }],
    });
    assert.equal(r.statusCode, 201, r.body);
    assert.deepEqual(r.json().etapas[0].apontamentos[0].produtos.map((l) => [l.produto_nome, l.quantidade]), [['Ureia', 40]]);
    assert.deepEqual(previstos(r.json().etapas[0]), [[1, 'Ureia', 'KG', 2]]);
  });
});

describe('Planejamento — isolamento por cliente', () => {
  test('outro cliente não lê nem troca os produtos previstos; produto de outro cliente recusa', async () => {
    const x = await cenario();
    const y = await cenario();
    const p = await planejamento(x, [{ produto_id: x.ureia.id, dose_por_ha: '2' }]);

    const lista = await y.req('GET', `/processos-area?empresa_id=${x.e.id}`);
    assert.equal(lista.statusCode, 200, lista.body);
    assert.deepEqual(lista.json(), []);
    const troca = await y.req('PUT', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/produtos`, { produtos: [{ produto_id: y.ureia.id, dose_por_ha: '9' }] });
    assert.equal(troca.statusCode, 404, troca.body);

    const deOutro = await trocar(x, p, 1, [{ produto_id: y.ureia.id, dose_por_ha: '1' }]);
    assert.deepEqual([deOutro.statusCode, razao(deOutro)], [422, 'produto_inexistente']);
    const m = await x.modelo();
    const a = await x.area('Pasto outro');
    const criar = await x.req('POST', '/processos-area', {
      modelo_processo_id: m.id, area_ids: [a.id], data_inicio: '2027-01-05', produtos: [{ etapa: 1, produto_id: y.ureia.id, dose_por_ha: '1' }],
    });
    assert.deepEqual([criar.statusCode, razao(criar)], [422, 'produto_inexistente']);
    // O de X continua como estava.
    const deX = (await x.req('GET', `/processos-area?empresa_id=${x.e.id}`)).json().find((i) => i.id === p.id);
    assert.deepEqual(previstos(deX.etapas[0]), [[1, 'Ureia', 'KG', 2]]);
  });
});
