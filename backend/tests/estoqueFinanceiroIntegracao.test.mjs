/**
 * D-PROD-673 (Estoque × Financeiro, etapa 06) — a integração começada por qualquer um dos dois lados. PostgreSQL real,
 * HTTP autenticado.
 *
 *  I1  lote e validade na LINHA da compra: o rascunho guarda, o detalhe mostra, a confirmação usa o da linha (o corpo,
 *      quando traz, vale); na venda e no serviço a linha não aceita lote.
 *  I2  "só financeiro": a compra com mercadoria confirma sem mexer no estoque (NENHUM), sem a permissão do Estoque; não
 *      combina com vínculo nem lotes; o cancelamento não estorna nada.
 *  I3  "ligar depois": a entrada manual registrada depois liga ao lançamento só financeiro (vira VINCULADO; estoque e
 *      títulos intactos); recusas (lançamento que já mexeu no estoque, outro fornecedor, versão); idempotente.
 *  I4  "Gerar conta a pagar/receber" no Estoque: a entrada (ou a saída) nasce com o lançamento já ligado, na mesma
 *      transação; sem a ação de confirmar da Central, ou com o lançamento inválido, nada é gravado (nem a entrada).
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { acoes, codigo, docCom, foto, fotoEstoque, linhaTela, montarTenant, motivo, opId, prisma } from './gestaoP3Cenario.mjs';

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof acoes>} */
let A;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  A = acoes(app);
});
after(async () => {
  await app.close();
  await encerrar();
});

const HOJE = '2027-06-10';
const estoque = async (produto) => (await prisma().produto.findUnique({ where: { id: produto.id } })).estoque_atual.toFixed(4);
const movimentos = (c) => prisma().movimentacaoEstoque.count({ where: { cliente_id: c } });
const motivosDe = async (s) => {
  const ent = (await A.ok(A.req('GET', '/estoque/motivos-entrada', s.token))).items;
  const sai = (await A.ok(A.req('GET', '/estoque/motivos-saida', s.token))).items;
  return { compra: ent.find((m) => m.nome === 'Compra').id, perda: sai.find((m) => m.nome === 'Perda').id };
};
const corpoEntrada = (s, m, { produto, kg = '100', custo = '20', documento = null, fornecedor = s.e1.forn } = /** @type {any} */ ({})) => ({
  empresa_id: s.e1.id, operation_id: `en-${randomUUID()}`, motivo_id: m.compra, data_entrada: HOJE, fornecedor_id: fornecedor?.id ?? null, documento_numero: documento,
  itens: [{ produto_id: produto.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade: kg, custo_unitario: custo }],
});
const corpoSaida = (s, m, { produto, kg = '10', documento = null }) => ({
  empresa_id: s.e1.id, operation_id: `sa-${randomUUID()}`, motivo_id: m.perda, data_saida: HOJE, documento_numero: documento,
  itens: [{ produto_id: produto.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade: kg }],
});
/** O documento do lançamento SEM empresa_id e direcao (o "Gerar a pagar/receber" do Estoque). */
const semEmpresa = (doc) => Object.fromEntries(Object.entries(doc).filter(([k]) => k !== 'empresa_id' && k !== 'direcao'));
const vincular = (s, d, vinculoId, extra = {}) =>
  A.req('POST', `/operacoes-financeiras/${d.id}/vincular-estoque`, s.token, { empresa_id: s.e1.id, operation_id: opId(), versao: d.versao, vinculo_estoque_id: vinculoId, ...extra });
const FIN = { visualizar: true, novo: true, salvar: true, editar: true, excluir: true, confirmar: true, cancelar: true };
/** Conta com a Central (ações dadas) e, se vier, a tela do Estoque com as ações dadas. */
const contaCom = (s, fin = FIN, estoqueAcoes = null) => s.conta({
  modulos_permitidos: ['gestao-rural', 'suporte-mapa'],
  permissoes_telas: [linhaTela(fin), ...(estoqueAcoes ? [{ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, ...estoqueAcoes }] : [])],
});
const comLote = (doc, lote, validade = null) => ({ ...doc, itens: doc.itens.map((i) => ({ ...i, lote_fabricante: lote, data_validade: validade })) });

