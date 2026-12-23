import React from "react";
import B1Field, { B1CampoChave } from "@/components/cadastro/base1/B1Field";
import B1HoraPicker from "@/components/cadastro/base1/B1HoraPicker";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import CondicaoDoCampo from "./CondicaoDoCampo";
import { Nota } from "./PecasDoStudio";
import { GRUPO_NOVO, MAXIMO_DE_GRUPOS, comecosDoCampo, entraNaBusca, leUmValorSo, oQueCabe, unidadesDoCampo } from "@/domain/makStudio/campoCompleto";
import { INTEIROS_NA_TELA, tecladoDoNumero } from "@/domain/makStudio/lerNumero";
import { condicaoEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { ehDocumento, tipoDe } from "../../../compartilhado/makStudio/tipos.js";

const NENHUM = "#sem";
/** A escolha em que "nenhum" também é uma opção: a lista do sistema não mostra a vazia. @param {{ options: Array<{ value: string, label: string }>, value: string, onChange: (v: string) => void } & Record<string, any>} props */
const Escolha = ({ options, value, onChange, ...props }) => (
  <CampoSelect label="" {...props} value={value || NENHUM} onChange={(/** @type {string} */ v) => onChange(v === NENHUM ? "" : v)} options={options.map((o) => ({ ...o, value: o.value || NENHUM }))} span={12} />
);

/**
 * O que quase todo campo dispensa, num grupo que abre a pedido: com o que começa, limites, unidade, só leitura, quando é obrigatório, quem
 * vê e o que a lista faz com ele.
 * @param {{ campo: Record<string, any>, ajustes: import("@/domain/makStudio/campoCompleto").Ajustes, por: (dados: Partial<import("@/domain/makStudio/campoCompleto").Ajustes>) => void, opcoes: import("@/domain/makStudio/campoCompleto").OpcaoNaTela[],
 *   definicao: Record<string, any>|null, emUso: boolean, cadastro: boolean, exigir: { ligado: boolean, propria: any, escolha: import("./CondicaoDoCampo").Escolha, campos: Record<string, any>[], obrigatorio: boolean, aoLigar: (v: boolean) => void, aoMudar: (e: import("./CondicaoDoCampo").Escolha) => void } }} props
 *   `campo`: como está, ou só o tipo do que nasce; `emUso`: já foi publicado; `cadastro`: campo novo de um cadastro do sistema, sem lista para montar
 */
export default function AjustesDoCampo({ campo, ajustes: a, por, opcoes, definicao, emUso, cadastro, exigir }) {
  const cabe = oQueCabe(campo);
  const base = tipoDe(campo.tipo)?.base;
  const chave = (/** @type {keyof typeof a} */ k) => (/** @type {any} */ v) => por({ [k]: v });
  const comecos = cabe.varias ? [] : comecosDoCampo(campo, opcoes, a.inicial);
  const unidades = unidadesDoCampo(campo);
  const casas = Number(a.casas) || 0;
  const numero = (/** @type {string} */ label, /** @type {"valor"|"minimo"|"maximo"} */ k) => (
    <CampoNumero label={label} value={a[k]} onChange={chave(k)} locale={/** @type {any} */ (undefined)} limites={{ casas, inteiros: INTEIROS_NA_TELA }} teclado={tecladoDoNumero({ ...campo, minimo: "-1" })} span={12} testId={`studio-ajuste-${k}`} />
  );
  const texto = (/** @type {string} */ label, /** @type {"valor"|"minimo"|"maximo"|"letras"} */ k, /** @type {Record<string, any>} */ mais = {}) => <CampoTexto label={label} value={a[k]} onChange={chave(k)} keepCase span={12} testId={`studio-ajuste-${k}`} {...mais} />;
  const grupos = /** @type {any[]} */ (definicao?.grupos_acesso ?? []);
  const usado = Boolean(definicao && campo.id && leUmValorSo(definicao, campo.id));
  const [min, max] = base === "data" ? [t("studio.naoAntesDe", "Não antes de"), t("studio.naoDepoisDe", "Não depois de")] : [t("studio.minimo", "Mínimo"), t("studio.maximo", "Máximo")];
  return (
    <>
      {comecos.length ? <Escolha label={t("studio.nasceCom", "Começa com")} value={a.inicial} onChange={(v) => por({ inicial: v, valor: "" })} options={comecos} /> : null}
      {a.inicial === "#fixo" ? (base === "numero" ? numero(t("studio.valorInicial", "Valor inicial"), "valor")
        : base === "hora" ? <B1Field label={t("studio.valorInicial", "Valor inicial")} span={12}><B1HoraPicker value={a.valor} onChange={chave("valor")} aria-label={t("studio.valorInicial", "Valor inicial")} /></B1Field>
          : texto(t("studio.valorInicial", "Valor inicial"), "valor", { type: base === "data" ? "date" : "text", maxLength: base === "texto" ? LIMITES.textoCurto : LIMITES.textoLongo })) : null}
      {cabe.varias && opcoes.length ? (
        <B1Field label={t("studio.nasceCom", "Começa com")} span={12} hasValue={a.valores.length > 0}>
          <B1MultiSelecao rotulo={t("studio.nasceCom", "Começa com")} opcoes={opcoes.filter((o) => o.inativa !== true && o.rotulo.trim()).map((o) => ({ value: o.chave, label: o.rotulo }))} valor={a.valores} onChange={chave("valores")} />
        </B1Field>
      ) : null}
      {cabe.limites ? (base === "data" ? <>{texto(min, "minimo", { type: "date" })}{texto(max, "maximo", { type: "date" })}</> : <>{numero(min, "minimo")}{numero(max, "maximo")}</>) : null}
      {cabe.casas ? <CampoSelect label={t("studio.casasDecimais", "Casas decimais")} value={a.casas} onChange={chave("casas")} options={Array.from({ length: Math.max(6, casas) + 1 }, (_, n) => ({ value: String(n), label: String(n) }))} span={12} /> : null}
      {unidades.length > 1 ? <Escolha label={t("studio.unidade", "Unidade")} value={a.unidade} onChange={chave("unidade")} options={unidades} readOnly={emUso} dica={emUso ? t("studio.unidadeEmUso", "O campo já está em uso, e os números guardados mudariam de sentido. Para trocar, retire este campo e crie outro.") : undefined} /> : null}
      {cabe.letras ? texto(t("studio.maximoDeLetras", "Máximo de letras"), "letras", { inputMode: "numeric", maxLength: 4 }) : null}
      {cabe.fotos ? <CampoSelect label={ehDocumento(campo) ? t("studio.quantosDocumentos", "Quantos documentos") : t("studio.quantasFotos", "Quantas fotos")} value={a.fotos || String(LIMITES.arquivosPorCampo)} onChange={(/** @type {string} */ v) => por({ fotos: v === String(LIMITES.arquivosPorCampo) ? "" : v })} options={Array.from({ length: LIMITES.arquivosPorCampo }, (_, n) => ({ value: String(n + 1), label: n ? t("studio.ateQuantas", "Até {{quantas}}", { quantas: n + 1 }) : ehDocumento(campo) ? t("studio.umDocumento", "Só um") : t("studio.umaFoto", "Só uma") }))} span={12} /> : null}
      {cabe.multiplo ? (emUso || usado
        ? <CampoTexto label={t("studio.variasEscolhas", "Aceita várias escolhas")} value={a.multiplo ? t("common.sim", "Sim") : t("common.nao", "Não")} onChange={() => {}} readOnly span={12} dica={emUso ? t("studio.variasEmUso", "O campo já está em uso. Para trocar, retire este campo e crie outro.") : t("studio.variasUsado", "Outra parte do módulo usa este campo com uma escolha só.")} />
        : <B1CampoChave label={t("studio.variasEscolhas", "Aceita várias escolhas")} span={12} checked={a.multiplo} onChange={chave("multiplo")} />) : null}
      {cabe.leitura ? <B1CampoChave label={t("studio.soLeitura", "Só leitura")} span={12} checked={a.leitura} onChange={chave("leitura")} /> : null}
      {cabe.condicao && !exigir.obrigatorio && (exigir.campos.length || exigir.propria) ? (
        <>
          <CampoSelect label={t("studio.obrigatorioQuando", "Obrigatório em alguns casos")} value={exigir.ligado ? "quando" : NENHUM} onChange={(/** @type {string} */ v) => exigir.aoLigar(v === "quando")} span={12}
            options={[{ value: NENHUM, label: t("common.nao", "Não") }, { value: "quando", label: exigir.propria ? condicaoEmPalavras(exigir.propria, definicao?.campos ?? []) : t("studio.soQuando", "Só quando…") }]} />
          {exigir.ligado && !exigir.propria ? <div role="group" aria-label={t("studio.obrigatorioQuando", "Obrigatório em alguns casos")} style={{ display: "contents" }}><CondicaoDoCampo escolha={exigir.escolha} campos={exigir.campos} aoMudar={exigir.aoMudar} /></div> : null}
        </>
      ) : null}
      {definicao ? (
        <>
          <Escolha
            label={t("studio.quemVe", "Quem vê")} value={a.grupo} onChange={chave("grupo")}
            options={[{ value: "", label: t("studio.todos", "Todos") }, ...grupos.map((g) => ({ value: String(g.id), label: String(g.nome) })), ...(grupos.length < MAXIMO_DE_GRUPOS ? [{ value: GRUPO_NOVO, label: t("studio.novoGrupoMenu", "Um grupo novo…") }] : [])]}
            dica={a.grupo ? t("studio.quemVeNota", "Só o administrador e quem tem o grupo, em Permissões. Contas e condições que usam este campo ficam restritas também.") : undefined}
          />
          {a.grupo === GRUPO_NOVO ? <CampoTexto label={t("studio.nomeDoGrupo", "Nome do grupo")} value={a.nomeDoGrupo} onChange={chave("nomeDoGrupo")} required keepCase maxLength={LIMITES.nome} span={12} testId="studio-ajuste-grupo" /> : null}
        </>
      ) : null}
      {definicao && !cadastro && (cabe.filtro || cabe.busca) ? (
        <>
          {cabe.filtro ? <B1CampoChave label={t("studio.filtroRapido", "Filtro rápido na lista")} span={12} checked={a.filtro} onChange={chave("filtro")} /> : null}
          {cabe.ordem && !a.multiplo ? <B1CampoChave label={t("studio.ordenarPorEle", "Ordenar a lista por este campo")} span={12} checked={a.ordem} onChange={chave("ordem")} /> : null}
          {cabe.busca && !a.grupo ? <B1CampoChave label={t("studio.entraNaBusca", "Entra na busca")} span={12} checked={a.busca ?? entraNaBusca(definicao, campo)} onChange={chave("busca")} /> : null}
          {cabe.busca && a.grupo ? <div style={{ gridColumn: "1 / -1" }}><Nota>{t("studio.restritoForaDaBusca", "Campo restrito não entra na busca, porque ela é de todos.")}</Nota></div> : null}
        </>
      ) : null}
    </>
  );
}
