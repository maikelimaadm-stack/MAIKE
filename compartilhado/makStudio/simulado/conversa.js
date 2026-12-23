/**
 * Conversa SIMULADA do MAK Studio (D-PROD-742) — o caminho inteiro de criar por conversa, sem IA e sem chamada paga:
 * a pessoa pede, vê a proposta com a prévia de dados fictícios, ajusta por conversa, desfaz, compara e, quando quiser, manda
 * guardar o RASCUNHO. Publicar não existe aqui: é outro passo, só da pessoa.
 *
 * A conversa é um valor: cada fala devolve a mesa nova e a resposta, e a antiga continua valendo. Não lê nem grava nada; o
 * que ela propõe passa pelas mesmas alterações, conferência e comparação da tela e do MAK IA.
 */

import { CATALOGO_VAZIO } from '../catalogo.js';
import { CONSTRUTOR_DO_APLICATIVO, CONSTRUTOR_DO_MODULO } from '../construtor.js';
import { camposVivos } from '../definicao.js';
import { modulosDasPecas, pecasDoModelo, permissoesQuePede } from '../modelos.js';
import { achatar } from './palavras.js';
import { camposNovos, lerCriacao, lerFrase, lerResposta, partirFrases } from './interprete.js';

/** @typedef {import('../modelos.js').Peca} Peca @typedef {import('../modelos.js').Modelo} Modelo @typedef {import('./interprete.js').Espera} Espera */
/** @typedef {{ pecas: Peca[], publicados: Record<string, string[]>, gravadas: Record<string, any>, ultimo: string|null, espera: Espera|null, antes: Mesa|null, modelo: string|null }} Mesa */
/** @typedef {{ simulado: true, entendi: string[], perguntas: string[], nao_da: string[], modelo: string|null, fora: boolean, proposta: ReturnType<typeof verProposta>|null }} Resposta */

const AVISO = 'Conversa simulada: frases reconhecidas por regras escritas, sem inteligência artificial.';
const CAMPOS_DE_PARTIDA = ['Data', 'Responsável', 'Observações'];
const construtorDe = (/** @type {any} */ doc) => (doc.tipo === 'aplicativo' ? CONSTRUTOR_DO_APLICATIVO : CONSTRUTOR_DO_MODULO);
/** O aplicativo de um módulo só: abre nele e já lança. @param {string} nome @param {string} modulo o id, ou `modelo:<chave>` */
const appDoModulo = (nome, modulo) => ({ ...CONSTRUTOR_DO_APLICATIVO.vazia(nome), itens: [{ id: 'a_principal', modulo, rotulo: nome }], tela_inicial: 'a_principal', acoes_rapidas: [{ id: 'q_novo', item: 'a_principal', acao: 'novo' }] });
/** @param {Partial<Mesa>} [o] @returns {Mesa} */
const mesaNova = (o = {}) => ({ pecas: [], publicados: {}, gravadas: {}, ultimo: null, espera: null, antes: null, modelo: null, ...o });

/**
 * @param {Mesa} mesa
 * @param {{ catalogo: import('../catalogo.js').CatalogoDoHospedeiro, modulos: ReadonlyMap<string, { nome: string, publicado: boolean }>, hoje: string }} o
 */
const verProposta = (mesa, { catalogo, modulos, hoje }) => {
  const todos = new Map([...modulos, ...modulosDasPecas(mesa.pecas)]);
  return {
    pecas: mesa.pecas.map((p) => {
      const c = construtorDe(p.documento);
      const { problemas } = c.conferir(p.documento, { catalogo, modulos: todos, ...(p.id ? { proprioId: p.id } : {}) });
      return {
        chave: p.chave, tipo: String(p.documento.tipo), nova: p.id === undefined, documento: p.documento, resumo: c.resumir(p.documento),
        previa: problemas.some((x) => x.caminho.startsWith('campos')) ? [] : c.simular(p.documento, { hoje }),
        mudancas: p.id === undefined ? [] : c.comparar(mesa.gravadas[p.chave], p.documento).map(({ nivel, mensagem }) => ({ nivel, mensagem })),
        // O módulo do mesmo pedido é publicado antes do aplicativo: não é problema da proposta.
        falta_para_publicar: problemas.filter((x) => x.codigo !== 'modulo_nao_publicado').map(({ mensagem, caminho }) => ({ mensagem, caminho })),
      };
    }),
    permissoes: [...new Map(mesa.pecas.flatMap((p) => permissoesQuePede(p.documento, catalogo)).map((x) => [x.nome, x])).values()].map((x) => x.nome),
    efeitos_simulados: mesa.pecas.flatMap((p) => (p.documento.integracoes ?? []).filter((/** @type {any} */ x) => x.ativa !== false).map((/** @type {any} */ x) => String(catalogo.integracoes[x.tipo]?.nome ?? x.tipo))),
  };
};

