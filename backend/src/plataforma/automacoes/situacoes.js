/**
 * Automação — do banco às situações: lê o que a regra manda olhar, com a permissão de quem a criou, e aplica a condição.
 * Só leitura. Usam a rodada de verdade e a simulação, para as duas darem a mesma resposta.
 */
import { ErroPlataforma, unidadeCanonica } from '../../../../compartilhado/plataforma/index.js';
import { camposDaFonteUsados, conferirAutomacao, encontrar } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { lerFonte } from '../catalogoDados/leitorFonte.js';
import { calcularIndicadores } from '../indicadores/calcularIndicadores.js';

/** Situações ao mesmo tempo numa regra: acima disso, a condição está larga demais para servir de aviso. */
export const LIMITE_DE_SITUACOES = 1000;

/** @typedef {{ id: string, tipo: string, entidade_id: string, ocorrido_em: string }} Fato */

/** A regra ainda vale para quem a criou? Sem permissão, ou citando o que não existe mais, não roda. @param {any} doc @param {any} existe */
export const exigirQueValha = (doc, existe) => {
  const { ok, problemas } = conferirAutomacao(doc, { existe });
  if (!ok) throw new ErroPlataforma('REGRA_NAO_VALE', problemas[0].mensagem, problemas[0].caminho);
};

/** @param {Fato[]} fatos @param {any} existe */
const resumoDosFatos = (fatos, existe) => {
  /** @type {Map<string, number>} */
  const por = new Map();
  for (const f of fatos) por.set(f.tipo, (por.get(f.tipo) ?? 0) + 1);
  return [...por].map(([tipo, n]) => `${(existe.fatos[tipo]?.nome ?? tipo).replace(/\.$/, '')}: ${n}`).join('; ');
};

/**
 * @param {{ doc: any, existe: any, porta: any, pessoa: any, f: { tx: any, empresaId: string, hoje: string, moeda: string }, fatos?: Fato[], hoje?: string }} p  `hoje`: outro dia, na simulação
 * @returns {Promise<{ situacoes: import('../../../../compartilhado/plataforma/automacoes/avaliar.js').Situacao[], moeda: string }>}
 */
export const lerSituacoes = async ({ doc, existe, porta, pessoa, f, fatos = [], hoje = f.hoje }) => {
  const { olhar } = doc;
  const { catalogo, indicadores } = porta.oQueExiste();
  const achar = (/** @type {any[]} */ linhas) => {
    const situacoes = encontrar(doc, linhas, { existe, hoje });
    if (situacoes.length > LIMITE_DE_SITUACOES) throw new ErroPlataforma('CONDICAO_LARGA', `${situacoes.length} registros ao mesmo tempo; aperte a condição (até ${LIMITE_DE_SITUACOES})`);
    return situacoes;
  };
  if (!olhar) {
    if (!fatos.length) return { situacoes: [], moeda: f.moeda };
    return { moeda: f.moeda, situacoes: [{ chave: fatos[fatos.length - 1].id, registro_id: null, valores: { fatos: resumoDosFatos(fatos, existe), quantos: String(fatos.length) } }] };
  }
  if (olhar.indicador) {
    const i = /** @type {any} */ ((await calcularIndicadores({
      ...f, hoje, catalogo, indicadores, clienteId: pessoa.clienteId, permite: pessoa.permite, casasDaMoeda: porta.casasDaMoeda,
      ids: [olhar.indicador], periodo: olhar.periodo ?? null, comparar: 'periodo_anterior', recorte: olhar.recorte ?? {}, parametros: {},
    })).indicadores[0]);
    if (i.situacao === 'SEM_PERMISSAO') throw new ErroPlataforma('REGRA_NAO_VALE', `sem permissão para ver "${i.nome}"`);
    if (i.situacao !== 'OK' && i.motivo !== 'SEM_DADOS' && i.motivo !== 'VALOR_AUSENTE' && i.motivo !== 'DIVISAO_POR_ZERO') throw new ErroPlataforma(i.motivo, `"${i.nome}" não pôde ser calculado`);
    return {
      moeda: i.moeda ?? f.moeda,
      situacoes: achar([{ _id: 'indicador', valor: i.valor, anterior: i.comparacao?.valor ?? null, variacao: i.comparacao?.variacao_percentual ?? null, de: i.periodo?.de ?? null, ate: i.periodo?.ate ?? null }]).map((s) => ({ ...s, registro_id: null })),
    };
  }
  const fonte = catalogo.get(olhar.fonte);
  const registros = olhar.so_do_fato ? [...new Set(fatos.map((x) => x.entidade_id))] : null;
  if (registros && !registros.length) return { situacoes: [], moeda: f.moeda };
  const linhas = await lerFonte(fonte, {
    tx: f.tx, clienteId: pessoa.clienteId, empresaId: f.empresaId, hoje, registros, com_id: Boolean(fonte.modelo),
    campos: [...camposDaFonteUsados(doc, existe), ...(fonte.chave ?? [])], periodo: olhar.periodo ? porta.periodo(olhar.periodo, hoje) : null, recorte: olhar.recorte ?? {},
    condicao: olhar.agrupar ? null : doc.se ?? null,
  });
  return { situacoes: achar(linhas), moeda: f.moeda };
};

/** A unidade que acompanha um número no texto do aviso. @param {any} campo @param {Record<string, any>} linha */
export const unidadeDoValor = (campo, linha) => (campo.unidade_de ? linha[campo.unidade_de] ?? '' : campo.unidade ?? unidadeCanonica(campo.grandeza ?? {}) ?? '');
