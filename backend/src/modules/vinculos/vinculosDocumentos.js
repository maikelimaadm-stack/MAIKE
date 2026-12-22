/**
 * D-PROD-770 — como cada tipo de registro aparece na lista de Vínculos.
 *
 * Um tipo por entrada, usado por todos os cadastros que ele prende. `chave` é o nome estável que o app traduz e `rotulo`
 * é o texto padrão. `modelo` é o delegado do Prisma. `ver` diz quem vê os detalhes: sem a permissão, a pessoa recebe só a
 * quantidade do grupo. `item` leva para a tela só o que identifica o registro, nunca o registro inteiro.
 */

import { TELAS as T, telaPermite } from '../../shared/auth/autorizacaoTela.js';

/** @typedef {Awaited<ReturnType<typeof import('../../shared/auth/autorizacaoTela.js').carregarAutorizacao>>} Autorizacao */
/**
 * @typedef {{ chave: string, rotulo: string, modelo: string, ver: (aut: Autorizacao) => boolean, campos: Record<string, any>,
 *   item: (r: any) => Record<string, unknown> }} DocumentoVinculado
 */

/** @param {...{ modulo: string, tela: string }} telas */
const quemVe = (...telas) => (/** @type {Autorizacao} */ aut) => telas.some((t) => telaPermite(aut, t, 'visualizar'));

/** @param {unknown} v @returns {string|null} */
const dia = (v) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
};
/** @param {any} v @returns {string|null} */
const numero = (v) => (v === null || v === undefined ? null : v.toString());
/** @param {...unknown} partes @returns {string|null} */
const primeiro = (...partes) => /** @type {string|null} */ (partes.find((p) => typeof p === 'string' && p.trim()) ?? null);

/** @param {string[]} nomes */
const campos = (...nomes) => Object.fromEntries(nomes.map((n) => [n, true]));

/**
 * @param {string} chave @param {string} rotulo @param {string} modelo @param {(aut: Autorizacao) => boolean} ver
 * @param {Record<string, any>} select @param {(r: any) => Record<string, unknown>} item @returns {DocumentoVinculado}
 */
const doc = (chave, rotulo, modelo, ver, select, item) => Object.freeze({ chave, rotulo, modelo, ver, campos: select, item });

/** Cadastro simples: o nome e se está inativo. */
const cadastro = (/** @type {string} */ chave, /** @type {string} */ rotulo, /** @type {string} */ modelo, /** @type {any} */ ver, /** @type {string} */ nome = 'nome', /** @type {string|null} */ codigo = null) =>
  doc(chave, rotulo, modelo, ver, campos(nome, 'ativo', ...(codigo ? [codigo] : [])), (r) => ({
    titulo: r[nome], numero: codigo ? r[codigo] : null, situacao: r.ativo ? 'ativo' : 'inativo',
  }));

/** Documento guardado em JSON (`dados`). */
const documento = (/** @type {string} */ chave, /** @type {string} */ rotulo, /** @type {string} */ modelo, /** @type {any} */ ver, /** @type {(d: any) => Record<string, unknown>} */ item) =>
  doc(chave, rotulo, modelo, ver, campos('dados'), (r) => item(r.dados && typeof r.dados === 'object' ? r.dados : {}));

const ESTOQUE = quemVe(T.ESTOQUE);
const FINANCEIRO = quemVe(T.LANCAMENTOS_FINANCEIROS);
const MAPA = quemVe(T.MAPA_GERAL);
const REBANHO = quemVe(T.MAPA_GERAL, T.LOTES);
const CADASTRO_DO_MAPA = quemVe(T.MAPA_GERAL, T.MAPA_CADASTRO);
const MAQUINAS = quemVe(T.PATRIMONIO_BENS, T.LANCAR_ATIVIDADE);

const estoque = (/** @type {string} */ chave, /** @type {string} */ rotulo, /** @type {string} */ modelo, /** @type {string} */ data, /** @type {Record<string, any>} */ mais, /** @type {(r: any) => unknown} */ detalhe) =>
  doc(chave, rotulo, modelo, ESTOQUE, { ...campos('numero', 'status', data), ...mais }, (r) => ({
    numero: r.numero, data: dia(r[data]), detalhe: detalhe(r), situacao: r.status, excluido: r.status === 'EXCLUIDA',
  }));

