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
  FlaskConical,
  Fuel,
  MessageCircle,
  NotebookPen,
  Route,
  Undo2,
  Redo2,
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
  Languages,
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
  Blocks,
  Camera,
  MapPin,
  UserCheck,
  Link,
} from "lucide-react";
import IconeGado from "@/lib/icones/IconeGado";
import { t } from "@/lib/i18n";

/** @typedef {{ rotulo: string, web: any, sf: string | null }} ConceitoDeIcone */

/** Os módulos do menu principal (pelo `id` do `menuConfig`). Um ícone por módulo, nenhum repetido. */
export const ICONE_DO_MODULO = Object.freeze({
  mapa: { get rotulo() { return t("common.mapa", "Mapa"); }, web: IconeMapa, sf: "map" },
  manejo: { get rotulo() { return t("common.manejoOsAnimais", "Manejo (os animais)"); }, web: IconeGado, sf: null },
  "suporte-mapa": { get rotulo() { return t("common.suporteDoMapaEstoqueECadastrosDe", "Suporte do Mapa (estoque e cadastros de apoio)"); }, web: Boxes, sf: "shippingbox" },
  "gestao-rural": { get rotulo() { return t("common.gestaoRuralOFinanceiro", "Gestão Rural (o financeiro)"); }, web: Banknote, sf: "banknote" },
  patrimonio: { get rotulo() { return t("common.patrimonioEFrota", "Patrimônio e Frota"); }, web: Truck, sf: "truck.box" },
  "modulos-criados": { get rotulo() { return t("navigation.modulosCriados", "Módulos criados"); }, web: Blocks, sf: "puzzlepiece.extension" },
  administracao: { get rotulo() { return t("common.administracao", "Administração"); }, web: Settings, sf: "gearshape" },
});

