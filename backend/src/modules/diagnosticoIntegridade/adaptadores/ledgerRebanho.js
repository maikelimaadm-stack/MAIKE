/**
 * PEC-R — a verificação do ledger do rebanho (`verificarLedger`) dentro do diagnóstico (D-PROD-702), uma fazenda por
 * passo. Só traduz: posição × partidas, peso, saldo negativo por dia (do grupo e da origem), conservação da fazenda e
 * pesagem ou nascimento sem animais na data continuam sendo conferidos por ela.
 *
 * Posição de continuação: `F|<fazenda>` (terminada) ou `P|<fazenda>|<chave>` (parou no meio dos achados dela; a
 * verificação roda de novo e pula até a chave).
 */
import { verificarLedger } from '../../rebanhoLedger/rebanhoLedgerService.js';

const FAZENDAS_POR_PASSO = 50;
/** Teto das pré-condições por fazenda; acima dele a unidade diz que não viu tudo. */
const TETO_PRECONDICOES = 500;

/** @typedef {import('../catalogoRegras.js').AchadoDaUnidade} Achado */

/**
 * @param {string} empresaId @param {any} v resposta de `verificarLedger`
 * @returns {Array<{ chave: string, achado: Achado }>} em ordem de chave
 */
const traduzir = (empresaId, v) => {
  /** @type {Array<{ chave: string, achado: Achado }>} */
  const saida = [];
  /**
   * @param {string} sufixo @param {import('../catalogoRegras.js').Gravidade} gravidade @param {string} motivo @param {string} entidade @param {string} id
   * @param {string} detalhe @param {Record<string, any>} esperado @param {Record<string, any>} encontrado
   */
  const juntar = (sufixo, gravidade, motivo, entidade, id, detalhe, esperado, encontrado) => saida.push({
    chave: `${sufixo}:${id}:${detalhe}`,
    achado: { codigo: `PEC-R-${sufixo}`, empresa_id: empresaId, entidade, registro_id: id, motivo, gravidade, certeza: 'divergencia', esperado, encontrado },
  });
  for (const d of v.divergentes) juntar('PROJECAO', 'CRITICA', 'cabecas_do_grupo_x_partidas', 'PosicaoRebanho', d.posicao_id, '', { cabecas: String(d.ledger) }, { cabecas: String(d.projecao) });
  for (const n of v.negativos) juntar('NEGATIVO', 'CRITICA', 'saldo_negativo_no_dia', 'PosicaoRebanho', n.posicao_id, '', { minimo: '0' }, { dia: n.dia, saldo: String(n.saldo) });
  for (const n of v.negativos_por_origem) {
    juntar('NEGATIVO_ORIGEM', 'ALTA', 'saldo_negativo_da_entrada_no_dia', 'PosicaoRebanho', n.posicao_id, n.origem_id ?? '', { minimo: '0' }, { dia: n.dia, saldo: String(n.saldo), origem_id: n.origem_id });
  }
  for (const w of v.pesos_divergentes) juntar('PESO', 'MEDIA', 'peso_do_grupo_x_ultima_pesagem', 'PosicaoRebanho', w.posicao_id, '', { peso: 'o da última pesagem em vigor' }, {});
  for (const q of v.precondicoes_violadas) {
    juntar('PRECONDICAO', 'ALTA', q.tipo === 'PESAGEM' ? 'pesagem_sem_animais_na_data' : 'nascimento_sem_matriz_na_data', 'EventoRebanho', q.evento_id, q.posicao_id ?? (q.posicao_ids ?? []).join('+'),
      { minimo: '1' }, { data: q.data, saldo: String(q.saldo_no_fato), area_id: q.area_id });
  }
  if (v.partidas_sem_origem > 0) juntar('ORIGEM', 'ALTA', 'partidas_sem_entrada_de_origem', 'Empresa', empresaId, '', { partidas: '0' }, { partidas: String(v.partidas_sem_origem) });
  if (!v.conservacao.conserva) {
    const c = v.conservacao;
    juntar('CONSERVACAO', 'CRITICA', 'entradas_menos_saidas_x_saldo', 'Empresa', empresaId, '', { saldo: String(Number(c.entradas ?? 0) + Number(c.nascimentos ?? 0) + Number(c.saidas ?? 0)), manejos_internos: '0' },
      { saldo: String(c.saldo ?? 0), entradas: String(c.entradas ?? 0), nascimentos: String(c.nascimentos ?? 0), saidas: String(c.saidas ?? 0), manejos_internos: String(c.internos ?? 0) });
  }
  return saida.sort((a, b) => (a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0));
};