export const DOCUMENTOS = /** @type {Readonly<Record<string, DocumentoVinculado>>} */ (Object.freeze({
  // ── estoque e financeiro ────────────────────────────────────────────────
  MovimentacaoEstoque: doc('movimentacoes_estoque', 'Movimentações de estoque', 'movimentacaoEstoque', ESTOQUE,
    campos('numero_movimentacao', 'tipo_movimentacao', 'tipo_detalhado', 'data_movimentacao', 'quantidade', 'unidade_medida', 'produto_nome', 'fornecedor_nome', 'motivo_movimentacao', 'local_origem', 'local_destino', 'status'),
    (r) => ({
      numero: r.numero_movimentacao, tipo: r.tipo_movimentacao, tipo_detalhado: r.tipo_detalhado, data: dia(r.data_movimentacao), quantidade: numero(r.quantidade), unidade: r.unidade_medida,
      titulo: r.produto_nome, detalhe: primeiro(r.fornecedor_nome, r.motivo_movimentacao), local: primeiro(r.local_origem, r.local_destino), situacao: r.status, excluido: r.status !== 'Ativa',
    })),
  EstoqueLoteNota: doc('lotes_estoque', 'Lotes de estoque', 'estoqueLoteNota', ESTOQUE,
    campos('numero_documento', 'lote_fabricante', 'data_documento', 'quantidade_disponivel', 'produto_nome', 'fornecedor_nome', 'local_estoque_nome', 'status'),
    (r) => ({
      numero: primeiro(r.lote_fabricante, r.numero_documento), titulo: r.produto_nome, data: dia(r.data_documento), quantidade: numero(r.quantidade_disponivel), detalhe: r.fornecedor_nome, local: r.local_estoque_nome, situacao: r.status,
    })),
  EntradaEstoque: estoque('entradas_estoque', 'Entradas de estoque', 'entradaEstoque', 'data_entrada', { documento_numero: true, fornecedor: { select: { nome: true } }, motivoCadastro: { select: { nome: true } } },
    (r) => primeiro(r.fornecedor?.nome, r.motivoCadastro?.nome, r.documento_numero)),
  SaidaEstoque: estoque('saidas_estoque', 'Saídas de estoque', 'saidaEstoque', 'data_saida', { motivo: { select: { nome: true } } }, (r) => r.motivo?.nome ?? null),
  AjusteEstoque: estoque('ajustes_estoque', 'Ajustes de estoque', 'ajusteEstoque', 'data_ajuste', { observacao: true }, (r) => r.observacao),
  OperacaoFinanceira: doc('lancamentos_financeiros', 'Lançamentos financeiros', 'operacaoFinanceira', FINANCEIRO,
    campos('numero', 'direcao', 'conteudo', 'parceiro_nome', 'data_emissao', 'valor_total', 'moeda', 'status', 'excluido_em', 'retificado_em'),
    (r) => ({
      numero: r.numero, tipo: r.direcao, tipo_detalhado: r.conteudo, titulo: r.parceiro_nome, data: dia(r.data_emissao), valor: numero(r.valor_total), moeda: r.moeda, situacao: r.status,
      excluido: Boolean(r.excluido_em || r.retificado_em) || r.status === 'CANCELADO',
    })),

  // ── máquinas e atividades ───────────────────────────────────────────────
  AbastecimentoBem: doc('abastecimentos', 'Abastecimentos', 'abastecimentoBem', quemVe(T.PATRIMONIO_ABASTECIMENTOS),
    { ...campos('numero', 'status', 'data_operacional', 'quantidade', 'unidade', 'versao_de_id'), bem: { select: { nome: true } } },
    (r) => ({ numero: r.numero, titulo: r.bem?.nome ?? null, data: dia(r.data_operacional), quantidade: numero(r.quantidade), unidade: r.unidade, situacao: r.status, excluido: r.status === 'CANCELADO',
      // A versão anterior de um corrigido (D-PROD-760) abre o registro que vale.
      ...(r.versao_de_id ? { id: r.versao_de_id } : {}) })),
  ApontamentoAtividade: doc('atividades', 'Atividades', 'apontamentoAtividade', quemVe(T.LANCAR_ATIVIDADE, T.PROCESSOS_AREA),
    {
      ...campos('tipo_atividade_nome', 'area_nome', 'centro_custo_nome', 'data', 'excluido_em', 'processo_area_etapa_id'),
      etapa: { select: { tipo_atividade_nome: true, processo_area_id: true, processo: { select: { area_nome: true } } } },
    },
    (r) => ({
      titulo: primeiro(r.tipo_atividade_nome, r.etapa?.tipo_atividade_nome), detalhe: primeiro(r.area_nome, r.etapa?.processo?.area_nome, r.centro_custo_nome), data: dia(r.data),
      tipo: r.processo_area_etapa_id ? 'planejamento' : 'avulsa', planejamento_id: r.etapa?.processo_area_id ?? null, excluido: Boolean(r.excluido_em),
    })),
  DiarioMaquina: doc('diario_maquina', 'Diário de máquina', 'diarioMaquina', MAQUINAS, campos('tipo', 'data', 'operador_nome', 'bem_id', 'servico_id', 'excluido_em'),
    (r) => ({ tipo: r.tipo, titulo: r.operador_nome, data: dia(r.data), atividade_id: r.servico_id, excluido: Boolean(r.excluido_em) })),
  ManutencaoBem: doc('manutencoes', 'Manutenções', 'manutencaoBem', MAQUINAS, { ...campos('tipo', 'descricao', 'data', 'situacao', 'excluido_em'), bem: { select: { nome: true } } },
    (r) => ({ tipo: r.tipo, titulo: r.descricao, detalhe: r.bem?.nome ?? null, data: dia(r.data), situacao: r.situacao, excluido: Boolean(r.excluido_em) })),
  PlanoManutencaoBem: cadastro('planos_manutencao', 'Planos de manutenção', 'planoManutencaoBem', MAQUINAS),
  BemPatrimonial: cadastro('bens', 'Bens', 'bemPatrimonial', quemVe(T.PATRIMONIO_BENS), 'nome', 'numero'),
  ProcessoArea: doc('planejamentos', 'Planejamentos', 'processoArea', quemVe(T.PROCESSOS_AREA), campos('modelo_processo_nome', 'area_nome', 'data_inicio', 'situacao'),
    (r) => ({ titulo: r.modelo_processo_nome, detalhe: r.area_nome, data: dia(r.data_inicio), situacao: r.situacao })),
  LancamentoTarefa: doc('tarefas', 'Tarefas', 'lancamentoTarefa', quemVe(T.GESTAO_TAREFAS, T.MAPA_GERAL), campos('titulo', 'tipo_tarefa_nome', 'data_prevista', 'status', 'responsavel'),
    (r) => ({ titulo: primeiro(r.titulo, r.tipo_tarefa_nome), detalhe: r.responsavel, data: dia(r.data_prevista), situacao: r.status })),
  HistoricoLancamentoTarefa: doc('execucao_tarefa', 'Andamento da tarefa', 'historicoLancamentoTarefa', quemVe(T.GESTAO_TAREFAS, T.MAPA_GERAL), campos('evento', 'data_evento', 'autor_nome', 'responsavel', 'tarefa_id'),
    (r) => ({ tipo: r.evento, titulo: r.evento, detalhe: primeiro(r.autor_nome, r.responsavel), data: dia(r.data_evento), tarefa_id: r.tarefa_id })),

  // ── rebanho e mapa ──────────────────────────────────────────────────────
  PosicaoRebanho: doc('animais_no_pasto', 'Animais no pasto', 'posicaoRebanho', REBANHO, campos('nome', 'categoria_manejo_nome', 'quantidade_cabecas', 'area_id'),
    (r) => ({ titulo: r.nome, detalhe: r.categoria_manejo_nome, cabecas: r.quantidade_cabecas, area_id: r.area_id })),
  EntradaAnimais: doc('entradas_animais', 'Entradas de animais', 'entradaAnimais', quemVe(T.LOTES), campos('numero_entrada', 'tipo', 'identificador_nome', 'fornecedor_nome', 'data_entrada', 'excluido_em'),
    (r) => ({ numero: r.numero_entrada, tipo: r.tipo, titulo: r.identificador_nome, detalhe: r.fornecedor_nome, data: dia(r.data_entrada), excluido: Boolean(r.excluido_em) })),
  MovimentacaoMapa: documento('movimentacoes_rebanho', 'Movimentações do rebanho', 'movimentacaoMapa', REBANHO, (d) => ({
    tipo: d.tipo ?? null, titulo: primeiro(d.lote, d.area_origem_nome), detalhe: primeiro(d.area_destino_nome, d.area_origem_nome), cabecas: Number.isFinite(d.quantidade_animais) ? d.quantidade_animais : null,
    data: dia(d.data_movimentacao), situacao: d.situacao ?? null, excluido: d.situacao === 'cancelado',
  })),
  MovimentacaoPecuaria: documento('movimentacoes_pecuarias', 'Movimentações pecuárias antigas', 'movimentacaoPecuaria', REBANHO, (d) => ({
    tipo: d.tipo_movimentacao ?? d.tipo ?? null, titulo: primeiro(d.lote_nome, d.lote), data: dia(d.data_movimentacao ?? d.data),
  })),
  ManejoTecnicoRebanho: documento('manejos_tecnicos', 'Manejos técnicos', 'manejoTecnicoRebanho', REBANHO, (d) => ({
    tipo: d.tipo_manejo ?? d.tipo ?? null, titulo: primeiro(d.lote_nome, d.lote), detalhe: primeiro(d.produto, d.produto_utilizado), data: dia(d.data_manejo ?? d.data),
  })),
  SuplementacaoEvento: documento('suplementacoes', 'Suplementações', 'suplementacaoEvento', MAPA, (d) => ({
    titulo: primeiro(d.produto, d.formulacao_nome), detalhe: primeiro(d.ponto_suplementacao_nome, d.area_nome), data: dia(d.data_lancamento ?? d.data), situacao: d.situacao ?? d.status ?? null, excluido: d.situacao === 'cancelado',
  })),
  SuplementacaoLote: documento('suplementacao_lotes', 'Suplementação por lote', 'suplementacaoLote', MAPA, (d) => ({
    titulo: primeiro(d.lote_nome, d.lote), detalhe: primeiro(d.produto), data: dia(d.data_lancamento ?? d.data),
  })),
  LeituraCocho: doc('leituras_cocho', 'Leituras de cocho', 'leituraCocho', MAPA, campos('data_leitura', 'escore', 'registrado_por_nome', 'ponto_suplementacao_id'),
    (r) => ({ tipo: r.escore, titulo: r.registrado_por_nome, data: dia(r.data_leitura), ponto_suplementacao_id: r.ponto_suplementacao_id })),
  MedicaoForragem: doc('medicoes_forragem', 'Medições de forragem', 'medicaoForragem', MAPA, { ...campos('data_medicao', 'metodo', 'registrado_por_nome', 'area_id'), area: { select: { nome: true } } },
    (r) => ({ tipo: r.metodo, titulo: r.area?.nome ?? null, detalhe: r.registrado_por_nome, data: dia(r.data_medicao), area_id: r.area_id })),
  AreaPastagem: cadastro('areas', 'Áreas', 'areaPastagem', quemVe(T.MAPA_GERAL, T.MAPA_CADASTRO, T.SETORES), 'nome', 'numero_area'),
  PontoSuplementacao: doc('cochos_depositos', 'Cochos e depósitos do mapa', 'pontoSuplementacao', CADASTRO_DO_MAPA, campos('numero_ponto', 'nome_ponto', 'categoria_ponto', 'setor_nome', 'status'),
    (r) => ({ numero: r.numero_ponto, tipo: r.categoria_ponto, titulo: r.nome_ponto, detalhe: r.setor_nome, situacao: r.status })),
  Bebedouro: cadastro('bebedouros', 'Bebedouros', 'bebedouro', quemVe(T.BEBEDOUROS, T.MAPA_CADASTRO)),
  BebedouroHistorico: documento('bebedouro_historico', 'Limpezas e inspeções', 'bebedouroHistorico', quemVe(T.BEBEDOUROS), (d) => ({
    tipo: d.tipo_lancamento ?? null, titulo: primeiro(d.tipo_lancamento), detalhe: primeiro(d.descricao, d.responsavel), data: dia(d.data_lancamento), situacao: d.status ?? null,
  })),
  BebedouroSanidade: documento('bebedouro_sanidade', 'Avaliações de sanidade', 'bebedouroSanidade', quemVe(T.BEBEDOUROS), (d) => ({ titulo: primeiro(d.responsavel), data: dia(d.data_avaliacao ?? d.data_lancamento ?? d.data) })),

  // ── cadastros ───────────────────────────────────────────────────────────
  Produto: cadastro('produtos', 'Produtos', 'produto', quemVe(T.PRODUTOS), 'nome_produto', 'numero_produto'),
  Categoria: cadastro('subcategorias', 'Subcategorias', 'categoria', quemVe(T.CATEGORIAS), 'nome', 'numero_categoria'),
  TipoTarefa: cadastro('tipos_tarefa', 'Tipos de tarefa', 'tipoTarefa', quemVe(T.TIPOS_TAREFA), 'nome_tipo'),
  TipoAtividade: cadastro('tipos_atividade', 'Tipos de atividade', 'tipoAtividade', quemVe(T.TIPOS_ATIVIDADE)),
  ModeloProcesso: cadastro('modelos_planejamento', 'Modelos de planejamento', 'modeloProcesso', quemVe(T.MODELOS_PROCESSO)),
  CategoriaManejo: cadastro('categorias_manejo', 'Categorias de manejo', 'categoriaManejo', quemVe(T.CATEGORIAS_MANEJO)),
  Formulacao: cadastro('formulacoes', 'Formulações', 'formulacao', quemVe(T.FORMULACOES)),
  CentroCusto: cadastro('centros_custo', 'Centros de custo', 'centroCusto', quemVe(T.CENTROS_CUSTO), 'nome', 'numero'),
  CentroResultado: cadastro('centros_resultado', 'Centros de resultado', 'centroResultado', quemVe(T.CENTROS_RESULTADO), 'nome', 'numero'),
  NaturezaFinanceira: cadastro('naturezas_financeiras', 'Naturezas financeiras', 'naturezaFinanceira', quemVe(T.NATUREZAS_FINANCEIRAS), 'nome', 'numero'),
  Setor: cadastro('setores', 'Setores', 'setor', quemVe(T.SETORES), 'nome', 'numero_setor'),
}));
