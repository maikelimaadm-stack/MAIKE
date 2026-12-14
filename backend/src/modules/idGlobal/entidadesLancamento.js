/**
 * MAIKE-ID-GLOBAL — quais registros são "lançamentos" e ganham o ID Global.
 *
 * Lista FECHADA, levantada lendo cada `registrarEvento`/`registrarEventosEmLote`
 * de criação em `backend/src/modules`. Entram os lançamentos de campo e de
 * operação: o que alguém registra que ACONTECEU (movimento, leitura, evento,
 * aplicação, entrada/saída/ajuste, abastecimento, operação financeira, tarefa e
 * apontamento). Ficam fora identidade, administração, configuração, catálogos e
 * cadastros (Usuario, Permissao, Cliente, Empresa, Produto, Marca, UnidadeMedida,
 * Setor, AreaPastagem, LocalEstoque, Bebedouro, PontoSuplementacao, tipos,
 * modelos, centros, naturezas, Fornecedor…), os anexos e comentários, e os
 * estados derivados (PosicaoRebanho, RebanhoLedgerAtivacao).
 *
 * Para cada entidade, as ações de auditoria que marcam a CRIAÇÃO do registro.
 * A maioria usa `create`; os documentos que já nascem confirmados usam a ação
 * própria (`entrada_estoque.confirmar`, …). Na operação financeira, a
 * retificação por substituição cria o documento novo com
 * `operacao_financeira.retificar`: o documento antigo já tem número e não ganha
 * outro (a unique `[cliente_id, entidade, registro_id]` decide).
 *
 * Entidade nova só entra aqui com decisão: o número é para sempre.
 */

const CRIAR = Object.freeze(['create']);

/** @type {Readonly<Record<string, readonly string[]>>} */
export const ACOES_DE_CRIACAO_POR_ENTIDADE = Object.freeze({
  // Pecuária e Mapa
  MovimentacaoMapa: CRIAR,
  MovimentacaoPecuaria: CRIAR,
  EventoRebanho: CRIAR,
  Lote: CRIAR, // entrada de animais (CADANIMAIS)
  ManejoTecnicoRebanho: CRIAR,
  EventoSanitario: CRIAR,
  AplicacaoMedicamento: CRIAR,
  // Cocho, suplementação e forragem
  LeituraCocho: CRIAR,
  SuplementacaoEvento: CRIAR,
  SuplementacaoLote: CRIAR,
  MedicaoForragem: CRIAR,
  // Bebedouro
  BebedouroHistorico: CRIAR,
  BebedouroSanidade: CRIAR,
  BebedouroAlerta: CRIAR,
  // Estoque
  MovimentacaoEstoque: CRIAR,
  EntradaEstoque: Object.freeze(['entrada_estoque.confirmar']),
  SaidaEstoque: Object.freeze(['saida_estoque.confirmar']),
  AjusteEstoque: Object.freeze(['ajuste_estoque.confirmar']),
  // Patrimônio e Frota
  AbastecimentoBem: Object.freeze(['abastecimento_bem.confirmar']),
  // Central de Lançamentos
  OperacaoFinanceira: Object.freeze(['operacao_financeira.criar', 'operacao_financeira.retificar']),
  // Tarefas e atividades
  LancamentoTarefa: CRIAR,
  HistoricoLancamentoTarefa: CRIAR, // as ações da tarefa
  ApontamentoAtividade: CRIAR,
});

/** As entidades que contam como lançamento, em ordem alfabética. */
export const ENTIDADES_LANCAMENTO = Object.freeze(Object.keys(ACOES_DE_CRIACAO_POR_ENTIDADE).sort());

/** A entidade de sequência do contador (EntidadeCodigoSequencia.entidade). */
export const ENTIDADE_DA_SEQUENCIA = 'IdGlobal';

/**
 * O evento de auditoria é a criação de um lançamento?
 * @param {string} entidade
 * @param {string} acao
 * @returns {boolean}
 */
export const ehCriacaoDeLancamento = (entidade, acao) =>
  Object.prototype.hasOwnProperty.call(ACOES_DE_CRIACAO_POR_ENTIDADE, entidade) &&
  ACOES_DE_CRIACAO_POR_ENTIDADE[entidade].includes(acao);
