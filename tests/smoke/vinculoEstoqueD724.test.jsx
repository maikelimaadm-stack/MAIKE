/**
 * D-PROD-724 — as telas da ligação Estoque × Financeiro (D-PROD-671 a 677): só no financeiro, ligar e desligar,
 * lote na linha da compra e resultado da venda na Central; conta a pagar e a receber geradas pelo Estoque.
 * Tela, service, API, porta e nativeHttpClient reais; mocks só da borda (sessão e `fetch`).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarEstadoLancamentos, PERFIL_BR, rotearLancamentos, semearDocumento } from './fixtures/lancamentosFakeCore.js';
import { contaVazia, errosForaDoCartao, prepararConta } from '@/components/estoque/contaDoEstoque';
import { comLotesNaLinha } from '@/components/financeiroGestao/lancamentoModelo';
import { conferirDocumento, documentoDoBloqueio, mensagensDosAvisos, textoDoLancamentoLigado } from '@/lib/vinculoEstoqueRegras';
import { comAjuste, comProduto, comValor, formularioVazioEntrada, linhaVaziaEntrada } from '@/lib/estoqueEntradasRegras';
import { formularioVazioSaida, linhaVaziaSaida } from '@/lib/estoqueSaidasRegras';

const sessao = vi.hoisted(() => ({ permissao: /** @type {any} */ (null) }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: 'cli-1' })),
  carregarPermissaoEfetiva: vi.fn(async () => sessao.permissao),
}));

const HOJE = '2026-11-08';
const tela = (tela_id, acoes) => ({ tela_id, visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false, ...acoes });
const permissao = (central = {}) => ({
  user_email: 'operador', modulos_permitidos: ['gestao-rural', 'suporte-mapa'],
  permissoes_telas: [
    tela('ges-lancamentos-financeiros', { novo: true, salvar: true, editar: true, confirmar: true, liquidar: true, estornar_liquidacao: true, cancelar: true, ...central }),
    tela('sup-estoque', { entrada: true, saida: true }),
  ],
});

// ─── regras puras ──────────────────────────────────────────────────────────
const UREIA = { id: 'p-ureia', rotulo: 'Ureia', unidade_estoque: 'KG', peso_por_saco_kg: null, unidades_conversao: [] };
const GALPAO = { id: 'l-galpao', rotulo: 'Galpão' };
const BR = { locale: 'pt-BR', moeda: 'BRL', casas: 2, hoje: HOJE };
const natureza = { chave: 'r1', natureza: { id: 'nd1', rotulo: 'Insumos' }, centro_custo: null, centro_resultado: null, valor: '', percentual: '' };
const compra = (linhas, extra = {}) => ({ ...formularioVazioEntrada(HOJE), fornecedor: { id: 'f1', rotulo: 'Agro Sul' }, documento_numero: 'nf 77', itens: linhas, ...extra });
const linhaDaCompra = (quantidade, campo, valor) => comValor(comValor({ ...comProduto(linhaVaziaEntrada(), UREIA, 'compra'), deposito: GALPAO, unidade: 'KG' }, 'quantidade', quantidade), campo, valor);
const conta = (extra = {}) => ({ ...contaVazia(HOJE), ligada: true, rateios: [natureza], ...extra });

