/**
 * SQLite no app — etapa 1: os cenários de "nada se perde, nada duplica" (envio com a internet caindo,
 * reserva, ordem entre as filas) rodando com a porta da fila do motor sobre o SQLite.
 *
 * Reaproveita os testes do motor sem mudar nada neles: aqui a "fila em memória" que eles pedem é
 * trocada por uma fila no SQLite falso (sql.js), nova a cada pedido (cada teste começa vazio).
 */
import { vi, it, expect } from 'vitest';

vi.mock('@/lib/offline/sincronizacao/filaDeEnvio', async (original) => {
  const real = await original();
  const { carregarSqlJs, criarSQLiteFalso, criarArquivosFalsos } = await import('./helpers/sqliteFalsoEtapa1.js');
  const { definirSQLiteDeTeste } = await import('@/lib/armazenamento/bancoSQLite');
  const SQL = await carregarSqlJs();
  return {
    ...real,
    criarFilaEmMemoria: () => {
      const falso = criarSQLiteFalso(SQL);
      /** @type {any} */ (globalThis).__filasSQLiteEnvioEtapa1 = [...(/** @type {any} */ (globalThis).__filasSQLiteEnvioEtapa1 ?? []), falso];
      definirSQLiteDeTeste({ sqlite: falso.sqlite, arquivos: criarArquivosFalsos() });
      return real.criarFilaSQLite();
    },
  };
});

await import('./envioSemPerdaSemDuplicar.test.js');

it('SQM-02 os cenários acima rodaram mesmo com a fila no SQLite', () => {
  const falsos = /** @type {any[]} */ (/** @type {any} */ (globalThis).__filasSQLiteEnvioEtapa1 ?? []);
  expect(falsos.length).toBeGreaterThan(5);
  // etapa 1b: a fila do motor tem tabela própria (`fila_envio`)
  const gravacoes = falsos.flatMap((f) => f.comandos).filter((c) => c.startsWith('INSERT OR REPLACE INTO fila_envio'));
  expect(gravacoes.length).toBeGreaterThan(5);
});
