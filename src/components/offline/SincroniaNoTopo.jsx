import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { EVENTO_PROGRESSO_DA_SINCRONIA, lerProgressoDaSincronia } from '@/services/sincronizacaoCompletaService';
import '@/styles/mk-sincronia.css';
import { t } from '@/lib/i18n';

/**
 * D-PROD-526 — a sincronização aparece NO TOPO, em qualquer tela (troca o cartão do meio da tela da D-PROD-329):
 *  - o subtítulo do topo vira "Sincronizando · 62%", com o carregando ao lado (no iPhone, o subtítulo da barra do sistema);
 *  - uma linha fina verde corre embaixo do topo com a porcentagem;
 *  - o botão da sincronização gira (`BotaoSincronizacao`).
 * Vale para a sincronização que a pessoa pediu e para a automática: as duas mostram que está sincronizando.
 */

/** @typedef {ReturnType<typeof lerProgressoDaSincronia>} ProgressoDaSincronia */

/** Está enviando ou baixando agora (o fim, "pronto"/"incompleto", já não conta). */
export const sincronizandoAgora = (/** @type {ProgressoDaSincronia} */ p) => Boolean(p?.ativo && (p.fase === 'enviando' || p.fase === 'baixando'));

/** O andamento da sincronização, sempre atual. */
export function useProgressoDaSincronia() {
  const [p, setP] = useState(lerProgressoDaSincronia);
  useEffect(() => {
    const ouvir = (/** @type {Event} */ e) => setP({ .../** @type {CustomEvent} */ (e).detail });
    window.addEventListener(EVENTO_PROGRESSO_DA_SINCRONIA, ouvir);
    setP(lerProgressoDaSincronia());
    return () => window.removeEventListener(EVENTO_PROGRESSO_DA_SINCRONIA, ouvir);
  }, []);
  return p;
}

/**
 * O subtítulo do topo do celular: o de sempre, ou "Sincronizando · 62%" enquanto sincroniza.
 * @param {{ children?: React.ReactNode }} props o subtítulo de sempre
 */
export function SubtituloDoTopo({ children = null }) {
  const p = useProgressoDaSincronia();
  if (!sincronizandoAgora(p)) return <>{children}</>;
  return (
    <span className="mk-topo-sinc__texto" data-testid="topo-sincronizando">
      <Loader2 size={12} className="animate-spin" aria-hidden />
      <span>{t("sync.sincronizando2", "Sincronizando · {{percentual}}%", { percentual: p.percentual })}</span>
    </span>
  );
}

/** A linha fina embaixo do topo, enquanto sincroniza. */
export function LinhaDaSincronia() {
  const p = useProgressoDaSincronia();
  if (!sincronizandoAgora(p)) return null;
  return (
    <span
      className="mk-topo-sinc__linha"
      role="progressbar"
      aria-label={t("common.sincronizando", "Sincronizando")}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={p.percentual}
      data-testid="topo-linha-sincronia"
    >
      <span style={{ width: `${p.percentual}%` }} />
    </span>
  );
}
