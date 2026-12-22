/**
 * EST-R — a reconciliação do estoque físico (`estoqueFisico/reconciliacaoEstoque.js`) dentro do diagnóstico (D-PROD-702).
 * Só traduz: quem confere saldo, lote, fatia, par de estorno e transferência continua sendo ela, com a mesma varredura
 * limitada, o mesmo cursor e as mesmas classes. Achado: `EST-R-<REGRA>`.
 *
 * A reconciliação corta a LISTA pelo limite sem deixar continuar de onde cortou. Aqui, quando isso acontece, o mesmo
 * trecho é lido de novo em página pequena (no máximo metade do limite em linhas), que cabe inteira. Só um produto que
 * sozinho passa do limite sai cortado, e isso é dito em `parcial`.
 */
import { lerReconciliacao, LIMITE_MAXIMO } from '../../estoqueFisico/reconciliacaoEstoque.js';

/** DIVERGENCIA_REAL que quer dizer saldo errado; as outras são de vínculo ou de número. */
const CRITICAS = new Set(['cache_negativo', 'cache_diverge', 'saldo_negativo', 'razao_diverge', 'fora_da_faixa', 'consumo_nao_explicado']);
const MEDIAS = new Set(['numero_provisorio', 'disponivel_zerado']);
const ENTIDADES = Object.freeze({ produto: 'Produto', local: 'Produto', lote: 'EstoqueLoteNota', movimento: 'MovimentacaoEstoque' });

/** @param {{ classe: string, regra: string }} a @returns {import('../catalogoRegras.js').Gravidade} */
const gravidadeDe = (a) => {
  if (a.classe !== 'DIVERGENCIA_REAL') return 'INFORMATIVA';
  return CRITICAS.has(a.regra) ? 'CRITICA' : MEDIAS.has(a.regra) ? 'MEDIA' : 'ALTA';
};

/** @param {any} a achado da reconciliação @returns {import('../catalogoRegras.js').AchadoDaUnidade} */
const traduzir = (a) => ({
  codigo: `EST-R-${String(a.regra).toUpperCase()}`,
  empresa_id: a.chave.empresa_id ?? null,
  entidade: ENTIDADES[/** @type {keyof typeof ENTIDADES} */ (a.nivel)],
  registro_id: a.chave.movimento_id ?? a.chave.lote_id ?? a.chave.produto_id ?? null,
  motivo: a.regra,
  gravidade: gravidadeDe(a),
  certeza: a.classe === 'DIVERGENCIA_REAL' ? 'divergencia' : 'legado',
  esperado: { quantidade: a.esperado },
  encontrado: { quantidade: a.observado, diferenca: a.diferenca, nivel: a.nivel, produto_id: a.chave.produto_id ?? null, local_estoque_id: a.chave.local_estoque_id ?? null, ...(a.evidencias.length ? { evidencias: a.evidencias } : {}) },
});

/** @type {import('../catalogoRegras.js').Unidade} */
export const adaptadorReconciliacaoEstoque = Object.freeze({
  codigo: 'EST-R',
  versao: 1,
  modulo: 'estoque',
  gravidade: 'CRITICA',
  certeza: 'divergencia',
  regra: 'o saldo do produto e de cada depósito é a soma dos lotes e dos movimentos; cada lote, fatia, estorno e transferência fecha (a reconciliação do estoque)',
  recomendacao: 'Confira o saldo físico do produto no depósito. Se o sistema estiver errado, relate o problema antes de fazer o ajuste de inventário.',
  porFazenda: true,
  codigosDosAchados: 'EST-R-<regra da reconciliação>',
  executar: async (tx, p) => {
    const filtro = { empresaId: p.empresaId, limite: LIMITE_MAXIMO };
    const cursor = p.desde ?? undefined;
    const tempoMs = Math.max(0, p.prazoMs - Date.now());
    let r = await lerReconciliacao(tx, p.clienteId, { ...filtro, cursor }, { tempoMs }, p.agora);
    let achados = r.achados;
    if (r.truncado || achados.length > p.limite) {
      const linhas = Math.max(1, Math.floor(p.limite / 2));
      r = await lerReconciliacao(tx, p.clienteId, { ...filtro, cursor }, { tempoMs: 0, linhasPorChamada: linhas, linhasPorPagina: linhas }, p.agora);
      achados = r.achados;
    }
    const cortou = achados.length > p.limite || r.truncado;
    return {
      achados: achados.slice(0, p.limite).map(traduzir),
      proximo: r.cobertura.proximo_cursor,
      parcial: cortou ? 'um produto sozinho passa do limite; veja o resto em /estoque-fisico/reconciliacao com o produto'
        : r.cobertura.paginas_truncadas > 0 || r.cobertura.evidencia_exclusoes === 'parcial' ? 'a reconciliação não leu tudo de uma página' : null,
    };
  },
});
