/**
 * MAK IA — quem é, no cadastro, cada nome que o papel traz (D-PROD-757). Vale para qualquer módulo: o que se procura, em que
 * tabela, por qual código e por qual nome vem do `leitor` que o módulo declara no catálogo (`cadastros` ou `conversa.procuras`).
 *
 * Só se diz "é este" com prova: o código impresso (CNPJ, código de barras) ou o nome igual, de um registro só. Parecido,
 * repetido ou desativado vai para a pessoa escolher. O que não existe é dito; nada é criado aqui.
 */
import { AppError } from '../../../shared/errors/AppError.js';
import { getPrismaClient } from '../../../database/prismaClient.js';
import { CATALOGO, operacaoPermitida } from '../../../catalogoSistema/catalogoSistema.js';
import { SELECT_CONVERSOES, listarConversoesPublicas, resolverUnidade, unidadeEstoqueEfetiva } from '../../produtos/produtoUnidadesConversao.js';
import { formaDoNome, melhoresNomes } from '../assistenteNomes.js';

const TETO_DE_NOMES = 20_000;
const MAX_OPCOES = 5;
/** Como a nota escreve a unidade → como o cadastro costuma escrever. Só vale se o produto tiver a unidade. */
const OUTRO_JEITO = Object.freeze(/** @type {Record<string, string[]>} */ ({
  SC: ['SACO'], SACA: ['SACO', 'SC'], SCS: ['SACO', 'SC'], SACO: ['SC'], KGS: ['KG'], KILO: ['KG'], QUILO: ['KG'], LT: ['L'], LTS: ['L'], LITRO: ['L'], LITROS: ['L'],
  UND: ['UN'], UNID: ['UN'], UNI: ['UN'], PC: ['UN'], PCA: ['UN'], CXS: ['CX'], CAIXA: ['CX'], TON: ['T'], TN: ['T'],
}));

/** Quem tem leitor, e o leitor de cada campo de id. */
const PROCURAVEIS = [...CATALOGO.cadastros.filter((c) => c.leitor), ...CATALOGO.modulos.flatMap((m) => m.conversa?.procuras ?? [])];
const POR_CAMPO = new Map(PROCURAVEIS.flatMap((c) => [c.leitor.campo, ...(c.leitor.tambem ?? [])].map((campo) => [campo, c])));