describe('a conta gerada pelo Estoque é o documento da Central', () => {
  it('compra: produto, quantidade, valor, desconto geral e despesa vêm da entrada; sem direção nem fazenda', () => {
    const entrada = comAjuste(compra([linhaDaCompra('10', 'custo', '12,5')], {
      despesas: [
        { chave: 'd1', tipo: 'FRETE', descricao: '', valor: '30', criterio: 'VALOR', fornecedor: null, documento_numero: '' },
        { chave: 'd2', tipo: 'SEGURO', descricao: '', valor: '5', criterio: 'VALOR', fornecedor: null, documento_numero: '', cobranca: 'FORA_DO_DOCUMENTO' },
      ],
    }), 'desconto_geral', { tipo: 'VALOR', texto: '5' });
    const { resumo, financeiro } = prepararConta(conta(), 'entrada', entrada, BR);
    expect(resumo.erros).toEqual({});
    const doc = financeiro.documento;
    expect(doc).not.toHaveProperty('direcao');
    expect(doc).not.toHaveProperty('empresa_id');
    expect(doc).toMatchObject({
      conteudo: 'COM_PRODUTOS', condicao: 'AVISTA', parceiro_id: 'f1', data_emissao: HOJE, data_operacional: HOJE, efeito_fisico_confirmado: true, documento_referencia: 'NF 77', valor_desconto: '5.00',
      itens: [{ tipo_item: 'MERCADORIA', produto_id: 'p-ureia', local_estoque_id: 'l-galpao', unidade: 'KG', quantidade: '10', valor_unitario: '12.5' }],
      rateios: [{ natureza_id: 'nd1', valor: '150.00' }],
      parcelas: [{ vencimento: HOJE, valor: '150.00' }],
    });
    // 125 − 5 + 30 de frete na nota; o seguro cobrado fora não entra nos títulos.
    expect(doc.despesas.map((d) => [d.tipo, d.valor, d.cobranca])).toEqual([['FRETE', '30', 'NESTE_DOCUMENTO'], ['SEGURO', '5', 'FORA_DO_DOCUMENTO']]);
  });

  it('compra pelo total: o unitário sai dele; a linha sem custo fica fora; total apagado ou inválido não gera conta', () => {
    const semCusto = { ...linhaDaCompra('3', 'custo', '1'), custo_zero: true, custo: '', total: '' };
    const boa = linhaDaCompra('4', 'total', '100');
    const { financeiro } = prepararConta(conta(), 'entrada', compra([boa, semCusto]), BR);
    expect(financeiro.documento.itens).toHaveLength(1);
    expect(financeiro.documento.itens[0]).toMatchObject({ quantidade: '4', valor_unitario: '25' });
    for (const total of ['', '1,2,3', 'abc']) {
      expect(prepararConta(conta(), 'entrada', compra([comValor(boa, 'total', total)]), BR).financeiro, total).toBeNull();
    }
    const so = prepararConta(conta(), 'entrada', compra([semCusto]), BR);
    expect(so.financeiro).toBeNull();
    expect(errosForaDoCartao(so.form, so.resumo.erros, false)).toEqual(['Os produtos estão sem custo: não há o que pagar. Desligue a conta.']);
  });

  it('venda: cliente e preço vêm da conta; o total manda quando foi ele o digitado, e apagado ou inválido bloqueia', () => {
    const linha = { ...linhaVaziaSaida(), produto: UREIA, deposito: GALPAO, unidade: 'KG', quantidade: '8' };
    const saida = { ...formularioVazioSaida(HOJE), documento_numero: 'V-9', itens: [linha] };
    const com = (v) => prepararConta(conta({ parceiro: { id: 'c1', rotulo: 'Cliente' }, valores: { [linha.chave]: v } }), 'saida', saida, BR);
    expect(com({ valor_unitario: '3', valor_total: '', origem_valor: 'unitario' }).financeiro.documento).toMatchObject({ parceiro_id: 'c1', documento_referencia: 'V-9', itens: [{ valor_unitario: '3' }], parcelas: [{ valor: '24.00' }] });
    expect(com({ valor_unitario: '', valor_total: '100', origem_valor: 'total' }).financeiro.documento.itens[0].valor_unitario).toBe('12.5');
    // O unitário de antes não vale quando o total digitado foi apagado ou não é número (D-PROD-723).
    for (const total of ['', '10,0,0', '12,345']) {
      const r = com({ valor_unitario: '3', valor_total: total, origem_valor: 'total' });
      expect(r.financeiro, total).toBeNull();
      expect(Object.keys(r.resumo.erros).some((k) => k.startsWith('itens.0.valor_')), total).toBe(true);
    }
  });

  it('o número segue o perfil: outra moeda e outro formato, sem casas no guarani e com ponto no dólar', () => {
    const entrada = compra([linhaDaCompra('1.000,5', 'custo', '2')]);
    const us = prepararConta(conta(), 'entrada', entrada, { locale: 'en-US', moeda: 'USD', casas: 2, hoje: HOJE });
    expect(us.form.itens[0].quantidade).toBe('1,000.5');
    expect(us.financeiro.documento.itens[0].quantidade).toBe('1000.5');
    expect(us.financeiro.documento.parcelas).toEqual([{ vencimento: HOJE, valor: '2001.00' }]);
    const py = prepararConta(conta(), 'entrada', entrada, { locale: 'es-PY', moeda: 'PYG', casas: 0, hoje: HOJE });
    expect(py.financeiro.documento.parcelas[0].valor).toBe('2001');
  });
});

