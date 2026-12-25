/**
 * MAK IA — o jeito de escrever uma alteração do MAK Studio (D-PROD-810): o que se ensina à IA e o que se acerta do que ela
 * escreve. Puro.
 *
 * A IA erra pouco no pedido e muito no formato: opção como texto solto, número no lugar de texto, campo sem a caixa em
 * volta. `normalizar` acerta só isso, o que não deixa dúvida, sem olhar a definição. `completar` olha: dá id livre ao item
 * que veio sem, junta o pedaço da lista com o que já existia, marca o filtro que o total pede e troca o nome da opção pelo id.
 * O resto volta como problema, com o motivo.
 */
import {
  cadastrosExtensiveis, campoDe, campoIndexado, ehObjeto, iguais, novoIdDe, semAcento, tipoDe, vazio,
} from '../../../../../compartilhado/makStudio/index.js';
import { CATALOGO_DO_MAIKE } from '../../../../../compartilhado/makStudio/hospedeiro/maike.js';
import { comOsCodigos } from './peloNome.js';

/** Número escrito como número numa conta ou condição: a definição guarda texto. @param {any} v @returns {any} */
export const numerosComoTexto = (v) => (Array.isArray(v) ? v.map(numerosComoTexto)
  : ehObjeto(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'valor' && !ehObjeto(x) ? (Array.isArray(x) ? x.map(comoTexto) : comoTexto(x)) : numerosComoTexto(x)])) : v);
