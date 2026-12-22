/**
 * Interações — o que se aproveita de um documento lido pela IA (D-PROD-753).
 *
 * A IA recebe um formulário fechado, montado dos campos da operação, e devolve cada valor com a página e o trecho de onde
 * tirou. Aqui se confere: valor sem trecho, trecho que não mostra o valor, número ou data com duas leituras e página que
 * não existe viram DÚVIDA; valor fora do tipo é recusado; campo que não estava no formulário é ignorado. Nada é completado.
 * O texto do documento é só dado: não há campo por onde uma ordem escrita nele chegue a virar operação.
 */
import { lerValor } from '../plataforma/campos.js';
import { chaveDoTexto } from '../plataforma/importador/celulas.js';
import { pistaDaData, pistaDoNumero } from '../plataforma/importador/valores.js';

/**
 * O que se lê do papel só para conferir, e nunca vai para a rota: os totais impressos, a moeda, quantas folhas ele tem e
 * para quem foi emitido. Sai separado dos valores do lançamento.
 */
export const PAPEL = 'papel';
/** @type {readonly Campo[]} */
export const CAMPOS_DO_PAPEL = Object.freeze([
  { id: 'total', nome: 'total a pagar deste documento, já com desconto, frete e impostos', sinonimos: ['valor total da nota'], tipo: 'decimal', obrigatorio: true },
  { id: 'moeda', nome: 'a moeda dos valores', sinonimos: [], tipo: 'opcao', opcoes: ['BRL', 'USD', 'EUR', 'ARS', 'BOB', 'CLP', 'COP', 'GBP', 'MXN', 'PEN', 'PYG', 'UYU'], obrigatorio: false },
  { id: 'folhas', nome: 'quantas folhas o documento diz ter (em "folha 1/3", 3)', sinonimos: [], tipo: 'inteiro', obrigatorio: false },
  { id: 'destinatario', nome: 'só o número do CNPJ ou CPF de quem recebe (o comprador)', sinonimos: [], tipo: 'texto', obrigatorio: false },
]);

/**
 * Como um país escreve número e data, pelo próprio formatador. @param {string} locale
 * @returns {{ data: 'dma'|'mda'|null, numero: 'virgula'|'ponto' }}
 */
export const escritaDoLocale = (locale) => {
  const casas = new Intl.NumberFormat(locale, { minimumFractionDigits: 1 }).formatToParts(1.5).find((p) => p.type === 'decimal')?.value;
  const ordem = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(0)).filter((p) => ['day', 'month', 'year'].includes(p.type)).map((p) => p.type[0]).join('');
  return { numero: casas === ',' ? 'virgula' : 'ponto', data: ordem === 'dmy' ? 'dma' : ordem === 'mdy' ? 'mda' : null };
};

const TRECHO_MAXIMO = 300;
const LINHAS_MAXIMAS = 300;
/** @typedef {import('./capacidades.js').CampoDaConversa} Campo */
/** @typedef {{ campo: string, linha: number|null, motivo: string, alternativas?: string[] }} Ponto */
/** @typedef {{ pagina: number, trecho: string }} Origem */

const folha = () => ({
  type: 'object', additionalProperties: false, required: ['valor', 'pagina', 'trecho', 'certeza'],
  properties: { valor: { type: ['string', 'null'] }, pagina: { type: ['integer', 'null'] }, trecho: { type: ['string', 'null'] }, certeza: { type: 'string', enum: ['certa', 'duvidosa'] } },
});
/** Campo que aponta um cadastro: o papel traz o nome e, às vezes, o código dele (CNPJ, código de barras). Os dois vêm do papel; o id, nunca. */
const folhaDeCadastro = () => { const f = folha(); return { ...f, required: [...f.required, 'codigo'], properties: { ...f.properties, codigo: { type: ['string', 'null'] } } }; };
const grupo = (/** @type {readonly Campo[]} */ campos) => {
  /** @type {Record<string, any>} */
  const properties = {};
  for (const c of campos) properties[c.id] = c.tipo === 'tabela' ? { type: 'array', items: grupo(c.campos ?? []) } : c.tipo === 'grupo' ? grupo(c.campos ?? []) : { ...(c.tipo === 'registro' ? folhaDeCadastro() : folha()), description: [c.nome, ...c.sinonimos].join(', ') + (c.unidade ? ` (${c.unidade})` : '') + (c.opcoes ? `. Uma destas: ${c.opcoes.join(', ')}` : '') };
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties };
};
/** O formulário da IA para um documento (JSON Schema em modo estrito). @param {readonly Campo[]} campos */
export const formularioDeLeitura = (campos) => grupo(campos);

