/** A IA FALSA dos testes de criação pela conversa: segue o roteiro, sem rede e sem custo, e guarda o que o sistema mandou a ela. */
import { definirFabricaClienteAssistente } from '../src/modules/assistente/assistenteService.js';

export const final = (texto = 'Confira e toque em Confirmar.') => ({ texto });
export const usar = (nome, entrada) => ({ nome, entrada });
export const nomes = (pedido) => (pedido.tools ?? []).map((t) => t.name);
export const linhas = (acao) => Object.fromEntries(acao.linhas.map((l) => [l.rotulo, l.valor]));
/** `voltou(i)`: o que a ferramenta devolveu à IA no passo i. */
export const antiga = (passos) => {
  const pedidos = [];
  const proxima = (p) => {
    pedidos.push(structuredClone(p));
    const s = passos[Math.min(pedidos.length, passos.length) - 1];
    return s.nome ? { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${pedidos.length}`, name: s.nome, input: s.entrada }] } : { stop_reason: 'end_turn', content: [{ type: 'text', text: s.texto }] };
  };
  definirFabricaClienteAssistente(() => ({ beta: { messages: { create: async (p) => proxima(p), stream: (p) => ({ on() { return this; }, finalMessage: async () => proxima(p) }) } } }));
  const lido = (i) => pedidos[i + 1].messages.at(-1).content[0];
  return { pedidos, voltou: (i) => { const r = lido(i); return r.is_error ? { erro: r.content } : JSON.parse(r.content); }, tamanho: (i) => lido(i).content.length };
};