const comoTexto = (/** @type {any} */ v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : v);
/** Pelo nome que se fala, sem acento nem maiúscula. @param {Readonly<Record<string, any>>} mapa @param {any} v */
export const peloMapa = (mapa, v) => (typeof v === 'string' && Object.hasOwn(mapa, semAcento(v).trim()) ? mapa[semAcento(v).trim()] : v);
const COMPARA = Object.freeze({ '=': 'igual', '==': 'igual', '!=': 'diferente', '<>': 'diferente', '>': 'maior', '<': 'menor', '>=': 'maior_igual', '<=': 'menor_igual',
  'igual a': 'igual', 'diferente de': 'diferente', 'maior que': 'maior', 'menor que': 'menor', 'maior ou igual': 'maior_igual', 'maior ou igual a': 'maior_igual', 'menor ou igual': 'menor_igual', 'menor ou igual a': 'menor_igual',
  contem: 'contem', 'nao contem': 'nao_contem', 'comeca com': 'comeca_com', 'nao em': 'nao_em', 'esta vazio': 'vazio', 'nao vazio': 'nao_vazio', 'nao esta vazio': 'nao_vazio', preenchido: 'nao_vazio',
});
/** `operador` por `op`, e o sinal por extenso. @param {any} c @returns {any} */
const acertarRegras = (c) => {
  if (Array.isArray(c)) return c.map(acertarRegras);
  if (!ehObjeto(c)) return c;
  if (c.campo === undefined) return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, ['e', 'ou', 'nao'].includes(k) ? acertarRegras(v) : v]));
  const { operador, ...regra } = c;
  const op = regra.op ?? operador;
  return { ...regra, ...(op === undefined ? {} : { op: peloMapa(COMPARA, op) }) };
};
/** Uma condição; escrita como lista, vale "todas". @param {any} c */
export const acertarCondicao = (c) => numerosComoTexto(acertarRegras(Array.isArray(c) ? (c.length === 1 ? c[0] : { e: c }) : c));
const SINAIS = Object.freeze(/** @type {Record<string, string>} */ ({ '+': 'somar', '-': 'subtrair', '−': 'subtrair', '*': 'multiplicar', '×': 'multiplicar', '/': 'dividir', '÷': 'dividir' }));
/** Parte da conta escrita curta: `10` por `{ valor: "10" }`, `"c_area"` por `{ campo: "c_area" }`, `"hoje"`, o sinal por extenso. @param {any} v @returns {any} */
const acertarConta = (v) => {
  if (typeof v === 'number') return { valor: comoTexto(v) };
  if (typeof v === 'string') return v === 'hoje' ? { hoje: true } : /^-?\d+(\.\d+)?$/.test(v) ? { valor: v } : { campo: v };
  if (!ehObjeto(v)) return v;
  if (v.op === undefined) return numerosComoTexto(v);
  const { entao, senao, ...resto } = v;
  const args = v.args ?? (entao !== undefined && senao !== undefined ? [entao, senao] : undefined);
  return {
    ...resto, op: Object.hasOwn(SINAIS, String(v.op)) ? SINAIS[String(v.op)] : v.op,
    ...(args === undefined ? {} : { args: Array.isArray(args) ? args.map(acertarConta) : args }),
    ...(v.condicao === undefined ? {} : { condicao: acertarCondicao(v.condicao) }),
  };
};
/** Id para o item que veio sem, na ordem em que aparece: o nome igual ganha _2. @param {any[]} itens @param {string} prefixo @param {(x: any) => unknown} nome */
const comIds = (itens, prefixo, nome) => {
  /** @type {string[]} */
  const usados = itens.map((x) => x?.id).filter((id) => typeof id === 'string');
  return itens.map((x) => {
    if (!ehObjeto(x) || x.id !== undefined || !nome(x)) return x;
    const id = novoIdDe(String(nome(x)), usados, prefixo);
    usados.push(id);
    return { ...x, id };
  });
};
/** @param {any} opcoes */
const acertarOpcoes = (opcoes) => (Array.isArray(opcoes) ? comIds(opcoes.map((o) => (typeof o === 'string' ? { rotulo: o } : o)), 'o', (o) => (typeof o.rotulo === 'string' ? o.rotulo : null)) : opcoes);
/** O tipo e o cadastro do jeito que se fala. */
const TIPOS = Object.freeze({
  texto: 'texto_curto', numero: 'decimal', moeda: 'monetario', dinheiro: 'monetario', booleano: 'sim_nao', boolean: 'sim_nao', logico: 'sim_nao', checkbox: 'marcacao', opcao: 'lista', opcoes: 'lista', selecao: 'lista', multipla_escolha: 'lista_multipla',
  datetime: 'data_hora', imagem: 'foto', fotografia: 'foto', pdf: 'documento', planilha: 'documento', excel: 'documento', xlsx: 'documento', csv: 'documento', arquivo: 'documento', contrato: 'documento', nota_fiscal: 'documento', cadastro: 'vinculo', tabela: 'subtabela', itens: 'subtabela', localizacao: 'gps', qr_code: 'codigo_lido', codigo_de_barras: 'codigo_lido', total: 'totalizador', calculado: 'formula',
});
const ALVOS = Object.freeze({ maquina: 'bem_patrimonial', veiculo: 'bem_patrimonial', implemento: 'bem_patrimonial', bem: 'bem_patrimonial', talhao: 'area', pasto: 'area', piquete: 'area', deposito: 'local_estoque', cliente: 'parceiro', fornecedor: 'parceiro', setor: 'setor', fazenda: 'empresa', usuario: 'usuario', insumo: 'produto' });
/** @param {any} v */
const alvoCitado = (v) => {
  if (typeof v !== 'string' || Object.hasOwn(CATALOGO_DO_MAIKE.alvos, v) || v.startsWith('modulo:')) return v;
  const dito = v.replace(/_/g, ' ').replace(/ões\b/g, 'ão').replace(/oes\b/g, 'ao');
  return Object.entries(CATALOGO_DO_MAIKE.alvos).find(([id, a]) => semPlural(id) === semPlural(v) || semPlural(a.nome) === semPlural(dito))?.[0] ?? peloMapa(ALVOS, semPlural(dito));
};
const ORDEM = Object.freeze({ cresce: 'asc', crescente: 'asc', decresce: 'desc', decrescente: 'desc' });
const ENTAO = Object.freeze({ bloquear: 'recusar', impedir: 'recusar', proibir: 'recusar', alertar: 'avisar', aviso: 'avisar' });
/** @param {any} campo @returns {any} */
const acertarCampo = (campo) => {
  if (!ehObjeto(campo)) return campo;
  const { nome, ...c } = campo;
  if (c.rotulo === undefined && nome !== undefined) c.rotulo = nome;
  if (c.opcoes !== undefined) c.opcoes = acertarOpcoes(c.opcoes);
  if (c.tipo !== undefined && !tipoDe(c.tipo)) c.tipo = peloMapa(TIPOS, c.tipo);
  if (c.alvo !== undefined) c.alvo = alvoCitado(c.alvo);
  for (const k of ['minimo', 'maximo', 'padrao']) if (c[k] !== undefined) c[k] = comoTexto(c[k]);
  for (const k of ['visivel_se', 'obrigatorio_se']) if (c[k] !== undefined && c[k] !== null) c[k] = acertarCondicao(c[k]);
  if (ehObjeto(c.formula)) c.formula = acertarConta(c.formula);
  if (Array.isArray(c.campos)) c.campos = comIds(c.campos.map(acertarCampo), 'c', (f) => f.rotulo ?? 'campo');
  return c;
};
/** D-PROD-875: o servidor já aceita campos nos lançamentos; a conversa só oferece quando a tela deles entrar. */
const SEM_TELA = Object.freeze(['abastecimento', 'atividade', 'entrada_animais']);
export const EXTENSIVEIS = cadastrosExtensiveis(CATALOGO_DO_MAIKE).filter((c) => !SEM_TELA.includes(c.id));
const semPlural = (/** @type {any} */ v) => semAcento(String(v ?? '')).replace(/s\b/g, '').trim();
/** "Produtos", "máquinas", "depósito": o código do cadastro, quando não deixa dúvida. @param {any} v */
const cadastroCitado = (v) => EXTENSIVEIS.find((c) => c.id === v || semPlural(c.nome) === semPlural(v) || semPlural(c.nome).split(/, | ou /).includes(semPlural(v)))?.id ?? v;

