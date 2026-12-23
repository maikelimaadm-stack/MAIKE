/**
 * Editar uma saída ou transferência parte do que foi gravado: os lotes, a unidade digitada e a observação. Regras puras da
 * tela (o servidor repete as da saída; ver `backend/tests/estoqueEdicaoMantemLote.test.mjs`).
 */
import { describe, expect, it } from 'vitest';
import { dadosDaTransferenciaVarios, formularioDaEdicaoDaTransferencia, formularioDaTransferencia, lotesNaQuantidade } from '@/lib/estoqueEntradasRegras';
import { devolvidosDaEdicao, escolhaDosGravados, fatiasMantidas, mantemOsLotesGravados } from '@/lib/estoqueLotesRegras';
import { formularioDaCopiaDaSaida, formularioDaSaida, linhaVaziaSaida, montarCorpoEdicaoSaida } from '@/lib/estoqueSaidasRegras';
import { comDevolvidos } from '@/components/estoque/CampoLotes';

const fatia = (lote_id, quantidade, extra = {}) => ({ lote_id, lote_fabricante: lote_id.toUpperCase(), data_validade: null, quantidade, ...extra });
const lote = (id, quantidade_disponivel, extra = {}) => ({ id, lote_fabricante: id.toUpperCase(), data_validade: null, quantidade_disponivel, vencido: false, ...extra });
const itemDaSaida = (id, quantidade, lotes, extra = {}) => ({
  id, produto_id: 'p1', produto_nome: 'Vacina', local_estoque_id: 'd1', local_estoque_nome: 'Galpão', unidade: 'UN', unidade_estoque: 'UN', quantidade, fator_kg: '1.0000', controla_lote: true, lotes, ...extra,
});
const SAIDA = { id: 's1', versao: 1, motivo_id: 'm1', motivo_nome: 'Perda', data_saida: '2026-11-12', documento_numero: 'NF 1', observacao: 'x', itens: [itemDaSaida('i1', '10.0000', [fatia('b', '10.0000')]), itemDaSaida('i2', '4.0000', [fatia('c', '4.0000')])] };
const corpo = (form) => montarCorpoEdicaoSaida('e1', form, { versao: 1, motivoEdicao: 'teste' }, 'op').itens;

describe('saída', () => {
  it('a linha segue nos lotes gravados até a pessoa escolher outros, trocar o produto ou o depósito', () => {
    const form = formularioDaSaida(SAIDA);
    const [l] = form.itens;
    expect(mantemOsLotesGravados(l)).toBe(true);
    expect(mantemOsLotesGravados({ ...l, lotes: [{ id: 'a', quantidade: '10' }] })).toBe(false);
    expect(mantemOsLotesGravados({ ...l, deposito: { id: 'd2', rotulo: 'Outro' } })).toBe(false);
    expect(mantemOsLotesGravados({ ...l, produto: { ...l.produto, id: 'p2' } })).toBe(false);
  });

  it('o corpo diz a linha gravada de cada item (null na nova) e só leva `lotes` com escolha; produto sem lote fica como era', () => {
    const form = formularioDaSaida(SAIDA);
    const nova = { ...linhaVaziaSaida(), produto: form.itens[0].produto, deposito: form.itens[0].deposito, unidade: 'UN', quantidade: '1' };
    const itens = corpo({ ...form, itens: [form.itens[1], nova] });
    expect(itens.map((i) => [i.item_id, i.lotes])).toEqual([['i2', undefined], [null, undefined]]);
    const semLote = formularioDaSaida({ ...SAIDA, itens: [itemDaSaida('i1', '10.0000', [], { controla_lote: false })] });
    expect(corpo(semLote)).toEqual([{ produto_id: 'p1', local_estoque_id: 'd1', unidade: 'UN', quantidade: '10' }]);
  });

  it('duplicar não leva os lotes nem a ligação com a original', () => {
    const copia = formularioDaCopiaDaSaida(SAIDA, '2026-12-01');
    expect([copia.data_saida, copia.documento_numero, copia.observacao, copia.gravadas]).toEqual(['2026-12-01', '', 'x', undefined]);
    expect(copia.itens.every((l) => l.gravada === undefined && l.produto.controla_lote)).toBe(true);
    expect(devolvidosDaEdicao(copia, 0)).toBeNull();
  });

  it('os lotes mantidos seguem a quantidade: corta do fim, aumenta no mesmo lote e completa pelo que vence primeiro', () => {
    const lotes = [lote('a', '100'), lote('b', '20')];
    const gravados = [fatia('b', '10.0000')];
    expect(fatiasMantidas(gravados, 4, lotes)).toEqual([{ id: 'b', quantidade: 4 }]);
    expect(fatiasMantidas(gravados, 12, lotes)).toEqual([{ id: 'b', quantidade: 12 }]);
    expect(fatiasMantidas(gravados, 25, lotes)).toEqual([{ id: 'b', quantidade: 20 }, { id: 'a', quantidade: 5 }]);
  });
});

