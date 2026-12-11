/**
 * O "⋯" do cabeçalho do celular nos testes de página (D-PROD-491).
 *
 * No celular, "Ver como" (Tabela, Cartões, Registro) e as opções da lista
 * (Exportar, Imprimir, Gerenciar tipos…) saíram da página e moram no "⋯" do
 * cabeçalho, que o Layout desenha a partir do menu que a lista publica. Os
 * testes que montam só a PÁGINA usam este cabeçalho mínimo: o mesmo
 * MobileShellProvider do Layout e o mesmo MenuDaTela, sem o resto do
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
  const { default: MenuDaTela } = await import('@/components/common/MenuDaTela');
  function MenuDoCabecalho() {
    const { menu } = useMobileShellState();
    return menu?.itens?.length ? <MenuDaTela menu={menu} /> : null;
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

/**
 * Abre o "⋯" do cabeçalho (a folha de menu, D-PROD-495) e devolve a lista. D-PROD-523: as formas de ver (Tabela,
 * Lista, Registro) moram no botão de visualização, em cima do botão de Novo (`menu-de-visualizacao`).
 * @param {string} [testId]
 */
export async function abrirMenuDoCabecalho(testId = 'menu-da-tela') {
  const botao = await screen.findByTestId(testId);
  await act(async () => {
    fireEvent.click(botao);
  });
  return screen.findByTestId(`${testId}-itens`);
}

const FORMAS_DE_VER = new Set(['Tabela', 'Lista', 'Cartões', 'Registro']);

/** Abre o "⋯" do cabeçalho (ou o botão de visualização, para uma forma de ver) e escolhe a opção pelo nome. */
export async function escolherNoMenuDoCabecalho(nome) {
  const lista = await abrirMenuDoCabecalho(FORMAS_DE_VER.has(nome) ? 'menu-de-visualizacao' : 'menu-da-tela');
  const titulo = within(lista)
    .queryAllByText(nome)
    .find((el) => el.classList.contains('mk-fm__nome'));
  const opcao = titulo?.closest('[role="menuitem"], [role="menuitemradio"]');
  if (!opcao) throw new Error(`O "⋯" do cabeçalho não tem a opção "${nome}".`);
  await act(async () => {
    fireEvent.click(opcao);
  });
}
