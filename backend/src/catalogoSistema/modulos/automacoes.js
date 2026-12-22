/**
 * Catálogo do sistema — módulo Automações do MAK IA (D-PROD-599).
 *
 * As automações (D-PROD-591) são regras da empresa que rodam com o chat fechado e só gravam AVISOS internos. Quem
 * cria, altera ou exclui é só o administrador do tenant (a regra fala pela empresa toda): a guarda real é
 * `GUARDAS.automacoes.admin` e a regra pura é `['ADMIN', 'tenant']`. Pelo chat, cada uma dessas três vira um
 * cartão com Confirmar, como qualquer lançamento.
 */

import { TIPO_ALTERAR, TIPO_CRIAR, TIPO_EXCLUIR } from '../../modules/automacoes/automacaoTipos.js';
import { ACAO_ADMIN, CAMPO_RECIBO, TELA_ADMIN } from '../contratoCatalogo.js';

const admin = { guarda: /** @type {[string, string]} */ (['automacoes', 'admin']), exige: /** @type {Array<[string, string]>} */ ([[TELA_ADMIN, ACAO_ADMIN]]) };
const recibo = (tipo) => ({ tipo_operacao: tipo, campo: CAMPO_RECIBO });

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_AUTOMACOES = Object.freeze({
  id: 'automacoes',
  nome: 'Automações do MAK IA',
  versao: 1,
  descricao: 'Regras que rodam sozinhas, com o chat fechado: a cada fato novo (evento) ou uma vez por dia (agenda), gravam avisos internos (resumo dos fatos ou produtos pedindo reposição). Só o administrador cria, altera ou exclui.',
  dados: [
    { entidade: 'Automacao', descricao: 'Uma regra: nome, gatilho (evento ou agenda), tipos de evento, hora do dia, ação e se está ligada.' },
    { entidade: 'AvisoInterno', descricao: 'Um aviso gravado por uma automação, de um módulo, com título e texto.' },
  ],
  operacoes: [
    { id: 'automacoes.consultar', tipo: 'leitura', descricao: 'Lista as automações da empresa (com id, gatilho, última vez que rodou e último erro) e as ações possíveis.', rota: { metodo: 'GET', url: '/automacoes' }, permissao: admin },
    {
      id: 'automacoes.criar', tipo: 'edicao', descricao: 'Cria uma automação. Gatilho evento: escolha os tipos de evento (os do catálogo). Gatilho agenda: escolha a hora (0 a 23, no fuso da fazenda).',
      rota: { metodo: 'POST', url: '/automacoes' }, permissao: admin, recibo: recibo(TIPO_CRIAR), auditoria: ['automacao.criar'],
    },
    {
      id: 'automacoes.alterar', tipo: 'edicao', descricao: 'Altera uma automação (nome, ligar ou desligar, gatilho, eventos, hora, ação); mande só o que muda.',
      rota: { metodo: 'PATCH', url: '/automacoes/:id' }, permissao: admin, recibo: recibo(TIPO_ALTERAR), auditoria: ['automacao.editar'],
    },
    {
      id: 'automacoes.excluir', tipo: 'exclusao', descricao: 'Exclui uma automação; os avisos que ela já deu ficam.',
      rota: { metodo: 'DELETE', url: '/automacoes/:id' }, permissao: admin, recibo: recibo(TIPO_EXCLUIR), auditoria: ['automacao.excluir'],
    },
  ],
  eventos: [],
  // D-PROD-753: como a conversa conhece este módulo. Tipo, obrigatório e limites dos campos vêm do schema da rota.
  conversa: {
    nomes: { 'pt-BR': 'Automações', en: 'Automations' },
    sinonimos: { 'pt-BR': ['aviso', 'regra'] },
    operacoes: {
      'automacoes.criar': { nomes: { 'pt-BR': 'Nova automação', en: 'New automation' } },
      'automacoes.alterar': { nomes: { 'pt-BR': 'Alterar automação', en: 'Change automation' } },
      'automacoes.excluir': { nomes: { 'pt-BR': 'Excluir automação', en: 'Delete automation' } },
    },
  },
});
