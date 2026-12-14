/**
 * O "⋯" do cabeçalho do celular nos testes de página (D-PROD-491).
 *
 * No celular as opções da lista (Exportar, Imprimir, Gerenciar tipos…)
 * saíram da página e moram no "⋯" do cabeçalho (a forma de ver tem o botão
 * próprio, que troca a cada toque — D-PROD-524), que o Layout desenha a partir do menu que a lista publica. Os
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
 * Abre o "⋯" do cabeçalho (a folha de menu, D-PROD-495) e devolve a lista. D-PROD-524: as formas de ver (Tabela,
 * Lista, Registro) não estão no menu: o botão de visualização (`troca-de-visualizacao`) troca direto a cada toque.
 * @param {string} [testId]
 */
export async function abrirMenuDoCabecalho(testId = 'menu-da-tela') {
  const botao = await screen.findByTestId(testId);
  await act(async () => {
    fireEvent.click(botao);
  });
  return screen.findByTestId(`${testId}-itens`);
}

/** O nome de cada forma de ver como a página o chama, e a forma no `data-forma` do botão de visualização. */
const FORMAS_DE_VER = { Tabela: 'table', Lista: 'cards', 'Cartões': 'cards', Registro: 'record' };

/**
 * D-PROD-524 — toca no botão de visualização até chegar na forma pedida (cartões → tabela → registro → cartões…).
 * @param {'table'|'cards'|'record'} forma
 */
export async function trocarVisualizacaoPara(forma) {
  for (let voltas = 0; voltas < 4; voltas += 1) {
    const botao = await screen.findByTestId('troca-de-visualizacao');
    if (botao.getAttribute('data-forma') === forma) return;
    await act(async () => {
      fireEvent.click(botao);
    });
  }
  const botao = screen.queryByTestId('troca-de-visualizacao');
  if (botao?.getAttribute('data-forma') !== forma) {
    throw new Error(`O botão de visualização não chega na forma "${forma}".`);
  }
}

/** Escolhe a opção pelo nome no "⋯" do cabeçalho; uma forma de ver vai pelo botão de visualização. */
export async function escolherNoMenuDoCabecalho(nome) {
  if (nome in FORMAS_DE_VER) {
    await trocarVisualizacaoPara(FORMAS_DE_VER[/** @type {keyof typeof FORMAS_DE_VER} */ (nome)]);
    return;
  }
  const lista = await abrirMenuDoCabecalho('menu-da-tela');
  const titulo = within(lista)
    .queryAllByText(nome)
    // D-PROD-564: o ⚡ é o menu suspenso padrão (`mk-ms__nome`); a folha de menu (`mk-fm__nome`) continua valendo.
    .find((el) => el.classList.contains('mk-ms__nome') || el.classList.contains('mk-fm__nome'));
  const opcao = titulo?.closest('[role="menuitem"], [role="menuitemradio"]');
  if (!opcao) throw new Error(`O "⋯" do cabeçalho não tem a opção "${nome}".`);
  await act(async () => {
    fireEvent.click(opcao);
  });
}
