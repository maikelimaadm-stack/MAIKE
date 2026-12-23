import React, { useMemo, useState } from "react";
import { B1CalendarioDoSistema } from "@/components/cadastro/base1/B1CalendarioDoSistema";
import { useCelular } from "@/components/common/MobileSheet";
import SeloDoRegistro from "./SeloDoRegistro";
import { Botao, Linhas, Nota } from "./PecasDoStudio";
import { quantosRegistros, registrosPorDia } from "@/domain/makStudio/visoes";
import { linhaDoCelular } from "@/domain/makStudio/usoNaTela";
import { diasAntesDoMes, mesEAno, semanaNaTela } from "@/lib/regional/calendario";
import { somarDias } from "@/lib/diaCivil";
import { diaNaTela } from "@/lib/regional/formato";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Antes = ICONE_DO_CONTROLE.anterior.web;
const Depois = ICONE_DO_CONTROLE.seguinte.web;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
/** Quantos registros cabem no quadrinho do dia. */
const NO_DIA = 3;

/**
 * O que foi lançado, no dia de um campo de data. No computador, o mês com os registros dentro; no celular, o calendário do
 * sistema, com os dias que têm registro sublinhados, e a lista do dia embaixo.
 * @param {{ definicao: Record<string, any>, lista: any, campoId: string, linhas: any[], hoje: string, fuso?: string|null, aoAbrir: (r: any) => void, aoIncluir?: ((dia: string) => void)|null }} props `aoIncluir`: abre um registro novo já com este dia
 */
