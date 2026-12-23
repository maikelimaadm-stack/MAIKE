import { readFileSync } from 'node:fs';
/** D-PROD-721 — desconto, acréscimo e despesas nas telas de compra: Estoque e Financeiro com a mesma conta e a mesma peça. */
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import DetalheDeValores from '@/components/valores/DetalheDeValores';
import { ajusteEmBranco, ajusteParaCampo, lerAjusteDigitado } from '@/lib/ajusteDigitado';
import { comAjuste, comValor, formularioDaEntrada, formularioVazioEntrada, linhaVaziaEntrada, montarCorpoEdicaoEntrada, montarCorpoEntrada, previaDoFormulario, validarFormularioEntrada } from '@/lib/estoqueEntradasRegras';
import { linhaVaziaDespesa } from '@/lib/estoqueDespesasRegras';
import {
  calcularResumo, comValorDoItem, formularioDeDuplicacao, formularioDoDetalhe, formularioVazio, itemVazio, montarDocumento, mudancasFisicas,
} from '@/components/financeiroGestao/lancamentoModelo';
import { criarEstadoLancamentos, rotearLancamentos } from './fixtures/lancamentosFakeCore.js';

afterEach(cleanup);
const HOJE = '2026-12-21';
const CTX = { locale: 'pt-BR', casas: 2, hoje: HOJE, moeda: 'BRL' };
const PCT = (texto) => ({ tipo: 'PERCENTUAL', texto });
const VAL = (texto) => ({ tipo: 'VALOR', texto });

describe('o ajuste digitado', () => {
  it('lê valor e percentual no locale; vazio ou zero = nenhum; recusa o que não cabe', () => {
    const lim = { inteiros: 14, casas: 2 };
    expect(lerAjusteDigitado(VAL('1.234,50'), 'pt-BR', lim)).toEqual({ ajuste: { tipo: 'VALOR', valor: '1234.5' }, erro: null });
    expect(lerAjusteDigitado(PCT('2,5'), 'pt-BR', lim)).toEqual({ ajuste: { tipo: 'PERCENTUAL', percentual: '2.5' }, erro: null });
    expect(lerAjusteDigitado(ajusteEmBranco(), 'pt-BR', lim)).toEqual({ ajuste: null, erro: null });
    expect(lerAjusteDigitado(VAL('0'), 'pt-BR', lim).ajuste).toBeNull();
    expect(lerAjusteDigitado(PCT('100,1'), 'pt-BR', lim).erro).toMatch(/0 a 100/);
    expect(lerAjusteDigitado(VAL('1,234'), 'pt-BR', lim).erro).toMatch(/até 2 casas/);
    expect(ajusteParaCampo({ tipo: 'PERCENTUAL', percentual: '10.000000' }, 'pt-BR', { casasMin: 2, casas: 2 })).toEqual(PCT('10'));
    expect(ajusteParaCampo({ tipo: 'VALOR', valor: '50.00' }, 'pt-BR', { casasMin: 2, casas: 2 })).toEqual(VAL('50,00'));
  });
});

describe('a peça do detalhe de valores', () => {
  function Caixa({ readOnly = false }) {
    const [v, setV] = useState({ desconto: ajusteEmBranco(), acrescimo: ajusteEmBranco() });
    return <DetalheDeValores prefixo="x" {...v} onMudar={(c, a) => setV((o) => ({ ...o, [c]: a }))} locale="pt-BR" limites={{ inteiros: 14, casas: 2 }} casasMin={2} simbolo="R$" readOnly={readOnly} calculados={[{ rotulo: 'Valor líquido', valor: 'R$ 1', testId: 'x-liquido' }]} />;
  }
  it('nasce recolhida; abre, recebe o número e não se fecha com algo digitado', () => {
    render(<Caixa />);
    expect(screen.queryByTestId('x-desconto')).toBeNull();
    fireEvent.click(screen.getByTestId('x-detalhe-abrir'));
    fireEvent.change(screen.getByTestId('x-desconto'), { target: { value: '10' } });
    expect(screen.getByTestId('x-desconto')).toHaveValue('10');
    expect(screen.queryByTestId('x-detalhe-abrir')).toBeNull();
    expect(screen.getByTestId('x-liquido')).toHaveTextContent('R$ 1');
  });
  it('só leitura e sem ajuste: não aparece', () => {
    const { container } = render(<Caixa readOnly />);
    expect(container).toBeEmptyDOMElement();
  });
});

