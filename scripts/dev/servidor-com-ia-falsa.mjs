/**
 * O backend REAL com uma IA FALSA, só para o ensaio local do MAK Studio: nenhuma chamada paga e nenhum tráfego para fora. Quando a
 * pessoa fala de pragas, a IA falsa propõe o módulo como uma IA escreveria; no resto, só responde.
 */
import { exigirBancoLocal } from './e2e-lancamentos-seed.mjs';

exigirBancoLocal();
process.env.ANTHROPIC_API_KEY = 'falsa-so-para-o-ensaio';
const { definirFabricaClienteAssistente } = await import('../../backend/src/modules/assistente/assistenteService.js');

const PRAGAS = [
  { op: 'definir_dados', nome: 'Controle de pragas', categoria: 'operacao' },
  { op: 'adicionar_campo', campo: { tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje', filtro: true, ordenavel: true } },
  { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'area', rotulo: 'Área ou pasto', obrigatorio: true, filtro: true } },
  { op: 'adicionar_campo', campo: { tipo: 'lista', rotulo: 'Praga', obrigatorio: true, opcoes: ['Formiga', 'Cigarrinha', 'Lagarta', 'Outra'] } },
  { op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'Qual praga', visivel_se: { campo: 'c_praga', op: 'igual', valor: 'o_outra' } } },
  { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto usado' } },
  { op: 'adicionar_campo', campo: { tipo: 'quantidade', rotulo: 'Quantidade', unidade: 'L', minimo: 0 } },
  { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'usuario', rotulo: 'Responsável', padrao: 'usuario_atual' } },
  { op: 'adicionar_campo', campo: { tipo: 'foto', rotulo: 'Fotos' } },
  { op: 'adicionar_campo', campo: { tipo: 'observacoes', rotulo: 'Observações' } },
  { op: 'definir_titulo', campos: ['c_data', 'c_area_ou_pasto', 'c_praga'] },
];
let n = 0;
/** @param {any} pedido */
const responder = (pedido) => {
  n += 1;
  const ultima = pedido.messages.at(-1);
  const devolveu = Array.isArray(ultima.content) && ultima.content.some((/** @type {any} */ c) => c.type === 'tool_result');
  const pede = !devolveu && /praga/i.test(JSON.stringify(ultima.content));
  return pede
    ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${n}`, name: 'propor_construcao', input: { tipo: 'modulo', alteracoes: PRAGAS, resumo: 'Controle de pragas' } }], usage: { input_tokens: 1, output_tokens: 1 } }
    : { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Montei fora do mapa. Confira e toque em Confirmar.' }], usage: { input_tokens: 1, output_tokens: 1 } };
};
definirFabricaClienteAssistente(() => /** @type {any} */ ({ beta: { messages: { create: async (/** @type {any} */ p) => responder(p), stream: (/** @type {any} */ p) => ({ on() { return this; }, finalMessage: async () => responder(p) }) } } }));
await import('../../backend/src/server.js');
