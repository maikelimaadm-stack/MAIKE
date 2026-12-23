import { describe, expect, it } from 'vitest';
import { prepararRegistro } from '../../compartilhado/makStudio/registro.js';
import { formularioDoRegistro } from '../../compartilhado/makStudio/tela.js';

const def = {
  formato: 1, tipo: 'modulo', nome: 'Visita', titulo: ['c_nome'],
  campos: [
    { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, { id: 'c_obs', tipo: 'texto_longo', rotulo: 'Observação' },
    { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'f_nome', tipo: 'texto_curto', rotulo: 'Item' }] },
  ],
};
const contexto = { hoje: '2026-12-23', agora: '2026-12-23T12:00:00.000Z' };
const naTela = (entrada) => Object.fromEntries(formularioDoRegistro(def, { entrada, contexto, acoes: ['visualizar', 'novo', 'editar'] }).secoes.flatMap((s) => s.grupos.flat()).map((c) => [c.id, c]));

describe('o texto que a pessoa está digitando fica como ela digitou', () => {
  it('o espaço e a linha nova do fim continuam na tela, no campo e no item', () => {
    const t = naTela({ c_nome: 'João ', c_obs: 'primeira linha\n', c_itens: [{ linha_id: 'l1', valores: { f_nome: 'Milho ' } }] });
    expect([t.c_nome.valor, t.c_obs.valor, t.c_itens.itens[0].campos[0].valor]).toEqual(['João ', 'primeira linha\n', 'Milho ']);
  });
  it('o que se grava vai sem o espaço do fim', () => {
    expect(prepararRegistro(def, { c_nome: 'João Silva ' }, contexto).valores.c_nome).toBe('João Silva');
  });
});