/** @type {import('../catalogoRegras.js').Unidade} */
export const adaptadorLedgerRebanho = Object.freeze({
  codigo: 'PEC-R',
  versao: 1,
  modulo: 'pecuaria',
  gravidade: 'CRITICA',
  certeza: 'divergencia',
  regra: 'as cabeças de cada grupo são a soma das partidas dele, nunca negativas em nenhum dia; entradas e nascimentos menos mortes e abates dão o rebanho da fazenda; pesagem e nascimento têm animais na data (a verificação do rebanho)',
  recomendacao: 'Confira a contagem do grupo no pasto. Se o sistema estiver errado, relate o problema antes de lançar outro manejo no grupo.',
  porFazenda: true,
  codigosDosAchados: 'PEC-R-PROJECAO, -NEGATIVO, -NEGATIVO_ORIGEM, -PESO, -PRECONDICAO, -ORIGEM, -CONSERVACAO',
  executar: async (tx, p) => {
    /** @type {Achado[]} */
    const achados = [];
    let parcial = null;
    const [tipo, empresaDaPosicao, ...resto] = p.desde === null ? ['F', ''] : p.desde.split('|');
    /** Parou no meio dos achados desta fazenda: retoma nela, depois desta chave. */
    let retomar = tipo === 'P' ? { empresaId: empresaDaPosicao, chave: resto.join('|') } : null;
    let depoisDe = tipo === 'P' ? null : empresaDaPosicao;
    let conferidas = 0;
    let posicao = p.desde;
    for (;;) {
      const fazendas = /** @type {Array<{ empresa_id: string }>} */ (await tx.rebanhoLedgerAtivacao.findMany({
        where: { cliente_id: p.clienteId, AND: [p.empresaId ? { empresa_id: p.empresaId } : {}, { empresa_id: depoisDe === null ? { gte: empresaDaPosicao } : { gt: depoisDe } }] },
        select: { empresa_id: true }, orderBy: { empresa_id: 'asc' }, take: FAZENDAS_POR_PASSO,
      }));
      for (const { empresa_id: empresaId } of fazendas) {
        if (conferidas > 0 && (Date.now() >= p.prazoMs || achados.length >= p.limite)) return { achados, proximo: posicao, parcial };
        const v = await verificarLedger(p.contexto, { empresa_id: empresaId }, { tx, limite: TETO_PRECONDICOES });
        if (v.precondicoes_violadas.length >= TETO_PRECONDICOES) parcial = 'uma fazenda passa do teto de pesagens e nascimentos sem animais na data';
        const chaveInicial = retomar?.empresaId === empresaId ? retomar.chave : null;
        const daFazenda = traduzir(empresaId, v).filter((a) => chaveInicial === null || a.chave > chaveInicial);
        const cabem = p.limite - achados.length;
        achados.push(...daFazenda.slice(0, cabem).map((a) => a.achado));
        if (daFazenda.length > cabem) return { achados, proximo: `P|${empresaId}|${cabem > 0 ? daFazenda[cabem - 1].chave : chaveInicial ?? ''}`, parcial };
        retomar = null;
        depoisDe = empresaId;
        posicao = `F|${empresaId}`;
        conferidas += 1;
      }
      if (fazendas.length < FAZENDAS_POR_PASSO) return { achados, proximo: null, parcial };
    }
  },
});
