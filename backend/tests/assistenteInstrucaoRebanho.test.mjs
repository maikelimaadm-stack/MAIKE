/**
 * D-PROD-620 / D-PROD-621 — MAK IA, etapas 4 e 5: as instruções de rebanho, estoque, abastecimento e financeiro só vão
 * quando o pedido é do módulo. Só texto, sem banco.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  INSTRUCAO_ABASTECIMENTO,
  INSTRUCAO_ESTOQUE,
  INSTRUCAO_FINANCEIRO,
  INSTRUCAO_REBANHO,
  PROMPT_SISTEMA,
  instrucoesDoPedido,
  pedidoDoRebanho,
  sistemaDoPedido,
} from '../src/modules/assistente/assistenteService.js';

describe('instruções de módulo (D-PROD-620, D-PROD-621)', () => {
  test('as regras de cada módulo saíram do prompt fixo e estão na instrução dele', () => {
    for (const regra of [/Apartação \(curral\)/, /se JUNTA ao grupo da mesma categoria/, /Mudança de categoria: é feita no pasto onde os animais estão AGORA/, /D-PROD-612/]) {
      assert.match(INSTRUCAO_REBANHO, regra);
      assert.doesNotMatch(PROMPT_SISTEMA, regra);
    }
    assert.match(INSTRUCAO_REBANHO, /pasto_entendido/);
    assert.match(INSTRUCAO_FINANCEIRO, /financeiro\.criar grava só o RASCUNHO/);
    assert.doesNotMatch(PROMPT_SISTEMA, /financeiro\.criar grava só o RASCUNHO/);
    assert.match(INSTRUCAO_ESTOQUE, /Nunca dê entrada duas vezes/);
    assert.match(INSTRUCAO_ABASTECIMENTO, /abastecimento\.opcoes_formulario\.consultar/);
    assert.match(PROMPT_SISTEMA, /siga a instrução do módulo/);
  });

  test('cada pedido leva só a instrução do seu módulo; o oi não leva nenhuma', () => {
    const casos = [
      ['oi', []],
      ['Quais pastos estão prontos?', []],
      ['transfere 20 bezerros do pasto 1 para o 2', [INSTRUCAO_REBANHO]],
      ['quantas cabeças tem na invernada?', [INSTRUCAO_REBANHO]],
      ['aparta o lote do curral', [INSTRUCAO_REBANHO]],
      ['Qual o saldo do sal mineral?', [INSTRUCAO_ESTOQUE]],
      ['abasteci o trator com 80 litros de diesel', [INSTRUCAO_ABASTECIMENTO]],
      ['paguei o boleto da energia', [INSTRUCAO_FINANCEIRO]],
    ];
    for (const [pergunta, esperado] of casos) assert.deepEqual(instrucoesDoPedido({ pergunta }), esperado, pergunta);
    // Lançamento sem assunto reconhecido leva todas, na ordem fixa.
    assert.deepEqual(instrucoesDoPedido({ pergunta: 'lança aquilo' }), [INSTRUCAO_REBANHO, INSTRUCAO_ESTOQUE, INSTRUCAO_ABASTECIMENTO, INSTRUCAO_FINANCEIRO]);
    // Resposta curta segue a conversa.
    assert.equal(pedidoDoRebanho({ pergunta: 'o de cima', historico: [{ papel: 'usuario', texto: 'qual o peso dos garrotes?' }] }), true);
    assert.equal(pedidoDoRebanho({ pergunta: 'Qual o saldo do sal mineral?' }), false);
  });

  test('o prompt fixo vem primeiro e não muda; as instruções vêm depois, com um só ponto de cache no fim', () => {
    const sem = sistemaDoPedido({ pergunta: 'oi' });
    const um = sistemaDoPedido({ pergunta: 'pesa os garrotes do pasto 3' });
    const dois = sistemaDoPedido({ pergunta: 'tira 3 sacos de sal do depósito e manda os garrotes do pasto 3 para o 6' });
    assert.equal(sem.length, 1);
    assert.equal(um.length, 2);
    assert.deepEqual(um[0], sem[0]);
    assert.equal(um[1].text, INSTRUCAO_REBANHO);
    assert.deepEqual(um[1].cache_control, { type: 'ephemeral' });
    assert.deepEqual(dois.map((b) => b.text).slice(1), [INSTRUCAO_REBANHO, INSTRUCAO_ESTOQUE]);
    assert.equal(dois[1].cache_control, undefined);
    assert.deepEqual(dois[2].cache_control, { type: 'ephemeral' });
  });
});
