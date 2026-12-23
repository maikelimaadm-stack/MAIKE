import React, { useMemo, useState } from "react";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import AbaCampos from "./AbaCampos";
import AbaVersoes from "./AbaVersoes";
import DesfazerERefazer from "./DesfazerERefazer";
import OQueFalta, { useOQueFalta } from "./OQueFalta";
import PreviaDoFormulario from "./PreviaDoFormulario";
import SeloDaSituacao from "./SeloDaSituacao";
import { Botao, Nota } from "./PecasDoStudio";
import { useMesaDaExtensao } from "./useMesaDaExtensao";
import { usePublishMobileShell } from "@/lib/mobileShellContext";
import { ROTULO_DA_SITUACAO, soQuemTemOStudio } from "@/domain/makStudio/textosDoStudio";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { avisar, confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess } from "@/lib/maikeNotify";
import { faltaTestar, fraseDaRecusa } from "@/services/makStudioService";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";

const Publicar = ICONE_DA_ACAO.publicar.web;
const ABAS = [
  { id: "previa", get rotulo() { return t("studio.previa", "Prévia"); } },
  { id: "campos", get rotulo() { return t("studio.campos", "Campos"); } },
  { id: "versoes", get rotulo() { return t("studio.versoes", "Versões"); } },
];
const nada = () => {};

/**
 * D-PROD-749 — os campos criados num cadastro que o MAIKE já tem: a prévia, os campos e as versões. Não há "Testar": o campo
 * mora no cadastro de verdade, e quem confere antes é a prévia.
 * @param {{ usuario: { id: string, rotulo: string }, aoVoltar: () => void } & Parameters<typeof useMesaDaExtensao>[0]} props
 */
export default function DetalheDaExtensao({ usuario, aoVoltar, ...o }) {
  const mesa = useMesaDaExtensao(o);
  const { nome } = o.cadastro;
  const [aba, setAba] = useState("campos");
  const pecas = useMemo(() => [{ chave: "extensao", documento: mesa.documento }], [mesa.documento]);
  const pendencias = useOQueFalta({ pecas, mesa, irParaAba: setAba });
  const situacao = mesa.conjunto?.linha.situacao ?? "rascunho";
  usePublishMobileShell({ editing: false, migalha: nome, subtitle: ROTULO_DA_SITUACAO[situacao], onBack: aoVoltar });
  const definicao = mesa.conjunto?.pecas[0].definicao;
  const temCampos = camposVivos(mesa.modulo).length > 0;
  const falta = Boolean(mesa.conjunto && definicao && (temCampos || definicao.versao_real !== null) && situacao !== "desativado" && (faltaTestar(mesa.conjunto) || definicao.versao_teste !== definicao.versao_real));

  const publicar = async () => {
    if (situacao === "desativado") {
      await avisar(t("studio.camposDesativados", "Os campos de {{nome}} estão desativados", { nome }), t("studio.ativeAntesDePublicar", "Ative em Versões e publique depois."));
      return;
    }
    if (mesa.conjunto && pendencias.impedeTestar) { pendencias.abrir(); return; }
    if (mesa.conjunto) {
      const ok = await confirmar({
        titulo: t("studio.publicarCamposPergunta", "Publicar os campos de {{nome}}?", { nome }), textoConfirmar: t("studio.publicar", "Publicar"),
        descricao: temCampos ? `${t("studio.publicarCamposNota", "Eles passam a aparecer na ficha e na tabela de {{nome}}.", { nome })} ${soQuemTemOStudio()}` : t("studio.publicarSemCamposNota", "Os campos criados saem da ficha e da tabela de {{nome}}. O que já foi preenchido continua guardado.", { nome }),
      });
      if (!ok) return;
    }
    const r = await mesa.publicar();
    if (!r.ok) await avisar(t("studio.naoPubliquei", "Não foi publicado"), r.mensagem ?? "");
    else if (r.mudou) notifySuccess(t("studio.camposPublicados", "Campos publicados"), temCampos ? t("studio.camposPublicadosNota", "Já estão na ficha e na tabela de {{nome}}.", { nome }) : t("studio.semCamposPublicados", "A ficha e a tabela de {{nome}} ficaram sem campos criados.", { nome }));
    else notifySuccess(t("studio.nadaMudouDesde", "Nada mudou desde a última versão"));
  };

  if (mesa.carregando || mesa.erro) {
    return (
      <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
        <div className="mk-studio">
          <div className="mk-studio__cartao" role="status">
            <Nota>{mesa.erro ? fraseDaRecusa(mesa.erro, t("studio.naoDeuParaAbrir", "Não foi possível abrir. Confira a internet e tente de novo.")) : t("common.carregando", "Carregando…")}</Nota>
            {mesa.erro ? <div className="mk-studio__acoes"><Botao rotulo={t("common.voltar", "Voltar")} onClick={aoVoltar} /><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void mesa.tentarDeNovo()} /></div> : null}
          </div>
        </div>
      </CadastroWorkspace>
    );
  }
  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className="mk-studio" data-testid="studio-extensao">
        <div className="mk-studio__topo">
          <h2 className="mk-studio__nome">{nome}</h2>
          <SeloDaSituacao situacao={situacao} />
          <div className="mk-studio__acoes">
            <DesfazerERefazer mesa={mesa} />
            <button type="button" className={cn("tb-btn", falta ? "tb-btn-green" : "tb-btn-gray")} onClick={publicar} disabled={mesa.guardando} data-testid="studio-publicar">
              <Publicar className="h-4 w-4" aria-hidden /> {t("studio.publicar", "Publicar")}
            </button>
          </div>
        </div>
        <OQueFalta de={pendencias} comFaixa={temCampos} />
        <div className="mk-studio__abas" role="tablist" aria-label={t("studio.partesDoCadastro", "Partes de {{nome}}", { nome })}>
          {ABAS.map((a) => <button key={a.id} type="button" role="tab" id={`studio-aba-${a.id}`} aria-selected={aba === a.id} aria-controls="studio-corpo" onClick={() => setAba(a.id)}>{a.rotulo}</button>)}
        </div>
        <div className="mk-studio__corpo" role="tabpanel" id="studio-corpo" aria-labelledby={`studio-aba-${aba}`}>
          {aba === "previa" ? <PreviaDoFormulario definicao={mesa.modulo} novos={mesa.novos} hoje={mesa.hoje} usuario={usuario} secao="" aoMudarSecao={nada} titulo={t("studio.maisCampos", "Mais campos")} /> : null}
          {aba === "campos" ? <AbaCampos mesa={mesa} /> : null}
          {aba === "versoes" ? <AbaVersoes mesa={mesa} empresaId={o.empresaId} /> : null}
        </div>
      </div>
    </CadastroWorkspace>
  );
}
