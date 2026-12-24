import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import * as Popover from "@radix-ui/react-popover";
import { focoFicaOndeEsta, trocaJanela } from "./janelaUnica";
import { casaNoFiltroColuna, operadoresParaTipo, tipoFiltroDaColuna } from "./cadastroColunaFiltroLogic";
import { cn } from "@/lib/utils";
import { nomesDaContagem, textoDoTotal } from "./contagemBase1";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import { CONSULTA_DO_CELULAR } from "@/lib/base1/modeloMobile";
import MenuPresoAoCampo, { useMenuPresoAoCampo } from "@/components/common/MenuPresoAoCampo";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { listaDoSistemaDisponivel } from "@/lib/nativo/abasNativasIos";
import { periodoDoAtalho } from "@/lib/periodoDosAtalhos";
import { B1DatePicker } from "./MgDatePicker";
import { diaEMesNaTela, juntarData, numeroNaTela } from "@/lib/regional/formato";
import { ConjuntoInteiroContext } from "./ordemDaListaBase1";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const ArrowUpDown = ICONE_DA_ACAO.ordenar.web;
const Check = ICONE_DA_ACAO.salvar.web;
const ChevronDown = ICONE_DO_CONTROLE.setaAbaixo.web;
const ChevronLeft = ICONE_DO_CONTROLE.anterior.web;
const ChevronRight = ICONE_DO_CONTROLE.seguinte.web;
const ListFilter = ICONE_DO_CONTROLE.regraDoFiltro.web;
const Plus = ICONE_DA_ACAO.novo.web;
const X = ICONE_DA_ACAO.fechar.web;

/**
 * Faixa de filtros rápidos do motor Base1 (D-PROD-164).
 *
 * O chrome da lista oferece o lugar (`FiltrosRapidosSlotContext`); quem desenha é a grade,
 * dona dos filtros e da ordenação — não existe um segundo estado de filtro.
 */

/**
 * Filtro que a TELA controla (consulta ao servidor: situação, tipo de bem, direção…), desenhado como pílula de escolha
 * única na faixa — no lugar dos seletores que ficavam na barra ao lado do "+ Novo" (D-PROD-172). No celular entra na
 * folha "Filtros". `nome` é o nome acessível ("Filtrar por situação"); `coluna`, a coluna da grade que ele já cobre
 * (a pílula automática dela não aparece, nem em "+ Filtro", para não haver duas — D-PROD-237).
 * `ocultarPadrao` (opt-in, D-PROD-237): no valor padrão a pílula mostra só o rótulo ("Status ⌄"), sem o texto do padrão.
 * `depois` (opt-in, D-PROD-735): a pílula fica depois das pílulas de coluna.
 * Com mais de 8 opções, a janela ganha o campo "Pesquisar…".
 * @typedef {{ id: string, tipo?: 'escolha', rotulo: string, nome: string, opcoes: Array<{ value: string, label: string }>,
 *   valor: string, padrao: string, onChange: (valor: string) => void, coluna?: string, ocultarPadrao?: boolean, depois?: boolean }} FiltroDeEscolha
 */
/**
 * Filtro de PERÍODO que a tela controla (D-PROD-237): uma pílula só com "De" e "Até" (dias `aaaa-mm-dd`); a pílula
 * mostra o período escolhido ("Início 03/11 – 17/11"). A janela é rascunho até o ✓; período invertido avisa e não
 * aplica. `testId` prefixa os campos (`-de`, `-ate`) e o aviso (`-invertido`). `hoje` (D-PROD-567, opcional): o dia
 * da fazenda (AAAA-MM-DD) de onde os atalhos "Hoje", "7 dias", "Este mês" e "Mês passado" contam; sem ele, o aparelho.
 * @typedef {{ id: string, tipo: 'periodo', rotulo: string, nome: string, de: string, ate: string,
 *   onChange: (periodo: { de: string, ate: string }) => void, coluna?: string, testId?: string, hoje?: string, depois?: boolean }} FiltroDePeriodo
 */
/** @typedef {FiltroDeEscolha | FiltroDePeriodo} FiltroDaTela */
/** @type {React.Context<FiltroDaTela[]>} */
export const FiltrosDaTelaContext = React.createContext(/** @type {FiltroDaTela[]} */ ([]));

/** @type {React.Context<HTMLElement | null>} */
export const FiltrosRapidosSlotContext = React.createContext(/** @type {HTMLElement | null} */ (null));

/** Nome do registro na contagem da faixa ("lote"/"lotes") — vem do chrome da lista. */
export const ContagemNomesContext = React.createContext(nomesDaContagem(undefined, undefined));

/** Rótulo do filtro na faixa: a situação vira "Situação" (pergunta simples), o resto usa o nome da coluna. */
const rotuloDoFiltro = (/** @type {{ label: string; cellKind?: string } | undefined} */ col) =>
  col?.cellKind === "ativo-badge" || col?.cellKind === "situacao" ? t("common.situacao", "Situação") : col?.label ?? "";

const LIMITE_OPCOES = 100;
const MAX_AUTOMATICOS = 4;
const COLLATOR = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

/** O id da opção "Sem condição" no menu da condição (a chave dela é vazia). */
const SEM_CONDICAO = "#sem";

