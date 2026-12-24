/**
 * A porta do MAK Studio para o MAIKE (D-PROD-740): liga o serviço do Studio, que não conhece banco nem sessão, à porta
 * da plataforma. Aqui também mora a chave que o liga.
 *
 * `MAK_STUDIO_LIGADO_PARA`: ids das pessoas que podem usar, separados por vírgula, ou `*` para todas. Vazia (o normal),
 * o Studio não existe para ninguém, nem aparece no catálogo do assistente.
 */
import { TIPOS_DO_STUDIO, cortar, criarCicloDeDefinicoes } from '../../../../compartilhado/makStudio/index.js';
import { TIPO_DE_DEFINICAO_AUTOMACAO } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { TIPO_DE_DEFINICAO_PAINEL } from '../../../../compartilhado/plataforma/paineis/index.js';
import { TIPO_DE_DEFINICAO_RELATORIO } from '../../../../compartilhado/plataforma/relatorios/index.js';
import { CATALOGO_DO_MAIKE } from '../../../../compartilhado/makStudio/hospedeiro/maike.js';
import { guardaQueSoLe } from '../../modules/assistente/assistenteEnsaio.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { catalogoVisivel } from '../catalogoDados/catalogoDados.js';
import { criarArmazemDoBanco } from '../studio/armazem.js';
import { registrarRotasDoStudio } from '../studio/rotas.js';
import { acessosDaConta } from './acesso.js';
import { acessoDoStudio, temTabela, temTabelasDoStudio } from './acessoStudio.js';
import { efeitoDeVerdade, efeitosNoMaike } from './efeitosDoStudio.js';
import { fontesDoStudio } from './leiturasStudio.js';
import { listarCadastro } from './listaCadastros.js';
import { PECAS, novoId } from './pecasStudio.js';
import { portaMaike } from './portaMaike.js';
import { relatoriosEmUso } from './relatorios.js';
import { studioLigadoPara } from './studioLigado.js';

/** @param {any} tx */
const exigirTabela = async (tx) => {
  if (!(await temTabelasDoStudio(tx))) throw portaMaike.recusa('STUDIO_SEM_BANCO', 'o MAK Studio ainda não está liberado neste servidor (falta aplicar a atualização do banco)', null, { especie: 'conflito' });
};

/** O aviso a quem foi marcado num comentário: vai para a central que o sino do chat já lê, e só chega a quem vê o módulo. @param {import('./gravacao.js').Gravacao} g */
const avisosNoMaike = ({ tx, acesso }) => ({
  /** @param {{ comentario_id: string, pessoas: string[], titulo: string, texto: string, registro: any }} o */
  avisarMarcados: async ({ comentario_id, pessoas, titulo, texto, registro }) => {
    await tx.avisoInterno.createMany({ skipDuplicates: true, data: [{
      cliente_id: acesso.clienteId, empresa_id: registro.empresa_id, modulo: 'studio', titulo: cortar(titulo, 160), texto: cortar(texto, 2000), chave: `studio.comentario:${comentario_id}`,
      fonte: `studio.${registro.definicao_id}`, destinatarios: pessoas, registro_tipo: 'RegistroStudio', registro_id: registro.id,
    }] });
  },
});

export const portaDoStudio = Object.freeze({
  recusa: portaMaike.recusa,
  guardas: GUARDAS.studio,
  /** Antes de tudo, inclusive da permissão. @param {any} request */
  exigirLigado: guardaQueSoLe(async (request) => {
    if (!studioLigadoPara(exigirAuthContext(request.contexto?.auth).usuarioId)) throw portaMaike.recusa('STUDIO_DESLIGADO', 'o MAK Studio ainda não está liberado para você', null, { especie: 'proibido' });
  }),
  /** O que os módulos criados oferecem a relatórios, indicadores e automações, só com o que a pessoa vê. @param {any} contexto @param {string} empresaId */
  fontes: async (contexto, empresaId) => {
    const pessoa = await portaMaike.pessoa(contexto);
    return portaMaike.emLeitura(pessoa, empresaId, async ({ tx }) => catalogoVisivel(new Map((await fontesDoStudio(tx, contexto, empresaId)).map((/** @type {any} */ f) => [f.id, f])), pessoa.permite));
  },
  /** @type {import('../../../../compartilhado/makStudio/servico/porta.js').PortaDoSistema} */
  sistema: Object.freeze({
    catalogo: CATALOGO_DO_MAIKE,
    ciclo: criarCicloDeDefinicoes([...TIPOS_DO_STUDIO, TIPO_DE_DEFINICAO_AUTOMACAO, TIPO_DE_DEFINICAO_RELATORIO, TIPO_DE_DEFINICAO_PAINEL]),
    agora: () => new Date().toISOString(),
    novoId,
    efeitoLigado: efeitoDeVerdade,
    transacao: (contexto, fazer) => portaMaike.emGravacao(contexto, async (g) => {
      await exigirTabela(g.tx);
      const listar = (/** @type {string} */ alvo, /** @type {string} */ empresaId, /** @type {any} */ o) => listarCadastro(g.tx, g.acesso, alvo, empresaId, o);
      // O que uma automação ou um relatório pode citar é o que ESTA pessoa vê e faz: quem publica não passa da própria permissão.
      /** @type {Promise<any>|null} */
      let existe = null;
      const contextoDaPessoa = async () => ({ existe: await (existe ??= Promise.all([portaMaike.comModulos(g.acesso, contexto, null, g.tx).then(portaMaike.existeParaPublicar), relatoriosEmUso(g.tx, g.acesso.clienteId)]).then(([e, relatorios]) => ({ ...e, relatorios }))) });
      const armazem = criarArmazemDoBanco({ ...g, listarCadastro: listar, temTabela: (/** @type {any} */ qual) => temTabela(g.tx, qual), acessosDaConta: async () => (await acessosDaConta(g.tx, g.acesso)).filter((x) => studioLigadoPara(x.usuario.id)).map(acessoDoStudio) }, PECAS);
      return fazer({ ...armazem, ...efeitosNoMaike(g, armazem), ...avisosNoMaike(g), contexto: contextoDaPessoa }, acessoDoStudio(g.acesso));
    }),
  }),
});

/** @param {import('fastify').FastifyInstance} app */
export const registrarStudioRoutes = (app) => registrarRotasDoStudio(app, portaDoStudio);
