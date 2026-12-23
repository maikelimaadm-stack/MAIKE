import React, { useCallback, useMemo } from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { useCelular } from "@/components/common/MobileSheet";
import SeloDoRegistro from "./SeloDoRegistro";
import { linhaDoCelular, nomesDoRegistro, situacaoDoRegistro, valorNoRegistro } from "@/domain/makStudio/usoNaTela";
import { t } from "@/lib/i18n";
import { campoDe } from "../../../compartilhado/makStudio/definicao.js";

export const SITUACAO = "_situacao";
/** Largura de cada coluna pelo que ela mostra; o nome comprido pede um pouco mais. Num notebook, nove colunas cabem sem rolar. @type {Record<string, number>} */
const LARGURA = { numero_automatico: 84, data: 102, hora: 90, data_hora: 150, numero: 118, sim_nao: 100, escolha: 104, cadastro: 120 };
const DIREITA = ["numero", "numero_automatico"];

/** Uma coluna, a partir do campo. @param {{ id: string, rotulo: string, controle: string, largura?: number|null }} c */
export const colunaDaTabela = (c) => ({
  id: c.id, label: c.rotulo, default: true, sortable: true, width: c.largura ?? Math.max(LARGURA[c.controle] ?? 128, 44 + 6.3 * String(c.rotulo).length),
  ...(DIREITA.includes(c.controle) ? { align: "right", filterKind: /** @type {const} */ ("num") } : {}), ...(c.controle === "data" ? { filterKind: /** @type {const} */ ("data") } : {}),
});
/** As colunas da lista de um módulo e a situação do registro no fim. @param {ReturnType<typeof import("../../../compartilhado/makStudio/tela.js").listaDoModulo>} lista */
export const colunasDaTabela = (lista) => [
  ...lista.colunas.map((/** @type {any} */ c) => colunaDaTabela(c)),
  { id: SITUACAO, get label() { return t("common.situacao", "Situação"); }, default: true, sortable: true, width: 146 },
];

/** O texto de uma célula, o mesmo na tela, no filtro e na planilha. @param {Record<string, any>} def @param {any} r @param {string} id */
export const textoDaCelula = (def, r, id) => {
  if (id === SITUACAO) return situacaoDoRegistro(r).rotulo;
  const c = campoDe(def, id);
  if (c?.tipo === "numero_automatico") return r.numero ? String(r.numero) : "";
  return valorNoRegistro(c, r.valores?.[id]);
};

/**
 * A lista do que foi lançado num módulo criado.
 * @param {{ definicao: Record<string, any>, lista: any, colunas: any[], linhas: any[], storageKey: string } & Record<string, any>} props
 */
export default function TabelaDoModulo({ definicao, lista, colunas, linhas, storageKey, ...props }) {
  const celular = useCelular();
  const controles = useMemo(() => new Map(lista.colunas.map((/** @type {any} */ c) => [c.id, c.controle])), [lista]);
  const texto = useCallback((/** @type {any} */ r, /** @type {string} */ id) => textoDaCelula(definicao, r, id), [definicao]);
  const celula = useCallback((/** @type {any} */ r, /** @type {string} */ id) => (id === SITUACAO ? <SeloDoRegistro registro={r} /> : controles.get(id) === "numero_automatico" ? <b>{texto(r, id) || "–"}</b> : texto(r, id) || "–"), [controles, texto]);
  // Número e data se ordenam pelo valor, não pelo texto; o que ainda não subiu não tem número e é o mais novo de todos.
  const comparar = useCallback((/** @type {any} */ a, /** @type {any} */ b, /** @type {string} */ id) => {
    const controle = controles.get(id);
    const porNumero = (a.numero ?? Number.MAX_SAFE_INTEGER) - (b.numero ?? Number.MAX_SAFE_INTEGER);
    if (controle === "numero_automatico") return porNumero;
    const [x, y] = [a.valores?.[id], b.valores?.[id]];
    if (controle === "numero") return Number(x ?? -Infinity) - Number(y ?? -Infinity) || porNumero;
    if (controle === "data" || controle === "data_hora" || controle === "hora") return String(x ?? "").localeCompare(String(y ?? "")) || porNumero;
    return null;
  }, [controles]);
  const linhaCelular = useCallback((/** @type {any} */ r) => {
    const { titulo, detalhe } = linhaDoCelular(definicao, lista.colunas, r);
    return (
      <div className="ds-linha__conteudo" data-testid="uso-linha-celular">
        <span className="ds-linha__texto">
          <span className="ds-linha__titulo"><span className="ds-linha__nome">{titulo}</span></span>
          {detalhe ? <span className="ds-linha__detalhe">{detalhe}</span> : null}
        </span>
        <span className="ds-linha__valor"><SeloDoRegistro registro={r} /></span>
      </div>
    );
  }, [definicao, lista]);
  const existe = (/** @type {string} */ id) => colunas.some((c) => c.id === id);
  const { um, feminino } = nomesDoRegistro(definicao);
  const rapidos = lista.filtros.filter((/** @type {any} */ f) => f.rapido && existe(f.id)).map((/** @type {any} */ f) => f.id);
  return (
    <CadastroBase1Grade
      rows={linhas}
      columns={colunas}
      storageKey={storageKey}
      droppableId={storageKey}
      getFieldValue={texto}
      renderCell={celula}
      defaultSortKey={existe(lista.ordem.campo) ? lista.ordem.campo : colunas[0].id}
      defaultSortDir={lista.ordem.direcao}
      quickFilterIds={rapidos}
      compararParaOrdenar={comparar}
      emptyText={feminino ? t("studio.nenhumaLancada", "Nenhuma {{nome}} por aqui ainda", { nome: um }) : t("studio.nenhumLancado", "Nenhum {{nome}} por aqui ainda", { nome: um })}
      cardsTitleColId={(definicao.titulo ?? []).find(existe) ?? colunas[0].id}
      cardsBody={celular ? linhaCelular : undefined}
      {...props}
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
    />
  );
}
