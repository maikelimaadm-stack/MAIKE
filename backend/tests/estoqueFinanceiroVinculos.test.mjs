/**
 * D-PROD-671 (Estoque × Financeiro, etapa 05) — vínculos persistentes entre o documento do Estoque e o lançamento da
 * Central, efeito no estoque do lançamento, documento na saída manual, chave normalizada + aviso de semelhantes (J10),
 * venda × saída (J11) e a permissão do Estoque nas ações da Central com mercadoria (J16). PostgreSQL real, HTTP
 * autenticado.
 *
 *  V1  compra ligada a uma entrada manual: a confirmação não mexe no estoque (efeito VINCULADO), o vínculo fica na
 *      entrada, a prévia não bloqueia, um segundo lançamento não liga à mesma entrada, a entrada ligada não se exclui,
 *      o cancelamento só desfaz o financeiro (e o vínculo), o reenvio é idempotente.
 *  V2  efeito nulo (documento anterior) com mercadoria = GERA: continua bloqueando a entrada manual do mesmo documento
 *      e o cancelamento estorna como sempre; sem mercadoria = NENHUM.
 *  V3  saída com documento: chave normalizada gravada, duplicidade exata recusada, semelhante só avisa; venda com o
 *      documento da saída recusada sem vínculo e ligada sem baixar de novo; a compra não conflita com saída (direção).
 *  V4  J16: sem a ação do Estoque da direção, confirmar/cancelar/excluir/retificar com mercadoria → 403, nada gravado;
 *      sem mercadoria, nada muda.
 *  V5  regras puras da chave normalizada (JS = SQL).
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { acoes, codigo, docCom, docSem, foto, fotoEstoque, linhaTela, montarTenant, motivo, opId, prisma } from './gestaoP3Cenario.mjs';
import { chaveNormalizadaDoDocumento, sqlChaveNormalizada } from '../src/modules/estoqueFisico/documentoDeEstoque.js';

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

/** Motivos padrão do Estoque (criados na primeira leitura). */
const motivosDe = async (s) => {
  const ent = (await A.ok(A.req('GET', '/estoque/motivos-entrada', s.token))).items;
  const sai = (await A.ok(A.req('GET', '/estoque/motivos-saida', s.token))).items;
  return { compra: ent.find((m) => m.nome === 'Compra').id, perda: sai.find((m) => m.nome === 'Perda').id };
};
const entradaReq = (s, m, { produto, kg = '100', custo = '20', documento = null, fornecedor = s.e1.forn, token = s.token } = /** @type {any} */ ({})) =>
  A.req('POST', '/estoque/entradas', token, {
    empresa_id: s.e1.id, operation_id: `en-${randomUUID()}`, motivo_id: m.compra, data_entrada: HOJE, fornecedor_id: fornecedor?.id ?? null, documento_numero: documento,
    itens: [{ produto_id: produto.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade: kg, custo_unitario: custo }],
  });
const saidaReq = (s, m, { produto, kg = '10', documento, operationId = `sa-${randomUUID()}` }) =>
  A.req('POST', '/estoque/saidas', s.token, {
    empresa_id: s.e1.id, operation_id: operationId, motivo_id: m.perda, data_saida: HOJE, ...(documento !== undefined ? { documento_numero: documento } : {}),
    itens: [{ produto_id: produto.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade: kg }],
  });

