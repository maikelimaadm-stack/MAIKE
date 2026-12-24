/**
 * Automação — do banco às situações: lê o que a regra manda olhar, com a permissão de quem a criou, e aplica a condição.
 * Só leitura. Usam a rodada de verdade e a simulação, para as duas darem a mesma resposta.
 */
import { ErroPlataforma, unidadeCanonica } from '../../../../compartilhado/plataforma/index.js';
import { camposDaFonteUsados, citaAMeta, conferirAutomacao, encontrar } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { metaEscrita } from '../../../../compartilhado/plataforma/relatorios/index.js';
import { lerFonte } from '../catalogoDados/leitorFonte.js';
import { calcularIndicadores } from '../indicadores/calcularIndicadores.js';

/** Situações ao mesmo tempo numa regra: acima disso, a condição está larga demais para servir de aviso. */
export const LIMITE_DE_SITUACOES = 1000;

/** Períodos que se fecham e dão lugar a outro. A mesma condição num mês novo é notícia nova; nos que andam um dia por vez, não. */
const FECHADOS = Object.freeze(['ontem', 'mes_anterior', 'ano_anterior']);
/** Os que ainda estão correndo: o fim anda todo dia, e quem diz que é outro mês é o começo (D-PROD-856). */
const CORRENDO = Object.freeze(['hoje', 'mes_atual', 'mes_ate_hoje', 'ano_atual', 'ano_ate_hoje']);

/** @typedef {{ id: string, tipo: string, entidade_id: string, ocorrido_em: string }} Fato */

/** A regra ainda vale para quem a criou? Sem permissão, ou citando o que não existe mais, não roda. @param {any} doc @param {any} existe */
export const exigirQueValha = (doc, existe) => {
  const { ok, problemas } = conferirAutomacao(doc, { existe, publicado: true });
  // O código do módulo não diz nada a quem lê o aviso de que ela parou.
  if (!ok) throw new ErroPlataforma('REGRA_NAO_VALE', problemas[0].mensagem.replace(/: studio\.\S+$/, ': um módulo criado que saiu de uso'), problemas[0].caminho);
};

/** De que dados a regra parte: é o que decide quem vê o que ela deixa. @param {any} doc @param {any} porta @param {any} pessoa @returns {string} */
export const origemDaRegra = (doc, porta, pessoa) => (!doc.olhar ? porta.ORIGEM_FATOS : doc.olhar.fonte ?? porta.origemDoIndicador(porta.oQueExiste(pessoa).indicadores.get(doc.olhar.indicador)));

/** @param {Fato[]} fatos @param {any} existe */
const resumoDosFatos = (fatos, existe) => {
  /** @type {Map<string, number>} */
  const por = new Map();
  for (const f of fatos) por.set(f.tipo, (por.get(f.tipo) ?? 0) + 1);
  return [...por].map(([tipo, n]) => `${(existe.fatos[tipo]?.nome ?? tipo).replace(/\.$/, '')}: ${n}`).join('; ');
};

/** Só os fatos: uma situação por módulo, para cada aviso chegar a quem vê aquele módulo. @param {Fato[]} fatos @param {any} existe */
const porModulo = (fatos, existe) => {
  /** @type {Map<string, Fato[]>} */
  const grupos = new Map();
  for (const f of fatos) { const m = existe.fatos[f.tipo]?.modulo ?? ''; const g = grupos.get(m); if (g) g.push(f); else grupos.set(m, [f]); }
  return [...grupos].map(([modulo, dele]) => ({ modulo, tipos: [...new Set(dele.map((f) => f.tipo))].sort(), linha: { _id: dele[dele.length - 1].id, fatos: resumoDosFatos(dele, existe), quantos: String(dele.length) } }));
};

/**
 * Somando o que há agora, o que acabou também é resposta: sem linha, o grupo sumia, e o tanque vazio dava o aviso por resolvido
 * (D-PROD-856). Só entra o grupo que não tem linha nenhuma, e só na soma, que é zero.
 * @param {any} fonte @param {{ campos: string[], contas: any[] }} agrupar @param {any[]} linhas @param {any} pedido
 */
const osZerados = async (fonte, { campos, contas }, linhas, pedido) => {
  const { zerados } = fonte;
  if (!zerados || !campos.length || !campos.every((c) => zerados.campos.includes(c)) || !contas.every((c) => c.conta === 'soma')) return [];
  const registros = await zerados.quais(pedido);
  if (!registros.length) return [];
  const chave = (/** @type {any} */ l) => JSON.stringify(campos.map((c) => l[c] ?? null)).toLocaleLowerCase('pt-BR');
  const tem = new Set(linhas.map(chave));
  return (await lerFonte({ ...fonte, filtro_base: zerados.filtro }, { ...pedido, registros })).filter((/** @type {any} */ l) => !tem.has(chave(l)));
};

/** @typedef {import('../../../../compartilhado/plataforma/automacoes/avaliar.js').Situacao & { modulo?: string, tipos?: string[] }} SituacaoLida */
/**
 * `dosFatos`: as situações de uma parte dos fatos já lidos, sem voltar ao banco (só na regra que olha o próprio fato).
 * @param {{ doc: any, existe: any, porta: any, pessoa: any, f: { tx: any, empresaId: string, hoje: string, hora?: number, moeda: string }, fatos?: Fato[], hoje?: string, sem_limite?: boolean }} p  `hoje`: outro dia, na simulação ou na rodada atrasada; `sem_limite`: quem chama vai olhar por partes
 * @returns {Promise<{ situacoes: SituacaoLida[], moeda: string, dosFatos: (fatos: Fato[]) => SituacaoLida[] }>}
 */
