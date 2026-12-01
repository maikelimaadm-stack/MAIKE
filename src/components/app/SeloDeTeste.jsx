import React, { useEffect, useState } from "react";

import { canalDoApp } from "@/lib/app/canalDoApp";
import { EVENTO_TEMPOS_DE_ABERTURA, marcarTempoDeAbertura, temposDeAbertura } from "@/lib/app/temposDeAbertura";

/**
 * D-PROD-381 — o selo "TESTE" no canto da tela do APK de teste: quem usa sabe que está na versão de teste (as
 * atualizações dele vêm do canal de teste, não do oficial). No app oficial e no site, nada.
 *
 * D-PROD-384: o selo mostra também o número da atualização de teste que está rodando ("TESTE 3"), para conferir no
 * celular que a última chegou.
 */
export const numeroDoTeste = (versao) => {
  const m = /^teste-[0-9a-f]+-(\d+)$/.exec(String(versao || ""));
  return m ? m[1] : null;
};

export default function SeloDeTeste() {
  const teste = canalDoApp() === "teste";
  const [numero, setNumero] = useState(/** @type {string | null} */ (null));
  useEffect(() => {
    if (!teste) return undefined;
    let vivo = true;
    fetch("/app-versao.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((v) => vivo && setNumero(numeroDoTeste(v?.versao)))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [teste]);
  // D-PROD-384: "· tabela" = os nomes dos pastos estão no modelo da tabela (a atualização de teste nova chegou)
  const [tabela, setTabela] = useState(false);
  useEffect(() => {
    if (!teste) return undefined;
    const ligar = () => {
      marcarTempoDeAbertura("nomes");
      setTabela(true);
    };
    window.addEventListener("maike:nomes-por-tabela", ligar);
    return () => window.removeEventListener("maike:nomes-por-tabela", ligar);
  }, [teste]);
  // Etapa 1e do SQLite: os tempos da abertura (segundos desde o início da página), para medir no celular.
  const [tempos, setTempos] = useState(/** @type {Array<[string, string]>} */ ([]));
  useEffect(() => {
    if (!teste) return undefined;
    const ler = () => setTempos(temposDeAbertura());
    ler();
    window.addEventListener(EVENTO_TEMPOS_DE_ABERTURA, ler);
    return () => window.removeEventListener(EVENTO_TEMPOS_DE_ABERTURA, ler);
  }, [teste]);
  if (!teste) return null;
  return (
    <div
      data-testid="selo-de-teste"
      aria-label="Versão de teste"
      style={{
        position: "fixed",
        left: "50%",
        top: "calc(env(safe-area-inset-top, 0px) + 2px)",
        transform: "translateX(-50%)",
        zIndex: 2147483000,
        pointerEvents: "none",
        background: "#f97316",
        color: "#ffffff",
        font: "700 10px/1 Inter, Arial, sans-serif",
        letterSpacing: "0.08em",
        padding: "3px 8px",
        borderRadius: 999,
        boxShadow: "0 1px 3px rgba(0,0,0,0.35)",
      }}
    >
      {numero ? `TESTE ${numero}` : "TESTE"}
      {tabela ? " · tabela" : ""}
      {tempos.length ? (
        <div data-testid="tempos-de-abertura" style={{ marginTop: 2, fontWeight: 600, letterSpacing: 0, textAlign: "center" }}>
          {tempos.map(([passo, s]) => `${passo} ${s}`).join(" · ")}
        </div>
      ) : null}
    </div>
  );
}
