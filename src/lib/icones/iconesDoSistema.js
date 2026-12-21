/**
 * D-PROD-565 — a biblioteca de ícones do MAIKE: um lugar só que liga cada conceito ao seu ícone.
 *
 * Regra (do proprietário: "o ícone tem que condizer com o que realmente é"):
 *  - Ícone só em três lugares: os MÓDULOS do menu principal (um por módulo), as AÇÕES padrão (sempre o mesmo ícone
 *    em todo o sistema) e os STATUS. Telas e submenus vão só com texto.
 *  - Web e Android: Lucide (o que vem com o shadcn). iPhone: SF Symbols (o nome em `sf`). O mesmo conceito tem o
 *    mesmo desenho nos dois (R14/R15/R16).
 *  - Tela nova não inventa ícone: usa o do módulo ou o da ação daqui. Conceito novo entra aqui primeiro.
 *  - `sf: null` = o iPhone não tem símbolo que condiz (o gado): o app usa o ícone da página e nunca um parecido.
 *
 * Regras completas: `docs/engineering/ICONES.md`.
 */
import {
  Lock,
  ArrowLeft,
  ArrowLeftRight,
  CirclePause,
  Package,
  Fuel,
  NotebookPen,
  Route,
  Wrench,
  Banknote,
  CircleUser,
  Droplet,
  Fence,
  Boxes,
  Building2,
  CalendarX,
  Check,
  ChevronLeft,
  CircleCheck,
  CircleHelp,
  Clock,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Columns3,
  Copy,
  Download,
  Ellipsis,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Filter,
  FilterX,
  Hand,
  House,
  LayoutGrid,
  List,
  ListChecks,
  ListPlus,
  LoaderCircle,
  LogOut,
  Map as IconeMapa,
  MapPinned,
  MoveHorizontal,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings,
  Settings2,
  SunMoon,
  Table2,
  Tag,
  Trash2,
  TriangleAlert,
  Truck,
  Upload,
  X,
  ArrowDown,
  ArrowDownAZ,
  ArrowLeftToLine,
  ArrowRightFromLine,
  ArrowUp,
  ArrowUpDown,
  ArrowUpZA,
  Bookmark,
  Calendar,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  ChevronUp,
  ChevronsDown,
  ChevronsLeft,
  ChevronsRight,
  CircleAlert,
  CircleX,
  GripVertical,
  ListFilter,
  ListX,
  PanelLeft,
  RotateCcw,
  Scaling,
  SearchX,
  Zap,
  Ruler,
  LocateFixed,
  CalendarCheck,
  ClipboardList,
  History,
  Sprout,
} from "lucide-react";
import IconeGado from "@/lib/icones/IconeGado";

/** @typedef {{ rotulo: string, web: any, sf: string | null }} ConceitoDeIcone */

/** Os módulos do menu principal (pelo `id` do `menuConfig`). Um ícone por módulo, nenhum repetido. */
export const ICONE_DO_MODULO = Object.freeze({
  mapa: { rotulo: "Mapa", web: IconeMapa, sf: "map" },
  manejo: { rotulo: "Manejo (os animais)", web: IconeGado, sf: null },
  "suporte-mapa": { rotulo: "Suporte do Mapa (estoque e cadastros de apoio)", web: Boxes, sf: "shippingbox" },
  "gestao-rural": { rotulo: "Gestão Rural (o financeiro)", web: Banknote, sf: "banknote" },
  patrimonio: { rotulo: "Patrimônio e Frota", web: Truck, sf: "truck.box" },
  administracao: { rotulo: "Administração", web: Settings, sf: "gearshape" },
});

