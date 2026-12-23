import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import B1Linha from "@/components/cadastro/base1/B1Linha";
import { B1LinhaAcao } from "@/components/cadastro/base1/B1Linhas";
import { useCelular } from "@/components/common/MobileSheet";
import CamposDaRegra from "./CamposDaRegra";
import { Campos } from "./PecasDaAutomacao";
import { camposParaEscolher, comparacaoDa, escreverCondicoes, lerCondicoes, regraEmPalavras, regraNova } from "@/domain/makAutomacoes/editor";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Tirar = ICONE_DA_ACAO.fechar.web;
const Mais = ICONE_DA_ACAO.novo.web;

/** Trocar o campo ou a comparação recomeça o que está digitado no valor. @param {any} r */
const chaveDa = (r) => `${r.campo}.${comparacaoDa(r)}`;
const fraseDoModo = (/** @type {'e'|'ou'} */ modo) => (modo === "e" ? t("automation.valeComTodas", "Vale quando todas forem verdade") : t("automation.valeComUma", "Vale quando uma delas for verdade"));

/** Condições juntas: dentro de "todas", um grupo em que basta uma, ou o contrário. @param {{ grupo: { modo: 'e'|'ou', regras: any[] }, campos: readonly any[], onChange: (regra: any) => void, testId: string }} props `onChange` com nulo: não sobrou nenhuma */
function GrupoDeCondicoes({ grupo: { modo, regras }, campos, onChange, testId }) {
  const escolhas = camposParaEscolher(campos);
  const guardar = (/** @type {any[]} */ r, m = modo) => onChange(r.length ? { [m]: r } : null);
  return (
    <div className="mk-aut__grupo" role="group" aria-label={t("automation.condicoesJuntas", "Condições juntas")}>
      {regras.map((r, i) => (
        <div key={i} className="mk-aut__regra" data-testid={`${testId}-do-grupo`}>
          <Campos><CamposDaRegra key={chaveDa(r)} regra={r} campos={campos} onChange={(nova) => guardar(regras.map((x, n) => (n === i ? nova : x)))} /></Campos>
          <button type="button" className="tb-btn tb-btn-icon mk-aut__tirar" aria-label={t("automation.tirarDoGrupo", "Tirar do grupo a condição {{n}}", { n: i + 1 })} onClick={() => guardar(regras.filter((_, n) => n !== i))}><Tirar className="h-4 w-4" aria-hidden /></button>
        </div>
      ))}
      <div className="mk-aut__depois">
        <button type="button" className="mk-aut__mais" onClick={() => guardar([...regras, regraNova(escolhas[0])])} data-testid={`${testId}-mais-no-grupo`}><Mais className="h-4 w-4" aria-hidden /> {t("automation.condicao", "Condição")}</button>
        <button type="button" className="mk-aut__modo" onClick={() => guardar(regras, modo === "e" ? "ou" : "e")} title={t("automation.trocar", "Trocar")}>{fraseDoModo(modo)}</button>
      </div>
    </div>
  );
}

/**
 * As condições sobre os campos de uma lista de dados: a mesma peça na automação e no relatório. No celular, cada uma é uma linha
 * que abre a janela dela; no computador, os três campos lado a lado.
 * @param {{ condicao: any, campos: readonly any[], onChange: (condicao: any) => void, testId: string }} p
 * @returns {{ naGrade: React.ReactNode, depois: React.ReactNode, janela: React.ReactNode }} `naGrade`: as linhas do cartão no celular; `depois`: o que fica embaixo dele
 */
