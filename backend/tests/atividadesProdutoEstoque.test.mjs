/**
 * ATIVIDADES-E1 — produto, dose e baixa no estoque, contra PostgreSQL real e HTTP autenticado (`app.inject`).
 *
 * - o modelo é só a atividade (sem produto): ver modeloSemProdutos.test.mjs;
 * - planejamento: o produto previsto vem do corpo do criar (nada é copiado do modelo); ver planejamentoProdutos.test.mjs;
 * - lançar com produto: a saída sai pelo motor (origem processo_area, data do apontamento, custo médio); a conferência
 *   do estoque fica limpa; `operation_id` obrigatório, repetível e com conflito de corpo; saldo insuficiente não grava;
 * - editar: mudar a data com produto recusa; trocar os produtos estorna e lança de novo; com movimento depois, 409;
 * - excluir com produto: lógico, estorna, some da etapa; o que vale segura a exclusão do processo, o excluído não;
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

/**
 * Modelo Adubação → Gradagem (só a atividade), aplicado numa área de 60 ha a partir de 05/01/2027; o planejamento
 * prevê Ureia 2 kg/ha na etapa 1 (digitado no corpo do criar).
 */
const processoComProduto = async (x, produtos = [{ produto_id: x.ureia.id, dose_por_ha: '2' }]) => {
  const m = await x.req('POST', '/modelos-processo', {
    nome: `Reforma ${++seq}`, vale_para: 'PASTAGEM',
    etapas: [{ tipo_atividade_id: x.tipoAdubacao.id }, { tipo_atividade_id: x.tipoGradagem.id, dias_apos_anterior: 5 }],
  });
  assert.equal(m.statusCode, 201, m.body);
  const a = await x.area(`Pasto ${seq}`);
  const p = await x.req('POST', '/processos-area', {
    modelo_processo_id: m.json().id, area_ids: [a.id], data_inicio: '2027-01-05',
    produtos: produtos.map((pr) => ({ etapa: 1, ...pr })),
  });
  assert.equal(p.statusCode, 201, p.body);
  return { modelo: m.json(), processo: p.json()[0] };
};

