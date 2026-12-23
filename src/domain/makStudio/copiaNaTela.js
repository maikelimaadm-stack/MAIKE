/** MAK Studio (D-PROD-811) — o que se diz ao copiar um módulo, guardá-lo num arquivo e trazê-lo de volta. */
import { t } from '@/lib/i18n';
import { nomeDoEfeito } from './textosDoStudio';
import { semAcento } from '../../../compartilhado/makStudio/constantes.js';

/** @typedef {import('../../../compartilhado/makStudio/copia.js').Sobra} Sobra */
/** O nome da cópia, antes de ver se já existe um igual. @param {string} nome */
export const copiaDe = (nome) => t('studio.copiaDe', 'Cópia de {{nome}}', { nome });
/** @type {Record<Sobra['que'], (nome: string) => string>} */
const FRASE = {
  campo: (nome) => t('studio.sobraCampo', 'O campo "{{nome}}", ligado a um módulo que ficou de fora.', { nome }),
  item: (nome) => t('studio.sobraItem', '"{{nome}}", no aplicativo, ligado a um módulo que ficou de fora.', { nome }),
  conta: (nome) => t('studio.sobraConta', 'O campo "{{nome}}", porque a conta dele usa um cadastro desta conta.', { nome }),
  condicao: (nome) => t('studio.sobraCondicao', 'A condição de "{{nome}}", que compara com um cadastro já escolhido.', { nome }),
  padrao: (nome) => t('studio.sobraPadrao', 'O cadastro que já vinha escolhido em "{{nome}}".', { nome }),
  regra: (nome) => t('studio.sobraRegra', 'A regra "{{nome}}", que compara com um cadastro já escolhido.', { nome }),
  integracao: (nome) => t('studio.sobraEfeito', '"{{nome}}", que dependia de um cadastro já escolhido.', { nome: nomeDoEfeito(nome) }),
  aprovacao: () => t('studio.sobraAprovacao', 'A condição da aprovação. A cópia pede aprovação sempre.'),
  passagem: (nome) => t('studio.sobraPassagem', 'A condição para passar para "{{nome}}".', { nome }),
};
/** @param {readonly Sobra[]} sobras @returns {string[]} */
export const sobrasEmPalavras = (sobras) => [...new Set(sobras.map((s) => FRASE[s.que](s.nome)))];

/** @param {{ codigo: string, mensagem: string }} r @returns {string} */
export const recusaDoArquivo = ({ codigo, mensagem }) => {
  if (codigo === 'grande') return t('studio.arquivoGrande', 'O arquivo é grande demais para ser de um módulo do MAK Studio.');
  if (codigo === 'versao') return t('studio.arquivoDeOutraVersao', 'Este arquivo é de outra versão do MAK Studio. Guarde o módulo de novo na conta de onde ele veio.');
  if (codigo === 'definicao') return t('studio.arquivoComErro', 'O arquivo tem um erro e não pode ser usado: {{erro}}.', { erro: mensagem });
  return t('studio.arquivoDesconhecido', 'Este arquivo não é de um módulo do MAK Studio.');
};
/** @param {string} nome */
export const nomeDoArquivoDoModulo = (nome) => `${semAcento(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'modulo'}.json`;
