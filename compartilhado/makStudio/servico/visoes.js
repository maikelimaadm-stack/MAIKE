/**
 * MAK Studio — serviço das visões guardadas (D-PROD-817): a lista de um módulo como a pessoa a deixou, com um nome.
 *
 * A visão é de quem a fez ou de todos que usam o módulo naquela empresa; para todos, só grava quem configura módulos. A de outra
 * pessoa não existe para mais ninguém. Quem abre recebe o documento já sem os campos que não vê, e só quantos são.
 */

import { LIMITES, cortar, semAcento, textoLimpo } from '../constantes.js';
import { conferirVisao } from '../visoesGuardadas.js';
import { RecusaDoStudio, naoAchei, negarAcao } from './porta.js';
import { abrir } from './registros.js';

/** @typedef {import('./porta.js').Acesso} Acesso @typedef {import('./porta.js').Armazem} Armazem @typedef {import('./porta.js').LinhaDaVisao} LinhaDaVisao @typedef {import('./registros.js').Onde} Onde */
/** @typedef {{ id: string, nome: string, de_todos: boolean, pode_mudar: boolean, versao: number, dados: import('../visoesGuardadas.js').DadosDaVisao, fora: number }} Visao `fora`: quantos campos saíram do módulo ou esta pessoa não vê */

const ENTIDADE = 'VisaoStudio';
const configura = (/** @type {Acesso} */ acesso) => acesso.construtor.includes('configurar');
const podeMudar = (/** @type {Acesso} */ acesso, /** @type {LinhaDaVisao} */ v) => (v.de_todos ? configura(acesso) : v.dono_id === acesso.usuario.id);

