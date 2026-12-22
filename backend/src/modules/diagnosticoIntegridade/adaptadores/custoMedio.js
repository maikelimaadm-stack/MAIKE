/**
 * EST-R-CUSTO — o custo médio e os lotes de cada produto, refeitos do zero pelo replay (`auditarReplayDoProduto`) e
 * comparados com o gravado (D-PROD-702). Nenhuma conta de custo mora aqui. Um produto por passo e um achado por produto,
 * com as primeiras diferenças; a posição é o id do último produto conferido.
 *
 * O replay que PARA (histórico de antes das regras de hoje, ou acima do teto de movimentos) não prova erro: sai como
 * INFORMATIVA, dizendo que o produto não pôde ser conferido.
 */
import { AppError } from '../../../shared/errors/AppError.js';
import { auditarReplayDoProduto } from '../../estoqueRecalculo/estoqueRecalculoService.js';
import { lerCorteCustoMedio } from '../../estoqueRecalculo/estoqueRecalculoLeitor.js';

/** Diferenças mostradas por produto (o total vai junto). */
const AMOSTRA = 5;
const PRODUTOS_POR_PASSO = 100;

/** @param {any} d divergência do replay */
const resumo = (d) => ({ tipo: d.tipo, id: d.movimento_id ?? d.lote_id, campo: d.campo, ...(d.campo === 'lotes_consumidos' ? {} : { gravado: d.gravado, calculado: d.calculado }) });

/** @type {import('../catalogoRegras.js').Unidade} */
export const adaptadorCustoMedio = Object.freeze({
  codigo: 'EST-R-CUSTO',
  versao: 1,
  modulo: 'estoque',
  gravidade: 'ALTA',
  certeza: 'divergencia',
  regra: 'refazendo todos os movimentos do produto na ordem, o custo médio, os saldos e os lotes dão o que está gravado',
  recomendacao: 'O custo deste produto pode estar errado nos relatórios. Relate o problema com o código do produto.',
  porFazenda: true,
  codigosDosAchados: 'EST-R-CUSTO',
  executar: async (tx, p) => {
    const cutover = await lerCorteCustoMedio(tx, p.clienteId);
    /** @type {import('../catalogoRegras.js').AchadoDaUnidade[]} */
    const achados = [];
    let desde = p.desde ?? '';
    let conferidos = 0;
    for (;;) {
      const produtos = /** @type {Array<{ id: string, empresa_id: string }>} */ (await tx.produto.findMany({
        where: { cliente_id: p.clienteId, ...(p.empresaId ? { empresa_id: p.empresaId } : {}), id: { gt: desde } },
        select: { id: true, empresa_id: true }, orderBy: { id: 'asc' }, take: PRODUTOS_POR_PASSO,
      }));
      for (const produto of produtos) {
        if (conferidos > 0 && (Date.now() >= p.prazoMs || achados.length >= p.limite)) return { achados, proximo: desde };
        const achado = await conferir(tx, p.clienteId, produto, cutover);
        if (achado) achados.push(achado);
        desde = produto.id;
        conferidos += 1;
      }
      if (produtos.length < PRODUTOS_POR_PASSO) return { achados, proximo: null };
    }
  },
});

/**
 * @param {any} tx @param {string} cli @param {{ id: string, empresa_id: string }} produto @param {number} cutover
 * @returns {Promise<import('../catalogoRegras.js').AchadoDaUnidade|null>}
 */
const conferir = async (tx, cli, produto, cutover) => {
  const base = { codigo: 'EST-R-CUSTO', empresa_id: produto.empresa_id, entidade: 'Produto', registro_id: produto.id, esperado: { diferencas: 0 } };
  let r;
  try {
    r = await auditarReplayDoProduto(tx, cli, produto.empresa_id, produto.id, { cutover });
  } catch (erro) {
    if (!(erro instanceof AppError) || erro.code !== 'ESTOQUE_RECALCULO_VOLUME_EXCEDIDO') throw erro;
    return { ...base, motivo: 'movimentos_demais_para_conferir', gravidade: 'INFORMATIVA', certeza: 'legado', encontrado: { movimentos: erro.details?.movimentos ?? null, teto: erro.details?.teto ?? null } };
  }
  if (r.divergencias.length) {
    return { ...base, motivo: 'replay_difere_do_gravado', gravidade: 'ALTA', certeza: 'divergencia', encontrado: { diferencas: r.divergencias.length, movimentos: r.movimentos, primeiras: r.divergencias.slice(0, AMOSTRA).map(resumo) } };
  }
  if (!r.reproduzivel) {
    return { ...base, motivo: 'historico_nao_reproduzivel', gravidade: 'INFORMATIVA', certeza: 'legado', encontrado: { movimentos: r.movimentos, parada: r.parada?.reason ?? null, problemas: r.problemas.length } };
  }
  return null;
};