/** As ações padrão: o mesmo ícone em todo o sistema. */
export const ICONE_DA_ACAO = Object.freeze({
  inicio: { get rotulo() { return t("common.inicio", "Início"); }, web: House, sf: "house" },
  novo: { get rotulo() { return t("common.novo", "Novo"); }, web: Plus, sf: "plus" },
  salvar: { get rotulo() { return t("common.salvarConfirmar", "Salvar / confirmar"); }, web: Check, sf: "checkmark" },
  editar: { get rotulo() { return t("common.editar", "Editar"); }, web: Pencil, sf: "pencil" },
  duplicar: { get rotulo() { return t("common.duplicar", "Duplicar"); }, web: Copy, sf: "doc.on.doc" },
  excluir: { get rotulo() { return t("common.excluir", "Excluir"); }, web: Trash2, sf: "trash" },
  // D-PROD-771: o que usa este registro (e por isso ele não pode ser excluído).
  vinculos: { get rotulo() { return t("common.vinculos", "Vínculos"); }, web: Link, sf: "link" },
  fechar: { get rotulo() { return t("common.fecharCancelar", "Fechar / cancelar"); }, web: X, sf: "xmark" },
  voltar: { get rotulo() { return t("common.voltar", "Voltar"); }, web: ChevronLeft, sf: "chevron.left" },
  buscar: { get rotulo() { return t("common.buscar2", "Buscar"); }, web: Search, sf: "magnifyingglass" },
  filtrar: { get rotulo() { return t("common.filtrar", "Filtrar"); }, web: Filter, sf: "line.3.horizontal.decrease.circle" },
  limparFiltros: { get rotulo() { return t("common.limparFiltros", "Limpar filtros"); }, web: FilterX, sf: "xmark.circle" },
  maisOpcoes: { get rotulo() { return t("common.maisOpcoes", "Mais opções"); }, web: Ellipsis, sf: "ellipsis" },
  anexar: { get rotulo() { return t("common.anexos", "Anexos"); }, web: Paperclip, sf: "paperclip" },
  exportar: { get rotulo() { return t("common.exportar", "Exportar"); }, web: Download, sf: "square.and.arrow.down" },
  importar: { get rotulo() { return t("common.importar", "Importar"); }, web: Upload, sf: "square.and.arrow.up" },
  planilha: { get rotulo() { return t("common.planilha", "Planilha"); }, web: FileSpreadsheet, sf: "arrow.down.doc" },
  imprimir: { get rotulo() { return t("common.imprimir", "Imprimir"); }, web: Printer, sf: "printer" },
  atualizar: { get rotulo() { return t("common.atualizar", "Atualizar"); }, web: RefreshCw, sf: "arrow.clockwise" },
  colunas: { get rotulo() { return t("common.colunas", "Colunas"); }, web: Columns3, sf: "rectangle.split.3x1" },
  camposDaLista: { get rotulo() { return t("common.camposDaLista", "Campos da lista"); }, web: ListChecks, sf: "checklist" },
  configurar: { get rotulo() { return t("common.configurar", "Configurar"); }, web: Settings2, sf: "gearshape" },
  verNoMapa: { get rotulo() { return t("common.verNoMapa", "Ver no mapa"); }, web: MapPinned, sf: "mappin.and.ellipse" },
  mapa: { get rotulo() { return t("common.mapa", "Mapa"); }, web: IconeMapa, sf: "map" },
  adicionarNaLista: { get rotulo() { return t("common.adicionarNaLista", "Adicionar na lista"); }, web: ListPlus, sf: "text.badge.plus" },
  ajustarColuna: { get rotulo() { return t("common.ajustarALargura", "Ajustar a largura"); }, web: MoveHorizontal, sf: "arrow.left.and.right" },
  fixarColuna: { get rotulo() { return t("common.fixar", "Fixar"); }, web: Pin, sf: "pin" },
  visualizacao: { get rotulo() { return t("common.visualizacao", "Visualização"); }, web: Eye, sf: "eye" },
  // D-PROD-602: as ações do mapa no celular (a régua no "+" e o centralizar em 2 toques).
  medirDistancia: { get rotulo() { return t("common.medirDistanciaEArea", "Medir distância e área"); }, web: Ruler, sf: "ruler" },
  centralizarEmMim: { get rotulo() { return t("common.centralizarNaMinhaLocalizacao", "Centralizar na minha localização"); }, web: LocateFixed, sf: "location" },
  ocultarColuna: { get rotulo() { return t("common.ocultar", "Ocultar"); }, web: EyeOff, sf: "eye.slash" },
  verTabela: { get rotulo() { return t("common.verEmTabela", "Ver em tabela"); }, web: Table2, sf: "tablecells" },
  verLista: { get rotulo() { return t("common.verEmLista", "Ver em lista"); }, web: List, sf: "list.bullet" },
  verRegistro: { get rotulo() { return t("common.verORegistro", "Ver o registro"); }, web: FileText, sf: "doc.text" },
  modulos: { get rotulo() { return t("common.modulos", "Módulos"); }, web: LayoutGrid, sf: "square.grid.2x2" },
  trocarEmpresa: { get rotulo() { return t("common.trocarEmpresa", "Trocar empresa"); }, web: Building2, sf: "building.2" },
  sincronizar: { get rotulo() { return t("common.sincronizacao", "Sincronização"); }, web: CloudDownload, sf: "icloud.and.arrow.down" },
  tema: { get rotulo() { return t("common.tema", "Tema"); }, web: SunMoon, sf: "circle.lefthalf.filled" },
  sair: { get rotulo() { return t("common.sair", "Sair"); }, web: LogOut, sf: "rectangle.portrait.and.arrow.right" },
  idioma: { get rotulo() { return t("common.idiomaERegiao", "Idioma e região"); }, web: Languages, sf: "globe" },
  privacidade: { get rotulo() { return t("common.privacidade", "Privacidade"); }, web: Hand, sf: "hand.raised" },
  ajuda: { get rotulo() { return t("common.ajudaESuporte", "Ajuda e suporte"); }, web: CircleHelp, sf: "questionmark.circle" },
  conta: { get rotulo() { return t("common.minhaConta", "Minha conta"); }, web: CircleUser, sf: "person.crop.circle" },
  // Os quadros da máquina no serviço (diário da máquina), como os Manejos do lote.
  diaDaMaquina: { get rotulo() { return t("common.lancarODia", "Lançar o dia"); }, web: NotebookPen, sf: "square.and.pencil" },
  deslocamento: { get rotulo() { return t("common.deslocamento", "Deslocamento"); }, web: Route, sf: "point.topleft.down.to.point.bottomright.curvepath" },
  trocarImplemento: { get rotulo() { return t("common.trocarImplemento", "Trocar implemento"); }, web: ArrowLeftRight, sf: "arrow.left.arrow.right" },
  parada: { get rotulo() { return t("common.paradaOuProblema", "Parada ou problema"); }, web: CirclePause, sf: "pause.circle" },
  abastecimento: { get rotulo() { return t("common.abastecimento", "Abastecimento"); }, web: Fuel, sf: "fuelpump" },
  manutencao: { get rotulo() { return t("common.manutencao", "Manutenção"); }, web: Wrench, sf: "wrench.and.screwdriver" },
  insumos: { get rotulo() { return t("common.insumos", "Insumos"); }, web: Package, sf: "shippingbox" },
  // D-PROD-568 (item 14): a marca do grupo (etiqueta), separada do "Editar Informação".
  identificador: { get rotulo() { return t("common.identificadorMarcaDoGrupo", "Identificador (marca do grupo)"); }, web: Tag, sf: "tag" },
  // D-PROD-568 (item 12): o relógio do campo de hora (como o calendário do campo de data).
  escolherHora: { get rotulo() { return t("common.escolherAHora", "Escolher a hora"); }, web: Clock, sf: "clock" },
  // D-PROD-570 (item 14): as ações das peças do cadastro Base1 (o desenho de sempre, agora daqui).
  escolherData: { get rotulo() { return t("common.escolherAData", "Escolher a data"); }, web: Calendar, sf: "calendar" },
  limparBusca: { get rotulo() { return t("common.limparAPesquisa", "Limpar a pesquisa"); }, web: SearchX, sf: "xmark.circle" },
  mostrarFiltros: { get rotulo() { return t("common.mostrarAFaixaDeFiltros", "Mostrar a faixa de filtros"); }, web: ListPlus, sf: "text.badge.plus" },
  recolherFiltros: { get rotulo() { return t("common.recolherAFaixaDeFiltros", "Recolher a faixa de filtros"); }, web: ListX, sf: "text.badge.xmark" },
  carregarMais: { get rotulo() { return t("common.carregarMaisRegistros", "Carregar mais registros"); }, web: ChevronsDown, sf: "arrow.down.circle" },
  verCartoes: { get rotulo() { return t("common.verEmCartoes", "Ver em cartões"); }, web: LayoutGrid, sf: "square.grid.2x2" },
  layoutDosCartoes: { get rotulo() { return t("common.layoutDosCartoes", "Layout dos cartões"); }, web: LayoutGrid, sf: "square.grid.2x2" },
  autoAjustarColuna: { get rotulo() { return t("common.autoAjustarAColuna", "Auto ajustar a coluna"); }, web: Scaling, sf: "arrow.up.left.and.arrow.down.right" },
  congelarColunas: { get rotulo() { return t("common.congelarColunas", "Congelar colunas"); }, web: PanelLeft, sf: "sidebar.left" },
  restaurarPadrao: { get rotulo() { return t("common.restaurarOPadrao", "Restaurar o padrão"); }, web: RotateCcw, sf: "arrow.counterclockwise" },
  // D-PROD-735: trazer de volta o que foi excluído (a lixeira).
  restaurar: { get rotulo() { return t("common.restaurar", "Restaurar"); }, web: Undo2, sf: "arrow.uturn.backward" },
  acoesRapidas: { get rotulo() { return t("common.acoesRapidasDaLinha", "Ações rápidas da linha"); }, web: Zap, sf: "bolt" },
  recolherPainel: { get rotulo() { return t("common.recolherOPainel", "Recolher o painel"); }, web: ArrowLeftToLine, sf: "arrow.left.to.line" },
  abrirPainel: { get rotulo() { return t("common.abrirOPainel", "Abrir o painel"); }, web: ArrowRightFromLine, sf: "arrow.right.to.line" },
  ordenar: { get rotulo() { return t("common.ordenar", "Ordenar"); }, web: ArrowUpDown, sf: "arrow.up.arrow.down" },
  ordenarCrescente: { get rotulo() { return t("common.ordemCrescente", "Ordem crescente"); }, web: ArrowUp, sf: "arrow.up" },
  ordenarDecrescente: { get rotulo() { return t("common.ordemDecrescente", "Ordem decrescente"); }, web: ArrowDown, sf: "arrow.down" },
  ordenarAZ: { get rotulo() { return t("common.ordenarDeAAZ", "Ordenar de A a Z"); }, web: ArrowDownAZ, sf: "arrow.down" },
  ordenarZA: { get rotulo() { return t("common.ordenarDeZAA", "Ordenar de Z a A"); }, web: ArrowUpZA, sf: "arrow.up" },
  // As atividades do pasto: a lista de atividades, o histórico, a etapa do planejamento e a atividade lançada.
  listaDeAtividades: { get rotulo() { return t("common.listaDeAtividades", "Lista de atividades"); }, web: ClipboardList, sf: "list.clipboard" },
  historico: { get rotulo() { return t("common.historico", "Histórico"); }, web: History, sf: "clock.arrow.circlepath" },
  etapaPlanejada: { get rotulo() { return t("common.etapaDoPlanejamento", "Etapa do planejamento"); }, web: CalendarCheck, sf: "calendar.badge.checkmark" },
  // D-PROD-743: o MAK Studio.
  testar: { get rotulo() { return t("studio.testar", "Testar"); }, web: FlaskConical, sf: "testtube.2" },
  publicar: { get rotulo() { return t("studio.publicar", "Publicar"); }, web: Upload, sf: "square.and.arrow.up" },
  criarPelaConversa: { get rotulo() { return t("studio.criarPelaConversa", "Criar pela conversa"); }, web: MessageCircle, sf: "bubble.left" },
  camposNumCadastro: { get rotulo() { return t("studio.camposNumCadastro", "Campos num cadastro"); }, web: ListPlus, sf: "text.badge.plus" },
  desfazer: { get rotulo() { return t("maps.desfazer", "Desfazer"); }, web: Undo2, sf: "arrow.uturn.backward" },
  refazer: { get rotulo() { return t("studio.refazer", "Refazer"); }, web: Redo2, sf: "arrow.uturn.forward" },
  usarModelo: { get rotulo() { return t("studio.usarUmModeloPronto", "Usar um modelo pronto"); }, web: Copy, sf: "doc.on.doc" },
  // D-PROD-744: usar um módulo criado — a foto, a posição do aparelho e quem aprova.
  tirarFoto: { get rotulo() { return t("studio.tirarOuEscolherFoto", "Tirar ou escolher foto"); }, web: Camera, sf: "camera" },
  marcarPosicao: { get rotulo() { return t("studio.marcarPosicao", "Marcar a posição"); }, web: MapPin, sf: "mappin" },
  aprovar: { get rotulo() { return t("studio.aprovar", "Aprovar"); }, web: UserCheck, sf: "person.crop.circle.badge.checkmark" },
  atividadeLancada: { get rotulo() { return t("common.atividadeLancada", "Atividade lançada"); }, web: Sprout, sf: "leaf" },
});