/** @param {import('./porta.js').PortaDoSistema} porta */
export const criarServicoDeVisoes = (porta) => {
  /** @param {Acesso} acesso @param {any} def @param {import('../acesso.js').GruposDaPessoa} grupos @param {LinhaDaVisao} v @returns {Visao} */
  const paraFora = (acesso, def, grupos, v) => {
    const r = conferirVisao(def, grupos, v.dados);
    return { id: v.id, nome: v.nome, de_todos: v.de_todos, pode_mudar: podeMudar(acesso, v), versao: v.versao, ...(r.ok ? { dados: r.dados, fora: r.fora } : { dados: {}, fora: 0 }) };
  };
  const escopo = (/** @type {Onde} */ p) => ({ definicao_id: p.modulo_id, empresa_id: p.empresa_id, ambiente: p.ambiente });
  /** @param {any} v */
  const nomeCerto = (v) => {
    const nome = cortar(String(v ?? '').replace(/\s+/g, ' ').trim(), LIMITES.nomeDaVisao).trim();
    if (!nome || !textoLimpo(nome)) throw new RecusaDoStudio('falta_nome', 'dê um nome para a visão');
    return nome;
  };
  /** @param {any} def @param {import('../acesso.js').GruposDaPessoa} grupos @param {any} dados */
  const dadosCertos = (def, grupos, dados) => {
    const r = conferirVisao(def, grupos, dados);
    if (!r.ok) throw new RecusaDoStudio('visao_invalida', 'a visão não está no formato certo');
    return r.dados;
  };
  /** Dois botões iguais na mesma tela não se distinguem. @param {LinhaDaVisao[]} todas @param {string} nome @param {string} [menos] */
  const exigirNomeLivre = (todas, nome, menos) => { if (todas.some((v) => v.id !== menos && semAcento(v.nome) === semAcento(nome))) throw new RecusaDoStudio('nome_em_uso', 'já há uma visão com este nome; escolha outro', {}, 'conflito'); };

  /**
   * Toda gravação: o módulo ao alcance, o recibo e a resposta com o que está guardado agora.
   * @template {Onde & { operation_id: string }} P @param {string} tipo
   * @param {(a: Armazem, acesso: Acesso, p: P, m: { def: any, grupos: import('../acesso.js').GruposDaPessoa }) => Promise<{ id: string }>} fazer
   */
  const comando = (tipo, fazer) => (/** @type {any} */ quem, /** @type {P} */ p) => porta.transacao(quem, async (a, acesso) => {
    const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
    if (!(await a.temVisoes())) throw new RecusaDoStudio('visoes_sem_banco', 'guardar visões ainda não está liberado neste servidor', {}, 'conflito');
    const { operation_id, ...conteudo } = p;
    const { repetido, resposta } = await a.umaVezSo(tipo, operation_id, conteudo, () => fazer(a, acesso, p, { def: atual.documento, grupos }));
    const v = await a.lerVisao(resposta.id);
    return { visao: v && (v.de_todos || v.dono_id === acesso.usuario.id) ? paraFora(acesso, atual.documento, grupos, v) : null, repetido };
  });
  /** A visão pedida, se existe para esta pessoa, neste módulo, e ela pode mudar. @param {Armazem} a @param {Acesso} acesso @param {Onde & { visao_id: string, versao: number }} p */
  const paraMudar = async (a, acesso, p) => {
    const v = await a.lerVisao(p.visao_id);
    if (!v || v.definicao_id !== p.modulo_id || v.empresa_id !== p.empresa_id || v.ambiente !== p.ambiente || (!v.de_todos && v.dono_id !== acesso.usuario.id)) return naoAchei('a visão');
    if (!podeMudar(acesso, v)) negarAcao();
    if (v.versao !== p.versao) desatualizada();
    return v;
  };

  return Object.freeze({
    /** As minhas e as de todos, por nome. @param {any} quem @param {Onde} p */
    listar: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { atual, grupos } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      if (!(await a.temVisoes())) return { disponivel: false, para_todos: false, visoes: [] };
      const visoes = (await a.visoesDoModulo({ ...escopo(p), pessoa: acesso.usuario.id })).map((v) => paraFora(acesso, atual.documento, grupos, v));
      return { disponivel: true, para_todos: configura(acesso), visoes: visoes.sort((x, y) => (semAcento(x.nome) < semAcento(y.nome) ? -1 : 1)) };
    }),

    criar: comando('studio.visao.criar', async (a, acesso, /** @type {Onde & { operation_id: string, nome: string, de_todos?: boolean, dados: any }} */ p, { def, grupos }) => {
      const de_todos = p.de_todos === true;
      if (de_todos && !configura(acesso)) negarAcao();
      const [nome, dados] = [nomeCerto(p.nome), dadosCertos(def, grupos, p.dados)];
      const todas = await a.visoesDoModulo({ ...escopo(p), pessoa: acesso.usuario.id });
      if (todas.filter((v) => v.dono_id === acesso.usuario.id).length >= LIMITES.visoesPorPessoa) throw new RecusaDoStudio('visoes_demais', `cada pessoa guarda até ${LIMITES.visoesPorPessoa} visões por módulo; apague uma antes`, {}, 'conflito');
      exigirNomeLivre(todas, nome);
      const id = porta.novoId();
      await a.criarVisao({ id, ...escopo(p), dono_id: acesso.usuario.id, de_todos, nome, dados, versao: 1 });
      await a.anotar({ acao: 'studio.visao.criada', entidade: ENTIDADE, id, depois: { modulo: p.modulo_id, nome, de_todos } });
      return { id };
    }),

    /** Troca o nome, o que ela mostra, ou os dois. */
    alterar: comando('studio.visao.alterar', async (a, acesso, /** @type {Onde & { operation_id: string, visao_id: string, versao: number, nome?: string, dados?: any }} */ p, { def, grupos }) => {
      const v = await paraMudar(a, acesso, p);
      const muda = { ...(p.nome === undefined ? {} : { nome: nomeCerto(p.nome) }), ...(p.dados === undefined ? {} : { dados: dadosCertos(def, grupos, p.dados) }) };
      if (muda.nome) exigirNomeLivre(await a.visoesDoModulo({ ...escopo(p), pessoa: acesso.usuario.id }), muda.nome, v.id);
      if (!(await a.alterarVisao(v.id, v.versao, { ...muda, versao: v.versao + 1 }))) desatualizada();
      await a.anotar({ acao: 'studio.visao.alterada', entidade: ENTIDADE, id: v.id, antes: { nome: v.nome }, depois: { modulo: p.modulo_id, nome: muda.nome ?? v.nome, de_todos: v.de_todos, mudou_a_lista: p.dados !== undefined } });
      return { id: v.id };
    }),

    apagar: comando('studio.visao.apagar', async (a, acesso, /** @type {Onde & { operation_id: string, visao_id: string, versao: number }} */ p) => {
      const v = await paraMudar(a, acesso, p);
      await a.apagarVisao(v.id);
      await a.anotar({ acao: 'studio.visao.apagada', entidade: ENTIDADE, id: v.id, antes: { modulo: p.modulo_id, nome: v.nome, de_todos: v.de_todos, dados: v.dados } });
      return { id: v.id };
    }),
  });
};

/** @returns {never} */
const desatualizada = () => { throw new RecusaDoStudio('visao_desatualizada', 'outra pessoa mudou esta visão; abra de novo antes de salvar', {}, 'conflito'); };
