#!/usr/bin/env node
/**
 * D-PROD-187 — ensaio LOCAL automatizado da migration CONTRACT
 * `20261113500000_categoria_manejo_cadcategoria`: remoção física das 15
 * colunas dormentes de CategoriaManejo (raca, categoria_oficial,
 * ganho_peso_anual_kg e gmd_janeiro…gmd_dezembro) e do vínculo com o ícone
 * oficial (catalogo_categoria_visual_id, com a FK e o índice), e troca do nome
 * físico da tabela para CADCATEGORIA (com os nomes de pkey, unique, índice e FK
 * que o Prisma espera com `@@map("CADCATEGORIA")`).
 *
 * Só banco LOCAL e descartável: a URL tem de apontar para esta máquina
 * (localhost, 127.0.0.1, ::1 ou socket); qualquer outra é recusada antes de
 * conectar. Nunca imprime URL. Nada aqui toca produção.
 *
 * O que faz, num banco próprio (`--banco`, padrão maike_ensaio_cadcategoria):
 *  1. aplica todas as migrations do repositório menos esta CONTRACT (CONCLUIDAS_ANTES), pelo Prisma,
 *     a partir de uma cópia temporária das pastas; entre elas estão as EXPAND
 *     da CADESTACOES (D-PROD-188, `20261113400000_cadestacoes_cadastro`), da
 *     CADCURVAGANHO (D-PROD-189, `20261113600000_cadcurvaganho_cadastro`) e do
 *     ApontamentoAtividade (D-PROD-190, `20261113700000_apontamento_atividade`),
 *     estas duas com nome POSTERIOR ao desta CONTRACT e já aplicadas antes dela,
 *     nesta ordem, como em produção (a CONTRACT sobe depois, fora da ordem dos
 *     nomes; nenhuma das duas depende do formato desta tabela), a dos itens do
 *     apontamento (D-PROD-193, `20261113800000_apontamento_atividade_item`), de
 *     nome posterior, que em produção entra DEPOIS desta CONTRACT e aqui sobe
 *     antes dela, pela ordem dos nomes (`NOMES_POSTERIORES_NA_PARTIDA`), e as CONTRACT
 *     da D-PROD-162, da D-PROD-183 e da D-PROD-194
 *     (`20261114100000_cadcurvaganho_mensal`, também de nome posterior e também em
 *     `NOMES_POSTERIORES_NA_PARTIDA`; troca a estrutura de CADCURVAGANHO: +1
 *     migration, 0 tabela), que sobem aqui pelo Prisma direto, sem o runner e
 *     portanto sem a barreira de MIGRATION_CONTRACT_AUTORIZADO (as guardas delas
 *     passam porque o banco está vazio nessa hora). Em produção a D-PROD-194
 *     entra depois desta; aqui ela sobe antes, na partida, e não muda o que esta
 *     CONTRACT toca. A CONTRACT da D-PROD-195 (`20261114200000_cadcategoria_curva_ganho`,
 *     curva de ganho obrigatória em CADCATEGORIA) fica FORA da partida
 *     (`NOMES_DEPOIS_DO_CONTRACT`): ela exige a tabela já renomeada e sobe pelo runner
 *     no GREEN, logo depois desta; e a EXPAND da D-PROD-198
 *     (`20261114400000_cadcategoria_peso_objetivo`, CADCATEGORIA.peso_objetivo_kg), que
 *     no dia desta CONTRACT ainda não existia e também exige o nome novo, fica fora da
 *     partida do mesmo jeito e sobe no GREEN por último (EXPAND: sem autorização);
 *  2. semeia, por cliente, 4 categorias de manejo: uma com o legado de
 *     produção (raca, categoria_oficial e os 12 GMDs 0.0000, ganho nulo), uma
 *     com ganho e GMDs variados, uma só com o vínculo do ícone e uma sem nada
 *     nas 16 colunas; e uma categoria visual GLOBAL do tipo `lote` para o
 *     vínculo; e, para a D-PROD-195, a Empresa de cada cliente com a 'CURVA PADRÃO'
 *     (a que a guarda dela exige) e uma outra curva;
 *  3. tira o preflight do runbook (SQL_IMPRESSAO e SQL_CONTAGENS);
 *  4. roda os cenários RED (sem impressão, impressão errada, índice extra,
 *     visão, política e função citando as colunas, função com o nome físico da
 *     tabela, função em caixa mista, RETURNS TABLE, CADCATEGORIA já existente,
 *     nome novo de índice ocupado, trava concorrente): cada um tem de recusar e
 *     não mudar nada; a falha aberta é resolvida com `migrate resolve --rolled-back`;
 *  5. o runner oficial com a conferência de alvo exigida e SEM
 *     MIGRATION_CONTRACT_AUTORIZADO tem de recusar antes de qualquer DDL;
 *  6. o runner oficial com a conferência exigida e MIGRATION_CONTRACT_AUTORIZADO=D-PROD-187
 *     também recusa: a D-PROD-195 pende junto (nunca duas CONTRACT de uma vez);
 *  7. aplica pelo runner oficial (`npm run deploy:migrate`, alvo local, com a impressão na
 *     URL), esta, depois a D-PROD-195 e por último as EXPAND da D-PROD-198 e da D-PROD-203, e confere: todas
 *     concluídas (CONCLUIDAS_DEPOIS; esta depois da CADCURVAGANHO, do ApontamentoAtividade,
 *     dos itens do apontamento e das CONTRACT da D-PROD-194, da D-PROD-197 e da D-PROD-200,
 *     e as EXPAND da D-PROD-202 e da D-PROD-207 e a CONTRACT da D-PROD-208, e a D-PROD-195, a D-PROD-198 e as EXPAND da D-PROD-203, da D-PROD-205 e da D-PROD-206 por último),
 *     90 tabelas na partida e 95 no fim (+ as 3 das Formulações, D-PROD-203, a LEITURACOCHO, D-PROD-205, e a
 *     CADCULTURAS, D-PROD-215),
 *     CategoriaManejo some, CADCATEGORIA com o MESMO OID, ACL,
 *     RLS e políticas, as 12 colunas que ficam mais a curva_ganho_id da D-PROD-195 (cada
 *     categoria na CURVA PADRÃO da fazenda) e a peso_objetivo_kg da D-PROD-198 (vazia),
 *     linhas idênticas nessas 12, os 4
 *     nomes novos, FKs válidas, demais tabelas iguais, `migrate diff` vazio,
 *     PrismaClient lendo `categoriaManejo.findMany()` e 2ª execução sem pendência.
 *
 * As funções são exportadas e reaproveitadas por
 * `backend/tests/categoriaManejoCadcategoriaMigration.test.mjs` (mesma prova no CI).
 *
 *   node scripts/dev/ensaio-categoria-manejo-cadcategoria.mjs --url postgresql://postgres@localhost:5432/postgres
 *        [--banco maike_ensaio_cadcategoria] [--clientes 2] [--sem-red]
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { motivoAlvoProtegido } from '../auth/alvoProtegido.mjs';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PRISMA_CLI = join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js');
const SCHEMA = join(RAIZ, 'backend', 'prisma', 'schema.prisma');
const MIGRATIONS = join(RAIZ, 'backend', 'prisma', 'migrations');

export const NOME_CONTRACT = '20261113500000_categoria_manejo_cadcategoria';
export const DECISAO = 'D-PROD-187';
/**
 * As EXPAND de nome POSTERIOR a esta CONTRACT que produção já tinha concluídas, na ordem real: a CADCURVAGANHO
 * (D-PROD-189, aplicada às 23:18 UTC de 2026-11-13) e o ApontamentoAtividade (D-PROD-190, às 23:23 UTC). Em
 * produção esta CONTRACT entrou DEPOIS das duas, fora da ordem dos nomes; o ensaio reproduz isso.
 */
export const NOMES_POSTERIORES_JA_APLICADAS = Object.freeze(['20261113600000_cadcurvaganho_cadastro', '20261113700000_apontamento_atividade']);
/**
 * D-PROD-193 — todas as pastas de nome POSTERIOR a esta CONTRACT, em ordem de nome, contadas pela pasta. A partida
 * sobe pelo Prisma direto, que aplica pela ordem dos nomes: as duas acima vêm primeiro e as que vieram DEPOIS delas
 * (os itens do apontamento, `20261113800000_apontamento_atividade_item`, e a CONTRACT da D-PROD-194,
 * `20261114100000_cadcurvaganho_mensal`, a da D-PROD-197, `20261114300000_tipo_atividade_defaults`, que só toca
 * TipoAtividade, e a da D-PROD-200, `20261114500000_atividade_cabecalho`, que só toca as 3 tabelas do apontamento
 * antigo, e a EXPAND da D-PROD-202, `20261114600000_atividade_linhas_produto_maquina`, que cria as 3 tabelas das
 * linhas de produto e de máquina e só acrescenta colunas anuláveis em BemPatrimonial e TipoPatrimonial, e a EXPAND da
 * D-PROD-207, `20261115900000_atividade_mao_obra_servico`, que cria Funcionario, Servico e as 2 linhas de mão de obra
 * e de serviço, sem coluna em tabela antiga) também ficam concluídas antes desta CONTRACT, menos as
 * NOMES_DEPOIS_DO_CONTRACT.
 * Em produção essas entram depois desta CONTRACT (já aplicada); não dependem do formato desta tabela e ela não as
 * toca, então a ordem entre elas não muda o que o ensaio prova (como a P1-03, D-PROD-185, que produção aplicou depois
 * desta e aqui sobe antes).
 */
/**
 * D-PROD-195: a CONTRACT da curva de ganho na Categoria de Manejo, de nome posterior, depende do nome NOVO
 * (CADCATEGORIA): a guarda dela recusa sem a tabela. Fica fora da partida e sobe pelo runner no GREEN, logo depois
 * desta (em produção esta já está concluída e ela entra depois da D-PROD-194).
 */
export const NOME_CURVA_NA_CATEGORIA = '20261114200000_cadcategoria_curva_ganho';
/**
 * D-PROD-198: a EXPAND do peso objetivo (`ALTER TABLE "CADCATEGORIA" ADD COLUMN "peso_objetivo_kg"`), de nome
 * posterior, também exige o nome NOVO e no dia desta CONTRACT ainda não existia. Fica fora da partida, como a
 * D-PROD-195, e sobe no GREEN depois dela, pela ordem dos nomes (EXPAND: o runner não pede autorização para ela).
 */
export const NOME_PESO_OBJETIVO = '20261114400000_cadcategoria_peso_objetivo';
/**
 * D-PROD-203: a EXPAND das Formulações (3 tabelas novas; a regra por categoria tem FK para "CADCATEGORIA"), de nome
 * posterior, também exige o nome NOVO e no dia desta CONTRACT ainda não existia. Fica fora da partida e sobe no GREEN
 * por último, pela ordem dos nomes (EXPAND). É a única que cria tabela depois desta CONTRACT: +3 no GREEN.
 */
