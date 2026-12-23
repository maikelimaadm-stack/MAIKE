import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { NumeroDaRegra } from "@/components/makAutomacoes/CamposDaRegra";
import { Campos, Escolha } from "@/components/makAutomacoes/PecasDaAutomacao";
import { NUMERO, comOperacao, contaNova, lerConta, montarConta, nomeDaOperacao, operacoesPossiveis, partesPossiveis, queCabem, tituloDaConta } from "@/domain/makRelatorios/conta";
import { frase } from "@/domain/makStudio/documento";
import { decimalNoCampo } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { LIMITES_RELATORIO } from "../../../compartilhado/plataforma/relatorios/index.js";

/** Sem escolha, o relatório usa as casas que a conta pede. */
const SOZINHAS = "#sozinhas";
const CASAS_DO_NUMERO = 6;

/** A conta própria: um lado, a conta e o outro lado. @param {{ mesa: import("./useMesaDoRelatorio").MesaDoRelatorio, id: string|null, aoFechar: () => void }} props `id` nulo: coluna nova */
export default function JanelaDaConta({ mesa, id, aoFechar }) {
  const { doc, existe, mudar } = mesa;
  const partes = partesPossiveis(doc, existe, id);
  const [conta, setConta] = useState(() => lerConta(doc.colunas.find((/** @type {any} */ c) => c.id === id)) ?? contaNova(doc, existe));
  const cabem = queCabem(partes, conta.op);
  const padrao = tituloDaConta(conta, partes, decimalNoCampo);
  const { alteracoes, problema } = montarConta(doc, existe, id, conta, padrao);
  const lado = (/** @type {"a"|"b"} */ qual, /** @type {string} */ rotulo, /** @type {string} */ rotuloDoNumero) => {
    const p = /** @type {any} */ (conta[qual]);
    const mudarLado = (/** @type {any} */ novo) => setConta({ ...conta, [qual]: novo });
    return (
      <>
        <Escolha
          label={rotulo} value={p.campo ?? NUMERO} span={p.campo === undefined ? 8 : 12} onChange={(v) => mudarLado(v === NUMERO ? { valor: "" } : { campo: v })}
          options={[...cabem.map((c) => ({ value: c.id, label: c.nome })), ...(conta.op === "dias_entre" ? [] : [{ value: NUMERO, label: t("reports.umNumero", "Um número") }])]}
        />
        {p.campo === undefined ? <NumeroDaRegra key={`${qual}.numero`} label={rotuloDoNumero} valor={p.valor} casas={CASAS_DO_NUMERO} span={4} onChange={(valor) => mudarLado({ valor })} testId={`relatorio-conta-numero-${qual}`} /> : null}
      </>
    );
  };
  return (
    <B1Janela
      aberto onFechar={aoFechar} titulo={t("reports.contaPropria", "Conta própria")} testId="relatorio-janela-conta"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar}>{t("common.cancelar", "Cancelar")}</button>
          <button type="button" className="tb-btn tb-btn-green" disabled={Boolean(problema)} onClick={() => { mudar(alteracoes); aoFechar(); }} data-testid="relatorio-conta-pronta">{t("automation.pronto", "Pronto")}</button>
        </>
      )}
    >
      <Campos>
        {lado("a", t("reports.primeiroLado", "Pegar"), t("reports.numero", "Número"))}
        <Escolha label={t("reports.conta", "Conta")} value={conta.op} span={12} onChange={(op) => setConta(comOperacao(conta, op, partes))} options={operacoesPossiveis(partes).map((op) => ({ value: op, label: nomeDaOperacao(op) }))} />
        {lado("b", t("reports.segundoLado", "Com"), t("reports.outroNumero", "Outro número"))}
        <CampoTexto label={t("reports.tituloDaColuna", "Título")} value={conta.nome} placeholder={padrao} onChange={(nome) => setConta({ ...conta, nome })} keepCase maxLength={LIMITES_RELATORIO.titulo} span={8} testId="relatorio-conta-titulo" />
        {conta.op === "dias_entre" ? null : <Escolha label={t("reports.casas", "Casas")} value={conta.casas === null ? SOZINHAS : String(conta.casas)} span={4} onChange={(v) => setConta({ ...conta, casas: v === SOZINHAS ? null : Number(v) })} options={[{ value: SOZINHAS, label: t("reports.casasSozinhas", "Automáticas") }, ...Array.from({ length: LIMITES_RELATORIO.casas + 1 }, (_, n) => ({ value: String(n), label: String(n) }))]} />}
      </Campos>
      {problema ? <p className="mk-studio__nota" role="status" data-testid="relatorio-conta-problema">{frase(problema)}</p> : <p className="mk-studio__nota" data-testid="relatorio-conta-fica">{t("reports.aColunaFica", "A coluna fica: {{titulo}}", { titulo: conta.nome.trim() || padrao })}</p>}
    </B1Janela>
  );
}
