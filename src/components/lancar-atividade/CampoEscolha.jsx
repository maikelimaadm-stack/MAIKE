import React, { useRef, useState } from "react";
import { useCelular } from "@/components/common/MobileSheet";
import { ICONE_DO_CONTROLE, ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import B1Escolha from "@/components/cadastro/base1/B1Escolha";
import { B1Linha, B1LinhaEscolha, textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
import { t } from "@/lib/i18n";

// R17: os ícones vêm da biblioteca única.
const ChevronDown = ICONE_DO_CONTROLE.setaAbaixo.web;
const Lock = ICONE_DO_STATUS.travado.web;

/**
 * D-PROD-540 — o campo de escolha do lançamento de atividades (Produto, Depósito, Unidade, Máquina, Implemento,
 * Pessoa, Operador, Serviço): rótulo em cima, valor e chevron. `travado` mostra o valor com o cadeado, sem abrir nada
 * (ex.: Unidade sem conversão, Depósito sem produto).
 *
 * No celular o campo é a linha de escolha do modelo Base1 (`B1LinhaEscolha`: o menu e a lista com pesquisa; no app do
 * iPhone, os do sistema) e o travado é a linha travada do modelo. No computador e no tablet, o campo abre a peça única
 * de escolha (`B1Escolha`), que vai direto à lista com a pesquisa.
 *
 * @typedef {{ id: string, rotulo: string, detalhe?: string|null, alerta?: boolean }} OpcaoEscolha
 * @param {{ rotulo: string, valor: string, opcoes: OpcaoEscolha[], onEscolher: (id: string) => void, vazio?: string,
 *   obrigatorio?: boolean, travado?: boolean, textoTravado?: string, erro?: boolean, testId?: string, dica?: string,
 *   semPesquisa?: boolean, textoVazio?: string }} props
 */
export default function CampoEscolha({ rotulo, valor, opcoes, onEscolher, vazio = t("common.escolher", "Escolher"), obrigatorio = false, travado = false, textoTravado, erro = false, testId, semPesquisa = false, textoVazio = t("common.nadaParaEscolher", "Nada para escolher") }) {
  const celular = useCelular();
  const [aberto, setAberto] = useState(false);
  const campo = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const escolhida = opcoes.find((o) => o.id === valor) || null;

  if (celular) {
    if (travado) return <B1Linha rotulo={rotulo} travado valor={textoDeLinha(String(textoTravado ?? escolhida?.rotulo ?? "—"))} testId={testId} aria-readonly="true" />;
    return (
      <B1LinhaEscolha
        rotulo={rotulo}
        valor={valor}
        opcoes={opcoes}
        onEscolher={onEscolher}
        vazio={vazio}
        obrigatorio={obrigatorio}
        erro={erro}
        testId={testId}
        semPesquisa={semPesquisa}
        textoVazio={textoVazio}
      />
    );
  }

  if (travado) {
    return (
      <div className="mk-mv__campo mk-mv__campo--travado" aria-readonly="true" data-testid={testId}>
        <span className="mk-mv__rotulo"><Lock size={12} aria-label={t("activities.bloqueado", "bloqueado")} />{rotulo}</span>
        <span className="mk-mv__valor"><b>{textoTravado ?? escolhida?.rotulo ?? "—"}</b></span>
      </div>
    );
  }

  return (
    <>
      <button
        ref={campo}
        type="button"
        className={`mk-mv__campo mk-mv__escolha${erro ? " mk-ati__campo--erro" : ""}`}
        aria-haspopup="dialog"
        aria-label={rotulo}
        aria-invalid={erro || undefined}
        onClick={() => setAberto(true)}
        data-testid={testId}
      >
        <span className="mk-mv__rotulo">{rotulo}{obrigatorio ? <> <span className="req">*</span></> : null}</span>
        <span className="mk-mv__valor mk-mv__valor--ativo">
          {escolhida ? <b>{escolhida.rotulo}</b> : <span className="mk-mv__vazio">{vazio}</span>}
        </span>
        <ChevronDown size={18} className="mk-mv__chev" aria-hidden />
      </button>
      <B1Escolha
        aberto={aberto}
        onFechar={() => setAberto(false)}
        ancora={() => campo.current}
        titulo={rotulo}
        valor={valor}
        opcoes={opcoes}
        onEscolher={onEscolher}
        semPesquisa={semPesquisa}
        textoVazio={textoVazio}
        testId={testId}
      />
    </>
  );
}
