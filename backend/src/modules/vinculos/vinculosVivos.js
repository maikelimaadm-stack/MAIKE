/**
 * D-PROD-772 — o lançamento já excluído não prende mais o cadastro.
 *
 * Excluir um lançamento desfaz o efeito e guarda o documento como histórico: a linha fica no banco, marcada. Aqui está,
 * para cada tipo de registro, o que ainda vale. A janela Vínculos e a recusa da exclusão usam o mesmo filtro; as linhas que
 * não valem mais vão para a lixeira com o cadastro (`lixeira/lixeiraJunto.js`, que tem a mesma regra em SQL).
 *
 * O que continua prendendo, à vista na janela: o lançamento financeiro CANCELADO (é documento, aparece em "Cancelados") e
 * tudo que tem efeito em vigor. O abastecimento cancelado não prende: cancelar é o único jeito de excluí-lo.
 */

import { Prisma } from '@prisma/client';

const semExcluido = Object.freeze({ excluido_em: null });
const semDocumentoExcluido = Object.freeze({ status: { not: 'EXCLUIDA' } });
/** Quem não tem a chave também vale: no JSON, "diferente de" sozinho deixaria de fora quem não a tem. */
const semDocumentoCancelado = Object.freeze({
  OR: [{ dados: { path: ['situacao'], equals: Prisma.AnyNull } }, { NOT: { dados: { path: ['situacao'], equals: 'cancelado' } } }],
});

/** doc (`vinculosDocumentos.js`) → o filtro do que ainda vale. Tipo sem entrada aqui: tudo vale. */
export const VIVOS = /** @type {Readonly<Record<string, Record<string, any>>>} */ (Object.freeze({
  // O par inteiro (o original 'Estornada' e o estorno que o desfaz) saiu do saldo; meio par ainda prende.
  MovimentacaoEstoque: {
    AND: [
      { OR: [{ status: { not: 'Estornada' } }, { movimento_filho_id: null }] },
      { OR: [{ tipo_detalhado: null }, { NOT: { tipo_detalhado: { startsWith: 'estorno_' } } }, { movimento_pai_id: null }] },
    ],
  },
  EstoqueLoteNota: { status: { not: 'Estornado' } },
  EntradaEstoque: semDocumentoExcluido,
  SaidaEstoque: semDocumentoExcluido,
  AjusteEstoque: semDocumentoExcluido,
  OperacaoFinanceira: { excluido_em: null, retificado_em: null },
  // A versão anterior de um corrigido também é CANCELADO.
  AbastecimentoBem: { status: { not: 'CANCELADO' } },
  ApontamentoAtividade: semExcluido,
  DiarioMaquina: { excluido_em: null, maquinaServico: { is: { servico: { is: semExcluido } } } },
  ManutencaoBem: semExcluido,
  PlanoManutencaoBem: { ativo: true },
  EntradaAnimais: semExcluido,
  SuplementacaoEvento: semDocumentoCancelado,
  SuplementacaoLote: semDocumentoCancelado,
}));
