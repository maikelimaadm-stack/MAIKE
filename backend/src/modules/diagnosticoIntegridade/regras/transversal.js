/**
 * Regras de integridade TRANSVERSAIS (D-PROD-702): fazenda inexistente, referência em texto sem registro, vínculo com
 * outra fazenda, recibo parado e número global.
 *
 * As listas de tabelas e colunas são CONSTANTES deste arquivo (nunca entrada) e saíram do catálogo do banco. O teste
 * `diagnosticoIntegridade.test.mjs` refaz as consultas do catálogo e quebra quando uma tabela, FK ou coluna nova fica de
 * fora daqui.
 */
import { Prisma } from '@prisma/client';

import { ACOES_DE_CRIACAO_POR_ENTIDADE, ENTIDADES_LANCAMENTO } from '../../idGlobal/entidadesLancamento.js';

/** Nome de tabela ou coluna das listas abaixo, entre aspas. @param {string} nome */
const nome = (nome) => Prisma.raw(`"${nome}"`);
/** @param {import('@prisma/client').Prisma.Sql[]} partes */
const uniao = (partes) => Prisma.join(partes, '\n  UNION ALL ');

/** Tabelas em que nenhuma FK obrigatória cobre `empresa_id` (nas demais o banco garante a fazenda). */
export const TABELAS_SEM_FK_DE_FAZENDA = Object.freeze([
  'AnexoTarefa', 'AplicacaoMedicamento', 'AreaPastagem', 'Automacao', 'AutomacaoExecucao', 'AvisoInterno', 'Bebedouro',
  'BebedouroAlerta', 'BebedouroHistorico', 'BebedouroSanidade', 'CADANIMAIS', 'ComentarioTarefa',
  'ConfiguracaoIcone', 'ConversaAssistente', 'DocumentoAssistente', 'DocumentoConhecimento', 'EnvioCanal', 'EstoqueLoteNota', 'EventoSanitario',
  'Fornecedor', 'HistoricoLancamentoTarefa', 'Importacao', 'LancamentoTarefa', 'LinhaGeografica', 'ManejoTecnicoRebanho',
  'Marca', 'MovimentacaoEstoque', 'MovimentacaoMapa', 'MovimentacaoPecuaria', 'PontoReferencia',
  'PontoSuplementacao', 'Produto', 'ProdutoReposicaoLocal', 'PropostaAutomacao', 'PropostaCanal', 'Setor', 'SuplementacaoEvento',
  'SuplementacaoLote', 'TarefaAssistente', 'VinculoCanal',
]);

/**
 * Têm `empresa_id` e ficam FORA da TRV-001: na trilha de auditoria a fazenda é um retrato do que aconteceu (D-PROD-703), e
 * a trilha continua depois que a fazenda é excluída. Apontar fazenda que não existe mais ali não é erro de vínculo.
 * Na lixeira (D-PROD-730) também: ela guarda a fazenda do que foi excluído, inclusive a própria fazenda excluída.
 */
export const TABELAS_COM_FAZENDA_DE_RETRATO = Object.freeze(['AuditLog', 'ItemLixeira']);

/**
 * FKs que exigem o mesmo cliente, mas não a mesma fazenda: [tabela, coluna, tabela apontada, condição de vigência].
 * @type {ReadonlyArray<readonly [string, string, string, string?]>}
 */