/** Os status: sempre o mesmo ícone (e a cor vem do tom, não do ícone). */
export const ICONE_DO_STATUS = Object.freeze({
  sincronizado: { get rotulo() { return t("common.sincronizadoFeito", "Sincronizado / feito"); }, web: CircleCheck, sf: "checkmark.circle" },
  enviando: { get rotulo() { return t("common.enviando", "Enviando"); }, web: CloudUpload, sf: "icloud.and.arrow.up" },
  sincronizando: { get rotulo() { return t("common.sincronizando", "Sincronizando"); }, web: LoaderCircle, sf: "arrow.triangle.2.circlepath" },
  semInternet: { get rotulo() { return t("common.semInternet", "Sem internet"); }, web: CloudOff, sf: "icloud.slash" },
  erro: { get rotulo() { return t("common.erroAtencao", "Erro / atenção"); }, web: TriangleAlert, sf: "exclamationmark.triangle" },
  vencido: { get rotulo() { return t("common.vencido", "Vencido"); }, web: CalendarX, sf: "calendar.badge.exclamationmark" },
  pendente: { get rotulo() { return t("common.pendente", "Pendente"); }, web: Clock, sf: "clock" },
  // D-PROD-570 (item 14): o aviso embaixo do campo com erro.
  campoInvalido: { get rotulo() { return t("common.campoComErro", "Campo com erro"); }, web: CircleAlert, sf: "exclamationmark.circle" },
  // Modelo Base1 do celular: a linha que não dá para mudar (o cadeado ao lado do nome).
  travado: { get rotulo() { return t("common.travadoNaoDaParaMudar", "Travado (não dá para mudar)"); }, web: Lock, sf: "lock" },
});

