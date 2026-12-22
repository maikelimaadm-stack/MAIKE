import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, Loader2, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { baixarDadosParaOffline, estaSemInternet, garantirEmpresaSelecionada } from '@/services/dadosOfflineService';
import { t } from '@/lib/i18n';

/** Baixando há este tempo, "Abrir assim mesmo" já aparece (rede lenta não prende a pessoa). */
export const ABRIR_ASSIM_MESMO_APOS_MS = 12_000;
/** Passado este tempo baixando, a tela passa para "parcial": tentar de novo ou abrir assim mesmo. */
export const LIMITE_DO_PREPARO_MS = 60_000;

const ETAPAS = [
  { id: 'mapa', get titulo() { return t("sync.mapaAreasELotes", "Mapa, áreas e lotes"); } },
  { id: 'cadastros', get titulo() { return t("sync.cadastros", "Cadastros"); } },
  { id: 'telas', get titulo() { return t("sync.telasDoSistema", "Telas do sistema"); } },
];

/**
 * D-PROD-294 — primeira entrada no app: baixa tudo ANTES de abrir o sistema.
 *
 * Tela cheia, com o andamento por etapa. Termina sozinha e abre o app. Sem
 * internet ou com falha, explica e deixa tentar de novo ou abrir assim mesmo.
 * D-PROD-567: baixando há 12 s, "Abrir assim mesmo" já aparece; aos 60 s a tela passa para "parcial" (o que ainda
 * está chegando continua por trás e, se terminar, abre o app sozinho).
 * Depois desta vez, o app abre direto e só sincroniza por baixo.
 *
 * @param {{ aoConcluir: () => void }} props
 */
