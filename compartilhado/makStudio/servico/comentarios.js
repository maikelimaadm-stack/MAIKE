/**
 * MAK Studio — serviço dos comentários de um registro (D-PROD-817).
 *
 * Quem vê o registro lê e escreve, em qualquer situação dele. O comentário é texto puro e não toca no registro: nem a versão, nem
 * o que foi lançado. Só o autor apaga o seu; a linha fica, sem o texto. Banco ainda sem a tabela: a leitura diz que não há.
 */

import { LIMITES, textoLimpo } from '../constantes.js';
import { tituloDoRegistro } from '../registro.js';
import { recebe } from './definicoes.js';
import { RecusaDoStudio, naoAchei } from './porta.js';
import { abrir, lerVivo } from './registros.js';

/** @typedef {import('./porta.js').Acesso} Acesso @typedef {import('./porta.js').Armazem} Armazem @typedef {import('./registros.js').Onde} Onde */
/** @typedef {{ id: string, nome: string|null }} PessoaDoComentario `nome` nulo: já não está na conta */
/** @typedef {{ id: string, autor: PessoaDoComentario, em: string, apagado: boolean, texto: string|null, marcados: PessoaDoComentario[], meu: boolean }} Comentario */

/** Onde ficam na trilha do sistema: à parte do registro, cujo histórico é o que mudou nele. */
const ENTIDADE = 'RegistroStudioComentario';
const POR_PAGINA = 30;

/** @param {Armazem} a */
const exigirTabela = async (a) => { if (!(await a.temComentarios())) throw new RecusaDoStudio('comentarios_sem_banco', 'os comentários ainda não estão liberados neste servidor', {}, 'conflito'); };
/** Quem mais vê este módulo nesta empresa. @param {Armazem} a @param {Acesso} acesso @param {import('./porta.js').LinhaDaDefinicao} d @param {Onde} p */
const quemVe = async (a, acesso, d, p) => (await a.acessosDaConta()).filter((x) => x.usuario.id !== acesso.usuario.id && recebe(d, x, p.empresa_id, p.ambiente) && x.acoesDoModulo(d.id).includes('visualizar')).map((x) => x.usuario);
/** @param {Armazem} a @param {Acesso} acesso @param {import('./porta.js').LinhaDoComentario[]} linhas @returns {Promise<Comentario[]>} */
const paraFora = async (a, acesso, linhas) => {
  const nomes = linhas.length ? await a.nomesDasPessoas([...new Set(linhas.flatMap((l) => [l.autor_id, ...l.marcados]))]) : {};
  const pessoa = (/** @type {string} */ id) => ({ id, nome: nomes[id] ?? null });
  return linhas.map((l) => {
    const apagado = l.apagado_em !== null;
    return { id: l.id, autor: pessoa(l.autor_id), em: l.criado_em, apagado, texto: apagado ? null : l.texto, marcados: apagado ? [] : l.marcados.map(pessoa), meu: l.autor_id === acesso.usuario.id };
  });
};

