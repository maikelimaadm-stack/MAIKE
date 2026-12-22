/**
 * D-PROD-491 — no celular, o menu "⋯" da lista, no modelo do iPhone.
 *
 * O que ficava na linha da busca (Registro/Tabela/Cards, o ⚡ "Mais opções" e o botão próprio da tela) vira um menu
 * só, no cabeçalho, ao lado da sincronização e do usuário. O menu é descrito uma vez, do jeito que o sistema o
 * desenha (seções, ✓ na forma de ver, símbolos): no iPhone ele é o menu do sistema (D-PROD-482); no site e no
 * Android o cabeçalho desenha o mesmo menu na página. A escolha volta para o mesmo código da lista.
 *
 * Não pergunta pela plataforma.
 */

import { SF_DO_ICONE_WEB, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

/** @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu} ItemDeMenu */

/**
 * As formas de ver a lista, na ordem do menu (o nome em português — o proprietário: "Tá tudo em inglês").
 * D-PROD-497: no celular os cartões são desenhados em linhas, e o menu chama a forma pelo que ela é: "Lista".
 */
export const FORMAS_DE_VER = Object.freeze([
  { valor: "table", get titulo() { return t("common.tabela", "Tabela"); }, simbolo: sfDaAcao("verTabela") },
  { valor: "cards", get titulo() { return t("navigation.lista", "Lista"); }, simbolo: sfDaAcao("verLista") },
  { valor: "record", get titulo() { return t("common.registro", "Registro"); }, simbolo: sfDaAcao("verRegistro") },
]);

/** O nome do item no menu do celular, quando é outro (D-PROD-497: os cartões do celular são a lista em linhas). */
export const ROTULO_NO_CELULAR = Object.freeze({
  get "card-fields"() { return t("common.camposDaLista", "Campos da lista"); },
});

/** O símbolo do sistema de cada item que a lista põe no menu (pela chave do item), da biblioteca única (D-PROD-565). */
export const SIMBOLO_DO_ITEM = Object.freeze({
  "attach-info": sfDaAcao("anexar"),
  "clear-filters": sfDaAcao("limparFiltros"),
  export: sfDaAcao("exportar"),
  print: sfDaAcao("imprimir"),
  cfg: sfDaAcao("colunas"),
  "card-fields": sfDaAcao("camposDaLista"),
});

/** O símbolo do sistema do ícone que a tela deu ao item (pelo nome do ícone da página), da biblioteca única. */
export const SIMBOLO_DO_ICONE_DO_ITEM = SF_DO_ICONE_WEB;

/**
 * @param {unknown} icone o ícone (elemento) que a tela deu ao item
 * @returns {string | undefined}
 */
function simboloDoIcone(icone) {
  const nome = /** @type {any} */ (icone)?.type?.displayName;
  return typeof nome === "string" ? SIMBOLO_DO_ICONE_DO_ITEM[/** @type {keyof typeof SIMBOLO_DO_ICONE_DO_ITEM} */ (nome)] : undefined;
}

/** As chaves que são da lista (o resto do menu são ações da tela). */
const DA_LISTA = new Set(["attach-info", "clear-filters", "export", "print", "cfg", "cards-layout", "card-fields"]);

/** Prefixos dos ids: a forma de ver, uma ação da tela, um item do menu da lista, uma ação dos marcados. */
export const PREFIXO = Object.freeze({ ver: "ver:", tela: "tela:", item: "item:", selecao: "sel:" });

/**
 * @typedef {object} AcaoDoMenu
 * @property {string} key
 * @property {string} label
 * @property {string} [simbolo] o símbolo do sistema (sem ele, o item vai sem ícone no iPhone)
 * @property {boolean} [disabled]
 * @property {string} [title] explica o item desativado
 * @property {boolean} [destrutivo] em vermelho (Excluir)
 */

/**
 * @param {Record<string, any> | undefined} item
 * @param {string} id
 * @returns {ItemDeMenu}
 */
function folha(item, id) {
  const simbolo =
    item?.simbolo || SIMBOLO_DO_ITEM[/** @type {keyof typeof SIMBOLO_DO_ITEM} */ (item?.key)] || simboloDoIcone(item?.icon);
  /** @type {ItemDeMenu} */
  const pronto = { id, titulo: String(ROTULO_NO_CELULAR[/** @type {keyof typeof ROTULO_NO_CELULAR} */ (item?.key)] ?? item?.label ?? "") };
  if (simbolo) pronto.simbolo = simbolo;
  if (item?.destrutivo) pronto.destrutivo = true;
  if (item?.disabled) {
    pronto.desativado = true;
    // O porquê do item desativado vai embaixo dele; o aviso longo dos Anexos (sem auditoria nativa) fica de fora.
    if (item.title && item.title !== item.label && item.key !== "attach-info") pronto.subtitulo = String(item.title);
  }
  return pronto;
}

/**
 * Monta o menu "⋯" da lista do celular.
 *
 * Seções, na ordem: "Ver como" (✓ na forma atual; só com duas formas ou mais), as ações da tela (o botão próprio
 * dela e os itens extras do menu) e as da lista (limpar filtros, exportar, imprimir, colunas ou campos da lista,
 * anexos). "Configurar colunas" só aparece na tabela e "Campos da lista" só na lista em linhas: no celular o menu
 * mostra o que vale para o que está na tela.
 *
 * @param {object} p
 * @param {string} [p.formaDeVer] a forma atual ("table", "cards" ou "record")
 * @param {{ record?: boolean, table?: boolean, cards?: boolean } | null} [p.formas] as formas que a tela tem (sem
 *   `onViewModeChange`, nenhuma: a seção não aparece)
 * @param {AcaoDoMenu[]} [p.acoesDaTela] o botão próprio da tela, descrito como item (ex.: "Cadastrar no mapa")
 * @param {Array<Record<string, any>>} [p.itens] os itens do menu da lista (`itensMenu` do chrome: extras da tela e os
 *   da lista, com `key`, `label`, `disabled`, `title`)
 * @param {AcaoDoMenu[]} [p.selecao] D-PROD-564: as ações dos marcados (Editar, Duplicar, Excluir…), no lugar da barra do
 *   modo de seleção — a primeira seção do menu, com o título da seleção ("2 selecionados")
 * @param {string} [p.tituloDaSelecao]
 * @returns {ItemDeMenu[]}
 */
export function itensDoMenuDaLista({ formaDeVer = "table", formas = null, acoesDaTela = [], itens = [], selecao = [], tituloDaSelecao = "" } = {}) {
  /** @type {ItemDeMenu[]} */
  const secoes = [];

  if (selecao?.length) {
    secoes.push({
      id: "secao:selecao",
      titulo: tituloDaSelecao,
      emLinha: true,
      filhos: selecao.map((a) => folha(a, `${PREFIXO.selecao}${a.key}`)),
    });
  }

  const disponiveis = formas ? FORMAS_DE_VER.filter((f) => formas[/** @type {"record"|"table"|"cards"} */ (f.valor)]) : [];
  if (disponiveis.length >= 2) {
    secoes.push({
      id: "secao:ver",
      titulo: t("navigation.verComo", "Ver como"),
      emLinha: true,
      filhos: disponiveis.map((f) => ({
        id: `${PREFIXO.ver}${f.valor}`,
        titulo: f.titulo,
        simbolo: f.simbolo,
        marcado: f.valor === formaDeVer,
      })),
    });
  }

  const daTela = [
    ...(acoesDaTela ?? []).map((a) => folha(a, `${PREFIXO.tela}${a.key}`)),
    ...(itens ?? []).filter((i) => !DA_LISTA.has(i.key)).map((i) => folha(i, `${PREFIXO.item}${i.key}`)),
  ];
  if (daTela.length) secoes.push({ id: "secao:tela", titulo: "", emLinha: true, filhos: daTela });

  const daLista = (itens ?? [])
    .filter((i) => DA_LISTA.has(i.key))
    .filter((i) => i.key !== "cards-layout")
    .filter((i) => (i.key === "cfg" ? formaDeVer === "table" : i.key === "card-fields" ? formaDeVer === "cards" : true))
    // Anexos desativado (sem auditoria nativa) vai por último: é só um aviso.
    .sort((a, b) => Number(a.key === "attach-info") - Number(b.key === "attach-info"))
    .map((i) => folha(i, `${PREFIXO.item}${i.key}`));
  if (daLista.length) secoes.push({ id: "secao:lista", titulo: "", emLinha: true, filhos: daLista });

  return secoes;
}

/**
 * D-PROD-564 — o "Mais opções" do computador no mesmo menu suspenso do celular: as ações da tela num grupo e as da
 * lista no outro, na ordem em que a tela as deu (no computador o item que não vale agora fica travado, com o porquê).
 * @param {Array<Record<string, any>>} itens
 * @returns {ItemDeMenu[]}
 */
export function itensDoMenuDoComputador(itens = []) {
  /** @type {ItemDeMenu[]} */
  const secoes = [];
  const daTela = (itens ?? []).filter((i) => !DA_LISTA.has(i.key)).map((i) => folhaDoComputador(i));
  if (daTela.length) secoes.push({ id: "secao:tela", titulo: "", emLinha: true, filhos: daTela });
  const daLista = (itens ?? []).filter((i) => DA_LISTA.has(i.key)).map((i) => folhaDoComputador(i));
  if (daLista.length) secoes.push({ id: "secao:lista", titulo: "", emLinha: true, filhos: daLista });
  return secoes;
}

/** @param {Record<string, any>} item @returns {ItemDeMenu} */
function folhaDoComputador(item) {
  const pronto = folha({ ...item, key: `#${item.key}` }, `${PREFIXO.item}${item.key}`);
  // O nome do computador (o do celular troca "Campos dos cartões" por "Campos da lista").
  pronto.titulo = String(item.label ?? "");
  const simbolo = item.simbolo || SIMBOLO_DO_ITEM[/** @type {keyof typeof SIMBOLO_DO_ITEM} */ (item.key)] || simboloDoIcone(item.icon);
  if (simbolo) pronto.simbolo = simbolo;
  if (item.disabled && item.title && item.title !== item.label) pronto.subtitulo = String(item.title);
  return pronto;
}

/**
 * A escolha no menu, de volta para quem sabe fazer.
 * @param {string} id
 * @param {{ aoVer?: (forma: string) => void, aoAcaoDaTela?: (key: string) => void, aoItem?: (key: string) => void,
 *   aoSelecao?: (key: string) => void }} alvo
 * @returns {boolean} se o id era do menu da lista
 */
export function escolherNoMenuDaLista(id, { aoVer, aoAcaoDaTela, aoItem, aoSelecao = undefined }) {
  if (typeof id !== "string") return false;
  if (id.startsWith(PREFIXO.selecao)) {
    aoSelecao?.(id.slice(PREFIXO.selecao.length));
    return true;
  }
  if (id.startsWith(PREFIXO.ver)) {
    aoVer?.(id.slice(PREFIXO.ver.length));
    return true;
  }
  if (id.startsWith(PREFIXO.tela)) {
    aoAcaoDaTela?.(id.slice(PREFIXO.tela.length));
    return true;
  }
  if (id.startsWith(PREFIXO.item)) {
    aoItem?.(id.slice(PREFIXO.item.length));
    return true;
  }
  return false;
}
