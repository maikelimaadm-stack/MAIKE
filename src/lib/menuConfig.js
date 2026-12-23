import { t } from "./i18n/estado.js";
import { TELA_DA_LIXEIRA } from "./permissions.js";
/**
 * menuConfig.js — SSOT de navegação do produto.
 *
 * Escopo: Pecuária — Mapa Geral + Manejo. Toda `url` aqui precisa existir em
 * `allowedPages` de `config/mapa-manejo-scope.json` (gate:product-scope).
 */
export const DEFAULT_MENU = [
  {
    id: "mapa",
    get title() { return t("common.mapa", "Mapa"); },
    icon: "Map",
    submenu: [
      { id: "pec-mapa-geral", get title() { return t("navigation.mapaGeral", "Mapa Geral"); }, url: "MapaGeral" },
      { id: "pec-mapa-cadastro", get title() { return t("navigation.cadastroDoMapa", "Cadastro do Mapa"); }, url: "MapaCadastro" },
    ],
  },
  {
    // D-PROD-564: as telas do dia a dia primeiro ("Rotina"), depois os cadastros.
    id: "manejo",
    get title() { return t("navigation.manejo", "Manejo"); },
    icon: "IconeGado",
    submenu: [
      { id: "pec-lotes", get title() { return t("navigation.entradaDeAnimais", "Entrada de animais"); }, url: "CadastroLotes", get secao() { return t("navigation.rotina", "Rotina"); } },
      // D-PROD-540 — Atividades: as lançadas de todos os pastos, com "+ Nova" (pasto → os quadros do pasto).
      { id: "pec-lancar-atividade", get title() { return t("navigation.atividades", "Atividades"); }, url: "LancarAtividade", get secao() { return t("navigation.rotina", "Rotina"); } },
      // ATIVIDADES-C — Processos: um modelo de processo aplicado nas áreas, com a data de início (o planejamento).
      { id: "pec-processos", get title() { return t("navigation.planejamento", "Planejamento"); }, url: "ProcessosArea", get secao() { return t("navigation.rotina", "Rotina"); } },
      { id: "pec-bebedouros", get title() { return t("navigation.bebedouros", "Bebedouros"); }, url: "Bebedouros", get secao() { return t("navigation.rotina", "Rotina"); } },
      { id: "pec-setores", get title() { return t("navigation.setores", "Setores"); }, url: "CadastroSetores", get secao() { return t("sync.cadastros", "Cadastros"); } },
      { id: "pec-categorias-manejo", get title() { return t("navigation.categoriasDeManejo", "Categorias de Manejo"); }, url: "CategoriasManejo", get secao() { return t("sync.cadastros", "Cadastros"); } },
      // D-PROD-188 — Estações da fazenda (tabela CADESTACOES).
      { id: "pec-estacoes", get title() { return t("common.estacoes", "Estações"); }, url: "Estacoes", get secao() { return t("sync.cadastros", "Cadastros"); } },
      // D-PROD-215 — Culturas (forrageiras e lavouras; tabela CADCULTURAS).
      { id: "pec-culturas", get title() { return t("navigation.culturas", "Culturas"); }, url: "Culturas", get secao() { return t("sync.cadastros", "Cadastros"); } },
      // D-PROD-189 — Curvas de Ganho de Peso (tabela CADCURVAGANHO).
      { id: "pec-curvas-ganho", get title() { return t("navigation.curvasDeGanho", "Curvas de Ganho"); }, url: "CurvasGanho", get secao() { return t("sync.cadastros", "Cadastros"); } },
      // D-PROD-203 — Formulações de suplemento (produto pronto ou batelada; tabela CADFORMULACAO).
      { id: "pec-formulacoes", get title() { return t("navigation.formulacoes", "Formulações"); }, url: "Formulacoes", get secao() { return t("sync.cadastros", "Cadastros"); } },
    ],
  },
  {
    // D-PROD-564: o estoque (a consulta primeiro) e, depois, o que descreve as atividades.
    id: "suporte-mapa",
    get title() { return t("navigation.suporteDoMapa", "Suporte do Mapa"); },
    icon: "Boxes",
    submenu: [
      // D-PROD-255 — Estoque (Saldo e Movimentos, só consulta).
      { id: "sup-estoque", get title() { return t("common.estoque", "Estoque"); }, url: "Estoque", get secao() { return t("common.estoque", "Estoque"); } },
      { id: "sup-produtos", get title() { return t("navigation.produtos", "Produtos"); }, url: "Produtos", get secao() { return t("common.estoque", "Estoque"); } },
      { id: "sup-locais", get title() { return t("navigation.locaisDeEstoque", "Locais de Estoque"); }, url: "LocaisEstoque", get secao() { return t("common.estoque", "Estoque"); } },
      { id: "sup-categorias", get title() { return t("navigation.categoriasDeProduto", "Categorias de Produto"); }, url: "Categorias", get secao() { return t("common.estoque", "Estoque"); } },
      { id: "sup-marcas", get title() { return t("navigation.marcas", "Marcas"); }, url: "Marcas", get secao() { return t("common.estoque", "Estoque"); } },
      { id: "sup-unidades", get title() { return t("navigation.unidadesDeMedida", "Unidades de Medida"); }, url: "UnidadesMedida", get secao() { return t("common.estoque", "Estoque"); } },
      // ATIVIDADES-A — id novo de propósito: as linhas antigas `sup-tipos-atividade` (D-PROD-383) continuam inertes.
      { id: "sup-tipos-de-atividade", get title() { return t("navigation.tiposDeAtividade", "Tipos de Atividade"); }, url: "TiposAtividade", get secao() { return t("navigation.atividades", "Atividades"); } },
      // ATIVIDADES-B — Modelos de processo (as etapas de um serviço), ao lado dos tipos de atividade.
      { id: "sup-modelos-de-processo", get title() { return t("navigation.modelosDeProcesso", "Modelos de Processo"); }, url: "ModelosProcesso", get secao() { return t("navigation.atividades", "Atividades"); } },
      { id: "sup-grupos-atividades", get title() { return t("navigation.gruposDeAtividades", "Grupos de Atividades"); }, url: "GruposAtividades", get secao() { return t("navigation.atividades", "Atividades"); } },
      { id: "sup-tipos-tarefa", get title() { return t("navigation.tiposDeTarefa", "Tipos de Tarefa"); }, url: "TiposTarefa", get secao() { return t("navigation.atividades", "Atividades"); } },
    ],
  },
  {
    // D-PROD-146 — Gestão Rural P1: cadastros. D-PROD-564: o lançamento (dia a dia) primeiro.
    id: "gestao-rural",
    get title() { return t("navigation.gestaoRural", "Gestão Rural"); },
    icon: "Banknote",
    submenu: [
      // D-PROD-155 — Gestão Rural P3-01: Central Única de Lançamentos (documento gerencial nativo).
      { id: "ges-lancamentos-financeiros", get title() { return t("navigation.lancamentosFinanceiros", "Lançamentos Financeiros"); }, url: "LancamentosFinanceiros", get secao() { return t("navigation.rotina", "Rotina"); } },
      { id: "ges-parceiros", get title() { return t("navigation.parceiros", "Parceiros"); }, url: "Parceiros", get secao() { return t("sync.cadastros", "Cadastros"); } },
      { id: "ges-centros-custo", get title() { return t("navigation.centrosDeCusto", "Centros de Custo"); }, url: "CentrosCusto", get secao() { return t("sync.cadastros", "Cadastros"); } },
      { id: "ges-centros-resultado", get title() { return t("navigation.centrosDeResultado", "Centros de Resultado"); }, url: "CentrosResultado", get secao() { return t("sync.cadastros", "Cadastros"); } },
      // D-PROD-153 — Gestão Rural P2: catálogo gerencial (não é plano de contas nem lançamento).
      { id: "ges-naturezas-financeiras", get title() { return t("navigation.naturezasFinanceiras", "Naturezas Financeiras"); }, url: "NaturezasFinanceiras", get secao() { return t("sync.cadastros", "Cadastros"); } },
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
    get title() { return t("common.patrimonioEFrota", "Patrimônio e Frota"); },
    icon: "Truck",
    submenu: [
      { id: "pat-abastecimentos", get title() { return t("navigation.abastecimentos", "Abastecimentos"); }, url: "Abastecimentos" },
      { id: "pat-bens-patrimoniais", get title() { return t("navigation.bensPatrimoniais", "Bens Patrimoniais"); }, url: "BensPatrimoniais" },
    ],
  },
  {
    id: "administracao",
    get title() { return t("common.administracao", "Administração"); },
    icon: "Settings",
    submenu: [
      // D-PROD-729: em grupos como os outros módulos. Os ids e as urls não mudam (as permissões continuam iguais).
      { id: "adm-empresa", get title() { return t("navigation.empresas", "Empresas"); }, url: "Empresa", get secao() { return t("sync.cadastros", "Cadastros"); } },
      { id: "adm-configuracoes", get title() { return t("navigation.mapaEIcones", "Mapa e ícones"); }, url: "ConfiguracoesGerais", get secao() { return t("sync.cadastros", "Cadastros"); } },
      { id: "adm-usuarios", get title() { return t("navigation.usuarios", "Usuários"); }, url: "Usuarios", get secao() { return t("navigation.acesso", "Acesso"); } },
      { id: "adm-permissoes", get title() { return t("navigation.permissoes", "Permissões"); }, url: "Permissoes", get secao() { return t("navigation.acesso", "Acesso"); } },
      { id: "adm-mak-studio", title: "MAK Studio", url: "MakStudio", get secao() { return t("navigation.construir", "Construir"); } },
      // D-PROD-735 — Lixeira: aparece para quem pode excluir alguma coisa (`TELA_DA_LIXEIRA`, sem permissão própria).
      { id: TELA_DA_LIXEIRA, get title() { return t("navigation.lixeira", "Lixeira"); }, url: "Lixeira", get secao() { return t("navigation.excluidos", "Excluídos"); } },
    ],
  },
];

/**
 * Telas que só o administrador da fazenda vê no menu e abre (D-PROD-77). O
 * backend já recusa as ações (403); aqui elas nem aparecem para os demais.
 */
export const PAGINAS_SO_ADMINISTRADOR = Object.freeze(['adm-usuarios', 'adm-permissoes', 'adm-configuracoes', 'adm-mak-studio']);

/** D-PROD-743 — a tela de criar módulos: além do administrador, só quem o servidor ligou (`mak_studio` na sessão). */
export const PAGINA_DO_STUDIO = 'adm-mak-studio';

/** D-PROD-744 — os módulos criados no MAK Studio: um grupo do menu, só com os que o servidor diz que a pessoa usa. */
export const MODULOS_CRIADOS = 'modulos-criados';
export const PAGINA_DE_MODULO_CRIADO = 'ModuloCriado';
/** @param {string} id */
export const urlDoModuloCriado = (id) => `${PAGINA_DE_MODULO_CRIADO}?m=${encodeURIComponent(id)}`;
/** D-PROD-812 — o início de um aplicativo. @param {string} id */
export const urlDoAplicativo = (id) => `${PAGINA_DE_MODULO_CRIADO}?a=${encodeURIComponent(id)}`;
/** O que está aberto, pelo endereço da tela. @param {URLSearchParams} p @returns {string|null} */
export const urlDoCriado = (p) => { const [m, a] = [p.get('m'), p.get('a')]; return m ? urlDoModuloCriado(m) : a ? urlDoAplicativo(a) : null; };
/** @param {unknown} idDaTela */
export const ehModuloCriado = (idDaTela) => String(idDaTela ?? '').startsWith(`${MODULOS_CRIADOS}:`);
/**
 * O menu com o grupo "Módulos criados" antes da Administração; sem módulo nenhum, o menu é o de sempre. Com aplicativo junto, cada um tem o seu
 * título: os dois costumam ter o mesmo nome.
 * @param {any[]} menu @param {ReadonlyArray<{ id: string, tipo?: string, documento: { nome: string, nome_plural?: string } }>|undefined} modulos
 */
export const comModulosCriados = (menu, modulos) => {
  if (!modulos?.length) return menu;
  const temAplicativo = modulos.some((m) => m.tipo === 'aplicativo');
  const telas = modulos.map((m) => {
    const app = m.tipo === 'aplicativo';
    return {
      app, id: `${MODULOS_CRIADOS}:${m.id}`, title: m.documento.nome_plural || m.documento.nome, url: app ? urlDoAplicativo(m.id) : urlDoModuloCriado(m.id),
      ...(temAplicativo ? { get secao() { return app ? t("navigation.aplicativos", "Aplicativos") : t("common.modulos", "Módulos"); } } : {}),
    };
  }).sort((a, b) => Number(b.app) - Number(a.app) || a.title.localeCompare(b.title));
  const grupo = { id: MODULOS_CRIADOS, get title() { return t("navigation.modulosCriados", "Módulos criados"); }, icon: 'Blocks', submenu: telas };
  const antes = menu.findIndex((x) => x.id === 'administracao');
  return antes < 0 ? [...menu, grupo] : [...menu.slice(0, antes), grupo, ...menu.slice(antes)];
};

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
    get title() { return t("navigation.chatDoMakIa", "Chat do MAK IA"); },
    icon: 'Sparkles',
    moduleId: PERMISSAO_CHAT_MAK_IA.modulo,
    moduleTitle: 'MAK IA',
    soVisualizar: true,
  }],
});

