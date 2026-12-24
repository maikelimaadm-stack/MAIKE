/**
 * Catálogo do sistema — módulo MAK Studio (D-PROD-740).
 *
 * Três operações para todos os tipos de definição (módulo, aplicativo, relatório, automação…), com o tipo no corpo. Criar
 * e alterar só mexem no rascunho; publicar é outro passo, com permissão própria. Pelo chat, cada uma vira um cartão com
 * Confirmar: a IA propõe, a pessoa publica. Só entra no catálogo com o Studio ligado no servidor.
 */

import { OPERACOES_DA_DEFINICAO } from '../../../../compartilhado/makStudio/servico/index.js';
import { CAMPO_RECIBO } from '../contratoCatalogo.js';

const perm = (/** @type {string} */ guarda, /** @type {string} */ acao) => ({ guarda: /** @type {[string, string]} */ (['studio', guarda]), exige: /** @type {Array<[string, string]>} */ ([['MAK_STUDIO', acao]]) });
/** Quem pode o quê num registro é a linha do módulo dele, conferida no serviço; daqui para lançar pela conversa, basta ter o Studio. */
const NO_REGISTRO = perm('ver', 'visualizar');
/** O comando único dos registros, uma operação por ação. @type {ReadonlyArray<[string, string, string, string, string, string]>} ação, tipo, descrição, fato, nome, nome em inglês */
const ACOES_DO_REGISTRO = [
  ['criar', 'edicao', 'Lança um registro num módulo criado.', 'studio.registro.criado', 'Lançar no controle', 'New record'],
  ['alterar', 'edicao', 'Muda um registro que ainda está aberto.', 'studio.registro.alterado', 'Alterar lançamento', 'Change record'],
  ['confirmar', 'edicao', 'Confirma um registro: passa a valer, ou espera a aprovação que o módulo pede.', 'studio.registro.confirmado', 'Confirmar lançamento', 'Confirm record'],
  ['aprovar', 'edicao', 'Aprova um registro que espera aprovação.', 'studio.registro.confirmado', 'Aprovar lançamento', 'Approve record'],
  ['recusar', 'edicao', 'Recusa um registro que espera aprovação, com o motivo.', 'studio.registro.recusado', 'Recusar lançamento', 'Reject record'],
  ['passar', 'edicao', 'Passa um registro para outra etapa do processo.', 'studio.registro.mudou_de_etapa', 'Passar de etapa', 'Move to stage'],
  ['cancelar', 'cancelamento', 'Cancela um registro confirmado, com o motivo.', 'studio.registro.cancelado', 'Cancelar lançamento', 'Cancel record'],
  ['excluir', 'exclusao', 'Exclui um registro que não está valendo.', 'studio.registro.excluido', 'Excluir lançamento', 'Delete record'],
];
/** O que se grava num módulo criado sem mexer no registro (D-PROD-839). Apagar fica na tela. @type {ReadonlyArray<[string, string, string, string, string, string]>} id, url, descrição, recibo e fato, nome, nome em inglês */
const JUNTO_DO_REGISTRO = [
  ['studio.comentario.criar', '/studio/registros/:id/comentarios', 'Escreve um comentário num registro e avisa quem foi marcado. O registro não muda.', 'studio.comentario', 'Comentar no lançamento', 'Comment on record'],
  ['studio.visao.criar', '/studio/visoes', 'Guarda a lista de um módulo com um nome: a busca, os filtros, a ordem e as colunas.', 'studio.visao.criar', 'Guardar a visão', 'Save view'],
];
const recibo = (/** @type {string} */ tipo) => ({ tipo_operacao: tipo, campo: CAMPO_RECIBO });

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_STUDIO = Object.freeze({
  id: 'studio',
  nome: 'MAK Studio',
  versao: 1,
  descricao: 'Onde se criam módulos e aplicativos sem programar: rascunho, versões, publicação para teste e para todos.',
  dados: [
    { entidade: 'Definicao', descricao: 'Um módulo, aplicativo ou outro tipo criado sem programar: o rascunho, a situação e quem recebe.' },
    { entidade: 'DefinicaoVersao', descricao: 'Uma versão publicada, que nunca muda.' },
    { entidade: 'RegistroStudio', descricao: 'Um lançamento feito num módulo criado.' },
    { entidade: 'RegistroStudioComentario', descricao: 'Um comentário num lançamento.' },
    { entidade: 'VisaoStudio', descricao: 'A lista de um módulo como a pessoa a deixou, com um nome.' },
  ],
  operacoes: [
    { id: 'studio.definicao.listar', tipo: 'leitura', descricao: 'Lista o que já foi criado, com o tipo, a situação e as versões publicadas.', rota: { metodo: 'GET', url: '/studio/definicoes' }, permissao: perm('ver', 'visualizar') },
    { id: 'studio.definicao.abrir', tipo: 'leitura', descricao: 'Abre uma definição: o rascunho, o que falta para publicar, o que mudaria e as versões.', rota: { metodo: 'GET', url: '/studio/definicoes/:id' }, permissao: perm('ver', 'visualizar') },
    {
      id: 'studio.definicao.criar', tipo: 'edicao', descricao: 'Cria uma definição em rascunho: mande o documento, ou o tipo e o nome, com alterações por cima se quiser. Não publica.',
      rota: { metodo: 'POST', url: '/studio/definicoes' }, permissao: perm('configurar', 'configurar'), recibo: recibo(OPERACOES_DA_DEFINICAO.criar), auditoria: ['definicao.criar'],
    },
    {
      id: 'studio.definicao.alterar', tipo: 'edicao', descricao: 'Muda o rascunho por uma lista de alterações, com a versão que foi lida. Quem usa a versão publicada não vê a mudança.',
      rota: { metodo: 'PATCH', url: '/studio/definicoes/:id' }, permissao: perm('configurar', 'configurar'), recibo: recibo(OPERACOES_DA_DEFINICAO.alterar), auditoria: ['definicao.alterar'],
    },
    {
      id: 'studio.definicao.publicar', tipo: 'edicao', descricao: 'Libera para teste: cria uma versão nova, que só quem monta e quem testa recebe. Liberar para todos é na tela do MAK Studio.',
      // D-PROD-762: pela conversa, só para teste. Para todos é decisão de quem abriu, testou e aperta na tela.
      rota: { metodo: 'POST', url: '/studio/definicoes/:id/publicar' }, corpo_fixo: { para: 'teste' }, permissao: perm('publicar', 'publicar'), recibo: recibo(OPERACOES_DA_DEFINICAO.publicar), auditoria: ['definicao.publicar'],
    },
    ...ACOES_DO_REGISTRO.map(([acao, tipo, descricao, fato]) => ({
      id: `studio.registro.${acao}`, tipo, descricao, rota: { metodo: 'POST', url: '/studio/registros' }, corpo_fixo: { acao }, permissao: NO_REGISTRO, recibo: recibo('studio.registro'), auditoria: [fato],
    })),
    ...JUNTO_DO_REGISTRO.map(([id, url, descricao, tipo]) => ({
      id, tipo: 'edicao', descricao, rota: { metodo: 'POST', url }, permissao: NO_REGISTRO, recibo: recibo(tipo), auditoria: [id === 'studio.visao.criar' ? 'studio.visao.criada' : 'studio.comentario.criado'],
    })),
  ],
  eventos: [],
  // D-PROD-753: os três seguem lançáveis pela conversa, com o cartão.
  conversa: {
    nomes: { 'pt-BR': 'MAK Studio', en: 'MAK Studio' },
    operacoes: {
      'studio.definicao.criar': { nomes: { 'pt-BR': 'Criar no MAK Studio', en: 'Create in MAK Studio' } },
      'studio.definicao.alterar': { nomes: { 'pt-BR': 'Alterar no MAK Studio', en: 'Change in MAK Studio' } },
      'studio.definicao.publicar': { nomes: { 'pt-BR': 'Liberar para teste no MAK Studio', en: 'Release for testing in MAK Studio' } },
      ...Object.fromEntries(ACOES_DO_REGISTRO.map(([acao, , , , nome, en]) => [`studio.registro.${acao}`, { nomes: { 'pt-BR': nome, en } }])),
      ...Object.fromEntries(JUNTO_DO_REGISTRO.map(([id, , , , nome, en]) => [id, { nomes: { 'pt-BR': nome, en } }])),
    },
  },
});
