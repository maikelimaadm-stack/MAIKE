/**
 * A gravação da importação, em chamadas curtas: cada uma grava algumas linhas e diz quantas faltam; quem chama repete até
 * `terminou`. Cair no meio não perde nem repete: a linha guarda o recibo desde que foi lida, e repetir a mesma linha
 * devolve o registro que já existe.
 *
 * Só começa com a impressão da última simulação, que é a confirmação da pessoa: mudou o arquivo, a correspondência ou o
 * resultado, a impressão é outra. Cada linha vai pela rota real, com a sessão de quem está chamando agora.
 *
 * O cadastro também muda sozinho: antes da primeira linha, todas são conferidas de novo com as listas de agora, e a mudança
 * manda simular outra vez. Com a gravação já começada, só a linha afetada é recusada, com o motivo.
 *
 * Cada linha gasta um pedido do limite da sessão, o mesmo das outras telas da pessoa. A importação para antes de acabar com
 * ele e diz quanto esperar. O limite não muda e a chamada interna não fica de fora dele: cem cadastros por chamada, sem
 * contar, seriam um jeito de passar por cima do limite.
 */
import { LIMITES, alvoDaLinha, repeticoes, semForca } from '../../../../compartilhado/plataforma/importador/index.js';

export const TEMPO_MS = 8000;
export const LINHAS_POR_CHAMADA = 100;
/** Falha do servidor na mesma linha: na terceira ela sai da fila, para as outras andarem. */
export const TENTATIVAS = 3;
const ESPERA_DO_LIMITE_S = 30;
/** A parte do limite da sessão que a importação não usa. */
export const RESERVA_DA_COTA = 1 / 3;
/** Depois disto a simulação não vale mais: a pessoa confirmaria um resultado que já pode ser outro. */
export const SIMULACAO_VALE_MS = 24 * 3_600_000;

/**
 * O que fazer com a resposta da rota. `parar`: a chamada termina aqui e a linha fica para a próxima.
 * @param {{ lancado: boolean, igual?: boolean, status: number, mensagem?: string, code?: string|null, registro?: { id: string|null }|null }} r @param {{ recibo: string, tentativas: number }} linha
 * @returns {{ dados?: Record<string, any>, parar?: string, conta?: 'gravadas'|'recusadas' }}
 */
