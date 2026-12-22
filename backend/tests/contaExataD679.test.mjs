/**
 * D-PROD-679 — o custo dos processos em conta exata: 1,025 arredonda para 1,03 (em `Number` dava 1,02) e as somas
 * não acumulam resíduo. Puro, sem banco.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { somarCustos } from '../src/modules/processosArea/processoAreaService.js';

describe('D-PROD-679 — custo dos processos', () => {
  test('o meio arredonda para cima e as somas fecham', () => {
    const r = somarCustos([{ produtos: 1.025, maquinas: 0.1, mao_de_obra: 0.2, linhas_sem_custo: 0 }, { produtos: 0, maquinas: 0.2, mao_de_obra: 0.1, linhas_sem_custo: 1 }]);
    assert.deepEqual(r, { produtos: 1.03, maquinas: 0.3, mao_de_obra: 0.3, total: 1.63, linhas_sem_custo: 1 });
  });
});
