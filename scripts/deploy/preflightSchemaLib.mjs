/**
 * Preflight de schema do deploy (PR145-R5, D-PROD-72) — SÓ LEITURA.
 *
 * Responde, antes do merge, uma pergunta que o `/health` não responde: o banco
 * deste ambiente já tem o schema que o código novo espera?
 *
 * Por que existe: o projeto Vercel publica a `main` automaticamente, com SPA e
 * API juntas. Backend novo sobre banco sem as migrations responde 500 (Prisma
 * P2022) em Usuários, Permissões e Categoria de Manejo, enquanto `/health`
 * continua `ok` — a falha só apareceria no uso. Este preflight a torna
 * detectável ANTES.
 *
 * Nunca escreve, nunca imprime URL, host, login, nome ou e-mail: só nomes de
 * migration, nomes de tabela/coluna e contagens agregadas.
 */

/** Tabelas sensíveis criadas pelas migrations do catálogo e do MAIKE Admin. */
export const TABELAS_PROTEGIDAS = Object.freeze([
  'CatalogoMeta',
  'CatalogoTipoEntidade',
  'CatalogoCategoriaVisual',
  'CatalogoAsset',
  'CatalogoIcone',
  'CatalogoRegraMisto',
  'CatalogoRegraMistoCategoria',
  'OperadorProdutoMaike',
  'AuditoriaCatalogoGlobal',
  'AdminPrincipalMaike',
  'SessaoAdminMaike',
  'CodigoRecuperacaoAdminMaike',
  'EventoSegurancaAdminMaike',
]);