/**
 * E-03: as tarefas vivem dentro do Mapa Geral e não têm item de menu; a permissão entra só na tela de Permissões, com as
 * ações que o servidor confere (`tarefaPermissoes.js`). Sem concessão automática. Mesmo id do servidor (`TELAS.GESTAO_TAREFAS`).
 */
const MODULO_PERMISSAO_TAREFAS = Object.freeze({
  id: 'gestao-tarefas',
  get title() { return t("navigation.tarefas", "Tarefas"); },
  icon: 'ListChecks',
  pages: [{
    id: 'gt-lancamentos',
    get title() { return t("navigation.gestaoDeTarefas", "Gestão de tarefas"); },
    icon: 'ListChecks',
    moduleId: 'gestao-tarefas',
    get moduleTitle() { return t("navigation.tarefas", "Tarefas"); },
    acoes: ['novo', 'editar', 'excluir'],
  }],
});

/** Módulos da tela de Permissões: os do menu e as permissões sem tela (D-PROD-595). */
export const getPermissionModules = (menuItems = DEFAULT_MENU) => [
  // O MAK Studio não se libera por aqui: é do administrador, e só quando o servidor o liga (D-PROD-743). A lixeira segue a
  // permissão de excluir de cada tela: não há o que marcar para ela (D-PROD-735).
  ...getMenuModules(menuItems).map((modulo) => ({ ...modulo, pages: modulo.pages.filter((/** @type {{ id: string }} */ tela) => ![PAGINA_DO_STUDIO, TELA_DA_LIXEIRA].includes(tela.id)) })),
  MODULO_PERMISSAO_TAREFAS,
  MODULO_PERMISSAO_MAK_IA,
];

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
    categoria: page.moduleTitle || t("inventory.geral", "Geral"),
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
