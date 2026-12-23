/**
 * MAK Studio (D-PROD-743) — o que a tela de criar usa. A peça é um módulo ou um aplicativo; o conjunto é o que a pessoa
 * abre: o módulo e, quando há, o aplicativo feito com ele.
 */
import { API_ERROR_CODES, hasApiErrorCode } from '@/apis/_core/ApiError';
import { definicoesDoStudio } from '@/apis/mak-studio';
import { linhasDoStudio } from '@/domain/makStudio/listaDoStudio';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { guardarPecas } from '../../compartilhado/makStudio/modelos.js';

/** @typedef {import('@/domain/makStudio/listaDoStudio').LinhaDoStudio} LinhaDoStudio */
/** @typedef {{ chave: 'modulo'|'aplicativo'|'extensao', definicao: any, publicados: string[], publicacao: { ok: boolean, igual: boolean, problemas: any[], quebram: any[], mudancas: any[] }, versoes: any[], efeitos_ligados?: string[] }} PecaAberta */
/** @typedef {{ linha: LinhaDoStudio, pecas: PecaAberta[] }} Conjunto */

/** Tudo o que existe: as linhas da lista e os módulos que um campo pode citar. */
export const listarDoStudio = async () => {
  const definicoes = await definicoesDoStudio.listar();
  return { linhas: linhasDoStudio(definicoes), modulos: definicoes.filter((d) => d.tipo === 'modulo').map((d) => ({ id: String(d.id), nome: String(d.nome), publicado: d.situacao === 'publicado', paraTodos: d.situacao === 'publicado' && d.versao_real != null })) };
};

/** @param {LinhaDoStudio} linha @returns {Promise<Conjunto>} */
export const abrirConjunto = async (linha) => {
  const ids = /** @type {const} */ ([['modulo', linha.modulo_id], ['aplicativo', linha.aplicativo_id], ['extensao', linha.tipo === 'extensao' ? linha.id : null]]);
  const pecas = await Promise.all(ids.flatMap(([chave, id]) => (id ? [definicoesDoStudio.abrir(id).then((r) => ({ chave, ...r }))] : [])));
  return { linha, pecas };
};

/**
 * Guarda como rascunho. O mesmo código de operação pode ser repetido se a internet cair no meio: nada é criado duas vezes.
 * @param {{ operacao: string, empresaId: string|null, pecas: any[] }} p @returns {Promise<Array<{ chave: string, definicao: any }>>}
 */
export const guardarRascunho = ({ operacao, empresaId, pecas }) => guardarPecas(definicoesDoStudio, { operation_id: operacao, ...(empresaId ? { empresa_id: empresaId } : {}), pecas });

const daEmpresa = (/** @type {string|null} */ empresaId) => (empresaId ? { empresa_id: empresaId } : {});
/** Os campos de um cadastro nascem com o primeiro deles (D-PROD-749). @param {{ operacao: string, empresaId: string|null, documento: any }} p @returns {Promise<{ id: string }>} */
export const criarExtensao = async ({ operacao, empresaId, documento }) => (await definicoesDoStudio.criar({ operation_id: operacao, ...daEmpresa(empresaId), documento })).definicao;
/** @param {{ operacao: string, empresaId: string|null, id: string, versao: number, alteracoes: any[] }} p */
export const guardarAlteracoes = ({ operacao, empresaId, ...p }) => definicoesDoStudio.alterar({ operation_id: operacao, ...daEmpresa(empresaId), ...p });
/** Põe um documento inteiro no lugar do rascunho: é o desfazer. Se outra pessoa mudou antes, o servidor recusa. @param {{ operacao: string, empresaId: string|null, id: string, versao: number, documento: any }} p @returns {Promise<any>} a definição como ficou */
export const trocarRascunho = async ({ operacao, empresaId, ...p }) => (await definicoesDoStudio.voltar({ operation_id: operacao, ...daEmpresa(empresaId), ...p })).definicao;

/** O motivo da recusa do servidor. @param {unknown} erro @returns {string|null} */
export const motivoDaRecusa = (erro) => { const m = /** @type {any} */ (erro)?.cause?.details?.motivo; return typeof m === 'string' ? m : null; };
/** A internet caiu ou o servidor não respondeu: pode ter gravado mesmo assim. @param {unknown} erro */
export const ficouSemResposta = (erro) => hasApiErrorCode(erro, API_ERROR_CODES.PROVIDER_UNAVAILABLE);
/** A frase do servidor, pronta para a pessoa; sem ela, `padrao`. @param {unknown} erro @param {string} padrao @returns {string} */
export const fraseDaRecusa = (erro, padrao) => /** @type {any} */ (erro)?.mensagemDaFila ?? padrao;