// ─────────────────────────────────────────────────────────────────────────────
describe('I1 — lote e validade na linha da compra', () => {
  test('o rascunho guarda, o detalhe mostra e a confirmação usa o da linha; o do corpo vale quando vem', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    await A.ok(A.req('PATCH', `/produtos/${e.sal.id}`, s.token, { controla_lote: true, controla_validade: true }));
    // sem lote na linha nem no corpo: o motor exige (como antes)
    const semLote = await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '2' }]));
    assert.equal(semLote.itens[0].lote_fabricante, null);
    const recusa = await A.confirmarReq(s.token, semLote, e.id);
    assert.equal(recusa.statusCode, 422, recusa.body);
    // com lote na linha: guardado e usado na confirmação
    const d = await A.criar(s.token, comLote(docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '2' }]), ' L-77 ', '2028-01-31'));
    assert.deepEqual([d.itens[0].lote_fabricante, d.itens[0].data_validade], ['L-77', '2028-01-31']);
    const c = await A.confirmar(s.token, d, e.id);
    const lote = await prisma().estoqueLoteNota.findUnique({ where: { id: c.itens[0].estoque_lote_nota_id } });
    assert.deepEqual([lote.lote_fabricante, lote.data_validade.toISOString().slice(0, 10)], ['L-77', '2028-01-31']);
    // o corpo da confirmação vale sobre o da linha
    const d2 = await A.criar(s.token, comLote(docCom(e, s.local, [{ produto: e.sal, quantidade: '5', valor_unitario: '2' }]), 'DA-LINHA', '2028-02-28'));
    const c2 = await A.confirmar(s.token, d2, e.id, { lotes_por_item: [{ item_ordem: 1, lote_fabricante: 'DO-CORPO', data_validade: '2028-03-31' }] });
    assert.equal((await prisma().estoqueLoteNota.findUnique({ where: { id: c2.itens[0].estoque_lote_nota_id } })).lote_fabricante, 'DO-CORPO');
  });

  test('na venda e no serviço a linha não aceita lote; validade fora do formato recusada', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const venda = await A.req('POST', '/operacoes-financeiras', s.token, { ...comLote(docCom(e, s.local, [{ produto: e.sal, quantidade: '1', valor_unitario: '2' }], { direcao: 'RECEBER' }), 'L1'), operation_id: opId() });
    assert.equal(venda.statusCode, 400, venda.body);
    assert.equal(motivo(venda), 'lote_na_venda');
    const base = docCom(e, s.local, [{ produto: e.sal, quantidade: '1', valor_unitario: '2' }]);
    const servico = { ...base, itens: [{ tipo_item: 'SERVICO', unidade: 'UN', quantidade: '1', valor_unitario: '2', descricao: 'frete', lote_fabricante: 'L1' }] };
    const r = await A.req('POST', '/operacoes-financeiras', s.token, { ...servico, operation_id: opId() });
    assert.equal(r.statusCode, 400, r.body);
    assert.equal(motivo(r), 'nao_permitido_em_servico');
    const validade = await A.req('POST', '/operacoes-financeiras', s.token, { ...comLote(base, 'L1', '2028-02-30'), operation_id: opId() });
    assert.equal(validade.statusCode, 400, validade.body);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('I2 — "só financeiro" (efeito NENHUM)', () => {
  test('confirma sem mexer no estoque, sem a permissão do Estoque; retificável; o cancelamento não estorna nada', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    // usuário só do Financeiro (sem a ação de entrada do Estoque)
    const so = await contaCom(s);
    const d = await A.criar(so.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '3' }], { documento_referencia: 'NF-300' }));
    const movAntes = await movimentos(s.c);
    const comVinculo = await A.confirmarReq(so.token, d, e.id, { efeito_estoque: 'NENHUM', vinculo_estoque_id: randomUUID() });
    assert.equal(motivo(comVinculo), 'so_financeiro_com_vinculo', comVinculo.body);
    const comLotes = await A.confirmarReq(so.token, d, e.id, { efeito_estoque: 'NENHUM', lotes_por_item: [{ item_ordem: 1, lote_fabricante: 'X' }] });
    assert.equal(motivo(comLotes), 'lotes_sem_estoque', comLotes.body);
    const c = await A.confirmar(so.token, d, e.id, { efeito_estoque: 'NENHUM' });
    assert.equal(c.efeito_estoque, 'NENHUM');
    assert.deepEqual(c.titulos.map((t) => t.status), ['ABERTO']);
    assert.equal(c.itens[0].movimentacao_estoque_id ?? null, null);
    assert.equal(await estoque(e.sal), '0.0000');
    assert.equal(await movimentos(s.c), movAntes);
    // a entrada manual do mesmo documento NÃO é recusada (o natural é registrar a entrada e ligar)
    const m = await motivosDe(s);
    await A.ok(A.req('POST', '/estoque/entradas', s.token, corpoEntrada(s, m, { produto: e.sal, kg: '10', custo: '3', documento: 'NF-300' })), 201);
    // D-PROD-674: retificável (substituição só financeira) e excluível, sem nada físico a provar
    const eleg = await A.ok(A.req('GET', `/operacoes-financeiras/${c.id}/elegibilidade?empresa_id=${e.id}`, so.token));
    assert.equal(eleg.editar.permitido, true, JSON.stringify(eleg.editar));
    // cancelar sem a permissão do Estoque: só o financeiro
    const antes = await fotoEstoque(s.c);
    const cancelado = await A.ok(A.cancelarReq(so.token, c.id, e.id));
    assert.equal(cancelado.status, 'CANCELADO');
    assert.equal(await fotoEstoque(s.c), antes, 'nada no estoque mudou');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('I3 — ligar depois a entrada/saída ao lançamento só financeiro', () => {
  test('a compra só financeiro liga à entrada registrada depois; títulos e estoque intactos; idempotente', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const c = await A.confirmar(s.token, await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '40', valor_unitario: '5' }])), e.id, { efeito_estoque: 'NENHUM' });
    const entrada = await A.ok(A.req('POST', '/estoque/entradas', s.token, corpoEntrada(s, m, { produto: e.sal, kg: '40', custo: '5' })), 201);
    assert.equal(await estoque(e.sal), '40.0000');
    const movAntes = await movimentos(s.c);
    // versão errada
    const velha = await vincular(s, { ...c, versao: c.versao - 1 }, entrada.id);
    assert.equal(velha.statusCode, 409, velha.body);
    const corpo = { empresa_id: e.id, operation_id: opId(), versao: c.versao, vinculo_estoque_id: entrada.id };
    const ligado = await A.ok(A.req('POST', `/operacoes-financeiras/${c.id}/vincular-estoque`, s.token, corpo));
    assert.equal(ligado.efeito_estoque, 'VINCULADO');
    assert.deepEqual(ligado.vinculo_estoque, { tipo: 'entrada', id: entrada.id, numero: entrada.numero });
    assert.equal(ligado.versao, c.versao + 1);
    assert.deepEqual(ligado.titulos.map((t) => [t.status, t.valor]), c.titulos.map((t) => [t.status, t.valor]));
    assert.equal(await estoque(e.sal), '40.0000');
    assert.equal(await movimentos(s.c), movAntes);
    assert.equal((await prisma().entradaEstoque.findUnique({ where: { id: entrada.id } })).operacao_financeira_id, c.id);
    const replay = await A.ok(A.req('POST', `/operacoes-financeiras/${c.id}/vincular-estoque`, s.token, corpo));
    assert.equal(replay.replay, true);
    // já ligado: um segundo vínculo é recusado
    const outra = await A.ok(A.req('POST', '/estoque/entradas', s.token, corpoEntrada(s, m, { produto: e.sal, kg: '1', custo: '5' })), 201);
    assert.equal(motivo(await vincular(s, ligado, outra.id)), 'ja_vinculado');
  });

  test('recusas: lançamento que já mexeu no estoque, outro fornecedor, sem a ação do Estoque; nada gravado', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const gera = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '5', valor_unitario: '5' }]));
    const entrada = await A.ok(A.req('POST', '/estoque/entradas', s.token, corpoEntrada(s, m, { produto: e.sal, kg: '5', custo: '5', fornecedor: e.prest })), 201);
    const antes = await foto(s.c);
    assert.equal(motivo(await vincular(s, gera, entrada.id)), 'nao_e_so_financeiro');
    const so = await A.confirmar(s.token, await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '5', valor_unitario: '5' }])), e.id, { efeito_estoque: 'NENHUM' });
    const depoisDoSo = await foto(s.c);
    assert.equal(motivo(await vincular(s, so, entrada.id)), 'outro_parceiro');
    const semEstoque = await contaCom(s);
    const r = await A.req('POST', `/operacoes-financeiras/${so.id}/vincular-estoque`, semEstoque.token, { empresa_id: e.id, operation_id: opId(), versao: so.versao, vinculo_estoque_id: entrada.id });
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(await foto(s.c), depoisDoSo, 'nada gravado pelas recusas');
    assert.notEqual(antes, depoisDoSo);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('I4 — "Gerar conta a pagar/receber" no Estoque (o lançamento nasce ligado)', () => {
  test('a entrada nasce com a compra ligada: estoque uma vez, títulos abertos; idempotente', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const documento = semEmpresa(docCom(e, s.local, [{ produto: e.sal, quantidade: '30', valor_unitario: '4' }], { documento_referencia: 'NF-400' }));
    const corpo = { ...corpoEntrada(s, m, { produto: e.sal, kg: '30', custo: '4', documento: 'NF-400' }), financeiro: { documento } };
    const r = await A.ok(A.req('POST', '/estoque/entradas', s.token, corpo), 201);
    assert.ok(r.lancamento_gerado?.id, JSON.stringify(r));
    assert.equal(r.operacao_financeira_id, r.lancamento_gerado.id);
    const op = await A.detalhe(s.token, r.lancamento_gerado.id, e.id);
    assert.equal(op.status, 'CONFIRMADO');
    assert.equal(op.efeito_estoque, 'VINCULADO');
    assert.deepEqual(op.titulos.map((t) => [t.status, t.valor]), [['ABERTO', '120.00']]);
    assert.equal(await estoque(e.sal), '30.0000', 'a mercadoria entrou uma vez (pela entrada)');
    const antes = await foto(s.c);
    const replay = await A.ok(A.req('POST', '/estoque/entradas', s.token, corpo));
    assert.equal(replay.replay, true);
    assert.equal(await foto(s.c), antes);
  });

  test('a saída nasce com a venda ligada (baixa uma vez)', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    await A.ok(A.req('POST', '/estoque/entradas', s.token, corpoEntrada(s, m, { produto: e.sal, kg: '50', custo: '2' })), 201);
    const documento = semEmpresa(docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '9' }], { direcao: 'RECEBER' }));
    const r = await A.ok(A.req('POST', '/estoque/saidas', s.token, { ...corpoSaida(s, m, { produto: e.sal, kg: '10', documento: 'VD-9' }), financeiro: { documento } }), 201);
    const op = await A.detalhe(s.token, r.lancamento_gerado.id, e.id);
    assert.equal(op.efeito_estoque, 'VINCULADO');
    assert.equal(op.direcao, 'RECEBER');
    assert.deepEqual(op.vinculo_estoque, { tipo: 'saida', id: r.id, numero: r.numero });
    assert.equal(await estoque(e.sal), '40.0000', 'baixou uma vez (pela saída)');
  });

  test('sem a ação de confirmar da Central, ou com produto fora da entrada: nada gravado, nem a entrada', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const soEstoque = await contaCom(s, { visualizar: true }, { entrada: true, saida: true });
    const documento = semEmpresa(docCom(e, s.local, [{ produto: e.sal, quantidade: '1', valor_unitario: '1' }]));
    const antes = await foto(s.c);
    const semPermissao = await A.req('POST', '/estoque/entradas', soEstoque.token, { ...corpoEntrada(s, m, { produto: e.sal, kg: '1', custo: '1' }), financeiro: { documento } });
    assert.equal(semPermissao.statusCode, 403, semPermissao.body);
    const fora = semEmpresa(docCom(e, s.local, [{ produto: e.milho, quantidade: '1', valor_unitario: '1' }]));
    const r = await A.req('POST', '/estoque/entradas', s.token, { ...corpoEntrada(s, m, { produto: e.sal, kg: '1', custo: '1' }), financeiro: { documento: fora } });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(codigo(r), 'OPERACAO_VINCULO_ESTOQUE_INVALIDO');
    assert.equal(motivo(r), 'produto_fora_do_documento');
    assert.equal(await foto(s.c), antes, 'nem a entrada nem o lançamento');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// D-PROD-674 (etapa 07): editar, desligar e conferir quantidade com vínculo.
const retificarReq = (s, c, doc, extra = {}) =>
  A.req('POST', `/operacoes-financeiras/${c.id}/retificar`, s.token, { ...doc, versao: c.versao, motivo: 'corrigir valor', operation_id: opId(), ...extra });
const ligadaA = async (s, m, { kg = '20', custo = '5', documento = 'NF-700' } = {}) => {
  const e = s.e1;
  const entrada = await A.ok(A.req('POST', '/estoque/entradas', s.token, corpoEntrada(s, m, { produto: e.sal, kg, custo, documento })), 201);
  const doc = docCom(e, s.local, [{ produto: e.sal, quantidade: kg, valor_unitario: custo }], { documento_referencia: documento });
  const c = await A.confirmar(s.token, await A.criar(s.token, doc), e.id, { vinculo_estoque_id: entrada.id });
  return { entrada, doc, c };
};

/*
 * D-PROD-674 (etapa 07)
 *  I5  retificar o ligado e o só financeiro: substituição só financeira (o mesmo efeito; o ligado continua ligado ao
 *      mesmo documento, conferido de novo); outro fornecedor, troca de direção e lotes recusados.
 *  I6  desligar: o lançamento vira só financeiro, a entrada fica sem vínculo (e pode ser ligada de novo).
 *  I7  quantidade diferente do documento: grava e avisa; a entrada ligada não perde o produto do lançamento.
 */
describe('I5 — retificar o lançamento que não mexeu no estoque (substituição só financeira)', () => {
  test('o ligado se retifica: continua ligado (ao documento novo), estoque intacto; outro fornecedor, troca de direção e lotes recusados', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const { entrada, doc, c } = await ligadaA(s, m);
    const antesEstoque = await fotoEstoque(s.c);
    const novoPreco = docCom(e, s.local, [{ produto: e.sal, quantidade: '20', valor_unitario: '6' }], { documento_referencia: 'NF-700' });
    // recusas primeiro (nada gravado)
    const antes = await foto(s.c);
    assert.equal(motivo(await retificarReq(s, c, { ...novoPreco, parceiro_id: e.prest.id })), 'outro_parceiro');
    const venda = await retificarReq(s, c, docCom(e, s.local, [{ produto: e.sal, quantidade: '20', valor_unitario: '6' }], { direcao: 'RECEBER' }));
    assert.equal(venda.statusCode, 409, venda.body);
    assert.ok(JSON.stringify(venda.json()).includes('vinculado_direcao'), venda.body);
    const comLotes = await retificarReq(s, c, novoPreco, { lotes_por_item: [{ item_ordem: 1, lote_fabricante: 'L' }] });
    assert.equal(motivo(comLotes), 'lotes_sem_estoque', comLotes.body);
    assert.equal(await foto(s.c), antes, 'nada gravado pelas recusas');
    // a correção do preço
    const r = await A.ok(retificarReq(s, c, novoPreco));
    assert.equal(r.retificacao.modo, 'SUBSTITUICAO');
    assert.equal(r.efeito_estoque, 'VINCULADO');
    assert.deepEqual(r.vinculo_estoque, { tipo: 'entrada', id: entrada.id, numero: entrada.numero });
    assert.deepEqual(r.titulos.map((t) => t.valor), ['120.00']);
    assert.equal((await prisma().entradaEstoque.findUnique({ where: { id: entrada.id } })).operacao_financeira_id, r.id);
    assert.equal(await fotoEstoque(s.c), antesEstoque, 'nada no estoque mudou');
    void doc;
  });

  test('o só financeiro se retifica sem a permissão do Estoque e continua só financeiro', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const so = await contaCom(s);
    const c = await A.confirmar(so.token, await A.criar(so.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '3', valor_unitario: '3' }])), e.id, { efeito_estoque: 'NENHUM' });
    const antes = await fotoEstoque(s.c);
    const r = await A.ok(A.req('POST', `/operacoes-financeiras/${c.id}/retificar`, so.token,
      { ...docCom(e, s.local, [{ produto: e.sal, quantidade: '4', valor_unitario: '3' }]), versao: c.versao, motivo: 'eram 4', operation_id: opId() }));
    assert.equal(r.efeito_estoque, 'NENHUM');
    assert.deepEqual(r.titulos.map((t) => t.valor), ['12.00']);
    assert.equal(await fotoEstoque(s.c), antes);
  });
});

