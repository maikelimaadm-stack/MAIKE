/**
 * Catálogo do sistema — módulo Bebedouros (D-PROD-752).
 *
 * As listas não têm guarda na rota (qualquer pessoa da conta lê). Aqui elas pedem a tela: `guarda: null` marca que o
 * catálogo é mais fechado que a rota, nunca o contrário. Lançar fica de fora: o esquema da rota é aberto, e a conversa não
 * saberia que campos pedir.
 */

import { leitura } from '../contratoCatalogo.js';

/** @param {[string, string] | null} guarda @param {Array<[string, string]>} exige */
const perm = (guarda, exige) => ({ guarda, exige });
const verBebedouros = perm(null, [['BEBEDOUROS', 'visualizar']]);

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_BEBEDOUROS = Object.freeze({
  id: 'bebedouros',
  nome: 'Bebedouros',
  versao: 1,
  descricao: 'Os bebedouros da fazenda e o que já foi lançado neles (limpeza, conserto, nível da água).',
  dados: [
    { entidade: 'Bebedouro', descricao: 'Um bebedouro: nome, pasto, tipo, capacidade e situação.' },
    { entidade: 'BebedouroHistorico', descricao: 'Um lançamento num bebedouro, com a data e o que foi feito.' },
  ],
  operacoes: [
    leitura('bebedouros.consultar', 'Lista os bebedouros da fazenda.', '/bebedouros', verBebedouros),
    leitura('bebedouros.historico.consultar', 'Os lançamentos feitos nos bebedouros.', '/bebedouros-historico', verBebedouros),
  ],
  eventos: [],
  // D-PROD-753: como a conversa conhece este módulo. Tipo, obrigatório e limites dos campos vêm do schema da rota.
  conversa: {
    nomes: { 'pt-BR': 'Bebedouros', en: 'Water troughs' },
    sinonimos: { 'pt-BR': ['água'] },
    operacoes: {},
  },
});