/** Parte do formulário escrita com `campos`: cada um é uma linha, e uma lista dentro da lista fica lado a lado. @param {any} s */
const acertarSecao = (s) => {
  if (!ehObjeto(s) || !Array.isArray(s.campos)) return s;
  const { campos, ...resto } = s;
  return { ...resto, grupos: s.grupos ?? campos.map((/** @type {any} */ x) => (Array.isArray(x) ? x : [x])) };
};
/** @param {any} telas */
const acertarTelas = (telas) => {
  if (!ehObjeto(telas)) return telas;
  const t = { ...telas };
  if (Array.isArray(t.formulario)) t.formulario = { secoes: t.formulario };
  if (Array.isArray(t.formulario?.secoes)) t.formulario = { ...t.formulario, secoes: comIds(t.formulario.secoes.map(acertarSecao), 's', (s) => s.rotulo ?? 'dados') };
  if (Array.isArray(t.listagem?.colunas)) t.listagem = { ...t.listagem, colunas: t.listagem.colunas.map((/** @type {any} */ c) => (typeof c === 'string' ? { campo: c } : c)) };
  if (typeof t.listagem?.ordem === 'string') t.listagem = { ...t.listagem, ordem: { campo: t.listagem.ordem.replace(/^-/, ''), direcao: t.listagem.ordem.startsWith('-') ? 'desc' : 'asc' } };
  if (ehObjeto(t.listagem?.ordem) && t.listagem.ordem.direcao !== undefined) t.listagem = { ...t.listagem, ordem: { ...t.listagem.ordem, direcao: peloMapa(ORDEM, t.listagem.ordem.direcao) } };
  return t;
};
/** `true` é "sempre"; uma condição solta é o `quando`; aprovar sem confirmar não existe. @param {any} fluxo */
const acertarFluxo = (fluxo) => {
  if (!ehObjeto(fluxo) || fluxo.aprovacao === undefined) return fluxo;
  const a = fluxo.aprovacao;
  if (a === false || a === null) return { ...fluxo, aprovacao: null };
  const solta = Array.isArray(a) || (ehObjeto(a) && ['op', 'operador', 'e', 'ou', 'nao'].some((k) => a[k] !== undefined));
  const aprovacao = a === true ? { sempre: true } : solta ? { quando: acertarCondicao(a) } : ehObjeto(a) && a.quando !== undefined ? { ...a, quando: acertarCondicao(a.quando) } : a;
  return { confirmacao: true, ...fluxo, aprovacao };
};
/** Uma etapa só que encerra, escrita sem a lista em volta. @param {any} e */
const acertarEtapas = (e) => (!ehObjeto(e) ? e : {
  ...e, ...(typeof e.fim === 'string' ? { fim: [e.fim] } : {}),
  ...(Array.isArray(e.passagens) ? { passagens: e.passagens.map((/** @type {any} */ p) => (ehObjeto(p) && p.quando !== undefined && p.quando !== null ? { ...p, quando: acertarCondicao(p.quando) } : p)) } : {}),
});
/** Informação ligada a um campo (`"c_total"`), a um campo de item (`"c_itens.c_valor"`) ou a um texto fixo (`{ valor: "Venda" }`). @param {any} v */
const acertarLigacao = (v) => {
  if (typeof v === 'string') {
    const [, itens, campo] = /^(c_[a-z0-9_]+)\.([a-z][a-z0-9_]+)$/.exec(v) ?? [];
    return itens ? { itens, campo } : /^c_[a-z0-9_]+$/.test(v) ? { campo: v } : { fixo: v };
  }
  return ehObjeto(v) && v.fixo === undefined && typeof v.valor === 'string' ? { fixo: v.valor } : v;
};
/** @param {any} liga */
const acertarLiga = (liga) => (ehObjeto(liga) ? Object.fromEntries(Object.entries(liga).map(([k, v]) => [k, acertarLigacao(v)])) : liga);

