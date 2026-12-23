/**
 * MAK IA — ferramentas de LEITURA no caminho OpenAI, D-PROD-625 (P2).
 *
 * Reaproveita as definições e os executores que já existem (nada duplicado): só converte o formato
 * (name/description/input_schema → type function/name/description/parameters) e confere cada chamada antes de rodar.
 *
 * Regras (pacote 02_Arquitetura e 06_Entregas, P2):
 *   - só as 14 leituras do contrato; filtro de tela fica de fora; preparar lançamento entra no P5 (D-PROD-628),
 *     só com MAK_IA_WRITE_ENABLED, e nunca uma ferramenta de confirmar;
 *   - `strict: false`: os schemas têm campos opcionais; quem confere a entrada é o validador do próprio executor;
 *   - chamada sem call_id, de ferramenta fora da lista, com argumentos que não são um objeto JSON ou com estado
 *     diferente de concluído NÃO roda e volta como erro para a IA;
 *   - mesmo call_id repetido: argumentos iguais rodam uma vez; diferentes não rodam;
 *   - leituras independentes rodam juntas com teto de 3; cada resultado volta pelo seu call_id, na ordem pedida;
 *   - resultado grande é reduzido cortando listas (com marcação), nunca cortando o JSON no meio.
 */

import { AppError } from '../../../shared/errors/AppError.js';
import { DEFINICOES_FERRAMENTAS } from '../assistenteFerramentas.js';
import { DEFINICOES_CATALOGO } from '../assistenteCatalogo.js';
import { DEFINICOES_LANCAMENTO, FERRAMENTAS_COM_CARTAO } from '../assistenteLancamentos.js';
import { NOMES_CONSTRUTOR, definicoesDoConstrutor } from '../construtor/assistenteConstrutor.js';

/** As leituras do contrato (contratos/16_ferramentas.json, finalidade "leitura"), na ordem fixa. */
export const LEITURAS_OPENAI = Object.freeze([
  'listar_pastos',
  'medicoes_do_pasto',
  'rebanho_por_pasto',
  'resumo_rebanho',
  'resumo_agrupado',
  'leituras_cocho_recentes',
  'calcular',
  'achar_por_nome',
  'catalogo_do_sistema',
  'consultar_sistema',
  'eventos_recentes',
  'avisos_recentes',
  'buscar_conhecimento',
  'conhecimento_do_produto',
]);

/** Leituras que rodam juntas por rodada. */
export const LEITURAS_EM_PARALELO = 3;

/** @param {{ name: string, description: string, input_schema: any }} d */
const paraFuncao = (d) => ({ type: 'function', name: d.name, description: d.description, parameters: d.input_schema, strict: false });

const porNome = new Map([...DEFINICOES_FERRAMENTAS, ...DEFINICOES_CATALOGO].map((d) => [d.name, d]));

/** Ferramentas no formato da Responses API (ordem fixa, para o cache do provedor). */
export const FERRAMENTAS_OPENAI = Object.freeze(
  LEITURAS_OPENAI.map((nome) => {
    const d = porNome.get(nome);
    if (!d) throw new Error(`definição de ferramenta ausente: ${nome}`);
    return Object.freeze(paraFuncao(d));
  }),
);

/**
 * D-PROD-628 (P5): as ferramentas que PREPARAM um lançamento (cartão com Confirmar). Nenhuma delas grava; não existe
 * ferramenta de confirmar: a confirmação é só da pessoa, pela rota autenticada da tela.
 */
export const PREVIAS_OPENAI = Object.freeze(['formato_lancamento', 'preparar_lancamento']);
/** Rodam uma de cada vez, na ordem pedida, depois das leituras da rodada (o passo 2 é conferido sobre o passo 1). */
export const EM_ORDEM_OPENAI = FERRAMENTAS_COM_CARTAO;

const porNomeLancamento = new Map(DEFINICOES_LANCAMENTO.map((d) => [d.name, d]));

/** Leituras mais as de prévia, no formato da Responses API (ordem fixa). */
export const FERRAMENTAS_OPENAI_COM_PREVIA = Object.freeze([
  ...FERRAMENTAS_OPENAI,
  ...PREVIAS_OPENAI.map((nome) => {
    const d = porNomeLancamento.get(nome);
    if (!d) throw new Error(`definição de ferramenta ausente: ${nome}`);
    return Object.freeze(paraFuncao(d));
  }),
]);

