/**
 * A gravação da importação, em chamadas curtas: cada uma grava algumas linhas e diz quantas faltam; quem chama repete até
 * `terminou`. Cair no meio não perde nem repete: a linha guarda o recibo desde que foi lida, e repetir a mesma linha
 * devolve o registro que já existe.
 *
 * Só começa com a impressão da última simulação, que é a confirmação da pessoa: mudou o arquivo, a correspondência ou o
 * resultado, a impressão é outra. Cada linha vai pela rota real, com a sessão de quem está chamando agora.
 */
import { repeticoes, semForca } from '../../../../compartilhado/plataforma/importador/index.js';

export const TEMPO_MS = 8000;
export const LINHAS_POR_CHAMADA = 100;
/** Falha do servidor na mesma linha: na terceira ela sai da fila, para as outras andarem. */
export const TENTATIVAS = 3;
const ESPERA_DO_LIMITE_S = 30;

/**
 * O que fazer com a resposta da rota. `parar`: a chamada termina aqui e a linha fica para a próxima.
 * @param {{ lancado: boolean, status: number, mensagem?: string, code?: string|null, registro?: { id: string|null }|null }} r @param {{ recibo: string, tentativas: number }} linha
 * @returns {{ dados?: Record<string, any>, parar?: string, conta?: 'gravadas'|'recusadas' }}
 */
export const oQueFazer = (r, { recibo, tentativas }) => {
  if (r.lancado) return { conta: 'gravadas', dados: { situacao: 'GRAVADA', registro_id: r.registro?.id ?? recibo, gravada_em: new Date(), motivos: [], tentativas: tentativas + 1 } };
  if (r.status === 401 || r.status === 403) return { parar: 'sem_permissao' };
  if (r.status === 429) return { parar: 'limite' };
  const recusada = (/** @type {string} */ codigo, /** @type {string} */ mensagem) => ({ situacao: 'RECUSADA', tentativas: tentativas + 1, motivos: [{ codigo, mensagem, campo: null, coluna: null }] });
  const incerta = r.status >= 500 || r.code === 'CONCURRENCY_CONFLICT' || String(r.code ?? '').startsWith('IDEMPOTENCY');
  if (!incerta) return { conta: 'recusadas', dados: recusada('CADASTRO_RECUSOU', String(r.mensagem ?? 'o cadastro recusou esta linha').replace(/; nada foi gravado$/, '')) };
  if (tentativas + 1 >= TENTATIVAS) return { conta: 'recusadas', dados: recusada('SISTEMA_FALHOU', 'o sistema falhou três vezes nesta linha; confira no cadastro antes de fazer de novo') };
  return { dados: { tentativas: tentativas + 1 }, ...(r.status >= 500 ? { parar: 'sistema' } : {}) };
};

/** @param {any} porta @param {ReturnType<typeof import('./importador.js').criarImportador>} importador */
export const criarGravacao = (porta, importador) => {
  const { importador: base, recusa } = porta;
  const conflito = { especie: 'conflito' };
  const PORQUES = Object.freeze({
    ja_gravando: ['JA_GRAVANDO', 'esta importação já está gravando em outra chamada; espere e continue'],
    outra_gravando: ['OUTRA_GRAVANDO', 'há outra importação gravando neste cadastro; espere ela terminar'],
    mudou: ['SIMULACAO_ANTIGA', 'a importação mudou depois desta simulação, ou já terminou; confira a simulação atual e confirme de novo'],
  });

  /**
   * @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id
   * @param {{ simulacao: string, limite?: number, escreverRota: any, agora?: () => number }} p
   */
  return async (contexto, pessoa, empresaId, id, { simulacao, limite = LINHAS_POR_CHAMADA, escreverRota, agora = Date.now }) => {
    const { i, d } = await importador.abrir(pessoa, empresaId, id);
    if (['LIDA', 'MAPEADA'].includes(i.situacao)) throw recusa('FALTA_SIMULAR', 'simule antes de gravar', null, conflito);
    // Repetir depois do fim (a última resposta se perdeu) só conta o que houve.
    if (i.situacao === 'CONCLUIDA' && i.simulacao_digest === simulacao) return { gravadas: 0, recusadas: 0, repetidas: 0, terminou: true, parou: null, esperar_s: null, importacao: await importador.publica(i) };
    if (i.situacao === 'SIMULADA' && !i.simulacao?.por_situacao?.PRONTA) throw recusa('NADA_PARA_GRAVAR', 'nenhuma linha está pronta para gravar; veja os motivos e corrija a planilha', null, conflito);
    const r = await base.banco.pegarVez(contexto, i, simulacao);
    if (!r.vez) { const [motivo, texto] = PORQUES[/** @type {keyof typeof PORQUES} */ (r.motivo)]; throw recusa(motivo, texto, null, conflito); }

    const feitas = { gravadas: 0, recusadas: 0, repetidas: 0 };
    /** @type {string|null} */
    let parou = null;
    const ate = agora() + TEMPO_MS;
    try {
      const op = base.operacao(d);
      // O cadastro pode ter mudado desde a simulação: outra planilha, outra pessoa. O que esta importação gravou não conta.
      const existentes = await base.existentes(pessoa, empresaId, d, await base.banco.recibos(r.vez));
      for (const l of await base.banco.linhas(r.vez, { situacao: 'PRONTA', limite })) {
        if (agora() > ate) break;
        const achadas = repeticoes(d.chaves(l.corpo), new Map(), existentes).filter((a) => a.forca === 'igual' || !r.vez.correspondencia.gravar_parecidas);
        if (achadas.length) {
          await base.banco.marcarLinha(r.vez, l.id, { situacao: 'DUPLICADA', motivos: achadas.map(semForca) });
          feitas.repetidas += 1;
          continue;
        }
        const s = oQueFazer(await base.gravarLinha(op, { corpo: l.corpo, recibo: l.recibo, empresaId }, escreverRota), l);
        if (s.dados) await base.banco.marcarLinha(r.vez, l.id, s.dados);
        if (s.conta) feitas[s.conta] += 1;
        if (s.parar) { parou = s.parar; break; }
      }
    } finally {
      await base.banco.soltarVez(contexto, r.vez);
    }
    const depois = await base.banco.abrir(pessoa, id);
    return { ...feitas, terminou: depois.situacao === 'CONCLUIDA', parou, esperar_s: parou === 'limite' ? ESPERA_DO_LIMITE_S : null, importacao: await importador.publica(depois) };
  };
};
