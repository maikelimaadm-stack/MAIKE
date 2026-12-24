/**
 * D-PROD-730 — o que entra na lixeira. Lista FECHADA: entidade fora dela não vai para a lixeira (conta de usuário,
 * permissão e conversa com o assistente ficam de fora de propósito: são da pessoa).
 *
 * `modo`
 *   COPIA      a exclusão apaga as linhas do banco. A cópia inteira delas fica no item; restaurar as grava de volta com o
 *              mesmo id. Como a linha não existe enquanto está na lixeira, ela não aparece em saldo, lista, relatório,
 *              busca nem no assistente, sem filtro nenhum a lembrar.
 *   REFAZER    a exclusão desfaz o efeito e o documento fica no banco como excluído. Restaurar lança outro igual pelo
 *              comando do módulo (`refazer/`), com todas as conferências dele; o excluído continua como histórico.
 *   SEM_VOLTA  só aparece na lista, com o porquê em `porque`.
 *
 * `tabelas` (COPIA): as tabelas gravadas, da mãe para as filhas. `por` é a coluna que liga à mãe; `de` é a mãe quando não
 * é a tabela principal. Precisam estar aqui TODAS as que saem junto, inclusive por cascata do banco
 * (`lixeiraTipos.test.mjs` confere com o catálogo do PostgreSQL).
 * `nome`: colunas que dão o nome mostrado, na ordem de preferência.
 * `pode`: quem vê e restaura. É a permissão de excluir o mesmo registro (e, no REFAZER, a de lançar).
 */

import { TELAS as T, acessoTotal, mapaPermite, podeExcluirMovimentacaoLote, telaPermite } from '../../shared/auth/autorizacaoTela.js';

export const DIAS_NA_LIXEIRA = 30;
export const DIA_MS = 24 * 60 * 60 * 1000;
export const MODOS = Object.freeze({ COPIA: 'COPIA', REFAZER: 'REFAZER', SEM_VOLTA: 'SEM_VOLTA' });

/** @typedef {Awaited<ReturnType<typeof import('../../shared/auth/autorizacaoTela.js').carregarAutorizacao>>} Autorizacao */
/** @typedef {{ tabela: string, por?: string, de?: string, recente?: boolean }} TabelaDoTipo `recente`: o banco pode ainda não ter a tabela */
/**
 * @typedef {{ modo: string, rotulo: string, pode: (aut: Autorizacao) => boolean, tabelas?: readonly TabelaDoTipo[], nome?: readonly string[],
 *   campos?: Record<string, unknown>, recibo?: string, trilha?: string, voltaIgual?: boolean, porque?: string }} TipoDaLixeira
 * `campos`: valores trocados na volta (ex.: a automação volta desligada). `recibo`: o tipo do recibo de criação que a
 * exclusão marcou como excluído e que a volta reativa. `trilha`: a entidade na auditoria, quando é outra.
 * `voltaIgual`: no REFAZER, o que volta é o próprio registro (mesmo id), não um lançamento novo.
 */

/** @param {{ modulo: string, tela: string }} alvo @param {string} [acao] */
const tela = (alvo, acao = 'excluir') => (/** @type {Autorizacao} */ aut) => telaPermite(aut, alvo, acao);
/** @param {Array<(aut: Autorizacao) => boolean>} regras */
const todas = (...regras) => (/** @type {Autorizacao} */ aut) => regras.every((r) => r(aut));
/** @param {{ modulo: string, tela: string }} alvo */
const novoOuSalvar = (alvo) => (/** @type {Autorizacao} */ aut) => telaPermite(aut, alvo, 'novo') || telaPermite(aut, alvo, 'salvar');
const LANCAR_REBANHO = Object.freeze(['mover_lotes', 'registrar_morte', 'registrar_abate', 'registrar_nascimento', 'pesar_lotes', 'mudar_categoria_lotes', 'renomear_lotes', 'juntar_lotes']);
const MANUTENCAO = Object.freeze([T.PATRIMONIO_BENS, T.LANCAR_ATIVIDADE]);
/** @param {Autorizacao} aut */
const soAdministrador = (aut) => aut.adminReal === true;
/** @param {Autorizacao} aut */
const LEITURA_COCHO = (aut) => mapaPermite(aut, 'lancar_suplementacao');
/** @param {Autorizacao} aut */
const gerenciaTarefas = (aut) => acessoTotal(aut) || telaPermite(aut, T.GESTAO_TAREFAS, 'editar');

/**
 * @param {string} rotulo @param {(aut: Autorizacao) => boolean} pode @param {TabelaDoTipo[]} tabelas @param {string[]} [nome]
 * @param {Partial<TipoDaLixeira>} [mais] @returns {TipoDaLixeira}
 */
