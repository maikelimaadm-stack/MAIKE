import React, { lazy, Suspense, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { ouvirVinculos, pedirRegistro } from "@/lib/vinculos/vinculosBus";
import { createPageUrl } from "@/utils";

const JanelaVinculos = lazy(() => import("@/components/vinculos/JanelaVinculos"));

/**
 * D-PROD-771 — onde a janela Vínculos mora: uma vez só no aplicativo, dentro do roteador. Qualquer tela a abre com
 * `abrirVinculos`; enquanto ninguém pede, nada é carregado nem desenhado.
 */
export default function JanelaVinculosHost() {
  const [alvo, setAlvo] = useState(/** @type {import('@/lib/vinculos/vinculosBus').AlvoDosVinculos | null} */ (null));
  const empresaId = useEmpresaSelecionadaId();
  const cache = useQueryClient();
  const navegar = useNavigate();
  useEffect(() => ouvirVinculos(setAlvo), []);
  if (!alvo) return null;

  const nomeDaEmpresa = (/** @type {string} */ id) => {
    const empresas = cache.getQueryData(["empresas"]);
    const e = Array.isArray(empresas) ? empresas.find((x) => String(x?.id) === id) : null;
    return String(e?.apelido || e?.nome || "");
  };
  return (
    <Suspense fallback={null}>
      <JanelaVinculos
        key={`${alvo.entidade}:${alvo.id}`}
        alvo={alvo}
        empresaId={empresaId}
        nomeDaEmpresa={nomeDaEmpresa}
        onFechar={() => setAlvo(null)}
        onAbrir={({ tela, aba, ...registro }) => {
          setAlvo(null);
          pedirRegistro(registro);
          navegar(`${createPageUrl(tela)}${aba ? `?aba=${aba}` : ""}`);
        }}
      />
    </Suspense>
  );
}
