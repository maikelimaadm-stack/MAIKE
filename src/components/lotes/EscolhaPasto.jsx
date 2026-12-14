import React, { useRef, useState } from "react";
import { ChevronDown, Lock, Search, X } from "lucide-react";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import PainelSelecao from "@/components/common/PainelSelecao";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";

const nomeArea = (area) => area?.nome || "";

/** Grupo dos pastos cujo setor não está na lista (ex.: setor inativo) — D-PROD-567 (item 8). */
export const SETOR_OUTROS = "__outros__";

/**
 * D-PROD-567 (item 8) — os pastos da folha. Com texto na pesquisa, procura em TODOS os pastos (de qualquer setor,
 * inclusive os do grupo "Outros") e cada um leva o setor ao lado do nome; sem texto, só os do setor marcado. Antes a
 * pesquisa só olhava o setor marcado ("Nenhum pasto" para um pasto de outro setor) e o pasto de setor inativo nunca
 * aparecia.
 * @param {{ setores: any[], areas: any[], setorId: string, busca: string }} p
 * @returns {{ setoresDaFolha: Array<{ id: string, nome: string }>, lista: Array<{ area: any, rotulo: string }> }}
 */
export function pastosDaEscolha({ setores, areas, setorId, busca }) {
  const listaSetores = Array.isArray(setores) ? setores : [];
  const listaAreas = Array.isArray(areas) ? areas : [];
  const conhecido = (/** @type {any} */ a) => listaSetores.some((s) => s.id === a.setor_id);
  const semSetorNaLista = listaAreas.filter((a) => !conhecido(a));
  const setoresDaFolha = [
    ...listaSetores.filter((s) => listaAreas.some((a) => a.setor_id === s.id)),
    ...(semSetorNaLista.length ? [{ id: SETOR_OUTROS, nome: "Outros" }] : []),
  ];
  const termo = String(busca || "").trim().toLowerCase();
  if (termo) {
    const nomeDoSetor = (/** @type {any} */ a) => listaSetores.find((s) => s.id === a.setor_id)?.nome || a.setor_nome || "Outros";
    return {
      setoresDaFolha,
      lista: listaAreas
        .filter((a) => nomeArea(a).toLowerCase().includes(termo))
        .map((area) => ({ area, rotulo: `${nomeArea(area)} · ${nomeDoSetor(area)}` })),
    };
  }
  const doSetor = setorId === SETOR_OUTROS ? semSetorNaLista : listaAreas.filter((a) => a.setor_id === setorId);
  return { setoresDaFolha, lista: doSetor.map((area) => ({ area, rotulo: nomeArea(area) })) };
}

/**
 * D-PROD-568 (item 7) — as opções da lista do sistema (iPhone): todos os pastos, cada um no grupo do seu setor (na
 * ordem da folha; os de setor fora da lista em "Outros"). A pesquisa do sistema procura em todas as opções, então o
 * nome de um pasto de outro setor também é achado (a mesma regra da D-PROD-567, item 8); o setor entra na busca.
 * @param {{ setores: any[], areas: any[] }} p
 * @returns {Array<{ id: string, rotulo: string, grupo: string, busca: string }>}
 */
export function opcoesDaListaDoSistema({ setores, areas }) {
  const { setoresDaFolha } = pastosDaEscolha({ setores, areas, setorId: "", busca: "" });
  return setoresDaFolha.flatMap((setor) =>
    pastosDaEscolha({ setores, areas, setorId: setor.id, busca: "" }).lista.map(({ area }) => ({
      id: String(area.id),
      rotulo: nomeArea(area),
      grupo: setor.nome,
      busca: `${nomeArea(area)} ${setor.nome}`,
    })),
  );
}

