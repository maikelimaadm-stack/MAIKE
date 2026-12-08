/**
 * ATIVIDADES-E1 — produto, dose e baixa no estoque, contra PostgreSQL real e HTTP autenticado (`app.inject`).
 *
 * - modelo: produto previsto só em etapa cujo tipo pede produto; dose > 0; produto repetido e inexistente recusam;
 * - aplicar: o produto previsto é copiado; de outra fazenda, pelo nome; sem correspondente, aviso;
 * - lançar com produto: a saída sai pelo motor (origem processo_area, data do apontamento, custo médio); a conferência
 *   do estoque fica limpa; `operation_id` obrigatório, repetível e com conflito de corpo; saldo insuficiente não grava;
 * - editar: mudar a data com produto recusa; trocar os produtos estorna e lança de novo; com movimento depois, 409;
 * - excluir com produto: lógico, estorna, some da etapa e segura a exclusão do processo;
 * - produto previsto não pode ser excluído do cadastro.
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
  const calcario = await produto(e.id, 'Calcario');
  const glifosato2 = await produto(e2.id, 'Glifosato');
  const glifosato = await produto(e.id, 'GLIFOSATO');
  const semOutro = await produto(e2.id, 'So na fazenda 2');
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const compra = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = async (p, kg, custo) => {
    const r = await req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: `op-${randomUUID()}`, motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: p.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: kg, custo_unitario: custo }],
    });
    assert.equal(r.statusCode, 201, r.body);
  };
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
  const saldo = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id } })).estoque_atual);
  const conferenciaLimpa = async () => {
    const rec = await req('GET', `/estoque-fisico/reconciliacao?empresa_id=${e.id}`);
    assert.equal(rec.statusCode, 200, rec.body);
    assert.deepEqual(rec.json().achados, [], rec.body.slice(0, 800));
  };
  return { c, e, e2, ureia, calcario, glifosato, glifosato2, semOutro, galpao, req, entrar, tipoAdubacao, tipoGradagem, area, saldo, conferenciaLimpa };
};

/** Modelo Adubação (com Ureia 2 kg/ha) → Gradagem, aplicado numa área de 60 ha a partir de 05/01/2027. */
const processoComProduto = async (x, produtos = [{ produto_id: x.ureia.id, dose_por_ha: '2' }]) => {
  const m = await x.req('POST', '/modelos-processo', {
    nome: `Reforma ${++seq}`, vale_para: 'PASTAGEM',
    etapas: [{ tipo_atividade_id: x.tipoAdubacao.id, produtos }, { tipo_atividade_id: x.tipoGradagem.id, dias_apos_anterior: 5 }],
  });
  assert.equal(m.statusCode, 201, m.body);
  const a = await x.area(`Pasto ${seq}`);
  const p = await x.req('POST', '/processos-area', { modelo_processo_id: m.json().id, area_ids: [a.id], data_inicio: '2027-01-05' });
  assert.equal(p.statusCode, 201, p.body);
  return { modelo: m.json(), processo: p.json()[0] };
};

