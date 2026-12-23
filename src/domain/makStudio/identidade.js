/** MAK Studio (D-PROD-811) — a categoria e o ícone de um módulo ou aplicativo, como a pessoa os escolhe. */
import { ICONE_DO_MODULO } from '@/lib/icones/iconesDoSistema';
import { t } from '@/lib/i18n';
import { CATEGORIAS } from '../../../compartilhado/makStudio/catalogo.js';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';

/** @type {Record<string, string>} */
export const ROTULO_DA_CATEGORIA = {
  get operacao() { return t('studio.categoriaOperacao', 'Operação'); },
  get estoque() { return t('studio.categoriaEstoque', 'Estoque'); },
  get financeiro() { return t('studio.categoriaFinanceiro', 'Financeiro'); },
  get maquinas() { return t('studio.categoriaMaquinas', 'Máquinas'); },
  get pessoas() { return t('studio.categoriaPessoas', 'Pessoas'); },
  get seguranca() { return t('studio.categoriaSeguranca', 'Segurança'); },
  get outros() { return t('studio.categoriaOutros', 'Outros'); },
};
export const opcoesDeCategoria = () => Object.keys(CATEGORIAS).map((value) => ({ value, label: ROTULO_DA_CATEGORIA[value] ?? value }));

/** O que o desenho mostra; o nome dele no sistema é o do módulo que já o usa. @type {Record<string, string>} */
const DESENHO = {
  get mapa() { return t('studio.iconeMapa', 'Mapa'); }, get manejo() { return t('studio.iconeGado', 'Gado'); }, get 'suporte-mapa'() { return t('studio.iconeCaixas', 'Caixas'); },
  get 'gestao-rural'() { return t('studio.iconeDinheiro', 'Dinheiro'); }, get patrimonio() { return t('studio.iconeCaminhao', 'Caminhão'); }, get administracao() { return t('studio.iconeEngrenagem', 'Engrenagem'); },
};
/** Os ícones do catálogo, com o desenho de cada um. @returns {Array<{ id: string, rotulo: string, Icone: any }>} */
export const iconesParaEscolher = () => CATALOGO_DO_MAIKE.icones.map((id) => ({ id, rotulo: DESENHO[id] ?? id, Icone: /** @type {any} */ (ICONE_DO_MODULO)[id].web }));
