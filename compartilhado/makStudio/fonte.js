/**
 * MAK Studio — um módulo criado visto de fora: fonte de dados para relatório, indicador, automação e IA, e os fatos que
 * ele produz. Os campos saem no formato do motor comum e já sem os que a pessoa não vê.
 */

import { podeVerCampo } from './acesso.js';
import { camposVivos } from './definicao.js';
import { campoNoMotor, valoresNoMotor } from './motor.js';
import { textoDoValor } from './registro.js';
import { tipoDe, unidadeDoCampo } from './tipos.js';

/** Fatos fixos, iguais para todo módulo: o módulo vai como filtro, não no nome. */
export const EVENTOS_DO_STUDIO = Object.freeze({
  criar: 'studio.registro.criado', alterar: 'studio.registro.alterado', confirmar: 'studio.registro.confirmado', aprovar: 'studio.registro.confirmado',
  pedir_aprovacao: 'studio.registro.aguardando_aprovacao', recusar: 'studio.registro.recusado', cancelar: 'studio.registro.cancelado', excluir: 'studio.registro.excluido',
});

/** Dado pessoal de contato aparece no formulário para quem pode, mas não entra em relatório, automação nem IA. */
const PESSOAIS = new Set(['telefone', 'email']);
/** @param {any} def @param {import('./acesso.js').GruposDaPessoa} grupos */
const camposDeFora = (def, grupos) => camposVivos(def).filter((c) => c.relatorio !== false && !PESSOAIS.has(c.tipo) && podeVerCampo(c, grupos) && campoNoMotor(c));

const DO_REGISTRO = Object.freeze([
  { id: 'numero', nome: 'Número', tipo: 'inteiro' }, { id: 'situacao', nome: 'Situação', tipo: 'texto' },
  { id: 'criado_em', nome: 'Criado em', tipo: 'instante' }, { id: 'alterado_em', nome: 'Alterado em', tipo: 'instante' },
]);

/**
 * @param {{ id: string, versao: number, documento: any }} modulo @param {import('./acesso.js').GruposDaPessoa} grupos
 */
export const fonteDoModulo = ({ id, versao, documento }, grupos) => ({
  id: `studio.${id}`, modulo: 'mak-studio', nome: documento.nome_plural ?? documento.nome, versao, natureza: 'fato', descricao: documento.descricao ?? '',
  campos: [...DO_REGISTRO, ...camposDeFora(documento, grupos).flatMap((c) => {
    const m = campoNoMotor(c);
    const base = { id: c.id, nome: c.rotulo, ...m, ...(unidadeDoCampo(c) ? { unidade: unidadeDoCampo(c) } : {}) };
    // Vínculo sai como código e como nome, para filtrar por um e mostrar o outro.
    return tipoDe(c.tipo)?.base === 'vinculo' && c.multiplo !== true ? [base, { id: `${c.id}_nome`, nome: `${c.rotulo} (nome)`, tipo: 'texto' }] : [base];
  })],
});

/** Uma linha da fonte. @param {any} documento @param {any} registro @param {import('./acesso.js').GruposDaPessoa} grupos */
export const linhaDaFonte = (documento, registro, grupos) => {
  const campos = camposDeFora(documento, grupos);
  return {
    ...Object.fromEntries(DO_REGISTRO.map(({ id }) => [id, registro[id] ?? null])), ...valoresNoMotor(campos, registro.valores),
    ...Object.fromEntries(campos.filter((c) => tipoDe(c.tipo)?.base === 'vinculo' && c.multiplo !== true).map((c) => [`${c.id}_nome`, textoDoValor(c, registro.valores?.[c.id]) || null])),
  };
};
