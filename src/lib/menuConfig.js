/**
 * menuConfig.js — SSOT de navegação do produto.
 *
 * Escopo: Pecuária — Mapa Geral + Manejo. Toda `url` aqui precisa existir em
 * `allowedPages` de `config/mapa-manejo-scope.json` (gate:product-scope).
 */
export const DEFAULT_MENU = [
  {
    id: "mapa",
    title: "Mapa",
    icon: "Map",
    submenu: [
      { id: "pec-mapa-geral", title: "Mapa Geral", url: "MapaGeral" },
      { id: "pec-mapa-cadastro", title: "Cadastro do Mapa", url: "MapaCadastro" },
    ],
  },
  {
    // D-PROD-564: as telas do dia a dia primeiro ("Rotina"), depois os cadastros.
    id: "manejo",
    title: "Manejo",
    icon: "IconeGado",
    submenu: [
      { id: "pec-lotes", title: "Entrada de animais", url: "CadastroLotes", secao: "Rotina" },
      // D-PROD-540 — Atividades: as lançadas de todos os pastos, com "+ Nova" (pasto → os quadros do pasto).
      { id: "pec-lancar-atividade", title: "Atividades", url: "LancarAtividade", secao: "Rotina" },
      // ATIVIDADES-C — Processos: um modelo de processo aplicado nas áreas, com a data de início (o planejamento).
      { id: "pec-processos", title: "Planejamento", url: "ProcessosArea", secao: "Rotina" },
      { id: "pec-bebedouros", title: "Bebedouros", url: "Bebedouros", secao: "Rotina" },
      { id: "pec-setores", title: "Setores", url: "CadastroSetores", secao: "Cadastros" },
      { id: "pec-categorias-manejo", title: "Categorias de Manejo", url: "CategoriasManejo", secao: "Cadastros" },
      // D-PROD-188 — Estações da fazenda (tabela CADESTACOES).
      { id: "pec-estacoes", title: "Estações", url: "Estacoes", secao: "Cadastros" },
      // D-PROD-215 — Culturas (forrageiras e lavouras; tabela CADCULTURAS).
      { id: "pec-culturas", title: "Culturas", url: "Culturas", secao: "Cadastros" },
      // D-PROD-189 — Curvas de Ganho de Peso (tabela CADCURVAGANHO).
      { id: "pec-curvas-ganho", title: "Curvas de Ganho", url: "CurvasGanho", secao: "Cadastros" },
      // D-PROD-203 — Formulações de suplemento (produto pronto ou batelada; tabela CADFORMULACAO).
      { id: "pec-formulacoes", title: "Formulações", url: "Formulacoes", secao: "Cadastros" },
    ],
  },
  {
    // D-PROD-564: o estoque (a consulta primeiro) e, depois, o que descreve as atividades.
    id: "suporte-mapa",
    title: "Suporte do Mapa",
    icon: "Boxes",
    submenu: [
      // D-PROD-255 — Estoque (Saldo e Movimentos, só consulta).
      { id: "sup-estoque", title: "Estoque", url: "Estoque", secao: "Estoque" },
      { id: "sup-produtos", title: "Produtos", url: "Produtos", secao: "Estoque" },
      { id: "sup-locais", title: "Locais de Estoque", url: "LocaisEstoque", secao: "Estoque" },
      { id: "sup-categorias", title: "Categorias de Produto", url: "Categorias", secao: "Estoque" },
      { id: "sup-marcas", title: "Marcas", url: "Marcas", secao: "Estoque" },
      { id: "sup-unidades", title: "Unidades de Medida", url: "UnidadesMedida", secao: "Estoque" },
      // ATIVIDADES-A — id novo de propósito: as linhas antigas `sup-tipos-atividade` (D-PROD-383) continuam inertes.
      { id: "sup-tipos-de-atividade", title: "Tipos de Atividade", url: "TiposAtividade", secao: "Atividades" },
      // ATIVIDADES-B — Modelos de processo (as etapas de um serviço), ao lado dos tipos de atividade.
      { id: "sup-modelos-de-processo", title: "Modelos de Processo", url: "ModelosProcesso", secao: "Atividades" },
      { id: "sup-grupos-atividades", title: "Grupos de Atividades", url: "GruposAtividades", secao: "Atividades" },
      { id: "sup-tipos-tarefa", title: "Tipos de Tarefa", url: "TiposTarefa", secao: "Atividades" },
    ],
  },
  {
    // D-PROD-146 — Gestão Rural P1: cadastros. D-PROD-564: o lançamento (dia a dia) primeiro.
    id: "gestao-rural",
    title: "Gestão Rural",
    icon: "Banknote",
    submenu: [
      // D-PROD-155 — Gestão Rural P3-01: Central Única de Lançamentos (documento gerencial nativo).
      { id: "ges-lancamentos-financeiros", title: "Lançamentos Financeiros", url: "LancamentosFinanceiros", secao: "Rotina" },
      { id: "ges-parceiros", title: "Parceiros", url: "Parceiros", secao: "Cadastros" },
      { id: "ges-centros-custo", title: "Centros de Custo", url: "CentrosCusto", secao: "Cadastros" },
      { id: "ges-centros-resultado", title: "Centros de Resultado", url: "CentrosResultado", secao: "Cadastros" },
      // D-PROD-153 — Gestão Rural P2: catálogo gerencial (não é plano de contas nem lançamento).
      { id: "ges-naturezas-financeiras", title: "Naturezas Financeiras", url: "NaturezasFinanceiras", secao: "Cadastros" },
    ],
  },
  {
    // D-PROD-157 — Patrimônio e Frota P1-01: cadastros e inventário. Catálogos são do tenant; bens, da empresa.
    // D-PROD-159 — P1-02: abastecimentos e consumo da frota (sem manutenção nem financeiro).
    // D-PROD-162 — só Bens Patrimoniais (famílias, tipos e os Produtos aceitos pelos tanques
    // ficam DENTRO do cadastro do bem) e Abastecimentos (baixa exata na unidade do Produto, L ou KG).
    // D-PROD-169 — sem família na tela ("Tipo de bem" + Tipo); Produtos aceitos em L, KG ou SACO (SACO abastece em kg).
    // D-PROD-564: o abastecimento (dia a dia) primeiro.
    id: "patrimonio",
    title: "Patrimônio e Frota",
    icon: "Truck",
    submenu: [
      { id: "pat-abastecimentos", title: "Abastecimentos", url: "Abastecimentos" },
      { id: "pat-bens-patrimoniais", title: "Bens Patrimoniais", url: "BensPatrimoniais" },
    ],
  },
  {
    id: "administracao",
    title: "Administração",
    icon: "Settings",
    submenu: [
      { id: "adm-empresa", title: "Empresa", url: "Empresa" },
      { id: "adm-usuarios", title: "Usuários", url: "Usuarios" },
      { id: "adm-permissoes", title: "Permissões", url: "Permissoes" },
      { id: "adm-configuracoes", title: "Configurações Gerais", url: "ConfiguracoesGerais" },
    ],
  },
];

