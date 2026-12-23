/**
 * D-PROD-770 — a regra ÚNICA dos vínculos: o que prende cada cadastro.
 *
 * É a mesma lista que recusa a exclusão (`vinculosQuePrendem`, dentro da transação que exclui) e que alimenta a janela
 * Vínculos (`GET /vinculos/:entidade/:id`). Vínculo novo entra AQUI e vale nas duas pontas. `vinculosRegra.test.mjs`
 * compara a lista com as chaves estrangeiras do PostgreSQL: tabela nova que aponte para um destes cadastros e não esteja
 * numa das fontes reprova.
 *
 * Fonte:
 *   `chave`     nome estável do grupo; `doc`: o tipo de registro mostrado (`vinculosDocumentos.js`);
 *   `onde`      o filtro (Prisma) do registro mostrado, a partir da linha do cadastro;
 *   `prende`    false = aparece como "usado por", mas não impede a exclusão;
 *   `soNaTela`  hoje quem recusa é a tela, não o servidor: a janela mostra que prende e o servidor segue como estava;
 *   `fks`       as colunas do banco que a fonte cobre ("Tabela.coluna");
 *   `rotulo`    quando o grupo pede outro nome que não o do documento.
 * A ORDEM importa: a primeira fonte com registro dá o motivo principal da recusa, como já era.
 */

import { TELAS as T, mapaPermite, telaPermite } from '../../shared/auth/autorizacaoTela.js';
import { EVENTOS_DE_EXECUCAO } from '../lancamentosTarefa/tarefaRegras.js';

/** @typedef {import('./vinculosDocumentos.js').Autorizacao} Autorizacao */
/**
 * @typedef {{ chave: string, doc: string, onde: (r: any) => Record<string, any>|null, prende?: boolean, soNaTela?: boolean, fks?: string[], rotulo?: string }} Fonte
 * @typedef {{ rotulo: string, modelo: string, nome: string, ver: (aut: Autorizacao) => boolean, porEmpresa: boolean, soInativa?: boolean, fontes: Fonte[],
 *   saemJunto?: string[] }} TipoComVinculos
 * `soInativa`: o cadastro nunca é excluído, só inativado. `saemJunto`: colunas do banco que são do próprio cadastro e saem com ele.
 */

/** @param {...{ modulo: string, tela: string }} telas */
const quemVe = (...telas) => (/** @type {Autorizacao} */ aut) => telas.some((t) => telaPermite(aut, t, 'visualizar'));

/** O valor de texto é igual, sem diferença de maiúsculas (e sem os curingas do ILIKE). @param {unknown} v */
export const igual = (v) => ({ equals: String(v ?? '').trim().replace(/[\\%_]/g, '\\$&'), mode: /** @type {'insensitive'} */ ('insensitive') });
const comTexto = (/** @type {unknown} */ v) => typeof v === 'string' && v.trim() !== '';
/** `dados.<campo> = valor` em qualquer um dos campos. @param {string[]} campos @param {unknown} valor */
const noDocumento = (campos, valor) => ({ OR: campos.map((c) => ({ dados: { path: [c], equals: valor } })) });
const itens = (/** @type {Record<string, any>} */ onde) => ({ itens: { some: onde } });

const ITENS_COM_MOVIMENTO = Object.freeze(['EntradaEstoqueItem', 'SaidaEstoqueItem', 'AjusteEstoqueItem', 'ApontamentoAtividadeProduto', 'DiarioMaquinaProduto', 'ManutencaoBemItem', 'AbastecimentoBem']);
/** O que saiu ou entrou no estoque sempre tem movimento, e o movimento já conta como vínculo. @param {string} coluna */
const comMovimento = (coluna) => ITENS_COM_MOVIMENTO.map((t) => `${t}.${coluna}`);

/**
 * O abastecimento que cita o cadastro. A versão anterior de um corrigido (D-PROD-760) só conta quando o registro de agora
 * já não cita o mesmo cadastro, e só no cadastro que se inativa (nos outros ela já não prende, D-PROD-772): o mesmo
 * abastecimento não aparece duas vezes.
 * @param {string} coluna @param {string} id @param {Record<string, any>} [mais]
 */
