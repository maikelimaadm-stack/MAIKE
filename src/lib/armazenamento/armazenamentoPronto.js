/**
 * SQLite no app — decide, uma vez por abertura do app, onde as portas das FILAS guardam.
 *
 * Etapa 1c (desenho novo): o SQLite guarda só o que não pode se perder — a fila do motor, a fila antiga de cadastros,
 * as pendências e as fotos e áudios que esperam envio. As cópias das leituras do servidor (respostas guardadas e
 * cópias das listas do mapa) ficam no IndexedDB, também no app, e não esperam esta decisão.
 *
 * - Site, teste e APK antigo (sem os plugins): 'indexeddb', na hora.
 * - App com os plugins: abre o SQLite; na primeira vez copia as filas do IndexedDB (migração). Pronto → 'sqlite'. Se a
 *   cópia falhar: avisa no console e esta abertura segue no 'indexeddb' (nada se perde; a cópia ainda não valeu); a
 *   próxima abertura tenta de novo.
 * - Depois que a cópia valeu, NUNCA mais volta para o IndexedDB: as filas antigas dele já subiram pelo SQLite (voltar
 *   reenviaria em dobro) e o que fosse gravado nelas se perderia na abertura seguinte. Se o SQLite não abrir, tenta de
 *   novo algumas vezes e DESISTE nesta abertura (`desistirDoBanco`): cada leitura ou gravação nas filas falha na hora.
 *   A marca de "já passou" fica no localStorage (lida sem abrir o SQLite) e também no próprio SQLite.
 * - Banco com esquema de um pacote MAIS NOVO (o app voltou para uma versão anterior): desiste na hora, sem tentar de
 *   novo e sem ir para o IndexedDB — este código não sabe gravar no formato novo.
 * - Banco recriado (achado 1.3 da segunda revisão): o localStorage diz "já passou", mas o SQLite não tem a marca da
 *   migração (o banco foi perdido e nasceu vazio). NÃO copia o IndexedDB de novo: as filas de lá já subiram (copiar
 *   traria de volta como pendentes registros já enviados). Grava a marca "banco recriado" e avisa no console.
 * - Pacote anterior ao SQLite (ver `migrarDoIndexedDB.js`): a fila do motor no IndexedDB ganha a cerca (versão que o
 *   pacote antigo não abre) e as filas antigas do banco principal são esvaziadas depois de copiadas. As cópias do
 *   servidor continuam lá, para o IndexedDB das cópias e para quem mais as abrir.
 *
 * As portas das filas esperam esta resposta antes de qualquer leitura ou gravação.
 */
import { usaSQLite } from './plataforma.js';
import { abrirBanco, desistirDoBanco, eEsquemaMaisNovo } from './bancoSQLite.js';
import {
  esvaziarFilasDoIndexedDB,
  levantarCercaNoIndexedDB,
  marcarBancoRecriado,
  migracaoFeita,
  migrarDoIndexedDB,
} from './migrarDoIndexedDB.js';
import { limparArquivosSoltos } from './lojaGenerica.js';

/** @typedef {'sqlite'|'indexeddb'} LadoDoArmazenamento */

/** @type {Promise<LadoDoArmazenamento>|null} */
let decidindo = null;
/** @type {LadoDoArmazenamento|null} */
let decidido = null;
/** @type {Promise<void>} */
let passosDeFundo = Promise.resolve();

/** Marca, fora do SQLite, de que o aparelho já passou para o SQLite (a cópia valeu). */
export const MARCA_JA_NO_SQLITE = 'maike_armazenamento_sqlite';
/** Marca de que a cerca contra pacote antigo já está de pé na fila do motor do IndexedDB. */
export const MARCA_DA_CERCA = 'maike_cerca_indexeddb';
/** Marca de que as filas antigas do IndexedDB (já copiadas para o SQLite) foram esvaziadas. Uma vez por aparelho. */
export const MARCA_FILAS_ESVAZIADAS = 'maike_filas_indexeddb_esvaziadas';
/** Esperas entre as tentativas de abrir o SQLite (ms). */
const ESPERAS_PARA_ABRIR_MS = [300, 1000, 3000];

const lerMarcaLocal = (/** @type {string} */ marca) => {
  try {
    return Boolean(globalThis.localStorage?.getItem(marca));
  } catch {
    return false;
  }
};
const gravarMarcaLocal = (/** @type {string} */ marca) => {
  try {
    globalThis.localStorage?.setItem(marca, new Date().toISOString());
  } catch {
    // sem localStorage: a marca do próprio SQLite (migração feita) continua valendo
  }
};
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Os passos no IndexedDB não podem prender a abertura: se ele não responder neste tempo, segue (e tenta na próxima). */
const ESPERA_MAXIMA_NO_INDEXEDDB_MS = 3000;