describe('regras da ligação', () => {
  it('a correção leva o lote do diálogo para a linha; a validade apagada sai dela', () => {
    const doc = { direcao: 'PAGAR', itens: [{ produto_id: 'p1', lote_fabricante: 'A', data_validade: '2027-01-01' }, { produto_id: 'p2', data_validade: '2027-02-02' }] };
    expect(comLotesNaLinha(doc, [{ item_ordem: 1, lote_fabricante: 'B' }]).itens).toEqual([{ produto_id: 'p1', lote_fabricante: 'B' }, doc.itens[1]]);
    expect(comLotesNaLinha(doc, [{ item_ordem: 1, lote_fabricante: 'B', data_validade: '2028-03-03' }]).itens[0]).toEqual({ produto_id: 'p1', lote_fabricante: 'B', data_validade: '2028-03-03' });
  });
  const registro = { direcao: 'PAGAR', parceiro_id: 'f1', itens: [{ tipo_item: 'MERCADORIA', produto_id: 'p1', produto_nome: 'Ureia', quantidade_estoque: '10.0000', produto_unidade_estoque: 'KG' }] };
  const documento = (extra) => ({ id: 'e1', numero: 7, fornecedor_id: 'f1', itens: [{ produto_id: 'p1', produto_nome: 'Ureia', quantidade_estoque: '10', unidade_estoque: 'KG' }], ...extra });
  it('confere antes de enviar: fornecedor e produto barram, quantidade só avisa', () => {
    expect(conferirDocumento(registro, documento())).toEqual({ erro: '', avisos: [] });
    expect(conferirDocumento(registro, documento({ fornecedor_id: 'f2', fornecedor_nome: 'Outro' })).erro).toMatch(/outro fornecedor \(Outro\)/);
    expect(conferirDocumento(registro, documento({ itens: [{ produto_id: 'p2', quantidade_estoque: '10' }] })).erro).toBe('Ureia não está nesta entrada.');
    expect(conferirDocumento(registro, documento({ itens: [{ produto_id: 'p1', quantidade_estoque: '8', unidade_estoque: 'KG' }] })).avisos).toEqual(['Quantidade diferente em Ureia: 10 kg no lançamento e 8 kg na entrada.']);
  });
  it('avisos, bloqueio que aponta o documento e o lançamento ligado, em português', () => {
    expect(documentoDoBloqueio([{ code: 'OPERACAO_DOCUMENTO_DUPLICADO', details: { reason: 'documento_de_saida_manual', saida_id: 's1', saida_numero: 3 } }])).toEqual({ id: 's1', numero: '3' });
    expect(mensagensDosAvisos([{ codigo: 'documento_semelhante', semelhantes: [{ origem: 'entrada', id: 'e1', numero: 7, documento: 'NF 77' }] }])[0].texto).toMatch(/entrada nº 7 \(doc\. NF 77\)/);
    expect(textoDoLancamentoLigado({ id: 'o', numero: 31, direcao: 'RECEBER', situacao_financeira: 'PARCIAL', parcelas: 3, parcelas_quitadas: 1 })).toBe('Conta a receber nº 31 · recebida em parte (1 de 3 parcelas)');
    expect(textoDoLancamentoLigado(null)).toBe('');
  });
});