const PERMITIDAS = new Set(LEITURAS_OPENAI);
/** O conjunto de nomes permitidos com a prévia ligada. */
export const PERMITIDAS_COM_PREVIA = Object.freeze(new Set([...LEITURAS_OPENAI, ...PREVIAS_OPENAI]));

/** D-PROD-751: para quem cria pela conversa, as mesmas mais as duas de propor (no fim), com o que ESTA pessoa pode criar. @param {import('../construtor/construtores.js').Construtores} construtores */
export const ferramentasComConstrutor = (construtores) => [...FERRAMENTAS_OPENAI_COM_PREVIA, ...definicoesDoConstrutor(construtores).map(paraFuncao)];
export const PERMITIDAS_COM_CONSTRUTOR = Object.freeze(new Set([...PERMITIDAS_COM_PREVIA, ...NOMES_CONSTRUTOR]));

/**
 * @typedef {{ call_id: string, name: string, arguments: string, status: string | null }} ChamadaDeFuncao
 * @typedef {{ call_id: string, name: string, entrada: Record<string, unknown> | null, erro: string | null }} ChamadaConferida
 */

/**
 * Confere as chamadas de UMA rodada concluída. Devolve uma entrada por call_id (a primeira ocorrência manda na ordem).
 * Chamada sem call_id é descartada (não há como devolver o resultado a ela).
 * @param {ChamadaDeFuncao[]} chamadas
 * @param {ReadonlySet<string>} [permitidas] leituras (padrão) ou leituras + prévia (D-PROD-628)
 * @returns {ChamadaConferida[]}
 */
export const conferirChamadas = (chamadas, permitidas = PERMITIDAS) => {
  /** @type {Map<string, ChamadaConferida & { bruto: string }>} */
  const vistas = new Map();
  for (const c of chamadas) {
    const callId = typeof c?.call_id === 'string' ? c.call_id.trim() : '';
    if (!callId || callId.length > 200) continue;
    const nome = typeof c.name === 'string' ? c.name : '';
    const bruto = typeof c.arguments === 'string' ? c.arguments : '';
    const anterior = vistas.get(callId);
    if (anterior) {
      if (anterior.bruto !== bruto || anterior.name !== nome) {
        anterior.entrada = null;
        anterior.erro = 'chamada repetida com argumentos diferentes: nada foi executado';
      }
      continue;
    }
    /** @type {ChamadaConferida & { bruto: string }} */
    const conferida = { call_id: callId, name: nome, entrada: null, erro: null, bruto };
    if (c.status && c.status !== 'completed') {
      conferida.erro = 'chamada incompleta: nada foi executado';
    } else if (!permitidas.has(nome)) {
      conferida.erro = `ferramenta não disponível neste modo: ${nome.slice(0, 60)}`;
    } else {
      let entrada;
      try {
        entrada = bruto.trim() ? JSON.parse(bruto) : {};
      } catch {
        entrada = undefined;
      }
      if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) conferida.erro = 'argumentos inválidos: mande um objeto JSON';
      else conferida.entrada = entrada;
    }
    vistas.set(callId, conferida);
  }
  return [...vistas.values()].map((v) => ({ call_id: v.call_id, name: v.name, entrada: v.entrada, erro: v.erro }));
};

/**
 * Roda as chamadas válidas com no máximo `teto` ao mesmo tempo. Cada saída fica no índice da sua chamada.
 * @param {ChamadaConferida[]} conferidas
 * @param {(nome: string, entrada: any) => Promise<any>} executar
 * Com `emOrdem` (D-PROD-628), essas ferramentas rodam depois das outras, uma de cada vez, na ordem pedida.
 * @param {{ teto?: number, sinal?: AbortSignal, aoRodar?: (nome: string) => void, emOrdem?: ReadonlySet<string> }} [op]
 * @returns {Promise<Array<{ ok: true, dados: any } | { ok: false, mensagem: string }>>}
 */
