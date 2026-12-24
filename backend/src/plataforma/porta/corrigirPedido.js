/**
 * Corrigir um lançamento pronto antes de confirmar (D-PROD-844): a quantidade, o valor, a data ou o texto que a automação pôs.
 * Só isto: trocar o produto, a máquina ou o depósito é outro lançamento, e aí a pessoa recusa e lança na tela. Pura.
 *
 * O que cada campo aceita vem do schema da rota, e não daqui. O corrigido ainda passa inteiro por ela, que é quem aceita ou recusa.
 */
import { camposVivos, casasDoCampo, motorDe, tipoDe, vazio } from '../../../../compartilhado/makStudio/index.js';
import { erroDoValor } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { escreverDecimal, lerDecimal } from '../../../../compartilhado/plataforma/decimal.js';

/** @typedef {import('../../../../compartilhado/plataforma/automacoes/lancamento.js').CampoDoLancamento} CampoDoLancamento */
/** @typedef {CampoDoLancamento & { id: string, valor: string|boolean|null, maximo?: number, longo?: boolean }} ParaCorrigir `maximo`: quantas letras cabem */
/** @typedef {{ id: string, valor: string|boolean|null }} Correcao @typedef {{ campo: string, de: any, para: any }} Mudanca */
/** @typedef {{ operacao: string, corpo: any, automacao_id: string|null }} Pedido */
/** @typedef {{ modulo?: any, formato?: any }} Onde `modulo`: o módulo criado onde ele grava; `formato`: o corpo que a rota aceita */

/** O que dá para corrigir numa operação do sistema, pelo nome do campo do pedido. */
const NOMES = Object.freeze(/** @type {Record<string, [string, 'numero'|'data'|'texto']>} */ ({
  data: ['Data', 'data'], data_entrada: ['Data', 'data'], data_saida: ['Data', 'data'], data_operacional: ['Data', 'data'], data_movimentacao: ['Data', 'data'], data_leitura: ['Data', 'data'], data_emissao: ['Emissão', 'data'], data_conclusao: ['Concluída em', 'data'], vencimento: ['Vencimento', 'data'], data_validade: ['Validade', 'data'],
  quantidade: ['Quantidade', 'numero'], quantidade_contada: ['Quantidade contada', 'numero'], cabecas: ['Cabeças', 'numero'], peso_medio_kg: ['Peso médio (kg)', 'numero'], medidor_leitura: ['Medidor', 'numero'], leitura: ['Medidor', 'numero'], horas_parada: ['Horas parada', 'numero'],
  custo_total: ['Custo total', 'numero'], custo_unitario: ['Custo unitário', 'numero'], valor_bruto: ['Valor', 'numero'], valor_mao_de_obra: ['Mão de obra', 'numero'], valor_terceiro: ['Serviço de terceiro', 'numero'],
  descricao: ['Descrição', 'texto'], observacao: ['Observação', 'texto'], observacoes: ['Observações', 'texto'], motivo: ['Motivo', 'texto'], documento_numero: ['Documento', 'texto'], documento_referencia: ['Documento', 'texto'],
}));
/** As listas do pedido em que se corrige linha a linha. */
const LISTAS = Object.freeze(/** @type {Record<string, string>} */ ({ itens: 'item', linhas: 'linha', produtos: 'produto', mao_de_obra: 'pessoa', parcelas: 'parcela' }));
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const cheio = (/** @type {any} */ v) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length);

/** O schema sem a parte do "ou vazio". @param {any} s */
const semVazio = (s) => (s?.anyOf ? s.anyOf.find((/** @type {any} */ x) => x.type !== 'null') : s) ?? {};
const tiposDe = (/** @type {any} */ s) => [s.type].flat();
/** Casas que a rota aceita: as do padrão escrito nela, nenhuma no inteiro. @param {any} s */
const casasDe = (s) => (tiposDe(s).includes('integer') ? 0 : tiposDe(s).includes('number') ? 4 : Number(/\\\.\\d\{1,(\d)\}/.exec(String(s.pattern))?.[1] ?? 0));

/**
 * O valor de uma nota com uma parcela só, sem nada que some ou desconte: corrigir um corrige o outro. Fora disso, o valor tem de
 * fechar com parcelas, rateio e itens, e isso se faz na tela.
 * @param {any} c
 */
const valorSimples = (c) => c.parcelas?.length === 1 && c.parcelas[0]?.valor === c.valor_bruto && c.rateio_modo !== 'VALOR'
  && ![c.itens, c.despesas, c.valor_desconto, c.valor_acrescimo, c.desconto_percentual, c.acrescimo_percentual].some(cheio);