// ─── telas ─────────────────────────────────────────────────────────────────
/** @type {any} */
let estado;
/** @type {{ chamadas: any[] }} */
let backend;
/** @type {(req: any) => any} */
let rotearEstoque;

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-08T15:00:00.000Z'));
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  sessao.permissao = permissao();
  const item = { produto_id: 'pr2', produto_nome: 'MILHO MOÍDO', quantidade_estoque: '80.0000', unidade_estoque: 'KG' };
  estado = criarEstadoLancamentos({
    entradasDoEstoque: [{ id: 'e7', numero: 7, status: 'CONFIRMADA', data_entrada: '2026-11-07', documento_numero: 'NF 77', fornecedor_id: 'pa1', fornecedor_nome: 'AGROPECUÁRIA BOA VISTA', itens: [item], operacao_financeira_id: null }],
    saidasDoEstoque: [{ id: 's3', numero: 3, status: 'CONFIRMADA', data_saida: '2026-11-07', documento_numero: null, itens: [item], operacao_financeira_id: null }],
  });
  rotearEstoque = () => undefined;
  backend = instalarBackendFake(async (req) => rotearEstoque(req) ?? rotearLancamentos(estado, req));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const montar = (filho) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><Toaster />{filho}</QueryClientProvider>);
};
const clicar = async (el) => { await act(async () => { fireEvent.click(el); }); };
const digitar = async (testId, valor) => { await act(async () => { fireEvent.change(screen.getByTestId(testId), { target: { value: valor } }); }); };
const escolher = async (testId, nome) => {
  await clicar(await screen.findByTestId(testId));
  await clicar(await within(await screen.findByTestId(`${testId}-painel`)).findByRole('option', { name: nome }));
};
const enviados = (re) => backend.chamadas.filter((c) => c.method === 'POST' && re.test(c.path)).map((c) => c.body);
const mercadoria = (direcao, extra = {}) => ({
  empresa_id: 'emp-1', direcao, conteudo: 'COM_PRODUTOS', condicao: 'AVISTA', parceiro_id: direcao === 'PAGAR' ? 'pa1' : 'pa2', data_emissao: HOJE, data_operacional: HOJE, efeito_fisico_confirmado: true,
  itens: [{ tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo2', unidade: 'KG', quantidade: '100', valor_unitario: '2' }],
  rateio_escopo: 'GERAL', rateio_modo: 'VALOR', rateios: [{ natureza_id: direcao === 'PAGAR' ? 'nd1' : 'nr1', valor: '200.00' }], parcelas: [{ vencimento: HOJE, valor: '200.00' }], ...extra,
});
const abrirCentral = async (doc) => {
  const { default: Pagina } = await import('@/pages/LancamentosFinanceiros');
  montar(<Pagina />);
  fireEvent.doubleClick(await screen.findByTestId(`lancamento-numero-${doc.id}`));
  await waitFor(() => expect(screen.queryByTestId('carregando-lancamento')).toBeNull());
};

describe('Lançamentos financeiros', () => {
  it('confirma só no financeiro, liga à entrada com aviso de quantidade e depois desliga', async () => {
    const doc = semearDocumento(estado, mercadoria('PAGAR'));
    await abrirCentral(doc);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    let dialogo = await screen.findByTestId('dialogo-confirmacao');
    expect(dialogo).toHaveTextContent(/movimentará 1 item no estoque/);
    await clicar(within(dialogo).getByRole('radio', { name: 'Só no financeiro' }));
    await waitFor(() => expect(dialogo).toHaveTextContent(/O estoque não muda\./));
    expect(enviados(/\/previa$/).at(-1)).toMatchObject({ efeito_estoque: 'NENHUM' });
    await clicar(within(dialogo).getByTestId('botao-confirmar-definitivo'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-confirmacao')).toBeNull());
    expect(enviados(/\/confirmar$/)[0]).toMatchObject({ efeito_estoque: 'NENHUM' });
    expect(enviados(/\/confirmar$/)[0]).not.toHaveProperty('vinculo_estoque_id');
    expect(await screen.findByTestId('consulta-estoque-texto')).toHaveTextContent('Só no financeiro');

    estado.avisosDoVinculo = [{ codigo: 'quantidade_diferente_do_estoque', produto_id: 'pr2', quantidade_lancamento: '100.0000', quantidade_documento: '80.0000', mensagem: 'x' }];
    await clicar(screen.getByTestId('botao-ligar-estoque'));
    dialogo = await screen.findByTestId('dialogo-ligar-estoque');
    await escolher('ligar-documento-estoque', /Entrada nº 7/);
    expect(backend.chamadas.find((c) => c.path === '/estoque/entradas').query).toMatchObject({ sem_lancamento: 'true', produto_id: 'pr2' });
    expect(within(dialogo).getByTestId('ligar-documento-estoque-aviso')).toHaveTextContent('100 kg no lançamento e 80 kg na entrada');
    await clicar(within(dialogo).getByRole('button', { name: 'Ligar ao estoque' }));
    await waitFor(() => expect(screen.queryByTestId('dialogo-ligar-estoque')).toBeNull());
    expect(enviados(/\/vincular-estoque$/)).toEqual([{ empresa_id: 'emp-1', operation_id: expect.any(String), versao: 2, vinculo_estoque_id: 'e7' }]);
    expect(await screen.findByText('Quantidade diferente')).toBeTruthy();
    expect(screen.getByTestId('consulta-estoque-texto')).toHaveTextContent('A mercadoria entrou pela entrada nº 7.');

    await clicar(screen.getByTestId('botao-desligar-estoque'));
    await clicar(within(await screen.findByTestId('dialogo-desligar-estoque')).getByRole('button', { name: /Desligar/ }));
    await waitFor(() => expect(enviados(/\/desvincular-estoque$/)).toEqual([{ empresa_id: 'emp-1', operation_id: expect.any(String), versao: 3 }]));
    expect(await screen.findByTestId('botao-ligar-estoque')).toBeTruthy();
  });

  it('no celular, a lista de entradas abre dentro da janela e aceita o toque; o Escape fecha só a lista', async () => {
    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((q) => ({ matches: /max-width:\s*639px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    try {
      const { default: DialogoLigarEstoque } = await import('@/components/financeiroGestao/DialogoLigarEstoque');
      const onFechar = vi.fn();
      const doc = semearDocumento(estado, mercadoria('PAGAR'));
      montar(<DialogoLigarEstoque empresaId="emp-1" registro={doc} contexto={BR} onFechar={onFechar} onConsultar={vi.fn()} onLigar={vi.fn()} />);
      const dialogo = await screen.findByTestId('dialogo-ligar-estoque');
      const abrirLista = async () => {
        await clicar(within(dialogo).getByTestId('ligar-documento-estoque'));
        return screen.findByRole('option', { name: /Entrada nº 7/ });
      };
      // Fora da janela, o Radix deixa o corpo da página sem toque: a lista tem que nascer dentro dela.
      expect(dialogo.contains(await abrirLista())).toBe(true);
      await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); });
      await waitFor(() => expect(screen.queryByRole('option')).toBeNull());
      expect(onFechar).not.toHaveBeenCalled();
      await clicar(await abrirLista());
      // D-PROD-725: o campo mostra só o número; o detalhe vem embaixo, sem espremer o rótulo.
      const campo = within(dialogo).getByTestId('ligar-documento-estoque');
      const detalhe = await within(dialogo).findByTestId('ligar-documento-estoque-detalhe');
      expect(campo).toHaveTextContent('Entrada nº 7');
      expect(detalhe.textContent).not.toBe('');
      expect(campo).not.toHaveTextContent(detalhe.textContent);
    } finally {
      window.matchMedia = original;
    }
  });

  it('a prévia barrada pela entrada manual oferece ligar a ela e confirma ligado', async () => {
    estado.bloqueiosPrevia = [{ code: 'OPERACAO_DOCUMENTO_DUPLICADO', message: 'x', details: { reason: 'documento_de_entrada_manual', entrada_id: 'e7', entrada_numero: '7' } }];
    const doc = semearDocumento(estado, mercadoria('PAGAR'));
    await abrirCentral(doc);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    expect(within(dialogo).getByTestId('botao-confirmar-definitivo')).toBeDisabled();
    await clicar(within(dialogo).getByTestId('confirmacao-ligar-apontado'));
    await waitFor(() => expect(within(dialogo).getByTestId('botao-confirmar-definitivo')).not.toBeDisabled());
    await clicar(within(dialogo).getByTestId('botao-confirmar-definitivo'));
    await waitFor(() => expect(enviados(/\/confirmar$/)).toHaveLength(1));
    expect(enviados(/\/confirmar$/)[0]).toMatchObject({ vinculo_estoque_id: 'e7' });
    expect(enviados(/\/confirmar$/)[0]).not.toHaveProperty('efeito_estoque');
  });

  it('o lote e a validade da linha da compra já vêm preenchidos na confirmação', async () => {
    const corpo = mercadoria('PAGAR');
    const doc = semearDocumento(estado, { ...corpo, itens: [{ ...corpo.itens[0], lote_fabricante: 'L-77', data_validade: '2027-03-31' }] });
    Object.assign(doc.itens[0], { controla_lote: true, controla_validade: true });
    await abrirCentral(doc);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    await clicar(within(await screen.findByTestId('dialogo-confirmacao')).getByTestId('botao-confirmar-definitivo'));
    await waitFor(() => expect(enviados(/\/confirmar$/)).toHaveLength(1));
    expect(enviados(/\/confirmar$/)[0].lotes_por_item).toEqual([expect.objectContaining({ item_ordem: 1, lote_fabricante: 'L-77', data_validade: '2027-03-31' })]);
  });

  const compraComLote = () => {
    const corpo = mercadoria('PAGAR');
    return semearDocumento(estado, { ...corpo, itens: [{ ...corpo.itens[0], lote_fabricante: 'L-77', data_validade: '2027-03-31' }] }, { confirmar: true });
  };
  const corrigir = async (doc) => {
    await abrirCentral(doc);
    await clicar(screen.getByRole('button', { name: 'Editar' }));
    await screen.findByTestId('faixa-correcao');
  };

  it('a correção troca só o lote: a tela diz que o estoque muda e manda o lote novo (D-PROD-678)', async () => {
    rotearEstoque = (req) => (req.path === '/estoque/lotes-disponiveis' ? { status: 200, body: { controla_lote: true, controla_validade: true, lotes: [] } } : undefined);
    const doc = compraComLote();
    await corrigir(doc);
    await digitar('item-0-lote', 'L-88');
    expect(screen.getByTestId('previsao-correcao')).toHaveTextContent('item 1: lote');
    await clicar(screen.getByTestId('botao-salvar-correcao'));
    const dialogo = await screen.findByTestId('dialogo-retificacao');
    expect(dialogo).toHaveTextContent('O estoque muda');
    await waitFor(() => expect(within(dialogo).getByTestId('confirmacao-lote-1-lote')).toHaveValue('L-88'));
    await clicar(within(dialogo).getByTestId('dialogo-retificacao-enviar'));
    fireEvent.change(within(dialogo).getByTestId('dialogo-retificacao-motivo'), { target: { value: 'lote errado' } });
    await clicar(within(dialogo).getByTestId('dialogo-retificacao-enviar'));
    await waitFor(() => expect(enviados(/\/retificar$/)).toHaveLength(1));
    const [corpo] = enviados(/\/retificar$/);
    expect(corpo.itens[0]).toMatchObject({ lote_fabricante: 'L-88', data_validade: '2027-03-31' });
    expect(corpo.lotes_por_item).toEqual([expect.objectContaining({ item_ordem: 1, lote_fabricante: 'L-88', data_validade: '2027-03-31' })]);
  });

  it('o lote já usado não troca, e a tela diz o motivo; apagado, ele não sai em silêncio', async () => {
    const doc = compraComLote();
    estado.dependencias[doc.id] = [{ codigo: 'lote_consumido', mensagem: 'x', entidade: 'EstoqueLoteNota', id: 'l1', item_ordem: 1 }];
    await corrigir(doc);
    await digitar('item-0-lote', '');
    await clicar(screen.getByTestId('botao-salvar-correcao'));
    expect(await screen.findByText(/o lote não pode ficar em branco/)).toBeTruthy();
    await digitar('item-0-lote', 'L-88');
    expect(screen.getAllByText(/já foi usada no estoque/).length).toBeGreaterThan(0);
    await clicar(screen.getByTestId('botao-salvar-correcao'));
    expect(screen.queryByTestId('dialogo-retificacao')).toBeNull();
    expect(enviados(/\/retificar$/)).toHaveLength(0);
  });

  it('venda confirmada mostra a receita, o custo e o resultado, também negativo', async () => {
    const doc = semearDocumento(estado, mercadoria('RECEBER'), { confirmar: true });
    Object.assign(doc, { efeito_estoque: 'GERA', resultado_venda: { receita_mercadorias: '200.00', custo_mercadorias: '250.50', resultado: '-50.50' } });
    await abrirCentral(doc);
    const secao = await screen.findByTestId('consulta-resultado-venda');
    expect(secao).toHaveTextContent(/200,00/);
    expect(secao).toHaveTextContent(/250,50/);
    expect(screen.getByTestId('consulta-resultado-venda-valor').textContent).toMatch(/50,50/);
    expect(screen.getByTestId('consulta-resultado-venda-valor').textContent).toMatch(/[-−]/);
    expect(screen.queryByTestId('botao-ligar-estoque')).toBeNull();
  });
});

describe('Estoque: gerar a conta', () => {
  const opcoes = (itens) => ({ status: 200, body: { itens, has_more: false, next_cursor: null } });
  const estoque = (req) => {
    if (req.path === '/estoque/motivos-entrada') return { status: 200, body: { items: [{ id: 'mot-compra', nome: 'Compra', natureza: 'ENTRADA', ativo: true }, { id: 'mot-impl', nome: 'Saldo de implantação', natureza: 'SALDO_IMPLANTACAO', ativo: true }] } };
    if (req.path === '/estoque/motivos-saida') return { status: 200, body: { items: [{ id: 'ms-venda', nome: 'Venda', ativo: true }] } };
    if (req.path === '/estoque/entradas/opcoes/produtos') return opcoes([{ id: 'pr2', nome: 'Milho moído', codigo: null, unidade_estoque: 'KG', peso_por_saco_kg: null, locais_estoque_ids: ['lo2'] }]);
    if (req.path === '/estoque/entradas/opcoes/locais') return opcoes([{ id: 'lo2', nome: 'Galpão retiro' }]);
    if (req.path === '/estoque/entradas/opcoes/fornecedores') return opcoes([{ id: 'pa1', nome: 'Boa Vista', numero: '1' }]);
    if (/^\/estoque\/(entradas|saidas)$/.test(req.path) && req.method === 'POST') return { status: 201, body: { id: 'n1', numero: '9', itens: [], lancamento_gerado: { id: 'op9', numero: 31 }, avisos: [] } };
    return undefined;
  };
  const abrir = async (onLancado = vi.fn()) => {
    rotearEstoque = estoque;
    const { default: Tela } = await import('@/components/estoque/TelaNovoMovimentoEstoque');
    montar(<Tela empresaId="emp-1" hoje={HOJE} podeEntrada podeSaida onFechar={vi.fn()} onLancado={onLancado} />);
    return onLancado;
  };
  const motivo = async (nome) => {
    for (let k = 0; k < 5; k += 1) {
      await clicar(screen.getByLabelText('Motivo'));
      const o = screen.queryAllByRole('option').find((x) => x.textContent.trim() === nome);
      if (o) return clicar(o);
    }
    throw new Error(`motivo ${nome} não apareceu`);
  };
  const lancar = () => clicar(screen.getByTestId('movimento-lancar'));

  it('entrada: sem ligar, nada de financeiro no corpo; ligada, falta de dado barra e o documento vai junto', async () => {
    const onLancado = await abrir();
    await screen.findByTestId('movimento-cartao-conta');
    await motivo('Compra');
    await escolher('entrada-linha-0-produto', /Milho/i);
    await escolher('entrada-linha-0-deposito', /Galp/i);
    await digitar('entrada-linha-0-quantidade', '10');
    await digitar('entrada-linha-0-total', '250');
    expect(backend.chamadas.some((c) => c.path === '/perfis-financeiros-empresa')).toBe(false);
    await clicar(screen.getByTestId('movimento-gerar-conta'));
    expect(await screen.findByTestId('conta-total')).toHaveTextContent(/250,00/);
    await lancar();
    expect(screen.getByTestId('movimento-erro')).toHaveTextContent('Confira a conta a pagar');
    expect(screen.getByText('Escolha o fornecedor para gerar a conta a pagar.')).toBeTruthy();
    expect(enviados(/^\/estoque\/entradas$/)).toHaveLength(0);
    await escolher('entrada-fornecedor', /Boa Vista/i);
    await escolher('seletor-natureza-0', /NUTRIÇÃO/);
    await digitar('entrada-linha-0-total', '');
    await lancar();
    expect(enviados(/^\/estoque\/entradas$/)).toHaveLength(0);
    await digitar('entrada-linha-0-total', '300');
    await lancar();
    await waitFor(() => expect(onLancado).toHaveBeenCalled());
    const [corpo] = enviados(/^\/estoque\/entradas$/);
    expect(corpo.itens).toHaveLength(1);
    expect(corpo.financeiro).toEqual({ documento: expect.objectContaining({ parceiro_id: 'pa1', parcelas: [{ vencimento: HOJE, valor: '300.00' }], rateios: [expect.objectContaining({ natureza_id: 'nd1' })] }) });
  });

  it('saída: pede cliente e preço; o total apagado ou inválido não passa; o documento vai no corpo', async () => {
    const onLancado = await abrir();
    await clicar(await screen.findByRole('radio', { name: 'Saída' }));
    await motivo('Venda');
    await digitar('saida-documento', 'V-9');
    await escolher('saida-linha-0-produto', /Milho/i);
    await escolher('saida-linha-0-deposito', /Galp/i);
    await digitar('saida-linha-0-quantidade', '8');
    await clicar(await screen.findByTestId('movimento-gerar-conta'));
    await escolher('conta-cliente', /FRIGORÍFICO/);
    await escolher('seletor-natureza-0', /VENDA DE INSUMOS/);
    await digitar('conta-item-0-unitario', '3');
    expect(screen.getByTestId('conta-item-0-total')).toHaveValue('24,00');
    for (const total of ['', '1,2,3']) {
      await digitar('conta-item-0-total', total);
      expect(screen.getByTestId('conta-total')).toHaveTextContent('—');
      await lancar();
      expect(enviados(/^\/estoque\/saidas$/), total).toHaveLength(0);
    }
    await digitar('conta-item-0-total', '100');
    expect(screen.getByTestId('conta-item-0-unitario')).toHaveValue('12,5');
    await lancar();
    await waitFor(() => expect(onLancado).toHaveBeenCalled());
    const [corpo] = enviados(/^\/estoque\/saidas$/);
    expect(corpo.documento_numero).toBe('V-9');
    expect(corpo.financeiro.documento).toMatchObject({ parceiro_id: 'pa2', documento_referencia: 'V-9', itens: [{ quantidade: '8', valor_unitario: '12.5' }], parcelas: [{ valor: '100.00' }] });
  });

  it('outra moeda: o dinheiro da conta segue o perfil da empresa, sem R$', async () => {
    estado.perfil = { ...PERFIL_BR, pais: 'US', moeda: 'USD', locale: 'en-US' };
    await abrir();
    await clicar(await screen.findByRole('radio', { name: 'Saída' }));
    await clicar(await screen.findByTestId('movimento-gerar-conta'));
    const cartao = await screen.findByTestId('movimento-cartao-conta');
    await screen.findByTestId('conta-total');
    expect(cartao.textContent).not.toMatch(/R\$/);
    expect(cartao.textContent).toMatch(/USD/);
  });

  it('trocar o tipo sem preencher nada não pede para descartar', async () => {
    rotearEstoque = estoque;
    const onFechar = vi.fn();
    const { default: Tela } = await import('@/components/estoque/TelaNovoMovimentoEstoque');
    montar(<Tela empresaId="emp-1" hoje={HOJE} podeEntrada podeSaida onFechar={onFechar} onLancado={vi.fn()} />);
    await clicar(await screen.findByRole('radio', { name: 'Saída' }));
    await clicar(screen.getByRole('radio', { name: 'Entrada' }));
    await clicar(screen.getByTestId('movimento-cancelar'));
    expect(onFechar).toHaveBeenCalled();
  });

  it('não aparece no saldo de implantação nem para quem não confirma lançamentos', async () => {
    await abrir();
    await screen.findByTestId('movimento-cartao-conta');
    await motivo('Saldo de implantação');
    expect(screen.queryByTestId('movimento-cartao-conta')).toBeNull();
    cleanup();
    sessao.permissao = permissao({ confirmar: false });
    await abrir();
    await waitFor(() => expect(backend.chamadas.filter((c) => c.path === '/estoque/motivos-entrada').length).toBeGreaterThan(1));
    expect(screen.queryByTestId('movimento-cartao-conta')).toBeNull();
  });
});
