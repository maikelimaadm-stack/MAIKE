/**
 * D-PROD-161 (MAIKE-ESTOQUE-P0-01, R2) — "Saída do Depósito" no celular: a
 * folha "Local de Destino" (AutocompleteGenerico → MobileSheet) tem de abrir
 * DENTRO do diálogo modal da transferência, que é a camada de cima do Radix.
 *
 * Causa real (reproduzida no Chromium em 390 px): o "Depósito de
 * Suplementação" é um `LancLoteDialogo` e entrega aos filhos o alvo das
 * folhas (`MobileSheetPortalCtx`, D-PROD-116). O diálogo da transferência,
 * aberto POR CIMA dele, herdava esse alvo: a folha nascia no diálogo de
 * BAIXO — que o diálogo de cima deixa `aria-hidden`, sem toque
 * (`pointer-events: none`) e fora do foco preso — e ficava atrás dele.
 *
 *  FT1. a folha nasce dentro do diálogo da transferência, fora de qualquer
 *       `aria-hidden` e sem `pointer-events: none` herdado de camada;
 *  FT2. Escape fecha SÓ a folha (o diálogo continua aberto) e o foco volta ao
 *       campo; o segundo Escape fecha o diálogo;
 *  FT3. tocar na opção escolhe o local: a folha fecha, o resumo mostra o
 *       destino e o diálogo continua aberto;
 *  FT4. teclado: Enter no campo abre a folha e o foco entra nela; Enter na
 *       opção escolhe;
 *  FT5. no celular o diálogo é tela cheia, sem transform (`.mk-ll-dlg.is-tela`):
 *       a folha ocupa o diálogo, não um cartão no meio. (O vidro do diálogo —
 *       backdrop-filter e borda de 1 px — o torna o bloco de contenção da folha;
 *       a medida real, menos essa borda, está no roteiro E2E de dev.)
 *
 * D-PROD-222: a transferência abre como os lançamentos de manejo — também um
 * `LancLoteDialogo` (tela cheia no celular). Como diálogo de cima, ele entrega
 * aos filhos o PRÓPRIO alvo das folhas: a folha nasce no `LancLoteDialogo` da
 * transferência, nunca no do depósito (FT1), e a tela cheia é a regra
 * `.mk-ll-dlg.is-tela` sem transform (FT5, pelo texto da regra).
 *
 * D-PROD-593 (modelo Base1 do celular): o campo é a linha de escolha do modelo. O toque abre primeiro o MENU colado
 * na linha (`role="menu"`, itens `menuitemradio`); "Pesquisar" troca o menu pela LISTA em folha. As provas acima
 * valem para os dois: o menu e a folha nascem no diálogo de CIMA, o Esc fecha só o que está aberto, a escolha
 * mantém o diálogo e o teclado entra na lista.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const EMPRESA = 'emp-1';
const LOCAL_A = { id: 'loc-a', nome: 'DEPÓSITO CENTRAL', numero_local: '1', ativo: true };
const LOCAL_B = { id: 'loc-b', nome: 'DEPÓSITO RETIRO', numero_local: '2', ativo: true };
/** Um terceiro local: com duas opções o menu traz "Pesquisar" (e a folha da lista). */
const LOCAL_C = { id: 'loc-c', nome: 'GALPÃO NORTE', numero_local: '3', ativo: true };
const PRODUTO = { id: 'p1', empresa_id: EMPRESA, nome_produto: 'RAÇÃO P0', tipo_uso: 'Nutrição Animal', unidade_medida: 'KG' };
const DEPOSITO = {
  id: 'dep-1',
  nome_ponto: 'DEPÓSITO DA SEDE',
  categoria_ponto: 'DEPOSITO',
  local_estoque_id: LOCAL_A.id,
  local_estoque_nome: LOCAL_A.nome,
};

vi.mock('@/services/estoqueMapaService', () => ({
  listarTodosLotesNota: vi.fn(async () => [
    { id: 'l1', empresa_id: EMPRESA, produto_id: PRODUTO.id, produto_nome: PRODUTO.nome_produto, local_estoque_id: LOCAL_A.id, local_estoque_nome: LOCAL_A.nome, quantidade_disponivel: 180, status: 'Disponivel' },
  ]),
  listarTodosProdutos: vi.fn(async () => [PRODUTO]),
  listarTodasMovimentacoes: vi.fn(async () => []),
  listarTodosLocais: vi.fn(async () => [LOCAL_A, LOCAL_B, LOCAL_C]),
}));
vi.mock('@/services/mapaService', () => ({
  listarPontosSuplementacaoAtivos: vi.fn(async () => []),
  listarAreasAtivas: vi.fn(async () => []),
  listarIconesPorTipoEntidade: vi.fn(async () => []),
}));
vi.mock('@/services/loteManejoService', () => ({ listarTodosLotes: vi.fn(async () => []) }));
vi.mock('@/services/sessionService', () => ({ getCurrentUser: vi.fn(async () => ({ id: 'u1' })) }));
vi.mock('@/services/suplementacaoEstoqueService', () => ({ registrarTransferenciaEntreLocais: vi.fn(async () => ({})) }));
vi.mock('@/hooks/useEmpresaSelecionadaId', () => ({ useEmpresaSelecionadaId: () => EMPRESA }));

