/**
 * D-PROD-619 — MAK IA: nome falado → cadastro. Só texto, sem banco.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { formaDoNome, melhoresNomes, notaDoNome, numerosEmAlgarismos } from '../src/modules/assistente/assistenteNomes.js';

const PASTOS = ['Pasto 3', 'Pasto 13', 'Pasto 03 Córrego', 'Invernada do Córrego', 'Piquete 23', 'Maternidade', 'Lote Garrotes 1'].map((nome) => ({ nome }));
const nomes = (dito) => melhoresNomes(dito, PASTOS).map((x) => x.nome);

describe('nome falado (D-PROD-619)', () => {
  test('números falados viram algarismos', () => {
    assert.equal(numerosEmAlgarismos('pasto vinte e tres'), 'pasto 23');
    assert.equal(numerosEmAlgarismos('lote um e lote dois'), 'lote 1 e lote 2');
    assert.equal(numerosEmAlgarismos('cento e vinte cabecas'), '120 cabecas');
    assert.equal(formaDoNome('Pasto Nº 03'), 'pasto 3');
  });

  test('acha o cadastro mesmo com erro de transcrição', () => {
    assert.equal(nomes('pasto três')[0], 'Pasto 3');
    assert.equal(nomes('pasto treze')[0], 'Pasto 13');
    assert.deepEqual(nomes('invernada do corego'), ['Invernada do Córrego']);
    assert.deepEqual(nomes('piquete vinte e três'), ['Piquete 23']);
    assert.deepEqual(nomes('maternidad'), ['Maternidade']);
    assert.equal(nomes('lote garrote um')[0], 'Lote Garrotes 1');
  });

  test('número diferente nunca casa', () => {
    assert.equal(notaDoNome(formaDoNome('pasto 3'), formaDoNome('Pasto 13')), 0);
    assert.equal(notaDoNome(formaDoNome('pasto 4'), formaDoNome('Pasto')), 0);
    assert.deepEqual(nomes('pasto quarenta'), []);
  });

  test('nome sem nada parecido não volta', () => {
    assert.deepEqual(nomes('curral de manejo'), []);
  });
});
