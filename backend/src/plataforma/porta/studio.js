/**
 * A porta do MAK Studio para o MAIKE (D-PROD-740): liga o serviço do Studio, que não conhece banco nem sessão, à porta
 * da plataforma. Aqui também mora a chave que o liga.
 *
 * `MAK_STUDIO_LIGADO_PARA`: ids das pessoas que podem usar, separados por vírgula, ou `*` para todas. Vazia (o normal),
 * o Studio não existe para ninguém, nem aparece no catálogo do assistente.
 */
import { createHash, randomUUID } from 'node:crypto';

import { ACOES_DO_CONSTRUTOR, ACOES_DO_MODULO, TIPOS_DO_STUDIO, criarCicloDeDefinicoes } from '../../../../compartilhado/makStudio/index.js';
import { TIPO_DE_DEFINICAO_AUTOMACAO } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { TIPO_DE_DEFINICAO_RELATORIO } from '../../../../compartilhado/plataforma/relatorios/index.js';
import { CATALOGO_DO_MAIKE } from '../../../../compartilhado/makStudio/hospedeiro/maike.js';
import { TELAS } from '../../shared/auth/autorizacaoTela.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { criarArmazemDoBanco } from '../studio/armazem.js';
import { registrarRotasDoStudio } from '../studio/rotas.js';
import { portaMaike } from './portaMaike.js';
import { studioLigadoPara } from './studioLigado.js';

/** O módulo criado fica na mesma licença da tela do construtor, numa linha própria. @param {string} id */
const alvoDoModulo = (id) => ({ modulo: TELAS.MAK_STUDIO.modulo, tela: `studio:${id}` });

/** @param {import('./acesso.js').AcessoDaPorta} a @returns {import('../../../../compartilhado/makStudio/servico/porta.js').Acesso} */
const acessoDoStudio = (a) => ({
  clienteId: a.clienteId, usuario: a.usuario, podeNaEmpresa: a.podeNaEmpresa, hoje: a.hoje,
  construtor: a.acoesDe(TELAS.MAK_STUDIO, ACOES_DO_CONSTRUTOR),
  acoesDoModulo: (id) => a.acoesDe(alvoDoModulo(id), ACOES_DO_MODULO),
  gruposDoModulo: (id) => a.gruposDe(alvoDoModulo(id)),
});

const sha256 = (/** @type {string} */ texto) => createHash('sha256').update(texto, 'utf8').digest('hex');

/** A tabela já existe? O "sim" vale para sempre; o "não" é perguntado de novo. */
let temTabela = false;
/** @param {any} tx */
const exigirTabela = async (tx) => {
  if (temTabela) return;
  const [linha] = await tx.$queryRaw`SELECT to_regclass('public."DefinicaoVersao"') IS NOT NULL AS ok`;
  if (linha?.ok !== true) throw portaMaike.recusa('STUDIO_SEM_BANCO', 'o MAK Studio ainda não está liberado neste servidor (falta aplicar a atualização do banco)', null, { especie: 'conflito' });
  temTabela = true;
};

export const portaDoStudio = Object.freeze({
  recusa: portaMaike.recusa,
  guardas: GUARDAS.studio,
  /** Antes de tudo, inclusive da permissão. @param {any} request */
  exigirLigado: async (request) => {
    if (!studioLigadoPara(exigirAuthContext(request.contexto?.auth).usuarioId)) throw portaMaike.recusa('STUDIO_DESLIGADO', 'o MAK Studio ainda não está liberado para você', null, { especie: 'proibido' });
  },
  /** @type {import('../../../../compartilhado/makStudio/servico/porta.js').PortaDoSistema} */
  sistema: Object.freeze({
    catalogo: CATALOGO_DO_MAIKE,
    ciclo: criarCicloDeDefinicoes([...TIPOS_DO_STUDIO, TIPO_DE_DEFINICAO_AUTOMACAO, TIPO_DE_DEFINICAO_RELATORIO]),
    agora: () => new Date().toISOString(),
    novoId: () => `d${randomUUID().replace(/-/g, '')}`,
    transacao: (contexto, fazer) => portaMaike.emGravacao(contexto, async (g) => {
      await exigirTabela(g.tx);
      // O que uma automação ou um relatório pode citar é o que ESTA pessoa vê e faz: quem publica não passa da própria permissão.
      /** @type {Promise<any>|null} */
      let existe = null;
      const contexto = async () => ({ existe: await (existe ??= portaMaike.existeParaPublicar(g.acesso)) });
      return fazer({ ...criarArmazemDoBanco(g, { sha256 }), contexto }, acessoDoStudio(g.acesso));
    }),
  }),
});

/** @param {import('fastify').FastifyInstance} app */
export const registrarStudioRoutes = (app) => registrarRotasDoStudio(app, portaDoStudio);