const abastecimentoCom = (coluna, id, mais = {}) => ({ [coluna]: id, ...mais, NOT: { versaoDe: { is: { [coluna]: id } } } });
/** @param {string} coluna @returns {Fonte} */
const abastecimentosQueUsam = (coluna) => ({ chave: 'abastecimentos', doc: 'AbastecimentoBem', prende: false, fks: [`AbastecimentoBem.${coluna}`], onde: (r) => abastecimentoCom(coluna, r.id) });

/** Entrada em rascunho, contagem sem diferença: documento que cita o cadastro sem ter mexido no estoque. @param {'produto_id'|'local_estoque_id'} coluna @returns {Fonte[]} */
const documentosSemMovimento = (coluna) => [
  { chave: 'entradas_estoque', doc: 'EntradaEstoque', onde: (r) => itens({ [coluna]: r.id, movimentacao_estoque_id: null, revisao_fim: null }) },
  { chave: 'ajustes_estoque', doc: 'AjusteEstoque', onde: (r) => itens({ [coluna]: r.id, movimentacao_estoque_id: null }) },
  { chave: 'abastecimentos', doc: 'AbastecimentoBem', onde: (r) => abastecimentoCom(coluna, r.id, { movimentacao_estoque_id: null }) },
];

const RATEIOS = ['OperacaoFinanceiraRateio', 'OperacaoFinanceiraItemRateio'];
/** @param {string} coluna @returns {Fonte} */
const financeiroRateado = (coluna) => ({
  chave: 'lancamentos_financeiros', doc: 'OperacaoFinanceira', prende: false, fks: RATEIOS.map((t) => `${t}.${coluna}`),
  onde: (r) => ({ OR: [{ rateios: { some: { [coluna]: r.id } } }, { itemRateios: { some: { [coluna]: r.id } } }] }),
});
/** @param {string} doc @param {string} chave @param {string} tabela @param {string} coluna @returns {Fonte} */
const usadoPor = (doc, chave, tabela, coluna) => ({ chave, doc, prende: false, fks: [`${tabela}.${coluna}`], onde: (r) => ({ [coluna]: r.id }) });

/** @type {(modelo: string, rotulo: string, nome: string, ver: any, fontes: Fonte[], mais?: Partial<TipoComVinculos>) => TipoComVinculos} */
const tipo = (modelo, rotulo, nome, ver, fontes, mais = {}) => ({ modelo, rotulo, nome, ver, porEmpresa: true, fontes, ...mais });
const DO_CLIENTE = Object.freeze({ porEmpresa: false });

/** O depósito do mapa usa o próprio local de estoque; o cocho, não. */
const localDoDeposito = (/** @type {any} */ r) => (String(r.categoria_ponto ?? '').toUpperCase() === 'DEPOSITO' && r.local_estoque_id ? r.local_estoque_id : null);

