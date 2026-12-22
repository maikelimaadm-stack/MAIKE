/** A plataforma ligada ao MAIKE: é daqui que o servidor a registra. */
import { registrarRotas } from '../rotas.js';
import { registrarRotasDaCentral } from '../rotasDaCentral.js';
import { registrarRotasDoImportador } from '../rotasDoImportador.js';
import { registrarRotasDosRelatorios } from '../rotasDosRelatorios.js';
import { rodarRegras } from '../automacoes/rodar.js';
import { criarCentralDeAvisos } from '../avisos/centralDeAvisos.js';
import { portaMaike } from './portaMaike.js';
import { studioLigado } from './studioLigado.js';

const central = criarCentralDeAvisos(portaMaike);

/** @param {import('fastify').FastifyInstance} app */
export const registrarPlataformaRoutes = async (app) => {
  await registrarRotas(app, portaMaike);
  await registrarRotasDaCentral(app, portaMaike);
  await registrarRotasDoImportador(app, portaMaike);
  await registrarRotasDosRelatorios(app, portaMaike);
};
/** A passada das automações por regra, chamada pelo agendador que já existe. Com o módulo desligado no servidor, nada roda. @param {Parameters<typeof rodarRegras>[1]} [o] */
export const rodarRegrasDaPlataforma = async (o) => (studioLigado() ? rodarRegras(portaMaike, o) : null);

/**
 * Os avisos no formato que o sino do chat e a IA já leem: só os que são para a pessoa e que ela pode ver, os novos primeiro.
 * @param {any} contexto @param {{ empresa_id: string, limite?: number }} filtro
 */
export const listarAvisos = async (contexto, filtro) => {
  const { itens } = await central.listar(contexto, filtro?.empresa_id, { limite: Number(filtro?.limite) || 50 });
  return { items: itens.map((a) => ({ id: a.id, modulo: a.modulo, titulo: a.titulo, texto: a.texto, automacao_id: a.automacao_id, createdAt: a.criado_em })) };
};
