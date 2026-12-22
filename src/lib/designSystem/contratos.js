import { t } from "@/lib/i18n";
/**
 * Contratos verificáveis de cada família. `atributos` são os atributos data-ds esperados no elemento
 * (ou no seu descendente, quando `dentro` é true); `validarContrato(elemento)` devolve {ok, falhas}.
 * `estrutura` (D-PROD-690) são os seletores que a família sempre desenha (rótulo ligado ao campo, lista com estado,
 * título, cabeçalho de coluna): valem para as famílias que não têm marcação data-ds, sem pôr atributo novo na tela.
 * Não cria renderers paralelos. Consumido pelo Design Lab e pelas provas.
 * @typedef {{ id: string, familia: string, nome: string, dono: string, contrato: string, cobertura: string, atributos: Record<string,string>, estrutura: readonly string[], validarContrato: (elemento: Element|null) => {ok: boolean, falhas: string[]} }} ContratoDs
 */
/** @param {string} id @param {string} familia @param {string} nome @param {string} dono @param {string} contrato @param {string} cobertura @param {Record<string,string>} atributos @param {string[]} estrutura @returns {ContratoDs} */
const contrato = (id, familia, nome, dono, contrato, cobertura, atributos = {}, estrutura = []) => Object.freeze({
  id, familia, nome, dono, contrato, cobertura, atributos: Object.freeze(atributos), estrutura: Object.freeze(estrutura),
  validarContrato(elemento) {
    /** @type {string[]} */
    const falhas = [];
    if (!elemento) return { ok: false, falhas: ['elemento ausente'] };
    for (const [k, v] of Object.entries(atributos)) {
      const alvo = elemento.matches(`[${k}="${v}"]`) ? elemento : elemento.querySelector(`[${k}="${v}"]`);
      if (!alvo) falhas.push(t("common.ausente", "{{k}}=\"{{v}}\" ausente", { k, v }));
    }
    for (const seletor of estrutura) {
      if (!elemento.matches(seletor) && !elemento.querySelector(seletor)) falhas.push(`estrutura "${seletor}" ausente`);
    }
    return { ok: falhas.length === 0, falhas };
  },
});
export const CONTRATOS_DS = Object.freeze([
  contrato('button', 'acao', 'Botões', 'src/components/ui/button.jsx', 'ref, disabled, asChild, clique único; teclado Enter/Espaço', 'G4 pressão e cancelamento', { 'data-ds-interaction': 'button' }),
  contrato('base1-actions', 'acao', 'Ações Base1', 'src/components/cadastro/base1/Base1Ui.jsx', 'PillBtn / IconBtn preservam handlers, posições e classes', 'G4 pressão compartilhada', { 'data-ds-interaction': 'button' }),
  contrato('field', 'entrada', 'Campos', 'src/components/cadastro/base1/B1Field.jsx', 'rótulo, obrigatório, aria-invalid, descrição de erro', 'G3 preservado; Lab funcional', {}, ['label[for]']),
  contrato('select', 'entrada', 'Seletores', 'src/components/cadastro/base1/B1Select.jsx', 'mesmo valor/onChange; teclado, busca e fallback de bridge', 'G3 + seleção UIKit existente no host', {}, ['[role="combobox"][aria-expanded]']),
  contrato('switch', 'selecao', 'Interruptores', 'src/components/common/ChaveDoSistema.jsx', 'checked booleano, somente leitura, disabled, ação única', 'interruptor único (D-PROD-536), mesmo desenho e movimento em toda plataforma', { 'data-ds-interaction': 'switch' }),
  contrato('checkbox', 'selecao', 'Checkboxes', 'src/components/ui/checkbox.jsx', 'checked/indeterminate e onCheckedChange; teclado', 'G4 pressão; sem trocar renderer Radix', { 'data-ds-interaction': 'button' }),
  contrato('menu', 'superficie', 'Menus / popovers', 'src/components/ui/popover.jsx', 'foco, Escape, portal e âncora; conteúdo compartilhado', 'G4 duração central; menu UIKit existente no host', { 'data-ds-surface': 'overlay' }),
  contrato('dialog', 'superficie', 'Janelas / modais', 'src/components/ui/dialog.jsx', 'focus trap, Escape, devolução de foco e título', 'G4 duração central e Reduce Motion', { 'data-ds-surface': 'overlay' }),
  contrato('navigation', 'navegacao', 'Cabeçalhos / navegação', 'src/components/cadastro/base1/CadastroWorkspaceHeader.jsx', 'título, voltar e toolbar; destinos e permissões preservados', 'G3 preservado; barras UIKit existentes', {}, ['h1']),
  contrato('table', 'dados', 'Listas / tabelas / filtros', 'src/components/ui/table.jsx', 'semântica de tabela, seleção e busca sem escrita remota no Lab', 'G3 preservado; Lab funcional', {}, ['thead th', 'tbody']),
  contrato('field-ui', 'entrada', 'Input / Textarea (ui)', 'src/components/ui/input.jsx e textarea.jsx', 'só marcação data-ds; valor, onChange e classes .ds-campo intactos', 'G4 marcação; sem pressão (campo)', { 'data-ds-interaction': 'field' }),
  contrato('select-ui', 'entrada', 'Select (ui) — conteúdo', 'src/components/ui/select.jsx', 'só marcação data-ds na lista; lista do sistema no celular intacta', 'G4 duração central', { 'data-ds-surface': 'overlay' }),
  contrato('sheet', 'superficie', 'Sheet (ui)', 'src/components/ui/sheet.jsx', 'focus trap, Escape e título; marcação no overlay e no conteúdo', 'G4 duração central e Reduce Motion', { 'data-ds-surface': 'overlay' }),
  contrato('tooltip', 'superficie', 'Tooltip (ui)', 'src/components/ui/tooltip.jsx', 'só marcação data-ds no conteúdo', 'G4 duração central', { 'data-ds-surface': 'overlay' }),
  contrato('progress', 'estado', 'Estados / transições', 'src/components/ui/progress.jsx', 'carregando, erro, disabled; redução de movimento', 'G4 duração central', { 'data-ds-surface': 'progress' }),
]);
/** @param {string} id @param {Element|null} elemento */
export function validarContrato(id, elemento) {
  const c = CONTRATOS_DS.find((x) => x.id === id);
  return c ? c.validarContrato(elemento) : { ok: false, falhas: [`contrato ${id} desconhecido`] };
}
/** Mesma regra para as duas renderizações da chave. Sem onChange é leitura, nunca uma falsa interação. */
export function chavePodeMudar(disabled, onChange) {
  return !disabled && typeof onChange === 'function';
}

/** G4 e o motor legado não podem animar a mesma pressão. Não mexe na captura da âncora da janela.
 * @param {Element} elemento @param {Document} [doc] */
export function pressaoDsTemDono(elemento, doc = document) {
  return doc.documentElement.hasAttribute('data-ds-interacao-host') &&
    elemento.matches('[data-ds-interaction="button"],[data-ds-interaction="switch"]');
}
