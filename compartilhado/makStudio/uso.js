/**
 * MAK Studio — usar um módulo no aparelho, com ou sem internet: abrir, listar, escolher cadastro, preencher e enviar.
 *
 * É o que uma tela chama. Aqui não há desenho, rede nem banco: isso vem pela porta (`PortaDoAparelho`), que no MAIKE é a
 * cópia, a fila e o motor de sincronização que o aplicativo já tem. Com internet, sem ela ou com ela caindo no meio, a
 * tela faz a mesma chamada e recebe a mesma resposta.
 */

import { decimal } from '../plataforma/index.js';
import { TIPO_DE_ENVIO, comOsDoAparelho, envioParado, montarEnvio, oQueSegura, soFotos, versaoDepoisDosMeus } from './aparelho.js';
import { offlineNoAplicativo } from './aplicativo.js';
import { LIMITES, semAcento } from './constantes.js';
import { consultarRegistros, palavrasDaBusca, prepararConsulta } from './consulta.js';
import { campoDe, etapasDe, politicaOffline } from './definicao.js';
import { cadastrosCitados, copiaDoRegistro } from './duplicar.js';
import { passarDeEtapa } from './etapas.js';
import { camposDeFoto, juntarFotos, semAsQueVem, soEstasFotos } from './fotosDepois.js';
import { etapaSoPassando, prepararRegistro } from './registro.js';
import { acoesPossiveis, escolherCadastro, soOQueExiste } from './tela.js';

/**
 * @typedef {{ id: string, tipo: 'modulo'|'aplicativo', versao: number, acoes: string[], documento: any, grupos?: import('./acesso.js').GruposDaPessoa, visao?: string }} Disponivel
 * @typedef {{ empresa_id: string, ambiente: 'teste'|'real', hoje: string, fuso?: string|null, usuario: { id: string, rotulo: string }, aplicativo?: Disponivel|null }} Quem
 *   `hoje`: o dia na empresa; `fuso`: o dela, para a hora de agora; `aplicativo`: por onde a pessoa entrou, que pode restringir o uso sem internet
 * @typedef {{ codigo: string, mensagem: string, detalhes?: Record<string, any> }} Recusa
 */
/**
 * O que o aplicativo hospedeiro oferece. Leitura devolve `null` quando não há internet nem cópia guardada.
 * @typedef {{
 *   online: () => boolean, rede?: () => 'wifi'|'movel'|'desconhecida', pedido?: (operationId: string) => { manual: boolean, fotos: boolean }, agora: () => string, novoId: () => string, aparelho: () => string,
 *   disponiveis: (o: { empresa_id: string, ambiente: string }) => Promise<Disponivel[]|null>,
 *   lista: (o: { empresa_id: string, ambiente: string, modulo_id: string, visao: string }) => Promise<any[]|null>,
 *   listaLidaEm?: (o: { empresa_id: string, ambiente: string, modulo_id: string, visao: string }) => number|null,
 *   opcoes: (o: { empresa_id: string, ambiente: string, modulo_id: string, campo_id: string, busca?: string }) => Promise<{ itens: any[], completo: boolean }|null>,
 *   consultar: (o: Record<string, any>) => Promise<any>,
 *   registro: (o: { empresa_id: string, ambiente: string, modulo_id: string, registro_id: string }) => Promise<any|null>,
 *   foto: (o: { empresa_id: string, ambiente: string, modulo_id: string, registro_id: string, arquivo_id: string }) => Promise<any>,
 *   baixar?: (o: { empresa_id: string, ambiente: string, modulo_id: string, registro_id: string, arquivo_id: string }) => Promise<any>,
 *   fila: () => Promise<Array<import('./aparelho.js').ItemDaFila>>,
 *   conteudoDaFila: (operationId: string) => Promise<any>,
 *   referenciar: (operationId: string, caminho: string) => string,
 *   enviar: (tipo: string, envio: any, empresaId: string, operationId?: string) => Promise<{ estado: 'enviado'|'aguardando', operationId: string, resultado?: any }>,
 *   recusa: (erro: unknown) => Recusa|null,
 *   corrigir: (operationId: string, envio: any, juntando: string[]) => Promise<{ estado: 'enviado'|'aguardando', resultado?: any }|{ estado: 'recusado', recusa: Recusa }|null>,
 *   descartar: (operationId: string, juntando: string[]) => Promise<boolean>,
 * }} PortaDoAparelho
 *   `rede`: o que o aparelho diz da internet dele; `pedido`: a pessoa já mandou enviar o que esperava por ela, ou as fotos em qualquer internet
 *   `listaLidaEm`: quando saiu o pedido que trouxe a última `lista`, no mesmo relógio de `enviado_em` da fila; sem saber, `null`
 *   `corrigir`: troca o conteúdo de um envio que o servidor recusou, no mesmo lugar da fila, e tenta de novo; `null` = não dá mais.
 *   `juntando`: os envios que esperavam atrás dele e saem da fila com ele
 *   `recusa`: o "não" do servidor, ou `null` quando o erro é outra coisa e deve subir
 */

