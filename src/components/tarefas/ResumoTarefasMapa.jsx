import { CORES_PRIORIDADE_TAREFA } from "@/lib/tarefas/prioridade";
import React from "react";
import { ClipboardList, MessageSquare, Paperclip, Plus } from "lucide-react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { Abas, Busca, Chip, Item, Kpis, ListaItens, RodapePilulas, Segmentado, Vazio } from "@/components/mapa/detalhes-lote/blocos";
import { STATUS_TAREFA, estaAtrasada, normalizarStatus, textoDoPrazo } from "@/lib/tarefas/regrasDaTarefa";
import { hojeNoFuso } from "@/lib/diaCivil";
import { ehMinhaTarefa } from "@/lib/tarefas/permissoesDaTarefa";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/*
 * D-PROD-321 — Tarefas, parte 2: o resumo das tarefas no estilo dos detalhes do lote (casca v12), no lugar da
 * grade de cadastro. Números do topo, um cartão por tarefa (toque abre os detalhes) e "Nova tarefa" no rodapé.
 *
 * D-PROD-398 (Fatia 3): abas Pendentes · Andamento (com as pausadas) · Concluídas (com as canceladas) · Todas, cada
 * uma com o número; busca pelo título e pela descrição; "Minhas tarefas" / "Todas"; selo ATRASADA (com a hora do
 * prazo), prazo com hora, e o número de comentários e de anexos. A aba e o filtro escolhidos ficam guardados no
 * aparelho.
 */

const { PENDENTE, EM_ANDAMENTO, PAUSADA, CONCLUIDA, CANCELADA } = STATUS_TAREFA;

const PESO_PRIORIDADE = { Urgente: -1, Alta: 0, Média: 1, Baixa: 2 };
/** Cor da prioridade: a mesma dos alfinetes e dos detalhes. */
export const COR_PRIORIDADE = CORES_PRIORIDADE_TAREFA;
// O selo destaca a Urgente e a Alta; a cor de cada prioridade fica no quadradinho do cartão.
const TOM_PRIORIDADE = { Urgente: "atencao", Alta: "atencao", Média: "neutro", Baixa: "neutro" };

/** As abas: o que cada uma mostra. */
const ABAS = Object.freeze({
  pendentes: { get rotulo() { return t("activities.pendentes", "Pendentes"); }, entra: (s) => s === PENDENTE },
  andamento: { get rotulo() { return t("activities.andamento", "Andamento"); }, entra: (s) => s === EM_ANDAMENTO || s === PAUSADA },
  concluidas: { get rotulo() { return t("activities.concluidas", "Concluídas"); }, entra: (s) => s === CONCLUIDA || s === CANCELADA },
  todas: { get rotulo() { return t("activities.todas", "Todas"); }, entra: () => true },
});
const ABA_PADRAO = "pendentes";

/** Onde a aba e o filtro ficam guardados (só neste aparelho). */
export const CHAVE_PREFERENCIA_LISTA = "maike:tarefas:lista:v1";

/** @returns {{ aba: string, quem: "minhas" | "todas" }} */
const lerPreferencia = () => {
  const padrao = { aba: ABA_PADRAO, quem: /** @type {"minhas" | "todas"} */ ("todas") };
  try {
    const salvo = JSON.parse(window.localStorage.getItem(CHAVE_PREFERENCIA_LISTA) || "null");
    return {
      aba: salvo && Object.prototype.hasOwnProperty.call(ABAS, salvo.aba) ? salvo.aba : padrao.aba,
      quem: salvo?.quem === "minhas" ? "minhas" : "todas",
    };
  } catch {
    return padrao;
  }
};

/** @param {{ aba: string, quem: string }} pref */
const gravarPreferencia = (pref) => {
  try {
    window.localStorage.setItem(CHAVE_PREFERENCIA_LISTA, JSON.stringify(pref));
  } catch {
    // Sem espaço ou sem permissão: a lista funciona igual, só não lembra da próxima vez.
  }
};

/** Texto sem acento e em minúsculas, para a busca. @param {unknown} v */
const semAcento = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** O fuso quando a fazenda não diz o dela: o mesmo `FUSO_PADRAO_TAREFA` das regras da tarefa (e do servidor). */
const FUSO_PADRAO = "America/Sao_Paulo";

/**
 * D-PROD-567 — o meio-dia de `dia` (AAAA-MM-DD) no fuso da fazenda, em ms (a mesma conta de hora de parede de
 * `estaAtrasada`). Fuso inválido: o padrão das tarefas.
 * @param {string} dia @param {string} fuso
 */
