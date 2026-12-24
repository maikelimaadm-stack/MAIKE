import React from "react";
import CampoDoModulo from "@/components/makStudio/CampoDoModulo";
import { Campos } from "./PecasDaAutomacao";
import { t } from "@/lib/i18n";

/** @typedef {import("@/domain/makAutomacoes/lancamento").CampoDoLancamento & { id: string, valor: string|boolean|null, maximo?: number, longo?: boolean }} ParaCorrigir */
const CONTROLE = Object.freeze(/** @type {Record<string, string>} */ ({ numero: "numero", data: "data", opcao: "escolha", logico: "sim_nao" }));

/** O que a automação pôs, para acertar antes de confirmar (D-PROD-844). @param {{ campos: readonly ParaCorrigir[], mudados: Record<string, any>, aoMudar: (id: string, v: any) => void }} props */
export default function CorrigirPronto({ campos, mudados, aoMudar }) {
  return (
    <Campos>
      {campos.map((c) => (
        <CampoDoModulo
          key={c.id} onChange={(v) => aoMudar(c.id, v ?? null)}
          campo={{
            id: `corrigir-${c.id}`, rotulo: c.unidade ? `${c.nome} (${c.unidade})` : c.nome, controle: c.especie === "texto" && c.longo ? "texto_longo" : CONTROLE[c.especie] ?? "texto",
            valor: Object.hasOwn(mudados, c.id) ? mudados[c.id] : c.valor, editavel: true, obrigatorio: c.obrigatorio, casas: c.casas ?? 0, casas_a_vista: 0, max_caracteres: c.maximo, opcoes: (c.opcoes ?? []).map((o) => ({ id: o.id, rotulo: o.nome })),
            ajuda: c.automatico ? t("automation.emBrancoEntra", "Em branco, entra {{valor}}.", { valor: c.automatico }) : null,
          }}
        />
      ))}
    </Campos>
  );
}
