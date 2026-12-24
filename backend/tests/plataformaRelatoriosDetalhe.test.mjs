/** Os registros por trás de uma linha do relatório (D-PROD-852): o motor puro, nos casos em que a linha não é só um texto. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { conferirRelatorio, documentoDoDetalhe, linhasDaLinha, montarRelatorio, relatorioVazio, semColunasVazias, soAsQueSaem } from '../../compartilhado/plataforma/relatorios/index.js';

const LONGO = 'campo_com_um_nome_bem_comprido_no_studio__outro_campo_comprido';
const existe = /** @type {any} */ ({
  fontes: { f: { nome: 'Movimentos', natureza: 'fato', data: 'dia', periodo_livre: true, campos: [
    { id: 'dia', nome: 'Data', tipo: 'data' }, { id: 'tipo', nome: 'Tipo', tipo: 'texto' }, { id: 'unidade', nome: 'Unidade', tipo: 'texto' }, { id: 'obs', nome: 'Observação', tipo: 'texto' },
    { id: 'parceiro_id', nome: 'Parceiro (código interno)', tipo: 'texto', interno: true }, { id: 'feito', nome: 'Feito', tipo: 'booleano' }, { id: 'vezes', nome: 'Vezes', tipo: 'inteiro' },
    { id: 'quantidade', nome: 'Quantidade', tipo: 'decimal', casas: 3, unidade_de: 'unidade' }, { id: 'medida', nome: 'Medida', tipo: 'decimal', casas: 2 }, { id: LONGO, nome: 'Comprido', tipo: 'decimal', casas: 2 },
  ] } }, indicadores: {},
});
const LINHAS = [
  { dia: '2027-01-02', tipo: 'Entrada', unidade: 'KG', obs: null, parceiro_id: 'ck1', feito: true, vezes: 1, quantidade: '100', medida: '10', [LONGO]: '1' },
  { dia: '2027-01-09', tipo: 'ENTRADA', unidade: 'KG', obs: '', parceiro_id: 'ck2', feito: false, vezes: 1, quantidade: '30', medida: '10.0', [LONGO]: '2' },
  { dia: '2027-02-02', tipo: 'Entrada', unidade: 'L', obs: null, parceiro_id: null, feito: null, vezes: 2, quantidade: '50', medida: null, [LONGO]: '4' },
  { dia: '2028-02-02', tipo: null, unidade: 'KG', obs: null, parceiro_id: 'ck1', feito: true, vezes: null, quantidade: '7', medida: '2.5', [LONGO]: '8' },
];
const SOMA = [{ id: 'q', nome: 'Quantidade', conta: 'soma', campo: 'quantidade' }, { id: 'n', nome: 'Registros', conta: 'contagem' }];
const doc = (grupos, colunas = SOMA, mais = {}) => ({ ...relatorioVazio('R'), fonte: 'f', grupos, colunas, ...mais });
const montar = (d, linhas = LINHAS) => { const c = conferirRelatorio(d, { existe }); assert.ok(c.ok, JSON.stringify(c.problemas)); return montarRelatorio(d, { linhas }, { existe, hoje: '2027-06-01' }); };
/** Cada linha abre os registros dela: o mesmo tanto e o mesmo total. */
const abrir = (d, l, r) => {
  const grupos = r.colunas.filter((c) => c.grupo).slice(0, l.tipo === 'subtotal' ? 1 : undefined);
  const dentro = Object.fromEntries(grupos.map((c) => [c.id, l.valores[c.id] ?? null]));
  const detalhe = documentoDoDetalhe(d, existe, dentro);
  const linhas = linhasDaLinha(d, dentro, LINHAS, existe);
  const pronto = semColunasVazias(montarRelatorio(detalhe, { linhas }, { existe, hoje: '2027-06-01' }));
  const colunaDe = (campo) => detalhe.colunas.find((c) => c.campo === campo)?.id;
  return { detalhe, pronto, linhas, total: (campo) => pronto.total?.valores[colunaDe(campo)], nomes: pronto.colunas.map((c) => c.nome) };
};

