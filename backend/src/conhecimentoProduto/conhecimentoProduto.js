/**
 * Conhecimento do produto (D-PROD-604) — uso no servidor. Puro: recebe a autorização já carregada.
 *
 *  - `conhecimentoPermitido`: o recorte que UMA pessoa pode ver. Uma entrada só aparece se a pessoa tem a
 *    permissão que ela exige (no formato do catálogo) ou, para campos e módulos, se pode alguma operação que os
 *    usa. Dentro de telas, fluxos e campos, as operações que a pessoa não pode somem. Nunca há lista global.
 *  - `recuperar`: só os trechos que a pergunta pede (busca lexical determinística, com peso para a tela aberta),
 *    cada um com origem e versão para citar, e as operações relevantes.
 *  - `fluxosDoPedido`: os fluxos de negócio (apartação, compra, conta a pagar…) que um pedido de lançamento cita,
 *    para o chat seguir a ordem dos passos e os pré-requisitos ao montar os cartões.
 *
 * Conhecer não dá direito de executar: quem decide a execução continua sendo o assistente (listas fechadas) e a
 * guarda de cada rota.
 */

import { operacaoPermitida } from '../catalogoSistema/catalogoSistema.js';
import { CONHECIMENTO_PRODUTO } from './conhecimento.gerado.js';
import { IDIOMA_PADRAO } from './rotulos/index.js';

export const LIMITE_PADRAO = 3;
export const LIMITE_MAXIMO = 8;

/** Rótulos no idioma pedido, com volta ao padrão campo a campo. */
const rotulosEm = (entrada, idioma) => {
  const padrao = entrada.rotulos?.[IDIOMA_PADRAO] ?? {};
  const pedido = entrada.rotulos?.[idioma] ?? {};
  return {
    rotulo: pedido.rotulo ?? padrao.rotulo ?? entrada.id,
    sinonimos: [...new Set([...(pedido.sinonimos ?? []), ...(idioma === IDIOMA_PADRAO ? [] : padrao.sinonimos ?? [])])],
    descricao: pedido.descricao ?? padrao.descricao ?? null,
    ...(pedido.rotulo_fonte || padrao.rotulo_fonte ? { rotulo_fonte: pedido.rotulo_fonte ?? padrao.rotulo_fonte } : {}),
    idioma: pedido.rotulo || pedido.descricao ? idioma : IDIOMA_PADRAO,
  };
};

/**
 * O conhecimento que a pessoa pode ver, já no idioma pedido.
 * @param {any} autorizacao autorização carregada do banco pelo tenant e ator da sessão
 * @param {{ idioma?: string, base?: any }} [opcoes]
 */