export const NOME_FORMULACOES = '20261114700000_cadformulacao';
export const TABELAS_DA_FORMULACAO = Object.freeze(['CADFORMULACAO', 'CADFORMULACAOINGREDIENTE', 'CADFORMULACAOREGRA']);
/**
 * D-PROD-205: a EXPAND da Leitura de cocho (1 tabela nova, LEITURACOCHO; referencia PontoSuplementacao e Empresa, não
 * CADCATEGORIA), de nome ainda posterior, também não existia no dia desta CONTRACT: fica fora da partida e sobe no
 * GREEN por último, depois da D-PROD-203 (pela ordem dos nomes; EXPAND). +1 tabela no GREEN.
 */
export const NOME_LEITURA = '20261115100000_leitura_cocho';
/** As tabelas criadas no GREEN depois desta CONTRACT: as 3 das Formulações (D-PROD-203), a LEITURACOCHO (D-PROD-205) e a CADCULTURAS (D-PROD-215). */
// D-PROD-249: e a AtividadeArea (as áreas da atividade), da última CONTRACT.
// D-PROD-383: as que nascem no GREEN e saem nele mesmo, com a última CONTRACT (AtividadeArea, AtividadePlantio, Planejamento,
// PlanejamentoArea e as 3 da mistura), não contam.
// D-PROD-396: e a CADANIMAISLINHA (as linhas da entrada de animais), da EXPAND posterior.
// D-PROD-400: as 3 da migração do modelo do rebanho nascem no GREEN e saem nele (D-PROD-411): não contam.
// D-PROD-392: e as 3 das tarefas no padrão de campo (EXPAND, depois da D-PROD-383).
const TABELAS_DAS_TAREFAS = ['TarefaResponsavel', 'ComentarioTarefa', 'AnexoTarefa'];
export const TABELAS_CRIADAS_NO_GREEN = Object.freeze([...TABELAS_DA_FORMULACAO, 'LEITURACOCHO', 'CADCULTURAS', 'MEDICAOFORRAGEM', 'EntradaEstoque', 'EntradaEstoqueEvento', 'EntradaEstoqueItem', 'MotivoEntradaEstoque', 'MotivoSaidaEstoque', 'SaidaEstoque', 'SaidaEstoqueEvento', 'SaidaEstoqueItem', 'AjusteEstoque', 'AjusteEstoqueEvento', 'AjusteEstoqueItem', 'ProdutoUnidadeConversao', ...TABELAS_DAS_TAREFAS, 'CADANIMAISLINHA', 'TipoAtividade', 'ModeloProcesso', 'ModeloProcessoEtapa', 'ProcessoArea', 'ProcessoAreaEtapa', 'ApontamentoAtividade', 'ModeloProcessoEtapaProduto', 'ProcessoAreaEtapaProduto', 'ApontamentoAtividadeProduto', 'ApontamentoAtividadeMaquina', 'ApontamentoAtividadeMaoObra', 'registro_global', 'EntradaEstoqueDespesa', 'LoteOperacional', 'ProdutoReposicaoLocal', 'Automacao', 'AvisoInterno', 'DocumentoConhecimento', 'MemoriaAssistente', 'MaquinaServico', 'DiarioMaquina', 'DiarioMaquinaProduto', 'ServicoConcluido', 'ConversaAssistente', 'TarefaAssistente', 'PlanoManutencaoBem', 'ManutencaoBem', 'ManutencaoBemItem', 'OperacaoFinanceiraDespesa', 'ItemLixeira', 'Definicao', 'DefinicaoVersao', 'AutomacaoExecucao', 'PropostaAutomacao', 'AvisoDaPessoa', 'PreferenciaDeAviso', 'Importacao', 'ImportacaoLinha', 'ModeloDeImportacao', 'RelatorioSalvo', 'RegistroStudio', 'RegistroStudioArquivo', 'RegistroStudioEfeito', 'RegistroStudioIndice', 'CodigoCanal', 'DocumentoAssistente', 'EnvioCanal', 'MensagemCanal', 'PropostaCanal', 'VinculoCanal', 'RegistroStudioComentario', 'VisaoStudio']);
// ATIVIDADES-A: a TipoAtividade sai com a D-PROD-383 (TABELAS_APAGADAS_NO_GREEN) e volta, nova, numa EXPAND posterior.
// ATIVIDADES-B: e as 2 do modelo de processo (EXPAND).
// ATIVIDADES-C: e as 2 do processo na área (EXPAND).
// ATIVIDADES-D: e a ApontamentoAtividade nova (EXPAND; o mesmo nome da D-PROD-190, que saiu na partida).
// ATIVIDADES-E1: e as 3 dos produtos na atividade (EXPAND).
// ATIVIDADES-E2: e as 2 da máquina e da mão de obra no lançamento (EXPAND).
// ID Global: e a registro_global (EXPAND).
// D-PROD-576: e a EntradaEstoqueDespesa (rateio de despesas na entrada, EXPAND, a penúltima).
// D-PROD-575: e a LoteOperacional (o lote operacional independente; EXPAND).
// D-PROD-578: e a ProdutoReposicaoLocal (ponto de reposição por depósito; EXPAND).
// D-PROD-591: e a Automacao e a AvisoInterno (automações do MAK IA; EXPAND).
// D-PROD-592: e a DocumentoConhecimento e a MemoriaAssistente (base de conhecimento do MAK IA; EXPAND).
// D-PROD-608: e a MaquinaServico, a DiarioMaquina, a DiarioMaquinaProduto e a ServicoConcluido (máquinas do serviço; CONTRACT aditiva, as tabelas novas no resto).
// D-PROD-623: e a ConversaAssistente (a conversa do MAK IA no servidor; EXPAND).
// D-PROD-629: e a TarefaAssistente (tarefas longas do MAK IA; EXPAND).
// D-PROD-644: e a PlanoManutencaoBem, a ManutencaoBem e a ManutencaoBemItem (manutenção do bem; EXPAND).
// D-PROD-672: e a OperacaoFinanceiraDespesa (despesas do documento financeiro; EXPAND; a última).
/** D-PROD-383: as 9 tabelas das atividades que existem na partida e a última CONTRACT apaga no GREEN. */
export const TABELAS_APAGADAS_NO_GREEN = Object.freeze(['TipoAtividade', 'Atividade', 'AtividadeApontamento', 'AtividadeApontamentoProduto', 'AtividadeApontamentoProdutoConsumoLote', 'AtividadeApontamentoMaquina', 'AtividadeApontamentoMaoObra', 'AtividadeApontamentoServico', 'Servico']);
/**
 * D-PROD-206: a EXPAND da faixa de tolerância (1 coluna anulável em CADFORMULACAO, que só existe depois da D-PROD-203),
 * de nome ainda posterior: fora da partida, sobe no GREEN por último. Nenhuma tabela nova.
 */
export const NOME_FAIXA = '20261115200000_formulacao_faixa_tolerancia';
/**
 * D-PROD-210: a CONTRACT da base do consumo (altera as 3 tabelas das Formulações, que só existem depois da D-PROD-203),
 * de nome ainda posterior: fora da partida, sobe no GREEN por último. Nenhuma tabela nova.
 */
export const NOME_BASE = '20261116200000_formulacao_base_consumo';
/**
 * D-PROD-215: a EXPAND do Cadastro de Culturas (1 tabela nova, CADCULTURAS; referencia só Cliente e Empresa), de nome
 * ainda posterior, não existia no dia desta CONTRACT: fora da partida, sobe no GREEN por último. +1 tabela no GREEN.
 */
export const NOME_CULTURAS = '20261116500000_cadculturas';
/**
 * D-PROD-216: a CONTRACT aditiva da Área ligada à Cultura (coluna anulável em AreaPastagem, UNIQUE em CADCULTURAS e FK
 * composta), de nome ainda posterior: depende da CADCULTURAS (D-PROD-215), então também fica fora da partida e sobe no
 * GREEN por último. Nenhuma tabela nova.
 */
export const NOME_AREA_CULTURA = '20261117000000_area_cultura';
/** D-PROD-219: a EXPAND da Medição de Forragem (tabela nova MEDICAOFORRAGEM), ainda posterior; o runner do repositório a sobe sem decisão. */
export const NOME_MEDICAO_FORRAGEM = '20261117200000_medicao_forragem';
export const NOME_DIAS_DESCANSO = '20261117300000_descanso_e_alturas_por_area'; // D-PROD-223: EXPAND, coluna em CADCULTURAS, depois da D-PROD-219.
/**
 * D-PROD-249: a CONTRACT das áreas da atividade (tabela nova AtividadeArea e a área do lançamento), de nome ainda
 * posterior: fora da partida (como as outras do fim), sobe no GREEN por último. +1 tabela no GREEN.
 */
