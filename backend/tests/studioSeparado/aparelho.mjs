/**
 * Um celular de mentira: a porta do aparelho do Studio com uma cópia e uma fila na memória. A internet liga e desliga, e pode cair
 * depois de o servidor gravar e antes de a resposta chegar, que é quando um sistema mal feito grava duas vezes.
 */
import { randomUUID } from 'node:crypto';

import { criarUsoDoStudio, tipoDeEnvioDoStudio } from '../../../compartilhado/makStudio/index.js';

const REF = '\u0001';
class SemInternet extends Error {}

/** @param {{ chamar: (metodo: string, url: string, corpo?: any) => Promise<{ status: number, corpo: any }>, nome: string }} o */
export const criarAparelho = ({ chamar, nome }) => {
  let ligada = true;
  let perderAResposta = false;
  /** @type {any[]} */ const fila = [];
  const copias = new Map();
  let pedidos = 0;

  const pedir = async (metodo, url, corpo) => {
    if (!ligada) throw new SemInternet('sem internet');
    pedidos += 1;
    const r = await chamar(metodo, url, corpo);
    if (metodo !== 'GET' && perderAResposta) { perderAResposta = false; throw new SemInternet('a resposta se perdeu'); }
    if (r.status >= 400) throw Object.assign(new Error(r.corpo.message), { recusa: { codigo: r.corpo.details?.motivo ?? 'erro', mensagem: r.corpo.message, detalhes: r.corpo.details } });
    return r.corpo;
  };
  const consulta = (/** @type {Record<string, any>} */ o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])).toString();
  /** Com internet, lê e guarda; sem ela, o que estiver guardado. */
  const comCopia = async (url) => {
    if (ligada) copias.set(url, { corpo: await pedir('GET', url), em: Date.now() });
    return copias.get(url)?.corpo ?? null;
  };
  const urlDaLista = ({ empresa_id, ambiente, modulo_id, visao }) => `/studio/aparelho/${empresa_id}/${ambiente}/${modulo_id}/${visao}/registros`;
  const umRegistro = ({ registro_id, ...onde }) => pedir('GET', `/studio/registros/${registro_id}?${consulta(onde)}`);
  const envio = tipoDeEnvioDoStudio({ paraTexto: async (foto) => foto.base64, enviar: (c) => pedir('POST', '/studio/registros', c), versaoAtual: async ({ registro_id, modulo_id, empresa_id, ambiente }) => (await umRegistro({ registro_id, modulo_id, empresa_id, ambiente })).registro.versao });
  /** `referenciar`: a versão que o envio de antes vai dar ao registro só se sabe depois dele. */
  const resolver = (v) => {
    if (typeof v === 'string' && v.startsWith(REF)) { const [, id, caminho] = v.split(REF); return fila.find((i) => i.operationId === id).resultado[caminho]; }
    if (Array.isArray(v)) return v.map(resolver);
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolver(x)])) : v;
  };
  const recusa = (erro) => erro?.recusa ?? null;
  const mandar = async (i) => {
    i.tentado = true;
    try {
      i.resultado = await envio.enviar(resolver(i.payload), { operationId: i.operationId });
      Object.assign(i, { estado: 'enviado', enviado_em: new Date().toISOString() });
    } catch (e) {
      if (e instanceof SemInternet) return;
      if (!recusa(e)) throw e;
      Object.assign(i, { estado: 'atencao', ultimo_erro: recusa(e) });
    }
  };
  /** Na ordem em que foram feitos; um registro parado segura só os envios dele. */
  const sincronizar = async () => {
    const presos = new Set();
    for (const i of fila.filter((x) => x.estado !== 'enviado')) {
      const r = i.payload.registro_id;
      if (i.estado === 'esperando' && !presos.has(r)) await mandar(i);
      if (i.estado !== 'enviado') presos.add(r);
    }
  };
  const naoFaz = (/** @type {string} */ oque) => async () => { throw new Error(`o celular de mentira não faz: ${oque}`); };

  const uso = criarUsoDoStudio({
    online: () => ligada, agora: () => new Date().toISOString(), novoId: randomUUID, aparelho: () => nome,
    disponiveis: async (o) => (await comCopia(`/studio/disponiveis?${consulta(o)}`))?.definicoes ?? null,
    lista: async (o) => comCopia(urlDaLista(o)), listaLidaEm: (o) => copias.get(urlDaLista(o))?.em ?? null,
    opcoes: async (o) => comCopia(`/studio/opcoes?${consulta(o)}`),
    consultar: ({ situacoes, filtros, ordem, ...o }) => pedir('GET', `/studio/registros?${consulta({ ...o, situacao: situacoes?.join(',') || undefined, filtros: filtros?.length ? filtros : undefined, ordem: ordem?.campo, direcao: ordem?.direcao })}`),
    registro: async (o) => (await umRegistro(o)).registro,
    foto: ({ registro_id, arquivo_id, ...o }) => pedir('GET', `/studio/registros/${registro_id}/arquivos/${arquivo_id}?${consulta(o)}`),
    fila: async () => fila, conteudoDaFila: async (id) => fila.find((i) => i.operationId === id)?.payload ?? null, referenciar: (id, caminho) => `${REF}${id}${REF}${caminho}`,
    enviar: async (_tipo, payload, _empresa, operationId = randomUUID()) => {
      const i = { operationId, payload, estado: 'esperando', criado_em: new Date().toISOString() };
      fila.push(i);
      if (ligada) await mandar(i);
      if (i.estado === 'atencao') { fila.splice(fila.indexOf(i), 1); throw Object.assign(new Error(i.ultimo_erro.mensagem), { recusa: i.ultimo_erro }); }
      return i.estado === 'enviado' ? { estado: 'enviado', operationId, resultado: i.resultado } : { estado: 'aguardando', operationId };
    },
    recusa, corrigir: naoFaz('corrigir um envio recusado'), descartar: naoFaz('tirar da fila'),
  });
  return { uso, fila, sincronizar, pedidos: () => pedidos, internet: (tem) => { ligada = tem; }, perderAProximaResposta: () => { perderAResposta = true; } };
};