export const conhecimentoPermitido = (autorizacao, { idioma, base = CONHECIMENTO_PRODUTO } = {}) => {
  // O idioma pedido, se a base tiver; senão o padrão.
  const lingua = (base.idiomas ?? []).includes(idioma) ? /** @type {string} */ (idioma) : IDIOMA_PADRAO;
  const ops = new Set(
    base.entradas.filter((e) => e.tipo === 'operacao' && operacaoPermitida(autorizacao, e)).map((e) => e.id.slice('operacao:'.length)),
  );
  const pode = (e) => (e.permissao?.via_operacoes ? e.permissao.via_operacoes.some((id) => ops.has(id)) : operacaoPermitida(autorizacao, e));
  const soPermitidas = (ids) => (ids ?? []).filter((id) => ops.has(id));
  return base.entradas.filter(pode).map((e) => {
    const resto = Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'rotulos' && k !== 'permissao'));
    /** @type {any} */
    const visto = { ...resto, ...rotulosEm(e, lingua) };
    if (e.tipo === 'tela' || e.tipo === 'modulo') visto.operacoes = soPermitidas(e.operacoes);
    if (e.tipo === 'campo') {
      visto.usado_em = soPermitidas(e.usado_em);
      visto.obrigatorio_em = soPermitidas(e.obrigatorio_em);
    }
    if (e.tipo === 'fluxo') {
      visto.passos = e.passos
        .map((p) => (p.operacoes ? { ...p, operacoes: soPermitidas(p.operacoes) } : p))
        .filter((p) => !p.operacoes || p.operacoes.length);
    }
    if (e.tipo === 'fluxo_negocio') {
      // Os textos no idioma pedido, com volta ao padrão. O passo que a pessoa não pode fazer fica (a ordem do
      // serviço não muda), mas sem a operação: é de outra pessoa, com outro acesso.
      const t = e.textos?.[lingua] ?? e.textos?.[IDIOMA_PADRAO] ?? {};
      delete visto.textos;
      visto.operacoes = soPermitidas(e.operacoes);
      visto.gatilhos = [...(t.gatilhos ?? [])];
      visto.passos = e.passos.map((p, i) => {
        const faz = t.passos?.[i] ?? null;
        if (p.operacao && !ops.has(p.operacao)) return { ordem: p.ordem, faz, precisa_de_outro_acesso: true };
        return { ...p, faz };
      });
      visto.regras = e.regras.map((r, i) => ({ regra: t.regras?.[i] ?? null, origem: r.origem }));
      visto.cuidados = [...(t.cuidados ?? [])];
    }
    return visto;
  });
};

/** minúsculas, sem acento, só letras e dígitos. */
export const normalizar = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const PALAVRAS_VAZIAS = new Set(
  'a o as os de da do das dos e em no na nos nas um uma uns umas para pra por com sem que qual quais como onde quando eu me meu minha voce isso esse essa este esta ja tem ter ver se ao aos mais muito so'.split(' '),
);
const termos = (s) => [...new Set(normalizar(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !PALAVRAS_VAZIAS.has(t)))];

/** Um termo bate com uma palavra se for igual ou se um começar pelo outro (estoque/estoques). */
const bate = (termo, palavras) => palavras.some((p) => p === termo || (termo.length >= 4 && (p.startsWith(termo) || termo.startsWith(p))));

const pontuar = (entrada, consulta) => {
  const rotulo = termos(entrada.rotulo);
  const sinonimos = termos((entrada.sinonimos ?? []).join(' '));
  const descricao = termos(entrada.descricao);
  const id = termos(entrada.id.replace(/[:._]/g, ' '));
  let pontos = 0;
  for (const t of consulta) {
    if (bate(t, rotulo)) pontos += 3;
    else if (bate(t, sinonimos)) pontos += 3;
    else if (bate(t, id)) pontos += 2;
    else if (bate(t, descricao)) pontos += 1;
  }
  return pontos;
};

/** A entrada é da tela aberta? (a própria tela, ou operação, fluxo ou campo que ela libera). */
const daTela = (entrada, tela, opsDaTela) => {
  if (!tela) return false;
  if (entrada.tipo === 'tela') return entrada.id === `tela:${tela}`;
  if (entrada.tipo === 'operacao' || entrada.tipo === 'fluxo') return opsDaTela.has(entrada.id.replace(/^(operacao|fluxo):/, ''));
  if (entrada.tipo === 'campo' || entrada.tipo === 'fluxo_negocio') return (entrada.usado_em ?? entrada.operacoes ?? []).some((id) => opsDaTela.has(id));
  return false;
};

