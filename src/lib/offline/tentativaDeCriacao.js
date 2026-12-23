/**
 * Salvar um cadastro novo sem gravar em dobro quando a resposta se perde (sinal fraco).
 *
 * O id do registro nasce no aparelho junto com o formulário e vai o MESMO em toda tentativa dele: se a anterior chegou
 * ao servidor e só a resposta se perdeu, o servidor devolve o registro já criado (D-PROD-308). Se a pessoa mudou algo
 * entre as tentativas, o registro devolvido tem os dados de antes: o que mudou é gravado nele em seguida.
 *
 * Serve aos cadastros que não passam pela fila do aparelho (nela, a criação sem resposta já é repetida com o mesmo id).
 */

import { classificarFalhaDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';

/**
 * @typedef {{ id: string, semResposta: Array<Record<string, any>> }} TentativaDeCriacao
 *   `semResposta`: o que foi enviado em cada tentativa que pode ter chegado ao servidor
 */

/** Um formulário novo aberto. @returns {TentativaDeCriacao} */
export const novaTentativaDeCriacao = () => ({ id: novoIdDoAparelho(), semResposta: [] });

/** O próximo registro feito com este formulário é outro. @param {TentativaDeCriacao} tentativa */
const recomecar = (tentativa) => Object.assign(tentativa, novaTentativaDeCriacao());

/**
 * Só os campos diferentes dos de alguma tentativa sem resposta (qualquer uma delas pode ser a que o servidor gravou).
 * @param {Record<string, any>} dados @param {Array<Record<string, any>>} anteriores
 */
const oQueMudou = (dados, anteriores) => {
  /** @type {Record<string, any>} */
  const mudou = {};
  for (const antes of anteriores) {
    for (const campo of new Set([...Object.keys(dados), ...Object.keys(antes)])) {
      if (JSON.stringify(dados[campo]) !== JSON.stringify(antes[campo])) mudou[campo] = dados[campo];
    }
  }
  if ('extras' in mudou && 'extras_versao' in dados) mudou.extras_versao = dados.extras_versao;
  return mudou;
};

/**
 * @template T
 * @param {TentativaDeCriacao|null|undefined} aberta a do formulário aberto
 * @param {Record<string, any>} dados o que a pessoa preencheu
 * @param {(id: string) => Promise<T>} criar
 * @param {(registro: T, mudou: Record<string, any>) => Promise<T>} completar grava no registro já criado o que mudou
 * @returns {Promise<T>}
 */
export const criarSemDuplicar = async (aberta, dados, criar, completar) => {
  const tentativa = aberta ?? novaTentativaDeCriacao();
  try {
    let registro = await criar(tentativa.id);
    const mudou = oQueMudou(dados, tentativa.semResposta);
    if (Object.keys(mudou).length) registro = await completar(registro, mudou);
    recomecar(tentativa);
    return registro;
  } catch (erro) {
    const codigo = String(/** @type {any} */ (erro)?.cause?.code ?? '');
    // O id já não serve (o registro foi criado e depois excluído, por exemplo): a próxima tentativa leva outro.
    if (codigo.startsWith('ID_DO_APARELHO_')) recomecar(tentativa);
    else if (classificarFalhaDeEnvio(erro) !== 'recusado') tentativa.semResposta.push(JSON.parse(JSON.stringify(dados)));
    throw erro;
  }
};
