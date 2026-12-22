import { diasEntre, hojeNoFuso } from '../diaCivil.js';
import { urlIconeTarefa } from '../../assets/icones/tarefas.js';
import { normalizarPrioridadeTarefa } from './prioridade.js';
import { t } from '@/lib/i18n';
import { mostrarGravado } from '@/lib/i18n/gravados';

/** Dias são civis, no mesmo "hoje" da fazenda usado pelo mapa (inclusive na virada do dia).
 * @param {{ status?: string, data_prevista?: string | null }} tarefa @param {string | null} [hoje]
 */
export function indicadorTarefa(tarefa, hoje = hojeNoFuso(null)) {
  const status = tarefa.status || 'Pendente';
  if (status === 'Concluída') return { texto: '✓', cor: '#16a34a', descricao: t("activities.concluida", "Concluída") };
  if (status === 'Cancelada') return { texto: '×', cor: '#64748b', descricao: t("activities.cancelada", "Cancelada") };
  const prazo = String(tarefa.data_prevista || '').slice(0, 10);
  const dias = diasEntre(hoje || '', prazo);
  const andamento = status === 'Em Andamento';
  const situacao = andamento ? t("activities.emAndamento", "Em andamento") : t("common.pendente", "Pendente");
  const cor = dias !== null && dias < 0 ? '#ef4444' : andamento ? '#0ea5e9' : '#64748b';
  const texto = dias === null ? (andamento ? '▶' : '…') : Math.abs(dias) > 99 ? '99+' : `${Math.abs(dias)}d`;
  const descricaoPrazo = dias === null ? t("activities.semPrazoDefinido", "sem prazo definido") : dias < 0 ? t("activities.diaSDeAtraso", "{{dias}} dia(s) de atraso", { dias: Math.abs(dias) }) : dias === 0 ? t("activities.venceHoje", "vence hoje") : t("activities.faltamDiaS", "faltam {{dias}} dia(s)", { dias });
  return { texto, cor, descricao: `${situacao}, ${descricaoPrazo}` };
}

/**
 * Texto da tarefa no mapa (título e texto para leitor de tela): título — prioridade — situação e prazo. O mesmo no
 * marcador DOM (`aplicarIndicadorTarefa`) e na tarefa desenhada pelo Mapa Geral (D-PROD-353).
 * @param {{ titulo?: string, prioridade?: string, status?: string, data_prevista?: string | null }} tarefa
 * @param {string | null} [hoje]
 */
export function tituloDoMarcadorTarefa(tarefa, hoje) {
  return t("activities.prioridade2", "{{titulo}} — prioridade {{prioridade}} — {{descricao}}", { titulo: tarefa.titulo || t("activities.tarefa3", "Tarefa"), prioridade: mostrarGravado(normalizarPrioridadeTarefa(tarefa.prioridade), "prioridade"), descricao: indicadorTarefa(tarefa, hoje).descricao });
}

/** Complemento DOM: não grava status, não depende da rede e não altera o ícone cadastrado.
 * @param {HTMLElement} el
 * @param {{ titulo?: string, prioridade?: string, status?: string, data_prevista?: string | null }} tarefa
 * @param {string | null} [hoje]
 */
export function aplicarIndicadorTarefa(el, tarefa, hoje) {
  const indicador = indicadorTarefa(tarefa, hoje);
  let selo = el.querySelector('[data-indicador-tarefa]');
  if (!selo) {
    selo = document.createElement('span');
    selo.setAttribute('data-indicador-tarefa', '');
    el.appendChild(selo);
  }
  const badge = /** @type {HTMLElement} */ (selo);
  badge.textContent = indicador.texto;
  badge.setAttribute('aria-hidden', 'true');
  badge.style.cssText = `position:absolute;right:-4px;top:-3px;min-width:16px;height:16px;padding:0 2px;box-sizing:border-box;border-radius:999px;border:2px solid #fff;background:${indicador.cor};color:#fff;display:flex;align-items:center;justify-content:center;font:700 9px/1 Inter,Arial,sans-serif;box-shadow:0 1px 3px rgba(0,0,0,.35);pointer-events:none;`;
  const descricao = tituloDoMarcadorTarefa(tarefa, hoje);
  el.title = descricao;
  el.setAttribute('aria-label', descricao);
  // URL enviada pelo usuário continua valendo; falha de download usa o modelo local.
  const img = el.querySelector('img');
  if (img) img.onerror = () => {
    img.onerror = null;
    img.src = urlIconeTarefa(tarefa.prioridade);
  };
}
