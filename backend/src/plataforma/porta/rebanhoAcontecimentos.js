/** Fonte calculada: cada acontecimento do rebanho, por grupo, já com o nome do pasto e a causa (D-PROD-808). */
import { acontecimentosDoRebanho } from '../../modules/rebanhoLedger/rebanhoLedgerAcontecimentos.js';

/** @typedef {{ cabecas: number|null, causa: string|null, destino: string|null }} Parte */
/**
 * A mesma baixa pode ter duas causas no mesmo grupo: cada uma é uma linha, com as cabeças dela. O que cada linha tirou de cada
 * grupo está na própria baixa; se não fechar com o livro (baixa antiga), fica uma linha só, sem dizer a causa.
 * @param {any} linhas @param {string} grupo @param {number|null} cabecas @returns {Parte[]}
 */
export const partesDaBaixa = (linhas, grupo, cabecas) => {
  const inteira = [{ cabecas, causa: null, destino: null }];
  if (!Array.isArray(linhas) || cabecas === null) return inteira;
  /** @type {Map<string, Parte & { cabecas: number }>} */
  const partes = new Map();
  for (const l of linhas) {
    for (const d of Array.isArray(l?.distribuicao) ? l.distribuicao : []) {
      if (d?.lote_id !== grupo || !(Number(d.quantidade) > 0)) continue;
      const chave = `${l.causa_morte ?? ''}|${l.destino ?? ''}`;
      const p = partes.get(chave) ?? { cabecas: 0, causa: l.causa_morte ?? null, destino: l.destino ?? null };
      p.cabecas += Number(d.quantidade);
      partes.set(chave, p);
    }
  }
  const total = [...partes.values()].reduce((n, p) => n + p.cabecas, 0);
  return total === Math.abs(cabecas) ? [...partes.values()].map((p) => ({ ...p, cabecas: -p.cabecas })) : inteira;
};

/** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
export const lerAcontecimentosDoRebanho = async ({ tx, clienteId, empresaId, periodo, limite, registros = null }) => (await acontecimentosDoRebanho(tx, {
  clienteId, empresaId, de: periodo?.de, ate: periodo?.ate, eventos: registros, limite,
})).flatMap(({ evento, grupo, peso, cabecas, linhas, ...l }) => partesDaBaixa(linhas, grupo, cabecas).map((p, i) => ({
  // Um acontecimento pode mexer em vários grupos: a linha é do grupo, e o registro que o fato aponta é o acontecimento.
  _id: `${evento}|${grupo}${i ? `|${i}` : ''}`, _registro: evento, ...l, evento_id: evento, grupo_id: grupo, peso_medio: peso, causa: p.causa, destino: p.destino,
  cabecas: p.cabecas === null ? null : Math.abs(p.cabecas), sentido: !p.cabecas ? null : p.cabecas > 0 ? 'ENTROU' : 'SAIU',
})));
