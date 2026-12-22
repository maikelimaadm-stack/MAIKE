/**
 * Interações — o que a conversa sabe fazer, descoberto do catálogo (D-PROD-753).
 *
 * Nenhum módulo é citado aqui, nem no motor, nem nos canais. Um módulo entra na conversa declarando `conversa` junto do
 * próprio contrato, uma vez:
 *
 *   conversa: {
 *     nomes: { 'pt-BR': 'Irrigação', en: 'Irrigation' }, sinonimos: { 'pt-BR': ['pivô', 'irrigar'] },
 *     operacoes: { 'irrigacao.registrar': { nomes, sinonimos, campos: { horas: { nomes, grandeza, unidade } }, documentos: [...], offline } },
 *   }
 *
 * Tipo, obrigatório, opções e limites do campo NÃO se declaram: vêm do schema da rota real. A declaração só acrescenta o
 * que o schema não diz (nome, sinônimo, unidade, qual cadastro o id aponta).
 *
 * Tudo nasce bloqueado: uma operação que grava sem essa declaração existe no catálogo e não se executa pela conversa.
 * Conhecer também não é poder: a permissão da pessoa é conferida à parte, e o que ela não pode nem aparece.
 */
import { chaveDoTexto } from '../plataforma/importador/celulas.js';
import { GRANDEZAS, lerGrandeza } from '../plataforma/grandezas.js';

export const IDIOMA_DE_RESERVA = 'pt-BR';
/** Os jeitos de ler um documento que o motor conhece; o módulo diz quais documentos aceita e para que campos. */
export const FORMAS_DE_ARQUIVO = Object.freeze(['imagem', 'pdf', 'planilha', 'audio']);
const TIPOS_QUE_GRAVAM = new Set(['confirmacao', 'edicao', 'exclusao', 'cancelamento']);
const DECLARA_CAMPO = new Set(['nomes', 'sinonimos', 'tipo', 'grandeza', 'unidade', 'cadastro']);
const DECLARA_OPERACAO = new Set(['nomes', 'sinonimos', 'campos', 'documentos', 'offline']);
/**
 * De um documento: `conta` = traz totais impressos, que se conferem com a soma; `reserva_de` = outra operação que é o lugar
 * certo deste documento: aqui ele só é oferecido a quem não pode fazer a outra, para a mesma nota não ter dois caminhos.
 */
const DECLARA_DOCUMENTO = new Set(['tipo', 'nomes', 'formas', 'campos', 'conta', 'reserva_de']);
/** O schema da rota escreve decimal e data como texto; só nesses casos a declaração diz o tipo. */
const TIPOS_DITOS = new Set(['decimal', 'data', 'instante', 'registro']);
/** Quem põe estes é o servidor, nunca a pessoa, a IA ou um documento. */
export const CAMPOS_DO_SERVIDOR = Object.freeze(['empresa_id', 'cliente_id', 'operation_id']);

const lista = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : []);
const objeto = (/** @type {unknown} */ v) => (v && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, any>} */ (v) : {});
const proprio = (/** @type {any} */ o, /** @type {string} */ k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);

/** O nome no idioma pedido; sem ele, na mesma língua de outro país; sem ela, o de reserva. @param {any} nomes @param {string} idioma @returns {string|null} */
export const noIdioma = (nomes, idioma) => {
  const n = objeto(nomes);
  const lingua = idioma.split('-')[0];
  const chave = [idioma, lingua, ...Object.keys(n).filter((k) => k.split('-')[0] === lingua), IDIOMA_DE_RESERVA].find((k) => typeof proprio(n, k) === 'string' && n[k].trim());
  return chave ? n[chave] : null;
};
const sinonimosEm = (/** @type {any} */ s, /** @type {string} */ idioma) => {
  const o = objeto(s);
  const lingua = idioma.split('-')[0];
  return [...new Set(Object.keys(o).filter((k) => k.split('-')[0] === lingua || k === IDIOMA_DE_RESERVA).flatMap((k) => lista(o[k])))].filter((x) => typeof x === 'string' && x.trim());
};

/** @typedef {{ id: string, nome: string, sinonimos: string[], tipo: string, obrigatorio: boolean, opcoes?: string[], minimo?: number, maximo?: number, tamanho?: number, grandeza?: any, unidade?: string, cadastro?: string, campos?: CampoDaConversa[] }} CampoDaConversa */

