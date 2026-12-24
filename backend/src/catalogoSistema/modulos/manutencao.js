/**
 * Catálogo do sistema — módulo Manutenção de máquinas (D-PROD-752, rotas da D-PROD-644).
 *
 * Concluir, corrigir e mexer nos planos ficam de fora até a rota permitir: sem recibo ou sem a empresa no corpo.
 */

import { TIPO_MANUTENCAO_LANCAR } from '../../modules/manutencao/manutencaoBemService.js';
import { CAMPO_RECIBO, leitura } from '../contratoCatalogo.js';

/** @param {[string, string] | null} guarda @param {Array<[string, string]>} exige */
const perm = (guarda, exige) => ({ guarda, exige });
const verManutencao = perm(['manutencaoBem', 'ver'], [['PATRIMONIO_BENS', 'visualizar'], ['LANCAR_ATIVIDADE', 'visualizar']]);
const DO_BEM = { alvos: [{ cadastro: 'bem_patrimonial', campo: 'bem_id' }] };

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_MANUTENCAO = Object.freeze({
  id: 'manutencao',
  nome: 'Manutenção de máquinas',
  versao: 1,
  descricao: 'Manutenções das máquinas, com responsável, peças, oficina e horas paradas, e os planos de preventiva.',
  dados: [
    { entidade: 'ManutencaoBem', descricao: 'Uma manutenção de um bem: tipo, descrição, data, leitura, oficina, peças e se já foi concluída.' },
    { entidade: 'PlanoManutencaoBem', descricao: 'Plano de preventiva de um bem, por uso (medidor) ou por dias.' },
  ],
  operacoes: [
    leitura('manutencao.consultar', 'Manutenções e o responsável, por máquina (bem_id) e situacao (ABERTA ou CONCLUIDA).', '/manutencoes-bem', verManutencao, DO_BEM),
    leitura('manutencao.planos.consultar', 'Lista os planos de preventiva, com o que falta para vencer.', '/planos-manutencao-bem', verManutencao, DO_BEM),
    {
      id: 'manutencao.confirmar', tipo: 'confirmacao', descricao: 'Lança uma manutenção de uma máquina (bem_id, tipo PREVENTIVA ou CORRETIVA, descricao, data); peças em itens saem do estoque; o responsável vem de maquinas.responsaveis.consultar. Com data_conclusao já entra concluída.',
      rota: { metodo: 'POST', url: '/manutencoes-bem' },
      permissao: perm(['manutencaoBem', 'criar'], [['PATRIMONIO_BENS', 'novo'], ['PATRIMONIO_BENS', 'salvar'], ['LANCAR_ATIVIDADE', 'novo']]),
      recibo: { tipo_operacao: TIPO_MANUTENCAO_LANCAR, campo: CAMPO_RECIBO }, auditoria: ['create'], emite: ['manutencao.lancada'], ...DO_BEM,
    },
  ],
  eventos: [
    { id: 'manutencao.lancada', descricao: 'Uma manutenção foi lançada para uma máquina.', entidade: 'ManutencaoBem', origem: 'manutencao.confirmar' },
  ],
  // D-PROD-753: como a conversa conhece este módulo. Tipo, obrigatório e limites dos campos vêm do schema da rota.
  conversa: {
    nomes: { 'pt-BR': 'Manutenção', en: 'Maintenance' },
    sinonimos: { 'pt-BR': ['revisão'] },
    operacoes: {
      'manutencao.confirmar': { nomes: { 'pt-BR': 'Manutenção de máquina', en: 'Machine maintenance' }, sinonimos: { 'pt-BR': ['troca de óleo', 'conserto', 'oficina'] },
        documentos: [
          { tipo: 'ordem_de_servico', formas: ['imagem', 'pdf'], campos: ['data_conclusao', 'observacao'] },
        ],
      },
    },
  },
});