/** entidade → o que a prende. A Empresa tem regra própria (todo registro dela), em `empresas/empresaVinculos.js`. */
export const TIPOS_COM_VINCULOS = /** @type {Readonly<Record<string, TipoComVinculos>>} */ (Object.freeze({
  Produto: tipo('produto', 'Produto', 'nome_produto', quemVe(T.PRODUTOS), [
    { chave: 'movimentacoes_estoque', doc: 'MovimentacaoEstoque', onde: (r) => ({ produto_id: r.id }), fks: comMovimento('produto_id') },
    { chave: 'lotes_estoque', doc: 'EstoqueLoteNota', onde: (r) => ({ produto_id: r.id }) },
    { chave: 'lancamentos_financeiros', doc: 'OperacaoFinanceira', onde: (r) => itens({ produto_id: r.id }), fks: ['OperacaoFinanceiraItem.produto_id'] },
    { chave: 'tanques', rotulo: 'Bens com este produto no tanque', doc: 'BemPatrimonial', onde: (r) => ({ tanques: { some: { produtos: { some: { produto_id: r.id, ativo: true } } } } }), fks: ['TanqueBemProduto.produto_id'] },
    { chave: 'planejamentos', doc: 'ProcessoArea', onde: (r) => ({ etapas: { some: { produtos: { some: { produto_id: r.id } } } } }), fks: ['ProcessoAreaEtapaProduto.produto_id'] },
    { chave: 'formulacoes', doc: 'Formulacao', onde: (r) => ({ OR: [{ produto_id: r.id }, { ingredientes: { some: { produto_id: r.id } } }] }), fks: ['CADFORMULACAO.produto_id', 'CADFORMULACAOINGREDIENTE.produto_id'] },
    { chave: 'modelos_planejamento', doc: 'ModeloProcesso', onde: (r) => ({ etapas: { some: { produtos: { some: { produto_id: r.id } } } } }), fks: ['ModeloProcessoEtapaProduto.produto_id'] },
    ...documentosSemMovimento('produto_id'),
  ], { saemJunto: ['ProdutoUnidadeConversao.produto_id', 'ProdutoReposicaoLocal.produto_id'] }),

  LocalEstoque: tipo('localEstoque', 'Local de estoque', 'nome', quemVe(T.LOCAIS, T.MAPA_CADASTRO), [
    { chave: 'deposito_do_mapa', rotulo: 'Depósito do mapa', doc: 'PontoSuplementacao', onde: (r) => ({ local_estoque_id: r.id, categoria_ponto: 'DEPOSITO' }) },
    { chave: 'produtos', doc: 'Produto', onde: (r) => ({ local_estoque: r.nome }) },
    { chave: 'movimentacoes_estoque', doc: 'MovimentacaoEstoque', onde: (r) => ({ OR: [{ local_estoque_origem: r.id }, { local_estoque_destino: r.id }] }), fks: comMovimento('local_estoque_id') },
    { chave: 'saldo_estoque', rotulo: 'Lotes com saldo', doc: 'EstoqueLoteNota', onde: (r) => ({ local_estoque_id: r.id, quantidade_disponivel: { gt: 0 } }) },
    { chave: 'lancamentos_financeiros', doc: 'OperacaoFinanceira', onde: (r) => itens({ local_estoque_id: r.id }), fks: ['OperacaoFinanceiraItem.local_estoque_id'] },
    ...documentosSemMovimento('local_estoque_id'),
  ], { ...DO_CLIENTE, saemJunto: ['ProdutoReposicaoLocal.local_estoque_id'] }),

  Categoria: tipo('categoria', 'Categoria de produto', 'nome', quemVe(T.CATEGORIAS), [
    { chave: 'subcategorias', doc: 'Categoria', onde: (r) => ({ categoria_pai_id: r.id }), fks: ['Categoria.categoria_pai_id'] },
    { chave: 'produtos', doc: 'Produto', onde: (r) => (comTexto(r.nome) ? { categoria: igual(r.nome) } : null) },
  ], DO_CLIENTE),
  Marca: tipo('marca', 'Marca', 'nome', quemVe(T.MARCAS), [
    { chave: 'produtos', doc: 'Produto', onde: (r) => (comTexto(r.nome) ? { empresa_id: r.empresa_id, marca: igual(r.nome) } : null) },
  ]),
  UnidadeMedida: tipo('unidadeMedida', 'Unidade de medida', 'sigla', quemVe(T.UNIDADES), [
    { chave: 'produtos', doc: 'Produto', onde: (r) => (comTexto(r.sigla) ? { unidade_medida: igual(r.sigla) } : null) },
    { chave: 'movimentacoes_estoque', doc: 'MovimentacaoEstoque', onde: (r) => (comTexto(r.sigla) ? { unidade_medida: igual(r.sigla) } : null) },
    { chave: 'manejos_tecnicos', doc: 'ManejoTecnicoRebanho', onde: (r) => (comTexto(r.sigla) ? { OR: [...new Set([r.sigla, r.sigla.trim(), r.sigla.trim().toUpperCase(), r.sigla.trim().toLowerCase()])].map((v) => ({ dados: { path: ['unidade'], equals: v } })) } : null) },
  ], DO_CLIENTE),

  GrupoAtividade: tipo('grupoAtividade', 'Grupo de atividades', 'nome_grupo', quemVe(T.GRUPOS_ATIVIDADE), [
    { chave: 'tipos_tarefa', doc: 'TipoTarefa', onde: (r) => ({ grupo_atividade_id: r.id }), fks: ['TipoTarefa.grupo_atividade_id'] },
    { chave: 'tipos_atividade', doc: 'TipoAtividade', onde: (r) => ({ grupo_atividade_id: r.id }), fks: ['TipoAtividade.grupo_atividade_id'] },
    { chave: 'tarefas', doc: 'LancamentoTarefa', onde: (r) => ({ grupo_atividade_id: r.id }), fks: ['LancamentoTarefa.grupo_atividade_id'] },
  ], DO_CLIENTE),
  LancamentoTarefa: tipo('lancamentoTarefa', 'Tarefa', 'titulo', quemVe(T.GESTAO_TAREFAS, T.MAPA_GERAL), [
    { chave: 'execucao_tarefa', doc: 'HistoricoLancamentoTarefa', onde: (r) => ({ tarefa_id: r.id, evento: { in: [...EVENTOS_DE_EXECUCAO] } }) },
  ], { saemJunto: ['HistoricoLancamentoTarefa.tarefa_id', 'TarefaResponsavel.tarefa_id', 'ComentarioTarefa.tarefa_id', 'AnexoTarefa.tarefa_id'] }),
  TipoTarefa: tipo('tipoTarefa', 'Tipo de tarefa', 'nome_tipo', quemVe(T.TIPOS_TAREFA), [
    { chave: 'tarefas', doc: 'LancamentoTarefa', onde: (r) => ({ tipo_tarefa_id: r.id }), fks: ['LancamentoTarefa.tipo_tarefa_id'] },
  ], DO_CLIENTE),
  TipoAtividade: tipo('tipoAtividade', 'Tipo de atividade', 'nome', quemVe(T.TIPOS_ATIVIDADE), [
    { chave: 'tipos_tarefa', doc: 'TipoTarefa', onde: (r) => ({ tipo_atividade_id: r.id }), fks: ['TipoTarefa.tipo_atividade_id'] },
    { chave: 'modelos_planejamento', doc: 'ModeloProcesso', onde: (r) => ({ etapas: { some: { tipo_atividade_id: r.id } } }), fks: ['ModeloProcessoEtapa.tipo_atividade_id'] },
    { chave: 'planejamentos', doc: 'ProcessoArea', onde: (r) => ({ etapas: { some: { tipo_atividade_id: r.id } } }), fks: ['ProcessoAreaEtapa.tipo_atividade_id'] },
    {
      chave: 'atividades', doc: 'ApontamentoAtividade', fks: ['ApontamentoAtividade.tipo_atividade_id', 'ApontamentoAtividadeMaquina.servico_tipo_id'],
      onde: (r) => ({ OR: [{ tipo_atividade_id: r.id }, { maquinas: { some: { servico_tipo_id: r.id, excluido_em: null } } }] }),
    },
  ], DO_CLIENTE),
  ModeloProcesso: tipo('modeloProcesso', 'Modelo de planejamento', 'nome', quemVe(T.MODELOS_PROCESSO), [
    { chave: 'planejamentos', doc: 'ProcessoArea', onde: (r) => ({ modelo_processo_id: r.id }), fks: ['ProcessoArea.modelo_processo_id'] },
  ], DO_CLIENTE),

  ProcessoArea: tipo('processoArea', 'Planejamento', 'modelo_processo_nome', quemVe(T.PROCESSOS_AREA), [
    { chave: 'atividades', doc: 'ApontamentoAtividade', onde: (r) => ({ etapa: { processo_area_id: r.id } }) },
  ], { saemJunto: ['ProcessoAreaEtapa.processo_area_id'] }),

  CategoriaManejo: tipo('categoriaManejo', 'Categoria de manejo', 'nome', quemVe(T.CATEGORIAS_MANEJO), [
    { chave: 'animais_no_pasto', doc: 'PosicaoRebanho', onde: (r) => ({ categoria_manejo_id: r.id }) },
    { chave: 'entradas_animais', doc: 'EntradaAnimais', onde: (r) => ({ linhas: { some: { categoria_manejo_id: r.id } } }) },
    { chave: 'formulacoes', doc: 'Formulacao', onde: (r) => ({ regras: { some: { categoria_manejo_id: r.id } } }), fks: ['CADFORMULACAOREGRA.categoria_manejo_id'] },
    { chave: 'movimentacoes_pecuarias', doc: 'MovimentacaoPecuaria', soNaTela: true, onde: (r) => ({ empresa_id: r.empresa_id, ...noDocumento(['categoria_animal', 'categoria_nova', 'transferencia_origem', 'transferencia_destino'], r.nome) }) },
    { chave: 'manejos_tecnicos', doc: 'ManejoTecnicoRebanho', soNaTela: true, onde: (r) => ({ empresa_id: r.empresa_id, ...noDocumento(['categoria'], r.nome) }) },
    { chave: 'suplementacao_lotes', doc: 'SuplementacaoLote', soNaTela: true, onde: (r) => ({ empresa_id: r.empresa_id, ...noDocumento(['categoria'], r.nome) }) },
  ]),
  Cultura: tipo('cultura', 'Cultura', 'nome', quemVe(T.CULTURAS), [
    { chave: 'areas', doc: 'AreaPastagem', onde: (r) => ({ cultura_id: r.id }), fks: ['AreaPastagem.cultura_id'] },
    { chave: 'medicoes_forragem', doc: 'MedicaoForragem', onde: (r) => ({ cultura_id: r.id }), fks: ['MEDICAOFORRAGEM.cultura_id'] },
  ]),
  CadCurvaGanho: tipo('cadCurvaGanho', 'Curva de ganho', 'nome', quemVe(T.CURVAS_GANHO), [
    { chave: 'categorias_manejo', doc: 'CategoriaManejo', onde: (r) => ({ curva_ganho_id: r.id }), fks: ['CADCATEGORIA.curva_ganho_id'] },
  ]),
  Formulacao: tipo('formulacao', 'Formulação', 'nome', quemVe(T.FORMULACOES), [
    { chave: 'suplementacoes', doc: 'SuplementacaoEvento', onde: (r) => ({ empresa_id: r.empresa_id, ...noDocumento(['formulacao_id'], r.id) }) },
  ]),

  TipoPatrimonial: tipo('tipoPatrimonial', 'Tipo de bem', 'nome', quemVe(T.PATRIMONIO_BENS), [
    { chave: 'bens', doc: 'BemPatrimonial', onde: (r) => ({ tipo_id: r.id }), fks: ['BemPatrimonial.tipo_id'] },
  ], DO_CLIENTE),
  BemPatrimonial: tipo('bemPatrimonial', 'Bem', 'nome', quemVe(T.PATRIMONIO_BENS), [
    { chave: 'abastecimentos', doc: 'AbastecimentoBem', onde: (r) => abastecimentoCom('bem_id', r.id), fks: ['AbastecimentoBem.bem_id'] },
    {
      chave: 'atividades', doc: 'ApontamentoAtividade',
      fks: ['ApontamentoAtividadeMaquina.bem_id', 'ApontamentoAtividadeMaquina.implemento_bem_id', 'MaquinaServico.bem_id', 'MaquinaServico.implemento_bem_id'],
      // A máquina trocada na edição fica marcada como excluída na linha dela.
      onde: (r) => {
        const usa = { OR: [{ bem_id: r.id }, { implemento_bem_id: r.id }] };
        return { OR: [{ maquinas: { some: { ...usa, excluido_em: null } } }, { maquinasServico: { some: usa } }] };
      },
    },
    {
      chave: 'diario_maquina', doc: 'DiarioMaquina', fks: ['DiarioMaquina.implemento_bem_id', 'DiarioMaquina.destino_implemento_id'],
      onde: (r) => ({ OR: [{ bem_id: r.id }, { implemento_bem_id: r.id }, { destino_implemento_id: r.id }] }),
    },
    { chave: 'manutencoes', doc: 'ManutencaoBem', onde: (r) => ({ bem_id: r.id }), fks: ['ManutencaoBem.bem_id'] },
    { chave: 'planos_manutencao', doc: 'PlanoManutencaoBem', onde: (r) => ({ bem_id: r.id }), fks: ['PlanoManutencaoBem.bem_id'] },
  ], { saemJunto: ['TanqueBem.bem_id'] }),

  // ── mapa ─────────────────────────────────────────────────────────────────
  PontoSuplementacao: tipo('pontoSuplementacao', 'Cocho ou depósito do mapa', 'nome_ponto', quemVe(T.MAPA_GERAL, T.MAPA_CADASTRO), [
    { chave: 'leituras_cocho', doc: 'LeituraCocho', onde: (r) => ({ ponto_suplementacao_id: r.id }), fks: ['LEITURACOCHO.ponto_suplementacao_id'] },
    { chave: 'lancamentos_suplementacao', doc: 'SuplementacaoEvento', onde: (r) => noDocumento(['ponto_suplementacao_id', 'deposito_id'], r.id) },
    {
      chave: 'movimentacoes_estoque', doc: 'MovimentacaoEstoque',
      onde: (r) => {
        const local = localDoDeposito(r);
        return { OR: [{ ponto_suplementacao_id: r.id }, { deposito_id: r.id }, ...(local ? [{ local_estoque_origem: local }, { local_estoque_destino: local }] : [])] };
      },
    },
    { chave: 'lancamentos_tarefa', doc: 'LancamentoTarefa', onde: (r) => ({ ponto_suplementacao_id: r.id }) },
    { chave: 'saldo_estoque', doc: 'EstoqueLoteNota', onde: (r) => (localDoDeposito(r) ? { local_estoque_id: localDoDeposito(r) } : null) },
    { chave: 'lancamentos_financeiros', doc: 'OperacaoFinanceira', onde: (r) => (localDoDeposito(r) ? itens({ local_estoque_id: localDoDeposito(r) }) : null) },
    { chave: 'abastecimentos', doc: 'AbastecimentoBem', onde: (r) => (localDoDeposito(r) ? abastecimentoCom('local_estoque_id', localDoDeposito(r)) : null) },
  ]),
  Bebedouro: tipo('bebedouro', 'Bebedouro', 'nome', quemVe(T.BEBEDOUROS, T.MAPA_CADASTRO), [
    { chave: 'historico', doc: 'BebedouroHistorico', onde: (r) => noDocumento(['bebedouro_id'], r.id) },
    { chave: 'sanidade', doc: 'BebedouroSanidade', onde: (r) => noDocumento(['bebedouro_id'], r.id) },
  ]),
  // Excluir a área é inativar: o servidor recusa com planejamento ou com gado dentro; o resto quem confere é a tela.
  AreaPastagem: tipo('areaPastagem', 'Área', 'nome', quemVe(T.MAPA_GERAL, T.MAPA_CADASTRO, T.SETORES), [
    { chave: 'planejamentos', doc: 'ProcessoArea', onde: (r) => ({ area_id: r.id }), fks: ['ProcessoArea.area_id'] },
    { chave: 'entradas_animais', doc: 'EntradaAnimais', soNaTela: true, onde: (r) => ({ area_destino_id: r.id }), fks: ['CADANIMAIS.area_destino_id'] },
    { chave: 'movimentacoes_rebanho', doc: 'MovimentacaoMapa', soNaTela: true, onde: (r) => ({ empresa_id: r.empresa_id, ...noDocumento(['area_id', 'area_origem_id', 'area_destino_id'], r.id) }) },
    { chave: 'movimentacoes_pecuarias', doc: 'MovimentacaoPecuaria', soNaTela: true, onde: (r) => ({ empresa_id: r.empresa_id, ...noDocumento(['area_origem_id', 'area_destino_id'], r.id) }) },
    { chave: 'suplementacoes', doc: 'SuplementacaoEvento', soNaTela: true, onde: (r) => ({ empresa_id: r.empresa_id, OR: [{ dados: { path: ['area_id'], equals: r.id } }, { dados: { path: ['area_ids'], array_contains: r.id } }] }) },
    { chave: 'cochos_depositos', doc: 'PontoSuplementacao', soNaTela: true, onde: (r) => ({ OR: [{ area_vinculada_id: r.id }, { area_vinculada_ids: { has: r.id } }] }) },
    { chave: 'tarefas', doc: 'LancamentoTarefa', soNaTela: true, onde: (r) => ({ area_id: r.id }), fks: ['LancamentoTarefa.area_id'] },
    { chave: 'manejos_tecnicos', doc: 'ManejoTecnicoRebanho', soNaTela: true, onde: (r) => ({ empresa_id: r.empresa_id, ...noDocumento(['area_id'], r.id) }) },
    { chave: 'bebedouros', doc: 'Bebedouro', soNaTela: true, onde: (r) => ({ ativo: true, OR: [{ pasto_id: r.id }, { area_vinculada_ids: { has: r.id } }] }) }, // como a tela: o inativo não prende
    // Só o grupo com cabeças: o que ficou zerado não é gado no pasto.
    { chave: 'animais_no_pasto', doc: 'PosicaoRebanho', onde: (r) => ({ area_id: r.id, quantidade_cabecas: { gt: 0 } }), fks: ['PosicaoRebanho.area_id'] },
    usadoPor('ApontamentoAtividade', 'atividades', 'ApontamentoAtividade', 'area_id'),
    usadoPor('MedicaoForragem', 'medicoes_forragem', 'MEDICAOFORRAGEM', 'area_id'),
    usadoPor('BemPatrimonial', 'bens', 'BemPatrimonial', 'area_id'),
    abastecimentosQueUsam('area_id'),
  ]),

  // ── cadastros que só se inativam ─────────────────────────────────────────
  Fornecedor: tipo('fornecedor', 'Parceiro', 'nome', quemVe(T.PARCEIROS), [
    { chave: 'lotes', doc: 'EntradaAnimais', onde: (r) => ({ fornecedor_id: r.id }) },
    { chave: 'notas', doc: 'EstoqueLoteNota', onde: (r) => ({ fornecedor_id: r.id }) },
    { chave: 'movimentacoes', doc: 'MovimentacaoEstoque', onde: (r) => ({ fornecedor_id: r.id }) },
    {
      chave: 'operacoes_financeiras', doc: 'OperacaoFinanceira', fks: ['OperacaoFinanceira.parceiro_id', 'TituloFinanceiro.parceiro_id', 'OperacaoFinanceiraDespesa.fornecedor_id'],
      onde: (r) => ({ OR: [{ parceiro_id: r.id }, { titulos: { some: { parceiro_id: r.id } } }, { despesas: { some: { fornecedor_id: r.id } } }] }),
    },
    { chave: 'bens', doc: 'BemPatrimonial', onde: (r) => ({ OR: [{ proprietario_parceiro_id: r.id }, { fornecedor_parceiro_id: r.id }] }), fks: ['BemPatrimonial.proprietario_parceiro_id', 'BemPatrimonial.fornecedor_parceiro_id'] },
    {
      chave: 'processos', doc: 'ApontamentoAtividade',
      fks: ['ApontamentoAtividade.operador_id', 'ApontamentoAtividadeMaquina.operador_id', 'ApontamentoAtividadeMaoObra.parceiro_id', 'MaquinaServico.operador_id'],
      onde: (r) => ({ OR: [{ operador_id: r.id }, { maoObra: { some: { parceiro_id: r.id } } }, { maquinas: { some: { operador_id: r.id } } }, { maquinasServico: { some: { operador_id: r.id } } }] }),
    },
    { chave: 'entradas_estoque', doc: 'EntradaEstoque', fks: ['EntradaEstoque.fornecedor_id', 'EntradaEstoqueDespesa.fornecedor_id'], onde: (r) => ({ OR: [{ fornecedor_id: r.id }, { despesas: { some: { fornecedor_id: r.id } } }] }) },
    { chave: 'diario_maquina', doc: 'DiarioMaquina', onde: (r) => ({ operador_id: r.id }), fks: ['DiarioMaquina.operador_id'] },
    { chave: 'manutencoes', doc: 'ManutencaoBem', onde: (r) => ({ oficina_id: r.id }), fks: ['ManutencaoBem.oficina_id'] },
    // D-PROD-760: quem abasteceu.
    { chave: 'abastecimentos', doc: 'AbastecimentoBem', onde: (r) => abastecimentoCom('responsavel_id', r.id), fks: ['AbastecimentoBem.responsavel_id'] },
  ], { soInativa: true }),
  CentroCusto: tipo('centroCusto', 'Centro de custo', 'nome', quemVe(T.CENTROS_CUSTO), [
    financeiroRateado('centro_custo_id'),
    usadoPor('CentroCusto', 'subcentros', 'CentroCusto', 'pai_id'),
    { chave: 'centros_resultado', doc: 'CentroResultado', prende: false, onde: (r) => ({ vinculos: { some: { centro_custo_id: r.id } } }), fks: ['CentroCustoResultado.centro_custo_id'] },
    usadoPor('BemPatrimonial', 'bens', 'BemPatrimonial', 'centro_custo_id'),
    abastecimentosQueUsam('centro_custo_id'),
    usadoPor('EntradaEstoque', 'entradas_estoque', 'EntradaEstoque', 'centro_custo_id'),
    usadoPor('SaidaEstoque', 'saidas_estoque', 'SaidaEstoque', 'centro_custo_id'),
    usadoPor('AjusteEstoque', 'ajustes_estoque', 'AjusteEstoque', 'centro_custo_id'),
    usadoPor('ApontamentoAtividade', 'atividades', 'ApontamentoAtividade', 'centro_custo_id'),
  ], { soInativa: true }),
  CentroResultado: tipo('centroResultado', 'Centro de resultado', 'nome', quemVe(T.CENTROS_RESULTADO), [
    financeiroRateado('centro_resultado_id'),
    usadoPor('CentroResultado', 'subcentros', 'CentroResultado', 'pai_id'),
    { chave: 'centros_custo', doc: 'CentroCusto', prende: false, onde: (r) => ({ vinculos: { some: { centro_resultado_id: r.id } } }), fks: ['CentroCustoResultado.centro_resultado_id'] },
    usadoPor('EntradaEstoque', 'entradas_estoque', 'EntradaEstoque', 'centro_resultado_id'),
    usadoPor('SaidaEstoque', 'saidas_estoque', 'SaidaEstoque', 'centro_resultado_id'),
    usadoPor('AjusteEstoque', 'ajustes_estoque', 'AjusteEstoque', 'centro_resultado_id'),
  ], { soInativa: true }),
  NaturezaFinanceira: tipo('naturezaFinanceira', 'Natureza financeira', 'nome', quemVe(T.NATUREZAS_FINANCEIRAS), [
    financeiroRateado('natureza_id'),
    usadoPor('NaturezaFinanceira', 'subnaturezas', 'NaturezaFinanceira', 'pai_id'),
  ], { soInativa: true }),
  Setor: tipo('setor', 'Setor', 'nome', quemVe(T.SETORES, T.MAPA_CADASTRO), [
    usadoPor('AreaPastagem', 'areas', 'AreaPastagem', 'setor_id'),
    usadoPor('EntradaAnimais', 'entradas_animais', 'CADANIMAIS', 'setor_id'),
    abastecimentosQueUsam('setor_id'),
    { chave: 'cochos_depositos', doc: 'PontoSuplementacao', prende: false, onde: (r) => ({ setor_id: r.id }) },
    { chave: 'bebedouros', doc: 'Bebedouro', prende: false, onde: (r) => ({ setor_id: r.id }) },
  ], { soInativa: true }),
}));

