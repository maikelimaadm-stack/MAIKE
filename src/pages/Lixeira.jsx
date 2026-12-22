import React from "react";
import LixeiraTela from "@/components/lixeira/LixeiraTela";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";

/**
 * Lixeira (D-PROD-730) — Administração → Lixeira. Trocar de fazenda começa a tela do zero.
 */
export default function Lixeira() {
  const empresaId = useEmpresaRealSelecionadaId();
  return <LixeiraTela key={empresaId ?? "sem-empresa"} empresaId={empresaId} />;
}
