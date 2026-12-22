/**
 * MAK Studio — usar um módulo no aparelho, com ou sem internet: abrir, listar, escolher cadastro, preencher e enviar.
 *
 * É o que uma tela chama. Aqui não há desenho, rede nem banco: isso vem pela porta (`PortaDoAparelho`), que no MAIKE é a
 * cópia, a fila e o motor de sincronização que o aplicativo já tem. Com internet, sem ela ou com ela caindo no meio, a
 * tela faz a mesma chamada e recebe a mesma resposta.
 */

import { TIPO_DE_ENVIO, comOsDoAparelho, montarEnvio } from './aparelho.js';
import { offlineNoAplicativo } from './aplicativo.js';
import { LIMITES, semAcento } from './constantes.js';
import { consultarRegistros, prepararConsulta } from './consulta.js';
import { campoDe, politicaOffline } from './definicao.js';
import { prepararRegistro } from './registro.js';
import { acoesPossiveis, escolherCadastro } from './tela.js';

/**
 * @typedef {{ id: string, tipo: 'modulo'|'aplicativo', versao: number, acoes: string[], documento: any, grupos?: import('./acesso.js').GruposDaPessoa, visao?: string }} Disponivel
 * @typedef {{ empresa_id: string, ambiente: 'teste'|'real', hoje: string, usuario: { id: string, rotulo: string }, aplicativo?: Disponivel|null }} Quem
 *   `hoje`: o dia na empresa; `aplicativo`: por onde a pessoa entrou, que pode restringir o uso sem internet
 * @typedef {{ codigo: string, mensagem: string, detalhes?: Record<string, any> }} Recusa
 */
/**
 * O que o aplicativo hospedeiro oferece. Leitura devolve `null` quando não há internet nem cópia guardada.
 * @typedef {{
 *   online: () => boolean, agora: () => string, novoId: () => string, aparelho: () => string,
 *   disponiveis: (o: { empresa_id: string, ambiente: string }) => Promise<Disponivel[]|null>,
 *   lista: (o: { empresa_id: string, ambiente: string, modulo_id: string, visao: string }) => Promise<any[]|null>,
 *   opcoes: (o: { empresa_id: string, ambiente: string, modulo_id: string, campo_id: string, busca?: string }) => Promise<{ itens: any[], completo: boolean }|null>,
 *   consultar: (o: Record<string, any>) => Promise<any>,
 *   registro: (o: { empresa_id: string, ambiente: string, modulo_id: string, registro_id: string }) => Promise<any|null>,
 *   foto: (o: { empresa_id: string, ambiente: string, modulo_id: string, registro_id: string, arquivo_id: string }) => Promise<any>,
 *   fila: () => Promise<Array<import('./aparelho.js').ItemDaFila>>,
 *   conteudoDaFila: (operationId: string) => Promise<any>,
 *   referenciar: (operationId: string, caminho: string) => string,
 *   enviar: (tipo: string, envio: any, empresaId: string) => Promise<{ estado: 'enviado'|'aguardando', operationId: string, resultado?: any }>,
 *   recusa: (erro: unknown) => Recusa|null,
 * }} PortaDoAparelho
 *   `recusa`: o "não" do servidor, ou `null` quando o erro é outra coisa e deve subir
 */

/** Ação → o que ela pede no uso sem internet. As que faltam (aprovar, recusar, cancelar) só valem com internet. */
const SEM_INTERNET = Object.freeze({ criar: 'criar', alterar: 'editar', excluir: 'excluir', confirmar: 'confirmar' });

/** @param {string} codigo @param {string} mensagem @param {Record<string, any>} [detalhes] */
const nao = (codigo, mensagem, detalhes = {}) => /** @type {const} */ ({ ok: false, codigo, mensagem, detalhes, erros: detalhes.erros ?? [] });