/**
 * Um passo no IndexedDB, uma vez por aparelho (a marca diz que já foi). Nunca lança e nunca demora mais que a espera
 * máxima.
 * @param {string} marca @param {() => Promise<boolean>} passo @param {string} nome
 */
const umaVezNoIndexedDB = async (marca, passo, nome) => {
  try {
    if (lerMarcaLocal(marca)) return;
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let relogio;
    const desistir = new Promise((resolve) => {
      relogio = setTimeout(() => resolve(false), ESPERA_MAXIMA_NO_INDEXEDDB_MS);
    });
    const feito = await Promise.race([passo(), desistir]);
    clearTimeout(relogio);
    if (feito) gravarMarcaLocal(marca);
  } catch (erro) {
    console.warn(`[armazenamento] ${nome} não terminou (tenta de novo na próxima abertura):`, erro);
  }
};

const abrirComTentativas = async () => {
  let ultimoErro;
  for (let i = 0; i <= ESPERAS_PARA_ABRIR_MS.length; i += 1) {
    try {
      await abrirBanco();
      return;
    } catch (erro) {
      // Esquema mais novo não melhora tentando de novo.
      if (eEsquemaMaisNovo(erro)) throw erro;
      ultimoErro = erro;
      if (i < ESPERAS_PARA_ABRIR_MS.length) await esperar(ESPERAS_PARA_ABRIR_MS[i]);
    }
  }
  throw ultimoErro;
};

const decidir = async () => {
  if (!usaSQLite()) return 'indexeddb';
  const jaPassou = lerMarcaLocal(MARCA_JA_NO_SQLITE);
  try {
    await (jaPassou ? abrirComTentativas() : abrirBanco());
  } catch (erro) {
    if (jaPassou || eEsquemaMaisNovo(erro)) {
      console.warn('[armazenamento] SQLite não abriu; o IndexedDB não é usado para as filas — gravar no aparelho vai dar erro nesta abertura:', erro);
      desistirDoBanco(erro);
      return 'sqlite';
    }
    console.warn('[armazenamento] SQLite não abriu; esta abertura segue no IndexedDB:', erro);
    return 'indexeddb';
  }
  try {
    if (!(await migracaoFeita())) {
      if (jaPassou) {
        console.warn('[armazenamento] o banco do aparelho foi recriado: as filas antigas do IndexedDB NÃO são copiadas de novo (já tinham subido)');
        await marcarBancoRecriado();
      } else {
        await migrarDoIndexedDB();
      }
    }
  } catch (erro) {
    if (jaPassou) {
      console.warn('[armazenamento] não deu para conferir a cópia; segue no SQLite (as filas do IndexedDB são cópia velha):', erro);
      return 'sqlite';
    }
    console.warn('[armazenamento] cópia do IndexedDB para o SQLite falhou; esta abertura segue no IndexedDB:', erro);
    return 'indexeddb';
  }
  gravarMarcaLocal(MARCA_JA_NO_SQLITE);
  // Por trás: a abertura NÃO espera estes passos (nenhum deles lança). Os dois do IndexedDB só protegem contra um
  // pacote antigo e podem levar até 3 s cada num aparelho em que o IndexedDB esteja ocupado; a limpeza de arquivos
  // vai na vez baixa do banco. As filas já podem ser usadas.
  passosDeFundo = (async () => {
    await umaVezNoIndexedDB(MARCA_DA_CERCA, () => levantarCercaNoIndexedDB(), 'cerca na fila do motor do IndexedDB');
    await umaVezNoIndexedDB(MARCA_FILAS_ESVAZIADAS, () => esvaziarFilasDoIndexedDB(), 'limpeza das filas antigas do IndexedDB');
    await limparArquivosSoltos();
  })();
  return 'sqlite';
};

/**
 * Onde guardar as filas nesta abertura do app. Nunca lança.
 * @returns {Promise<LadoDoArmazenamento>}
 */
export const armazenamentoPronto = () => {
  if (!decidindo) {
    decidindo = decidir().catch(() => /** @type {LadoDoArmazenamento} */ ('indexeddb'));
    void decidindo.then((lado) => {
      decidido = lado;
    });
  }
  return decidindo;
};

/**
 * O lado já decidido nesta abertura, ou `null` enquanto o banco ainda abre. Para quem não pode esperar (a primeira
 * pintura do mapa): mostra o que tem e completa quando o banco responder.
 * @returns {LadoDoArmazenamento|null}
 */
export const armazenamentoJaDecidido = () => (usaSQLite() ? decidido : 'indexeddb');

/** Os passos que rodam por trás depois da abertura (para teste esperar por eles). Nunca rejeita. */
export const passosDeFundoDoArmazenamento = () => passosDeFundo;

/** Só para teste: esquece a decisão (como se o app abrisse de novo). */
export const reiniciarArmazenamentoDeTeste = () => {
  decidindo = null;
  decidido = null;
  passosDeFundo = Promise.resolve();
};