/** As ações padrão: o mesmo ícone em todo o sistema. */
export const ICONE_DA_ACAO = Object.freeze({
  inicio: { rotulo: "Início", web: House, sf: "house" },
  novo: { rotulo: "Novo", web: Plus, sf: "plus" },
  salvar: { rotulo: "Salvar / confirmar", web: Check, sf: "checkmark" },
  editar: { rotulo: "Editar", web: Pencil, sf: "pencil" },
  duplicar: { rotulo: "Duplicar", web: Copy, sf: "doc.on.doc" },
  excluir: { rotulo: "Excluir", web: Trash2, sf: "trash" },
  fechar: { rotulo: "Fechar / cancelar", web: X, sf: "xmark" },
  voltar: { rotulo: "Voltar", web: ChevronLeft, sf: "chevron.left" },
  buscar: { rotulo: "Buscar", web: Search, sf: "magnifyingglass" },
  filtrar: { rotulo: "Filtrar", web: Filter, sf: "line.3.horizontal.decrease.circle" },
  limparFiltros: { rotulo: "Limpar filtros", web: FilterX, sf: "xmark.circle" },
  maisOpcoes: { rotulo: "Mais opções", web: Ellipsis, sf: "ellipsis" },
  anexar: { rotulo: "Anexos", web: Paperclip, sf: "paperclip" },
  exportar: { rotulo: "Exportar", web: Download, sf: "square.and.arrow.down" },
  importar: { rotulo: "Importar", web: Upload, sf: "square.and.arrow.up" },
  planilha: { rotulo: "Planilha", web: FileSpreadsheet, sf: "arrow.down.doc" },
  imprimir: { rotulo: "Imprimir", web: Printer, sf: "printer" },
  atualizar: { rotulo: "Atualizar", web: RefreshCw, sf: "arrow.clockwise" },
  colunas: { rotulo: "Colunas", web: Columns3, sf: "rectangle.split.3x1" },
  camposDaLista: { rotulo: "Campos da lista", web: ListChecks, sf: "checklist" },
  configurar: { rotulo: "Configurar", web: Settings2, sf: "gearshape" },
  verNoMapa: { rotulo: "Ver no mapa", web: MapPinned, sf: "mappin.and.ellipse" },
  mapa: { rotulo: "Mapa", web: IconeMapa, sf: "map" },
  adicionarNaLista: { rotulo: "Adicionar na lista", web: ListPlus, sf: "text.badge.plus" },
  ajustarColuna: { rotulo: "Ajustar a largura", web: MoveHorizontal, sf: "arrow.left.and.right" },
  fixarColuna: { rotulo: "Fixar", web: Pin, sf: "pin" },
  visualizacao: { rotulo: "Visualização", web: Eye, sf: "eye" },
  // D-PROD-602: as ações do mapa no celular (a régua no "+" e o centralizar em 2 toques).
  medirDistancia: { rotulo: "Medir distância", web: Ruler, sf: "ruler" },
  centralizarEmMim: { rotulo: "Centralizar na minha localização", web: LocateFixed, sf: "location" },
  ocultarColuna: { rotulo: "Ocultar", web: EyeOff, sf: "eye.slash" },
  verTabela: { rotulo: "Ver em tabela", web: Table2, sf: "tablecells" },
  verLista: { rotulo: "Ver em lista", web: List, sf: "list.bullet" },
  verRegistro: { rotulo: "Ver o registro", web: FileText, sf: "doc.text" },
  modulos: { rotulo: "Módulos", web: LayoutGrid, sf: "square.grid.2x2" },
  trocarEmpresa: { rotulo: "Trocar empresa", web: Building2, sf: "building.2" },
  sincronizar: { rotulo: "Sincronização", web: CloudDownload, sf: "icloud.and.arrow.down" },
  tema: { rotulo: "Tema", web: SunMoon, sf: "circle.lefthalf.filled" },
  sair: { rotulo: "Sair", web: LogOut, sf: "rectangle.portrait.and.arrow.right" },
  privacidade: { rotulo: "Privacidade", web: Hand, sf: "hand.raised" },
  ajuda: { rotulo: "Ajuda e suporte", web: CircleHelp, sf: "questionmark.circle" },
  conta: { rotulo: "Minha conta", web: CircleUser, sf: "person.crop.circle" },
  // Os quadros da máquina no serviço (diário da máquina), como os Manejos do lote.
  diaDaMaquina: { rotulo: "Lançar o dia", web: NotebookPen, sf: "square.and.pencil" },
  deslocamento: { rotulo: "Deslocamento", web: Route, sf: "point.topleft.down.to.point.bottomright.curvepath" },
  trocarImplemento: { rotulo: "Trocar implemento", web: ArrowLeftRight, sf: "arrow.left.arrow.right" },
  parada: { rotulo: "Parada ou problema", web: CirclePause, sf: "pause.circle" },
  abastecimento: { rotulo: "Abastecimento", web: Fuel, sf: "fuelpump" },
  manutencao: { rotulo: "Manutenção", web: Wrench, sf: "wrench.and.screwdriver" },
  insumos: { rotulo: "Insumos", web: Package, sf: "shippingbox" },
  // D-PROD-568 (item 14): a marca do grupo (etiqueta), separada do "Editar Informação".
  identificador: { rotulo: "Identificador (marca do grupo)", web: Tag, sf: "tag" },
  // D-PROD-568 (item 12): o relógio do campo de hora (como o calendário do campo de data).
  escolherHora: { rotulo: "Escolher a hora", web: Clock, sf: "clock" },
  // D-PROD-570 (item 14): as ações das peças do cadastro Base1 (o desenho de sempre, agora daqui).
  escolherData: { rotulo: "Escolher a data", web: Calendar, sf: "calendar" },
  limparBusca: { rotulo: "Limpar a pesquisa", web: SearchX, sf: "xmark.circle" },
  mostrarFiltros: { rotulo: "Mostrar a faixa de filtros", web: ListPlus, sf: "text.badge.plus" },
  recolherFiltros: { rotulo: "Recolher a faixa de filtros", web: ListX, sf: "text.badge.xmark" },
  carregarMais: { rotulo: "Carregar mais registros", web: ChevronsDown, sf: "arrow.down.circle" },
  verCartoes: { rotulo: "Ver em cartões", web: LayoutGrid, sf: "square.grid.2x2" },
  layoutDosCartoes: { rotulo: "Layout dos cartões", web: LayoutGrid, sf: "square.grid.2x2" },
  autoAjustarColuna: { rotulo: "Auto ajustar a coluna", web: Scaling, sf: "arrow.up.left.and.arrow.down.right" },
  congelarColunas: { rotulo: "Congelar colunas", web: PanelLeft, sf: "sidebar.left" },
  restaurarPadrao: { rotulo: "Restaurar o padrão", web: RotateCcw, sf: "arrow.counterclockwise" },
  acoesRapidas: { rotulo: "Ações rápidas da linha", web: Zap, sf: "bolt" },
  recolherPainel: { rotulo: "Recolher o painel", web: ArrowLeftToLine, sf: "arrow.left.to.line" },
  abrirPainel: { rotulo: "Abrir o painel", web: ArrowRightFromLine, sf: "arrow.right.to.line" },
  ordenar: { rotulo: "Ordenar", web: ArrowUpDown, sf: "arrow.up.arrow.down" },
  ordenarCrescente: { rotulo: "Ordem crescente", web: ArrowUp, sf: "arrow.up" },
  ordenarDecrescente: { rotulo: "Ordem decrescente", web: ArrowDown, sf: "arrow.down" },
  ordenarAZ: { rotulo: "Ordenar de A a Z", web: ArrowDownAZ, sf: "arrow.down" },
  ordenarZA: { rotulo: "Ordenar de Z a A", web: ArrowUpZA, sf: "arrow.up" },
  // As atividades do pasto: a lista de atividades, o histórico, a etapa do planejamento e a atividade lançada.
  listaDeAtividades: { rotulo: "Lista de atividades", web: ClipboardList, sf: "list.clipboard" },
  historico: { rotulo: "Histórico", web: History, sf: "clock.arrow.circlepath" },
  etapaPlanejada: { rotulo: "Etapa do planejamento", web: CalendarCheck, sf: "calendar.badge.checkmark" },
  atividadeLancada: { rotulo: "Atividade lançada", web: Sprout, sf: "leaf" },
});