/** Cada alteração leva os dados numa caixa (`campo`, `dados`, `item`); a IA às vezes os escreve soltos ao lado do `op`. */
const CAIXA = Object.freeze({ definir_dados: 'dados', adicionar_campo: 'campo', adicionar_campo_do_item: 'campo', definir_regra: 'item', definir_integracao: 'item', definir_grupo: 'item', definir_item: 'item', definir_acao_rapida: 'item', definir_fluxo: 'fluxo', definir_etapas: 'etapas', definir_offline: 'offline', definir_telas: 'telas' });
const FORA_DA_CAIXA = new Set(['op', 'antes_de', 'secao', 'lista']);
/** @param {any} bruta */
const normalizarUma = (bruta) => {
  if (!ehObjeto(bruta)) return bruta;
  /** @type {Record<string, any>} */
  let a = bruta.op === 'definir_nome' ? { op: 'definir_dados', dados: { nome: bruta.nome } } : { ...bruta };
  const caixa = Object.hasOwn(CAIXA, String(a.op)) ? CAIXA[/** @type {keyof typeof CAIXA} */ (a.op)] : null;
  if (caixa && a[caixa] === undefined) {
    const soltos = Object.entries(a).filter(([k]) => !FORA_DA_CAIXA.has(k));
    a = { ...Object.fromEntries(Object.entries(a).filter(([k]) => FORA_DA_CAIXA.has(k))), ...(soltos.length ? { [caixa]: Object.fromEntries(soltos) } : {}) };
  }
  // Mudar um campo com o que muda solto ao lado: `campo` é qual; o resto é o que muda.
  if ((a.op === 'alterar_campo' || a.op === 'alterar_campo_do_item') && a.dados === undefined) {
    const { op, campo, lista, ...dados } = a;
    if (Object.keys(dados).length) a = { op, campo, ...(lista === undefined ? {} : { lista }), dados };
  }
  if (a.op === 'adicionar_campo' || a.op === 'adicionar_campo_do_item') a.campo = acertarCampo(a.campo);
  if (a.op === 'alterar_campo' || a.op === 'alterar_campo_do_item') a.dados = acertarCampo(a.dados);
  if (a.op === 'substituir_campo') a.por = acertarCampo(a.por);
  if ((a.op === 'definir_regra' || a.op === 'definir_integracao') && ehObjeto(a.item)) a.item = { ...a.item, ...(ehObjeto(a.item.quando) || Array.isArray(a.item.quando) ? { quando: acertarCondicao(a.item.quando) } : {}), ...(a.item.entao === undefined ? {} : { entao: peloMapa(ENTAO, a.item.entao) }) };
  if (a.op === 'definir_integracao' && ehObjeto(a.item)) a.item = { ...a.item, liga: acertarLiga(a.item.liga) };
  if (a.op === 'definir_telas') a.telas = acertarTelas(a.telas);
  if (a.op === 'definir_fluxo') a.fluxo = acertarFluxo(a.fluxo);
  if (a.op === 'definir_etapas') a.etapas = acertarEtapas(a.etapas);
  // "Sem internet: não" é só consultar.
  if (a.op === 'definir_offline' && typeof a.offline === 'boolean') a.offline = Object.fromEntries((a.offline ? ['criar', 'editar'] : ['criar', 'editar', 'excluir', 'confirmar']).map((k) => [k, a.offline]));
  if ((a.op === 'adicionar_opcao' || a.op === 'adicionar_opcao_do_item') && typeof a.opcao === 'string') a.opcao = { rotulo: a.opcao };
  if (a.op === 'definir_cadastro') { const { alvo, ...resto } = a; a = { ...resto, cadastro: cadastroCitado(a.cadastro ?? alvo) }; }
  if (a.op === 'definir_titulo') { const { titulo, ...resto } = a; const campos = a.campos ?? titulo; a = { ...resto, ...(campos === undefined ? {} : { campos: Array.isArray(campos) ? campos : [campos] }) }; }
  return a;
};
/** @param {any[]} alteracoes */
export const normalizar = (alteracoes) => alteracoes.map(normalizarUma);

