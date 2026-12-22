import React, { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { B1BotaoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { ValorCalculado } from "@/components/financeiroGestao/CamposLancamento";
import CamposAjuste from "@/components/valores/CamposAjuste";
import { temAjusteDigitado } from "@/lib/ajusteDigitado";
import { t, tn } from "@/lib/i18n";

/**
 * D-PROD-721 — o detalhe de valores de UM produto, o mesmo na entrada do Estoque e no lançamento financeiro: desconto
 * e acréscimo da linha (em valor ou percentual) e o que sai deles (líquido, custo final). Fica recolhido até a pessoa
 * abrir, e já nasce aberto quando a linha tem desconto, acréscimo ou erro neles.
 * @param {{ prefixo: string, desconto: { tipo: string, texto: string }, acrescimo: { tipo: string, texto: string },
 *   onMudar: (campo: 'desconto'|'acrescimo', ajuste: { tipo: string, texto: string }) => void, locale: string, limites: { inteiros: number, casas: number },
 *   casasMin?: number, simbolo: string, readOnly?: boolean, erros?: { desconto?: string, acrescimo?: string },
 *   calculados?: Array<{ rotulo: string, valor: string, testId: string }> }} props
 */
export default function DetalheDeValores({ prefixo, desconto, acrescimo, onMudar, locale, limites, casasMin = 0, simbolo, readOnly = false, erros = {}, calculados = [] }) {
  const [abriu, setAbriu] = useState(false);
  const temAjuste = temAjusteDigitado(desconto) || temAjusteDigitado(acrescimo);
  const obrigado = temAjuste || Boolean(erros.desconto || erros.acrescimo);
  const aberto = abriu || obrigado;
  if (readOnly && !temAjuste) return null;
  return (
    <>
      {obrigado ? null : (
        <B1BotaoDeApoio
          rotulo={aberto ? t("finance.recolherDescontoEAcrescimo", "Recolher desconto e acréscimo") : t("finance.descontoEAcrescimo2", "Desconto e acréscimo")}
          onClick={() => setAbriu(!aberto)}
          comMais={!aberto}
          testId={`${prefixo}-detalhe-abrir`}
          noComputador={
            <div className="col-span-12">
              <button type="button" className="tb-btn" aria-expanded={aberto} onClick={() => setAbriu(!aberto)} data-testid={`${prefixo}-detalhe-abrir`}>
                {tn("finance.descontoEAcrescimo", "{{valor}} Desconto e acréscimo", { valor: aberto ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden /> })}
              </button>
            </div>
          }
        />
      )}
      {aberto ? (
        <>
          <CamposAjuste rotulo={t("finance.desconto", "Desconto")} ajuste={desconto} onMudar={(a) => onMudar("desconto", a)} locale={locale} limites={limites} casasMin={casasMin} simbolo={simbolo} readOnly={readOnly} erro={erros.desconto} testId={`${prefixo}-desconto`} />
          <CamposAjuste rotulo={t("finance.acrescimo", "Acréscimo")} ajuste={acrescimo} onMudar={(a) => onMudar("acrescimo", a)} locale={locale} limites={limites} casasMin={casasMin} simbolo={simbolo} readOnly={readOnly} erro={erros.acrescimo} testId={`${prefixo}-acrescimo`} />
        </>
      ) : null}
      {aberto ? calculados.map((c) => <ValorCalculado key={c.testId} label={c.rotulo} valor={c.valor} span={4} testId={c.testId} />) : null}
    </>
  );
}
