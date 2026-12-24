/**
 * Catálogo de dados — leitura de uma fonte. SOMENTE LEITURA, sempre de um cliente e de uma fazenda.
 *
 * O banco traz igual ou A MAIS (cliente, fazenda, filtro fixo da fonte, período, recorte por id e o que a condição tiver
 * de data e número); quem decide linha a linha é o motor de condições, a mesma regra do aparelho e da simulação.
 * Passou do teto de linhas → recusa com o motivo; nunca um total pela metade.
 */
import { ErroPlataforma, compilarCondicao, compilarFormula, ehNumerico, somarDias } from '../../../../compartilhado/plataforma/index.js';
import { camposDoMotor, citadosPor, datasDaFonte } from './catalogoDados.js';

export const LIMITE_LINHAS = 50_000;
const PAGINA = 2_000;
/** Quem sabe antes de ler que não cabe recusa sem ler. @param {string} nome @param {number} limite */
export const grandeDemais = (nome, limite) => new ErroPlataforma('CONSULTA_GRANDE_DEMAIS', `mais de ${limite} registros em "${nome}"; use um período menor`);

/** @typedef {import('./contratoFonte.js').Fonte} Fonte @typedef {import('./contratoFonte.js').CampoDaFonte} CampoDaFonte */

const meiaNoite = (dia) => new Date(`${dia}T00:00:00.000Z`);

/** Valor do banco → texto canônico (o motor lê texto, nunca ponto flutuante). @param {CampoDaFonte} campo @param {any} v */
export const valorDoBanco = (campo, v) => {
  if (v === null || v === undefined) return null;
  if (campo.converte) return Object.hasOwn(campo.converte.valores, v) ? campo.converte.valores[v] : campo.converte.outros;
  switch (campo.tipo) {
    case 'decimal': return typeof v.toFixed === 'function' && typeof v !== 'number' ? v.toFixed() : String(v);
    case 'inteiro': return String(v);
    case 'data': return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
    case 'instante': return v instanceof Date ? v.toISOString() : String(v);
    default: return v;
  }
};

const PELO_BANCO = Object.freeze({ igual: 'equals', maior: 'gt', menor: 'lt', maior_igual: 'gte', menor_igual: 'lte' });

/** `a.b.c` + filtro → `{ a: { b: { c: filtro } } }` (relação para um registro). */
const aninhar = (caminho, filtro) => caminho.split('.').reduceRight((x, parte, i, todas) => ({ [parte]: i === todas.length - 1 ? x : { is: x } }), filtro);

/**
 * O que da condição o banco já pode cortar: regras de número e data com constante ou "hoje", e de opção e sim/não com
 * constante, ligadas por "e". O resto (texto, "ou", "nao", comparação entre campos) fica para o motor.
 */