// ─── o que só se acerta olhando a definição ──────────────────────────────────

/** "Formiga" por "o_formiga" numa condição, quando é exatamente o nome de uma opção daquele campo. @param {any} no @param {any[]} campos @returns {any} */
const opcoesPeloId = (no, campos) => {
  if (Array.isArray(no)) return no.map((x) => opcoesPeloId(x, campos));
  if (!ehObjeto(no)) return no;
  const opcoes = typeof no.campo === 'string' && no.op !== undefined ? campos.find((c) => c?.id === no.campo)?.opcoes : null;
  if (!Array.isArray(opcoes)) return Object.fromEntries(Object.entries(no).map(([k, v]) => [k, opcoesPeloId(v, campos)]));
  const id = (/** @type {any} */ v) => (typeof v !== 'string' || opcoes.some((o) => o?.id === v) ? v : opcoes.find((o) => semAcento(o?.rotulo) === semAcento(v))?.id ?? v);
  return { ...no, valor: Array.isArray(no.valor) ? no.valor.map(id) : id(no.valor) };
};
/** @param {any} c @param {any[]} campos os do mesmo lugar: o registro, ou o item da lista @returns {any} */
const campoPeloId = (c, campos) => {
  if (!ehObjeto(c)) return c;
  const novo = { ...c };
  for (const k of ['visivel_se', 'obrigatorio_se', 'formula']) if (ehObjeto(c[k])) novo[k] = opcoesPeloId(c[k], campos);
  if (Array.isArray(c.campos)) novo.campos = c.campos.map((/** @type {any} */ f) => campoPeloId(f, c.campos));
  if (!vazio(c.padrao) && Array.isArray(c.opcoes)) novo.padrao = opcoesPeloId({ campo: 'x', op: 'igual', valor: c.padrao }, [{ id: 'x', opcoes: c.opcoes }]).valor;
  // Campo de várias escolhas guarda uma lista, mesmo com uma só.
  if (!vazio(novo.padrao) && !Array.isArray(novo.padrao) && (tipoDe(c.tipo)?.base === 'opcoes' || (c.multiplo === true && ehObjeto(novo.padrao)))) novo.padrao = [novo.padrao];
  return novo;
};
/** Só as chaves que vieram, com as opções que o campo já tem. @param {any} atual @param {any} dados @param {any[]} campos */
const dadosPeloId = (atual, dados, campos) => {
  if (!ehObjeto(dados)) return dados;
  const novo = campoPeloId({ opcoes: atual?.opcoes, tipo: atual?.tipo, multiplo: atual?.multiplo, ...dados }, campos);
  return Object.fromEntries(Object.keys(dados).map((k) => [k, novo[k]]));
};
/** As etapas ditas pelo nome: "Pedido" por "o_pedido", e o grupo pelo dele. @param {any} d @param {any} etapas @param {any[]} campos */
const etapasPeloId = (d, etapas, campos) => {
  if (!ehObjeto(etapas)) return etapas;
  const opcoes = campos.find((c) => c?.id === (etapas.campo ?? d.fluxo?.etapas?.campo))?.opcoes ?? [];
  const id = (/** @type {any} */ v) => opcoes.find((/** @type {any} */ o) => o?.id === v || semAcento(o?.rotulo) === semAcento(String(v)))?.id ?? v;
  const grupo = (/** @type {any} */ v) => (d.grupos_acesso ?? []).find((/** @type {any} */ g) => g.id === v || semAcento(g.nome) === semAcento(String(v)))?.id ?? v;
  return {
    ...etapas,
    ...(typeof etapas.inicial === 'string' ? { inicial: id(etapas.inicial) } : {}), ...(Array.isArray(etapas.fim) ? { fim: etapas.fim.map(id) } : {}),
    ...(Array.isArray(etapas.passagens) ? { passagens: etapas.passagens.map((/** @type {any} */ p) => (ehObjeto(p) ? { ...p, de: id(p.de), para: id(p.para), ...(p.grupo === undefined ? {} : { grupo: grupo(p.grupo) }), ...(p.quando === undefined ? {} : { quando: opcoesPeloId(p.quando, campos) }) } : p)) } : {}),
  };
};
/** O que a lista usa como filtro, total ou ordem precisa estar marcado no campo: marca, em vez de recusar. @param {any} d @param {any} listagem */
const marcasDaLista = (d, listagem) => {
  /** @type {Map<string, any>} */
  const marcas = new Map();
  const marcar = (/** @type {any} */ id, /** @type {string} */ chave, /** @type {(c: any) => boolean} */ serve = () => true) => {
    const c = campoDe(d, id);
    if (c && tipoDe(c.tipo)?.indice && !campoIndexado({ ...c, ...marcas.get(id) }) && serve(c)) marcas.set(id, { ...marcas.get(id), [chave]: true });
  };
  for (const id of Array.isArray(listagem.filtros_rapidos) ? listagem.filtros_rapidos : []) marcar(id, 'filtro');
  for (const id of Array.isArray(listagem.totais) ? listagem.totais : []) marcar(id, 'ordenavel', (c) => tipoDe(c.tipo)?.base === 'numero');
  marcar(listagem.ordem?.campo, 'ordenavel');
  return [...marcas].map(([campo, dados]) => ({ op: 'alterar_campo', campo, dados }));
};
/** Junta só o que veio com o que já havia; `null` tira. @param {any} antes @param {any} novo */
const juntar = (antes, novo) => Object.fromEntries(Object.entries({ ...(antes ?? {}), ...novo }).filter(([, v]) => v !== null));

