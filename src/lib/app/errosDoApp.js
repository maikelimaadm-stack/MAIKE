/**
 * D-PROD-690 — o erro que a pessoa vê (ou nem vê) no aparelho chega ao registro do servidor.
 *
 * Antes, uma tela que quebrava só escrevia no console do próprio aparelho. Aqui o erro é resumido, limpo e guardado
 * numa lista curta do aparelho; com internet e sessão, vai em lote. Regras:
 *  - nunca lança e nunca mostra nada: registrar um erro não pode causar outro;
 *  - lista fechada de campos: tipo, mensagem, arquivo e linha, tela, quantas vezes e quando. Nada de dado digitado,
 *    nome, login, id de registro ou endereço com parâmetro;
 *  - o que já é resposta conhecida (recusa do servidor, sem internet, pedido cancelado) não é erro do app;
 *  - repetido só soma; no máximo 20 guardados e um envio a cada 30 s.
 */
import { lerPerfilDeInteracaoDoHost } from '@/config/runtimeConfig';
import { hasNativeToken } from '@/lib/auth/nativeTokenStorage';
import { lerVersaoPublicada } from '@/lib/app/versaoPublicada';

const CHAVE = 'mk-erros-do-app';
const MAX_GUARDADOS = 20;
const MAX_POR_ENVIO = 10;
const ENTRE_ENVIOS_MS = 30_000;

/** @typedef {'tela'|'codigo'|'promessa'|'sincronizacao'} TipoDeErro */
/** @typedef {{ tipo: TipoDeErro, mensagem: string, origem: string, rota: string, vezes: number, em: string }} ErroGuardado */

/** Resposta conhecida do servidor (ou falta dele): a tela já sabe tratar. @param {unknown} erro */
const ehRespostaDoServidor = (erro) => /** @type {any} */ (erro)?.name === 'ApiError';

/** O que não é defeito do app. */
const NAO_E_ERRO = [
  /^ResizeObserver loop/i,
  /^Script error\.?$/i,
  /Failed to fetch|Load failed|NetworkError|network error/i,
  /dynamically imported module|Importing a module script failed/i,
];