describe('I6 — desligar o lançamento do documento do Estoque', () => {
  test('o ligado vira só financeiro (títulos intactos); a entrada fica sem vínculo e pode ser excluída; o não ligado recusa', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const { entrada, c } = await ligadaA(s, m, { documento: 'NF-800' });
    const corpo = { empresa_id: e.id, operation_id: opId(), versao: c.versao };
    const r = await A.ok(A.req('POST', `/operacoes-financeiras/${c.id}/desvincular-estoque`, s.token, corpo));
    assert.equal(r.efeito_estoque, 'NENHUM');
    assert.equal(r.vinculo_estoque, null);
    assert.deepEqual(r.titulos.map((t) => [t.status, t.valor]), c.titulos.map((t) => [t.status, t.valor]));
    assert.equal((await prisma().entradaEstoque.findUnique({ where: { id: entrada.id } })).operacao_financeira_id, null);
    assert.equal((await A.ok(A.req('POST', `/operacoes-financeiras/${c.id}/desvincular-estoque`, s.token, corpo))).replay, true);
    assert.equal(motivo(await A.req('POST', `/operacoes-financeiras/${c.id}/desvincular-estoque`, s.token, { ...corpo, operation_id: opId(), versao: r.versao })), 'nao_vinculado');
    // e pode ligar de novo (só financeiro → ligar depois)
    const relig = await A.ok(vincular(s, r, entrada.id));
    assert.equal(relig.efeito_estoque, 'VINCULADO');
  });
});

