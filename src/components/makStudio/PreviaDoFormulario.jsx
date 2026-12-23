import React, { useMemo, useState } from "react";
import FormularioDoModulo from "./FormularioDoModulo";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ACOES_DO_MODULO } from "../../../compartilhado/makStudio/constantes.js";
import { prepararRegistro } from "../../../compartilhado/makStudio/registro.js";
import { entradaInicial, escolherCadastro, formularioDoRegistro } from "../../../compartilhado/makStudio/tela.js";

/**
 * O formulário como vai ficar, com as contas, as condições e as recusas de verdade. Nada do que se digita aqui é gravado.
 * @param {{ definicao: Record<string, any>, novos: string[], hoje: string, usuario: { id: string, rotulo: string }, secao: string, aoMudarSecao: (id: string) => void, titulo?: string }} props `titulo`: o nome da parte, quando o formulário é uma só
 */
export default function PreviaDoFormulario({ definicao, novos, hoje, usuario, secao, aoMudarSecao, titulo = undefined }) {
  const contexto = useMemo(() => ({ hoje, agora: new Date().toISOString(), usuario, grupos: null }), [hoje, usuario]);
  const [digitado, setDigitado] = useState(/** @type {Record<string, any>} */ ({}));
  const { tela, regras } = useMemo(() => {
    const existem = new Set((definicao.campos ?? []).map((/** @type {any} */ c) => c.id));
    const entrada = Object.fromEntries(Object.entries({ ...entradaInicial(definicao, contexto), ...digitado }).filter(([id]) => existem.has(id)));
    const { avisos, erros } = prepararRegistro(definicao, entrada, contexto);
    // Só as regras: o obrigatório que falta não se cobra de quem está só olhando.
    const regras = [...erros.filter((e) => e.codigo.startsWith("regra:")).map((e) => ({ ...e, recusa: true })), ...avisos.map((a) => ({ ...a, recusa: false }))];
    return { tela: formularioDoRegistro(definicao, { entrada, contexto, acoes: ACOES_DO_MODULO }), regras };
  }, [definicao, digitado, contexto]);

  const por = (/** @type {any} */ campo, /** @type {any} */ valor) => setDigitado((d) => ({ ...d, ...(campo.controle === "cadastro" && !campo.multiplo ? escolherCadastro(definicao, campo.id, valor, tela.valores).entrada : { [campo.id]: valor }) }));
  if (!tela.secoes.length) return <div className="mk-studio__cartao"><p className="mk-studio__nota">{t("studio.semCampos", "Ainda não há campos. Inclua o primeiro em Campos, ou peça na conversa.")}</p></div>;
  return (
    <div className="mg-form-scroll mk-studio__previa">
      <div className="mg-b1-record-form">
        <FormularioDoModulo tela={titulo ? { ...tela, secoes: tela.secoes.map((/** @type {any} */ s) => ({ ...s, rotulo: titulo })) } : tela} secao={secao} aoMudarSecao={aoMudarSecao} por={por} novos={novos} testId="studio-previa" />
        {regras.map((r) => <p key={r.codigo} className={cn("mk-uso__nota", r.recusa && "is-erro")} style={{ marginTop: 10 }} role="status">{r.recusa ? t("studio.recusa", "Recusa") : t("studio.avisa", "Avisa")}: {r.mensagem}</p>)}
      </div>
    </div>
  );
}
