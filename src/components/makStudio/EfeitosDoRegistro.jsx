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
};

/** Na lista do módulo: quantos lançamentos os registros dele deixaram prontos. @param {{ moduloId: string, empresaId: string }} props */
export function EsperandoDoModulo({ moduloId, empresaId }) {
  const [ver, setVer] = useState(false);
  const deste = (/** @type {any} */ p) => Boolean(p.registro_id) && p.fonte === `studio.${moduloId}`;
  const quantos = usePropostas(empresaId, { retry: false }).data?.filter(deste).length ?? 0;
  return (
    <>
      {quantos ? <LancamentosEsperando quantos={quantos} aoVer={() => setVer(true)} /> : null}
      {ver ? <JanelaDePropostas empresaId={empresaId} so={deste} aoFechar={() => setVer(false)} /> : null}
    </>
  );
}

/**
 * O que este registro deixou pronto em outro módulo, e o caminho para conferir. Sem internet, ou quando é só simulado, nada
 * aparece. @param {{ modulo: { id: string, documento: any }, quem: import("@/services/usoDoStudioService").Quem, registro: any }} props
 */
export default function EfeitosDoRegistro({ modulo, quem, registro }) {
  const [conferir, setConferir] = useState(false);
  const onde = { modulo_id: modulo.id, empresa_id: registro.empresa_id, ambiente: quem.ambiente };
  const { data } = useQuery({
    // Junto das automações: decidir um lançamento pronto refaz as duas leituras.
    queryKey: [CHAVE_DAS_AUTOMACOES, "efeitos-do-registro", registro.id, registro.versao], queryFn: () => efeitosDoRegistro({ ...onde, registro_id: registro.id }),
    enabled: quem.ambiente === "real" && registro.situacao === "confirmado" && efeitosLigados(modulo.documento).length > 0, retry: false,
  });
  const visiveis = (data ?? []).filter((e) => e.modo === "proposta" && ESTADO[e.estado]);
  return (
    <>
      {visiveis.map((e) => (
        <p key={e.chave} className="mk-uso__nota" role="note" data-testid="uso-efeito">
          <span>{`${nomeDoEfeito(e.tipo)}: ${ESTADO[e.estado]}.`}</span>
          {e.estado === "proposto" ? <Botao rotulo={t("studio.conferir", "Conferir")} onClick={() => setConferir(true)} testId="uso-conferir-efeito" /> : null}
        </p>
      ))}
      {/* Decidido o que este registro deixou pronto, a janela não tem mais o que mostrar. */}
      {conferir && visiveis.some((e) => e.estado === "proposto") ? <JanelaDePropostas empresaId={registro.empresa_id} so={(p) => p.registro_id === registro.id} aoFechar={() => setConferir(false)} /> : null}
    </>
  );
}
