/**
 * D-PROD-155 — Central Única de Lançamentos montada de verdade (página, motor
 * Base1, service, API, porta e nativeHttpClient reais). Mocks só da borda:
 * `fetch` (backend FALSO do contrato, tests/smoke/fixtures/lancamentosFakeCore.js)
 * e a sessão (usuário/permissão efetiva, tenant do JWT).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarEstadoLancamentos, rotearLancamentos, semearDocumento } from './fixtures/lancamentosFakeCore.js';

const sessao = vi.hoisted(() => ({ permissao: /** @type {any} */ (null), clienteId: 'cli-1' }));

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: sessao.clienteId, user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: sessao.clienteId })),
  carregarPermissaoEfetiva: vi.fn(async () => sessao.permissao),
}));

const TODAS = { novo: true, salvar: true, editar: true, confirmar: true, liquidar: true, estornar_liquidacao: true, cancelar: true };
const permissaoCom = (acoes) => ({
  user_email: 'operador',
  modulos_permitidos: ['gestao-rural'],
  permissoes_telas: [
    { tela_id: 'ges-lancamentos-financeiros', visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false, ...acoes },
  ],
});

const corpoBase = (extra = {}) => ({
  empresa_id: 'emp-1',
  direcao: 'PAGAR',
  conteudo: 'SEM_PRODUTOS',
  condicao: 'AVISTA',
  parceiro_id: 'pa1',
  data_emissao: '2026-11-08',
  valor_bruto: '1000.00',
  rateio_modo: 'VALOR',
  rateios: [{ natureza_id: 'nd1', valor: '1000.00' }],
  parcelas: [{ vencimento: '2026-11-08', valor: '1000.00' }],
  ...extra,
});

let estado;
let backend;

const empresaSelecionada = (id) => {
  window.localStorage.setItem('empresa_selecionada_id', id);
  window.localStorage.setItem('empresa_selecionada_cliente_id', sessao.clienteId);
};

const montar = async () => {
  const { default: LancamentosFinanceiros } = await import('@/pages/LancamentosFinanceiros');
  // Mesmos padrões da aplicação (src/lib/query-client.js): sem refetch no foco.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <Toaster />
      <LancamentosFinanceiros />
    </QueryClientProvider>,
  );
  return queryClient;
};

/**
 * Nenhuma consulta em voo e as respostas já entregues à tela DENTRO do act.
 *
 * O backend falso registra a chamada e responde depois, e o react-query entrega na tela num setTimeout 0.
 * Resposta que cai fora de act/waitFor (num `await` qualquer do teste ou depois do fim) faz o React acusar
 * "not wrapped in act" (visto na CI carregada). Vale para a lista filtrada E para o perfil financeiro, que
 * corre em paralelo com a lista: a linha pode aparecer antes do perfil chegar.
 */
const consultasAssentadas = async (queryClient) => {
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
};
const chamadas = (method, re) => backend.chamadas.filter((c) => c.method === method && (typeof re === 'string' ? c.path === re : re.test(c.path)));
const clicar = async (el) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const digitar = (testId, valor, escopo = screen) => fireEvent.change(escopo.getByTestId(testId), { target: { value: valor } });
const radio = (nome, escopo = screen) => clicar(escopo.getByRole('radio', { name: nome }));
/**
 * Desde a PR #339 as seções do formulário são guias laterais (Base1PanelTabs): só a guia
 * ativa fica visível. Quem usa a tela troca de guia antes de mexer nos Itens, no Rateio etc.
 */
