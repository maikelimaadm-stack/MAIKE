import React from "react";
import { useCelular } from "@/components/common/MobileSheet";
import { Nota } from "@/components/makStudio/PecasDoStudio";
import { Numeros } from "./PecasDaImportacao";
import { contado } from "@/domain/makImportador/palavras";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** Terceiro passo: quanto já entrou no cadastro e o que ficou de fora. @param {{ mesa: import("./useMesaDaImportacao").MesaDaImportacao }} props */
export default function PassoGravar({ mesa }) {
  const celular = useCelular();
  const { importacao, situacao, ocupada, esperando } = mesa;
  const { gravadas, atualizadas = 0, iguais = 0, por_gravar: faltam, repetidas, com_erro: erros, recusadas } = importacao.relatorio;
  const total = gravadas + faltam;
  const parte = total ? Math.round((gravadas / total) * 100) : 0;
  const fora = repetidas + erros + recusadas;
  const nota = situacao === "cancelada" ? (gravadas ? t("importer.canceladaComGravadas", "O que já tinha entrado continua no cadastro. O resto foi descartado.") : t("importer.canceladaSemGravar", "Nada foi gravado no cadastro."))
    : esperando ? t("importer.esperando", "Continua sozinho em {{segundos}} segundos, para não travar as outras telas.", { segundos: esperando })
      : ocupada === "gravar" ? t("importer.fiqueNaTela", "Deixe esta tela aberta até terminar. Se sair, dá para continuar depois de onde parou.")
        : situacao === "faltou" ? t("importer.continuarNota", "Parou no meio. Continuar segue de onde parou, sem repetir o que já entrou.")
          : situacao !== "concluida" ? "" : fora ? t("importer.foraContinuam", { one: "A linha que ficou de fora continua em Conferir, com o motivo. Corrija na planilha e envie de novo: as já gravadas não repetem.", other: "As {{count}} que ficaram de fora continuam em Conferir, com o motivo. Corrija na planilha e envie de novo: as já gravadas não repetem." }, { count: fora })
            : t("importer.tudoEntrou", "Todas as linhas entraram no cadastro.");
  return (
    <div className="mk-rel__ver">
      <section className="mk-studio__cartao" data-testid="importacao-andamento">
        <div className="mk-studio__cab">
          <h3 aria-live="polite">{importacao.destino_criado ? t("importer.entrouEm", "Entrou em {{nome}}: {{oque}}", { nome: importacao.destino_nome, oque: contado(importacao.destino, gravadas) }) : t("importer.entrou", "Entrou no cadastro: {{oque}}", { oque: contado(importacao.destino, gravadas) })}</h3>
          {situacao === "cancelada" ? null : <span className="mk-studio__nota">{t("importer.quantoDeQuanto", "{{feito}} de {{total}}", { feito: numeroNaTela(gravadas), total: numeroNaTela(total) })}</span>}
        </div>
        {situacao === "cancelada" ? null : <div className="mk-imp__barra" role="progressbar" aria-valuenow={parte} aria-valuemin={0} aria-valuemax={100} aria-label={t("importer.gravando", "Gravando")}><span style={{ width: `${parte}%` }} /></div>}
      </section>
      {situacao === "cancelada" ? null : (
        <Numeros testId="importacao-resultado" itens={[
          { rotulo: t("importer.gravadas", "Gravadas"), valor: gravadas, tom: "bom" }, { rotulo: celular ? t("importer.repetidas", "Repetidas") : t("importer.jaExistiam", "Já existiam ou repetidas"), valor: repetidas }, { rotulo: t("importer.comErro", "Com erro"), valor: erros + recusadas, tom: "ruim" },
        ]} />
      )}
      {atualizadas > iguais ? <Nota>{t("importer.mudaram", { one: "{{count}} mudou quem já estava no cadastro.", other: "{{count}} mudaram quem já estava no cadastro." }, { count: atualizadas - iguais })}</Nota> : null}
      {iguais ? <Nota>{t("importer.jaEstavamIguais", { one: "{{count}} já estava igual: nada mudou nela.", other: "{{count}} já estavam iguais: nada mudou nelas." }, { count: iguais })}</Nota> : null}
      {nota ? <Nota>{nota}</Nota> : null}
    </div>
  );
}
