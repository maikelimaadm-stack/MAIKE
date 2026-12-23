/**
 * Corrigir um lançamento pronto antes de confirmar (D-PROD-844): a quantidade, o valor, a data ou o texto que a automação pôs.
 * Só isto: trocar o produto, a máquina ou o depósito é outro lançamento, e aí a pessoa recusa e lança na tela. Pura.
 *
 * O que sai daqui ainda passa inteiro pela rota de sempre, que é quem aceita ou recusa.
 */
import { camposVivos, casasDoCampo, vazio } from '../../../../compartilhado/makStudio/index.js';
import { erroDoValor } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { escreverDecimal, lerDecimal } from '../../../../compartilhado/plataforma/decimal.js';

/** @typedef {import('../../../../compartilhado/plataforma/automacoes/lancamento.js').CampoDoLancamento} CampoDoLancamento */
/** @typedef {CampoDoLancamento & { id: string, valor: string|boolean|null }} ParaCorrigir */
/** @typedef {{ id: string, valor: string|boolean|null }} Correcao */

/** O que dá para corrigir numa operação do sistema, pelo nome do campo do pedido. */
const NOMES = Object.freeze(/** @type {Record<string, [string, 'numero'|'data'|'texto']>} */ ({
  data: ['Data', 'data'], data_entrada: ['Data', 'data'], data_saida: ['Data', 'data'], data_operacional: ['Data', 'data'], data_movimentacao: ['Data', 'data'], data_leitura: ['Data', 'data'], data_emissao: ['Emissão', 'data'], data_conclusao: ['Concluída em', 'data'], vencimento: ['Vencimento', 'data'], data_validade: ['Validade', 'data'],
  quantidade: ['Quantidade', 'numero'], quantidade_contada: ['Quantidade contada', 'numero'], cabecas: ['Cabeças', 'numero'], peso_medio_kg: ['Peso médio (kg)', 'numero'], medidor_leitura: ['Medidor', 'numero'], leitura: ['Medidor', 'numero'], horas_parada: ['Horas parada', 'numero'],
  custo_total: ['Custo total', 'numero'], custo_unitario: ['Custo unitário', 'numero'], valor_unitario: ['Valor unitário', 'numero'], valor: ['Valor', 'numero'], valor_bruto: ['Valor', 'numero'], valor_mao_de_obra: ['Mão de obra', 'numero'], valor_terceiro: ['Serviço de terceiro', 'numero'],
  descricao: ['Descrição', 'texto'], observacao: ['Observação', 'texto'], observacoes: ['Observações', 'texto'], motivo: ['Motivo', 'texto'], documento_numero: ['Documento', 'texto'], documento_referencia: ['Documento', 'texto'], referencia: ['Referência', 'texto'],
}));
/** As listas do pedido em que se corrige linha a linha. */
const LISTAS = Object.freeze(/** @type {Record<string, string>} */ ({ itens: 'item', linhas: 'linha', produtos: 'produto', parcelas: 'parcela' }));
const NUMERO = /^-?\d{1,14}(\.\d{1,6})?$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** O campo como a tela o mostra; nulo quando o valor não é do feitio esperado, e aí não se mexe nele. @param {string} id @param {string} campo @param {any} v @param {string} depois @returns {ParaCorrigir|null} */
const doPedido = (id, campo, v, depois) => {
  const [nome, especie] = Object.hasOwn(NOMES, campo) ? NOMES[campo] : [];
  if (!nome || !especie || v === null || v === undefined || typeof v === 'object') return null;
  const valor = String(v);
  if ((especie === 'numero' && !NUMERO.test(valor)) || (especie === 'data' && !DIA.test(valor)) || (especie === 'texto' && typeof v !== 'string')) return null;
  return { id, nome: `${nome}${depois}`, especie, obrigatorio: especie !== 'texto', ...(especie === 'numero' ? { casas: 4 } : {}), valor };
};
/** @param {any} corpo @returns {ParaCorrigir[]} */
const daOperacao = (corpo) => Object.entries(corpo).flatMap(([campo, v]) => {
  if (!Object.hasOwn(LISTAS, campo) || !Array.isArray(v)) return [doPedido(campo, campo, v, '')];
  return v.flatMap((linha, i) => (linha && typeof linha === 'object' ? Object.entries(linha).map(([k, x]) => doPedido(`${campo}.${i}.${k}`, k, x, v.length > 1 ? ` (${LISTAS[campo]} ${i + 1})` : '')) : []));
}).filter((x) => x !== null);

/** Num módulo criado: tudo o que a automação poderia ter preenchido, também o que ficou em branco. @param {any} corpo @param {{ documento: any, campos: Record<string, CampoDoLancamento> }} modulo @returns {ParaCorrigir[]} */
const doModulo = (corpo, modulo) => camposVivos(modulo.documento).filter((/** @type {any} */ c) => Object.hasOwn(modulo.campos, c.id) && modulo.campos[c.id].especie !== 'vinculo').map((/** @type {any} */ c) => {
  const v = corpo.valores[c.id];
  return { ...modulo.campos[c.id], id: c.id, valor: vazio(v) ? null : typeof v === 'boolean' ? v : String(v) };
});

/**
 * O que a pessoa pode corrigir neste pedido. O que um registro de módulo deixou pronto noutro lugar não se corrige aqui: o valor
 * é o do registro, e corrigir só um dos dois deixaria os dois diferentes.
 * @param {{ corpo: any, automacao_id: string|null }} p @param {any} [modulo] o módulo criado onde ele grava @returns {ParaCorrigir[]}
 */
export const oQueSeCorrige = (p, modulo) => (!p.automacao_id ? [] : modulo ? doModulo(p.corpo, modulo) : daOperacao(p.corpo));

/**
 * O pedido com as correções. Devolve o motivo, sem mudar nada, quando uma delas não serve.
 * @param {{ corpo: any, automacao_id: string|null }} p @param {readonly Correcao[]} correcoes @param {any} [modulo]
 * @returns {{ corpo: any, mudou: Array<{ campo: string, de: any, para: any }> }|{ motivo: string }}
 */
export const corrigirPedido = (p, correcoes, modulo) => {
  const campos = new Map(oQueSeCorrige(p, modulo).map((c) => [c.id, c]));
  const corpo = structuredClone(p.corpo);
  const mudou = [];
  for (const { id, valor } of correcoes) {
    const c = campos.get(id);
    if (!c) return { motivo: 'um dos campos não pode ser corrigido aqui' };
    const pedido = typeof valor === 'string' && c.especie === 'texto' ? valor.trim() : valor;
    const errado = erroDoValor(c, pedido, [], null);
    if (errado) return { motivo: errado };
    const novo = pedido === '' ? null : pedido;
    if (novo === c.valor) continue;
    if (modulo) {
      const campo = camposVivos(modulo.documento).find((/** @type {any} */ x) => x.id === id);
      const v = novo !== null && c.especie === 'numero' ? escreverDecimal(lerDecimal(novo), casasDoCampo(/** @type {any} */ (campo))) : novo;
      if (v === null) delete corpo.valores[id]; else corpo.valores[id] = v;
      mudou.push({ campo: id, de: c.valor, para: v });
      continue;
    }
    const partes = id.split('.');
    const onde = partes.length === 3 ? corpo[partes[0]][Number(partes[1])] : corpo;
    const chave = partes[partes.length - 1];
    if (novo === null) delete onde[chave]; else onde[chave] = typeof onde[chave] === 'number' ? Number(novo) : novo;
    mudou.push({ campo: id, de: c.valor, para: novo });
  }
  return { corpo, mudou };
};