const UREIA = { id: 'p1', rotulo: 'UREIA', unidade_estoque: 'KG', peso_por_saco_kg: null, unidades_conversao: [] };
const linha = (extra) => ({ ...linhaVaziaEntrada(), produto: UREIA, deposito: { id: 'd1', rotulo: 'SEDE' }, unidade: 'KG', ...extra });
const entrada = (itens, extra = {}) => ({ ...formularioVazioEntrada(HOJE), motivo: { id: 'm', nome: 'COMPRA', natureza: 'ENTRADA' }, itens, ...extra });

describe('entrada do Estoque', () => {
  it('o total digitado fica quando a quantidade muda; sair do campo não troca quem manda', () => {
    let l = comValor(comValor(linha(), 'quantidade', '10'), 'total', '100');
    expect(l.custo).toBe('10');
    l = comValor(l, 'custo', '10,00'); // o campo se reescreve ao sair
    l = comValor(l, 'quantidade', '20');
    expect([l.total, l.custo]).toEqual(['100', '5']);
    l = comValor(comValor(l, 'custo', '7'), 'quantidade', '10');
    expect([l.total, l.custo]).toEqual(['70', '7']);
  });

  it('D-PROD-723: total apagado ou inválido não salva o unitário de antes', () => {
    const base = comValor(comValor(linha(), 'quantidade', '2'), 'custo', '50');
    const invalido = comValor(base, 'total', '100,12345');
    expect(invalido.custo).toBe('');
    expect(validarFormularioEntrada(entrada([invalido]), HOJE).erros).toEqual({ 'itens.0.total': 'Valor inválido (até 4 casas decimais).' });
    expect(Object.keys(validarFormularioEntrada(entrada([comValor(base, 'total', '')]), HOJE).erros)).toEqual(['itens.0.custo']);
    const certo = comValor(invalido, 'total', '120');
    expect(certo.custo).toBe('60');
    expect(validarFormularioEntrada(entrada([certo]), HOJE).ok).toBe(true);
  });

  it('a prévia junta desconto da linha, geral e frete; o corpo leva os ajustes', () => {
    const a = comAjuste(comValor(comValor(linha(), 'quantidade', '100'), 'custo', '10'), 'desconto', PCT('10'));
    const b = comValor(comValor(linha(), 'quantidade', '100'), 'custo', '21');
    let f = entrada([a, b], { despesas: [{ ...linhaVaziaDespesa(), valor: '300' }] });
    f = comAjuste(f, 'desconto_geral', VAL('300,00'));
    const p = previaDoFormulario(f);
    expect(p.resumo).toMatchObject({ subtotal_bruto: '3100.0000', descontos_itens: '100.0000', desconto_geral: '300.0000', despesas: '300.0000', custo_total_aquisicao: '3000.0000' });
    expect(p.itens.map((i) => i.custo_kg)).toEqual(['9.00000000', '21.00000000']);
    expect(validarFormularioEntrada(f, HOJE)).toEqual({ erros: {}, ok: true });
    const corpo = montarCorpoEntrada('e', f, 'op');
    expect(corpo.itens[0].desconto).toEqual({ tipo: 'PERCENTUAL', percentual: '10' });
    expect(corpo.itens[1]).not.toHaveProperty('desconto');
    expect(corpo.desconto_geral).toEqual({ tipo: 'VALOR', valor: '300' });
  });

  it('aponta o campo: número inválido, desconto que zera a linha e geral que zera tudo', () => {
    const base = comValor(comValor(linha(), 'quantidade', '1'), 'custo', '10');
    expect(validarFormularioEntrada(entrada([comAjuste(base, 'desconto', PCT('101'))]), HOJE).erros).toEqual({ 'itens.0.desconto': 'O percentual vai de 0 a 100.' });
    expect(Object.keys(validarFormularioEntrada(entrada([comAjuste(base, 'desconto', VAL('10'))]), HOJE).erros)).toEqual(['itens.0.desconto']);
    expect(Object.keys(validarFormularioEntrada(comAjuste(entrada([base]), 'desconto_geral', PCT('100')), HOJE).erros)).toEqual(['desconto_geral']);
  });

  it('a edição abre com o gravado e manda sempre as chaves; apagar o texto tira o ajuste', () => {
    const detalhe = {
      motivo_id: 'm', motivo: 'ENTRADA', data_entrada: HOJE, desconto_geral: { tipo: 'PERCENTUAL', percentual: '5.000000' },
      itens: [{ produto_id: 'p1', produto_nome: 'UREIA', unidade_estoque: 'KG', unidade: 'KG', fator_kg: '1.0000', local_estoque_id: 'd1', quantidade: '10.0000', custo_unitario: '10.00000000', valor_total: '100.0000', desconto: { tipo: 'VALOR', valor: '7.0000' } }],
    };
    const f = formularioDaEntrada(detalhe);
    const igual = montarCorpoEdicaoEntrada('e', f, { versao: 1, motivoEdicao: 'x' }, 'op');
    expect(igual.itens[0]).toMatchObject({ desconto: { tipo: 'VALOR', valor: '7.0000' }, acrescimo: null });
    expect(igual).toMatchObject({ desconto_geral: { tipo: 'PERCENTUAL', percentual: '5.000000' }, acrescimo_geral: null, despesas: [] });
    const sem = comAjuste({ ...f, itens: [comAjuste(f.itens[0], 'desconto', VAL(''))] }, 'desconto_geral', PCT(''));
    const corpo = montarCorpoEdicaoEntrada('e', sem, { versao: 1, motivoEdicao: 'x' }, 'op');
    expect(corpo.itens[0].desconto).toBeNull();
    expect(corpo.desconto_geral).toBeNull();
  });
});