export const lerSituacoes = async ({ doc, existe, porta, pessoa, f, fatos = [], hoje = f.hoje, sem_limite = false }) => {
  const { olhar } = doc;
  const { catalogo, indicadores } = porta.oQueExiste(pessoa);
  const tipoDoPeriodo = olhar?.periodo?.tipo;
  const muda = [...FECHADOS, ...CORRENDO].includes(tipoDoPeriodo) ? porta.periodo(olhar.periodo, hoje) : null;
  const doPeriodo = !muda ? '' : FECHADOS.includes(tipoDoPeriodo) ? `@${muda.de}|${muda.ate}` : `@${muda.de}`;
  const fonte = catalogo.get(olhar?.fonte);
  /** O código de quem o grupo mostra pelo nome: trocar o nome do produto não faz dele outro caso. @type {Record<string, string>} */
  const codigos = Object.fromEntries((olhar?.agrupar?.campos ?? []).filter((/** @type {string} */ c) => fonte?.campos.some((/** @type {any} */ x) => x.id === `${c}_id`)).map((/** @type {string} */ c) => [c, `${c}_id`]));
  const achar = (/** @type {any[]} */ linhas) => {
    const situacoes = encontrar(doc, linhas, { existe, hoje, codigos }).map((s) => (s.registro_id === null || s.registro_id === 'indicador' ? { ...s, chave: `${s.chave}${doPeriodo}` } : s));
    if (!sem_limite && situacoes.length > LIMITE_DE_SITUACOES) throw new ErroPlataforma('CONDICAO_LARGA', `${situacoes.length} registros ao mesmo tempo; aperte a condição (até ${LIMITE_DE_SITUACOES})`);
    return situacoes;
  };
  const tudo = (/** @type {SituacaoLida[]} */ situacoes, moeda = f.moeda) => ({ situacoes, moeda, dosFatos: () => situacoes });
  if (!olhar && doc.quando?.tipo === 'horario') return tudo(achar([{ _id: `dia:${hoje}:${f.hora ?? ''}`, dia: hoje }]).map((s) => ({ ...s, modulo: 'automacoes', tipos: [], registro_id: null })));
  if (!olhar) {
    const dosFatos = (/** @type {Fato[]} */ lista) => porModulo(lista, existe).flatMap(({ linha, ...m }) => achar([linha]).map((s) => ({ ...s, ...m, registro_id: null })));
    return { moeda: f.moeda, situacoes: dosFatos(fatos), dosFatos };
  }
  if (olhar.indicador) {
    const i = /** @type {any} */ ((await calcularIndicadores({
      ...f, hoje, catalogo, indicadores, clienteId: pessoa.clienteId, permite: pessoa.permite, casasDaMoeda: porta.casasDaMoeda,
      ids: [olhar.indicador], periodo: olhar.periodo ?? null, comparar: 'periodo_anterior', recorte: olhar.recorte ?? {}, parametros: {},
    })).indicadores[0]);
    if (i.situacao === 'SEM_PERMISSAO') throw new ErroPlataforma('REGRA_NAO_VALE', `sem permissão para ver "${i.nome}"`);
    if (i.situacao !== 'OK' && i.motivo !== 'SEM_DADOS' && i.motivo !== 'VALOR_AUSENTE' && i.motivo !== 'DIVISAO_POR_ZERO') throw new ErroPlataforma(i.motivo, `"${i.nome}" não pôde ser calculado`);
    if (indicadores.get(olhar.indicador)?.objetivo && !metaEscrita(i) && citaAMeta(doc)) throw new ErroPlataforma('REGRA_NAO_VALE', `"${i.nome}" saiu em outra moeda, e a meta não vale para ele`);
    return tudo(
      achar([{ _id: 'indicador', valor: i.valor, anterior: i.comparacao?.valor ?? null, variacao: i.comparacao?.variacao_percentual ?? null, de: i.periodo?.de ?? null, ate: i.periodo?.ate ?? null, meta: metaEscrita(i)?.valor ?? null }]).map((s) => ({ ...s, registro_id: null })),
      i.moeda ?? f.moeda,
    );
  }
  const registros = olhar.so_do_fato ? [...new Set(fatos.map((x) => x.entidade_id))] : null;
  if (registros && !registros.length) return tudo([]);
  const pedido = {
    tx: f.tx, clienteId: pessoa.clienteId, empresaId: f.empresaId, hoje, registros, com_id: Boolean(fonte.modelo || registros), com_destino: Boolean(fonte.abre || (fonte.por_registro && fonte.registro)),
    campos: [...camposDaFonteUsados(doc, existe), ...(fonte.chave ?? []), ...Object.values(codigos)], periodo: olhar.periodo ? { ...porta.periodo(olhar.periodo, hoje), ...(olhar.periodo.campo ? { campo: olhar.periodo.campo } : {}) } : null, recorte: olhar.recorte ?? {},
    condicao: olhar.agrupar ? null : doc.se ?? null,
  };
  const linhas = await lerFonte(fonte, pedido);
  if (!registros && olhar.agrupar) linhas.push(...await osZerados(fonte, olhar.agrupar, linhas, pedido));
  if (!registros) return tudo(achar(linhas));
  const dosFatos = (/** @type {Fato[]} */ lista) => { const ids = new Set(lista.map((x) => x.entidade_id)); return achar(linhas.filter((/** @type {any} */ l) => ids.has(l._registro ?? l._id))); };
  return { moeda: f.moeda, situacoes: dosFatos(fatos), dosFatos };
};

/** A unidade que acompanha um número no texto do aviso. @param {any} campo @param {Record<string, any>} linha */
export const unidadeDoValor = (campo, linha) => (campo.unidade_de ? linha[campo.unidade_de] ?? '' : campo.unidade ?? unidadeCanonica(campo.grandeza ?? {}) ?? '');
