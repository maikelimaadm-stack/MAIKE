/**
 * MAK IA — conferência do rebanho antes do cartão (D-PROD-607). Pura: sem banco.
 *
 * Caso real da apartação: o chat mandava como categoria atual o nome do CADASTRO ("BEZERRO 09 A 12 MESES"), mas o
 * grupo do pasto é chaveado pela categoria OFICIAL ("Bezerro 0 a 12 meses") e o servidor recusava com "saldo
 * insuficiente na categoria nesta área". Aqui a conferência acerta o corpo pela mesma regra e recusa, dizendo o que
 * o pasto tem, quando não fecha.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { ajustarCorpoRebanho, descreverPasto } from '../src/modules/assistente/assistenteRebanho.js';

const BEZ_CAD = { id: 'cad-bez', nome: 'BEZERRO 09 A 12 MESES', sexo: 'Macho', idade_minima_meses: 9, idade_maxima_meses: 12 };
const GAR_CAD = { id: 'cad-gar', nome: 'GARROTE 13 A 24 MESES', sexo: 'Macho', idade_minima_meses: 13, idade_maxima_meses: 24 };
const BOI_CAD = { id: 'cad-boi', nome: 'BOI + 36 MESES', sexo: 'Macho', idade_minima_meses: 37, idade_maxima_meses: null };
const cadastros = [BEZ_CAD, GAR_CAD, BOI_CAD];

const grupo = (id, cad, oficial, saldo) => ({ id, nome: `PASTO · ${oficial}`, categoria: oficial, categoria_manejo_id: cad.id, categoria_manejo_nome: cad.nome, sexo: 'Macho', saldo });
const BEZERROS = grupo('g-bez', BEZ_CAD, 'Bezerro 0 a 12 meses', 106);
const GARROTES = grupo('g-gar', GAR_CAD, 'Garrote 13 a 24 meses', 27);
const grupos = [BEZERROS, GARROTES];

describe('MAK IA — conferência do rebanho (D-PROD-607)', () => {
  test('mudança com o nome do cadastro vira a categoria oficial do grupo, com o cadastro e o grupo selecionado', () => {
    const corpo = { area_id: 'km08a', data_movimentacao: '2026-12-16', linhas: [{ lote_id: 'g-bez', categoria_atual: 'BEZERRO 09 A 12 MESES', categoria_nova: 'GARROTE 13 A 24 MESES', quantidade: 10, peso_medio_kg: 305 }] };
    const r = ajustarCorpoRebanho('rebanho.mudanca_categoria.confirmar', corpo, { grupos, cadastros });
    assert.deepEqual(r.lotes_selecionados, ['g-bez']);
    assert.deepEqual(r.linhas[0], {
      lote_id: 'g-bez', categoria_atual: 'Bezerro 0 a 12 meses', categoria_nova: 'Garrote 13 a 24 meses',
      categoria_manejo_id_atual: 'cad-bez', categoria_manejo_id_novo: 'cad-gar', quantidade: 10, peso_medio_kg: 305,
    });
    assert.equal(corpo.linhas[0].categoria_atual, 'BEZERRO 09 A 12 MESES', 'o corpo da IA não é mexido');
  });

  test('sem lote_id, acha o grupo pelo nome do cadastro ou pela oficial', () => {
    for (const atual of ['BEZERRO 09 A 12 MESES', 'Bezerro 0 a 12 meses', 'bezerro 0 a 12 meses']) {
      const r = ajustarCorpoRebanho('rebanho.mudanca_categoria.confirmar', { area_id: 'a', data_movimentacao: '2026-12-16', linhas: [{ categoria_atual: atual, categoria_nova: 'Garrote 13 a 24 meses', quantidade: 86 }] }, { grupos, cadastros });
      assert.equal(r.linhas[0].categoria_atual, 'Bezerro 0 a 12 meses', atual);
      assert.equal(r.linhas[0].categoria_manejo_id_novo, 'cad-gar');
    }
  });

  test('saldo curto ou grupo de outro pasto: recusa dizendo o que o pasto tem na data', () => {
    assert.throws(
      () => ajustarCorpoRebanho('rebanho.mudanca_categoria.confirmar', { area_id: 'a', data_movimentacao: '2026-12-16', linhas: [{ lote_id: 'g-bez', categoria_atual: 'x', categoria_nova: 'GARROTE 13 A 24 MESES', quantidade: 200 }] }, { grupos, cadastros }),
      /tem só 106 cab.*BEZERRO 09 A 12 MESES \(Bezerro 0 a 12 meses\) 106 cab/,
    );
    assert.throws(
      () => ajustarCorpoRebanho('rebanho.mudanca_categoria.confirmar', { area_id: 'a', data_movimentacao: '2026-12-16', linhas: [{ lote_id: 'outro-pasto', categoria_atual: 'x', categoria_nova: 'GARROTE 13 A 24 MESES', quantidade: 1 }] }, { grupos, cadastros }),
      /não está neste pasto/,
    );
    assert.throws(
      () => ajustarCorpoRebanho('rebanho.mudanca_categoria.confirmar', { area_id: 'a', data_movimentacao: '2026-12-16', linhas: [{ categoria_atual: 'VACA', categoria_nova: 'GARROTE 13 A 24 MESES', quantidade: 1 }] }, { grupos, cadastros }),
      /não achei VACA/,
    );
  });

  test('categoria nova que já é a do grupo ou fora do cadastro é recusada', () => {
    assert.throws(
      () => ajustarCorpoRebanho('rebanho.mudanca_categoria.confirmar', { area_id: 'a', data_movimentacao: '2026-12-16', linhas: [{ lote_id: 'g-gar', categoria_atual: 'x', categoria_nova: 'GARROTE 13 A 24 MESES', quantidade: 1 }] }, { grupos, cadastros }),
      /já está na categoria/,
    );
    assert.throws(
      () => ajustarCorpoRebanho('rebanho.mudanca_categoria.confirmar', { area_id: 'a', data_movimentacao: '2026-12-16', linhas: [{ lote_id: 'g-bez', categoria_atual: 'x', categoria_nova: 'NOVILHA PRECOCE', quantidade: 1 }] }, { grupos, cadastros }),
      /não achei a categoria NOVILHA PRECOCE/,
    );
  });

  test('pesagem: o grupo tem de estar no pasto com cabeças; a categoria vira a oficial do grupo', () => {
    const r = ajustarCorpoRebanho('rebanho.pesagem.confirmar', { area_id: 'a', data_movimentacao: '2026-12-16', linhas: [{ lote_id: 'g-gar', categoria: 'GARROTE 13 A 24 MESES', peso_medio_kg: 305 }] }, { grupos, cadastros: [] });
    assert.equal(r.linhas[0].categoria, 'Garrote 13 a 24 meses');
    assert.throws(() => ajustarCorpoRebanho('rebanho.pesagem.confirmar', { linhas: [{ lote_id: 'g-x', peso_medio_kg: 1 }] }, { grupos, cadastros: [] }), /não está neste pasto/);
    assert.throws(() => ajustarCorpoRebanho('rebanho.pesagem.confirmar', { linhas: [{ lote_id: 'g-bez', peso_medio_kg: 1 }] }, { grupos: [{ ...BEZERROS, saldo: 0 }], cadastros: [] }), /não tinha cabeças/);
  });

  test('morte e abate: o nome do cadastro vira a oficial; saldo curto é recusado', () => {
    const r = ajustarCorpoRebanho('rebanho.morte.confirmar', { linhas: [{ categoria: 'BEZERRO 09 A 12 MESES', quantidade: 1, causa_morte: 'Outra' }] }, { grupos, cadastros: [] });
    assert.equal(r.linhas[0].categoria, 'Bezerro 0 a 12 meses');
    assert.throws(() => ajustarCorpoRebanho('rebanho.abate.confirmar', { linhas: [{ categoria: 'Garrote 13 a 24 meses', quantidade: 28 }] }, { grupos, cadastros: [] }), /tem só 27/);
  });

  test('transferência: item pela categoria vira o grupo da origem; saldo somado por grupo; corpo só com o que a rota aceita', () => {
    const corpo = { area_origem_id: 'curral', area_destino_id: 'km14', data_movimentacao: '2026-12-16', itens: [{ categoria: 'BEZERRO 09 A 12 MESES', quantidade: 74 }, { posicao_id: 'g-gar', quantidade: 4 }] };
    const r = ajustarCorpoRebanho('rebanho.transferencia.confirmar', corpo, { grupos, cadastros });
    assert.deepEqual(r, { area_destino_id: 'km14', data_movimentacao: '2026-12-16', itens: [{ posicao_id: 'g-bez', quantidade: 74 }, { posicao_id: 'g-gar', quantidade: 4 }] });
    assert.equal(corpo.area_origem_id, 'curral', 'não mexe no pedido');
    assert.throws(() => ajustarCorpoRebanho('rebanho.transferencia.confirmar', { itens: [{ categoria: 'bezerro 0 a 12 meses', quantidade: 100 }, { categoria: 'BEZERRO 09 A 12 MESES', quantidade: 7 }] }, { grupos, cadastros }), /tem só 106 .*pede 107/);
    assert.throws(() => ajustarCorpoRebanho('rebanho.transferencia.confirmar', { itens: [{ categoria: 'BOI + 36 MESES', quantidade: 1 }] }, { grupos, cadastros }), /não achei BOI \+ 36 MESES/);
    const dois = [...grupos, { ...BEZERROS, id: 'g-bez2', nome: 'PASTO · Bezerro · KM', saldo: 5 }];
    assert.throws(() => ajustarCorpoRebanho('rebanho.transferencia.confirmar', { itens: [{ categoria: 'BEZERRO 09 A 12 MESES', quantidade: 1 }] }, { grupos: dois, cadastros }), /mais de um grupo/);
  });

  test('pesagem pela categoria acha o grupo do pasto', () => {
    const r = ajustarCorpoRebanho('rebanho.pesagem.confirmar', { linhas: [{ categoria: 'GARROTE 13 A 24 MESES', peso_medio_kg: '310' }] }, { grupos, cadastros: [] });
    assert.deepEqual(r.linhas[0], { categoria: 'Garrote 13 a 24 meses', lote_id: 'g-gar', peso_medio_kg: '310' });
  });

  test('outras operações passam como vieram; pasto vazio é dito', () => {
    const corpo = { linhas: [{ sexo: 'Macho', quantidade: 1 }] };
    assert.equal(ajustarCorpoRebanho('rebanho.nascimento.confirmar', corpo, { grupos, cadastros }), corpo);
    assert.equal(descreverPasto([]), 'o pasto não tem cabeças nessa data');
  });
});
