/**
 * Configuração de runtime — fonte única (P1.1, D-PROD-18; P7 remove legado Base44).
 *
 * Centraliza leitura de variáveis `VITE_*` do build e resolução da URL do backend
 * nativo MAIKE. Antes também carregava parâmetros do SDK Base44 (`app_id`,
 * `server_url`, `access_token`); após P5.5/P7 nenhum consumidor de dados usa
 * isso — removido junto com `VITE_BASE44_*`.
 *
 * Segurança (QLT-P11-05): a API devolve **valores**, nunca despeja o objeto
 * completo. Não existe `toJSON`, não existe log, e `describeRuntimeConfig()`
 * devolve apenas presença/ausência — nunca o conteúdo de chave ou URL.
 */

const hasWindow = () => typeof window !== 'undefined';

/**
 * Variáveis de build do Vite — **referência estática obrigatória** (P1.2-R1).
 *
 * Leitura dinâmica (`import.meta.env[nome]`) materializa o objeto **inteiro** no
 * bundle e publica toda `VITE_*` configurada no build, mesmo sem uso. Cada
 * variável conhecida ganha função com propriedade escrita literalmente.
 *
 * Proibido (ENV1): `import.meta.env[nome]`, `Reflect.get`, `Object.entries`, etc.
 *
 * **A chave `VITE_*` é pública por definição** — proteção do Maps é referrer/API
 * no Google Cloud, não sigilo do valor.
 */
const normalizarEnv = (valor) =>
  typeof valor === 'string' && valor.trim() ? valor.trim() : null;

