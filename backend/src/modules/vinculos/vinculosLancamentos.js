/**
 * D-PROD-740 — por que um LANÇAMENTO não pode ser excluído.
 *
 * O cadastro é preso por quem o cita (`vinculosTipos.js`). O lançamento é preso pelo que aconteceu depois dele, e quem sabe
 * disso é o comando que exclui. Aqui não há segunda regra: roda-se a exclusão DE VERDADE numa transação que sempre volta
 * atrás (`emEnsaioDesfeito`, D-PROD-607), ou a elegibilidade que o módulo já tem, e a recusa dela é a resposta. Os
 * registros citados na recusa viram a lista.
 */

import { randomUUID } from 'node:crypto';

import { emEnsaioDesfeito, getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { excluir as excluirAjuste } from '../estoqueAjustes/ajusteEstoqueService.js';
import { excluir as excluirEntrada } from '../estoqueEntradas/entradaEstoqueService.js';
import { excluir as excluirSaida } from '../estoqueSaidas/saidaEstoqueService.js';
import { elegibilidade as elegibilidadeFinanceira } from '../financeiro/operacaoFinanceiraService.js';
import { excluir as excluirLeitura } from '../leiturasCocho/leituraCochoService.js';
import { excluir as excluirEntradaDeAnimais } from '../lotes/loteService.js';
import { elegibilidadeExclusao as elegibilidadeMovimentacao } from '../movimentacoesMapa/movimentacaoMapaExclusaoService.js';
import { excluirApontamento } from '../processosArea/apontamentoAtividadeService.js';
import { excluirAvulso } from '../processosArea/apontamentoAvulsoService.js';
import { DOCUMENTOS } from './vinculosDocumentos.js';

/** @typedef {{ codigo: string, mensagem: string, detalhes?: any }} Motivo */
/** @typedef {{ doc: string, onde: Record<string, any> }} Citado */
/**
 * @typedef {{ rotulo: string, modelo: string, nome: (r: any) => unknown, avaliar: (contexto: any, r: any) => Promise<Motivo[]>,
 *   tambem?: (r: any) => Citado[] }} LancamentoComVinculos
 * `avaliar` devolve os motivos da recusa (vazio = pode excluir). `tambem`: registros que prendem e a recusa só conta.
 */

/** Recusa que diz "agora não", e não "está preso". */
const PASSAGEIRO = new Set(['CONCURRENCY_CONFLICT']);

/** Roda a exclusão real e desfaz tudo. @param {() => Promise<unknown>} excluir @returns {Promise<Motivo[]>} */
const ensaiar = async (excluir) => {
  try {
    await emEnsaioDesfeito(excluir);
    return [];
  } catch (erro) {
    if (!(erro instanceof AppError) || PASSAGEIRO.has(erro.code) || erro.status >= 500) throw erro;
    return [{ codigo: erro.code, mensagem: erro.message, detalhes: erro.details }];
  }
};

/** O corpo que as exclusões com motivo e versão pedem. @param {any} r */
const corpoDoEnsaio = (r) => ({ empresa_id: r.empresa_id, versao: r.versao, operation_id: `vinculos-${randomUUID()}`, motivo: 'conferência de vínculos' });

const estoque = (/** @type {string} */ rotulo, /** @type {string} */ modelo, /** @type {(c: any, id: string, corpo: any) => Promise<unknown>} */ excluir) => ({
  rotulo, modelo, nome: (/** @type {any} */ r) => r.numero,
  avaliar: (/** @type {any} */ contexto, /** @type {any} */ r) => ensaiar(() => excluir(contexto, r.id, corpoDoEnsaio(r))),
});

export const LANCAMENTOS_COM_VINCULOS = /** @type {Readonly<Record<string, LancamentoComVinculos>>} */ (Object.freeze({
  EntradaEstoque: estoque('Entrada de estoque', 'entradaEstoque', excluirEntrada),
  SaidaEstoque: estoque('Saída de estoque', 'saidaEstoque', excluirSaida),
  AjusteEstoque: estoque('Ajuste de estoque', 'ajusteEstoque', excluirAjuste),
  OperacaoFinanceira: {
    rotulo: 'Lançamento financeiro', modelo: 'operacaoFinanceira', nome: (r) => r.numero,
    // Falta de permissão de quem consulta não é vínculo do lançamento.
    avaliar: async (contexto, r) => (await elegibilidadeFinanceira(contexto, r.id, { empresa_id: r.empresa_id })).excluir.motivos
      .filter((/** @type {any} */ m) => m.codigo !== 'sem_permissao')
      .map(({ codigo, mensagem, ...detalhes }) => ({ codigo, mensagem, detalhes })),
  },
  ApontamentoAtividade: {
    rotulo: 'Atividade', modelo: 'apontamentoAtividade', nome: (r) => r.tipo_atividade_nome,
    avaliar: async (contexto, r) => {
      if (!r.processo_area_etapa_id) return ensaiar(() => excluirAvulso(contexto, r.id));
      const etapa = await getPrismaClient().processoAreaEtapa.findFirst({ where: { cliente_id: r.cliente_id, id: r.processo_area_etapa_id }, select: { processo_area_id: true } });
      return ensaiar(() => excluirApontamento(contexto, String(etapa?.processo_area_id), r.id));
    },
    tambem: (r) => [{ doc: 'DiarioMaquina', onde: { servico_id: r.id, excluido_em: null } }],
  },
  Lote: {
    rotulo: 'Entrada de animais', modelo: 'entradaAnimais', nome: (r) => r.numero_entrada,
    avaliar: (contexto, r) => ensaiar(() => excluirEntradaDeAnimais(contexto, r.id)),
  },
  MovimentacaoMapa: {
    rotulo: 'Movimentação do rebanho', modelo: 'movimentacaoMapa', nome: (r) => r.dados?.tipo,
    avaliar: async (contexto, r) => {
      const e = await elegibilidadeMovimentacao(contexto, r.id);
      return e.elegivel ? [] : [{ codigo: String(e.codigo), mensagem: String(e.motivo), detalhes: e.detalhes }];
    },
  },
  LeituraCocho: {
    rotulo: 'Leitura de cocho', modelo: 'leituraCocho', nome: () => null,
    avaliar: (contexto, r) => ensaiar(() => excluirLeitura(contexto, r.id)),
  },
}));

/** nome do campo no detalhe da recusa → o registro que ele cita */
const CAMPOS_QUE_CITAM = Object.freeze(/** @type {Record<string, (v: string) => Citado>} */ ({
  lancamento_numero: (v) => ({ doc: 'OperacaoFinanceira', onde: { numero: v } }),
  operacao_financeira_id: (v) => ({ doc: 'OperacaoFinanceira', onde: { id: v } }),
  movimento_numero: (v) => ({ doc: 'MovimentacaoEstoque', onde: { numero_movimentacao: v } }),
  posterior_id: (v) => ({ doc: 'MovimentacaoEstoque', onde: { id: v } }),
  movimentacao_id: (v) => ({ doc: 'MovimentacaoMapa', onde: { id: v } }),
}));

/** O que um valor de detalhe cita, em qualquer profundidade. @param {any} v @param {Citado[]} achados @returns {Citado[]} */
const percorrer = (v, achados) => {
  if (Array.isArray(v)) for (const x of v) percorrer(x, achados);
  else if (v && typeof v === 'object') {
    const entidade = v.entidade ?? v.tipo;
    if (typeof v.id === 'string' && typeof entidade === 'string' && Object.hasOwn(DOCUMENTOS, entidade)) achados.push({ doc: entidade, onde: { id: v.id } });
    for (const [campo, valor] of Object.entries(v)) {
      if (typeof valor === 'string' && valor && Object.hasOwn(CAMPOS_QUE_CITAM, campo)) achados.push(CAMPOS_QUE_CITAM[campo](valor));
      else if (valor && typeof valor === 'object') percorrer(valor, achados);
    }
  }
  return achados;
};

/**
 * Os registros que a recusa cita, um filtro por tipo de registro (nunca o próprio lançamento).
 * @param {LancamentoComVinculos} lancamento @param {any} r @param {Motivo[]} motivos @returns {Array<{ doc: string, onde: Record<string, any> }>}
 */
export const citadosNosMotivos = (lancamento, r, motivos) => {
  const citados = [...percorrer(motivos.map((m) => m.detalhes), []), ...(motivos.length ? lancamento.tambem?.(r) ?? [] : [])];
  /** @type {Map<string, Record<string, any>[]>} */
  const porDoc = new Map();
  for (const { doc, onde } of citados) porDoc.set(doc, [...(porDoc.get(doc) ?? []), onde]);
  return [...porDoc].map(([doc, filtros]) => ({ doc, onde: { OR: filtros, ...(DOCUMENTOS[doc].modelo === lancamento.modelo ? { NOT: { id: r.id } } : {}) } }));
};
