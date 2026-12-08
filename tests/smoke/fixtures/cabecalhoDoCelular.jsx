/**
 * O "⋯" do cabeçalho do celular nos testes de página (D-PROD-491).
 *
 * No celular, "Ver como" (Tabela, Cartões, Registro) e as opções da lista
 * (Exportar, Imprimir, Gerenciar tipos…) saíram da página e moram no "⋯" do
 * cabeçalho, que o Layout desenha a partir do menu que a lista publica. Os
 * testes que montam só a PÁGINA usam este cabeçalho mínimo: o mesmo
 * MobileShellProvider do Layout e o mesmo MenuDaTelaNoTopo, sem o resto do
 * Layout. No computador a lista não publica menu, e nada aparece.
 */
import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react';

/**
 * Carrega o cabeçalho no MESMO registro de módulos da página: os testes chamam `vi.resetModules()` e importam a
 * página dentro de `montar`, e um import fixo daqui usaria outra cópia do contexto (o menu publicado não chegaria).
 * Chame dentro de `montar`, junto com o import da página.
 * @returns {Promise<(props: { children: React.ReactNode }) => React.ReactElement>}
 */
export async function carregarCabecalhoDoCelular() {
  const { MobileShellProvider, useMobileShellState } = await import('@/lib/mobileShellContext');
  const { default: MenuDaTelaNoTopo } = await import('@/components/navigation/MenuDaTelaNoTopo');
  function MenuDoCabecalho() {
    const { menu } = useMobileShellState();
    return menu?.itens?.length ? <MenuDaTelaNoTopo menu={menu} /> : null;
  }
  /** Envolve a página como o Layout: o "⋯" do cabeçalho antes do conteúdo. */
  return function ComCabecalhoDoCelular({ children }) {
    return (
      <MobileShellProvider>
        <MenuDoCabecalho />
        {children}
      </MobileShellProvider>
    );
  };
}

/** Abre o "⋯" do cabeçalho (o Radix abre pelo teclado no jsdom) e devolve a lista. */
export async function abrirMenuDoCabecalho() {
  const botao = await screen.findByTestId('menu-da-tela');
  await act(async () => {
    fireEvent.keyDown(botao, { key: 'Enter' });
  });
  return screen.findByTestId('menu-da-tela-itens');
}

/** Abre o "⋯" do cabeçalho e escolhe a opção pelo nome, como o usuário faria. */
export async function escolherNoMenuDoCabecalho(nome) {
  const lista = await abrirMenuDoCabecalho();
  const titulo = within(lista)
    .queryAllByText(nome)
    .find((el) => el.classList.contains('mk-menu-tela__titulo'));
  const opcao = titulo?.closest('[role="menuitem"], [role="menuitemradio"]');
  if (!opcao) throw new Error(`O "⋯" do cabeçalho não tem a opção "${nome}".`);
  await act(async () => {
    fireEvent.click(opcao);
  });
}
