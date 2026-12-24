/** Painel (D-PROD-857) — a lista fechada de alterações sobre o rascunho: o único caminho de mudança, para a tela e para a conversa. */
import { criarAplicar, ehObjeto, recusar } from '../alteracoes.js';
import { oQueMostra } from './definicao.js';

const partesDe = (/** @type {any} */ d) => (Array.isArray(d.partes) ? d.partes : []);
const onde = (/** @type {any} */ d, /** @type {any} */ id) => { const i = partesDe(d).findIndex((/** @type {any} */ p) => p?.id === id); if (i < 0) recusar(`não há esta parte no painel: ${id}`); return i; };
/** @param {any} d @param {string} base */
const idLivre = (d, base) => { const usados = new Set(partesDe(d).map((/** @type {any} */ p) => p?.id)); for (let n = 1; ; n += 1) if (!usados.has(`${base}_${n}`)) return `${base}_${n}`; };

/** @type {Readonly<Record<string, (d: any, a: any) => void>>} */
export const OPERACOES_DO_PAINEL = Object.freeze({
  definir_periodo: (d, a) => { d.periodo = a.periodo ?? null; },
  incluir_parte: (d, a) => {
    if (!ehObjeto(a.parte)) recusar('falta a parte');
    const { id: _dada, ...resto } = a.parte;
    const parte = { id: idLivre(d, 'parte'), ...(resto.tipo === 'relatorio' ? { mostra: 'grafico', largura: 'meia' } : {}), ...resto };
    if (oQueMostra(parte) && partesDe(d).some((/** @type {any} */ p) => oQueMostra(p) === oQueMostra(parte))) recusar('isto já está no painel');
    d.partes = [...partesDe(d), parte];
  },
  mudar_parte: (d, a) => {
    if (!ehObjeto(a.parte)) recusar('falta o que mudar');
    const i = onde(d, a.id);
    const { id: _fica, tipo: _tambem, ...muda } = a.parte;
    d.partes = d.partes.map((/** @type {any} */ p, /** @type {number} */ k) => (k === i ? { ...p, ...muda } : p));
  },
  /** `para`: a posição, a partir de 0. */
  mover_parte: (d, a) => {
    const i = onde(d, a.id);
    if (!Number.isInteger(a.para) || a.para < 0 || a.para >= d.partes.length) recusar(`para: de 0 a ${d.partes.length - 1}`);
    const [parte] = d.partes.splice(i, 1);
    d.partes.splice(a.para, 0, parte);
  },
  tirar_parte: (d, a) => { d.partes.splice(onde(d, a.id), 1); },
});

export const ALTERACOES_DO_PAINEL = Object.freeze([
  { op: 'definir_dados', descricao: 'Muda nome e descrição', exemplo: { dados: { nome: 'Minha fazenda hoje' } } },
  { op: 'definir_periodo', descricao: 'Um período para todas as partes que têm período; nulo deixa cada uma no dela', exemplo: { periodo: { tipo: 'mes_ate_hoje' } } },
  { op: 'incluir_parte', descricao: 'Põe no fim um relatório (mostra grafico ou tabela, largura meia ou inteira), um indicador ou um título', exemplo: { parte: { tipo: 'indicador', indicador: 'estoque.valor' } } },
  { op: 'mudar_parte', descricao: 'Muda como uma parte aparece', exemplo: { id: 'parte_1', parte: { largura: 'inteira' } } },
  { op: 'mover_parte', descricao: 'Muda a posição de uma parte, a partir de 0', exemplo: { id: 'parte_1', para: 0 } },
  { op: 'tirar_parte', descricao: 'Tira uma parte do painel. O relatório continua onde está', exemplo: { id: 'parte_1' } },
]);

/** Tudo ou nada, numa cópia. */
export const aplicarNoPainel = criarAplicar(OPERACOES_DO_PAINEL);
