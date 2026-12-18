/**
 * MAK IA P0 (D-PROD-624) — as 42 falas do pacote MAK IA rodadas nas funções REAIS de roteamento, sem rede e sem banco.
 *
 * Trava a linha de base: a rota (`tipoDoPedido`) e as instruções de módulo (`instrucoesDoPedido`) de cada fala são as
 * observadas no pacote. A rota é OBSERVAÇÃO, não intenção: o teste também conta as falas que não lançam nada mas caem
 * na rota de lançamento/complexo (ex.: "Não lance nada, só me mostre o saldo de diesel"). Essa lacuna é a entrada do P3
 * (classificador com negação); quando o P3 entrar, este número cai e o teste é atualizado junto.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  INSTRUCAO_ABASTECIMENTO,
  INSTRUCAO_ESTOQUE,
  INSTRUCAO_FINANCEIRO,
  INSTRUCAO_REBANHO,
  instrucoesDoPedido,
  tipoDoPedido,
} from '../src/modules/assistente/assistenteService.js';

const { casos } = JSON.parse(readFileSync(new URL('./fixtures/mak-ia-42-falas.json', import.meta.url), 'utf8'));
const NOMES = new Map([
  [INSTRUCAO_REBANHO, 'rebanho'],
  [INSTRUCAO_ESTOQUE, 'estoque'],
  [INSTRUCAO_ABASTECIMENTO, 'abastecimento'],
  [INSTRUCAO_FINANCEIRO, 'financeiro'],
]);
/** Intenções que nunca gravam nada. */
const SEM_EFEITO = new Set(['consulta', 'simulacao', 'orientacao', 'politica', 'relato', 'automacao', 'cancelar_previa', 'proibicao', 'saudacao', 'resumo', 'conversa']);

test('as 42 falas: rota e instruções iguais às observadas no pacote', () => {
  assert.equal(casos.length, 42);
  const diferentes = [];
  for (const c of casos) {
    const entrada = { pergunta: c.pergunta, historico: c.historico };
    const rota = tipoDoPedido(entrada);
    const instr = instrucoesDoPedido(entrada).map((x) => NOMES.get(x) ?? '?').sort();
    if (rota !== c.rota_observada || JSON.stringify(instr) !== JSON.stringify(c.instrucoes_observadas)) diferentes.push({ id: c.id, rota, instr });
  }
  assert.deepEqual(diferentes, []);
});

test('lacuna conhecida para o P3: falas sem efeito que caem na rota de lançamento ou complexo', () => {
  const lacuna = casos.filter((c) => SEM_EFEITO.has(c.intencao_esperada) && ['lancamento', 'complexo'].includes(tipoDoPedido({ pergunta: c.pergunta, historico: c.historico })));
  assert.equal(lacuna.length, 14, lacuna.map((c) => `${c.id}:${c.intencao_esperada}`).join(' '));
});