const lancar = (x, p, corpo, ordem = 1) => x.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[ordem - 1].id}/apontamentos`, corpo);
const linhaUreia = (x, quantidade = '40') => ({ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade });

describe('ATIVIDADES-E1 — produtos previstos (opções e produtos do planejamento)', () => {
  test('opções do formulário: produtos ativos da fazenda (com a unidade de estoque) e depósitos ativos', async () => {
    const x = await cenario();
    const p = await x.req('GET', `/processos-area/opcoes/produtos?empresa_id=${x.e.id}`);
    assert.equal(p.statusCode, 200, p.body);
    assert.deepEqual(p.json().itens.map((i) => [i.nome, i.unidade_estoque]).sort(), [['Calcario', 'KG'], ['GLIFOSATO', 'KG'], ['Ureia', 'KG']]);
    const l = await x.req('GET', '/processos-area/opcoes/locais');
    assert.deepEqual(l.json().itens.map((i) => i.nome), ['Galpão']);
    assert.equal((await x.req('GET', '/processos-area/opcoes/produtos')).statusCode, 400);
  });

  test('o planejamento grava os produtos previstos do corpo (nome e unidade do cadastro); produto de outra fazenda recusa', async () => {
    const x = await cenario();
    const { processo } = await processoComProduto(x, [
      { produto_id: x.ureia.id, dose_por_ha: '2' },
      { produto_id: x.glifosato.id, dose_por_ha: '3' },
    ]);
    const etapa = processo.etapas[0];
    assert.equal(etapa.pede_produto, true);
    assert.deepEqual(etapa.produtos_previstos.map((p) => [p.ordem, p.produto_id, p.produto_nome, p.unidade, p.dose_por_ha]), [
      [1, x.ureia.id, 'Ureia', 'KG', 2],
      [2, x.glifosato.id, 'GLIFOSATO', 'KG', 3],
    ]);
    assert.equal(processo.avisos, undefined);
    assert.deepEqual(processo.etapas[1].produtos_previstos, []);
    await assert.rejects(processoComProduto(x, [{ produto_id: x.glifosato2.id, dose_por_ha: '3' }]), /produto_inexistente/);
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

  test('excluir com produto: lógico, estorna, some da etapa; o que vale segura a exclusão do processo, o excluído não (D-PROD-772); com registro depois, a regra do estoque recusa', async () => {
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
    const delProc = await x.req('DELETE', `/processos-area/${processo.id}`);
    assert.deepEqual([delProc.statusCode, delProc.json().code], [409, 'PROCESSO_AREA_DELETE_BLOCKED']);

    // Um processo só com atividade excluída sai, e o estoque segue igual (D-PROD-772).
    const { processo: p2 } = await processoComProduto(x);
    const r3 = await lancar(x, p2, { data: '2027-01-12', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [linhaUreia(x, '10')] });
    assert.equal(r3.statusCode, 201, r3.body);
    assert.equal((await x.req('DELETE', `/processos-area/${p2.id}/apontamentos/${r3.json().etapas[0].apontamentos[0].id}`)).statusCode, 200);
    assert.equal((await x.req('DELETE', `/processos-area/${p2.id}`)).statusCode, 204);
    assert.equal(await x.saldo(x.ureia), 100);
    await x.conferenciaLimpa();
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

describe('D-PROD-531 — escolher lote no lançamento do planejamento', () => {
  test('lançar com lotes sai deles (vencido sem confirmação); a soma tem de fechar; editar troca os lotes; excluir devolve', async () => {
    const x = await cenario();
    const vacina = await prisma().produto.create({ data: { cliente_id: x.c, empresa_id: x.e.id, numero_produto: String(++seq + 1000), nome_produto: 'Vacina', unidade_principal_estoque: 'KG' } });
    assert.equal((await x.req('PATCH', `/produtos/${vacina.id}`, { controla_lote: true, controla_validade: true })).statusCode, 200);
    const compra = (await x.req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
    for (const [lote, validade, kg, custo] of [['VENCIDO', '2027-01-02', '10', '3'], ['NOVO', '2027-12-31', '40', '5']]) {
      const r = await x.req('POST', '/estoque/entradas', {
        empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, motivo_id: compra, data_entrada: hojeReal(),
        itens: [{ produto_id: vacina.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: kg, custo_unitario: custo, lote_fabricante: lote, data_validade: validade }],
      });
      assert.equal(r.statusCode, 201, r.body);
    }
    const ids = Object.fromEntries((await prisma().estoqueLoteNota.findMany({ where: { produto_id: vacina.id } })).map((l) => [l.lote_fabricante, l.id]));
    const disp = async () => Object.fromEntries((await prisma().estoqueLoteNota.findMany({ where: { produto_id: vacina.id } })).map((l) => [l.lote_fabricante, Number(l.quantidade_disponivel)]));
    const comLotes = (escolha) => ({
      produto_id: vacina.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: String(escolha.reduce((s, [, q]) => s + Number(q), 0)),
      lotes: escolha.map(([nome, quantidade]) => ({ estoque_lote_nota_id: ids[nome], quantidade })),
    });
    const { processo } = await processoComProduto(x, []);
    const naoFecha = await lancar(x, processo, { data: '2027-01-10', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [{ ...comLotes([['NOVO', '5']]), quantidade: '6' }] });
    assert.deepEqual([naoFecha.statusCode, razao(naoFecha)], [422, 'lotes_nao_somam']);
    const r = await lancar(x, processo, { data: '2027-01-10', quantidade: 20, operation_id: `op-${randomUUID()}`, produtos: [comLotes([['NOVO', '8'], ['VENCIDO', '2']])] });
    assert.equal(r.statusCode, 201, r.body);
    const a = r.json().etapas[0].apontamentos[0];
    assert.equal(a.produtos[0].valor_total, 46, '8 × 5 (NOVO) + 2 × 3 (VENCIDO)');
    assert.deepEqual(await disp(), { VENCIDO: 8, NOVO: 32 });
    const url = `/processos-area/${processo.id}/apontamentos/${a.id}`;
    const e = await x.req('PATCH', url, { operation_id: `op-${randomUUID()}`, produtos: [comLotes([['VENCIDO', '10']])] });
    assert.equal(e.statusCode, 200, e.body);
    assert.deepEqual(await disp(), { VENCIDO: 0, NOVO: 40 });
    const sem = await x.req('PATCH', url, { operation_id: `op-${randomUUID()}`, produtos: [{ produto_id: vacina.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '12' }] });
    assert.equal(sem.statusCode, 200, sem.body);
    assert.deepEqual(await disp(), { VENCIDO: 0, NOVO: 38 }, 'sem lotes, FEFO: o vencido primeiro');
    assert.equal((await x.req('DELETE', url)).statusCode, 200);
    assert.deepEqual(await disp(), { VENCIDO: 10, NOVO: 40 });
    await x.conferenciaLimpa();
  });
});