export const meioDiaNoFuso = (dia, fuso) => {
  const base = Date.parse(`${dia}T12:00:00Z`);
  if (Number.isNaN(base)) return NaN;
  /** @param {string} timeZone */
  const parede = (timeZone) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
        .formatToParts(new Date(base))
        .map((x) => [x.type, x.value])
    );
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  };
  let local;
  try {
    local = parede(fuso);
  } catch {
    local = parede(FUSO_PADRAO);
  }
  return base - (local - base);
};

/**
 * A hora usada para "atrasada". Com `hoje` igual ao dia de agora NO FUSO DA FAZENDA, vale o relógio (a hora do prazo
 * conta); com outro dia (um teste), vale o meio-dia desse dia no fuso da fazenda (D-PROD-567: antes, -03:00 fixo).
 * @param {string | undefined} hoje @param {number} agoraMs @param {string} fuso
 */
const momentoDeReferencia = (hoje, agoraMs, fuso) => {
  if (!hoje || hoje === hojeNoFuso(fuso, new Date(agoraMs))) return agoraMs;
  const meioDia = meioDiaNoFuso(hoje, fuso);
  return Number.isNaN(meioDia) ? agoraMs : meioDia;
};

/** Os nomes dos responsáveis: a lista nova, ou o responsável antigo. @param {any} t */
const nomesDosResponsaveis = (t) => {
  const lista = Array.isArray(t?.responsaveis) ? t.responsaveis.map((r) => String(r?.nome || "").trim()).filter(Boolean) : [];
  if (lista.length > 2) return `${lista[0]} +${lista.length - 1}`;
  if (lista.length) return lista.join(", ");
  return t?.responsavel || "";
};

/**
 * @param {any} t
 * @param {(p: string) => string} prioridadeDe
 * @param {number} agoraMs
 * @param {string} fuso o fuso da fazenda (D-PROD-567)
 */
const descrever = (t, prioridadeDe, agoraMs, fuso) => {
  const status = normalizarStatus(t?.status || PENDENTE) || PENDENTE;
  const aberta = status !== CONCLUIDA && status !== CANCELADA;
  const prazo = textoDoPrazo(t);
  const atrasada = aberta && estaAtrasada(t, agoraMs, fuso);
  const prioridade = prioridadeDe(t?.prioridade || "Média");
  // Prazo para ordenar: dia + hora (sem hora = fim do dia).
  const ordemPrazo = String(t?.data_prevista || "").slice(0, 10) ? `${String(t.data_prevista).slice(0, 10)} ${t?.hora_prevista || "99:99"}` : "";
  return { t, status, aberta, prazo, ordemPrazo, atrasada, prioridade };
};

/** @typedef {ReturnType<typeof descrever>} Descrita */

/** Abertas: atrasadas primeiro, depois a prioridade, o prazo e o título. @param {Descrita} a @param {Descrita} b */
const ordemAbertas = (a, b) =>
  Number(b.atrasada) - Number(a.atrasada) ||
  (PESO_PRIORIDADE[a.prioridade] ?? 1) - (PESO_PRIORIDADE[b.prioridade] ?? 1) ||
  (a.ordemPrazo || "9999").localeCompare(b.ordemPrazo || "9999") ||
  String(a.t?.titulo || "").localeCompare(String(b.t?.titulo || ""), "pt-BR");

/** Encerradas: a mais recente primeiro. @param {Descrita} a @param {Descrita} b */
const ordemEncerradas = (a, b) =>
  String(b.t?.data_conclusao || b.t?.updated_date || "").localeCompare(String(a.t?.data_conclusao || a.t?.updated_date || ""));

/** Abertas antes, na ordem delas; depois as encerradas. @param {Descrita} a @param {Descrita} b */
const ordemGeral = (a, b) => Number(b.aberta) - Number(a.aberta) || (a.aberta ? ordemAbertas(a, b) : ordemEncerradas(a, b));