/** Colunas sem as quais o backend desta PR responde 500. */
export const COLUNAS_EXIGIDAS = Object.freeze([
  ['Usuario', 'papel_tenant'],
  // D-PROD-187: CategoriaManejo é a tabela física CADCATEGORIA (@@map) e o vínculo com o ícone saiu do banco.
  // O runtime desta PR lê CADCATEGORIA; sem ela (ou com o nome antigo) a Categoria de Manejo responde 500.
  ['CADCATEGORIA', 'idade_minima_meses'],
  // D-PROD-195: a Categoria de Manejo lê e grava a curva de ganho obrigatória; sem a coluna, a categoria responde 500.
  ['CADCATEGORIA', 'curva_ganho_id'],
  // D-PROD-198: a categoria lê e grava o peso objetivo; a lista de posições projeta o peso com ele.
  ['CADCATEGORIA', 'peso_objetivo_kg'],
  // MAIKE-LOTES-R1: a listagem de lotes filtra `excluido_em IS NULL`. Etapa 3B-2 do rebanho: a tabela física é
  // CADANIMAIS (model EntradaAnimais, @@map); o runtime desta PR não lê mais "Lote".
  ['CADANIMAIS', 'excluido_em'],
  ['CADANIMAIS', 'excluido_por_usuario_id'],
  // MAIKE-SAAS-ADMIN-S04-P1: login e guarda leem as épocas de sessão.
  ['Cliente', 'sessao_epoca'],
  ['Usuario', 'sessao_epoca'],
  // MAIKE-SAAS-ADMIN-S04-P2: login e guarda leem a troca obrigatória de senha.
  ['Usuario', 'troca_senha_pendente'],
  // D-PROD-162 (Patrimônio SIMPLIFICA-01): o abastecimento em L/KG e os Produtos aceitos por tanque.
  ['AbastecimentoBem', 'quantidade'],
  ['AbastecimentoBem', 'unidade'],
  ['TanqueBemProduto', 'produto_id'],
  // D-PROD-383: o domínio das atividades saiu (migration CONTRACT `20261128100000_remover_atividades`): as 16 tabelas
  // (Atividade*, TipoAtividade, Servico, Planejamento*) não existem mais depois dela, então nenhuma coluna delas é exigida
  // aqui (D-PROD-200, D-PROD-202, D-PROD-207, D-PROD-249, D-PROD-274, D-PROD-276, D-PROD-283, D-PROD-310 e D-PROD-323
  // exigiam colunas delas). Ficam as colunas das tabelas que continuam.
  // D-PROD-202 (Fatia 3): o custo de uso do bem e o teto do salto do medidor; sem a migration EXPAND das linhas, o bem
  // responde 500.
  ['BemPatrimonial', 'custo_uso_unitario'],
  ['TipoPatrimonial', 'salto_maximo_medidor'],
  // D-PROD-203: o cadastro de Formulações e o lançamento de suplementação (formulação obrigatória) leem as 3 tabelas
  // novas; sem a migration `20261114700000_cadformulacao`, a tela e as opções do lançamento respondem 500.
  ['CADFORMULACAO', 'percentual_pv_padrao'],
  ['CADFORMULACAOINGREDIENTE', 'quantidade_kg'],
  ['CADFORMULACAOREGRA', 'consome'],
  // D-PROD-205: a leitura de cocho e o farol do mapa leem a tabela nova; sem a migration
  // `20261115100000_leitura_cocho`, `/leituras-cocho` responde 500.
  ['LEITURACOCHO', 'escore'],
  // D-PROD-206: a Formulação lê e grava a faixa do farol de consumo; sem a migration
  // `20261115200000_formulacao_faixa_tolerancia`, `/formulacoes` responde 500.
  ['CADFORMULACAO', 'faixa_tolerancia_percentual'],
  // D-PROD-208: a tabela Funcionario saiu (o funcionário é papel do parceiro); o cadastro de parceiros lê os dados do
  // papel; sem a migration CONTRACT `20261116000000_mao_obra_parceiro`, Parceiros responde 500. (D-PROD-383: o Serviço e
  // as linhas de mão de obra e de serviço saíram com as atividades.)
  ['Fornecedor', 'funcionario_tipo'],
  // D-PROD-210: a base do consumo da Formulação e os gramas da regra; sem a migration
  // `20261116200000_formulacao_base_consumo`, `/formulacoes` responde 500.
  ['CADFORMULACAO', 'base_consumo'],
  ['CADFORMULACAOREGRA', 'g_cab_dia'],
  // D-PROD-215: o Cadastro de Culturas lê e grava a tabela nova; sem a migration
  // `20261116500000_cadculturas`, `/culturas` responde 500.
  ['CADCULTURAS', 'altura_entrada_cm'],
  // D-PROD-216: a Área lê e grava a cultura; sem a migration `20261117000000_area_cultura`,
  // `/areas-pastagem` responde 500.
  ['AreaPastagem', 'cultura_id'],
  // D-PROD-219: a Medição de Forragem lê e grava a tabela nova; sem a migration
  // `20261117200000_medicao_forragem`, `/medicoes-forragem` responde 500.
  ['MEDICAOFORRAGEM', 'massa_seca_kg_ha'],
  // D-PROD-223: o Cadastro de Culturas lê e grava os dias de descanso e a Área os
  // parâmetros próprios do pasto; sem a migration `20261117300000_descanso_e_alturas_por_area`,
  // `/culturas` e `/areas-pastagem` respondem 500.
  ['CADCULTURAS', 'dias_descanso'],
  ['AreaPastagem', 'altura_entrada_cm'],
  ['AreaPastagem', 'altura_saida_cm'],
  ['AreaPastagem', 'dias_descanso'],
  // D-PROD-272: o ajuste de inventário lê e grava as 3 tabelas novas; sem a migration `20261120300000_estoque_ajustes`,
  // `/estoque/ajustes` responde 500.
  ['AjusteEstoque', 'numero'],
  ['AjusteEstoqueItem', 'contado_estoque'],
  ['AjusteEstoqueEvento', 'motivo'],
  // D-PROD-274: o cadastro de produto lê e grava a carência; sem a migration `20261121100000_atividade_campos_por_tipo`,
  // `/produtos` responde 500. (D-PROD-383: as outras colunas dela eram das atividades, que saíram.)
  ['Produto', 'carencia_dias'],
  // D-PROD-279 (MAIKE-TIPO-IMPLEMENTO-PRODUTO): o "Gerenciar tipos" lê e grava o produto do implemento; sem a migration
  // `20261124100000_tipo_implemento_produto`, `/patrimonio-tipos` responde 500.
  ['TipoPatrimonial', 'usa_produto'],
  ['TipoPatrimonial', 'forma_produto'],
  ['TipoPatrimonial', 'capacidade'],
  ['TipoPatrimonial', 'capacidade_unidade'],
  // D-PROD-282: o motor de estoque lê o controle de lote do produto e o lote/validade da camada; sem a migration
  // `20261124200000_estoque_controle_lote`, toda entrada e saída de estoque responde 500.
  ['Produto', 'controla_lote'],
  ['Produto', 'controla_validade'],
  ['EstoqueLoteNota', 'lote_fabricante'],
  ['EstoqueLoteNota', 'data_validade'],
  // D-PROD-288: os lançamentos e o cadastro do produto leem as unidades de conversão; sem a migration
  // `20261125200000_produto_unidades_conversao`, o cadastro de produto e toda entrada/saída de estoque respondem 500.
  ['ProdutoUnidadeConversao', 'fator'],
  ['CADFORMULACAO', 'consumo_minimo_pv'],
  // D-PROD-297 (MAIKE-BEM-IMPLEMENTO-PRODUTO): toda leitura do bem e a lista de implementos leem o produto do bem; sem a
  // migration `20261126100000_bem_implemento_produto`, o cadastro de bens e o lançamento de atividades respondem 500.
  ['BemPatrimonial', 'usa_produto'],
  ['BemPatrimonial', 'forma_produto'],
  ['BemPatrimonial', 'capacidade'],
  ['BemPatrimonial', 'capacidade_unidade'],
  // D-PROD-310 (MAIKE-UNIDADE-CONVERTIDA): o cocho e a transferência gravam (e a exclusão de uma unidade de conversão
  // confere) a unidade digitada; sem a migration `20261126200000_unidade_convertida_lancamentos`, esses lançamentos e o
  // cadastro de produto respondem 500. (D-PROD-383: as 3 colunas da linha de produto da atividade saíram com ela.)
  ['MovimentacaoEstoque', 'unidade_lancamento'],
  ['MovimentacaoEstoque', 'quantidade_lancamento'],
  ['MovimentacaoEstoque', 'fator_lancamento'],
  // D-PROD-323 (MAIKE-DIARIO-MAQUINA): o cadastro de produto lê a quantidade padrão; sem a migration
  // `20261127100000_diario_maquina`, ele responde 500. (D-PROD-383: a mistura e o volume aplicado da linha de produto da
  // atividade saíram com ela.)
  ['Produto', 'quantidade_padrao'],
  ['Produto', 'quantidade_padrao_unidade'],
  // D-PROD-392 (MAIKE-TAREFAS-PADRAO-CAMPO): toda leitura da tarefa traz o prazo com hora, o tempo trabalhado, os
  // responsáveis e as contagens de comentários e anexos, e o histórico grava o autor; sem a migration
  // `20261130200000_tarefas_padrao_campo`, as tarefas do mapa respondem 500.
  ['LancamentoTarefa', 'hora_prevista'],
  ['LancamentoTarefa', 'trabalhado_segundos'],
  ['LancamentoTarefa', 'em_andamento_desde'],
  ['HistoricoLancamentoTarefa', 'autor_id'],
  ['HistoricoLancamentoTarefa', 'autor_nome'],
  ['TarefaResponsavel', 'usuario_id'],
  ['ComentarioTarefa', 'texto'],
  ['AnexoTarefa', 'tipo'],
  // D-PROD-396 (MAIKE-REBANHO-PASTO-CATEGORIA, etapa 2): a entrada de animais lê e grava as linhas por categoria e toda
  // leitura do Lote traz as 8 colunas da compra; sem a migration `20261201100000_entrada_animais_linhas`, a entrada de
  // animais e as telas que leem o lote respondem 500.
  ['CADANIMAISLINHA', 'cabecas'],
  ['CADANIMAIS', 'peso_origem_total_kg'],
  ['CADANIMAIS', 'peso_chegada_total_kg'],
  ['CADANIMAIS', 'preco_forma'],
  ['CADANIMAIS', 'preco_valor'],
  ['CADANIMAIS', 'valor_comissao'],
  ['CADANIMAIS', 'valor_outras_despesas'],
  ['CADANIMAIS', 'divisor_arroba'],
  ['CADANIMAIS', 'operacao_financeira_id'],
  // D-PROD-400 (MAIKE-REBANHO-PASTO-CATEGORIA, etapa 3A): toda leitura de partida, posição, ativação e entrada pelo
  // Prisma traz as colunas novas, e a simulação, a ativação e a volta do modelo novo gravam nas 3 tabelas novas; sem a
  // migration `20261202100000_rebanho_modelo_pasto_categoria`, o rebanho inteiro responde 500.
  ['PartidaRebanho', 'origem_id'],
  ['RebanhoLedgerAtivacao', 'modelo'],
  ['RebanhoLedgerAtivacao', 'modelo_ativado_em'],
  ['RebanhoLedgerAtivacao', 'modelo_ativado_por_usuario_id'],
  ['PosicaoRebanho', 'identificador_desde'],
  ['CADANIMAIS', 'nascimento_evento_id'],
  // D-PROD-411 (etapa 3B-2): "Lote" passa a CADANIMAIS (as colunas acima já usam o nome novo) e o rastreio da migração
  // da etapa 3A sai; sem a migration CONTRACT `20261203100000_rebanho_cadanimais_contract`, toda leitura da entrada de
  // animais responde 500 (o Prisma lê CADANIMAIS).
  // D-PROD-437 (cocho, fatia 1): toda leitura de cocho pelo Prisma traz as 5 colunas novas; sem a migration
  // `20261206100000_leitura_cocho_sobra`, `/leituras-cocho` e o farol do mapa respondem 500.
  ['LEITURACOCHO', 'sobra_estimada_kg'],
  ['LEITURACOCHO', 'sobra_esperada_kg'],
  ['LEITURACOCHO', 'desvio_percentual'],
  ['LEITURACOCHO', 'motivo_desvio'],
  ['LEITURACOCHO', 'cocho_precisa'],
  // D-PROD-438 (cocho, fatia 2): toda leitura da posição do rebanho pelo Prisma traz o fator de consumo; sem a migration
  // `20261207100000_posicao_rebanho_fator_consumo`, o mapa, o rebanho e o lançamento do cocho respondem 500.
  ['PosicaoRebanho', 'fator_consumo'],
  // ATIVIDADES-A (Tipo de atividade): toda leitura do tipo de tarefa traz o "Gera atividade"; sem a migration
  // `20261208100000_tipo_atividade_cadastro`, o cadastro de tipos de tarefa responde 500. (A tabela
  // TipoAtividade não entra aqui: a B12b recusa exigir o nome que a D-PROD-383 apagou, e a coluna do TipoTarefa já
  // prova esta migration.)
  ['TipoTarefa', 'tipo_atividade_id'],
  // MAIKE-UA-FORRAGEM: toda leitura da empresa, da categoria de manejo e da cultura pelo Prisma traz as colunas novas, e a
  // ocupação das áreas lê a UA da categoria e da fazenda; sem a migration `20261210100000_ua_forragem`, o seletor de
  // fazenda, o mapa, as categorias e as culturas respondem 500.
  ['Empresa', 'ua_modelo'],
  ['Empresa', 'ua_percentual_pv'],
  ['CADCATEGORIA', 'ua_cabeca'],
  ['CADCULTURAS', 'kg_ms_por_cm'],
  ['CADCULTURAS', 'crescimento_jan'],
  ['CADCULTURAS', 'crescimento_fev'],
  ['CADCULTURAS', 'crescimento_mar'],
  ['CADCULTURAS', 'crescimento_abr'],
  ['CADCULTURAS', 'crescimento_mai'],
  ['CADCULTURAS', 'crescimento_jun'],
  ['CADCULTURAS', 'crescimento_jul'],
  ['CADCULTURAS', 'crescimento_ago'],
  ['CADCULTURAS', 'crescimento_set'],
  ['CADCULTURAS', 'crescimento_out'],
  ['CADCULTURAS', 'crescimento_nov'],
  ['CADCULTURAS', 'crescimento_dez'],
  // MAIKE-SITUACAO-CAPIM: toda leitura da cultura pelo Prisma (cadastro, áreas do mapa) traz o crescimento de cada
  // situação do capim; sem a migration `20261216100000_cultura_situacao`, as culturas e o mapa respondem 500.
  ['CADCULTURAS', 'crescimento_aguas'],
  ['CADCULTURAS', 'crescimento_transicao'],
  ['CADCULTURAS', 'crescimento_seca'],
  // MAIKE-EXCLUIR-CONTA: o login e a autenticação leem `Usuario.excluido_em`, e o MAIKE Admin lê `Cliente.excluido_em`;
  // sem a migration `20261217100000_excluir_conta`, o login e a lista de clientes do admin respondem 500.
  ['Usuario', 'excluido_em'],
  ['Cliente', 'excluido_em'],
  // MAIKE-DONO-ORGANIZACAO: o dono da organização (`Cliente.dono_usuario_id`) é lido junto com a organização; sem a
  // migration `20261217200000_dono_organizacao`, a leitura da organização responde 500.
  ['Cliente', 'dono_usuario_id'],
  // ATIVIDADES-B (Modelo de processo): a exclusão do tipo de atividade conta as etapas; sem a migration
  // `20261211100000_modelo_processo_cadastro`, excluir tipo de atividade e `/modelos-processo` respondem 500.
  ['ModeloProcessoEtapa', 'tipo_atividade_id'],
  // ATIVIDADES-C (Processo na área): a exclusão da área e a do modelo de processo contam os processos; sem a migration
  // `20261212100000_processo_area`, excluir área ou modelo de processo e `/processos-area` respondem 500.
  ['ProcessoArea', 'modelo_processo_id'],
  ['ProcessoAreaEtapa', 'tipo_atividade_id'],
  // ATIVIDADES-D (Lançar a etapa): a lista de processos lê a situação de cada etapa e a exclusão do processo conta os
  // apontamentos; sem a migration `20261213100000_apontamento_atividade`, `/processos-area` responde 500.
  ['ProcessoAreaEtapa', 'situacao'],
  ['ApontamentoAtividade', 'processo_area_etapa_id'],
  // ATIVIDADES-E1 (Produtos na atividade): a lista de processos lê os produtos previstos e gastos e só os apontamentos
  // não excluídos; sem a migration `20261214100000_atividades_produtos`, `/processos-area` responde 500.
  ['ApontamentoAtividade', 'excluido_em'],
  ['ProcessoAreaEtapaProduto', 'produto_id'],
  ['ApontamentoAtividadeProduto', 'movimentacao_estoque_id'],
  // ATIVIDADES-E2 (Máquina e mão de obra no lançamento): a lista de processos lê as máquinas e a mão de obra de cada
  // apontamento; sem a migration `20261215100000_atividades_maquina_mao_de_obra`, `/processos-area` responde 500.
  ['ApontamentoAtividadeMaquina', 'leitura_final'],
  ['ApontamentoAtividadeMaoObra', 'parceiro_id'],
  // MAIKE-ID-GLOBAL: toda criação de lançamento grava o número na `registro_global`, na mesma transação; sem a
  // migration `20261218100000_registro_global`, criar qualquer lançamento responde 500.
  ['registro_global', 'id_global'],
  // D-PROD-575 (MAIKE-REBANHO-LOTES-01): leitura de posições, entradas, empresas e lotes operacionais lê as colunas
  // novas e a tabela LoteOperacional; sem a migration `20261225100000_lote_operacional_independente`, respondem 500.
  ['LoteOperacional', 'nome_normalizado'],
  ['Empresa', 'visualizacao_rebanho'],
  ['PosicaoRebanho', 'lote_operacional_id'],
  ['CADANIMAIS', 'lote_operacional_id'],
  // D-PROD-578 (ponto de reposição por depósito): a exclusão de produto e a de depósito apagam a configuração de
  // reposição; sem a migration `20261226100000_estoque_reposicao_local`, excluir e `/estoque/reposicao` respondem 500.
  ['ProdutoReposicaoLocal', 'ponto_reposicao'],
  // D-PROD-591 (automações do MAK IA): sem a migration `20261227100000_mak_automacoes`, `/automacoes`, `/avisos` e o
  // agendador respondem 500.
  ['Automacao', 'cursor_eventos'],
  ['AvisoInterno', 'chave'],
  // D-PROD-731 (automações por regra e central de avisos): sem a migration `automacoes_com_condicao`, `/avisos`,
  // `/plataforma/avisos` e o agendador respondem 500.
  ['Automacao', 'definicao_id'],
  ['AvisoInterno', 'situacoes'],
  ['AvisoDaPessoa', 'lido_em'],
  ['PreferenciaDeAviso', 'desligadas'],
  ['AutomacaoExecucao', 'resultado'],
  ['PropostaAutomacao', 'situacao'],
  // D-PROD-733 (importador de planilhas): sem a migration `relatorios_e_importador`, `/plataforma/importacoes` e
  // `/plataforma/relatorios` respondem 500.
  ['Importacao', 'simulacao_digest'],
  ['ImportacaoLinha', 'recibo'],
  ['ModeloDeImportacao', 'documento'],
  ['RelatorioSalvo', 'documento'],
  // D-PROD-741 (registros do MAK Studio): sem a migration `studio_registros`, o código não responde 500 (pergunta pelas tabelas com
  // `to_regclass`): as operações do Studio recusam com `STUDIO_SEM_BANCO` e a lista de módulos criados volta vazia.
  ['RegistroStudio', 'valores'],
  ['RegistroStudioIndice', 'campo_id'],
  ['RegistroStudioEfeito', 'chave'],
  ['RegistroStudioArquivo', 'tamanho'],
  // D-PROD-740 (definições, na mesma migration): sem ela, criar e publicar uma regra respondem 500.
  ['Definicao', 'situacao'],
  ['DefinicaoVersao', 'documento'],
  // D-PROD-592 (base de conhecimento do MAK IA): sem a migration `20261228100000_mak_conhecimento`, `/conhecimento`,
  // `/assistente/memoria` e a pergunta ao assistente respondem 500.
  ['DocumentoConhecimento', 'versao'],
  ['MemoriaAssistente', 'usuario_id'],
  // D-PROD-608 (máquinas do serviço): sem a migration `20261229100000_maquinas_do_servico`, o código não responde 500 (pergunta
  // pela tabela "MaquinaServico" com `to_regclass`), mas `/processos-area/maquinas-servico`, `/processos-area/diario-maquina`,
  // `/processos-area/servicos-concluidos` e o operador no lançamento respondem 422 `maquinas_servico_indisponivel`.
  ['MaquinaServico', 'ativo'],
  ['DiarioMaquina', 'operation_id'],
  ['DiarioMaquinaProduto', 'movimentacao_estoque_id'],
  ['ServicoConcluido', 'servico_id'],
  ['ApontamentoAtividade', 'operador_id'],
  ['ApontamentoAtividadeMaquina', 'servico_tipo_id'],
  // D-PROD-623 (conversa do MAK IA no servidor): sem a migration `20261230100000_mak_conversa`, o código não responde 500
  // (pergunta pela tabela "ConversaAssistente" com `to_regclass`): a pergunta ao assistente só não guarda nem carrega a
  // conversa, `GET /assistente/conversa` devolve a lista vazia e `DELETE /assistente/conversa` responde ok.
  ['ConversaAssistente', 'mensagens'],
  // D-PROD-627 (vigência dos POPs do MAK IA): o código lê "situacao" e a validade em DocumentoConhecimento; sem a migration
  // `20261231100000_mak_pops_vigencia`, a lista, a busca e a leitura da base de conhecimento respondem 500. A migration
  // vai à produção ANTES do merge.
  ['DocumentoConhecimento', 'situacao'],
  // D-PROD-644 (manutenção do bem): sem a migration `20270103100000_manutencao_bem`, o código não responde 500 (pergunta
  // pela tabela "ManutencaoBem" com `to_regclass`): `/manutencoes-bem`, `/planos-manutencao-bem` e a correção e a exclusão
  // do diário respondem 422 `manutencao_indisponivel`, e a lista do diário segue como antes.
  ['ManutencaoBem', 'operation_id'],
  ['ManutencaoBemItem', 'movimentacao_estorno_id'],
  ['PlanoManutencaoBem', 'intervalo_medidor'],
  ['DiarioMaquina', 'excluido_em'],
  ['DiarioMaquinaProduto', 'movimentacao_estorno_id'],
  // D-PROD-672 (desconto e acréscimo na entrada do Estoque): sem a migration `20270104110000_estoque_entrada_ajustes`, toda
  // leitura e gravação da entrada (e da linha) responde 500 (o Prisma lê as colunas novas). A migration vai à produção
  // ANTES do merge.
  ['EntradaEstoqueItem', 'valor_desconto'],
  ['EntradaEstoque', 'valor_desconto_geral'],
  // D-PROD-672 (valores da compra na Central): o lançamento financeiro lê e grava as despesas de aquisição e os ajustes
  // da linha; sem a migration `20270104100000_financeiro_valores_aquisicao`, a Central de Lançamentos responde 500. A
  // migration vai à produção ANTES do merge.
  ['OperacaoFinanceiraDespesa', 'cobranca'],
  ['OperacaoFinanceira', 'valor_despesas_externas'],
  ['OperacaoFinanceiraItem', 'valor_despesas_externas'],
  // D-PROD-671 (vínculos Estoque × Financeiro): sem a migration `20270105100000_estoque_financeiro_vinculos`, a Central
  // (leitura e confirmação), a entrada e a saída manual respondem 500 (o Prisma lê as colunas novas). A migration vai à
  // produção ANTES do merge.
  ['OperacaoFinanceira', 'efeito_estoque'],
  ['EntradaEstoque', 'operacao_financeira_id'],
  ['SaidaEstoque', 'documento_numero'],
  // D-PROD-673 (lote na linha do lançamento): sem a migration `20270106100000_financeiro_item_lote`, a Central (leitura,
  // rascunho e confirmação) responde 500. A migration vai à produção ANTES do merge.
  ['OperacaoFinanceiraItem', 'lote_fabricante'],
  // D-PROD-703 (rastreabilidade): toda gravação auditada preenche as 4 colunas novas da AuditLog e o plano de manutenção
  // guarda a base original; sem a migration `20270107110000_rastreabilidade_e_indices`, qualquer gravação responde 500. A
  // migration vai à produção ANTES do merge.
  ['AuditLog', 'aparelho_id'],
  ['PlanoManutencaoBem', 'base_data'],
  // D-PROD-730 (lixeira): toda exclusão guarda o item na lixeira na mesma transação; sem a migration `20270108100000_lixeira`,
  // qualquer exclusão responde 500. A migration vai à produção ANTES do merge.
  ['ItemLixeira', 'expira_em'],
  // D-PROD-760 (abastecimento único): toda leitura de abastecimento traz as colunas novas; sem a migration
  // `20270109100000_abastecimento_unico`, a lista, o detalhe e o lançamento respondem 500. A migration vai à produção ANTES do merge.
  ['AbastecimentoBem', 'versao_de_id'],
  // D-PROD-755: os documentos da conversa. Desligados por chave, mas o esquema tem de estar de pé antes de ligar.
  ['DocumentoAssistente', 'caminho'],
  // D-PROD-756: a conversa pelo WhatsApp. Desligada por chave; as tabelas têm de estar de pé antes de ligar.
  ['VinculoCanal', 'epoca_usuario'],
  ['CodigoCanal', 'resumo'],
  ['MensagemCanal', 'conteudo'],
  ['EnvioCanal', 'situacao'],
  ['PropostaCanal', 'corpo'],
  // D-PROD-748 (campos a mais nos cadastros): sem a migration, os cadastros seguem iguais (o Prisma nem pede a coluna); só os campos
  // criados no Studio não aparecem.
  ['BemPatrimonial', 'extras'],
  ['Fornecedor', 'extras'],
  ['LocalEstoque', 'extras'],
  ['Produto', 'extras'],
  ['Setor', 'extras'],
  ['AbastecimentoBem', 'extras'],
  ['ApontamentoAtividade', 'extras'],
  ['CADANIMAIS', 'extras'],
  // D-PROD-817 (comentários e visões guardadas do MAK Studio): sem as migrations, o Studio segue igual, e as duas coisas não aparecem.
  ['RegistroStudioComentario', 'marcados'],
  ['VisaoStudio', 'dados'],
]);