/**
 * O item de lista que veio sem id: em que lista mora, de onde nasce o id e quando ele é o mesmo que já existe.
 * @type {Readonly<Record<string, { lista: string, prefixo: string, nome: (x: any) => unknown, mesmo?: (a: any, b: any) => boolean }>>}
 */
const ITENS = Object.freeze({
  definir_regra: { lista: 'regras', prefixo: 'r', nome: (x) => x.mensagem },
  definir_grupo: { lista: 'grupos_acesso', prefixo: 'g', nome: (x) => x.nome, mesmo: (a, b) => semAcento(a.nome) === semAcento(b.nome) },
  definir_integracao: { lista: 'integracoes', prefixo: 'i', nome: (x) => x.tipo },
  definir_item: { lista: 'itens', prefixo: 'a', nome: (x) => x.rotulo ?? x.tela ?? x.modulo, mesmo: (a, b) => (a.modulo ?? null) === (b.modulo ?? null) && (a.tela ?? null) === (b.tela ?? null) },
  definir_acao_rapida: { lista: 'acoes_rapidas', prefixo: 'q', nome: (x) => x.rotulo ?? `${x.acao ?? ''} ${x.item ?? ''}`, mesmo: (a, b) => a.item === b.item && a.acao === b.acao },
});
/** Sem id é item NOVO: ganha um id livre, e nunca toma o lugar de outro que só tem o nome parecido. Repetir o mesmo não duplica. @param {any} d @param {any} a */
const comId = (d, a) => {
  const { lista, prefixo, nome, mesmo } = ITENS[a.op];
  if (!ehObjeto(a.item) || a.item.id !== undefined || !nome(a.item)) return a;
  const ha = Array.isArray(d[lista]) ? d[lista] : [];
  const igual = ha.find((/** @type {any} */ x) => iguais({ ...x, id: null }, { ...a.item, id: null }) || mesmo?.(x, a.item));
  return { ...a, item: { ...a.item, id: igual?.id ?? novoIdDe(String(nome(a.item)), ha.map((/** @type {any} */ x) => x.id), prefixo) } };
};

/**
 * As alterações prontas para gravar, já com a definição de cada passo na mão, ou o motivo da primeira que não serve, no
 * lugar em que a IA a escreveu.
 * @param {(definicao: any, alteracoes: any[], registro?: any) => any} aplicar
 * @returns {(partida: any, alteracoes: any[], registro?: any) => { alteracoes: any[], problemas?: any[] }}
 */