export const LIGACOES_SO_PELO_CLIENTE = Object.freeze([
  ['AbastecimentoBemConsumoLote', 'estoque_lote_nota_id', 'EstoqueLoteNota'],
  ['AbastecimentoBem', 'movimentacao_estorno_id', 'MovimentacaoEstoque'],
  ['AbastecimentoBem', 'produto_id', 'Produto'],
  ['AbastecimentoBem', 'area_id', 'AreaPastagem'],
  ['AbastecimentoBem', 'maquina_servico_id', 'MaquinaServico'],
  ['AbastecimentoBem', 'responsavel_id', 'Fornecedor'],
  ['AbastecimentoBem', 'servico_id', 'ApontamentoAtividade'],
  ['AbastecimentoBem', 'setor_id', 'Setor'],
  ['AbastecimentoBem', 'versao_de_id', 'AbastecimentoBem'],
  ['AjusteEstoqueItem', 'estoque_lote_nota_id', 'EstoqueLoteNota'],
  ['AjusteEstoqueItem', 'movimentacao_estorno_id', 'MovimentacaoEstoque'],
  ['AjusteEstoqueItem', 'produto_id', 'Produto'],
  ['AnexoTarefa', 'comentario_id', 'ComentarioTarefa'],
  ['AnexoTarefa', 'tarefa_id', 'LancamentoTarefa'],
  ['ApontamentoAtividadeMaoObra', 'apontamento_atividade_id', 'ApontamentoAtividade'],
  ['ApontamentoAtividadeMaoObra', 'parceiro_id', 'Fornecedor'],
  ['ApontamentoAtividadeMaquina', 'apontamento_atividade_id', 'ApontamentoAtividade', 'excluido_em'],
  ['ApontamentoAtividadeMaquina', 'operador_id', 'Fornecedor', 'excluido_em'],
  ['ApontamentoAtividadeProduto', 'apontamento_atividade_id', 'ApontamentoAtividade'],
  ['ApontamentoAtividadeProduto', 'movimentacao_estorno_id', 'MovimentacaoEstoque'],
  ['ApontamentoAtividadeProduto', 'produto_id', 'Produto'],
  ['ApontamentoAtividade', 'operador_id', 'Fornecedor', 'excluido_em'],
  ['AreaPastagem', 'setor_id', 'Setor'],
  ['AutomacaoExecucao', 'automacao_id', 'Automacao'],
  ['AvisoInterno', 'automacao_id', 'Automacao'],
  ['BemPatrimonial', 'area_id', 'AreaPastagem'],
  ['BemPatrimonial', 'fornecedor_parceiro_id', 'Fornecedor'],
  ['BemPatrimonial', 'proprietario_parceiro_id', 'Fornecedor'],
  ['CADANIMAISLINHA', 'entrada_id', 'CADANIMAIS'],
  ['CADANIMAIS', 'area_destino_id', 'AreaPastagem', 'excluido_em'],
  ['CADANIMAIS', 'lote_operacional_id', 'LoteOperacional', 'excluido_em'],
  ['CADANIMAIS', 'setor_id', 'Setor', 'excluido_em'],
  ['CADFORMULACAOINGREDIENTE', 'produto_id', 'Produto'],
  ['CADFORMULACAOREGRA', 'categoria_manejo_id', 'CADCATEGORIA'],
  ['CADFORMULACAO', 'produto_id', 'Produto'],
  ['ComentarioTarefa', 'tarefa_id', 'LancamentoTarefa'],
  ['DiarioMaquinaProduto', 'diario_maquina_id', 'DiarioMaquina', 'excluido_em'],
  ['DiarioMaquinaProduto', 'produto_id', 'Produto', 'excluido_em'],
  ['DiarioMaquina', 'maquina_servico_id', 'MaquinaServico', 'excluido_em'],
  ['DiarioMaquina', 'operador_id', 'Fornecedor', 'excluido_em'],
  ['EntradaEstoqueDespesa', 'fornecedor_id', 'Fornecedor'],
  ['EntradaEstoqueItem', 'estoque_lote_nota_id', 'EstoqueLoteNota'],
  ['EntradaEstoqueItem', 'movimentacao_estorno_id', 'MovimentacaoEstoque'],
  ['EntradaEstoqueItem', 'produto_id', 'Produto'],
  ['EntradaEstoque', 'fornecedor_id', 'Fornecedor'],
  ['EnvioCanal', 'vinculo_id', 'VinculoCanal'],
  ['HistoricoLancamentoTarefa', 'tarefa_id', 'LancamentoTarefa'],
  ['LEITURACOCHO', 'ponto_suplementacao_id', 'PontoSuplementacao'],
  ['LancamentoTarefa', 'area_id', 'AreaPastagem'],
  ['LancamentoTarefa', 'posicao_id', 'PosicaoRebanho'],
  ['MEDICAOFORRAGEM', 'area_id', 'AreaPastagem'],
  ['ManutencaoBemItem', 'manutencao_id', 'ManutencaoBem', 'excluido_em'],
  ['ManutencaoBemItem', 'movimentacao_estorno_id', 'MovimentacaoEstoque', 'excluido_em'],
  ['ManutencaoBemItem', 'produto_id', 'Produto', 'excluido_em'],
  ['ManutencaoBem', 'maquina_servico_id', 'MaquinaServico', 'excluido_em'],
  ['ManutencaoBem', 'oficina_id', 'Fornecedor', 'excluido_em'],
  ['ManutencaoBem', 'plano_id', 'PlanoManutencaoBem', 'excluido_em'],
  ['ManutencaoBem', 'servico_id', 'ApontamentoAtividade', 'excluido_em'],
  ['MaquinaServico', 'operador_id', 'Fornecedor'],
  ['MaquinaServico', 'servico_id', 'ApontamentoAtividade'],
  ['OperacaoFinanceiraConsumoLote', 'estoque_lote_nota_id', 'EstoqueLoteNota'],
  ['OperacaoFinanceiraDespesa', 'fornecedor_id', 'Fornecedor'],
  ['OperacaoFinanceiraItem', 'estoque_lote_nota_id', 'EstoqueLoteNota'],
  ['OperacaoFinanceiraItem', 'movimentacao_estorno_id', 'MovimentacaoEstoque'],
  ['OperacaoFinanceiraItem', 'produto_id', 'Produto'],
  ['OperacaoFinanceira', 'parceiro_id', 'Fornecedor'],
  ['PropostaAutomacao', 'automacao_id', 'Automacao'],
  ['ProdutoReposicaoLocal', 'produto_id', 'Produto'],
  ['SaidaEstoqueItem', 'movimentacao_estorno_id', 'MovimentacaoEstoque'],
  ['SaidaEstoqueItem', 'produto_id', 'Produto'],
  ['ServicoConcluido', 'servico_id', 'ApontamentoAtividade'],
  ['TituloFinanceiro', 'parceiro_id', 'Fornecedor'],
]);
/** As que outra regra já confere: documento × movimento (EST-001), grupo × pasto e lote (PEC-004), atividade × pasto (ATV-002). */
export const LIGACOES_DE_OUTRA_REGRA = Object.freeze([
  'AbastecimentoBem.movimentacao_estoque_id', 'AjusteEstoqueItem.movimentacao_estoque_id', 'ApontamentoAtividadeProduto.movimentacao_estoque_id',
  'DiarioMaquinaProduto.movimentacao_estoque_id', 'EntradaEstoqueItem.movimentacao_estoque_id', 'ManutencaoBemItem.movimentacao_estoque_id',
  'OperacaoFinanceiraItem.movimentacao_estoque_id', 'SaidaEstoqueItem.movimentacao_estoque_id',
  'PosicaoRebanho.area_id', 'PosicaoRebanho.lote_operacional_id', 'ApontamentoAtividade.area_id', 'ProcessoArea.area_id',
]);

