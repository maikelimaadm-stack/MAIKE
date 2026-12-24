import React, { useState } from "react";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { useCelular } from "@/components/common/MobileSheet";
import { Segmento } from "@/components/makAutomacoes/PecasDaAutomacao";
import { Botao, paradoEnquanto } from "@/components/makStudio/PecasDoStudio";
import LinhasDaImportacao from "./LinhasDaImportacao";
import { Numeros, Olhe } from "./PecasDaImportacao";
import { frase } from "@/domain/makImportador/palavras";
import { avisar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";

/** @typedef {{ mesa: import("./useMesaDaImportacao").MesaDaImportacao }} PropsDoPasso */
/** Os números de antes de gravar. @param {any} i */
const contas = (i) => i.simulacao?.por_situacao ?? {};

/** Segundo passo: o que entra e o que fica de fora, com o motivo de cada linha. @param {PropsDoPasso & { empresaId: string }} props */
export default function PassoConferir({ mesa, empresaId }) {
  const celular = useCelular();
  const { importacao, situacao, rascunho } = mesa;
  const gravou = situacao !== "espera" && situacao !== "venceu";
  const n = contas(importacao);
  const { relatorio } = importacao;
  const prontas = gravou ? relatorio.gravadas : n.PRONTA ?? 0;
  const repetidas = gravou ? relatorio.repetidas : n.DUPLICADA ?? 0;
  const comErro = gravou ? relatorio.com_erro + relatorio.recusadas : n.ERRO ?? 0;
  const fora = repetidas + comErro;
  const [vendo, setVendo] = useState(/** @type {"FORA"|"DENTRO"|null} */ (null));
  const qual = vendo ?? (fora ? "FORA" : "DENTRO");
  const campos = new Map((mesa.sugestao?.destino.campos ?? []).map((/** @type {any} */ c) => [c.id, c.nome]));
  const mudam = (gravou ? (relatorio.atualizadas ?? 0) - (relatorio.iguais ?? 0) : importacao.simulacao?.atualizam) ?? 0;
  const avisos = [
    ...(mudam ? [gravou ? t("importer.mudaram", { one: "{{count}} mudou quem já estava no cadastro.", other: "{{count}} mudaram quem já estava no cadastro." }, { count: mudam }) : t("importer.vaoMudar", { one: "{{count}} linha muda quem já está no cadastro. Veja qual em Prontas, na coluna Observação.", other: "{{count}} linhas mudam quem já está no cadastro. Veja quais em Prontas, na coluna Observação." }, { count: mudam })] : []),
    ...(importacao.simulacao?.nao_cadastrados ?? []).map((/** @type {any} */ x) => t("importer.naoCadastrado", { one: "{{campo}} \"{{valor}}\" não está no cadastro: {{count}} linha", other: "{{campo}} \"{{valor}}\" não está no cadastro: {{count}} linhas" }, { campo: campos.get(x.campo) ?? x.campo, valor: x.valor, count: x.linhas })),
    ...(importacao.simulacao?.avisos ?? []).map(frase),
  ];
  const trocarParecidas = async (/** @type {boolean} */ parecidas) => { const r = await mesa.conferir({ parecidas }); if (!r.ok) await avisar(t("importer.naoConferiu", "Não deu para conferir"), r.mensagem ?? ""); };
  return (
    <div className="mk-rel__ver" {...paradoEnquanto(mesa.ocupada === "conferir")}>
      <Numeros testId="importacao-numeros" itens={[
        { rotulo: gravou ? t("importer.gravadas", "Gravadas") : celular ? t("importer.prontas", "Prontas") : t("importer.prontasParaGravar", "Prontas para gravar"), valor: prontas, tom: "bom" },
        { rotulo: celular ? t("importer.repetidas", "Repetidas") : t("importer.existemOuRepetidas", "Já existem ou repetidas"), valor: repetidas }, { rotulo: t("importer.comErro", "Com erro"), valor: comErro, tom: "ruim" },
      ]} />
      <Olhe frases={avisos} testId="importacao-avisos" />
      {situacao === "espera" && importacao.simulacao?.nao_cadastrados?.length ? <div className="mk-studio__aviso" role="status"><span>{t("importer.cadastrouOQueFaltava", "Cadastrou o que faltava? Confira de novo antes de gravar.")}</span><Botao rotulo={mesa.ocupada === "conferir" ? t("importer.conferindo", "Conferindo…") : t("importer.conferirDeNovo", "Conferir de novo")} onClick={() => void trocarParecidas(Boolean(rascunho?.parecidas))} disabled={Boolean(mesa.ocupada) || mesa.semPoderMudar} testId="importacao-conferir-de-novo" /></div> : null}
      <div className="mk-rel__troca">
        <Segmento rotulo={t("importer.quaisLinhas", "Quais linhas")} value={qual} onChange={(v) => setVendo(/** @type {any} */ (v))} testId="importacao-quais" opcoes={[{ value: "FORA", label: gravou ? t("importer.ficaramDeFora", "Ficaram de fora") : t("importer.ficamDeFora", "Ficam de fora") }, { value: "DENTRO", label: gravou ? t("importer.gravadas", "Gravadas") : t("importer.prontas", "Prontas") }]} />
        {gravou ? null : <small>{t("importer.nadaGravadoAinda", "Nada foi gravado ainda. Só as prontas entram.")}</small>}
        {situacao === "espera" && !rascunho?.atualizar && (repetidas || rascunho?.parecidas) ? <span className="mk-aut__ligada mk-imp__parecidas">{t("importer.gravarParecidas", "Gravar também as de nome parecido")}<B1Switch checked={Boolean(rascunho?.parecidas)} onChange={(/** @type {boolean} */ v) => void trocarParecidas(v)} disabled={Boolean(mesa.ocupada)} ariaLabel={t("importer.gravarParecidas", "Gravar também as de nome parecido")} testId="importacao-parecidas" /></span> : null}
      </div>
      <LinhasDaImportacao mesa={mesa} empresaId={empresaId} quais={qual === "FORA" ? "FORA" : gravou ? "GRAVADA" : "PRONTA"} total={qual === "FORA" ? fora : prontas} />
    </div>
  );
}
