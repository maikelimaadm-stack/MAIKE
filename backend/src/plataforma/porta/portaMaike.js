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
import { indicadoresDosRelatorios } from '../indicadores/indicadorDaPessoa.js';
import { ErroPlataforma, resolverPeriodo } from '../../../../compartilhado/plataforma/index.js';
import { diaDaEmpresa, horaDaEmpresa, lerAcesso, lerPessoa, nomesDasPessoas, osQueNaoVeem, pessoasAtivas } from './acesso.js';
import { agendador, rodaNoDia, resumoDaChave } from './agendador.js';
import { regrasDaFazenda } from './regrasDaFazenda.js';
import { criarAvisosNoBanco } from './avisos.js';
import { existePara } from './existePara.js';
import { criarFormatador, regionalDaFazenda, formatadorDaFazenda } from './formatador.js';
import { paineisNoBanco, relatoriosComIndicador, relatoriosNoBanco } from './relatorios.js';
import { fazerZip } from './fazerZip.js';
import { studioLigadoPara } from './studioLigado.js';
import { ORIGEM_FATOS, oQueVe, origemDoIndicador, veOrigem } from './visibilidade.js';
import { confirmarProposta, listarPropostas, paginaDePropostas, recusarProposta } from './propostas.js';
import { FONTES_CADASTROS } from './fontes/cadastros.js';
import { FONTES_CAMPO } from './fontes/campo.js';
import { FONTES_ESTOQUE } from './fontes/estoque.js';
import { FONTES_FINANCEIRO } from './fontes/financeiro.js';
import { emGravacao } from './gravacao.js';
import { fontesDaPessoa } from './fontesDaPessoa.js';
import { portaDoImportador } from './importador.js';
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
/**
 * O que o MAIKE tem, mais o que foi criado no MAK Studio e ESTA pessoa vê (D-PROD-773 e 782): vem com ela, lido do banco a
 * cada pedido, e nunca fica guardado. Lista do sistema que ganhou coluna entra no lugar da original. @param {{ fontesCriadas?: readonly any[], indicadoresCriados?: ReadonlyMap<string, any> }} [pessoa]
 */
const oQueExiste = (pessoa) => {
  const doSistema = oDoSistema();
  const criadas = pessoa?.fontesCriadas;
  const comFontes = criadas?.length ? { ...doSistema, catalogo: new Map([...doSistema.catalogo, ...criadas.map((f) => /** @type {[string, any]} */ ([f.id, f]))]) } : doSistema;
  return pessoa?.indicadoresCriados?.size ? { ...comFontes, indicadores: new Map([...comFontes.indicadores, ...pessoa.indicadoresCriados]) } : comFontes;
};
const oDoSistema = () => {
  if (!montado) {
    const catalogo = montarCatalogoDeDados([...FONTES_ESTOQUE, ...FONTES_FINANCEIRO, ...FONTES_CAMPO, ...FONTES_CADASTROS], REFERENCIAS);
    montado = { catalogo, indicadores: montarIndicadores(INDICADORES, catalogo) };
  }
  return montado;
};
/**
 * A pessoa com os módulos criados que ela vê: os desta fazenda, para ler; sem fazenda, os de qualquer uma, para montar e
 * conferir. Quem não tem o Studio ligado não paga nenhuma consulta.
 * @template {{ usuarioId: string, ativo: boolean }} T @param {T} pessoa @param {any} contexto @param {string|null} empresaId @param {any} [tx] @returns {Promise<T & { fontesCriadas: readonly any[], indicadoresCriados: ReadonlyMap<string, any> }>}
 */
const comModulos = async (pessoa, contexto, empresaId, tx) => {
  if (!pessoa.ativo || !studioLigadoPara(pessoa.usuarioId)) return { ...pessoa, fontesCriadas: [], indicadoresCriados: new Map() };
  const db = tx ?? getPrismaClient();
  const vista = { ...pessoa, fontesCriadas: await fontesDaPessoa(db, contexto, empresaId, oDoSistema().catalogo) };
  return { ...vista, indicadoresCriados: deRelatorios(await relatoriosComIndicador(db, vista, empresaId), 'publicado', vista) };
};
/** Os indicadores que saem destes relatórios, para quem os vê. @param {ReadonlyArray<{ id: string, documento: any }>} relatorios @param {'publicado'|'salvo'} de @param {any} pessoa */
const deRelatorios = (relatorios, de, pessoa) => {
  if (!relatorios.some((r) => r.documento?.indicador)) return new Map();
  const { catalogo, indicadores } = oQueExiste(pessoa);
  return indicadoresDosRelatorios(relatorios, de, { existe: existePara({ catalogo, indicadores }, pessoa), catalogo });
};
/** A pessoa com os indicadores que ela guardou só para ela também: na lista de indicadores, e em mais nenhum lugar. @param {any} contexto @param {string} empresaId */
const pessoaComOsMeus = async (contexto, empresaId) => {
  const pessoa = await pessoaComModulos(contexto, empresaId);
  if (!pessoa.ativo || !studioLigadoPara(pessoa.usuarioId)) return pessoa;
  return { ...pessoa, indicadoresCriados: new Map([...pessoa.indicadoresCriados, ...deRelatorios(await relatoriosNoBanco.salvos.listar(pessoa), 'salvo', pessoa)]) };
};
/** @param {any} contexto @param {string|null} empresaId */
const pessoaComModulos = async (contexto, empresaId) => comModulos(await lerPessoa(contexto), contexto, empresaId);