/** @param {unknown} entidade @returns {TipoComVinculos|null} */
export const tipoComVinculos = (entidade) => (typeof entidade === 'string' && Object.hasOwn(TIPOS_COM_VINCULOS, entidade) ? TIPOS_COM_VINCULOS[entidade] : null);

/** Os lançamentos: quem prende sai do comando que exclui (`vinculosLancamentos.js`); aqui, só quem vê a tela de cada um. */
const LANCAMENTOS = Object.freeze(/** @type {Record<string, (aut: Autorizacao) => boolean>} */ ({
  EntradaEstoque: quemVe(T.ESTOQUE),
  SaidaEstoque: quemVe(T.ESTOQUE),
  AjusteEstoque: quemVe(T.ESTOQUE),
  OperacaoFinanceira: quemVe(T.LANCAMENTOS_FINANCEIROS),
  ApontamentoAtividade: quemVe(T.LANCAR_ATIVIDADE, T.PROCESSOS_AREA),
  Lote: quemVe(T.LOTES),
  MovimentacaoMapa: quemVe(T.MAPA_GERAL, T.LOTES),
  LeituraCocho: (aut) => mapaPermite(aut, 'lancar_suplementacao') || telaPermite(aut, T.MAPA_GERAL, 'visualizar'),
}));

/** Tudo que tem a ação Vínculos. */
export const ENTIDADES_COM_VINCULOS = Object.freeze(['Empresa', ...Object.keys(TIPOS_COM_VINCULOS), ...Object.keys(LANCAMENTOS)]);

/** Vê os vínculos quem vê a tela do registro. @param {Autorizacao} aut @param {unknown} entidade */
export const podeVerVinculos = (aut, entidade) => {
  if (entidade === 'Empresa') return telaPermite(aut, T.EMPRESA, 'visualizar');
  const ver = tipoComVinculos(entidade)?.ver ?? (typeof entidade === 'string' && Object.hasOwn(LANCAMENTOS, entidade) ? LANCAMENTOS[entidade] : null);
  return Boolean(ver?.(aut));
};
