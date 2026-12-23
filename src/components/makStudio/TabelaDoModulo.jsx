import React, { useCallback, useMemo } from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { compararTexto } from "@/components/cadastro/base1/compararTextoBase1";
import { opcoesDeOrdenacao } from "@/components/cadastro/base1/FiltrosRapidos";
import { useCelular } from "@/components/common/MobileSheet";
import SeloDoRegistro from "./SeloDoRegistro";
import SelosDaOpcao from "./SelosDaOpcao";
import { ordensSemColuna } from "@/domain/makStudio/lista";
import { linhaDoCelular, nomesDoRegistro, opcoesComCor, situacaoDoRegistro, valorNaLista, valorNoRegistro } from "@/domain/makStudio/usoNaTela";
import { t } from "@/lib/i18n";
import { campoDe, camposVivos } from "../../../compartilhado/makStudio/definicao.js";
import { CONTROLES } from "../../../compartilhado/makStudio/tela.js";
import { tipoDe, vazio } from "../../../compartilhado/makStudio/tipos.js";

export const SITUACAO = "_situacao";
/** Largura de cada coluna pelo que ela mostra; o nome comprido pede um pouco mais. Num notebook, nove colunas cabem sem rolar. @type {Record<string, number>} */
const LARGURA = { numero_automatico: 84, data: 102, hora: 90, data_hora: 150, numero: 118, sim_nao: 100, escolha: 104, cadastro: 120 };
const DIREITA = ["numero", "numero_automatico"];

/** Uma coluna, a partir do campo. @param {{ id: string, rotulo: string, controle: string, largura?: number|null }} c */
export const colunaDaTabela = (c) => ({
  id: c.id, label: c.rotulo, default: true, sortable: true, width: c.largura ?? Math.max(LARGURA[c.controle] ?? 128, 44 + 6.3 * String(c.rotulo).length),
  ...(DIREITA.includes(c.controle) ? { align: "right", filterKind: /** @type {const} */ ("num") } : {}), ...(c.controle === "data" ? { filterKind: /** @type {const} */ ("data") } : {}),
});
/** As colunas da lista de um módulo e a situação do registro no fim; o filtro rápido sem coluna vem escondido, só para a faixa. @param {ReturnType<typeof import("../../../compartilhado/makStudio/tela.js").listaDoModulo>} lista */
export const colunasDaTabela = (lista) => [
  ...lista.colunas.map((/** @type {any} */ c) => colunaDaTabela(c)),
  { id: SITUACAO, get label() { return t("common.situacao", "Situação"); }, default: true, sortable: true, width: 146 },
  ...lista.filtros.filter((/** @type {any} */ f) => f.rapido && !lista.colunas.some((/** @type {any} */ c) => c.id === f.id)).map((/** @type {any} */ f) => ({ ...colunaDaTabela(f), default: false })),
];
/** Por onde a lista começa ordenada; o número do registro usa a coluna do número automático, se houver. @param {Record<string, any>} def @param {any} lista */
export const chaveDaOrdem = (def, lista) => (lista.ordem.campo === "numero" ? camposVivos(def).find((c) => c.tipo === "numero_automatico")?.id : null) ?? lista.ordem.campo;
const controleDe = (/** @type {Record<string, any>} */ def, /** @type {string} */ id) => CONTROLES[/** @type {keyof typeof CONTROLES} */ (tipoDe(campoDe(def, id)?.tipo)?.base)];
/** O grupo em que o registro cai. @param {Record<string, any>} def @param {any} r @param {string} id */
export const nomeDoGrupo = (def, r, id) => textoDaCelula(def, r, id) || t("studio.semPreencher", "{{campo}} sem preencher", { campo: String(campoDe(def, id)?.rotulo) });

/** O que a lista diz quando não há nada. @param {Record<string, any>} def */
export const semRegistros = (def) => { const { um, feminino } = nomesDoRegistro(def); return feminino ? t("studio.nenhumaLancada", "Nenhuma {{nome}} por aqui ainda", { nome: um }) : t("studio.nenhumLancado", "Nenhum {{nome}} por aqui ainda", { nome: um }); };