/** @param {import('./porta.js').PortaDoSistema} porta */
export const criarServicoDeComentarios = (porta) => {
  /**
   * Toda gravação: o registro ao alcance, o recibo e a resposta com o que está guardado agora.
   * @template {Onde & { operation_id: string, registro_id: string }} P @param {string} tipo
   * @param {(a: Armazem, acesso: Acesso, p: P, onde: { d: import('./porta.js').LinhaDaDefinicao, atual: any, registro: import('./porta.js').LinhaDoRegistro }) => Promise<{ id: string }>} fazer
   */
  const comando = (tipo, fazer) => (/** @type {any} */ quem, /** @type {P} */ p) => porta.transacao(quem, async (a, acesso) => {
    const { d, atual } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
    const registro = await lerVivo(a, p);
    await exigirTabela(a);
    const { operation_id, ...conteudo } = p;
    const { repetido, resposta } = await a.umaVezSo(tipo, operation_id, conteudo, () => fazer(a, acesso, p, { d, atual, registro }));
    const linha = await a.lerComentario(resposta.id);
    return { comentario: linha ? (await paraFora(a, acesso, [linha]))[0] : null, repetido };
  });

  return Object.freeze({
    /** Uma página, do mais novo para o mais antigo. @param {any} quem @param {Onde & { registro_id: string, cursor?: string|null, limite?: number }} p */
    listar: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      const registro = await lerVivo(a, p);
      if (!(await a.temComentarios())) return { disponivel: false, comentarios: [], proximo: null };
      const { linhas, proximo } = await a.comentariosDoRegistro(registro.id, { cursor: p.cursor ?? null, limite: Math.min(p.limite ?? POR_PAGINA, 100) });
      return { disponivel: true, comentarios: await paraFora(a, acesso, linhas), proximo };
    }),

    /** Quem esta pessoa pode marcar. @param {any} quem @param {Onde} p */
    pessoas: (quem, p) => porta.transacao(quem, async (a, acesso) => {
      const { d } = await abrir(acesso, a, p.modulo_id, p.empresa_id, p.ambiente, 'visualizar');
      return (await quemVe(a, acesso, d, p)).map(({ id, rotulo }) => ({ id, nome: rotulo }));
    }),

    comentar: comando('studio.comentario', async (a, acesso, /** @type {Onde & { operation_id: string, registro_id: string, texto: string, marcados?: string[] }} */ p, { d, atual, registro }) => {
      const texto = String(p.texto ?? '').trim();
      if (!texto) throw new RecusaDoStudio('falta_texto', 'escreva o comentário');
      if (texto.length > LIMITES.letrasDoComentario || !textoLimpo(texto)) throw new RecusaDoStudio('comentario_invalido', `o comentário aceita até ${LIMITES.letrasDoComentario} letras, sem caracteres de controle`);
      const marcados = [...new Set(p.marcados ?? [])];
      if (marcados.length > LIMITES.marcadosNoComentario) throw new RecusaDoStudio('marcados_demais', `marque até ${LIMITES.marcadosNoComentario} pessoas`);
      if (marcados.length) {
        const podem = new Set((await quemVe(a, acesso, d, p)).map((x) => x.id));
        if (marcados.some((id) => !podem.has(id))) throw new RecusaDoStudio('pessoa_sem_acesso', 'uma das pessoas marcadas não usa este módulo');
      }
      const id = porta.novoId();
      await a.criarComentario({ id, empresa_id: registro.empresa_id, registro_id: registro.id, autor_id: acesso.usuario.id, texto, marcados, criado_em: porta.agora(), apagado_em: null });
      // A trilha diz que houve; o texto fica só no comentário, que se pode apagar.
      await a.anotar({ acao: 'studio.comentario.criado', entidade: ENTIDADE, id, depois: { modulo: d.id, registro: registro.id, marcados } });
      if (marcados.length && p.ambiente === 'real') {
        const doc = atual.documento;
        await a.avisarMarcados?.({ comentario_id: id, pessoas: marcados, titulo: `${acesso.usuario.rotulo} marcou você num comentário`, texto: `${doc.nome} nº ${registro.numero}: ${tituloDoRegistro(doc, registro.valores, registro.numero)}`, registro });
      }
      return { id };
    }),

    apagar: comando('studio.comentario.apagar', async (a, acesso, /** @type {Onde & { operation_id: string, registro_id: string, comentario_id: string }} */ p) => {
      const linha = await a.lerComentario(p.comentario_id);
      if (!linha || linha.registro_id !== p.registro_id) return naoAchei('o comentário');
      if (linha.autor_id !== acesso.usuario.id) throw new RecusaDoStudio('so_o_autor_apaga', 'só quem escreveu apaga o comentário', {}, 'proibido');
      if (linha.apagado_em === null) {
        await a.apagarComentario(linha.id, porta.agora());
        await a.anotar({ acao: 'studio.comentario.apagado', entidade: ENTIDADE, id: linha.id, depois: { modulo: p.modulo_id, registro: p.registro_id } });
      }
      return { id: linha.id };
    }),
  });
};
