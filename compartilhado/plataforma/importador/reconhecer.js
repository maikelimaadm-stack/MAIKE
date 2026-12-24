/**
 * Importador — achar o cabeçalho, dizer o que há em cada coluna e sugerir a que campo ela corresponde.
 *
 * Tudo aqui é SUGESTÃO, com a confiança e o motivo. Nada entra na importação sem a pessoa confirmar a correspondência.
 */
import { chaveDoTexto, cortar, semValor, textoDaCelula } from './celulas.js';
import { ehEmail, formatoDaColuna, pistaDaData, pistaDoNumero, simOuNao } from './valores.js';

/** @typedef {import('./celulas.js').Celula} Celula @typedef {import('./xlsx.js').LinhaLida} LinhaLida */
/** @typedef {import('./valores.js').CampoDoDestino & { obrigatorio?: boolean, sinonimos?: readonly string[], conteudo?: string, por_extenso?: boolean }} Campo `conteudo`: o tipo de coluna que sozinho já lembra este campo; `por_extenso`: a escolha é pelo nome, e uma coluna de números é outra coisa */
/** @typedef {{ id: string, nome: string, campos: readonly Campo[], fora?: ReadonlyArray<{ sinonimos: readonly string[], motivo: string }>, nome_da_linha?: readonly string[] }} DestinoVisto */

