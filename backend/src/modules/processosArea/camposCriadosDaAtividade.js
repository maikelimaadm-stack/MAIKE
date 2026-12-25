/**
 * D-PROD-875 — os campos criados no MAK Studio no lançamento da atividade, avulso ou de planejamento.
 *
 * Entram na resposta aqui, na saída da rota, só para quem os vê: o recibo do reenvio é um só para todos e nunca os guarda.
 */
import { comExtras } from '../../plataforma/porta/camposExtras.js';

/** O que não é mudança do lançamento: os próprios campos criados e o recibo. */
const FORA_DA_CONTA = Object.freeze(['extras', 'extras_versao', 'operation_id']);
/** A edição só traz campos criados: grava só eles. @param {Record<string, any>} entrada */
export const soCamposCriados = (entrada) => entrada.extras !== undefined && Object.keys(entrada).every((k) => entrada[k] === undefined || FORA_DA_CONTA.includes(k));

/**
 * A resposta com os campos criados em cada lançamento: o avulso, a lista deles, o de vários pastos (`apontamentos`), o
 * planejamento e as listas de planejamentos, com as atividades dentro das etapas. O resto volta como veio.
 * @template T @param {any} contexto @param {T} resposta @returns {Promise<T>}
 */
export const comCamposCriados = async (contexto, resposta) => {
  /** @type {any[]} */ const lancamentos = [];
  /** @param {any} x @param {(l: any) => any} trocar @returns {any} */
  const passar = (x, trocar) => {
    if (Array.isArray(x)) return x.map((i) => passar(i, trocar));
    if (x?.avulso === true && x.id) return trocar(x);
    if (Array.isArray(x?.etapas)) return { ...x, etapas: x.etapas.map((/** @type {any} */ e) => (Array.isArray(e?.apontamentos) ? { ...e, apontamentos: e.apontamentos.map(trocar) } : e)) };
    for (const lista of ['items', 'apontamentos']) if (Array.isArray(x?.[lista])) return { ...x, [lista]: passar(x[lista], trocar) };
    return x;
  };
  passar(resposta, (l) => { lancamentos.push(l); return l; });
  if (!lancamentos.length) return resposta;
  const prontos = await comExtras(contexto, 'atividade', lancamentos);
  if (prontos === lancamentos) return resposta;
  const porId = new Map(prontos.map((l) => [l.id, l]));
  return passar(resposta, (l) => porId.get(l.id) ?? l);
};
