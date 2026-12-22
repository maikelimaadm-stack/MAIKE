/**
 * D-PROD-712 — o mesmo lançamento nos três idiomas (página, motor Base1, service, API e nativeHttpClient reais sobre um
 * backend falso). Mocks só da borda: sessão e permissão. Dados fictícios.
 *
 *  - a tela sai no idioma da pessoa, sem chave à mostra e sem texto faltando no catálogo;
 *  - o número e a moeda são os da empresa: iguais nos três idiomas;
 *  - o que vai para o servidor é idêntico, byte a byte, tirando a identificação do envio.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarEstadoLancamentos, rotearLancamentos } from './fixtures/lancamentosFakeCore.js';

const sessao = vi.hoisted(() => ({ acoes: /** @type {Record<string, boolean>} */ ({}) }));
const ACOES = { visualizar: true, novo: true, salvar: true, editar: true, confirmar: true, liquidar: true, estornar_liquidacao: true, cancelar: true };
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: 'cli-1' })),
  carregarPermissaoEfetiva: vi.fn(async () => ({
    user_email: 'operador',
    modulos_permitidos: ['gestao-rural'],
    permissoes_telas: [{ tela_id: 'ges-lancamentos-financeiros', excluir: false, importar: false, exportar: false, ...sessao.acoes }],
  })),
}));

const IDIOMAS = ['pt-BR', 'en-US', 'es-419'];
let backend;

beforeEach(async () => {
  vi.resetModules();
  sessao.acoes = ACOES;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-08T15:00:00.000Z'));
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  const estado = criarEstadoLancamentos();
  backend = instalarBackendFake((req) => rotearLancamentos(estado, req));
});

afterEach(async () => {
  cleanup();
  const { aplicarIdioma } = await import('@/lib/i18n');
  await aplicarIdioma('pt-BR');
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const clicar = (el) => act(async () => { fireEvent.click(el); });
const escolher = async (testId, rotulo) => {
  await clicar(screen.getByTestId(testId));
  await clicar(await within(await screen.findByTestId(`${testId}-painel`)).findByRole('option', { name: rotulo }));
};

/** Lança uma conta a pagar no idioma pedido e devolve o que se viu e o que foi enviado. @param {string} idioma */
const lancar = async (idioma) => {
  const { aplicarIdioma, chavesSemTraducao, textoEmPortugues } = await import('@/lib/i18n');
  await aplicarIdioma(idioma);
  const { default: LancamentosFinanceiros } = await import('@/pages/LancamentosFinanceiros');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={cliente}><LancamentosFinanceiros /></QueryClientProvider>);
  /** O botão pelo nome em português, qualquer que seja o idioma na tela. @param {string} nome */
  const botao = (nome) => screen.findByRole('button', { name: (n) => textoEmPortugues(n) === nome });

  const novo = await botao('Novo');
  const rotuloNovo = novo.textContent;
  await clicar(novo);
  await screen.findByTestId('b1-form');
  await escolher('seletor-parceiro', /AGROPECUÁRIA BOA VISTA/);
  fireEvent.change(screen.getByTestId('valor-bruto'), { target: { value: '1.234,56' } });
  await escolher('seletor-natureza-0', /INSUMOS \/ NUTRIÇÃO/);
  const total = screen.getByTestId('total-lancamento').textContent.match(/R\$\s[\d.,]+/)?.[0];
  const formulario = screen.getByTestId('b1-form').textContent;
  await clicar(await botao('Salvar'));
  const envios = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/operacoes-financeiras');
  await waitFor(() => expect(envios()).toHaveLength(1));
  await waitFor(() => expect(cliente.isFetching()).toBe(0));
  await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
  const { operation_id: operacao, ...corpo } = envios()[0].body;
  return { rotuloNovo, total, formulario, tela: document.body.textContent, operacao, corpo: JSON.stringify(corpo), faltas: [...chavesSemTraducao] };
};

describe('o mesmo lançamento em português, inglês e espanhol', () => {
  /** @type {Record<string, Awaited<ReturnType<typeof lancar>>>} */
  const visto = {};

  it.each(IDIOMAS)('%s: a tela inteira no idioma, sem chave à mostra e sem texto faltando', async (idioma) => {
    const r = await lancar(idioma);
    visto[idioma] = r;
    expect(r.faltas).toEqual([]);
    expect(r.tela).not.toMatch(/\b(activities|authentication|common|errors|finance|inventory|livestock|machinery|maps|navigation|reports|settings|status|sync)\.[a-z]+[A-Z][A-Za-z]+/);
    expect(r.tela).not.toMatch(/\{\{|\}\}/);
    expect(r.operacao).toMatch(/^lanc-[A-Za-z0-9_.:-]{8,}$/);
  });

  it('o texto muda, o dinheiro não', () => {
    expect(new Set(IDIOMAS.map((i) => visto[i].rotuloNovo)).size).toBe(3);
    expect(new Set(IDIOMAS.map((i) => visto[i].formulario)).size).toBe(3);
    expect(new Set(IDIOMAS.map((i) => visto[i].total)).size).toBe(1);
    expect(visto['pt-BR'].total).toMatch(/R\$\s1\.234,56/);
  });

  it('o que vai para o servidor é o mesmo nos três', () => {
    expect(JSON.parse(visto['pt-BR'].corpo)).toMatchObject({ direcao: 'PAGAR', condicao: 'AVISTA', valor_bruto: '1234.56' });
    expect(visto['en-US'].corpo).toBe(visto['pt-BR'].corpo);
    expect(visto['es-419'].corpo).toBe(visto['pt-BR'].corpo);
  });
});

describe('quem só vê', () => {
  it.each(IDIOMAS)('%s: a tela real não mostra Novo nem Salvar, e nada é enviado', async (idioma) => {
    sessao.acoes = { visualizar: true };
    const { aplicarIdioma, textoEmPortugues } = await import('@/lib/i18n');
    await aplicarIdioma(idioma);
    const { default: LancamentosFinanceiros } = await import('@/pages/LancamentosFinanceiros');
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
    render(<QueryClientProvider client={cliente}><LancamentosFinanceiros /></QueryClientProvider>);
    await waitFor(() => expect(backend.chamadas.some((c) => c.path === '/operacoes-financeiras')).toBe(true));
    await waitFor(() => expect(cliente.isFetching()).toBe(0));
    await act(async () => { await new Promise((r) => { setTimeout(r, 0); }); });
    const nomes = screen.getAllByRole('button').map((b) => textoEmPortugues(b.getAttribute('aria-label') || b.textContent));
    for (const nome of ['Novo', 'Salvar', 'Editar', 'Excluir']) expect(nomes).not.toContain(nome);
    expect(backend.chamadas.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});
