/**
 * De onde vêm as regras publicadas: a base de definições do módulo (tipo `automacao`), só a versão publicada para todos.
 *
 * @typedef {{ id: string, cliente_id: string, versao: number, empresas: string[]|null, autor_id: string }} RegraPublicada  `empresas` nulo = todas; `autor_id`: quem publicou a versão
 * @typedef {{ publicadas: (db: any) => Promise<RegraPublicada[]>, documento: (db: any, clienteId: string, id: string, versao: number) => Promise<any> }} LeitorDeRegras
 */
import { TIPO_AUTOMACAO } from '../../../../compartilhado/plataforma/automacoes/index.js';

/** @type {LeitorDeRegras} */
export const DAS_DEFINICOES = Object.freeze({
  publicadas: async (db) => {
    const vivas = await db.definicao.findMany({
      where: { tipo: TIPO_AUTOMACAO, situacao: 'publicado', versao_real: { not: null }, cliente: { ativo: true } }, select: { id: true, cliente_id: true, versao_real: true, acesso: true }, orderBy: [{ cliente_id: 'asc' }, { id: 'asc' }],
    });
    if (!vivas.length) return [];
    const versoes = await db.definicaoVersao.findMany({ where: { OR: vivas.map((/** @type {any} */ d) => ({ cliente_id: d.cliente_id, definicao_id: d.id, numero: d.versao_real })) }, select: { cliente_id: true, definicao_id: true, criado_por: true } });
    const autor = new Map(versoes.map((/** @type {any} */ v) => [`${v.cliente_id}|${v.definicao_id}`, v.criado_por]));
    return vivas.flatMap((/** @type {any} */ d) => {
      const autor_id = autor.get(`${d.cliente_id}|${d.id}`);
      return autor_id ? [{ id: d.id, cliente_id: d.cliente_id, versao: d.versao_real, empresas: d.acesso?.empresas ?? null, autor_id }] : [];
    });
  },
  documento: async (db, cliente_id, definicao_id, numero) => (await db.definicaoVersao.findUnique({ where: { cliente_id_definicao_id_numero: { cliente_id, definicao_id, numero } }, select: { documento: true } }))?.documento ?? null,
});
let leitor = DAS_DEFINICOES;
/** @type {LeitorDeRegras} */
export const REGRAS = Object.freeze({
  publicadas: (/** @type {any} */ db) => leitor.publicadas(db),
  documento: (/** @type {any} */ db, /** @type {string} */ clienteId, /** @type {string} */ id, /** @type {number} */ versao) => leitor.documento(db, clienteId, id, versao),
});
/** Outra origem, para os testes. @param {LeitorDeRegras|null} novo */
export const usarRegras = (novo) => { leitor = novo ?? DAS_DEFINICOES; };