// ─────────────────────────────────────────────────────────────────────────────
describe('V1 — compra ligada a uma entrada manual (efeito VINCULADO)', () => {
  test('a confirmação não mexe no estoque, liga a entrada, é idempotente; o cancelamento só desfaz o financeiro', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const entrada = await A.ok(entradaReq(s, m, { produto: e.sal, documento: 'NF-55' }), 201);
    assert.equal(await estoque(e.sal), '100.0000');
    const movAntes = await movimentos(s.c);

    const d = await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '100', valor_unitario: '20' }], { documento_referencia: 'NF-55' }));
    // sem o vínculo: o documento é o da entrada manual → recusa (a compra entraria duas vezes)
    const semVinculo = await A.confirmarReq(s.token, d, e.id);
    assert.equal(semVinculo.statusCode, 409, semVinculo.body);
    assert.equal(motivo(semVinculo), 'documento_de_entrada_manual');
    // a prévia com o vínculo não simula estoque nem acusa o documento da própria entrada
    const prev = await A.ok(A.req('POST', `/operacoes-financeiras/${d.id}/previa`, s.token, { empresa_id: e.id, vinculo_estoque_id: entrada.id }));
    assert.deepEqual(prev.bloqueios, []);
    // a prévia ligada é a da confirmação ligada: nenhuma entrada nem saída de estoque anunciada
    assert.deepEqual([prev.plano.efeitos_estoque.entradas, prev.plano.efeitos_estoque.saidas], [[], []]);

    const operationId = opId();
    const corpo = { empresa_id: e.id, operation_id: operationId, versao: d.versao, vinculo_estoque_id: entrada.id };
    const c = await A.ok(A.req('POST', `/operacoes-financeiras/${d.id}/confirmar`, s.token, corpo));
    assert.equal(c.status, 'CONFIRMADO');
    assert.equal(c.efeito_estoque, 'VINCULADO');
    assert.deepEqual(c.vinculo_estoque, { tipo: 'entrada', id: entrada.id, numero: entrada.numero });
    assert.deepEqual(c.titulos.map((t) => [t.status, t.valor]), [['ABERTO', '2000.00']]);
    assert.equal(c.itens[0].movimentacao_estoque_id ?? null, null, 'nenhum movimento do lançamento');
    assert.equal(await estoque(e.sal), '100.0000', 'a mercadoria entrou UMA vez (pela entrada)');
    assert.equal(await movimentos(s.c), movAntes);
    const gravada = await prisma().entradaEstoque.findUnique({ where: { id: entrada.id } });
    assert.equal(gravada.operacao_financeira_id, d.id);
    assert.equal((await A.ok(A.req('GET', `/estoque/entradas/${entrada.id}?empresa_id=${e.id}`, s.token))).operacao_financeira_id, d.id);

    // reenvio com a mesma operation_id: replay, nada novo
    const antes = await foto(s.c);
    const replay = await A.ok(A.req('POST', `/operacoes-financeiras/${d.id}/confirmar`, s.token, corpo));
    assert.equal(replay.replay, true);
    assert.equal(await foto(s.c), antes);

    // outro lançamento não liga à mesma entrada
    const d2 = await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '100', valor_unitario: '20' }], { documento_referencia: 'NF-56' }));
    const dup = await A.confirmarReq(s.token, d2, e.id, { vinculo_estoque_id: entrada.id });
    assert.equal(dup.statusCode, 409, dup.body);
    assert.equal(codigo(dup), 'OPERACAO_VINCULO_ESTOQUE_INVALIDO');
    assert.equal(motivo(dup), 'documento_ja_vinculado');
    // com outro produto, a entrada já ligada continua recusando (o vínculo é conferido antes)
    const d3 = await A.criar(s.token, docCom(e, s.local, [{ produto: e.milho, quantidade: '1', valor_unitario: '1' }]));
    assert.equal(motivo(await A.confirmarReq(s.token, d3, e.id, { vinculo_estoque_id: entrada.id })), 'documento_ja_vinculado');

    // a entrada ligada não é excluída enquanto o lançamento está confirmado
    const ex = await A.req('POST', `/estoque/entradas/${entrada.id}/excluir`, s.token, { empresa_id: e.id, versao: gravada.versao, motivo: 'lançada errada', operation_id: `ex-${randomUUID()}` });
    assert.equal(ex.statusCode, 409, ex.body);
    assert.equal(codigo(ex), 'ENTRADA_ESTOQUE_VINCULADA');

    // cancelar o VINCULADO: títulos cancelados, estoque intacto, vínculo desfeito
    const cancelado = await A.ok(A.cancelarReq(s.token, d.id, e.id));
    assert.equal(cancelado.status, 'CANCELADO');
    assert.equal(cancelado.vinculo_estoque, null);
    assert.equal(await estoque(e.sal), '100.0000');
    assert.equal(await movimentos(s.c), movAntes);
    assert.equal((await prisma().entradaEstoque.findUnique({ where: { id: entrada.id } })).operacao_financeira_id, null);
    // e agora a entrada pode ser excluída
    await A.ok(A.req('POST', `/estoque/entradas/${entrada.id}/excluir`, s.token, { empresa_id: e.id, versao: gravada.versao, motivo: 'lançada errada', operation_id: `ex-${randomUUID()}` }));
    assert.equal(await estoque(e.sal), '0.0000');
  });

  test('vínculo recusado: outro fornecedor, produto fora da entrada, lançamento sem produtos e lote informado; nada gravado', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const entrada = await A.ok(entradaReq(s, m, { produto: e.sal, documento: 'NF-70' }), 201);
    const outroForn = await A.ok(entradaReq(s, m, { produto: e.sal, documento: 'NF-71', fornecedor: e.prest }), 201);
    const d = await A.criar(s.token, docCom(e, s.local, [{ produto: e.milho, quantidade: '5', valor_unitario: '2' }]));
    const antes = await foto(s.c);
    assert.equal(motivo(await A.confirmarReq(s.token, d, e.id, { vinculo_estoque_id: entrada.id })), 'produto_fora_do_documento');
    assert.equal(motivo(await A.confirmarReq(s.token, d, e.id, { vinculo_estoque_id: outroForn.id })), 'outro_parceiro');
    const d2 = await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '5', valor_unitario: '2' }]));
    const comLote = await A.confirmarReq(s.token, d2, e.id, { vinculo_estoque_id: entrada.id, lotes_por_item: [{ item_ordem: 1, lote_fabricante: 'L1' }] });
    assert.equal(motivo(comLote), 'lotes_com_vinculo', comLote.body);
    const sem = await A.criar(s.token, docSem(e));
    assert.equal(motivo(await A.confirmarReq(s.token, sem, e.id, { vinculo_estoque_id: entrada.id })), 'sem_mercadoria');
    assert.equal(motivo(await A.confirmarReq(s.token, d2, e.id, { vinculo_estoque_id: randomUUID() })), 'documento_inexistente');
    // só os rascunhos criados acima (antes da foto) existem; nada confirmado, nada ligado
    const depois = JSON.parse(await foto(s.c));
    const antesJ = JSON.parse(antes);
    assert.equal(depois.operacaoFinanceira.filter((o) => o.status === 'CONFIRMADO').length, 0);
    assert.deepEqual(depois.movimentacaoEstoque, antesJ.movimentacaoEstoque);
    assert.equal((await prisma().entradaEstoque.count({ where: { cliente_id: s.c, NOT: { operacao_financeira_id: null } } })), 0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('V2 — efeito nulo (documento anterior) = GERA com mercadoria; NENHUM sem', () => {
  test('nulo continua bloqueando a entrada manual do mesmo documento e o cancelamento estorna como sempre', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const c = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '50', valor_unitario: '10' }], { documento_referencia: 'NF-90' }));
    assert.equal(c.efeito_estoque, 'GERA');
    assert.equal((await prisma().operacaoFinanceira.findUnique({ where: { id: c.id } })).efeito_estoque, 'GERA');
    assert.equal(await estoque(e.sal), '50.0000');
    // simula o documento anterior à D-PROD-671 (sem o efeito gravado)
    await prisma().operacaoFinanceira.update({ where: { id: c.id }, data: { efeito_estoque: null } });
    assert.equal((await A.detalhe(s.token, c.id, e.id)).efeito_estoque, 'GERA');
    const dup = await entradaReq(s, m, { produto: e.sal, documento: 'nf-90 ' });
    assert.equal(dup.statusCode, 409, dup.body);
    assert.equal(motivo(dup), 'documento_de_compra');
    await A.ok(A.cancelarReq(s.token, c.id, e.id));
    assert.equal(await estoque(e.sal), '0.0000', 'o nulo estorna como GERA');
    // sem mercadoria: NENHUM
    const sem = await A.criarConfirmar(s.token, docSem(e));
    assert.equal(sem.efeito_estoque, 'NENHUM');
    // rascunho: ainda não decidido
    assert.equal((await A.criar(s.token, docSem(e))).efeito_estoque, null);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('V3 — saída com documento, chave normalizada, aviso de semelhantes e venda × saída (J10, J11)', () => {
  test('duplicidade exata recusada; semelhante grava com aviso; a venda liga à saída sem baixar de novo; direção separada', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    await A.ok(entradaReq(s, m, { produto: e.sal, kg: '100', custo: '10', documento: null }), 201);
    const saida = await A.ok(saidaReq(s, m, { produto: e.sal, kg: '10', documento: 'VD-0010' }), 201);
    assert.equal(saida.documento_numero, 'VD-0010');
    assert.equal((await prisma().saidaEstoque.findUnique({ where: { id: saida.id } })).documento_chave, 'VD10');
    assert.equal(saida.avisos, undefined);
    assert.equal(await estoque(e.sal), '90.0000');

    const antes = await fotoEstoque(s.c);
    const dup = await saidaReq(s, m, { produto: e.sal, kg: '1', documento: ' vd-0010 ' });
    assert.equal(dup.statusCode, 409, dup.body);
    assert.equal(codigo(dup), 'SAIDA_ESTOQUE_DOCUMENTO_CONFLITANTE');
    assert.equal(motivo(dup), 'documento_duplicado');
    assert.equal(await fotoEstoque(s.c), antes, 'nada gravado');

    const parecida = await A.ok(saidaReq(s, m, { produto: e.sal, kg: '1', documento: 'vd 10' }), 201);
    assert.equal(parecida.avisos.length, 1);
    assert.equal(parecida.avisos[0].codigo, 'documento_semelhante');
    assert.deepEqual(parecida.avisos[0].semelhantes.map((x) => [x.origem, x.numero, x.documento]), [['saida', saida.numero, 'VD-0010']]);
    assert.equal(await estoque(e.sal), '89.0000');

    // venda da Central com o documento da saída: sem vínculo, recusada (baixaria em dobro)
    const venda = await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '30' }], { direcao: 'RECEBER', documento_referencia: 'VD-0010' }));
    const semVinculo = await A.confirmarReq(s.token, venda, e.id);
    assert.equal(semVinculo.statusCode, 409, semVinculo.body);
    assert.equal(motivo(semVinculo), 'documento_de_saida_manual');
    // ligada: recebe, não baixa de novo
    const c = await A.confirmar(s.token, venda, e.id, { vinculo_estoque_id: saida.id });
    assert.equal(c.efeito_estoque, 'VINCULADO');
    assert.deepEqual(c.vinculo_estoque, { tipo: 'saida', id: saida.id, numero: saida.numero });
    assert.equal(await estoque(e.sal), '89.0000');
    assert.equal((await A.ok(A.req('GET', `/estoque/saidas/${saida.id}?empresa_id=${e.id}`, s.token))).operacao_financeira_id, venda.id);
    // a saída ligada não é excluída
    const gravada = await prisma().saidaEstoque.findUnique({ where: { id: saida.id } });
    const ex = await A.req('POST', `/estoque/saidas/${saida.id}/excluir`, s.token, { empresa_id: e.id, versao: gravada.versao, motivo: 'lançada errada', operation_id: `ex-${randomUUID()}` });
    assert.equal(codigo(ex), 'SAIDA_ESTOQUE_VINCULADA', ex.body);
    // uma nova saída com o número da venda ligada continua recusada (pela saída de mesmo número)
    assert.equal(codigo(await saidaReq(s, m, { produto: e.sal, kg: '1', documento: 'VD-0010' })), 'SAIDA_ESTOQUE_DOCUMENTO_CONFLITANTE');

    // J10 direção: a entrada (compra) com o número de uma VENDA da Central não conflita
    const venda2 = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '1', valor_unitario: '30' }], { direcao: 'RECEBER', documento_referencia: 'VD-0099' }));
    assert.equal(venda2.efeito_estoque, 'GERA');
    await A.ok(entradaReq(s, m, { produto: e.sal, kg: '5', documento: 'VD-0099' }), 201);
    // e a saída manual com o número dessa venda (que baixou o estoque) é recusada
    const contraVenda = await saidaReq(s, m, { produto: e.sal, kg: '1', documento: 'VD-0099' });
    assert.equal(motivo(contraVenda), 'documento_de_venda', contraVenda.body);
  });

  test('entrada com documento parecido (mesmo fornecedor) grava com aviso; a chave normalizada é gravada', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const a = await A.ok(entradaReq(s, m, { produto: e.sal, documento: 'NF 77' }), 201);
    assert.equal((await prisma().entradaEstoque.findUnique({ where: { id: a.id } })).documento_chave, 'NF77');
    const b = await A.ok(entradaReq(s, m, { produto: e.sal, documento: 'nf-077' }), 201);
    assert.deepEqual(b.avisos[0].semelhantes.map((x) => [x.origem, x.numero]), [['entrada', a.numero]]);
    // de outro fornecedor, a mesma chave não avisa
    const c = await A.ok(entradaReq(s, m, { produto: e.sal, documento: 'NF.0077', fornecedor: e.prest }), 201);
    assert.equal(c.avisos, undefined);
    // documento anterior sem chave gravada: o aviso cai no número (normalizado no banco)
    await prisma().entradaEstoque.update({ where: { id: a.id }, data: { documento_chave: null } });
    const d = await A.ok(entradaReq(s, m, { produto: e.sal, documento: 'NF/00077' }), 201);
    assert.deepEqual(d.avisos[0].semelhantes.map((x) => x.numero).sort(), [a.numero, b.numero].sort());
  });

  test('saída: o documento muda na edição de observação (METADADOS) com a mesma conferência; ausente fica', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    await A.ok(entradaReq(s, m, { produto: e.sal, kg: '50', custo: '10' }), 201);
    const x = await A.ok(saidaReq(s, m, { produto: e.sal, kg: '1', documento: 'S-1' }), 201);
    const y = await A.ok(saidaReq(s, m, { produto: e.sal, kg: '1' }), 201);
    assert.equal(y.documento_numero, null);
    const recusa = await A.req('PATCH', `/estoque/saidas/${y.id}`, s.token, { empresa_id: e.id, versao: y.versao, motivo_edicao: 'conferência', documento_numero: 's-1' });
    assert.equal(codigo(recusa), 'SAIDA_ESTOQUE_DOCUMENTO_CONFLITANTE', recusa.body);
    const ok = await A.ok(A.req('PATCH', `/estoque/saidas/${y.id}`, s.token, { empresa_id: e.id, versao: y.versao, motivo_edicao: 'conferência', documento_numero: 'S-2' }));
    assert.equal(ok.documento_numero, 'S-2');
    const so = await A.ok(A.req('PATCH', `/estoque/saidas/${x.id}`, s.token, { empresa_id: e.id, versao: x.versao, motivo_edicao: 'conferência', observacao: 'nota conferida' }));
    assert.equal(so.documento_numero, 'S-1', 'ausente: o documento gravado fica');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('V4 — J16: a Central com mercadoria exige a ação do Estoque', () => {
  const FIN = { visualizar: true, novo: true, salvar: true, editar: true, excluir: true, confirmar: true, cancelar: true };
  const contaCom = (s, estoqueAcoes = null) => s.conta({
    modulos_permitidos: ['gestao-rural', 'suporte-mapa'],
    permissoes_telas: [linhaTela(FIN), ...(estoqueAcoes ? [{ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, ...estoqueAcoes }] : [])],
  });

  test('sem a ação: confirmar compra/venda com mercadoria → 403, nada gravado; sem mercadoria passa; com a ação passa', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const soFin = await contaCom(s);
    const comEntrada = await contaCom(s, { entrada: true });
    const compra = await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '5' }]));
    const antes = await foto(s.c);
    const r = await A.confirmarReq(soFin.token, compra, e.id);
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(codigo(r), 'ACAO_NAO_PERMITIDA');
    assert.equal(r.json().details?.tela, 'sup-estoque');
    assert.equal(await foto(s.c), antes, 'nada gravado');
    // sem mercadoria: só o financeiro
    await A.criarConfirmar(soFin.token, docSem(e));
    // com a ação de entrada: confirma a compra; a venda exige a de saída
    const c = await A.confirmar(comEntrada.token, compra, e.id);
    assert.equal(c.status, 'CONFIRMADO');
    const venda = await A.criar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '1', valor_unitario: '9' }], { direcao: 'RECEBER' }));
    const rv = await A.confirmarReq(comEntrada.token, venda, e.id);
    assert.equal(rv.statusCode, 403, rv.body);
    assert.equal(rv.json().details?.acao, 'saida');
  });

  test('sem a ação: cancelar, excluir e retificar com mercadoria → 403, nada gravado', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const soFin = await contaCom(s);
    const corpo = docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '5' }]);
    const c = await A.criarConfirmar(s.token, corpo);
    const antes = await foto(s.c);
    const can = await A.cancelarReq(soFin.token, c.id, e.id);
    assert.equal(can.statusCode, 403, can.body);
    const ex = await A.req('POST', `/operacoes-financeiras/${c.id}/excluir`, soFin.token, { empresa_id: e.id, versao: c.versao, motivo: 'lançado errado', operation_id: opId() });
    assert.equal(ex.statusCode, 403, ex.body);
    const ret = await A.req('POST', `/operacoes-financeiras/${c.id}/retificar`, soFin.token, { ...corpo, versao: c.versao, motivo: 'corrigir descrição', descricao: 'ajuste', operation_id: opId() });
    assert.equal(ret.statusCode, 403, ret.body);
    assert.equal(await foto(s.c), antes, 'nada gravado');
    const eleg = await A.ok(A.req('GET', `/operacoes-financeiras/${c.id}/elegibilidade?empresa_id=${e.id}`, soFin.token));
    assert.ok(eleg.excluir.motivos.some((x) => x.codigo === 'sem_permissao' && x.exige.includes('estoque:entrada')), JSON.stringify(eleg));
    // o administrador cancela (estorna como sempre)
    await A.ok(A.cancelarReq(s.token, c.id, e.id));
  });

  test('retificar trocando compra por venda exige também a ação da direção nova (sem driblar a saída)', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const comEntrada = await contaCom(s, { entrada: true });
    const corpo = docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '5' }]);
    const c = await A.criarConfirmar(s.token, corpo);
    const antes = await foto(s.c);
    const venda = docCom(e, s.local, [{ produto: e.sal, quantidade: '1', valor_unitario: '9' }], { direcao: 'RECEBER' });
    const ret = await A.req('POST', `/operacoes-financeiras/${c.id}/retificar`, comEntrada.token, { ...venda, versao: c.versao, motivo: 'era venda', operation_id: opId() });
    assert.equal(ret.statusCode, 403, ret.body);
    assert.equal(ret.json().details?.acao, 'saida');
    assert.equal(await foto(s.c), antes, 'nada gravado');
  });

  // D-PROD-674 (etapa 07): o VINCULADO passou a se retificar (substituição só financeira; ver estoqueFinanceiroIntegracao I5).
  test('VINCULADO se retifica e se exclui sem provar nada do estoque (etapa 07)', async () => {
    const s = await montarTenant(app);
    const m = await motivosDe(s);
    const e = s.e1;
    const entrada = await A.ok(entradaReq(s, m, { produto: e.sal, documento: 'NF-300' }), 201);
    const corpo = docCom(e, s.local, [{ produto: e.sal, quantidade: '100', valor_unitario: '20' }], { documento_referencia: 'NF-300' });
    const c = await A.confirmar(s.token, await A.criar(s.token, corpo), e.id, { vinculo_estoque_id: entrada.id });
    const eleg = await A.ok(A.req('GET', `/operacoes-financeiras/${c.id}/elegibilidade?empresa_id=${e.id}`, s.token));
    assert.equal(eleg.editar.permitido, true, JSON.stringify(eleg.editar));
    assert.equal(eleg.excluir.permitido, true, 'excluir o VINCULADO não prova nada do estoque');
    const ret = await A.ok(A.req('POST', `/operacoes-financeiras/${c.id}/retificar`, s.token, { ...corpo, versao: c.versao, motivo: 'corrigir', descricao: 'x', operation_id: opId() }));
    assert.equal(ret.efeito_estoque, 'VINCULADO');
    assert.equal(await estoque(e.sal), '100.0000');
    // excluir (a versão atual): só o financeiro, o vínculo sai
    const ex = await A.ok(A.req('POST', `/operacoes-financeiras/${ret.id}/excluir`, s.token, { empresa_id: e.id, versao: ret.versao, motivo: 'lançado errado', operation_id: opId() }));
    assert.equal(ex.status, 'CANCELADO');
    assert.equal(await estoque(e.sal), '100.0000');
    assert.equal((await prisma().entradaEstoque.findUnique({ where: { id: entrada.id } })).operacao_financeira_id, null);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('V5 — chave normalizada (pura e no banco)', () => {
  const casos = [['NF-000.123', 'NF123'], [' nf 123 ', 'NF123'], ['NF123', 'NF123'], ['0001/02', '102'], ['000', '0'], ['A-0B-00', 'A0B0'], ['  ', null], ['--', null], ['Nº 0045-A', 'N45A']];
  test('JS: espaços, pontuação e zeros à esquerda fora; vazio → null', () => {
    for (const [entrada, esperado] of casos) assert.equal(chaveNormalizadaDoDocumento(entrada), esperado, entrada);
    assert.equal(chaveNormalizadaDoDocumento(null), null);
  });
  test('SQL dá o mesmo texto que o JS', async () => {
    for (const [entrada, esperado] of casos) {
      const [r] = await prisma().$queryRawUnsafe(`SELECT NULLIF(${sqlChaveNormalizada('$1::text')}, '') AS k`, entrada);
      assert.equal(r.k, esperado, entrada);
    }
  });
});