/**
 * @param {{ hoje: string, modelos?: readonly Modelo[], catalogo?: import('../catalogo.js').CatalogoDoHospedeiro, podeAbrir?: (tela: string|null) => boolean, modulos?: ReadonlyMap<string, { nome: string, publicado: boolean }> }} o
 *   `podeAbrir`: a permissão de tela da pessoa; sem ela, a conversa não oferece cadastro nenhum
 */
export const criarConversaSimulada = ({ hoje, modelos = [], catalogo = CATALOGO_VAZIO, podeAbrir = () => false, modulos = new Map() }) => {
  const vocabulario = CONSTRUTOR_DO_MODULO.vocabulario({ catalogo, modulos, podeAbrir });
  const daMesa = (/** @type {Mesa} */ mesa, /** @type {string} */ aberta = '') => {
    const def = mesa.pecas.find((p) => p.documento.tipo === 'modulo')?.documento ?? null;
    const secoes = (def?.telas?.formulario?.secoes ?? []).map((/** @type {any} */ s) => s.id);
    return def && { def, secao: secoes.includes(aberta) ? aberta : secoes[0], app: mesa.pecas.find((p) => p.documento.tipo === 'aplicativo')?.documento ?? null, ultimo: mesa.ultimo, vocabulario };
  };
  /** Modelo cujas palavras aparecem no pedido, inteiras e na ordem: "ordem de servico" não é qualquer ordem. @param {string} frase */
  const modeloDito = (frase) => { const ditas = ` ${achatar(frase).replace(/[^a-z0-9]+/g, ' ')} `; return modelos.find((m) => m.palavras.some((p) => ditas.includes(` ${p} `))) ?? null; };

  /** As alterações de uma peça, já conferidas: ou a mesa nova, ou por que não deu. @param {Mesa} mesa @param {string} tipo @param {any[]} alteracoes @returns {{ mesa: Mesa, problemas: any[] }} */
  const naPeca = (mesa, tipo, alteracoes) => {
    const i = mesa.pecas.findIndex((p) => p.documento.tipo === tipo);
    const p = mesa.pecas[i];
    if (!p) return { mesa, problemas: [{ mensagem: tipo === 'aplicativo' ? 'aqui só há o módulo' : 'não há módulo aberto' }] };
    const c = construtorDe(p.documento);
    const feito = c.aplicar(p.documento, alteracoes, { publicados: mesa.publicados[p.chave] ?? [] });
    if (feito.ok !== true) return { mesa, problemas: feito.problemas };
    const problemas = c.conferir(feito.definicao, { catalogo, modulos }).problemas.filter((x) => x.impede === 'rascunho');
    if (problemas.length) return { mesa, problemas };
    // Quem ainda não existe é gravado inteiro; os passos ficam anotados para o caso de ele já ter nascido (`guardado`).
    const onde = p.id === undefined ? 'passos' : 'alteracoes';
    return { mesa: { ...mesa, pecas: mesa.pecas.map((x, n) => (n === i ? { ...x, documento: feito.definicao, [onde]: [...(p[onde] ?? []), ...alteracoes] } : x)) }, problemas: [] };
  };

  /** Aplica os passos, um a um: o que não passa na conferência não entra e é dito. @param {Mesa} mesa @param {import('./interprete.js').Lido} lido @param {Resposta} r @returns {Mesa} */
  const aplicar = (mesa, lido, r) => {
    let nova = mesa;
    r.perguntas.push(...lido.perguntas);
    r.nao_da.push(...lido.naoDa);
    for (const passo of lido.passos) {
      const feito = naPeca(nova, passo.para, passo.alteracoes);
      if (feito.problemas.length) { r.nao_da.push(`Isso não deu: ${feito.problemas[0].mensagem}.`); continue; }
      nova = feito.mesa;
      r.entendi.push(passo.entendi);
    }
    return { ...nova, ultimo: lido.ultimo ?? nova.ultimo, espera: lido.espera ?? null };
  };

  /**
   * O que veio depois do "com": campos, e no meio deles "aprovação acima de 10 mil", que não é campo. O que o modelo já tem não
   * se repete. @param {Mesa} mesa @param {string[]} ditos @param {Resposta} r @returns {Mesa}
   */
  const comPedidos = (mesa, ditos, r) => {
    const regra = (/** @type {string} */ d) => /\b(aprovacao|confirmacao)\b/.test(achatar(d));
    const tem = new Set(camposVivos(/** @type {any} */ (daMesa(mesa)).def).map((c) => achatar(c.rotulo)));
    const campos = ditos.filter((d) => !regra(d) && !(mesa.modelo && tem.has(achatar(d))));
    let nova = campos.length ? aplicar(mesa, camposNovos(/** @type {any} */ (daMesa(mesa)), campos), r) : mesa;
    for (const d of ditos.filter(regra)) { const { espera } = nova; nova = aplicar(nova, lerFrase(/** @type {any} */ (daMesa(nova)), `peça ${d}`), r); nova = { ...nova, espera: nova.espera ?? espera }; }
    return nova;
  };

  /** @param {NonNullable<ReturnType<typeof lerCriacao>>} pedido @param {string} frase @param {Resposta} r @returns {Mesa} */
  const comecar = (pedido, frase, r) => {
    // Pediu os próprios campos: vale o que ela pediu, não o modelo. A não ser que o chame pelo nome: aí os campos entram nele.
    const modelo = pedido.campos.length ? modelos.find((m) => achatar(m.nome) === achatar(pedido.nome)) ?? null : modeloDito(frase);
    if (pedido.noMapa) r.nao_da.push('Mostrar no mapa ainda não dá. Para guardar o lugar de cada registro, peça um campo de posição');
    if (modelo) {
      r.modelo = modelo.id;
      r.entendi.push(`Usei o modelo pronto ${modelo.nome}. ${modelo.descricao.replace(/\.$/, '')}`);
      const pecas = pecasDoModelo(modelo);
      const mesa = mesaNova({ pecas, modelo: modelo.id });
      const lida = daMesa(mesa);
      return comPedidos(pedido.offline && lida ? aplicar(mesa, lerFrase(lida, 'funcione sem internet'), r) : mesa, pedido.campos, r);
    }
    const nome = pedido.nome || 'Módulo novo';
    r.entendi.push(`Criei o ${pedido.aplicativo ? 'aplicativo' : 'módulo'} "${nome}"`);
    const app = { ...appDoModulo(nome, 'modelo:principal'), ...(pedido.offline ? { funcionamento: 'offline' } : {}) };
    const mesa = mesaNova({ pecas: [{ chave: 'principal', documento: CONSTRUTOR_DO_MODULO.vazia(nome) }, ...(pedido.aplicativo ? [{ chave: 'aplicativo', documento: app }] : [])] });
    if (!pedido.campos.length) {
      // Sem dizer os campos, começa pelo que todo controle tem: a pessoa já vê um formulário que funciona, e completa.
      const comBasico = aplicar(mesa, camposNovos(/** @type {any} */ (daMesa(mesa)), CAMPOS_DE_PARTIDA), vazia());
      r.entendi.push('Comecei com data, responsável e observações');
      r.perguntas.push('O que mais cada registro deve ter? Por exemplo: local, quantidade e foto.');
      return { ...comBasico, espera: { tipo: 'campos' } };
    }
    return comPedidos(mesa, pedido.campos, r);
  };

  /** @param {Mesa} mesa @param {Resposta} r */
  const responder = (mesa, r) => ({ mesa, resposta: { ...r, proposta: mesa.pecas.length ? verProposta(mesa, { catalogo, modulos, hoje }) : null } });
  /** @returns {Resposta} */
  const vazia = () => ({ simulado: true, entendi: [], perguntas: [], nao_da: [], modelo: null, fora: false, proposta: null });

  return Object.freeze({
    aviso: AVISO,
    /** @returns {Mesa} */
    mesa: () => mesaNova(),
    /**
     * Abre para mudar o que já existe. @param {Array<{ chave: string, id: string, versao: number, documento: any, publicados?: string[] }>} gravadas
     *   `publicados`: os campos de qualquer versão já publicada, que só se aposentam
     */
    abrir: (gravadas) => mesaNova({
      pecas: gravadas.map(({ chave, id, versao, documento }) => ({ chave, id, versao, documento, alteracoes: [] })),
      publicados: Object.fromEntries(gravadas.map((g) => [g.chave, g.publicados ?? []])), gravadas: Object.fromEntries(gravadas.map((g) => [g.chave, g.documento])),
    }),
    /** Uma fala da pessoa. @param {Mesa} mesa @param {string} texto @param {{ secao?: string }} [o] a seção do formulário que ela está vendo */
    dizer: (mesa, texto, { secao } = {}) => {
      const r = vazia();
      if (/^\s*(desfa[cç]a|desfazer|volte atr[aá]s|cancele o [uú]ltimo)\b/iu.test(texto)) {
        if (!mesa.antes) { r.nao_da.push('Não há o que desfazer.'); return responder(mesa, r); }
        r.entendi.push('Desfiz a última mudança');
        return responder(mesa.antes, r);
      }
      let nova = mesa;
      let [frases, fora] = [0, 0];
      const lida = daMesa(mesa, secao);
      const resposta = lida && lerResposta(lida, mesa.espera, texto);
      if (resposta) nova = aplicar(mesa, resposta, r);
      else for (const frase of partirFrases(texto)) {
        frases += 1;
        const pedido = lerCriacao(frase);
        const agora = daMesa(nova, secao);
        // "Crie uma tela de…" no meio de uma proposta que já existe seria outra coisa: uma por vez.
        if (pedido && !agora) { nova = comecar(pedido, frase, r); continue; }
        if (!agora) { r.perguntas.push('O que você quer criar? Por exemplo: "crie um módulo de entrega de ferramentas com data, responsável e foto".'); fora = frases; break; }
        if (pedido) { r.nao_da.push('Já há uma proposta aberta. Guarde ou descarte esta antes de começar outra.'); continue; }
        const lido = lerFrase(agora, frase);
        if (lido.fora) fora += 1;
        nova = aplicar(nova, lido, r);
      }
      r.fora = frases > 0 && fora === frases;
      return responder(nova.pecas === mesa.pecas ? { ...nova, antes: mesa.antes } : { ...nova, antes: mesa.pecas.length ? mesa : null }, r);
    },
    /**
     * A mudança feita na tela, sem conversa, pelo mesmo caminho. @param {Mesa} mesa @param {'modulo'|'aplicativo'} tipo @param {any[]} alteracoes
     * @returns {{ mesa: Mesa, problemas: any[] }}
     */
    mudar: (mesa, tipo, alteracoes) => {
      const feito = naPeca(mesa, tipo, alteracoes);
      return feito.problemas.length ? feito : { mesa: { ...feito.mesa, antes: mesa }, problemas: [] };
    },
    /** Põe na mesa o aplicativo do módulo que já está nela. @param {Mesa} mesa @returns {Mesa} */
    comAplicativo: (mesa) => {
      const m = mesa.pecas.find((p) => p.documento.tipo === 'modulo');
      if (!m || mesa.pecas.some((p) => p.documento.tipo === 'aplicativo')) return mesa;
      return { ...mesa, pecas: [...mesa.pecas, { chave: 'aplicativo', documento: appDoModulo(String(m.documento.nome), m.id ?? `modelo:${m.chave}`) }], antes: mesa };
    },
    /** Uma mesa com um módulo em branco. @param {string} nome @returns {Mesa} */
    emBranco: (nome) => mesaNova({ pecas: [{ chave: 'principal', documento: CONSTRUTOR_DO_MODULO.vazia(nome) }] }),
    /** Uma mesa com um modelo pronto. @param {Modelo} modelo @returns {Mesa} */
    doModelo: (modelo) => mesaNova({ pecas: pecasDoModelo(modelo), modelo: modelo.id }),
    /**
     * O serviço gravou estas peças: a mesa continua do que ficou lá, e o que mudou desde o envio segue por guardar.
     * @param {Mesa} mesa a de agora @param {readonly Peca[]} enviadas @param {Array<{ chave: string, definicao: any }>} feitas @returns {Mesa}
     */
    guardado: (mesa, enviadas, feitas) => {
      const novas = new Map(feitas.map((f) => [f.chave, f.definicao]));
      const passosDe = (/** @type {Peca|undefined} */ p) => (p?.id === undefined ? p?.passos : p.alteracoes) ?? [];
      return mesaNova({
        ...mesa, antes: null, gravadas: { ...mesa.gravadas, ...Object.fromEntries([...novas].map(([chave, d]) => [chave, d.rascunho])) },
        pecas: mesa.pecas.map((p) => {
          const d = novas.get(p.chave);
          if (!d) return p;
          const alteracoes = passosDe(p).slice(passosDe(enviadas.find((x) => x.chave === p.chave)).length);
          return { chave: p.chave, id: d.id, versao: d.versao, documento: alteracoes.length ? p.documento : d.rascunho, alteracoes };
        }),
      });
    },
    /** O que mandar para o serviço quando a PESSOA apertar Guardar (`guardarPecas`): só rascunho, sem publicar. @param {Mesa} mesa @returns {Peca[]} */
    paraGuardar: (mesa) => mesa.pecas.filter((p) => p.id === undefined || p.alteracoes?.length),
  });
};