/**
 * D-PROD-432: escolha do pasto dos lançamentos de lote — um campo só, que abre a folha com a pesquisa, o setor
 * (um só, em botões) e os pastos do setor. A lista mostra só o nome do pasto: o setor já está escolhido em cima.
 *
 * D-PROD-451: a mesma escolha na tarefa ("área e setor da tarefa igual aos do lançamento"). Por isso `rotulo`,
 * `obrigatorio`, `vazio` e `onLimpar` (a tarefa pode ficar sem pasto); `travado` mostra o setor e o pasto que
 * vieram de fora (tarefa aberta num pasto ou num lote), com o cadeado, sem abrir a folha.
 *
 * @param {{ setores: any[], areas: any[], setorInicial?: string, value: string, onChange: (area: any) => void,
 *   rotulo?: string, obrigatorio?: boolean, vazio?: string, onLimpar?: () => void,
 *   travado?: boolean, textoTravado?: { setor?: string, pasto?: string } }} props
 */
export default function EscolhaPasto({ setores, areas, setorInicial = "", value, onChange, rotulo = "Entrando em", obrigatorio = true, vazio = "Escolha o pasto", onLimpar, travado = false, textoTravado }) {
  const ehCelular = useCelular();
  const campoRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const atual = areas.find((a) => a.id === value) || null;
  const [setorId, setSetorId] = useState("");
  const { setoresDaFolha: setoresComPasto, lista } = pastosDaEscolha({ setores, areas, setorId, busca });
  const setorAtual = setores.find((s) => s.id === atual?.setor_id) || null;
  // D-PROD-568 (item 7, R16): no iPhone a escolha é a lista do sistema, com a pesquisa e os setores como seções;
  // no site, no Android e se a ponte falhar, a folha da página continua igual.
  const noSistema = useListaDoSistema({
    aberta: aberto && !travado,
    titulo: rotulo,
    opcoes: aberto && !travado ? opcoesDaListaDoSistema({ setores, areas }) : [],
    marcados: value ? [String(value)] : [],
    dica: "Pesquisar pasto",
    vazio: "Nenhum pasto",
    ...(onLimpar && atual ? { limpar: "Sem pasto" } : {}),
    aoEscolher: (id) => {
      const area = areas.find((a) => String(a.id) === id);
      if (area) onChange(area);
    },
    aoLimpar: () => onLimpar?.(),
    aoFechar: () => setAberto(false),
  });

  if (travado) {
    const setor = textoTravado?.setor ?? setorAtual?.nome ?? "";
    const pasto = textoTravado?.pasto ?? nomeArea(atual);
    return (
      <div className="mk-mv__campo mk-mv__campo--travado" aria-readonly="true" data-testid="escolha-pasto-travada">
        <span className="mk-mv__rotulo"><Lock size={12} aria-label="bloqueado" />{rotulo}</span>
        <span className="mk-mv__valor">
          {setor ? `${setor} · ` : ""}<b>{pasto || "—"}</b>
        </span>
      </div>
    );
  }

  const abrir = () => {
    const inicial = atual ? (setores.some((s) => s.id === atual.setor_id) ? atual.setor_id : SETOR_OUTROS) : setorInicial;
    setSetorId(setoresComPasto.some((s) => s.id === inicial) ? inicial : setoresComPasto[0]?.id || "");
    setBusca("");
    setAberto(true);
  };
  const termo = busca.trim().toLowerCase();
  const lista = areas
    .filter((a) => a.setor_id === setorId)
    .filter((a) => !termo || nomeArea(a).toLowerCase().includes(termo));

  const gatilho = (
    <button
      ref={campoRef}
      type="button"
      className="mk-mv__campo mk-mv__escolha"
      aria-haspopup="dialog"
      aria-expanded={aberto}
      aria-label={rotulo}
      onClick={() => (aberto ? setAberto(false) : abrir())}
    >
      <span className="mk-mv__rotulo">{rotulo}{obrigatorio ? <> <span className="req">*</span></> : null}</span>
      <span className="mk-mv__valor mk-mv__valor--ativo">
        {atual ? <>{setorAtual?.nome ? `${setorAtual.nome} · ` : ""}<b>{nomeArea(atual)}</b></> : <span className="mk-mv__vazio">{vazio}</span>}
      </span>
      <ChevronDown size={18} className="mk-mv__chev" aria-hidden />
    </button>
  );

  if (!ehCelular) {
    const itensPainel = [
      ...(onLimpar && atual ? [{ value: "", label: "Sem pasto", texto: "Sem pasto" }] : []),
      ...lista.map((a) => ({ value: a.id, label: nomeArea(a), texto: nomeArea(a) })),
    ];
    const filtroSetor = setoresComPasto.length > 0 ? (
      <div className="mk-mv__setores mk-mv__setores-painel" role="radiogroup" aria-label="Setor">
        {setoresComPasto.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={s.id === setorId}
            className={`mk-mv__setor${s.id === setorId ? " is-on" : ""}`}
            onClick={() => setSetorId(s.id)}
          >
            {s.nome}
          </button>
        ))}
      </div>
    ) : null;

    return (
      <PainelSelecao
        open={aberto}
        onOpenChange={(v) => { if (v) abrir(); else setAberto(false); }}
        ancora={() => campoRef.current}
        itens={itensPainel}
        valor={value || null}
        buscaExterna={busca}
        onBuscaChange={setBusca}
        filtrarInterno={false}
        placeholderBusca="Pesquisar pasto…"
        ariaLabelBusca="Pesquisar pasto"
        ariaLabelLista="Pastos"
        rotulo={rotulo}
        vazio="Nenhum pasto"
        topoLista={filtroSetor}
        onEscolher={(val) => {
          if (!val) {
            onLimpar?.();
            return;
          }
          const area = areas.find((a) => a.id === val);
          if (area) onChange(area);
        }}
      >
        {gatilho}
      </PainelSelecao>
    );
  }

  return (
    <>
      {gatilho}
      {aberto && !noSistema ?
      <MobileSheet open onClose={() => setAberto(false)} label={rotulo} title={rotulo}>
          <div className="mk-mv__filtros">
          <div className="mk-mv__busca">
            <Search size={20} aria-hidden />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar pasto…" aria-label="Pesquisar pasto" />
            {busca ? <button type="button" aria-label="Limpar pesquisa" onClick={() => setBusca("")}><X size={18} /></button> : null}
          </div>
          <div className="mk-mv__setor-tit">Setor</div>
          <div className="mk-mv__setores" role="radiogroup" aria-label="Setor">
            {setoresComPasto.map((s) =>
            <button key={s.id} type="button" role="radio" aria-checked={s.id === setorId} className={`mk-mv__setor${s.id === setorId ? " is-on" : ""}`} onClick={() => setSetorId(s.id)}>{s.nome}</button>
            )}
          </div>
          </div>
          <div className="mk-mv__pastos" data-no-sheet-drag role="listbox" aria-label="Pastos">
            {onLimpar && atual ?
            <button type="button" role="option" aria-selected={false} className="mk-mv__pasto" onClick={() => { onLimpar(); setAberto(false); }}>
                <span className="mk-mv__radio" aria-hidden />
                <span className="mk-mv__pasto-nome">Sem pasto</span>
              </button> :
            null}
            {!lista.length ? <div className="mk-mv__pastos-vazio">Nenhum pasto</div> : null}
            {lista.map(({ area: a, rotulo: textoDoPasto }) =>
            <button key={a.id} type="button" role="option" aria-selected={a.id === value} className={`mk-mv__pasto${a.id === value ? " is-on" : ""}`} onClick={() => { onChange(a); setAberto(false); }}>
                <span className="mk-mv__radio" aria-hidden />
                <span className="mk-mv__pasto-nome">{textoDoPasto}</span>
              </button>
            )}
          </div>
        </MobileSheet> :
      null}
    </>);
}