export const NOME_ATIVIDADE_AREAS = '20261118100000_atividade_areas';
/** D-PROD-257: a EXPAND das Entradas do Estoque (3 tabelas novas), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_ESTOQUE_ENTRADAS = '20261119100000_estoque_entradas';
/** D-PROD-259: a CONTRACT dos motivos de entrada (exige as Entradas vazias; +1 tabela, MotivoEntradaEstoque), depois dela; sobe no GREEN. */
export const NOME_ESTOQUE_ENTRADAS_MOTIVOS = '20261119200000_estoque_entradas_motivos';
/** D-PROD-264: a EXPAND da saída manual do Estoque (4 tabelas novas), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_ESTOQUE_SAIDAS = '20261120100000_estoque_saidas';
/** D-PROD-265: a CONTRACT aditiva da data de término do apontamento (coluna e CHECK em AtividadeApontamento), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_APONTAMENTO_DATA_TERMINO = '20261120200000_apontamento_data_termino';
/** D-PROD-272: a EXPAND do ajuste de inventário (3 tabelas novas), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_ESTOQUE_AJUSTES = '20261120300000_estoque_ajustes';
/** D-PROD-274: a EXPAND dos campos por tipo (tabela nova AtividadePlantio e 5 colunas anuláveis), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_CAMPOS_POR_TIPO = '20261121100000_atividade_campos_por_tipo';
/** D-PROD-276: a EXPAND da reforma de pastagem (tabelas novas Planejamento e PlanejamentoArea e a coluna anulável da atividade), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_REFORMA = '20261122100000_reforma_planejamento';
/** D-PROD-279: a EXPAND do produto do implemento (4 colunas anuláveis em TipoPatrimonial), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_PRODUTO_IMPLEMENTO = '20261124100000_tipo_implemento_produto';
/** D-PROD-282: a CONTRACT aditiva do controle de lote (colunas em Produto e EstoqueLoteNota), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_CONTROLE_LOTE = '20261124200000_estoque_controle_lote';
/** D-PROD-283: a EXPAND do insumo por jato (1 coluna anulável em AtividadeApontamentoProduto), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_INSUMO_JATO = '20261125100000_insumo_por_jato';
/** D-PROD-288: a CONTRACT das unidades de conversão do produto, ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_UNIDADES_CONVERSAO = '20261125200000_produto_unidades_conversao';
/** D-PROD-297: a EXPAND do produto do implemento no bem (4 colunas anuláveis em BemPatrimonial), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_BEM_PRODUTO = '20261126100000_bem_implemento_produto';
/** D-PROD-310: a EXPAND da unidade convertida (6 colunas anuláveis em MovimentacaoEstoque e AtividadeApontamentoProduto), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_UNIDADE_CONVERTIDA = '20261126200000_unidade_convertida_lancamentos';
/** D-PROD-315: os índices da sincronização incremental (5 CREATE INDEX em tabelas antigas), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_SINC_INDICES = '20261126300000_sincronizacao_incremental_indices';
/** D-PROD-323: a EXPAND da mistura no implemento, também posterior (fora da partida). */
export const NOME_DM = '20261127100000_diario_maquina';
/** D-PROD-371: a CONTRACT do estoque na unidade do cadastro (CHECKs da ProdutoUnidadeConversao e das linhas), também posterior (fora da partida). */
export const NOME_EUC = '20261127200000_estoque_unidade_cadastro';
/** D-PROD-383: a CONTRACT que apaga as atividades (16 tabelas e o vínculo em AbastecimentoBem): exige todas, fora da partida, por último. */
export const NOME_REMOVER_ATIVIDADES = '20261128100000_remover_atividades';
/** D-PROD-392: a EXPAND das tarefas no padrão de campo, também posterior (fora da partida). */
export const NOME_TAREFAS_PADRAO_CAMPO = '20261130200000_tarefas_padrao_campo';
/** D-PROD-396: a EXPAND das linhas da entrada de animais (tabela nova CADANIMAISLINHA e 8 colunas anuláveis em Lote), também posterior (fora da partida). */
export const NOME_ENTRADA_ANIMAIS_LINHAS = '20261201100000_entrada_animais_linhas';
/** D-PROD-400: a EXPAND do modelo pasto × categoria do rebanho (3 tabelas novas, 7 colunas anuláveis e 3 índices em tabelas antigas), também posterior (fora da partida). */
export const NOME_REBANHO_MODELO_PASTO_CATEGORIA = '20261202100000_rebanho_modelo_pasto_categoria';
/** D-PROD-411: a CONTRACT da etapa 3B-2 do rebanho (Lote → CADANIMAIS; exige a CADANIMAISLINHA e o rastreio da D-PROD-400), também posterior (fora da partida). */
export const NOME_REBANHO_CADANIMAIS = '20261203100000_rebanho_cadanimais_contract';
/** D-PROD-413: a CONTRACT da etapa 3C do rebanho (o saldo e o nome saem do cabeçalho da entrada; a fazenda vazia sem a ativação ganha a ativação), também posterior (fora da partida). */
export const NOME_REBANHO_CADANIMAIS_CABECALHO = '20261204100000_rebanho_cadanimais_cabecalho_contract';
/** D-PROD-415: a CONTRACT da etapa 3D do rebanho (os nomes do plano nas colunas da entrada de animais), também posterior (fora da partida). */
export const NOME_REBANHO_CADANIMAIS_RENOMES = '20261205100000_rebanho_cadanimais_renomes_contract';
/** D-PROD-437: a EXPAND da leitura de cocho com sobra (5 colunas anuláveis na LEITURACOCHO), também posterior (fora da partida). */
export const NOME_LEITURA_COCHO_SOBRA = '20261206100000_leitura_cocho_sobra';
/** D-PROD-438: a EXPAND do fator de consumo do grupo (1 coluna anulável na PosicaoRebanho), também posterior (fora da partida). */
export const NOME_POSICAO_FATOR_CONSUMO = '20261207100000_posicao_rebanho_fator_consumo';
/** ATIVIDADES-A: a EXPAND do tipo de atividade (tabela nova e 2 colunas anuláveis no TipoTarefa), também posterior (fora da partida). */
export const NOME_TIPO_ATIVIDADE_CADASTRO = '20261208100000_tipo_atividade_cadastro';
/** D-PROD-442: a CONTRACT da coluna "acesso" da leitura de cocho (sai a coluna da LEITURACOCHO), também posterior (fora da partida). */
export const NOME_LEITURA_COCHO_ACESSO = '20261209100000_leitura_cocho_acesso_contract';
/** MAIKE-UA-FORRAGEM: a EXPAND da UA e da forragem (16 colunas anuláveis na Empresa, na CADCATEGORIA e na CADCULTURAS), também posterior (fora da partida). */
export const NOME_UA_FORRAGEM = '20261210100000_ua_forragem';
// ATIVIDADES-B (Modelo de processo): EXPAND, a 97ª, depois da UA e da forragem.
export const NOME_MODELO_PROCESSO_CADASTRO = '20261211100000_modelo_processo_cadastro';
// ATIVIDADES-C (Processo na área): EXPAND, a 98ª, depois do modelo de processo.
export const NOME_PROCESSO_AREA = '20261212100000_processo_area';
// ATIVIDADES-D (Lançar a etapa): EXPAND, a 99ª, depois do processo na área.
export const NOME_APONTAMENTO_ETAPA = '20261213100000_apontamento_atividade';
// ATIVIDADES-E1 (Produtos na atividade): EXPAND, a 100ª, depois do lançamento da etapa.
export const NOME_ATIVIDADES_PRODUTOS = '20261214100000_atividades_produtos';
// ATIVIDADES-E2 (Máquina e mão de obra no lançamento): EXPAND, a 101ª, depois dos produtos na atividade.
export const NOME_ATIVIDADES_MAQUINA_MAO_DE_OBRA = '20261215100000_atividades_maquina_mao_de_obra';
// MAIKE-SITUACAO-CAPIM (o crescimento do capim por situação): EXPAND, a 102ª, depois da máquina e da mão de obra.
export const NOME_CULTURA_SITUACAO = '20261216100000_cultura_situacao';
export const NOME_EXCLUIR_CONTA = '20261217100000_excluir_conta';
export const NOME_DONO_ORGANIZACAO = '20261217200000_dono_organizacao';
// ID Global (o número sequencial de cada lançamento por organização): EXPAND, depois do dono da organização.
export const NOME_REGISTRO_GLOBAL = '20261218100000_registro_global';
// D-PROD-531 (o lançamento de atividade sem planejamento): CONTRACT aditiva em ApontamentoAtividade, depois do ID Global.
export const NOME_ATIVIDADES_AVULSA = '20261219100000_atividades_avulsa';
// D-PROD-552 (o custo unitário do estoque com 8 casas): CONTRACT que só alarga 10 colunas de custo, depois do lançamento avulso.
export const NOME_ESTOQUE_CUSTO_CASAS = '20261220100000_estoque_custo_oito_casas';
// D-PROD-560 (o lançamento sem áreas e a máquina sem horas): CONTRACT aditiva no apontamento e na máquina, depois do custo com 8 casas.
export const NOME_ATIVIDADES_SEM_AREAS = '20261221100000_atividades_sem_areas';
// D-PROD-574 (o mesmo produto em várias linhas da entrada e da saída): CONTRACT que tira 2 índices, depois do lançamento sem áreas.
export const NOME_ESTOQUE_LINHAS_REPETIDAS = '20261223100000_estoque_linhas_repetidas';
// D-PROD-576 (rateio de despesas na entrada de estoque): EXPAND com a tabela das despesas, depois do produto repetido.
// D-PROD-575 (o lote operacional independente): EXPAND da tabela LoteOperacional e das colunas anuláveis, depois das linhas repetidas do estoque (D-PROD-574).
export const NOME_ESTOQUE_ENTRADA_DESPESAS = '20261224100000_estoque_entrada_despesas';
export const NOME_LOTE_OPERACIONAL = '20261225100000_lote_operacional_independente';
// D-PROD-578 — ponto de reposição por depósito: EXPAND com a tabela ProdutoReposicaoLocal, depois do lote operacional (D-PROD-575).
export const NOME_ESTOQUE_REPOSICAO = '20261226100000_estoque_reposicao_local';
export const NOME_MAK_AUTOMACOES = '20261227100000_mak_automacoes';
export const NOME_MAK_CONHECIMENTO = '20261228100000_mak_conhecimento';
export const NOME_MAQUINAS_SERVICO = '20261229100000_maquinas_do_servico';
// D-PROD-623 — a conversa do MAK IA no servidor: EXPAND com a tabela ConversaAssistente, depois das máquinas do serviço (D-PROD-608).
export const NOME_MAK_CONVERSA = '20261230100000_mak_conversa';
// D-PROD-627 — a vigência dos POPs do MAK IA (P4): EXPAND com 7 colunas anuláveis, depois da conversa (D-PROD-623).
export const NOME_MAK_POPS = '20261231100000_mak_pops_vigencia';
export const NOME_MAK_TAREFAS = '20270101100000_mak_tarefas';
/** D-PROD-644 (manutenção do bem): EXPAND. */
export const NOME_MANUTENCAO_BEM = '20270103100000_manutencao_bem';
/** D-PROD-672 (valores da aquisição no financeiro, com a OperacaoFinanceiraDespesa): EXPAND. */
export const NOME_FINANCEIRO_VALORES = '20270104100000_financeiro_valores_aquisicao';
/** D-PROD-672 (ajustes da entrada do estoque; só colunas): EXPAND. */
export const NOME_ESTOQUE_ENTRADA_AJUSTES = '20270104110000_estoque_entrada_ajustes';
/** D-PROD-671 (vínculos Estoque × Financeiro; só colunas e índices): EXPAND. */
export const NOME_ESTOQUE_FINANCEIRO_VINCULOS = '20270105100000_estoque_financeiro_vinculos';
export const NOME_FINANCEIRO_ITEM_LOTE = '20270106100000_financeiro_item_lote';
/** D-PROD-679 (os custos de máquina com 4 casas; só alarga 3 colunas): CONTRACT. */
export const NOME_CUSTOS_MAQUINA_CASAS = '20270107100000_custos_maquina_quatro_casas';
/** D-PROD-703 (rastreabilidade e índices): CONTRACT aditiva — permissões da trilha, 6 colunas anuláveis e 5 índices. */
export const NOME_INDICES_VOLUME = '20270107110000_rastreabilidade_e_indices';
/** D-PROD-730 (lixeira de 30 dias, com a ItemLixeira): EXPAND. */
export const NOME_LIXEIRA = '20270108100000_lixeira';
/** D-PROD-760 (abastecimento único): CONTRACT aditiva — 9 colunas anuláveis, CHECKs, FKs e índices na AbastecimentoBem. */
export const NOME_ABASTECIMENTO_UNICO = '20270109100000_abastecimento_unico';
/** D-PROD-731 e D-PROD-740 (automações com condição e a base de definições, 6 tabelas novas): CONTRACT aditiva. */
export const NOME_AUTOMACOES_CONDICAO = '20270125100000_automacoes_com_condicao';
/** D-PROD-732 e D-PROD-733 (relatórios e importador, 4 tabelas): EXPAND. */
export const NOME_RELATORIOS_IMPORTADOR = '20270130100000_relatorios_e_importador';
/** D-PROD-741 (registros do MAK Studio, com a RegistroStudio, a RegistroStudioIndice, a RegistroStudioEfeito e a RegistroStudioArquivo): EXPAND. */
export const NOME_STUDIO_REGISTROS = '20270201100000_studio_registros';
/** D-PROD-755 e D-PROD-756 (documentos e canais do MAK IA, 6 tabelas): EXPAND. */
export const NOME_MAK_DOCUMENTOS_CANAIS = '20270202100000_mak_documentos_e_canais';
/** D-PROD-748 (campos a mais nos cadastros: uma coluna anulável em 5 tabelas): EXPAND. */
export const NOME_CAMPOS_EXTRAS = '20270203100000_campos_extras_nos_cadastros';
/** D-PROD-817 (comentários e visões guardadas do MAK Studio, uma tabela em cada): EXPAND. */
export const NOME_STUDIO_COMENTARIOS = '20270204100000_studio_comentarios';
export const NOME_STUDIO_VISOES = '20270204110000_studio_visoes';
/** D-PROD-818 (PDF e planilha num campo do MAK Studio): CONTRACT que só alarga ou acrescenta. */
export const NOME_STUDIO_DOCUMENTOS = '20270204120000_studio_documentos';
/** D-PROD-869 (o efeito de verdade marcado no MAK Studio): CONTRACT que só alarga ou acrescenta. */
export const NOME_STUDIO_EFEITO_REAL = '20270204130000_studio_efeito_real';
/** D-PROD-870 (o usuário responsável pela manutenção): CONTRACT que só alarga ou acrescenta. */
export const NOME_MANUTENCAO_RESPONSAVEL = '20270204140000_manutencao_responsavel';
/** D-PROD-875 (os campos a mais nos três lançamentos): EXPAND, uma coluna anulável em cada tabela. */
export const NOMES_CAMPOS_EXTRAS_LANCAMENTOS = Object.freeze(['20270205100000_campos_extras_no_abastecimento', '20270205110000_campos_extras_na_atividade', '20270205120000_campos_extras_na_entrada_de_animais']);
export const NOMES_DEPOIS_DO_CONTRACT = Object.freeze([NOME_CURVA_NA_CATEGORIA, NOME_PESO_OBJETIVO, NOME_FORMULACOES, NOME_LEITURA, NOME_FAIXA, NOME_BASE, NOME_CULTURAS, NOME_AREA_CULTURA, NOME_MEDICAO_FORRAGEM, NOME_DIAS_DESCANSO, NOME_ATIVIDADE_AREAS, NOME_ESTOQUE_ENTRADAS, NOME_ESTOQUE_ENTRADAS_MOTIVOS, NOME_ESTOQUE_SAIDAS, NOME_APONTAMENTO_DATA_TERMINO, NOME_ESTOQUE_AJUSTES, NOME_CAMPOS_POR_TIPO, NOME_REFORMA, NOME_PRODUTO_IMPLEMENTO, NOME_CONTROLE_LOTE, NOME_INSUMO_JATO, NOME_UNIDADES_CONVERSAO, NOME_BEM_PRODUTO, NOME_UNIDADE_CONVERTIDA, NOME_SINC_INDICES, NOME_DM, NOME_EUC, NOME_REMOVER_ATIVIDADES, NOME_TAREFAS_PADRAO_CAMPO, NOME_ENTRADA_ANIMAIS_LINHAS, NOME_REBANHO_MODELO_PASTO_CATEGORIA, NOME_REBANHO_CADANIMAIS, NOME_REBANHO_CADANIMAIS_CABECALHO, NOME_REBANHO_CADANIMAIS_RENOMES, NOME_LEITURA_COCHO_SOBRA, NOME_POSICAO_FATOR_CONSUMO, NOME_TIPO_ATIVIDADE_CADASTRO, NOME_LEITURA_COCHO_ACESSO, NOME_UA_FORRAGEM, NOME_MODELO_PROCESSO_CADASTRO, NOME_PROCESSO_AREA, NOME_APONTAMENTO_ETAPA, NOME_ATIVIDADES_PRODUTOS, NOME_ATIVIDADES_MAQUINA_MAO_DE_OBRA, NOME_CULTURA_SITUACAO, NOME_EXCLUIR_CONTA, NOME_DONO_ORGANIZACAO, NOME_REGISTRO_GLOBAL, NOME_ATIVIDADES_AVULSA, NOME_ESTOQUE_CUSTO_CASAS, NOME_ATIVIDADES_SEM_AREAS, NOME_ESTOQUE_LINHAS_REPETIDAS, NOME_ESTOQUE_ENTRADA_DESPESAS, NOME_LOTE_OPERACIONAL, NOME_ESTOQUE_REPOSICAO, NOME_MAK_AUTOMACOES, NOME_MAK_CONHECIMENTO, NOME_MAQUINAS_SERVICO, NOME_MAK_CONVERSA, NOME_MAK_POPS, NOME_MAK_TAREFAS, NOME_MANUTENCAO_BEM, NOME_FINANCEIRO_VALORES, NOME_ESTOQUE_ENTRADA_AJUSTES, NOME_ESTOQUE_FINANCEIRO_VINCULOS, NOME_FINANCEIRO_ITEM_LOTE, NOME_CUSTOS_MAQUINA_CASAS, NOME_INDICES_VOLUME, NOME_LIXEIRA, NOME_ABASTECIMENTO_UNICO, NOME_AUTOMACOES_CONDICAO, NOME_RELATORIOS_IMPORTADOR, NOME_STUDIO_REGISTROS, NOME_MAK_DOCUMENTOS_CANAIS, NOME_CAMPOS_EXTRAS, NOME_STUDIO_COMENTARIOS, NOME_STUDIO_VISOES, NOME_STUDIO_DOCUMENTOS, NOME_STUDIO_EFEITO_REAL, NOME_MANUTENCAO_RESPONSAVEL, ...NOMES_CAMPOS_EXTRAS_LANCAMENTOS]);
export const NOMES_POSTERIORES_NA_PARTIDA = Object.freeze(
  readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name > NOME_CONTRACT && !NOMES_DEPOIS_DO_CONTRACT.includes(d.name)).map((d) => d.name).sort()
);
/**
 * D-PROD-194: a CONTRACT da Curva de Ganho mensal, também de nome POSTERIOR a esta e ainda PENDENTE em produção (lá
 * esta CONTRACT já está concluída e a D-PROD-194 entra depois). Aqui sobe na partida pelo Prisma direto (a guarda dela
 * passa com CADCURVAGANHO vazia), dentro de NOMES_POSTERIORES_NA_PARTIDA, pela ordem dos nomes; não cria nem apaga
 * tabela e não toca CategoriaManejo.
 */