/**
 * D-PROD-570 (item 14) — as peças dos próprios controles (não são ícone de tela): a seta que abre a lista, o ✓ da
 * opção escolhida, anterior/seguinte, primeiro/último, a alça de arrastar, o ✕ dentro do campo. No iPhone o controle
 * do sistema já desenha a sua; aqui fica o desenho da web/Android e o símbolo que condiz.
 */
export const ICONE_DO_CONTROLE = Object.freeze({
  marcado: { get rotulo() { return t("common.opcaoEscolhida", "Opção escolhida (✓)"); }, web: Check, sf: "checkmark" },
  setaAbaixo: { get rotulo() { return t("common.abrirAListaDescer", "Abrir a lista / descer"); }, web: ChevronDown, sf: "chevron.down" },
  // Modelo de linhas do Base1: o campo que abre o menu de escolha (as duas setinhas).
  escolher: { get rotulo() { return t("common.abrirOMenuDeEscolha", "Abrir o menu de escolha"); }, web: ChevronsUpDown, sf: "chevron.up.chevron.down" },
  setaAcima: { get rotulo() { return t("common.subir", "Subir"); }, web: ChevronUp, sf: "chevron.up" },
  anterior: { get rotulo() { return t("common.anterior", "Anterior"); }, web: ChevronLeft, sf: "chevron.left" },
  seguinte: { get rotulo() { return t("common.seguinteAbrir", "Seguinte / abrir"); }, web: ChevronRight, sf: "chevron.right" },
  primeiro: { get rotulo() { return t("common.primeiro", "Primeiro"); }, web: ChevronsLeft, sf: "chevron.left.2" },
  ultimo: { get rotulo() { return t("common.ultimo", "Último"); }, web: ChevronsRight, sf: "chevron.right.2" },
  arrastar: { get rotulo() { return t("common.arrastarParaReordenar", "Arrastar para reordenar"); }, web: GripVertical, sf: "line.3.horizontal" },
  limparCampo: { get rotulo() { return t("common.limparOCampo", "Limpar o campo"); }, web: CircleX, sf: "xmark.circle.fill" },
  regraDoFiltro: { get rotulo() { return t("common.regraDoFiltro", "Regra do filtro"); }, web: ListFilter, sf: "line.3.horizontal.decrease" },
  marcaDoRegistro: { get rotulo() { return t("common.marcaDoRegistroAberto", "Marca do registro aberto"); }, web: Bookmark, sf: "bookmark" },
});

