/**
 * Importador — a planilha XLSX já aberta: recebe `(nome) => texto` de cada parte do arquivo e devolve as abas.
 *
 * Só dados: fórmula nunca é lida nem calculada (vale o último resultado que a planilha guardou), macro, imagem, ligação
 * com outro arquivo e estilo ficam de fora. Data é número com formato de data; o número chega com 15 algarismos, que é o
 * que a planilha mostra, e segue exato a partir daí.
 */
import { ErroPlataforma } from '../erros.js';
import { LIMITES, celulaDeTexto } from './celulas.js';
import { atributo, percorrerXml } from './xml.js';

/** @typedef {{ numero: number, celulas: import('./celulas.js').Celula[] }} LinhaLida @typedef {{ nome: string, oculta: boolean, linhas: LinhaLida[] }} Aba */

const ALGARISMOS = 15;
const MESCLAS = 5000;
/** A última linha que uma planilha tem. */
const LINHA_MAXIMA = 1_048_576;
const DIA_MS = 86_400_000;
/** 31/12/9999, o último dia que a planilha conhece. */
const ULTIMO_DIA = 2_958_465;

/** O número como a planilha o mostra, em texto canônico; `null` se não for número. @param {string} v @returns {string|null} */
export const numeroDaPlanilha = (v) => {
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
  if (!de1904 && dias === 0) return hora;
  if (!de1904 && dias === 60) return { e: 'DATA' };
  const base = de1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, dias < 60 ? 31 : 30);
  const dia = new Date(base + dias * DIA_MS).toISOString().slice(0, 10);
  return { d: minutos ? `${dia}T${hora}` : dia };
};