describe('I7 — quantidade diferente avisa; a entrada ligada não perde o produto do lançamento', () => {
  test('ligar com quantidade diferente grava e avisa; editar a entrada ligada sem o produto é recusado, mudar a quantidade passa', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const entrada = await A.ok(A.req('POST', '/estoque/entradas', s.token, corpoEntrada(s, m, { produto: e.sal, kg: '20', custo: '5', documento: 'NF-900' })), 201);
    const d = await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '18', valor_unitario: '5' }], { documento_referencia: 'NF-900' }));
    const c = await A.confirmar(s.token, d, e.id, { vinculo_estoque_id: entrada.id });
    assert.equal(c.efeito_estoque, 'VINCULADO');
    assert.deepEqual(c.avisos?.map((a) => [a.codigo, a.quantidade_lancamento, a.quantidade_documento]), [['quantidade_diferente_do_estoque', '18.0000', '20.0000']]);
    const editar = (itens) => A.req('PATCH', `/estoque/entradas/${entrada.id}`, s.token, {
      ...corpoEntrada(s, m, { produto: e.sal, documento: 'NF-900' }), itens, versao: entrada.versao, motivo_edicao: 'conferência', operation_id: `ed-${randomUUID()}`,
    });
    const antes = await foto(s.c);
    const semProduto = await editar([{ produto_id: e.milho.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade: '20', custo_unitario: '5' }]);
    assert.equal(semProduto.statusCode, 409, semProduto.body);
    assert.equal(codigo(semProduto), 'ENTRADA_ESTOQUE_VINCULADA');
    assert.equal(motivo(semProduto), 'produto_do_lancamento_removido');
    assert.equal(await foto(s.c), antes, 'nada gravado');
    await A.ok(editar([{ produto_id: e.sal.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade: '18', custo_unitario: '5' }]));
    assert.equal(await estoque(e.sal), '18.0000');
  });
});

