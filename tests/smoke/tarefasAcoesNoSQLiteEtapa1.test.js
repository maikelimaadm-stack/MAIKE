/**
 * SQLite no app — etapa 1: a suíte `tarefasAcoesOfflineD398` rodando com o armazenamento do app no SQLite (como no
 * APK novo), sem mudar nada nela. Ver tests/smoke/helpers/suitesNoSQLiteEtapa1.js.
 */
import { vi, it, expect, beforeEach } from 'vitest';
import { novoSQLiteVazio, gravacoesNoSQLite, copiasNoSQLite, idasAoSQLite } from './helpers/suitesNoSQLiteEtapa1.js';

// (o `vi.mock` sobe para o topo do arquivo: a fábrica carrega o ajudante por conta própria)
vi.mock('@/lib/armazenamento/plataforma', async (o) => (await import('./helpers/suitesNoSQLiteEtapa1.js')).forcarSQLite(o));
vi.mock('@/lib/armazenamento/bancoSQLite', async (o) => (await import('./helpers/suitesNoSQLiteEtapa1.js')).bancoComSQLiteFalso(o));
beforeEach(novoSQLiteVazio);

await import('./tarefasAcoesOfflineD398.test.js');

it('SQS-01 a suíte acima gravou mesmo no SQLite (filas), e nenhuma cópia do servidor passou pela ponte dele (etapa 1c)', () => {
  expect(gravacoesNoSQLite()).toBeGreaterThan(2);
  expect(copiasNoSQLite()).toBe(0);
});
