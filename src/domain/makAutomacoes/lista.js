/**
 * Automações (D-PROD-737) — uma linha por automação: a definição (rascunho, versões) com o andamento dela nesta fazenda.
 *
 * @typedef {import('./palavras.js').SituacaoDaAutomacao} SituacaoDaAutomacao
 * @typedef {{ id: string, nome: string, situacao: SituacaoDaAutomacao, publicada: boolean, quando: any, faz: string[], andamento_id: string|null, ultima_em: string|null, proxima_em: string|null, casos: number|null, erro: string|null }} LinhaDaAutomacao
 */

/** @param {any} d @param {any} [a] o andamento @returns {SituacaoDaAutomacao} */
export const situacaoDaAutomacao = (d, a) => {
  if (d.situacao === 'desativado' || d.situacao === 'arquivado') return 'fora';
  if (d.versao_real === null || d.versao_real === undefined) return 'rascunho';
  return a?.ativo ? 'ligada' : a?.falhas ? 'parou' : 'desligada';
};

/** @param {{ definicoes: any[], automacoes: any[] }} tudo @returns {LinhaDaAutomacao[]} */
export const linhasDasAutomacoes = ({ definicoes, automacoes }) => {
  const andamento = new Map(automacoes.map((a) => [a.definicao_id, a]));
  return definicoes.map((d) => {
    const a = andamento.get(d.id);
    const situacao = situacaoDaAutomacao(d, a);
    const publicada = situacao !== 'rascunho' && situacao !== 'fora';
    // Publicada, vale o que está rodando; o rascunho pode já ser outro.
    const vale = publicada && a ? a : d;
    return {
      id: String(d.id), nome: String((publicada && a ? a.nome : d.nome) ?? ''), situacao, publicada, quando: vale.quando ?? null, faz: vale.faz ?? [], andamento_id: a?.id ?? null,
      ultima_em: a?.ultima_em ?? null, proxima_em: situacao === 'ligada' ? a?.proxima_em ?? null : null, casos: situacao === 'ligada' ? a?.valendo_agora ?? 0 : null, erro: a?.falhas ? a.ultimo_erro ?? null : null,
    };
  });
};
