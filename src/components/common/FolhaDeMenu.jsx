import React from "react";
import {
  Building2,
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  CloudDownload,
  Columns3,
  Download,
  FileText,
  FilterX,
  Hand,
  LayoutGrid,
  List,
  ListChecks,
  ListPlus,
  LogOut,
  Map as IconeMapa,
  MapPinned,
  Paperclip,
  Printer,
  Search,
  Settings,
  SunMoon,
  Table2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import MobileSheet from "@/components/common/MobileSheet";
import MenuPresoAoCampo, { useMenuPresoAoCampo } from "@/components/common/MenuPresoAoCampo";

/**
 * D-PROD-495 — o menu do celular é uma folha só, no modelo do Design System: cor cheia (sem vidro), as linhas em
 * grupos, o ícone à esquerda e o ✓, o valor ou a setinha à direita. Vale para o que abre ao tocar no usuário, no "⋯"
 * da tela e nas ações: no app do iPhone, no Android e no site no celular, a mesma folha.
 *
 * O menu chega descrito do jeito que as telas já o descrevem (`ItemDeMenu`): seções em linha, ✓, subtítulo, símbolo,
 * destrutivo e desativado.
 *
 * D-PROD-529 — a linha também pode trazer `avatar` (a letra de quem está na conta, no lugar do ícone: a linha do
 * perfil, no alto da folha da conta) e `centro` (o texto no meio da linha, sem ícone: o "Sair" sozinho no último
 * grupo). Os ícones são de uma cor só: o desenho no tom do texto, sobre o fundo cinza claro.
 *
 * D-PROD-537 — `ficaAberta`: a linha não fecha a folha ao tocar (a página pública abre no navegador interno do sistema
 * por cima dela, e fechar o navegador volta a esta folha).
 *
 * D-PROD-564 — `suspenso`: a linha abre um menu suspenso preso a ela (no app do iPhone, o pop-up do sistema; no resto,
 * o da página — `MenuPresoAoCampo`), com o ✓ na opção atual, sem trocar de folha. A folha fica aberta e a escolha
 * chega em `aoEscolher` com o id da opção (ex.: "Trocar empresa" e "Tema" da folha da conta).
 *
 * @typedef {{ titulo?: string, opcoes: { id: string, rotulo: string, desativada?: boolean }[], marcado?: string | null }} SuspensoDaLinha
 * @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu & { valor?: string, abre?: boolean, avatar?: string, centro?: boolean, ficaAberta?: boolean, suspenso?: SuspensoDaLinha }} ItemDaFolha
 */

/** O ícone da página de cada símbolo que os menus usam (o item que a tela deu com ícone usa o dela). */
export const ICONE_DO_SIMBOLO = Object.freeze({
  tablecells: Table2,
  "square.grid.2x2": LayoutGrid,
  "list.bullet": List,
  "doc.text": FileText,
  "xmark.circle": FilterX,
  "square.and.arrow.down": Download,
  printer: Printer,
  "rectangle.split.3x1": Columns3,
  checklist: ListChecks,
  paperclip: Paperclip,
  map: IconeMapa,
  "mappin.and.ellipse": MapPinned,
  "text.badge.plus": ListPlus,
  gearshape: Settings,
  "icloud.and.arrow.down": CloudDownload,
  "circle.lefthalf.filled": SunMoon,
  "rectangle.portrait.and.arrow.right": LogOut,
  "building.2": Building2,
  "hand.raised": Hand,
  "questionmark.circle": CircleHelp,
});

/**
 * A linha pelo id, também dentro das seções.
 * @param {ItemDaFolha[]} itens
 * @param {string} id
 * @returns {ItemDaFolha | null}
 */
function achar(itens, id) {
  for (const item of itens ?? []) {
    if (item.id === id) return item;
    const dentro = item.filhos?.length ? achar(/** @type {ItemDaFolha[]} */ (item.filhos), id) : null;
    if (dentro) return dentro;
  }
  return null;
}

/**
 * As seções do menu: cada item com filhos é uma seção (com o título dele); um item solto vira uma seção de um item só.
 * @param {ItemDaFolha[]} itens
 * @returns {{ id: string, titulo: string, itens: ItemDaFolha[] }[]}
 */
export function secoesDoMenu(itens) {
  return (itens ?? [])
    .map((item) =>
      item.filhos?.length
        ? { id: item.id, titulo: item.titulo || "", itens: /** @type {ItemDaFolha[]} */ (item.filhos) }
        : { id: `solto:${item.id}`, titulo: "", itens: [item] },
    )
    .filter((secao) => secao.itens.length > 0);
}

/**
 * Os grupos da folha: as seções do menu, com os itens soltos vizinhos juntos no mesmo grupo (um cartão só).
 * @param {ItemDaFolha[]} itens
 */
export function gruposDaFolha(itens) {
  /** @type {{ id: string, titulo: string, itens: ItemDaFolha[] }[]} */
  const grupos = [];
  for (const secao of secoesDoMenu(itens)) {
    const anterior = grupos[grupos.length - 1];
    if (secao.id.startsWith("solto:") && anterior?.id.startsWith("solto:")) anterior.itens.push(...secao.itens);
    else grupos.push({ ...secao, itens: [...secao.itens] });
  }
  return grupos;
}

/**
 * @param {{
 *   aberta: boolean,
 *   aoFechar: () => void,
 *   titulo: string,
 *   itens: ItemDaFolha[],
 *   aoEscolher: (id: string) => void,
 *   iconeDe?: (id: string) => React.ReactNode,
 *   cabecalho?: React.ReactNode,
 *   rodape?: React.ReactNode,
 *   testId?: string,
 *   pesquisa?: string,
 * }} props
 *
 * D-PROD-521 — toda folha de menu do celular segue um modelo só: o título à esquerda e o "Concluído" à direita
 * (`MobileSheet concluir`), os grupos em cartões arredondados e, quando a tela pede (`pesquisa` = o texto de
 * dentro do campo), uma pesquisa cinza no alto que filtra as linhas pelo nome. Igual no iPhone, no Android e no site.
 */
export default function FolhaDeMenu({ aberta, aoFechar, titulo, itens, aoEscolher, iconeDe = undefined, cabecalho = null, rodape = null, testId = undefined, pesquisa = undefined }) {
  const [termo, setTermo] = React.useState("");
  const raizRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  const [suspensoId, setSuspensoId] = React.useState(/** @type {string | null} */ (null));
  React.useEffect(() => {
    if (!aberta) {
      setTermo("");
      setSuspensoId(null);
    }
  }, [aberta]);
  /** @type {ItemDaFolha | null} */
  const linhaDoSuspenso = suspensoId ? achar(itens, suspensoId) : null;
  const suspenso = linhaDoSuspenso?.suspenso || null;
  const linhaDoMenu = () =>
    /** @type {HTMLElement | null} */ (
      Array.from(raizRef.current?.querySelectorAll("[data-item]") ?? []).find((linha) => linha.getAttribute("data-item") === suspensoId) ?? null
    );
  const fecharSuspenso = () => setSuspensoId(null);
  const suspensoNaPagina = useMenuPresoAoCampo({
    aberto: Boolean(aberta && suspenso),
    ancora: linhaDoMenu,
    opcoes: suspenso?.opcoes ?? [],
    marcado: suspenso?.marcado ?? null,
    titulo: suspenso?.titulo || linhaDoSuspenso?.titulo || "",
    aoEscolher: aoEscolher,
    aoFechar: fecharSuspenso,
  });
  const normalizar = (/** @type {string} */ t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const filtro = normalizar(termo.trim());
  const secoes = gruposDaFolha(itens)
    .map((secao) => ({
      ...secao,
      itens: filtro
        ? secao.itens.filter((item) => normalizar(`${item.titulo || ""} ${item.subtitulo || ""}`).includes(filtro))
        : secao.itens,
    }))
    .filter((secao) => secao.itens.length > 0);
  if (!aberta) return null;

  /** @param {ItemDaFolha} item */
  const icone = (item) => {
    const daTela = iconeDe?.(item.id);
    if (daTela) return daTela;
    const Icone = item.simbolo ? ICONE_DO_SIMBOLO[/** @type {keyof typeof ICONE_DO_SIMBOLO} */ (item.simbolo)] : null;
    return Icone ? <Icone aria-hidden="true" /> : null;
  };
  // A folha média mostra uns 440px de conteúdo: menu que não cabe nela já abre grande, para a última linha (Sair,
  // Excluir) não ficar escondida.
  const altura =
    secoes.reduce((n, secao) => n + secao.itens.length * 52 + (secao.titulo ? 24 : 0) + 18, 0) + (cabecalho ? 72 : 0) + (rodape ? 34 : 0);

  return (
    <MobileSheet
      open
      onClose={aoFechar}
      label={titulo}
      title={titulo}
      className="mk-fm-folha"
      initialLarge={pesquisa ? true : altura > 440}
      concluir
    >
      <div ref={raizRef} className="mk-fm" role="menu" aria-label={titulo} data-testid={testId}>
        {pesquisa ? (
          <label className="mk-fm__pesquisa">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={termo}
              onChange={(event) => setTermo(event.target.value)}
              placeholder={pesquisa}
              aria-label={pesquisa}
              enterKeyHint="search"
              data-testid="folha-pesquisa"
            />
          </label>
        ) : null}
        {filtro ? null : cabecalho}
        {filtro && secoes.length === 0 ? <div className="mk-fm__nota">Nada encontrado.</div> : null}
        {secoes.map((secao) => {
          // A seção com ✓ é uma escolha (como "Ver como" e "Tema"): os itens são de rádio, para o leitor de tela.
          const escolha = secao.itens.some((item) => typeof item.marcado === "boolean");
          return (
            <div key={secao.id} className="mk-fm__secao" role="group" aria-label={secao.titulo || undefined}>
              {secao.titulo ? <div className="mk-fm__titulo">{secao.titulo}</div> : null}
              <div className="mk-fm__grupo">
                {secao.itens.map((item) => {
                  const desenho = icone(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role={escolha ? "menuitemradio" : "menuitem"}
                      aria-checked={escolha ? Boolean(item.marcado) : undefined}
                      disabled={item.desativado}
                      className={cn(
                        "mk-fm__linha",
                        item.destrutivo && "is-destrutivo",
                        item.marcado && "is-marcado",
                        item.centro && "is-centro",
                        item.avatar && "is-perfil",
                      )}
                      data-item={item.id}
                      aria-haspopup={item.suspenso ? "menu" : undefined}
                      aria-expanded={item.suspenso ? suspensoId === item.id : undefined}
                      onClick={() => {
                        if (item.suspenso) {
                          setSuspensoId(suspensoId === item.id ? null : item.id);
                          return;
                        }
                        if (!item.ficaAberta) aoFechar();
                        aoEscolher(item.id);
                      }}
                    >
                      {item.avatar ? (
                        <span className="mk-fm__avatar" aria-hidden="true">
                          {item.avatar}
                        </span>
                      ) : desenho ? (
                        <span className="mk-fm__icone" aria-hidden="true">
                          {desenho}
                        </span>
                      ) : null}
                      <span className="mk-fm__textos">
                        <span className="mk-fm__nome">{item.titulo}</span>
                        {item.subtitulo ? <span className="mk-fm__sub">{item.subtitulo}</span> : null}
                      </span>
                      {item.valor ? <span className="mk-fm__valor">{item.valor}</span> : null}
                      {item.marcado ? (
                        <Check className="mk-fm__marca" aria-hidden="true" />
                      ) : item.suspenso ? (
                        <ChevronsUpDown className="mk-fm__seta mk-fm__seta--suspenso" aria-hidden="true" />
                      ) : item.abre ? (
                        <ChevronRight className="mk-fm__seta" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        {rodape}
      </div>
      {suspenso ? (
        <MenuPresoAoCampo
          aberto={suspensoNaPagina}
          aoFechar={fecharSuspenso}
          ancora={linhaDoMenu}
          rotulo={suspenso.titulo || linhaDoSuspenso?.titulo || ""}
          opcoes={suspenso.opcoes}
          marcado={suspenso.marcado ?? null}
          aoEscolher={aoEscolher}
          className="mk-fm__suspenso"
          testId={`suspenso-${suspensoId}`}
        />
      ) : null}
    </MobileSheet>
  );
}