/** @param {string} dia aaaa-mm-dd → dd/mm no ano corrente, dd/mm/aaaa nos outros */
const diaCurto = (dia) => {
  const m = String(dia || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  return Number(m[1]) === new Date().getFullYear() ? diaEMesNaTela(m[3], m[2]) : juntarData(m[3], m[2], m[1]);
};

/**
 * Período em palavras curtas, para a pílula: "03/11 – 17/11", "desde 03/11", "até 17/11"; sem datas, "".
 * @param {string} de @param {string} ate
 */
export function textoDoPeriodo(de, ate) {
  const a = diaCurto(de);
  const b = diaCurto(ate);
  if (a && b) return `${a} – ${b}`;
  if (a) return t("common.desdeA", "desde {{a}}", { a });
  if (b) return t("common.ateB", "até {{b}}", { b });
  return "";
}

/** O filtro da tela está fora do padrão? @param {FiltroDaTela} f */
export const filtroDaTelaAtivo = (f) => (f.tipo === "periodo" ? Boolean(f.de || f.ate) : f.valor !== f.padrao);

/** Volta o filtro da tela ao padrão (período: sem datas). @param {FiltroDaTela} f */
const limparFiltroDaTela = (f) => {
  if (f.tipo === "periodo") f.onChange({ de: "", ate: "" });
  else f.onChange(f.padrao);
};

/** @param {string} v */
const rotuloDoValor = (v) => (v === "" || v === "-" || v === "–" ? t("common.semInformacao", "Sem informação") : v);

/**
 * D-PROD-564 — o proprietário: "não precisa aparecer o que está sendo filtrado, tipo [...] 'Categoria manejo: Bezerra'".
 * A pílula diz só o nome do filtro; ligada, fica cheia e, com mais de um valor marcado, ganha a contagem.
 * @param {{ quantos?: number }} props
 */
function ContaDaPilula({ quantos = 0 }) {
  return quantos > 1 ? (
    <span className="b1-fr-chip__n" aria-hidden="true">
      {quantos}
    </span>
  ) : null;
}

/**
 * Opções de ordenação em palavras simples, derivadas das colunas.
 * @param {Array<{ id: string; label: string; sortable?: boolean; filterKind?: 'texto'|'num'|'data' }>} colunas
 */
export function opcoesDeOrdenacao(colunas) {
  /** @type {Array<{ key: string; dir: 'asc'|'desc'; label: string }>} */
  const opcoes = [];
  for (const c of colunas) {
    if (c.sortable === false) continue;
    const tipo = tipoFiltroDaColuna(c.id, c);
    if (tipo === "num") {
      opcoes.push({ key: c.id, dir: "asc", label: t("common.menorPrimeiro", "{{label}} (menor primeiro)", { label: c.label }) });
      opcoes.push({ key: c.id, dir: "desc", label: t("common.maiorPrimeiro", "{{label}} (maior primeiro)", { label: c.label }) });
    } else if (tipo === "data") {
      opcoes.push({ key: c.id, dir: "desc", label: t("common.maisRecente", "{{label}} (mais recente)", { label: c.label }) });
      opcoes.push({ key: c.id, dir: "asc", label: t("common.maisAntiga", "{{label}} (mais antiga)", { label: c.label }) });
    } else {
      opcoes.push({ key: c.id, dir: "asc", label: `${c.label} (A → Z)` });
      opcoes.push({ key: c.id, dir: "desc", label: `${c.label} (Z → A)` });
    }
  }
  return opcoes;
}

/**
 * Filtros que aparecem na faixa quando a tela não escolhe: a situação (ativo) e as
 * primeiras colunas com poucos valores distintos.
 * @param {Array<{ id: string; cellKind?: string; filtroRapido?: boolean }>} colunas `filtroRapido`: entra sempre, além das automáticas (D-PROD-749)
 * @param {object[]} linhas
 * @param {(linha: object, id: string) => unknown} valorDe
 */
export function filtrosRapidosAutomaticos(colunas, linhas, valorDe) {
  const escolhidos = colunas.filter((c) => c.cellKind === "ativo-badge" || c.cellKind === "situacao").map((c) => c.id);
  const marcadas = colunas.filter((c) => c.filtroRapido).map((c) => c.id);
  if (!linhas.length) return [...escolhidos.slice(0, MAX_AUTOMATICOS), ...marcadas];
  for (const c of colunas) {
    if (escolhidos.length >= MAX_AUTOMATICOS) break;
    if (escolhidos.includes(c.id) || c.filtroRapido) continue;
    const distintos = new Set();
    for (const l of linhas) {
      distintos.add(String(valorDe(l, c.id) ?? ""));
      if (distintos.size > 12) break;
    }
    if (distintos.size >= 2 && distintos.size <= 12 && distintos.size < linhas.length) escolhidos.push(c.id);
  }
  return [...escolhidos, ...marcadas];
}

/** @param {string} chave */
function lerFaixa(chave) {
  try {
    const bruto = localStorage.getItem(chave);
    const lista = bruto ? JSON.parse(bruto) : null;
    return Array.isArray(lista) ? lista.filter((x) => typeof x === "string") : null;
  } catch {
    return null;
  }
}

/** @param {string} chave @param {string[]} ids */
function gravarFaixa(chave, ids) {
  try {
    localStorage.setItem(chave, JSON.stringify(ids));
  } catch {
    /* storage indisponível */
  }
}

/** Coluna sem condição no filtro rápido (só marcar valores): situação e cor. */
export const semCondicao = (/** @type {{ cellKind?: string } | undefined} */ col) =>
  col?.cellKind === "ativo-badge" || col?.cellKind === "situacao" || col?.cellKind === "cor";

/** @param {string} v dd/mm/aaaa → aaaa-mm-dd (campo de data) */
const isoDeBr = (v) => {
  const m = String(v || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
};
/** @param {string} v aaaa-mm-dd → dd/mm/aaaa */
const brDeIso = (v) => {
  const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? juntarData(m[3], m[2], m[1]) : "";
};
/** @param {string} v dd/mm/aaaa → número ordenável */
const ordemDeData = (v) => {
  const m = String(v || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]) : 0;
};

/**
 * @typedef {{ op: string, v1: string, v2: string, valores: Set<string> | null }} FiltroDaColuna
 * @typedef {{ valores: string[] | null, op: string, v1: string, v2: string }} RascunhoDoFiltro
 */

/** Condição completa? (Está entre precisa dos dois valores) @param {{ op?: string, v1?: string, v2?: string } | null | undefined} f */
const regraValida = (f) => Boolean(f && f.op && String(f.v1 || "").trim() !== "" && (f.op !== "entre" || String(f.v2 || "").trim() !== ""));

/**
 * Condição em palavras, como na pílula do design: "é maior do que 15", "entre 1 e 3".
 * @param {{ op?: string, v1?: string, v2?: string } | null | undefined} f
 * @param {'texto'|'num'|'data'} tipo
 */
export function textoDaRegra(f, tipo) {
  if (!regraValida(f) || !f) return "";
  const rot = (operadoresParaTipo(tipo).find(([k]) => k === f.op) || [])[1] || f.op || "";
  return f.op === "entre" ? t("settings.entreDoisValores", "entre {{v1}} e {{v2}}", { v1: f.v1, v2: f.v2 }) : `${rot.toLowerCase()} ${f.v1}`;
}

/**
 * Janela da faixa (filtro, ordenar, "+ Filtro"): mesma janela branca das listas do design
 * (`mk-sel-pop b1-lista-pop b1-fr-pop`), 6px abaixo do botão, alinhada à esquerda dele.
 * @param {{ open: boolean, onOpenChange: (o: boolean) => void, trigger: React.ReactElement, rotulo: string, children: React.ReactNode }} props
 */
function JanelaDaFaixa({ open, onOpenChange, trigger, rotulo, children }) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          side="bottom"
          sideOffset={6}
          collisionPadding={8}
          aria-label={rotulo}
          data-permissao-explicita=""
          className="mk-sel-pop b1-lista-pop b1-fr-pop"
          onOpenAutoFocus={(e) => {
            // Foco no campo de pesquisa quando houver; senão fica no botão (não rola a lista).
            const raiz = /** @type {HTMLElement | null} */ (e.currentTarget);
            const alvo = raiz?.querySelector?.(".b1-fr-campo");
            e.preventDefault();
            if (alvo instanceof HTMLElement) alvo.focus();
          }}
          onCloseAutoFocus={focoFicaOndeEsta}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * D-PROD-524 — no iPhone, o botão de filtro abre a lista do sistema (a folha da Apple, com a pesquisa da Apple em
 * lista longa), no mesmo padrão da pesquisa e do "Configurar colunas". Se o sistema recusar, abre a folha da página.
 * @param {{ pedido: { titulo: string, opcoes: Array<{ id: string, rotulo: string }>, marcados: string[],
 *   aoEscolher: (id: string) => void, acao?: string, aoAcao?: () => void, naPagina: () => void },
 *   onFechar: () => void }} props
 */
function ListaDoFiltroNoSistema({ pedido, onFechar }) {
  const falhou = useRef(false);
  const noSistema = useListaDoSistema({
    aberta: true,
    titulo: pedido.titulo,
    opcoes: pedido.opcoes,
    marcados: pedido.marcados,
    ...(pedido.acao ? { acao: pedido.acao } : {}),
    aoEscolher: (id) => pedido.aoEscolher(id),
    aoAcao: () => pedido.aoAcao?.(),
    aoFechar: () => {
      if (!falhou.current) onFechar();
    },
  });
  useEffect(() => {
    if (noSistema) return;
    falhou.current = true;
    onFechar();
    pedido.naPagina();
  }, [noSistema]);
  return null;
}

/** Caixa de marcar da linha (✓ desenhado; `unica` = só o visto, sem caixa — Ordenar). @param {{ unica?: boolean }} props */
/** Modelo de linhas: no celular a lista sempre tem a pesquisa (a partir de 2 opções), como a lista de referência. */
const emCelular = () => typeof window !== "undefined" && Boolean(window.matchMedia?.(CONSULTA_DO_CELULAR).matches);

function CaixaDaLinha({ unica = false }) {
  return (
    <span className={cn("b1-fr-box", unica && "b1-fr-box--unica")} aria-hidden="true">
      <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m2 6 3 3 5-6" />
      </svg>
    </span>
  );
}

/**
 * Linha das janelas da faixa.
 * @param {{ rotulo: string, on: boolean, onClick: () => void, conta?: string, cor?: string, unica?: boolean }} props
 */
function LinhaDaJanela({ rotulo, on, onClick, conta = "", cor = "", unica = false }) {
  return (
    <button type="button" role="option" aria-selected={on} className="mk-sel-op b1-fr-op" onClick={onClick}>
      <CaixaDaLinha unica={unica} />
      {cor ? <span className="b1-cor-dot" style={{ backgroundColor: cor }} aria-hidden="true" /> : null}
      <span className="b1-fr-op__txt">{rotulo}</span>
      {conta ? <span className="b1-fr-op__n">{conta}</span> : null}
    </button>
  );
}

/**
 * Campo único de pesquisa no topo das janelas ("Pesquisar…"); com condição escolhida ele é o valor dela.
 * @param {{ valor: string, onChange: (v: string) => void, onLimpar: () => void, onEnter?: () => void, placeholder?: string, rotulo?: string,
 *   tipo?: string, modo?: string, condicao?: React.ReactNode, depois?: React.ReactNode }} props
 */
function CampoDaJanela({ valor, onChange, onLimpar, onEnter = undefined, placeholder = t("common.pesquisar4", "Pesquisar…"), rotulo = t("common.pesquisar2", "Pesquisar"), tipo = "text", modo = undefined, condicao = null, depois = null }) {
  return (
    <div className="b1-fr-campos">
      <div className="b1-pq">
        <input
          className="b1-pq__in b1-fr-campo"
          type={tipo}
          inputMode={/** @type {any} */ (modo)}
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onEnter?.();
            }
          }}
          placeholder={placeholder}
          aria-label={rotulo}
        />
        {valor ? (
          <button type="button" className="b1-pq__btn b1-pq__x" tabIndex={-1} data-limpar="pesquisa" aria-label={t("common.limparPesquisa", "Limpar pesquisa")} title={t("common.limparPesquisa", "Limpar pesquisa")} onClick={onLimpar}>
            <X size={14} aria-hidden />
          </button>
        ) : null}
        {condicao}
      </div>
      {depois}
    </div>
  );
}

/**
 * Janela do filtro de uma pílula: pesquisa (ou valor da condição), "Condição ⌄", valores para marcar com a contagem,
 * e no rodapé ✕ · contagem · ✓. Tudo é rascunho até o ✓ (D-PROD-164). O filtro do cabeçalho da coluna usa esta mesma
 * janela (`CadastroColunaFiltro`, D-PROD-166).
 * @param {{
 *   rotulo: string,
 *   tipo: 'texto'|'num'|'data',
 *   comCondicao: boolean,
 *   corNomes?: Readonly<Record<string, string>>,
 *   ehCor: boolean,
 *   valoresDaBase: string[],
 *   atual: FiltroDaColuna | null,
 *   contarComo: (rascunho: FiltroDaColuna | null) => string,
 *   onAplicar: (filtro: FiltroDaColuna | null) => void,
 *   onCancelar: () => void,
 *   semRodape?: boolean,
 *   controleRef?: { current: null | { aplicar: () => void } },
 *   onConta?: (texto: string) => void,
 * }} props
 */
