/**
 * De onde vêm as regras publicadas: a base de definições do MAK Studio (tipo `automacao`). Enquanto ela não está no banco,
 * não há regra nenhuma e o agendador segue só com as automações de sempre.
 *
 * @typedef {{ id: string, cliente_id: string, versao: number, empresas: string[]|null, autor_id: string }} RegraPublicada  `empresas` nulo = todas; `autor_id`: quem publicou a versão
 * @typedef {{ publicadas: (db: any) => Promise<RegraPublicada[]>, documento: (db: any, clienteId: string, id: string, versao: number) => Promise<any> }} LeitorDeRegras
 */
/** @type {LeitorDeRegras} */
const NENHUMA = Object.freeze({ publicadas: async () => [], documento: async () => null });
let leitor = NENHUMA;
/** @type {LeitorDeRegras} */
export const REGRAS = Object.freeze({
  publicadas: (/** @type {any} */ db) => leitor.publicadas(db),
  documento: (/** @type {any} */ db, /** @type {string} */ clienteId, /** @type {string} */ id, /** @type {number} */ versao) => leitor.documento(db, clienteId, id, versao),
});
/** @param {LeitorDeRegras|null} novo */
export const usarRegras = (novo) => { leitor = novo ?? NENHUMA; };
