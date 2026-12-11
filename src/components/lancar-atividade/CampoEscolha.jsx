import React, { useState } from "react";
import { ChevronDown, Lock, Search, X } from "lucide-react";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import { useListaDoSistema, LIMITE_SEM_PESQUISA } from "@/lib/nativo/listaDoSistema";

/**
 * D-PROD-531 — o campo de escolha do lançamento de atividades (Produto, Depósito, Unidade, Máquina, Implemento,
 * Pessoa): o mesmo campo do pasto dos lançamentos de lote (`EscolhaPasto`: rótulo em cima, valor, chevron) que abre a
 * folha com a pesquisa e as linhas (nome e, embaixo, o detalhe). No iPhone a lista é a do sistema (D-PROD-485), com a
 * mesma pesquisa e o detalhe; no site e no Android, a folha da página. `travado` mostra o valor com o cadeado, sem
 * abrir nada (ex.: Unidade sem conversão, Depósito sem produto).
 *
 * @typedef {{ id: string, rotulo: string, detalhe?: string|null, alerta?: boolean }} OpcaoEscolha
 * @param {{ rotulo: string, valor: string, opcoes: OpcaoEscolha[], onEscolher: (id: string) => void, vazio?: string,
 *   obrigatorio?: boolean, travado?: boolean, textoTravado?: string, erro?: boolean, testId?: string, dica?: string,
 *   semPesquisa?: boolean, textoVazio?: string }} props
 */
export default function CampoEscolha({ rotulo, valor, opcoes, onEscolher, vazio = "Escolher", obrigatorio = false, travado = false, textoTravado, erro = false, testId, dica, semPesquisa = false, textoVazio = "Nada para escolher" }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const celular = useCelular();
  const atual = opcoes.find((o) => o.id === valor) || null;
  const fechar = () => setAberto(false);
  const escolher = (/** @type {string} */ id) => {
    onEscolher(id);
    setAberto(false);
  };
  const noSistema = useListaDoSistema({
    aberta: celular && aberto && !travado,
    titulo: rotulo,
    opcoes: opcoes.map((o) => ({ id: o.id, rotulo: o.rotulo, detalhe: o.detalhe || null })),
    marcados: valor ? [valor] : [],
    dica: dica || `Pesquisar ${rotulo.toLowerCase()}…`,
    vazio: textoVazio,
    aoEscolher: escolher,
    aoFechar: fechar,
  });

  if (travado) {
    return (
      <div className="mk-mv__campo mk-mv__campo--travado" aria-readonly="true" data-testid={testId}>
        <span className="mk-mv__rotulo"><Lock size={12} aria-label="bloqueado" />{rotulo}</span>
        <span className="mk-mv__valor"><b>{textoTravado ?? atual?.rotulo ?? "—"}</b></span>
      </div>
    );
  }

  const termo = busca.trim().toLowerCase();
  const lista = opcoes.filter((o) => !termo || `${o.rotulo} ${o.detalhe || ""}`.toLowerCase().includes(termo));
  const comPesquisa = !semPesquisa && opcoes.length > LIMITE_SEM_PESQUISA;
  return (
    <>
      <button
        type="button"
        className={`mk-mv__campo mk-mv__escolha${erro ? " mk-ati__campo--erro" : ""}`}
        aria-haspopup="dialog"
        aria-label={rotulo}
        aria-invalid={erro || undefined}
        onClick={() => {
          setBusca("");
          setAberto(true);
        }}
        data-testid={testId}
      >
        <span className="mk-mv__rotulo">{rotulo}{obrigatorio ? <> <span className="req">*</span></> : null}</span>
        <span className="mk-mv__valor mk-mv__valor--ativo">
          {atual ? <b>{atual.rotulo}</b> : <span className="mk-mv__vazio">{vazio}</span>}
        </span>
        <ChevronDown size={18} className="mk-mv__chev" aria-hidden />
      </button>
      {aberto && !noSistema ? (
        <MobileSheet open onClose={fechar} label={rotulo} title={rotulo}>
          {comPesquisa ? (
            <div className="mk-mv__filtros">
              <div className="mk-mv__busca">
                <Search size={20} aria-hidden />
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={dica || `Pesquisar ${rotulo.toLowerCase()}…`} aria-label={`Pesquisar ${rotulo.toLowerCase()}`} />
                {busca ? <button type="button" aria-label="Limpar pesquisa" onClick={() => setBusca("")}><X size={18} /></button> : null}
              </div>
            </div>
          ) : null}
          <div className="mk-mv__pastos" data-no-sheet-drag role="listbox" aria-label={rotulo} data-testid={testId ? `${testId}-lista` : undefined}>
            {!lista.length ? <div className="mk-mv__pastos-vazio">{termo ? "Nada encontrado" : textoVazio}</div> : null}
            {lista.map((o) => (
              <button key={o.id} type="button" role="option" aria-selected={o.id === valor} className={`mk-mv__pasto${o.id === valor ? " is-on" : ""}`} onClick={() => escolher(o.id)}>
                <span className="mk-mv__radio" aria-hidden />
                <span className="mk-ati__opcao">
                  <span className="mk-mv__pasto-nome">{o.rotulo}</span>
                  {o.detalhe ? <span className={`mk-ati__opcao-det${o.alerta ? " is-alerta" : ""}`}>{o.detalhe}</span> : null}
                </span>
              </button>
            ))}
          </div>
        </MobileSheet>
      ) : null}
    </>
  );
}
