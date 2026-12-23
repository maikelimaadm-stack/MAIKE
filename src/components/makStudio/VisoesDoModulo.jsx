import React, { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { CHAVE_DO_USO, imagemDoArquivo } from "@/services/usoDoStudioService";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Camera = ICONE_DA_ACAO.tirarFoto.web;
const Seta = ICONE_DO_CONTROLE.setaAbaixo.web;
/** @typedef {"lista"|"quadro"|"calendario"|"painel"} Visao */

/**
 * Lista, quadro, calendário ou painel, e por qual campo. Com uma forma só, não há o que escolher.
 * @param {{ formas: Array<{ id: Visao, campos: Record<string, any>[] }>, atual: Visao, campo: string|null, aoTrocar: (visao: Visao, campo?: string) => void }} props
 */
export function BarraDeVisoes({ formas, atual, campo, aoTrocar }) {
  if (formas.length < 2) return null;
  const nome = { lista: t("studio.visaoLista", "Lista"), quadro: t("studio.visaoQuadro", "Quadro"), calendario: t("studio.visaoCalendario", "Calendário"), painel: t("studio.visaoPainel", "Painel") };
  const campos = formas.find((f) => f.id === atual)?.campos ?? [];
  const porQual = campos.find((c) => c.id === campo);
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2" style={{ marginBottom: 8 }} data-testid="uso-visoes">
      <div className="mk-studio__abas" role="tablist" aria-label={t("studio.comoVer", "Como ver")}>
        {formas.map((f) => <button key={f.id} type="button" role="tab" aria-selected={f.id === atual} onClick={() => aoTrocar(f.id)}>{nome[f.id]}</button>)}
      </div>
      {campos.length > 1 && porQual ? (
        <MenuSuspenso
          className="tb-btn tb-btn-gray" rotulo={t("studio.porQualCampo", "Por qual campo")} titulo={t("studio.porQualCampo", "Por qual campo")} alinhar="start" testId="uso-visao-campo"
          icone={<>{porQual.rotulo} <Seta className="h-4 w-4" aria-hidden /></>}
          menu={{ itens: campos.map((c) => ({ id: String(c.id), titulo: String(c.rotulo), marcado: c.id === campo })), aoEscolher: (id) => aoTrocar(atual, id) }}
        />
      ) : null}
    </div>
  );
}

/** Já apareceu na tela? A foto só é pedida então: uma lista comprida não baixa todas de uma vez. @param {React.RefObject<HTMLElement>} ref */
function useJaApareceu(ref) {
  const [viu, setViu] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (viu || !ref.current) return undefined;
    const olho = new IntersectionObserver((itens) => { if (itens.some((i) => i.isIntersecting)) setViu(true); }, { rootMargin: "200px" });
    olho.observe(ref.current);
    return () => olho.disconnect();
  }, [viu, ref]);
  return viu;
}

/** A primeira foto do registro; sem ela, ou sem internet para buscá-la, a câmera cinza. @param {{ modulo: any, quem: any, registro: any, campo: Record<string, any>, altura: number, largura?: number }} props */
export function FotoDoRegistro({ modulo, quem, registro, campo, altura, largura = undefined }) {
  const ref = useRef(/** @type {HTMLSpanElement|null} */ (null));
  const viu = useJaApareceu(ref);
  const arquivo = registro.valores?.[campo.id]?.[0] ?? null;
  const imagem = useQuery({
    queryKey: [CHAVE_DO_USO, "imagem", quem.usuario.id, arquivo?.arquivo_id ?? ""], queryFn: () => imagemDoArquivo({ modulo, quem, registroId: registro.id }, arquivo),
    enabled: viu && Boolean(arquivo), staleTime: (q) => (q.state.data ? Infinity : 0),
  }).data;
  return (
    <span ref={ref} className="mk-studio__miniatura shrink-0" style={{ height: altura, width: largura ?? "100%" }} data-testid="uso-foto-do-cartao">
      {imagem ? <img src={imagem} alt={t("studio.fotoDe", "Foto de {{nome}}", { nome: String(registro.titulo ?? "") })} /> : <Camera className="h-5 w-5" aria-hidden />}
    </span>
  );
}