const copia = (rotulo, pode, tabelas, nome = ['nome'], mais = {}) => ({ modo: MODOS.COPIA, rotulo, pode, tabelas, nome, ...mais });
/** @param {string} rotulo @param {(aut: Autorizacao) => boolean} pode @param {Partial<TipoDaLixeira>} [mais] @returns {TipoDaLixeira} */
const refazer = (rotulo, pode, mais = {}) => ({ modo: MODOS.REFAZER, rotulo, pode, ...mais });

const REPOSICAO = 'ProdutoReposicaoLocal';

/** entidade da trilha → tipo */
export const TIPOS_DA_LIXEIRA = /** @type {Readonly<Record<string, TipoDaLixeira>>} */ (Object.freeze({
  // ── cadastros ────────────────────────────────────────────────────────────
  Empresa: copia('Fazenda', tela(T.EMPRESA), [{ tabela: 'Empresa' }, { tabela: 'RebanhoLedgerAtivacao', por: 'empresa_id' }, { tabela: 'VisaoStudio', por: 'empresa_id', recente: true }], ['nome']),
  Produto: copia('Produto', tela(T.PRODUTOS), [{ tabela: 'Produto' }, { tabela: 'ProdutoUnidadeConversao', por: 'produto_id' }, { tabela: REPOSICAO, por: 'produto_id' }], ['nome_produto']),
  ProdutoReposicaoLocal: copia('Ponto de reposição', tela(T.ESTOQUE, 'ajuste'), [{ tabela: REPOSICAO }], []),
  Categoria: copia('Categoria de produto', tela(T.CATEGORIAS), [{ tabela: 'Categoria' }], ['nome']),
  Marca: copia('Marca', tela(T.MARCAS), [{ tabela: 'Marca' }], ['nome']),
  UnidadeMedida: copia('Unidade de medida', tela(T.UNIDADES), [{ tabela: 'UnidadeMedida' }], ['sigla', 'descricao']),
  LocalEstoque: copia('Depósito', tela(T.LOCAIS), [{ tabela: 'LocalEstoque' }, { tabela: REPOSICAO, por: 'local_estoque_id' }], ['nome']),
  Fornecedor: copia('Parceiro', tela(T.PARCEIROS), [{ tabela: 'Fornecedor' }], ['nome', 'razao_social']),
  GrupoAtividade: copia('Grupo de atividade', tela(T.GRUPOS_ATIVIDADE), [{ tabela: 'GrupoAtividade' }], ['nome_grupo']),
  TipoTarefa: copia('Tipo de tarefa', tela(T.TIPOS_TAREFA), [{ tabela: 'TipoTarefa' }], ['nome_tipo']),
  TipoAtividade: copia('Tipo de atividade', tela(T.TIPOS_ATIVIDADE), [{ tabela: 'TipoAtividade' }]),
  ModeloProcesso: copia('Modelo de planejamento', tela(T.MODELOS_PROCESSO), [
    { tabela: 'ModeloProcesso' }, { tabela: 'ModeloProcessoEtapa', por: 'modelo_processo_id' }, { tabela: 'ModeloProcessoEtapaProduto', por: 'modelo_processo_etapa_id', de: 'ModeloProcessoEtapa' },
  ]),
  CategoriaManejo: copia('Categoria de manejo', tela(T.CATEGORIAS_MANEJO), [{ tabela: 'CADCATEGORIA' }]),
  CadEstacao: copia('Estação', tela(T.ESTACOES), [{ tabela: 'CADESTACOES' }]),
  Cultura: copia('Cultura', tela(T.CULTURAS), [{ tabela: 'CADCULTURAS' }]),
  CadCurvaGanho: copia('Curva de ganho', tela(T.CURVAS_GANHO), [{ tabela: 'CADCURVAGANHO' }]),
  Formulacao: copia('Formulação', tela(T.FORMULACOES), [
    { tabela: 'CADFORMULACAO' }, { tabela: 'CADFORMULACAOINGREDIENTE', por: 'formulacao_id' }, { tabela: 'CADFORMULACAOREGRA', por: 'formulacao_id' },
  ]),
  TipoPatrimonial: copia('Tipo de bem', (aut) => telaPermite(aut, T.PATRIMONIO_BENS, 'editar') || telaPermite(aut, T.PATRIMONIO_BENS, 'salvar'), [{ tabela: 'TipoPatrimonial' }]),
  BemPatrimonial: copia('Bem', tela(T.PATRIMONIO_BENS), [
    { tabela: 'BemPatrimonial' }, { tabela: 'TanqueBem', por: 'bem_id' }, { tabela: 'TanqueBemProduto', por: 'tanque_id', de: 'TanqueBem' },
  ], ['nome', 'codigo_frota']),
  DocumentoConhecimento: copia('Documento do MAK IA', soAdministrador, [{ tabela: 'DocumentoConhecimento' }], ['titulo']),
  // Volta desligada: ligada, ela leria de uma vez tudo o que aconteceu enquanto esteve na lixeira.
  Automacao: copia('Automação', soAdministrador, [{ tabela: 'Automacao' }], ['nome'], { campos: { ativo: false } }),

  // ── mapa ─────────────────────────────────────────────────────────────────
  PontoReferencia: copia('Ponto do mapa', tela(T.MAPA_CADASTRO), [{ tabela: 'PontoReferencia' }, { tabela: 'Bebedouro', por: 'ponto_referencia_id' }], ['nome']),
  PontoSuplementacao: copia('Cocho ou depósito do mapa', tela(T.MAPA_CADASTRO), [{ tabela: 'PontoSuplementacao' }, { tabela: 'LEITURACOCHO', por: 'ponto_suplementacao_id' }], ['nome_ponto']),
  Bebedouro: copia('Bebedouro', tela(T.BEBEDOUROS), [{ tabela: 'Bebedouro' }], ['nome']),
  BebedouroHistorico: copia('Registro do bebedouro', tela(T.BEBEDOUROS), [{ tabela: 'BebedouroHistorico' }], [], { recibo: 'bebedouro_historico_criar' }),
  // A leitura mexe na sobra e nas passagens do ciclo do cocho: volta pelo comando, que refaz a conta com o cocho de hoje.
  LeituraCocho: refazer('Leitura de cocho', LEITURA_COCHO, { tabelas: [{ tabela: 'LEITURACOCHO' }], nome: [] }),
  MedicaoForragem: copia('Medição de forragem', (aut) => mapaPermite(aut, 'medir_forragem'), [{ tabela: 'MEDICAOFORRAGEM' }], []),

  // ── tarefas e planejamento ───────────────────────────────────────────────
  LancamentoTarefa: copia('Tarefa', tela(T.GESTAO_TAREFAS), [
    { tabela: 'LancamentoTarefa' }, { tabela: 'TarefaResponsavel', por: 'tarefa_id' }, { tabela: 'ComentarioTarefa', por: 'tarefa_id' },
    { tabela: 'AnexoTarefa', por: 'tarefa_id' }, { tabela: 'HistoricoLancamentoTarefa', por: 'tarefa_id' },
  ], ['titulo', 'tipo_tarefa_nome', 'descricao']),
  HistoricoLancamentoTarefa: copia('Registro da tarefa', gerenciaTarefas, [{ tabela: 'HistoricoLancamentoTarefa' }], ['titulo_tarefa', 'descricao']),
  AnexoTarefa: copia('Anexo de tarefa', gerenciaTarefas, [{ tabela: 'AnexoTarefa' }], ['nome']),
  ProcessoArea: copia('Planejamento', tela(T.PROCESSOS_AREA), [
    { tabela: 'ProcessoArea' }, { tabela: 'ProcessoAreaEtapa', por: 'processo_area_id' }, { tabela: 'ProcessoAreaEtapaProduto', por: 'processo_area_etapa_id', de: 'ProcessoAreaEtapa' },
  ], ['modelo_processo_nome', 'area_nome']),
  RegistroAnexo: copia('Anexo do lote', tela(T.LOTES), [{ tabela: 'RegistroAnexo' }], ['nome_original']),
  // O anexo que não é de lote só sai (e só volta) com acesso total; na trilha é a mesma entidade.
  RegistroAnexoGeral: copia('Anexo', acessoTotal, [{ tabela: 'RegistroAnexo' }], ['nome_original'], { trilha: 'RegistroAnexo' }),

  // ── estoque, financeiro, máquinas e rebanho: refazer o efeito ────────────
  EntradaEstoque: refazer('Entrada de estoque', tela(T.ESTOQUE, 'entrada')),
  SaidaEstoque: refazer('Saída de estoque', tela(T.ESTOQUE, 'saida')),
  // O ajuste grava a quantidade CONTADA naquele dia: repetir hoje a contagem de ontem deixaria o saldo errado.
  AjusteEstoque: {
    modo: MODOS.SEM_VOLTA, rotulo: 'Ajuste de estoque', pode: tela(T.ESTOQUE, 'ajuste'),
    porque: 'A contagem de estoque vale para o dia em que foi feita. Faça uma nova contagem.',
  },
  OperacaoFinanceira: refazer('Lançamento financeiro', todas(tela(T.LANCAMENTOS_FINANCEIROS, 'cancelar'), tela(T.LANCAMENTOS_FINANCEIROS), tela(T.LANCAMENTOS_FINANCEIROS, 'confirmar'), novoOuSalvar(T.LANCAMENTOS_FINANCEIROS))),
  // Descartar pede editar ou salvar; criar de novo pede novo ou salvar.
  OperacaoFinanceiraRascunho: refazer('Rascunho de lançamento financeiro', (aut) =>
    telaPermite(aut, T.LANCAMENTOS_FINANCEIROS, 'salvar') || (telaPermite(aut, T.LANCAMENTOS_FINANCEIROS, 'editar') && telaPermite(aut, T.LANCAMENTOS_FINANCEIROS, 'novo')),
  { trilha: 'OperacaoFinanceira' }),
  // Voltam pelo comando de lançar, então pedem também a permissão de lançar.
  ApontamentoAtividade: refazer('Atividade', todas(tela(T.LANCAR_ATIVIDADE), tela(T.LANCAR_ATIVIDADE, 'novo'))),
  ApontamentoEtapa: refazer('Atividade do planejamento', todas(tela(T.PROCESSOS_AREA), novoOuSalvar(T.PROCESSOS_AREA)), { trilha: 'ApontamentoAtividade' }),
  DiarioMaquina: refazer('Diário de máquina', todas(tela(T.LANCAR_ATIVIDADE), tela(T.LANCAR_ATIVIDADE, 'novo'))),
  // D-PROD-760: o excluído no diário da máquina (o cancelado em Abastecimentos continua lá, à vista).
  AbastecimentoBem: refazer('Abastecimento', todas(tela(T.LANCAR_ATIVIDADE), tela(T.LANCAR_ATIVIDADE, 'novo'))),
  ManutencaoBem: refazer('Manutenção', (aut) =>
    MANUTENCAO.some((t) => telaPermite(aut, t, 'excluir')) && (MANUTENCAO.some((t) => telaPermite(aut, t, 'novo')) || telaPermite(aut, T.PATRIMONIO_BENS, 'salvar'))),
  PlanoManutencaoBem: refazer('Plano de manutenção', (aut) => MANUTENCAO.some((t) => telaPermite(aut, t, 'excluir')), { voltaIgual: true }),
  // O tipo exato do movimento é conferido na volta (a chave de lançar aquele tipo).
  MovimentacaoMapa: refazer('Movimentação do rebanho', (aut) => podeExcluirMovimentacaoLote(aut) && LANCAR_REBANHO.some((k) => mapaPermite(aut, k)), { voltaIgual: true }),
  Lote: refazer('Entrada de animais', todas(tela(T.LOTES), tela(T.LOTES, 'novo')), { voltaIgual: true }),

  // ── registros sem tela própria (só o administrador) ──────────────────────
  AplicacaoMedicamento: copia('Aplicação de medicamento', soAdministrador, [{ tabela: 'AplicacaoMedicamento' }], []),
  EventoSanitario: copia('Evento sanitário', soAdministrador, [{ tabela: 'EventoSanitario' }], []),
  ManejoTecnicoRebanho: copia('Manejo técnico', soAdministrador, [{ tabela: 'ManejoTecnicoRebanho' }], []),
  BebedouroAlerta: copia('Alerta do bebedouro', soAdministrador, [{ tabela: 'BebedouroAlerta' }], []),
  BebedouroSanidade: copia('Limpeza do bebedouro', soAdministrador, [{ tabela: 'BebedouroSanidade' }], []),
}));

/** @param {unknown} entidade @returns {TipoDaLixeira|null} */
export const tipoDaLixeira = (entidade) => (typeof entidade === 'string' && Object.hasOwn(TIPOS_DA_LIXEIRA, entidade) ? TIPOS_DA_LIXEIRA[entidade] : null);

/**
 * Colunas que apontam para outro cadastro SEM chave estrangeira no banco (as com chave são lidas do catálogo do
 * PostgreSQL na hora de restaurar). Só as de cadastro que pode ser excluído: área e setor não têm exclusão.
 */
export const REFERENCIAS_SEM_CHAVE = Object.freeze({
  empresa_id: 'Empresa',
  ponto_referencia_id: 'PontoReferencia',
  ponto_suplementacao_id: 'PontoSuplementacao',
  deposito_origem_id: 'PontoSuplementacao',
  local_estoque_id: 'LocalEstoque',
});

/** As entidades que a pessoa vê e restaura. @param {Autorizacao} aut */
export const entidadesPermitidas = (aut) => (aut?.ativo ? Object.keys(TIPOS_DA_LIXEIRA).filter((e) => TIPOS_DA_LIXEIRA[e].pode(aut)) : []);
