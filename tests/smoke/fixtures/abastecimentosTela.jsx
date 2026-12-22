/**
 * Peças comuns dos testes da tela Abastecimentos (D-PROD-159; lançamento único
 * da D-PROD-760): monta a PÁGINA real (motor Base1,
 * service, API, porta e nativeHttpClient reais) sobre o backend falso
 * `abastecimentosFakeCore`, e os gestos do formulário.
 * Os `vi.mock` (sessão, Mapa) ficam em cada arquivo de teste.
 */
import React from 'react';
import { expect } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './gestaoBackendFake.js';
import { criarEstadoAbastecimentos, rotearAbastecimentos } from './abastecimentosFakeCore.js';

export const TELA = 'pat-abastecimentos';

/** Permissão efetiva com a linha da tela (visualizar + o que vier). */
export const permissaoCom = (acoes = {}) => ({
  user_email: 'operador',
  modulos_permitidos: ['patrimonio'],
  permissoes_telas: [{ tela_id: TELA, visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false, ...acoes }],
});

/** Prepara storage, token e o backend falso. Devolve `{ estado, backend }`. */
export const prepararAmbiente = async (vi) => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  const estado = criarEstadoAbastecimentos();
  const ambiente = { estado, backend: /** @type {any} */ (null), falhar: /** @type {any} */ (null) };
  ambiente.backend = instalarBackendFake(async (req) => {
    if (ambiente.falhar) {
      const r = ambiente.falhar(req);
      if (r) return r;
    }
    return rotearAbastecimentos(estado, req);
  });
  return ambiente;
};

export const montar = async () => {
  const { default: Pagina } = await import('@/pages/Abastecimentos.jsx');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <Toaster />
      <Pagina />
    </QueryClientProvider>,
  );
  return queryClient;
};

/** Abre um `SeletorPaginadoGestao` e escolhe a opção cujo nome casa com `nome`. */
export const escolherNoSeletor = async (raiz, testId, nome) => {
  // O seletor dependente (produto, local) só habilita depois que a escolha
  // anterior assenta; clicar antes não abre o painel e a opção nunca aparece.
  await waitFor(() => expect(within(raiz).getByTestId(testId)).not.toBeDisabled());
  fireEvent.click(within(raiz).getByTestId(testId));
  fireEvent.click(await screen.findByRole('option', { name: nome }));
  await waitFor(() => expect(screen.queryByTestId(`${testId}-painel`)).toBeNull());
};

/** Abre o lançamento único (D-PROD-760) já com as opções lidas. */
export const abrirNovo = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Novo abastecimento' }));
  return screen.findByTestId('lancamento-abastecimento');
};

/** O seletor do lançamento pelo rótulo. @param {HTMLElement} form @param {string} rotulo */
export const seletor = (form, rotulo) => within(form).getByRole('combobox', { name: rotulo });

/** Escolhe num seletor do lançamento. @param {HTMLElement} form @param {string} rotulo @param {string|RegExp} opcao */
export const escolher = async (form, rotulo, opcao) => {
  await escolherOpcao(seletor(form, rotulo), opcao);
};

/** Digita num campo de texto (`CampoNumero`) e sai dele. */
export const digitar = (form, testId, valor) => {
  const campo = within(form).getByTestId(testId);
  fireEvent.change(campo, { target: { value: valor } });
  fireEvent.blur(campo);
};

/** Trator TP-02 com Diesel S10 (depósito único: já vem escolhido), litros, horímetro e "Completou o tanque". */
export const preencherTrator = async (form, { quantidade = '80', leitura = '1.550,5', tanqueCheio = true } = {}) => {
  await escolher(form, 'Máquina', /TP-02/);
  await escolher(form, 'Combustível', /Diesel S10 granel/i);
  digitar(form, 'lancamento-quantidade', quantidade);
  if (leitura !== null) digitar(form, 'lancamento-leitura', leitura);
  if (tanqueCheio) fireEvent.click(within(form).getByRole('switch', { name: 'Completou o tanque' }));
};

/** O ✓ da barra: envia o formulário. @param {HTMLElement} form */
export const salvar = (form) => act(async () => {
  fireEvent.submit(form);
});

/** Chamadas por método + caminho. */
export const chamadasDe = (backend, method, path) => backend.chamadas.filter((c) => c.method === method && c.path === path);
