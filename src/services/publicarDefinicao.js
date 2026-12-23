/** Publicar para todos uma definição do MAK Studio que não é módulo: a mesma sequência na automação e no relatório. */
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';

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