/** Os status: sempre o mesmo ícone (e a cor vem do tom, não do ícone). */
export const ICONE_DO_STATUS = Object.freeze({
  sincronizado: { rotulo: "Sincronizado / feito", web: CircleCheck, sf: "checkmark.circle" },
  enviando: { rotulo: "Enviando", web: CloudUpload, sf: "icloud.and.arrow.up" },
  sincronizando: { rotulo: "Sincronizando", web: LoaderCircle, sf: "arrow.triangle.2.circlepath" },
  semInternet: { rotulo: "Sem internet", web: CloudOff, sf: "icloud.slash" },
  erro: { rotulo: "Erro / atenção", web: TriangleAlert, sf: "exclamationmark.triangle" },
  vencido: { rotulo: "Vencido", web: CalendarX, sf: "calendar.badge.exclamationmark" },
  pendente: { rotulo: "Pendente", web: Clock, sf: "clock" },
  // D-PROD-570 (item 14): o aviso embaixo do campo com erro.
  campoInvalido: { rotulo: "Campo com erro", web: CircleAlert, sf: "exclamationmark.circle" },
  // Modelo Base1 do celular: a linha que não dá para mudar (o cadeado ao lado do nome).
  travado: { rotulo: "Travado (não dá para mudar)", web: Lock, sf: "lock" },
});