/**
 * D-PROD-162: a lista da consulta de colunas é MONTADA de COLUNAS_EXIGIDAS
 * (antes era escrita à mão e podia divergir). Identificadores fixos deste
 * arquivo, sem entrada externa.
 */
const PARES_EXIGIDOS = COLUNAS_EXIGIDAS.map(([t, c]) => `('${t}','${c}')`).join(',');

/**
 * As consultas, todas SELECT. Ficam exportadas para o runbook e para quem
 * preferir rodá-las no editor SQL do painel.
 */
export const CONSULTAS = Object.freeze({
  migrations: `SELECT migration_name, finished_at IS NOT NULL AS concluida, rolled_back_at IS NOT NULL AS revertida
                 FROM "_prisma_migrations"`,
  colunas: `SELECT table_name, column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND (table_name, column_name) IN (${PARES_EXIGIDOS})`,
  tabelas: `SELECT c.relname AS tabela, c.relrowsecurity AS rls
              FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])`,
  grants: `SELECT table_name AS tabela, grantee FROM information_schema.role_table_grants
            WHERE table_schema = 'public' AND table_name = ANY($1::text[]) AND grantee IN ('anon','authenticated')`,
  papeis: `SELECT count(DISTINCT u.cliente_id) FILTER (WHERE u.ativo)::int AS clientes_com_usuario_ativo,
                  count(*) FILTER (WHERE u.ativo AND u.papel_tenant = 'administrador')::int AS administradores_ativos,
                  (SELECT count(*)::int FROM (SELECT cliente_id FROM "Usuario" WHERE ativo GROUP BY cliente_id
                     HAVING count(*) FILTER (WHERE papel_tenant = 'administrador') = 0) s) AS clientes_sem_administrador
             FROM "Usuario" u`,
});

