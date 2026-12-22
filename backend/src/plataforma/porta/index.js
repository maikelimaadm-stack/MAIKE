/** A plataforma ligada ao MAIKE: é daqui que o servidor a registra. */
import { registrarRotas } from '../rotas.js';
import { portaMaike } from './portaMaike.js';

/** @param {import('fastify').FastifyInstance} app */
export const registrarPlataformaRoutes = (app) => registrarRotas(app, portaMaike);