/*
 * D-PROD-675 (etapa 08)
 *  I8  a compra/venda da Central é UM documento na consulta do Estoque (J9), com o número do lançamento; a venda
 *      confirmada mostra o custo das mercadorias e o resultado (J25); o detalhe da entrada mostra o lançamento ligado
 *      (número e situação, sem valores).
 */
describe('I8 — consulta por documento, resultado da venda e lançamento ligado no detalhe', () => {
  test('compra com 2 produtos = 1 documento; venda com custo e resultado; entrada mostra o lançamento ligado', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const compra = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '2' }, { produto: e.milho, quantidade: '5', valor_unitario: '4' }]));
    const docs = (await A.ok(A.req('GET', `/estoque/documentos?empresa_id=${e.id}`, s.token))).items;
    const daCompra = docs.filter((d) => d.lancamento_origem_id === compra.id);
    assert.equal(daCompra.length, 1, JSON.stringify(docs));
    assert.equal(daCompra[0].tipo_documento, 'financeiro');
    assert.equal(daCompra[0].numero, compra.numero);
    assert.equal(daCompra[0].itens.length, 2);
    assert.equal(compra.resultado_venda, null, 'compra não tem resultado de venda');
    // venda GERA: custo pelo custo médio (2/kg) → receita 10×5 = 50, custo 20, resultado 30
    const venda = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '5' }], { direcao: 'RECEBER' }));
    assert.deepEqual(venda.resultado_venda, { receita_mercadorias: '50.00', custo_mercadorias: '20.00', resultado: '30.00' });
    // entrada ligada: o detalhe mostra o lançamento (número e situação)
    const { entrada, c } = await ligadaA(s, m, { documento: 'NF-950' });
    const det = await A.ok(A.req('GET', `/estoque/entradas/${entrada.id}?empresa_id=${e.id}`, s.token));
    assert.deepEqual(det.lancamento_financeiro, { id: c.id, numero: c.numero, status: 'CONFIRMADO', direcao: 'PAGAR', situacao_financeira: 'EM_ABERTO', parcelas: 1, parcelas_quitadas: 0 });
  });
});