export default function CalendarioDoModulo({ definicao, lista, campoId, linhas, hoje, fuso = null, aoAbrir, aoIncluir = null }) {
  const celular = useCelular();
  const [dia, setDia] = useState(hoje);
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const por = useMemo(() => registrosPorDia(definicao, campoId, linhas, fuso), [definicao, campoId, linhas, fuso]);
  const marcas = useMemo(() => new Map([...por].filter(([d]) => d).map(([d, l]) => [d, quantosRegistros(l.length)])), [por]);
  const doDia = por.get(dia) ?? [];
  const semData = por.get("")?.length ?? 0;
  const noDia = lista.colunas.filter((/** @type {any} */ c) => c.id !== campoId);
  const tituloDe = (/** @type {any} */ r) => linhaDoCelular(definicao, [], r).titulo;
  const listaDoDia = (
    <section className="mk-studio__cartao" style={{ marginTop: 12 }} data-testid="calendario-do-dia">
      {/* No celular os botões ficam à esquerda, embaixo do dia: à direita, a pilha de botões da tela os cobriria. */}
      <div className="mk-studio__cab" style={celular ? { justifyContent: "flex-start" } : undefined}><h3 style={celular ? { flex: "1 0 100%" } : undefined}>{dia ? diaNaTela(dia) : t("studio.semData", "Sem data")}</h3><div className="mk-studio__cab-acoes">{dia && semData ? <Botao rotulo={t("studio.semDataQuantos", "Sem data ({{quantidade}})", { quantidade: semData })} onClick={() => setDia("")} testId="calendario-sem-data" /> : null}{dia && aoIncluir ? <Botao comMais rotulo={t("studio.novoNesteDia", "Novo neste dia")} onClick={() => aoIncluir(dia)} testId="calendario-novo" /> : null}</div></div>
      {doDia.length ? (
        <Linhas>
          {doDia.map((r) => {
            const { titulo, detalhe } = linhaDoCelular(definicao, noDia, r);
            return (
              <li key={r.id} className="mk-studio__linha" data-testid="calendario-registro">
                <button type="button" className="mk-studio__texto" style={{ textAlign: "left" }} onClick={() => aoAbrir(r)}><b>{titulo}</b>{detalhe ? <span>{detalhe}</span> : null}</button>
                <SeloDoRegistro registro={r} />
              </li>
            );
          })}
        </Linhas>
      ) : <Nota>{dia ? t("studio.nadaNesteDia", "Nada neste dia.") : t("studio.todosComData", "Todos os registros têm data.")}</Nota>}
    </section>
  );
  if (celular) {
    return (
      <div style={{ paddingBottom: 72 }} data-testid="uso-calendario">
        <div className="cadastro-b1 b1-calendario" style={{ margin: "0 auto" }}><B1CalendarioDoSistema valor={dia} escolher={setDia} inicial={new Date(`${hoje}T00:00:00`)} marcas={marcas} /></div>
        {listaDoDia}
      </div>
    );
  }
  const [ano, m] = mes.split("-").map(Number);
  const primeiro = `${mes}-01`;
  const comeco = somarDias(primeiro, -diasAntesDoMes(new Date(ano, m - 1, 1)));
  const andar = (/** @type {number} */ n) => { const d = new Date(Date.UTC(ano, m - 1 + n, 1)).toISOString().slice(0, 7); setMes(d); };
  // Seis semanas só quando o mês precisa delas.
  const dias = Array.from({ length: 42 }, (_, i) => somarDias(comeco, i)).filter((d, i, todos) => i < 28 || todos[i - (i % 7)].startsWith(mes));
  return (
    <div data-testid="uso-calendario">
      <section className="mk-studio__cartao">
        <div className="mk-studio__cab">
          <h3 aria-live="polite">{mesEAno(MESES, m - 1, ano)}</h3>
          <div className="mk-studio__cab-acoes">
            <button type="button" className="tb-btn tb-btn-icon" aria-label={t("common.anterior", "Anterior")} onClick={() => andar(-1)}><Antes className="h-4 w-4" aria-hidden /></button>
            <Botao rotulo={t("common.hoje", "Hoje")} onClick={() => { setMes(hoje.slice(0, 7)); setDia(hoje); }} />
            <button type="button" className="tb-btn tb-btn-icon" aria-label={t("common.proximo", "Próximo")} onClick={() => andar(1)}><Depois className="h-4 w-4" aria-hidden /></button>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 1, background: "var(--ds-linha)" }}>
          {semanaNaTela(SEMANA, "short").map((s) => <span key={s} className="mk-studio__nota" style={{ margin: 0, padding: "4px 6px", background: "var(--ds-superficie)" }}>{s}</span>)}
          {dias.map((d) => {
            const dele = por.get(d) ?? [];
            const fora = !d.startsWith(mes);
            return (
              <div key={d} data-testid={`calendario-${d}`} style={{ minWidth: 0, minHeight: 96, padding: 4, background: d === dia ? "var(--ds-superficie-2)" : "var(--ds-superficie)" }}>
                <button type="button" className="mk-studio__nota" aria-label={dele.length ? `${diaNaTela(d)}, ${marcas.get(d)}` : diaNaTela(d)} aria-pressed={d === dia} onClick={() => setDia(d)} style={{ padding: "0 4px", fontWeight: d === hoje ? 700 : 400, color: d === hoje ? "var(--ds-acento-texto)" : undefined, opacity: fora ? 0.5 : 1 }}>{Number(d.slice(8))}</button>
                {dele.slice(0, dele.length > NO_DIA ? NO_DIA - 1 : NO_DIA).map((r) => (
                  <button key={r.id} type="button" className="block w-full truncate" title={tituloDe(r)} onClick={() => aoAbrir(r)} style={{ marginTop: 2, padding: "2px 6px", borderRadius: 6, background: "var(--ds-info-fundo)", color: "var(--ds-info)", fontSize: 12, textAlign: "left" }}>{tituloDe(r)}</button>
                ))}
                {dele.length > NO_DIA ? <button type="button" className="mk-studio__nota" style={{ padding: "0 6px" }} onClick={() => setDia(d)}>{t("studio.maisNoDia", "mais {{quantidade}}", { quantidade: dele.length - NO_DIA + 1 })}</button> : null}
              </div>
            );
          })}
        </div>
      </section>
      {listaDoDia}
    </div>
  );
}