const lancar = (x, p, corpo, ordem = 1) => x.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[ordem - 1].id}/apontamentos`, corpo);
const linhaUreia = (x, quantidade = '40') => ({ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade });

describe('ATIVIDADES-E1 — produtos previstos no modelo', () => {
  test('só em etapa que pede produto; dose > 0; repetido e inexistente recusam; a lista devolve nome, unidade e dose', async () => {
    const x = await cenario();
    const base = { nome: 'Modelo X', vale_para: 'PASTAGEM' };
    const naoPede = await x.req('POST', '/modelos-processo', { ...base, etapas: [{ tipo_atividade_id: x.tipoGradagem.id, produtos: [{ produto_id: x.ureia.id, dose_por_ha: '2' }] }] });
    assert.deepEqual([naoPede.statusCode, razao(naoPede), naoPede.json().field ?? naoPede.json().details?.field], [422, 'produto_nao_pedido', 'produtos']);
    const dose0 = await x.req('POST', '/modelos-processo', { ...base, etapas: [{ tipo_atividade_id: x.tipoAdubacao.id, produtos: [{ produto_id: x.ureia.id, dose_por_ha: '0' }] }] });
    assert.deepEqual([dose0.statusCode, razao(dose0)], [422, 'dose_invalida']);
    const rep = await x.req('POST', '/modelos-processo', {
      ...base, etapas: [{ tipo_atividade_id: x.tipoAdubacao.id, produtos: [{ produto_id: x.ureia.id, dose_por_ha: '2' }, { produto_id: x.ureia.id, dose_por_ha: '3' }] }],
    });
    assert.deepEqual([rep.statusCode, razao(rep)], [422, 'produto_repetido']);
    const inex = await x.req('POST', '/modelos-processo', { ...base, etapas: [{ tipo_atividade_id: x.tipoAdubacao.id, produtos: [{ produto_id: 'nao-existe', dose_por_ha: '2' }] }] });
    assert.deepEqual([inex.statusCode, razao(inex)], [422, 'produto_inexistente']);

    const { modelo } = await processoComProduto(x, [{ produto_id: x.ureia.id, dose_por_ha: '2.5' }, { produto_id: x.calcario.id, dose_por_ha: '1000' }]);
    assert.deepEqual(
      modelo.etapas[0].produtos.map((p) => [p.ordem, p.produto_nome, p.unidade, p.dose_por_ha]),
      [[1, 'Ureia', 'KG', 2.5], [2, 'Calcario', 'KG', 1000]]
    );
    assert.equal(modelo.etapas[0].pede_produto, true);
    assert.equal(modelo.etapas[1].pede_produto, false);

    // Editar só o nome mantém os produtos (as etapas são regravadas com eles).
    const ed = await x.req('PATCH', `/modelos-processo/${modelo.id}`, { nome: 'Renomeado' });
    assert.equal(ed.statusCode, 200, ed.body);
    assert.equal(ed.json().etapas[0].produtos.length, 2);

    // Produto previsto segura a exclusão do produto no cadastro (409, nunca a FK).
    const del = await x.req('DELETE', `/produtos/${x.calcario.id}`);
    assert.deepEqual([del.statusCode, del.json().code], [409, 'PRODUTO_DELETE_BLOCKED']);
  });

  test('opções do formulário: produtos ativos da fazenda (com a unidade de estoque) e depósitos ativos', async () => {
    const x = await cenario();
    const p = await x.req('GET', `/processos-area/opcoes/produtos?empresa_id=${x.e.id}`);
    assert.equal(p.statusCode, 200, p.body);
    assert.deepEqual(p.json().itens.map((i) => [i.nome, i.unidade_estoque]).sort(), [['Calcario', 'KG'], ['GLIFOSATO', 'KG'], ['Ureia', 'KG']]);
    const l = await x.req('GET', '/processos-area/opcoes/locais');
    assert.deepEqual(l.json().itens.map((i) => i.nome), ['Galpão']);
    assert.equal((await x.req('GET', '/processos-area/opcoes/produtos')).statusCode, 400);
  });

  test('aplicar copia o previsto; de outra fazenda vale o mesmo nome nesta; sem correspondente, aviso', async () => {
    const x = await cenario();
    const { processo } = await processoComProduto(x, [
      { produto_id: x.ureia.id, dose_por_ha: '2' },
      { produto_id: x.glifosato2.id, dose_por_ha: '3' },
      { produto_id: x.semOutro.id, dose_por_ha: '1' },
    ]);
    const etapa = processo.etapas[0];
    assert.equal(etapa.pede_produto, true);
    assert.deepEqual(etapa.produtos_previstos.map((p) => [p.produto_id, p.produto_nome, p.unidade, p.dose_por_ha]), [
      [x.ureia.id, 'Ureia', 'KG', 2],
      [x.glifosato.id, 'GLIFOSATO', 'KG', 3],
    ]);
    assert.deepEqual(processo.avisos.map((a) => [a.tipo, a.etapa, a.produto_nome]), [['produto_nao_copiado', 1, 'So na fazenda 2']]);
  });
});

describe('ATIVIDADES-E1 — lançar com produto (o estoque baixa)', () => {
  test('a saída sai pelo motor com a data do apontamento; a etapa mostra o gasto; repetir devolve o mesmo; conferência limpa', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, '100', '2');
    await x.entrar(x.ureia, '100', '4');
    const { processo } = await processoComProduto(x);
    const corpo = { data: '2027-01-10', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [linhaUreia(x)] };
    const r = await lancar(x, processo, corpo);
    assert.equal(r.statusCode, 201, r.body);
    const apont = r.json().etapas[0].apontamentos[0];
    assert.equal(apont.produtos.length, 1);
    const l = apont.produtos[0];
    assert.deepEqual([l.produto_nome, l.local_nome, l.quantidade, l.quantidade_estoque, l.valor_total], ['Ureia', 'Galpão', 40, 40, 120]);
    assert.equal(await x.saldo(x.ureia), 160);
    const mov = await prisma().movimentacaoEstoque.findFirst({ where: { cliente_id: x.c, origem_sistema: 'processo_area' } });
    assert.deepEqual([mov.tipo_movimentacao, mov.tipo_detalhado, mov.lancamento_origem_id, mov.data_movimentacao.toISOString().slice(0, 10)], [
      'Saída', 'saida_processo_area', apont.id, '2027-01-10',
    ]);
    assert.match(mov.numero_movimentacao, /^\d+$/);

    // Repetir com a mesma operation_id não baixa de novo; com outro corpo, conflito.
    const rep = await lancar(x, processo, corpo);
    assert.equal(rep.statusCode, 201, rep.body);
    assert.equal(await x.saldo(x.ureia), 160);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 1);
    const outro = await lancar(x, processo, { ...corpo, quantidade: 10 });
    assert.deepEqual([outro.statusCode, outro.json().code], [409, 'IDEMPOTENCY_CONFLICT']);
    await x.conferenciaLimpa();
  });

  test('recusas: sem operation_id, tipo que não pede produto, par duplicado, quantidade em número, saldo insuficiente (nada gravado)', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, '10', '2');
    const { processo } = await processoComProduto(x);
    const sem = await lancar(x, processo, { data: '2027-01-10', quantidade: 20, produtos: [linhaUreia(x)] });
    assert.deepEqual([sem.statusCode, razao(sem)], [422, 'operation_id_obrigatorio']);
    const naoPede = await lancar(x, processo, { data: '2027-01-12', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [linhaUreia(x)] }, 2);
    assert.deepEqual([naoPede.statusCode, razao(naoPede)], [422, 'produto_nao_pedido']);
    const dup = await lancar(x, processo, { data: '2027-01-10', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [linhaUreia(x, '1'), linhaUreia(x, '2')] });
    assert.deepEqual([dup.statusCode, razao(dup)], [422, 'par_duplicado']);
    const numero = await lancar(x, processo, { data: '2027-01-10', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [{ ...linhaUreia(x), quantidade: 5 }] });
    assert.equal(numero.statusCode, 400, numero.body);
    const falta = await lancar(x, processo, { data: '2027-01-10', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [linhaUreia(x, '40')] });
    assert.deepEqual([falta.statusCode, falta.json().code], [422, 'ESTOQUE_SALDO_INSUFICIENTE']);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0);
    assert.equal(await x.saldo(x.ureia), 10);
  });

  test('editar: mudar a data com produto recusa; trocar os produtos estorna e lança de novo; com movimento depois, 409', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, '100', '2');
    await x.entrar(x.calcario, '1000', '1');
    const { processo } = await processoComProduto(x);
    const r = await lancar(x, processo, { data: '2027-01-10', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [linhaUreia(x)] });
    const apont = r.json().etapas[0].apontamentos[0];
    const url = `/processos-area/${processo.id}/apontamentos/${apont.id}`;

    const data = await x.req('PATCH', url, { data: '2027-01-11' });
    assert.deepEqual([data.statusCode, razao(data)], [422, 'data_com_produto']);
    const soHa = await x.req('PATCH', url, { quantidade: 25 });
    assert.equal(soHa.statusCode, 200, soHa.body);
    assert.equal(soHa.json().etapas[0].apontamentos[0].produtos.length, 1);

    const troca = await x.req('PATCH', url, {
      data: '2027-01-11', operation_id: `op-${randomUUID()}`,
      produtos: [linhaUreia(x, '30'), { produto_id: x.calcario.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '500' }],
    });
    assert.equal(troca.statusCode, 200, troca.body);
    const novas = troca.json().etapas[0].apontamentos[0].produtos;
    assert.deepEqual(novas.map((l) => [l.produto_nome, l.quantidade]), [['Ureia', 30], ['Calcario', 500]]);
    assert.equal(await x.saldo(x.ureia), 70);
    assert.equal(await x.saldo(x.calcario), 500);
    assert.equal(await prisma().apontamentoAtividadeProduto.count({ where: { cliente_id: x.c } }), 3, 'a linha estornada fica');
    await x.conferenciaLimpa();

    // Outro movimento da Ureia no Galpão depois: a edição dos produtos não é possível.
    await x.entrar(x.ureia, '10', '2');
    const depois = await x.req('PATCH', url, { operation_id: `op-${randomUUID()}`, produtos: [linhaUreia(x, '20')] });
    assert.deepEqual([depois.statusCode, depois.json().code], [409, 'APONTAMENTO_PRODUTO_MOVIMENTO_POSTERIOR']);
  });

  test('excluir com produto: lógico, estorna, some da etapa e segura a exclusão do processo; com registro depois, a regra do estoque recusa', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, '100', '2');
    const { processo } = await processoComProduto(x);
    const r = await lancar(x, processo, { data: '2027-01-10', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [linhaUreia(x)] });
    const apont = r.json().etapas[0].apontamentos[0];
    const del = await x.req('DELETE', `/processos-area/${processo.id}/apontamentos/${apont.id}`);
    assert.equal(del.statusCode, 200, del.body);
    const etapa = del.json().etapas[0];
    assert.deepEqual([etapa.apontamentos.length, etapa.situacao], [0, 'PENDENTE']);
    assert.equal(await x.saldo(x.ureia), 100);
    const gravado = await prisma().apontamentoAtividade.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: apont.id } } });
    assert.ok(gravado.excluido_em, 'exclusão lógica');
    const linha = await prisma().apontamentoAtividadeProduto.findFirst({ where: { cliente_id: x.c } });
    assert.ok(linha.movimentacao_estorno_id, 'a linha ganha o estorno');
    await x.conferenciaLimpa();

    const delProc = await x.req('DELETE', `/processos-area/${processo.id}`);
    assert.deepEqual([delProc.statusCode, delProc.json().code], [409, 'PROCESSO_AREA_DELETE_BLOCKED']);

    // Outro lançamento, e uma entrada da Ureia no Galpão depois dele: só o mais recente sai (a regra da saída manual).
    const r2 = await lancar(x, processo, { data: '2027-01-11', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [linhaUreia(x, '10')] });
    assert.equal(r2.statusCode, 201, r2.body);
    await x.entrar(x.ureia, '10', '4');
    const apont2 = r2.json().etapas[0].apontamentos[0];
    const bloqueado = await x.req('DELETE', `/processos-area/${processo.id}/apontamentos/${apont2.id}`);
    assert.deepEqual([bloqueado.statusCode, bloqueado.json().code], [409, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR']);
    assert.equal(await x.saldo(x.ureia), 100);
    const ainda = await prisma().apontamentoAtividade.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: apont2.id } } });
    assert.equal(ainda.excluido_em, null);
  });

  test('sem produto, excluir continua apagando de verdade e o processo pode ser excluído', async () => {
    const x = await cenario();
    const { processo } = await processoComProduto(x);
    const r = await lancar(x, processo, { data: '2027-01-10', quantidade: 20 });
    assert.equal(r.statusCode, 201, r.body);
    const apont = r.json().etapas[0].apontamentos[0];
    assert.equal((await x.req('DELETE', `/processos-area/${processo.id}/apontamentos/${apont.id}`)).statusCode, 200);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0);
    assert.equal((await x.req('DELETE', `/processos-area/${processo.id}`)).statusCode, 204);
  });
});