/*
 * D-PROD-676 (etapa 09) — fechamento
 *  I9  concorrência: dois lançamentos só financeiro ligando a MESMA entrada ao mesmo tempo → um liga, o outro é
 *      recusado (documento_ja_vinculado); a entrada fica com um vínculo só.
 */
describe('I9 — concorrência no vínculo', () => {
  test('dois "ligar depois" na mesma entrada ao mesmo tempo: exatamente um liga', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const entrada = await A.ok(A.req('POST', '/estoque/entradas', s.token, corpoEntrada(s, m, { produto: e.sal, kg: '10', custo: '1' })), 201);
    const a = await A.confirmar(s.token, await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '1' }])), e.id, { efeito_estoque: 'NENHUM' });
    const b = await A.confirmar(s.token, await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '1' }])), e.id, { efeito_estoque: 'NENHUM' });
    const [ra, rb] = await Promise.all([vincular(s, a, entrada.id), vincular(s, b, entrada.id)]);
    const codigos = [ra.statusCode, rb.statusCode].sort();
    assert.deepEqual(codigos, [200, 409], `${ra.body} | ${rb.body}`);
    const perdedor = ra.statusCode === 409 ? ra : rb;
    assert.equal(motivo(perdedor), 'documento_ja_vinculado');
    const ganhador = ra.statusCode === 200 ? a : b;
    assert.equal((await prisma().entradaEstoque.findUnique({ where: { id: entrada.id } })).operacao_financeira_id, ganhador.id);
    const ligados = await prisma().operacaoFinanceira.count({ where: { cliente_id: s.c, efeito_estoque: 'VINCULADO' } });
    assert.equal(ligados, 1);
  });
});

