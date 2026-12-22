/**
 * MAK Studio — o ciclo comum de TODA definição: rascunho, conferência, alterações, comparação e publicação.
 *
 * Módulo e aplicativo são do Studio. Relatório, automação e indicador usam o mesmo ciclo: a frente dona entrega o tipo
 * (como se confere, que alterações aceita e o que muda entre versões) e ganha rascunho, versões, desfazer e publicação
 * sem escrever outro. Nenhum tipo se registra sozinho: quem monta o sistema passa a lista, em código revisado.
 */

import { OPERACOES_COMUNS, OPERACOES_DA_EXTENSAO, OPERACOES_DO_APLICATIVO, OPERACOES_DO_MODULO, aplicarNaDefinicao } from './alteracoes.js';
import { aplicativoVazio, conferirAplicativo } from './aplicativo.js';
import { conferirModulo, moduloVazio } from './definicao.js';
import { TIPO_EXTENSAO, chaveDaExtensao, compararExtensoes, conferirExtensao, extensaoVazia } from './extensao.js';
import { compararVersoes, impedemPublicar } from './versoes.js';

/**
 * @typedef {{ ok: boolean, guardavel: boolean, problemas: import('./definicao.js').Problema[] }} Conferencia
 * @typedef {{
 *   id: string, nome: string, vazia?: (nome: string) => any,
 *   conferir: (documento: any, contexto: any) => Conferencia,
 *   operacoes: Readonly<Record<string, import('./alteracoes.js').Operacao>>,
 *   comparar?: (antes: any, depois: any) => import('./versoes.js').Mudanca[], chave?: (documento: any) => string|null,
 * }} TipoDeDefinicao `comparar`: padrão, a comparação do núcleo; `vazia`: de onde nasce quem é criado só por alterações;
 *   `chave`: para o tipo de que só existe uma definição por chave (uma extensão por cadastro).
 */

/** @type {readonly TipoDeDefinicao[]} */
export const TIPOS_DO_STUDIO = Object.freeze([
  Object.freeze({ id: 'modulo', nome: 'Módulo', vazia: moduloVazio, conferir: conferirModulo, operacoes: OPERACOES_DO_MODULO }),
  Object.freeze({ id: 'aplicativo', nome: 'Aplicativo', vazia: aplicativoVazio, conferir: conferirAplicativo, operacoes: OPERACOES_DO_APLICATIVO }),
  Object.freeze({ id: TIPO_EXTENSAO, nome: 'Campos de um cadastro', vazia: extensaoVazia, conferir: conferirExtensao, comparar: compararExtensoes, operacoes: OPERACOES_DA_EXTENSAO, chave: chaveDaExtensao }),
]);

/** @type {import('./definicao.js').Problema} */
const SEM_TIPO = Object.freeze({ codigo: 'tipo_invalido', caminho: 'tipo', mensagem: 'o tipo da definição não existe', impede: 'rascunho' });

/** @param {readonly TipoDeDefinicao[]} [tipos] */
export const criarCicloDeDefinicoes = (tipos = TIPOS_DO_STUDIO) => {
  const mapa = new Map(tipos.map((t) => [t.id, t]));
  if (mapa.size !== tipos.length) throw new Error('MAK Studio: tipo de definição repetido');
  const comparar = (/** @type {any} */ antes, /** @type {any} */ depois) => (mapa.get(depois?.tipo)?.comparar ?? compararVersoes)(antes, depois);
  /** @param {any} documento @param {any} [contexto] @returns {Conferencia} */
  const conferir = (documento, contexto = {}) => mapa.get(documento?.tipo)?.conferir(documento, contexto) ?? { ok: false, guardavel: false, problemas: [{ ...SEM_TIPO }] };
  return Object.freeze({
    tipos: () => [...mapa.values()].map(({ id, nome, operacoes }) => ({ id, nome, operacoes: [...Object.keys(OPERACOES_COMUNS), ...Object.keys(operacoes)] })),
    conferir,
    comparar,
    /** Documento em branco do tipo, ou `null` se ele não nasce em branco. @param {string} tipo @param {string} nome */
    vazia: (tipo, nome) => mapa.get(tipo)?.vazia?.(nome) ?? null,
    /** O que o faz único no cliente, ou `null`. @param {any} documento */
    chave: (documento) => mapa.get(documento?.tipo)?.chave?.(documento) ?? null,
    /** @param {any} definicao @param {any[]} alteracoes @param {{ publicados?: Iterable<string> }} [o] */
    alterar: (definicao, alteracoes, o = {}) => aplicarNaDefinicao(definicao, alteracoes, { ...o, operacoes: { ...OPERACOES_COMUNS, ...(mapa.get(definicao?.tipo)?.operacoes ?? {}) } }),
    /**
     * Pode virar versão? Junta a conferência com o que quebraria o que já foi gravado na versão anterior.
     * @param {any} rascunho @param {any|null} publicada @param {any} [contexto]
     */
    paraPublicar: (rascunho, publicada, contexto = {}) => {
      const { problemas } = conferir(rascunho, contexto);
      const mudancas = publicada ? comparar(publicada, rascunho) : [];
      const quebram = impedemPublicar(mudancas);
      const igual = Boolean(publicada) && !mudancas.length;
      return { ok: !problemas.length && !quebram.length && !igual, problemas, mudancas, quebram, igual };
    },
  });
};

/** O ciclo só com os tipos do Studio (para o núcleo rodar sozinho). */
export const CICLO_DO_STUDIO = criarCicloDeDefinicoes();
export const conferirDefinicao = CICLO_DO_STUDIO.conferir;
export const aplicarAlteracoes = CICLO_DO_STUDIO.alterar;