/** O texto de uma célula, o mesmo na tela, no filtro e na planilha. @param {Record<string, any>} def @param {any} r @param {string} id */
export const textoDaCelula = (def, r, id) => {
  if (id === SITUACAO) return situacaoDoRegistro(r).rotulo;
  const c = campoDe(def, id);
  if (c?.tipo === "numero_automatico") return r.numero ? String(r.numero) : "";
  return valorNoRegistro(c, valorNaLista(def, r, id));
};

/** O valor como a tabela o mostra: a opção com cor vira selo. @param {Record<string, any>|undefined} c @param {any} v @returns {React.ReactNode} */
export const valorDaCelula = (c, v) => (c && opcoesComCor(c, v) ? <SelosDaOpcao campo={c} valor={v} /> : valorNoRegistro(c, v));
/** O cartão do computador com a foto em cima. Os campos são os que a pessoa escolheu em "Campos dos cartões". @param {{ definicao: Record<string, any>, colunas: any[], campos: string[], registro: any, foto: React.ReactNode }} props */
function CartaoComFoto({ definicao, colunas, campos, registro, foto }) {
  const { titulo } = linhaDoCelular(definicao, [], registro);
  const mostrados = campos.map((id) => colunas.find((c) => c.id === id)).filter((c) => c && !(definicao.titulo ?? []).includes(c.id));
  return (
    <>
      {foto}
      <span className="mg-b1-card__title" style={{ display: "block", marginTop: 10 }}>{titulo}</span>
      <dl className="mg-b1-card__fields">
        {mostrados.map((c) => (
          <div className="b1-card__par" key={c.id}>
            <dt className="mg-b1-card__label">{c.label}</dt>
            <dd className="mg-b1-card__value">{c.id === SITUACAO ? <SeloDoRegistro registro={registro} /> : valorDaCelula(campoDe(definicao, c.id), valorNaLista(definicao, registro, c.id)) || "–"}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/**
 * A lista do que foi lançado num módulo criado.
 * @param {{ definicao: Record<string, any>, lista: any, colunas: any[], linhas: any[], storageKey: string, foto?: (r: any, celular: boolean) => React.ReactNode } & Record<string, any>} props `foto`: a primeira foto do registro, nos módulos que têm uma
 */
export default function TabelaDoModulo({ definicao, lista, colunas, linhas, storageKey, foto = undefined, ...props }) {
  const celular = useCelular();
  const texto = useCallback((/** @type {any} */ r, /** @type {string} */ id) => textoDaCelula(definicao, r, id), [definicao]);
  const celula = useCallback((/** @type {any} */ r, /** @type {string} */ id) => (id === SITUACAO ? <SeloDoRegistro registro={r} /> : controleDe(definicao, id) === "numero_automatico" ? <b>{texto(r, id) || "–"}</b> : valorDaCelula(campoDe(definicao, id), valorNaLista(definicao, r, id)) || "–"), [definicao, texto]);
  // A tabela do sistema não tem faixa de grupo: agrupar vale nos cartões e nas linhas do celular.
  const grupo = props.viewMode === "cards" ? lista.agrupar : null;
  // Número e data se ordenam pelo valor, não pelo texto; o que ainda não subiu não tem número e é o mais novo de todos.
  const comparar = useCallback((/** @type {any} */ a, /** @type {any} */ b, /** @type {string} */ id, /** @type {"asc"|"desc"} */ direcao) => {
    const porNumero = (a.numero ?? Number.MAX_SAFE_INTEGER) - (b.numero ?? Number.MAX_SAFE_INTEGER);
    const porValor = (/** @type {string} */ qual) => {
      const controle = controleDe(definicao, qual);
      if (qual === "numero" || controle === "numero_automatico") return porNumero;
      if (qual === "criado_em") return String(a.criado_em ?? "").localeCompare(String(b.criado_em ?? "")) || porNumero;
      if (qual === "atualizado_em") return String(a.alterado_em ?? a.criado_em ?? "").localeCompare(String(b.alterado_em ?? b.criado_em ?? "")) || porNumero;
      if (!["numero", "data", "data_hora", "hora"].includes(String(controle))) return null;
      const [x, y] = [a.valores?.[qual], b.valores?.[qual]];
      // Sem preencher fica no fim nos dois sentidos, como no servidor.
      if (vazio(x) !== vazio(y)) return (direcao === "desc" ? -1 : 1) * (Number(vazio(x)) - Number(vazio(y)));
      return (vazio(x) ? 0 : controle === "numero" ? Number(x) - Number(y) : String(x).localeCompare(String(y))) || porNumero;
    };
    if (grupo) {
      const [x, y] = [texto(a, grupo), texto(b, grupo)];
      // Os grupos ficam sempre na mesma ordem (a data, da mais nova para trás; o vazio, no fim), qualquer que seja o sentido de dentro deles.
      if (x !== y) return (direcao === "desc" ? -1 : 1) * (Number(!x) - Number(!y) || (controleDe(definicao, grupo) === "data" ? -(porValor(grupo) ?? 0) : compararTexto(x, y)));
      return porValor(id) ?? compararTexto(texto(a, id), texto(b, id));
    }
    return porValor(id);
  }, [definicao, grupo, texto]);
  const separador = useCallback((/** @type {any} */ r, /** @type {any} */ anterior) => {
    const nome = nomeDoGrupo(definicao, r, String(grupo));
    return anterior && nomeDoGrupo(definicao, anterior, String(grupo)) === nome ? null : <span className="block truncate px-1 pt-2 text-[12.5px] font-semibold text-[var(--ds-texto-3)]">{nome}</span>;
  }, [definicao, grupo]);
  const linhaCelular = useCallback((/** @type {any} */ r) => {
    const { titulo, detalhe, selos = [] } = linhaDoCelular(definicao, lista.colunas, r);
    return (
      <div className="ds-linha__conteudo" data-testid="uso-linha-celular">
        {foto?.(r, true)}
        <span className="ds-linha__texto">
          <span className="ds-linha__titulo"><span className="ds-linha__nome">{titulo}</span></span>
          {detalhe || selos.length ? <span className="ds-linha__detalhe">{selos.map((/** @type {string} */ id) => <React.Fragment key={id}><SelosDaOpcao campo={campoDe(definicao, id) ?? {}} valor={valorNaLista(definicao, r, id)} /> </React.Fragment>)}{detalhe}</span> : null}
        </span>
        <span className="ds-linha__valor"><SeloDoRegistro registro={r} /></span>
      </div>
    );
  }, [definicao, lista, foto]);
  const cartao = foto && !celular ? (/** @type {any} */ r) => <CartaoComFoto definicao={definicao} colunas={colunas} campos={props.cardFields ?? []} registro={r} foto={foto(r, false)} /> : undefined;
  const existe = (/** @type {string} */ id) => colunas.some((c) => c.id === id);
  const rapidos = lista.filtros.filter((/** @type {any} */ f) => f.rapido && existe(f.id)).map((/** @type {any} */ f) => f.id);
  const ordem = chaveDaOrdem(definicao, lista);
  return (
    <CadastroBase1Grade
      rows={linhas}
      columns={colunas}
      storageKey={storageKey}
      droppableId={storageKey}
      getFieldValue={texto}
      renderCell={celula}
      defaultSortKey={ordem}
      defaultSortDir={lista.ordem.direcao}
      quickFilterIds={rapidos}
      quickSortOptions={existe(ordem) ? undefined : [...ordensSemColuna(definicao, ordem), ...opcoesDeOrdenacao(colunas)]}
      compararParaOrdenar={comparar}
      emptyText={semRegistros(definicao)}
      cardsTitleColId={(definicao.titulo ?? []).find(existe) ?? colunas[0].id}
      cardsBody={celular ? linhaCelular : cartao}
      cardsSeparador={grupo ? separador : undefined}
      {...props}
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
    />
  );
}