/** Número que precisa concordar com outro que não se corrige aqui: mudar só um gravaria uma conta que não fecha. @param {string} campo @param {any} onde a linha, ou o pedido @param {any} corpo */
const presoAOutro = (campo, onde, corpo) => {
  switch (campo) {
    case 'valor_bruto': return !valorSimples(corpo);
    case 'quantidade': case 'custo_unitario': case 'quantidade_contada': return [onde.lotes, onde.quantidade_lancamento, onde.valor_total, corpo.financeiro, corpo.parcelas].some(cheio);
    case 'cabecas': case 'peso_medio_kg': return [corpo.valor_total_compra, corpo.valor_por_cabeca, corpo.quantidade_cabecas].some(cheio);
    default: return false;
  }
};

/** Um campo do pedido; nulo quando não é dos que se corrigem, ou o valor não é do feitio esperado. @param {string} id @param {string} campo @param {any} onde @param {any} corpo @param {any} formato o schema de `onde` @param {string} depois @returns {ParaCorrigir|null} */
const doPedido = (id, campo, onde, corpo, formato, depois) => {
  const [nome, especie] = Object.hasOwn(NOMES, campo) ? NOMES[campo] : [];
  const v = onde[campo];
  if (!nome || !especie || !cheio(v) || typeof v === 'object' || !formato?.properties?.[campo] || presoAOutro(campo, onde, corpo)) return null;
  const s = semVazio(formato.properties[campo]);
  const valor = String(v);
  if ((especie === 'numero' && !Number.isFinite(Number(valor))) || (especie === 'data' && !DIA.test(valor)) || (especie === 'texto' && typeof v !== 'string')) return null;
  const unidade = campo === 'quantidade' && typeof onde.unidade === 'string' ? ` em ${onde.unidade}` : '';
  return {
    id, nome: `${nome}${unidade}${depois}`, especie, valor, obrigatorio: Boolean(formato.required?.includes(campo)),
    ...(especie === 'numero' ? { casas: casasDe(s) } : {}), ...(especie === 'texto' ? { maximo: s.maxLength, longo: valor.includes('\n') || !(s.maxLength <= 255) } : {}),
  };
};
/** @param {any} corpo @param {any} formato @returns {ParaCorrigir[]} */
const daOperacao = (corpo, formato) => Object.entries(corpo).flatMap(([campo, v]) => {
  if (!Object.hasOwn(LISTAS, campo) || !Array.isArray(v)) return [doPedido(campo, campo, corpo, corpo, formato, '')];
  return v.flatMap((linha, i) => (linha && typeof linha === 'object' ? Object.keys(linha).map((k) => doPedido(`${campo}.${i}.${k}`, k, linha, corpo, formato?.properties?.[campo]?.items, v.length > 1 ? ` (${LISTAS[campo]} ${i + 1})` : '')) : []));
}).filter((x) => x !== null);

const aparece = (/** @type {any} */ modulo, /** @type {any} */ c, /** @type {any} */ valores) => c.visivel_se === undefined || motorDe(camposVivos(modulo.documento)).vale(c.visivel_se, valores);
/**
 * Num módulo criado: tudo o que a automação poderia ter preenchido, também o que ficou em branco. Se o módulo mudou depois do
 * pedido, só o que já estava nele: o registro nasce na versão de quando ficou pronto.
 * @param {any} corpo @param {{ documento: any, versao: number, campos: Record<string, CampoDoLancamento> }} modulo @returns {ParaCorrigir[]}
 */
const doModulo = (corpo, modulo) => camposVivos(modulo.documento)
  .filter((/** @type {any} */ c) => Object.hasOwn(modulo.campos, c.id) && modulo.campos[c.id].especie !== 'vinculo' && aparece(modulo, c, corpo.valores) && (corpo.versao_definicao === modulo.versao || !vazio(corpo.valores[c.id])))
  .map((/** @type {any} */ c) => {
    const v = corpo.valores[c.id];
    const texto = modulo.campos[c.id].especie === 'texto' ? { maximo: Number(c.max_caracteres) || (tipoDe(c.tipo)?.base === 'texto_longo' ? 4000 : 255), longo: tipoDe(c.tipo)?.base === 'texto_longo' } : {};
    return { ...modulo.campos[c.id], ...texto, id: c.id, valor: vazio(v) ? null : typeof v === 'boolean' ? v : String(v) };
  });

/**
 * O que a pessoa pode corrigir neste pedido. O que um registro de módulo deixou pronto noutro lugar não se corrige aqui: o valor
 * é o do registro, e corrigir só um dos dois deixaria os dois diferentes.
 * @param {Pedido} p @param {Onde} onde @returns {ParaCorrigir[]}
 */
