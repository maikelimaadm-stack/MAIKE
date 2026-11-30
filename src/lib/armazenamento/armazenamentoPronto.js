/**
 * SQLite no app — etapa 1: decide, uma vez por abertura do app, onde as três "portas" guardam.
 *
 * - Site, teste e APK antigo (sem os plugins): 'indexeddb', na hora.
 * - App com os plugins: abre o SQLite; na primeira vez copia o IndexedDB (migração). Pronto →
 *   'sqlite'. Se a cópia falhar: avisa no console e esta abertura segue no 'indexeddb' (nada se
 *   perde; a cópia ainda não valeu); a próxima abertura tenta de novo.
 * - Depois que a cópia valeu, NUNCA mais volta para o IndexedDB: ele ficou como cópia velha (a fila
 *   antiga dele já pode ter subido pelo SQLite — voltar reenviaria em dobro — e o que fosse gravado
 *   nele se perderia na abertura seguinte). Se o SQLite não abrir, tenta de novo algumas vezes; se
 *   continuar sem abrir, fica 'sqlite' e a gravação dá erro na tela, em vez de ir para o lugar errado.
 *   A marca de "já copiou" fica no localStorage (lida sem abrir o SQLite) e também no próprio SQLite.
 *
 * Etapa 1b:
 * - SQLite que não abre depois da cópia: tenta algumas vezes e DESISTE nesta abertura (`desistirDoBanco`): cada
 *   leitura ou gravação falha na hora, sem tentar abrir de novo a cada chamada.
 * - Cerca contra pacote antigo: no lado SQLite, os bancos do IndexedDB vão para uma versão que pacote anterior não
 *   abre (ver `levantarCercaNoIndexedDB`). Uma vez por aparelho (são três aberturas rápidas do IndexedDB), antes de
 *   dizer 'sqlite': nada mais abre o IndexedDB enquanto ela sobe.
 *
 * As portas esperam esta resposta antes de qualquer leitura ou gravação.
 */
import { usaSQLite } from './plataforma.js';
import { abrirBanco, desistirDoBanco } from './bancoSQLite.js';
import { levantarCercaNoIndexedDB, migracaoFeita, migrarDoIndexedDB } from './migrarDoIndexedDB.js';
import { limparArquivosSoltos } from './lojaGenerica.js';

/** @typedef {'sqlite'|'indexeddb'} LadoDoArmazenamento */

/** @type {Promise<LadoDoArmazenamento>|null} */
let decidindo = null;

/** Marca, fora do SQLite, de que o aparelho já passou para o SQLite (a cópia valeu). */
export const MARCA_JA_NO_SQLITE = 'maike_armazenamento_sqlite';
/** Marca de que a cerca contra pacote antigo já está de pé no IndexedDB deste aparelho. */
export const MARCA_DA_CERCA = 'maike_cerca_indexeddb';
/** Esperas entre as tentativas de abrir o SQLite (ms). */
const ESPERAS_PARA_ABRIR_MS = [300, 1000, 3000];

const jaPassouParaSQLite = () => {
  try {
    return Boolean(globalThis.localStorage?.getItem(MARCA_JA_NO_SQLITE));
  } catch {
    return false;
  }
};
const marcarQuePassou = () => {
  try {
    globalThis.localStorage?.setItem(MARCA_JA_NO_SQLITE, new Date().toISOString());
  } catch {
    // sem localStorage: a marca do próprio SQLite (migração feita) continua valendo
  }
};
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** A cerca não pode prender a abertura: se o IndexedDB não responder neste tempo, segue (e tenta na próxima). */
const ESPERA_MAXIMA_DA_CERCA_MS = 3000;

/** Levanta a cerca no IndexedDB (uma vez por aparelho). Nunca lança e nunca demora mais que a espera máxima. */
const cercarOIndexedDB = async () => {
  try {
    if (globalThis.localStorage?.getItem(MARCA_DA_CERCA)) return;
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let relogio;
    const desistir = new Promise((resolve) => {
      relogio = setTimeout(() => resolve(false), ESPERA_MAXIMA_DA_CERCA_MS);
    });
    const dePe = await Promise.race([levantarCercaNoIndexedDB(), desistir]);
    clearTimeout(relogio);
    if (dePe) globalThis.localStorage?.setItem(MARCA_DA_CERCA, new Date().toISOString());
  } catch (erro) {
    console.warn('[armazenamento] cerca no IndexedDB não ficou de pé (tenta de novo na próxima abertura):', erro);
  }
};

const abrirComTentativas = async () => {
  let ultimoErro;
  for (let i = 0; i <= ESPERAS_PARA_ABRIR_MS.length; i += 1) {
    try {
      await abrirBanco();
      return;
    } catch (erro) {
      ultimoErro = erro;
      if (i < ESPERAS_PARA_ABRIR_MS.length) await esperar(ESPERAS_PARA_ABRIR_MS[i]);
    }
  }
  throw ultimoErro;
};

const decidir = async () => {
  if (!usaSQLite()) return 'indexeddb';
  const jaPassou = jaPassouParaSQLite();
  try {
    await (jaPassou ? abrirComTentativas() : abrirBanco());
  } catch (erro) {
    if (jaPassou) {
      console.warn('[armazenamento] SQLite não abriu; o IndexedDB é cópia velha e não é usado — gravar no aparelho vai dar erro nesta abertura:', erro);
      desistirDoBanco(erro);
      return 'sqlite';
    }
    console.warn('[armazenamento] SQLite não abriu; esta abertura segue no IndexedDB:', erro);
    return 'indexeddb';
  }
  try {
    if (!(await migracaoFeita())) await migrarDoIndexedDB();
  } catch (erro) {
    if (jaPassou) {
      console.warn('[armazenamento] não deu para conferir a cópia; segue no SQLite (o IndexedDB é cópia velha):', erro);
      return 'sqlite';
    }
    console.warn('[armazenamento] cópia do IndexedDB para o SQLite falhou; esta abertura segue no IndexedDB:', erro);
    return 'indexeddb';
  }
  marcarQuePassou();
  await cercarOIndexedDB();
  // Por trás, na vez baixa do banco: a abertura não espera a limpeza (ela nunca lança).
  void limparArquivosSoltos();
  return 'sqlite';
};

/**
 * Onde guardar nesta abertura do app. Nunca lança.
 * @returns {Promise<LadoDoArmazenamento>}
 */
export const armazenamentoPronto = () => {
  if (!decidindo) decidindo = decidir().catch(() => /** @type {LadoDoArmazenamento} */ ('indexeddb'));
  return decidindo;
};

/** Só para teste: esquece a decisão (como se o app abrisse de novo). */
export const reiniciarArmazenamentoDeTeste = () => {
  decidindo = null;
};
