/**
 * Como os testes andam pelas telas do MAK Studio. O módulo é uma tela só (o formulário), e o resto abre por "Mais ajustes";
 * a primeira tela de cada parte tem os prontos, e a tabela fica em "Ver em tabela".
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';

const clicar = (/** @type {Element} */ el) => act(async () => { fireEvent.click(el); });
/** @type {Record<string, string>} */
const AJUSTE = { Prévia: 'previa', Campos: 'campos', Lista: 'lista', Regras: 'regras', Aplicativo: 'aplicativo', Versões: 'versoes' };

/** Abre uma parte do módulo pelo ajuste dela, voltando antes ao formulário. @param {string} nome */
export const irParaParte = async (nome) => {
  await screen.findByTestId('studio-detalhe');
  // Um aplicativo de vários módulos não tem formulário: as partes dele continuam em guias.
  await waitFor(() => { if (!screen.queryByTestId('studio-montar') && !screen.queryByTestId('studio-voltar-ao-formulario') && !screen.queryByRole('tab', { name: nome })) throw new Error('o módulo ainda não abriu'); });
  const guia = screen.queryByRole('tab', { name: nome });
  if (guia) { await clicar(guia); return; }
  if (!screen.queryByTestId('studio-montar')) await clicar(screen.getByTestId('studio-voltar-ao-formulario'));
  await clicar(await screen.findByTestId(`studio-ajuste-${AJUSTE[nome]}`));
};

/** Os jeitos de começar da primeira tela dos módulos. @param {'branco'|'modelos'} como */
export const comecarPor = async (como) => clicar(await screen.findByRole('button', { name: como === 'branco' ? 'Criar do zero' : /^Ver os \d+ prontos$/ }));

/** O menu de um item da lista: "Duplicar" ou "Tirar". @param {number} n @param {string} acao @param {HTMLElement} [onde] */
export const menuDoItem = async (n, acao, onde = document.body) => {
  await clicar(within(onde).getByRole('button', { name: `Opções do item ${n}` }));
  await clicar(await screen.findByRole('menuitem', { name: acao }));
};
