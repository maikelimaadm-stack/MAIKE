/** O catálogo no formato da automação, já sem o que a pessoa não pode ver ou fazer. */
import { CATALOGO, buscarOperacao } from '../../catalogoSistema/catalogoSistema.js';
import { FONTES as FATOS } from '../../centralEventos/centralEventos.js';
import { camposPermitidos, datasDaFonte } from '../catalogoDados/catalogoDados.js';
import { indicadorPermitido, recortesDo } from '../indicadores/calcularIndicadores.js';
import { operacaoDoModulo } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { PROPONIVEIS, camposDaOperacao } from './propostas.js';

/** Fato que tira o registro do ar: a lista dele já não o traz quando a automação olha. */
const DESFAZEM = new Set(FATOS.filter((f) => ['cancelamento', 'exclusao'].includes(buscarOperacao(f.origem)?.tipo)).map((f) => f.tipo));
/** De onde o valor sai é assunto do servidor: não vai para a tela nem para a conversa. */
const DO_SERVIDOR = new Set(['caminho', 'senao', 'busca', 'converte', 'exige', 'ler', 'liga']);
/** @param {any} c */
const paraMostrar = (c) => Object.fromEntries(Object.entries(c).filter(([k]) => !DO_SERVIDOR.has(k)));
const primeiraFrase = (/** @type {string} */ t) => t.replace(/\s*\([^)]*\)/g, '').split(/[.;:]\s|\.$/)[0];

/** @param {{ catalogo: ReadonlyMap<string, any>, indicadores: ReadonlyMap<string, any> }} tudo @param {any} [pessoa] @returns {import('../../../../compartilhado/plataforma/automacoes/definicao.js').OQueExiste} */
export const existePara = ({ catalogo, indicadores }, pessoa) => {
  const permite = pessoa ? pessoa.permite : () => true;
  return {
    fontes: Object.fromEntries([...catalogo.values()].flatMap((f) => {
      const campos = camposPermitidos(f, permite);
      return campos?.length ? [[f.id, { nome: f.nome, modulo: f.modulo, natureza: f.natureza, data: f.data ?? null, datas: datasDaFonte(f), ...(f.periodo_livre ? { periodo_livre: true } : {}), registro: f.registro ?? f.modelo ?? null, chave: f.chave ?? null, campos: campos.map(paraMostrar) }]] : [];
    })),
    fatos: Object.fromEntries([
      ...(pessoa ? pessoa.fatos() : FATOS).map((/** @type {any} */ f) => [f.tipo, { nome: f.descricao, modulo: f.modulo, registro: f.registro?.entidade ?? f.entidade, ...(DESFAZEM.has(f.tipo) ? { desfaz: true } : {}) }]),
      // Os dos módulos criados vêm com o módulo, que já é só o que a pessoa vê.
      ...[...catalogo.values()].flatMap((f) => f.fatos ?? []).map((/** @type {any} */ { tipo, ...f }) => [tipo, f]),
    ]),
    indicadores: Object.fromEntries([...indicadores.values()].filter((i) => indicadorPermitido(i, { indicadores, catalogo, permite })).map((i) => [i.id, {
      nome: i.nome, modulo: i.modulo, tipo: i.tipo, casas: i.casas === 'moeda' ? 2 : i.casas, grandeza: i.grandeza, com_periodo: Boolean(i.periodo), recortes: recortesDo(i, catalogo).map((r) => r.campo), ...(i.proprio ? { proprio: true, ...(i.periodo ? { periodo_padrao: i.periodo.padrao } : {}), ...(i.objetivo ? { meta: i.objetivo } : {}) } : {}),
    }])),
    operacoes: Object.fromEntries([
      ...PROPONIVEIS.filter((op) => !pessoa || pessoa.podeFazer(op)).map((op) => [op.id, {
        nome: primeiraFrase(op.descricao), modulo: CATALOGO.modulos.find((/** @type {any} */ m) => m.operacoes.some((/** @type {any} */ x) => x.id === op.id))?.id ?? '', campos: camposDaOperacao(op),
      }]),
      ...[...catalogo.values()].filter((f) => f.lancar).map((f) => [operacaoDoModulo(f.lancar.id), { nome: `Lançar em ${f.nome}`, modulo: 'studio', campos: f.lancar.campos, lanca_em: f.nome, ...(f.lancar.impede ? { impede: f.lancar.impede } : {}) }]),
    ]),
  };
};