export const oQueSeCorrige = (p, { modulo, formato }) => (!p.automacao_id ? [] : modulo ? doModulo(p.corpo, modulo) : daOperacao(p.corpo, formato));

/** Onde o campo mora no pedido. @param {any} corpo @param {string} id @returns {[any, string]} */
const lugarDe = (corpo, id) => { const [lista, i, chave] = id.split('.'); return chave ? [corpo[lista][Number(i)], chave] : [corpo, id]; };
/** O pedido sem o que virou campo na tela: o resumo ao lado não repete o valor de antes. @param {any} corpo @param {readonly ParaCorrigir[]} campos @param {any} [modulo] */
export const semOsCorrigidos = (corpo, campos, modulo) => {
  const resto = structuredClone(corpo);
  for (const { id } of campos) {
    const [onde, chave] = modulo ? [resto.valores, id] : lugarDe(resto, id);
    // A linha da parcela é uma frase só, com a data e o valor: sai inteira, junto com o valor, ou fica.
    if (chave === 'vencimento') continue;
    delete onde[chave];
    if (chave === 'quantidade') delete onde.unidade;
  }
  if (!modulo && campos.some((c) => c.id === 'valor_bruto')) delete resto.parcelas;
  return resto;
};

/** Por que este valor não entra; nulo se entra. @param {ParaCorrigir} c @param {any} v @returns {string|null} */
const naoServe = (c, v) => {
  const errado = erroDoValor(c, v, [], null);
  if (errado && c.especie === 'numero' && v) return `"${c.nome}": escreva um número${c.casas ? ` com até ${c.casas} casas` : ' inteiro'}`;
  if (errado) return errado;
  if (c.especie === 'numero' && v && (String(v).split('.')[1] ?? '').length > (c.casas ?? 0)) return `"${c.nome}" aceita ${c.casas ? `até ${c.casas} casas` : 'só número inteiro'}`;
  if (c.especie === 'texto' && c.maximo && String(v ?? '').length > c.maximo) return `"${c.nome}" cabe até ${c.maximo} letras`;
  return null;
};

/**
 * O pedido com as correções. Devolve o motivo, sem mudar nada, quando uma delas não serve.
 * @param {Pedido} p @param {readonly Correcao[]} correcoes @param {Onde} onde
 * @returns {{ corpo: any, mudou: Mudanca[] }|{ motivo: string }}
 */
export const corrigirPedido = (p, correcoes, onde) => {
  const { modulo } = onde;
  const campos = new Map(oQueSeCorrige(p, onde).map((c) => [c.id, c]));
  const corpo = structuredClone(p.corpo);
  /** @type {Mudanca[]} */
  const mudou = [];
  for (const { id, valor } of correcoes) {
    const c = campos.get(id);
    if (!c) return { motivo: 'um dos campos não pode ser corrigido aqui' };
    const pedido = typeof valor === 'string' && c.especie === 'texto' ? valor.trim() : valor;
    // Módulo aceita número negativo; o do sistema segue a rota, que não aceita.
    const errado = naoServe(c, pedido) ?? (!modulo && c.especie === 'numero' && Number(pedido) < 0 ? `"${c.nome}" não pode ser negativo` : null);
    if (errado) return { motivo: errado };
    const novo = pedido === '' ? null : pedido;
    if (novo === c.valor || (c.especie === 'numero' && novo && c.valor && Number(novo) === Number(c.valor))) continue;
    if (modulo) {
      const campo = camposVivos(modulo.documento).find((/** @type {any} */ x) => x.id === id);
      const v = novo !== null && c.especie === 'numero' ? escreverDecimal(lerDecimal(novo), casasDoCampo(/** @type {any} */ (campo))) : novo;
      if (v === null) delete corpo.valores[id]; else corpo.valores[id] = v;
      mudou.push({ campo: id, de: c.valor, para: v });
      continue;
    }
    const [alvo, chave] = lugarDe(corpo, id);
    if (novo === null) delete alvo[chave]; else alvo[chave] = typeof alvo[chave] === 'number' ? Number(novo) : novo;
    if (chave === 'valor_bruto') corpo.parcelas[0].valor = novo;
    mudou.push({ campo: id, de: c.valor, para: novo });
  }
  // O campo que uma condição esconde sai vazio do registro: aceitar e não gravar seria pior do que recusar.
  if (modulo) {
    const some = camposVivos(modulo.documento).find((/** @type {any} */ c) => !vazio(corpo.valores[c.id]) && mudou.some((m) => m.campo === c.id) && !aparece(modulo, c, corpo.valores));
    if (some) return { motivo: `"${some.rotulo}" não aparece com estes valores: deixe em branco` };
  }
  return { corpo, mudou };
};
