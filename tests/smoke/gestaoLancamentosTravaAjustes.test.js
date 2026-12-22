/**
 * D-PROD-670 — trava dos ajustes na edição, espelhada no backend FALSO (`fixtures/lancamentosFakeCore.js`), como o
 * servidor (`backend/src/modules/financeiro/travaAjustesEdicao.js`): PUT e retificação são substituição completa; o
 * corpo SEM a chave de um campo da etapa 03 (D-PROD-672) que o documento gravado tem com valor → 422
 * `OPERACAO_VALORES_INVALIDOS` reason `ajustes_ausentes_na_edicao`, nada muda. A chave explícita (null ou [] para
 * tirar) passa; documento sem esses campos segue como antes. O corpo da tela atual (`montarDocumento`), que ainda não
 * conhece esses campos, é recusado num documento que os tem.
 */
import { describe, it, expect } from 'vitest';
import { calcularResumo, formularioVazio, itemVazio, montarDocumento, rateioVazio } from '@/components/financeiroGestao/lancamentoModelo';
import { criarEstadoLancamentos, rotearLancamentos } from './fixtures/lancamentosFakeCore.js';

const chamar = (estado, method, path, body = null, query = '') => rotearLancamentos(estado, { method, path, query: new URLSearchParams(query), body });
const MOTIVO = 'ajustes_ausentes_na_edicao';

