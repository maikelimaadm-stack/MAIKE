/**
 * Provas do preflight de schema (PR145-R5, D-PROD-72).
 *
 * Nenhum caso toca banco: o veredito é uma função pura sobre o que as consultas
 * devolvem. A execução real contra o banco local no estado de produção está em
 * `docs/engineering/evidencias/catalogo-icones-lotes-01/rollout-r5/`.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { avaliarPreflight, CONSULTAS, COLUNAS_EXIGIDAS, TABELAS_PROTEGIDAS } from '../../deploy/preflightSchemaLib.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PASTAS = ['20261028240000_p8', '20261029300000_admin', '20261029400000_papel'];
const aplicadas = (nomes) => nomes.map((migration_name) => ({ migration_name, concluida: true, revertida: false }));
const COLUNAS_OK = [
  { table_name: 'Usuario', column_name: 'papel_tenant' },
  // D-PROD-187: o nome físico novo da Categoria de Manejo.
  { table_name: 'CADCATEGORIA', column_name: 'idade_minima_meses' },
  // D-PROD-195: a curva de ganho obrigatória da categoria.
  { table_name: 'CADCATEGORIA', column_name: 'curva_ganho_id' },
  // D-PROD-198: peso objetivo da categoria.
  { table_name: 'CADCATEGORIA', column_name: 'peso_objetivo_kg' },
  { table_name: 'CADANIMAIS', column_name: 'excluido_em' },
  { table_name: 'CADANIMAIS', column_name: 'excluido_por_usuario_id' },
  { table_name: 'Cliente', column_name: 'sessao_epoca' },
  { table_name: 'Usuario', column_name: 'sessao_epoca' },
  { table_name: 'Usuario', column_name: 'troca_senha_pendente' },
  // D-PROD-162: o backend do Patrimônio simplificado lê estas colunas.
  { table_name: 'AbastecimentoBem', column_name: 'quantidade' },
  { table_name: 'AbastecimentoBem', column_name: 'unidade' },
  { table_name: 'TanqueBemProduto', column_name: 'produto_id' },
  // D-PROD-383: as atividades saíram (as 16 tabelas); as colunas delas não são mais exigidas (D-PROD-200, D-PROD-202,
  // D-PROD-207, D-PROD-249, D-PROD-274, D-PROD-276, D-PROD-283, D-PROD-310 e D-PROD-323).
  // D-PROD-202: o custo de uso do bem e o teto do salto do medidor.
  { table_name: 'BemPatrimonial', column_name: 'custo_uso_unitario' },
  { table_name: 'TipoPatrimonial', column_name: 'salto_maximo_medidor' },
  // D-PROD-203: as 3 tabelas das Formulações.
  { table_name: 'CADFORMULACAO', column_name: 'percentual_pv_padrao' },
  { table_name: 'CADFORMULACAOINGREDIENTE', column_name: 'quantidade_kg' },
  { table_name: 'CADFORMULACAOREGRA', column_name: 'consome' },
  // D-PROD-205: a leitura de cocho.
  { table_name: 'LEITURACOCHO', column_name: 'escore' },
  // D-PROD-206: a faixa do farol de consumo.
  { table_name: 'CADFORMULACAO', column_name: 'faixa_tolerancia_percentual' },
  // D-PROD-208: Funcionario saiu; o papel funcionário no parceiro.
  { table_name: 'Fornecedor', column_name: 'funcionario_tipo' },
  // D-PROD-210: a base do consumo e os gramas da regra.
  { table_name: 'CADFORMULACAO', column_name: 'base_consumo' },
  { table_name: 'CADFORMULACAOREGRA', column_name: 'g_cab_dia' },
  // D-PROD-215: o Cadastro de Culturas (tabela nova).
  { table_name: 'CADCULTURAS', column_name: 'altura_entrada_cm' },
  // D-PROD-216: a Área ligada à Cultura.
  { table_name: 'AreaPastagem', column_name: 'cultura_id' },
  // D-PROD-219: a Medição de Forragem (tabela nova).
  { table_name: 'MEDICAOFORRAGEM', column_name: 'massa_seca_kg_ha' },
  // D-PROD-223: os dias de descanso da cultura e os parâmetros próprios do pasto.
  { table_name: 'CADCULTURAS', column_name: 'dias_descanso' },
  { table_name: 'AreaPastagem', column_name: 'altura_entrada_cm' },
  { table_name: 'AreaPastagem', column_name: 'altura_saida_cm' },
  { table_name: 'AreaPastagem', column_name: 'dias_descanso' },
  // D-PROD-272: as 3 tabelas do ajuste de inventário.
  { table_name: 'AjusteEstoque', column_name: 'numero' },
  { table_name: 'AjusteEstoqueItem', column_name: 'contado_estoque' },
  { table_name: 'AjusteEstoqueEvento', column_name: 'motivo' },
  // D-PROD-274: a carência do produto.
  { table_name: 'Produto', column_name: 'carencia_dias' },
  // D-PROD-279: o produto do implemento (4 colunas anuláveis em TipoPatrimonial).
  { table_name: 'TipoPatrimonial', column_name: 'usa_produto' },
  { table_name: 'TipoPatrimonial', column_name: 'forma_produto' },
  { table_name: 'TipoPatrimonial', column_name: 'capacidade' },
  { table_name: 'TipoPatrimonial', column_name: 'capacidade_unidade' },
  // D-PROD-282: o controle de lote (Produto e camada).
  { table_name: 'Produto', column_name: 'controla_lote' },
  { table_name: 'Produto', column_name: 'controla_validade' },
  { table_name: 'EstoqueLoteNota', column_name: 'lote_fabricante' },
  { table_name: 'EstoqueLoteNota', column_name: 'data_validade' },
  // D-PROD-288: as unidades de conversão do produto e o consumo da formulação.
  { table_name: 'ProdutoUnidadeConversao', column_name: 'fator' },
  { table_name: 'CADFORMULACAO', column_name: 'consumo_minimo_pv' },
  // D-PROD-297: o produto do implemento no próprio bem.
  { table_name: 'BemPatrimonial', column_name: 'usa_produto' },
  { table_name: 'BemPatrimonial', column_name: 'forma_produto' },
  { table_name: 'BemPatrimonial', column_name: 'capacidade' },
  { table_name: 'BemPatrimonial', column_name: 'capacidade_unidade' },
  // D-PROD-310: a unidade de conversão digitada no cocho e na transferência.
  { table_name: 'MovimentacaoEstoque', column_name: 'unidade_lancamento' },
  { table_name: 'MovimentacaoEstoque', column_name: 'quantidade_lancamento' },
  { table_name: 'MovimentacaoEstoque', column_name: 'fator_lancamento' },
  // D-PROD-323: a quantidade padrão do produto.
  { table_name: 'Produto', column_name: 'quantidade_padrao' },
  { table_name: 'Produto', column_name: 'quantidade_padrao_unidade' },
  // D-PROD-392: as tarefas no padrão de campo (prazo com hora, tempo, autor do histórico e as 3 tabelas novas).
  { table_name: 'LancamentoTarefa', column_name: 'hora_prevista' },
  { table_name: 'LancamentoTarefa', column_name: 'trabalhado_segundos' },
  { table_name: 'LancamentoTarefa', column_name: 'em_andamento_desde' },
  { table_name: 'HistoricoLancamentoTarefa', column_name: 'autor_id' },
  { table_name: 'HistoricoLancamentoTarefa', column_name: 'autor_nome' },
  { table_name: 'TarefaResponsavel', column_name: 'usuario_id' },
  { table_name: 'ComentarioTarefa', column_name: 'texto' },
  { table_name: 'AnexoTarefa', column_name: 'tipo' },
  // D-PROD-396: as linhas da entrada de animais e as 8 colunas da compra no Lote.
  { table_name: 'CADANIMAISLINHA', column_name: 'cabecas' },
  { table_name: 'CADANIMAIS', column_name: 'peso_origem_total_kg' },
  { table_name: 'CADANIMAIS', column_name: 'peso_chegada_total_kg' },
  { table_name: 'CADANIMAIS', column_name: 'preco_forma' },
  { table_name: 'CADANIMAIS', column_name: 'preco_valor' },
  { table_name: 'CADANIMAIS', column_name: 'valor_comissao' },
  { table_name: 'CADANIMAIS', column_name: 'valor_outras_despesas' },
  { table_name: 'CADANIMAIS', column_name: 'divisor_arroba' },
  { table_name: 'CADANIMAIS', column_name: 'operacao_financeira_id' },
  // D-PROD-400: a origem da partida, o modelo da fazenda, a data do identificador, o evento do nascimento e as 3 tabelas
  // da migração do modelo do rebanho.
  { table_name: 'PartidaRebanho', column_name: 'origem_id' },
  { table_name: 'RebanhoLedgerAtivacao', column_name: 'modelo' },
  { table_name: 'RebanhoLedgerAtivacao', column_name: 'modelo_ativado_em' },
  { table_name: 'RebanhoLedgerAtivacao', column_name: 'modelo_ativado_por_usuario_id' },
  { table_name: 'PosicaoRebanho', column_name: 'identificador_desde' },
  { table_name: 'CADANIMAIS', column_name: 'nascimento_evento_id' },
  // D-PROD-437 (cocho, fatia 1): as 5 colunas novas da leitura de cocho.
  { table_name: 'LEITURACOCHO', column_name: 'sobra_estimada_kg' },
  { table_name: 'LEITURACOCHO', column_name: 'sobra_esperada_kg' },
  { table_name: 'LEITURACOCHO', column_name: 'desvio_percentual' },
  { table_name: 'LEITURACOCHO', column_name: 'motivo_desvio' },
  { table_name: 'LEITURACOCHO', column_name: 'cocho_precisa' },
  // D-PROD-438 (cocho, fatia 2): o fator de consumo do grupo na posição do rebanho.
  { table_name: 'PosicaoRebanho', column_name: 'fator_consumo' },
  // ATIVIDADES-A: o "Gera atividade" do tipo de tarefa.
  { table_name: 'TipoTarefa', column_name: 'tipo_atividade_id' },
  // MAIKE-UA-FORRAGEM: a regra da UA da fazenda, a UA por cabeça da categoria e a forragem da cultura (kg de MS por cm e
  // o crescimento de cada mês).
  { table_name: 'Empresa', column_name: 'ua_modelo' },
  { table_name: 'Empresa', column_name: 'ua_percentual_pv' },
  { table_name: 'CADCATEGORIA', column_name: 'ua_cabeca' },
  { table_name: 'CADCULTURAS', column_name: 'kg_ms_por_cm' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_jan' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_fev' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_mar' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_abr' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_mai' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_jun' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_jul' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_ago' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_set' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_out' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_nov' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_dez' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_aguas' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_transicao' },
  { table_name: 'CADCULTURAS', column_name: 'crescimento_seca' },
  // MAIKE-EXCLUIR-CONTA: a exclusão lógica da conta (usuário) e da organização (cliente).
  { table_name: 'Usuario', column_name: 'excluido_em' },
  { table_name: 'Cliente', column_name: 'excluido_em' },
  // MAIKE-DONO-ORGANIZACAO: o dono da organização.
  { table_name: 'Cliente', column_name: 'dono_usuario_id' },
  // ATIVIDADES-B: as etapas do modelo de processo.
  { table_name: 'ModeloProcessoEtapa', column_name: 'tipo_atividade_id' },
  // ATIVIDADES-C: o processo aplicado na área e as etapas dele.
  { table_name: 'ProcessoArea', column_name: 'modelo_processo_id' },
  { table_name: 'ProcessoAreaEtapa', column_name: 'tipo_atividade_id' },
  // ATIVIDADES-D: a situação da etapa e o apontamento do dia.
  { table_name: 'ProcessoAreaEtapa', column_name: 'situacao' },
  { table_name: 'ApontamentoAtividade', column_name: 'processo_area_etapa_id' },
  // ATIVIDADES-E1: os produtos na atividade e a exclusão lógica do apontamento.
  { table_name: 'ApontamentoAtividade', column_name: 'excluido_em' },
  { table_name: 'ProcessoAreaEtapaProduto', column_name: 'produto_id' },
  { table_name: 'ApontamentoAtividadeProduto', column_name: 'movimentacao_estoque_id' },
  // ATIVIDADES-E2: as máquinas e a mão de obra do apontamento.
  { table_name: 'ApontamentoAtividadeMaquina', column_name: 'leitura_final' },
  { table_name: 'ApontamentoAtividadeMaoObra', column_name: 'parceiro_id' },
  // MAIKE-ID-GLOBAL: o número de cada lançamento.
  { table_name: 'registro_global', column_name: 'id_global' },
  // D-PROD-575 (MAIKE-REBANHO-LOTES-01): lote operacional independente da categoria e do identificador.
  { table_name: 'LoteOperacional', column_name: 'nome_normalizado' },
  { table_name: 'PosicaoRebanho', column_name: 'lote_operacional_id' },
  { table_name: 'CADANIMAIS', column_name: 'lote_operacional_id' },
  { table_name: 'ProdutoReposicaoLocal', column_name: 'ponto_reposicao' },
  // D-PROD-591: as automações do MAK IA e os avisos que elas deixam.
  { table_name: 'Automacao', column_name: 'cursor_eventos' },
  { table_name: 'AvisoInterno', column_name: 'chave' },
  // D-PROD-731 — automações por regra e central de avisos.
  { table_name: 'Automacao', column_name: 'definicao_id' },
  { table_name: 'AvisoInterno', column_name: 'situacoes' },
  { table_name: 'AvisoDaPessoa', column_name: 'lido_em' },
  { table_name: 'PreferenciaDeAviso', column_name: 'desligadas' },
  { table_name: 'AutomacaoExecucao', column_name: 'resultado' },
  { table_name: 'PropostaAutomacao', column_name: 'situacao' },
  // D-PROD-733 — importador de planilhas.
  { table_name: 'Importacao', column_name: 'simulacao_digest' },
  { table_name: 'ImportacaoLinha', column_name: 'recibo' },
  { table_name: 'ModeloDeImportacao', column_name: 'documento' },
  { table_name: 'RelatorioSalvo', column_name: 'documento' },
  // D-PROD-755 e D-PROD-756: os documentos e os canais do MAK IA.
  { table_name: 'DocumentoAssistente', column_name: 'caminho' },
  { table_name: 'VinculoCanal', column_name: 'epoca_usuario' },
  { table_name: 'CodigoCanal', column_name: 'resumo' },
  { table_name: 'MensagemCanal', column_name: 'conteudo' },
  { table_name: 'EnvioCanal', column_name: 'situacao' },
  { table_name: 'PropostaCanal', column_name: 'corpo' },
  // D-PROD-748: os campos a mais nos cadastros.
  { table_name: 'BemPatrimonial', column_name: 'extras' },
  { table_name: 'Fornecedor', column_name: 'extras' },
  { table_name: 'LocalEstoque', column_name: 'extras' },
  { table_name: 'Produto', column_name: 'extras' },
  { table_name: 'Setor', column_name: 'extras' },
  { table_name: 'AbastecimentoBem', column_name: 'extras' },
  { table_name: 'ApontamentoAtividade', column_name: 'extras' },
  { table_name: 'CADANIMAIS', column_name: 'extras' },
  // D-PROD-817: os comentários e as visões guardadas do MAK Studio.
  { table_name: 'RegistroStudioComentario', column_name: 'marcados' },
  { table_name: 'VisaoStudio', column_name: 'dados' },
  // D-PROD-741: os registros do MAK Studio, com o índice, os efeitos e as fotos.
  { table_name: 'RegistroStudio', column_name: 'valores' },
  { table_name: 'RegistroStudioIndice', column_name: 'campo_id' },
  { table_name: 'RegistroStudioEfeito', column_name: 'chave' },
  { table_name: 'RegistroStudioArquivo', column_name: 'tamanho' },
  // D-PROD-592: a base de conhecimento do MAK IA e as anotações do assistente.
  { table_name: 'DocumentoConhecimento', column_name: 'versao' },
  { table_name: 'MemoriaAssistente', column_name: 'usuario_id' },
  // D-PROD-608: as máquinas do serviço, o diário de cada máquina, a conclusão do serviço e o operador no lançamento.
  { table_name: 'MaquinaServico', column_name: 'ativo' },
  { table_name: 'DiarioMaquina', column_name: 'operation_id' },
  { table_name: 'DiarioMaquinaProduto', column_name: 'movimentacao_estoque_id' },
  { table_name: 'ServicoConcluido', column_name: 'servico_id' },
  { table_name: 'ApontamentoAtividade', column_name: 'operador_id' },
  { table_name: 'ApontamentoAtividadeMaquina', column_name: 'servico_tipo_id' },
  // D-PROD-623: a conversa do MAK IA guardada no servidor.
  { table_name: 'ConversaAssistente', column_name: 'mensagens' },
  // D-PROD-627: a vigência dos POPs do MAK IA.
  { table_name: 'DocumentoConhecimento', column_name: 'situacao' },
  { table_name: 'Empresa', column_name: 'visualizacao_rebanho' },
  // D-PROD-644: a manutenção do bem, o plano de preventiva e a correção sem estorno do diário.
  { table_name: 'ManutencaoBem', column_name: 'operation_id' },
  { table_name: 'ManutencaoBemItem', column_name: 'movimentacao_estorno_id' },
  { table_name: 'PlanoManutencaoBem', column_name: 'intervalo_medidor' },
  { table_name: 'DiarioMaquina', column_name: 'excluido_em' },
  { table_name: 'DiarioMaquinaProduto', column_name: 'movimentacao_estorno_id' },
  // D-PROD-672: desconto e acréscimo na entrada do Estoque.
  { table_name: 'EntradaEstoqueItem', column_name: 'valor_desconto' },
  { table_name: 'EntradaEstoque', column_name: 'valor_desconto_geral' },
  // D-PROD-672: valores da compra na Central (despesas de aquisição e ajustes da linha).
  { table_name: 'OperacaoFinanceiraDespesa', column_name: 'cobranca' },
  { table_name: 'OperacaoFinanceira', column_name: 'valor_despesas_externas' },
  { table_name: 'OperacaoFinanceiraItem', column_name: 'valor_despesas_externas' },
  // D-PROD-671: vínculos Estoque × Financeiro.
  { table_name: 'OperacaoFinanceira', column_name: 'efeito_estoque' },
  { table_name: 'EntradaEstoque', column_name: 'operacao_financeira_id' },
  { table_name: 'SaidaEstoque', column_name: 'documento_numero' },
  // D-PROD-673: lote e validade na linha do lançamento.
  { table_name: 'OperacaoFinanceiraItem', column_name: 'lote_fabricante' },
  // D-PROD-703: a rastreabilidade da trilha e a base original do plano de manutenção.
  { table_name: 'AuditLog', column_name: 'aparelho_id' },
  { table_name: 'PlanoManutencaoBem', column_name: 'base_data' },
  // D-PROD-730: a lixeira, que toda exclusão grava.
  { table_name: 'ItemLixeira', column_name: 'expira_em' },
  // D-PROD-740 e D-PROD-731: as definições, as automações por regra e a central de avisos.
  { table_name: 'Automacao', column_name: 'definicao_id' },
  { table_name: 'AvisoInterno', column_name: 'situacoes' },
  { table_name: 'AvisoDaPessoa', column_name: 'lido_em' },
  { table_name: 'PreferenciaDeAviso', column_name: 'desligadas' },
  { table_name: 'AutomacaoExecucao', column_name: 'resultado' },
  { table_name: 'PropostaAutomacao', column_name: 'situacao' },
  { table_name: 'Definicao', column_name: 'situacao' },
  { table_name: 'DefinicaoVersao', column_name: 'documento' },
  // D-PROD-760: o abastecimento único, lido com as colunas novas.
  { table_name: 'AbastecimentoBem', column_name: 'versao_de_id' },
];
const TABELAS_OK = TABELAS_PROTEGIDAS.map((tabela) => ({ tabela, rls: true }));
const PAPEIS_OK = { clientes_com_usuario_ativo: 1, administradores_ativos: 1, clientes_sem_administrador: 0 };
const pronto = (extra = {}) => ({
  pastas: PASTAS,
  migrations: aplicadas(PASTAS),
  colunas: COLUNAS_OK,
  tabelas: TABELAS_OK,
  grants: [],
  papeis: PAPEIS_OK,
  ...extra,
});

test('PF-01 schema completo, RLS e sem grants → ok', () => {
  const r = avaliarPreflight(pronto());
  assert.equal(r.ok, true);
  assert.deepEqual(r.falhas, []);
  assert.equal(r.resumo.migrations_aplicadas, 3);
});

test('PF-02 banco no estado atual de produção (sem as migrations da PR) → falha e lista o que falta', () => {
  const r = avaliarPreflight(pronto({ migrations: aplicadas(['20261028240000_p8']), colunas: [], tabelas: [], papeis: null }));
  assert.equal(r.ok, false);
  assert.match(r.falhas.join('\n'), /migrations pendentes \(2\): 20261029300000_admin, 20261029400000_papel/);
  assert.match(r.falhas.join('\n'), /Usuario\.papel_tenant/);
  assert.match(r.falhas.join('\n'), /CADCATEGORIA\.idade_minima_meses/);
  assert.match(r.falhas.join('\n'), /CADCATEGORIA\.curva_ganho_id/);
  assert.match(r.falhas.join('\n'), /CADCATEGORIA\.peso_objetivo_kg/);
  for (const k of ['BemPatrimonial.custo_uso_unitario', 'TipoPatrimonial.salto_maximo_medidor']) {
    assert.ok(r.falhas.join('\n').includes(k), k);
  }
  assert.match(r.falhas.join('\n'), /CADFORMULACAO\.percentual_pv_padrao/);
  assert.match(r.falhas.join('\n'), /CADFORMULACAOINGREDIENTE\.quantidade_kg/);
  assert.match(r.falhas.join('\n'), /CADFORMULACAOREGRA\.consome/);
  assert.match(r.falhas.join('\n'), /LEITURACOCHO\.escore/);
  assert.match(r.falhas.join('\n'), /CADCULTURAS\.altura_entrada_cm/);
  assert.match(r.falhas.join('\n'), /AreaPastagem\.cultura_id/);
  assert.match(r.falhas.join('\n'), /MEDICAOFORRAGEM\.massa_seca_kg_ha/);
  assert.match(r.falhas.join('\n'), /CADCULTURAS\.dias_descanso/);
  assert.match(r.falhas.join('\n'), /AreaPastagem\.altura_entrada_cm/);
  assert.match(r.falhas.join('\n'), /AreaPastagem\.altura_saida_cm/);
  assert.match(r.falhas.join('\n'), /AreaPastagem\.dias_descanso/);
  for (const k of ['AjusteEstoque.numero', 'AjusteEstoqueItem.contado_estoque', 'AjusteEstoqueEvento.motivo']) {
    assert.ok(r.falhas.join('\n').includes(k), k);
  }
  for (const k of ['Fornecedor.funcionario_tipo', 'Produto.carencia_dias', 'Produto.quantidade_padrao', 'Produto.quantidade_padrao_unidade']) {
    assert.ok(r.falhas.join('\n').includes(k), k);
  }
  assert.match(r.falhas.join('\n'), /tabelas ausentes: .*AdminPrincipalMaike/);
});

test('PF-02b S04-P1: sem as colunas sessao_epoca o runtime novo não pode subir → falha nomeando cada uma', () => {
  const r = avaliarPreflight(pronto({ colunas: COLUNAS_OK.filter((c) => c.column_name !== 'sessao_epoca') }));
  assert.equal(r.ok, false);
  assert.match(r.falhas.join('\n'), /Cliente\.sessao_epoca/);
  assert.match(r.falhas.join('\n'), /Usuario\.sessao_epoca/);
});

test('PF-02c S04-P2: sem Usuario.troca_senha_pendente o runtime novo não pode subir → falha nomeando a coluna', () => {
  const r = avaliarPreflight(pronto({ colunas: COLUNAS_OK.filter((c) => c.column_name !== 'troca_senha_pendente') }));
  assert.equal(r.ok, false);
  assert.match(r.falhas.join('\n'), /Usuario\.troca_senha_pendente/);
});

test('PF-03 migration com falha registrada (iniciada e não concluída) → falha', () => {
  const migrations = [...aplicadas(PASTAS.slice(0, 2)), { migration_name: PASTAS[2], concluida: false, revertida: false }];
  const r = avaliarPreflight(pronto({ migrations }));
  assert.equal(r.ok, false);
  assert.match(r.falhas.join('\n'), /com falha registrada: 20261029400000_papel/);
});

test('PF-04 tabela protegida sem RLS ou com grant para anon/authenticated → falha', () => {
  const tabelas = TABELAS_OK.map((t) => (t.tabela === 'SessaoAdminMaike' ? { ...t, rls: false } : t));
  const r = avaliarPreflight(pronto({ tabelas, grants: [{ tabela: 'AdminPrincipalMaike', grantee: 'anon' }] }));
  assert.equal(r.ok, false);
  assert.match(r.falhas.join('\n'), /sem RLS: SessaoAdminMaike/);
  assert.match(r.falhas.join('\n'), /AdminPrincipalMaike→anon/);
});

test('PF-05 cliente sem administrador: aviso por padrão, falha com --exigir-admin-por-cliente', () => {
  const papeis = { clientes_com_usuario_ativo: 1, administradores_ativos: 0, clientes_sem_administrador: 1 };
  const aviso = avaliarPreflight(pronto({ papeis }));
  assert.equal(aviso.ok, true);
  assert.match(aviso.avisos.join('\n'), /1 cliente\(s\) com usuário ativo e sem administrador/);
  const exigido = avaliarPreflight(pronto({ papeis, exigirAdminPorCliente: true }));
  assert.equal(exigido.ok, false);
});

test('PF-06 só leitura e sem dado pessoal: todas as consultas são SELECT; a CLI não imprime URL nem identificação', () => {
  for (const sql of Object.values(CONSULTAS)) {
    assert.match(sql.trim(), /^SELECT\b/i);
    assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|ALTER|DROP|GRANT|REVOKE|CREATE|TRUNCATE)\b/i);
    assert.doesNotMatch(sql, /\b(login|nome|email|user_email|senha)\b/i);
  }
  const cli = readFileSync(join(raiz, 'scripts', 'deploy', 'preflight-schema.mjs'), 'utf8');
  assert.doesNotMatch(cli, /console\.(log|error)\([^)]*(databaseUrl|DATABASE_URL\b[^ ])/);
  assert.doesNotMatch(cli, /\$executeRaw|\.create\(|\.update\(|\.delete\(/);
});

test('PR167-R1: falta qualquer coluna da exclusão lógica do Lote → reprovado, nomeando a coluna', () => {
  for (const ausente of ['excluido_em', 'excluido_por_usuario_id']) {
    const r = avaliarPreflight(pronto({ colunas: COLUNAS_OK.filter((c) => !(c.table_name === 'CADANIMAIS' && c.column_name === ausente)) }));
    assert.equal(r.ok, false, ausente);
    assert.match(r.falhas.join('\n'), new RegExp(`CADANIMAIS\\.${ausente}`));
  }
});

test('B12 (D-PROD-162): a consulta de colunas é MONTADA de COLUNAS_EXIGIDAS — todo par exigido aparece nela; as colunas do Patrimônio simplificado são exigidas', () => {
  for (const [t, c] of COLUNAS_EXIGIDAS) assert.ok(CONSULTAS.colunas.includes(`('${t}','${c}')`), `${t}.${c} fora da consulta`);
  const pares = [...CONSULTAS.colunas.matchAll(/\('([A-Za-z_]+)','([A-Za-z_]+)'\)/g)].map((x) => `${x[1]}.${x[2]}`);
  assert.deepEqual(pares, COLUNAS_EXIGIDAS.map(([t, c]) => `${t}.${c}`), 'nada a mais nem a menos na consulta');
  // D-PROD-383: as colunas da reforma (D-PROD-276), do jato (D-PROD-283) e da linha de produto da atividade (D-PROD-310)
  // saíram com as atividades; as demais continuam exigidas.
  for (const k of ['AbastecimentoBem.quantidade', 'AbastecimentoBem.unidade', 'TanqueBemProduto.produto_id', 'TipoPatrimonial.usa_produto', 'TipoPatrimonial.forma_produto', 'TipoPatrimonial.capacidade', 'TipoPatrimonial.capacidade_unidade', 'Produto.controla_lote', 'EstoqueLoteNota.data_validade', 'ProdutoUnidadeConversao.fator', 'CADFORMULACAO.consumo_minimo_pv', 'BemPatrimonial.usa_produto', 'BemPatrimonial.forma_produto', 'BemPatrimonial.capacidade', 'BemPatrimonial.capacidade_unidade', 'MovimentacaoEstoque.unidade_lancamento', 'MovimentacaoEstoque.quantidade_lancamento', 'MovimentacaoEstoque.fator_lancamento',
    // D-PROD-392: as tarefas no padrão de campo.
    'LancamentoTarefa.hora_prevista', 'LancamentoTarefa.trabalhado_segundos', 'LancamentoTarefa.em_andamento_desde', 'HistoricoLancamentoTarefa.autor_id',
    'HistoricoLancamentoTarefa.autor_nome', 'TarefaResponsavel.usuario_id', 'ComentarioTarefa.texto', 'AnexoTarefa.tipo']) {
    assert.ok(pares.includes(k), k);
    const r = avaliarPreflight(pronto({ colunas: COLUNAS_OK.filter((c) => `${c.table_name}.${c.column_name}` !== k) }));
    assert.equal(r.ok, false, k);
    assert.match(r.falhas.join('\n'), new RegExp(k.replace('.', '\\.')));
  }
  assert.equal(avaliarPreflight(pronto()).ok, true);
});

test('B12b (D-PROD-383): nenhuma coluna exigida é das 16 tabelas que a migration `20261128100000_remover_atividades` apaga, nem das 2 colunas que ela tira de AbastecimentoBem — depois dela o preflight não pode exigir o que não existe', () => {
  const apagadas = ['AtividadePlantio', 'AtividadeApontamentoProdutoConsumoLote', 'AtividadeApontamentoMaquina', 'AtividadeApontamentoMaoObra',
    'AtividadeApontamentoServico', 'AtividadeMisturaItem', 'AtividadeMisturaMovimento', 'PlanejamentoArea', 'AtividadeApontamentoProduto', 'Servico',
    'AtividadeMistura', 'AtividadeApontamento', 'AtividadeArea', 'Atividade', 'TipoAtividade', 'Planejamento'];
  const sql = readFileSync(join(raiz, 'backend', 'prisma', 'migrations', '20261128100000_remover_atividades', 'migration.sql'), 'utf8');
  assert.deepEqual([...sql.matchAll(/^DROP TABLE "([A-Za-z]+)";$/gm)].map((m) => m[1]), apagadas, 'a lista é a da migration');
  for (const [t, c] of COLUNAS_EXIGIDAS) {
    assert.ok(!apagadas.includes(t), `${t}.${c} é de tabela apagada`);
    assert.ok(!(t === 'AbastecimentoBem' && ['atividade_id', 'apontamento_id'].includes(c)), `${t}.${c} saiu`);
  }
  for (const t of apagadas) assert.ok(!CONSULTAS.colunas.includes(`('${t}',`), `${t} fora da consulta`);
});