/** O schema sem a parte "ou nulo"; alternativas de objeto (valor OU percentual) viram um grupo só, com os campos de todas. @param {any} s */
const semNulo = (s) => {
  const opcoes = lista(s?.anyOf).filter((x) => x?.type !== 'null');
  if (opcoes.length > 1 && opcoes.every((o) => o?.type === 'object')) {
    /** @type {Record<string, any>} */
    const properties = {};
    for (const [k, v] of opcoes.flatMap((o) => Object.entries(objeto(o.properties)))) {
      const valores = v?.const !== undefined ? [v.const] : lista(v?.enum);
      properties[k] = Object.hasOwn(properties, k) && valores.length ? { ...properties[k], enum: [...new Set([...properties[k].enum, ...valores])] } : valores.length ? { type: 'string', enum: valores } : v;
    }
    return { type: 'object', properties, required: lista(opcoes[0].required).filter((r) => opcoes.every((o) => lista(o.required).includes(r))) };
  }
  const base = opcoes.length ? { ...s, ...opcoes[0] } : s;
  return Array.isArray(base?.type) ? { ...base, type: base.type.find((/** @type {string} */ t) => t !== 'null') } : base;
};
/** As rotas escrevem data e decimal como texto com `pattern`; o tipo sai dele, para ninguém declarar de novo. @param {string} id @param {any} s */
const tipoDoSchema = (id, s) => {
  if (lista(s?.enum).length) return 'opcao';
  if (s?.type === 'integer') return 'inteiro';
  if (s?.type === 'number') return 'decimal';
  if (s?.type === 'boolean') return 'booleano';
  if (/_ids?$/.test(id)) return 'registro';
  if (s?.format === 'date' || /\\d\{4\}-\\d\{2\}-\\d\{2\}/.test(s?.pattern ?? '')) return 'data';
  if (s?.format === 'date-time') return 'instante';
  return /^\^-?(\(\?:)?\\d[^A-Za-z]*\\\.\\d/.test((s?.pattern ?? '').replace(/\(\?:/g, '(')) ? 'decimal' : 'texto';
};

/**
 * Os campos de uma operação: o schema da rota (fonte) mais o que a declaração acrescenta.
 * @param {any} schema o JSON Schema do corpo @param {any} ditos a parte `campos` da declaração @param {string} idioma
 * @param {readonly string[]} [fora] campos que o servidor preenche @returns {CampoDaConversa[]}
 */
export const camposDaOperacao = (schema, ditos, idioma, fora = CAMPOS_DO_SERVIDOR) => {
  const obrigatorios = new Set(lista(schema?.required));
  return Object.entries(objeto(schema?.properties)).filter(([id]) => !fora.includes(id)).map(([id, bruto]) => {
    const s = semNulo(bruto);
    const d = objeto(proprio(ditos, id));
    const deLista = s?.type === 'array' && s?.items?.properties;
    const deGrupo = s?.type === 'object' && s?.properties;
    const tipo = deLista ? 'tabela' : deGrupo ? 'grupo' : d.tipo ?? tipoDoSchema(id, s);
    /** @type {CampoDaConversa} */
    const campo = { id, nome: noIdioma(d.nomes, idioma) ?? id, sinonimos: sinonimosEm(d.sinonimos, idioma), tipo, obrigatorio: obrigatorios.has(id) };
    if (lista(s?.enum).length) campo.opcoes = s.enum.filter((/** @type {unknown} */ x) => x !== null);
    if (typeof s?.minimum === 'number') campo.minimo = s.minimum;
    if (typeof s?.maximum === 'number') campo.maximo = s.maximum;
    if (typeof s?.maxLength === 'number') campo.tamanho = s.maxLength;
    for (const k of /** @type {const} */ (['grandeza', 'unidade', 'cadastro'])) if (d[k] !== undefined) campo[k] = d[k];
    if (deLista || deGrupo) campo.campos = camposDaOperacao(deLista ? s.items : s, objeto(d.campos), idioma, []);
    return campo;
  });
};

/**
 * Só os campos que um documento traz, pelos caminhos declarados: `itens` (inteiro) ou `itens.quantidade`,
 * `financeiro.documento.parcelas` (o pedaço). O que ficou de fora não é pedido à IA nem conta como faltando.
 * @param {readonly CampoDaConversa[]} campos @param {readonly string[]} caminhos @returns {CampoDaConversa[]}
 */
export const camposDoDocumento = (campos, caminhos) => campos.flatMap((c) => {
  if (caminhos.includes(c.id)) return [c];
  const dentro = caminhos.filter((x) => x.startsWith(`${c.id}.`)).map((x) => x.slice(c.id.length + 1));
  const filhos = dentro.length ? camposDoDocumento(c.campos ?? [], dentro) : [];
  return filhos.length ? [{ ...c, campos: filhos }] : [];
});
/** O schema no fim de um caminho; `undefined` se a rota não o tem. @param {any} schema @param {string} caminho */
const noCaminho = (schema, caminho) => caminho.split('.').reduce((s, k) => { const x = s === undefined ? undefined : semNulo(s); return proprio(objeto((x?.type === 'array' ? semNulo(x.items) : x)?.properties), k); }, schema);

/** @param {any} ditos @param {any} schema @param {string} onde @param {(m: string) => void} erro */
const conferirCampos = (ditos, schema, onde, erro) => {
  for (const [id, d] of Object.entries(objeto(ditos))) {
    const s = proprio(objeto(schema?.properties), id);
    if (!s) { erro(`${onde}: a rota não tem o campo ${id}`); continue; }
    if (CAMPOS_DO_SERVIDOR.includes(id)) erro(`${onde}.${id}: quem preenche é o servidor`);
    for (const k of Object.keys(objeto(d))) if (!DECLARA_CAMPO.has(k) && !(k === 'campos' && s?.items?.properties)) erro(`${onde}.${id}: "${k}" não se declara aqui (vem do schema da rota)`);
    if (!noIdioma(d?.nomes, IDIOMA_DE_RESERVA)) erro(`${onde}.${id}: sem nome em ${IDIOMA_DE_RESERVA}`);
    if (d?.tipo !== undefined && !TIPOS_DITOS.has(d.tipo)) erro(`${onde}.${id}: tipo ${d.tipo} não se declara`);
    if (d?.tipo === 'registro' && !d?.cadastro) erro(`${onde}.${id}: campo que aponta um registro precisa dizer o cadastro`);
    if (d?.grandeza !== undefined || d?.unidade !== undefined) {
      try { lerGrandeza(d.grandeza, d.unidade); } catch { erro(`${onde}.${id}: unidade desconhecida (grandezas: ${Object.keys(GRANDEZAS).join(', ')})`); }
    }
    if (d?.campos) conferirCampos(d.campos, s?.items, `${onde}.${id}`, erro);
  }
};

/**
 * Problemas da parte `conversa` de um módulo (lista vazia = válida). Sem declaração não é problema: é bloqueio.
 * @param {any} modulo @param {(operacao: any) => any} schemaDe o schema do corpo da rota real @returns {string[]}
 */
export const problemasDaConversa = (modulo, schemaDe) => {
  const c = modulo?.conversa;
  if (c === undefined) return [];
  /** @type {string[]} */
  const p = [];
  const erro = (/** @type {string} */ m) => p.push(`${modulo?.id}: ${m}`);
  if (!noIdioma(c?.nomes, IDIOMA_DE_RESERVA)) erro(`conversa sem nome em ${IDIOMA_DE_RESERVA}`);
  const operacoes = new Map(lista(modulo?.operacoes).map((o) => [o.id, o]));
  for (const [id, d] of Object.entries(objeto(c?.operacoes))) {
    const op = operacoes.get(id);
    if (!op) { erro(`conversa cita operação que o módulo não tem: ${id}`); continue; }
    for (const k of Object.keys(objeto(d))) if (!DECLARA_OPERACAO.has(k)) erro(k === 'confirmacao' ? `${id}: a confirmação não se desliga nem se declara` : `${id}: "${k}" desconhecido`);
    if (!noIdioma(d?.nomes, IDIOMA_DE_RESERVA)) erro(`${id}: sem nome em ${IDIOMA_DE_RESERVA}`);
    const schema = schemaDe(op);
    if (TIPOS_QUE_GRAVAM.has(op.tipo) && !schema) erro(`${id}: a rota não tem schema de corpo`);
    conferirCampos(d?.campos, schema, id, erro);
    for (const doc of lista(d?.documentos)) {
      if (typeof doc?.tipo !== 'string' || !/^[a-z][a-z0-9_]*$/.test(doc.tipo)) erro(`${id}: documento sem tipo`);
      for (const k of Object.keys(objeto(doc))) if (!DECLARA_DOCUMENTO.has(k)) erro(`${id}: documento ${doc?.tipo}: "${k}" desconhecido`);
      if (doc?.reserva_de !== undefined && doc.reserva_de === id) erro(`${id}: documento ${doc?.tipo} é reserva de si mesmo`);
      if (!lista(doc?.formas).length || !lista(doc?.formas).every((f) => FORMAS_DE_ARQUIVO.includes(f))) erro(`${id}: documento ${doc?.tipo} com forma desconhecida (${FORMAS_DE_ARQUIVO.join(', ')})`);
      for (const campo of lista(doc?.campos)) if (typeof campo !== 'string' || !noCaminho(schema, campo) || CAMPOS_DO_SERVIDOR.includes(campo.split('.').at(-1) ?? '')) erro(`${id}: documento ${doc?.tipo} lê campo que a rota não tem: ${campo}`);
    }
  }
  return p;
};

/** @typedef {{ operacao: string, modulo: string, nome_do_modulo: string, nome: string, descricao: string, tipo: string, grava: boolean, pronta: boolean, motivo: string|null, sinonimos: string[], campos: CampoDaConversa[], documentos: any[], offline: boolean, versao: number }} Capacidade */

/**
 * As capacidades de UMA pessoa, a partir dos módulos publicados. O que ela não pode fazer não aparece.
 * @param {{ modulos: readonly any[], schemaDe: (op: any) => any, permitida: (op: any) => boolean, idioma?: string }} p
 * @returns {Capacidade[]}
 */
export const descobrir = ({ modulos, schemaDe, permitida, idioma = IDIOMA_DE_RESERVA }) => modulos.flatMap((m) => {
  const quebrada = problemasDaConversa(m, schemaDe).length > 0;
  return lista(m.operacoes).filter((op) => permitida(op) === true).map((op) => {
    const d = quebrada ? undefined : proprio(objeto(m.conversa?.operacoes), op.id);
    const grava = TIPOS_QUE_GRAVAM.has(op.tipo);
    // Só `leitura` e `previa` conhecidas passam sem declaração; tipo novo fica bloqueado.
    const pronta = Boolean(d) || (!grava && (op.tipo === 'leitura' || op.tipo === 'previa'));
    return {
      operacao: op.id, modulo: m.id, nome_do_modulo: noIdioma(m.conversa?.nomes, idioma) ?? m.nome, nome: noIdioma(d?.nomes, idioma) ?? op.descricao, descricao: op.descricao,
      tipo: op.tipo, grava, pronta, motivo: pronta ? null : quebrada ? 'contrato_com_problema' : 'sem_contrato',
      sinonimos: [...sinonimosEm(m.conversa?.sinonimos, idioma), ...sinonimosEm(d?.sinonimos, idioma)],
      campos: d ? camposDaOperacao(schemaDe(op), d.campos, idioma, [...CAMPOS_DO_SERVIDOR, ...(op.recibo?.campo ? [op.recibo.campo] : []), ...Object.keys(objeto(op.corpo_fixo))]) : [],
      documentos: lista(d?.documentos), offline: d?.offline === true, versao: m.versao,
    };
  });
});

/** Operações que gravam e ainda não têm contrato de conversa: a trava do projeto usa esta lista. @param {readonly any[]} modulos */
export const semContrato = (modulos) => modulos.flatMap((m) => lista(m.operacoes).filter((op) => TIPOS_QUE_GRAVAM.has(op.tipo) && !proprio(objeto(m.conversa?.operacoes), op.id)).map((op) => op.id));

/** As mais prováveis para um texto, por nome e sinônimo. Ajuda a IA a olhar primeiro o módulo certo; não decide nada. @param {string} texto @param {readonly Capacidade[]} capacidades */
export const maisProvaveis = (texto, capacidades, quantas = 5) => {
  const dito = ` ${chaveDoTexto(texto)} `;
  return capacidades.map((c) => {
    const termos = new Set([c.nome, c.nome_do_modulo, ...c.sinonimos, ...c.campos.flatMap((f) => [f.nome, ...f.sinonimos])].map(chaveDoTexto).filter((t) => t.length > 2));
    return { c, nota: [...termos].filter((t) => dito.includes(` ${t} `)).reduce((n, t) => n + 1 + t.split(' ').length, 0) };
  }).filter((x) => x.nota > 0).sort((a, b) => b.nota - a.nota || Number(b.c.grava) - Number(a.c.grava)).slice(0, quantas).map((x) => x.c);
};

/** O texto que a IA recebe sobre o sistema, montado do catálogo: módulo novo entra sem editar instrução nenhuma. @param {readonly Capacidade[]} capacidades */
export const resumoParaIA = (capacidades) => {
  /** @type {Map<string, string[]>} */
  const porModulo = new Map();
  for (const c of capacidades.filter((x) => x.pronta)) {
    const linhas = porModulo.get(c.nome_do_modulo) ?? [];
    linhas.push(`- ${c.operacao}: ${c.nome}${c.grava ? ' (pede confirmação)' : ''}`);
    porModulo.set(c.nome_do_modulo, linhas);
  }
  return [...porModulo].map(([nome, linhas]) => `${nome}\n${linhas.join('\n')}`).join('\n\n');
};
