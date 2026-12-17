import React, { useState } from "react";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import { LIMITE_SEM_PESQUISA } from "@/lib/nativo/listaDoSistema";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE, ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { B1LinhaEscolha, B1LinhaValor } from "@/components/cadastro/base1/B1Linhas";

// R17: os ícones vêm da biblioteca única.
const ChevronDown = ICONE_DO_CONTROLE.setaAbaixo.web;
const Lock = ICONE_DO_STATUS.travado.web;
const Search = ICONE_DA_ACAO.buscar.web;
const X = ICONE_DA_ACAO.fechar.web;

/**
 * D-PROD-540 — o campo de escolha do lançamento de atividades (Produto, Depósito, Unidade, Máquina, Implemento,
 * Pessoa): o mesmo campo do pasto dos lançamentos de lote (`EscolhaPasto`: rótulo em cima, valor, chevron) que abre a
 * folha com a pesquisa e as linhas (nome e, embaixo, o detalhe). `travado` mostra o valor com o cadeado, sem
 * abrir nada (ex.: Unidade sem conversão, Depósito sem produto).
 *
 * MODELO BASE1 DO CELULAR (D-PROD-593): no celular o campo é a linha de escolha do modelo (`B1LinhaEscolha`: o menu e
 * a lista com pesquisa; no app do iPhone, os do sistema) e o travado é a linha só de leitura (`B1LinhaValor`). No
 * computador e no tablet, o campo de sempre.
 *
 * @typedef {{ id: string, rotulo: string, detalhe?: string|null, alerta?: boolean }} OpcaoEscolha
 * @param {{ rotulo: string, valor: string, opcoes: OpcaoEscolha[], onEscolher: (id: string) => void, vazio?: string,
 *   obrigatorio?: boolean, travado?: boolean, textoTravado?: string, erro?: boolean, testId?: string, dica?: string,
 *   semPesquisa?: boolean, textoVazio?: string }} props
 */
export default function CampoEscolha({ rotulo, valor, opcoes, onEscolher, vazio = "Escolher", obrigatorio = false, travado = false, textoTravado, erro = false, testId, dica, semPesquisa = false, textoVazio = "Nada para escolher" }) {
  const celular = useCelular();
  if (celular) {
    if (travado) return <B1LinhaValor rotulo={rotulo} valor={textoTravado ?? atual(opcoes, valor)?.rotulo ?? "—"} testId={testId} />;
    return (
      <B1LinhaEscolha
        rotulo={rotulo}
        obrigatorio={obrigatorio}
        valor={valor}
        opcoes={opcoes}
        onEscolher={onEscolher}
        vazio={vazio}
        erro={erro}
        testId={testId}
        semPesquisa={semPesquisa}
        textoVazio={textoVazio}
      />
    );
  }
  return <CampoDoComputador {...{ rotulo, valor, opcoes, onEscolher, vazio, obrigatorio, travado, textoTravado, erro, testId, dica, semPesquisa, textoVazio }} />;
}

/** A opção escolhida (ou null). @param {OpcaoEscolha[]} opcoes @param {string} valor */
const atual = (opcoes, valor) => opcoes.find((o) => o.id === valor) || null;

/** O campo no computador e no tablet (o desenho de sempre). @param {any} props */
function CampoDoComputador({ rotulo, valor, opcoes, onEscolher, vazio, obrigatorio, travado, textoTravado, erro, testId, dica, semPesquisa, textoVazio }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const escolhida = atual(opcoes, valor);
  const fechar = () => setAberto(false);
  const escolher = (/** @type {string} */ id) => {
    onEscolher(id);
    setAberto(false);
  };

  if (travado) {
    return (
      <div className="mk-mv__campo mk-mv__campo--travado" aria-readonly="true" data-testid={testId}>
        <span className="mk-mv__rotulo"><Lock size={12} aria-label="bloqueado" />{rotulo}</span>
        <span className="mk-mv__valor"><b>{textoTravado ?? escolhida?.rotulo ?? "—"}</b></span>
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
          {escolhida ? <b>{escolhida.rotulo}</b> : <span className="mk-mv__vazio">{vazio}</span>}
        </span>
        <ChevronDown size={18} className="mk-mv__chev" aria-hidden />
      </button>
      {aberto ? (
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