/**
 * Referência gravada como texto, sem FK: [tabela, coluna, tabela apontada, condição de vigência]. `dados.x` é campo do
 * documento JSON. Produto, depósito e movimento de entrada do lote são da reconciliação do estoque; o vínculo com o
 * lançamento financeiro, de FIN-008 (compra de animais) e FIN-011 (entrada e saída do Estoque). Fora de propósito:
 * `DocumentoConhecimento.substitui_id` (o documento substituído pode ser excluído e o novo guarda o id como histórico).
 * @type {ReadonlyArray<readonly [string, string, string, string?]>}
 */
export const REFERENCIAS_EM_TEXTO = Object.freeze([
  ['Bebedouro', 'ponto_referencia_id', 'PontoReferencia'],
  ['Bebedouro', 'pasto_id', 'AreaPastagem'],
  ['Bebedouro', 'setor_id', 'Setor'],
  ['CADANIMAIS', 'fornecedor_id', 'Fornecedor', 'excluido_em'],
  ['CADANIMAIS', 'nascimento_evento_id', 'EventoRebanho', 'excluido_em'],
  ['CADANIMAISLINHA', 'categoria_manejo_id', 'CADCATEGORIA'],
  ['PosicaoRebanho', 'categoria_manejo_id', 'CADCATEGORIA'],
  ['DiarioMaquina', 'origem_servico_id', 'ApontamentoAtividade', 'excluido_em'],
  ['EstoqueLoteNota', 'fornecedor_id', 'Fornecedor'],
  ['MovimentacaoEstoque', 'fornecedor_id', 'Fornecedor'],
  ['MovimentacaoEstoque', 'ponto_suplementacao_id', 'PontoSuplementacao'],
  ['LancamentoTarefa', 'ponto_suplementacao_id', 'PontoSuplementacao'],
  ['MaquinaServico', 'area_id', 'AreaPastagem', 'ativo'],
  ['MaquinaServico', 'tipo_atividade_id', 'TipoAtividade', 'ativo'],
  ['ServicoConcluido', 'area_id', 'AreaPastagem'],
  ['ServicoConcluido', 'tipo_atividade_id', 'TipoAtividade'],
  ['PontoReferencia', 'configuracao_icone_id', 'ConfiguracaoIcone'],
  ['PontoSuplementacao', 'setor_id', 'Setor'],
  ['PontoSuplementacao', 'area_vinculada_id', 'AreaPastagem'],
  ['PontoSuplementacao', 'local_estoque_id', 'LocalEstoque'],
  // o depósito de um cocho é outro PONTO (categoria DEPOSITO), não o local de estoque dele
  ['PontoSuplementacao', 'deposito_origem_id', 'PontoSuplementacao'],
  ['SuplementacaoEvento', 'dados.ponto_suplementacao_id', 'PontoSuplementacao', 'situacao'],
]);
/**
 * O grupo citado em documento antigo de sanidade, manejo e suplementação: a etapa 3B-2 do rebanho apagou as posições
 * antigas e deixou o documento como histórico. É limitação antiga, não erro.
 * @type {ReadonlyArray<readonly [string, string, string, string?]>}
 */
