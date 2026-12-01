/**
 * SQLite no app — etapa 1: roda uma suíte existente com o armazenamento do app no SQLite falso.
 *
 * Uso no arquivo de teste (o `vi.mock` precisa ficar no próprio arquivo):
 *   vi.mock('@/lib/armazenamento/plataforma', async (o) => (await import('./helpers/suitesNoSQLiteEtapa1.js')).forcarSQLite(o));
 *   vi.mock('@/lib/armazenamento/bancoSQLite', async (o) => (await import('./helpers/suitesNoSQLiteEtapa1.js')).bancoComSQLiteFalso(o));
 *   beforeEach(novoSQLiteVazio);
 *   await import('./suite.test.js');
 *   it('… gravou no SQLite', () => expect(gravacoesNoSQLite()).toBeGreaterThan(n));
 *
 * Etapa 1c: as cópias do servidor (respostas guardadas e cópias das listas) ficam no IndexedDB também no app —
 * `copiasNoSQLite()` conta o que delas passou pela ponte do SQLite (tem de ser zero).
 */
import { carregarSqlJs, criarSQLiteFalso, criarArquivosFalsos } from './sqliteFalsoEtapa1.js';

const estado = /** @type {{novo: (() => void)|null, comandos: string[][], trafegos: any[][]}} */ ({ novo: null, comandos: [], trafegos: [] });

/** Fábrica do mock da plataforma: o "aparelho" tem os plugins. */
export const forcarSQLite = async (/** @type {() => Promise<any>} */ original) => ({ ...(await original()), usaSQLite: () => true });

/** Fábrica do mock do banco: o de verdade, com o plugin trocado pelo falso. */
export const bancoComSQLiteFalso = async (/** @type {() => Promise<any>} */ original) => {
  const real = await original();
  const SQL = await carregarSqlJs();
  estado.novo = () => {
    const falso = criarSQLiteFalso(SQL);
    estado.comandos.push(falso.comandos);
    estado.trafegos.push(falso.trafego);
    real.definirSQLiteDeTeste({ sqlite: falso.sqlite, arquivos: criarArquivosFalsos() });
  };
  estado.novo();
  return real;
};

/** Cada teste começa com um SQLite vazio (como as suítes começam com o IndexedDB vazio). */
export const novoSQLiteVazio = async () => {
  await import('@/lib/armazenamento/bancoSQLite');
  estado.novo?.();
};

/** Quantos registros foram gravados no SQLite pela suíte (tabela genérica e fila do motor). */
export const gravacoesNoSQLite = () =>
  estado.comandos.flat().filter((c) => c.startsWith('INSERT OR REPLACE INTO registros') || c.startsWith('INSERT OR REPLACE INTO fila_envio')).length;

/** Quantas idas à ponte do SQLite foram para as cópias do servidor (fora a limpeza da abertura). */
export const copiasNoSQLite = () =>
  estado.trafegos
    .flat()
    .filter((t) => !t.sql.startsWith('DELETE'))
    .filter((t) => /\b(INTO|FROM) respostas\b|'(entity_cache|maike_respostas_offline)'/.test(t.sql) || t.valores.includes('entity_cache') || t.valores.includes('maike_respostas_offline')).length;

/** Quantas idas à ponte do SQLite a suíte fez (o app abriu e usou o SQLite). */
export const idasAoSQLite = () => estado.trafegos.flat().length;