export const rodarChamadas = async (conferidas, executar, op = {}) => {
  const teto = Math.max(1, op.teto ?? LEITURAS_EM_PARALELO);
  const saidas = new Array(conferidas.length);
  const emOrdem = op.emOrdem ?? new Set();
  const livres = conferidas.map((c, i) => i).filter((i) => !emOrdem.has(conferidas[i].name));
  const ordenadas = conferidas.map((c, i) => i).filter((i) => emOrdem.has(conferidas[i].name));
  let proxima = 0;
  const rodarUma = async (/** @type {number} */ i) => {
    const c = conferidas[i];
    if (c.erro || !c.entrada) {
      saidas[i] = { ok: false, mensagem: c.erro ?? 'chamada inválida' };
      return;
    }
    // Cancelado pela pessoa: o que ainda não começou não começa.
    if (op.sinal?.aborted) {
      saidas[i] = { ok: false, mensagem: 'cancelado' };
      return;
    }
    op.aoRodar?.(c.name);
    try {
      saidas[i] = { ok: true, dados: await executar(c.name, c.entrada) };
    } catch (erro) {
      saidas[i] = { ok: false, mensagem: erro instanceof AppError ? erro.message : 'falha ao ler os dados' };
    }
  };
  const trabalhador = async () => {
    while (proxima < livres.length) {
      const i = livres[proxima];
      proxima += 1;
      await rodarUma(i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(teto, livres.length) }, trabalhador));
  for (const i of ordenadas) await rodarUma(i);
  return saidas;
};

/**
 * Serializa um resultado dentro de `max` caracteres SEM quebrar o JSON: corta as listas maiores (e textos muito
 * longos) e marca o que foi cortado. O resultado sempre é JSON válido.
 * @param {unknown} valor
 * @param {number} max
 * @returns {string}
 */
export const reduzirResultado = (valor, max) => {
  let json = JSON.stringify(valor ?? null);
  if (json.length <= max) return json;
  /** @type {any} */
  let copia = JSON.parse(json);
  let raizCortada = false;
  /** Todas as listas, da mais longa (em texto) para a mais curta. */
  const listas = () => {
    /** @type {Array<{ dono: any, chave: string | number, tamanho: number }>} */
    const achadas = [];
    const andar = (/** @type {any} */ v, /** @type {any} */ dono, /** @type {string | number} */ chave) => {
      if (Array.isArray(v)) {
        if (v.length > 0) achadas.push({ dono, chave, tamanho: JSON.stringify(v).length });
        v.forEach((x, i) => andar(x, v, i));
      } else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) andar(x, v, k);
      }
    };
    andar(copia, null, '');
    return achadas.sort((a, b) => b.tamanho - a.tamanho);
  };
  for (let volta = 0; volta < 200 && json.length > max; volta += 1) {
    const [maior] = listas();
    if (!maior) break;
    const lista = maior.dono === null ? copia : maior.dono[maior.chave];
    const fica = Math.floor(lista.length * 0.8);
    const cortada = lista.slice(0, fica);
    // Cortada mais de uma vez, o total continua sendo o de verdade.
    const daRaiz = maior.dono === copia && maior.chave === 'itens' && raizCortada;
    const nota = { cortado: true, vieram: fica, total: (daRaiz ? copia : maior.dono?.[`${String(maior.chave)}_corte`])?.total ?? lista.length };
    if (maior.dono === null) { copia = { itens: cortada, ...nota }; raizCortada = true; }
    else if (daRaiz) copia = { ...copia, itens: cortada, ...nota };
    else if (Array.isArray(maior.dono)) maior.dono[maior.chave] = cortada;
    else {
      maior.dono[maior.chave] = cortada;
      maior.dono[`${String(maior.chave)}_corte`] = nota;
    }
    json = JSON.stringify(copia);
  }
  // Sobrou texto longo (o procedimento inteiro): fica o maior começo de cada texto que ainda cabe, e continua JSON válido.
  for (const teto of [0.9, 0.75, 0.6, 0.4, 0.2, 0.1].map((f) => Math.floor(max * f)).concat(500)) {
    if (json.length <= max) break;
    const encurtar = (/** @type {any} */ v) => {
      if (typeof v === 'string') return v.length > teto ? `${v.slice(0, teto)}… (texto cortado)` : v;
      if (Array.isArray(v)) return v.map(encurtar);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encurtar(x)]));
      return v;
    };
    json = JSON.stringify(encurtar(copia));
  }
  if (json.length > max) json = JSON.stringify({ cortado: true, aviso: 'resultado grande demais: peça algo mais específico (use filtros ou limite)' });
  return json;
};