export const NOME_CURVA_MENSAL = '20261114100000_cadcurvaganho_mensal';
/**
 * Concluídas depois (todas as pastas do repositório) e antes (todas menos esta CONTRACT e as NOMES_DEPOIS_DO_CONTRACT),
 * contadas pela pasta para não quebrar quando outra release entra na main (D-PROD-185 entrou depois desta: 45 → 46
 * pastas; D-PROD-190, 46 → 47; D-PROD-193, 47 → 48; a curva mensal, D-PROD-194, 48 → 49; a curva na categoria,
 * D-PROD-195, 49 → 50, fora da partida; os padrões do TipoAtividade, D-PROD-197, 50 → 51, na partida; o peso
 * objetivo, D-PROD-198, 51 → 52, fora da partida; a Atividade cabeçalho, D-PROD-200, 52 → 53, na partida; e as linhas
 * de produto e de máquina, D-PROD-202, 53 → 54, na partida; as Formulações, D-PROD-203, 54 → 55, fora da partida; a
 * Leitura de cocho, D-PROD-205, 55 → 56, fora da partida; a faixa de tolerância, D-PROD-206, 56 → 57, fora da
 * partida; a mão de obra e o serviço, D-PROD-207, 57 → 58, na partida; e o funcionário como papel do parceiro,
 * D-PROD-208, 58 → 59, na partida); e tabelas em public (90: 83 com a do ApontamentoAtividade,
 * D-PROD-190, + as 2 dos itens do apontamento, D-PROD-193, − essas 3 + as 2 da atividade, D-PROD-200, que sobe na
 * partida pela ordem dos nomes: a guarda dela só olha as 3 tabelas do apontamento antigo, vazias aqui, e ela não toca
 * CategoriaManejo; + as 3 das linhas, D-PROD-202, na partida depois dela; + as 4 da mão de obra e do serviço,
 * D-PROD-207, na partida depois delas; − a Funcionario, que a D-PROD-208 (CONTRACT, VAZIA, não toca CategoriaManejo)
 * tira na partida, por último; a D-PROD-194, a D-PROD-195, a D-PROD-197 e
 * a D-PROD-198 não criam nem apagam tabela; iguais antes e depois: só rename).
 */
export const CONCLUIDAS_DEPOIS = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).length;
export const CONCLUIDAS_ANTES = CONCLUIDAS_DEPOIS - 1 - NOMES_DEPOIS_DO_CONTRACT.length;
export const TABELAS_PUBLIC = 90;
/** Depois do GREEN: as da partida + as 3 das Formulações (D-PROD-203), a LEITURACOCHO (D-PROD-205) e a CADCULTURAS (D-PROD-215), aplicadas por último: 95. */
export const TABELAS_DEPOIS = TABELAS_PUBLIC + TABELAS_CRIADAS_NO_GREEN.length - TABELAS_APAGADAS_NO_GREEN.length;
/** Arquivo da migration (o teste confere que a guarda usa a mesma expressão do preflight). */
export const ARQUIVO_CONTRACT = join(MIGRATIONS, NOME_CONTRACT, 'migration.sql');
/** Parâmetro de sessão que leva a impressão aprovada no GO até a guarda. */
export const PARAMETRO_IMPRESSAO = 'maike.categoria_manejo_legado_impressao';
/** Nome físico antigo e novo da tabela (o model Prisma continua CategoriaManejo). */
export const TABELA_ANTIGA = 'CategoriaManejo';
export const TABELA_NOVA = 'CADCATEGORIA';
/** As 16 colunas apagadas, na ordem da guarda, da impressão e dos DROP COLUMN. */
export const COLUNAS = Object.freeze([
  'raca', 'categoria_oficial', 'ganho_peso_anual_kg',
  'gmd_janeiro', 'gmd_fevereiro', 'gmd_marco', 'gmd_abril', 'gmd_maio', 'gmd_junho',
  'gmd_julho', 'gmd_agosto', 'gmd_setembro', 'gmd_outubro', 'gmd_novembro', 'gmd_dezembro',
  'catalogo_categoria_visual_id',
]);
/** As 12 colunas que ficam, na ordem física (attnum). */
export const COLUNAS_QUE_FICAM = Object.freeze([
  'id', 'cliente_id', 'empresa_id', 'nome', 'sigla', 'especie', 'sexo', 'idade_minima_meses', 'idade_maxima_meses', 'ativo', 'createdAt', 'updatedAt',
]);
/**
 * Depois de TODAS as migrations: as 12 e, no fim (attnum), a curva_ganho_id da D-PROD-195, a peso_objetivo_kg da
 * D-PROD-198 e a ua_cabeca da MAIKE-UA-FORRAGEM.
 */