/**
 * As abas da barra de baixo do celular (e a barra do sistema no iPhone), pelo `id` da aba. Barra de abas pede ícone
 * (padrão Apple): cada aba é um destino fixo e usa o desenho do que ela abre.
 */
export const ICONE_DA_ABA = Object.freeze({
  inicio: { get rotulo() { return t("common.inicio", "Início"); }, web: House, sf: "house" },
  "pec-mapa-geral": { get rotulo() { return t("common.mapa", "Mapa"); }, web: IconeMapa, sf: "map" },
  __modulos: { get rotulo() { return t("common.modulos", "Módulos"); }, web: LayoutGrid, sf: "square.grid.2x2" },
  "pec-lotes": { get rotulo() { return t("common.entradasOsLotesNoPastoACerca", "Entradas (os lotes no pasto, a cerca)"); }, web: Fence, sf: "rectangle.split.3x1" },
  "pec-bebedouros": { get rotulo() { return t("common.bebedourosAAgua", "Bebedouros (a água)"); }, web: Droplet, sf: "drop" },
});

/** Ícones antigos que ainda aparecem em algum botão e são lidos como o conceito (o iPhone mostra o símbolo dele). */
const LIDOS_COMO = /** @type {ConceitoDeIcone[]} */ ([{ get rotulo() { return t("common.voltarSetaAntiga", "Voltar (seta antiga)"); }, web: ArrowLeft, sf: "chevron.left" }]);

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

