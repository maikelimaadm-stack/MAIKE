/**
 * Importador — a planilha XLSX já aberta: recebe `(nome) => texto` de cada parte do arquivo e devolve as abas.
 *
 * Só dados: fórmula nunca é lida nem calculada (vale o último resultado que a planilha guardou), macro, imagem, ligação
 * com outro arquivo e estilo ficam de fora. Do formato da célula só se aproveita o que muda o dado (`mascaras.js`). O número
 * chega com 15 algarismos, que é o que a planilha mostra, e segue exato a partir daí.
 */
import { ErroPlataforma } from '../erros.js';
import { LIMITES, celulaDeTexto, cortar, semSujeira } from './celulas.js';
import { comMascara, lerMascara } from './mascaras.js';
import { atributo, percorrerXml } from './xml.js';

/** @typedef {{ numero: number, celulas: import('./celulas.js').Celula[] }} LinhaLida */
/** `ocultas`: o número das linhas preenchidas que a planilha esconde (filtro, ou à mão). @typedef {{ nome: string, oculta: boolean, linhas: LinhaLida[], ocultas?: number[] }} Aba */

const ALGARISMOS = 15;
const MESCLAS = 50_000;
/** O número mais comprido que se tenta ler; a planilha escreve até 24 caracteres. */
const NUMERO_MAXIMO = 400;
/** A última linha que uma planilha tem. */
const LINHA_MAXIMA = 1_048_576;
const DIA_MS = 86_400_000;
/** 31/12/9999, o último dia que a planilha conhece. */
const ULTIMO_DIA = 2_958_465;

/** O número como a planilha o mostra, em texto canônico; `null` se não for número. @param {string} v @returns {string|null} */
export const numeroDaPlanilha = (v) => {
  if (v.length > NUMERO_MAXIMO) return null;
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,4}))?$/.exec(v.trim());
  if (!m || !(m[2] || m[3])) return null;
  let digitos = (m[2] + (m[3] ?? '')).replace(/^0+/, '');
  if (!digitos) return '0';
  let casas = (m[3]?.length ?? 0) - Number(m[4] ?? 0);
  if (digitos.length > ALGARISMOS) {
    const sobra = digitos.length - ALGARISMOS;
    digitos = String((BigInt(digitos) + 5n * 10n ** BigInt(sobra - 1)) / 10n ** BigInt(sobra));
    casas -= sobra;
  }
  if (casas < 0) { if (digitos.length - casas > 40) return null; digitos += '0'.repeat(-casas); casas = 0; }
  if (casas > 40) return '0';
  const cheio = digitos.padStart(casas + 1, '0');
  const fracao = casas ? cheio.slice(-casas).replace(/0+$/, '') : '';
  const texto = `${cheio.slice(0, cheio.length - casas)}${fracao ? `.${fracao}` : ''}`;
  return m[1] === '-' && texto !== '0' ? `-${texto}` : texto;
};

