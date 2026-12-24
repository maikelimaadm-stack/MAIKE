/** D-PROD-819 — o que a prova final do MAK Studio achou nos dados que os módulos entregam. */
import { describe, expect, it } from 'vitest';
import { textoDeLinha } from '@/components/cadastro/base1/B1MenuDeEscolha';
import { fonteDoModulo } from '../../compartilhado/makStudio/fonte.js';

const colunas = (campos) => fonteDoModulo({ id: 'mod_pragas', versao: 1, documento: { formato: 1, tipo: 'modulo', nome: 'Controle de pragas', titulo: [], campos } }, null).campos.filter((c) => c.id.startsWith('c_'));
const nomes = (campos) => Object.fromEntries(colunas(campos).map((c) => [c.id, c.nome]));

describe('a unidade nos relatórios, painéis e automações', () => {
  it('a quantidade em L ou em sacas diz de quê no nome; a que o sistema já mede, ou já diz, fica como está', () => {
    expect(nomes([
      { id: 'c_dose', tipo: 'quantidade', rotulo: 'Quantidade', unidade: 'L' },
      { id: 'c_sacas', tipo: 'quantidade', rotulo: 'Colhido (Sacas)', unidade: 'sacas' },
      { id: 'c_livre', tipo: 'quantidade', rotulo: 'Quantos' },
      { id: 'c_volume', tipo: 'volume', rotulo: 'Volume', unidade: 'm³' },
    ])).toEqual({ c_dose: 'Quantidade (L)', c_sacas: 'Colhido (Sacas)', c_livre: 'Quantos', c_volume: 'Volume' });
  });
  it('no celular a unidade entre parênteses não vira minúscula, e o nome em maiúsculas continua ficando manso', () => {
    expect(['Quantidade (L)', 'TRATOR DE PNEUS (KG)', 'SETOR (NORTE)'].map(textoDeLinha)).toEqual(['Quantidade (L)', 'Trator de Pneus (KG)', 'Setor (norte)']);
  });
  it('horímetro, km e percentual saem marcados como leitura: ninguém soma o horímetro de dois dias', () => {
    const campos = ['horimetro', 'quilometragem', 'percentual', 'quantidade'].map((tipo) => ({ id: `c_${tipo}`, tipo, rotulo: tipo }));
    expect(colunas(campos).filter((c) => c.leitura).map((c) => c.id)).toEqual(['c_horimetro', 'c_quilometragem', 'c_percentual']);
  });
});