export const COLUNAS_DEPOIS = Object.freeze([...COLUNAS_QUE_FICAM, 'curva_ganho_id', 'peso_objetivo_kg', 'ua_cabeca']);
/** As 28 colunas de CategoriaManejo antes da CONTRACT, na ordem física (o vínculo do ícone veio depois, em 20261029200000). */
export const COLUNAS_ANTES = Object.freeze([
  'id', 'cliente_id', 'empresa_id', 'nome', 'sigla', 'especie', 'sexo', 'raca', 'idade_minima_meses', 'idade_maxima_meses',
  'categoria_oficial', ...COLUNAS.slice(2, 15), 'ativo', 'createdAt', 'updatedAt', 'catalogo_categoria_visual_id',
]);
/** Índices (relações) antes e depois, em ordem COLLATE "C". */
export const INDICES_ANTES = Object.freeze([
  'CategoriaManejo_cliente_id_catalogo_categoria_visual_id_idx', 'CategoriaManejo_cliente_id_empresa_id_idx', 'CategoriaManejo_cliente_id_id_key', 'CategoriaManejo_pkey',
]);
/** Depois de TODAS as migrations (com o índice da curva, D-PROD-195). */
export const INDICES_DEPOIS = Object.freeze([
  'CADCATEGORIA_cliente_id_empresa_id_curva_ganho_id_idx', 'CADCATEGORIA_cliente_id_empresa_id_idx', 'CADCATEGORIA_cliente_id_id_key', 'CADCATEGORIA_pkey',
]);
/** Constraints (fora NOT NULL) antes e depois, em ordem COLLATE "C". */
export const CONSTRAINTS_ANTES = Object.freeze(['CategoriaManejo_catalogo_categoria_visual_id_fkey', 'CategoriaManejo_cliente_id_fkey', 'CategoriaManejo_pkey']);
/** Depois de TODAS as migrations (com a FK composta para a curva da mesma fazenda, D-PROD-195). */
export const CONSTRAINTS_DEPOIS = Object.freeze(['CADCATEGORIA_cliente_id_empresa_id_curva_ganho_id_fkey', 'CADCATEGORIA_cliente_id_fkey', 'CADCATEGORIA_pkey']);
/** Impressão de um conjunto vazio (nenhum valor): left(md5(''), 12). */
export const IMPRESSAO_VAZIA = 'd41d8cd98f00';
export const IMPRESSAO_ERRADA = 'abcdef123456';

const LINHA_DA_IMPRESSAO = `concat_ws('|', t.cliente_id, t.id, ${COLUNAS.map((c) => `quote_nullable(t.${c})`).join(', ')})`;
const FILTRO_DA_IMPRESSAO = `num_nonnulls(${COLUNAS.map((c) => `t.${c}`).join(', ')}) > 0`;

/**
 * Trechos da guarda que o preflight repete LETRA POR LETRA (espaços colapsados): a linha de cada categoria com algum
 * valor (cliente_id|id|16 valores com quote_nullable, NULL como `NULL`), a ordem em COLLATE "C", o filtro e a conta final.
 */
export const TRECHOS_DA_GUARDA = Object.freeze([
  `coalesce(array_agg(${LINHA_DA_IMPRESSAO} ORDER BY t.cliente_id COLLATE "C", t.id COLLATE "C"), ARRAY[]::text[])`,
  `FROM public."CategoriaManejo" t WHERE ${FILTRO_DA_IMPRESSAO}`,
  `left(md5(array_to_string(linhas, E'\\n')), 12)`,
]);

/**
 * PREFLIGHT do runbook (somente leitura): quantas categorias de manejo têm algum valor nas 16 colunas e a impressão
 * que vai no GO (`maike.categoria_manejo_legado_impressao`). Exatamente a mesma conta da guarda da migration.
 */
export const SQL_IMPRESSAO = `WITH g AS (
  SELECT coalesce(array_agg(${LINHA_DA_IMPRESSAO}
                            ORDER BY t.cliente_id COLLATE "C", t.id COLLATE "C"), ARRAY[]::text[]) AS linhas,
         count(*) AS total
    FROM public."CategoriaManejo" t
   WHERE ${FILTRO_DA_IMPRESSAO}
)
SELECT total::int AS linhas, left(md5(array_to_string(linhas, E'\\n')), 12) AS impressao
  FROM g`;

/** Só para o humano ler no GO: por cliente, categorias, quantas têm algum valor e quantos valores em cada coluna. */
export const SQL_CONTAGENS = `SELECT t.cliente_id::text AS cliente_id,
       count(*)::int AS categorias,
       count(*) FILTER (WHERE ${FILTRO_DA_IMPRESSAO})::int AS categorias_com_valor,
${COLUNAS.map((c) => `       count(t.${c})::int AS ${c}`).join(',\n')}
  FROM public."CategoriaManejo" t
 GROUP BY t.cliente_id
 ORDER BY t.cliente_id COLLATE "C"`;

/** Rotinas que a guarda recusa (a mesma busca, sem distinguir maiúsculas). Preflight do runbook (bloco C). */
export const REGEX_ROTINAS = `\\m(categoriamanejo|raca|categoria_oficial|ganho_peso_anual_kg|gmd_(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)|catalogo_categoria_visual_id)\\M`;

const SQL_TABELA_ATUAL = `SELECT CASE WHEN to_regclass('public."${TABELA_ANTIGA}"') IS NOT NULL THEN '${TABELA_ANTIGA}'
                          WHEN to_regclass('public."${TABELA_NOVA}"') IS NOT NULL THEN '${TABELA_NOVA}' END AS nome`;
/** Contagem e md5 das linhas SÓ nas 12 colunas que ficam (texto da linha, ordenado em "C"). */
const sqlLinhasQueFicam = (tabela) => `SELECT count(*)::int AS n, md5(coalesce(string_agg(l, E'\\n' ORDER BY l COLLATE "C"), '')) AS md5
  FROM (SELECT ROW(${COLUNAS_QUE_FICAM.map((c) => `t."${c}"`).join(', ')})::text AS l FROM public."${tabela}" t) x`;
/** md5 das 16 colunas por categoria (só existe antes da CONTRACT): prova que um RED não mexeu nos valores. */
const SQL_LEGADO = `SELECT md5(coalesce(string_agg(t.id || '|' || ${COLUNAS.map((c) => `coalesce(t.${c}::text, '-')`).join(" || '|' || ")}, E'\\n' ORDER BY t.id COLLATE "C"), '')) AS md5 FROM public."${TABELA_ANTIGA}" t`;
const sqlColunas = (tabela) => `SELECT a.attname::text AS nome FROM pg_attribute a WHERE a.attrelid = 'public."${tabela}"'::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`;
const sqlEstrutura = (tabela) => `SELECT c.oid::bigint AS oid, c.relacl::text AS acl, c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls,
       (SELECT coalesce(array_agg(x.relname::text ORDER BY x.relname::text COLLATE "C"), ARRAY[]::text[]) FROM pg_index i JOIN pg_class x ON x.oid = i.indexrelid WHERE i.indrelid = c.oid) AS indices,
       (SELECT coalesce(array_agg(k.conname::text ORDER BY k.conname::text COLLATE "C"), ARRAY[]::text[]) FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype <> 'n') AS constraints,
       (SELECT bool_and(k.convalidated) FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'f') AS fks_validas,
       (SELECT coalesce(array_agg(p.polname::text || ':' || p.polcmd::text || ':' || pg_get_expr(p.polqual, p.polrelid) ORDER BY p.polname::text COLLATE "C"), ARRAY[]::text[]) FROM pg_policy p WHERE p.polrelid = c.oid) AS politicas
  FROM pg_class c WHERE c.oid = 'public."${tabela}"'::regclass`;
const SQL_TABELAS_PUBLIC = `SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = 'public' AND c.relkind IN ('r', 'p')`;
/**
 * Sobras dos cenários RED (tudo o que eles criam tem "intrus" no nome, ou ocupa um nome CADCATEGORIA* antes da
 * CONTRACT, quando nenhuma relação ou tipo pode ter esse nome).
 */
const SQL_INTRUSOS = `SELECT n FROM (
  SELECT relname::text AS n FROM pg_class WHERE relname LIKE '%intrus%' OR (relname LIKE 'CADCATEGORIA%' AND to_regclass('public."${TABELA_ANTIGA}"') IS NOT NULL)
  UNION ALL SELECT polname::text FROM pg_policy WHERE polname LIKE '%intrus%'
  UNION ALL SELECT proname::text FROM pg_proc WHERE proname LIKE '%intrus%'
) x ORDER BY 1`;

/** Recusa (lança) qualquer URL que não seja desta máquina. Nunca devolve nem imprime a URL. */
export const exigirUrlLocal = (url) => {
  const motivo = motivoAlvoProtegido({}, url);
  if (!url || motivo) throw new Error(`ensaio D-PROD-187: só banco LOCAL e descartável (${motivo ?? 'URL ausente'}); nada foi feito`);
  return url;
};

/** Mesma URL, outro banco lógico. */
export const comBanco = (url, banco) => Object.assign(new URL(url), { pathname: `/${banco}` }).toString();
/** A impressão do GO (e o lock_timeout) pelas `options` da URL, como no runbook. */
export const comImpressao = (url, impressao, { lockTimeout = '5s' } = {}) => {
  const opcoes = `${lockTimeout ? `-c lock_timeout=${lockTimeout} ` : ''}-c ${PARAMETRO_IMPRESSAO}=${impressao}`;
  return `${url}${url.includes('?') ? '&' : '?'}options=${encodeURIComponent(opcoes)}`;
};

/** Executa um processo sem shell e devolve status, saída e duração (assíncrono: o laço de eventos segue vivo). */
export const rodar = (comando, args, { env = process.env, cwd = RAIZ } = {}) =>
  new Promise((resolve) => {
    const inicio = Date.now();
    const filho = spawn(comando, args, { cwd, env, shell: false });
    let stdout = '';
    let stderr = '';
    filho.stdout.on('data', (d) => (stdout += d));
    filho.stderr.on('data', (d) => (stderr += d));
    filho.on('close', (status) => resolve({ status: status ?? 1, stdout, stderr, saida: `${stdout}\n${stderr}`, ms: Date.now() - inicio }));
  });

