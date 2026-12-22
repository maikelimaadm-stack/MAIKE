import React, { useCallback, useMemo } from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { useCelular } from "@/components/common/MobileSheet";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { DIAS_DE_ATENCAO, avisoNaLinha, diaEHora, mesmoDia, nomeDoTipo, textoDoPrazo, textoDosDias, tituloDoDia } from "@/lib/lixeira/regrasDaLixeira";
import { RESTAURADOS } from "@/services/lixeiraService";
import { t } from "@/lib/i18n";
import "@/styles/mk-lixeira.css";

/** @typedef {import('@/apis/lixeira').ItemDaLixeira} Item */

const IconeRestaurar = ICONE_DA_ACAO.restaurar.web;
const IconeAjuda = ICONE_DA_ACAO.ajuda.web;

const REGISTRO = { id: "nome", get label() { return t("common.registro", "Registro"); }, default: true, sortable: true, width: 270 };
const TIPO = { id: "tipo", get label() { return t("settings.lixeiraTipo", "Tipo"); }, default: true, sortable: true, width: 170 };
const QUEM = { id: "quem", get label() { return t("settings.lixeiraQuemExcluiu", "Quem excluiu"); }, default: true, sortable: true, width: 160 };
const QUANDO = { id: "quando", get label() { return t("settings.lixeiraExcluidoEm", "Excluído em"); }, default: true, sortable: true, width: 150, filterKind: /** @type {const} */ ("data") };

/** O que ainda está na lixeira. */
export const COLUNAS_NA_LIXEIRA = [
  REGISTRO,
  TIPO,
  QUEM,
  QUANDO,
  { id: "prazo", get label() { return t("settings.lixeiraPrazoParaVoltar", "Prazo para voltar"); }, default: true, sortable: true, width: 160 },
  { id: "voltar", get label() { return t("common.restaurar", "Restaurar"); }, default: true, sortable: false, acao: true, width: 130 },
];

/** O que já voltou. */
export const COLUNAS_RESTAURADOS = [
  REGISTRO,
  TIPO,
  QUEM,
  QUANDO,
  { id: "quem_restaurou", get label() { return t("settings.lixeiraQuemRestaurou", "Quem restaurou"); }, default: true, sortable: true, width: 160 },
  { id: "restaurado_em", get label() { return t("settings.lixeiraRestauradoEm", "Restaurado em"); }, default: true, sortable: true, width: 150, filterKind: /** @type {const} */ ("data") },
];

/** @param {string} situacao */
export const colunasDaLixeira = (situacao) => (situacao === RESTAURADOS ? COLUNAS_RESTAURADOS : COLUNAS_NA_LIXEIRA);
/** @param {string} situacao */
export const chaveDaLixeira = (situacao) => (situacao === RESTAURADOS ? "colunas_lixeira_restaurados_v1" : "colunas_lixeira_v1");

/** @param {any} item @param {string} coluna @returns {string} */
export function valorDaLixeira(item, coluna) {
  if (coluna === "nome") return item.nome || "";
  if (coluna === "tipo") return nomeDoTipo(item.tipo, item.tipo_nome);
  if (coluna === "quem") return item.excluido_por?.nome || "";
  if (coluna === "quando") return diaEHora(item.excluido_em);
  if (coluna === "prazo") return item.pode_restaurar ? textoDosDias(item.dias_restantes) : "";
  if (coluna === "voltar") return item.pode_restaurar || item.situacao !== "NA_LIXEIRA" ? "" : t("settings.lixeiraNaoVolta", "Não volta");
  if (coluna === "quem_restaurou") return item.restaurado_por?.nome || "";
  if (coluna === "restaurado_em") return diaEHora(item.restaurado_em);
  return "";
}

/** Data e prazo pela ordem do tempo, não do texto. @param {any} a @param {any} b @param {string} coluna */
const compararNaLixeira = (a, b, coluna) => {
  if (coluna === "quando") return Date.parse(a.excluido_em) - Date.parse(b.excluido_em);
  if (coluna === "prazo") return Date.parse(a.expira_em) - Date.parse(b.expira_em);
  if (coluna === "restaurado_em") return Date.parse(a.restaurado_em ?? 0) - Date.parse(b.restaurado_em ?? 0);
  return null;
};

/** "Ordenar" em palavras. @param {boolean} restaurados @returns {Array<{ key: string, dir: 'asc'|'desc', label: string }>} */
const ordensDaLixeira = (restaurados) => [
  ...(restaurados
    ? [
        { key: "restaurado_em", dir: /** @type {const} */ ("desc"), label: t("settings.lixeiraRestauradoRecente", "Restaurado há menos tempo") },
        { key: "restaurado_em", dir: /** @type {const} */ ("asc"), label: t("settings.lixeiraRestauradoAntigo", "Restaurado há mais tempo") },
      ]
    : [
        { key: "quando", dir: /** @type {const} */ ("desc"), label: t("settings.lixeiraExcluidoRecente", "Excluído há menos tempo") },
        { key: "quando", dir: /** @type {const} */ ("asc"), label: t("settings.lixeiraExcluidoAntigo", "Excluído há mais tempo") },
      ]),
  { key: "nome", dir: "asc", label: t("settings.lixeiraPorNome", "Nome (A → Z)") },
  { key: "tipo", dir: "asc", label: t("settings.lixeiraPorTipo", "Tipo (A → Z)") },
  { key: "quem", dir: "asc", label: t("settings.lixeiraPorQuem", "Quem excluiu (A → Z)") },
];

