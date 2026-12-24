/** Os avisos das automações na tela (D-PROD-805): os nomes, por quanto tempo adiar e para onde o Abrir leva. */
import { t } from '@/lib/i18n';
import { destinoDoVinculo } from '@/lib/vinculos/textosDosVinculos';
import { urlDoModuloCriado } from '@/lib/menuConfig';

/** A fonte de um módulo criado no Studio, como ela sai no aviso. */
const DE_MODULO = 'studio.';

/** @typedef {{ id: string, modulo: string, categoria: string, prioridade: string, titulo: string, texto: string, automacao_id: string|null, registro_tipo: string|null, registro_id: string|null, resolvido_em: string|null, criado_em: string, lido_em: string|null, arquivado_em: string|null, adiado_ate: string|null, novo: boolean }} Aviso */
/** @typedef {'novos'|'todos'|'adiados'|'arquivados'} VistaDosAvisos */

/** @type {ReadonlyArray<VistaDosAvisos>} */
export const VISTAS = Object.freeze(/** @type {const} */ (['novos', 'todos', 'adiados', 'arquivados']));
/** @type {Readonly<Record<VistaDosAvisos, string>>} */
export const NOME_DA_VISTA = Object.freeze({
  get novos() { return t('automation.avisosNovos', 'Novos'); }, get todos() { return t('automation.avisosTodos', 'Todos'); },
  get adiados() { return t('automation.avisosAdiados', 'Adiados'); }, get arquivados() { return t('automation.avisosArquivados', 'Arquivados'); },
});
/** @type {Readonly<Record<VistaDosAvisos, string>>} */
export const VAZIO_DA_VISTA = Object.freeze({
  get novos() { return t('automation.nenhumAvisoNovo', 'Nenhum aviso novo.'); }, get todos() { return t('automation.nenhumAviso', 'Nenhum aviso ainda. Eles aparecem aqui quando uma automação achar algo.'); },
  get adiados() { return t('automation.nenhumAdiado', 'Nenhum aviso adiado.'); }, get arquivados() { return t('automation.nenhumArquivado', 'Nenhum aviso arquivado.'); },
});

/** @type {Readonly<Record<string, () => string>>} */
const CATEGORIAS = Object.freeze({
  informacao: () => t('automation.catInformacao', 'Informação'), pendencia: () => t('automation.catPendencia', 'Pendência'), aprovacao: () => t('automation.catAprovacao', 'Aprovação'),
  alerta: () => t('automation.catAlerta', 'Alerta'), tarefa: () => t('automation.catTarefa', 'Tarefa'), estoque: () => t('automation.catEstoque', 'Estoque'), financeiro: () => t('automation.catFinanceiro', 'Financeiro'),
  pecuaria: () => t('automation.catPecuaria', 'Pecuária'), maquinas: () => t('automation.catMaquinas', 'Máquinas'), agricultura: () => t('automation.catAgricultura', 'Agricultura'),
  sistema: () => t('automation.catSistema', 'Sistema'), sincronizacao: () => t('automation.catSincronizacao', 'Sincronização'),
});
export const nomeDaCategoria = (/** @type {string} */ id) => CATEGORIAS[id]?.() ?? id;

/** As escolhas de tipo, na ordem do nome. @returns {Array<{ value: string, label: string }>} */
export const tiposDeAviso = () => Object.keys(CATEGORIAS).map((id) => ({ value: id, label: nomeDaCategoria(id) })).sort((a, b) => a.label.localeCompare(b.label));

/** Por quantos dias dá para adiar. */
export const ADIAR = Object.freeze([
  { dias: 1, get rotulo() { return t('automation.adiarAmanha', 'Adiar para amanhã'); } },
  { dias: 3, get rotulo() { return t('automation.adiar3Dias', 'Adiar 3 dias'); } },
  { dias: 7, get rotulo() { return t('automation.adiarSemana', 'Adiar 1 semana'); } },
  { dias: 30, get rotulo() { return t('automation.adiarMes', 'Adiar 30 dias'); } },
]);
const HORA_DE_VOLTAR = 6;
/** O adiado volta de manhã cedo, no dia escolhido. @param {number} dias @param {Date} [agora] */
export const voltaEm = (dias, agora = new Date()) => new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + dias, HORA_DE_VOLTAR).toISOString();

/**
 * Para onde o Abrir do aviso leva: o registro (de um módulo criado ou do sistema) ou os lançamentos prontos. `null` = o aviso só informa.
 * @param {Pick<Aviso, 'registro_tipo'|'registro_id'> & { numero?: string|number|null, titulo_do_registro?: string|null, dados?: any }} a o aviso, ou o registro que um lançamento gravou @param {string} empresaId
 * @returns {{ tipo: 'modulo'|'relatorio', url: string } | { tipo: 'registro', destino: NonNullable<ReturnType<typeof destinoDoVinculo>> } | { tipo: 'propostas' } | null}
 */
export const destinoDoAviso = (a, empresaId) => {
  if (a.registro_tipo === 'PropostaAutomacao') return { tipo: 'propostas' };
  if (!a.registro_tipo || !a.registro_id) return null;
  if (a.registro_tipo === 'Relatorio') return { tipo: 'relatorio', url: `MakStudio?parte=relatorios&relatorio=${encodeURIComponent(`d:${a.registro_id}`)}` };
  if (a.registro_tipo.startsWith(DE_MODULO)) return { tipo: 'modulo', url: `${urlDoModuloCriado(a.registro_tipo.slice(DE_MODULO.length))}&r=${encodeURIComponent(a.registro_id)}` };
  const destino = destinoDoVinculo({ tipo_registro: a.registro_tipo, id: a.registro_id, numero: a.numero ?? a.dados?.registro?.numero ?? undefined, titulo: a.titulo_do_registro ?? a.dados?.registro?.titulo ?? undefined }, empresaId);
  return destino ? { tipo: 'registro', destino } : null;
};