/** Ambiente limpo para o runner: sem as conexões herdadas do shell do operador. */
const ambienteBase = () => {
  const env = { ...process.env };
  for (const k of ['POSTGRES_PRISMA_URL', 'POSTGRES_URL', 'MIGRATION_DATABASE_URL', 'MIGRATION_EXIGIR_CONFERENCIA', 'MIGRATION_EXPECTED_SYSTEM_IDENTIFIER', 'MIGRATION_CONTRACT_AUTORIZADO']) delete env[k];
  return env;
};

const prisma = (args, url) => rodar(process.execPath, [PRISMA_CLI, ...args], { env: { ...ambienteBase(), DATABASE_URL: url } });

/**
 * Todas as migrations do repositório menos esta CONTRACT e as NOMES_DEPOIS_DO_CONTRACT (CONCLUIDAS_ANTES), aplicadas pelo Prisma a partir de uma cópia
 * temporária. Inclui as CONTRACT da D-PROD-162, da D-PROD-183 e da D-PROD-194, sem o runner: as guardas delas passam
 * com o banco vazio. Inclui também as EXPAND `20261113600000_cadcurvaganho_cadastro` (D-PROD-189) e
 * `20261113700000_apontamento_atividade` (D-PROD-190), de nome posterior a esta CONTRACT:
 * depois daqui o banco fica como produção, com uma migration de nome posterior já concluída e esta pendente (as outras
 * de NOMES_POSTERIORES_NA_PARTIDA, os itens do apontamento, D-PROD-193, e a CONTRACT da D-PROD-194, sobem logo depois
 * delas, pela ordem dos nomes).
 */