const lerGoogleMapsApiKey = () => {
  try {
    return normalizarEnv(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
  } catch {
    return null;
  }
};

/**
 * URL do backend **nativo** MAIKE (P4.0, D-PROD-24).
 *
 * Como toda `VITE_*`, é **pública por definição**. Proteção: CORS + JWT no servidor.
 */
const lerMaikeApiUrl = () => {
  try {
    return normalizarEnv(import.meta.env.VITE_MAIKE_API_URL);
  } catch {
    return null;
  }
};

/**
 * Style URL licenciado para basemap satélite MapLibre (M1 / D-PROD-58).
 * Ausente = satélite não configurado (UI honesta; ruas via OpenFreeMap).
 */
const lerMapSatelliteStyleUrl = () => {
  try {
    return normalizarEnv(import.meta.env.VITE_MAP_SATELLITE_STYLE_URL);
  } catch {
    return null;
  }
};

/**
 * Remove barras finais sem tocar no resto da URL.
 */
const semBarraFinal = (url) => (typeof url === 'string' ? url.replace(/\/+$/, '') : url);

const HOST_PURO = /^[a-zA-Z0-9][a-zA-Z0-9.-]*(:\d{1,5})?$/;

const comEsquemaExplicito = (url) => {
  if (typeof url !== 'string' || url === '') return null;
  if (/^https?:\/\//.test(url)) return url;
  return HOST_PURO.test(url) ? `https://${url}` : null;
};

const ehSplitDevLocal = (origem, daEnv) =>
  typeof origem === 'string' &&
  typeof daEnv === 'string' &&
  /localhost/i.test(origem) &&
  /localhost/i.test(daEnv) &&
  origem !== daEnv;

/** A página roda dentro do app nativo (Capacitor injeta `window.Capacitor`)? */
const rodandoNoAppNativo = () => {
  if (!hasWindow()) return false;
  try {
    return /** @type {any} */ (window).Capacitor?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
};

const lerOrigemDoNavegador = () => {
  if (!hasWindow()) return null;
  try {
    return comEsquemaExplicito(semBarraFinal(window.location.origin));
  } catch {
    return null;
  }
};

/**
 * Chave do Google Maps — lida a cada chamada (testes trocam env após import).
 *
 * @returns {string|null}
 */
/**
 * Interruptor do assistente (D-PROD-230): ligado só com `VITE_ASSISTENTE_LIGADO=true` no
 * build. Sem a variável, fica desligado (pedido do proprietário em 2026-11-17).
 */
const lerAssistenteLigado = () => {
  try {
    return normalizarEnv(import.meta.env.VITE_ASSISTENTE_LIGADO);
  } catch {
    return null;
  }
};

/**
 * Sandbox de preview (Base44): `VITE_PREVIEW_AUTOLOGIN=1` abre o aplicativo sem
 * a tela de login, com a conta de bootstrap autenticada no servidor. A variável
 * só existe no compose do sandbox; sem ela (ou com qualquer outro valor) o
 * login normal continua sendo o único caminho.
 */
const lerPreviewAutologin = () => {
  try {
    return normalizarEnv(import.meta.env.VITE_PREVIEW_AUTOLOGIN);
  } catch {
    return null;
  }
};

/** @returns {boolean} */
export const previewAutologinLigado = () => lerPreviewAutologin() === '1';

/**
 * Chave da MapTiler (satélite do app Android/iOS que fica no aparelho para usar
 * sem internet, D-PROD-294). Pública por definição, como a do Google: a
 * proteção é a restrição de origem no painel da MapTiler.
 */
const lerMapTilerKey = () => {
  try {
    return normalizarEnv(import.meta.env.VITE_MAPTILER_KEY);
  } catch {
    return null;
  }
};

/** @returns {string|null} */
export const getMapTilerKey = () => lerMapTilerKey();

/**
 * D-PROD-381 — o canal do app (`VITE_CANAL_APP`, "teste" só no APK de teste) e o endereço do `ultima.json` das
 * atualizações de teste (`VITE_CANAL_TESTE_URL`). Ver `src/lib/app/canalDoApp.js`.
 */
const lerCanalDoApp = () => {
  try {
    return normalizarEnv(import.meta.env.VITE_CANAL_APP);
  } catch {
    return null;
  }
};
const lerCanalTesteUrl = () => {
  try {
    return normalizarEnv(import.meta.env.VITE_CANAL_TESTE_URL);
  } catch {
    return null;
  }
};
/** @returns {string|null} */
export const getCanalDoApp = () => lerCanalDoApp();
/** @returns {string|null} */
export const getCanalTesteUrl = () => lerCanalTesteUrl();

/**
 * Chave do Google Maps SDK do iOS (D-PROD-366): o mapa nativo do iPhone recebe a chave pelo código (no Android ela
 * vai no AndroidManifest, no build do APK). Restrita ao bundle do app no Google Cloud.
 */
const lerGoogleMapsIosKey = () => {
  try {
    return normalizarEnv(import.meta.env.VITE_GOOGLE_MAPS_IOS_KEY);
  } catch {
    return null;
  }
};

/** @returns {string|null} */
export const getGoogleMapsIosKey = () => lerGoogleMapsIosKey();

/** @returns {boolean} */
export const isAssistenteLigado = () => lerAssistenteLigado() === 'true';

export const getGoogleMapsApiKey = () => lerGoogleMapsApiKey();

/** A página roda dentro do app Android/iOS (Capacitor)? */
export const isAppNativo = () => rodandoNoAppNativo();

/**
 * O bundle é um build de produção (`vite build`)? Referência estática a
 * `import.meta.env.PROD` (P1.2-R1): só este arquivo lê `import.meta.env`. Usado para
 * registrar o service worker do PWA apenas em produção, nunca no `vite dev`.
 *
 * @returns {boolean}
 */
export const isBuildDeProducao = () => {
  try {
    return import.meta.env.PROD === true;
  } catch {
    return false;
  }
};

/** O Google Maps está configurado? */
export const isGoogleMapsConfigured = () => getGoogleMapsApiKey() !== null;

/**
 * Style URL de satélite para MapLibre (opcional).
 * @returns {string|null}
 */
export const getMapSatelliteStyleUrl = () => lerMapSatelliteStyleUrl();

/** Satélite MapLibre tem style URL licenciada? */
export const isMapSatelliteConfigured = () => getMapSatelliteStyleUrl() !== null;

/**
 * Base URL do backend nativo MAIKE, sem barra final, ou `null`.
 *
 * Sem override por query string ou `localStorage` (D-PROD-26, D-PROD-36).
 *
 * @returns {string|null}
 */
export const getNativeApiUrl = () => {
  const bruta = semBarraFinal(lerMaikeApiUrl());
  const daEnv = comEsquemaExplicito(bruta);
  const origem = lerOrigemDoNavegador();

  if (bruta && !daEnv) return null;

  // App Android/iOS (Capacitor): a página roda em `https://localhost` (Android)
  // ou `capacitor://localhost` (iOS), onde não há API. Vale a URL do build.
  if (daEnv && rodandoNoAppNativo()) return daEnv;

  if (origem && daEnv && origem !== daEnv) {
    if (ehSplitDevLocal(origem, daEnv)) return daEnv;
    if (origem.startsWith('https://')) return origem;
  }

  if (!daEnv && origem) return origem;

  return daEnv;
};

/**
 * Origem de onde o app Android/iOS busca as atualizações automáticas
 * (`/app-atualizacao/ultima.json`, D-PROD-294): o mesmo servidor do build.
 * Fora do app nativo não há atualização: `null`.
 *
 * @returns {string|null}
 */
export const getOrigemDasAtualizacoesDoApp = () => (rodandoNoAppNativo() ? getNativeApiUrl() : null);

/** O backend nativo está configurado? */
export const isNativeApiConfigured = () => getNativeApiUrl() !== null;

/**
 * Descrição **sem segredo**, para diagnóstico e gates.
 *
 * @returns {Record<string, boolean>}
 */
export const describeRuntimeConfig = () => ({
  hasGoogleMapsApiKey: isGoogleMapsConfigured(),
  hasNativeApiUrl: isNativeApiConfigured(),
  hasMapSatelliteStyleUrl: isMapSatelliteConfigured(),
});

/** Windows no navegador: só hover/foco/atalhos; nunca cores, ícones ou posições. */
const hostWindows = () => {
  try {
    if (typeof navigator === 'undefined') return false;
    /** `userAgentData` não está no lib.dom: cast explícito para Navigator estendido (só leitura). */
    const nav = /** @type {Navigator & { userAgentData?: { platform?: string } }} */ (navigator);
    const plataforma = nav.userAgentData?.platform;
    if (typeof plataforma === 'string' && plataforma) return plataforma === 'Windows';
    return /Windows NT/i.test(navigator.userAgent || '');
  } catch {
    return false;
  }
};

/**
 * Perfil exclusivamente de apresentação. Browser/UA não é prova de host nativo.
 * Sem bridge confirmado, ou em host desconhecido, permanece o perfil web.
 * Navegador em Windows (userAgentData.platform 'Windows' ou 'Windows NT' no userAgent) usa o perfil 'windows',
 * só para hover/foco/atalhos; macOS/Linux/Android-browser seguem 'web'.
 * @returns {'web'|'ios'|'android'|'windows'}
 */
export const lerPerfilDeInteracaoDoHost = () => {
  if (!rodandoNoAppNativo()) return hostWindows() ? 'windows' : 'web';
  try {
    /** @type {{ getPlatform?: () => string } | undefined} */
    const bridge = Object.getOwnPropertyDescriptor(window, 'Capacitor')?.value;
    const perfil = bridge?.getPlatform?.();
    return perfil === 'ios' || perfil === 'android' ? perfil : 'web';
  } catch {
    return 'web';
  }
};

/** Build técnico isolado; nunca derivado de query string, storage ou user-agent. */
export const DESIGN_LAB_BUILD = import.meta.env.MAIKE_DESIGN_LAB === true;
export const designLabDisponivel = () => DESIGN_LAB_BUILD;