const { LancLoteDialogo } = await import('@/components/lotes/LancamentoLoteUi');
const { default: DetalhesDepositoSuplementacao } = await import('@/components/mapa/DetalhesDepositoSuplementacao');

/** Celular (até 767 px): AutocompleteGenerico usa a folha; LancLoteDialogo abre em tela. */
const celular = () => {
  window.matchMedia = vi.fn().mockImplementation((q) => ({
    matches: /max-width:\s*767px/.test(q),
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
};

/** Toque real: pointerdown, pointerup e click em tarefas separadas (como em mobileSelecaoToque). */
const tocar = async (el) => {
  await act(async () => {
    fireEvent.pointerDown(el);
  });
  await act(async () => {
    fireEvent.pointerUp(el);
  });
  await act(async () => {
    fireEvent.click(el);
  });
};
const tecla = async (el, key) => {
  await act(async () => {
    fireEvent.keyDown(el, { key });
  });
};

/** Mesma composição do Mapa Geral: Depósito (LancLoteDialogo) → Saída (LancLoteDialogo, D-PROD-222) → campo Local. */
const montar = async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <LancLoteDialogo open onOpenChange={() => {}} titulo="Depósito de Suplementação" largo somenteLeitura>
        <DetalhesDepositoSuplementacao deposito={DEPOSITO} permissions={{}} onClose={vi.fn()} />
      </LancLoteDialogo>
    </QueryClientProvider>,
  );
  await tocar(await screen.findByRole('button', { name: 'Saída' }));
  const titulo = await screen.findByRole('heading', { name: 'Saída do Depósito' });
  const dialogo = titulo.closest('[role="dialog"]');
  expect(dialogo).toBeTruthy();
  // D-PROD-593: o campo é o botão da linha de escolha (combobox que abre o menu), pelo nome da linha.
  const campo = await within(dialogo).findByLabelText(/^Local de Destino/);
  expect(campo.getAttribute('role')).toBe('combobox');
  expect(campo.getAttribute('aria-haspopup')).toBe('menu');
  return { dialogo, campo };
};

/** Nome de opção sem depender de maiúsculas (o modelo mostra "Depósito Retiro"). */
const NOME_B = /^Depósito Retiro$/i;
/** O menu colado na linha, aberto pelo toque no campo. */
const abrirMenu = async (campo) => {
  await tocar(campo);
  return screen.findByRole('menu');
};
/** "Pesquisar" troca o menu pela lista em folha. */
const abrirFolha = async (campo) => {
  const menu = await abrirMenu(campo);
  await tocar(within(menu).getByRole('button', { name: 'Pesquisar' }));
  expect(screen.queryByRole('menu')).toBeNull();
  return screen.findByRole('option', { name: NOME_B, hidden: true });
};

/** A camada (Radix) mais próxima com `pointer-events` explícito não pode desligar o toque. */
const peHerdado = (el) => {
  for (let n = el; n; n = n.parentElement) {
    if (n.style?.pointerEvents) return n.style.pointerEvents;
  }
  return '';
};

let original;
beforeEach(() => {
  cleanup();
  original = window.matchMedia;
  celular();
});
afterEach(() => {
  cleanup();
  window.matchMedia = original;
});

describe('D-PROD-161 — Saída do Depósito no celular: folha "Local de Destino"', () => {
  it('FT1 — o menu e a folha nascem dentro do diálogo da transferência, visíveis ao leitor de tela e ao toque', async () => {
    const { dialogo, campo } = await montar();
    const deBaixo = Array.from(document.querySelectorAll('.mk-ll-dlg')).filter((d) => d !== dialogo);
    expect(deBaixo).toHaveLength(1);
    // O menu colado na linha: no diálogo de CIMA (o da transferência), não no "Depósito de Suplementação".
    const menu = await abrirMenu(campo);
    const item = within(menu).getByRole('menuitemradio', { name: NOME_B });
    expect(menu.closest('.mk-ll-dlg')).toBe(dialogo);
    expect(deBaixo[0].contains(menu)).toBe(false);
    expect(item.closest('[aria-hidden="true"]')).toBeNull();
    expect(peHerdado(item)).not.toBe('none');
    // "Pesquisar": a folha da lista. `hidden: true` acha a opção mesmo escondida, para a prova dizer ONDE ela nasceu.
    await tocar(within(menu).getByRole('button', { name: 'Pesquisar' }));
    const opcao = await screen.findByRole('option', { name: NOME_B, hidden: true });
    const folha = opcao.closest('.mk-sheet');
    expect(folha).toBeTruthy();
    expect(dialogo.contains(folha)).toBe(true);
    // D-PROD-222: os dois são LancLoteDialogo; a folha nasce no alvo do de CIMA
    // (`.mk-ll-dlg__folhas` dele) e o de baixo não a contém.
    expect(folha.closest('.mk-ll-dlg')).toBe(dialogo);
    expect(folha.closest('.mk-ll-dlg__folhas')?.parentElement).toBe(dialogo);
    expect(deBaixo[0].contains(folha)).toBe(false);
    // Nada acima da opção está escondido do leitor de tela nem sem toque.
    expect(opcao.closest('[aria-hidden="true"]')).toBeNull();
    expect(peHerdado(opcao)).not.toBe('none');
  });

  it('FT2 — Escape fecha só o menu ou só a folha e devolve o foco ao campo; o Escape seguinte fecha o diálogo', async () => {
    const { dialogo, campo } = await montar();
    // O menu: o Esc fecha só ele.
    act(() => campo.focus());
    const menu = await abrirMenu(campo);
    await tecla(within(menu).getByRole('menuitemradio', { name: NOME_B }), 'Escape');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(dialogo.isConnected).toBe(true);
    expect(screen.getByRole('heading', { name: 'Saída do Depósito' })).toBeTruthy();
    // A folha: o Esc fecha só ela e o foco volta ao campo.
    const opcao = await abrirFolha(campo);
    await tecla(document.activeElement || opcao, 'Escape');
    expect(screen.queryByRole('option', { name: NOME_B })).toBeNull();
    expect(dialogo.isConnected).toBe(true);
    expect(screen.getByRole('heading', { name: 'Saída do Depósito' })).toBeTruthy();
    expect(document.activeElement).toBe(campo);
    await tecla(document.activeElement, 'Escape');
    expect(screen.queryByRole('heading', { name: 'Saída do Depósito' })).toBeNull();
  });

  it('FT3 — tocar na opção (do menu ou da folha) escolhe o destino e mantém o diálogo aberto', async () => {
    const { dialogo, campo } = await montar();
    const menu = await abrirMenu(campo);
    await tocar(within(menu).getByRole('menuitemradio', { name: NOME_B }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(dialogo.isConnected).toBe(true);
    expect(campo.textContent).toMatch(NOME_B);
    expect(within(dialogo).getByText(/^Destino:/).textContent).toContain(LOCAL_B.nome);
    // Pela folha: escolhe o outro local.
    await abrirFolha(campo);
    await tocar(screen.getByRole('option', { name: /^Galpão Norte$/i }));
    expect(screen.queryByRole('option', { name: /^Galpão Norte$/i })).toBeNull();
    expect(dialogo.isConnected).toBe(true);
    expect(campo.textContent).toMatch(/^Galpão Norte$/i);
    expect(within(dialogo).getByText(/^Destino:/).textContent).toContain(LOCAL_C.nome);
  });

  it('FT4 — teclado: Enter abre, o foco entra no menu e Enter na opção escolhe', async () => {
    const { dialogo, campo } = await montar();
    act(() => campo.focus());
    // O campo é um botão nativo: o navegador ativa o botão com Enter (o jsdom não simula a ativação).
    expect(campo.tagName).toBe('BUTTON');
    await tecla(campo, 'Enter');
    await act(async () => {
      fireEvent.click(campo);
    });
    const menu = await screen.findByRole('menu');
    expect(menu.contains(document.activeElement)).toBe(true);
    const itemB = within(menu).getByRole('menuitemradio', { name: NOME_B });
    act(() => itemB.focus());
    await act(async () => {
      fireEvent.click(itemB);
    });
    expect(campo.textContent).toMatch(NOME_B);
    expect(dialogo.isConnected).toBe(true);
    expect(document.activeElement).toBe(campo);
  });

  it('FT5 — no celular o diálogo da transferência abre em tela cheia, sem transform (regra .mk-ll-dlg.is-tela; a folha ocupa o diálogo)', async () => {
    const { dialogo } = await montar();
    // D-PROD-222: LancLoteDialogo em tela cheia (`is-tela`), não o popup do desktop.
    expect(dialogo.classList.contains('mk-ll-dlg')).toBe(true);
    expect(dialogo.classList.contains('is-tela')).toBe(true);
    expect(dialogo.classList.contains('is-desktop')).toBe(false);
    // O jsdom não aplica o CSS: a prova é a regra da tela cheia — ocupa a tela (inset 0) e tira o transform
    // do popup. A folha `position: fixed` continua contida no diálogo pelo vidro do .mk-ll-dlg (backdrop-filter
    // e borda de 1 px) e ocupa o diálogo — a tela menos a borda; a medida real está no roteiro E2E de dev.
    const css = readFileSync('src/styles/lancamento-lote.css', 'utf8');
    const regra = css.match(/\.mk-ll-dlg\.is-tela:not\(#mk-padrao\) \{([^}]*)\}/)?.[1] ?? '';
    expect(regra).toMatch(/(^|\s)inset: 0;/);
    expect(regra).toMatch(/(^|\s)transform: none;/);
  });
});