export const completarCom = (aplicar) => (partida, alteracoes, registro) => {
  let d = partida;
  // Quem monta na ordem que quer cita o campo antes de criá-lo: as opções são as de todos, os de agora inclusive.
  const novos = alteracoes.flatMap((a) => (a?.op === 'adicionar_campo' && ehObjeto(a.campo) ? [{ ...a.campo, id: a.campo.id ?? novoIdDe(String(a.campo.rotulo ?? 'campo'), []) }] : []));
  const grupos = alteracoes.flatMap((a) => (a?.op === 'definir_grupo' && ehObjeto(a.item) && a.item.nome ? [{ nome: a.item.nome, id: a.item.id ?? novoIdDe(String(a.item.nome), [], 'g') }] : []));
  /** @type {any[]} */
  const prontas = [];
  for (const [indice, a] of alteracoes.entries()) {
    const campos = [...(d.campos ?? []), ...novos];
    const passo = completarUma(d, comOsCodigos(a, campos, [...(d.grupos_acesso ?? []), ...grupos]), campos);
    const r = aplicar(d, passo, registro);
    if (r.ok !== true) return { alteracoes: prontas, problemas: r.problemas.map((/** @type {any} */ p) => ({ ...p, indice })) };
    d = r.definicao;
    prontas.push(...passo);
  }
  return { alteracoes: prontas };
};
/** @param {any} d @param {any} bruta @param {any[]} campos @returns {any[]} */
const completarUma = (d, bruta, campos) => {
  const a = Object.hasOwn(ITENS, String(bruta?.op)) ? comId(d, bruta) : bruta;
  switch (a?.op) {
    case 'adicionar_campo': return [{ ...a, campo: campoPeloId(a.campo, campos) }];
    // Dentro do item valem os campos do item.
    case 'adicionar_campo_do_item': return [{ ...a, campo: campoPeloId(a.campo, [...(campoDe(d, a.lista)?.campos ?? []), a.campo]) }];
    case 'alterar_campo_do_item': return [{ ...a, dados: dadosPeloId(campoDe(campoDe(d, a.lista) ?? {}, a.campo), a.dados, campoDe(d, a.lista)?.campos ?? []) }];
    case 'substituir_campo': return [{ ...a, por: campoPeloId(a.por, campos) }];
    case 'alterar_campo': return [{ ...a, dados: dadosPeloId(campoDe(d, a.campo), a.dados, campos) }];
    case 'definir_regra': case 'definir_integracao': return [ehObjeto(a.item) && a.item.quando !== undefined ? { ...a, item: { ...a.item, quando: opcoesPeloId(a.item.quando, campos) } } : a];
    case 'definir_fluxo': {
      if (!ehObjeto(a.fluxo)) return [a];
      // A lista de alterações junta o fluxo novo ao antigo, e não tem como tirar a aprovação: tira tudo e põe o que fica.
      if (a.fluxo.aprovacao === null) return [{ op: 'definir_fluxo', fluxo: null }, { ...a, fluxo: juntar(d.fluxo, a.fluxo) }];
      return [{ ...a, fluxo: opcoesPeloId(a.fluxo, campos) }];
    }
    case 'definir_etapas': return [{ ...a, etapas: etapasPeloId(d, a.etapas, campos) }];
    case 'definir_telas': {
      const { listagem } = a.telas ?? {};
      if (!ehObjeto(listagem)) return [a];
      const junta = juntar(d.telas?.listagem, listagem);
      return [...marcasDaLista(d, junta), { ...a, telas: { ...a.telas, listagem: junta } }];
    }
    default: return [a];
  }
};

// ─── o que se ensina ─────────────────────────────────────────────────────────