/** @param {unknown} valor @param {number} max */
const limpar = (valor, max) =>
  String(valor ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[^\s@]+@[^\s@]+/g, '[e-mail]')
    .replace(/https?:\/\/[^/\s)]+/g, '')
    .replace(/[?#][^\s:)]*/g, '')
    .replace(/\d(?:[\d.\-/]*\d){4,}/g, '[número]')
    .trim()
    .slice(0, max);

/** As três primeiras linhas da pilha: arquivo e linha, sem o endereço do site. @param {unknown} erro */
const origemDoErro = (erro) => {
  const pilha = /** @type {any} */ (erro)?.stack;
  if (typeof pilha !== 'string') return '';
  return pilha
    .split('\n')
    .filter((l) => /:\d+:\d+/.test(l))
    .slice(0, 3)
    .map((l) => limpar(l.replace(/^\s*at\s+/, ''), 130))
    .join(' < ');
};

/** A tela, sem parâmetro e sem id de registro. */
const rotaAtual = () => {
  const caminho = typeof window === 'undefined' ? '' : String(window.location?.pathname || '');
  return caminho.split('/').map((p) => (/\d/.test(p) || p.length > 40 ? ':id' : p)).join('/').slice(0, 120);
};

/** @returns {ErroGuardado[]} */
const ler = () => {
  try {
    const lido = JSON.parse(window.localStorage.getItem(CHAVE) || '[]');
    return Array.isArray(lido) ? lido.filter((e) => e && typeof e.mensagem === 'string' && typeof e.tipo === 'string') : [];
  } catch {
    return [];
  }
};

/** @param {ErroGuardado[]} lista */
const gravar = (lista) => {
  try {
    if (lista.length) window.localStorage.setItem(CHAVE, JSON.stringify(lista.slice(-MAX_GUARDADOS)));
    else window.localStorage.removeItem(CHAVE);
  } catch {
    // Sem espaço: perder o registro de um erro é melhor do que atrapalhar a pessoa.
  }
};

/** @param {ErroGuardado} a @param {ErroGuardado} b */
const mesmo = (a, b) => a.tipo === b.tipo && a.mensagem === b.mensagem && a.origem === b.origem && a.rota === b.rota;

let ultimoEnvio = 0;
let enviando = false;
/** @type {ReturnType<typeof setTimeout>|null} */
let agendado = null;

const semInternet = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Envia o que está guardado. Falhou: fica para a próxima. Nunca lança. */
export const enviarErrosGuardados = async () => {
  if (enviando || semInternet() || !hasNativeToken()) return false;
  const lote = ler().slice(0, MAX_POR_ENVIO);
  if (!lote.length) return false;
  enviando = true;
  ultimoEnvio = Date.now();
  try {
    const [{ enviarErrosDoApp }, versao] = await Promise.all([import('@/apis/erros-do-app'), lerVersaoPublicada()]);
    await enviarErrosDoApp({ ...(versao ? { versao: String(versao).slice(0, 64) } : {}), perfil: lerPerfilDeInteracaoDoHost(), erros: lote });
    // Só sai o que foi: um erro novo (ou o mesmo de novo) durante o envio continua guardado.
    gravar(
      ler().flatMap((e) => {
        const enviado = lote.find((l) => mesmo(l, e));
        if (!enviado) return [e];
        return e.vezes > enviado.vezes ? [{ ...e, vezes: e.vezes - enviado.vezes }] : [];
      }),
    );
    return true;
  } catch (erro) {
    // O servidor recusou o formato: guardar de novo só repetiria a recusa.
    if (ehRespostaDoServidor(erro) && !['PROVIDER_UNAVAILABLE', 'TENANT_CONTEXT_REQUIRED'].includes(/** @type {any} */ (erro).code)) {
      gravar(ler().filter((e) => !lote.some((l) => mesmo(l, e))));
    }
    return false;
  } finally {
    enviando = false;
  }
};

const agendarEnvio = () => {
  if (agendado) return;
  const espera = Math.max(2_000, ultimoEnvio + ENTRE_ENVIOS_MS - Date.now());
  agendado = setTimeout(() => {
    agendado = null;
    void enviarErrosGuardados().then((foi) => {
      if (foi && ler().length) agendarEnvio();
    });
  }, espera);
};

/**
 * Guarda um erro para o servidor saber. Nunca lança.
 * @param {unknown} erro
 * @param {TipoDeErro} tipo
 */
export const registrarErroDoApp = (erro, tipo) => {
  try {
    if (erro == null || ehRespostaDoServidor(erro) || /** @type {any} */ (erro)?.name === 'AbortError') return;
    const bruta = String(/** @type {any} */ (erro)?.message ?? erro);
    if (NAO_E_ERRO.some((r) => r.test(bruta))) return;
    const nome = /** @type {any} */ (erro)?.name;
    const mensagem = limpar(nome && nome !== 'Error' ? `${nome}: ${bruta}` : bruta, 300);
    if (!mensagem) return;
    /** @type {ErroGuardado} */
    const novo = { tipo, mensagem, origem: origemDoErro(erro), rota: rotaAtual(), vezes: 1, em: new Date().toISOString() };
    const lista = ler();
    const igual = lista.find((e) => mesmo(e, novo));
    if (igual) {
      igual.vezes = Math.min(100_000, (Number(igual.vezes) || 1) + 1);
      igual.em = novo.em;
    } else lista.push(novo);
    gravar(lista);
    agendarEnvio();
  } catch {
    // registrar um erro nunca causa outro
  }
};

/**
 * Liga a escuta dos erros que ninguém tratou. Devolve como desligar.
 * @returns {() => void}
 */
export const ligarErrosDoApp = () => {
  if (typeof window === 'undefined') return () => {};
  /** @param {ErrorEvent} e */
  const aoErrar = (e) => registrarErroDoApp(e.error ?? e.message, 'codigo');
  /** @param {PromiseRejectionEvent} e */
  const aoRejeitar = (e) => registrarErroDoApp(e.reason, 'promessa');
  const aoVoltar = () => {
    if (ler().length) agendarEnvio();
  };
  window.addEventListener('error', aoErrar);
  window.addEventListener('unhandledrejection', aoRejeitar);
  window.addEventListener('online', aoVoltar);
  aoVoltar();
  return () => {
    window.removeEventListener('error', aoErrar);
    window.removeEventListener('unhandledrejection', aoRejeitar);
    window.removeEventListener('online', aoVoltar);
    if (agendado) clearTimeout(agendado);
    agendado = null;
  };
};