const comparavel = (/** @type {unknown} */ v) => String(v ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase().replace(/^0+/, '');
/** O mesmo código com e sem zeros à esquerda: a nota completa o código de barras até 14 casas. @param {string} codigo */
const jeitosDoCodigo = (codigo) => { const c = comparavel(codigo); return [...new Set([codigo, codigo.toUpperCase(), c, ...[8, 11, 12, 13, 14].filter((n) => c.length < n).map((n) => c.padStart(n, '0'))])]; };

/** Os nomes de cadastro que a leitura trouxe, juntos quando se repetem. @param {any} valores @param {Record<string, string>} codigos @param {string} [base] @returns {Array<{ campo: string, onde: string, nome: string, codigo: string|null, unidade: string|null }>} */
const procurados = (valores, codigos, base = '') => Object.entries(valores ?? {}).flatMap(([k, v]) => {
  const onde = base + k;
  if (Array.isArray(v)) return v.flatMap((l, i) => procurados(l, codigos, `${onde}[${i + 1}].`));
  if (v && typeof v === 'object') return procurados(v, codigos, `${onde}.`);
  return POR_CAMPO.has(k) && typeof v === 'string' && v.trim() ? [{ campo: k, onde, nome: v.trim(), codigo: codigos[onde] ?? null, unidade: typeof valores.unidade === 'string' ? valores.unidade : null }] : [];
});

/** A unidade impressa serve para este produto? Quem decide é a regra do cadastro de unidades. @param {any} produto @param {string} impressa */
const conferirUnidade = (produto, impressa) => {
  const dita = impressa.trim().toUpperCase().replace(/\.$/, '');
  const serve = (/** @type {string} */ u) => { try { resolverUnidade(produto, u, { uso: 'compra', erro: (/** @type {string} */ _r, /** @type {string} */ m) => new Error(m) }); return true; } catch { return false; } };
  const usar = [dita, ...(OUTRO_JEITO[dita] ?? [])].find(serve);
  const aceitas = [unidadeEstoqueEfetiva(produto), ...listarConversoesPublicas(produto).filter((c) => c.ativa && c.uso_compra !== false).map((c) => c.sigla), ...['SACO'].filter(serve)];
  return usar ? { impressa, usar } : { impressa, usar: null, aceitas: [...new Set(aceitas)] };
};

/** @typedef {{ clienteId: string, empresaId: string }} Onde */

/** Todos os registros de um cadastro nesta fazenda, só o que se compara. @param {any} leitor @param {Onde} onde */
const lerCadastro = async (leitor, { clienteId, empresaId }) => {
  const colunas = [leitor.nome, ...(leitor.outros_nomes ?? []), ...(leitor.codigos ?? []), ...(leitor.ativo ? [leitor.ativo] : [])];
  const linhas = await /** @type {any} */ (getPrismaClient())[leitor.modelo].findMany({
    where: { cliente_id: clienteId, ...(leitor.por_empresa ? { empresa_id: empresaId } : {}) }, select: { id: true, ...Object.fromEntries(colunas.map((c) => [c, true])) }, orderBy: { id: 'asc' }, take: TETO_DE_NOMES + 1,
  });
  // Lista cortada poderia dizer "não existe" de quem existe.
  if (linhas.length > TETO_DE_NOMES) throw new AppError('ASSISTENTE_INDISPONIVEL', 'o cadastro é grande demais para conferir pelo documento');
  return linhas.map((/** @type {any} */ l) => ({ id: l.id, nome: String(l[leitor.nome]), nomes: [l[leitor.nome], ...(leitor.outros_nomes ?? []).map((/** @type {string} */ c) => l[c])].filter(Boolean).map(String), codigos: (leitor.codigos ?? []).map((/** @type {string} */ c) => l[c]).filter(Boolean).map(String), ativo: leitor.ativo ? l[leitor.ativo] !== false : true }));
};
/** @typedef {Awaited<ReturnType<typeof lerCadastro>>[number]} Registro */

const mostrar = (/** @type {Registro} */ r) => ({ id: r.id, nome: r.nome, ...(r.codigos[0] ? { codigo: r.codigos[0] } : {}), ...(r.ativo ? {} : { desativado: true }) });

/** @param {readonly Registro[]} todos @param {string} nome @param {string|null} codigo */
export const quemE = (todos, nome, codigo) => {
  const ditos = codigo ? jeitosDoCodigo(codigo) : [];
  const doCodigo = ditos.length ? todos.filter((r) => r.codigos.some((c) => ditos.includes(c) || comparavel(c) === comparavel(codigo))) : [];
  const vivos = doCodigo.filter((r) => r.ativo);
  if (vivos.length === 1) return { situacao: 'achado', por: 'codigo', ...mostrar(vivos[0]) };
  if (vivos.length > 1) return { situacao: 'repetido', opcoes: vivos.slice(0, MAX_OPCOES).map(mostrar) };
  if (doCodigo.length) return { situacao: 'desativado', opcoes: doCodigo.slice(0, MAX_OPCOES).map(mostrar) };

  const forma = formaDoNome(nome);
  const iguais = todos.filter((r) => r.nomes.some((n) => formaDoNome(n) === forma));
  const ativos = iguais.filter((r) => r.ativo);
  if (ativos.length === 1) {
    // Mesmo nome e outro código: pode ser outra pessoa ou outra embalagem. Quem diz é a pessoa.
    const outroCodigo = Boolean(codigo) && ativos[0].codigos.length > 0;
    return outroCodigo ? { situacao: 'parecidos', motivo: 'mesmo_nome_outro_codigo', opcoes: ativos.map(mostrar) } : { situacao: 'achado', por: 'nome', ...mostrar(ativos[0]) };
  }
  if (ativos.length > 1) return { situacao: 'repetido', opcoes: ativos.slice(0, MAX_OPCOES).map(mostrar) };
  if (iguais.length) return { situacao: 'desativado', opcoes: iguais.slice(0, MAX_OPCOES).map(mostrar) };
  const parecidos = melhoresNomes(nome, todos.filter((r) => r.ativo).flatMap((r) => r.nomes.map((n) => ({ ...r, nome: n, cadastro: r })))).map((x) => x.cadastro);
  const unicos = [...new Map(parecidos.map((r) => [r.id, r])).values()];
  return unicos.length ? { situacao: 'parecidos', motivo: 'nome_parecido', opcoes: unicos.slice(0, MAX_OPCOES).map(mostrar) } : { situacao: 'nao_existe' };
};

/**
 * Procura no cadastro tudo que a leitura cita. É conta de agora: o cadastro muda, e a leitura guardada não.
 * @param {{ valores: any, codigos: Record<string, string> }} leitura @param {Onde} onde @param {any} autorizacao de quem pergunta
 */
export const acharCadastros = async (leitura, onde, autorizacao) => {
  const lista = procurados(leitura.valores, leitura.codigos ?? {});
  /** @type {Map<string, any[]>} */
  const porCadastro = new Map();
  for (const p of lista) { const { id } = POR_CAMPO.get(p.campo); porCadastro.set(id, [...(porCadastro.get(id) ?? []), p]); }
  const saida = [];
  for (const [id, pedidos] of porCadastro) {
    const cadastro = /** @type {any} */ (PROCURAVEIS.find((c) => c.id === id));
    const todos = await lerCadastro(cadastro.leitor, onde);
    // Quem pode criar o que falta; sem permissão, a conversa diz quem procurar em vez de oferecer.
    const criar = CATALOGO.operacoes.find((op) => op.recibo?.campo === 'id' && op.recibo.tipo_operacao === cadastro.entidade);
    const podeCriar = Boolean(criar && operacaoPermitida(autorizacao, criar));
    /** @type {Map<string, any>} */
    const juntos = new Map();
    for (const p of pedidos) {
      const chave = `${formaDoNome(p.nome)}|${p.codigo ?? ''}`;
      const ja = juntos.get(chave);
      if (ja) { ja.onde.push(p.onde); ja.unidades.push(p.unidade); continue; }
      const r = quemE(todos, p.nome, p.codigo);
      juntos.set(chave, { onde: [p.onde], cadastro: id, impresso: p.nome, ...(p.codigo ? { codigo_impresso: p.codigo } : {}), ...r, ...(r.situacao === 'nao_existe' ? { criar: podeCriar ? criar?.id : null } : {}), unidades: [p.unidade] });
    }
    const achados = cadastro.leitor.unidades ? [...juntos.values()].filter((x) => x.situacao === 'achado').map((x) => x.id) : [];
    const produtos = achados.length ? await getPrismaClient().produto.findMany({ where: { cliente_id: onde.clienteId, empresa_id: onde.empresaId, id: { in: achados } }, select: { id: true, unidade_principal_estoque: true, peso_por_saco_kg: true, unidadesConversao: SELECT_CONVERSOES } }) : [];
    for (const { unidades, ...x } of juntos.values()) {
      const produto = produtos.find((p) => p.id === x.id);
      const ditas = [...new Set(unidades.filter(Boolean))];
      saida.push({ ...x, ...(produto && ditas.length ? { unidades: ditas.map((u) => conferirUnidade(produto, u)) } : {}) });
    }
  }
  return saida;
};

/** Tudo resolvido? O que não está, a pessoa responde antes de preparar. @param {readonly any[]} cadastros */
export const pendencias = (cadastros) => cadastros.filter((c) => c.situacao !== 'achado' || c.unidades?.some((/** @type {any} */ u) => !u.usar)).length;
