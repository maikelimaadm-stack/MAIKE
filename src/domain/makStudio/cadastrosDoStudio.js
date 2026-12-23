/**
 * D-PROD-749 — os cadastros do MAIKE cujas telas já mostram os campos criados no MAK Studio. O servidor aceita cinco; cada um
 * entra aqui junto com a tela dele, para ninguém criar um campo que não teria onde aparecer.
 */
import { t } from '@/lib/i18n';

/** @type {ReadonlyArray<{ alvo: string, pagina: string, nome: string }>} `pagina`: a do menu */
export const CADASTROS_DO_STUDIO = Object.freeze([
  { alvo: 'produto', pagina: 'Produtos', get nome() { return t('navigation.produtos', 'Produtos'); } },
  { alvo: 'bem_patrimonial', pagina: 'BensPatrimoniais', get nome() { return t('navigation.bensPatrimoniais', 'Bens Patrimoniais'); } },
]);
/** @param {string|null|undefined} alvo */
export const cadastroDoStudio = (alvo) => CADASTROS_DO_STUDIO.find((c) => c.alvo === alvo) ?? null;