export const REFERENCIAS_HISTORICAS = Object.freeze([
  ['AplicacaoMedicamento', 'dados.posicao_id', 'PosicaoRebanho', 'situacao'],
  ['EventoSanitario', 'dados.posicao_id', 'PosicaoRebanho', 'situacao'],
  ['ManejoTecnicoRebanho', 'dados.posicao_id', 'PosicaoRebanho', 'situacao'],
  ['SuplementacaoLote', 'dados.posicao_id', 'PosicaoRebanho', 'situacao'],
]);

/** O registro `t` ainda vale? @type {Readonly<Record<string, string>>} */
const VIGENCIA = Object.freeze({
  excluido_em: ' AND t.excluido_em IS NULL',
  ativo: ' AND t.ativo',
  situacao: ` AND COALESCE(t.dados->>'situacao', '') <> 'cancelado'`,
});
/** @param {string|undefined} condicao */
const vigente = (condicao) => (condicao ? Prisma.raw(VIGENCIA[condicao]) : Prisma.empty);

/** @param {string} cli @param {readonly [string, string, string, string?]} ref @param {string} motivo */
const orfas = (cli, [tabela, coluna, alvo, condicao], motivo) => {
  const valor = Prisma.raw(coluna.startsWith('dados.') ? `t.dados->>'${coluna.slice('dados.'.length)}'` : `t."${coluna}"`);
  return Prisma.sql`SELECT ${tabela}::text AS entidade, t.id::text AS id, t.empresa_id::text AS empresa_id, ${coluna}::text AS coluna, (${valor})::text AS valor, ${alvo}::text AS alvo, ${motivo}::text AS motivo
    FROM ${nome(tabela)} t WHERE t.cliente_id = ${cli} AND NULLIF(${valor}, '') IS NOT NULL${vigente(condicao)}
     AND NOT EXISTS (SELECT 1 FROM ${nome(alvo)} r WHERE r.cliente_id = t.cliente_id AND r.id = ${valor})`;
};

/** Entidade da auditoria → tabela, quando o nome não é o mesmo. @type {Readonly<Record<string, string>>} */
const TABELA_DA_ENTIDADE = Object.freeze({ Lote: 'CADANIMAIS', LeituraCocho: 'LEITURACOCHO', MedicaoForragem: 'MEDICAOFORRAGEM' });
/** O lançamento do número global `g` existe? (Uma descida de índice por número.) */
const EXISTE_O_LANCAMENTO = Prisma.sql`CASE g.entidade ${Prisma.join(ENTIDADES_LANCAMENTO.map((e) =>
  Prisma.sql`WHEN ${e}::text THEN EXISTS (SELECT 1 FROM ${nome(TABELA_DA_ENTIDADE[e] ?? e)} t WHERE t.cliente_id = g.cliente_id AND t.id = g.registro_id)`), ' ')} ELSE false END`;
/** Pares (entidade, ação) que criam um lançamento, da lista de `idGlobal/entidadesLancamento.js`. */
const CRIACOES = Prisma.join(Object.entries(ACOES_DE_CRIACAO_POR_ENTIDADE).flatMap(([e, acoes]) => acoes.map((a) => Prisma.sql`(${e}::text, ${a}::text)`)));