/** Só os algarismos que contam, para achar o valor no trecho impresso ("1.234,50" mostra 1234.5). @param {string} t */
const algarismos = (t) => { const partes = t.split(/[.,](?=\d{1,2}$|\d{4,}$)/); return (partes[0].replace(/\D/g, '').replace(/^0+(?=\d)/, '') + (partes[1] ? `.${partes[1].replace(/0+$/, '')}` : '')).replace(/\.$/, ''); };
const semZeros = (/** @type {string} */ t) => t.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const noFormato = (/** @type {string} */ v, /** @type {'virgula'|'ponto'} */ f) => semZeros(v.replace(f === 'virgula' ? /\./g : /,/g, '').replace(',', '.'));
const numerosDe = (/** @type {string} */ t) => (t.match(/\d[\d.,]*/g) ?? []).map((x) => x.replace(/[.,]+$/, ''));

/** O que há de errado com um valor diante do trecho; null = o trecho mostra o valor. @param {Campo} campo @param {string} valor @param {string} trecho @param {{ data?: 'dma'|'mda'|null, numero?: 'virgula'|'ponto'|null }} escrita */
const contraOTrecho = (campo, valor, trecho, escrita) => {
  if (campo.tipo === 'decimal' || campo.tipo === 'inteiro') {
    const vistos = numerosDe(trecho);
    const canonico = semZeros(valor.replace(/^-/, ''));
    if (vistos.some((v) => (pistaDoNumero(v) === 'ambiguo' ? escrita.numero && noFormato(v, escrita.numero) === canonico : algarismos(v) === canonico))) return null;
    // "1.234" pode ser mil ou um vírgula dois: sem saber a escrita do país, a pessoa confere.
    return !escrita.numero && vistos.some((v) => noFormato(v, 'virgula') === canonico || noFormato(v, 'ponto') === canonico) ? 'duas_leituras' : 'trecho_nao_mostra';
  }
  if (campo.tipo === 'data') {
    const [a, m, d] = valor.split('-');
    const achadas = trecho.match(/\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/g) ?? [];
    for (const x of achadas) {
      const pista = pistaDaData(x);
      const n = x.split(/[-/.]/).map(Number);
      const anoBate = (/** @type {number} */ v) => v === Number(a) || (v < 100 && v === Number(a) % 100);
      if (n[0] > 31) { if (n[0] === Number(a) && n[1] === Number(m) && n[2] === Number(d)) return null; continue; }
      const dma = n[0] === Number(d) && n[1] === Number(m) && anoBate(n[2]);
      const mda = n[0] === Number(m) && n[1] === Number(d) && anoBate(n[2]);
      if (pista === 'ambiguo') { if (escrita.data ? (escrita.data === 'dma' ? dma : mda) : false) return null; if (dma || mda) return 'duas_leituras'; continue; }
      if (dma || mda) return null;
    }
    // Data por extenso: dia e ano no trecho bastam para não chamar de invenção.
    return !achadas.length && new RegExp(`(^|\\D)0?${Number(d)}(\\D|$)`).test(trecho) && trecho.includes(a.slice(2)) ? null : 'trecho_nao_mostra';
  }
  if (campo.tipo === 'texto') return chaveDoTexto(trecho).includes(chaveDoTexto(valor)) ? null : 'trecho_nao_mostra';
  return null;
};

/** Há algum valor escrito, em qualquer nível? @param {any} v @returns {boolean} */
const temAlgo = (v) => (Array.isArray(v) ? v.length > 0 : Boolean(v) && typeof v === 'object' && ('valor' in v && typeof v.valor !== 'object' ? String(v.valor ?? '').trim() !== '' : Object.values(v).some(temAlgo)));

/**
 * Confere uma leitura. `valores` sai no formato da rota (decimal em texto canônico, data em AAAA-MM-DD).
 * @param {any} leitura @param {{ campos: readonly Campo[], paginas: number, escrita?: { data?: 'dma'|'mda'|null, numero?: 'virgula'|'ponto'|null } }} p
 */