const ref = (id) => ({ id, rotulo: id });
const item = (extra) => ({ ...itemVazio(), produto: { ...ref('p1'), unidade_principal_estoque: 'KG' }, local: ref('l1'), ...extra });
const compra = (itens, extra = {}) => ({
  ...formularioVazio({ hoje: HOJE }), conteudo: 'COM_PRODUTOS', parceiro: ref('f1'), data_operacional: HOJE, efeito_fisico_confirmado: true, itens,
  rateios: [{ chave: 'r', natureza: ref('n1'), centro_custo: null, centro_resultado: null, valor: '', percentual: '' }], ...extra,
});
const frete = (extra) => ({ ...linhaVaziaDespesa(), cobranca: 'NESTE_DOCUMENTO', valor: '60,00', ...extra });

describe('lançamento financeiro', () => {
  it('o total digitado calcula o unitário e fica quando a quantidade muda', () => {
    let i = comValorDoItem(comValorDoItem(item(), 'quantidade', '4', CTX), 'valor_total', '100', CTX, '');
    expect([i.valor_unitario, i.origem_valor]).toEqual(['25', 'total']);
    i = comValorDoItem(i, 'quantidade', '8', CTX);
    expect([i.valor_total, i.valor_unitario]).toEqual(['100', '12,5']);
    i = comValorDoItem(i, 'valor_unitario', '3', CTX);
    expect([i.valor_total, i.origem_valor]).toEqual(['', 'unitario']);
    expect(comValorDoItem(i, 'valor_total', '24,00', CTX, '24,00')).toBe(i); // só saiu do campo
  });

  it('D-PROD-828: o total digitado vale ao centavo, vai no corpo só quando o unitário não o refaz, e volta como digitado', () => {
    const form = (total) => compra([comValorDoItem(item({ quantidade: '100.000' }), 'valor_total', total, CTX)]);
    const quebrado = calcularResumo(form('77.777,77'), CTX);
    expect([quebrado.itens[0].valor_unitario, quebrado.itens[0].subtotal, quebrado.itens[0].valor_total]).toEqual(['0.777778', '77777.77', '77777.77']);
    expect(montarDocumento(form('77.777,77'), quebrado).itens[0]).toMatchObject({ valor_unitario: '0.777778', valor_total: '77777.77' });
    expect(montarDocumento(form('2.000,00'), calcularResumo(form('2.000,00'), CTX)).itens[0]).not.toHaveProperty('valor_total');
    const gravado = (valor_total) => formularioDoDetalhe({ conteudo: 'COM_PRODUTOS', direcao: 'PAGAR', itens: [{ id: 'i1', ordem: 1, tipo_item: 'MERCADORIA', produto_id: 'p1', produto_nome: 'UREIA', local_estoque_id: 'd1', local_estoque_nome: 'SEDE', unidade: 'KG', quantidade: '100000.0000', valor_unitario: '0.777778', valor_total }], rateios: [], titulos: [] }, CTX).itens[0];
    expect([gravado('77777.77').origem_valor, gravado('77777.77').valor_total]).toEqual(['total', '77.777,77']);
    expect(gravado('77777.80').origem_valor).toBe('unitario');
  });

  it('D-PROD-723: total apagado ou inválido não salva o unitário de antes', () => {
    const base = item({ quantidade: '2', valor_unitario: '50' });
    const invalido = comValorDoItem(base, 'valor_total', '100,123', CTX, '100,00');
    expect(invalido.valor_unitario).toBe('');
    const r = calcularResumo(compra([invalido]), CTX);
    expect(r.erros['itens.0.valor_total']).toMatch(/2 casas/);
    expect(r.erros).not.toHaveProperty('itens.0.valor_unitario');
    expect(r.itens[0].subtotal).toBeNull();
    expect(calcularResumo(compra([comValorDoItem(base, 'valor_total', '', CTX, '100,00')]), CTX).erros['itens.0.valor_unitario']).toBe('Obrigatório');
    const certo = comValorDoItem(invalido, 'valor_total', '120', CTX);
    expect(calcularResumo(compra([certo]), CTX).erros).toEqual({});
  });

  it('desconto da linha, geral em percentual e frete: total, parcelas e corpo', () => {
    const f = compra([item({ quantidade: '100', valor_unitario: '10', desconto: PCT('10') }), item({ quantidade: '100', valor_unitario: '21' })], {
      desconto_tipo: 'PERCENTUAL', desconto_percentual: '10', despesas: [frete(), frete({ valor: '40', cobranca: 'FORA_DO_DOCUMENTO' })],
    });
    const r = calcularResumo(f, CTX);
    expect(r.erros).toEqual({});
    expect(r.valores).toMatchObject({ descontos_itens: '100.00', desconto_geral: '300.00', despesas_documento: '60.00', despesas_externas: '40.00', custo_total_aquisicao: '2800.00', valor_titulos: '2760.00' });
    expect(r.total).toBe('2760.00');
    const doc = montarDocumento(f, r);
    expect(doc).toMatchObject({ desconto_percentual: '10', parcelas: [{ valor: '2760.00' }], rateios: [{ valor: '2760.00' }] });
    expect(doc).not.toHaveProperty('valor_desconto');
    expect(doc.itens[0].desconto).toEqual({ tipo: 'PERCENTUAL', percentual: '10' });
    expect(doc.despesas.map((d) => [d.tipo, d.valor, d.cobranca])).toEqual([['FRETE', '60', 'NESTE_DOCUMENTO'], ['FRETE', '40', 'FORA_DO_DOCUMENTO']]);
  });

  it('sem nada novo o corpo é o de antes; na edição as chaves vão sempre', () => {
    const f = compra([item({ quantidade: '2', valor_unitario: '10' })], { valor_desconto: '5' });
    const r = calcularResumo(f, CTX);
    const doc = montarDocumento(f, r);
    expect(doc.valor_desconto).toBe('5.00');
    for (const k of ['desconto_percentual', 'acrescimo_percentual', 'despesas']) expect(doc).not.toHaveProperty(k);
    expect(doc.itens[0]).not.toHaveProperty('desconto');
    const edicao = montarDocumento(f, r, { edicao: true });
    expect(edicao).toMatchObject({ desconto_percentual: null, acrescimo_percentual: null, despesas: [] });
    expect(edicao.itens[0]).toMatchObject({ desconto: null, acrescimo: null });
  });

  it('a venda não leva despesa (e ela não atrapalha); unidades diferentes pedem rateio pelo valor', () => {
    const venda = calcularResumo(compra([item({ quantidade: '2', valor_unitario: '10' })], { direcao: 'RECEBER', despesas: [frete({ valor: '' })] }), CTX);
    expect(venda.erros).toEqual({});
    expect(venda.despesas).toEqual([]);
    const mista = compra([item({ quantidade: '2', valor_unitario: '10' }), item({ quantidade: '2', valor_unitario: '10', unidade: 'L', produto: { ...ref('p2'), unidade_principal_estoque: 'L' } })], { despesas: [frete({ criterio: 'QUANTIDADE' })] });
    expect(calcularResumo(mista, CTX).erros['despesas.0.criterio']).toMatch(/pelo valor/);
  });

  it('abre o detalhe com o geral INFORMADO (não a soma das linhas) e a cópia não leva a fatura', () => {
    const d = {
      id: 'x', direcao: 'PAGAR', conteudo: 'COM_PRODUTOS', condicao: 'AVISTA', parceiro_id: 'f1', data_emissao: HOJE, data_operacional: HOJE, valor_desconto: '150.00', valor_desconto_geral: '50.00', desconto_tipo: 'VALOR',
      valor_acrescimo: '60.00', valor_acrescimo_geral: '0.00', acrescimo_tipo: 'VALOR',
      itens: [{ ordem: 1, tipo_item: 'MERCADORIA', produto_id: 'p1', local_estoque_id: 'l1', unidade: 'KG', quantidade: '100.0000', fator_kg: '1.0000', quantidade_estoque: '100.0000', valor_unitario: '10.000000', desconto: { tipo: 'VALOR', valor: '100.00' }, valor_liquido: '910.00', custo_total: '910.00' }],
      despesas: [{ tipo: 'FRETE', valor: '60.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO', documento_numero: 'F-9' }],
      rateios: [{ natureza_id: 'n1', valor: '910.00' }],
    };
    const f = formularioDoDetalhe(d, CTX);
    expect([f.valor_desconto, f.valor_acrescimo, f.itens[0].desconto.texto, f.despesas[0].valor]).toEqual(['50,00', '', '100,00', '60,00']);
    const r = calcularResumo(f, CTX);
    expect(r.total).toBe('910.00');
    expect(mudancasFisicas(d, f, r).muda).toBe(false);
    const fora = { ...f, despesas: [{ ...f.despesas[0], valor: '80,00' }] };
    expect(mudancasFisicas(d, fora, calcularResumo(fora, CTX)).diferencas).toEqual([{ item: 1, campo: 'custo' }]);
    expect(formularioDeDuplicacao(d, CTX).despesas[0]).toMatchObject({ documento_numero: '', valor: '60,00' });
  });

  it('ida e volta com o servidor: abrir, mudar a descrição e salvar não perde ajuste nem despesa; esvaziar tira', async () => {
    const estado = criarEstadoLancamentos();
    const chamar = (method, path, body) => rotearLancamentos(estado, { method, path, query: new URLSearchParams(), body: { empresa_id: 'emp-1', ...body } });
    const criado = await chamar('POST', '/operacoes-financeiras', {
      operation_id: 'op-d721-ida', direcao: 'PAGAR', conteudo: 'COM_PRODUTOS', condicao: 'AVISTA', parceiro_id: 'pa1', data_emissao: '2026-11-08', data_operacional: '2026-11-08', efeito_fisico_confirmado: true,
      rateio_escopo: 'GERAL', rateio_modo: 'VALOR', rateios: [{ natureza_id: 'nd1', valor: '586.00' }], parcelas: [{ vencimento: '2026-11-08', valor: '586.00' }], desconto_percentual: '10',
      itens: [{ tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo1', unidade: 'KG', quantidade: '100', valor_unitario: '6', desconto: { tipo: 'VALOR', valor: '60.00' } }],
      despesas: [{ tipo: 'FRETE', valor: '100.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' }],
    });
    expect(criado.status).toBe(201);
    const ctx = { ...CTX, hoje: '2026-11-08' };
    const f = { ...formularioDoDetalhe(criado.body, ctx), descricao: 'MUDOU' };
    const salvo = await chamar('PUT', `/operacoes-financeiras/${criado.body.id}`, { ...montarDocumento(f, calcularResumo(f, ctx), { edicao: true }), versao: criado.body.versao });
    expect(salvo.status).toBe(200);
    expect(salvo.body).toMatchObject({ descricao: 'MUDOU', valor_total: '586.00', desconto_percentual: '10.000000', despesas: [{ tipo: 'FRETE', valor: '100.00' }] });
    expect(salvo.body.itens[0].desconto).toMatchObject({ tipo: 'VALOR' });
    const vazio = { ...f, desconto_percentual: '', despesas: [], itens: [{ ...f.itens[0], desconto: ajusteEmBranco() }] };
    const limpo = await chamar('PUT', `/operacoes-financeiras/${criado.body.id}`, { ...montarDocumento(vazio, calcularResumo(vazio, ctx), { edicao: true }), versao: salvo.body.versao });
    expect(limpo.status).toBe(200);
    expect(limpo.body).toMatchObject({ valor_total: '600.00', despesas: [] });
    expect(limpo.body.itens[0].desconto).toBeNull();
  });
});

describe('D-PROD-721 — o que a imagem do navegador mostrou', () => {
  const css = (/** @type {string} */ nome) => readFileSync(`src/styles/${nome}`, 'utf8');
  it('formulário: 2 colunas no tablet em pé e 4 no computador, para o valor caber inteiro', () => {
    const s = css('base1-design-ajustes.css');
    expect(s).toMatch(/@media \(min-width: 768px\) \{\s*\.cadastro-b1 \{ --b1-colunas: 2; \}/);
    expect(s).toMatch(/@media \(min-width: 1024px\) \{\s*\.cadastro-b1 \{ --b1-colunas: 4; \}/);
    // Exceção sem peso: com peso, a regra de uma coluna passa por cima dos cartões de linha inteira.
    expect(s).not.toMatch(/:not\(\.b1-campo-largo\)/);
    expect(s).not.toContain('grid-template-columns: repeat(4, minmax(0, 1fr)) !important');
  });
  it('tabela de produtos: só cores do tema, para aparecer no escuro', () => {
    const s = css('cadastro-base1.css');
    const grade = s.slice(s.indexOf('.cadastro-b1 .b1-grade {'), s.indexOf('.cadastro-b1 .b1-grade__rodape b {'));
    expect(grade.match(/#[0-9a-f]{6}/gi)).toEqual(['#22a85c']);
  });
  it('o título de grupo tem cor própria no claro e no escuro', () => {
    expect(css('ds-tokens.css').match(/--ds-texto-suave:/g)).toHaveLength(2);
  });
});