const aba = (nome) => clicar(screen.getByRole('tab', { name: nome }));
const escolher = async (testId, rotulo) => {
  await clicar(screen.getByTestId(testId));
  const painel = await screen.findByTestId(`${testId}-painel`);
  const opcao = await within(painel).findByRole('option', { name: rotulo });
  await clicar(opcao);
};
const novo = async () => {
  await clicar(await screen.findByRole('button', { name: 'Novo' }));
  await screen.findByTestId('b1-form');
};
const salvar = () => clicar(screen.getByRole('button', { name: 'Salvar' }));
const abrir = async (id) => {
  fireEvent.doubleClick(await screen.findByTestId(`lancamento-numero-${id}`));
  await waitFor(() => expect(screen.queryByTestId('carregando-lancamento')).toBeNull());
};
const bodyUnico = (method, re) => {
  const lista = chamadas(method, re);
  expect(lista).toHaveLength(1);
  return lista[0].body;
};

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-08T15:00:00.000Z'));
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  sessao.permissao = permissaoCom(TODAS);
  empresaSelecionada('emp-1');
  estado = criarEstadoLancamentos();
  backend = instalarBackendFake(async (req) => {
    if (req.path.startsWith('/operacoes-financeiras') && req.query.get('empresa_id') && req.query.get('empresa_id') !== 'emp-1' && req.method === 'GET') {
      return { status: 200, body: req.path === '/operacoes-financeiras' ? { items: [], next_cursor: null, has_more: false, total: 0, limit: 50 } : { itens: [], has_more: false, next_cursor: null } };
    }
    const r = await rotearLancamentos(estado, req);
    if (r && r.rede) throw new TypeError('Failed to fetch');
    return r;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('LANC-1 — lista, filtros, perfil e fuso', () => {
  it('lista mostra nº, situação, parceiro e total formatado no locale do perfil; filtros vão ao servidor', async () => {
    const doc = semearDocumento(estado, corpoBase(), { confirmar: true });
    const queryClient = await montar();
    await screen.findByTestId(`lancamento-numero-${doc.id}`);
    // A linha pode aparecer antes do perfil (consultas paralelas): o perfil entra na tela aqui, dentro do act.
    await consultasAssentadas(queryClient);
    const linha = within(screen.getByTestId(`lancamento-numero-${doc.id}`).closest('tr'));
    expect(linha.getByText(/^AGROPECUÁRIA BOA VISTA$/i)).toBeTruthy();
    expect(linha.getByText('Confirmado')).toBeTruthy();
    // D-PROD-727: na coluna de dinheiro o número vai sem o símbolo; o valor completo fica no título da célula.
    expect(linha.getAllByText('1.000,00').length).toBe(2);
    expect(linha.getAllByTitle(/R\$\s1\.000,00/).length).toBe(2);
    await escolherOpcao(screen.getByRole('combobox', { name: 'Filtrar por direção' }), 'A receber');
    await waitFor(() => expect(chamadas('GET', '/operacoes-financeiras').some((c) => c.query.direcao === 'RECEBER')).toBe(true));
    await escolherOpcao(screen.getByRole('combobox', { name: 'Filtrar por situação' }), 'Rascunhos');
    await waitFor(() => expect(chamadas('GET', '/operacoes-financeiras').some((c) => c.query.status === 'RASCUNHO' && c.query.direcao === 'RECEBER')).toBe(true));
    expect(chamadas('GET', '/operacoes-financeiras').every((c) => c.query.empresa_id === 'emp-1' && Number(c.query.limit) <= 100)).toBe(true);
    await consultasAssentadas(queryClient);
  });

  it('onboarding: sem perfil, o administrador vê os padrões EXPLICADOS e "Confirmar perfil" grava BR/BRL/pt-BR', async () => {
    estado.perfil = null;
    sessao.permissao = { user_email: 'operador', is_admin: true };
    await montar();
    const painel = await screen.findByTestId('perfil-financeiro-painel');
    expect(painel).toHaveTextContent(/Brasil, Real \(BRL\) e português do Brasil/);
    expect(screen.queryByRole('button', { name: 'Novo' })).toBeNull();
    await clicar(within(painel).getByTestId('botao-confirmar-perfil'));
    await waitFor(() => expect(chamadas('PUT', '/perfis-financeiros-empresa')).toHaveLength(1));
    expect(chamadas('PUT', '/perfis-financeiros-empresa')[0].body).toEqual({ empresa_id: 'emp-1', pais: 'BR', moeda: 'BRL', locale: 'pt-BR' });
    expect(await screen.findByRole('button', { name: 'Novo' })).toBeTruthy();
    expect(screen.queryByTestId('perfil-financeiro-painel')).toBeNull();
  });

  it('onboarding: quem não é administrador vê o aviso e não grava perfil', async () => {
    estado.perfil = null;
    await montar();
    expect(await screen.findByTestId('perfil-financeiro-aviso')).toHaveTextContent(/administrador/);
    expect(screen.queryByTestId('botao-confirmar-perfil')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Novo' })).toBeNull();
  });

  it('sem fuso da empresa: aviso apontando a configuração da Empresa', async () => {
    estado.fuso = null;
    await montar();
    expect(await screen.findByTestId('gestao-sem-fuso')).toHaveTextContent(/Administração › Empresa/);
  });

  it('troca de empresa fecha o registro e relê a lista com a empresa nova', async () => {
    const doc = semearDocumento(estado, corpoBase(), { confirmar: true });
    await montar();
    await abrir(doc.id);
    expect(await screen.findByTestId('consulta-lancamento')).toBeTruthy();
    const { persistirEmpresaSelecionada } = await import('@/hooks/useEmpresaSelecionadaId');
    act(() => persistirEmpresaSelecionada('emp-2', 'cli-1'));
    await waitFor(() => expect(screen.queryByTestId('consulta-lancamento')).toBeNull());
    await waitFor(() => expect(chamadas('GET', '/operacoes-financeiras').some((c) => c.query.empresa_id === 'emp-2')).toBe(true));
    // O perfil da empresa NOVA chega (o botão Novo volta) e o documento da
    // empresa anterior nunca é pedido com a empresa nova (404 no backend real).
    expect(await screen.findByRole('button', { name: 'Novo' })).toBeTruthy();
    expect(chamadas('GET', `/operacoes-financeiras/${doc.id}`).filter((c) => c.query.empresa_id === 'emp-2')).toHaveLength(0);
  });

  /** Duas empresas, cada uma com o seu backend falso (o tenant é o mesmo). */
  const duasEmpresas = () => {
    const estado2 = criarEstadoLancamentos({ perfil: { ...estado.perfil, empresa_id: 'emp-2' } });
    estado2.seq = 500;
    const docEmp1 = semearDocumento(estado, corpoBase(), { confirmar: true });
    const docEmp2 = semearDocumento(estado2, corpoBase({ empresa_id: 'emp-2', parceiro_id: 'pa3' }), { confirmar: true });
    backend = instalarBackendFake(async (req) => {
      const emp = req.query.get('empresa_id') || req.body?.empresa_id;
      const r = await rotearLancamentos(emp === 'emp-2' ? estado2 : estado, req);
      if (r && r.rede) throw new TypeError('Failed to fetch');
      return r;
    });
    return { docEmp1, docEmp2 };
  };

  it('troca de empresa: a lista, o perfil e o botão Novo da empresa NOVA aparecem (nada fica preso em "pendente")', async () => {
    const { docEmp1, docEmp2 } = duasEmpresas();
    await montar();
    await abrir(docEmp1.id);
    expect(await screen.findByTestId('consulta-lancamento')).toBeTruthy();
    const { persistirEmpresaSelecionada } = await import('@/hooks/useEmpresaSelecionadaId');
    act(() => persistirEmpresaSelecionada('emp-2', 'cli-1'));
    expect(await screen.findByTestId(`lancamento-numero-${docEmp2.id}`)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Novo' })).toBeTruthy();
    expect(screen.queryByTestId(`lancamento-numero-${docEmp1.id}`)).toBeNull();
    expect(chamadas('GET', `/operacoes-financeiras/${docEmp1.id}`).filter((c) => c.query.empresa_id === 'emp-2')).toHaveLength(0);
  });

  it('primeira escolha de empresa (sem empresa → emp-1): a lista e o botão Novo aparecem', async () => {
    const { docEmp1 } = duasEmpresas();
    window.localStorage.removeItem('empresa_selecionada_id');
    window.localStorage.removeItem('empresa_selecionada_cliente_id');
    await montar();
    expect(await screen.findByTestId('gestao-sem-empresa')).toBeTruthy();
    const { persistirEmpresaSelecionada } = await import('@/hooks/useEmpresaSelecionadaId');
    act(() => persistirEmpresaSelecionada('emp-1', 'cli-1'));
    expect(await screen.findByTestId(`lancamento-numero-${docEmp1.id}`)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Novo' })).toBeTruthy();
  });
});

describe('LANC-2 — as quatro combinações geram o DOC canônico (string, sem float)', () => {
  it('A PAGAR · sem produtos · à vista: valor localizado vira "1234.56"; rateio 100% automático; parcela na emissão', async () => {
    await montar();
    await novo();
    await escolher('seletor-parceiro', /AGROPECUÁRIA BOA VISTA/);
    digitar('valor-bruto', '1.234,56');
    await escolher('seletor-natureza-0', /INSUMOS \/ NUTRIÇÃO/);
    expect(screen.getByTestId('rateio-diferenca')).toHaveTextContent(/100% do total automático/);
    expect(screen.getByTestId('total-lancamento')).toHaveTextContent(/R\$\s1\.234,56/);
    await salvar();
    await waitFor(() => expect(chamadas('POST', '/operacoes-financeiras')).toHaveLength(1));
    const corpo = bodyUnico('POST', '/operacoes-financeiras');
    expect(corpo).toEqual({
      empresa_id: 'emp-1',
      operation_id: expect.stringMatching(/^lanc-[A-Za-z0-9_.:-]{8,}$/),
      direcao: 'PAGAR',
      conteudo: 'SEM_PRODUTOS',
      condicao: 'AVISTA',
      parceiro_id: 'pa1',
      data_emissao: '2026-11-08',
      valor_bruto: '1234.56',
      // D-PROD-156: o escopo vai SEMPRE explícito (sem produtos só existe GERAL).
      rateio_escopo: 'GERAL',
      rateio_modo: 'VALOR',
      rateios: [{ natureza_id: 'nd1', valor: '1234.56' }],
      parcelas: [{ vencimento: '2026-11-08', valor: '1234.56' }],
    });
    // Rascunho salvo: volta em leitura, com o nº reservado e o botão de confirmar.
    expect(await screen.findByTestId('botao-confirmar-lancamento')).toBeTruthy();
  });

  it('A RECEBER · sem produtos · a prazo: parceiro só cliente, natureza de RECEITA, 1 vencimento escolhido', async () => {
    await montar();
    await novo();
    await radio('A receber');
    await clicar(screen.getByTestId('seletor-parceiro'));
    const painel = await screen.findByTestId('seletor-parceiro-painel');
    await within(painel).findByRole('option', { name: /FRIGORÍFICO CENTRAL/ });
    expect(within(painel).queryByRole('option', { name: /AGROPECUÁRIA/ })).toBeNull();
    await clicar(within(painel).getByRole('option', { name: /FRIGORÍFICO CENTRAL/ }));
    await radio('A prazo');
    fireEvent.change(screen.getByTestId('prazo-vencimento'), { target: { value: '2026-12-15' } });
    digitar('valor-bruto', '5000');
    await escolher('seletor-natureza-0', /VENDA DE GADO/);
    await salvar();
    await waitFor(() => expect(chamadas('POST', '/operacoes-financeiras')).toHaveLength(1));
    expect(chamadas('GET', /-opcoes\/parceiros$/).some((c) => c.query.direcao === 'RECEBER')).toBe(true);
    const naturezas = chamadas('GET', /-opcoes\/naturezas$/);
    expect(naturezas.length).toBeGreaterThan(0);
    expect(naturezas.every((c) => c.query.tipo === 'RECEITA' && c.query.empresa_id === 'emp-1')).toBe(true);
    expect(bodyUnico('POST', '/operacoes-financeiras')).toMatchObject({
      direcao: 'RECEBER',
      condicao: 'PRAZO',
      parceiro_id: 'pa2',
      valor_bruto: '5000.00',
      rateios: [{ natureza_id: 'nr2', valor: '5000.00' }],
      parcelas: [{ vencimento: '2026-12-15', valor: '5000.00' }],
    });
  });

  it('D-PROD-721: compra com o total digitado, desconto do item, desconto geral em percentual e frete: o total da tela é o do servidor', async () => {
    await montar();
    await novo();
    await escolher('seletor-parceiro', /AGROPECUÁRIA BOA VISTA/);
    await radio('Com produtos');
    await aba(/Itens/);
    await escolher('seletor-produto-0', /SAL MINERAL 80/);
    await escolher('seletor-local-0', /DEPÓSITO SEDE/);
    digitar('item-0-quantidade', '100');
    digitar('item-0-subtotal', '1100');
    expect(screen.getByTestId('item-0-valor-unitario')).toHaveValue('11');
    await clicar(screen.getByTestId('item-0-detalhe-abrir'));
    digitar('item-0-desconto', '100');
    await clicar(screen.getByTestId('lancamento-adicionar-despesa'));
    digitar('lancamento-despesa-0-valor', '60');
    await escolherOpcao(screen.getByRole('combobox', { name: 'Desconto geral em' }), 'Percentual');
    digitar('valor-desconto', '10');
    expect(screen.getByTestId('resumo-desconto-geral')).toHaveTextContent(/100,00/);
    expect(screen.getByTestId('total-lancamento')).toHaveTextContent(/R\$\s960,00/);
    expect(screen.getByTestId('item-0-custo-final')).toHaveTextContent(/9,60/);
    fireEvent.change(screen.getByTestId('data-operacional'), { target: { value: '2026-11-07' } });
    await clicar(screen.getByTestId('declaracao-efeito-fisico'));
    await escolher('seletor-natureza-0', /INSUMOS \/ NUTRIÇÃO/);
    await salvar();
    await waitFor(() => expect(chamadas('POST', '/operacoes-financeiras')).toHaveLength(1));
    const corpo = bodyUnico('POST', '/operacoes-financeiras');
    expect(corpo).toMatchObject({
      desconto_percentual: '10', despesas: [{ tipo: 'FRETE', valor: '60', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' }],
      itens: [{ quantidade: '100', valor_unitario: '11', desconto: { tipo: 'VALOR', valor: '100' } }], parcelas: [{ valor: '960.00' }],
    });
    expect(corpo).not.toHaveProperty('valor_desconto');
  });

  it('A PAGAR · com produtos (compra em SACO) · parcelado: kg convertido, declaração física e gerador com resto na ÚLTIMA', async () => {
    await montar();
    await novo();
    await escolher('seletor-parceiro', /AGROPECUÁRIA BOA VISTA/);
    await radio('Com produtos');
    await aba(/Itens/);
    const item = within(screen.getByTestId('item-0'));
    await escolher('seletor-produto-0', /SAL MINERAL 80/);
    await escolher('seletor-local-0', /DEPÓSITO SEDE/);
    await escolherOpcao(item.getByRole('combobox', { name: 'Unidade do item 1' }), 'Saco'); // D-PROD-593: opção sem tudo em maiúsculas
    digitar('item-0-quantidade', '4');
    digitar('item-0-valor-unitario', '250');
    expect(screen.getByTestId('item-0-subtotal')).toHaveValue('1.000,00'); // D-PROD-721: o total também se digita
    expect(screen.getByTestId('item-0-kg')).toHaveTextContent(/100 kg/);
    fireEvent.change(screen.getByTestId('data-operacional'), { target: { value: '2026-11-07' } });
    await clicar(screen.getByTestId('declaracao-efeito-fisico'));
    await escolher('seletor-natureza-0', /INSUMOS \/ NUTRIÇÃO/);
    await aba(/Tipo/);
    await radio('Parcelado');
    await aba(/Vencimentos/);
    const gerador = within(screen.getByTestId('gerador-parcelas'));
    fireEvent.change(gerador.getByLabelText(/Nº de parcelas/), { target: { value: '3' } });
    await clicar(gerador.getByRole('button', { name: 'Gerar parcelas' }));
    expect(screen.getByTestId('parcela-2-valor')).toHaveValue('333,34');
    expect(screen.getByTestId('parcela-0-valor')).toHaveValue('333,33');
    expect(screen.getByTestId('parcelas-diferenca')).toHaveAttribute('data-estado', 'fechado');
    await salvar();
    await waitFor(() => expect(chamadas('POST', '/operacoes-financeiras')).toHaveLength(1));
    expect(bodyUnico('POST', '/operacoes-financeiras')).toMatchObject({
      conteudo: 'COM_PRODUTOS',
      condicao: 'PARCELADO',
      data_operacional: '2026-11-07',
      efeito_fisico_confirmado: true,
      itens: [{ tipo_item: 'MERCADORIA', produto_id: 'pr1', local_estoque_id: 'lo1', unidade: 'SACO', quantidade: '4', valor_unitario: '250' }],
      parcelas: [
        { vencimento: '2026-12-08', valor: '333.33' },
        { vencimento: '2027-01-07', valor: '333.33' },
        { vencimento: '2027-02-06', valor: '333.34' },
      ],
    });
    expect(bodyUnico('POST', '/operacoes-financeiras')).not.toHaveProperty('valor_bruto');
  });

  it('A RECEBER · com produtos (venda): saldo da EMPRESA por local, serviço sem estoque, total com desconto', async () => {
    await montar();
    await novo();
    await radio('A receber');
    await escolher('seletor-parceiro', /FRIGORÍFICO CENTRAL/);
    await radio('Com produtos');
    await aba(/Itens/);
    await escolher('seletor-produto-0', /MILHO MOÍDO/);
    const saldos = await screen.findByTestId('saldos-item-0');
    await waitFor(() => expect(saldos).toHaveTextContent(/GALPÃO RETIRO: 1\.200 kg/));
    await clicar(within(saldos).getByRole('button', { name: /GALPÃO RETIRO/ }));
    digitar('item-0-quantidade', '1.300');
    digitar('item-0-valor-unitario', '1,5');
    expect(screen.getByTestId('item-0-kg')).toHaveTextContent(/acima do saldo deste local/);
    digitar('item-0-quantidade', '100');
    await clicar(screen.getByRole('button', { name: /Serviço/ }));
    const servico = within(screen.getByTestId('item-1'));
    fireEvent.change(servico.getByLabelText(/Descrição do serviço/), { target: { value: 'Frete' } });
    digitar('item-1-quantidade', '1');
    digitar('item-1-valor-unitario', '30');
    digitar('valor-desconto', '10');
    expect(screen.getByTestId('total-lancamento')).toHaveTextContent(/R\$\s170,00/);
    fireEvent.change(screen.getByTestId('data-operacional'), { target: { value: '2026-11-08' } });
    await clicar(screen.getByTestId('declaracao-efeito-fisico'));
    await escolher('seletor-natureza-0', /VENDA DE INSUMOS/);
    await salvar();
    await waitFor(() => expect(chamadas('POST', '/operacoes-financeiras')).toHaveLength(1));
    const saldosLidos = chamadas('GET', /-opcoes\/saldos$/);
    expect(saldosLidos.length).toBeGreaterThan(0);
    expect(saldosLidos.every((c) => c.query.empresa_id === 'emp-1' && c.query.produto_id === 'pr2')).toBe(true);
    expect(bodyUnico('POST', '/operacoes-financeiras')).toMatchObject({
      direcao: 'RECEBER',
      valor_desconto: '10.00',
      itens: [
        { tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo2', unidade: 'KG', quantidade: '100', valor_unitario: '1.5' },
        { tipo_item: 'SERVICO', unidade: 'UN', descricao: 'Frete', quantidade: '1', valor_unitario: '30' },
      ],
      rateios: [{ natureza_id: 'nr1', valor: '170.00' }],
      parcelas: [{ vencimento: '2026-11-08', valor: '170.00' }],
    });
  });

  it('trocar para "sem produtos" com itens pede confirmação e nunca perde itens em silêncio', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await montar();
    await novo();
    await radio('Com produtos');
    expect(screen.getByTestId('item-0')).toBeTruthy();
    await radio('Sem produtos');
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('item-0')).toBeTruthy();
    confirmar.mockReturnValue(true);
    await radio('Sem produtos');
    await waitFor(() => expect(screen.queryByTestId('item-0')).toBeNull());
  });
});

describe('LANC-2b — seletor paginado e rascunho com resposta perdida', () => {
  it('seletor paginado: busca no servidor com espera, "Carregar mais" segue o cursor, falha parcial + "Tentar novamente" no MESMO cursor', async () => {
    estado.parceirosExtras = Array.from({ length: 120 }, (_, i) => ({ id: `px${i}`, numero: 1000 + i, nome: `FORNECEDOR ${String(i).padStart(3, '0')}`, papeis: ['fornecedor'] }));
    await montar();
    await novo();
    await clicar(screen.getByTestId('seletor-parceiro'));
    const painel = await screen.findByTestId('seletor-parceiro-painel');
    await within(painel).findByRole('option', { name: /AGROPECUÁRIA BOA VISTA/ });
    expect(within(painel).getAllByRole('option')).toHaveLength(50);
    estado.falhas['opcoes:parceiros'] = { umaVez: true, soComCursor: true, resposta: { status: 500, body: { code: 'INTERNAL_ERROR', message: 'x', request_id: 'r' } } };
    await clicar(within(painel).getByRole('button', { name: 'Carregar mais' }));
    expect(await within(painel).findByRole('alert')).toHaveTextContent(/Lista incompleta/);
    expect(within(painel).getAllByRole('option')).toHaveLength(50);
    await clicar(within(painel).getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(within(painel).getAllByRole('option')).toHaveLength(100));
    const cursores = chamadas('GET', /-opcoes\/parceiros$/).map((c) => c.query.cursor ?? null);
    expect(cursores.filter((c) => c === '50')).toHaveLength(2);
    fireEvent.change(within(painel).getByRole('searchbox'), { target: { value: 'fornecedor 119' } });
    await waitFor(() => expect(chamadas('GET', /-opcoes\/parceiros$/).some((c) => c.query.q === 'fornecedor 119')).toBe(true), { timeout: 2000 });
    await clicar(await within(painel).findByRole('option', { name: /FORNECEDOR 119/ }));
    expect(screen.getByTestId('seletor-parceiro')).toHaveTextContent('FORNECEDOR 119');
  });

  it('POST do rascunho sem resposta: aviso de resultado incerto e o reenvio usa o MESMO operation_id (um rascunho só)', async () => {
    estado.falhas.criar = { gravarAntes: true, umaVez: true };
    await montar();
    await novo();
    await escolher('seletor-parceiro', /AGROPECUÁRIA BOA VISTA/);
    digitar('valor-bruto', '75');
    await escolher('seletor-natureza-0', /ENERGIA/);
    await salvar();
    expect(await screen.findByText(/pode ter sido gravado/)).toBeTruthy();
    await salvar();
    await waitFor(() => expect(chamadas('POST', '/operacoes-financeiras')).toHaveLength(2));
    const [a, b] = chamadas('POST', '/operacoes-financeiras');
    expect(b.body.operation_id).toBe(a.body.operation_id);
    expect(estado.documentos).toHaveLength(1);
    expect(await screen.findByTestId('botao-confirmar-lancamento')).toBeTruthy();
  });

  it('POST repetido depois do descarte do rascunho: 409 IDEMPOTENCY_EFEITO_EXCLUIDO é definitivo — a pendência sai e o envio seguinte usa chave NOVA', async () => {
    const { enviarComPendencia, lerPendenciaLancamento } = await import('@/services/operacaoFinanceiraService');
    const dados = new Map();
    const storage = /** @type {any} */ ({ getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => dados.set(k, String(v)), removeItem: (k) => dados.delete(k) });
    const base = { escopo: 't', acao: 'criar', empresaId: 'e1', alvo: 'novo', conteudo: { valor: '75.00' }, storage };
    const chaves = [];
    const falhar = (erro) => async (k) => {
      chaves.push(k);
      throw erro;
    };
    await expect(enviarComPendencia({ ...base, enviar: falhar(new Error('sem resposta')) })).rejects.toThrow('sem resposta');
    expect(lerPendenciaLancamento('t', 'criar', 'e1', 'novo', storage)?.operation_id).toBe(chaves[0]);
    const excluido = Object.assign(new Error('excluído'), { cause: { code: 'IDEMPOTENCY_EFEITO_EXCLUIDO' } });
    // O POST repetido é a retentativa EXPLÍCITA daquele envio ("salvar de novo" no mesmo formulário).
    await expect(enviarComPendencia({ ...base, retentativa: true, enviar: falhar(excluido) })).rejects.toBe(excluido);
    expect(chaves[1]).toBe(chaves[0]);
    expect(lerPendenciaLancamento('t', 'criar', 'e1', 'novo', storage)).toBeNull();
    const r = await enviarComPendencia({ ...base, enviar: async (k) => { chaves.push(k); return { id: 'doc-novo' }; } });
    expect(r).toEqual({ id: 'doc-novo' });
    expect(chaves[2]).not.toBe(chaves[0]);
  });
});

describe('LANC-3 — rateio ao centavo e percentual', () => {
  it('VALOR: diferença de R$ 0,01 aparece em tempo real e bloqueia; PERCENTUAL mostra o que falta para 100%', async () => {
    await montar();
    await novo();
    await escolher('seletor-parceiro', /AGROPECUÁRIA BOA VISTA/);
    digitar('valor-bruto', '1.000,00');
    await escolher('seletor-natureza-0', /NUTRIÇÃO/);
    await aba(/Rateio/);
    await clicar(screen.getByRole('button', { name: /Linha de rateio/ }));
    await escolher('seletor-natureza-1', /SANIDADE/);
    digitar('rateio-0-valor', '600,00');
    digitar('rateio-1-valor', '399,99');
    expect(screen.getByTestId('rateio-diferenca')).toHaveTextContent(/Falta R\$\s0,01/);
    expect(screen.getByTestId('rateio-diferenca')).toHaveAttribute('data-estado', 'falta');
    await salvar();
    expect(chamadas('POST', '/operacoes-financeiras')).toHaveLength(0);
    digitar('rateio-1-valor', '400,01');
    expect(screen.getByTestId('rateio-diferenca')).toHaveTextContent(/Sobra R\$\s0,01/);
    digitar('rateio-1-valor', '400,00');
    expect(screen.getByTestId('rateio-diferenca')).toHaveAttribute('data-estado', 'fechado');
    await radio('Por percentual');
    digitar('rateio-0-percentual', '60');
    digitar('rateio-1-percentual', '30');
    expect(screen.getByTestId('rateio-diferenca')).toHaveTextContent(/Falta 10% para 100%/);
    digitar('rateio-1-percentual', '40');
    expect(screen.getByTestId('rateio-1-valor-calculado')).toHaveTextContent(/R\$\s400,00/);
    await salvar();
    await waitFor(() => expect(chamadas('POST', '/operacoes-financeiras')).toHaveLength(1));
    expect(bodyUnico('POST', '/operacoes-financeiras')).toMatchObject({
      rateio_modo: 'PERCENTUAL',
      rateios: [
        { natureza_id: 'nd1', percentual: '60' },
        { natureza_id: 'nd2', percentual: '40' },
      ],
    });
    expect(bodyUnico('POST', '/operacoes-financeiras').rateios[0]).not.toHaveProperty('valor');
  });
});

describe('LANC-4 — prévia, confirmação, duplo clique e retentativa', () => {
  it('rascunho salvo sem alteração: Confirmar NÃO regrava (sem PUT), mostra a prévia e confirma com operation_id + versao', async () => {
    const doc = semearDocumento(estado, corpoBase());
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    expect(dialogo).toHaveAttribute('data-permissao-explicita');
    expect(within(dialogo).getByTestId('previa-resumo')).toHaveTextContent(
      /Isto criará 1 parcela, movimentará 0 itens no estoque e registrará R\$\s1\.000,00 em títulos a pagar/,
    );
    expect(chamadas('PUT', /^\/operacoes-financeiras\//)).toHaveLength(0);
    await clicar(within(dialogo).getByTestId('botao-confirmar-definitivo'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-confirmacao')).toBeNull());
    const corpo = bodyUnico('POST', /\/confirmar$/);
    expect(corpo).toEqual({ empresa_id: 'emp-1', operation_id: expect.stringMatching(/^lanc-/), versao: 1 });
    expect(await screen.findByTestId('status-lancamento')).toHaveTextContent('Confirmado');
    expect(screen.getByTestId('titulo-1-status')).toHaveTextContent('Aberto');
  });

  it('com bloqueios na prévia o botão fica desabilitado e a mensagem aparece', async () => {
    const doc = semearDocumento(estado, corpoBase());
    // Formato REAL do backend (prova ponta a ponta): field/reason no topo e em details.
    const det = { field: 'quantidade', colecao: 'itens', indice: 0, item_ordem: 1, produto_id: 'pr2', local_estoque_id: 'lo2' };
    estado.bloqueiosPrevia = [
      { code: 'ESTOQUE_SALDO_INSUFICIENTE', field: 'quantidade', reason: 'saldo_lote_insuficiente', details: { ...det, reason: 'saldo_lote_insuficiente', disponivel: '20.0000', solicitado: '50.0000' } },
      { code: 'ESTOQUE_SALDO_INSUFICIENTE', field: 'quantidade', reason: 'estoque_atual_insuficiente', details: { ...det, reason: 'estoque_atual_insuficiente', estoque_atual: '20.0000', solicitado: '50.0000' } },
    ];
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    const bloqueios = within(dialogo).getByTestId('previa-bloqueios');
    expect(bloqueios).toHaveTextContent(/disponível 20 kg, pedido 50 kg/);
    expect(bloqueios).toHaveTextContent(/atual 20 kg, pedido 50 kg/);
    // O rascunho ESTÁ salvo: a prévia não pode dizer que "nada foi gravado".
    expect(bloqueios).not.toHaveTextContent(/Nada foi gravado/);
    expect(within(dialogo).getByTestId('botao-confirmar-definitivo')).toBeDisabled();
  });

  it('prévia bloqueada SEM plano (o servidor devolve `plano: null` quando o planejamento recusa): o resumo não promete parcelas, estoque nem títulos', async () => {
    const doc = semearDocumento(estado, corpoBase());
    estado.planoNuloNaPrevia = true;
    estado.bloqueiosPrevia = [
      {
        code: 'OPERACAO_VALORES_INVALIDOS', field: 'valor_unitario', reason: 'custo_kg_nao_representavel',
        details: { field: 'valor_unitario', reason: 'custo_kg_nao_representavel', colecao: 'itens', indice: 0, item_ordem: 1, valor_liquido: '1.00', quantidade_estoque: '7000000.0000', custo_kg: '0.00000014', residuo_custo: '0.02000000' },
      },
    ];
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    const resumo = within(dialogo).getByTestId('previa-resumo');
    expect(resumo).not.toHaveTextContent(/Isto criará/);
    expect(resumo).not.toHaveTextContent(/em títulos/);
    expect(resumo).toHaveTextContent(/não pode ser confirmado.*pendência/i);
    expect(within(dialogo).getByTestId('previa-bloqueios')).toHaveTextContent(/custo por kg não cabe nas 8 casas do estoque/i);
    expect(within(dialogo).getByTestId('botao-confirmar-definitivo')).toBeDisabled();
  });

  it('aviso INFORMATIVO do plano (formato real `{codigo, mensagem}`): compra com mercadoria e desconto explica o rateio e não vira bloqueio', async () => {
    const doc = semearDocumento(
      estado,
      corpoBase({
        conteudo: 'COM_PRODUTOS',
        valor_bruto: undefined,
        valor_desconto: '10.00',
        data_operacional: '2026-11-08',
        efeito_fisico_confirmado: true,
        itens: [{ tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo1', unidade: 'KG', quantidade: '100', valor_unitario: '2' }],
        rateios: [{ natureza_id: 'nd1', valor: '190.00' }],
        parcelas: [{ vencimento: '2026-11-08', valor: '190.00' }],
      }),
    );
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    await waitFor(() => expect(chamadas('POST', `/operacoes-financeiras/${doc.id}/previa`)).toHaveLength(1));
    expect(within(dialogo).queryByTestId('previa-bloqueios')).toBeNull();
    expect(dialogo).not.toHaveTextContent(/impede a confirmação/);
    // O aviso antigo ("não entram no custo") deixou de existir: agora o desconto É rateado.
    expect(dialogo).not.toHaveTextContent(/não entram no custo do estoque/);
    expect(within(dialogo).getByTestId('previa-avisos')).toHaveTextContent(/rateados entre os itens proporcionalmente ao subtotal/);
    expect(within(dialogo).getByTestId('previa-avisos')).toHaveTextContent(/o custo do lote é o valor líquido da mercadoria/);
    // Texto próprio da tela: a `mensagem` do servidor não é exibida crua.
    expect(dialogo).not.toHaveTextContent(/desconto e acréscimo do cabeçalho foram rateados/);
    expect(within(dialogo).getByTestId('botao-confirmar-definitivo')).toBeEnabled();
  });

  it('duplo clique em Confirmar = 1 envio', async () => {
    const doc = semearDocumento(estado, corpoBase());
    let soltar;
    estado.segurarConfirmar = new Promise((r) => { soltar = r; });
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const botao = within(await screen.findByTestId('dialogo-confirmacao')).getByTestId('botao-confirmar-definitivo');
    await act(async () => {
      fireEvent.click(botao);
      fireEvent.click(botao);
      fireEvent.click(botao);
    });
    await waitFor(() => expect(chamadas('POST', /\/confirmar$/)).toHaveLength(1));
    expect(botao).toBeDisabled();
    await act(async () => soltar());
    await waitFor(() => expect(screen.queryByTestId('dialogo-confirmacao')).toBeNull());
    expect(chamadas('POST', /\/confirmar$/)).toHaveLength(1);
  });

  it('sem resposta depois de gravar: "resultado incerto" (nunca sucesso) e a retentativa reaproveita o MESMO operation_id (replay)', async () => {
    const doc = semearDocumento(estado, corpoBase());
    estado.falhas.confirmar = { gravarAntes: true, umaVez: true };
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    await clicar(within(dialogo).getByTestId('botao-confirmar-definitivo'));
    expect(await within(dialogo).findByTestId('resultado-incerto')).toHaveTextContent(/Resultado incerto/);
    expect(screen.queryByText('Lançamento confirmado')).toBeNull();
    await clicar(within(dialogo).getByRole('button', { name: 'Repetir o mesmo envio' }));
    await waitFor(() => expect(screen.queryByTestId('dialogo-confirmacao')).toBeNull());
    const envios = chamadas('POST', /\/confirmar$/);
    expect(envios).toHaveLength(2);
    expect(envios[1].body.operation_id).toBe(envios[0].body.operation_id);
    expect(estado.documentos[0].historico.filter((h) => h.acao === 'operacao_financeira.confirmar')).toHaveLength(1);
    expect(await screen.findByText(/envio repetido: nada foi duplicado/)).toBeTruthy();
  });

  it('"Consultar lançamento" no resultado incerto relê o documento e mostra o estado real', async () => {
    const doc = semearDocumento(estado, corpoBase());
    estado.falhas.confirmar = { gravarAntes: true, umaVez: true };
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    await clicar(within(dialogo).getByTestId('botao-confirmar-definitivo'));
    await clicar(await within(dialogo).findByTestId('botao-consultar-resultado'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-confirmacao')).toBeNull());
    expect(await screen.findByTestId('status-lancamento')).toHaveTextContent('Confirmado');
  });

  it('rascunho novo e Confirmar direto: POST do rascunho, prévia e confirmação (sem PUT)', async () => {
    await montar();
    await novo();
    await escolher('seletor-parceiro', /AGROPECUÁRIA BOA VISTA/);
    digitar('valor-bruto', '80');
    await escolher('seletor-natureza-0', /ENERGIA/);
    await clicar(screen.getByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    expect(chamadas('POST', '/operacoes-financeiras')).toHaveLength(1);
    expect(chamadas('POST', /\/previa$/)).toHaveLength(1);
    expect(chamadas('PUT', /^\/operacoes-financeiras\//)).toHaveLength(0);
    await clicar(within(dialogo).getByTestId('botao-confirmar-definitivo'));
    expect(await screen.findByTestId('status-lancamento')).toHaveTextContent('Confirmado');
  });

  it('rascunho editado e Confirmar: PUT com versao ANTES da prévia (só porque mudou)', async () => {
    const doc = semearDocumento(estado, corpoBase());
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByRole('button', { name: 'Editar' }));
    digitar('valor-bruto', '1.100,00');
    await clicar(screen.getByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    expect(bodyUnico('PUT', `/operacoes-financeiras/${doc.id}`)).toMatchObject({ versao: 1, valor_bruto: '1100.00', parcelas: [{ valor: '1100.00' }] });
    const ordem = backend.chamadas.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path.split('/').pop()}`);
    expect(ordem).toEqual([`PUT ${doc.id}`, 'POST previa']);
    await clicar(within(dialogo).getByTestId('botao-confirmar-definitivo'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-confirmacao')).toBeNull());
    expect(bodyUnico('POST', /\/confirmar$/).versao).toBe(2);
  });
});

describe('LANC-5 — baixas, estorno e cancelamento', () => {
  const confirmado = () => semearDocumento(estado, corpoBase(), { confirmar: true });

  it('registrar pagamento parcial: valor ≤ saldo, data de hoje no fuso, forma do perfil; aviso sem conciliação', async () => {
    const doc = confirmado();
    await montar();
    await abrir(doc.id);
    expect(screen.getByTestId('aviso-sem-conciliacao')).toBeTruthy();
    await clicar(screen.getByTestId('botao-liquidar-1'));
    const dialogo = await screen.findByTestId('dialogo-liquidacao');
    expect(dialogo).toHaveAttribute('data-permissao-explicita');
    expect(within(dialogo).getByTestId('aviso-liquidacao-gerencial')).toHaveTextContent(/não há conciliação bancária/);
    expect(within(dialogo).getByTestId('liquidacao-valor')).toHaveValue('1.000,00');
    expect(within(dialogo).getByTestId('liquidacao-data')).toHaveValue('08/11/2026');
    fireEvent.change(within(dialogo).getByTestId('liquidacao-valor'), { target: { value: '1.000,01' } });
    expect(within(dialogo).getByText(/Maior que o saldo/)).toBeTruthy();
    expect(within(dialogo).getByTestId('botao-registrar-liquidacao')).toBeDisabled();
    fireEvent.change(within(dialogo).getByTestId('liquidacao-valor'), { target: { value: '400' } });
    await radio('Pix', within(dialogo));
    await clicar(within(dialogo).getByTestId('botao-registrar-liquidacao'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-liquidacao')).toBeNull());
    expect(bodyUnico('POST', /\/titulos-financeiros\/.+\/liquidacoes$/)).toEqual({
      empresa_id: 'emp-1',
      operation_id: expect.stringMatching(/^lanc-/),
      valor: '400.00',
      data: '2026-11-08',
      metodo: 'PIX',
    });
    expect(await screen.findByTestId('titulo-1-status')).toHaveTextContent('Parcial');
    expect(screen.getByTestId('titulo-1-saldo')).toHaveTextContent(/R\$\s600,00/);
  });

  it('liquidação sem resposta: a retentativa reaproveita o operation_id e não registra duas vezes', async () => {
    const doc = confirmado();
    estado.falhas.liquidar = { gravarAntes: true, umaVez: true };
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByTestId('botao-liquidar-1'));
    const dialogo = await screen.findByTestId('dialogo-liquidacao');
    await clicar(within(dialogo).getByTestId('botao-registrar-liquidacao'));
    expect(await within(dialogo).findByTestId('resultado-incerto')).toBeTruthy();
    await clicar(within(dialogo).getByRole('button', { name: 'Repetir o mesmo envio' }));
    await waitFor(() => expect(screen.queryByTestId('dialogo-liquidacao')).toBeNull());
    const envios = chamadas('POST', /\/liquidacoes$/);
    expect(envios).toHaveLength(2);
    expect(envios[1].body.operation_id).toBe(envios[0].body.operation_id);
    expect(estado.documentos[0].titulos[0].liquidacoes).toHaveLength(1);
    expect(await screen.findByTestId('titulo-1-status')).toHaveTextContent('Quitado');
  });

  it('estornar baixa exige motivo; a baixa fica marcada como estornada e o saldo volta', async () => {
    const doc = confirmado();
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByTestId('botao-liquidar-1'));
    await clicar(within(await screen.findByTestId('dialogo-liquidacao')).getByTestId('botao-registrar-liquidacao'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-liquidacao')).toBeNull());
    const liq = estado.documentos[0].titulos[0].liquidacoes[0];
    await clicar(await screen.findByTestId(`botao-estornar-${liq.id}`));
    const dialogo = await screen.findByTestId('dialogo-estorno');
    expect(within(dialogo).getByTestId('dialogo-estorno-enviar')).toBeDisabled();
    fireEvent.change(within(dialogo).getByTestId('dialogo-estorno-motivo'), { target: { value: 'Pagamento lançado em duplicidade' } });
    await clicar(within(dialogo).getByTestId('dialogo-estorno-enviar'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-estorno')).toBeNull());
    expect(bodyUnico('POST', /\/estorno$/)).toEqual({ empresa_id: 'emp-1', operation_id: expect.stringMatching(/^lanc-/), motivo: 'Pagamento lançado em duplicidade' });
    expect(await screen.findByTestId(`liquidacao-${liq.id}-estornada`)).toBeTruthy();
    expect(screen.getByTestId('titulo-1-status')).toHaveTextContent('Aberto');
  });

  it('linha ESTORNO do servidor (contrato real): aparece como estorno, sem "Estornar baixa" e sem contar como baixa ativa', async () => {
    // Achado da prova ponta a ponta com o backend REAL: o detalhe traz o
    // estorno como linha própria (`tipo: 'ESTORNO'`, `estornada: false`). A
    // tela a mostrava como uma baixa nova, com botão "Estornar baixa" (que
    // levaria a 404) e o cancelamento acusando "baixas registradas".
    const doc = confirmado();
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByTestId('botao-liquidar-1'));
    await clicar(within(await screen.findByTestId('dialogo-liquidacao')).getByTestId('botao-registrar-liquidacao'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-liquidacao')).toBeNull());
    const liq = estado.documentos[0].titulos[0].liquidacoes[0];
    await clicar(await screen.findByTestId(`botao-estornar-${liq.id}`));
    const dialogo = await screen.findByTestId('dialogo-estorno');
    fireEvent.change(within(dialogo).getByTestId('dialogo-estorno-motivo'), { target: { value: 'Baixa no título errado' } });
    await clicar(within(dialogo).getByTestId('dialogo-estorno-enviar'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-estorno')).toBeNull());
    const linhaEstorno = estado.documentos[0].titulos[0].liquidacoes.find((l) => l.tipo === 'ESTORNO');
    expect(linhaEstorno).toBeTruthy();
    const linha = await screen.findByTestId(`liquidacao-${linhaEstorno.id}`);
    expect(linha).toHaveTextContent(/Estorno/);
    expect(linha).toHaveTextContent('Baixa no título errado');
    expect(screen.queryByTestId(`botao-estornar-${linhaEstorno.id}`)).toBeNull();
    expect(screen.getByTestId('botao-cancelar-lancamento')).not.toHaveAttribute('title');
    expect(screen.getByTestId('titulo-1-status')).toHaveTextContent('Aberto');
  });

  it('cancelar com baixa ativa: OPERACAO_COM_LIQUIDACOES aparece no diálogo (nada muda)', async () => {
    const doc = confirmado();
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByTestId('botao-liquidar-1'));
    fireEvent.change(within(await screen.findByTestId('dialogo-liquidacao')).getByTestId('liquidacao-valor'), { target: { value: '10' } });
    await clicar(within(screen.getByTestId('dialogo-liquidacao')).getByTestId('botao-registrar-liquidacao'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-liquidacao')).toBeNull());
    await clicar(screen.getByTestId('botao-cancelar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-cancelamento');
    fireEvent.change(within(dialogo).getByTestId('dialogo-cancelamento-motivo'), { target: { value: 'Erro de digitação' } });
    await clicar(within(dialogo).getByTestId('dialogo-cancelamento-enviar'));
    expect(await within(dialogo).findByTestId('erro-envio')).toHaveTextContent(/Estorne as baixas antes de cancelar/);
    expect(estado.documentos[0].status).toBe('CONFIRMADO');
  });

  it('cancelar com mercadoria já consumida: ESTOQUE_JA_CONSUMIDO com a linha e as quantidades', async () => {
    const doc = confirmado();
    estado.falhas.cancelar = {
      resposta: { status: 409, body: { code: 'ESTOQUE_JA_CONSUMIDO', message: 'x', request_id: 'r', details: { item_ordem: 1, lote_id: 'l1', entrada: '50.0000', disponivel: '20.0000' } } },
    };
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByTestId('botao-cancelar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-cancelamento');
    fireEvent.change(within(dialogo).getByTestId('dialogo-cancelamento-motivo'), { target: { value: 'Devolução' } });
    await clicar(within(dialogo).getByTestId('dialogo-cancelamento-enviar'));
    expect(await within(dialogo).findByTestId('erro-envio')).toHaveTextContent(/linha 1 dos itens.*já foi usada no estoque \(entrada 50 kg, disponível 20 kg\)/);
  });

  it('cancelar sem baixas: títulos cancelados e motivo registrado', async () => {
    const doc = confirmado();
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByTestId('botao-cancelar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-cancelamento');
    fireEvent.change(within(dialogo).getByTestId('dialogo-cancelamento-motivo'), { target: { value: 'Compra desfeita' } });
    await clicar(within(dialogo).getByTestId('dialogo-cancelamento-enviar'));
    await waitFor(() => expect(screen.queryByTestId('dialogo-cancelamento')).toBeNull());
    expect(bodyUnico('POST', /\/cancelar$/)).toEqual({ empresa_id: 'emp-1', operation_id: expect.stringMatching(/^lanc-/), motivo: 'Compra desfeita' });
    expect(await screen.findByTestId('status-lancamento')).toHaveTextContent('Cancelado');
    expect(screen.getByTestId('aviso-cancelado')).toHaveTextContent(/Compra desfeita/);
    expect(screen.getByTestId('titulo-1-status')).toHaveTextContent('Cancelado');
  });

  it('descartar rascunho: DELETE com empresa e versao; o registro fecha', async () => {
    const doc = semearDocumento(estado, corpoBase());
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByTestId('botao-descartar-rascunho'));
    const dialogo = await screen.findByTestId('dialogo-descarte');
    await clicar(within(dialogo).getByTestId('dialogo-descarte-enviar'));
    await waitFor(() => expect(screen.queryByTestId('b1-form')).toBeNull());
    const del = chamadas('DELETE', `/operacoes-financeiras/${doc.id}`);
    expect(del).toHaveLength(1);
    expect(del[0].query).toEqual({ empresa_id: 'emp-1', versao: '1' });
    // Prova real: o detalhe do rascunho apagado era relido (GET → 404) logo
    // depois do DELETE. Nada pode pedir de novo um documento que não existe.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const posDelete = backend.chamadas.slice(backend.chamadas.indexOf(del[0]) + 1);
    expect(posDelete.filter((c) => c.method === 'GET' && c.path === `/operacoes-financeiras/${doc.id}`)).toHaveLength(0);
  });
});

describe('LANC-1b — ordenação da lista pelo valor canônico (não pelo texto formatado)', () => {
  it('Total, Em aberto, Emissão e Próx. vencimento ordenam por dinheiro e por dia', async () => {
    const doc = (valor, dia) =>
      corpoBase({ valor_bruto: valor, data_emissao: dia, rateios: [{ natureza_id: 'nd1', valor }], parcelas: [{ vencimento: dia, valor }] });
    semearDocumento(estado, doc('200.00', '2026-11-20'), { confirmar: true });
    semearDocumento(estado, doc('1000.00', '2027-01-15'), { confirmar: true });
    semearDocumento(estado, doc('50.00', '2026-12-01'), { confirmar: true });
    // D-PROD-568: Emissão ficou opcional (iPad); aqui a pessoa a ligou.
    window.localStorage.setItem(
      'colunas_lancamentos_financeiros_v3_visiveis',
      JSON.stringify(['numero', 'status', 'parceiro', 'data_emissao', 'valor_total', 'saldo_aberto', 'proximo_vencimento']),
    );
    await montar();
    await screen.findAllByText('1.000,00');
    const th = (nome) => screen.getAllByRole('columnheader').find((c) => c.textContent.trim().startsWith(nome));
    const cabecalho = (nome) => th(nome).querySelector('button') || th(nome);
    // Valor de cada linha NA COLUNA (célula na posição do cabeçalho); sem o símbolo da moeda (D-PROD-727).
    const coluna = (nome) => {
      const indice = [...th(nome).parentElement.children].indexOf(th(nome));
      // Na coluna do vencimento conta o dia; o prazo ("em 3 dias") vem depois dele.
      return [...document.querySelectorAll('tbody tr')].map((tr) => (tr.children[indice]?.querySelector('.lf-vencimento__dia') ?? tr.children[indice])?.textContent.replace(/\s/g, ' ').trim());
    };

    await clicar(cabecalho('Total'));
    expect(coluna('Total')).toEqual(['50,00', '200,00', '1.000,00']);
    await clicar(cabecalho('Total'));
    expect(coluna('Total')).toEqual(['1.000,00', '200,00', '50,00']);
    await clicar(cabecalho('Em aberto'));
    expect(coluna('Em aberto')).toEqual(['50,00', '200,00', '1.000,00']);
    await clicar(cabecalho('Emissão'));
    expect(coluna('Emissão')).toEqual(['20/11/2026', '01/12/2026', '15/01/2027']);
    await clicar(cabecalho('Emissão'));
    expect(coluna('Emissão')).toEqual(['15/01/2027', '01/12/2026', '20/11/2026']);
    await clicar(cabecalho('Próx. vencimento'));
    expect(coluna('Próx. vencimento')).toEqual(['20/11/2026', '01/12/2026', '15/01/2027']);
  });
});

describe('LANC-6 — botões seguem a ação exata da permissão', () => {
  it('só visualizar: lê o rascunho e a consulta, sem Novo/Editar/Confirmar/Descartar/baixas', async () => {
    sessao.permissao = permissaoCom({});
    const rascunho = semearDocumento(estado, corpoBase());
    await montar();
    await abrir(rascunho.id);
    expect(screen.queryByRole('button', { name: 'Novo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByTestId('botao-confirmar-lancamento')).toBeNull();
    expect(screen.queryByTestId('botao-descartar-rascunho')).toBeNull();
  });

  it('visualizar + liquidar: só "Registrar pagamento" no confirmado (sem cancelar/estornar)', async () => {
    sessao.permissao = permissaoCom({ liquidar: true });
    const doc = semearDocumento(estado, corpoBase(), { confirmar: true });
    await montar();
    await abrir(doc.id);
    expect(await screen.findByTestId('botao-liquidar-1')).toBeTruthy();
    expect(screen.queryByTestId('botao-cancelar-lancamento')).toBeNull();
  });

  it('visualizar + cancelar + estornar: cancelar aparece, registrar baixa não', async () => {
    sessao.permissao = permissaoCom({ cancelar: true, estornar_liquidacao: true });
    const doc = semearDocumento(estado, corpoBase(), { confirmar: true });
    await montar();
    await abrir(doc.id);
    expect(await screen.findByTestId('botao-cancelar-lancamento')).toBeTruthy();
    expect(screen.queryByTestId('botao-liquidar-1')).toBeNull();
  });

  // D-PROD-158 (P3-03) mudou o contrato: o confirmado TEM "Editar" (correção),
  // mas nunca abre direto em edição — a elegibilidade do servidor vem antes.
  it('confirmado nunca abre DIRETO em edição: abre em consulta e o Editar pergunta a elegibilidade antes do formulário', async () => {
    const doc = semearDocumento(estado, corpoBase(), { confirmar: true });
    await montar();
    await abrir(doc.id);
    expect(await screen.findByTestId('consulta-lancamento')).toBeTruthy();
    expect(screen.queryByTestId('b1-form')).toBeNull();
    expect(chamadas('GET', /\/elegibilidade$/)).toHaveLength(0);
    await clicar(screen.getByRole('button', { name: 'Editar' }));
    expect(await screen.findByTestId('faixa-correcao')).toBeTruthy();
    expect(chamadas('GET', `/operacoes-financeiras/${doc.id}/elegibilidade`)).toHaveLength(1);
    expect(backend.chamadas.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('erros novos têm mensagem própria (sem texto do servidor) e NOT_FOUND fecha o registro', async () => {
    const { mensagemErroGestao, ehNaoEncontradoGestao } = await import('@/lib/gestaoErros');
    const e = (code, extra = {}) => ({ cause: { code, ...extra } });
    expect(mensagemErroGestao(e('OPERACAO_RATEIO_INVALIDO', { reason: 'soma_diferente', details: { esperado: '100.00', informado: '99.99', diferenca: '0.01' } }), 'x', { locale: 'pt-BR', moeda: 'BRL', casas: 2 })).toMatch(
      /esperado R\$\s100,00, informado R\$\s99,99 \(diferença R\$\s0,01\)/,
    );
    expect(mensagemErroGestao(e('FINANCEIRO_DATA_FUTURA', { details: { data: '2026-11-09', hoje: '2026-11-08', fuso: 'America/Sao_Paulo' } }), 'x')).toMatch(/09\/11\/2026 é futura.*08\/11\/2026/);
    expect(mensagemErroGestao(e('IDEMPOTENCY_CONFLICT'), 'x')).not.toMatch(/áreas/);
    // D-PROD-261 (R-DEDUPE) e D-PROD-724: documento de entrada manual numa compra com produtos aponta a ligação.
    expect(mensagemErroGestao(e('OPERACAO_DOCUMENTO_DUPLICADO', { reason: 'documento_de_entrada_manual', details: { entrada_numero: '12' } }), 'x')).toMatch(/entrada manual de estoque nº 12.*Já entrou/);
    expect(mensagemErroGestao(e('OPERACAO_DOCUMENTO_DUPLICADO', { reason: 'documento_duplicado' }), 'x')).toMatch(/mesmo|parceiro/);
    expect(mensagemErroGestao(e('IDEMPOTENCY_EFEITO_EXCLUIDO'), 'x')).toMatch(/já foi descartado.*Salve de novo/);
    expect(mensagemErroGestao(e('CONCURRENCY_CONFLICT'), 'x', { comandoIdempotente: true })).toMatch(/não será duplicado/);
    // Fora de comando idempotente (cadastros da P1/P2) não promete reenvio sem duplicar.
    expect(mensagemErroGestao(e('CONCURRENCY_CONFLICT'), 'x')).toMatch(/Recarregue e tente novamente/);
    expect(mensagemErroGestao(e('OPERACAO_REFERENCIA_INVALIDA', { field: 'parceiro_id', reason: 'parceiro_sem_papel' }), 'x')).toMatch(/papel exigido/);
    expect(mensagemErroGestao(e('LIQUIDACAO_EXCEDE_SALDO', { details: { saldo: '10.00', valor: '11.00' } }), 'x', { locale: 'pt-BR', moeda: 'BRL', casas: 2 })).toMatch(/R\$\s11,00.*R\$\s10,00/);
    expect(mensagemErroGestao(e('PERFIL_FINANCEIRO_MOEDA_EM_USO', { reason: 'estoque_legado_brl' }), 'x')).toMatch(/BRL/);
    expect(mensagemErroGestao(e('REQUEST_VALIDATION_FAILED', { field: 'valor', reason: 'casas_decimais_excedidas' }), 'x')).toMatch(/casas decimais/);
    for (const code of ['OPERACAO_FINANCEIRA_NOT_FOUND', 'TITULO_FINANCEIRO_NOT_FOUND', 'LIQUIDACAO_FINANCEIRA_NOT_FOUND']) expect(ehNaoEncontradoGestao(e(code))).toBe(true);
  });
});

describe('LANC-R4 — custo de aquisição líquido (desconto e acréscimo rateados por item)', () => {
  // 8.000,00 (3.200 kg) + frete 1.000,00; desconto 500,00 e acréscimo 90,00 → D-PROD-672: o cabeçalho vai só para a
  // mercadoria (o frete é serviço e fica com 1.000,00): líquido 7.590,00 + 1.000,00 = 8.590,00; custo 7.590,00 / 3.200
  // = 2,371875/kg exato com 8 casas. Antes da D-PROD-672 o rateio ia às duas linhas (444,44 + 55,56 e 80,00 + 10,00).
  const compraComFrete = (extra = {}) =>
    corpoBase({
      conteudo: 'COM_PRODUTOS',
      valor_bruto: undefined,
      valor_desconto: '500.00',
      valor_acrescimo: '90.00',
      data_operacional: '2026-11-08',
      efeito_fisico_confirmado: true,
      itens: [
        { tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo1', unidade: 'KG', quantidade: '3200', valor_unitario: '2.5' },
        { tipo_item: 'SERVICO', unidade: 'UN', descricao: 'FRETE', quantidade: '1', valor_unitario: '1000' },
      ],
      rateios: [{ natureza_id: 'nd1', valor: '8590.00' }],
      parcelas: [{ vencimento: '2026-11-08', valor: '8590.00' }],
      ...extra,
    });
  // D-PROD-645 (custo com 8 casas): rascunho VÁLIDO com a linha 2 de 7.000.000 kg por 0,000004 (28,00) e acréscimo
  // de 0,30 no cabeçalho (0,07 na linha 2: 28,07 ÷ 7.000.000 = 0,00000401, diferença 0,00). Com 0,000001 a linha 2
  // vale 7,00 + 0,02 = 7,02 → 0,00000100/kg e a diferença 0,02 passa de 1 centavo (e de 0,1% do líquido).
  const rascunhoNoLimite = () =>
    semearDocumento(
      estado,
      corpoBase({
        conteudo: 'COM_PRODUTOS',
        valor_bruto: undefined,
        data_operacional: '2026-11-08',
        efeito_fisico_confirmado: true,
        itens: [
          { tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo1', unidade: 'KG', quantidade: '10', valor_unitario: '10' },
          { tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo1', unidade: 'KG', quantidade: '7000000', valor_unitario: '0.000004' },
        ],
        valor_acrescimo: '0.30',
        rateios: [{ natureza_id: 'nd1', valor: '128.30' }],
        parcelas: [{ vencimento: '2026-11-08', valor: '128.30' }],
      }),
    );
  const erroCustoLinha2 = {
    status: 422,
    body: {
      code: 'OPERACAO_VALORES_INVALIDOS',
      message: 'texto do servidor (falso)',
      request_id: 'req_fake',
      field: 'valor_unitario',
      reason: 'custo_kg_nao_representavel',
      details: { field: 'valor_unitario', reason: 'custo_kg_nao_representavel', colecao: 'itens', indice: 1, item_ordem: 2, valor_liquido: '7.02', quantidade_estoque: '7000000.0000', custo_kg: '0.00000100', residuo_custo: '0.02000000' },
    },
  };

  it('prévia: por item Subtotal, Desconto rateado, Acréscimo rateado e Líquido; na mercadoria Custo/kg e a diferença de arredondamento; totais conferem; avisos não bloqueiam', async () => {
    const doc = semearDocumento(estado, compraComFrete());
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    const item1 = within(dialogo).getByTestId('previa-rateio-item-1');
    expect(item1).toHaveTextContent(/SAL MINERAL 80|MILHO MOÍDO/);
    expect(within(item1).getByTestId('previa-rateio-item-1-subtotal')).toHaveTextContent(/R\$\s8\.000,00/);
    expect(within(item1).getByTestId('previa-rateio-item-1-desconto')).toHaveTextContent(/R\$\s500,00/);
    expect(within(item1).getByTestId('previa-rateio-item-1-acrescimo')).toHaveTextContent(/R\$\s90,00/);
    expect(within(item1).getByTestId('previa-rateio-item-1-liquido')).toHaveTextContent(/R\$\s7\.590,00/);
    expect(within(item1).getByTestId('previa-rateio-item-1-custo-kg')).toHaveTextContent(/R\$\s2,371875\/kg/);
    expect(within(item1).getByTestId('previa-rateio-item-1-residuo')).toHaveTextContent(/R\$\s0,00/);
    expect(item1).toHaveTextContent(/Diferença de arredondamento do custo/);
    const item2 = within(dialogo).getByTestId('previa-rateio-item-2');
    expect(item2).toHaveTextContent(/FRETE/);
    expect(within(item2).getByTestId('previa-rateio-item-2-desconto')).toHaveTextContent(/R\$\s0,00/);
    expect(within(item2).getByTestId('previa-rateio-item-2-acrescimo')).toHaveTextContent(/R\$\s0,00/);
    expect(within(item2).getByTestId('previa-rateio-item-2-liquido')).toHaveTextContent(/R\$\s1\.000,00/);
    // Serviço não tem custo por kg nem diferença de arredondamento.
    expect(within(item2).queryByTestId('previa-rateio-item-2-custo-kg')).toBeNull();
    expect(within(item2).queryByTestId('previa-rateio-item-2-residuo')).toBeNull();
    const totais = within(dialogo).getByTestId('previa-rateio-totais');
    expect(within(totais).getByTestId('previa-rateio-totais-subtotal')).toHaveTextContent(/R\$\s9\.000,00/);
    expect(within(totais).getByTestId('previa-rateio-totais-desconto')).toHaveTextContent(/R\$\s500,00/);
    expect(within(totais).getByTestId('previa-rateio-totais-acrescimo')).toHaveTextContent(/R\$\s90,00/);
    expect(within(totais).getByTestId('previa-rateio-totais-liquido')).toHaveTextContent(/R\$\s8\.590,00/);
    expect(totais).toHaveTextContent(/Σ líquido confere com o total do documento/);
    expect(totais).not.toHaveTextContent(/NÃO confere/);
    expect(within(dialogo).getByTestId('previa-resumo')).toHaveTextContent(/R\$\s8\.590,00 em títulos a pagar/);
    // Com 8 casas a conta fecha: nenhuma diferença a explicar (D-PROD-645).
    expect(within(dialogo).queryByText(/fora do custo FIFO/)).toBeNull();
    // Avisos novos são INFORMATIVOS (texto próprio), nunca bloqueio.
    const avisos = within(dialogo).getByTestId('previa-avisos');
    expect(avisos).toHaveTextContent(/rateados entre os itens proporcionalmente ao subtotal/);
    expect(avisos).not.toHaveTextContent(/Diferença de arredondamento do custo/);
    expect(within(dialogo).queryByTestId('previa-bloqueios')).toBeNull();
    expect(within(dialogo).getByTestId('botao-confirmar-definitivo')).toBeEnabled();
    await clicar(within(dialogo).getByTestId('botao-confirmar-definitivo'));
    expect(await screen.findByTestId('status-lancamento')).toHaveTextContent('Confirmado');
  });

  it('detalhe da compra confirmada: o lote vale o LÍQUIDO (8.000 − 500 = 7.500 / 3.200 kg → 2,34375/kg, exato com 8 casas)', async () => {
    const doc = semearDocumento(
      estado,
      corpoBase({
        conteudo: 'COM_PRODUTOS',
        valor_bruto: undefined,
        valor_desconto: '500.00',
        data_operacional: '2026-11-08',
        efeito_fisico_confirmado: true,
        itens: [{ tipo_item: 'MERCADORIA', produto_id: 'pr2', local_estoque_id: 'lo1', unidade: 'KG', quantidade: '3200', valor_unitario: '2.5' }],
        rateios: [{ natureza_id: 'nd1', valor: '7500.00' }],
        parcelas: [{ vencimento: '2026-11-08', valor: '7500.00' }],
      }),
      { confirmar: true },
    );
    await montar();
    await abrir(doc.id);
    const item = await screen.findByTestId('consulta-item-1');
    expect(within(item).getByTestId('consulta-item-1-subtotal')).toHaveTextContent(/^8\.000,00$/);
    expect(within(item).getByTestId('consulta-item-1-desconto')).toHaveTextContent(/^500,00$/);
    expect(within(item).getByTestId('consulta-item-1-liquido')).toHaveTextContent(/^7\.500,00$/);
    expect(within(item).getByTestId('consulta-item-1-custo-kg')).toHaveTextContent(/R\$\s2,34375\/kg/);
    expect(within(item).getByTestId('consulta-item-1-residuo')).toHaveTextContent(/R\$\s0,00/);
    expect(screen.getByTestId('consulta-total')).toHaveTextContent(/R\$\s7\.500,00/);
    const totais = screen.getByTestId('consulta-rateio-totais');
    expect(within(totais).getByTestId('consulta-rateio-totais-liquido')).toHaveTextContent(/^7\.500,00$/);
    expect(totais.closest('.lf-tabela__pe')).toHaveTextContent('O líquido confere com o total do documento.');
    expect(totais).not.toHaveTextContent(/NÃO confere/);
    expect(screen.queryByText(/fora do custo FIFO/)).toBeNull();
  });

  it('linha cujo custo por kg não cabe nas 8 casas: o formulário aponta a linha 2 e não envia o rascunho', async () => {
    const doc = rascunhoNoLimite();
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByRole('button', { name: 'Editar' }));
    digitar('item-1-valor-unitario', '0,000001');
    const erro = await screen.findByTestId('item-1-liquido-erro');
    expect(erro).toHaveTextContent(/custo por kg não cabe nas 8 casas do estoque/i);
    expect(erro).toHaveTextContent(/7\.000\.000 kg/);
    expect(erro).toHaveTextContent(/R\$\s0,02/);
    expect(within(screen.getByTestId('item-0')).queryByTestId('item-0-liquido-erro')).toBeNull();
    await salvar();
    expect(await screen.findByText(/Revise o campo: Item 2/)).toBeTruthy();
    expect(chamadas('PUT', /^\/operacoes-financeiras\//)).toHaveLength(0);
    await clicar(screen.getByTestId('botao-confirmar-lancamento'));
    expect(screen.queryByTestId('dialogo-confirmacao')).toBeNull();
    expect(chamadas('POST', /\/previa$/)).toHaveLength(0);
  });

  it('422 custo_kg_nao_representavel do servidor ao SALVAR o rascunho: mensagem clara na linha 2 (sem o texto cru do servidor)', async () => {
    const doc = rascunhoNoLimite();
    estado.falhas.editar = { resposta: erroCustoLinha2, umaVez: true };
    await montar();
    await abrir(doc.id);
    await clicar(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(screen.getByLabelText(/Histórico \(descrição\)/), { target: { value: 'COMPRA DE MILHO' } });
    await salvar();
    await waitFor(() => expect(chamadas('PUT', `/operacoes-financeiras/${doc.id}`)).toHaveLength(1));
    const msg = await screen.findByText(/linha 2 dos itens/);
    expect(msg.textContent).toMatch(/custo por kg não cabe nas 8 casas do estoque/i);
    expect(msg.textContent).toMatch(/R\$\s7,02.*7\.000\.000 kg.*R\$\s0,000001.*R\$\s0,02/);
    expect(msg.textContent).toMatch(/Nada foi gravado/);
    expect(screen.queryByText(/texto do servidor/)).toBeNull();
  });

  it('422 na CONFIRMAÇÃO (custo_kg_nao_representavel e item_liquido_nao_positivo): o diálogo explica o motivo apontando a linha e nada é confirmado', async () => {
    const doc = rascunhoNoLimite();
    estado.falhas.confirmar = { resposta: erroCustoLinha2, umaVez: true };
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    await clicar(within(dialogo).getByTestId('botao-confirmar-definitivo'));
    const erro = await within(dialogo).findByTestId('erro-envio');
    expect(erro).toHaveTextContent(/linha 2 dos itens/);
    expect(erro).toHaveTextContent(/custo por kg não cabe nas 8 casas do estoque/i);
    expect(estado.documentos[0].status).toBe('RASCUNHO');
    // Mesma tela, outro motivo: líquido da linha zerado pelo desconto.
    const { mensagemErroGestao } = await import('@/lib/gestaoErros');
    const liquido = mensagemErroGestao(
      { cause: { code: 'OPERACAO_VALORES_INVALIDOS', field: 'valor_desconto', reason: 'item_liquido_nao_positivo', details: { colecao: 'itens', indice: 0, item_ordem: 1, valor_total: '0.01', valor_desconto_rateado: '0.01', valor_acrescimo_rateado: '0.00', valor_liquido: '0.00' } } },
      'x',
      { locale: 'pt-BR', moeda: 'BRL', casas: 2, comandoIdempotente: true },
    );
    expect(liquido).toMatch(/linha 1 dos itens/);
    expect(liquido).toMatch(/líquido.*zero ou negativo/i);
    expect(liquido).toMatch(/subtotal R\$\s0,01, desconto rateado R\$\s0,01/);
  });

  it('celular (390 px): o rateio por item é empilhado em 2 colunas, sem tabela larga nem largura mínima fixa (sem rolagem horizontal)', async () => {
    window.innerWidth = 390;
    window.dispatchEvent(new Event('resize'));
    const doc = semearDocumento(estado, compraComFrete());
    await montar();
    await abrir(doc.id);
    await clicar(await screen.findByTestId('botao-confirmar-lancamento'));
    const dialogo = await screen.findByTestId('dialogo-confirmacao');
    const bloco = within(dialogo).getByTestId('previa-rateio');
    expect(bloco.querySelector('table')).toBeNull();
    const todos = [bloco, ...bloco.querySelectorAll('*')];
    for (const el of todos) {
      const cls = String(el.getAttribute('class') ?? '');
      expect(cls, cls).not.toMatch(/(^|\s)(whitespace-nowrap|overflow-x-auto|w-screen)(\s|$)|min-w-\[|(^|\s)w-\[\d{3,}px\]/);
    }
    for (const ordem of [1, 2]) {
      const grade = within(dialogo).getByTestId(`previa-rateio-item-${ordem}-grade`);
      expect(grade.className).toMatch(/(^|\s)grid-cols-2(\s|$)/);
      for (const celula of grade.children) expect(celula.className).toMatch(/(^|\s)min-w-0(\s|$)/);
    }
  });
});