/**
 * D-PROD-570 (item 14) — as peças dos próprios controles (não são ícone de tela): a seta que abre a lista, o ✓ da
 * opção escolhida, anterior/seguinte, primeiro/último, a alça de arrastar, o ✕ dentro do campo. No iPhone o controle
 * do sistema já desenha a sua; aqui fica o desenho da web/Android e o símbolo que condiz.
 */
export const ICONE_DO_CONTROLE = Object.freeze({
  marcado: { rotulo: "Opção escolhida (✓)", web: Check, sf: "checkmark" },
  setaAbaixo: { rotulo: "Abrir a lista / descer", web: ChevronDown, sf: "chevron.down" },
  // Modelo de linhas do Base1: o campo que abre o menu de escolha (as duas setinhas).
  escolher: { rotulo: "Abrir o menu de escolha", web: ChevronsUpDown, sf: "chevron.up.chevron.down" },
  setaAcima: { rotulo: "Subir", web: ChevronUp, sf: "chevron.up" },
  anterior: { rotulo: "Anterior", web: ChevronLeft, sf: "chevron.left" },
  seguinte: { rotulo: "Seguinte / abrir", web: ChevronRight, sf: "chevron.right" },
  primeiro: { rotulo: "Primeiro", web: ChevronsLeft, sf: "chevron.left.2" },
  ultimo: { rotulo: "Último", web: ChevronsRight, sf: "chevron.right.2" },
  arrastar: { rotulo: "Arrastar para reordenar", web: GripVertical, sf: "line.3.horizontal" },
  limparCampo: { rotulo: "Limpar o campo", web: CircleX, sf: "xmark.circle.fill" },
  regraDoFiltro: { rotulo: "Regra do filtro", web: ListFilter, sf: "line.3.horizontal.decrease" },
  // Modelo Base1 do celular (D-PROD-653): o sinal do que fazer no campo, à direita do valor.
  digitar: { rotulo: "Campo de digitar", web: Pencil, sf: "pencil" },
  data: { rotulo: "Campo de data", web: Calendar, sf: "calendar" },
  hora: { rotulo: "Campo de hora", web: Clock, sf: "clock" },
  marcaDoRegistro: { rotulo: "Marca do registro aberto", web: Bookmark, sf: "bookmark" },
});

/**
 * As abas da barra de baixo do celular (e a barra do sistema no iPhone), pelo `id` da aba. Barra de abas pede ícone
 * (padrão Apple): cada aba é um destino fixo e usa o desenho do que ela abre.
 */
export const ICONE_DA_ABA = Object.freeze({
  inicio: { rotulo: "Início", web: House, sf: "house" },
  "pec-mapa-geral": { rotulo: "Mapa", web: IconeMapa, sf: "map" },
  __modulos: { rotulo: "Módulos", web: LayoutGrid, sf: "square.grid.2x2" },
  "pec-lotes": { rotulo: "Entradas (os lotes no pasto, a cerca)", web: Fence, sf: "rectangle.split.3x1" },
  "pec-bebedouros": { rotulo: "Bebedouros (a água)", web: Droplet, sf: "drop" },
});

