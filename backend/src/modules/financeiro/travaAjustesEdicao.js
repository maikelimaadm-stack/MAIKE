/**
 * D-PROD-670 — trava dos ajustes na edição (Estoque × Financeiro, depois da etapa 03 / D-PROD-672).
 *
 * A etapa 03 criou campos novos (desconto/acréscimo da linha, percentual do documento, despesas de aquisição no
 * Financeiro; desconto/acréscimo da linha e geral na entrada de estoque). A tela atual ainda não os conhece, e a
 * edição é SUBSTITUIÇÃO COMPLETA: um corpo vindo dela apagaria em silêncio o que o documento gravado tem. A trava:
 *
 *  - campo do DOCUMENTO com valor gravado e a CHAVE ausente no corpo → recusa;
 *  - LINHA gravada (por ordem: a 1ª gravada ↔ `itens[0]` do corpo) com ajuste e a linha correspondente do corpo sem
 *    a chave → recusa;
 *  - linha gravada com ajuste SEM linha correspondente (o corpo tem menos linhas) → recusa, salvo quando alguma linha
 *    do corpo traz a mesma chave (o cliente conhece o campo; a linha saiu de propósito);
 *  - a troca explícita para um conteúdo sem produtos tira as linhas e os ajustes delas (D-PROD-671);
 *  - mandar a chave explicitamente (inclusive `null` ou `[]`, para tirar) é aceito;
 *  - documento sem nenhum campo novo (legado) → nada muda.
 *
 * Função pura: quem chama monta o retrato do gravado e lança o SEU erro (código e forma do módulo).
 */

/** O motivo da recusa (o mesmo nos dois módulos). */
export const MOTIVO_AJUSTES_AUSENTES = 'ajustes_ausentes_na_edicao';

/** @param {any} o @param {string} k */
const tem = (o, k) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.prototype.hasOwnProperty.call(o, k);

/**
 * Primeiro campo gravado que o corpo da edição deixou de fora (ou `null` quando nada falta).
 * @param {{ documento: string[], linhas: string[][] }} gravado  campos COM VALOR no documento gravado; por linha
 *   gravada (na ordem), os campos da linha com valor
 * @param {Record<string, any>} corpo  o corpo CRU da edição (antes de normalizar: só assim se vê a chave ausente)
 * @returns {null | { field: string, indice?: number }}
 */
export const ajusteAusenteNaEdicao = (gravado, corpo) => {
  const c = corpo ?? {};
  for (const campo of gravado.documento) {
    if (!tem(c, campo)) return { field: campo };
  }
  // D-PROD-671: a troca EXPLÍCITA para um conteúdo sem produtos (`conteudo` no corpo, diferente de COM_PRODUTOS) tira
  // todas as linhas de propósito, e com elas os ajustes de cada linha: não há linha para levar a chave. Os campos do
  // DOCUMENTO continuam exigidos acima; a edição que só omite os ajustes (com produtos) segue recusada.
  if (tem(c, 'conteudo') && c.conteudo !== 'COM_PRODUTOS') return null;
  const itens = Array.isArray(c.itens) ? c.itens : [];
  for (const [indice, campos] of gravado.linhas.entries()) {
    for (const campo of campos) {
      if (indice < itens.length) {
        if (!tem(itens[indice], campo)) return { field: campo, indice };
      } else if (!itens.some((i) => tem(i, campo))) {
        return { field: campo, indice };
      }
    }
  }
  return null;
};

/** Texto da recusa, com o campo e a linha. @param {{ field: string, indice?: number }} falta */
export const mensagemAjusteAusente = (falta) => {
  const onde = falta.indice === undefined ? `o campo ${falta.field}` : `o campo ${falta.field} da linha ${falta.indice + 1}`;
  return `o documento gravado tem ${onde}, que não veio na edição; mande o campo (null ou [] para tirar) para não apagá-lo sem querer`;
};
