/** O catálogo no formato da automação, já sem o que a pessoa não pode ver ou fazer. */
import { CATALOGO } from '../../catalogoSistema/catalogoSistema.js';
import { FONTES as FATOS } from '../../centralEventos/centralEventos.js';
import { camposPermitidos } from '../catalogoDados/catalogoDados.js';
import { indicadorPermitido, recortesDo } from '../indicadores/calcularIndicadores.js';
import { PROPONIVEIS, camposDaOperacao } from './propostas.js';

const primeiraFrase = (/** @type {string} */ t) => t.replace(/\s*\([^)]*\)/g, '').split(/[.;:]\s|\.$/)[0];

/** @param {{ catalogo: ReadonlyMap<string, any>, indicadores: ReadonlyMap<string, any> }} tudo @param {any} [pessoa] @returns {import('../../../../compartilhado/plataforma/automacoes/definicao.js').OQueExiste} */
export const existePara = ({ catalogo, indicadores }, pessoa) => {
  const permite = pessoa ? pessoa.permite : () => true;
  return {
    fontes: Object.fromEntries([...catalogo.values()].flatMap((f) => {
      const campos = camposPermitidos(f, permite);
      return campos?.length ? [[f.id, { nome: f.nome, modulo: f.modulo, natureza: f.natureza, data: f.data ?? null, registro: f.modelo ?? null, chave: f.chave ?? null, campos }]] : [];
    })),
    fatos: Object.fromEntries((pessoa ? pessoa.fatos() : FATOS).map((/** @type {any} */ f) => [f.tipo, { nome: f.descricao, modulo: f.modulo, registro: f.entidade }])),
    indicadores: Object.fromEntries([...indicadores.values()].filter((i) => indicadorPermitido(i, { indicadores, catalogo, permite })).map((i) => [i.id, {
      nome: i.nome, modulo: i.modulo, tipo: i.tipo, casas: i.casas === 'moeda' ? 2 : i.casas, grandeza: i.grandeza, com_periodo: Boolean(i.periodo), recortes: recortesDo(i, catalogo).map((r) => r.campo),
    }])),
    operacoes: Object.fromEntries(PROPONIVEIS.filter((op) => !pessoa || pessoa.podeFazer(op)).map((op) => [op.id, {
      nome: primeiraFrase(op.descricao), modulo: CATALOGO.modulos.find((/** @type {any} */ m) => m.operacoes.some((/** @type {any} */ x) => x.id === op.id))?.id ?? '', campos: camposDaOperacao(op),
    }])),
  };
};