export default function PreparoDoApp({ aoConcluir }) {
  const { clienteId } = useAuth();
  const [etapaAtual, setEtapaAtual] = useState(/** @type {string|null} */ (null));
  const [feitas, setFeitas] = useState({ feitas: 0, total: 0 });
  const [situacao, setSituacao] = useState(/** @type {'baixando'|'sem-internet'|'parcial'} */ ('baixando'));
  const [falhas, setFalhas] = useState(0);
  const [demorou, setDemorou] = useState(false);
  const [esgotou, setEsgotou] = useState(false);
  const rodando = useRef(false);

  const preparar = useCallback(async () => {
    if (rodando.current) {
      // O preparo anterior ainda está chegando (passou do limite): volta a mostrar o andamento dele.
      setEsgotou(false);
      setSituacao('baixando');
      return;
    }
    if (estaSemInternet()) {
      setSituacao('sem-internet');
      return;
    }
    rodando.current = true;
    setEsgotou(false);
    setSituacao('baixando');
    setEtapaAtual('mapa');
    try {
      const empresaId = await garantirEmpresaSelecionada(clienteId);
      const r = await baixarDadosParaOffline({
        empresaId,
        aoAvancar: (p) => {
          setEtapaAtual(p.etapa);
          setFeitas({ feitas: p.feitas, total: p.total });
        },
      });
      if (!r.em) {
        setSituacao('sem-internet');
        return;
      }
      if (r.ok) {
        aoConcluir();
        return;
      }
      setFalhas(r.falhas);
      setEsgotou(false);
      setSituacao('parcial');
    } finally {
      rodando.current = false;
    }
  }, [clienteId, aoConcluir]);

  useEffect(() => {
    preparar();
  }, [preparar]);

  useEffect(() => {
    if (situacao !== 'baixando') return undefined;
    setDemorou(false);
    const mostrarAbrir = setTimeout(() => setDemorou(true), ABRIR_ASSIM_MESMO_APOS_MS);
    const limite = setTimeout(() => {
      setEsgotou(true);
      setSituacao('parcial');
    }, LIMITE_DO_PREPARO_MS);
    return () => {
      clearTimeout(mostrarAbrir);
      clearTimeout(limite);
    };
  }, [situacao]);

  const indiceAtual = ETAPAS.findIndex((e) => e.id === etapaAtual);
  const percentualEtapa = feitas.total > 0 ? feitas.feitas / feitas.total : 0;
  const percentual = Math.round(((Math.max(indiceAtual, 0) + percentualEtapa) / ETAPAS.length) * 100);

  return (
    <div className="fixed inset-0 z-[2000] flex flex-col items-center justify-center bg-[var(--ds-bg)] px-6" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <img src="/brand/mak-gestao-logo.png" alt="MAK Gestão" className="mb-6 h-24 w-auto" />
      <h1 className="text-center text-lg font-semibold text-[var(--ds-texto)]">{t("sync.preparandoOAppParaUsarNoCampo", "Preparando o app para usar no campo")}</h1>
      <p className="mt-1 max-w-xs text-center text-sm text-[var(--ds-texto-2)]">
        {t("sync.soDestaVezBaixandoOsDadosPara", "Só desta vez: baixando os dados para o app funcionar também sem internet.")}
      </p>

      <ul className="mt-6 w-full max-w-xs space-y-2.5">
        {ETAPAS.map((etapa, i) => {
          const feita = situacao !== 'sem-internet' && (i < indiceAtual || (situacao === 'parcial' && !esgotou && i <= indiceAtual));
          const agora = situacao === 'baixando' && i === indiceAtual;
          return (
            <li key={etapa.id} className="flex items-center gap-2.5 text-sm">
              {feita ? (
                <CheckCircle2 className="h-5 w-5 text-[var(--ds-acento-texto)]" aria-hidden="true" />
              ) : agora ? (
                <Loader2 className="h-5 w-5 animate-spin text-[var(--ds-acento-texto)]" aria-hidden="true" />
              ) : (
                <Circle className="h-5 w-5 text-[var(--ds-texto-3)]" aria-hidden="true" />
              )}
              <span className={agora ? 'font-semibold text-[var(--ds-texto)]' : 'text-[var(--ds-texto-2)]'}>
                {etapa.titulo}
                {agora && feitas.total > 0 ? ` (${feitas.feitas}/${feitas.total})` : ''}
              </span>
            </li>
          );
        })}
      </ul>

      {situacao === 'baixando' && (
        <div
          className="mt-6 h-2 w-full max-w-xs overflow-hidden rounded-full bg-[var(--ds-trilho)]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percentual}
          aria-label={t("sync.andamentoDoPreparo", "Andamento do preparo")}
        >
          <div className="h-full bg-[var(--ds-acento)] transition-all" style={{ width: `${percentual}%` }} />
        </div>
      )}

      {situacao === 'sem-internet' && (
        <p className="mt-6 flex max-w-xs items-center gap-2 text-sm text-[var(--ds-aviso-texto)]" role="status">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t("sync.semInternetConecteParaPrepararOApp", "Sem internet. Conecte para preparar o app.")}
        </p>
      )}
      {situacao === 'parcial' && (
        <p className="mt-6 max-w-xs text-center text-sm text-[var(--ds-aviso-texto)]" role="status">
          {esgotou
            ? t("sync.oPreparoEstaDemorandoMaisQueO", "O preparo está demorando mais que o normal. Tente de novo ou abra assim mesmo.")
            : t("sync.partesNaoVieramTenteDeNovoOu", { one: "1 parte não veio. Tente de novo ou abra assim mesmo.", other: "{{count}} partes não vieram. Tente de novo ou abra assim mesmo." }, { count: falhas })}
        </p>
      )}

      {situacao === 'baixando' && demorou && (
        <div className="mt-4 flex w-full max-w-xs flex-col gap-2">
          <Button type="button" variant="outline" onClick={aoConcluir}>
            {t("sync.abrirAssimMesmo", "Abrir assim mesmo")}
          </Button>
        </div>
      )}

      {situacao !== 'baixando' && (
        <div className="mt-4 flex w-full max-w-xs flex-col gap-2">
          <Button type="button" className="bg-[var(--ds-primario)] text-[var(--ds-primario-sobre)] hover:bg-[var(--ds-primario-hover)]" onClick={() => preparar()}>
            {t("sync.tentarDeNovo", "Tentar de novo")}
          </Button>
          <Button type="button" variant="outline" onClick={aoConcluir}>
            {t("sync.abrirAssimMesmo", "Abrir assim mesmo")}
          </Button>
        </div>
      )}
    </div>
  );
}
