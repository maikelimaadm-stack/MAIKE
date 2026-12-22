/**
 * D-PROD-679 — contas exatas (sem ponto flutuante) na compra de gado e no custo do cocho; o que foi gravado antes não
 * muda por arredondamento.
 *
 *  - `fracaoExata`: o arquivo do app e o do servidor dão o mesmo resultado; o meio arredonda longe do zero.
 *  - Cocho: 2,5 kg × 0,41/kg = 1,025 → 1,03 na conta exata (a antiga, em `Number`, dava 1,02); a tela e o servidor
 *    batem. Na exclusão com recálculo, o fechamento antigo (gravado na conta antiga) é refeito na conta antiga, e o
 *    novo, na exata.
 */
import { describe, it, expect } from 'vitest';
import * as app from '@/lib/fracaoExata';
import { calcularFechamentoConsumo } from '@/domain/suplementacao/fechamentoConsumo';

const servidor = await import('../../backend/src/shared/fracaoExata.js');
const cocho = await import('../../backend/src/modules/suplementacaoEventos/fechamentoCustoCocho.js');

describe('D-PROD-679 — fração exata', () => {
  const casos = [['1.005', 2], ['1.015', 2], ['-1.005', 2], ['0.1', 3], [2.675, 2], ['1e-7', 8], ['999999999999.995', 2], ['', 2], [null, 2], ['abc', 2]];
  for (const [v, casas] of casos) {
    it(`mesmo resultado no app e no servidor: ${String(v)} em ${casas} casas`, () => {
      const a = app.fracaoDe(v);
      const b = servidor.fracaoDe(v);
      expect(a === null ? null : app.textoF(a, casas)).toBe(b === null ? null : servidor.textoF(b, casas));
    });
  }
  it('o meio arredonda longe do zero; somas sem resíduo', () => {
    expect(app.textoF(/** @type {any} */ (app.fracaoDe('1.005')), 2)).toBe('1.01');
    expect(app.textoF(/** @type {any} */ (app.fracaoDe('-1.005')), 2)).toBe('-1.01');
    expect(app.arredF(app.somaF(/** @type {any} */ (app.fracaoDe(0.1)), /** @type {any} */ (app.fracaoDe(0.2))), 20)).toBe(0.3);
    expect(app.arredF(app.vezesF(/** @type {any} */ (app.fracaoDe('2.5')), /** @type {any} */ (app.fracaoDe('0.41'))), 2)).toBe(1.03);
  });
});

describe('D-PROD-679 — custo do cocho', () => {
  const evento = { total_cabecas_afetadas: 10, cabecas_nao_consomem: 0, quantidade_total_kg: 50 };
  it('2,5 kg a 0,41: 1,03 na exata (a antiga dava 1,02); a tela e o servidor batem', () => {
    const tela = calcularFechamentoConsumo({ evento, consumoTotalKg: 2.5, diasPeriodo: 6, custoUnitarioKg: 0.41 });
    const exato = cocho.custoDoFechamento({ evento, consumoTotalKg: 2.5, diasPeriodo: 6, custoUnitarioKg: 0.41 });
    const antigo = cocho.custoDoFechamentoLegado({ evento, consumoTotalKg: 2.5, diasPeriodo: 6, custoUnitarioKg: 0.41 });
    expect([tela.custo_total_periodo, exato.custo_total_periodo, antigo.custo_total_periodo]).toEqual([1.03, 1.03, 1.02]);
    expect(exato.custo_cab_dia).toBe(tela.custo_cab_dia);
  });

  it('recálculo: o fechamento gravado na conta antiga se refaz na antiga; o novo, na exata', () => {
    const d = { ponto_suplementacao_id: 'p', data_lancamento: '2027-06-01', movimentacao_estoque_id: 'm1', total_cabecas_afetadas: 10, quantidade_total_kg: 50, dias_periodo: 5, consumo_diario_grupo_kg: 0.5 };
    const fechar = (conta, custo) => ({ ...d, ...conta({ evento: d, consumoTotalKg: d.consumo_diario_grupo_kg * d.dias_periodo, diasPeriodo: d.dias_periodo, custoUnitarioKg: custo }) });
    const antigo = fechar(cocho.custoDoFechamentoLegado, 0.41);
    const novo = fechar(cocho.custoDoFechamento, 0.41);
    expect([antigo.custo_total_periodo, novo.custo_total_periodo]).toEqual([1.02, 1.03]);
    const mudou = new Map([['m1', { antes: 0.41, depois: 0.57 }]]);
    // 2,5 kg a 0,57 = 1,425: a antiga dá 1,42, a exata 1,43
    const rAntigo = cocho.recalcularCustosDosCochos([{ id: 'a', createdAt: '2027-06-01T10:00:00Z', dados: antigo }], mudou);
    const rNovo = cocho.recalcularCustosDosCochos([{ id: 'n', createdAt: '2027-06-01T10:00:00Z', dados: novo }], mudou);
    expect([rAntigo.recusa, rNovo.recusa]).toEqual([null, null]);
    const pela = (conta) => conta({ evento: d, consumoTotalKg: 2.5, diasPeriodo: 5, custoUnitarioKg: 0.57 });
    expect(rAntigo.patches[0].depois).toEqual(Object.fromEntries(Object.keys(rAntigo.patches[0].depois).map((k) => [k, pela(cocho.custoDoFechamentoLegado)[k]])));
    expect(rNovo.patches[0].depois).toEqual(Object.fromEntries(Object.keys(rNovo.patches[0].depois).map((k) => [k, pela(cocho.custoDoFechamento)[k]])));
    expect(pela(cocho.custoDoFechamentoLegado)).not.toEqual(pela(cocho.custoDoFechamento));
    // sem mudança de custo, nada é refeito (o antigo fica como foi gravado)
    expect(cocho.recalcularCustosDosCochos([{ id: 'a', createdAt: '2027-06-01T10:00:00Z', dados: antigo }], new Map()).patches).toEqual([]);
  });
});