const cortesDoBanco = (condicao, campos, hoje) => {
  if (!condicao) return [];
  if (Array.isArray(condicao.e)) return condicao.e.flatMap((c) => cortesDoBanco(c, campos, hoje));
  const campo = typeof condicao.campo === 'string' ? campos.get(condicao.campo) : null;
  if (!campo?.caminho || campo.ler) return [];
  const { valor } = condicao;
  if (campo.tipo === 'booleano') return condicao.op === 'igual' && typeof valor === 'boolean' ? [aninhar(campo.caminho, { equals: valor })] : [];
  if (campo.tipo === 'opcao' && !campo.converte) {
    const lista = condicao.op === 'igual' ? [valor] : condicao.op === 'em' ? valor : null;
    // O motor não diferencia maiúscula: o banco também não, senão cortaria a mais.
    return Array.isArray(lista) && lista.every((v) => typeof v === 'string') ? [aninhar(campo.caminho, { in: lista, mode: 'insensitive' })] : [];
  }
  if (!(campo.tipo === 'data' || ehNumerico(campo.tipo))) return [];
  const constante = (v) => {
    if (v && typeof v === 'object') return v.hoje === true && hoje ? somarDias(hoje, v.dias ?? 0) : null;
    return typeof v === 'string' || Number.isInteger(v) ? String(v) : null;
  };
  // A coluna de data pode guardar hora: compara por dia inteiro.
  const regra = (op, v) => {
    if (campo.tipo !== 'data') return { [PELO_BANCO[op]]: campo.tipo === 'inteiro' ? Number(v) : v };
    const dia = meiaNoite(v);
    const seguinte = meiaNoite(somarDias(v, 1));
    return { igual: { gte: dia, lt: seguinte }, maior: { gte: seguinte }, menor: { lt: dia }, maior_igual: { gte: dia }, menor_igual: { lt: seguinte } }[op];
  };
  if (condicao.op === 'entre' && Array.isArray(valor)) return ['maior_igual', 'menor_igual'].flatMap((op, i) => cortesDoBanco({ campo: condicao.campo, op, valor: valor[i] }, campos, hoje));
  const v = Object.hasOwn(PELO_BANCO, condicao.op) ? constante(valor) : null;
  // Inteiro com casas ou fora da faixa segura: o motor decide sozinho.
  if (v === null || (campo.tipo === 'inteiro' && !(/^-?\d{1,9}(\.0+)?$/.test(v)))) return [];
  return [aninhar(campo.caminho, regra(condicao.op, v))];
};

/**
 * Lê as linhas de uma fonte.
 * @param {Fonte} fonte
 * @param {{
 *   tx: any, clienteId: string, empresaId: string, campos: Iterable<string>, periodo?: { de: string|null, ate: string, campo?: string }|null,
 *   recorte?: Record<string, string>, condicao?: any, hoje?: string, limite?: number, registros?: string[]|null, com_id?: boolean, com_destino?: boolean,
 * }} pedido  `periodo.de` nulo = desde o começo; `periodo.campo`: outra data da fonte; `registros`: só estes; `com_id`: a linha leva `_id`, o id do registro; `com_destino`: leva `_abre`, o registro que a tela abre por ela
 * @returns {Promise<Array<Record<string, any>>>}
 */