/** Ação → o que ela pede no uso sem internet. As que faltam (aprovar, recusar, cancelar) só valem com internet. */
const SEM_INTERNET = Object.freeze({ criar: 'criar', alterar: 'editar', excluir: 'excluir', confirmar: 'confirmar', passar: 'editar' });

/** @param {string} codigo @param {string} mensagem @param {Record<string, any>} [detalhes] */
const nao = (codigo, mensagem, detalhes = {}) => /** @type {const} */ ({ ok: false, codigo, mensagem, detalhes, erros: detalhes.erros ?? [] });

/** As somas do servidor com as do que ainda não chegou lá. @param {Record<string, string>} somas @param {Record<string, string>} novos */
const comOsNovos = (somas, novos) => Object.fromEntries(Object.entries(somas).map(([id, v]) => [id, novos[id] ? decimal.escreverDecimal(decimal.somar(decimal.lerDecimal(v), decimal.lerDecimal(novos[id]))) : v]));

/** @param {PortaDoAparelho} porta */
export const criarUsoDoStudio = (porta) => {
  const onde = (/** @type {Quem} */ q) => ({ empresa_id: q.empresa_id, ambiente: q.ambiente });
  /** @param {Disponivel} m @param {Quem} q @returns {ReturnType<typeof politicaOffline>} */
  const politica = (m, q) => /** @type {any} */ (q.aplicativo ? offlineNoAplicativo(q.aplicativo.documento, m.documento) : politicaOffline(m.documento));

  /** Os envios deste módulo que ainda estão no aparelho. @param {Disponivel} m @param {Quem} q */
  const daFila = async (m, q) => (await porta.fila()).filter((i) => i.payload?.modulo_id === m.id && i.payload.empresa_id === q.empresa_id && i.payload.ambiente === q.ambiente);
  /** @param {Disponivel} m @param {Quem} q @param {any[]} registros @param {Array<import('./aparelho.js').ItemDaFila>} itens @param {(i: import('./aparelho.js').ItemDaFila) => boolean} [sumiu] */
  const comAFila = (m, q, registros, itens, sumiu) => comOsDoAparelho(m.documento, registros, itens, { hoje: q.hoje, fuso: q.fuso, usuario: q.usuario, grupos: m.grupos ?? null, online: porta.online(), sumiu });
  /** @param {Disponivel} m @param {Quem} q */
  const doAparelho = async (m, q) => {
    const p = politica(m, q);
    const daLista = p.consultar && m.visao ? { ...onde(q), modulo_id: m.id, visao: m.visao } : null;
    const copia = daLista && await porta.lista(daLista);
    const lidaEm = daLista && copia && copia.length < LIMITES.registrosNoAparelho ? porta.listaLidaEm?.(daLista) ?? null : null;
    // O que se gravou agora mesmo cabe em qualquer recorte de dias; no "só os meus", só o que é meu.
    const sumiu = (/** @type {import('./aparelho.js').ItemDaFila} */ i) => lidaEm !== null && Date.parse(i.enviado_em ?? '') <= lidaEm && (p.dados.recorte === 'empresa' || i.resultado?.registro?.criado_por === q.usuario.id);
    return { registros: comAFila(m, q, copia ?? [], await daFila(m, q), sumiu), guardada: copia !== null, completo: copia !== null && p.dados.dias === null && p.dados.recorte === 'empresa' && copia.length < LIMITES.registrosNoAparelho };
  };

  /**
   * O que se pode escolher num campo de cadastro (`lista.campo` para o de um item). Sem internet, o que está guardado.
   * @param {Disponivel} m @param {Quem} q @param {{ campo_id: string, busca?: string, valores?: Record<string, any>, limite?: number }} o  `valores`: o que já está preenchido (no item, os do próprio item)
   */
  const opcoes = async (m, q, { campo_id, busca = '', valores = {}, limite = 50 }) => {
    const pedido = { ...onde(q), modulo_id: m.id };
    let r = await porta.opcoes({ ...pedido, campo_id });
    const palavras = palavrasDaBusca(busca);
    // O cadastro não coube inteiro na cópia: com internet, quem procura é o servidor.
    if (palavras.length && r?.completo === false && porta.online()) r = await porta.opcoes({ ...pedido, campo_id, busca }).then((x) => x ?? r);
    if (!r) return { itens: [], completo: false };
    const [de, item] = campo_id.split('.');
    const { vinculo, lista } = (item ? campoDe(campoDe(m.documento, de), item) : campoDe(m.documento, de))?.restrito_por ?? {};
    const escolhido = vinculo ? valores[vinculo]?.id : null;
    const aceitos = escolhido ? (await porta.opcoes({ ...pedido, campo_id: item ? `${de}.${vinculo}` : vinculo }))?.itens.find((x) => x.id === escolhido)?.listas?.[lista] : null;
    const itens = r.itens.filter((x) => x.ativo !== false && (!aceitos || aceitos.includes(x.id)) && palavras.every((p) => semAcento(x.rotulo).includes(p)));
    return { itens: itens.slice(0, limite), completo: r.completo && itens.length <= limite };
  };

  /** O que ainda segura um envio guardado: a pessoa, ou o Wi-Fi. @param {import('./aparelho.js').ItemDaFila} i */
  const segura = (i) => oQueSegura(i.payload, { rede: porta.rede?.(), pedido: porta.pedido?.(i.operationId) });

  const uso = Object.freeze({
    politica,
    opcoes,

    /** Os módulos e aplicativos que a pessoa usa nesta empresa; `null` sem internet nem cópia. @param {Pick<Quem, 'empresa_id'|'ambiente'>} q @returns {Promise<Disponivel[]|null>} */
    disponiveis: (q) => porta.disponiveis({ empresa_id: q.empresa_id, ambiente: q.ambiente }),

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
        const { registros, completo, guardada } = await doAparelho(m, q);
        return { ok: true, em: 'aparelho', completo, guardada, ...consultarRegistros(m.documento, registros, pronta.consulta, { limite, cursor }) };
      }
      try {
        const r = await porta.consultar({ ...onde(q), modulo_id: m.id, limite, cursor, com_totais: !cursor || undefined, ...pedido });
        const ids = new Set(r.registros.map((/** @type {any} */ x) => x.id));
        const itens = await daFila(m, q);
        const registros = comAFila(m, q, r.registros, itens.filter((i) => ids.has(i.payload.registro_id)));
        // O que nasceu aqui e o servidor ainda não tem (esperando ou recusado) abre a primeira página: nunca some da lista.
        const nascidos = new Set(cursor ? [] : itens.filter((i) => i.payload.acao === 'criar' && i.estado !== 'enviado' && !ids.has(i.payload.registro_id)).map((i) => i.payload.registro_id));
        const novos = nascidos.size ? consultarRegistros(m.documento, comAFila(m, q, [], itens.filter((i) => nascidos.has(i.payload.registro_id))), pronta.consulta, { limite: nascidos.size }) : { registros: [], totais: {} };
        return { ok: true, em: 'servidor', completo: true, guardada: true, registros: [...novos.registros, ...registros], proximo: r.proximo, quantidade: r.quantidade == null ? null : r.quantidade + novos.registros.length, totais: comOsNovos(r.totais ?? {}, novos.totais) };
      } catch (e) {
        const x = porta.recusa(e);
        if (!x) throw e;
        return nao(x.codigo, x.mensagem, x.detalhes);
      }
    },

    /**
     * Os registros de outro módulo que apontam para este, os mais novos primeiro, com a quantidade e as somas. Com internet, os do
     * servidor, pelo índice da ligação; sem ela, ou se ele não responder, os que estão no aparelho.
     * @param {Quem} q @param {import('./ligados.js').Ligacao} ligacao @param {string} registroId @param {number} [limite]
     */
    ligados: async (q, { modulo, campo }, registroId, limite = 5) => {
      const pedido = /** @type {const} */ ({ filtros: [{ campo: campo.id, op: 'igual', valor: registroId }], ordem: { campo: 'numero', direcao: 'desc' }, com_totais: true });
      if (porta.online()) {
        try { return await uso.lista(modulo, q, { ...pedido, filtros: [...pedido.filtros], limite, em: 'servidor' }); } catch { /* sem resposta: vale o que está aqui */ }
      }
      return uso.lista(modulo, q, { ...pedido, filtros: [...pedido.filtros], limite, em: 'aparelho' });
    },

    /**
     * Com o que começa um registro novo igual a este (`duplicar.js`). Os cadastros são relidos: o que não serve mais fica de fora.
     * @param {Disponivel} m @param {Quem} q @param {{ valores: Record<string, any> }} registro
     */
    duplicar: async (m, q, registro) => {
      const grupos = m.grupos ?? null;
      /** @type {Map<string, any>} */ const lidos = new Map();
      await Promise.all(cadastrosCitados(m.documento, registro.valores, grupos).map(async ({ campo_id, alvo, escolhidos }) => {
        const pedir = (/** @type {string} */ busca) => porta.opcoes({ ...onde(q), modulo_id: m.id, campo_id, ...(busca ? { busca } : {}) }).catch(() => null);
        const lista = await pedir('');
        for (const x of escolhidos) {
          // A própria pessoa sempre pode se pôr, mesmo sem ver a lista de usuários.
          if (alvo === 'usuario' && x.id === q.usuario.id) { lidos.set(`${campo_id} ${x.id}`, { ...x }); continue; }
          let [achado, completo] = [lista?.itens.find((o) => o.id === x.id), lista?.completo];
          // O cadastro não coube inteiro na lista: procura pelo nome.
          if (!achado && completo === false && porta.online()) { const r = await pedir(x.rotulo); [achado, completo] = [r?.itens.find((o) => o.id === x.id), r?.completo]; }
          if (achado || completo) lidos.set(`${campo_id} ${x.id}`, achado && achado.ativo !== false ? achado : null);
        }
      }));
      return copiaDoRegistro(m.documento, registro.valores, { grupos, novoId: porta.novoId, hoje: (campo, id) => lidos.get(`${campo} ${id}`) });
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

    /** A foto ou o documento: o que ainda está na fila, ou o do servidor. @param {Disponivel} m @param {Quem} q @param {string} registroId @param {string} arquivoId @param {{ baixar?: boolean }} [o] `baixar`: como arquivo a guardar, não como imagem da tela */
    foto: async (m, q, registroId, arquivoId, { baixar = false } = {}) => {
      const guardada = (await daFila(m, q)).find((i) => i.estado !== 'enviado' && i.payload.arquivos?.some((/** @type {any} */ f) => f.arquivo_id === arquivoId));
      if (guardada) return (await porta.conteudoDaFila(guardada.operationId))?.arquivos?.find((/** @type {any} */ f) => f.arquivo_id === arquivoId) ?? null;
      return (baixar && porta.baixar ? porta.baixar : porta.foto)({ ...onde(q), modulo_id: m.id, registro_id: registroId, arquivo_id: arquivoId });
    },

    /** Os envios deste módulo que ainda estão no aparelho, contados por registro, e o que os segura. @param {Disponivel} m @param {Quem} q */
    fila: async (m, q) => {
      const esperando = (await daFila(m, q)).filter((i) => i.estado !== 'enviado');
      const soltos = esperando.filter((i) => i.estado !== 'atencao');
      const quantos = (/** @type {typeof esperando} */ l) => new Set(l.map((i) => i.payload.registro_id)).size;
      return {
        enviar: quantos(soltos.filter((i) => !soFotos(i))), parados: quantos(esperando.filter((i) => i.estado === 'atencao')), pessoa: quantos(soltos.filter((i) => segura(i) === 'pessoa')),
        fotos: soltos.filter((i) => segura(i) === 'wifi').reduce((n, i) => n + (i.payload.arquivos?.length ?? 0), 0), ids: soltos.map((i) => i.operationId),
      };
    },

    /**
     * O que o início do aplicativo diz de um módulo: o que falta subir, o que espera aprovação e os registros, para os números do dia.
     * @param {Disponivel} m @param {Quem} q
     */
    resumo: async (m, q) => {
      const fila = await uso.fila(m, q);
      // O módulo que não guarda a lista no aparelho só tem números com internet.
      const daqui = politica(m, q).consultar || !porta.online();
      const { registros, guardada } = daqui ? await doAparelho(m, q) : /** @type {any} */ (await uso.lista(m, q, { em: 'servidor', ordem: { campo: 'numero', direcao: 'desc' }, limite: LIMITES.registrosPorPagina }));
      const aprovar = daqui ? registros.filter((/** @type {any} */ r) => r.situacao === 'aguardando_aprovacao').length : /** @type {any} */ (await uso.lista(m, q, { em: 'servidor', situacoes: ['aguardando_aprovacao'], limite: 1 })).quantidade ?? 0;
      return { ...fila, aprovar, registros: registros ?? [], guardada: guardada === true };
    },

    /**
     * Cria, altera, confirma… O pedido é conferido aqui antes de sair, com as mesmas regras do servidor: o que a pessoa
     * pode corrigir volta na hora, em vez de voltar horas depois. Quem decide continua sendo o servidor.
     * @param {Disponivel} m @param {Quem} q
     * @param {{ etapa?: string, acao: import('./servico/registros.js').Comando['acao'], registro?: any, entrada?: Record<string, any>, copias?: Record<string, any>, arquivos?: Array<{ arquivo_id: string, mime: string, conteudo: any }>, motivo?: string }} o
     */
    salvar: async (m, q, { acao, registro = null, entrada = {}, copias = {}, arquivos = [], motivo, etapa }) => {
      if (!acoesPossiveis(m.documento, registro, m.acoes).includes(acao)) return nao('acao_nao_permitida', registro ? 'a situação do registro ou a sua permissão não aceita esta ação' : 'você não pode criar registros neste módulo');
      const p = /** @type {Record<string, any>} */ (politica(m, q));
      if (!porta.online()) {
        const pede = SEM_INTERNET[/** @type {keyof typeof SEM_INTERNET} */ (acao)];
        if (!pede || p[pede] !== true) return nao('sem_internet', 'esta ação só pode ser feita com internet');
        if (arquivos.length && p.anexos !== true) return nao('sem_internet', 'neste módulo, foto, documento e assinatura só com internet', { fotos: true });
      }
      const itens = await daFila(m, q);
      const fotosEsperando = registro ? itens.filter((i) => soFotos(i) && i.estado !== 'enviado' && i.payload.registro_id === registro.id) : [];
      // A tela pode estar aberta desde antes de o envio subir ou ser recusado: vale o que a fila diz agora.
      if (registro) registro = { ...registro, versao: versaoDepoisDosMeus(registro, itens) };
      const doRegistro = registro ? itens.filter((i) => i.estado !== 'enviado' && !soFotos(i) && i.payload.registro_id === registro.id) : [];
      // O servidor recusou o último envio deste registro. O que vier depois esperaria atrás dele para sempre: a correção toma o lugar dele.
      const parado = doRegistro.find((i) => i.estado === 'atencao')?.operationId ?? (envioParado(registro) && !registro.versao ? registro._operacao : null);
      const semAsFotos = async () => { for (const i of fotosEsperando) await porta.descartar(i.operationId, []); };
      const soAqui = parado && !registro.versao;
      const juntando = doRegistro.map((i) => i.operationId).filter((id) => id !== parado);
      if (soAqui && acao === 'excluir') {
        if (!(await porta.descartar(parado, juntando))) return nao('envio_parado', 'há outra mudança deste registro na fila; resolva em Sincronização');
        await semAsFotos();
        return { ok: true, estado: /** @type {const} */ ('enviado'), registro_id: registro.id, registro: null, avisos: [] };
      }
      if (soAqui && acao !== 'alterar') return nao('envio_parado', 'corrija e salve este registro antes', { corrigir: true });
      // O que foi digitado e o servidor recusou não pode sair da fila por causa de uma etapa.
      if (parado && acao === 'passar' && doRegistro.some((i) => i.payload.acao !== 'passar')) return nao('envio_parado', 'corrija e salve este registro antes', { corrigir: true });
      // Esperando aprovação não se corrige: aprovar por cima jogaria fora, calado, o que foi digitado aqui.
      if (parado && ['aprovar', 'recusar'].includes(acao)) {
        const digitado = await Promise.all(doRegistro.map((i) => porta.conteudoDaFila(i.operationId)));
        if (digitado.some((d) => Object.keys(d?.valores ?? {}).length)) return nao('envio_parado', 'há outra mudança deste registro na fila; resolva em Sincronização');
      }
      // O servidor nunca teve este registro: a correção é o lançamento inteiro de novo.
      if (soAqui) acao = 'criar';
      if (parado && ['criar', 'alterar', 'confirmar'].includes(acao)) {
        // O que já tinha sido digitado e não subiu vai junto, com a correção por cima.
        const antes = await Promise.all(doRegistro.map((i) => porta.conteudoDaFila(i.operationId)));
        entrada = { ...soOQueExiste(m.documento, Object.assign({}, ...antes.map((a) => a?.valores))).entrada, ...entrada };
        copias = Object.assign({}, ...antes.map((a) => a?.copias), copias);
        const citadas = JSON.stringify(entrada);
        arquivos = [...antes.flatMap((a) => a?.arquivos ?? []), ...arquivos].filter((f) => citadas.includes(f.arquivo_id));
      }
      const agora = porta.agora();
      const mexe = ['criar', 'alterar', 'confirmar'].includes(acao);
      if (mexe) {
        const r = prepararRegistro(m.documento, entrada, { grupos: m.grupos ?? null, anteriores: soAqui ? null : registro?.valores ?? null, hoje: q.hoje, fuso: q.fuso, agora, usuario: q.usuario, copias });
        if (!r.ok) return nao('registro_invalido', r.erros[0].mensagem, { erros: r.erros });
      }
      if (acao === 'passar') {
        const p = passarDeEtapa(m.documento, registro, etapa, { acoes: m.acoes, grupos: m.grupos ?? null, hoje: q.hoje, fuso: q.fuso, agora, usuario: q.usuario });
        if (p.ok !== true) return nao(p.codigo, p.mensagem, p.detalhes);
      }
      const bytes = arquivos.reduce((t, f) => t + (f.conteudo?.size ?? 0), 0);
      if (bytes > LIMITES.bytesPorEnvio) return nao('fotos_grandes', 'os arquivos juntos passam do tamanho aceito num envio; salve com menos fotos ou documentos e acrescente os outros depois', { bytes, maximo: LIMITES.bytesPorEnvio });
      if (['recusar', 'cancelar'].includes(acao) && !String(motivo ?? '').trim()) return nao('falta_motivo', 'escreva o motivo');

      const comum = { modulo: m, ...onde(q), registro: registro ?? { id: porta.novoId() }, agora, aparelho: porta.aparelho(), usuario_id: q.usuario.id, aplicativo_id: q.aplicativo?.id ?? null };
      const manual = p.sincronizar === 'manual' ? { _manual: true } : {};
      const soNoWifi = p.arquivos_so_wifi === true && (!porta.online() || porta.rede?.() === 'movel');
      let espera = /** @type {import('./aparelho.js').Espera} */ (manual);
      /** @type {string[]} */ let depois = [];
      /** @type {string[]} */ const guardadas = [];
      /** As fotos vão num envio próprio, guardado antes do registro: se o aplicativo fechar no meio, nada se perde. @param {Record<string, any>} valores @param {any[]} deles @param {boolean} wifi */
      const guardarFotos = async (valores, deles, wifi) => {
        const id = porta.novoId();
        guardadas.push(id);
        await porta.enviar(TIPO_DE_ENVIO, montarEnvio({ ...comum, acao: 'alterar', valores: soEstasFotos(m.documento, valores, new Set(deles.map((f) => f.arquivo_id))), arquivos: deles, espera: { ...manual, ...(wifi ? { _so_wifi: true } : {}), _fotos: true } }), q.empresa_id, id);
      };
      /** Os envios de foto que mudaram, e as que continuam neles. @type {Array<{ i: typeof itens[number], ficam: any[], valores: Record<string, any> }>} */
      const refeitas = [];
      if (acao === 'confirmar') {
        if (soNoWifi && arquivos.length) espera = { ...espera, _so_wifi: true };
      } else if (mexe && (arquivos.length || fotosEsperando.length)) {
        const idsDe = (/** @type {any[]} */ l) => l.map((f) => f?.arquivo_id);
        const campos = Object.fromEntries(camposDeFoto(m.documento).map((c) => [c.id, Object.hasOwn(entrada, c.id) ? entrada[c.id] ?? [] : fotosEsperando.reduce((v, i) => juntarFotos(v, i.payload.valores?.[c.id]), registro?.valores?.[c.id] ?? [])]));
        const citadas = new Set(Object.values(campos).flatMap(idsDe));
        const vao = new Set(fotosEsperando.flatMap((i) => idsDe(i.payload.arquivos ?? [])).filter((id) => citadas.has(id)));
        const novas = arquivos.filter((f) => citadas.has(f.arquivo_id));
        const outros = arquivos.filter((f) => !citadas.has(f.arquivo_id));
        const comEstas = (/** @type {ReadonlySet<string>} */ ids) => ({ ...entrada, ...Object.fromEntries(Object.entries(campos).filter(([, v]) => idsDe(v).some((id) => ids.has(id)))) });
        // Quem não pode alterar não mandaria as fotos depois, e uma regra pode precisar delas: aí o registro inteiro espera.
        const todas = new Set([...vao, ...idsDe(novas)]);
        const sem = semAsQueVem(m.documento, comEstas(todas), todas);
        const separa = novas.length > 0 && soNoWifi && acoesPossiveis(m.documento, { situacao: 'aberto' }, m.acoes).includes('alterar')
          && prepararRegistro(sem.def, sem.valores, { grupos: m.grupos ?? null, anteriores: soAqui || !registro ? null : semAsQueVem(m.documento, registro.valores ?? {}, todas).valores, hoje: q.hoje, fuso: q.fuso, agora, usuario: q.usuario, copias }).ok;
        if (separa) await guardarFotos(campos, novas, true);
        else if (soNoWifi && novas.length) espera = { ...manual, _so_wifi: true };
        // Tirou do campo uma das que esperavam, ou o servidor a recusou: o envio delas é refeito.
        for (const i of fotosEsperando.filter((x) => x.estado === 'atencao' || idsDe(x.payload.arquivos ?? []).some((id) => !vao.has(id)))) {
          refeitas.push({ i, valores: campos, ficam: ((await porta.conteudoDaFila(i.operationId))?.arquivos ?? []).filter((/** @type {any} */ f) => vao.has(f.arquivo_id)) });
        }
        depois = [...(separa ? todas : vao)];
        entrada = comEstas(new Set([...depois, ...idsDe(novas)]));
        arquivos = separa ? outros : arquivos;
      }
      // Sem o que a pessoa só vê daqui (o estado do envio), que é refeito a cada leitura.
      if (registro?.versao) espera = { ...espera, _antes: Object.fromEntries(Object.entries(registro).filter(([k]) => !k.startsWith('_'))) };
      const desistir = async (/** @type {ReturnType<typeof nao>} */ x) => { for (const id of guardadas) await porta.descartar(id, []); return x; };
      const envio = montarEnvio({ ...comum, acao, ...(mexe ? { valores: entrada, copias, arquivos } : {}), arquivos_depois: depois, espera, motivo, etapa }, { pendentes: parado ? [] : itens, referenciar: porta.referenciar });
      /** O que a tela diz depois: o registro com as fotos que ainda vão, e por que ele não subiu já. @param {any} r */
      const feito = async (r) => {
        if (acao === 'excluir') await semAsFotos();
        // Só depois do registro: antes dele, mudariam a versão que ele cita.
        for (const { i, ficam, valores } of refeitas) {
          if (ficam.length) await guardarFotos(valores, ficam, i.payload._so_wifi === true);
          await porta.descartar(i.operationId, []);
        }
        const segurou = r.estado === 'aguardando' ? oQueSegura(envio, { rede: porta.rede?.() }) : null;
        const registroDepois = r.registro && depois.length ? comAFila(m, q, [r.registro], (await daFila(m, q)).filter((i) => soFotos(i) && i.payload.registro_id === r.registro.id))[0] : r.registro;
        return { ...r, registro: registroDepois, ...(segurou ? { espera: segurou } : {}), ...(depois.length ? { fotos_depois: depois.length } : {}) };
      };
      if (parado) {
        const r = await porta.corrigir(parado, envio, juntando);
        if (!r) return desistir(nao('envio_parado', 'há outra mudança deste registro na fila; resolva em Sincronização'));
        if (r.estado === 'recusado') return desistir(nao(r.recusa.codigo, r.recusa.mensagem, r.recusa.detalhes));
        // A etapa que esperava atrás do envio corrigido saiu da fila com ele: segue agora, por cima da correção. A que foi recusada, não: quem decide de novo é a pessoa.
        const etapas = acao === 'passar' ? [] : doRegistro.filter((i) => i.payload.acao === 'passar');
        const passou = etapas.filter((i) => i.operationId !== parado).pop()?.payload.etapa;
        const daqui = passou && (r.estado === 'enviado' ? r.resultado?.registro : (await doAparelho(m, q)).registros.find((x) => x.id === envio.registro_id));
        if (daqui) {
          const seguiu = /** @type {any} */ (await uso.salvar(m, q, { acao: 'passar', registro: daqui, etapa: passou }));
          if (seguiu.ok) return feito({ ...seguiu, avisos: [...(r.resultado?.avisos ?? []), ...seguiu.avisos] });
        }
        const campoDaEtapa = etapas.length ? etapasDe(m.documento)?.campo : null;
        return feito({ ok: true, estado: r.estado, registro_id: envio.registro_id, registro: r.estado === 'enviado' ? r.resultado?.registro ?? null : null, avisos: [...(r.estado === 'enviado' ? r.resultado?.avisos ?? [] : []), ...(campoDaEtapa ? [etapaSoPassando(m.documento, campoDaEtapa)] : [])] });
      }
      try {
        const r = await porta.enviar(TIPO_DE_ENVIO, envio, q.empresa_id);
        return await feito({ ok: true, estado: r.estado, registro_id: envio.registro_id, registro: r.resultado?.registro ?? null, avisos: r.resultado?.avisos ?? [] });
      } catch (e) {
        const x = porta.recusa(e);
        const recusado = nao(x?.codigo ?? 'erro', x?.mensagem ?? '', x?.detalhes);
        await desistir(recusado);
        if (!x) throw e;
        return recusado;
      }
    },
  });
  return uso;
};
