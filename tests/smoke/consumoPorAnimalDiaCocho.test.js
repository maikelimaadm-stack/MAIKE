/**
 * Cocho com gado que entra ou sai no meio do período: g/cab/dia, %PV e custo por cabeça/dia dividem pelo animal-dia das
 * passagens (cada cabeça conta só os dias em que esteve no pasto), no app e no servidor, e o recálculo do custo no
 * servidor sabe reproduzir o que foi gravado assim.
 */
import { describe, it, expect } from 'vitest';
import { calcularFechamentoDePeriodo } from '@/components/utils/consumoUtils';
import { recalcularCustosDosCochos } from '../../backend/src/modules/suplementacaoEventos/fechamentoCustoCocho.js';

const EVENTO = { id: 'ev', ponto_suplementacao_id: 'p', movimentacao_estoque_id: 'm1', data_lancamento: '2027-06-01', quantidade_total_kg: 19, sobra_kg: 0, total_cabecas_afetadas: 100, cabecas_nao_consomem: 0, base_consumo: 'G_CAB_DIA', consumo_esperado_g_cab_dia: 100, consumo_esperado_pv_kg: 10, peso_vivo_consumo_kg: 33000 };
const passagem = (id, cab, de, ate, consumo, extra = {}) => ({ id, suplementacao_evento_id: 'ev', posicao_id: 'p', cabecas_na_area: cab, peso_medio_lote_kg: 330, consumo_esperado_pv_lote_kg: cab / 10, passagem_chave: `l:${id}`, passagem_de: de, passagem_ate: ate, passagem_cabecas: cab, passagem_esperado_cab_dia_kg: 0.1, passagem_fator: 1, passagem_estimada: consumo !== null, passagem_consumo_kg: consumo, ...extra });
/** 100 cabeças; 90 saem no dia seguinte e 10 ficam os 10 dias; todas comem 100 g por dia: 9 + 10 = 19 kg. */
const SAIRAM = [passagem('a', 90, '2027-06-01', '2027-06-02', 9), passagem('b', 10, '2027-06-01', null, null)];
const fechar = (lotesDoEvento, extra = {}) =>
  calcularFechamentoDePeriodo({ evento: EVENTO, diasPeriodo: 10, sobraFinal: 0, sobraInicial: 0, custoUnitarioKg: 10, sobraInformada: true, sobraHerdada: {}, lotesDoEvento, alocacoes: [], ...extra });

describe('fechamento do cocho pelo animal-dia', () => {
  it('90 de 100 saem no dia seguinte: 100 g, 0,0303% PV e R$ 1,00 por cabeça/dia, de acordo com o farol', () => {
    const { fechamentoConsumo: f, patchEvento, patchesDeLote } = fechar(SAIRAM);
    expect(f).toMatchObject({ consumo_g_cab_dia: 100, consumo_real_pv_percentual: 0.0303, custo_cab_dia: 1, custo_total_periodo: 190, animal_dias_periodo: 190, farol_consumo: 'dentro', consumo_relacao_esperado: 1 });
    expect(patchEvento.animal_dias_periodo).toBe(190);
    expect(patchesDeLote.map((l) => l.patch.consumo_unitario_dia)).toEqual([0.1, 0.1]);
  });

  it('ninguém saiu: os números de sempre (cabeças × dias)', () => {
    const { fechamentoConsumo: f } = fechar([passagem('a', 100, '2027-06-01', null, null)]);
    expect(f).toMatchObject({ consumo_g_cab_dia: 19, consumo_real_pv_percentual: 0.0058, custo_cab_dia: 0.19, animal_dias_periodo: 1000 });
  });

  it('a categoria que não consome a formulação fica fora do divisor', () => {
    const naoConsome = passagem('c', 50, '2027-06-01', null, null, { passagem_esperado_cab_dia_kg: 0, consumo_esperado_pv_lote_kg: 0 });
    expect(fechar([...SAIRAM, naoConsome]).fechamentoConsumo).toMatchObject({ consumo_g_cab_dia: 100, custo_cab_dia: 1, animal_dias_periodo: 190 });
  });

  it('ciclo antigo, sem passagens: continua pelas cabeças do lançamento e não grava animal-dia', () => {
    const { patchEvento } = fechar([{ id: 'x', suplementacao_evento_id: 'ev', lote_id: 'l', cabecas_na_area: 100 }]);
    expect(patchEvento.custo_cab_dia).toBe(0.19);
    expect(patchEvento).not.toHaveProperty('animal_dias_periodo');
  });

  it('o custo novo da saída de estoque refaz o fechamento gravado pelo animal-dia, inclusive com dias de cocho vazio', () => {
    for (const vazioDias of [0, 3]) {
      const { patchEvento } = fechar(SAIRAM, { vazioDias });
      const dados = { ...EVENTO, ...patchEvento, base_ciclo_kg: 19, sobra_medida_fechamento_kg: 0 };
      const r = recalcularCustosDosCochos([{ id: 'ev', createdAt: '2027-06-01T10:00:00Z', dados }], new Map([['m1', { antes: 10, depois: 12 }]]));
      expect(r.recusa).toBeNull();
      expect(r.patches[0].depois).toMatchObject({ custo_unitario_kg: 12, custo_total_periodo: 228, custo_cab_dia: Number((228 / patchEvento.animal_dias_periodo).toFixed(4)) });
    }
  });
});