export function useCondicoes({ condicao, campos, onChange, testId }) {
  const celular = useCelular();
  const [aberta, setAberta] = useState(/** @type {number|null} */ (null));
  const { modo, linhas } = lerCondicoes(condicao, campos);
  const escolhas = camposParaEscolher(campos);
  const guardar = (/** @type {'e'|'ou'} */ m, /** @type {any[]} */ l) => onChange(escreverCondicoes({ modo: m, linhas: l }));
  const por = (/** @type {number} */ i, /** @type {any} */ regra) => guardar(modo, linhas.map((l, n) => (n === i ? { ...l, regra } : l)));
  const tirar = (/** @type {number} */ i) => guardar(modo, linhas.filter((_, n) => n !== i));
  /** Condições juntas entram ao contrário do que vale fora: "todas", e dentro "uma delas". */
  const incluirGrupo = () => { const outro = modo === "e" ? "ou" : "e"; guardar(modo, [...linhas, { regra: { [outro]: [regraNova(escolhas[0]), regraNova(escolhas[1] ?? escolhas[0])] }, propria: false }]); if (celular) setAberta(linhas.length); };
  const incluir = () => { guardar(modo, [...linhas, { regra: regraNova(escolhas[0]), propria: false }]); if (celular) setAberta(linhas.length); };
  const nomeDaRegra = (/** @type {any} */ l) => regraEmPalavras(l.regra, campos);
  const daJanela = aberta === null ? null : linhas[aberta];
  if (!escolhas.length) return { naGrade: null, depois: null, janela: null };

  const botaoTirar = (/** @type {number} */ i) => <button type="button" className="tb-btn tb-btn-icon mk-aut__tirar" aria-label={t("automation.tirarCondicao", "Tirar a condição {{n}}", { n: i + 1 })} onClick={() => tirar(i)}><Tirar className="h-4 w-4" aria-hidden /></button>;
  const trocarModo = linhas.length > 1 ? (
    <button type="button" className="mk-aut__modo" onClick={() => guardar(modo === "e" ? "ou" : "e", linhas)} title={t("automation.trocar", "Trocar")}>
      {fraseDoModo(modo)}
    </button>
  ) : null;
  const naGrade = celular ? (
    <>
      {linhas.map((l, i) => <B1Linha key={i} rotulo={nomeDaRegra(l)} valor=" " seta="abrir" aoTocar={() => setAberta(i)} testId={testId} />)}
      <B1LinhaAcao rotulo={t("automation.condicao", "Condição")} aoTocar={incluir} testId={`${testId}-mais`} />
      {linhas.length ? <B1LinhaAcao rotulo={t("automation.condicoesJuntas", "Condições juntas")} aoTocar={incluirGrupo} testId={`${testId}-mais-grupo`} /> : null}
    </>
  ) : null;
  const depois = celular ? trocarModo : (
    <>
      {linhas.map((l, i) => (l.propria
        ? <div key={i} className="mk-aut__regra is-propria" data-testid={testId}><p>{nomeDaRegra(l)}</p>{botaoTirar(i)}</div>
        : l.grupo ? <div key={i} className="mk-aut__regra is-grupo" data-testid={testId}><GrupoDeCondicoes grupo={l.grupo} campos={campos} onChange={(r) => (r ? por(i, r) : tirar(i))} testId={testId} />{botaoTirar(i)}</div>
        : <div key={i} className="mk-aut__regra" data-testid={testId}><Campos><CamposDaRegra key={chaveDa(l.regra)} regra={l.regra} campos={campos} onChange={(r) => por(i, r)} /></Campos>{botaoTirar(i)}</div>))}
      <div className="mk-aut__depois">
        <button type="button" className="mk-aut__mais" onClick={incluir} data-testid={`${testId}-mais`}><Mais className="h-4 w-4" aria-hidden /> {t("automation.condicao", "Condição")}</button>
        {linhas.length ? <button type="button" className="mk-aut__mais" onClick={incluirGrupo} data-testid={`${testId}-mais-grupo`}><Mais className="h-4 w-4" aria-hidden /> {t("automation.condicoesJuntas", "Condições juntas")}</button> : null}
        {trocarModo}
      </div>
    </>
  );
  const janela = daJanela && aberta !== null ? (
    <B1Janela
      aberto onFechar={() => setAberta(null)} titulo={t("automation.condicao", "Condição")} testId={`${testId}-janela`}
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={() => { tirar(aberta); setAberta(null); }}>{t("automation.tirar", "Tirar")}</button>
          <button type="button" className="tb-btn tb-btn-green" onClick={() => setAberta(null)}>{t("automation.pronto", "Pronto")}</button>
        </>
      )}
    >
      {daJanela.propria
        ? <p className="mk-studio__nota">{t("automation.montadaNaConversa", "Montada na conversa: {{condicao}}. Aqui dá para tirar e fazer outra.", { condicao: nomeDaRegra(daJanela) })}</p>
        : daJanela.grupo ? <GrupoDeCondicoes grupo={daJanela.grupo} campos={campos} onChange={(r) => { if (r) por(aberta, r); else { tirar(aberta); setAberta(null); } }} testId={testId} />
        : <div className="b1 mg-b1-form-grid"><CamposDaRegra key={chaveDa(daJanela.regra)} regra={daJanela.regra} campos={campos} onChange={(r) => por(aberta, r)} /></div>}
    </B1Janela>
  ) : null;
  return { naGrade, depois, janela };
}
