/** Importador — texto separado por vírgula, ponto e vírgula, tabulação ou barra. */
import { ErroPlataforma } from '../erros.js';
import { LIMITES, celulaDeTexto } from './celulas.js';

export const SEPARADORES = Object.freeze([';', ',', '\t', '|']);
const AMOSTRA = 50;

/**
 * Os bytes viram texto: BOM manda; sem ele, UTF-8 se for válido, senão a codificação antiga das planilhas em português.
 * @param {Uint8Array} bytes
 */
export const decodificar = (bytes) => {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  const texto = (() => {
    if (utf16) return new TextDecoder(utf16).decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
  })();
  if (texto.includes('\u0000')) throw new ErroPlataforma('ARQUIVO_NAO_LIDO', 'este arquivo não é de texto; envie um CSV ou XLSX');
  return texto;
};

/**
 * Percorre os registros, numerados como a planilha os mostra. Aspas valem só quando abrem o campo; dentro delas cabem o separador, a quebra de linha e `""`.
 * @param {string} texto @param {string} separador @param {(campos: string[], numero: number) => boolean|void} registro devolve `false` para parar
 * @returns {number|null} a linha em que ficou uma aspa aberta
 */
export const percorrer = (texto, separador, registro) => {
  const n = texto.length;
  let i = 0;
  let numero = 1;
  while (i < n) {
    /** @type {string[]} */
    const campos = [];
    for (;;) {
      if (texto[i] === '"') {
        let valor = '';
        let de = i + 1;
        for (;;) {
          const f = texto.indexOf('"', de);
          if (f < 0) return numero;
          valor += texto.slice(de, f);
          if (texto[f + 1] !== '"') { i = f + 1; break; }
          valor += '"';
          de = f + 2;
        }
        // O que sobrar entre a aspa que fecha e o separador continua no campo.
        const de2 = i;
        while (i < n && texto[i] !== separador && texto[i] !== '\n' && texto[i] !== '\r') i += 1;
        campos.push(valor + texto.slice(de2, i));
      } else {
        const de = i;
        while (i < n && texto[i] !== separador && texto[i] !== '\n' && texto[i] !== '\r') i += 1;
        campos.push(texto.slice(de, i));
      }
      if (texto[i] !== separador) break;
      i += 1;
    }
    if (texto[i] === '\r') i += 1;
    if (texto[i] === '\n') i += 1;
    if (registro(campos, numero) === false) return null;
    numero += 1;
  }
  return null;
};

/** Linhas de título que uma planilha costuma ter antes do cabeçalho. */
const TITULOS_SOLTOS = 10;
/**
 * O separador que divide as primeiras linhas sempre no mesmo número de campos; empate, o que acha mais campos. A vírgula
 * de "1,50" não engana: ela some no cabeçalho. O que só aparece em poucas linhas é parte de um nome ("Vacina, aftosa").
 * @param {string} texto
 */
export const acharSeparador = (texto) => {
  let melhor = { separador: ';', nota: 0 };
  for (const separador of SEPARADORES) {
    /** @type {Map<number, number>} */
    const tamanhos = new Map();
    let vistas = 0;
    let soltas = 0;
    let primeira = 0;
    percorrer(texto, separador, (campos) => {
      primeira = primeira || campos.length;
      // Título solto no alto da planilha ainda não diz nada: a contagem começa na primeira linha dividida.
      if (campos.length === 1 && (!campos[0].trim() || !vistas)) { soltas += 1; return soltas < AMOSTRA; }
      vistas += 1;
      tamanhos.set(campos.length, (tamanhos.get(campos.length) ?? 0) + 1);
      return vistas < AMOSTRA;
    });
    // O cabeçalho dividido vale mais que muitas linhas sem o último campo, que veio vazio. A vírgula também é parte de
    // nome: ela só vale com outra linha igual ao cabeçalho.
    const comCabecalho = primeira > 1 && (separador !== ',' || (tamanhos.get(primeira) ?? 0) > 1);
    const umaSo = comCabecalho ? false : (tamanhos.get(1) ?? 0) * 2 >= vistas || (soltas > 0 && vistas === 1) || (soltas > TITULOS_SOLTOS && vistas <= soltas);
    if (vistas && umaSo) continue;
    for (const [campos, vezes] of tamanhos) {
      if (campos < 2) continue;
      const nota = (vezes / vistas) ** 2 * 100 + Math.min(campos, 40) / 10;
      if (nota > melhor.nota) melhor = { separador, nota };
    }
  }
  return melhor.separador;
};

/**
 * @param {Uint8Array} bytes @param {{ separador?: string|null, limites?: typeof LIMITES }} [o]
 * @returns {{ abas: import('./xlsx.js').Aba[], separador: string, avisos: string[] }}
 */
export const lerCsv = (bytes, { separador = null, limites = LIMITES } = {}) => {
  let texto = decodificar(bytes);
  // Primeira linha "sep=;": as planilhas escrevem para dizer o separador. Não é dado nem conta como linha.
  const declarado = /^sep=(.)\r?\n/i.exec(texto);
  if (declarado) texto = texto.slice(declarado[0].length);
  const s = separador ?? (declarado && SEPARADORES.includes(declarado[1]) ? declarado[1] : acharSeparador(texto));
  if (!SEPARADORES.includes(s)) throw new ErroPlataforma('SEPARADOR_INVALIDO', 'separador de colunas não aceito', 'separador');
  /** @type {import('./xlsx.js').LinhaLida[]} */
  const linhas = [];
  const aberta = percorrer(texto, s, (campos, numero) => {
    const celulas = campos.map(celulaDeTexto);
    while (celulas.length && celulas[celulas.length - 1] === null) celulas.pop();
    if (!celulas.length) return;
    if (celulas.length > limites.colunas) throw new ErroPlataforma('COLUNAS_DEMAIS', `a linha ${numero} tem ${celulas.length} colunas; o limite é ${limites.colunas}`);
    if (linhas.length >= (limites.lidas ?? limites.linhas)) throw new ErroPlataforma('LINHAS_DEMAIS', `o arquivo passa de ${limites.linhas} linhas preenchidas; divida em partes`);
    linhas.push({ numero, celulas });
  });
  if (aberta !== null) throw new ErroPlataforma('ARQUIVO_DANIFICADO', `há uma aspa aberta e nunca fechada na linha ${aberta}; confira o arquivo`);
  return { abas: [{ nome: 'Arquivo', oculta: false, linhas }], separador: s, avisos: [] };
};
