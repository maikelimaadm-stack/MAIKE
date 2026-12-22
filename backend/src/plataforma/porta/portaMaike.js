/**
 * A PORTA da plataforma para o MAIKE. Só esta pasta importa o resto do servidor; o resto da plataforma recebe daqui tudo
 * o que é do MAIKE (quem é a pessoa, o que ela pode, o que existe para ler, a transação, o recibo, o histórico, a
 * numeração, o dia de hoje, a moeda e a forma de recusar). Para rodar separado, troca-se a porta. `gate:fronteira-plataforma` cobra.
 */
import { Prisma } from '@prisma/client';

import { CATALOGO, ACOES_CONHECIDAS } from '../../catalogoSistema/catalogoSistema.js';
import { ACOES_PROCESSOS_EXTRAS, TELAS } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { emTransacao, instrucaoCancelada } from '../../shared/prisma/transacaoConcorrente.js';
import { casasDaMoeda } from '../../modules/financeiro/financeiroCatalogo.js';
import { exigirEmpresaDoTenant } from '../../modules/gestao/gestaoComum.js';
import { montarCatalogoDeDados } from '../catalogoDados/catalogoDados.js';
import { montarIndicadores } from '../indicadores/contratoIndicador.js';
import { resolverPeriodo } from '../../../../compartilhado/plataforma/index.js';
import { diaDaEmpresa, lerAcesso, lerPessoa } from './acesso.js';
import { agendador, rodaNoDia } from './agendador.js';
import { regrasDaFazenda } from './regrasDaFazenda.js';
import { criarAvisosNoBanco } from './avisos.js';
import { existePara } from './existePara.js';
import { formatadorDaFazenda } from './formatador.js';
import { studioLigado } from './studioLigado.js';
import { confirmarProposta, listarPropostas, recusarProposta } from './propostas.js';
import { FONTES_CADASTROS } from './fontes/cadastros.js';
import { FONTES_CAMPO } from './fontes/campo.js';
import { FONTES_ESTOQUE } from './fontes/estoque.js';
import { FONTES_FINANCEIRO } from './fontes/financeiro.js';
import { emGravacao } from './gravacao.js';
import { INDICADORES } from './indicadores.js';

/** O que o contrato das fontes pode citar no MAIKE. */
export const REFERENCIAS = Object.freeze({
  telas: TELAS,
  acoes: Object.freeze([...ACOES_CONHECIDAS, ...ACOES_PROCESSOS_EXTRAS]),
  modelos: new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m])),
  cadastros: CATALOGO.cadastros.map((c) => c.id),
});

/** Montado no primeiro uso: a partida do servidor não paga por isto (D-PROD-701). */
let montado = /** @type {{ catalogo: ReadonlyMap<string, any>, indicadores: ReadonlyMap<string, any> }|null} */ (null);
const oQueExiste = () => {
  if (!montado) {
    const catalogo = montarCatalogoDeDados([...FONTES_ESTOQUE, ...FONTES_FINANCEIRO, ...FONTES_CAMPO, ...FONTES_CADASTROS], REFERENCIAS);
    montado = { catalogo, indicadores: montarIndicadores(INDICADORES, catalogo) };
  }
  return montado;
};

const CODIGOS = Object.freeze({ invalido: 'REQUEST_VALIDATION_FAILED', proibido: 'ACAO_NAO_PERMITIDA', nao_encontrado: 'PLATAFORMA_NAO_ENCONTRADO', conflito: 'PLATAFORMA_CONFLITO' });

const LEITURA = Object.freeze({ maxWait: 2000, timeout: 20000, isolationLevel: /** @type {const} */ ('RepeatableRead') });
const TEMPO_DA_INSTRUCAO = '12000ms';