export const lerFonte = async (fonte, { tx, clienteId, empresaId, campos, periodo = null, recorte = {}, condicao = null, hoje, limite = fonte.limite ?? LIMITE_LINHAS, registros = null, com_id = false, com_destino = false }) => {
  if (!clienteId || !empresaId) throw new ErroPlataforma('ESCOPO_AUSENTE', 'leitura sem cliente ou fazenda');
  const todos = new Map(fonte.campos.map((c) => [c.id, c]));
  const exigir = (id) => {
    const c = todos.get(id);
    if (!c) throw new ErroPlataforma('CAMPO_DESCONHECIDO', `campo desconhecido em ${fonte.id}: ${id}`);
    return c;
  };
  const dataDoPeriodo = periodo?.campo ?? fonte.data;
  if (periodo && (!dataDoPeriodo || !datasDaFonte(fonte).includes(dataDoPeriodo))) throw new ErroPlataforma('PERIODO_INVALIDO', `${fonte.id} não tem período${periodo.campo ? ` por ${periodo.campo}` : ''}`);
  if (registros && fonte.ler && !fonte.por_registro) throw new ErroPlataforma('REGISTRO_NAO_ACEITO', `${fonte.id} não tem registros próprios`);
  for (const id of Object.keys(recorte)) if (!exigir(id).cadastro) throw new ErroPlataforma('CAMPO_DESCONHECIDO', `${fonte.id} não recorta por ${id}`);

  // O que ler: o pedido, mais o que as contas, as unidades, as buscas e a condição usam.
  const ler = new Set();
  const incluir = (id) => {
    if (ler.has(id)) return;
    const c = exigir(id);
    ler.add(id);
    if (c.unidade_de) incluir(c.unidade_de);
    if (c.busca) incluir(c.busca.por);
    if (c.liga) incluir(c.liga.por);
    if (c.conta) citadosPor(c.conta).forEach(incluir);
  };
  for (const id of [...campos, ...citadosPor(condicao), ...Object.keys(recorte), ...(dataDoPeriodo ? [dataDoPeriodo] : [])]) incluir(id);
  const lidos = [...ler].map(exigir);
  const doMotor = camposDoMotor(fonte.campos);
  // Conta inteira, sem arredondar linha a linha: `casas` é de quem mostra, e o total bate com o da tela oficial.
  const contas = lidos.filter((c) => c.conta).map((c) => ({ id: c.id, calcular: compilarFormula(c.conta, { campos: doMotor }, { hoje }) }));
  const serve = condicao ? compilarCondicao(condicao, { campos: doMotor }, { hoje }) : () => true;

  /** @type {Array<Record<string, any>>} */
  const linhas = [];
  let vistas = 0;
  const receber = (linha) => {
    vistas += 1;
    if (vistas > limite) throw grandeDemais(fonte.nome, limite);
    for (const c of contas) linha[c.id] = c.calcular(linha).valor;
    if (serve(linha)) linhas.push(linha);
  };

  // De outra fonte, por registro: uma leitura por ligação e por lote de linhas, com o que já veio guardado.
  /** @type {Array<{ por: string, fonte: Fonte, campos: Array<{ id: string, campo: string }>, achados: Map<string, any> }>} */
  const ligacoes = [];
  for (const { id, liga } of lidos) {
    if (!liga) continue;
    let l = ligacoes.find((x) => x.por === liga.por && x.fonte === liga.fonte);
    if (!l) ligacoes.push(l = { por: liga.por, fonte: liga.fonte, campos: [], achados: new Map() });
    l.campos.push({ id, campo: liga.campo });
  }
  const trazerLigados = async (/** @type {Array<Record<string, any>>} */ lote) => {
    for (const l of ligacoes) {
      const faltam = [...new Set(lote.map((x) => x[l.por]).filter((id) => id && !l.achados.has(id)))];
      if (faltam.length) for (const r of await lerFonte(l.fonte, { tx, clienteId, empresaId, campos: l.campos.map((c) => c.campo), hoje, registros: faltam, com_id: true })) l.achados.set(r._id, r);
      for (const x of lote) for (const c of l.campos) x[c.id] = l.achados.get(x[l.por])?.[c.campo] ?? null;
    }
  };

  if (fonte.ler) {
    const proprios = lidos.filter((c) => !c.conta && !c.liga);
    const brutas = await fonte.ler({
      tx, clienteId, empresaId, periodo: /** @type {any} */ (periodo), recorte, hoje: /** @type {string} */ (hoje), limite: limite + 1, ...(registros ? { registros } : {}),
      condicao, campos: new Set(proprios.flatMap((c) => [c.id, ...(c.caminho ? [c.caminho] : [])])),
    });
    for (let i = 0; i < brutas.length; i += PAGINA) {
      const lote = brutas.slice(i, i + PAGINA).map((r) => Object.fromEntries([...(com_id ? [['_id', r._id], ...(r._registro ? [['_registro', r._registro]] : [])] : []), ...(com_destino && (r._registro ?? r._id) ? [['_abre', { ...(fonte.registro ? { tipo: fonte.registro } : {}), id: r._registro ?? r._id, ...(r._numero ? { numero: r._numero } : {}) }]] : []), ...proprios.map((c) => [c.id, c.ler ? c.ler(r[/** @type {string} */ (c.caminho)]) : valorDoBanco(c, r[c.id])])]));
      if (ligacoes.length) await trazerLigados(lote);
      lote.forEach(receber);
    }
    return linhas;
  }

  const select = { id: true };
  const pedirColuna = (caminho) => {
    const partes = caminho.split('.');
    let nivel = /** @type {any} */ (select);
    for (const p of partes.slice(0, -1)) nivel = (nivel[p] ??= { select: {} }).select;
    nivel[partes[partes.length - 1]] = true;
  };
  // A busca com segunda opção traz a coluna da própria linha, que só fica se a busca não achar nada.
  const deColuna = lidos.flatMap((c) => { const de = c.caminho ?? (c.busca ? c.senao : null); return de ? [{ campo: c, partes: de.split('.') }] : []; });
  deColuna.forEach(({ campo, partes }) => { pedirColuna(partes.join('.')); if (campo.senao) pedirColuna(campo.senao); });
  const doRegistro = fonte.abre?.id ?? 'id';
  const porOnde = Object.fromEntries(['numero', 'titulo'].flatMap((k) => { const c = fonte.abre?.[/** @type {'numero'|'titulo'} */ (k)]; return c ? [[k, c]] : []; }));
  /** A tela dele só mostra os ativos: o inativo não se abre. */
  const soSe = fonte.abre?.so_se;
  if (com_destino) for (const c of [doRegistro, ...Object.values(porOnde), ...(soSe ? [soSe[0]] : [])]) pedirColuna(c);
  const naLinha = (r, partes) => partes.reduce((o, p) => o?.[p], r);
  const destino = (r) => { const id = naLinha(r, doRegistro.split('.')); return id && (!soSe || naLinha(r, soSe[0].split('.')) === soSe[1]) ? { tipo: fonte.abre?.tipo ?? fonte.modelo, id, ...Object.fromEntries(Object.entries(porOnde).map(([k, c]) => [k, naLinha(r, c.split('.')) ?? null])) } : null; };
  const deBusca = lidos.filter((c) => c.busca).map((c) => ({ campo: c, ...(/** @type {NonNullable<CampoDaFonte['busca']>} */ (c.busca)), achados: new Map() }));

  const colunaDoPeriodo = dataDoPeriodo ? /** @type {string} */ (exigir(dataDoPeriodo).caminho) : '';
  const where = {
    AND: [
      { cliente_id: clienteId, empresa_id: empresaId, ...(registros ? { id: { in: registros } } : {}) },
      ...(fonte.filtro_base ? [structuredClone(fonte.filtro_base)] : []),
      ...(periodo ? [aninhar(colunaDoPeriodo, { ...(periodo.de ? { gte: meiaNoite(periodo.de) } : {}), lt: meiaNoite(somarDias(periodo.ate, 1)) })] : []),
      ...Object.entries(recorte).map(([id, v]) => aninhar(/** @type {string} */ (exigir(id).caminho), v)),
      ...cortesDoBanco(condicao, todos, hoje),
    ],
  };
  const tabela = (modelo) => tx[`${modelo[0].toLowerCase()}${modelo.slice(1)}`];

  for (let depois = null; ;) {
    const pagina = await tabela(fonte.modelo).findMany({ where, select, orderBy: { id: 'asc' }, take: PAGINA, ...(depois ? { cursor: { id: depois }, skip: 1 } : {}) });
    const prontas = pagina.map((r) => Object.fromEntries([...(com_id ? [['_id', r.id]] : []), ...(com_destino ? [['_abre', destino(r)]] : []), ...deColuna.map(({ campo, partes }) => [campo.id, campo.ler ? campo.ler(naLinha(r, partes)) : valorDoBanco(campo, naLinha(r, partes) ?? (campo.senao ? naLinha(r, campo.senao.split('.')) : null))])]));
    for (const b of deBusca) {
      const faltam = [...new Set(prontas.map((l) => l[b.por]).filter((id) => id && !b.achados.has(id)))];
      if (faltam.length) {
        const achados = await tabela(b.modelo).findMany({ where: { cliente_id: clienteId, id: { in: faltam } }, select: { id: true, [b.caminho]: true } });
        achados.forEach((a) => b.achados.set(a.id, valorDoBanco(b.campo, a[b.caminho])));
      }
      for (const l of prontas) l[b.campo.id] = b.achados.get(l[b.por]) ?? l[b.campo.id] ?? null;
    }
    if (ligacoes.length) await trazerLigados(prontas);
    prontas.forEach(receber);
    if (pagina.length < PAGINA) return linhas;
    depois = pagina[pagina.length - 1].id;
  }
};
