import React from "react";
import { NumeroDaRegra } from "@/components/makAutomacoes/CamposDaRegra";
import { Campos, Escolha } from "@/components/makAutomacoes/PecasDaAutomacao";
import { nomeDaCor } from "@/domain/makRelatorios/palavras";
import { t } from "@/lib/i18n";
import { ehNumerico } from "../../../compartilhado/plataforma/index.js";
import { CORES_DO_DESTAQUE, LIMITE_DE_DESTAQUES, colunasDoRelatorio } from "../../../compartilhado/plataforma/relatorios/index.js";

const TIRAR = "tirar";
/** Um valor que ainda não há nesta coluna, para a faixa nova não nascer igual a outra. @param {any[]} meus */
const proximoValor = (meus) => String(meus.length ? Math.floor(Math.max(...meus.map((d) => Number(d.valor)))) + 1 : 0);

/**
 * Os valores que dão cor ao número desta coluna (D-PROD-848). A lista do documento é uma só, para todas as colunas.
 * @param {{ mesa: import("./useMesaDoRelatorio").MesaDoRelatorio, id: string }} props
 */
export default function DestaquesDaColuna({ mesa, id }) {
  const { doc, existe, mudar } = mesa;
  const coluna = colunasDoRelatorio(doc, existe).find((c) => c.id === id);
  if (!coluna || !ehNumerico(coluna.tipo)) return null;
  /** @type {any[]} */
  const todos = doc.destaques ?? [];
  const meus = todos.filter((d) => d.coluna === id);
  const gravar = (/** @type {any[]} */ destaques) => mudar([{ op: "destacar", destaques }]);
  const trocar = (/** @type {any} */ d, /** @type {any} */ parte) => gravar(todos.map((x) => (x === d ? { ...d, ...parte } : x)));
  return (
    <div className="mk-rel__destaques" data-testid="relatorio-destaques">
      {meus.map((d, i) => (
        <Campos key={i}>
          <Escolha label={t("reports.destacar", "Destacar")} value={d.quando} span={4} onChange={(quando) => trocar(d, { quando })} options={[{ value: "a_partir", label: t("reports.aPartirDe", "A partir de") }, { value: "abaixo", label: t("reports.abaixoDe", "Abaixo de") }]} />
          <NumeroDaRegra label={coluna.porcento ? t("reports.valorEmPorcento", "Valor, em %") : t("reports.valor", "Valor")} valor={d.valor} casas={Math.min(coluna.tipo === "inteiro" ? 0 : coluna.casas ?? 2, 6)} comSinal teclado="text" span={4} testId="relatorio-destaque-valor" onChange={(valor) => { if (valor !== "") trocar(d, { valor }); }} />
          <Escolha label={t("reports.cor", "Cor")} value={d.cor} span={4} onChange={(cor) => (cor === TIRAR ? gravar(todos.filter((x) => x !== d)) : trocar(d, { cor }))} options={[...CORES_DO_DESTAQUE.map((c) => ({ value: c, label: nomeDaCor(c) })), { value: TIRAR, label: t("automation.tirar", "Tirar") }]} />
        </Campos>
      ))}
      {todos.length < LIMITE_DE_DESTAQUES ? <button type="button" className="mk-aut__mais" onClick={() => gravar([...todos, { coluna: id, quando: "a_partir", valor: proximoValor(meus), cor: "vermelho" }])} data-testid="relatorio-destacar">{meus.length ? t("reports.outraCor", "Outra cor") : t("reports.destacarComCor", "Destacar com cor")}</button> : null}
      {meus.length ? <p className="mk-studio__nota">{t("reports.destaqueNota", "Vale para cada linha, e não para o total. Com mais de uma cor, fica a do valor mais perto do número.")}</p> : null}
    </div>
  );
}