const LINHAS_DO_CABECALHO = 20;
const EXEMPLOS = 3;
const NOTA_MINIMA = 50;
/** Título de tabela é curto; o resto de um texto grande não ajuda a reconhecer. */
const TITULO_MAXIMO = 200;
/** Telefone escrito como telefone. CEP tem a mesma cara e fica de fora. @param {string} t */
const ehTelefone = (t) => t.length <= 20 && /[ ()+-]/.test(t) && /^[+(]?[\d ()-]+$/.test(t) && !/^\d{5}-\d{3}$/.test(t) && /^\d{8,13}$/.test(t.replace(/\D/g, ''));

/** O título sem a unidade entre parênteses: "Valor (R$)" é "valor". @param {unknown} v */
const chaveDoTitulo = (v) => { const t = cortar(String(v ?? ''), TITULO_MAXIMO); return chaveDoTexto(t.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ')) || chaveDoTexto(t); };

/** Os nomes de um campo: rótulo primeiro (com e sem a unidade entre parênteses), depois os sinônimos, na ordem de preferência. @param {Campo} campo */
const nomesDoCampo = (campo) => [...new Set([chaveDoTexto(campo.nome), chaveDoTitulo(campo.nome), ...(campo.sinonimos ?? []).map(chaveDoTexto)])];

/**
 * A linha dos títulos: entre as primeiras, a que mais parece uma lista de nomes (texto curto, sem repetir, conhecidos do
 * destino) com dados logo abaixo.
 * @param {readonly LinhaLida[]} linhas @param {DestinoVisto|null} [destino]
 * @returns {{ linha: number, confianca: 'alta'|'baixa' }|null}
 */
export const acharCabecalho = (linhas, destino = null) => {
  const conhecidos = new Set((destino ? [...destino.campos.flatMap(nomesDoCampo), ...(destino.fora ?? []).flatMap((f) => f.sinonimos.map(chaveDoTexto))] : []));
  const largura = Math.max(0, ...linhas.slice(0, LINHAS_DO_CABECALHO * 2).map((l) => l.celulas.filter((c) => c !== null).length));
  let melhor = null;
  linhas.slice(0, LINHAS_DO_CABECALHO).forEach((l, i) => {
    const cheias = l.celulas.filter((c) => c !== null);
    const titulos = cheias.filter((c) => typeof c === 'string' && c.length <= 60 && /\p{L}/u.test(c)).map(chaveDoTitulo);
    if (!titulos.length || !linhas[i + 1]) return;
    const achados = titulos.filter((t) => conhecidos.has(t)).length;
    const nota = achados * 3 + (new Set(titulos).size / cheias.length) * 2 + (cheias.length / (largura || 1)) * 3 - i * 0.05;
    if (!melhor || nota > melhor.nota) melhor = { nota, linha: l.numero, achados, cheia: cheias.length === titulos.length };
  });
  const m = /** @type {any} */ (melhor);
  return m ? { linha: m.linha, confianca: m.achados >= 2 || (m.achados === 1 && largura === 1) ? 'alta' : 'baixa' } : null;
};

/**
 * O que há numa coluna: o tipo que vale para quase todas as células, exemplos e, para data e número, a escrita usada.
 * @param {ReadonlyArray<Celula|undefined>} celulas @param {readonly import('./valores.js').Documento[]} [documentos]
 */
export const descreverColuna = (celulas, documentos = []) => {
  /** @type {Record<string, number>} */
  const tipos = {};
  const soma = (/** @type {string} */ t) => { tipos[t] = (tipos[t] ?? 0) + 1; };
  /** @type {string[]} */
  const exemplos = [];
  const distintos = new Set();
  let cheias = 0;
  let logicas = 0;
  let inteiros = 0;
  for (const c of celulas) {
    if (c === null || c === undefined || semValor(c)) continue;
    cheias += 1;
    const t = textoDaCelula(c);
    if (distintos.size < 200) distintos.add(t);
    if (exemplos.length < EXEMPLOS && !exemplos.includes(t)) exemplos.push(t);
    if (simOuNao(t) !== null) logicas += 1;
    const digitos = t.replace(/\D/g, '');
    const doc = /^[\d.\-/ ]+$/.test(t) ? documentos.find((d) => d.digitos === digitos.length && d.valido(digitos)) : null;
    if (!doc && /^[1-9]\d{9,12}$/.test(t) && !(typeof c === 'object' && 'n' in c && c.s)) inteiros += 1;
    if (doc) soma(doc.id);
    else if (typeof c === 'object') soma('n' in c ? (c.s ? 'dinheiro' : 'numero') : 'd' in c ? 'data' : 'b' in c ? 'sim_nao' : 'erro');
    else if (c.includes('@') && ehEmail(c)) soma('email');
    else if (pistaDaData(c)) soma('data');
    else if (pistaDoNumero(c)) soma(/^0\d/.test(c) ? 'codigo' : /[^\d.,\s()%-]/.test(c) ? 'dinheiro' : 'numero');
    else if (/^(sim|n[aã]o)$/i.test(c)) soma('sim_nao');
    else if (ehTelefone(c)) soma('telefone');
    else if (/\d/.test(c) && /^\S{2,24}$/.test(c)) soma('codigo');
    else soma('texto');
  }
  // Numa coluna de telefones, o que veio só com os algarismos também é telefone.
  if (tipos.telefone && inteiros) { tipos.telefone += inteiros; tipos.numero -= inteiros; }
  const [maior] = Object.entries(tipos).sort((a, b) => b[1] - a[1]);
  const numerico = (tipos.numero ?? 0) + (tipos.dinheiro ?? 0);
  const tipo = !cheias ? 'vazia' : numerico / cheias >= 0.8 ? (tipos.dinheiro ? 'dinheiro' : 'numero') : maior[1] / cheias >= 0.8 ? maior[0] : 'texto';
  return {
    tipo, cheias, exemplos, distintos: distintos.size,
    // Só "1" repetido pode ser número de lote; "1" e "0" são sim e não.
    sim_ou_nao: cheias > 0 && logicas / cheias >= 0.8 && !(tipo === 'numero' && distintos.size === 1),
    data: tipos.data ? formatoDaColuna(celulas, pistaDaData) : null,
    numero: numerico ? formatoDaColuna(celulas, pistaDoNumero) : null,
  };
};
/** @typedef {ReturnType<typeof descreverColuna> & { coluna: number, titulo: string }} ColunaVista */

/**
 * As colunas da aba, a partir da linha dos títulos.
 * @param {readonly LinhaLida[]} linhas @param {number} cabecalho @param {readonly import('./valores.js').Documento[]} [documentos] @returns {ColunaVista[]}
 */
export const lerColunas = (linhas, cabecalho, documentos = []) => {
  const titulos = linhas.find((l) => l.numero === cabecalho)?.celulas ?? [];
  const dados = linhas.filter((l) => l.numero > cabecalho);
  const total = dados.reduce((m, l) => Math.max(m, l.celulas.length), titulos.length);
  return Array.from({ length: total }, (_, coluna) => ({ coluna, titulo: textoDaCelula(titulos[coluna]), ...descreverColuna(dados.map((l) => l.celulas[coluna]), documentos) }))
    .filter((c) => c.titulo || c.cheias);
};

/** Conteúdo que é claramente de outro campo, mesmo com o título certo: "Contato" com telefones não é o responsável. */
const DE_OUTRO_CAMPO = ['telefone', 'email', 'cpf', 'cnpj'];
const deTexto = (/** @type {Campo} */ campo) => campo.tipo === 'texto' || campo.por_extenso === true;
/** Quanto o conteúdo tira da nota do título. @param {Campo} campo @param {ColunaVista} c @returns {number} */
const desconto = (campo, c) => {
  if (c.tipo === 'vazia' || c.tipo === 'erro') return 0;
  // Sim ou não: sem um dos dois na coluna, "Lote" é o número do lote, e não "controla lote".
  if (campo.tipo === 'booleano') return c.sim_ou_nao ? 0 : 100;
  if (deTexto(campo) && DE_OUTRO_CAMPO.includes(c.tipo)) return 60;
  // Nome feito de um código ("SAL-01") existe, mas a coluna de texto ao lado, se houver, é mais nome do que ela.
  if (deTexto(campo) && campo.obrigatorio && c.tipo === 'codigo') return 15;
  return combina(campo, c) ? 0 : 40;
};
/** O tipo da coluna cabe no campo? @param {Campo} campo @param {ColunaVista} c */
const combina = (campo, c) => {
  if (campo.tipo === 'data' || campo.tipo === 'data_hora') return c.tipo === 'data';
  if (campo.tipo === 'hora') return c.tipo === 'codigo' || c.tipo === 'texto';
  if (['inteiro', 'decimal', 'dinheiro'].includes(campo.tipo)) return c.tipo === 'numero' || c.tipo === 'dinheiro';
  if (campo.tipo === 'documento') return !['data', 'email', 'dinheiro', 'texto', 'telefone'].includes(c.tipo);
  if (campo.tipo === 'email') return c.tipo === 'email' || c.tipo === 'texto';
  if (deTexto(campo)) return !['data', 'numero', 'dinheiro'].includes(c.tipo);
  return true;
};

/** @param {Campo} campo @param {ColunaVista} c @returns {{ nota: number, motivo: string }} */
const pontuar = (campo, c) => {
  const titulo = chaveDoTitulo(c.titulo);
  const nomes = nomesDoCampo(campo);
  let nota = 0;
  let motivo = '';
  // Com a unidade escrita igual, "Valor (R$)" é um campo e "Valor (US$)" é outro.
  const inteiro = titulo ? nomes.indexOf(chaveDoTexto(cortar(c.titulo, TITULO_MAXIMO))) : -1;
  const exato = inteiro >= 0 || !titulo ? inteiro : nomes.indexOf(titulo);
  if (exato >= 0) { nota = Math.max(75, 100 - exato); motivo = exato ? 'o título é um nome conhecido deste campo' : 'o título é o nome do campo'; } else if (titulo) {
    const palavras = titulo.split(' ');
    // Só nome de duas palavras ou mais vale por conter: "nome" sozinho está em título demais.
    if (nomes.some((n) => n.includes(' ') && n.split(' ').every((p) => palavras.includes(p)))) { nota = 65; motivo = 'o título contém o nome do campo'; } else if (nomes.some((n) => n.split(' ').length > 1 && palavras.length > 1 && palavras.every((p) => n.split(' ').includes(p)))) { nota = 55; motivo = 'o título lembra o nome do campo'; }
  }
  const peloConteudo = (campo.tipo === 'documento' && campo.documentos?.length === 1 && campo.documentos[0] === c.tipo) || (campo.tipo === 'email' && c.tipo === 'email') || (campo.conteudo !== undefined && campo.conteudo === c.tipo);
  if (peloConteudo && nota < 60) { nota = 60; motivo = 'o conteúdo da coluna é deste tipo'; }
  const tira = nota ? desconto(campo, c) : 0;
  if (tira) { nota -= tira; motivo += ', mas o conteúdo não parece ser'; }
  return { nota, motivo };
};
/** @param {number} nota */
const confianca = (nota) => (nota >= 85 ? 'alta' : nota >= 60 ? 'media' : 'baixa');

/**
 * Uma coluna por campo, começando pelos obrigatórios. A coluna que servia a outro campo já tomado leva as alternativas; a
 * que o destino conhece e não guarda leva o motivo.
 * @param {readonly ColunaVista[]} colunas @param {DestinoVisto} destino
 */
export const sugerirCorrespondencia = (colunas, destino) => {
  /** @type {Array<{ campo: Campo, c: ColunaVista, nota: number, motivo: string }>} */
  const pares = [];
  for (const campo of destino.campos) for (const c of colunas) { const p = pontuar(campo, c); if (p.nota >= NOTA_MINIMA) pares.push({ campo, c, ...p }); }
  pares.sort((a, b) => Number(Boolean(b.campo.obrigatorio)) - Number(Boolean(a.campo.obrigatorio)) || b.nota - a.nota || a.c.coluna - b.c.coluna);
  /** @type {Map<number, typeof pares[number]>} */
  const escolhidas = new Map();
  const tomados = new Set();
  for (const p of pares) {
    if (tomados.has(p.campo.id) || escolhidas.has(p.c.coluna)) continue;
    tomados.add(p.campo.id);
    escolhidas.set(p.c.coluna, p);
  }
  return colunas.map((c) => {
    const e = escolhidas.get(c.coluna);
    const fora = e ? null : destino.fora?.find((f) => f.sinonimos.some((s) => [chaveDoTexto(s), chaveDoTitulo(s)].includes(chaveDoTitulo(c.titulo))));
    return {
      coluna: c.coluna, campo: e?.campo.id ?? null, confianca: e ? confianca(e.nota) : null, motivo: e?.motivo ?? fora?.motivo ?? null,
      alternativas: pares.filter((p) => p.c.coluna === c.coluna && p !== e).map((p) => p.campo.id),
    };
  });
};

// ── Modelos salvos ──

/** A data igual para todas é a do dia daquela planilha: num modelo, ela entraria calada no mês que vem. @param {Record<string, string>|undefined} padroes @param {readonly Campo[]} campos */
const semAsDatas = (padroes, campos) => { const tipos = new Map(campos.map((c) => [c.id, c.tipo])); return Object.fromEntries(Object.entries(padroes ?? {}).filter(([k]) => tipos.has(k) && !['data', 'data_hora'].includes(String(tipos.get(k))))); };
/** O modelo guarda o título de cada coluna, não a posição: a planilha pode mudar de ordem. @param {any} mapa @param {readonly ColunaVista[]} colunas @param {readonly Campo[]} campos os do cadastro */
export const paraModelo = (mapa, colunas, campos) => ({
  colunas: mapa.colunas.map((/** @type {any} */ m) => {
    const titulo = chaveDoTitulo(colunas.find((c) => c.coluna === m.coluna)?.titulo);
    const iguais = colunas.filter((c) => chaveDoTitulo(c.titulo) === titulo);
    // Duas colunas "Valor": o modelo guarda qual delas é.
    return { titulo, campo: m.campo, ...(titulo && iguais.length > 1 ? { vez: iguais.findIndex((c) => c.coluna === m.coluna) + 1, de: iguais.length } : {}), ...(m.formato ? { formato: m.formato } : {}) };
  }),
  padroes: semAsDatas(mapa.padroes, campos),
});

/**
 * O modelo que serve para estas colunas: todos os títulos dele estão no arquivo, e os repetidos são tantos quantos eram. Vence o que cobre mais.
 * @param {ReadonlyArray<{ id: string, nome: string, documento: any }>} modelos @param {readonly ColunaVista[]} colunas @param {DestinoVisto} destino
 */
export const acharModelo = (modelos, colunas, destino) => {
  const titulos = colunas.map((c) => chaveDoTitulo(c.titulo));
  const campos = new Set(destino.campos.map((c) => c.id));
  const [melhor] = modelos
    .filter((m) => m.documento.colunas.length && m.documento.colunas.every((/** @type {any} */ x) => x.titulo && campos.has(x.campo) && titulos.filter((t) => t === x.titulo).length === (x.de ?? 1)))
    .sort((a, b) => b.documento.colunas.length - a.documento.colunas.length);
  if (!melhor) return null;
  return {
    id: melhor.id, nome: melhor.nome, padroes: semAsDatas(melhor.documento.padroes, destino.campos),
    colunas: melhor.documento.colunas.map((/** @type {any} */ x) => ({ coluna: colunas.filter((_c, i) => titulos[i] === x.titulo)[(x.vez ?? 1) - 1].coluna, campo: x.campo, ...(x.formato ? { formato: x.formato } : {}) })),
  };
};