export const portaMaike = Object.freeze({
  /** Fontes e indicadores que existem. */
  oQueExiste,

  /** Quem pede e o que pode, relido do banco: `pessoa` para ler, `acesso` com o nome e as fazendas. */
  pessoa: lerPessoa,
  acesso: lerAcesso,

  /** Gravar: transação, permissão relida, recibo, histórico, numeração e leitura de cadastro. */
  emGravacao,

  /**
   * Uma fotografia só de leitura da fazenda: o banco recusa qualquer gravação dentro dela.
   * @template T @param {{ clienteId: string }} pessoa @param {unknown} empresaPedida
   * @param {(f: { tx: any, clienteId: string, empresaId: string, hoje: string, moeda: string }) => Promise<T>} fn @returns {Promise<T>}
   */
  emLeitura: async (pessoa, empresaPedida, fn) => {
    try {
      return await emTransacao(LEITURA, async (tx) => {
        await tx.$queryRaw`SET TRANSACTION READ ONLY`;
        await tx.$queryRaw`SELECT set_config('statement_timeout', ${TEMPO_DA_INSTRUCAO}, true), set_config('jit', 'off', true)`;
        const empresaId = await exigirEmpresaDoTenant(tx, pessoa.clienteId, /** @type {string} */ (empresaPedida));
        const empresa = await tx.empresa.findUnique({
          where: { cliente_id_id: { cliente_id: pessoa.clienteId, id: empresaId } }, select: { id: true, fuso_horario: true, perfilFinanceiro: { select: { moeda: true } } },
        });
        const hoje = diaDaEmpresa(/** @type {any} */ (empresa));
        return fn({ tx, clienteId: pessoa.clienteId, empresaId, hoje, moeda: empresa?.perfilFinanceiro?.moeda ?? 'BRL' });
      });
    } catch (erro) {
      // P2028: passou do tempo da leitura inteira. Não é disputa com outra gravação, e repetir igual daria no mesmo.
      const demorou = instrucaoCancelada(erro) || (erro instanceof AppError && /** @type {any} */ (erro.cause)?.code === 'P2028');
      if (demorou) throw portaMaike.recusa('CONSULTA_GRANDE_DEMAIS', 'a consulta demorou demais; use um período menor', 'periodo');
      throw erro;
    }
  },

  /** A fazenda pedida é deste cliente. @param {{ clienteId: string }} pessoa @param {string} empresaId */
  empresa: (pessoa, empresaId) => exigirEmpresaDoTenant(getPrismaClient(), pessoa.clienteId, empresaId),
  /** O que esta pessoa pode citar numa regra: fontes, fatos, indicadores e operações. Sem pessoa, tudo (só para escrever nomes). @param {any} [pessoa] */
  existePara: (pessoa) => existePara(oQueExiste(), pessoa),
  /** @param {any} f @param {string} moeda */
  formatador: (f, moeda) => formatadorDaFazenda(f, moeda),
  periodo: resolverPeriodo,
  rodaNoDia,
  agendador,
  regras: regrasDaFazenda,
  avisos: criarAvisosNoBanco({ oQueExiste }),
  propostas: Object.freeze({ listar: listarPropostas, confirmar: confirmarProposta, recusar: recusarProposta }),
  /**
   * Uma rota real do próprio servidor, com a sessão de quem está na requisição (autenticação, guarda, schema, recibo).
   * @param {import('fastify').FastifyRequest} request @returns {import('./executorDeOperacoes.js').EscreverRota}
   */
  escreverRotaDe: (request) => async (metodo, url, corpo) => {
    const r = await request.server.inject({ method: metodo, url, payload: corpo, headers: { authorization: String(request.headers.authorization ?? ''), 'x-request-id': request.contexto.requestId } });
    return { statusCode: r.statusCode, body: r.body };
  },
  /** O módulo está ligado para esta pessoa? */
  ligado: studioLigado,

  casasDaMoeda: (/** @type {string|null} */ moeda) => casasDaMoeda(moeda) ?? 2,

  /**
   * Recusa da plataforma no formato de erro do MAIKE. `especie` diz o que houve; sem ela, o pedido está errado (400).
   * O motivo sai sempre em `details.motivo`: o tratador de erros só mostra `reason` quando há um campo.
   * @param {string} motivo @param {string} mensagem @param {string|null} [campo]
   * @param {{ especie?: 'invalido'|'proibido'|'nao_encontrado'|'conflito', detalhes?: Record<string, unknown> }} [o]
   */
  recusa: (motivo, mensagem, campo = null, { especie = 'invalido', detalhes = {} } = {}) => new AppError(CODIGOS[especie], mensagem, { details: { ...detalhes, motivo: motivo.toLowerCase(), ...(campo ? { field: campo, reason: motivo.toLowerCase() } : {}) } }),
});
