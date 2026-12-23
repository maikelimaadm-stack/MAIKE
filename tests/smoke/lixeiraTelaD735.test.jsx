/**
 * D-PROD-735 — a tela da lixeira: tabela no computador, linhas por dia no celular, filtros do servidor, restaurar um ou
 * vários, o que não volta e quem vê a tela. Página, service, API e nativeHttpClient reais sobre um servidor falso.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { itensDaLixeira, rotearLixeira } from './fixtures/lixeiraFake.js';
import { DEFAULT_MENU, getPermissionModules } from '@/lib/menuConfig';
import { TELA_DA_LIXEIRA, canAccessPage, podeVerLixeira } from '@/lib/permissions';
import { avisoNaLinha, porqueNaoVolta, tituloDoDia } from '@/lib/lixeira/regrasDaLixeira';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1' } }) }));

/** @type {{ chamadas: any[] }} */
let backend;
let itens = itensDaLixeira();
let falha = /** @type {null | { status: number, body: any }} */ (null);
const matchMediaOriginal = window.matchMedia;
const tela = (/** @type {number} */ largura) => {
  window.matchMedia = /** @type {any} */ ((/** @type {string} */ q) => ({ matches: /max-width:\s*(\d+)/.test(q) && largura <= Number(/max-width:\s*(\d+)/.exec(q)?.[1]), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
};

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  itens = itensDaLixeira();
  falha = null;
  backend = instalarBackendFake(async (req) => (req.method === 'POST' && falha) || rotearLixeira(itens, req));
  tela(1280);
});
afterEach(() => {
  cleanup();
  window.matchMedia = matchMediaOriginal;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const montar = async () => {
  const { default: Pagina } = await import('@/pages/Lixeira.jsx');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>
        <Toaster />
        <Pagina />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findAllByText('Sal mineral 30 kg');
};
const lidas = () => backend.chamadas.filter((c) => c.method === 'GET' && c.path === '/lixeira');
const restauradas = () => backend.chamadas.filter((c) => c.method === 'POST').map((c) => c.path);
const linha = (/** @type {string} */ nome) => /** @type {HTMLElement} */ (screen.getByText(nome).closest('tr'));

describe('D-PROD-735 — a tela da lixeira no computador', () => {
  it('mostra o que foi excluído, com o prazo; o que está acabando fica em destaque', async () => {
    await montar();
    expect(screen.getAllByTestId('b1-row')).toHaveLength(9);
    expect(within(linha('Sal mineral 30 kg')).getByText('30 dias')).toBeTruthy();
    expect(within(linha('Depósito da represa')).getByText('3 dias').className).toContain('acabando');
    expect(screen.getByTestId('lixeira-explica').textContent).toBe('O que foi excluído fica aqui por 30 dias e pode voltar.');
    expect(screen.getByText('9 itens na lixeira')).toBeTruthy();
    expect(lidas()[0].query).toMatchObject({ empresa_id: 'emp-1' });
    // Nada de criar, editar, duplicar ou excluir aqui.
    for (const nome of ['Novo', 'Editar', 'Duplicar', 'Excluir']) expect(screen.queryByRole('button', { name: nome })).toBeNull();
  });

  it('os filtros aparecem na ordem da imagem e a coluna do botão não vira filtro nem mostra menu', async () => {
    await montar();
    const faixa = [...document.querySelectorAll('.b1-fr__chips .b1-fr-chip')].map((el) => el.textContent?.trim());
    expect(faixa).toEqual(['Ordenar', 'Tipo', 'Quem excluiu', 'Situação']);
    expect(document.querySelector('[data-b1-col-menu="prazo"]')).toBeTruthy();
    expect(document.querySelector('[data-b1-col-menu="voltar"]')).toBeNull();
  });

  it('restaurar um cadastro vai direto, avisa e tira a linha da lista', async () => {
    await montar();
    fireEvent.click(screen.getByTestId('lixeira-restaurar-x1'));
    await screen.findByText('Sal mineral 30 kg voltou.');
    expect(restauradas()).toEqual(['/lixeira/x1/restaurar']);
    await waitFor(() => expect(screen.getAllByTestId('b1-row')).toHaveLength(8));
  });

  it('o que é lançado de novo pergunta antes; sem o sim, nada é enviado', async () => {
    const pergunta = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await montar();
    fireEvent.click(screen.getByTestId('lixeira-restaurar-x5'));
    await waitFor(() => expect(pergunta).toHaveBeenCalledTimes(1));
    expect(String(pergunta.mock.calls[0][0])).toContain('volta como um lançamento novo, com número novo');
    expect(restauradas()).toEqual([]);
    pergunta.mockReturnValue(true);
    await waitFor(() => expect(/** @type {HTMLButtonElement} */ (screen.getByTestId('lixeira-restaurar-x5')).disabled).toBe(false));
    fireEvent.click(screen.getByTestId('lixeira-restaurar-x5'));
    await screen.findByText('O pagamento não volta: registre de novo.');
    expect(restauradas()).toEqual(['/lixeira/x5/restaurar']);
  });

  it('marca vários e restaura de uma vez, menos o que não volta', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await montar();
    for (const nome of ['Sal mineral 30 kg', 'Ajuste nº 4 · Diesel S10', 'Campo Bom']) fireEvent.click(within(linha(nome)).getByRole('checkbox'));
    fireEvent.click(await screen.findByTestId('lixeira-restaurar-marcados'));
    await screen.findByText('2 itens voltaram.');
    expect(restauradas()).toEqual(['/lixeira/x1/restaurar', '/lixeira/x8/restaurar']);
  });

  it('quando o servidor recusa, mostra o motivo e a linha continua', async () => {
    falha = { status: 409, body: { code: 'LIXEIRA_NOME_EM_USO', message: 'Já existe outro registro com o mesmo nome. Mude o que está em uso e restaure de novo.', request_id: 'req_1' } };
    await montar();
    fireEvent.click(screen.getByTestId('lixeira-restaurar-x8'));
    await screen.findByText(/Já existe outro registro com o mesmo nome/);
    expect(screen.getAllByTestId('b1-row')).toHaveLength(9);
  });

  it('dois cliques abrem o registro, só leitura, com o Restaurar', async () => {
    await montar();
    fireEvent.doubleClick(linha('Roçadeira costal'));
    const ficha = await screen.findByTestId('lixeira-ficha');
    expect([...ficha.querySelectorAll('input')].map((i) => [i.value, i.readOnly])).toEqual([
      ['Roçadeira costal', true], ['Bem', true], ['Dono', true], [expect.stringMatching(/^05\/11\/2026 /), true], ['19 dias', true],
    ]);
    fireEvent.click(within(ficha).getByTestId('lixeira-restaurar-x7'));
    await waitFor(() => expect(screen.queryByTestId('lixeira-ficha')).toBeNull());
    expect(restauradas()).toEqual(['/lixeira/x7/restaurar']);
  });

  it('"Restaurados" mostra quem restaurou, sem o botão', async () => {
    Object.assign(itens[7], { situacao: 'RESTAURADO', pode_restaurar: false, dias_restantes: null, restaurado_em: '2026-11-14T12:00:00.000Z', restaurado_por: { id: 'u1', nome: 'Dono' } });
    await montar();
    fireEvent.click(screen.getByRole('combobox', { name: 'Filtrar por situação' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Restaurados' }));
    await waitFor(() => expect(screen.getAllByTestId('b1-row')).toHaveLength(1));
    expect(within(linha('Campo Bom')).getByText('Dono')).toBeTruthy();
    expect(screen.getByText('1 item restaurado')).toBeTruthy();
    expect(screen.queryByTestId('lixeira-restaurar-x8')).toBeNull();
    expect(lidas().at(-1).query).toMatchObject({ situacao: 'restaurados' });
  });

  it('o que não volta não tem Restaurar', async () => {
    await montar();
    expect(screen.queryByTestId('lixeira-restaurar-x4')).toBeNull();
    expect(within(linha('Ajuste nº 4 · Diesel S10')).getByTestId('lixeira-porque-x4').textContent).toBe('Não volta');
  });
});

describe('D-PROD-735 — a tela da lixeira no celular', () => {
  it('agrupa por dia com o prazo, sem setinha, e o "não volta" traz o que fazer', async () => {
    tela(390);
    await montar();
    const lista = screen.getByTestId('b1-linhas');
    expect(within(lista).getAllByRole('heading')).toHaveLength(6);
    expect(within(lista).getAllByText('mais 26 dias')).toHaveLength(1);
    expect(within(lista).getAllByText('O que foi excluído fica aqui por 30 dias e pode voltar.')).toHaveLength(1);
    expect(screen.queryByTestId('b1-linha-abrir')).toBeNull();
    const ajuste = /** @type {HTMLElement} */ (screen.getByText('Ajuste nº 4 · Diesel S10').closest('[data-testid="b1-card"]'));
    expect(within(ajuste).getByTestId('b1-linha-detalhe').textContent).toBe('Ajuste de estoque · não volta');
    expect(within(ajuste).getByTestId('b1-linha-nota').textContent).toBe('Faça uma nova contagem.');
    const produto = /** @type {HTMLElement} */ (screen.getByText('Sal mineral 30 kg').closest('[data-testid="b1-card"]'));
    expect(within(produto).getByTestId('b1-linha-detalhe').textContent).toBe('Produto · João do Campo');
    fireEvent.click(within(produto).getByTestId('lixeira-restaurar-x1'));
    await waitFor(() => expect(restauradas()).toEqual(['/lixeira/x1/restaurar']));
  });
});

describe('D-PROD-735 — quem vê a lixeira', () => {
  const linhaDeTela = (/** @type {any} */ p) => ({ modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ modulo_id: 'suporte-mapa', tela_id: 'sup-produtos', visualizar: true, ...p }] });
  it('quem pode excluir alguma coisa; quem só vê, não', () => {
    expect(podeVerLixeira({ is_admin: true })).toBe(true);
    expect(canAccessPage(linhaDeTela({ excluir: true }), TELA_DA_LIXEIRA, 'administracao')).toBe(true);
    expect(podeVerLixeira(linhaDeTela({ editar: true }))).toBe(false);
    expect(podeVerLixeira({ ...linhaDeTela({ excluir: true }), modulos_permitidos: [] })).toBe(false);
    expect(podeVerLixeira({ modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, saida: true }] })).toBe(true);
  });
  it('está no menu e não entra na tela de Permissões', () => {
    const doMenu = JSON.stringify(DEFAULT_MENU.map((m) => m.submenu?.map((s) => s.id)));
    expect(doMenu).toContain(TELA_DA_LIXEIRA);
    expect(getPermissionModules().flatMap((m) => m.pages.map((p) => p.id))).not.toContain(TELA_DA_LIXEIRA);
  });
});

describe('D-PROD-735 — textos', () => {
  it('Hoje, Ontem e a data; o ano só quando é outro', () => {
    const agora = new Date(2026, 10, 16, 10);
    expect(tituloDoDia(new Date(2026, 10, 16, 1).toISOString(), agora)).toBe('Hoje');
    expect(tituloDoDia(new Date(2026, 10, 15, 23).toISOString(), agora)).toBe('Ontem');
    expect(tituloDoDia(new Date(2026, 10, 12, 9).toISOString(), agora)).toBe('12 de novembro');
    expect(tituloDoDia(new Date(2025, 11, 30, 9).toISOString(), agora)).toBe('30 de dezembro de 2025');
  });
  it('o porquê vem do servidor quando a tela não tem um próprio', () => {
    expect(porqueNaoVolta({ tipo: 'Lote', porque_nao_volta: 'motivo do servidor' })).toBe('motivo do servidor');
    expect(avisoNaLinha({ tipo: 'AjusteEstoque' })).toBe('Faça uma nova contagem.');
  });
});
