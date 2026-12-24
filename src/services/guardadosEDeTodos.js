/**
 * O que a pessoa guarda só para ela ou publica para todos (D-PROD-738 e 857): a mesma sequência no relatório e no painel. `chave` diz
 * de onde ele vem: `g:<id>` guardado só por ela, `d:<id>` definição de todos.
 */
import { lerChave } from '@/domain/makRelatorios/lista';
import { mesmoDocumento } from '@/domain/makStudio/documento';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { guardarDefinicao, publicarParaTodos } from './publicarDefinicao';

/** @param {{ porta: any, linhasDe: (r: any) => ReadonlyArray<{ id: string, nome: string }>, textos: { emMudanca: () => string, mudou: () => string } }} p `linhasDe`: a lista do servidor, uma linha por item */
export const criarGuardadosEDeTodos = ({ porta, linhasDe, textos }) => {
  /**
   * O que está aberto para montar. `definicao` nula: guardado só pela pessoa.
   * @param {string} chave @returns {Promise<{ documento: any, definicao: any, publicacao: any, versoes: any[] }>}
   */
  const abrir = async (chave) => {
    const { guardado, id } = lerChave(chave);
    if (guardado) return { documento: (await porta.abrirGuardado(id)).documento, definicao: null, publicacao: null, versoes: [] };
    const { definicao, publicacao, versoes } = await porta.abrir(id);
    return { documento: definicao.rascunho, definicao, publicacao, versoes };
  };
  /** O que ficou sem resposta pode ter sido guardado: acha o que ela já tem igual. @param {string} empresaId @param {any} documento @returns {Promise<string|null>} */
  const jaGuardado = async (empresaId, documento) => {
    const mesmoNome = linhasDe(await porta.listar(empresaId)).filter((l) => lerChave(l.id).guardado && l.nome === String(documento.nome).trim());
    for (const l of mesmoNome) { const { id } = lerChave(l.id); if (mesmoDocumento({ ...(await porta.abrirGuardado(id)).documento, nome: documento.nome }, documento)) return id; }
    return null;
  };
  /** Guarda só para a pessoa. @param {{ empresaId: string, documento: any, chave: string|null, tentada?: { documento: any }|null }} p `chave`: o que está aberto @returns {Promise<string>} a chave dele */
  const guardarParaMim = async ({ empresaId, documento, chave, tentada = null }) => {
    const id = chave && lerChave(chave).guardado ? lerChave(chave).id : tentada ? await jaGuardado(empresaId, tentada.documento) : null;
    return `g:${(await porta.guardar(documento, id)).id}`;
  };
  /** @param {string} chave */
  const excluirGuardado = (chave) => porta.excluirGuardado(lerChave(chave).id);

  /**
   * Publica para todos: a definição que está aberta, ou uma nova. O guardado só da pessoa continua com ela. `noLugarDe`: o que já é de
   * todos e recebe este como versão nova. @param {{ noLugarDe?: string|null, operacao: string, empresaId: string, aberto: { definicao: any }|null, documento: any, pendente: boolean, tentada?: { operacao: string, documento: any }|null, aoCriar?: (chave: string) => void }} p @returns {Promise<string>} a chave da definição
   */
  const publicar = async ({ operacao, empresaId, aberto, documento, pendente, tentada = null, aoCriar, noLugarDe = null }) => {
    let id = aberto?.definicao?.id ?? null;
    if (!id && noLugarDe) {
      const { definicao, publicacao } = await porta.abrir(noLugarDe);
      // Numa tentativa anterior ela pode ter sido guardada, e só a publicação ter caído: segue de onde parou.
      const falta = !mesmoDocumento(definicao.rascunho, documento);
      // O rascunho de quem ainda não publicou não se troca sem a pessoa saber.
      if (falta && publicacao && !publicacao.igual) throw Object.assign(new Error('em_mudanca'), { mensagemDaFila: textos.emMudanca() });
      if (falta) await guardarDefinicao(porta, { operacao, empresaId, id: noLugarDe, versao: definicao.versao, documento });
      await publicarParaTodos(porta, { id: noLugarDe, empresaId });
      return `d:${noLugarDe}`;
    }
    if (!id || pendente) { const d = await guardarDefinicao(porta, { operacao, empresaId, id, versao: aberto?.definicao?.versao ?? null, documento, tentada }); if (!id) aoCriar?.(`d:${d.id}`); id = String(d.id); }
    // Sem mudança dela, publica-se o que está guardado: tem de ser o que ela viu.
    else if (!mesmoDocumento((await porta.abrir(id)).definicao.rascunho, documento)) throw Object.assign(new Error('mudou'), { mensagemDaFila: textos.mudou() });
    await publicarParaTodos(porta, { id, empresaId });
    return `d:${id}`;
  };
  /** @param {any} definicao @param {number} numero @param {string} empresaId */
  const voltarParaVersao = (definicao, numero, empresaId) => porta.voltar({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, da_versao: numero });
  /** @param {any} definicao @param {'publicado'|'desativado'|'arquivado'|'rascunho'} situacao @param {string} empresaId */
  const mudarSituacao = (definicao, situacao, empresaId) => porta.mudarSituacao({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, situacao });
  /** @param {string} empresaId */
  const listarArquivados = (empresaId) => porta.arquivados(empresaId);
  /** Volta em rascunho, ou fora de uso se já teve versão. @param {{ id: string, versao: number, versao_teste: number|null }} a @param {string} empresaId */
  const trazerDeVolta = (a, empresaId) => mudarSituacao(a, a.versao_teste === null ? 'rascunho' : 'desativado', empresaId);
  return { abrir, guardarParaMim, excluirGuardado, publicar, voltarParaVersao, mudarSituacao, listarArquivados, trazerDeVolta };
};