export const conferirLeitura = (leitura, { campos, paginas, escrita = {} }) => {
  /** @type {Ponto[]} */ const duvidosos = [];
  /** @type {Ponto[]} */ const recusados = [];
  /** @type {Ponto[]} */ const faltando = [];
  /** @type {string[]} */ const ignorados = [];
  /** @type {Record<string, Origem>} */ const origem = {};
  /** O código impresso de quem se vai procurar no cadastro. @type {Record<string, string>} */ const codigos = {};

  const lerGrupo = (/** @type {any} */ dado, /** @type {readonly Campo[]} */ cs, /** @type {string} */ base, /** @type {number|null} */ linha) => {
    /** @type {Record<string, any>} */
    const valores = {};
    const conhecidos = new Set(cs.map((c) => c.id));
    for (const k of Object.keys(dado && typeof dado === 'object' ? dado : {})) if (!conhecidos.has(k)) ignorados.push(base + k);
    for (const c of cs) {
      const onde = base + c.id;
      const v = dado && typeof dado === 'object' && Object.hasOwn(dado, c.id) ? dado[c.id] : null;
      if (c.tipo === 'tabela') {
        const linhas = Array.isArray(v) ? v : [];
        if (linhas.length > LINHAS_MAXIMAS) recusados.push({ campo: onde, linha: null, motivo: 'linhas_demais' });
        else if (linhas.length) valores[c.id] = linhas.map((l, i) => lerGrupo(l, c.campos ?? [], `${onde}[${i + 1}].`, i + 1));
        else if (c.obrigatorio) faltando.push({ campo: onde, linha, motivo: 'nao_encontrado' });
        continue;
      }
      if (c.tipo === 'grupo') {
        // Grupo vazio não está no papel: não vira valor, e os campos obrigatórios DELE só faltam se ele existir.
        const tem = v && typeof v === 'object' && temAlgo(v);
        if (tem) valores[c.id] = lerGrupo(v, c.campos ?? [], `${onde}.`, linha);
        else if (c.obrigatorio) faltando.push({ campo: onde, linha, motivo: 'nao_encontrado' });
        continue;
      }
      const escrito = typeof v?.valor === 'string' ? v.valor.trim() : '';
      if (!escrito) { if (c.obrigatorio) faltando.push({ campo: onde, linha, motivo: 'nao_encontrado' }); continue; }
      // Um id do sistema nunca vem de um papel: o documento dá o nome, e quem acha o cadastro é a consulta da pessoa.
      const tipo = c.tipo === 'registro' ? 'texto' : c.tipo;
      let certo = c.tipo !== 'opcao' || Boolean(c.opcoes?.includes(escrito));
      try { lerValor(tipo === 'booleano' ? 'texto' : tipo, escrito); } catch { certo = false; }
      if (tipo === 'booleano' && !['true', 'false'].includes(escrito)) certo = false;
      if (certo && (tipo === 'decimal' || tipo === 'inteiro') && ((c.minimo !== undefined && Number(escrito) < c.minimo) || (c.maximo !== undefined && Number(escrito) > c.maximo))) certo = false;
      if (!certo) { recusados.push({ campo: onde, linha, motivo: 'fora_do_tipo' }); continue; }
      valores[c.id] = tipo === 'booleano' ? escrito === 'true' : escrito;
      const trecho = typeof v.trecho === 'string' ? v.trecho.trim().slice(0, TRECHO_MAXIMO) : '';
      const paginaCerta = Number.isInteger(v.pagina) && v.pagina >= 1 && v.pagina <= paginas;
      if (trecho && paginaCerta) origem[onde] = { pagina: v.pagina, trecho };
      const codigo = c.tipo === 'registro' && typeof v.codigo === 'string' ? v.codigo.replace(/[^0-9A-Za-z]/g, '') : '';
      // Código que o trecho não mostra não vale: por ele se acharia o cadastro errado.
      if (codigo.length >= 4 && trecho.replace(/[^0-9A-Za-z]/g, '').includes(codigo)) codigos[onde] = codigo;
      const campo = c.tipo === 'registro' ? { ...c, tipo: 'texto' } : c;
      const motivo = !trecho || !paginaCerta ? 'sem_origem' : contraOTrecho(campo, escrito, trecho, escrita) ?? (v.certeza === 'certa' ? null : 'leitura_incerta');
      if (motivo) duvidosos.push({ campo: onde, linha, motivo });
    }
    return valores;
  };
  const valores = lerGrupo(leitura, campos, '', null);
  return { valores, codigos, origem, faltando, duvidosos, recusados, ignorados, segura: !faltando.length && !duvidosos.length && !recusados.length };
};

/**
 * Várias fotos do mesmo documento: o mesmo campo com o mesmo valor soma prova; com valores diferentes, a pessoa escolhe.
 * Só campos soltos; as linhas de uma tabela que continua na outra página já vêm juntas, porque as páginas vão numa leitura só.
 * @param {ReadonlyArray<{ valores: Record<string, any>, duvidosos: readonly Ponto[] }>} leituras
 */
export const juntarLeituras = (leituras) => {
  /** @type {Record<string, any>} */ const valores = {};
  /** @type {Ponto[]} */ const duvidosos = [];
  for (const id of new Set(leituras.flatMap((l) => Object.keys(l.valores)))) {
    const vistos = leituras.filter((l) => Object.hasOwn(l.valores, id));
    const diferentes = [...new Set(vistos.map((l) => JSON.stringify(l.valores[id])))];
    if (diferentes.length === 1) {
      valores[id] = vistos[0].valores[id];
      if (vistos.every((l) => l.duvidosos.some((d) => d.campo === id))) duvidosos.push(/** @type {Ponto} */ (vistos[0].duvidosos.find((d) => d.campo === id)));
    } else duvidosos.push({ campo: id, linha: null, motivo: 'fotos_discordam', alternativas: diferentes.map((d) => { const v = JSON.parse(d); return typeof v === 'string' ? v : d; }) });
  }
  return { valores, duvidosos };
};
