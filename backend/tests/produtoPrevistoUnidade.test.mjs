/**
 * A unidade da dose do produto previsto no planejamento (escolhida em lista, como no lançamento). Sem banco: a
 * transação é falsa e só devolve os produtos. A de estoque grava a do cadastro; a conversão ativa com uso em saída
 * grava a sigla; sem unidade, a de sempre; a desconhecida é recusada dizendo a etapa e a linha.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { conferirProdutosPrevistos } from '../src/modules/processosArea/processoAreaService.js';

const CONVERSAO_SC = { id: 'c1', sigla: 'SC', operacao: 'MULTIPLICA', fator: '50', uso_compra: true, uso_venda: true, ativa: true, excluido_em: null };
const PRODUTOS = [
  { id: 'p1', empresa_id: 'e1', nome_produto: 'UREIA', unidade_principal_estoque: 'KG', peso_por_saco_kg: null, ativo: true, unidadesConversao: [CONVERSAO_SC] },
  { id: 'p2', empresa_id: 'e1', nome_produto: 'SAL', unidade_principal_estoque: 'SACO', peso_por_saco_kg: '25', ativo: true, unidadesConversao: [] },
];
const tx = { produto: { findMany: async () => PRODUTOS } };
const ETAPA = { ordem: 2, id: 'pe1', pede_produto: true };
const conferir = (linhas, gravados = []) => conferirProdutosPrevistos(/** @type {any} */ (tx), 'c1', 'e1', ETAPA, linhas, gravados);

describe('produto previsto — unidade da dose', () => {
  test('sem unidade: a do cadastro (como antes)', async () => {
    const [l] = await conferir([{ produto_id: 'p1', dose_por_ha: '2' }]);
    assert.equal(l.unidade, 'KG');
  });

  test('a conversão ativa com uso em saída grava a sigla', async () => {
    const [l] = await conferir([{ produto_id: 'p1', dose_por_ha: '2', unidade: 'sc' }]);
    assert.equal(l.unidade, 'SC');
  });

  test('a de estoque efetiva (KG de um produto em SACO legado) grava a do cadastro: dose na unidade de estoque', async () => {
    const [l] = await conferir([{ produto_id: 'p2', dose_por_ha: '2', unidade: 'KG' }]);
    assert.equal(l.unidade, 'SACO');
  });

  test('a mesma unidade já gravada fica', async () => {
    const [l] = await conferir([{ produto_id: 'p1', dose_por_ha: '2', unidade: 'BAG' }], [{ produto_id: 'p1', produto_nome: 'UREIA', unidade: 'BAG' }]);
    assert.equal(l.unidade, 'BAG');
  });

  test('a unidade fora do cadastro é recusada (diz a etapa e a linha)', async () => {
    await assert.rejects(
      () => conferir([{ produto_id: 'p1', dose_por_ha: '2', unidade: 'BAG' }]),
      (e) => e.code === 'PROCESSO_AREA_INVALIDO' && e.details?.reason === 'unidade_nao_cadastrada' && e.details?.indice === 0 && e.details?.etapa === 2 && /^etapa 2: /.test(e.message),
    );
  });

  test('KG num produto em litros é recusado', async () => {
    const litros = [{ id: 'p3', empresa_id: 'e1', nome_produto: 'HERBICIDA', unidade_principal_estoque: 'L', ativo: true, unidadesConversao: [] }];
    const txL = { produto: { findMany: async () => litros } };
    await assert.rejects(
      () => conferirProdutosPrevistos(/** @type {any} */ (txL), 'c1', 'e1', ETAPA, [{ produto_id: 'p3', dose_por_ha: '1', unidade: 'KG' }]),
      (e) => e.details?.reason === 'unidade_incompativel',
    );
  });
});