describe('o que volta ao saldo na edição', () => {
  it('é tudo que o documento tirou do mesmo produto e depósito, menos o que as outras linhas usam', () => {
    const form = formularioDaSaida(SAIDA);
    const ids = (k, f = form) => devolvidosDaEdicao(f, k).map((x) => [x.lote_id, x.quantidade]);
    expect(ids(0)).toEqual([['b', 10], ['c', 0]]);
    expect(ids(1)).toEqual([['b', 0], ['c', 4]]);
    // Tirou a segunda linha: o lote dela fica livre para a primeira.
    expect(ids(0, { ...form, itens: [form.itens[0]] })).toEqual([['b', 10], ['c', 4]]);
  });

  it('o lote que a linha esgotou volta com o nome e na ordem do vencimento', () => {
    const lista = [lote('a', '5.0000', { data_validade: '2027-01-01' }), lote('z', '5.0000')];
    const r = comDevolvidos(lista, [fatia('m', '3.0000', { data_validade: '2026-05-01' }), fatia('n', '2.0000', { data_validade: '2027-06-01' })], '2026-11-20');
    expect(r.map((l) => [l.lote_fabricante, l.vencido])).toEqual([['M', true], ['A', false], ['N', false], ['Z', false]]);
  });
});

describe('transferência', () => {
  const SACO = { id: 'u1', sigla: 'SACO', operacao: 'MULTIPLICA', fator: '25.000000', ativa: true };
  const MOV = {
    id: 't1', produto_id: 'p1', produto_nome: 'Ração', produto_unidade_estoque: 'KG', produto_controla_lote: true, quantidade: '250.0000', unidade: 'KG', unidade_lancamento: 'SACO', quantidade_lancamento: '10.0000',
    fator_lancamento: '25.0000', produto_unidades_conversao: [SACO], observacao: 'para o curral', local_origem_id: 'd1', local_origem: 'A', local_destino_id: 'd2', local_destino: 'B',
    lotes: [fatia('a', '100.0000'), fatia('b', '150.0000')],
  };

  it('editar abre com a unidade digitada, a observação e os lotes; o comando leva os três', () => {
    const form = formularioDaEdicaoDaTransferencia(MOV, '2026-11-15');
    expect([form.itens[0].quantidade, form.itens[0].unidade, form.observacao]).toEqual(['10', 'SACO', 'para o curral']);
    const d = dadosDaTransferenciaVarios(form, 'op');
    expect(d.observacao).toBe('para o curral');
    expect(d.itens[0]).toMatchObject({ quantidade: 250, unidade_lancamento: 'SACO', quantidade_lancamento: '10', lotes: [{ estoque_lote_nota_id: 'a', quantidade: '100' }, { estoque_lote_nota_id: 'b', quantidade: '150' }] });
    expect(devolvidosDaEdicao(form, 0).map((f) => [f.lote_id, f.quantidade])).toEqual([['a', 100], ['b', 150]]);
  });

  it('se a conversão mudou no cadastro ou saiu dele, abre na unidade de estoque com a quantidade gravada', () => {
    for (const unidades of [[{ ...SACO, fator: '30.000000' }], [], undefined]) {
      const [l] = formularioDaTransferencia({ ...MOV, produto_unidades_conversao: unidades }, '2026-11-15').itens;
      expect([l.quantidade, l.unidade]).toEqual(['250', '']);
    }
  });

  it('os lotes acompanham a quantidade só enquanto a pessoa não mexe neles; origem trocada não devolve nada', () => {
    const form = formularioDaEdicaoDaTransferencia(MOV, '2026-11-15');
    const [l] = form.itens;
    expect(lotesNaQuantidade({ ...l, quantidade: '4' }).lotes).toEqual([{ id: 'a', quantidade: '100' }]);
    expect(lotesNaQuantidade({ ...l, quantidade: '12' }).lotes).toEqual([{ id: 'a', quantidade: '100' }, { id: 'b', quantidade: '200' }]);
    expect(lotesNaQuantidade({ ...l, quantidade: '' })).toEqual({});
    expect(lotesNaQuantidade({ ...l, quantidade: '4', lotes: [{ id: 'b', quantidade: '250' }] })).toEqual({});
    expect(lotesNaQuantidade({ ...l, quantidade: '4', lotes: null })).toEqual({});
    expect(devolvidosDaEdicao({ ...form, origem: { id: 'd9', rotulo: 'Outro' } }, 0)).toBeNull();
    expect(escolhaDosGravados([], 10)).toEqual([]);
  });

  it('duplicar não leva os lotes; a transferência de produto sem lote abre sem escolha', () => {
    expect(formularioDaTransferencia(MOV, '2026-12-01').itens[0].lotes).toBeNull();
    expect(formularioDaEdicaoDaTransferencia({ ...MOV, produto_controla_lote: false }, '2026-11-15').itens[0].lotes).toBeNull();
  });
});
