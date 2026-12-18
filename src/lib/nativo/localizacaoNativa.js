/**
 * Localização com a MESMA interface de `navigator.geolocation`, para quem chama.
 *
 * Por que existe: no WKWebView do iPhone, `navigator.geolocation` mostra o pedido de permissão com a origem da
 * página ("localhost"). No app nativo (iPhone e Android) a localização vem do plugin `@capacitor/geolocation`, que
 * pede ao sistema com o nome do app ("MAK Gestão") nos dois aparelhos. Na web continua `navigator.geolocation`.
 *
 * No nativo, `navigator.geolocation` NÃO é chamado, nem como fallback: se o plugin falhar, o erro vai para o
 * callback de erro do chamador (o mesmo caminho que a web usa para "permissão negada" ou "sem GPS").
 *
 * Quem chama lê `pos.coords.*` e `pos.timestamp`; o plugin devolve esse mesmo formato, então só convertemos os
 * campos. Os códigos de erro do plugin ("OS-PLUG-GLOC-XXXX") viram `code` 1, 2 ou 3, como no navegador.
 */
import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";

/** Códigos do plugin que o navegador chama de "permissão negada" (code 1). */
const CODIGOS_PERMISSAO_NEGADA = new Set(["0003", "0008"]);
/** Código do plugin que o navegador chama de "tempo esgotado" (code 3). */
const CODIGOS_TEMPO_ESGOTADO = new Set(["0010"]);
/** Captura o número de 4 dígitos de "OS-PLUG-GLOC-XXXX". */
const CODIGO_DO_PLUGIN = /OS-PLUG-GLOC-(\d{4})/;

/** Constantes do `GeolocationPositionError` do navegador, para quem confere `erro.code === erro.PERMISSION_DENIED`. */
const CONSTANTES_DO_ERRO = Object.freeze({ PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });

/** @returns {boolean} `true` no app instalado (iPhone e Android). Se o Capacitor não responder, trata como web. */
const ehNativo = () => {
  try {
    return Capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
};

/**
 * Converte o erro do plugin no formato do navegador. Desconhecido vira `code` 2 (posição indisponível).
 * @param {any} erroDoPlugin
 * @returns {{ code: number, message: string, PERMISSION_DENIED: number, POSITION_UNAVAILABLE: number, TIMEOUT: number }}
 */
const erroDoNavegador = (erroDoPlugin) => {
  const texto = `${erroDoPlugin?.code ?? ""} ${erroDoPlugin?.message ?? ""}`;
  const numero = CODIGO_DO_PLUGIN.exec(texto)?.[1] ?? null;
  let code = 2;
  if (numero && CODIGOS_PERMISSAO_NEGADA.has(numero)) code = 1;
  else if (numero && CODIGOS_TEMPO_ESGOTADO.has(numero)) code = 3;
  const message = typeof erroDoPlugin?.message === "string" && erroDoPlugin.message.trim()
    ? erroDoPlugin.message
    : "Não foi possível obter a localização.";
  return { code, message, ...CONSTANTES_DO_ERRO };
};

/**
 * Converte a posição do plugin no formato `GeolocationPosition` do navegador.
 * @param {any} posicaoDoPlugin
 */
const paraGeolocationPosition = (posicaoDoPlugin) => {
  const c = posicaoDoPlugin?.coords ?? {};
  return {
    coords: {
      latitude: c.latitude,
      longitude: c.longitude,
      accuracy: c.accuracy,
      altitude: c.altitude ?? null,
      altitudeAccuracy: c.altitudeAccuracy ?? null,
      heading: c.heading ?? null,
      speed: c.speed ?? null,
    },
    timestamp: posicaoDoPlugin?.timestamp,
  };
};

/**
 * Roda um callback do chamador sem deixar a exceção dele virar promise rejeitada sem tratamento.
 * @param {() => void} fn
 */
const entregar = (fn) => {
  try {
    fn();
  } catch (erro) {
    console.error("Localização: callback do chamador falhou", erro);
  }
};

/**
 * Chama o plugin e devolve sempre uma promise: se ele lançar de forma síncrona, vira rejeição (o erro vai para o
 * callback de erro, não para quem chamou).
 * @param {() => Promise<any>} chamada
 * @returns {Promise<any>}
 */
const promessaDoPlugin = (chamada) => {
  try {
    return Promise.resolve(chamada());
  } catch (erro) {
    return Promise.reject(erro);
  }
};

/** Watches do nativo: id entregue ao chamador -> estado do watch no plugin. */
const watchesNativos = new Map();
let proximoIdNativo = 1;

export const localizacaoNativa = {
  /**
   * @param {PositionCallback} sucesso
   * @param {PositionErrorCallback} [erro]
   * @param {PositionOptions} [opcoes]
   */
  getCurrentPosition(sucesso, erro, opcoes) {
    if (!ehNativo()) return navigator.geolocation.getCurrentPosition(sucesso, erro, opcoes);
    promessaDoPlugin(() => Geolocation.getCurrentPosition(opcoes ?? {})).then(
      (pos) => entregar(() => sucesso(/** @type {GeolocationPosition} */ (/** @type {unknown} */ (paraGeolocationPosition(pos))))),
      (erroDoPlugin) => entregar(() => erro?.(/** @type {any} */ (erroDoNavegador(erroDoPlugin)))),
    );
    return undefined;
  },

  /**
   * Devolve o id na hora. O plugin devolve o CallbackID de forma assíncrona; enquanto ele não chega, `clearWatch`
   * só marca o watch como cancelado, e o CallbackID é desligado assim que chegar.
   * @param {PositionCallback} sucesso
   * @param {PositionErrorCallback} [erro]
   * @param {PositionOptions} [opcoes]
   * @returns {number}
   */
  watchPosition(sucesso, erro, opcoes) {
    if (!ehNativo()) return navigator.geolocation.watchPosition(sucesso, erro, opcoes);
    const id = proximoIdNativo++;
    const estado = { cancelado: false, callbackId: /** @type {string | null} */ (null) };
    watchesNativos.set(id, estado);
    promessaDoPlugin(() => Geolocation.watchPosition(opcoes ?? {}, (pos, erroDoPlugin) => {
      // Depois de clearWatch, nenhum callback deste watch é mais chamado.
      if (estado.cancelado) return;
      if (!pos) {
        entregar(() => erro?.(/** @type {any} */ (erroDoNavegador(erroDoPlugin))));
        return;
      }
      entregar(() => sucesso(/** @type {GeolocationPosition} */ (/** @type {unknown} */ (paraGeolocationPosition(pos)))));
    })).then(
      (callbackId) => {
        if (estado.cancelado) {
          // clearWatch chegou antes do CallbackID: limpa agora.
          promessaDoPlugin(() => Geolocation.clearWatch({ id: callbackId })).catch(() => {});
          return;
        }
        estado.callbackId = callbackId;
      },
      (erroDoPlugin) => {
        // Falhou ao iniciar o watch: avisa o chamador e não deixa o id ativo.
        if (estado.cancelado) return;
        estado.cancelado = true;
        watchesNativos.delete(id);
        entregar(() => erro?.(/** @type {any} */ (erroDoNavegador(erroDoPlugin))));
      },
    );
    return id;
  },

  /** @param {number} id */
  clearWatch(id) {
    if (!ehNativo()) return navigator.geolocation.clearWatch(id);
    const estado = watchesNativos.get(id);
    if (!estado) return;
    estado.cancelado = true;
    watchesNativos.delete(id);
    if (estado.callbackId !== null) {
      promessaDoPlugin(() => Geolocation.clearWatch({ id: estado.callbackId })).catch(() => {});
    }
  },
};

/**
 * Dá para obter a localização aqui? No app sempre (o plugin pede a permissão do sistema); na web, se o navegador
 * tem `navigator.geolocation`.
 * @returns {boolean}
 */
export function localizacaoDisponivel() {
  if (ehNativo()) return true;
  return typeof navigator !== "undefined" && !!navigator.geolocation;
}