/** @param {{ item: Item, ocupado: boolean, onRestaurar: (item: Item) => void }} props */
export function BotaoRestaurar({ item, ocupado, onRestaurar }) {
  return (
    <button
      type="button"
      className="mk-lixeira__restaurar"
      disabled={ocupado}
      aria-label={t("settings.lixeiraRestaurarNome", "Restaurar {{nome}}", { nome: item.nome })}
      data-testid={`lixeira-restaurar-${item.id}`}
      onClick={(e) => {
        e.stopPropagation();
        onRestaurar(item);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <IconeRestaurar aria-hidden />
      <span>{ocupado ? t("settings.lixeiraRestaurando", "Restaurando…") : t("common.restaurar", "Restaurar")}</span>
    </button>
  );
}

/**
 * A lixeira na grade Base1: a tabela no computador e, no celular, as linhas em grupos pelo dia da exclusão.
 * @param {any} props
 */
export default function TabelaLixeira(props) {
  const { situacao, onRestaurar, onPorque, restaurandoId, viewMode } = props;
  const celular = useCelular();
  const restaurados = situacao === RESTAURADOS;
  const emLinhas = celular && viewMode === "cards";
  const campoDoDia = restaurados ? "restaurado_em" : "excluido_em";

  const renderCell = useCallback(
    (/** @type {any} */ item, /** @type {string} */ coluna) => {
      if (coluna === "voltar") {
        if (item.pode_restaurar) return <BotaoRestaurar item={item} ocupado={restaurandoId === item.id} onRestaurar={onRestaurar} />;
        return (
          <button type="button" className="mk-lixeira__nao-volta" onClick={(e) => { e.stopPropagation(); onPorque(item); }} data-testid={`lixeira-porque-${item.id}`}>
            <span>{t("settings.lixeiraNaoVolta", "Não volta")}</span>
            <IconeAjuda aria-hidden />
          </button>
        );
      }
      // Na linha do celular, o "não volta" ocupa o lugar de quem excluiu, com o porquê embaixo.
      if (coluna === "quem" && emLinhas && !restaurados && !item.pode_restaurar) return t("settings.lixeiraNaoVoltaMinusculo", "não volta");
      if (coluna === "prazo" && item.pode_restaurar && item.dias_restantes <= DIAS_DE_ATENCAO) {
        return <span className="mk-lixeira__acabando">{valorDaLixeira(item, coluna)}</span>;
      }
      return valorDaLixeira(item, coluna) || "–";
    },
    [onRestaurar, onPorque, restaurandoId, emLinhas, restaurados],
  );

  const separador = useCallback(
    (/** @type {any} */ item, /** @type {any} */ anterior) => {
      if (anterior && mesmoDia(item[campoDoDia], anterior[campoDoDia])) return null;
      return (
        <>
          {!anterior && !restaurados ? <p className="mk-lixeira__explica">{textoDaLixeira()}</p> : null}
          <div className="mk-lixeira__dia" role="heading" aria-level={2}>
            <span>{tituloDoDia(item[campoDoDia])}</span>
            {restaurados ? null : (
              <span className={item.dias_restantes <= DIAS_DE_ATENCAO ? "mk-lixeira__acabando" : undefined}>{textoDoPrazo(item.dias_restantes)}</span>
            )}
          </div>
        </>
      );
    },
    [campoDoDia, restaurados],
  );

  // O dia e o prazo já estão no título do grupo, e o botão, na ponta da linha.
  const camposDaLinha = useMemo(() => {
    if (!emLinhas) return props.cardFields;
    const campos = (props.cardFields ?? []).filter((/** @type {string} */ id) => !["quando", "prazo", "voltar", "restaurado_em"].includes(id));
    return campos.length ? campos : ["nome"];
  }, [emLinhas, props.cardFields]);

  return (
    <CadastroBase1Grade
      key={situacao}
      rows={props.rows}
      columns={colunasDaLixeira(situacao)}
      storageKey={chaveDaLixeira(situacao)}
      droppableId="colunas-lixeira"
      getFieldValue={valorDaLixeira}
      compararParaOrdenar={compararNaLixeira}
      renderCell={renderCell}
      defaultSortKey={restaurados ? "restaurado_em" : "quando"}
      defaultSortDir="desc"
      emptyText={restaurados ? t("settings.lixeiraNadaRestaurado", "Nada foi restaurado ainda.") : t("settings.lixeiraVazia", "A lixeira está vazia. O que for excluído fica aqui por 30 dias.")}
      isLoading={props.isLoading}
      onOpen={emLinhas ? undefined : props.onOpen}
      renderAcoesDaLinha={
        emLinhas && !restaurados
          ? (/** @type {any} */ item) => (item.pode_restaurar ? <BotaoRestaurar item={item} ocupado={restaurandoId === item.id} onRestaurar={onRestaurar} /> : null)
          : undefined
      }
      cardsSeparador={emLinhas ? separador : undefined}
      cardsNota={(/** @type {any} */ item) => (restaurados || item.pode_restaurar ? null : avisoNaLinha(item))}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      searchQuery=""
      matchesSearch={props.matchesSearch}
      resetFiltersKey={props.resetFiltersKey}
      onSelectionChange={props.onSelectionChange}
      onFiltersActiveChange={props.onFiltersActiveChange}
      viewMode={viewMode}
      cardFields={camposDaLinha}
      cardsPerRow={props.cardsPerRow}
      quickFilterIds={["quem"]}
      quickSortOptions={ordensDaLixeira(restaurados)}
      cardsTitleColId="nome"
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}

export const textoDaLixeira = () => t("settings.lixeiraExplica", "O que foi excluído fica aqui por 30 dias e pode voltar.");
