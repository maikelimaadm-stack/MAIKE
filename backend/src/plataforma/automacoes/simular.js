/**
 * Automação — a simulação: o que ela encontraria agora e quantas vezes teria avisado nos últimos dias. Nada é gravado.
 *
 * O passado é refeito com os dados de HOJE: o que já foi pago ou corrigido aparece como está agora. Situação de agora
 * (saldo, rebanho) não tem passado para refazer: a simulação diz só o que encontraria neste momento.
 */
import { somarDias } from '../../../../compartilhado/plataforma/index.js';
import { dataDoPeriodo } from '../../../../compartilhado/plataforma/leitura.js';
import { camposDaFonteUsados, camposDaRegra, escrever, montarAvisos, horasDo, oQueFalta } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { exigirQueValha, lerSituacoes, origemDaRegra } from './situacoes.js';

export const DIAS_DOS_FATOS = 30;
export const DIAS_REFEITOS = 7;
/** Acima disto por dia, vale juntar num resumo diário. */
export const AVISOS_DEMAIS_POR_DIA = 10;
/** O agendador passa a cada 5 minutos: os fatos de uma mesma passada saem num aviso só. */
const PASSADA_MS = 300_000;
const EXEMPLOS = 3;

/** De manhã, "hoje" ainda está quase vazio. @param {any} doc @param {any} existe */
const cedoDemais = (doc, existe) => doc.quando.tipo === 'horario' && Math.max(...horasDo(doc.quando)) < 12 && doc.olhar?.periodo?.tipo === 'hoje' && Boolean(doc.olhar.fonte) && !dataDoPeriodo(existe.fontes[doc.olhar.fonte], doc.olhar.periodo)?.adiante;
/** O primeiro aviso, escrito como a pessoa vai receber. @param {any} a */
const comoChega = (a) => ({ titulo: a.titulo, texto: a.texto });

/**
 * @param {{ doc: any, porta: any, pessoa: any, contexto: any, empresaId: string }} p
 * @returns {Promise<{ agora: { total: number, exemplos: string[], aviso: { titulo: string, texto: string }|null }|null, historico: { dias: number, fatos: number|null, avisos: number, cortado: boolean }|null, avisos: string[] }>}
 */
export const simularAutomacao = async ({ doc, porta, pessoa, contexto, empresaId }) => {
  const existe = porta.existePara(pessoa);
  exigirQueValha(doc, existe);
  const campos = camposDaRegra(doc, existe);
  const avisar = doc.entao.find((/** @type {any} */ a) => a.tipo === 'avisar');
  const contar = (/** @type {any[]} */ novas, /** @type {any} */ formatar) => (avisar ? montarAvisos(avisar, novas, { campos, formatar }).length : 0);

  const recentes = doc.quando.tipo === 'fato' ? await porta.agendador.fatosRecentes(contexto, { empresaId, tipos: doc.quando.fatos, dias: DIAS_DOS_FATOS }) : null;
  const usados = avisar && doc.olhar ? { fonte: origemDaRegra(doc, porta, pessoa), campos: camposDaFonteUsados(doc, existe, avisar) } : { fonte: porta.ORIGEM_FATOS, campos: doc.quando.fatos ?? [] };
  const semVer = avisar?.para.quem === 'pessoas' ? (await porta.quemNaoVe(pessoa, empresaId, avisar.para.pessoas, usados)).map((/** @type {any} */ x) => x.nome) : [];
  return porta.emLeitura(pessoa, empresaId, async (/** @type {any} */ f) => {
    const formatar = await porta.formatador(f, f.moeda);
    const texto = (/** @type {any} */ s) => escrever(avisar?.texto || avisar?.titulo || doc.entao[0]?.titulo, s.valores, campos, formatar);
    const resumo = (/** @type {any[]} */ situacoes) => ({ total: situacoes.length, exemplos: situacoes.slice(0, EXEMPLOS).map(texto), aviso: avisar && situacoes.length ? comoChega(montarAvisos(avisar, situacoes, { campos, formatar })[0]) : null });
    let historico = null;
    let agora = null;
    const doFato = !doc.olhar || doc.olhar.so_do_fato === true;
    if (!doc.olhar && !recentes) agora = resumo((await lerSituacoes({ doc, existe, porta, pessoa, f })).situacoes);
    if (recentes) {
      /** @type {Map<number, any[]>} */
      const passadas = new Map();
      for (const x of recentes.fatos) { const k = Math.floor(Date.parse(x.ocorrido_em) / PASSADA_MS); const g = passadas.get(k); if (g) g.push(x); else passadas.set(k, [x]); }
      let avisos = 0;
      if (doFato) {
        const { dosFatos } = await lerSituacoes({ doc, existe, porta, pessoa, f, fatos: recentes.fatos, sem_limite: true });
        /** @type {Map<string, any>} */
        const vistas = new Map();
        for (const lista of passadas.values()) {
          const situacoes = dosFatos(lista);
          avisos += doc.olhar ? contar(situacoes, formatar) : avisar ? situacoes.length : 0;
          situacoes.forEach((s) => vistas.set(s.registro_id ?? `${lista[0].id}|${s.chave}`, s));
        }
        if (doc.olhar) agora = resumo([...vistas.values()]);
      }
      historico = { dias: DIAS_DOS_FATOS, fatos: recentes.fatos.length, avisos, cortado: recentes.cortado };
    }
    if (!doFato) {
      const { situacoes } = await lerSituacoes({ doc, existe, porta, pessoa, f, fatos: recentes?.fatos ?? [] });
      agora = resumo(situacoes);
      const comPassado = avisar && doc.quando.tipo === 'horario' && porta.oQueExiste(pessoa).catalogo.get(doc.olhar.fonte)?.natureza === 'fato';
      if (comPassado) {
        const roda = (/** @type {number} */ n) => porta.rodaNoDia(doc.quando, somarDias(f.hoje, -n));
        // A última vez que ela teria rodado antes destes dias só diz o que já valia; as seguintes, o que teria avisado.
        let partida = DIAS_REFEITOS;
        while (!roda(partida)) partida += 1;
        /** @type {import('../../../../compartilhado/plataforma/automacoes/avaliar.js').Andamento} */
        let antes = {};
        let avisos = 0;
        for (let n = partida; n >= 0; n -= 1) {
          if (!roda(n)) continue;
          const dia = somarDias(f.hoje, -n);
          const doDia = (n === 0 ? situacoes : (await lerSituacoes({ doc, existe, porta, pessoa, f, hoje: dia })).situacoes).map((s) => ({ ...s, marca: s.chave }));
          if (n !== partida) avisos += contar(oQueFalta(avisar, doc.repetir, doDia, antes, dia), formatar);
          antes = Object.fromEntries(doDia.map((s) => [s.marca, { [avisar.id]: dia }]));
        }
        historico = { dias: DIAS_REFEITOS, fatos: null, avisos, cortado: false };
      }
    }
    const demais = (historico && historico.avisos > AVISOS_DEMAIS_POR_DIA * historico.dias) || (avisar?.juntar === false && agora && agora.total > AVISOS_DEMAIS_POR_DIA);
    return {
      agora, historico,
      avisos: [
        ...(cedoDemais(doc, existe) ? [`às ${Math.max(...horasDo(doc.quando))}h o dia mal começou: ela só veria o que já tiver sido lançado hoje. Para o dia inteiro, use o período "ontem"`] : []),
        ...(demais ? ['avisaria muitas vezes por dia: junte num aviso só ou troque por um resumo diário'] : []),
        ...(semVer.length ? [`não receberia, por não ver estes dados: ${semVer.join(', ')}`] : []),
      ],
    };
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