const CODIGOS = Object.freeze({ invalido: 'REQUEST_VALIDATION_FAILED', proibido: 'ACAO_NAO_PERMITIDA', nao_encontrado: 'PLATAFORMA_NAO_ENCONTRADO', conflito: 'PLATAFORMA_CONFLITO' });

const LEITURA = Object.freeze({ maxWait: 2000, timeout: 20000, isolationLevel: /** @type {const} */ ('RepeatableRead') });
const TEMPO_DA_INSTRUCAO_MS = 12_000;

/**
 * Quanto a sessão ainda pode pedir nesta janela, pelo que o limite de taxa escreveu na resposta; `null` sem limite ligado.
 * @param {Record<string, any>} h @returns {import('./executorDeOperacoes.js').Cota|null}
 */
const cotaDaResposta = (h) => {
  const [de, restam, renova] = ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'].map((c) => Number(h[c] ?? NaN));
  return Number.isFinite(de) && Number.isFinite(restam) ? { de, restam, renova_s: Number.isFinite(renova) ? renova : null } : null;
};

export const portaMaike = Object.freeze({
  /** Fontes e indicadores que existem. */
  oQueExiste,

  /** Quem pede e o que pode, relido do banco: `pessoa` para ler, `acesso` com o nome e as fazendas. */
  pessoa: lerPessoa,
  pessoaComModulos,
  pessoaComOsMeus,
  comModulos,
  acesso: lerAcesso,

  /** Gravar: transação, permissão relida, recibo, histórico, numeração e leitura de cadastro. */
  emGravacao,

  /**
   * Uma fotografia só de leitura da fazenda: o banco recusa qualquer gravação dentro dela.
   * @template T @param {{ clienteId: string }} pessoa @param {unknown} empresaPedida
   * @param {(f: { tx: any, clienteId: string, empresaId: string, hoje: string, hora: number, moeda: string }) => Promise<T>} fn @param {{ tempo_ms?: number }} [o] @returns {Promise<T>}
   */
  emLeitura: async (pessoa, empresaPedida, fn, { tempo_ms = LEITURA.timeout } = {}) => {
    try {
      return await emTransacao({ ...LEITURA, timeout: tempo_ms }, async (tx) => {
        await tx.$queryRaw`SET TRANSACTION READ ONLY`;
        await tx.$queryRaw`SELECT set_config('statement_timeout', ${`${Math.min(TEMPO_DA_INSTRUCAO_MS, tempo_ms)}ms`}, true), set_config('jit', 'off', true)`;
        const empresaId = await exigirEmpresaDoTenant(tx, pessoa.clienteId, /** @type {string} */ (empresaPedida));
        const empresa = await tx.empresa.findUnique({
          where: { cliente_id_id: { cliente_id: pessoa.clienteId, id: empresaId } }, select: { id: true, fuso_horario: true, perfilFinanceiro: { select: { moeda: true } } },
        });
        const hoje = diaDaEmpresa(/** @type {any} */ (empresa));
        return fn({ tx, clienteId: pessoa.clienteId, empresaId, hoje, hora: horaDaEmpresa(/** @type {any} */ (empresa)), moeda: empresa?.perfilFinanceiro?.moeda ?? 'BRL' });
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
  existePara: (pessoa) => existePara(oQueExiste(pessoa), pessoa),
  /** Os nomes de tudo, mais os módulos que a pessoa vê: só para escrever o resumo do que já está montado. @param {any} pessoa */
  nomesPara: (pessoa) => existePara(oQueExiste(pessoa)),
  /** O mesmo, com as pessoas que podem receber: para conferir antes de publicar ou de simular. @param {any} pessoa */
  existeParaPublicar: async (pessoa) => ({ ...existePara(oQueExiste(pessoa), pessoa), pessoas: await pessoasAtivas(pessoa.clienteId) }),
  /** Quem ainda usa a conta, com o nome. @param {any} pessoa */
  pessoasDaConta: (pessoa) => nomesDasPessoas(pessoa.clienteId),
  /** @param {any} f @param {string} moeda */
  formatador: (f, moeda) => formatadorDaFazenda(f, moeda),
  /** Idioma, fuso e nome da fazenda, com quem escreve um valor nesse formato. @param {any} f @param {string} moeda */
  regional: async (f, moeda) => { const r = await regionalDaFazenda(f); return { ...r, formatar: criarFormatador({ ...r, moeda }) }; },
  /** Os relatórios publicados e os que a pessoa guardou. */
  relatorios: relatoriosNoBanco,
  /** Os painéis montados pela pessoa, publicados e guardados. */
  paineis: paineisNoBanco,
  /** Resumo curto de um texto. */
  resumo: resumoDaChave,
  /** Junta e comprime as partes de um arquivo. */
  fazerZip,
  periodo: resolverPeriodo,
  rodaNoDia,
  agendador,
  regras: regrasDaFazenda,
  avisos: criarAvisosNoBanco({ oQueExiste }),
  propostas: Object.freeze({
    pagina: (/** @type {any} */ pessoa, /** @type {string} */ empresaId, /** @type {Parameters<typeof paginaDePropostas>[3]} */ o = {}) => paginaDePropostas(pessoa, oQueVe(oQueExiste(pessoa), pessoa), empresaId, o),
    listar: (/** @type {any} */ pessoa, /** @type {string} */ empresaId, /** @type {{ situacao?: string, limite?: number, modulo_id?: string, registro_id?: string }} */ o = {}) => listarPropostas(pessoa, oQueVe(oQueExiste(pessoa), pessoa), empresaId, o),
    confirmar: (/** @type {any} */ contexto, /** @type {any} */ pessoa, /** @type {string} */ empresaId, /** @type {string} */ id, /** @type {import('./executorDeOperacoes.js').EscreverRota} */ escreverRota, /** @type {Parameters<typeof confirmarProposta>[6]} */ o = {}) => confirmarProposta(contexto, pessoa, oQueVe(oQueExiste(pessoa), pessoa), empresaId, id, escreverRota, o),
    recusar: (/** @type {any} */ contexto, /** @type {any} */ pessoa, /** @type {string} */ empresaId, /** @type {string} */ id) => recusarProposta(contexto, pessoa, oQueVe(oQueExiste(pessoa), pessoa), empresaId, id),
  }),
  ORIGEM_FATOS,
  origemDoIndicador,
  /** Das pessoas escolhidas, as que não veem estes dados (e por isso não receberiam). @param {any} pessoa @param {string} empresaId @param {string[]} ids @param {{ fonte: string, campos: string[] }} origem @returns {Promise<Array<{ id: string, nome: string }>>} */
  quemNaoVe: (pessoa, empresaId, ids, origem) => osQueNaoVeem(pessoa.clienteId, ids, (/** @type {any} */ p) => veOrigem(oQueVe(oQueExiste(p), p), origem), (contexto) => pessoaComModulos(contexto, empresaId)),
  /** O erro como a pessoa pode ler: o que é nosso sai como está; o do banco ou do código, não. @param {unknown} erro */
  explicar: (erro) => (erro instanceof ErroPlataforma || erro instanceof AppError ? erro.message : 'não rodou por um erro do sistema; ela tenta de novo sozinha'),
  /**
   * Uma rota real do próprio servidor, com a sessão de quem está na requisição (autenticação, guarda, schema, recibo).
   * @param {import('fastify').FastifyRequest} request @returns {import('./executorDeOperacoes.js').EscreverRota}
   */
  escreverRotaDe: (request) => async (metodo, url, corpo) => {
    const r = await request.server.inject({ method: metodo, url, payload: corpo, headers: { authorization: String(request.headers.authorization ?? ''), 'x-request-id': request.contexto.requestId } });
    return { statusCode: r.statusCode, body: r.body, cota: cotaDaResposta(r.headers) };
  },
  /** O importador de planilhas: destinos, arquivo, conferência, ensaio, gravação de uma linha e as tabelas dele. */
  importador: portaDoImportador,
  /** O módulo está ligado para esta pessoa? */
  ligado: studioLigadoPara,

  casasDaMoeda: (/** @type {string|null} */ moeda) => casasDaMoeda(moeda) ?? 2,

  /**
   * Recusa da plataforma no formato de erro do MAIKE. `especie` diz o que houve; sem ela, o pedido está errado (400).
   * O motivo sai sempre em `details.motivo`: o tratador de erros só mostra `reason` quando há um campo.
   * @param {string} motivo @param {string} mensagem @param {string|null} [campo]
   * @param {{ especie?: 'invalido'|'proibido'|'nao_encontrado'|'conflito', detalhes?: Record<string, unknown> }} [o]
   */
  recusa: (motivo, mensagem, campo = null, { especie = 'invalido', detalhes = {} } = {}) => new AppError(CODIGOS[especie], mensagem, { details: { ...detalhes, motivo: motivo.toLowerCase(), ...(campo ? { field: campo, reason: motivo.toLowerCase() } : {}) } }),
});