describe('registros de uma linha (D-PROD-852)', () => {
  test('texto, unidade, mês, ano, sim/não, inteiro e decimal: cada linha abre os seus, e juntas são todas', () => {
    const casos = [[{ campo: 'tipo' }, { campo: 'unidade' }], [{ campo: 'unidade' }, { campo: 'dia', por: 'mes' }], [{ campo: 'dia', por: 'ano' }, { campo: 'unidade' }], [{ campo: 'dia' }, { campo: 'unidade' }], [{ campo: 'feito' }, { campo: 'unidade' }], [{ campo: 'vezes' }, { campo: 'unidade' }], [{ campo: 'medida' }, { campo: 'unidade' }]];
    for (const grupos of casos) {
      const d = doc(grupos);
      const r = montar(d);
      let todas = 0;
      for (const l of r.linhas) {
        const a = abrir(d, l, r);
        assert.deepEqual([String(a.linhas.length), a.total('quantidade')], [String(l.valores.n), l.valores.q], JSON.stringify([grupos, l.valores]));
        todas += a.linhas.length;
      }
      assert.equal(todas, LINHAS.length, JSON.stringify(grupos));
    }
  });
  test('o subtotal da unidade é só dela', () => {
    const d = doc([{ campo: 'unidade' }, { campo: 'tipo' }], SOMA, { subtotais: true });
    const r = montar(d);
    const l = r.linhas.find((x) => x.tipo === 'subtotal' && x.valores.unidade === 'KG');
    assert.deepEqual([abrir(d, l, r).linhas.length, abrir(d, l, r).total('quantidade')], [3, l.valores.q]);
  });
  test('campo de nome comprido entra na janela, com o total; código interno e coluna vazia, não', () => {
    const d = doc([{ campo: 'tipo' }], [{ id: 'c', nome: 'Comprido', conta: 'soma', campo: LONGO }]);
    const r = montar(d);
    const a = abrir(d, r.linhas.find((l) => l.valores.tipo), r);
    assert.equal(a.total(LONGO), '7.00');
    assert.deepEqual(a.nomes.slice(0, 2), ['Data', 'Comprido']);
    assert.ok(!a.nomes.some((n) => /interno|Observação/.test(n)), a.nomes.join());
  });
  test('duas contas do mesmo campo: o total é a soma; e o campo que agrupa e soma também tem total', () => {
    const d = doc([{ campo: 'unidade' }], [{ id: 'm', nome: 'Média', conta: 'media', campo: 'medida' }, { id: 's', nome: 'Soma', conta: 'soma', campo: 'medida' }]);
    const r = montar(d);
    assert.equal(abrir(d, r.linhas.find((l) => l.valores.unidade === 'KG'), r).total('medida'), '22.50');
    const e = doc([{ campo: 'vezes' }], [{ id: 's', nome: 'Soma', conta: 'soma', campo: 'vezes' }]);
    const q = montar(e);
    assert.equal(abrir(e, q.linhas.find((l) => String(l.valores.vezes) === '1'), q).total('vezes'), '2');
  });
  test('na planilha, sai o que ela pode levar', () => {
    const d = doc([{ campo: 'tipo' }], SOMA.slice(1));
    const { detalhe } = abrir(d, montar(d).linhas[0], montar(d));
    const so = soAsQueSaem(detalhe, (c) => c !== 'dia');
    assert.ok(so.colunas.length && so.colunas.every((c) => c.campo !== 'dia'));
    assert.deepEqual(so.ordenar, []);
  });
  test('a linha que não é deste relatório é recusada', () => {
    for (const dentro of [{ outro: 'x' }, { tipo: 'Entrada', unidade: 'KG' }]) assert.throws(() => linhasDaLinha(doc([{ campo: 'tipo' }]), dentro, LINHAS, existe), /não é deste relatório/);
  });
});
