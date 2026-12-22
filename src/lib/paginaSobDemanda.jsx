import React, { Suspense, lazy } from 'react';
import { avisarArquivoNaoVeio } from '@/lib/app/arquivoNaoVeio';
import { t } from '@/lib/i18n';

/** Já tentou recarregar a página por causa de um pedaço que não carregou (uma vez por sessão). */
const CHAVE_RECARGA = 'maike_recarga_por_tela';

/** Uma peça, e não um texto pronto: o idioma é lido ao desenhar. */
const CarregandoPagina = () => (
  <div className="flex h-full min-h-[40vh] w-full items-center justify-center text-sm text-slate-400" role="status">
    {t("common.carregando", "Carregando…")}
  </div>
);

/**
 * D-PROD-304 — tela carregada só quando aberta (`React.lazy`), já com o
 * `Suspense` em volta: quem usa continua tratando como um componente comum.
 *
 * No site, depois de publicar uma versão nova, o pedaço antigo de uma tela pode
 * não existir mais no servidor: recarrega a página UMA vez (pega a versão nova).
 * No app Android/iOS os pedaços estão dentro do pacote (abrem sem internet).
 *
 * @param {() => Promise<{ default: React.ComponentType<any> }>} carregar
 * @returns {React.ComponentType<any>}
 */
export const paginaSobDemanda = (carregar) =>
  componenteSobDemanda(carregar, {
    fallback: <CarregandoPagina />,
  });

/**
 * O mesmo, para uma janela ou painel que só abre com um toque (ex.: os detalhes
 * do Mapa Geral): sem nada na tela enquanto carrega (é um instante).
 *
 * @param {() => Promise<{ default: React.ComponentType<any> }>} carregar
 * @param {{ fallback?: React.ReactNode }} [opcoes]
 * @returns {React.ComponentType<any>}
 */
export const componenteSobDemanda = (carregar, { fallback = null } = {}) => {
  const criarTela = () => lazy(() =>
    carregar().catch((erro) => {
      let jaRecarregou = false;
      try {
        jaRecarregou = window.sessionStorage.getItem(CHAVE_RECARGA) === '1';
        if (!jaRecarregou) window.sessionStorage.setItem(CHAVE_RECARGA, '1');
      } catch {
        jaRecarregou = true;
      }
      if (!jaRecarregou && typeof window !== 'undefined' && navigator.onLine !== false) {
        window.location.reload();
        return new Promise(() => {});
      }
      // D-PROD-477: já recarregou uma vez nesta sessão: não recarrega de novo sozinho; confere a versão e avisa.
      avisarArquivoNaoVeio();
      // D-PROD-701: o `lazy` guarda a falha para sempre. Um novo deixa "Tentar de novo" (e a volta do sinal) funcionar.
      Tela = criarTela();
      throw erro;
    })
  );
  let Tela = criarTela();
  /** @param {any} props */
  const ComCarregando = (props) => (
    <Suspense fallback={fallback}>
      <Tela {...props} />
    </Suspense>
  );
  // Quem precisa da tela de verdade (teste, pré-carga) chama `carregar()`.
  ComCarregando.carregar = carregar;
  return ComCarregando;
};