describe('I10 — revisão do PR (só financeiro com a entrada já lançada; aviso de quantidade ao gerar)', () => {
  test('a entrada manual do documento já existe: o só financeiro confirma (sem duplicar estoque); o que mexe no estoque continua recusado', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    await A.ok(A.req('POST', '/estoque/entradas', s.token, corpoEntrada(s, m, { produto: e.sal, kg: '10', custo: '2', documento: 'NF-1000' })), 201);
    const doc = docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '2' }], { documento_referencia: 'NF-1000' });
    const gera = await A.confirmarReq(s.token, await A.criar(s.token, doc), e.id);
    assert.equal(gera.statusCode, 409, gera.body);
    assert.equal(motivo(gera), 'documento_de_entrada_manual');
    const so = await A.confirmar(s.token, await A.criar(s.token, doc), e.id, { efeito_estoque: 'NENHUM' });
    assert.equal(so.efeito_estoque, 'NENHUM');
    assert.equal(await estoque(e.sal), '10.0000');
  });

  test('gerar a pagar com quantidade diferente da entrada: grava e avisa na resposta da entrada', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const documento = semEmpresa(docCom(e, s.local, [{ produto: e.sal, quantidade: '8', valor_unitario: '2' }]));
    const r = await A.ok(A.req('POST', '/estoque/entradas', s.token, { ...corpoEntrada(s, m, { produto: e.sal, kg: '10', custo: '2' }), financeiro: { documento } }), 201);
    assert.ok(r.lancamento_gerado?.id);
    assert.deepEqual(r.avisos?.map((a) => a.codigo), ['quantidade_diferente_do_estoque']);
  });
});
