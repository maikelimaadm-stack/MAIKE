import { toast } from "sonner";
import { t } from "@/lib/i18n";

/** Quantos registros que não saíram aparecem com o motivo no aviso. */
const FALHAS_NO_AVISO = 3;

/**
 * Exclui um ou vários registros do Cadastro do Mapa, um de cada vez, e avisa UMA vez no fim: quantos saíram e quais
 * ficaram, com o motivo.
 * @param {{ ids: string[], itens?: any[], excluir: (id: string, item: any) => Promise<unknown>, excluido: string, motivo: (erro: unknown) => string }} p
 *   `excluido`: a frase de quando era um só; `motivo`: a frase do erro
 */
export const excluirVarios = async ({ ids, itens = [], excluir, excluido, motivo }) => {
  const porId = new Map(itens.map((item) => [String(item?.id), item]));
  /** @type {Array<{ nome: string, motivo: string }>} */
  const falhas = [];
  for (const id of ids) {
    const item = porId.get(String(id)) ?? null;
    try {
      await excluir(id, item);
    } catch (erro) {
      falhas.push({ nome: String(item?.nome ?? "").trim(), motivo: motivo(erro) });
    }
  }
  const certas = ids.length - falhas.length;
  if (!falhas.length) {
    if (ids.length) toast.success(ids.length === 1 ? excluido : t("maps.registrosExcluidos", { one: "{{count}} registro excluído!", other: "{{count}} registros excluídos!" }, { count: certas }));
    return;
  }
  if (ids.length === 1) {
    toast.error(falhas[0].motivo);
    return;
  }
  const lista = falhas.slice(0, FALHAS_NO_AVISO).map((f) => (f.nome ? `${f.nome}: ${f.motivo}` : f.motivo));
  if (falhas.length > FALHAS_NO_AVISO) lista.push(t("machinery.eMaisNFinal", "e mais {{n}}", { n: falhas.length - FALHAS_NO_AVISO }));
  toast.error(t("maps.excluidosComFalha", "{{certas}} de {{total}} excluídos. Não excluídos: {{falhas}}", { certas, total: ids.length, falhas: lista.join(" · ") }));
};
