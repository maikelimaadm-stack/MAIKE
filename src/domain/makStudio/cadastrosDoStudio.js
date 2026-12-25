/**
 * D-PROD-749 — os cadastros do MAIKE cujas telas já mostram os campos criados no MAK Studio, e os lançamentos (D-PROD-875). Cada um
 * entra aqui junto com a tela dele, para ninguém criar um campo que não teria onde aparecer.
 */
import { t } from '@/lib/i18n';

/** @type {ReadonlyArray<{ alvo: string, pagina: string, nome: string }>} `pagina`: a do menu */
export const CADASTROS_DO_STUDIO = Object.freeze([
  { alvo: 'produto', pagina: 'Produtos', get nome() { return t('navigation.produtos', 'Produtos'); } },
  { alvo: 'bem_patrimonial', pagina: 'BensPatrimoniais', get nome() { return t('navigation.bensPatrimoniais', 'Bens Patrimoniais'); } },
  { alvo: 'parceiro', pagina: 'Parceiros', get nome() { return t('navigation.parceiros', 'Parceiros'); } },
  { alvo: 'setor', pagina: 'CadastroSetores', get nome() { return t('navigation.setores', 'Setores'); } },
  { alvo: 'local_estoque', pagina: 'LocaisEstoque', get nome() { return t('navigation.locaisDeEstoque', 'Locais de Estoque'); } },
  { alvo: 'abastecimento', pagina: 'Abastecimentos', get nome() { return t('navigation.abastecimentos', 'Abastecimentos'); } },
  { alvo: 'atividade', pagina: 'LancarAtividade', get nome() { return t('activities.atividades', 'Atividades'); } },
  { alvo: 'entrada_animais', pagina: 'CadastroLotes', get nome() { return t('navigation.entradaDeAnimais', 'Entrada de animais'); } },
]);
/** @param {string|null|undefined} alvo */
export const cadastroDoStudio = (alvo) => CADASTROS_DO_STUDIO.find((c) => c.alvo === alvo) ?? null;