/**
 * Veredito puro (testável sem banco).
 *
 * @param {{
 *   pastas: string[],
 *   migrations: Array<{migration_name: string, concluida: boolean, revertida: boolean}>,
 *   colunas: Array<{table_name: string, column_name: string}>,
 *   tabelas: Array<{tabela: string, rls: boolean}>,
 *   grants: Array<{tabela: string, grantee: string}>,
 *   papeis: null | {clientes_com_usuario_ativo: number, administradores_ativos: number, clientes_sem_administrador: number},
 *   exigirAdminPorCliente?: boolean,
 * }} estado
 */
export const avaliarPreflight = ({ pastas, migrations, colunas, tabelas, grants, papeis, exigirAdminPorCliente = false }) => {
  const concluidas = new Set(migrations.filter((m) => m.concluida && !m.revertida).map((m) => m.migration_name));
  const falhas = [];
  const pendentes = pastas.filter((p) => !concluidas.has(p));
  const comFalha = migrations.filter((m) => !m.concluida && !m.revertida).map((m) => m.migration_name);
  const desconhecidas = [...concluidas].filter((m) => !pastas.includes(m));
  if (pendentes.length) falhas.push(`migrations pendentes (${pendentes.length}): ${pendentes.join(', ')}`);
  if (comFalha.length) falhas.push(`migrations com falha registrada: ${comFalha.join(', ')} — resolver antes de qualquer deploy`);

  const temColuna = new Set(colunas.map((c) => `${c.table_name}.${c.column_name}`));
  const colunasAusentes = COLUNAS_EXIGIDAS.map(([t, c]) => `${t}.${c}`).filter((k) => !temColuna.has(k));
  if (colunasAusentes.length) falhas.push(`colunas ausentes: ${colunasAusentes.join(', ')} (backend desta PR responde 500)`);

  const existentes = new Map(tabelas.map((t) => [t.tabela, t.rls]));
  const tabelasAusentes = TABELAS_PROTEGIDAS.filter((t) => !existentes.has(t));
  if (tabelasAusentes.length) falhas.push(`tabelas ausentes: ${tabelasAusentes.join(', ')}`);
  const semRls = TABELAS_PROTEGIDAS.filter((t) => existentes.get(t) === false);
  if (semRls.length) falhas.push(`tabelas sem RLS: ${semRls.join(', ')}`);
  if (grants.length) falhas.push(`grants para anon/authenticated: ${grants.map((g) => `${g.tabela}→${g.grantee}`).join(', ')}`);

  const avisos = [];
  if (desconhecidas.length) avisos.push(`migrations no banco que não estão nesta branch: ${desconhecidas.join(', ')}`);
  if (papeis && papeis.clientes_sem_administrador > 0) {
    const msg = `${papeis.clientes_sem_administrador} cliente(s) com usuário ativo e sem administrador da fazenda: ninguém cria contas lá até papel-tenant.mjs`;
    (exigirAdminPorCliente ? falhas : avisos).push(msg);
  }

  return {
    ok: falhas.length === 0,
    resumo: {
      migrations_no_repositorio: pastas.length,
      migrations_aplicadas: pastas.length - pendentes.length,
      pendentes,
      papeis,
    },
    falhas,
    avisos,
  };
};
