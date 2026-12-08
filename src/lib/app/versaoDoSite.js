/**
 * D-PROD-477 — o SITE percebe que saiu uma versão nova e avisa a pessoa.
 *
 * A janela do site (no navegador ou instalada no computador) fica com o código que carregou ao abrir até ser
 * fechada e aberta de novo. Aqui ela confere a versão publicada (`/app-versao.json`, sem cache):
 *  - ao abrir, guarda a versão que carregou;
 *  - ao voltar para a janela (foco, aba visível), quando a internet volta e de tempos em tempos, lê de novo;
 *  - versão diferente: avisa (`EVENTO_VERSAO_NOVA_NO_SITE`); quem mostra é o `AvisoDeVersao`, com "Atualizar agora".
 *
 * Nunca recarrega sozinho: só o "Atualizar agora" recarrega (`atualizarSiteAgora.js`). Sem internet ou sem
 * resposta do servidor não avisa nem acusa erro.
 *
 * No app Android/iOS isto fica desligado (ele tem a atualização dele, `atualizacaoAutomatica.js`): só o
 * `main.jsx` liga, e só no site.
 */
import { lerVersaoPublicada } from '@/lib/app/versaoPublicada';
import { ligarCamposMexidos } from '@/lib/app/camposMexidos';
import { EVENTO_ARQUIVO_NAO_VEIO } from '@/lib/app/arquivoNaoVeio';

/** Detalhe `{ versao }`: a versão publicada é outra, diferente da que esta janela carregou. */
export const EVENTO_VERSAO_NOVA_NO_SITE = 'maike:versao-nova-no-site';

/** Ao voltar para a janela: no máximo uma leitura por minuto. */
const ENTRE_CONFERENCIAS_MS = 60_000;
/** Com a janela aberta e à vista: uma leitura a cada 5 minutos. */
const DE_TEMPOS_EM_TEMPOS_MS = 5 * 60_000;

let iniciado = false;
/** A versão que esta janela carregou ao abrir. @type {string|null} */
let aoAbrir = null;
/** A versão nova já percebida. @type {string|null} */
let nova = null;
/** @type {Promise<ResultadoDaConferencia>|null} */
let emCurso = null;
let ultimaLeitura = 0;

/** @typedef {'desligada'|'sem-internet'|'recente'|'sem-resposta'|'igual'|'nova'} ResultadoDaConferencia */

const semInternet = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** @param {string} versao */
const avisar = (versao) => {
  try {
    window.dispatchEvent(new CustomEvent(EVENTO_VERSAO_NOVA_NO_SITE, { detail: { versao } }));
  } catch {
    // sem window: nada a avisar
  }
};

/** A versão nova que esta janela já percebeu (para o aviso montar depois), ou `null`. */
export const versaoNovaDoSite = () => nova;

/**
 * Confere a versão publicada. Nunca lança.
 * @param {{ agora?: boolean }} [opcoes] `agora`: lê mesmo que a última leitura seja recente (um arquivo da tela
 *   não veio do servidor: quase sempre é versão nova)
 * @returns {Promise<ResultadoDaConferencia>}
 */
export const conferirVersaoDoSite = ({ agora = false } = {}) => {
  if (!iniciado) return Promise.resolve('desligada');
  // Já percebida: não lê de novo; só lembra a pessoa (o aviso decide se mostra outra vez).
  if (nova) {
    avisar(nova);
    return Promise.resolve('nova');
  }
  if (semInternet()) return Promise.resolve('sem-internet');
  if (emCurso) return emCurso;
  if (!agora && ultimaLeitura && Date.now() - ultimaLeitura < ENTRE_CONFERENCIAS_MS) return Promise.resolve('recente');
  ultimaLeitura = Date.now();
  emCurso = lerVersaoPublicada()
    .then((lida) => {
      const publicada = lida === null || lida === undefined ? '' : String(lida);
      if (!publicada) return /** @type {const} */ ('sem-resposta');
      // A primeira leitura que responde é a versão desta janela.
      if (!aoAbrir) {
        aoAbrir = publicada;
        return /** @type {const} */ ('igual');
      }
      if (publicada === aoAbrir) return /** @type {const} */ ('igual');
      nova = publicada;
      avisar(publicada);
      return /** @type {const} */ ('nova');
    })
    .catch(() => /** @type {const} */ ('sem-resposta'))
    .finally(() => {
      emCurso = null;
    });
  return emCurso;
};

/**
 * Liga a conferência (uma vez). Só o site liga: ver `main.jsx`.
 * @returns {() => void} desliga (teste)
 */
export const iniciarConferenciaDeVersaoDoSite = () => {
  if (iniciado || typeof window === 'undefined') return () => {};
  iniciado = true;
  ligarCamposMexidos();
  // A versão que esta janela carregou.
  void conferirVersaoDoSite({ agora: true });
  const conferir = () => void conferirVersaoDoSite();
  const aoVoltarAVista = () => {
    if (document.visibilityState === 'visible') conferir();
  };
  // Um arquivo da tela não veio do servidor: quase sempre é versão nova. Confere já, sem esperar o minuto.
  const arquivoNaoVeio = () => void conferirVersaoDoSite({ agora: true });
  window.addEventListener('focus', conferir);
  window.addEventListener('online', conferir);
  window.addEventListener(EVENTO_ARQUIVO_NAO_VEIO, arquivoNaoVeio);
  document.addEventListener('visibilitychange', aoVoltarAVista);
  const deTemposEmTempos = setInterval(aoVoltarAVista, DE_TEMPOS_EM_TEMPOS_MS);
  return () => {
    iniciado = false;
    window.removeEventListener('focus', conferir);
    window.removeEventListener('online', conferir);
    window.removeEventListener(EVENTO_ARQUIVO_NAO_VEIO, arquivoNaoVeio);
    document.removeEventListener('visibilitychange', aoVoltarAVista);
    clearInterval(deTemposEmTempos);
  };
};