export function JanelaDoFiltro({ rotulo, tipo, comCondicao, corNomes, ehCor, valoresDaBase, atual, contarComo, onAplicar, onCancelar, semRodape = false, controleRef = undefined, onConta = undefined }) {
  const [rasc, setRasc] = useState(/** @type {RascunhoDoFiltro} */ ({
    valores: atual?.valores ? [...atual.valores] : null,
    op: atual?.op ?? "",
    v1: atual?.v1 ?? "",
    v2: atual?.v2 ?? "",
  }));
  const [busca, setBusca] = useState("");
  const [opAberto, setOpAberto] = useState(false);
  const ehData = tipo === "data";
  const txt = (/** @type {string} */ v) => {
    if (v === "" || v === "-" || v === "–") return t("common.semInformacao", "Sem informação");
    return ehCor ? corNomes?.[v.toLowerCase()] ?? v : v;
  };

  const { valores, contagem } = useMemo(() => {
    const mapa = new Map();
    for (const v of valoresDaBase) mapa.set(v, (mapa.get(v) || 0) + 1);
    const vazio = (/** @type {string} */ v) => v === "" || v === "-" || v === "–";
    const lista = [...mapa.keys()].sort(
      (a, b) =>
        Number(vazio(a)) - Number(vazio(b)) ||
        (ehData ? ordemDeData(a) - ordemDeData(b) : COLLATOR.compare(txt(a), txt(b))),
    );
    return { valores: lista, contagem: mapa };
  }, [valoresDaBase, ehData]);

  const op = rasc.op || "";
  const comRegra = regraValida(rasc);
  const termo = op ? "" : busca.trim().toLowerCase();
  const extras = (rasc.valores || []).filter((v) => !contagem.has(v));
  const todos = extras.length ? [...valores, ...extras] : valores;
  let visiveis = todos.filter((v) =>
    comRegra
      ? casaNoFiltroColuna({ op, v1: rasc.v1, v2: rasc.v2, valores: null }, tipo, v)
      : !termo || txt(v).toLowerCase().includes(termo),
  );
  const marcadosSet = rasc.valores && rasc.valores.length ? new Set(rasc.valores) : null;
  if (marcadosSet) {
    const marcados = visiveis.filter((v) => marcadosSet.has(v));
    const resto = visiveis.filter((v) => !marcadosSet.has(v));
    visiveis = [...marcados, ...resto];
  }
  let maisOpcoes = "";
  if (visiveis.length > LIMITE_OPCOES) {
    const qtdMarcados = marcadosSet ? visiveis.filter((v) => marcadosSet.has(v)).length : 0;
    const limite = Math.max(LIMITE_OPCOES, qtdMarcados);
    maisOpcoes = t("common.mostrandoDeDigiteParaEncontrar", "Mostrando {{limite}} de {{nVisiveis}} — digite para encontrar", { limite, nVisiveis: numeroNaTela(visiveis.length) });
    visiveis = visiveis.slice(0, limite);
  }

  /** @returns {FiltroDaColuna | null} o que o ✓ aplicaria */
  const limpo = () => {
    const temValores = Boolean(rasc.valores && rasc.valores.length);
    const temRegra = regraValida(rasc);
    if (!temValores && !temRegra) return null;
    return {
      op: temRegra ? op : "",
      v1: temRegra ? rasc.v1 : "",
      v2: temRegra && op === "entre" ? rasc.v2 : "",
      valores: temValores ? new Set(rasc.valores) : null,
    };
  };

  /** @param {string} v */
  const alternar = (v) =>
    setRasc((r) => {
      const at = r.valores || [];
      const prox = at.includes(v) ? at.filter((x) => x !== v) : [...at, v];
      return { ...r, valores: prox.length ? prox : null };
    });

  const ops = operadoresParaTipo(tipo);
  const rotuloOp = (/** @type {string} */ k) => (ops.find(([x]) => x === k) || ops[0])[1];
  // D-PROD-558: as chaves são as dos operadores da lógica (cadastroColunaFiltroLogic: com, ter, mai, maie, men, mene);
  // antes "Começa com", "Maior que" e afins mostravam "•" no botão.
  const SIMBOLO_OP = {
    cont: "⊃",
    ncont: "⊅",
    ig: "=",
    dif: "≠",
    com: "A…",
    ter: "…A",
    mai: ">",
    maie: "≥",
    men: "<",
    mene: "≤",
    entre: "a–b",
  };
  const simboloOp = (/** @type {string} */ k) => SIMBOLO_OP[k] || "•";
  // Um campo só: sem condição procura na lista; com condição é o valor dela.
  const usaValor = Boolean(op);
  const valorDoCampo = usaValor ? (ehData ? isoDeBr(rasc.v1) : rasc.v1) : busca;

  /** @param {string} k */
  const escolherCondicao = (k) => {
    if (!k) {
      setRasc((r) => ({ ...r, op: "", v1: "", v2: "" }));
      return;
    }
    // O que já estava escrito na pesquisa vira o valor da condição.
    const escrito = busca.trim();
    setRasc((r) => ({ ...r, op: k, v1: r.v1 || (ehData ? "" : escrito) }));
    if (escrito) setBusca("");
  };

  // D-PROD-505 / D-PROD-564 — a condição é o menu suspenso padrão, preso ao botão (o mesmo das outras escolhas curtas,
  // `MenuPresoAoCampo`): no iPhone o pop-up do sistema; no resto, o da página. Sem a lista embutida na janela e sem a
  // faixa verde "Condição: …" (o proprietário: "sem aquela linha grossa"); "Sem condição" tira a condição.
  const botaoDaCondicao = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const fecharCondicoes = useCallback(() => setOpAberto(false), []);
  const condicoesNaPagina = useMenuPresoAoCampo({
    aberto: opAberto,
    ancora: () => botaoDaCondicao.current,
    opcoes: ops.map(([k, rot]) => ({ id: k || SEM_CONDICAO, rotulo: rot })),
    marcado: op || SEM_CONDICAO,
    titulo: t("common.condicao", "Condição"),
    aoEscolher: (id) => escolherCondicao(id === SEM_CONDICAO ? "" : id),
    aoFechar: fecharCondicoes,
  });

  const condicao = comCondicao ? (
    <button
      ref={botaoDaCondicao}
      type="button"
      role="combobox"
      aria-label={t("common.condicao", "Condição")}
      aria-haspopup="menu"
      title={op ? t("common.condicao2", "Condição: {{op}}", { op: rotuloOp(op) }) : t("common.condicao", "Condição")}
      aria-expanded={opAberto}
      className={cn("b1-pq__cond b1-fr-regra__sel", op && "is-on")}
      onClick={() => setOpAberto((a) => !a)}
    >
      <ListFilter className="b1-fr-regra__sel-ic" size={14} aria-hidden />
      {op ? <span className="b1-pq__cond-simb" aria-hidden>{simboloOp(op)}</span> : null}
      <ChevronDown className="b1-fr-regra__sel-c" size={12} aria-hidden />
    </button>
  ) : null;

  const segundoValor =
    comCondicao && op === "entre" ? (
      <div className="b1-pq">
        <input
          className="b1-pq__in b1-fr-campo"
          type={ehData ? "date" : "text"}
          inputMode={tipo === "num" ? "decimal" : undefined}
          value={ehData ? isoDeBr(rasc.v2) : rasc.v2}
          onChange={(e) => setRasc((r) => ({ ...r, v2: ehData ? brDeIso(e.target.value) : e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onAplicar(limpo());
            }
          }}
          placeholder={t("common.ate", "Até")}
          aria-label={t("common.ate", "Até")}
        />
      </div>
    ) : null;

  const listaDeCondicoes = comCondicao ? (
    <MenuPresoAoCampo
      aberto={condicoesNaPagina}
      aoFechar={fecharCondicoes}
      ancora={() => botaoDaCondicao.current}
      rotulo={t("common.condicao", "Condição")}
      opcoes={ops.map(([k, rot]) => ({ id: k || SEM_CONDICAO, rotulo: rot }))}
      marcado={op || SEM_CONDICAO}
      aoEscolher={(id) => escolherCondicao(id === SEM_CONDICAO ? "" : id)}
      className="b1-fr-regra__menu"
      testId="b1-fr-condicoes"
    />
  ) : null;

  const pesquisavel = comCondicao || valores.length > (emCelular() ? 0 : 8);
  const filtrandoPorRegra = comRegra;
  const conta = contarComo(limpo());
  // Na folha do celular o ✓ e a contagem ficam no topo da folha (fora desta janela).
  if (controleRef) controleRef.current = { aplicar: () => onAplicar(limpo()) };
  useEffect(() => {
    onConta?.(conta);
  }, [conta, onConta]);

  return (
    <>
      {pesquisavel ? (
        <CampoDaJanela
          valor={valorDoCampo}
          tipo={usaValor && ehData ? "date" : "text"}
          modo={usaValor && tipo === "num" ? "decimal" : undefined}
          placeholder={op === "entre" ? t("common.de", "De") : op ? `${rotuloOp(op)}…` : t("common.pesquisar4", "Pesquisar…")}
          rotulo={op === "entre" ? t("common.de", "De") : t("common.pesquisar2", "Pesquisar")}
          onChange={(v) => {
            if (usaValor) setRasc((r) => ({ ...r, v1: ehData ? brDeIso(v) : v }));
            else setBusca(v);
          }}
          onLimpar={() => (usaValor ? setRasc((r) => ({ ...r, v1: "" })) : setBusca(""))}
          onEnter={() => onAplicar(limpo())}
          condicao={condicao}
          depois={
            <>
              {segundoValor}
              {listaDeCondicoes}
            </>
          }
        />
      ) : null}
      <div className="mk-sel-lista b1-lista b1-fr-lista" role="listbox" aria-multiselectable="true" aria-label={rotulo}>
        {!termo && !filtrandoPorRegra ? (
          <button
            type="button"
            role="option"
            aria-selected={!rasc.valores}
            className="mk-sel-op b1-fr-op b1-fr-op--todos"
            onClick={() => setRasc((r) => ({ ...r, valores: null }))}
          >
            <span className="b1-fr-op__txt">{t("common.todos", "Todos")}</span>
            <CaixaDaLinha />
          </button>
        ) : null}
        {visiveis.length === 0 ? <div className="mk-sel-vazio">{t("common.nenhumResultado", "Nenhum resultado")}</div> : null}
        {visiveis.map((v) => (
          <LinhaDaJanela
            key={v || "∅"}
            rotulo={txt(v)}
            on={Boolean(rasc.valores?.includes(v))}
            conta={numeroNaTela(contagem.get(v) || 0)}
            cor={ehCor && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : ""}
            onClick={() => alternar(v)}
          />
        ))}
        {maisOpcoes ? <div className="b1-fr-maisopc">{maisOpcoes}</div> : null}
      </div>
      {semRodape ? null : (
        <div className="b1-fr-acoes">
          <button type="button" className="b1-fr-acoes__x" title={t("common.cancelar", "Cancelar")} aria-label={t("common.cancelar", "Cancelar")} onClick={onCancelar}>
            <X size={16} aria-hidden />
          </button>
          <div className="b1-fr-acoes__meio">
            <span className="b1-fr-acoes__conta" aria-live="polite">
              {conta}
            </span>
          </div>
          <button type="button" className="mk-btn-ok b1-fr-acoes__aplicar" title={t("common.aplicar", "Aplicar")} aria-label={t("common.aplicar", "Aplicar")} onClick={() => onAplicar(limpo())}>
            <Check size={16} aria-hidden />
          </button>
        </div>
      )}
    </>
  );
}

/**
 * Janela do filtro de PERÍODO da tela (D-PROD-237): "De" e "Até" lado a lado; rascunho até o ✓. Período invertido
 * mostra o aviso e o ✓ não aplica. No rodapé: ✕ (cancela), "Limpar datas" e ✓ — na folha do celular, o ✓ fica no
 * topo da folha (`controleRef`).
 * @param {{ filtro: FiltroDePeriodo, onAplicar: (periodo: { de: string, ate: string }) => void, onCancelar: () => void,
 *   semRodape?: boolean, controleRef?: { current: null | { aplicar: () => void } } }} props
 */
export function JanelaDoPeriodo({ filtro, onAplicar, onCancelar, semRodape = false, controleRef = undefined }) {
  const [de, setDe] = useState(filtro.de || "");
  const [ate, setAte] = useState(filtro.ate || "");
  const invertido = Boolean(de && ate && de > ate);
  const aplicar = () => {
    if (!invertido) onAplicar({ de, ate });
  };
  if (controleRef) controleRef.current = { aplicar };
  const tid = filtro.testId;
  /**
   * D-PROD-568 (R16): o campo de data é o do sistema (`B1DatePicker`, com o seletor de data nativo no iPhone e o
   * calendário do motor nos outros lugares), não o `<input type="date">` do navegador. O valor continua AAAA-MM-DD.
   * @param {string} rotulo @param {string} valor @param {(v: string) => void} mudar @param {string} sufixo
   */
  const campo = (rotulo, valor, mudar, sufixo) => (
    <label className="b1-fr-periodo__campo">
      <span className="b1-fr-periodo__rot">{rotulo}</span>
      <B1DatePicker
        className="b1-fr-periodo__in"
        value={valor}
        onChange={mudar}
        max={sufixo === "de" && ate ? ate : undefined}
        min={sufixo === "ate" && de ? de : undefined}
        aria-label={`${filtro.rotulo}: ${rotulo.toLowerCase()}`}
        aria-invalid={invertido || undefined}
        data-testid={tid ? `${tid}-${sufixo}` : undefined}
      />
    </label>
  );
  // D-PROD-567: os atalhos contam do dia da FAZENDA (`filtro.hoje`), não do relógio do aparelho.
  const atalhoPeriodo = (/** @type {'hoje'|'7d'|'mes'|'mesPassado'} */ qual) => {
    const periodo = periodoDoAtalho(qual, filtro.hoje);
    if (!periodo) return;
    setDe(periodo.de);
    setAte(periodo.ate);
  };
  return (
    <>
      <div className="b1-fr-periodo" role="group" aria-label={filtro.rotulo}>
        {campo(t("common.de", "De"), de, setDe, "de")}
        {campo(t("common.ate", "Até"), ate, setAte, "ate")}
      </div>
      <div className="b1-fr-periodo__atalhos" role="group" aria-label={t("common.atalhosDePeriodo", "Atalhos de período")}>
        <button type="button" className="b1-fr-periodo__atalho" onClick={() => atalhoPeriodo("hoje")}>{t("common.hoje", "Hoje")}</button>
        <button type="button" className="b1-fr-periodo__atalho" onClick={() => atalhoPeriodo("7d")}>{t("common.n7Dias", "7 dias")}</button>
        <button type="button" className="b1-fr-periodo__atalho" onClick={() => atalhoPeriodo("mes")}>{t("common.esteMes", "Este mês")}</button>
        <button type="button" className="b1-fr-periodo__atalho" onClick={() => atalhoPeriodo("mesPassado")}>{t("common.mesPassado", "Mês passado")}</button>
      </div>
      {invertido ? (
        <p role="alert" className="b1-fr-periodo__erro" data-testid={tid ? `${tid}-invertido` : undefined}>
          {t("common.aDataFinalDoPeriodoEAnterior", "A data final do período é anterior à inicial.")}
        </p>
      ) : null}
      {semRodape ? (
        de || ate ? (
          <button
            type="button"
            className="b1-fr-menu__limpar"
            onClick={() => {
              setDe("");
              setAte("");
            }}
          >
            {t("common.limparDatas", "Limpar datas")}
          </button>
        ) : null
      ) : (
        <div className="b1-fr-acoes">
          <button type="button" className="b1-fr-acoes__x" title={t("common.cancelar", "Cancelar")} aria-label={t("common.cancelar", "Cancelar")} onClick={onCancelar}>
            <X size={16} aria-hidden />
          </button>
          <div className="b1-fr-acoes__meio">
            {de || ate ? (
              <button
                type="button"
                className="b1-fr-menu__limpar b1-fr-periodo__limpar"
                onClick={() => {
                  setDe("");
                  setAte("");
                }}
              >
                {t("common.limparDatas", "Limpar datas")}
              </button>
            ) : null}
          </div>
          <button
            type="button"
            className="mk-btn-ok b1-fr-acoes__aplicar"
            title={t("common.aplicar", "Aplicar")}
            aria-label={t("common.aplicar", "Aplicar")}
            disabled={invertido}
            onClick={aplicar}
          >
            <Check size={16} aria-hidden />
          </button>
        </div>
      )}
    </>
  );
}

/**
 * @param {object} props
 * @param {Array<{ id: string; label: string; sortable?: boolean; cellKind?: string; filterKind?: 'texto'|'num'|'data'; corNomes?: Readonly<Record<string, string>>; filtroRapido?: boolean }>} props.columns
 * @param {object[]} props.rows todas as linhas carregadas (antes dos filtros)
 * @param {(colId: string) => object[]} [props.rowsFor] linhas que passam pela busca e pelos OUTROS filtros (contagem de cada opção)
 * @param {(linha: object, id: string) => unknown} props.getFieldValue
 * @param {Record<string, { op: string; v1: string; v2: string; valores: Set<string> | null }>} props.filters
 * @param {(colId: string, filtro: { op: string; v1: string; v2: string; valores: Set<string> | null } | null) => void} props.onFilterChange
 * @param {() => void} props.onClearFilters
 * @param {{ key: string; direction: string }} props.sort
 * @param {(key: string, dir: 'asc'|'desc') => void} props.onSortChange
 * @param {string} props.storageKey
 * @param {string[]} [props.defaultIds] filtros da faixa quando o usuário ainda não escolheu
 * @param {number} [props.mostrados] linhas que passam por todos os filtros (contagem "5 de 12 lotes")
 * @param {Array<{ key: string; dir: 'asc'|'desc'; label: string }>} [props.ordens] opções de "Ordenar" em palavras da tela
 *   (sem elas, saem das colunas)
 * @param {string[]} [props.camposDaFaixa] ordem dos campos em "+ Filtro" (sem ela, a ordem das colunas)
 * @param {boolean} [props.menuCelularAberto] celular: o funil da barra pediu a lista "Filtros"
 * @param {(aberto: boolean) => void} [props.onMenuCelularChange]
 */
export default function FiltrosRapidos({
  columns,
  rows,
  rowsFor,
  getFieldValue,
  filters,
  onFilterChange,
  onClearFilters,
  sort,
  onSortChange,
  storageKey,
  defaultIds,
  mostrados = undefined,
  ordens: ordensDaTela = undefined,
  camposDaFaixa = undefined,
  menuCelularAberto = false,
  onMenuCelularChange = undefined,
}) {
  const slot = useContext(FiltrosRapidosSlotContext);
  const nomes = useContext(ContagemNomesContext);
  const daTela = useContext(FiltrosDaTelaContext);
  // Com a faixa na página, a casca da lista ganha `data-b1-faixa` (o CSS usava `.mg-shell:has(.b1-fr)`, que fazia o
  // Chrome recalcular o estilo da lista inteira a cada mudança dentro dela — D-PROD-166).
  useLayoutEffect(() => {
    const casca = slot?.closest(".mg-shell");
    if (!casca) return undefined;
    casca.setAttribute("data-b1-faixa", "");
    return () => casca.removeAttribute("data-b1-faixa");
  }, [slot]);
  // Celular (D-PROD-164): sem a faixa de pílulas — fica só o resumo; os filtros abrem pelo funil da barra.
  const celular = useCelular();
  const chipsRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const arrasto = useRef(/** @type {null | { x: number, pos: number, andou: boolean }} */ (null));
  const arrastou = useRef(false);

  // Faixa que não cabe: rola de lado; as pontas esmaecem e mostram seta só onde ainda há filtro escondido.
  const medirFaixa = useCallback(() => {
    const fx = chipsRef.current;
    if (!fx) return;
    const max = fx.scrollWidth - fx.clientWidth;
    const ini = max > 1 && fx.scrollLeft > 2;
    const fim = max > 1 && fx.scrollLeft < max - 2;
    for (const el of [fx, fx.parentElement]) {
      if (!el) continue;
      if (ini) el.setAttribute("data-esc-ini", "");
      else el.removeAttribute("data-esc-ini");
      if (fim) el.setAttribute("data-esc-fim", "");
      else el.removeAttribute("data-esc-fim");
    }
  }, []);
  useLayoutEffect(() => {
    medirFaixa();
  });
  useEffect(() => {
    window.addEventListener("resize", medirFaixa);
    return () => window.removeEventListener("resize", medirFaixa);
  }, [medirFaixa]);
  /** @param {number} sentido */
  const rolarFaixa = (sentido) => {
    const fx = chipsRef.current;
    if (!fx) return;
    const passo = Math.max(160, Math.round(fx.clientWidth * 0.7));
    fx.scrollTo({ left: fx.scrollLeft + sentido * passo, behavior: "smooth" });
  };
  /** @param {React.WheelEvent<HTMLDivElement>} e roda vertical do mouse rola a faixa de lado */
  const rodaNaFaixa = (e) => {
    const fx = chipsRef.current;
    if (!fx || fx.scrollWidth <= fx.clientWidth + 1 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    fx.scrollLeft += e.deltaY;
  };
  /** @param {React.PointerEvent<HTMLDivElement>} e arrastar a faixa com o mouse (no toque a rolagem já é nativa) */
  const iniciarArrasto = (e) => {
    const fx = chipsRef.current;
    if (e.pointerType !== "mouse" || e.button !== 0 || !fx || fx.scrollWidth <= fx.clientWidth + 1) return;
    arrasto.current = { x: e.clientX, pos: fx.scrollLeft, andou: false };
  };
  /** @param {React.PointerEvent<HTMLDivElement>} e */
  const moverArrasto = (e) => {
    const a = arrasto.current;
    const fx = chipsRef.current;
    if (!a || !fx) return;
    const dx = e.clientX - a.x;
    if (!a.andou && Math.abs(dx) < 5) return;
    a.andou = true;
    fx.setAttribute("data-arrastando", "");
    fx.scrollLeft = a.pos - dx;
  };
  const terminarArrasto = () => {
    const a = arrasto.current;
    if (!a) return;
    arrasto.current = null;
    chipsRef.current?.removeAttribute("data-arrastando");
    if (a.andou) {
      arrastou.current = true;
      setTimeout(() => {
        arrastou.current = false;
      }, 0);
    }
  };
  const chave = `${storageKey}_filtrosRapidos`;
  const [salvos, setSalvos] = useState(() => lerFaixa(chave));
  const [aberto, setAberto] = useState(/** @type {string | null} */ (null));
  const [buscaCampo, setBuscaCampo] = useState("");
  // Pesquisa da janela de um filtro da tela com muitas opções (tipos, áreas…).
  const [buscaTela, setBuscaTela] = useState("");
  // Celular (D-PROD-164, 6.10): o funil abre a folha "Filtros"; dela se vai a Ordenar, a cada filtro e ao "+".
  const [folha, setFolha] = useState(/** @type {null | 'menu' | 'ordem' | 'mais' | { fr: string } | { tela: string }} */ (null));
  const [contaDaFolha, setContaDaFolha] = useState("");
  // D-PROD-495: de onde a folha de um filtro foi aberta (pelo menu "Filtros" ou direto pela faixa).
  const doMenu = useRef(false);
  const controleDaFolha = useRef(/** @type {null | { aplicar: () => void }} */ (null));
  useEffect(() => {
    if (celular && menuCelularAberto && !folha) setFolha("menu");
    if (!menuCelularAberto && folha) setFolha(null);
  }, [celular, menuCelularAberto]);

  useEffect(() => {
    setSalvos(lerFaixa(chave));
  }, [chave]);

  const porId = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);
  const calculados = useMemo(
    () => {
      if (defaultIds) return defaultIds;
      const ids = filtrosRapidosAutomaticos(columns, rows, getFieldValue);
      // No celular cabem duas ou três pílulas: a do campo que a própria pessoa criou vem antes.
      return celular ? [...ids].sort((a, b) => Number(Boolean(porId.get(b)?.filtroRapido)) - Number(Boolean(porId.get(a)?.filtroRapido))) : ids;
    },
    [defaultIds, columns, rows, getFieldValue, celular, porId],
  );
  // Em páginas (D-PROD-874) as linhas podem chegar com a janela de um filtro aberta: as pílulas não mudam embaixo dela.
  const automaticosRef = useRef(calculados);
  if (!aberto && !folha) automaticosRef.current = calculados;
  const automaticos = automaticosRef.current;
  // As opções e a contagem de um filtro de coluna são do conjunto inteiro: abrir um deles traz o que falta da lista.
  const comTodas = useContext(ConjuntoInteiroContext);
  const olhandoAsLinhas = Boolean((aberto && porId.has(aberto)) || (folha && folha !== "ordem" && !(typeof folha === "object" && "tela" in folha)));
  useEffect(() => {
    if (olhandoAsLinhas) comTodas?.(() => {});
  }, [olhandoAsLinhas]);
  const cobertas = useMemo(() => new Set(daTela.map((f) => f.coluna).filter(Boolean)), [daTela]);
  // A coluna coberta por um filtro da tela não ganha pílula própria, nem salva de antes (D-PROD-237: sem duas pílulas
  // "Tipo de atividade").
  const fixos = useMemo(
    () => (salvos ?? automaticos).filter((id) => porId.has(id) && !cobertas.has(id)),
    [salvos, automaticos, porId, cobertas],
  );
  // Coluna filtrada por outro caminho (menu ⋮, "Filtrar por campo") também aparece na faixa.
  const naFaixa = useMemo(
    () => [...fixos, ...Object.keys(filters).filter((id) => porId.has(id) && !fixos.includes(id))],
    [fixos, filters, porId],
  );
  const ordens = useMemo(() => ordensDaTela ?? opcoesDeOrdenacao(columns), [ordensDaTela, columns]);
  const camposDoMais = useMemo(() => {
    const base = camposDaFaixa
      ? [...camposDaFaixa.map((id) => porId.get(id)).filter(Boolean), ...columns.filter((c) => !camposDaFaixa.includes(c.id))]
      : columns;
    return /** @type {typeof columns} */ (base).filter((c) => !cobertas.has(c.id));
  }, [camposDaFaixa, columns, porId, cobertas]);

  const [listaNoSistema, setListaNoSistema] = useState(
    /** @type {null | { titulo: string, opcoes: Array<{ id: string, rotulo: string }>, marcados: string[], aoEscolher: (id: string) => void, acao?: string, aoAcao?: () => void, naPagina: () => void }} */ (null),
  );

  const abrirOFiltroRef = useRef((/** @type {string} */ _id) => {});
  if (!slot) return null;

  const ordemAtual =
    ordens.find((o) => o.key === sort.key && o.dir === (sort.direction === "desc" ? "desc" : "asc"))?.label ??
    `${porId.get(sort.key)?.label ?? t("common.ordenar", "Ordenar")} ${sort.direction === "desc" ? "↓" : "↑"}`;
  const telaFora = daTela.filter(filtroDaTelaAtivo);
  const temFiltro = Object.keys(filters).length > 0 || telaFora.length > 0;
  const limparTudo = () => {
    onClearFilters();
    for (const f of telaFora) limparFiltroDaTela(f);
  };
  /** Valor do filtro da tela em palavras (período: "03/11 – 17/11"; sem datas, "Qualquer data"). @param {FiltroDaTela} f */
  const rotuloAtual = (f) =>
    f.tipo === "periodo" ? textoDoPeriodo(f.de, f.ate) || t("common.qualquerData", "Qualquer data") : f.opcoes.find((o) => o.value === f.valor)?.label ?? f.valor;
  const termoTela = buscaTela.trim().toLowerCase();
  /**
   * Lista de escolha única de um filtro da tela (pílula e folha do celular), com "Pesquisar…" acima de 8 opções.
   * @param {FiltroDeEscolha} f @param {(valor: string) => void} escolher
   */
  const listaDaTela = (f, escolher) => {
    const pesquisavel = f.opcoes.length > (emCelular() ? 0 : 8);
    const visiveis = pesquisavel && termoTela ? f.opcoes.filter((o) => o.label.toLowerCase().includes(termoTela)) : f.opcoes;
    return (
      <>
        {pesquisavel ? <CampoDaJanela valor={buscaTela} onChange={setBuscaTela} onLimpar={() => setBuscaTela("")} rotulo={t("common.pesquisar", "Pesquisar {{rotulo}}", { rotulo: f.rotulo.toLowerCase() })} /> : null}
        <div className="mk-sel-lista b1-lista b1-fr-lista" role="listbox" aria-label={f.rotulo}>
          {visiveis.length === 0 ? <div className="mk-sel-vazio">{t("common.nenhumResultado", "Nenhum resultado")}</div> : null}
          {visiveis.map((o) => (
            <LinhaDaJanela key={o.value} rotulo={o.label} unica on={o.value === f.valor} onClick={() => escolher(o.value)} />
          ))}
        </div>
      </>
    );
  };

  /** As pílulas dos filtros da tela no celular, as ligadas primeiro. @param {FiltroDaTela[]} lista */
  const chipsNoCelular = (lista) =>
    [...lista]
      .sort((a, b) => Number(filtroDaTelaAtivo(b)) - Number(filtroDaTelaAtivo(a)))
      .map((f) => {
        const ativo = filtroDaTelaAtivo(f);
        return (
          <span
            key={`#tela:${f.id}`}
            className={cn("b1-fr-chip", ativo && "is-on")}
            data-filtro-tela={f.id}
          >
            <button
              type="button"
              className="b1-fr-chip__btn"
              aria-haspopup="dialog"
              aria-label={f.nome}
              onClick={() => tocarNaTela(f)}
            >
              <span className="b1-fr-chip__rot">{f.rotulo}</span>
              {ativo ? null : <ChevronDown className="b1-fr-chip__seta" size={14} aria-hidden />}
            </button>
            {ativo ? (
              <button
                type="button"
                className="b1-fr-chip__x"
                aria-label={t("common.tirarFiltroDe", "Tirar filtro de {{rotulo}}", { rotulo: f.rotulo })}
                onClick={() => limparFiltroDaTela(f)}
              >
                <X size={13} aria-hidden />
              </button>
            ) : null}
          </span>
        );
      });

  /** @param {string} id */
  const alternarNaFaixa = (id) => {
    const proximo = fixos.includes(id) ? fixos.filter((x) => x !== id) : [...fixos, id];
    if (naFaixa.includes(id) && filters[id]) onFilterChange(id, null);
    setSalvos(proximo);
    gravarFaixa(chave, proximo);
  };

  /** @param {string} id */
  const linhasDe = (id) => (rowsFor ? rowsFor(id) : rows);
  /** @param {string} id */
  const valoresDaColuna = (id) => linhasDe(id).map((r) => String(getFieldValue(r, id) ?? ""));

  const termoCampo = buscaCampo.trim().toLowerCase();

  const totalDeLinhas = rows.length;
  const conta = textoDoTotal({ mostrados: mostrados ?? totalDeLinhas, totais: totalDeLinhas, nomes });

  /** Tudo o que a pílula e a janela de um filtro precisam. @param {string} id */
  const infoDoFiltro = (id) => {
    const col = porId.get(id);
    const rotulo = rotuloDoFiltro(col);
    const tipo = tipoFiltroDaColuna(id, col);
    const ehCor = col?.cellKind === "cor";
    const txtValor = (/** @type {string} */ v) => (ehCor ? col?.corNomes?.[v.toLowerCase()] ?? v : rotuloDoValor(v));
    const f = filters[id];
    const n = f?.valores ? f.valores.size : 0;
    const regra = textoDaRegra(f, tipo);
    const ativo = Boolean(f) && (n > 0 || Boolean(regra));
    const marcados = n === 1 ? txtValor([.../** @type {Set<string>} */ (f.valores)][0]) : n > 1 ? `${n} escolhidos` : "";
    const valor = ativo ? [marcados, regra].filter(Boolean).join(" · ") : "";
    // D-PROD-564: a pílula ligada mostra só o nome do filtro (cheia) e, com mais de um valor marcado, quantos.
    const quantos = ativo ? n + (regra ? 1 : 0) : 0;
    return { col, rotulo, tipo, ehCor, f, ativo, valor, quantos };
  };

  /**
   * Janela (ou folha) do filtro de uma coluna.
   * @param {string} id
   * @param {{ onAplicar: (novo: FiltroDaColuna | null) => void, onCancelar: () => void, semRodape?: boolean }} opc
   */
  const janelaDoFiltro = (id, { onAplicar, onCancelar, semRodape = false }) => {
    const { col, rotulo, tipo, ehCor, f } = infoDoFiltro(id);
    const base = linhasDe(id);
    return (
      <JanelaDoFiltro
        rotulo={rotulo || id}
        tipo={tipo}
        comCondicao={!semCondicao(col)}
        corNomes={col?.corNomes}
        ehCor={ehCor}
        valoresDaBase={base.map((r) => String(getFieldValue(r, id) ?? ""))}
        atual={f ?? null}
        contarComo={(previa) =>
          textoDoTotal({
            mostrados: previa ? base.filter((r) => casaNoFiltroColuna(previa, tipo, String(getFieldValue(r, id) ?? ""))).length : base.length,
            totais: rows.length,
            nomes,
          })
        }
        onCancelar={onCancelar}
        onAplicar={onAplicar}
        semRodape={semRodape}
        controleRef={semRodape ? controleDaFolha : undefined}
        onConta={semRodape ? setContaDaFolha : undefined}
      />
    );
  };

  /** @param {string} id */
  const chipDoFiltro = (id) => {
    const { rotulo, ativo, valor, quantos } = infoDoFiltro(id);
    const aberta = aberto === id;
    return (
      <span key={id} className={cn("b1-fr-chip", ativo && "is-on", aberta && "is-open")}>
        <JanelaDaFaixa
          open={aberta}
          onOpenChange={(o) => setAberto((a) => trocaJanela(a, id, o))}
          rotulo={rotulo || id}
          trigger={
            <button
              type="button"
              className="b1-fr-chip__btn"
              aria-haspopup="dialog"
              aria-expanded={aberta}
              aria-label={ativo ? t("common.filtrado", "{{rotulo}}: filtrado", { rotulo }) : rotulo || id}
              title={ativo && valor ? `${rotulo}: ${valor}` : rotulo || id}
            >
              <span className="b1-fr-chip__rot">{rotulo}</span>
              <ContaDaPilula quantos={quantos} />
              {!ativo ? <ChevronDown className="b1-fr-chip__seta" size={14} aria-hidden /> : null}
            </button>
          }
        >
          {aberta
            ? janelaDoFiltro(id, {
                onCancelar: () => setAberto(null),
                onAplicar: (novo) => {
                  onFilterChange(id, novo);
                  setAberto(null);
                },
              })
            : null}
        </JanelaDaFaixa>
        {ativo ? (
          <button
            type="button"
            className="b1-fr-chip__x"
            aria-label={t("common.tirarFiltroDe", "Tirar filtro de {{rotulo}}", { rotulo })}
            title={t("common.tirarFiltroDe", "Tirar filtro de {{rotulo}}", { rotulo })}
            onClick={(e) => {
              e.stopPropagation();
              onFilterChange(id, null);
            }}
          >
            <X size={13} aria-hidden />
          </button>
        ) : null}
      </span>
    );
  };

  /**
   * Pílula de um filtro da tela: escolha única, como "Ordenar" (ou o período "De / Até", D-PROD-237); o ✕ volta ao
   * padrão. @param {FiltroDaTela} f
   */
  const chipDaTela = (f) => {
    const idJanela = `#tela:${f.id}`;
    const aberta = aberto === idJanela;
    const ativo = filtroDaTelaAtivo(f);
    return (
      <span key={idJanela} className={cn("b1-fr-chip", ativo && "is-on", aberta && "is-open")} data-filtro-tela={f.id}>
        <JanelaDaFaixa
          open={aberta}
          onOpenChange={(o) => {
            setAberto((a) => trocaJanela(a, idJanela, o));
            setBuscaTela("");
          }}
          rotulo={f.rotulo}
          trigger={
            <button
              type="button"
              role="combobox"
              className="b1-fr-chip__btn"
              aria-haspopup="dialog"
              aria-expanded={aberta}
              aria-label={f.nome}
              title={`${f.rotulo}: ${rotuloAtual(f)}`}
            >
              <span className="b1-fr-chip__rot">{f.rotulo}</span>
              {!ativo ? <ChevronDown className="b1-fr-chip__seta" size={14} aria-hidden /> : null}
            </button>
          }
        >
          {f.tipo === "periodo" ? (
            aberta ? (
              <JanelaDoPeriodo
                filtro={f}
                onCancelar={() => setAberto(null)}
                onAplicar={(p) => {
                  f.onChange(p);
                  setAberto(null);
                }}
              />
            ) : null
          ) : (
            listaDaTela(f, (valor) => {
              f.onChange(valor);
              setAberto(null);
            })
          )}
        </JanelaDaFaixa>
        {ativo ? (
          <button
            type="button"
            className="b1-fr-chip__x"
            aria-label={t("common.tirarFiltroDe", "Tirar filtro de {{rotulo}}", { rotulo: f.rotulo })}
            title={t("common.tirarFiltroDe", "Tirar filtro de {{rotulo}}", { rotulo: f.rotulo })}
            onClick={(e) => {
              e.stopPropagation();
              limparFiltroDaTela(f);
            }}
          >
            <X size={13} aria-hidden />
          </button>
        ) : null}
      </span>
    );
  };

  const ordemAberta = aberto === "#ordem";
  const maisAberto = aberto === "#mais";

  /** Celular: tira um filtro (da faixa ou da tela) sem abrir a folha dele. @param {string} id */
  const tirarFiltroCelular = (id) => {
    if (id.startsWith("#tela:")) {
      const f = daTela.find((x) => x.id === id.slice(6));
      if (f) limparFiltroDaTela(f);
      return;
    }
    onFilterChange(id, null);
  };

  const fecharFolhas = () => {
    setFolha(null);
    onMenuCelularChange?.(false);
  };
  // D-PROD-524 — um modelo só nos botões de filtro, o mesmo da pesquisa e do "Configurar colunas": a folha. No iPhone
  // (app instalado) a escolha simples é a lista do sistema, a folha da Apple; período, data, condição e várias
  // marcas, e qualquer recusa do sistema, abrem a folha da página. Um toque abre uma folha só.
  /**
   * @param {{ titulo: string, opcoes: Array<{ id: string, rotulo: string }>, marcados: string[], aoEscolher: (id: string) => void,
   *   acao?: string, aoAcao?: () => void }} pedido
   * @param {() => void} naPagina a folha da página, no lugar da do sistema
   */
  const abrirEscolha = (pedido, naPagina) => {
    if (listaNoSistema || folha) return;
    if (!listaDoSistemaDisponivel()) return naPagina();
    setListaNoSistema({ ...pedido, naPagina });
  };
  /** @param {FiltroDaTela} f */
  const tocarNaTela = (f) => {
    const folhaDoFiltro = () => abrirFolha({ tela: f.id }, false);
    if (f.tipo === "periodo") return folhaDoFiltro();
    abrirEscolha(
      {
        titulo: f.rotulo,
        opcoes: f.opcoes.map((o) => ({ id: o.value, rotulo: o.label })),
        marcados: f.valor != null && f.valor !== "" ? [String(f.valor)] : [],
        aoEscolher: (escolhido) => {
          if (escolhido !== f.valor) f.onChange(escolhido);
        },
      },
      folhaDoFiltro,
    );
  };
  /** @param {string} id */
  const abrirOFiltroDaColuna = (id) => {
    const folhaDoFiltro = () => abrirFolha({ fr: id }, false);
    const { tipo, ehCor, col, f } = infoDoFiltro(id);
    const unicos = [...new Set(valoresDaColuna(id))];
    if (tipo === "data" || unicos.length === 0) return folhaDoFiltro();
    const vazio = (/** @type {string} */ v) => v === "" || v === "-" || v === "–";
    // Vazio vira "Sem informação" antes do nome da cor, como na `JanelaDoFiltro`: nenhuma linha sem nome na lista.
    const txt = (/** @type {string} */ v) => (vazio(v) ? rotuloDoValor(v) : ehCor ? col?.corNomes?.[v.toLowerCase()] ?? v : v);
    unicos.sort((a, b) => Number(vazio(a)) - Number(vazio(b)) || COLLATOR.compare(txt(a), txt(b)));
    const so = f && !f.op && f.valores?.size === 1 ? [...f.valores][0] : null;
    abrirEscolha(
      {
        titulo: rotuloDoFiltro(col) || id,
        opcoes: [{ id: "#todos", rotulo: t("common.todos", "Todos") }, ...unicos.map((v) => ({ id: `v:${v}`, rotulo: txt(v) }))],
        marcados: [f ? (so !== null ? `v:${so}` : "") : "#todos"].filter(Boolean),
        acao: t("common.maisOpcoes", "Mais opções"),
        aoAcao: folhaDoFiltro,
        aoEscolher: (escolhido) => {
          if (escolhido === "#todos") onFilterChange(id, null);
          else onFilterChange(id, { op: "", v1: "", v2: "", valores: new Set([escolhido.slice(2)]) });
        },
      },
      folhaDoFiltro,
    );
  };

  abrirOFiltroRef.current = abrirOFiltroDaColuna;
  /** @param {string} id */
  const tocarNaColuna = (id) => (comTodas ? comTodas(() => abrirOFiltroRef.current(id)) : abrirOFiltroDaColuna(id));

  // D-PROD-495: a folha de um filtro aberta pela faixa fecha de volta na lista; aberta pelo menu "Filtros", volta a ele.
  /** @param {'ordem' | 'mais' | { fr: string } | { tela: string }} alvo @param {boolean} peloMenu */
  const abrirFolha = (alvo, peloMenu) => {
    doMenu.current = peloMenu;
    setFolha(alvo);
  };
  const voltarAoMenu = () => {
    if (doMenu.current) setFolha("menu");
    else fecharFolhas();
  };
  /** O "Limpar" do cabeçalho da folha (no lugar do ✕, só com filtro ligado): tira o filtro e fecha. @param {() => void} aoTocar */
  const botaoLimpar = (aoTocar) => (
    <button type="button" className="mk-sheet__limpar" onClick={aoTocar}>
      {t("common.limpar", "Limpar")}
    </button>
  );
  /** @param {() => void} aoTocar @param {string} rotulo */
  const botaoOk = (aoTocar, rotulo = t("common.aplicar", "Aplicar")) => (
    <button type="button" className="mk-sheet__new mk-btn-ok" aria-label={rotulo} title={rotulo} onClick={aoTocar}>
      <Check aria-hidden />
    </button>
  );
  let folhaCelular = null;
  if (celular && folha) {
    let titulo = "";
    let aside = "";
    /** @type {React.ReactNode} */
    let acao = null;
    /** @type {React.ReactNode} */
    let corpo = null;
    /** @type {React.ReactNode} */
    let inicio = null;
    let aoFechar = voltarAoMenu;
    if (folha === "menu") {
      titulo = t("common.filtros", "Filtros");
      aside = conta;
      aoFechar = fecharFolhas;
      acao = (
        <button
          type="button"
          className="mk-sheet__new"
          aria-label={t("common.adicionarFiltro", "Adicionar filtro")}
          title={t("common.adicionarFiltro", "Adicionar filtro")}
          onClick={() => {
            setBuscaCampo("");
            abrirFolha("mais", true);
          }}
        >
          <Plus aria-hidden />
        </button>
      );
      if (temFiltro) inicio = botaoLimpar(limparTudo);
      const itens = [
        { id: "#ordem", rotulo: t("common.ordenar", "Ordenar"), valor: ordemAtual, ativo: false },
        ...daTela.map((f) => ({ id: `#tela:${f.id}`, rotulo: f.rotulo, valor: rotuloAtual(f), ativo: filtroDaTelaAtivo(f) })),
        ...naFaixa.map((id) => {
          const info = infoDoFiltro(id);
          return { id, rotulo: info.rotulo, valor: info.valor || t("common.todos", "Todos"), ativo: info.ativo };
        }),
      ];
      corpo = (
        <>
          <div className="mk-sel-lista b1-lista b1-fr-lista" role="list" aria-label={t("common.filtros", "Filtros")}>
            {itens.map((it) => (
              <div key={it.id} className={cn("b1-fr-nav-linha", it.ativo && "is-on")} role="listitem">
                <button
                  type="button"
                  className={cn("mk-sel-op b1-fr-op b1-fr-nav", it.ativo && "is-on")}
                  onClick={() => {
                    setBuscaTela("");
                    abrirFolha(it.id === "#ordem" ? "ordem" : it.id.startsWith("#tela:") ? { tela: it.id.slice(6) } : { fr: it.id }, true);
                  }}
                >
                  <span className="b1-fr-op__txt">{it.rotulo}</span>
                  <span className="b1-fr-nav__val">{it.valor}</span>
                  {it.ativo ? null : <ChevronRight className="b1-fr-nav__seta" size={16} aria-hidden />}
                </button>
                {it.ativo ? (
                  <button
                    type="button"
                    className="b1-fr-nav__x"
                    aria-label={t("common.tirarFiltroDe", "Tirar filtro de {{rotulo}}", { rotulo: it.rotulo })}
                    title={t("common.tirarFiltroDe", "Tirar filtro de {{rotulo}}", { rotulo: it.rotulo })}
                    onClick={() => tirarFiltroCelular(it.id)}
                  >
                    <X size={14} aria-hidden />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </>
      );
    } else if (folha === "ordem") {
      titulo = t("common.ordenar", "Ordenar");
      aside = t("common.escolhaQuemVemPrimeiro", "Escolha quem vem primeiro");
      acao = botaoOk(voltarAoMenu);
      corpo = (
        <div className="mk-sel-lista b1-lista b1-fr-lista" role="listbox" aria-multiselectable="true" aria-label={t("common.ordenar", "Ordenar")}>
          {ordens.map((o) => (
            <LinhaDaJanela
              key={`${o.key}:${o.dir}`}
              rotulo={o.label}
              unica
              on={o.key === sort.key && o.dir === (sort.direction === "desc" ? "desc" : "asc")}
              onClick={() => {
                onSortChange(o.key, o.dir);
                fecharFolhas();
              }}
            />
          ))}
        </div>
      );
    } else if (typeof folha === "object" && "tela" in folha) {
      const f = daTela.find((x) => x.id === folha.tela);
      titulo = f?.rotulo ?? "";
      // "Limpar" só com o filtro ligado; sem nada para limpar fica o ✕, como em toda folha.
      if (f && filtroDaTelaAtivo(f))
        inicio = botaoLimpar(() => {
          limparFiltroDaTela(f);
          voltarAoMenu();
        });
      if (f?.tipo === "periodo") {
        // Período (D-PROD-237): o ✓ do topo aplica (período invertido não aplica: o aviso fica na folha).
        acao = botaoOk(() => controleDaFolha.current?.aplicar());
        corpo = (
          <JanelaDoPeriodo
            filtro={f}
            semRodape
            controleRef={controleDaFolha}
            onCancelar={voltarAoMenu}
            onAplicar={(p) => {
              f.onChange(p);
              fecharFolhas();
            }}
          />
        );
      } else {
        acao = botaoOk(voltarAoMenu);
        corpo = f
          ? listaDaTela(f, (valor) => {
              f.onChange(valor);
              fecharFolhas();
            })
          : null;
      }
    } else if (folha === "mais") {
      titulo = t("common.filtrosRapidos", "Filtros rápidos");
      aside = t("common.marqueOQueApareceNaFaixa", "Marque o que aparece na faixa");
      acao = botaoOk(voltarAoMenu);
      corpo = (
        <>
          {camposDoMais.length > 8 ? <CampoDaJanela valor={buscaCampo} onChange={setBuscaCampo} onLimpar={() => setBuscaCampo("")} /> : null}
          <div className="mk-sel-lista b1-lista b1-fr-lista" role="listbox" aria-multiselectable="true" aria-label={t("common.filtrosRapidos", "Filtros rápidos")}>
            {camposDoMais
              .filter((c) => !termoCampo || rotuloDoFiltro(c).toLowerCase().includes(termoCampo))
              .map((c) => (
                <LinhaDaJanela key={c.id} rotulo={rotuloDoFiltro(c)} on={naFaixa.includes(c.id)} onClick={() => alternarNaFaixa(c.id)} />
              ))}
          </div>
        </>
      );
    } else {
      const id = folha.fr;
      const infoFolha = infoDoFiltro(id);
      titulo = infoFolha.rotulo || id;
      aside = contaDaFolha;
      acao = botaoOk(() => controleDaFolha.current?.aplicar());
      if (infoFolha.ativo)
        inicio = botaoLimpar(() => {
          onFilterChange(id, null);
          voltarAoMenu();
        });
      corpo = janelaDoFiltro(id, {
        semRodape: true,
        onCancelar: voltarAoMenu,
        onAplicar: (novo) => {
          onFilterChange(id, novo);
          fecharFolhas();
        },
      });
    }
    folhaCelular = (
      <MobileSheet open onClose={aoFechar} label={titulo} title={titulo} aside={aside} headerAction={acao} headerStart={inicio} permissaoExplicita className="mk-base1-sheet" role="dialog">
        <div className="b1-lista-pop b1-fr-sheet">{corpo}</div>
      </MobileSheet>
    );
  }

  return (
    <>
    {folhaCelular}
    {celular && listaNoSistema ? <ListaDoFiltroNoSistema pedido={listaNoSistema} onFechar={() => setListaNoSistema(null)} /> : null}
    {createPortal(
    <div data-permissao-explicita="" className="b1-fr no-print" data-testid="b1-filtros-rapidos">
      {celular ? (
        <div className="b1-fr__faixa b1-fr__faixa--cel">
          <button
            type="button"
            className="b1-fr-add"
            aria-haspopup="dialog"
            aria-label={t("common.adicionarOuTirarFiltros", "Adicionar ou tirar filtros")}
            onClick={() => abrirFolha("mais", false)}
          >
            <Plus size={14} aria-hidden />
            <span>{t("common.filtro2", "Filtro")}</span>
          </button>
          <div className="b1-fr__chips" role="toolbar" aria-label={t("common.filtrosRapidos", "Filtros rápidos")}>
            {temFiltro ? (
              <button type="button" className="b1-fr-add" onClick={limparTudo}>
                <X size={14} aria-hidden />
                <span>{t("common.limpar", "Limpar")}</span>
              </button>
            ) : null}
            {chipsNoCelular(daTela.filter((f) => !f.depois))}
            {[...naFaixa]
              .sort((a, b) => Number(infoDoFiltro(b).ativo) - Number(infoDoFiltro(a).ativo))
              .map((id) => {
                const { rotulo, ativo, quantos } = infoDoFiltro(id);
                return (
                  <span key={id} className={cn("b1-fr-chip", ativo && "is-on")}>
                    <button
                      type="button"
                      className="b1-fr-chip__btn"
                      aria-haspopup="dialog"
                      aria-label={ativo ? t("common.filtrado", "{{rotulo}}: filtrado", { rotulo }) : rotulo}
                      onClick={() => tocarNaColuna(id)}
                    >
                      <span className="b1-fr-chip__rot">{rotulo}</span>
                      <ContaDaPilula quantos={quantos} />
                      {ativo ? null : <ChevronDown className="b1-fr-chip__seta" size={14} aria-hidden />}
                    </button>
                    {ativo ? (
                      <button
                        type="button"
                        className="b1-fr-chip__x"
                        aria-label={t("common.tirarFiltroDe", "Tirar filtro de {{rotulo}}", { rotulo })}
                        onClick={() => onFilterChange(id, null)}
                      >
                        <X size={13} aria-hidden />
                      </button>
                    ) : null}
                  </span>
                );
              })}
            {chipsNoCelular(daTela.filter((f) => f.depois))}
          </div>
        </div>
      ) : (
      <div className="b1-fr__faixa">
        <JanelaDaFaixa
          open={maisAberto}
          onOpenChange={(o) => {
            if (!o && !maisAberto) return; // fechamento atrasado de outra janela da faixa (ver `trocaJanela`)
            setAberto((a) => trocaJanela(a, "#mais", o));
            setBuscaCampo("");
          }}
          rotulo={t("common.filtrosRapidos", "Filtros rápidos")}
          trigger={
            <button
              type="button"
              className={cn("b1-fr-add", maisAberto && "is-open")}
              aria-haspopup="dialog"
              aria-expanded={maisAberto}
              aria-label={t("common.adicionarOuTirarFiltros", "Adicionar ou tirar filtros")}
              title={t("common.adicionarOuTirarFiltros", "Adicionar ou tirar filtros")}
            >
              <Plus size={14} aria-hidden />
              <span>{t("common.filtro2", "Filtro")}</span>
            </button>
          }
        >
          {camposDoMais.length > 8 ? (
            <CampoDaJanela valor={buscaCampo} onChange={setBuscaCampo} onLimpar={() => setBuscaCampo("")} />
          ) : null}
          <div className="mk-sel-lista b1-lista b1-fr-lista" role="listbox" aria-multiselectable="true" aria-label={t("common.filtrosRapidos", "Filtros rápidos")}>
            {camposDoMais
              .filter((c) => !termoCampo || rotuloDoFiltro(c).toLowerCase().includes(termoCampo))
              .map((c) => (
                <LinhaDaJanela key={c.id} rotulo={rotuloDoFiltro(c)} on={naFaixa.includes(c.id)} onClick={() => alternarNaFaixa(c.id)} />
              ))}
          </div>
        </JanelaDaFaixa>
        <span className="b1-fr__sep" aria-hidden="true" />
        <div className="b1-fr__trilho">
          <button
            type="button"
            className="b1-fr__seta b1-fr__seta--ini"
            tabIndex={-1}
            aria-label={t("common.verFiltrosAnteriores", "Ver filtros anteriores")}
            title={t("common.verFiltrosAnteriores", "Ver filtros anteriores")}
            onClick={(e) => {
              e.stopPropagation();
              rolarFaixa(-1);
            }}
          >
            <ChevronLeft aria-hidden />
          </button>
          <div
            ref={chipsRef}
            className="b1-fr__chips"
            role="toolbar"
            aria-label={t("common.filtrosRapidos", "Filtros rápidos")}
            onScroll={medirFaixa}
            onWheel={rodaNaFaixa}
            onPointerDown={iniciarArrasto}
            onPointerMove={moverArrasto}
            onPointerUp={terminarArrasto}
            onPointerCancel={terminarArrasto}
            onClickCapture={(e) => {
              if (!arrastou.current) return;
              arrastou.current = false;
              e.stopPropagation();
              e.preventDefault();
            }}
          >
            <span className={cn("b1-fr-chip b1-fr-chip--ordem", ordemAberta && "is-open")}>
              <JanelaDaFaixa
                open={ordemAberta}
                onOpenChange={(o) => setAberto((a) => trocaJanela(a, "#ordem", o))}
                rotulo={t("common.ordenar", "Ordenar")}
                trigger={
                  <button
                    type="button"
                    className="b1-fr-chip__btn"
                    aria-haspopup="dialog"
                    aria-expanded={ordemAberta}
                    aria-label={t("common.ordenar", "Ordenar")}
                    title={ordemAtual ? t("common.ordenar2", "Ordenar: {{ordemAtual}}", { ordemAtual }) : t("common.ordenar", "Ordenar")}
                  >
                    <ArrowUpDown className="b1-fr-chip__ic" size={14} aria-hidden />
                    {/* D-PROD-564: a pílula diz só o nome; a ordem escolhida fica no título e no ✓ da janela */}
                    <span className="b1-fr-chip__rot">{t("common.ordenar", "Ordenar")}</span>
                    <ChevronDown className="b1-fr-chip__seta" size={14} aria-hidden />
                  </button>
                }
              >
                <div className="mk-sel-lista b1-lista b1-fr-lista" role="listbox" aria-multiselectable="true" aria-label={t("common.ordenar", "Ordenar")}>
                  {ordens.map((o) => (
                    <LinhaDaJanela
                      key={`${o.key}:${o.dir}`}
                      rotulo={o.label}
                      unica
                      on={o.key === sort.key && o.dir === (sort.direction === "desc" ? "desc" : "asc")}
                      onClick={() => {
                        onSortChange(o.key, o.dir);
                        setAberto(null);
                      }}
                    />
                  ))}
                </div>
              </JanelaDaFaixa>
            </span>
            <span className="b1-fr__sep" aria-hidden="true" />
            {daTela.filter((f) => !f.depois).map(chipDaTela)}
            {naFaixa.map(chipDoFiltro)}
            {daTela.filter((f) => f.depois).map(chipDaTela)}
          </div>
          <button
            type="button"
            className="b1-fr__seta b1-fr__seta--fim"
            tabIndex={-1}
            aria-label={t("common.verMaisFiltros", "Ver mais filtros")}
            title={t("common.verMaisFiltros", "Ver mais filtros")}
            onClick={(e) => {
              e.stopPropagation();
              rolarFaixa(1);
            }}
          >
            <ChevronRight aria-hidden />
          </button>
        </div>
      </div>
      )}
      <div className="b1-fr__resumo" aria-live="polite" data-conta={conta}>
        {/* No celular o "Limpar" já é o primeiro chip da faixa; o link repetido embaixo sai (D-PROD-503). */}
        {temFiltro && !celular ? (
          <button type="button" className="b1-fr__limpar" onClick={limparTudo}>
            {t("common.limparFiltros", "Limpar filtros")}
          </button>
        ) : null}
      </div>
    </div>,
    slot,
    )}
    </>
  );
}
