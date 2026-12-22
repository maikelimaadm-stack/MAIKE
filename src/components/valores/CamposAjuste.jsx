import React from "react";
import CampoEscolhaCurta from "@/components/estoque/CampoEscolhaCurta";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { AJUSTE_EM_PERCENTUAL, AJUSTE_EM_VALOR, LIMITES_DO_PERCENTUAL } from "@/lib/ajusteDigitado";
import { t } from "@/lib/i18n";

/**
 * D-PROD-721 — um desconto ou um acréscimo: a escolha "em valor ou em percentual" (menu suspenso padrão; nativo no
 * iPhone) e o número. Trocar entre valor e percentual limpa o número, para 100 reais nunca virarem 100%.
 * @param {{ rotulo: string, ajuste: { tipo: string, texto: string }, onMudar: (a: { tipo: string, texto: string }) => void, locale: string,
 *   limites: { inteiros: number, casas: number }, casasMin?: number, simbolo: string, readOnly?: boolean, erro?: string|undefined, testId: string, span?: number }} props
 */
export default function CamposAjuste({ rotulo, ajuste, onMudar, locale, limites, casasMin = 0, simbolo, readOnly = false, erro = undefined, testId, span = 3 }) {
  const percentual = ajuste?.tipo === AJUSTE_EM_PERCENTUAL;
  return (
    <>
      <CampoEscolhaCurta
        label={t("finance.em2", "{{rotulo}} em", { rotulo })}
        value={percentual ? AJUSTE_EM_PERCENTUAL : AJUSTE_EM_VALOR}
        onChange={(tipo) => (tipo === ajuste?.tipo ? undefined : onMudar({ tipo, texto: "" }))}
        options={[
          { value: AJUSTE_EM_VALOR, label: t("finance.valor", "Valor") },
          { value: AJUSTE_EM_PERCENTUAL, label: t("finance.percentual", "Percentual") },
        ]}
        readOnly={readOnly}
        span={span}
      />
      <CampoNumero
        label={rotulo}
        sufixo={percentual ? "%" : simbolo}
        value={ajuste?.texto ?? ""}
        onChange={(texto) => onMudar({ tipo: percentual ? AJUSTE_EM_PERCENTUAL : AJUSTE_EM_VALOR, texto })}
        locale={locale}
        limites={percentual ? LIMITES_DO_PERCENTUAL : limites}
        casasMin={percentual ? 0 : casasMin}
        readOnly={readOnly}
        error={erro}
        span={span}
        testId={testId}
      />
    </>
  );
}
