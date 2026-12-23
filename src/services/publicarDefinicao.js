/** Guardar e publicar para todos uma definição do MAK Studio que não é módulo: a mesma sequência na automação e no relatório. */
import { API_ERROR_CODES, hasApiErrorCode } from '@/apis/_core/ApiError';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';

/**
 * Guarda o rascunho. O mesmo código pode ser repetido se a internet cair no meio: não cria duas vezes. `tentada`: a criação que
 * ficou sem resposta. Se a pessoa mudou algo depois dela, ela é repetida igual, e a mudança entra por cima.
 * @param {{ criar: (p: any) => Promise<any>, trocar: (p: any) => Promise<any> }} porta
 * @param {{ operacao: string, empresaId: string, id: string|null, versao: number|null, documento: any, tentada?: { operacao: string, documento: any }|null }} p @returns {Promise<any>} a definição guardada
 */
export const guardarDefinicao = async (porta, { operacao, empresaId, id, versao, documento, tentada = null }) => {
  const comum = { operation_id: operacao, empresa_id: empresaId, documento };
  if (id) return (await porta.trocar({ ...comum, id, versao })).definicao;
  if (!tentada || tentada.operacao === operacao) return (await porta.criar(comum)).definicao;
  const criada = (await porta.criar({ operation_id: tentada.operacao, empresa_id: empresaId, documento: tentada.documento })).definicao;
  return (await porta.trocar({ ...comum, id: criada.id, versao: criada.versao })).definicao;
};
/** Sem resposta, a criação pode ter acontecido: guarda-se para repetir igual. @param {unknown} erro @param {{ operacao: string, documento: any }} p */
export const criacaoSemResposta = (erro, p) => (hasApiErrorCode(erro, API_ERROR_CODES.PROVIDER_UNAVAILABLE) ? p : null);

/**
 * Publica o que está guardado. Cada passo que já foi feito não se repete: tentar de novo depois de uma queda continua de onde
 * parou. @param {{ abrir: (id: string) => Promise<any>, publicar: (p: any) => Promise<any>, mudarSituacao: (p: any) => Promise<any> }} porta @param {{ id: string, empresaId: string }} p @returns {Promise<any>} a definição publicada
 */
export const publicarParaTodos = async (porta, { id, empresaId }) => {
  const operacao = novoIdDoAparelho();
  const { definicao: aberta, publicacao } = await porta.abrir(id);
  let d = aberta;
  const passo = (/** @type {'teste'|'todos'} */ para) => porta.publicar({ operation_id: `${operacao}.${para}`, empresa_id: empresaId, id, versao: d.versao, para });
  if (d.versao_teste === null || !publicacao.igual) d = (await passo('teste')).definicao;
  if (d.versao_real !== d.versao_teste) d = (await passo('todos')).definicao;
  else if (d.situacao !== 'publicado') d = (await porta.mudarSituacao({ operation_id: `${operacao}.volta`, empresa_id: empresaId, id, versao: d.versao, situacao: 'publicado' })).definicao;
  return d;
};