/** Ícones antigos que ainda aparecem em algum botão e são lidos como o conceito (o iPhone mostra o símbolo dele). */
const LIDOS_COMO = /** @type {ConceitoDeIcone[]} */ ([{ rotulo: "Voltar (seta antiga)", web: ArrowLeft, sf: "chevron.left" }]);

/** Todos os conceitos, para os mapas derivados abaixo (a ordem decide quando dois usam o mesmo desenho). */
const TODOS = /** @type {ConceitoDeIcone[]} */ ([
  ...Object.values(ICONE_DO_MODULO),
  ...Object.values(ICONE_DA_ACAO),
  ...Object.values(ICONE_DO_STATUS),
  ...Object.values(ICONE_DA_ABA),
  ...Object.values(ICONE_DO_CONTROLE),
  ...LIDOS_COMO,
]);

/** O nome do componente (como o Lucide o chama: `Map`, `MapPinned`…). */
export const nomeDoIcone = (/** @type {any} */ c) => String(c?.displayName || c?.render?.displayName || c?.name || "");

/** A classe que o Lucide põe no `<svg>` (`lucide-map-pinned`), pelo nome do componente. */
export const classeDoIcone = (/** @type {any} */ c) =>
  `lucide-${nomeDoIcone(c)
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Za-z])([0-9])/g, "$1-$2")
    .toLowerCase()}`;

/** Ícone da web de um símbolo do iPhone (o menu desenhado na página usa o nome do símbolo). O primeiro que aparece. */
export const ICONE_WEB_DO_SF = Object.freeze(
  TODOS.reduce((mapa, c) => {
    if (c.sf && !mapa[c.sf]) mapa[c.sf] = c.web;
    return mapa;
  }, /** @type {Record<string, any>} */ ({})),
);

/** Símbolo do iPhone pelo nome do componente da web (o primeiro conceito que usa o componente). */
export const SF_DO_ICONE_WEB = Object.freeze(
  TODOS.reduce((mapa, c) => {
    const nome = nomeDoIcone(c.web);
    if (c.sf && nome && !mapa[nome]) mapa[nome] = c.sf;
    return mapa;
  }, /** @type {Record<string, string>} */ ({})),
);

/** Símbolo do iPhone pela classe do `<svg>` (`lucide-x` → `xmark`), para o cabeçalho nativo ler o botão da página. */
export const SF_DA_CLASSE = Object.freeze(
  TODOS.reduce((mapa, c) => {
    const classe = classeDoIcone(c.web);
    if (c.sf && !mapa[classe]) mapa[classe] = c.sf;
    return mapa;
  }, /** @type {Record<string, string>} */ ({})),
);

/** Ícone (web) de um módulo pelo id; sem ícone próprio, nenhum. */
export const iconeWebDoModulo = (/** @type {string | null | undefined} */ id) =>
  (id && ICONE_DO_MODULO[/** @type {keyof typeof ICONE_DO_MODULO} */ (id)]?.web) || null;
/** Símbolo (iPhone) de uma ação. */
export const sfDaAcao = (/** @type {keyof typeof ICONE_DA_ACAO} */ acao) => ICONE_DA_ACAO[acao]?.sf ?? null;
/** Ícone (web) de uma ação. */
export const iconeDaAcao = (/** @type {keyof typeof ICONE_DA_ACAO} */ acao) => ICONE_DA_ACAO[acao]?.web ?? null;
/** Símbolo (iPhone) de uma aba pelo id; sem ele, um círculo neutro. */
export const sfDaAba = (/** @type {string} */ id) => ICONE_DA_ABA[/** @type {keyof typeof ICONE_DA_ABA} */ (id)]?.sf || "circle";
/** Ícone (web) de um status. */
export const iconeDoStatus = (/** @type {keyof typeof ICONE_DO_STATUS} */ status) => ICONE_DO_STATUS[status]?.web ?? null;