/** Compra de milho 100 kg × 6,00 com os extras dados (total = o das parcelas e do rateio). */
const corpo = (total, extra = {}, itemExtra = {}) => ({
  empresa_id: 'emp-1', direcao: 'PAGAR', conteudo: 'COM_PRODUTOS', condicao: 'AVISTA', parceiro_id: 'pa1', data_emissao: '2026-11-08',
  data_operacional: '2026-11-08', efeito_fisico_confirmado: true, rateio_escopo: 'GERAL', rateio_modo: 'VALOR',
  rateios: [{ natureza_id: 'nd1', valor: total }],
  itens: [{ tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo1', unidade: 'KG', quantidade: '100', valor_unitario: '6', ...itemExtra }],
  parcelas: [{ vencimento: '2026-11-08', valor: total }],
  ...extra,
});
const criar = async (estado, c) => {
  const r = await chamar(estado, 'POST', '/operacoes-financeiras', { ...c, operation_id: `op-${Math.random()}` });
  expect(r.status).toBe(201);
  return r.body;
};
const put = (estado, d, c) => chamar(estado, 'PUT', `/operacoes-financeiras/${d.id}`, { ...c, versao: d.versao });
const esperaRecusa = (r, field, indice) => {
  expect([r.status, r.body.code, r.body.reason, r.body.field]).toEqual([422, 'OPERACAO_VALORES_INVALIDOS', MOTIVO, field]);
  if (indice !== undefined) expect([r.body.details.colecao, r.body.details.indice]).toEqual(['itens', indice]);
};

describe('TA-1 — backend falso: PUT do rascunho', () => {
  it.each([
    ['desconto da linha', corpo('540.00', {}, { desconto: { tipo: 'PERCENTUAL', percentual: '10' } }), 'desconto', 0],
    ['acréscimo da linha', corpo('630.00', {}, { acrescimo: { tipo: 'PERCENTUAL', percentual: '5' } }), 'acrescimo', 0],
    ['percentual do desconto geral', corpo('540.00', { desconto_percentual: '10' }), 'desconto_percentual', undefined],
    ['percentual do acréscimo geral', corpo('630.00', { acrescimo_percentual: '5' }), 'acrescimo_percentual', undefined],
    ['despesas', corpo('700.00', { despesas: [{ tipo: 'FRETE', valor: '100.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' }] }), 'despesas', undefined],
  ])('%s gravado e a chave ausente → 422, nada muda; com a chave passa', async (_nome, c, field, indice) => {
    const estado = criarEstadoLancamentos();
    const d = await criar(estado, c);
    const antes = JSON.stringify(estado.documentos);
    const semChave = structuredClone(c);
    if (indice === undefined) delete semChave[field];
    else delete semChave.itens[indice][field];
    esperaRecusa(await put(estado, d, semChave), field, indice);
    expect(JSON.stringify(estado.documentos)).toBe(antes);
    expect((await put(estado, d, { ...c, descricao: 'EDITADO' })).status).toBe(200);
  });

  it('null/[] explícitos tiram; sem ajuste gravado o corpo antigo passa', async () => {
    const estado = criarEstadoLancamentos();
    const d = await criar(estado, corpo('740.00', { despesas: [{ tipo: 'FRETE', valor: '200.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' }] }, { desconto: { tipo: 'PERCENTUAL', percentual: '10' } }));
    const limpo = await put(estado, d, corpo('600.00', { despesas: [] }, { desconto: null }));
    expect(limpo.status).toBe(200);
    expect([limpo.body.despesas, limpo.body.itens[0].desconto]).toEqual([[], null]);
    expect((await put(estado, limpo.body, corpo('600.00'))).status).toBe(200);
  });

  it('o corpo da tela atual (montarDocumento, sem os campos novos) é recusado num documento com desconto na linha', async () => {
    const estado = criarEstadoLancamentos();
    const d = await criar(estado, corpo('540.00', {}, { desconto: { tipo: 'PERCENTUAL', percentual: '10' } }));
    const f = formularioVazio({ hoje: '2026-11-08' });
    Object.assign(f, {
      conteudo: 'COM_PRODUTOS', condicao: 'AVISTA', parceiro: { id: 'pa1', rotulo: 'AGROPECUÁRIA BOA VISTA' }, data_operacional: '2026-11-08', efeito_fisico_confirmado: true,
      itens: [{ ...itemVazio('MERCADORIA'), produto: { id: 'pr2', rotulo: 'MILHO MOÍDO' }, local: { id: 'lo1', rotulo: 'DEPÓSITO SEDE' }, quantidade: '100', valor_unitario: '6' }],
    });
    f.rateios = [{ ...rateioVazio(), natureza: { id: 'nd1', rotulo: 'INSUMOS / NUTRIÇÃO' } }];
    const doc = montarDocumento(f, calcularResumo(f, { locale: 'pt-BR', casas: 2, hoje: '2026-11-08', moeda: 'BRL' }));
    expect('desconto' in doc.itens[0]).toBe(false);
    esperaRecusa(await put(estado, d, { ...doc, empresa_id: 'emp-1' }), 'desconto', 0);
  });
});

describe('TA-2 — backend falso: retificação', () => {
  it('confirmado com despesas: sem a chave → 422 antes de qualquer efeito; com [] retifica', async () => {
    const estado = criarEstadoLancamentos();
    const c = corpo('700.00', { despesas: [{ tipo: 'FRETE', valor: '100.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' }] });
    const d = await criar(estado, c);
    const conf = await chamar(estado, 'POST', `/operacoes-financeiras/${d.id}/confirmar`, { empresa_id: 'emp-1', versao: d.versao, operation_id: 'op-conf-ta2' });
    expect(conf.status).toBe(200);
    const antes = JSON.stringify(estado.documentos);
    const { despesas: _d, ...semDespesas } = c;
    const r = await chamar(estado, 'POST', `/operacoes-financeiras/${d.id}/retificar`, { ...semDespesas, versao: conf.body.versao, operation_id: 'op-ret-ta2-1', motivo: 'correção' });
    esperaRecusa(r, 'despesas');
    expect(JSON.stringify(estado.documentos)).toBe(antes);
    const ok = await chamar(estado, 'POST', `/operacoes-financeiras/${d.id}/retificar`, { ...corpo('600.00', { despesas: [] }), versao: conf.body.versao, operation_id: 'op-ret-ta2-2', motivo: 'correção' });
    expect(ok.status).toBe(200);
  });
});