/** @type {readonly import('../catalogoRegras.js').RegraSql[]} */
export const REGRAS_TRANSVERSAL = Object.freeze([
  {
    codigo: 'TRV-001', gravidade: 'ALTA',
    regra: 'todo registro com fazenda aponta para uma fazenda que existe neste cliente (só as tabelas em que o banco não garante)',
    recomendacao: 'O registro não aparece em nenhuma fazenda. Relate o problema com o código do registro.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH t AS (
        ${uniao(TABELAS_SEM_FK_DE_FAZENDA.map((tabela) => Prisma.sql`SELECT ${tabela}::text AS entidade, t.id::text AS id, t.empresa_id::text AS empresa_id FROM ${nome(tabela)} t WHERE t.cliente_id = ${cli}`))}
      ), x AS (
        SELECT t.entidade || ':' || t.id AS chave, t.empresa_id, t.entidade, t.id AS registro_id, 'fazenda_inexistente' AS motivo, jsonb_build_object('empresa', 'do cliente') AS esperado, jsonb_build_object('empresa_id', t.empresa_id) AS encontrado
          FROM t WHERE t.empresa_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Empresa" e WHERE e.cliente_id = ${cli} AND e.id = t.empresa_id)
            AND NOT (t.empresa_id = ${cli} AND NOT EXISTS (SELECT 1 FROM "Empresa" e WHERE e.cliente_id = ${cli}))
      )`,
  },
  {
    codigo: 'TRV-002', gravidade: 'MEDIA', gravidadePorMotivo: { posicao_antiga: 'INFORMATIVA' }, certezaPorMotivo: { posicao_antiga: 'legado' },
    regra: 'referência gravada como texto, sem chave no banco, aponta para um registro que existe no mesmo cliente',
    recomendacao: 'Abra o registro e escolha de novo o item que não existe mais. Referência a grupo antigo do rebanho é só histórico: não precisa de ação.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH r AS (
        ${uniao([
          ...REFERENCIAS_EM_TEXTO.map((ref) => orfas(cli, ref, 'referencia_orfa')),
          ...REFERENCIAS_HISTORICAS.map((ref) => orfas(cli, ref, 'posicao_antiga')),
          // o responsável não tem fazenda própria: vale a da tarefa
          Prisma.sql`SELECT 'TarefaResponsavel', t.id::text, l.empresa_id::text, 'usuario_id', t.usuario_id::text, 'Usuario', 'referencia_orfa'
    FROM "TarefaResponsavel" t LEFT JOIN "LancamentoTarefa" l ON l.cliente_id = t.cliente_id AND l.id = t.tarefa_id
   WHERE t.cliente_id = ${cli} AND NULLIF(t.usuario_id, '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Usuario" r WHERE r.cliente_id = t.cliente_id AND r.id = t.usuario_id)`,
        ])}
      ), x AS (
        SELECT r.entidade || ':' || r.id || ':' || r.coluna AS chave, r.empresa_id, r.entidade, r.id AS registro_id, r.motivo, jsonb_build_object('existe_em', r.alvo) AS esperado, jsonb_build_object(r.coluna, r.valor) AS encontrado FROM r
      )`,
  },
  {
    codigo: 'TRV-003', gravidade: 'ALTA',
    regra: 'registro só se liga a registro da mesma fazenda (as chaves do banco exigem o mesmo cliente, mas não a mesma fazenda)',
    recomendacao: 'Abra o registro e troque o item ligado por um da mesma fazenda.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH r AS (
        ${uniao(LIGACOES_SO_PELO_CLIENTE.map(([tabela, coluna, alvo, condicao]) => Prisma.sql`SELECT ${tabela}::text AS entidade, t.id::text AS id, t.empresa_id::text AS empresa_id, ${coluna}::text AS coluna, r.id::text AS alvo_id, r.empresa_id::text AS alvo_empresa_id
          FROM ${nome(tabela)} t JOIN ${nome(alvo)} r ON r.cliente_id = t.cliente_id AND r.id = t.${nome(coluna)} WHERE t.cliente_id = ${cli}${vigente(condicao)} AND r.empresa_id <> t.empresa_id`))}
      ), x AS (
        SELECT r.entidade || ':' || r.id || ':' || r.coluna AS chave, r.empresa_id, r.entidade, r.id AS registro_id, 'outra_fazenda' AS motivo, jsonb_build_object('empresa_id', r.empresa_id) AS esperado,
               jsonb_build_object(r.coluna, r.alvo_id, 'empresa_id', r.alvo_empresa_id) AS encontrado FROM r
      )`,
  },
  {
    codigo: 'TRV-004', gravidade: 'MEDIA', porFazenda: false,
    regra: 'nenhum recibo de idempotência parado: a chave nasce e termina na mesma transação, então linha gravada em processamento, ou concluída sem resposta, faz todo reenvio dessa operação ser recusado para sempre',
    recomendacao: 'Uma operação ficou pela metade e o reenvio dela é recusado. Refaça o lançamento pela tela, conferindo antes se ele já não existe.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT o.id AS chave, NULL::varchar AS empresa_id, 'OperacaoIdempotente' AS entidade, o.id AS registro_id, CASE WHEN o.status = 'processing' THEN 'parada_em_processamento' WHEN o.status = 'committed' THEN 'concluida_sem_resposta' ELSE 'situacao_desconhecida' END AS motivo,
               jsonb_build_object('status', 'committed', 'resposta', true) AS esperado, jsonb_build_object('status', o.status, 'resposta', o.response_json IS NOT NULL, 'tipo_operacao', o.tipo_operacao, 'criada_em', o."createdAt") AS encontrado
          FROM "OperacaoIdempotente" o WHERE o.cliente_id = ${cli} AND o."createdAt" < (now() AT TIME ZONE 'UTC') - interval '15 minutes'
           AND (o.status NOT IN ('committed', 'desfeito', 'excluido') OR (o.status = 'committed' AND o.response_json IS NULL))
      )`,
  },
  {
    codigo: 'TRV-005', gravidade: 'BAIXA', porFazenda: false,
    regra: 'todo número global aponta para um lançamento que existe, ou cuja exclusão está na auditoria (o número repetido o banco já impede)',
    recomendacao: 'O número global aponta para um lançamento que não existe mais e não há registro de quem o excluiu.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH g AS (
        SELECT g.*, ${EXISTE_O_LANCAMENTO} AS existe FROM "registro_global" g WHERE g.cliente_id = ${cli}
      ), x AS (
        SELECT g.id AS chave, NULL::varchar AS empresa_id, 'registro_global' AS entidade, g.id AS registro_id, 'numero_sem_lancamento' AS motivo, jsonb_build_object('lancamento', g.entidade || ':' || g.registro_id) AS esperado,
               jsonb_build_object('lancamento', NULL, 'id_global', g.id_global, 'exclusao_na_auditoria', false, 'criado_em', g."createdAt") AS encontrado
          FROM g WHERE NOT g.existe AND NOT EXISTS (SELECT 1 FROM "AuditLog" a WHERE a.cliente_id = g.cliente_id AND a.entidade = g.entidade AND a.entidade_id = g.registro_id AND (a.acao ILIKE '%delete%' OR a.acao ILIKE '%exclu%' OR a.acao = 'operacao_financeira.descartar'))
           -- o evento do rebanho sai junto com a movimentação: a auditoria fica na movimentação e cita o evento (rebanhoLedgerExclusao.js)
           AND NOT (g.entidade = 'EventoRebanho' AND g.registro_id IN (SELECT a.dados_anteriores->>'evento_id' FROM "AuditLog" a WHERE a.cliente_id = ${cli} AND a.entidade = 'MovimentacaoMapa' AND a.acao = 'exclusao_definitiva'))
           -- o lançamento já excluído que foi para a lixeira com o cadastro que citava (D-PROD-772): a auditoria do cadastro diz quais
           AND NOT EXISTS (SELECT 1 FROM "AuditLog" a WHERE a.cliente_id = g.cliente_id AND a.acao = 'lixeira.levar_junto' AND a.dados_novos->'registros'->g.entidade @> to_jsonb(g.registro_id))
           -- apagar a tarefa leva junto o histórico dela (CASCADE): a auditoria fica na tarefa, que a criação do histórico cita
           AND NOT (g.entidade = 'HistoricoLancamentoTarefa' AND EXISTS (
             SELECT 1 FROM "AuditLog" c JOIN "AuditLog" d ON d.cliente_id = c.cliente_id AND d.entidade = 'LancamentoTarefa' AND d.entidade_id = c.dados_novos->>'tarefa_id' AND d.acao = 'delete'
              WHERE c.cliente_id = g.cliente_id AND c.entidade = g.entidade AND c.entidade_id = g.registro_id AND c.acao = 'create'))
      )`,
  },
  {
    codigo: 'TRV-006', gravidade: 'BAIXA', porFazenda: false,
    regra: 'todo lançamento criado depois que o cliente passou a numerar tem número global (a lista de entidades e ações é a de idGlobal/entidadesLancamento.js)',
    recomendacao: 'O lançamento existe e funciona; só não tem o número global.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH inicio AS (SELECT min("createdAt") AS em FROM "registro_global" WHERE cliente_id = ${cli}), x AS (
        SELECT DISTINCT ON (a.entidade || ':' || a.entidade_id) a.entidade || ':' || a.entidade_id AS chave, NULL::varchar AS empresa_id, a.entidade, a.entidade_id AS registro_id, 'lancamento_sem_numero' AS motivo, jsonb_build_object('numero', true) AS esperado,
               jsonb_build_object('numero', false, 'acao', a.acao, 'criado_em', a."createdAt") AS encontrado
          FROM "AuditLog" a CROSS JOIN inicio i WHERE a.cliente_id = ${cli} AND a."createdAt" > i.em AND a.entidade_id IS NOT NULL
           AND (a.entidade, a.acao) IN (${CRIACOES})
           AND NOT EXISTS (SELECT 1 FROM "registro_global" g WHERE g.cliente_id = a.cliente_id AND g.entidade = a.entidade AND g.registro_id = a.entidade_id)
         ORDER BY a.entidade || ':' || a.entidade_id, a."createdAt"
      )`,
  },
  {
    codigo: 'TRV-007', gravidade: 'INFORMATIVA', certeza: 'possivel', porFazenda: false,
    regra: 'a mesma operação, com o mesmo conteúdo, não foi concluída duas vezes em menos de 10 minutos com códigos diferentes (o código igual o banco já impede). Vale para as operações cujo conteúdo não inclui o código',
    recomendacao: 'Pode ser o mesmo lançamento enviado duas vezes. Confira se ele aparece em dobro.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH s AS (
        SELECT o.*, lag(o.id) OVER w AS anterior, o."createdAt" - lag(o."createdAt") OVER w AS intervalo FROM "OperacaoIdempotente" o WHERE o.cliente_id = ${cli} AND o.status = 'committed'
        WINDOW w AS (PARTITION BY o.tipo_operacao, o.fingerprint ORDER BY o."createdAt", o.id)
      ), x AS (
        SELECT s.id AS chave, NULL::varchar AS empresa_id, 'OperacaoIdempotente' AS entidade, s.id AS registro_id, 'mesmo_conteudo_outro_codigo' AS motivo, jsonb_build_object('repeticoes', 0) AS esperado,
               jsonb_build_object('tipo_operacao', s.tipo_operacao, 'igual_a', s.anterior, 'segundos', extract(epoch FROM s.intervalo)::int) AS encontrado FROM s WHERE s.intervalo < interval '10 minutes'
      )`,
  },
  {
    codigo: 'TRV-008', gravidade: 'BAIXA',
    regra: 'tarefa longa do assistente não fica parada: em execução com a reserva vencida há mais de 1 hora, ou pendente depois do prazo',
    recomendacao: 'O pedido ao assistente ficou parado. Faça o pedido de novo.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT t.id AS chave, t.empresa_id, 'TarefaAssistente' AS entidade, t.id AS registro_id, CASE t.estado WHEN 'executando' THEN 'execucao_abandonada' ELSE 'pendente_vencida' END AS motivo, jsonb_build_object('estado', 'terminada ou retomada') AS esperado,
               jsonb_build_object('estado', t.estado, 'tentativas', t.tentativas, 'lease_ate', t.lease_ate, 'prazo_em', t.prazo_em) AS encontrado
          FROM "TarefaAssistente" t WHERE t.cliente_id = ${cli} AND ((t.estado = 'executando' AND t.lease_ate < (now() AT TIME ZONE 'UTC') - interval '1 hour') OR (t.estado IN ('pendente', 'executando') AND t.prazo_em < (now() AT TIME ZONE 'UTC') - interval '1 hour'))
      )`,
  },
]);