export const COMO_ESCREVER = Object.freeze({
  campo: 'tipo e rotulo sempre. Opcionais: obrigatorio, ajuda, unidade ("L", "kg", "ha"), minimo e maximo (texto: "0"), casas, max_caracteres, limite (de fotos ou documentos), filtro, ordenavel, pesquisa (entra na busca), somente_leitura, visivel: false, padrao.',
  id: 'não mande id em campo novo: ele nasce do rótulo, "c_" mais o rótulo sem acento, com _ no lugar do espaço (Data da aplicação vira c_data_da_aplicacao). É esse id que se cita em título, regra e conta.',
  padrao: 'data: "hoje"; hora ou data e hora: "agora"; cadastro usuario: "usuario_atual"; outro cadastro: { "id": o que a consulta devolveu, "rotulo": o nome }; número como texto; lista: o id da opção.',
  lista: 'lista, lista_multipla, situacao e categoria levam opcoes: [{ "rotulo": "Formiga", "cor": "vermelho" }]; cor, se quiser: verde, amarelo, vermelho, azul, cinza. O id da opção é "o_" mais o rótulo do mesmo jeito.',
  cadastro: 'tipo "vinculo" com alvo, um dos cadastros abaixo; multiplo: true para escolher vários. Com "dados" no cadastro, outro campo pode vir preenchido dele: copiado_de: { "vinculo": "c_maquina", "dado": "placa" }. Com "listas", um vinculo pode mostrar só as dele: restrito_por: { "vinculo": "c_maquina", "lista": "combustiveis" }.',
  itens: 'tipo "subtabela" com campos: [ … ] do mesmo jeito; o total é outro campo, tipo "totalizador", com total: { "itens": "c_produtos", "campo": "c_valor", "operacao": "soma" } (ou media, minimo, maximo; sem campo, conta os itens).',
  conta: 'tipo "formula" com formula: { "op": "multiplicar", "args": [{ "campo": "c_area" }, { "campo": "c_dose" }] }. op de dois: subtrair, dividir, percentual (a em % de b), dias_entre (de, até), somar_dias (data, dias); de dois ou mais: somar, multiplicar, minimo, maximo; se_vazio: [conta, o que usar se vazio]; arredondar: [conta] e "casas"; converter: [conta] e "para": "h". Se… senão: { "op": "se", "condicao": …, "args": [então, senão] }. Uma conta cabe dentro da outra. Tipo "formula" sempre dá um número. Data que sai de outra (vencimento, fim da carência): tipo "data_calculada" com formula: { "op": "somar_dias", "args": [{ "campo": "c_data" }, { "campo": "c_prazo" }] }; dias antes: { "op": "negativo", "args": [dias] }. Constante: { "valor": "10" }; o dia de hoje: { "hoje": true }. Campo vazio deixa a conta vazia; use se_vazio se for para valer zero.',
  condicao: 'em visivel_se, obrigatorio_se, quando e condicao: { "campo": "c_situacao", "op": "igual", "valor": "o_feito" }; junta com { "e": [ … ] }, { "ou": [ … ] } ou { "nao": … }. op: igual, diferente, maior, menor, maior_igual, menor_igual, entre (dois valores), contem, em (lista de valores), vazio, nao_vazio. valor também pode ser outro campo, { "campo": "c_estoque" }, ou um dia, { "hoje": true, "dias": -30 }.',
});
/** Só do módulo inteiro; campo de cadastro não tem. */
export const COMO_ESCREVER_DO_MODULO = Object.freeze({
  ...COMO_ESCREVER,
  regra: 'definir_regra com item: { "quando": condição, "entao": "recusar" ou "avisar", "mensagem": "…", "campo": onde mostrar }.',
  aprovacao: 'definir_fluxo com fluxo: { "confirmacao": true, "aprovacao": { "quando": condição } }, ou { "sempre": true }; aprovacao: null tira só a aprovação.',
  formulario: 'definir_telas com telas: { "formulario": { "secoes": [{ "rotulo": "Carga", "campos": ["c_data", ["c_placa", "c_motorista"]] }] } }; o que está numa lista dentro da lista fica lado a lado. Mande todas as partes; campo que sobrar vai para o fim.',
  tabela: 'definir_telas com telas: { "listagem": { "colunas": ["c_data"], "ordem": { "campo": "c_data", "direcao": "desc" }, "filtros_rapidos": ["c_praga"], "totais": ["c_quantidade"], "agrupar": "c_area", "modo": "tabela" } }. modo também: "cartoes"; "quadro", com "quadro_por" (campo de uma escolha, uma coluna por opção); "calendario", com "calendario_por" (campo de data). Mande só o que muda; null tira.',
  etapas: 'por onde o registro passa: definir_etapas com etapas: { "campo": um campo situacao, "inicial": "o_pedido", "fim": ["o_entregue"], "passagens": [{ "de": "o_pedido", "para": "o_cortado", "acao": "editar", "confirmar" ou "aprovar", "grupo": "g_chefia", "quando": condição }] }. Sem passagens, de qualquer uma para qualquer outra. Não é a confirmação nem a aprovação.',
  quem_ve: 'definir_grupo com item: { "nome": "Valores" } e, nos campos, grupo_acesso: "g_valores". Quem não tem o grupo não vê o campo. Quem entra no grupo a pessoa escolhe no MAK Studio.',
  sem_internet: 'definir_offline com offline: criar, editar, excluir, confirmar, anexos (true ou false) e dados: { "recorte": "empresa", "usuario" ou "todos", "dias": 90 }.',
});
/** O aplicativo: um menu que junta módulos e telas. */
export const COMO_ESCREVER_O_APLICATIVO = Object.freeze({
  item: 'definir_item com item: { "modulo": id do módulo } ou { "tela": uma das telas abaixo }, e "rotulo" se quiser outro nome. Sem id, ele nasce do nome: "a_" mais o rótulo; mande o id quando for citar o item.',
  atalho: 'definir_acao_rapida com item: { "item": id do item, "acao": "novo" ou "abrir", "rotulo": "Lançar carga" }; até 6.',
  dados: 'definir_dados com dados: nome, descricao, icone, tela_inicial (id do item que abre primeiro), plataformas (web, android, ios) e funcionamento: online, offline (primeiro no aparelho) ou hibrido.',
});