/** @param {PortaDoAparelho} porta */
export const criarUsoDoStudio = (porta) => {
  const onde = (/** @type {Quem} */ q) => ({ empresa_id: q.empresa_id, ambiente: q.ambiente });
  /** @param {Disponivel} m @param {Quem} q @returns {ReturnType<typeof politicaOffline>} */
  const politica = (m, q) => /** @type {any} */ (q.aplicativo ? offlineNoAplicativo(q.aplicativo.documento, m.documento) : politicaOffline(m.documento));

  /** Os envios deste módulo que ainda estão no aparelho. @param {Disponivel} m @param {Quem} q */
  const daFila = async (m, q) => (await porta.fila()).filter((i) => i.payload?.modulo_id === m.id && i.payload.empresa_id === q.empresa_id && i.payload.ambiente === q.ambiente);
  /** @param {Disponivel} m @param {Quem} q @param {any[]} registros @param {Array<import('./aparelho.js').ItemDaFila>} itens */
  const comAFila = (m, q, registros, itens) => comOsDoAparelho(m.documento, registros, itens, { hoje: q.hoje, usuario: q.usuario, grupos: m.grupos ?? null, online: porta.online() });
  /** @param {Disponivel} m @param {Quem} q */
  const doAparelho = async (m, q) => {
    const p = politica(m, q);
    const copia = p.consultar && m.visao ? await porta.lista({ ...onde(q), modulo_id: m.id, visao: m.visao }) : null;
    return { registros: comAFila(m, q, copia ?? [], await daFila(m, q)), completo: copia !== null && p.dados.dias === null && p.dados.recorte === 'empresa' && copia.length < LIMITES.registrosNoAparelho };
  };

  /**
   * O que se pode escolher num campo de cadastro (`lista.campo` para o de um item). Sem internet, o que está guardado.
   * @param {Disponivel} m @param {Quem} q @param {{ campo_id: string, busca?: string, valores?: Record<string, any>, limite?: number }} o  `valores`: o que já está preenchido
   */
  const opcoes = async (m, q, { campo_id, busca = '', valores = {}, limite = 50 }) => {
    const pedido = { ...onde(q), modulo_id: m.id };
    let r = await porta.opcoes({ ...pedido, campo_id });
    const palavras = semAcento(busca).split(' ').filter(Boolean);
    // O cadastro não coube inteiro na cópia: com internet, quem procura é o servidor.
    if (palavras.length && r?.completo === false && porta.online()) r = await porta.opcoes({ ...pedido, campo_id, busca }).then((x) => x ?? r);
    if (!r) return { itens: [], completo: false };
    const { vinculo, lista } = campoDe(m.documento, campo_id)?.restrito_por ?? {};
    const escolhido = vinculo ? valores[vinculo]?.id : null;
    const aceitos = escolhido ? (await porta.opcoes({ ...pedido, campo_id: vinculo }))?.itens.find((x) => x.id === escolhido)?.listas?.[lista] : null;
    const itens = r.itens.filter((x) => x.ativo !== false && (!aceitos || aceitos.includes(x.id)) && palavras.every((p) => semAcento(x.rotulo).includes(p)));
    return { itens: itens.slice(0, limite), completo: r.completo && itens.length <= limite };
  };

  return Object.freeze({
    politica,
    opcoes,

    /** Os módulos e aplicativos que a pessoa usa nesta empresa. @param {Pick<Quem, 'empresa_id'|'ambiente'>} q @returns {Promise<Disponivel[]>} */
    disponiveis: async (q) => (await porta.disponiveis({ empresa_id: q.empresa_id, ambiente: q.ambiente })) ?? [],

    /**
     * A lista, com o que ainda não subiu misturado ao que veio do servidor. `aparelho` (o normal) procura no que está
     * guardado e responde igual com e sem internet; `servidor` alcança tudo, inclusive o que é antigo demais para a cópia.
     * @param {Disponivel} m @param {Quem} q
     * @param {import('./consulta.js').PedidoDeConsulta & { limite?: number, cursor?: string|null, em?: 'aparelho'|'servidor' }} [pedido]
     */
    lista: async (m, q, { em, limite = 50, cursor = null, ...pedido } = {}) => {
      const pronta = prepararConsulta(m.documento, m.grupos ?? null, pedido);
      if (pronta.ok !== true) return nao('filtro_invalido', pronta.mensagem, { campo: pronta.campo });
      if ((em ?? (politica(m, q).consultar ? 'aparelho' : 'servidor')) === 'aparelho' || !porta.online()) {
        const { registros, completo } = await doAparelho(m, q);
        return { ok: true, em: 'aparelho', completo, ...consultarRegistros(m.documento, registros, pronta.consulta, { limite, cursor }) };
      }
      try {
        const r = await porta.consultar({ ...onde(q), modulo_id: m.id, limite, cursor, ...pedido });
        // Só o que mudou nestes mesmos registros: um novo pode não caber no filtro, e isso só o servidor sabe.
        const ids = new Set(r.registros.map((/** @type {any} */ x) => x.id));
        const registros = comAFila(m, q, r.registros, (await daFila(m, q)).filter((i) => ids.has(i.payload.registro_id)));
        return { ok: true, em: 'servidor', completo: true, registros, proximo: r.proximo, quantidade: r.quantidade ?? null, totais: r.totais ?? {} };
      } catch (e) {
        const x = porta.recusa(e);
        if (!x) throw e;
        return nao(x.codigo, x.mensagem, x.detalhes);
      }
    },

    /** Um registro como está para quem usa este aparelho; o que não está na cópia vem do servidor. @param {Disponivel} m @param {Quem} q @param {string} id */
    registro: async (m, q, id) => {
      const aqui = (await doAparelho(m, q)).registros.find((x) => x.id === id);
      if (aqui || !porta.online()) return aqui ?? null;
      const r = await porta.registro({ ...onde(q), modulo_id: m.id, registro_id: id }).catch((e) => { if (porta.recusa(e)) return null; throw e; });
      return r ? comAFila(m, q, [r], (await daFila(m, q)).filter((i) => i.payload.registro_id === id))[0] ?? null : null;
    },

    /**
     * O que muda quando a pessoa escolhe um cadastro: some o que não serve mais e vêm as cópias.
     * @param {Disponivel} m @param {string} campoId @param {any} opcao @param {Record<string, any>} valores
     */
    escolher: (m, campoId, opcao, valores) => escolherCadastro(m.documento, campoId, opcao, valores),

    /** Uma foto nova: o que vai no campo e o que vai no envio. @param {{ size: number, type: string }} conteudo @param {string} nome */
    novaFoto: (conteudo, nome) => {
      const arquivo_id = porta.novoId();
      return { valor: { arquivo_id, nome, mime: conteudo.type, tamanho: conteudo.size }, arquivo: { arquivo_id, mime: conteudo.type, conteudo } };
    },

    /** A foto: a que ainda está na fila, ou a do servidor. @param {Disponivel} m @param {Quem} q @param {string} registroId @param {string} arquivoId */
    foto: async (m, q, registroId, arquivoId) => {
      const guardada = (await daFila(m, q)).find((i) => i.estado !== 'enviado' && i.payload.arquivos?.some((/** @type {any} */ f) => f.arquivo_id === arquivoId));
      if (guardada) return (await porta.conteudoDaFila(guardada.operationId))?.arquivos?.find((/** @type {any} */ f) => f.arquivo_id === arquivoId) ?? null;
      return porta.foto({ ...onde(q), modulo_id: m.id, registro_id: registroId, arquivo_id: arquivoId });
    },

    /**
     * Cria, altera, confirma… O pedido é conferido aqui antes de sair, com as mesmas regras do servidor: o que a pessoa
     * pode corrigir volta na hora, em vez de voltar horas depois. Quem decide continua sendo o servidor.
     * @param {Disponivel} m @param {Quem} q
     * @param {{ acao: import('./servico/registros.js').Comando['acao'], registro?: any, entrada?: Record<string, any>, copias?: Record<string, any>, arquivos?: Array<{ arquivo_id: string, mime: string, conteudo: any }>, motivo?: string }} o
     */
    salvar: async (m, q, { acao, registro = null, entrada = {}, copias = {}, arquivos = [], motivo }) => {
      if (!acoesPossiveis(m.documento, registro, m.acoes).includes(acao)) return nao('acao_nao_permitida', registro ? 'a situação do registro ou a sua permissão não aceita esta ação' : 'você não pode criar registros neste módulo');
      const p = /** @type {Record<string, any>} */ (politica(m, q));
      if (!porta.online()) {
        const pede = SEM_INTERNET[/** @type {keyof typeof SEM_INTERNET} */ (acao)];
        if (!pede || p[pede] !== true) return nao('sem_internet', 'esta ação só pode ser feita com internet');
        if (arquivos.length && p.anexos !== true) return nao('sem_internet', 'neste módulo, foto só com internet');
      }
      const agora = porta.agora();
      const mexe = ['criar', 'alterar', 'confirmar'].includes(acao);
      if (mexe) {
        const r = prepararRegistro(m.documento, entrada, { grupos: m.grupos ?? null, anteriores: registro?.valores ?? null, hoje: q.hoje, agora, usuario: q.usuario, copias });
        if (!r.ok) return nao('registro_invalido', r.erros[0].mensagem, { erros: r.erros });
      }
      const bytes = arquivos.reduce((t, f) => t + (f.conteudo?.size ?? 0), 0);
      if (bytes > LIMITES.bytesPorEnvio) return nao('fotos_grandes', 'as fotos juntas passam do tamanho aceito num envio; salve com menos fotos e acrescente as outras depois', { bytes, maximo: LIMITES.bytesPorEnvio });
      if (['recusar', 'cancelar'].includes(acao) && !String(motivo ?? '').trim()) return nao('falta_motivo', 'escreva o motivo');

      const envio = montarEnvio({
        acao, modulo: m, ...onde(q), registro: registro ?? { id: porta.novoId() }, ...(mexe ? { valores: entrada, copias, arquivos } : {}), motivo,
        agora, aparelho: porta.aparelho(), usuario_id: q.usuario.id, aplicativo_id: q.aplicativo?.id ?? null,
      }, { pendentes: await daFila(m, q), referenciar: porta.referenciar });
      try {
        const r = await porta.enviar(TIPO_DE_ENVIO, envio, q.empresa_id);
        return { ok: true, estado: r.estado, registro_id: envio.registro_id, registro: r.resultado?.registro ?? null, avisos: r.resultado?.avisos ?? [] };
      } catch (e) {
        const x = porta.recusa(e);
        if (!x) throw e;
        return nao(x.codigo, x.mensagem, x.detalhes);
      }
    },
  });
};
