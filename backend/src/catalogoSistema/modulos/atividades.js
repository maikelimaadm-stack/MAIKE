/**
 * Catálogo do sistema — módulo Atividades do campo (D-PROD-752).
 *
 * Só declara rotas que a tela Lançar atividade já usa. Num pasto só, o lançamento continua em `cadastros.atividade.confirmar`.
 */

import { TIPO_AVULSO_LOTE } from '../../modules/processosArea/apontamentoAvulsoService.js';
import { CAMPO_RECIBO, leitura } from '../contratoCatalogo.js';

/** @param {[string, string] | null} guarda @param {Array<[string, string]>} exige */
const perm = (guarda, exige) => ({ guarda, exige });
const verAtividade = perm(['lancarAtividade', 'ver'], [['LANCAR_ATIVIDADE', 'visualizar']]);

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_ATIVIDADES = Object.freeze({
  id: 'atividades',
  nome: 'Atividades do campo',
  versao: 1,
  descricao: 'O que foi feito nos pastos (roçada, adubação, reforma), com produtos, máquinas e mão de obra, e os serviços já concluídos.',
  dados: [
    { entidade: 'ApontamentoAtividade', descricao: 'Uma atividade lançada: tipo, data, pasto ou centro de custo, quantidade, produtos, máquinas e mão de obra.' },
    { entidade: 'ServicoConcluido', descricao: 'Um serviço dado como terminado num pasto, com quem e quando.' },
  ],
  operacoes: [
    leitura('atividades.consultar', 'Lista as atividades lançadas, por pasto (area_id), tipo_atividade_id, máquina (bem_id), pessoa (parceiro_id) e período (de, ate).', '/processos-area/avulsos', verAtividade, { alvos: [{ cadastro: 'bem_patrimonial', campo: 'bem_id' }] }),
    leitura('atividades.servicos_concluidos.consultar', 'Serviços já concluídos, com a data e quem concluiu.', '/processos-area/servicos-concluidos', verAtividade),
    {
      id: 'atividades.varios_pastos.confirmar', tipo: 'confirmacao', descricao: 'Lança a mesma atividade em dois ou mais pastos de uma vez (area_ids, tipo_atividade_id, data). Num pasto só, use cadastros.atividade.confirmar.',
      rota: { metodo: 'POST', url: '/processos-area/avulsos/lote' }, permissao: perm(['lancarAtividade', 'criar'], [['LANCAR_ATIVIDADE', 'novo']]),
      recibo: { tipo_operacao: TIPO_AVULSO_LOTE, campo: CAMPO_RECIBO }, auditoria: ['create'], emite: ['atividades.lancada'],
    },
  ],
  eventos: [
    { id: 'atividades.lancada', descricao: 'Uma atividade foi lançada num pasto ou centro de custo.', entidade: 'ApontamentoAtividade', origem: 'atividades.varios_pastos.confirmar' },
  ],
  // D-PROD-753: como a conversa conhece este módulo. Tipo, obrigatório e limites dos campos vêm do schema da rota.
  conversa: {
    nomes: { 'pt-BR': 'Atividades', en: 'Activities' },
    sinonimos: { 'pt-BR': ['serviço no pasto'] },
    operacoes: {
      'atividades.varios_pastos.confirmar': { nomes: { 'pt-BR': 'Atividade em vários pastos', en: 'Activity in several pastures' } },
    },
  },
});
