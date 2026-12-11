/** Catálogo único de donos e contratos. Não cria renderers paralelos. Consumido pelo Design Lab e pelas provas. */
export const CONTRATOS_DS = Object.freeze([
  { id: 'button', nome: 'Botões', dono: 'src/components/ui/button.jsx', contrato: 'ref, disabled, asChild, clique único; teclado Enter/Espaço', cobertura: 'G4 pressão e cancelamento' },
  { id: 'base1-actions', nome: 'Ações Base1', dono: 'src/components/cadastro/base1/Base1Ui.jsx', contrato: 'PillBtn / IconBtn preservam handlers, posições e classes', cobertura: 'G4 pressão compartilhada' },
  { id: 'field', nome: 'Campos', dono: 'src/components/cadastro/base1/B1Field.jsx', contrato: 'rótulo, obrigatório, aria-invalid, descrição de erro', cobertura: 'G3 preservado; Lab funcional' },
  { id: 'select', nome: 'Seletores', dono: 'src/components/cadastro/base1/B1Select.jsx', contrato: 'mesmo valor/onChange; teclado, busca e fallback de bridge', cobertura: 'G3 + seleção UIKit existente no host' },
  { id: 'switch', nome: 'Interruptores', dono: 'src/components/cadastro/base1/B1Switch.jsx', contrato: 'checked booleano, somente leitura, disabled, ação única', cobertura: 'G4 contrato compartilhado; switch WebKit onde disponível' },
  { id: 'checkbox', nome: 'Checkboxes', dono: 'src/components/ui/checkbox.jsx', contrato: 'checked/indeterminate e onCheckedChange; teclado', cobertura: 'G4 pressão; sem trocar renderer Radix' },
  { id: 'menu', nome: 'Menus / popovers', dono: 'src/components/ui/popover.jsx', contrato: 'foco, Escape, portal e âncora; conteúdo compartilhado', cobertura: 'G4 duração central; menu UIKit existente no host' },
  { id: 'dialog', nome: 'Janelas / modais', dono: 'src/components/ui/dialog.jsx', contrato: 'focus trap, Escape, devolução de foco e título', cobertura: 'G4 duração central e Reduce Motion' },
  { id: 'navigation', nome: 'Cabeçalhos / navegação', dono: 'src/components/cadastro/base1/CadastroWorkspaceHeader.jsx', contrato: 'título, voltar e toolbar; destinos e permissões preservados', cobertura: 'G3 preservado; barras UIKit existentes' },
  { id: 'table', nome: 'Listas / tabelas / filtros', dono: 'src/components/ui/table.jsx', contrato: 'semântica de tabela, seleção e busca sem escrita remota no Lab', cobertura: 'G3 preservado; Lab funcional' },
  { id: 'progress', nome: 'Estados / transições', dono: 'src/components/ui/progress.jsx', contrato: 'carregando, erro, disabled; redução de movimento', cobertura: 'G4 duração central' },
]);
/** Mesma regra para as duas renderizações da chave. Sem onChange é leitura, nunca uma falsa interação. */
export function chavePodeMudar(disabled, onChange) {
  return !disabled && typeof onChange === 'function';
}

/** G4 e o motor legado não podem animar a mesma pressão. Não mexe na captura da âncora da janela.
 * @param {Element} elemento @param {Document} [doc] */
export function pressaoDsTemDono(elemento, doc = document) {
  return doc.documentElement.hasAttribute('data-ds-interacao-host') &&
    doc.documentElement.dataset.dsGeneration !== 'g3' &&
    elemento.matches('[data-ds-interaction="button"],[data-ds-interaction="switch"]');
}
