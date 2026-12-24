import React, { useEffect, useMemo, useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Botao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { oQueFalta } from "@/domain/makStudio/oQueFalta";
import { t } from "@/lib/i18n";

/** @typedef {import("@/domain/makStudio/oQueFalta").Pendencia} Pendencia */
/** @type {Record<Pendencia["aba"], string>} */
const IR_PARA = {
  get campos() { return t("studio.irParaCampos", "Ver em Campos"); }, get lista() { return t("studio.irParaLista", "Ver em Lista"); },
  get regras() { return t("studio.verRegras", "Ver em Regras"); }, get aplicativo() { return t("studio.irParaAplicativo", "Ver em Aplicativo"); },
};

/**
 * D-PROD-811 — a lista única do que falta para publicar, e o botão que leva ao lugar de cada coisa.
 * @param {{ pecas: any[], mesa: import("./useMesaDoStudio").MesaDoStudio|import("./useMesaDaExtensao").MesaDaExtensao, irParaAba: (aba: string) => void }} p
 */
export function useOQueFalta({ pecas, mesa, irParaAba }) {
  const { modulos, conjunto, pendente, efeitosLigados } = mesa;
  const falta = useMemo(() => oQueFalta({ pecas, modulos, efeitosLigados, quebram: pendente ? [] : conjunto?.pecas.flatMap((p) => p.publicacao.quebram) }), [pecas, modulos, efeitosLigados, pendente, conjunto]);
  const [vendo, setVendo] = useState(false);
  const [alvo, setAlvo] = useState(/** @type {string|null} */ (null));
  // A aba troca primeiro; a linha só existe depois de ela desenhar.
  useEffect(() => {
    if (!alvo) return;
    setAlvo(null);
    const linha = document.querySelector(`[data-testid="${CSS.escape(alvo)}"]`);
    linha?.scrollIntoView({ block: "center" });
    /** @type {HTMLElement|null|undefined} */ (linha?.querySelector("button:not(:disabled), [role='combobox']"))?.focus({ preventScroll: true });
  }, [alvo]);
  const ir = (/** @type {Pendencia} */ p) => { setVendo(false); irParaAba(p.aba); setAlvo(p.alvo); };
  return { falta, impedeTestar: falta.some((p) => !p.soParaTodos), vendo, abrir: () => setVendo(true), fechar: () => setVendo(false), ir };
}

/** A faixa com quantas coisas faltam, e a janela com cada uma. @param {{ de: ReturnType<typeof useOQueFalta>, comFaixa: boolean }} props `comFaixa`: num módulo ainda vazio, a faixa só diria o óbvio */
export default function OQueFalta({ de, comFaixa }) {
  const { falta, vendo, abrir, fechar, ir } = de;
  // O que só fica desligado ao pôr em uso é perguntado naquela hora; aqui, só o que impede de verdade.
  const impede = falta.filter((p) => !p.soParaTodos);
  return (
    <>
      {comFaixa && impede.length ? (
        <div className="mk-studio__aviso" role="status" data-testid="studio-falta">
          <span>{t("studio.faltamCoisas", { one: "Falta {{count}} coisa para publicar.", other: "Faltam {{count}} coisas para publicar." }, { count: impede.length })}</span>
          <Botao rotulo={t("studio.verOQueFalta", "Ver o que falta")} onClick={abrir} testId="studio-ver-falta" />
        </div>
      ) : null}
      {vendo ? (
        <B1Janela aberto onFechar={fechar} titulo={t("studio.faltaParaPublicar", "Falta para publicar")} testId="studio-janela-falta">
          {falta.length ? <Linhas>{falta.map((p) => <Linha key={p.texto} nome={p.texto} lado={<Botao rotulo={IR_PARA[p.aba]} nome={`${IR_PARA[p.aba]}: ${p.texto}`} onClick={() => ir(p)} />} />)}</Linhas> : <Nota>{t("studio.nadaFalta", "Não falta nada.")}</Nota>}
        </B1Janela>
      ) : null}
    </>
  );
}