/** Trecho curto para o modelo (sem o conteúdo inteiro da entrada). */
const trecho = (e) => {
  /** @type {any} */
  const t = { id: e.id, tipo: e.tipo, rotulo: e.rotulo };
  if (e.descricao && e.descricao !== e.rotulo) t.descricao = e.descricao;
  if (e.tipo === 'operacao') Object.assign(t, { rota: e.rota, grava: e.grava, previa: e.previa, campos_obrigatorios: e.campos.filter((c) => c.obrigatorio).map((c) => c.nome) });
  if (e.tipo === 'campo') Object.assign(t, { nome: e.nome, ...(e.valores ? { valores: e.valores } : {}), usado_em: e.usado_em.slice(0, 6) });
  if (e.tipo === 'fluxo') t.passos = e.passos.map((p) => ({ passo: p.passo, ...(p.operacoes ? { operacoes: p.operacoes } : {}), ...(p.eventos ? { eventos: p.eventos.map((x) => x.id ?? x) } : {}) }));
  if (e.tipo === 'tela') Object.assign(t, { pagina: e.pagina, operacoes: e.operacoes });
  if (e.tipo === 'modulo') t.cadastros = e.cadastros.map((c) => c.id);
  if (e.tipo === 'fluxo_negocio') {
    Object.assign(t, {
      modulo: e.modulo,
      passos: e.passos.map((p) => ({ ordem: p.ordem, faz: p.faz, ...(p.operacao ? { operacao: p.operacao } : {}), ...(p.ferramenta ? { ferramenta: p.ferramenta } : {}), ...(p.precisa_de_outro_acesso ? { precisa_de_outro_acesso: true } : {}) })),
      regras: e.regras.map((r) => ({ regra: r.regra, fonte: `${r.origem.arquivo} (${r.origem.simbolo})` })),
      ...(e.cuidados.length ? { cuidados: e.cuidados } : {}),
    });
  }
  t.fonte = { arquivo: e.origem.arquivo, simbolo: e.origem.simbolo, versao: e.versao };
  return t;
};

/**
 * Só o que a pergunta pede, do recorte já permitido.
 * @param {any[]} permitido saída de `conhecimentoPermitido`
 * @param {{ pergunta?: string, tela?: string|null, limite?: number, minimo?: number }} pedido `minimo`: pontos mínimos
 * @param {{ revisao?: string }} [base]
 */
export const recuperar = (permitido, { pergunta, tela = null, limite = LIMITE_PADRAO, minimo = 1 }, base = CONHECIMENTO_PRODUTO) => {
  const consulta = termos(pergunta);
  const n = Math.min(Math.max(1, Number(limite) || LIMITE_PADRAO), LIMITE_MAXIMO);
  // A tela chega pelo id (`sup-estoque`) ou pelo nome da página (`Estoque`), que é o que o navegador sabe.
  const telaVista = tela ? permitido.find((e) => e.tipo === 'tela' && (e.id === `tela:${tela}` || e.pagina === tela)) : null;
  const opsDaTela = new Set(telaVista?.operacoes ?? []);
  const pontuados = permitido
    .map((e) => {
      const p = pontuar(e, consulta);
      // O serviço de ponta a ponta vem antes do passo solto quando os dois batem.
      const extra = (daTela(e, telaVista?.id.slice('tela:'.length), opsDaTela) ? 2 : 0) + (e.tipo === 'fluxo_negocio' ? 1 : 0);
      return { e, pontos: p > 0 ? p + extra : 0 };
    })
    .filter((x) => x.pontos > 0 && x.pontos >= minimo)
    .sort((a, b) => b.pontos - a.pontos || a.e.id.localeCompare(b.e.id))
    .slice(0, n);
  const trechos = pontuados.map((x) => trecho(x.e));
  const operacoes = new Set();
  for (const { e } of pontuados) {
    if (e.tipo === 'operacao') operacoes.add(e.id.slice('operacao:'.length));
    for (const p of e.passos ?? []) for (const id of p.operacoes ?? (p.operacao ? [p.operacao] : [])) operacoes.add(id);
  }
  return { revisao: base.revisao, trechos, operacoes_relevantes: [...operacoes].sort() };
};

/**
 * A pergunta é sobre COMO o produto funciona (onde fica, o que é, como lançar)? Só então os trechos vão sozinhos
 * na mensagem; pergunta sobre os dados da fazenda ("quais pastos estão prontos") não leva texto a mais. A
 * ferramenta continua disponível para qualquer pergunta.
 * @param {string} pergunta
 */
