/**
 * Automação — a simulação: o que ela encontraria agora e quantas vezes teria avisado nos últimos dias. Nada é gravado.
 *
 * O passado é refeito com os dados de HOJE: o que já foi pago ou corrigido aparece como está agora. Situação de agora
 * (saldo, rebanho) não tem passado para refazer: a simulação diz só o que encontraria neste momento.
 */
import { somarDias } from '../../../../compartilhado/plataforma/index.js';
import { camposDaRegra, escrever, montarAvisos, oQueMudou } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { exigirQueValha, lerSituacoes } from './situacoes.js';

export const DIAS_DOS_FATOS = 30;
export const DIAS_REFEITOS = 7;
/** Acima disto por dia, vale juntar num resumo diário. */
export const AVISOS_DEMAIS_POR_DIA = 10;
/** O agendador passa a cada 5 minutos: os fatos de uma mesma passada saem num aviso só. */
const PASSADA_MS = 300_000;
const EXEMPLOS = 3;

/**
 * @param {{ doc: any, porta: any, pessoa: any, contexto: any, empresaId: string }} p
 * @returns {Promise<{ agora: { total: number, exemplos: string[] }|null, historico: { dias: number, fatos: number|null, avisos: number, cortado: boolean }|null, avisos: string[] }>}
 */
export const simularAutomacao = async ({ doc, porta, pessoa, contexto, empresaId }) => {
  const existe = porta.existePara(pessoa);
  exigirQueValha(doc, existe);
  const campos = camposDaRegra(doc, existe);
  const avisar = doc.entao.find((/** @type {any} */ a) => a.tipo === 'avisar');
  const contar = (/** @type {any[]} */ novas, /** @type {any} */ formatar) => (avisar ? montarAvisos(avisar, novas, { campos, formatar }).length : 0);

  const recentes = doc.quando.tipo === 'fato' ? await porta.agendador.fatosRecentes(contexto, { empresaId, tipos: doc.quando.fatos, dias: DIAS_DOS_FATOS }) : null;
  return porta.emLeitura(pessoa, empresaId, async (/** @type {any} */ f) => {
    const formatar = await porta.formatador(f, f.moeda);
    const texto = (/** @type {any} */ s) => escrever(avisar?.texto || avisar?.titulo || doc.entao[0]?.titulo, s.valores, campos, formatar);
    let historico = null;
    let agora = null;
    if (recentes) {
      /** @type {Map<number, any[]>} */
      const passadas = new Map();
      for (const x of recentes.fatos) { const k = Math.floor(Date.parse(x.ocorrido_em) / PASSADA_MS); const g = passadas.get(k); if (g) g.push(x); else passadas.set(k, [x]); }
      if (!doc.olhar) {
        historico = { dias: DIAS_DOS_FATOS, fatos: recentes.fatos.length, avisos: passadas.size, cortado: recentes.cortado };
      } else if (doc.olhar.so_do_fato) {
        const { situacoes } = await lerSituacoes({ doc, existe, porta, pessoa, f, fatos: recentes.fatos });
        const valem = new Map(situacoes.map((s) => [s.registro_id, s]));
        const avisos = [...passadas.values()].reduce((n, lista) => n + contar([...new Set(lista.map((x) => x.entidade_id))].flatMap((id) => valem.get(id) ?? []), formatar), 0);
        historico = { dias: DIAS_DOS_FATOS, fatos: recentes.fatos.length, avisos, cortado: recentes.cortado };
        agora = { total: situacoes.length, exemplos: situacoes.slice(0, EXEMPLOS).map(texto) };
      } else historico = { dias: DIAS_DOS_FATOS, fatos: recentes.fatos.length, avisos: 0, cortado: recentes.cortado };
    }
    if (doc.olhar && !doc.olhar.so_do_fato) {
      const { situacoes } = await lerSituacoes({ doc, existe, porta, pessoa, f, fatos: recentes?.fatos ?? [] });
      agora = { total: situacoes.length, exemplos: situacoes.slice(0, EXEMPLOS).map(texto) };
      const comPassado = doc.quando.tipo === 'horario' && porta.oQueExiste().catalogo.get(doc.olhar.fonte)?.natureza === 'fato';
      if (comPassado) {
        let antes = /** @type {string[]} */ ([]);
        let avisos = 0;
        for (let n = DIAS_REFEITOS; n >= 0; n -= 1) {
          const dia = somarDias(f.hoje, -n);
          const doDia = n === 0 ? situacoes : (await lerSituacoes({ doc, existe, porta, pessoa, f, hoje: dia })).situacoes;
          const { novas, agora: chaves } = oQueMudou(doDia, doc.repetir === 'todo_dia' ? [] : antes);
          // O primeiro dia só diz o que já valia; os seguintes, o que teria avisado.
          if (n < DIAS_REFEITOS && porta.rodaNoDia(doc.quando, dia)) avisos += contar(novas, formatar);
          antes = chaves;
        }
        historico = { dias: DIAS_REFEITOS, fatos: null, avisos, cortado: false };
      }
    }
    const demais = (historico && historico.avisos > AVISOS_DEMAIS_POR_DIA * historico.dias) || (avisar?.juntar === false && agora && agora.total > AVISOS_DEMAIS_POR_DIA);
    return { agora, historico, avisos: demais ? ['avisaria muitas vezes por dia: junte num aviso só ou troque por um resumo diário'] : [] };
  });
};

const plural = (/** @type {number} */ n, /** @type {string} */ um, /** @type {string} */ varios) => `${n} ${n === 1 ? um : varios}`;
/** A simulação em linhas para o cartão da conversa. @param {Awaited<ReturnType<typeof simularAutomacao>>} s */
export const simulacaoEmLinhas = (s) => ({
  linhas: [
    ...(s.agora ? [{ rotulo: 'Se rodasse agora', valor: s.agora.total ? `encontraria ${plural(s.agora.total, 'caso', 'casos')}: ${s.agora.exemplos.join('; ')}${s.agora.total > s.agora.exemplos.length ? '…' : ''}` : 'não encontraria nada' }] : []),
    ...(s.historico ? [{ rotulo: `Últimos ${s.historico.dias} dias`, valor: [s.historico.fatos === null ? '' : `${s.historico.cortado ? 'mais de ' : ''}${plural(s.historico.fatos, 'fato', 'fatos')}`, s.historico.fatos !== null && s.agora && !s.historico.avisos ? '' : `teria avisado ${plural(s.historico.avisos, 'vez', 'vezes')}`].filter(Boolean).join(', ') }] : []),
  ],
  avisos: s.avisos,
});
