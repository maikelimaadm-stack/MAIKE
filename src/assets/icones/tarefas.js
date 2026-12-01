import { CORES_PRIORIDADE_TAREFA, normalizarPrioridadeTarefa } from '../../lib/tarefas/prioridade.js';
import { montarPontoRedondo } from './pontos/redondo.js';

const ENCAIXE_TAREFA = { x: 169.859075, y: -85.378, width: 68, height: 68 };

// Quadrantes em torno de (48, 48), raio 42 e espaço branco uniforme de 8 unidades.
const SETORES_TAREFA = [
  { id: 'TR', d: 'M52 44V6.19A42 42 0 0 1 89.81 44Z' },
  { id: 'BR', d: 'M52 52H89.81A42 42 0 0 1 52 89.81Z' },
  { id: 'BL', d: 'M44 52V89.81A42 42 0 0 1 6.19 52Z' },
  { id: 'TL', d: 'M44 44H6.19A42 42 0 0 1 44 6.19Z' },
];

const SETORES_ATIVOS = {
  Baixa: 1,
  Média: 2,
  Alta: 3,
  Urgente: 4,
};

/** Modelo redondo idêntico aos pontos: moldura branca, borda/ponteira cinza e símbolo de setores por prioridade. @param {unknown} prioridade */
export function svgIconeTarefa(prioridade) {
  const nivel = normalizarPrioridadeTarefa(prioridade);
  const cor = CORES_PRIORIDADE_TAREFA[nivel];
  const ativos = SETORES_ATIVOS[nivel];
  const simbolo = SETORES_TAREFA
    .map(({ d }, indice) => `<path d="${d}" fill="${indice < ativos ? cor : '#ffffff'}"/>`)
    .join('');
  return montarPontoRedondo(simbolo, '0 0 96 96', ENCAIXE_TAREFA);
}

// Só quatro URLs em memória, independentemente da quantidade de tarefas/dias no mapa.
const urls = new Map();
/** @param {unknown} prioridade @returns {string} */
export function urlIconeTarefa(prioridade) {
  const nivel = normalizarPrioridadeTarefa(prioridade);
  if (!urls.has(nivel)) urls.set(nivel, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgIconeTarefa(nivel))}`);
  return urls.get(nivel);
}