export const aplicarMigrationsDaMain = async (url) => {
  const dir = mkdtempSync(join(tmpdir(), 'maike-cadcategoria-main-'));
  try {
    mkdirSync(join(dir, 'migrations'));
    for (const d of readdirSync(MIGRATIONS)) {
      if (d !== NOME_CONTRACT && !NOMES_DEPOIS_DO_CONTRACT.includes(d)) cpSync(join(MIGRATIONS, d), join(dir, 'migrations', d), { recursive: true });
    }
    writeFileSync(join(dir, 'schema.prisma'), 'datasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}\n');
    const r = await prisma(['migrate', 'deploy', '--schema', join(dir, 'schema.prisma')], url);
    if (r.status !== 0) throw new Error(`ensaio D-PROD-187: as migrations da main não subiram (exit ${r.status})`);
    return r;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/** O runner oficial (`npm run deploy:migrate`). `runtime` é a conexão do runtime (DATABASE_URL) quando a conferência de alvo é exigida. */
export const aplicarPeloRunner = (urlMigracao, { runtime, extras = {} } = {}) =>
  rodar(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'deploy:migrate'], {
    env: { ...ambienteBase(), MIGRATION_DATABASE_URL: urlMigracao, DATABASE_URL: runtime ?? urlMigracao, ...extras },
  });

/** `prisma migrate deploy` direto, com o schema e as migrations do repositório (inclui a CONTRACT e as NOMES_DEPOIS_DO_CONTRACT). */
export const migrateDeploy = (url) => prisma(['migrate', 'deploy', '--schema', SCHEMA], url);
export const resolverRevertida = (url) => prisma(['migrate', 'resolve', '--rolled-back', NOME_CONTRACT, '--schema', SCHEMA], url);
export const migrateDiff = (url) => prisma(['migrate', 'diff', '--from-url', url, '--to-schema-datamodel', SCHEMA, '--exit-code'], url);

const um = async (db, sql) => (await db.$queryRawUnsafe(sql))[0];
export const contarTabelas = async (db) => (await um(db, SQL_TABELAS_PUBLIC)).n;
export const impressao = (db) => um(db, SQL_IMPRESSAO);
export const contagens = (db) => db.$queryRawUnsafe(SQL_CONTAGENS);
/** Nome físico atual da tabela (CategoriaManejo antes, CADCATEGORIA depois). */
export const tabelaAtual = async (db) => (await um(db, SQL_TABELA_ATUAL)).nome;
export const colunasDaTabela = async (db) => (await db.$queryRawUnsafe(sqlColunas(await tabelaAtual(db)))).map((c) => c.nome);
export const estrutura = async (db) => {
  const e = await um(db, sqlEstrutura(await tabelaAtual(db)));
  return { ...e, oid: Number(e.oid) };
};
export const intrusos = async (db) => (await db.$queryRawUnsafe(SQL_INTRUSOS)).map((x) => x.n);
export const sistema = async (db) => (await um(db, 'SELECT system_identifier::text AS sid FROM pg_control_system()')).sid;
/** Migrations concluídas na ordem REAL de aplicação (finished_at), não na ordem dos nomes. */
export const ordemDeAplicacao = async (db) =>
  (await db.$queryRawUnsafe(`SELECT migration_name AS n FROM "_prisma_migrations"
                              WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
                              ORDER BY finished_at, started_at, migration_name`)).map((x) => x.n);
export const historico = async (db) =>
  um(db, `SELECT count(*)::int AS total,
                 count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS concluidas,
                 count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS abertas,
                 count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS revertidas,
                 count(*) FILTER (WHERE migration_name = '${NOME_CONTRACT}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS contract_concluida,
                 count(*) FILTER (WHERE migration_name = '${NOME_CONTRACT}' AND finished_at IS NULL AND rolled_back_at IS NULL)::int AS contract_aberta
            FROM "_prisma_migrations"`);

/**
 * Retrato: tabelas de public, nome físico, estrutura (OID, ACL, RLS, índices, constraints, políticas), colunas,
 * contagem e md5 das linhas SÓ nas 12 colunas que ficam, md5 das 16 colunas enquanto existirem (null depois da
 * CONTRACT) e contagem/md5 de Cliente e CatalogoCategoriaVisual (linha inteira, ordenada).
 */
export const retrato = async (db) => {
  const tabela = await tabelaAtual(db);
  const colunas = await colunasDaTabela(db);
  const r = {
    tabelas: await contarTabelas(db),
    tabela,
    estrutura: await estrutura(db),
    colunas: colunas.length,
    linhas: await um(db, sqlLinhasQueFicam(tabela)),
    legado: COLUNAS.every((c) => colunas.includes(c)) ? (await um(db, SQL_LEGADO)).md5 : null,
  };
  for (const t of ['Cliente', 'CatalogoCategoriaVisual']) {
    // MAIKE-EXCLUIR-CONTA: a EXPAND posterior acrescentam Cliente.excluido_em e Cliente.dono_usuario_id (anuláveis); a coluna nova fica fora da impressão,
    // que continua provando que as linhas e as colunas que já existiam não mudaram.
    const linha = t === 'Cliente' ? `(to_jsonb(x) - 'excluido_em' - 'dono_usuario_id')::text` : 'x::text';
    r[t] = await um(db, `SELECT count(*)::int AS n, md5(coalesce(string_agg(${linha}, E'\\n' ORDER BY ${linha} COLLATE "C"), '')) AS md5 FROM public."${t}" x`);
  }
  return r;
};

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const inserir = (db, tabela, linha) => {
  const cols = Object.keys(linha);
  return db.$executeRawUnsafe(`INSERT INTO public."${tabela}" (${cols.map((c) => `"${c}"`).join(', ')}, "updatedAt") VALUES (${cols.map((c) => q(linha[c])).join(', ')}, now())`);
};

const GMDS = COLUNAS.slice(3, 15);
const zeros = Object.fromEntries(GMDS.map((c) => [c, '0.0000']));
/** Id da categoria visual GLOBAL do tipo `lote` usada no vínculo semeado. */
export const CATEGORIA_VISUAL_ID = 'cad-cv-bezerro';

/**
 * As categorias semeadas por cliente. Sufixos em maiúsculas e minúsculas de propósito: a ordem da impressão é
 * COLLATE "C" (maiúscula antes de minúscula), diferente da ordem de um collation de idioma. `legado` são os valores
 * nas 16 colunas; `apenasVazias` semeia só a que não tem nenhum.
 */
export const CATEGORIAS_SEMENTE = Object.freeze([
  // O formato das 4 de produção: raça, categoria oficial, 12 GMDs 0.0000, ganho nulo, sem vínculo.
  { sufixo: 'A', nome: 'BEZERRO MACHO', sexo: 'Macho', idade: [9, 12], legado: { raca: 'COMPOSTO', categoria_oficial: 'Bezerro(a) 9-12 meses', ...zeros } },
  { sufixo: 'b', nome: 'NOVILHA', sexo: 'Fêmea', idade: [13, 24], legado: { raca: "D'ANGUS", ganho_peso_anual_kg: '180.5000', gmd_marco: '0.6500', gmd_dezembro: '0.4125' } },
  { sufixo: 'C', nome: 'GARROTE', sexo: 'Macho', idade: [25, 36], legado: { catalogo_categoria_visual_id: CATEGORIA_VISUAL_ID } },
  { sufixo: 'd', nome: 'VACA', sexo: 'Fêmea', idade: [37, null], legado: {}, ativo: false },
]);

/** D-PROD-195: os 12 GMD mensais de CADCURVAGANHO (a curva mensal da D-PROD-194 já está na partida). */
const GMD_MENSAIS = Object.freeze(['gmd_jan', 'gmd_fev', 'gmd_mar', 'gmd_abr', 'gmd_mai', 'gmd_jun', 'gmd_jul', 'gmd_ago', 'gmd_set', 'gmd_out', 'gmd_nov', 'gmd_dez']);
/** Nome da curva a que a migration da D-PROD-195 liga as categorias que já existem. */
export const NOME_CURVA_PADRAO = 'CURVA PADRÃO';
/** Id da CURVA PADRÃO semeada na fazenda de cada cliente (a que cada categoria recebe na D-PROD-195). */
export const curvaPadraoDe = (cliente) => `${cliente}-curva-padrao`;

/**
 * Sementes no schema ANTIGO (todas as migrations menos esta CONTRACT): o tipo `lote` e uma categoria visual GLOBAL e, por cliente, o Cliente e
 * as CATEGORIAS_SEMENTE (com as 16 colunas gravadas). `apenasVazias` semeia só as categorias sem nenhum valor nelas
 * (o banco "sem nada a perder"). D-PROD-195: por cliente, também a Empresa (a fazenda das categorias), a CURVA PADRÃO
 * dela, que a guarda da D-PROD-195 exige para ligar as categorias, e uma outra curva, que a ligação não pode usar.
 * @param {import('@prisma/client').PrismaClient} db
 * @param {{clientes?: number, apenasVazias?: boolean}} [opcoes]
 */
export const semear = async (db, { clientes = 2, apenasVazias = false } = {}) => {
  const ids = [];
  const categorias = CATEGORIAS_SEMENTE.filter((c) => !apenasVazias || Object.keys(c.legado).length === 0);
  await inserir(db, 'CatalogoTipoEntidade', { id: 'cad-tipo-lote', codigo: 'lote', nome: 'Lote' });
  await inserir(db, 'CatalogoCategoriaVisual', { id: CATEGORIA_VISUAL_ID, tipo_id: 'cad-tipo-lote', codigo: 'bezerro', nome: 'Bezerro' });
  for (let k = 1; k <= clientes; k++) {
    const c = `cad-c${k}`;
    ids.push({ cliente: c, categorias: categorias.map((x) => `${c}-cat-${x.sufixo}`) });
    await inserir(db, 'Cliente', { id: c, codigo: c, nome: `Cliente de ensaio ${k}` });
    await inserir(db, 'Empresa', { id: `${c}-emp-1`, cliente_id: c, numero_empresa: 1, apelido: 'Fazenda 1', nome: `Fazenda de ensaio ${k}` });
    for (const [id, nome] of [[curvaPadraoDe(c), NOME_CURVA_PADRAO], [`${c}-curva-outra`, 'CURVA ENGORDA']]) {
      await inserir(db, 'CADCURVAGANHO', { id, cliente_id: c, empresa_id: `${c}-emp-1`, nome, ...Object.fromEntries(GMD_MENSAIS.map((g) => [g, 0.5])) });
    }
    for (const x of categorias) {
      await inserir(db, TABELA_ANTIGA, {
        id: `${c}-cat-${x.sufixo}`, cliente_id: c, empresa_id: `${c}-emp-1`, nome: x.nome, sigla: x.nome.slice(0, 3), especie: 'Bovinos', sexo: x.sexo,
        idade_minima_meses: x.idade[0], idade_maxima_meses: x.idade[1], ativo: x.ativo ?? true, ...x.legado,
      });
    }
  }
  return ids;
};

const recusaImpressao = (valor) =>
  new RegExp(`categoria_manejo_cadcategoria: os valores das colunas apagadas \\(\\d+ categorias de manejo\\) não são os aprovados no GO \\(maike\\.categoria_manejo_legado_impressao = ${valor}\\)`);
const recusaDependente = (nome) => new RegExp(`categoria_manejo_cadcategoria: objeto depende das colunas apagadas \\([^)]*${nome}`);
const recusaRotina = (assinatura) => new RegExp(`categoria_manejo_cadcategoria: função ou procedure cita a tabela pelo nome físico antigo ou as colunas apagadas \\(${assinatura}\\)`);
const recusaIndices = (nome) => new RegExp(`categoria_manejo_cadcategoria: os índices de CategoriaManejo \\([^)]*${nome}[^)]*\\) não são os 4 esperados`);
const executar = (sql) => (db) => db.$executeRawUnsafe(sql);

/**
 * Cenários RED: cada um prepara um estado, tem de ser RECUSADO com a mensagem própria e não pode mudar nada.
 * `impressao`: 'certa' (a do banco), 'ausente' ou 'errada'. `trava`: segura ROW EXCLUSIVE em CategoriaManejo numa outra
 * sessão enquanto o runner roda (a guarda espera no máximo o lock_timeout de 5 s: 55P03).
 */
export const CENARIOS_RED = Object.freeze([
  { id: 'sem_impressao', esperado: recusaImpressao('ausente'), impressao: 'ausente' },
  { id: 'impressao_errada', esperado: recusaImpressao(IMPRESSAO_ERRADA), impressao: 'errada' },
  // Índice numa coluna apagada: muda a lista de índices (e dependeria da coluna).
  {
    id: 'indice',
    esperado: recusaIndices('ix_intruso'),
    impressao: 'certa',
    preparar: executar(`CREATE INDEX ix_intruso ON "CategoriaManejo" ("cliente_id", "raca")`),
    desfazer: executar(`DROP INDEX ix_intruso`),
  },
  // Índice a mais numa coluna que FICA: o RENAME levaria um nome que o Prisma não conhece (migrate diff sujo).
  {
    id: 'indice_extra',
    esperado: recusaIndices('ix_intruso_nome'),
    impressao: 'certa',
    preparar: executar(`CREATE INDEX ix_intruso_nome ON "CategoriaManejo" ("cliente_id", "nome")`),
    desfazer: executar(`DROP INDEX ix_intruso_nome`),
  },
  {
    id: 'visao',
    esperado: recusaDependente('v_intrusa'),
    impressao: 'certa',
    preparar: executar(`CREATE VIEW v_intrusa AS SELECT id, cliente_id, gmd_maio FROM "CategoriaManejo"`),
    desfazer: executar(`DROP VIEW v_intrusa`),
  },
  // A exceção do ícone cobre só o índice e a FK dele: uma visão na coluna do vínculo é recusada.
  {
    id: 'visao_icone',
    esperado: recusaDependente('v_intrusa_icone'),
    impressao: 'certa',
    preparar: executar(`CREATE VIEW v_intrusa_icone AS SELECT id, catalogo_categoria_visual_id FROM "CategoriaManejo"`),
    desfazer: executar(`DROP VIEW v_intrusa_icone`),
  },
  {
    id: 'politica',
    esperado: recusaDependente('p_intrusa'),
    impressao: 'certa',
    preparar: executar(`CREATE POLICY p_intrusa ON "CategoriaManejo" FOR SELECT USING (categoria_oficial IS NOT NULL)`),
    desfazer: executar(`DROP POLICY p_intrusa ON "CategoriaManejo"`),
  },
  {
    id: 'funcao',
    esperado: recusaRotina('f_intrusa\\(\\)'),
    impressao: 'certa',
    preparar: executar(`CREATE FUNCTION f_intrusa() RETURNS boolean LANGUAGE plpgsql STABLE AS $f$ BEGIN RETURN EXISTS (SELECT 1 FROM public.cadastro_x t WHERE t.raca = 'X'); END $f$`),
    desfazer: executar(`DROP FUNCTION f_intrusa()`),
  },
  // Só o nome físico antigo da tabela, sem nenhuma coluna apagada: quebraria depois do RENAME.
  {
    id: 'funcao_nome_tabela',
    esperado: recusaRotina('f_intrusa_tabela\\(\\)'),
    impressao: 'certa',
    preparar: executar(`CREATE FUNCTION f_intrusa_tabela() RETURNS bigint LANGUAGE sql STABLE AS 'SELECT count(*) FROM public."CategoriaManejo"'`),
    desfazer: executar(`DROP FUNCTION f_intrusa_tabela()`),
  },
  // Gatilho em caixa mista: sem aspas, NEW.Ganho_Peso_Anual_Kg É a coluna ganho_peso_anual_kg; a busca ignora maiúsculas.
  {
    id: 'funcao_caixa_mista',
    esperado: recusaRotina('f_intrusa_caixa\\(\\)'),
    impressao: 'certa',
    preparar: executar(`CREATE FUNCTION f_intrusa_caixa() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.Ganho_Peso_Anual_Kg > 0 THEN NEW.nome := 'x'; END IF; RETURN NEW; END $f$`),
    desfazer: executar(`DROP FUNCTION f_intrusa_caixa()`),
  },
  // O nome só nos parâmetros de saída (RETURNS TABLE): o corpo não cita a coluna, proargnames cita.
  {
    id: 'funcao_retorno',
    esperado: recusaRotina('f_intrusa_retorno\\(\\)'),
    impressao: 'certa',
    preparar: executar(`CREATE FUNCTION f_intrusa_retorno() RETURNS TABLE(id text, gmd_julho numeric) LANGUAGE sql STABLE AS 'SELECT ''x''::text, 0::numeric'`),
    desfazer: executar(`DROP FUNCTION f_intrusa_retorno()`),
  },
  {
    id: 'cadcategoria_existe',
    esperado: /categoria_manejo_cadcategoria: o nome public\.CADCATEGORIA já está ocupado/,
    impressao: 'certa',
    preparar: executar(`CREATE TABLE "CADCATEGORIA" (x int)`),
    desfazer: executar(`DROP TABLE "CADCATEGORIA"`),
  },
  // Nome novo de índice ocupado por outra relação (uma sequência): o ALTER INDEX … RENAME TO falharia.
  {
    id: 'nome_novo_ocupado',
    esperado: /categoria_manejo_cadcategoria: nome novo de índice já ocupado \(CADCATEGORIA_cliente_id_empresa_id_idx\)/,
    impressao: 'certa',
    preparar: executar(`CREATE SEQUENCE "CADCATEGORIA_cliente_id_empresa_id_idx"`),
    desfazer: executar(`DROP SEQUENCE "CADCATEGORIA_cliente_id_empresa_id_idx"`),
  },
  // 55P03 no LOCK da própria guarda (não em outro ponto): a sessão concorrente segura a tabela e o runner desiste em 5 s.
  {
    id: 'trava_concorrente',
    esperado: /55P03[\s\S]*canceling statement due to lock timeout[\s\S]*LOCK TABLE public\.\\?"CategoriaManejo\\?" IN ACCESS EXCLUSIVE MODE/,
    impressao: 'certa',
    trava: true,
  },
]);

/** A sessão concorrente do cenário da trava: ROW EXCLUSIVE em CategoriaManejo até `soltar()`. */
const segurarTrava = async (db) => {
  let soltar;
  const ate = new Promise((r) => (soltar = r));
  let travou;
  const travado = new Promise((r) => (travou = r));
  const tx = db.$transaction(async (t) => {
    await t.$executeRawUnsafe(`LOCK TABLE "CategoriaManejo" IN ROW EXCLUSIVE MODE`);
    travou();
    await ate;
  }, { timeout: 180_000, maxWait: 20_000 });
  await Promise.race([travado, tx]);
  return async () => {
    soltar();
    await tx;
  };
};

/**
 * Roda UM cenário RED pelo runner oficial (alvo local: sem a barreira do CONTRACT) e devolve o que aconteceu (sem
 * asserções: quem chama decide). Depois de uma falha aberta, resolve com `migrate resolve --rolled-back` e desfaz o
 * estado preparado.
 */
export const rodarCenarioRed = async (cenario, { db, url }) => {
  if (cenario.preparar) await cenario.preparar(db);
  let soltar = null;
  try {
    const antes = await retrato(db);
    const imp = (await impressao(db)).impressao;
    // Na trava, a URL NÃO leva lock_timeout: quem tem de desistir em 5 s é o set_config da própria guarda.
    const opcoesUrl = cenario.trava ? { lockTimeout: null } : {};
    const urlRunner = cenario.impressao === 'ausente' ? url : comImpressao(url, cenario.impressao === 'errada' ? IMPRESSAO_ERRADA : imp, opcoesUrl);
    // A sessão concorrente segura a trava durante TODA a execução do runner: só é solta depois que ele sai.
    if (cenario.trava) soltar = await segurarTrava(db);
    const r = await aplicarPeloRunner(urlRunner);
    if (soltar) await soltar();
    soltar = null;
    const depois = await retrato(db);
    const hist = await historico(db);
    let resolvida = null;
    if (hist.contract_aberta) resolvida = await resolverRevertida(url);
    return { id: cenario.id, status: r.status, ms: r.ms, saida: r.saida, antes, depois, historico: hist, resolvida };
  } finally {
    if (soltar) await soltar();
    if (cenario.desfazer) await cenario.desfazer(db);
  }
};

/**
 * O que a GREEN tem de mostrar, a partir do retrato da partida e do de depois (puro; o teste e o CLI usam o mesmo).
 * @returns {string[]} divergências (vazio = ok)
 */
export const divergenciasGreen = (partida, depois) => {
  const d = [];
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (depois.tabela !== TABELA_NOVA) d.push(`tabela ${depois.tabela}`);
  if (depois.estrutura.oid !== partida.estrutura.oid) d.push('OID mudou');
  if (depois.estrutura.acl !== partida.estrutura.acl) d.push('ACL mudou');
  if (depois.estrutura.rls !== partida.estrutura.rls || depois.estrutura.force_rls !== partida.estrutura.force_rls) d.push('RLS mudou');
  if (!igual(depois.estrutura.politicas, partida.estrutura.politicas)) d.push('políticas mudaram');
  if (!igual(depois.estrutura.indices, INDICES_DEPOIS)) d.push(`índices ${depois.estrutura.indices}`);
  if (!igual(depois.estrutura.constraints, CONSTRAINTS_DEPOIS)) d.push(`constraints ${depois.estrutura.constraints}`);
  if (depois.estrutura.fks_validas !== true) d.push('FK não validada');
  if (depois.colunas !== COLUNAS_DEPOIS.length) d.push(`${depois.colunas} colunas`);
  if (depois.legado !== null) d.push('legado ainda existe');
  if (!igual(depois.linhas, partida.linhas)) d.push('linhas nas 12 colunas mudaram');
  if (depois.tabelas !== partida.tabelas + TABELAS_CRIADAS_NO_GREEN.length - TABELAS_APAGADAS_NO_GREEN.length) d.push('número de tabelas mudou (além das 3 das Formulações, D-PROD-203, e da LEITURACOCHO, D-PROD-205)');
  if (!igual(depois.Cliente, partida.Cliente) || !igual(depois.CatalogoCategoriaVisual, partida.CatalogoCategoriaVisual)) d.push('outras tabelas mudaram');
  return d;
};

/* c8 ignore start — CLI do ensaio; a prova automatizada é o teste de backend que importa as funções acima */
const ehEntradaDireta = () => process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`;

if (ehEntradaDireta()) {
  const args = process.argv.slice(2);
  const valor = (n, padrao) => {
    const i = args.indexOf(n);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : padrao;
  };
  const base = exigirUrlLocal(valor('--url', process.env.MAIKE_ENSAIO_URL));
  const banco = valor('--banco', 'maike_ensaio_cadcategoria');
  if (!/^maike_[a-z0-9_]+$/.test(banco)) throw new Error('ensaio D-PROD-187: --banco tem de ser maike_<letras/números>');
  const { PrismaClient } = await import('@prisma/client');
  const admin = new PrismaClient({ datasourceUrl: base });
  const url = comBanco(base, banco);
  const relatorio = { banco, preflight: null, red: [], runner_sem_autorizacao: null, runner_com_d195_pendente: null, green: null, ok: true };
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${banco} WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE ${banco}`);
    await aplicarMigrationsDaMain(url);
    const db = new PrismaClient({ datasourceUrl: url });
    try {
      await semear(db, { clientes: Number(valor('--clientes', 2)) });
      const partida = await retrato(db);
      const imp = await impressao(db);
      relatorio.preflight = { impressao: imp, contagens: await contagens(db), colunas: partida.colunas, tabelas: partida.tabelas, historico: await historico(db) };
      // Estado de produção: todas menos esta concluídas, a CADCURVAGANHO e o ApontamentoAtividade (nomes posteriores)
      // nesta ordem, e esta CONTRACT ausente (D-PROD-193: as de nome posterior que vieram depois delas, como os itens do
      // apontamento e a CONTRACT da D-PROD-194, também sobem antes dela aqui, pela ordem dos nomes —
      // NOMES_POSTERIORES_NA_PARTIDA).
      const ordemAntes = await ordemDeAplicacao(db);
      if (relatorio.preflight.historico.concluidas !== CONCLUIDAS_ANTES || partida.tabelas !== TABELAS_PUBLIC
        || JSON.stringify(NOMES_POSTERIORES_NA_PARTIDA.slice(0, NOMES_POSTERIORES_JA_APLICADAS.length)) !== JSON.stringify(NOMES_POSTERIORES_JA_APLICADAS)
        || !NOMES_POSTERIORES_NA_PARTIDA.includes(NOME_CURVA_MENSAL)
        || JSON.stringify(ordemAntes.slice(-NOMES_POSTERIORES_NA_PARTIDA.length)) !== JSON.stringify(NOMES_POSTERIORES_NA_PARTIDA)
        || ordemAntes.includes(NOME_CONTRACT)) relatorio.ok = false;
      if (!args.includes('--sem-red')) {
        for (const c of CENARIOS_RED) {
          const r = await rodarCenarioRed(c, { db, url });
          // Nada mudou: as 28 colunas, o nome, as mesmas linhas e valores; a linha aberta foi resolvida; nenhuma sobra.
          const ok = r.status !== 0 && c.esperado.test(r.saida) && r.antes.colunas === COLUNAS_ANTES.length && JSON.stringify(r.depois) === JSON.stringify(r.antes)
            && r.historico.contract_concluida === 0 && r.historico.contract_aberta === 1 && r.resolvida?.status === 0
            && (await intrusos(db)).length === 0 && JSON.stringify(await retrato(db)) === JSON.stringify(partida) && !r.saida.includes(url);
          relatorio.red.push({ id: c.id, ok, status: r.status, ms: r.ms });
          if (!ok) relatorio.ok = false;
        }
      }
      const sid = await sistema(db);
      const conferido = { MIGRATION_EXIGIR_CONFERENCIA: 'sim', MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: sid };
      const semAutorizacao = await aplicarPeloRunner(comImpressao(url, imp.impressao), { runtime: url, extras: conferido });
      relatorio.runner_sem_autorizacao = {
        status: semAutorizacao.status,
        recusou: /DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED/.test(semAutorizacao.saida) && semAutorizacao.saida.includes(`${NOME_CONTRACT} (${DECISAO})`)
          && !semAutorizacao.saida.includes(NOME_CURVA_MENSAL),
        nada_mudou: JSON.stringify(await retrato(db)) === JSON.stringify(partida),
      };
      // D-PROD-195: com a decisão exata desta e a D-PROD-195 também pendente, o runner conferido recusa (nunca duas CONTRACT).
      const comAs2 = await aplicarPeloRunner(comImpressao(url, imp.impressao), { runtime: url, extras: { ...conferido, MIGRATION_CONTRACT_AUTORIZADO: DECISAO } });
      relatorio.runner_com_d195_pendente = {
        status: comAs2.status,
        recusou: /DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED/.test(comAs2.saida) && comAs2.saida.includes(`${NOME_CURVA_NA_CATEGORIA} (D-PROD-195)`),
        nada_mudou: JSON.stringify(await retrato(db)) === JSON.stringify(partida),
      };
      // GREEN no alvo local (sem a conferência), com a impressão na URL: esta, depois a D-PROD-195 e a D-PROD-198 (EXPAND).
      const green = await aplicarPeloRunner(comImpressao(url, imp.impressao));
      const depois = await retrato(db);
      const curvas = await db.$queryRawUnsafe(`SELECT c.cliente_id::text AS cliente, c.curva_ganho_id AS curva FROM public."${TABELA_NOVA}" c ORDER BY c.id COLLATE "C"`);
      relatorio.green = {
        status: green.status,
        historico: await historico(db),
        // A CONTRACT foi aplicada DEPOIS da CADCURVAGANHO e do ApontamentoAtividade, de nome posterior (a ordem de
        // produção), e dos itens do apontamento (D-PROD-193) e das CONTRACT da D-PROD-194 e da D-PROD-197, que aqui sobem
        // antes dela; a D-PROD-195 e a D-PROD-198 por último.
        ultimas_aplicadas: (await ordemDeAplicacao(db)).slice(-(NOMES_POSTERIORES_NA_PARTIDA.length + 1 + NOMES_DEPOIS_DO_CONTRACT.length)),
        tabelas: depois.tabelas,
        colunas: await colunasDaTabela(db),
        estrutura: depois.estrutura,
        divergencias: divergenciasGreen(partida, depois),
        curvas_na_padrao: curvas.length === partida.linhas.n && curvas.every((x) => x.curva === curvaPadraoDe(x.cliente)),
        migrate_diff: (await migrateDiff(url)).status,
        prisma_client: (await db.categoriaManejo.findMany({ orderBy: { id: 'asc' } })).length,
        segunda: /No pending migrations/.test((await aplicarPeloRunner(url)).saida),
      };
      const g = relatorio.green;
      const c195 = relatorio.runner_com_d195_pendente;
      if (g.status !== 0 || g.historico.concluidas !== CONCLUIDAS_DEPOIS || g.historico.abertas !== 0 || JSON.stringify(g.colunas) !== JSON.stringify(COLUNAS_DEPOIS)
        || JSON.stringify(g.ultimas_aplicadas) !== JSON.stringify([...NOMES_POSTERIORES_NA_PARTIDA, NOME_CONTRACT, ...NOMES_DEPOIS_DO_CONTRACT]) || g.tabelas !== TABELAS_DEPOIS
        || g.divergencias.length || !g.curvas_na_padrao || g.migrate_diff !== 0 || g.prisma_client !== partida.linhas.n || !g.segunda
        || c195.status === 0 || !c195.recusou || !c195.nada_mudou
        || relatorio.runner_sem_autorizacao.status === 0 || !relatorio.runner_sem_autorizacao.recusou || !relatorio.runner_sem_autorizacao.nada_mudou) relatorio.ok = false;
    } finally {
      await db.$disconnect();
    }
  } finally {
    await admin.$disconnect();
  }
  console.log(JSON.stringify(relatorio, (k, v) => (typeof v === 'bigint' ? Number(v) : v), 2));
  console.log(`ensaio D-PROD-187: ${relatorio.ok ? 'OK' : 'FALHOU'} (banco local ${banco}; nada fora desta máquina foi tocado)`);
  process.exit(relatorio.ok ? 0 : 1);
}
/* c8 ignore stop */