/**
 * O servidor refaz os filtros dos registros antigos em lotes: o primeiro sai junto da publicação e os outros vão por aqui,
 * sem segurar a tela. Se parar no meio, a lista avisa e a próxima publicação continua. @param {string} id
 */
export const terminarIndice = async (id) => {
  try {
    for (let faltam = Infinity; faltam > 0;) {
      const r = await definicoesDoStudio.refazerIndice(id);
      if (!(r.faltam < faltam)) return;
      faltam = r.faltam;
    }
  } catch { /* a publicação já valeu */ }
};

/**
 * Publica o conjunto: primeiro o módulo, depois o aplicativo que o usa. Peça sem mudança fica como está.
 * @param {Conjunto} conjunto @param {'teste'|'todos'} para @param {string|null} empresaId @returns {Promise<{ numero: number|null, mudou: boolean }>} `numero`: a versão do módulo, quando foi ele que mudou
 */
export const publicarConjunto = async (conjunto, para, empresaId) => {
  const operacao = novoIdDoAparelho();
  let numero = null;
  let mudou = false;
  for (const { chave, definicao } of conjunto.pecas) {
    if (para === 'todos' && definicao.versao_real === definicao.versao_teste && definicao.versao_teste !== null) continue;
    try {
      const r = await definicoesDoStudio.publicar({ operation_id: `${operacao}.${chave}`, ...(empresaId ? { empresa_id: empresaId } : {}), id: definicao.id, versao: definicao.versao, para });
      mudou = true;
      if (chave === 'modulo' || conjunto.pecas.length === 1) numero = r.numero;
      if (r.indice && r.indice.faltam !== 0) void terminarIndice(definicao.id);
    } catch (e) {
      if (motivoDaRecusa(e) !== 'sem_mudanca') throw e;
    }
  }
  return { numero, mudou };
};

/** O rascunho mudou desde a última versão de teste, ou nunca foi para teste? @param {Conjunto} conjunto */
export const faltaTestar = (conjunto) => conjunto.pecas.some((p) => p.definicao.versao_teste === null || !p.publicacao.igual);

/**
 * Os campos de um cadastro vão direto para todos: o servidor pede a versão conferida antes, e aqui ela sai no mesmo toque.
 * @param {LinhaDoStudio} linha @param {string|null} empresaId @returns {Promise<boolean>} mudou alguma coisa?
 */
export const publicarExtensao = async (linha, empresaId) => {
  const antes = await publicarConjunto(await abrirConjunto(linha), 'teste', empresaId);
  const depois = await publicarConjunto(await abrirConjunto(linha), 'todos', empresaId);
  return antes.mudou || depois.mudou;
};

/** @param {PecaAberta} peca @param {number} versao @param {string|null} empresaId */
export const voltarParaVersao = (peca, versao, empresaId) =>
  definicoesDoStudio.voltar({ operation_id: novoIdDoAparelho(), ...(empresaId ? { empresa_id: empresaId } : {}), id: peca.definicao.id, versao: peca.definicao.versao, da_versao: versao });
/** O que mudou da versão `de` até o rascunho (ou até `ate`). @param {PecaAberta} peca @param {{ de: number, ate?: number }} p */
export const compararVersoesDaPeca = (peca, p) => definicoesDoStudio.comparar(peca.definicao.id, p);
/** @param {Conjunto} conjunto @param {'publicado'|'desativado'|'arquivado'} situacao @param {string|null} empresaId */
export const mudarSituacaoDoConjunto = async (conjunto, situacao, empresaId) => {
  const operacao = novoIdDoAparelho();
  // Desligar começa por quem usa; ligar, por quem é usado.
  const pecas = situacao === 'publicado' ? conjunto.pecas : [...conjunto.pecas].reverse();
  for (const { chave, definicao } of pecas) if (definicao.situacao !== situacao && !(situacao !== 'arquivado' && definicao.versao_teste === null)) await definicoesDoStudio.mudarSituacao({ operation_id: `${operacao}.${chave}`, ...(empresaId ? { empresa_id: empresaId } : {}), id: definicao.id, versao: definicao.versao, situacao });
};
