/**
 * D-PROD-620 — MAK IA, etapa 4: a instrução do rebanho só vai quando o pedido é do rebanho ou é um lançamento.
 * Só texto, sem banco.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { INSTRUCAO_REBANHO, PROMPT_SISTEMA, pedidoDoRebanho, sistemaDoPedido } from '../src/modules/assistente/assistenteService.js';

describe('instrução do rebanho (D-PROD-620)', () => {
  test('as regras do rebanho saíram do prompt fixo e estão na instrução do rebanho', () => {
    for (const regra of [/Apartação \(curral\)/, /se JUNTA ao grupo da mesma categoria/, /Mudança de categoria: é feita no pasto onde os animais estão AGORA/, /D-PROD-612/]) {
      assert.match(INSTRUCAO_REBANHO, regra);
      assert.doesNotMatch(PROMPT_SISTEMA, regra);
    }
    assert.match(PROMPT_SISTEMA, /siga a instrução do rebanho/);
    assert.match(INSTRUCAO_REBANHO, /pasto_entendido/);
  });

  test('vai no lançamento, na apartação e na pergunta sobre o gado; não vai no oi nem no estoque', () => {
    const sim = ['transfere 20 bezerros do pasto 1 para o 2', 'quantas cabeças tem na invernada?', 'aparta o lote do curral', 'lança a saída de 3 sacos de sal'];
    const nao = ['oi', 'Quais pastos estão prontos?', 'Qual o saldo do sal mineral?'];
    for (const p of sim) assert.equal(pedidoDoRebanho({ pergunta: p }), true, p);
    for (const p of nao) assert.equal(pedidoDoRebanho({ pergunta: p }), false, p);
    // Resposta curta segue a conversa.
    assert.equal(pedidoDoRebanho({ pergunta: 'o de cima', historico: [{ papel: 'usuario', texto: 'qual o peso dos garrotes?' }] }), true);
  });

  test('o prompt fixo vem primeiro e não muda; a instrução do rebanho é um bloco à parte, com cache próprio', () => {
    const com = sistemaDoPedido({ pergunta: 'pesa os garrotes do pasto 3' });
    const sem = sistemaDoPedido({ pergunta: 'Qual o saldo do sal mineral?' });
    assert.equal(sem.length, 1);
    assert.equal(com.length, 2);
    assert.deepEqual(com[0], sem[0]);
    assert.equal(com[1].text, INSTRUCAO_REBANHO);
    assert.deepEqual(com[1].cache_control, { type: 'ephemeral' });
  });
});