/** O formato é de data ou hora? Texto entre aspas, cor e moeda entre colchetes não contam. @param {number} id @param {string|undefined} codigo */
export const formatoEhData = (id, codigo) => {
  if (codigo === undefined) return (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58);
  const limpo = codigo.replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').split(';')[0];
  return !/general/i.test(limpo) && /[ymdhs]/i.test(limpo) && !/[0#?]/.test(limpo.replace(/\.0+/g, ''));
};

/** "AB12" → coluna 27 (de 0). @param {string|null} ref @returns {number|null} */
const colunaDe = (ref) => {
  const m = /^([A-Z]{1,3})\d+$/.exec(ref ?? '');
  return m ? [...m[1]].reduce((t, l) => t * 26 + l.charCodeAt(0) - 64, 0) - 1 : null;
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

/** De cada estilo de célula, se é data. @param {string|null} xml @returns {boolean[]} */
const estilosDeData = (xml) => {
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
  return estilos.map((id) => formatoEhData(id, formatos.get(id)));
};

/**
 * @param {string} xml @param {{ textos: import('./celulas.js').Celula[], datas: boolean[], de1904: boolean, nome: string, colunas: number, cabem: number, total: number }} o
 * @returns {LinhaLida[]}
 */
const lerAba = (xml, { textos, datas, de1904, nome: aba, colunas, cabem, total }) => {
  /** @type {LinhaLida[]} */
  const linhas = [];
  /** @type {string[]} */
  const mescladas = [];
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
    if (tipo === 's') c = textos[Number(valor)] ?? null;
    else if (tipo === 'str' || tipo === 'inlineStr') c = celulaDeTexto(semEscape(valor));
    else if (tipo === 'b') c = valor.trim() ? { b: valor.trim() === '1' } : null;
    else if (tipo === 'e') c = { e: 'CALCULO' };
    else if (tipo === 'd') c = valor.trim() ? { d: valor.trim().slice(0, 16).replace(/T00:00$/, '') } : null;
    else if (valor.trim()) {
      const n = numeroDaPlanilha(valor);
      c = n === null ? { e: 'NUMERO' } : datas[estilo] ? dataDaPlanilha(n, de1904) : { n };
    }
    if (c === null && formula && !valor) c = { e: 'FORMULA' };
    if (c === null) return;
    if (coluna >= colunas) throw new ErroPlataforma('COLUNAS_DEMAIS', `a aba "${aba}" passa de ${colunas} colunas preenchidas (linha ${numero}); apague as que sobram`);
    while (celulas.length < coluna) celulas.push(null);
    celulas[coluna] = c;
  };
  percorrerXml(xml, {
    abrir: (nome, a) => {
      if (nome === 'row') { const r = Number(atributo(a, 'r')); numero = Number.isSafeInteger(r) && r > numero && r <= LINHA_MAXIMA ? r : numero + 1; coluna = -1; celulas = []; }
      else if (nome === 'c') { coluna = colunaDe(atributo(a, 'r')) ?? coluna + 1; tipo = atributo(a, 't') ?? 'n'; estilo = Number(atributo(a, 's') ?? 0); valor = ''; formula = false; }
      else if (nome === 'f') formula = true;
      else if (nome === 'rPh') guia += 1;
      else if (nome === 'v' || nome === 't') lendo = !guia;
      else if (nome === 'mergeCell' && mescladas.length < MESCLAS) mescladas.push(atributo(a, 'ref') ?? '');
    },
    fechar: (nome) => {
      if (nome === 'c') fecharCelula();
      else if (nome === 'rPh') guia -= 1;
      else if (nome === 'v' || nome === 't') lendo = false;
      else if (nome === 'row' && celulas.length) {
        if (linhas.length >= cabem) throw new ErroPlataforma('LINHAS_DEMAIS', `o arquivo passa de ${total} linhas preenchidas; divida em partes`);
        linhas.push({ numero, celulas });
      }
    },
    texto: (t) => { if (lendo) valor += t; },
  });
  if (mescladas.length) espalharMescladas(linhas, mescladas);
  return linhas;
};

/** Célula mesclada para baixo vale em todas as linhas que ela cobre, como a pessoa vê. Para o lado, fica só na primeira. @param {LinhaLida[]} linhas @param {string[]} refs */
const espalharMescladas = (linhas, refs) => {
  const por = new Map(linhas.map((l) => [l.numero, l]));
  let restam = linhas.length * 4;
  for (const ref of refs) {
    const [de, ate] = ref.split(':');
    const coluna = colunaDe(de);
    const primeira = Number(/\d+$/.exec(de)?.[0]);
    const ultima = Number(/\d+$/.exec(ate ?? '')?.[0]);
    const valor = coluna === null ? null : por.get(primeira)?.celulas[coluna] ?? null;
    if (valor === null || coluna === null) continue;
    for (let n = primeira + 1; n <= ultima && restam > 0; n += 1) {
      restam -= 1;
      const l = por.get(n);
      if (!l || (l.celulas[coluna] ?? null) !== null) continue;
      while (l.celulas.length < coluna) l.celulas.push(null);
      l.celulas[coluna] = valor;
    }
  }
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
      else if (nome === 'sheet') folhas.push({ nome: (atributo(a, 'name') ?? '').slice(0, 60), oculta: (atributo(a, 'state') ?? 'visible') !== 'visible', ref: /(?:^|\s)[^\s=:]+:id\s*=\s*["']([^"']*)/.exec(a)?.[1] ?? null });
    },
  });
  const textos = textosComuns(doTipo('sharedStrings'));
  const datas = estilosDeData(doTipo('styles'));
  /** @type {Aba[]} */
  const abas = [];
  const avisos = [];
  if (refs.some((x) => x.tipo === 'vbaProject')) avisos.push('o arquivo tem macros; elas foram ignoradas');
  let cabem = limites.linhas;
  for (const f of folhas) {
    const l = refs.find((x) => x.id === f.ref && x.tipo === 'worksheet');
    if (!l) continue; // Folha só de gráfico não tem linhas.
    if (abas.length >= limites.abas) throw new ErroPlataforma('ABAS_DEMAIS', `o arquivo passa de ${limites.abas} abas; deixe só as que vai importar`);
    const conteudo = parte(caminho(pasta, l.alvo));
    if (!conteudo) throw new ErroPlataforma('ARQUIVO_DANIFICADO', `a aba "${f.nome}" está faltando no arquivo; abra e salve de novo`);
    const linhas = lerAba(conteudo, { textos, datas, de1904, nome: f.nome, colunas: limites.colunas, cabem, total: limites.linhas });
    cabem -= linhas.length;
    abas.push({ nome: f.nome || `Aba ${abas.length + 1}`, oculta: f.oculta, linhas });
  }
  return { abas, avisos };
};