/**
 * Telas que só o administrador da fazenda vê no menu e abre (D-PROD-77). O
 * backend já recusa as ações (403); aqui elas nem aparecem para os demais.
 */
export const PAGINAS_SO_ADMINISTRADOR = Object.freeze(['adm-usuarios', 'adm-permissoes', 'adm-configuracoes']);

/**
 * D-PROD-595 — chat do MAK IA como permissão. Não é tela do menu (não aparece no menu lateral nem no do
 * celular); só entra na tela de Permissões, com uma única opção (`visualizar` = usar o chat). Sem concessão
 * automática: o administrador da fazenda usa; os demais só depois que ele liberar. Mesmo id no servidor
 * (`TELAS.MAK_IA_CHAT`).
 */
export const PERMISSAO_CHAT_MAK_IA = Object.freeze({ modulo: 'mak-ia', tela: 'mak-ia-chat' });

const MODULO_PERMISSAO_MAK_IA = Object.freeze({
  id: PERMISSAO_CHAT_MAK_IA.modulo,
  title: 'MAK IA',
  icon: 'Sparkles',
  pages: [{
    id: PERMISSAO_CHAT_MAK_IA.tela,
    title: 'Chat do MAK IA',
    icon: 'Sparkles',
    moduleId: PERMISSAO_CHAT_MAK_IA.modulo,
    moduleTitle: 'MAK IA',
    soVisualizar: true,
  }],
});

/** Módulos da tela de Permissões: os do menu e as permissões sem tela (D-PROD-595). */
export const getPermissionModules = (menuItems = DEFAULT_MENU) => [...getMenuModules(menuItems), MODULO_PERMISSAO_MAK_IA];

/** @param {any[]} [menuItems] */
export const flattenMenuPages = (menuItems = DEFAULT_MENU) => {
  const pages = [];

  /** @param {any[]} items @param {{ id: string, title: string, icon?: string } | null} [parentModule] */
  const traverse = (items, parentModule = null) => {
    items.forEach((item) => {
      const moduleRef = parentModule || { id: item.id, title: item.title, icon: item.icon };

      if (item.url) {
        pages.push({
          id: item.id,
          title: item.title,
          url: item.url,
          icon: item.icon || moduleRef.icon,
          moduleId: moduleRef.id,
          moduleTitle: moduleRef.title,
        });
      }

      if (item.submenu?.length) {
        traverse(item.submenu, { id: item.id, title: item.title, icon: item.icon });
      }
    });
  };

  traverse(menuItems);
  return pages;
};

export const getAllPages = (menuItems = DEFAULT_MENU) =>
  flattenMenuPages(menuItems).map((page) => ({
    id: page.id,
    title: page.title,
    url: page.url,
    categoria: page.moduleTitle || "Geral",
  }));

export const findMenuItemByUrl = (menuItems = DEFAULT_MENU, url = "") =>
  flattenMenuPages(menuItems).find((item) => item.url === url);

export const getMenuModules = (menuItems = DEFAULT_MENU) =>
  menuItems.map((item) => ({
    id: item.id,
    title: item.title,
    icon: item.icon,
    pages: flattenMenuPages(item.submenu?.length ? item.submenu : [item]).map((page) => ({
      ...page,
      moduleId: item.id,
      moduleTitle: item.title,
      icon: page.icon || item.icon,
    })),
  }));

/**
 * D-PROD-564 — as telas de um módulo em grupos pelo `secao` opcional ("Rotina", "Cadastros"), na ordem do menu.
 * Tela sem `secao` fica num grupo sem título. Só o desenho (menu lateral e Módulos do celular) usa: permissões,
 * busca e `flattenMenuPages` ignoram o campo.
 * @template {{ secao?: string }} T
 * @param {T[]} telas
 * @returns {{ titulo: string, telas: T[] }[]}
 */
export function gruposDeTelas(telas = []) {
  /** @type {{ titulo: string, telas: T[] }[]} */
  const grupos = [];
  for (const tela of telas) {
    const titulo = tela.secao || "";
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.titulo === titulo) ultimo.telas.push(tela);
    else grupos.push({ titulo, telas: [tela] });
  }
  return grupos;
}