/** Número pequeno com ícone (comentários, anexos); só quando há. @param {{ icone: any, n: unknown, nome: string }} p */
function Contador({ icone: Icone, n, nome }) {
  const total = Number(n) || 0;
  if (total <= 0) return null;
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${total} ${nome}`} title={`${total} ${nome}`} data-mk-contador={nome}>
      <Icone size={13} aria-hidden="true" />
      <span aria-hidden="true">{total}</span>
    </span>
  );
}

/** Rótulo da aba em duas linhas (nome e número), para caber as quatro no celular. @param {{ nome: string, n: number }} p */
function RotuloAba({ nome, n }) {
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1.15 }}>
      <span>{nome}</span> <span style={{ fontSize: 11.5 }}>({n})</span>
    </span>
  );
}

/**
 * @param {{
 *   tarefas: any[],
 *   onAbrir: (tarefa: any) => void,
 *   onNova?: (() => void) | null,
 *   prioridadeDe: (p: string) => string,
 *   hoje?: string,
 *   fuso?: string | null,
 *   agora?: number,
 *   usuarioId?: string | null,
 *   titulo?: string,
 *   sub?: string,
 *   anim?: "empurrar" | "voltar" | null,
 * }} props
 *   `usuarioId`: a conta de quem usa (para "Minhas tarefas"); sem ela, o filtro não aparece.
 *   `agora`: o relógio (ms) — só para testes; sem ele, o do aparelho (conferido a cada minuto).
 *   `fuso`: o fuso da fazenda (`Empresa.fuso_horario`, D-PROD-567); sem ele, o padrão das tarefas (o do servidor).
 */
export default function ResumoTarefasMapa({ tarefas, onAbrir, onNova = null, prioridadeDe, hoje, fuso = null, agora, usuarioId = null, titulo = t("activities.tarefas", "Tarefas"), sub = "", anim = null }) {
  const [pref, setPref] = React.useState(lerPreferencia);
  const [busca, setBusca] = React.useState("");
  const mudarPref = (/** @type {Partial<{ aba: string, quem: "minhas" | "todas" }>} */ parte) => {
    setPref((atual) => {
      const nova = { ...atual, ...parte };
      gravarPreferencia(nova);
      return nova;
    });
  };
  const aba = pref.aba;
  const soMinhas = Boolean(usuarioId) && pref.quem === "minhas";

  // A hora do prazo pode vencer com a lista aberta: o relógio é conferido a cada minuto.
  const [relogio, setRelogio] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (typeof agora === "number") return undefined;
    const id = window.setInterval(() => setRelogio(Date.now()), 60 * 1000);
    return () => window.clearInterval(id);
  }, [agora]);
  const fusoDaFazenda = fuso || FUSO_PADRAO;
  const agoraMs = typeof agora === "number" ? agora : momentoDeReferencia(hoje, relogio, fusoDaFazenda);

  const todas = React.useMemo(
    () => (Array.isArray(tarefas) ? tarefas : []).map((t) => descrever(t, prioridadeDe, agoraMs, fusoDaFazenda)),
    [tarefas, prioridadeDe, agoraMs, fusoDaFazenda]
  );
  // Filtros que valem para todas as abas (os números das abas contam o que a pessoa vê).
  const visiveis = React.useMemo(() => {
    const termo = semAcento(busca.trim());
    return todas.filter(
      (x) =>
        (!soMinhas || ehMinhaTarefa(x.t, usuarioId)) &&
        (!termo || semAcento(x.t?.titulo).includes(termo) || semAcento(x.t?.descricao).includes(termo))
    );
  }, [todas, busca, soMinhas, usuarioId]);
  const contagem = React.useMemo(() => {
    /** @type {Record<string, number>} */
    const n = {};
    for (const [id, def] of Object.entries(ABAS)) n[id] = visiveis.filter((x) => def.entra(x.status)).length;
    return n;
  }, [visiveis]);
  const lista = React.useMemo(() => {
    const def = ABAS[aba] || ABAS[ABA_PADRAO];
    const ordem = aba === "concluidas" ? ordemEncerradas : aba === "todas" ? ordemGeral : ordemAbertas;
    return visiveis.filter((x) => def.entra(x.status)).sort(ordem);
  }, [visiveis, aba]);

  const abertas = visiveis.filter((x) => x.aberta);
  const encerradas = visiveis.filter((x) => !x.aberta);
  const kpis =
    aba === "concluidas"
      ? [
          { chave: "concluidas", rotulo: t("activities.concluidas", "Concluídas"), valor: encerradas.filter((x) => x.status === CONCLUIDA).length },
          { chave: "canceladas", rotulo: t("activities.canceladas", "Canceladas"), valor: encerradas.filter((x) => x.status === CANCELADA).length },
        ]
      : [
          { chave: "pendentes", rotulo: t("activities.pendentes", "Pendentes"), valor: abertas.filter((x) => x.status === PENDENTE).length },
          { chave: "andamento", rotulo: t("activities.andamento", "Andamento"), valor: abertas.filter((x) => x.status === EM_ANDAMENTO || x.status === PAUSADA).length },
          { chave: "atrasadas", rotulo: t("activities.atrasadas", "Atrasadas"), valor: abertas.filter((x) => x.atrasada).length, cor: "var(--ds-erro)" },
        ];

  const abas = Object.entries(ABAS).map(([id, def]) => ({ id, rotulo: <RotuloAba nome={def.rotulo} n={contagem[id]} /> }));

  const rodape = onNova ? (
    <RodapePilulas rotulo={t("activities.acoesDasTarefas", "Ações das tarefas")} itens={[{ chave: "nova", rotulo: t("activities.novaTarefa", "Nova tarefa"), icone: Plus, principal: true, onClick: onNova }]} />
  ) : null;

  const vazio = busca.trim()
    ? t("activities.nenhumaTarefaComEsseNome", "Nenhuma tarefa com esse nome.")
    : aba === "pendentes"
      ? t("activities.nenhumaTarefaPendente", "Nenhuma tarefa pendente.")
      : aba === "andamento"
        ? t("activities.nenhumaTarefaEmAndamento", "Nenhuma tarefa em andamento.")
        : aba === "concluidas"
          ? t("activities.nenhumaTarefaConcluidaOuCancelada", "Nenhuma tarefa concluída ou cancelada.")
          : t("activities.nenhumaTarefa", "Nenhuma tarefa.");

  return (
    <CascaDetalhe
      titulo={titulo}
      sub={sub}
      rodape={rodape}
      className="mk-dp-tarefas"
      // D-PROD-325: de volta dos detalhes, a lista entra deslizando como nas telas do lote.
      anim={anim}
      cabecalhoDoCorpo={<Abas abas={abas} ativa={ABAS[aba] ? aba : ABA_PADRAO} onMudar={(id) => mudarPref({ aba: id })} rotulo={t("activities.tarefas", "Tarefas")} />}
    >
      <Busca valor={busca} onMudar={setBusca} placeholder={t("activities.buscarTarefa", "Buscar tarefa")} rotulo={t("activities.buscarTarefaPeloNome", "Buscar tarefa pelo nome")} />
      {usuarioId ? (
        <Segmentado
          rotulo={t("activities.deQuemSaoAsTarefas", "De quem são as tarefas")}
          opcoes={[
            { valor: "minhas", rotulo: t("activities.minhasTarefas", "Minhas tarefas") },
            { valor: "todas", rotulo: t("activities.todas", "Todas") },
          ]}
          valor={soMinhas ? "minhas" : "todas"}
          onMudar={(v) => mudarPref({ quem: v === "minhas" ? "minhas" : "todas" })}
        />
      ) : null}
      <Kpis colunas={kpis.length} itens={kpis} />
      {lista.length ? (
        <ListaItens titulo={`${ABAS[aba]?.rotulo || t("activities.tarefas", "Tarefas")} (${lista.length})`} rotulo={t("activities.tarefas2", "Tarefas: {{aba}}", { aba: ABAS[aba]?.rotulo || "" }).trim()}>
          {lista.map(({ t: tt, status, atrasada, prazo, prioridade }) => {
            const local = tt?.area_nome || tt?.lote_nome || (tt?.setor_nome ? t("activities.semPasto", "{{setor}} (sem pasto)", { setor: tt.setor_nome }) : t("activities.semLocal", "Sem local"));
            const meta = [local, prazo ? t("activities.prazo2", "Prazo {{prazo}}", { prazo }) : t("activities.semPrazo", "Sem prazo"), nomesDosResponsaveis(tt) || t("maps.semResponsavel", "Sem responsável")].join(" · ");
            const linhaDeBaixo = (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {status === PAUSADA ? <Chip tom="neutro">{t("activities.pausada", "Pausada")}</Chip> : <span>{mostrarGravado(status)}</span>}
                {atrasada ? (
                  <Chip tom="atencao" style={{ background: "var(--ds-erro-fundo)", color: "var(--ds-erro)" }} data-mk-selo="atrasada">
                    {t("activities.atrasada", "ATRASADA")}
                  </Chip>
                ) : null}
                {/* D-PROD-324: feita ou alterada sem internet e ainda não enviada. */}
                {tt?._isOffline ? <span>{t("activities.aguardandoEnvio2", "· aguardando envio")}</span> : null}
                <Contador icone={MessageSquare} n={tt?.qtd_comentarios} nome={t("activities.comentarios2", "comentários")} />
                <Contador icone={Paperclip} n={tt?.qtd_anexos} nome={t("activities.anexos", "anexos")} />
              </span>
            );
            return (
              <Item
                key={tt?.id}
                icone={ClipboardList}
                cor={COR_PRIORIDADE[prioridade] || COR_PRIORIDADE.Média}
                titulo={String(tt?.titulo || t("activities.tarefa3", "Tarefa"))}
                meta={meta}
                sub={linhaDeBaixo}
                chip={<Chip tom={TOM_PRIORIDADE[prioridade] || "neutro"}>{mostrarGravado(prioridade, "prioridade")}</Chip>}
                chevron
                onClick={() => onAbrir(tt)}
              />
            );
          })}
        </ListaItens>
      ) : (
        <Vazio icone={ClipboardList}>{vazio}</Vazio>
      )}
    </CascaDetalhe>
  );
}
