/** D-PROD-830 — o cartão da conversa, na tela do MAK Studio, diz o que é de verdade e o que é só simulado nesta conta. */
import { describe, expect, it } from 'vitest';
import { cartaoDaProposta, nomeDoEfeito } from '@/domain/makStudio/textosDoStudio';

const modulo = { formato: 1, tipo: 'modulo', nome: 'Saída de madeira', campos: [], integracoes: [{ id: 'i_1', tipo: 'estoque.saida' }, { id: 'i_2', tipo: 'financeiro.receita' }] };
const linhas = (ligados) => { const { linhas: l } = cartaoDaProposta({ modulo, aplicativo: null, base: null, falta: [], ligados }); return ['estoque.saida', 'financeiro.receita'].map((tipo) => l.find((x) => x.rotulo === nomeDoEfeito(tipo))?.valor); };

describe('cartão da conversa', () => {
  it('segue o que o servidor já deixa pronto; sem saber, não afirma', () => {
    const [PRONTA, SIMULADA] = ['Fica pronta para alguém confirmar', 'Só simulada'];
    expect(linhas(['estoque.saida'])).toEqual([PRONTA, SIMULADA]);
    expect(linhas(['estoque.saida', 'financeiro.receita'])).toEqual([PRONTA, PRONTA]);
    expect(linhas([])).toEqual([SIMULADA, SIMULADA]);
    for (const l of linhas(null)) expect(l).toMatch(/Ao salvar, o sistema diz/);
  });
});
