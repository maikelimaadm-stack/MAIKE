import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import JanelaDePropostas, { LancamentosEsperando, usePropostas } from "@/components/makAutomacoes/JanelaDePropostas";
import { Botao } from "./PecasDoStudio";
import { CHAVE_DAS_AUTOMACOES } from "@/domain/makStudio/chaves";
import { efeitosLigados, nomeDoEfeito } from "@/domain/makStudio/textosDoStudio";
import { efeitosDoRegistro } from "@/services/usoDoStudioService";
import { t } from "@/lib/i18n";
import "@/styles/mak-automacoes.css";

/** @type {Record<string, string>} */
const ESTADO = {
  get proposto() { return t("studio.efeitoProposto", "pronta, esperando alguém confirmar"); }, get lancado() { return t("studio.efeitoLancado", "lançada"); },
  get recusado() { return t("studio.efeitoRecusado", "recusada; nada foi lançado"); }, get vencido() { return t("studio.efeitoVencido", "venceu sem ninguém confirmar"); },
  get rascunho() { return t("studio.efeitoRascunho", "está no Financeiro como rascunho; falta confirmar lá"); },
  get desfeito() { return t("studio.efeitoDesfeito", "foi lançada e depois excluída; não vale mais"); },
};

/** Na lista do módulo: quantos lançamentos os registros dele deixaram prontos. @param {{ moduloId: string, empresaId: string, ver: boolean, setVer: (sim: boolean) => void }} props `ver`: a janela aberta, também pelo menu */
export function EsperandoDoModulo({ moduloId, empresaId, ver, setVer }) {
  const de = { modulo_id: moduloId };
  const prontas = usePropostas(empresaId, de);
  return (
    <>
      {prontas.data?.length ? <LancamentosEsperando quantos={prontas.data.length} mais={prontas.hasNextPage} aoVer={() => setVer(true)} /> : null}
      {ver ? <JanelaDePropostas empresaId={empresaId} de={de} aoFechar={() => setVer(false)} /> : null}
    </>
  );
}

/**
 * O que este registro deixou pronto em outro módulo, e o caminho para conferir. Sem internet, ou quando é só simulado, nada
 * aparece. O registro cancelado só diz o que voltou a valer no destino. @param {{ modulo: { id: string, documento: any }, quem: import("@/services/usoDoStudioService").Quem, registro: any }} props
 */
export default function EfeitosDoRegistro({ modulo, quem, registro }) {
  const [conferir, setConferir] = useState(false);
  const onde = { modulo_id: modulo.id, empresa_id: registro.empresa_id, ambiente: quem.ambiente };
  const { data } = useQuery({
    // Junto das automações: decidir um lançamento pronto refaz as duas leituras.
    queryKey: [CHAVE_DAS_AUTOMACOES, "efeitos-do-registro", registro.id, registro.versao], queryFn: () => efeitosDoRegistro({ ...onde, registro_id: registro.id }),
    enabled: quem.ambiente === "real" && ["confirmado", "cancelado"].includes(registro.situacao) && efeitosLigados(modulo.documento).length > 0, retry: false,
  });
  const visiveis = (data ?? []).filter((e) => e.modo === "proposta" && ESTADO[e.estado] && (registro.situacao === "confirmado" || e.estado === "lancado"));
  return (
    <>
      {visiveis.map((e) => (
        <p key={e.chave} className={`mk-uso__nota${e.estado === "lancado" && !e.rascunho ? " is-feito" : ""}`} role="note" data-testid="uso-efeito">
          <span>{`${e.destino?.numero ? t("studio.efeitoComNumero", "{{nome}} nº {{numero}}", { nome: nomeDoEfeito(e.tipo), numero: e.destino.numero }) : nomeDoEfeito(e.tipo)}: ${ESTADO[e.rascunho ? "rascunho" : e.estado]}.`}</span>
          {e.estado === "proposto" ? <Botao rotulo={t("studio.conferir", "Conferir")} onClick={() => setConferir(true)} testId="uso-conferir-efeito" /> : null}
        </p>
      ))}
      {/* Decidido o que este registro deixou pronto, a janela não tem mais o que mostrar. */}
      {conferir && visiveis.some((e) => e.estado === "proposto") ? <JanelaDePropostas empresaId={registro.empresa_id} de={{ registro_id: registro.id }} aoFechar={() => setConferir(false)} /> : null}
    </>
  );
}