/** O dia do número da planilha. O calendário de 1900 tem um 29/02/1900 que nunca existiu. @param {string} numero @param {boolean} de1904 @returns {import('./celulas.js').Celula} */
export const dataDaPlanilha = (numero, de1904) => {
  const serial = Number(numero);
  if (!(serial >= 0) || serial > ULTIMO_DIA) return { e: 'DATA' };
  let dias = Math.floor(serial);
  let minutos = Math.round((serial - dias) * 1440);
  if (minutos === 1440) { dias += 1; minutos = 0; }
  const hora = `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
  // Antes do dia 1, o número é só uma hora; no calendário de 1904, o zero redondo é o primeiro dia dele.
  if (de1904 && dias === 0 && minutos) return hora;
  if (!de1904 && dias === 0) return hora;
  if (!de1904 && dias === 60) return { e: 'DATA' };
  const base = de1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, dias < 60 ? 31 : 30);
  const dia = new Date(base + dias * DIA_MS).toISOString().slice(0, 10);
  return { d: minutos ? `${dia}T${hora}` : dia };
};
/** Horas corridas, como "[h]:mm" mostra: 1,0625 dia é "25:30". @param {string} numero @returns {import('./celulas.js').Celula} */
const horasCorridas = (numero) => {
  const minutos = Math.round(Number(numero) * 1440);
  return minutos >= 0 && Number.isSafeInteger(minutos) ? `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}` : { e: 'DATA' };
};

/** "AB12" → coluna 27 (de 0). @param {string|null} ref @returns {number|null} */
const colunaDe = (ref) => {
  const m = /^([A-Z]{1,3})\d{1,7}$/.exec(ref ?? '');
  return m ? [...m[1]].reduce((t, l) => t * 26 + l.charCodeAt(0) - 64, 0) - 1 : null;
};
/** "C2:C9" → a coluna e da linha 2 até a 9; `null` se não desce nenhuma linha. @param {string|null} ref */
const mesclaParaBaixo = (ref) => {
  const m = /^([A-Z]{1,3}\d{1,7}):[A-Z]{1,3}(\d{1,7})$/.exec(ref ?? '');
  const coluna = colunaDe(m?.[1] ?? null);
  if (!m || coluna === null) return null;
  const [de, ate] = [Number(/\d+/.exec(m[1])?.[0]), Number(m[2])];
  return ate > de ? { coluna, de, ate } : null;
};

/** O caminho de uma ligação, a partir da pasta de quem liga. @param {string} pasta @param {string} alvo */
const caminho = (pasta, alvo) => {
  if (alvo.startsWith('/')) return alvo.slice(1);
  const partes = pasta ? pasta.split('/') : [];
  for (const p of alvo.split('/')) if (p === '..') partes.pop(); else if (p && p !== '.') partes.push(p);
  return partes.join('/');
};

/** @param {string|null} xml @returns {Array<{ id: string|null, tipo: string, alvo: string }>} */
const ligacoes = (xml) => {
  /** @type {Array<{ id: string|null, tipo: string, alvo: string }>} */
  const lista = [];
  if (xml) percorrerXml(xml, { abrir: (nome, a) => { if (nome === 'Relationship' && atributo(a, 'TargetMode') !== 'External') lista.push({ id: atributo(a, 'Id'), tipo: (atributo(a, 'Type') ?? '').split('/').pop() ?? '', alvo: atributo(a, 'Target') ?? '' }); } });
  return lista;
};

/** @param {string|null} xml @returns {import('./celulas.js').Celula[]} */
const textosComuns = (xml) => {
  /** @type {import('./celulas.js').Celula[]} */
  const lista = [];
  if (!xml) return lista;
  let atual = '';
  let dentro = false;
  let guia = 0;
  percorrerXml(xml, {
    abrir: (nome) => { if (nome === 'si') atual = ''; else if (nome === 'rPh') guia += 1; else if (nome === 't') dentro = !guia; },
    fechar: (nome) => { if (nome === 'si') lista.push(celulaDeTexto(semEscape(atual))); else if (nome === 'rPh') guia -= 1; else if (nome === 't') dentro = false; },
    texto: (t) => { if (dentro) atual += t; },
  });
  return lista;
};
/** `_x000D_`: como a planilha escreve um caractere de controle. @param {string} t */
const semEscape = (t) => (t.includes('_x') ? t.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : t);

/** De cada estilo de célula, o que o formato diz. @param {string|null} xml @returns {import('./mascaras.js').Mascara[]} */
const lerEstilos = (xml) => {
  /** @type {Map<number, string>} */
  const formatos = new Map();
  /** @type {number[]} */
  const estilos = [];
  let nasCelulas = false;
  if (xml) percorrerXml(xml, {
    abrir: (nome, a) => {
      if (nome === 'numFmt') formatos.set(Number(atributo(a, 'numFmtId')), atributo(a, 'formatCode') ?? '');
      else if (nome === 'cellXfs') nasCelulas = true;
      else if (nome === 'xf' && nasCelulas) estilos.push(Number(atributo(a, 'numFmtId') ?? 0));
    },
    fechar: (nome) => { if (nome === 'cellXfs') nasCelulas = false; },
  });
  /** @type {Map<number, import('./mascaras.js').Mascara>} */
  const lidos = new Map();
  return estilos.map((id) => { const m = lidos.get(id) ?? lerMascara(id, formatos.get(id)); lidos.set(id, m); return m; });
};

/**
 * @param {string} xml @param {{ textos: import('./celulas.js').Celula[], estilos: import('./mascaras.js').Mascara[], de1904: boolean, nome: string, colunas: number, cabem: number, total: number, gastar: (c: import('./celulas.js').Celula) => void }} o
 * @returns {{ linhas: LinhaLida[], ocultas: number[], mesclas_de_fora: boolean }}
 */
const lerAba = (xml, { textos, estilos, de1904, nome: aba, colunas, cabem, total, gastar }) => {
  /** @type {LinhaLida[]} */
  const linhas = [];
  /** @type {Array<NonNullable<ReturnType<typeof mesclaParaBaixo>>>} */
  const mescladas = [];
  /** @type {number[]} */
  const ocultas = [];
  let sobrou = false;
  let oculta = false;
  let numero = 0;
  let coluna = -1;
  /** @type {import('./celulas.js').Celula[]} */
  let celulas = [];
  let tipo = 'n';
  let estilo = 0;
  let valor = '';
  let formula = false;
  let lendo = false;
  let guia = 0;
  const fecharCelula = () => {
    /** @type {import('./celulas.js').Celula} */
    let c = null;
    if (tipo === 's') c = valor.trim() ? textos[Number(valor)] ?? null : null;
    else if (tipo === 'str' || tipo === 'inlineStr') c = celulaDeTexto(semEscape(valor));
    else if (tipo === 'b') c = valor.trim() ? { b: valor.trim() === '1' } : null;
    else if (tipo === 'e') c = { e: 'CALCULO' };
    else if (tipo === 'd') c = valor.trim() ? dataEscrita(valor.trim()) : null;
    else if (valor.trim()) {
      const n = numeroDaPlanilha(valor);
      c = n === null ? { e: 'NUMERO' } : estilos[estilo]?.duracao ? horasCorridas(n) : estilos[estilo]?.data ? dataDaPlanilha(n, de1904) : comMascara(n, estilos[estilo]);
    }
    // Fórmula de texto que resultou em "" (o `=SE(A5="";"";…)` puxado para baixo) é célula vazia, e não falta de resultado.
    if (c === null && formula && !valor && tipo !== 'str') c = { e: 'FORMULA' };
    if (c === null) return;
    if (coluna >= colunas) throw new ErroPlataforma('COLUNAS_DEMAIS', `a aba "${aba}" passa de ${colunas} colunas preenchidas (linha ${numero}); apague as que sobram`);
    gastar(c);
    while (celulas.length < coluna) celulas.push(null);
    celulas[coluna] = c;
  };
  percorrerXml(xml, {
    abrir: (nome, a) => {
      if (nome === 'row') { const r = Number(atributo(a, 'r')); numero = Number.isSafeInteger(r) && r > numero && r <= LINHA_MAXIMA ? r : numero + 1; coluna = -1; celulas = []; oculta = ['1', 'true'].includes(atributo(a, 'hidden') ?? ''); }
      else if (nome === 'c') { coluna = colunaDe(atributo(a, 'r')) ?? coluna + 1; tipo = atributo(a, 't') ?? 'n'; estilo = Number(atributo(a, 's') ?? 0); valor = ''; formula = false; }
      else if (nome === 'f') formula = true;
      else if (nome === 'rPh') guia += 1;
      else if (nome === 'v' || nome === 't') lendo = !guia;
      else if (nome === 'mergeCell') { const m = mesclaParaBaixo(atributo(a, 'ref')); if (m && mescladas.length < MESCLAS) mescladas.push(m); else if (m) sobrou = true; }
    },
    fechar: (nome) => {
      if (nome === 'c') fecharCelula();
      else if (nome === 'rPh') guia -= 1;
      else if (nome === 'v' || nome === 't') lendo = false;
      else if (nome === 'row' && celulas.length) {
        if (linhas.length >= cabem) throw new ErroPlataforma('LINHAS_DEMAIS', `o arquivo passa de ${total} linhas preenchidas; divida em partes`);
        linhas.push({ numero, celulas });
        if (oculta) ocultas.push(numero);
      }
    },
    texto: (t) => { if (lendo) valor += t; },
  });
  const coube = !mescladas.length || espalharMescladas(linhas, mescladas, { colunas, gastar });
  return { linhas, ocultas, mesclas_de_fora: sobrou || !coube };
};
/** Data já escrita por extenso no arquivo ("2026-01-02T00:00:00"). @param {string} v @returns {import('./celulas.js').Celula} */
const dataEscrita = (v) => { const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(v); return m ? { d: m[2] && m[2] !== '00:00' ? `${m[1]}T${m[2]}` : m[1] } : { e: 'DATA' }; };

/**
 * Célula mesclada para baixo vale em todas as linhas que ela cobre, como a pessoa vê. Para o lado, fica só na primeira.
 * Anda pelas linhas que existem: uma mescla da coluna inteira (até a linha 1.048.576) custa o mesmo que a tabela.
 * @param {LinhaLida[]} linhas em ordem @param {Array<{ coluna: number, de: number, ate: number }>} mesclas
 * @param {{ colunas: number, gastar: (c: import('./celulas.js').Celula) => void }} o @returns {boolean} `false`: alguma ficou de fora
 */
const espalharMescladas = (linhas, mesclas, { colunas, gastar }) => {
  const lugar = new Map(linhas.map((l, i) => [l.numero, i]));
  // Mesclas de verdade não se cruzam: somadas, nunca cobrem mais do que a tabela.
  let restam = linhas.length * colunas;
  for (const { coluna, de, ate } of mesclas) {
    const primeira = lugar.get(de);
    const valor = primeira === undefined ? null : linhas[primeira].celulas[coluna] ?? null;
    if (primeira === undefined || valor === null) continue;
    for (let i = primeira + 1; i < linhas.length && linhas[i].numero <= ate; i += 1) {
      if ((restam -= 1) < 0) return false;
      const { celulas } = linhas[i];
      if ((celulas[coluna] ?? null) !== null) continue;
      gastar(valor);
      while (celulas.length < coluna) celulas.push(null);
      celulas[coluna] = typeof valor === 'object' && 'n' in valor ? { ...valor, m: true } : valor;
    }
  }
  return true;
};

/**
 * @param {(nome: string) => string|null} parte @param {{ limites?: typeof LIMITES }} [o]
 * @returns {{ abas: Aba[], avisos: string[] }}
 */
export const lerXlsx = (parte, { limites = LIMITES } = {}) => {
  const livro = ligacoes(parte('_rels/.rels')).find((l) => l.tipo === 'officeDocument')?.alvo ?? 'xl/workbook.xml';
  const onde = caminho('', livro);
  const xml = onde.endsWith('.bin') ? null : parte(onde);
  if (!xml) throw new ErroPlataforma('ARQUIVO_NAO_LIDO', 'este arquivo não é uma planilha XLSX; salve como .xlsx ou CSV');
  const pasta = onde.split('/').slice(0, -1).join('/');
  const refs = ligacoes(parte([pasta, '_rels', `${onde.split('/').pop()}.rels`].filter(Boolean).join('/')));
  /** @param {string} tipo */
  const doTipo = (tipo) => { const l = refs.find((x) => x.tipo === tipo); return l ? parte(caminho(pasta, l.alvo)) : null; };

  let de1904 = false;
  /** @type {Array<{ nome: string, oculta: boolean, ref: string|null }>} */
  const folhas = [];
  percorrerXml(xml, {
    abrir: (nome, a) => {
      if (nome === 'workbookPr') de1904 = ['1', 'true'].includes(atributo(a, 'date1904') ?? '');
      else if (nome === 'sheet') folhas.push({ nome: cortar(semSujeira(atributo(a, 'name')).trim(), 60), oculta: (atributo(a, 'state') ?? 'visible') !== 'visible', ref: /(?:^|\s)[^\s=:]+:id\s*=\s*["']([^"']*)/.exec(a)?.[1] ?? null });
    },
  });
  const textos = textosComuns(doTipo('sharedStrings'));
  const estilos = lerEstilos(doTipo('styles'));
  /** @type {Aba[]} */
  const abas = [];
  const avisos = [];
  if (refs.some((x) => x.tipo === 'vbaProject')) avisos.push('o arquivo tem macros; elas foram ignoradas');
  let cabem = limites.lidas ?? limites.linhas;
  let letras = 0;
  const gastar = (/** @type {import('./celulas.js').Celula} */ c) => {
    letras += typeof c === 'string' ? c.length : c && 'n' in c ? c.n.length : 0;
    if (letras > limites.letras) throw new ErroPlataforma('ARQUIVO_GRANDE', `o texto das células, somado, passa de ${limites.letras / 1_000_000} milhões de letras; divida em partes`);
  };
  const ligadas = new Map(refs.filter((x) => x.tipo === 'worksheet').map((x) => [x.id, x]));
  for (const f of folhas) {
    const l = ligadas.get(f.ref);
    if (!l) continue; // Folha só de gráfico não tem linhas.
    if (abas.length >= limites.abas) throw new ErroPlataforma('ABAS_DEMAIS', `o arquivo passa de ${limites.abas} abas; deixe só as que vai importar`);
    const conteudo = parte(caminho(pasta, l.alvo));
    if (!conteudo) throw new ErroPlataforma('ARQUIVO_DANIFICADO', `a aba "${f.nome}" está faltando no arquivo; abra e salve de novo`);
    const { linhas, ocultas, mesclas_de_fora: deFora } = lerAba(conteudo, { textos, estilos, de1904, nome: f.nome, colunas: limites.colunas, cabem, total: limites.linhas, gastar });
    cabem -= linhas.length;
    const nome = f.nome || `Aba ${abas.length + 1}`;
    if (deFora) avisos.push(`a aba "${nome}" tem células mescladas demais; nas que sobraram, só a primeira linha ficou preenchida`);
    abas.push({ nome, oculta: f.oculta, linhas, ocultas });
  }
  return { abas, avisos };
};