export const perguntaSobreOProduto = (pergunta) =>
  /\b(como|onde|qual tela|que tela|em que tela|o que (e|significa|quer dizer)|pra que serve|para que serve|passo a passo|funciona|campo|menu|botao)\b/.test(normalizar(pergunta));

/**
 * O pedido é para FAZER algo (lançar, registrar, apartar, pagar…)? Junto com um gatilho de fluxo de negócio, leva
 * o fluxo na mensagem. Pergunta só sobre dados ("quanto gastei de despesa") não leva.
 * @param {string} pergunta
 */
export const pedidoDeAcao = (pergunta) =>
  /\b(lan[cç]\w*|registr\w*|grav\w*|anot\w*|fiz|fizemos|fazer|faca|vou|vamos|quero|preciso|levei|levamos|levar|mandei|mandar|passei|passar|paguei|pagar|recebi|receber|comprei|comprar|chegou|chegaram|nasceu|nasceram|morreu|morreram|pesei|pesamos|pesar|abasteci|abastecer|tirei|tirar|usei|apart\w*|transferi\w*|mudar|mover|dar|cancel\w*|estorn\w*|corrigir|excluir)\b/.test(normalizar(pergunta));

/**
 * Os fluxos de negócio que o pedido cita (pelos gatilhos do idioma da pessoa), no recorte permitido. Até `limite`,
 * o que mais bate primeiro. Só para pedido de ação ou pergunta sobre o produto.
 * @param {any[]} permitido saída de `conhecimentoPermitido`
 * @param {{ pergunta?: string, limite?: number }} pedido
 * @param {{ revisao?: string }} [base]
 */
export const fluxosDoPedido = (permitido, { pergunta, limite = 2 }, base = CONHECIMENTO_PRODUTO) => {
  const texto = normalizar(pergunta);
  if (!texto || !(pedidoDeAcao(texto) || perguntaSobreOProduto(texto))) return { revisao: base.revisao, trechos: [], operacoes_relevantes: [] };
  const palavras = texto.split(/[^a-z0-9]+/).filter(Boolean);
  // Um gatilho bate quando cada palavra dele começa alguma palavra do pedido ("comprei bezerr" bate com
  // "comprei 50 bezerros"); palavras vazias (o, de, a…) não contam.
  const bateGatilho = (g) => {
    const ps = normalizar(g).split(/[^a-z0-9]+/).filter((w) => w && !PALAVRAS_VAZIAS.has(w));
    return ps.length > 0 && ps.every((w) => palavras.some((p) => p.startsWith(w)));
  };
  const achados = permitido
    .filter((e) => e.tipo === 'fluxo_negocio')
    .map((e) => ({ e, n: e.gatilhos.filter(bateGatilho).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.e.id.localeCompare(b.e.id))
    .slice(0, Math.max(1, Math.min(Number(limite) || 2, 3)));
  const operacoes = [...new Set(achados.flatMap(({ e }) => e.passos.map((p) => p.operacao).filter(Boolean)))].sort();
  return { revisao: base.revisao, trechos: achados.map(({ e }) => trecho(e)), operacoes_relevantes: operacoes };
};

/** Uma entrada pelo id, dentro do recorte permitido (fora dele, nulo: nem a existência vaza). */
export const buscarEntrada = (permitido, id) => permitido.find((e) => e.id === id) ?? null;

/** Bloco para a mensagem do chat: os trechos com a fonte, para responder citando. Vazio quando nada bate. */
export const blocoDeConhecimento = (recuperado) =>
  recuperado.trechos.length
    ? `<conhecimento_do_produto revisao="${recuperado.revisao}">\n${JSON.stringify(recuperado.trechos)}\n</conhecimento_do_produto>\n` +
      'Ao usar este conhecimento, cite a fonte (arquivo e versão) de forma curta. Ele descreve o produto, não os dados da fazenda.\n\n'
    : '';