export const oQueFazer = (r, { recibo, tentativas }) => {
  if (r.lancado) return { conta: 'gravadas', dados: { situacao: 'GRAVADA', registro_id: r.registro?.id ?? recibo, gravada_em: new Date(), motivos: [], ...(r.igual ? { avisos: [{ codigo: 'JA_IGUAL', mensagem: 'já estava igual; nada mudou' }] } : {}), tentativas: tentativas + 1 } };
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
    mudou: ['SIMULACAO_ANTIGA', 'a importação mudou depois desta conferência, ou já terminou; confira de novo antes de gravar'],
  });

  /**
   * @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id
   * @param {{ simulacao: string, limite?: number, escreverRota: any, agora?: () => number }} p
   */
  return async (contexto, pessoa, empresaId, id, { simulacao, limite = LINHAS_POR_CHAMADA, escreverRota, agora = Date.now }) => {
    const { i, d } = await importador.abrir(contexto, pessoa, empresaId, id);
    importador.exigirNoPrazo(i);
    if (['LIDA', 'MAPEADA'].includes(i.situacao)) throw recusa('FALTA_SIMULAR', 'confira a planilha antes de gravar', null, conflito);
    // Repetir depois do fim (a última resposta se perdeu) só conta o que houve.
    if (i.situacao === 'CONCLUIDA' && i.simulacao_digest === simulacao) return { gravadas: 0, recusadas: 0, repetidas: 0, terminou: true, parou: null, esperar_s: null, importacao: await importador.publica(i, d) };
    importador.exigirEditar(i, d);
    if (i.situacao === 'SIMULADA' && !i.simulacao?.por_situacao?.PRONTA) throw recusa('NADA_PARA_GRAVAR', 'nenhuma linha está pronta para gravar; veja os motivos e corrija a planilha', null, conflito);
    if (i.situacao === 'SIMULADA' && i.simulacao_digest === simulacao) {
      if (Date.now() - i.simulada_em.getTime() > SIMULACAO_VALE_MS) throw recusa('SIMULACAO_VENCIDA', 'esta conferência tem mais de um dia; confira de novo antes de gravar', null, conflito);
      const todas = await base.banco.linhas(i, { situacoes: ['PRONTA'], limite: LIMITES.linhas });
      if ((await importador.reconferir(contexto, pessoa, empresaId, i, d, todas)).size) throw recusa('CADASTRO_MUDOU', 'uma lista usada por esta planilha (como categoria, unidade ou tipo) mudou depois da conferência; confira de novo', null, conflito);
    }
    const r = await base.banco.pegarVez(contexto, i, simulacao, d.do_cliente === true);
    if (!r.vez) { const [motivo, texto] = PORQUES[/** @type {keyof typeof PORQUES} */ (r.motivo)]; throw recusa(motivo, texto, null, conflito); }

    const feitas = { gravadas: 0, recusadas: 0, repetidas: 0 };
    /** @type {string|null} */
    let parou = null;
    /** @type {number|null} */
    let esperar = null;
    const ate = agora() + TEMPO_MS;
    try {
      // O cadastro pode ter mudado desde a simulação: outra planilha, outra pessoa. O que esta importação gravou não conta.
      const existentes = await base.existentes(pessoa, empresaId, d, await base.banco.recibos(r.vez));
      // As que entram juntas vão inteiras, ou ficam inteiras para a próxima chamada.
      /** @type {any[][]} */
      let entregas;
      if (d.junta) {
        const grupos = new Map();
        for (const l of await base.banco.linhas(r.vez, { situacoes: ['PRONTA'], limite: LIMITES.linhas })) { const k = d.junta.chave(l.corpo); if (grupos.has(k)) grupos.get(k).push(l); else grupos.set(k, [l]); }
        let quantas = 0;
        entregas = [...grupos.values()].filter((g) => { const cabe = quantas === 0 || quantas + g.length <= limite; quantas += g.length; return cabe; });
      } else entregas = (await base.banco.linhas(r.vez, { situacoes: ['PRONTA'], limite })).map((/** @type {any} */ l) => [l]);
      const lote = entregas.flat();
      const mudaram = await importador.reconferir(contexto, pessoa, empresaId, r.vez, d, lote);
      for (const juntas of entregas) {
        if (agora() > ate) break;
        const [l] = juntas;
        const marcar = (/** @type {Record<string, any>} */ dados) => base.banco.marcarLinhas(r.vez, juntas.map((x) => x.id), dados);
        const corpo = d.junta ? d.junta.corpo(juntas.map((x) => x.corpo)) : l.corpo;
        const mudou = juntas.map((x) => mudaram.get(x.id)).find(Boolean);
        if (mudou) {
          const [m] = mudou;
          await marcar({ situacao: 'RECUSADA', motivos: [{ codigo: 'CADASTRO_MUDOU', mensagem: `o cadastro mudou depois da conferência${m ? ` (${m.mensagem})` : ''}; importe esta linha de novo`, campo: m?.campo ?? null, coluna: m?.coluna ?? null }] });
          feitas.recusadas += juntas.length;
          continue;
        }
        if (l.alvo) {
          // A linha muda um cadastro: ele ainda é o mesmo que a pessoa viu na conferência?
          const alvo = alvoDaLinha(d.chaves(l.corpo), existentes);
          if (!alvo || alvo === 'varios' || alvo.id !== l.alvo) {
            await marcar({ situacao: 'RECUSADA', motivos: [{ codigo: 'CADASTRO_MUDOU', mensagem: 'o cadastro que esta linha mudaria não é mais o mesmo; importe esta linha de novo', campo: null, coluna: null }] });
            feitas.recusadas += juntas.length;
            continue;
          }
        }
        const achadas = l.alvo ? [] : repeticoes(juntas.flatMap((x) => d.chaves(x.corpo)), new Map(), existentes).filter((a) => a.forca === 'igual' || !r.vez.correspondencia.gravar_parecidas);
        // Com recibo próprio no cadastro, o servidor pode ter caído antes de marcar: repetir devolve a mesma entrada.
        const eNossa = achadas.length && d.junta ? (await base.gravados(pessoa, empresaId, d, [l.recibo])).length > 0 : false;
        if (achadas.length && !eNossa) {
          await marcar({ situacao: 'DUPLICADA', motivos: achadas.map(semForca).filter((m, n, todos) => todos.findIndex((x) => x.mensagem === m.mensagem) === n) });
          feitas.repetidas += juntas.length;
          continue;
        }
        // Quem corrigiu o cadastro depois da conferência sabe mais do que a planilha. Numa nova tentativa, a mudança pode ter sido a nossa.
        const resposta = await base.gravarLinha(d, { corpo, recibo: l.recibo, empresaId, clienteId: pessoa.clienteId, alvo: l.alvo, desde: l.tentativas ? null : r.vez.simulada_em }, escreverRota);
        const s = oQueFazer(resposta, l);
        const { cota } = resposta;
        if (s.dados) await marcar(s.dados);
        if (s.conta) feitas[s.conta] += juntas.length;
        if (cota && cota.restam < cota.de * RESERVA_DA_COTA) s.parar ??= 'limite';
        if (s.parar) { parou = s.parar; esperar = s.parar === 'limite' ? cota?.renova_s || ESPERA_DO_LIMITE_S : null; break; }
      }
    } finally {
      await base.banco.soltarVez(contexto, r.vez);
    }
    const depois = await base.banco.abrir(pessoa, id);
    // A última linha entrou com a cota baixa: acabou, não há o que esperar.
    if (depois.situacao === 'CONCLUIDA') { parou = null; esperar = null; }
    return { ...feitas, terminou: depois.situacao === 'CONCLUIDA', parou, esperar_s: esperar, importacao: await importador.publica(depois, d) };
  };
};
