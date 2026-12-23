import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import PainelDaFonte from "./PainelDaFonte";
import { Pilula } from "./PecasDoRelatorio";
import { useMontadorDoRelatorio } from "./useMesaDoRelatorio";
import { opcoesDeDados } from "@/domain/makRelatorios/editor";
import { t } from "@/lib/i18n";

/** Os módulos criados vêm primeiro: é para eles que não há outra tela com números. @param {any} existe */
const dadosDoPainel = (existe) => { const todos = opcoesDeDados(existe); const criado = (/** @type {{ value: string }} */ o) => existe.fontes[o.value].modulo === "studio"; return [...todos.filter(criado), ...todos.filter((o) => !criado(o))]; };

/** O painel de cada lista de dados (`&de=<lista>`). @param {{ alto: React.ReactNode, empresaId: string, abrir: (chave: string) => void, comecarCom: (documento: any) => void }} props */
export default function ParteDosPaineis({ alto, empresaId, abrir, comecarCom }) {
  const navegar = useNavigate();
  const { search } = useLocation();
  const montador = useMontadorDoRelatorio();
  const opcoes = montador.data ? dadosDoPainel(montador.data.existe) : [];
  const pedida = new URLSearchParams(search).get("de");
  const fonte = pedida ?? opcoes[0]?.value ?? "";
  const nome = opcoes.find((o) => o.value === fonte)?.label ?? "";
  const escolher = (/** @type {string} */ de) => navegar(`?parte=relatorios&ver=paineis&de=${encodeURIComponent(de)}`, { replace: true });
  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      {alto}
      <div className="mk-studio mk-rel">
        <PainelDaFonte
          key={`${empresaId}.${fonte}`} fonte={fonte} empresaId={empresaId}
          alto={<Pilula rotulo={t("reports.painelDe", "Painel de")} valor={nome || t("reports.escolha", "Escolha")} itens={opcoes.map((o) => ({ id: o.value, titulo: o.label, marcado: o.value === fonte }))} aoEscolher={escolher} testId="painel-dados" />}
          ajustar={(c) => (c.chave ? abrir(c.chave) : comecarCom({ ...c.documento, painel: true }))}
        />
      </div>
    </CadastroWorkspace>
  );
}
