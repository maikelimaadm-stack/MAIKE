#!/usr/bin/env node
/**
 * D-PROD-162 (MAIKE-PATRIMONIO-SIMPLIFICA-01) — ensaio LOCAL automatizado da
 * migration CONTRACT `20261110300000_patrimonio_simplifica` (contrato §7.4).
 *
 * Só banco LOCAL e descartável: a URL tem de apontar para esta máquina
 * (localhost, 127.0.0.1, ::1 ou socket); qualquer outra é recusada antes de
 * conectar. Nunca imprime URL. Nada aqui toca produção.
 *
 * O que faz, num banco próprio (`--banco`, padrão maike_ensaio_simplifica):
 *  1. aplica todas as migrations do repositório menos esta CONTRACT e as que
 *     DEPENDEM dela (`MIGRATIONS_DEPOIS_DO_CONTRACT`), pelo Prisma,
 *     a partir de uma cópia temporária das pastas; entre elas estão as EXPAND
 *     `20261113400000_cadestacoes_cadastro` (D-PROD-188) e
 *     `20261113600000_cadcurvaganho_cadastro` (D-PROD-189) e as CONTRACT
 *     `20261113200000_tipo_tarefa_drop_colunas` (D-PROD-183),
 *     `20261113500000_categoria_manejo_cadcategoria` (D-PROD-187) e
 *     `20261114100000_cadcurvaganho_mensal` (D-PROD-194) e
 *     `20261114200000_cadcategoria_curva_ganho` (D-PROD-195), que sobem aqui pelo
 *     Prisma direto, sem o runner e portanto sem a barreira de
 *     MIGRATION_CONTRACT_AUTORIZADO; as guardas delas passam porque TipoTarefa,
 *     CategoriaManejo/CADCATEGORIA e CADCURVAGANHO estão vazias nessa hora (as
 *     sementes vêm depois e não criam nenhuma das três; a D-PROD-195 só exige a
 *     CURVA PADRÃO nas fazendas COM categoria). As CONTRACT não criam nem apagam
 *     tabela (a D-PROD-187 só renomeia; a D-PROD-194 troca a estrutura de
 *     CADCURVAGANHO; a D-PROD-195 põe a curva em CADCATEGORIA: +1 migration,
 *     0 tabela cada): as contagens de tabelas não mudam com elas.
 *     A `20261113700000_apontamento_atividade` (D-PROD-190) fica de fora da
 *     partida: a FK dela para BemPatrimonial(cliente_id, empresa_id, id) só
 *     existe no formato NOVO, criado por esta CONTRACT; ela sobe junto, pelo
 *     runner, no passo 4 (em produção a D-PROD-162 já está concluída). A
 *     `20261113800000_apontamento_atividade_item` (D-PROD-193) também fica de
 *     fora: os itens referenciam o ApontamentoAtividade por FK RESTRICT; sobe
 *     no passo 4, depois dele. A CONTRACT `20261114500000_atividade_cabecalho`
 *     (D-PROD-200) também fica de fora: a guarda dela exige as 3 tabelas do
 *     apontamento antigo, que as duas criam; sobe no passo 4, depois delas. A
 *     EXPAND `20261114600000_atividade_linhas_produto_maquina` (D-PROD-202)
 *     também fica de fora: as linhas referenciam AtividadeApontamento, que a
 *     D-PROD-200 cria; sobe no passo 4, depois dela. A EXPAND
 *     `20261114700000_cadformulacao` (D-PROD-203, Formulações) também fica de
 *     fora (não existia no dia desta CONTRACT); sobe no passo 4; a EXPAND
 *     `20261115100000_leitura_cocho` (D-PROD-205) também, e a EXPAND
 *     `20261115200000_formulacao_faixa_tolerancia` (D-PROD-206) também. A EXPAND
 *     `20261115900000_atividade_mao_obra_servico` (D-PROD-207) também fica de
 *     fora: as linhas de mão de obra e de serviço referenciam
 *     AtividadeApontamento; sobe no passo 4. A CONTRACT
 *     `20261116000000_mao_obra_parceiro` (D-PROD-208) também: exige a D-PROD-207;
 *     sobe no passo 4, por último, e tira a Funcionario (vazia);
 *  2. semeia as 13 tabelas do Patrimônio antigo por cliente (famílias, tipos,
 *     perfis, combustíveis, vínculos, fatores, bens, tanques, medições,
 *     abastecimentos CANCELADOS com saída + estorno + fatias), um lote e uma
 *     compra P3 em KG;
 *  3. roda os cenários RED (CONFIRMADO, FK e visão de fora, trava concorrente,
 *     sem impressão, impressão errada, papel que não é o dono, gatilho,
 *     política, publicação, runner sem MIGRATION_CONTRACT_AUTORIZADO no alvo
 *     "remoto" simulado): cada um tem de recusar e não mudar nada; a falha
 *     aberta é resolvida com `migrate resolve --rolled-back`;
 *  4. o runner oficial com a conferência de alvo exigida e
 *     MIGRATION_CONTRACT_AUTORIZADO=D-PROD-162 RECUSA: a D-PROD-200 pende junto
 *     (nunca duas CONTRACT de uma vez; como a D-PROD-195 na D-PROD-187); então
 *     aplica pelo runner oficial (`npm run deploy:migrate`, alvo local, com a
 *     impressão na URL) esta, a D-PROD-190, a D-PROD-193, a D-PROD-200, a
 *     D-PROD-202, a D-PROD-203, a D-PROD-205, a D-PROD-206, a D-PROD-207, a D-PROD-208 e as seguintes (a EXPAND da
 *     D-PROD-215, CADCULTURAS, a CONTRACT aditiva da D-PROD-216 e por último a CONTRACT da D-PROD-217, sem tabela nova),
 *     e confere: todas concluídas, 95 tabelas (+ a CADCULTURAS)
 *     (as 82 do formato novo + Atividade e AtividadeApontamento + as 3 das linhas de
 *     produto e de máquina + as 3 das Formulações + a LEITURACOCHO + as 3 da mão de obra e do serviço que ficam (a
 *     Funcionario nasce com a D-PROD-207 e sai com a D-PROD-208);
 *     as 3 do apontamento antigo nascem e saem com a D-PROD-200), as 7 vazias, dono e ACL, RLS, contagens de constraints,
 *     impressão digital das 75 que ficam, CHECKs alargados, estoque intacto,
 *     `migrate diff` vazio e 2ª execução.
 *
 * As funções são exportadas e reaproveitadas por
 * `backend/tests/patrimonioSimplificaMigration.test.mjs` (mesma prova no CI).
 *
 *   node scripts/dev/ensaio-patrimonio-simplifica.mjs --url postgresql://postgres@localhost:5433/postgres?host=/tmp
 *        [--banco maike_ensaio_simplifica] [--clientes 2] [--bens 1] [--cancelados 1] [--sem-red]
 *
 * As sementes imitam as contagens do preflight por cliente com `--clientes`,
 * `--bens` (bens por cliente; cada um com 1 tanque, 1 medição e 1 combustível
 * permitido) e `--cancelados` (abastecimentos CANCELADOS por cliente, no 1º).
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { motivoAlvoProtegido } from '../auth/alvoProtegido.mjs';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PRISMA_CLI = join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js');
const SCHEMA = join(RAIZ, 'backend', 'prisma', 'schema.prisma');
const MIGRATIONS = join(RAIZ, 'backend', 'prisma', 'migrations');

export const NOME_CONTRACT = '20261110300000_patrimonio_simplifica';
export const DECISAO = 'D-PROD-162';
/**
 * D-PROD-190 — migrations POSTERIORES a esta CONTRACT que dependem do formato novo (a FK composta do apontamento
 * para BemPatrimonial(cliente_id, empresa_id, id), unique que só a CONTRACT cria). Não existiam antes dela em
 * produção: ficam fora da partida e sobem pelo runner no GREEN, depois dela. As tabelas que elas criam ficam fora
 * da impressão digital das que FICAM (são novas, como as 7 do formato novo).
 * D-PROD-193 — os itens do apontamento dependem do ApontamentoAtividade (FK RESTRICT): vêm logo depois dele.
 * D-PROD-200 — a CONTRACT da Atividade cabeçalho exige as 3 tabelas do apontamento antigo (a guarda recusa sem elas),
 * converte o que houver (aqui, nada) e as apaga, criando Atividade e AtividadeApontamento: vem por último. Por ser
 * CONTRACT, com ela pendente o runner com a conferência exigida recusa a decisão desta (nunca duas de uma vez).
 * D-PROD-202 — a EXPAND das linhas de produto e de máquina referencia AtividadeApontamento (da D-PROD-200) e
 * BemPatrimonial(cliente_id, empresa_id, id) (do formato novo), e acrescenta 2 colunas anuláveis em BemPatrimonial e
 * TipoPatrimonial: vem depois da D-PROD-200 (EXPAND: o runner não a cita como CONTRACT).
 * D-PROD-207 — a EXPAND da mão de obra e do serviço cria Funcionario, Servico e as 2 linhas, que referenciam
 * AtividadeApontamento (da D-PROD-200): vem por último (EXPAND, sem coluna em tabela antiga).
 */
export const NOME_ATIVIDADE_CABECALHO = '20261114500000_atividade_cabecalho';
export const NOME_ATIVIDADE_LINHAS = '20261114600000_atividade_linhas_produto_maquina';
/**
 * D-PROD-203 — a EXPAND das Formulações (3 tabelas novas) é de uma release muito posterior a esta CONTRACT: no dia
 * dela não existia. Fica fora da partida e sobe no GREEN, pela ordem dos nomes (depois da D-PROD-202); as 3
 * tabelas ficam fora da impressão digital das que FICAM, como as da D-PROD-200 e da D-PROD-202.
 */
export const NOME_FORMULACOES = '20261114700000_cadformulacao';
/**
 * D-PROD-205 — a EXPAND da Leitura de cocho (1 tabela nova, LEITURACOCHO), também muito posterior: fora da partida,
 * sobe no GREEN depois da D-PROD-203 (a D-PROD-207 vem por último); fica fora da impressão digital das que FICAM.
 */
export const NOME_LEITURA = '20261115100000_leitura_cocho';
/** D-PROD-206 — a EXPAND da faixa de tolerância (1 coluna anulável em CADFORMULACAO): fora da partida, depois da D-PROD-205; sem tabela nova. */
export const NOME_FAIXA = '20261115200000_formulacao_faixa_tolerancia';
export const NOME_ATIVIDADE_MAO_OBRA = '20261115900000_atividade_mao_obra_servico';
/**
 * D-PROD-208 — a CONTRACT do ajuste da Fatia 4 (o funcionário vira papel do parceiro; a tabela Funcionario, VAZIA, sai)
 * exige a D-PROD-207 aplicada e as duas tabelas dela vazias: vem por último, depois dela. Fora da partida, como as
 * outras; com ela pendente, o runner com a conferência exigida também recusa a decisão desta.
 */
export const NOME_MAO_OBRA_PARCEIRO = '20261116000000_mao_obra_parceiro';
/**
 * D-PROD-209 — a CONTRACT do tipo Terceirizado (o CHECK de Fornecedor que a D-PROD-208 cria volta com TERCEIRIZADO no
 * lugar de TAREFEIRO) exige a D-PROD-208: vem por último, depois dela, fora da partida como as outras.
 */
export const NOME_FUNCIONARIO_TIPO = '20261116100000_funcionario_tipo_terceirizado';
/** D-PROD-210 — a CONTRACT da base do consumo (altera as 3 tabelas das Formulações): fora da partida; sem tabela nova. */
export const NOME_BASE = '20261116200000_formulacao_base_consumo';
/**
 * D-PROD-211 — a CONTRACT do abastecimento ligado à atividade (colunas, backfill, CHECKs e FKs em AbastecimentoBem, no
 * formato desta CONTRACT, para Atividade e AtividadeApontamento, da D-PROD-200) exige as duas: vem por último, depois da
 * D-PROD-210, fora da partida como as outras.
 */
export const NOME_ABASTECIMENTO_ATIVIDADE = '20261116300000_abastecimento_atividade';
/**
 * D-PROD-215 — a EXPAND do Cadastro de Culturas (tabela nova CADCULTURAS; referencia só Cliente e Empresa) não existia
 * no dia desta CONTRACT: fora da partida como as outras, sobe por último no GREEN. +1 tabela no fim.
 */
export const NOME_CULTURAS = '20261116500000_cadculturas';
/** D-PROD-216: a CONTRACT aditiva da Área ligada à Cultura depende da CADCULTURAS (D-PROD-215): também fica para o GREEN, por último. */
export const NOME_AREA_CULTURA = '20261117000000_area_cultura';
/**
 * D-PROD-217 — a CONTRACT do reforço (UNIQUE em AtividadeApontamento e a FK do apontamento de AbastecimentoBem com a
 * atividade) exige a D-PROD-211: vem por último, depois dela, da EXPAND da D-PROD-215 e da CONTRACT aditiva da D-PROD-216
 * (a ordem de produção), fora da partida como as outras; sem tabela nova.
 */
export const NOME_ABASTECIMENTO_FK_APONTAMENTO = '20261117100000_abastecimento_fk_apontamento_atividade';
/** D-PROD-219: a EXPAND da Medição de Forragem (tabela nova MEDICAOFORRAGEM), ainda posterior (depois da D-PROD-217); o runner do repositório a sobe sem decisão. */
export const NOME_MEDICAO_FORRAGEM = '20261117200000_medicao_forragem';
export const NOME_DIAS_DESCANSO = '20261117300000_descanso_e_alturas_por_area'; // D-PROD-223: EXPAND, coluna em CADCULTURAS, depois da D-PROD-219.
/**
 * D-PROD-249 — a CONTRACT das áreas da atividade (tabela nova AtividadeArea, a coluna e a FK do lançamento para a área e
 * o backfill) exige a Atividade e o apontamento: vem por último, depois da D-PROD-223, fora da partida como as outras.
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
/** D-PROD-283: a EXPAND do insumo por jato (1 coluna anulável na AtividadeApontamentoProduto, que nasce depois desta CONTRACT); fora da partida, sobe no GREEN. */
export const NOME_INSUMO_JATO = '20261125100000_insumo_por_jato';
/** D-PROD-288: a CONTRACT das unidades de conversão do produto, ainda posterior. */
export const NOME_UNIDADES_CONVERSAO = '20261125200000_produto_unidades_conversao';
/** D-PROD-297: a EXPAND do produto do implemento no bem (4 colunas anuláveis em BemPatrimonial), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_BEM_PRODUTO = '20261126100000_bem_implemento_produto';
/** D-PROD-310: a EXPAND da unidade convertida (6 colunas anuláveis em MovimentacaoEstoque e AtividadeApontamentoProduto), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_UNIDADE_CONVERTIDA = '20261126200000_unidade_convertida_lancamentos';
/** D-PROD-315: os índices da sincronização incremental (5 CREATE INDEX em tabelas antigas), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_SINC_INDICES = '20261126300000_sincronizacao_incremental_indices';
/** D-PROD-323: a EXPAND da mistura no implemento, também posterior (fora da partida). */
export const NOME_DM = '20261127100000_diario_maquina';
/** D-PROD-371: a CONTRACT do estoque na unidade do cadastro, também posterior (fora da partida). */
export const NOME_EUC = '20261127200000_estoque_unidade_cadastro';
/** D-PROD-383: a CONTRACT que apaga as atividades (16 tabelas e o vínculo em AbastecimentoBem), por último (fora da partida). */
export const NOME_REMOVER_ATIVIDADES = '20261128100000_remover_atividades';
/** D-PROD-392: a EXPAND das tarefas no padrão de campo, também posterior (fora da partida). */
export const NOME_TAREFAS_PADRAO_CAMPO = '20261130200000_tarefas_padrao_campo';
/** D-PROD-396: a EXPAND das linhas da entrada de animais (tabela nova CADANIMAISLINHA e 8 colunas anuláveis em Lote), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_ENTRADA_ANIMAIS_LINHAS = '20261201100000_entrada_animais_linhas';
/** D-PROD-400: a EXPAND do modelo pasto × categoria do rebanho (3 tabelas novas, 7 colunas anuláveis e 3 índices em tabelas antigas), ainda posterior; fora da partida, sobe no GREEN. */
export const NOME_REBANHO_MODELO_PASTO_CATEGORIA = '20261202100000_rebanho_modelo_pasto_categoria';
/** D-PROD-411: a CONTRACT da etapa 3B-2 do rebanho (Lote → CADANIMAIS, limpeza das posições e do rastreio), ainda posterior; fora da partida, sobe no GREEN. */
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
export const MIGRATIONS_DEPOIS_DO_CONTRACT = Object.freeze(['20261113700000_apontamento_atividade', '20261113800000_apontamento_atividade_item', NOME_ATIVIDADE_CABECALHO, NOME_ATIVIDADE_LINHAS, NOME_FORMULACOES, NOME_LEITURA, NOME_FAIXA, NOME_ATIVIDADE_MAO_OBRA, NOME_MAO_OBRA_PARCEIRO, NOME_FUNCIONARIO_TIPO, NOME_BASE, NOME_ABASTECIMENTO_ATIVIDADE, NOME_CULTURAS, NOME_AREA_CULTURA, NOME_ABASTECIMENTO_FK_APONTAMENTO, NOME_MEDICAO_FORRAGEM, NOME_DIAS_DESCANSO, NOME_ATIVIDADE_AREAS, NOME_ESTOQUE_ENTRADAS, NOME_ESTOQUE_ENTRADAS_MOTIVOS, NOME_ESTOQUE_SAIDAS, NOME_APONTAMENTO_DATA_TERMINO, NOME_ESTOQUE_AJUSTES, NOME_CAMPOS_POR_TIPO, NOME_REFORMA, NOME_PRODUTO_IMPLEMENTO, NOME_INSUMO_JATO, NOME_UNIDADES_CONVERSAO, NOME_BEM_PRODUTO, NOME_UNIDADE_CONVERTIDA, NOME_SINC_INDICES, NOME_DM, NOME_EUC, NOME_REMOVER_ATIVIDADES, NOME_TAREFAS_PADRAO_CAMPO, NOME_ENTRADA_ANIMAIS_LINHAS, NOME_REBANHO_MODELO_PASTO_CATEGORIA, NOME_REBANHO_CADANIMAIS, NOME_REBANHO_CADANIMAIS_CABECALHO, NOME_REBANHO_CADANIMAIS_RENOMES, NOME_LEITURA_COCHO_SOBRA, NOME_POSICAO_FATOR_CONSUMO, NOME_TIPO_ATIVIDADE_CADASTRO, NOME_LEITURA_COCHO_ACESSO, NOME_UA_FORRAGEM, NOME_MODELO_PROCESSO_CADASTRO, NOME_PROCESSO_AREA, NOME_APONTAMENTO_ETAPA, NOME_ATIVIDADES_PRODUTOS, NOME_ATIVIDADES_MAQUINA_MAO_DE_OBRA, NOME_CULTURA_SITUACAO, NOME_EXCLUIR_CONTA, NOME_DONO_ORGANIZACAO, NOME_REGISTRO_GLOBAL, NOME_ATIVIDADES_AVULSA, NOME_ESTOQUE_CUSTO_CASAS, NOME_ATIVIDADES_SEM_AREAS, NOME_ESTOQUE_LINHAS_REPETIDAS, NOME_ESTOQUE_ENTRADA_DESPESAS, NOME_LOTE_OPERACIONAL, NOME_ESTOQUE_REPOSICAO, NOME_MAK_AUTOMACOES, NOME_MAK_CONHECIMENTO, NOME_MAQUINAS_SERVICO, NOME_MAK_CONVERSA, NOME_MAK_POPS, NOME_MAK_TAREFAS, NOME_MANUTENCAO_BEM, NOME_FINANCEIRO_VALORES, NOME_ESTOQUE_ENTRADA_AJUSTES, NOME_ESTOQUE_FINANCEIRO_VINCULOS, NOME_FINANCEIRO_ITEM_LOTE, NOME_CUSTOS_MAQUINA_CASAS, NOME_INDICES_VOLUME, NOME_LIXEIRA, NOME_ABASTECIMENTO_UNICO, NOME_AUTOMACOES_CONDICAO, NOME_RELATORIOS_IMPORTADOR, NOME_STUDIO_REGISTROS, NOME_MAK_DOCUMENTOS_CANAIS, NOME_CAMPOS_EXTRAS, NOME_STUDIO_COMENTARIOS, NOME_STUDIO_VISOES, NOME_STUDIO_DOCUMENTOS, NOME_STUDIO_EFEITO_REAL, NOME_MANUTENCAO_RESPONSAVEL, ...NOMES_CAMPOS_EXTRAS_LANCAMENTOS]);
/** As 3 tabelas das linhas de produto e de máquina (D-PROD-202) e as 4 da mão de obra e do serviço (D-PROD-207). */
const TABELAS_LINHAS = ['AtividadeApontamentoMaquina', 'AtividadeApontamentoProduto', 'AtividadeApontamentoProdutoConsumoLote',
  'AtividadeApontamentoMaoObra', 'AtividadeApontamentoServico', 'Funcionario', 'Servico'];
/** As 3 tabelas das Formulações (D-PROD-203). */
const TABELAS_FORMULACOES = ['CADFORMULACAO', 'CADFORMULACAOINGREDIENTE', 'CADFORMULACAOREGRA'];
/** A tabela da Leitura de cocho (D-PROD-205) e a do Cadastro de Culturas (D-PROD-215). */
const TABELAS_LEITURA = ['LEITURACOCHO', 'CADCULTURAS', 'MEDICAOFORRAGEM'];
/** As tabelas que as MIGRATIONS_DEPOIS_DO_CONTRACT criam (fora da impressão digital das que FICAM) e as que sobram no fim. */
// D-PROD-249: AtividadeArea (as áreas da atividade) nasce com a última delas e fica no fim.
/** D-PROD-400: as 3 tabelas da migração do modelo do rebanho (nascem no GREEN, vazias). */
const TABELAS_DA_MIGRACAO_DO_REBANHO = ['RebanhoMigracaoModelo', 'RebanhoPosicaoMigrada', 'RebanhoMigracaoItem'];
export const TABELAS_DEPOIS_DO_CONTRACT = Object.freeze(['ApontamentoAtividade', 'ApontamentoAtividadeItem', 'ApontamentoAtividadeItemConsumoLote', 'Atividade', 'AtividadeApontamento', 'AtividadeArea', ...TABELAS_LINHAS, ...TABELAS_FORMULACOES, ...TABELAS_LEITURA, 'EntradaEstoque', 'EntradaEstoqueEvento', 'EntradaEstoqueItem', 'MotivoEntradaEstoque', 'MotivoSaidaEstoque', 'SaidaEstoque', 'SaidaEstoqueEvento', 'SaidaEstoqueItem', 'AjusteEstoque', 'AjusteEstoqueEvento', 'AjusteEstoqueItem', 'AtividadePlantio', 'Planejamento', 'PlanejamentoArea', 'ProdutoUnidadeConversao', 'AtividadeMistura', 'AtividadeMisturaItem', 'AtividadeMisturaMovimento', 'TarefaResponsavel', 'ComentarioTarefa', 'AnexoTarefa', 'CADANIMAISLINHA', ...TABELAS_DA_MIGRACAO_DO_REBANHO, 'ModeloProcesso', 'ModeloProcessoEtapa', 'ProcessoArea', 'ProcessoAreaEtapa', 'ModeloProcessoEtapaProduto', 'ProcessoAreaEtapaProduto', 'ApontamentoAtividadeProduto', 'ApontamentoAtividadeMaquina', 'ApontamentoAtividadeMaoObra', 'registro_global', 'EntradaEstoqueDespesa', 'LoteOperacional', 'ProdutoReposicaoLocal', 'Automacao', 'AvisoInterno', 'DocumentoConhecimento', 'MemoriaAssistente', 'MaquinaServico', 'DiarioMaquina', 'DiarioMaquinaProduto', 'ServicoConcluido', 'ConversaAssistente', 'TarefaAssistente', 'PlanoManutencaoBem', 'ManutencaoBem', 'ManutencaoBemItem', 'OperacaoFinanceiraDespesa', 'ItemLixeira', 'Definicao', 'DefinicaoVersao', 'AutomacaoExecucao', 'PropostaAutomacao', 'AvisoDaPessoa', 'PreferenciaDeAviso', 'Importacao', 'ImportacaoLinha', 'ModeloDeImportacao', 'RelatorioSalvo', 'RegistroStudio', 'RegistroStudioArquivo', 'RegistroStudioEfeito', 'RegistroStudioIndice', 'CodigoCanal', 'DocumentoAssistente', 'EnvioCanal', 'MensagemCanal', 'PropostaCanal', 'VinculoCanal', 'RegistroStudioComentario', 'VisaoStudio']);
// D-PROD-208: Funcionario nasce com a D-PROD-207 e sai com a D-PROD-208; não fica no fim.
// D-PROD-383: as tabelas das atividades (Atividade*, Servico, Planejamento*) nascem no GREEN e saem com a última delas.
// D-PROD-392: as 3 das tarefas no padrão de campo (EXPAND) nascem no GREEN e ficam no fim.
// D-PROD-396: a CADANIMAISLINHA (as linhas da entrada de animais) nasce no GREEN e fica no fim.
// ATIVIDADES-B: as 2 do modelo de processo (EXPAND) nascem no GREEN e ficam no fim.
// ATIVIDADES-C: as 2 do processo na área (EXPAND) também.
// ATIVIDADES-D: a ApontamentoAtividade nova (EXPAND; o mesmo nome da D-PROD-190, que já está no começo da lista) também.
// ATIVIDADES-E1: as 3 dos produtos na atividade (EXPAND) também.
// ATIVIDADES-E2: as 2 da máquina e da mão de obra no lançamento (EXPAND) também.
// ID Global: a registro_global (EXPAND) também.
// D-PROD-576: a EntradaEstoqueDespesa (rateio de despesas na entrada, EXPAND) também.
// D-PROD-575: a LoteOperacional (o lote operacional independente; EXPAND) também.
// D-PROD-578: a ProdutoReposicaoLocal (ponto de reposição por depósito; EXPAND) também.
// D-PROD-591: a Automacao e a AvisoInterno (automações do MAK IA; EXPAND) também.
// D-PROD-592: a DocumentoConhecimento e a MemoriaAssistente (base de conhecimento do MAK IA; EXPAND) também.
// D-PROD-608: a MaquinaServico, a DiarioMaquina, a DiarioMaquinaProduto e a ServicoConcluido (máquinas do serviço; CONTRACT aditiva, as tabelas novas no resto) também.
// D-PROD-623: a ConversaAssistente (a conversa do MAK IA no servidor; EXPAND) também.
// D-PROD-400: as 3 da migração do modelo do rebanho nascem no GREEN; D-PROD-411: e saem com a CONTRACT da etapa 3B-2.
export const TABELAS_FINAIS_DEPOIS_DO_CONTRACT = Object.freeze([...TABELAS_FORMULACOES, ...TABELAS_LEITURA, 'EntradaEstoque', 'EntradaEstoqueEvento', 'EntradaEstoqueItem', 'MotivoEntradaEstoque', 'MotivoSaidaEstoque', 'SaidaEstoque', 'SaidaEstoqueEvento', 'SaidaEstoqueItem', 'AjusteEstoque', 'AjusteEstoqueEvento', 'AjusteEstoqueItem', 'ProdutoUnidadeConversao', 'TarefaResponsavel', 'ComentarioTarefa', 'AnexoTarefa', 'CADANIMAISLINHA', 'ModeloProcessoEtapaProduto', 'ProcessoAreaEtapaProduto', 'ApontamentoAtividadeProduto', 'ApontamentoAtividadeMaquina', 'ApontamentoAtividadeMaoObra', 'registro_global', 'EntradaEstoqueDespesa', 'LoteOperacional', 'ProdutoReposicaoLocal', 'Automacao', 'AvisoInterno', 'DocumentoConhecimento', 'MemoriaAssistente', 'MaquinaServico', 'DiarioMaquina', 'DiarioMaquinaProduto', 'ServicoConcluido', 'ConversaAssistente', 'TarefaAssistente', 'PlanoManutencaoBem', 'ManutencaoBem', 'ManutencaoBemItem', 'OperacaoFinanceiraDespesa', 'ItemLixeira', 'Definicao', 'DefinicaoVersao', 'AutomacaoExecucao', 'PropostaAutomacao', 'AvisoDaPessoa', 'PreferenciaDeAviso', 'Importacao', 'ImportacaoLinha', 'ModeloDeImportacao', 'RelatorioSalvo', 'RegistroStudio', 'RegistroStudioArquivo', 'RegistroStudioEfeito', 'RegistroStudioIndice', 'CodigoCanal', 'DocumentoAssistente', 'EnvioCanal', 'MensagemCanal', 'PropostaCanal', 'VinculoCanal', 'RegistroStudioComentario', 'VisaoStudio']);
/**
 * Migrations do repositório (pastas com `migration.sql`). A partida é TODAS menos a CONTRACT e as
 * `MIGRATIONS_DEPOIS_DO_CONTRACT`, e o GREEN é TODAS: as contagens saem da pasta, não de número fixo —
 * uma migration posterior (ex.: a EXPAND de índices da P1-03, D-PROD-185) não muda o que este ensaio prova.
 */
export const TOTAL_MIGRATIONS = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).length;
export const MIGRATIONS_PARTIDA = TOTAL_MIGRATIONS - 1 - MIGRATIONS_DEPOIS_DO_CONTRACT.length;
/** As 13 tabelas apagadas, na ordem da guarda e dos DROP. */
export const TABELAS_APAGADAS = Object.freeze(['AbastecimentoBemConsumoLote', 'AbastecimentoBem', 'ConversaoCombustivelProduto', 'TipoCombustivelProduto', 'TanqueBemCombustivel', 'TanqueBem', 'MedicaoBem', 'BemPatrimonial', 'TipoPatrimonialPerfil', 'TipoPatrimonial', 'FamiliaPatrimonial', 'PerfilMedicao', 'TipoCombustivel']);
/** As 7 tabelas do formato novo (ordem alfabética, como no DO de RLS). */
export const TABELAS_NOVAS = Object.freeze(['AbastecimentoBem', 'AbastecimentoBemConsumoLote', 'BemPatrimonial', 'FamiliaPatrimonial', 'TanqueBem', 'TanqueBemProduto', 'TipoPatrimonial']);
/** Tabelas antigas cujas LINHAS a migration não pode mudar. */
export const TABELAS_ESTOQUE = Object.freeze(['MovimentacaoEstoque', 'EstoqueLoteNota', 'Produto', 'OperacaoFinanceira', 'OperacaoFinanceiraItem']);

/** Impressão das contagens das 13 (a mesma conta da guarda; rascunho ensaio/impressao.sql do contrato). */
export const SQL_IMPRESSAO = `WITH c(ord, tabela, cliente_id, n) AS (
${TABELAS_APAGADAS.map((t, i) => `  ${i ? 'UNION ALL ' : ''}SELECT ${i + 1}, '${t}', cliente_id, count(*) FROM "${t}" GROUP BY cliente_id`).join('\n')}
)
SELECT coalesce(sum(n), 0)::int AS linhas,
       left(md5(coalesce(string_agg(tabela || '|' || cliente_id || '|' || n, E'\\n' ORDER BY ord, cliente_id COLLATE "C"), '')), 12) AS impressao
  FROM c`;

/**
 * D-PROD-411 (posterior, sobe no GREEN): as tabelas do rebanho que a CONTRACT da etapa 3B-2 muda (Lote renomeada para
 * CADANIMAIS, colunas que saem, NOT NULL, FK, CHECK) ficam fora da impressão, como o TipoAtividade da D-PROD-383.
 */
const TABELAS_DO_REBANHO_3B2 = ['Lote', 'CADANIMAIS', 'PosicaoRebanho', 'PartidaRebanho', 'RebanhoLedgerAtivacao'];

/**
 * Impressão digital das tabelas que FICAM, sem os 2 CHECKs alargados de OperacaoFinanceiraItem (rascunho
 * ensaio/fingerprint_v2.sql) e sem o que a D-PROD-208, posterior, acrescenta a Fornecedor (4 colunas e 1 CHECK). D-PROD-216
 * (posterior, sobe no GREEN): sem a coluna, a FK e o índice da Área ligada à Cultura em AreaPastagem. D-PROD-223
 * (posterior): sem as 3 colunas dos parâmetros próprios do pasto em AreaPastagem. D-PROD-274 (posterior): sem
 * `Produto.carencia_dias` e `TipoAtividade.alvo` (as outras 3 colunas dela são de tabelas posteriores). D-PROD-383
 * (posterior, sobe no GREEN): o TipoAtividade, que existe na partida e sai no GREEN, fica fora da impressão. D-PROD-396
 * (posterior, sobe no GREEN): sem as 8 colunas da compra da entrada de animais em Lote. D-PROD-400 (posterior, sobe no
 * GREEN): sem as 7 colunas e os 3 índices do modelo pasto × categoria em PartidaRebanho, RebanhoLedgerAtivacao,
 * PosicaoRebanho e Lote. D-PROD-413 (posterior, sobe no GREEN): sem `LancamentoTarefa.lote_id`/`lote_nome` e o índice
 * delas (a FK já estava fora, D-PROD-411). ATIVIDADES-A (posterior, sobe no GREEN): sem as 2 colunas, a FK e o índice
 * do "Gera atividade" em TipoTarefa; o TipoAtividade novo já fica fora (o nome é o da partida). MAIKE-UA-FORRAGEM
 * (posterior, sobe no GREEN): sem as 2 colunas da UA em Empresa e a `ua_cabeca` da CADCATEGORIA (as 13 da CADCULTURAS
 * já ficam fora com a tabela).
 */
export const SQL_FINGERPRINT_V2 = `WITH patr(t) AS (VALUES ${[...TABELAS_APAGADAS, 'TanqueBemProduto', 'TipoAtividade', ...TABELAS_DEPOIS_DO_CONTRACT, ...TABELAS_DO_REBANHO_3B2].map((t) => `('${t}')`).join(',')}),
tab AS (
  SELECT c.oid, c.relname::text AS t, c.relrowsecurity AS rls, c.relforcerowsecurity AS force, coalesce(c.relacl::text, '') AS acl
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND c.relname NOT IN (SELECT t FROM patr)
),
linhas AS (
  SELECT 'tabela' AS cat, t || '|rls=' || rls || '|force=' || force || '|acl=' || acl AS l FROM tab
  UNION ALL
  SELECT 'coluna', t.t || '.' || a.attname::text || '|' || a.attnum || '|' || format_type(a.atttypid, a.atttypmod) || '|nn=' || a.attnotnull
         || '|def=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || '|coll=' || coalesce(co.collname::text, '')
    FROM tab t JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    LEFT JOIN pg_collation co ON co.oid = a.attcollation AND a.attcollation <> 0
   -- D-PROD-208 (posterior, sobe no GREEN): as 4 colunas do papel funcionário em Fornecedor não são desta CONTRACT.
   WHERE NOT (t.t = 'Fornecedor' AND a.attname::text IN ('funcionario_tipo', 'funcionario_cargo', 'funcionario_custo_hora', 'funcionario_custo_diaria'))
     -- D-PROD-216 (posterior, sobe no GREEN): a coluna da Área ligada à Cultura.
     AND NOT (t.t = 'AreaPastagem' AND a.attname::text = 'cultura_id')
     -- D-PROD-223 (posterior, sobe no GREEN): os parâmetros próprios do pasto.
     AND NOT (t.t = 'AreaPastagem' AND a.attname::text IN ('altura_entrada_cm', 'altura_saida_cm', 'dias_descanso'))
     -- D-PROD-274 (posterior, sobe no GREEN): a carência do produto e o alvo da operação.
     AND NOT (t.t = 'Produto' AND a.attname::text = 'carencia_dias')
     AND NOT (t.t = 'TipoAtividade' AND a.attname::text = 'alvo')
     -- D-PROD-310 (posterior, sobe no GREEN): a unidade de conversão digitada no movimento de estoque.
     AND NOT (t.t = 'MovimentacaoEstoque' AND a.attname::text IN ('unidade_lancamento', 'quantidade_lancamento', 'fator_lancamento'))
     -- D-PROD-323 (posterior, sobe no GREEN): a quantidade padrão por implemento cheio do produto.
     AND NOT (t.t = 'Produto' AND a.attname::text IN ('quantidade_padrao', 'quantidade_padrao_unidade'))
     -- D-PROD-748 (posterior, sobe no GREEN): os campos a mais nos cadastros.
     AND NOT (t.t IN ('Produto', 'Fornecedor', 'Setor', 'LocalEstoque') AND a.attname::text = 'extras')
     -- D-PROD-392 (posterior, sobe no GREEN): o prazo com hora, o tempo trabalhado e o autor do histórico das tarefas.
     AND NOT (t.t = 'LancamentoTarefa' AND a.attname::text IN ('hora_prevista', 'trabalhado_segundos', 'em_andamento_desde'))
     AND NOT (t.t = 'HistoricoLancamentoTarefa' AND a.attname::text IN ('autor_id', 'autor_nome'))
     -- D-PROD-396 (posterior, sobe no GREEN): as 8 colunas da compra da entrada de animais.
     AND NOT (t.t = 'Lote' AND a.attname::text IN ('peso_origem_total_kg', 'peso_chegada_total_kg', 'preco_forma', 'preco_valor',
       'valor_comissao', 'valor_outras_despesas', 'divisor_arroba', 'operacao_financeira_id'))
     -- D-PROD-400 (posterior, sobe no GREEN): a origem da partida, o modelo da fazenda, a data do identificador e o
     -- evento do nascimento.
     AND NOT (t.t = 'PartidaRebanho' AND a.attname::text = 'origem_id')
     AND NOT (t.t = 'RebanhoLedgerAtivacao' AND a.attname::text IN ('modelo', 'modelo_ativado_em', 'modelo_ativado_por_usuario_id'))
     AND NOT (t.t = 'PosicaoRebanho' AND a.attname::text = 'identificador_desde')
     AND NOT (t.t = 'Lote' AND a.attname::text = 'nascimento_evento_id')
     -- D-PROD-413 (posterior, sobe no GREEN): a entrada citada pela tarefa sai.
     AND NOT (t.t = 'LancamentoTarefa' AND a.attname::text IN ('lote_id', 'lote_nome'))
     -- ATIVIDADES-A (posterior, sobe no GREEN): o "Gera atividade" do tipo de tarefa.
     AND NOT (t.t = 'TipoTarefa' AND a.attname::text IN ('tipo_atividade_id', 'tipo_atividade_nome'))
     -- MAIKE-UA-FORRAGEM (posterior, sobe no GREEN): a regra da UA da fazenda e a UA por cabeça da categoria.
     AND NOT (t.t = 'Empresa' AND a.attname::text IN ('ua_modelo', 'ua_percentual_pv'))
     AND NOT (t.t = 'CADCATEGORIA' AND a.attname::text = 'ua_cabeca')
     -- MAIKE-EXCLUIR-CONTA (posterior, sobe no GREEN): o excluido_em de Usuario e de Cliente (anuláveis, sem FK nem índice).
     AND NOT (t.t IN ('Usuario', 'Cliente') AND a.attname::text = 'excluido_em')
     -- MAIKE-DONO-ORGANIZACAO (posterior, sobe no GREEN): o dono_usuario_id de Cliente (anulável, sem FK nem índice).
     AND NOT (t.t = 'Cliente' AND a.attname::text = 'dono_usuario_id')
     -- D-PROD-552 (posterior, sobe no GREEN): o custo unitário do estoque alargado de DECIMAL(14,4) para DECIMAL(18,8).
     AND NOT (t.t IN ('EntradaEstoqueItem', 'EstoqueLoteNota', 'SaidaEstoqueItem', 'AjusteEstoqueItem', 'OperacaoFinanceiraConsumoLote',
       'AbastecimentoBemConsumoLote') AND a.attname::text IN ('custo_unitario', 'custo_kg'))
     AND NOT (t.t = 'MovimentacaoEstoque' AND a.attname::text IN ('valor_unitario', 'custo_medio_antes', 'custo_medio_depois'))
     -- D-PROD-575 (posterior, sobe no GREEN): a preferência visual do rebanho da fazenda (anulável, sem DEFAULT, sem FK nem índice).
     AND NOT (t.t = 'Empresa' AND a.attname::text = 'visualizacao_rebanho')
     -- D-PROD-672 (posterior, sobe no GREEN): os valores da aquisição no documento financeiro e na linha (anuláveis, sem
     -- DEFAULT, sem FK, índice nem CHECK).
     AND NOT (t.t = 'OperacaoFinanceira' AND a.attname::text IN ('desconto_tipo', 'desconto_percentual', 'acrescimo_tipo',
       'acrescimo_percentual', 'valor_desconto_geral', 'valor_acrescimo_geral', 'valor_despesas_documento', 'valor_despesas_externas'))
     -- D-PROD-671 (posterior, sobe no GREEN): o efeito no estoque do lançamento (anulável, sem DEFAULT, FK, índice nem CHECK).
     AND NOT (t.t = 'OperacaoFinanceira' AND a.attname::text = 'efeito_estoque')
     AND NOT (t.t = 'OperacaoFinanceiraItem' AND a.attname::text IN ('desconto_tipo', 'desconto_informado', 'valor_desconto_item',
       'acrescimo_tipo', 'acrescimo_informado', 'valor_acrescimo_item', 'valor_despesas_documento', 'valor_despesas_externas'))
     -- D-PROD-673 (posterior, sobe no GREEN): o lote do fabricante e a validade na linha do lançamento (anuláveis, sem DEFAULT).
     AND NOT (t.t = 'OperacaoFinanceiraItem' AND a.attname::text IN ('lote_fabricante', 'data_validade'))
     -- D-PROD-703 (posterior, sobe no GREEN): de onde veio cada ação, na trilha (anuláveis, sem DEFAULT, FK, índice nem CHECK).
     AND NOT (t.t = 'AuditLog' AND a.attname::text IN ('empresa_id', 'origem', 'operacao_id', 'aparelho_id'))
  UNION ALL
  SELECT 'constraint', t.t || '|' || k.conname::text || '|' || k.contype::text || '|' || pg_get_constraintdef(k.oid, true)
    FROM tab t JOIN pg_constraint k ON k.conrelid = t.oid
   WHERE NOT (t.t = 'OperacaoFinanceiraItem' AND k.conname IN ('OperacaoFinanceiraItem_unidade_check', 'OperacaoFinanceiraItem_forma_check'))
     AND NOT (t.t = 'Fornecedor' AND k.conname = 'Fornecedor_funcionario_check')
     AND NOT (t.t = 'AreaPastagem' AND k.conname = 'AreaPastagem_cliente_id_empresa_id_cultura_id_fkey')
     -- D-PROD-411 (posterior, sobe no GREEN): a FK da tarefa para a entrada passa a citar "CADANIMAIS" (o mesmo OID).
     AND NOT (t.t = 'LancamentoTarefa' AND k.conname = 'LancamentoTarefa_cliente_id_lote_id_fkey')
     -- ATIVIDADES-A (posterior, sobe no GREEN): a FK do "Gera atividade" para o tipo de atividade novo.
     AND NOT (t.t = 'TipoTarefa' AND k.conname = 'TipoTarefa_cliente_id_tipo_atividade_id_fkey')
  UNION ALL
  SELECT 'indice', t.t || '|' || i.relname::text || '|' || pg_get_indexdef(i.oid)
    FROM tab t JOIN pg_index x ON x.indrelid = t.oid JOIN pg_class i ON i.oid = x.indexrelid
   WHERE NOT (t.t = 'AreaPastagem' AND i.relname::text = 'AreaPastagem_cliente_id_empresa_id_cultura_id_idx')
     -- D-PROD-315 (posterior, sobe no GREEN): os índices da sincronização incremental.
     AND i.relname::text NOT IN ('Lote_cliente_id_updatedAt_id_idx', 'PontoSuplementacao_cliente_id_updatedAt_id_idx',
       'LEITURACOCHO_cliente_id_updatedAt_id_idx', 'SuplementacaoEvento_cliente_id_updatedAt_id_idx',
       'AuditLog_cliente_id_entidade_acao_createdAt_id_idx')
     -- D-PROD-400 (posterior, sobe no GREEN): os índices da origem da partida e do evento do nascimento.
     AND i.relname::text NOT IN ('PartidaRebanho_posicao_origem_dia_idx', 'PartidaRebanho_cliente_origem_idx', 'Lote_cliente_nascimento_evento_idx')
     -- D-PROD-413 (posterior, sobe no GREEN): o índice da entrada citada pela tarefa sai.
     AND i.relname::text <> 'LancamentoTarefa_cliente_id_lote_id_idx'
     -- ATIVIDADES-A (posterior, sobe no GREEN): o índice do "Gera atividade".
     AND i.relname::text <> 'TipoTarefa_cliente_id_tipo_atividade_id_idx'
     -- D-PROD-703 (posteriores, sobem no GREEN): os 5 índices das leituras que varriam a tabela.
     AND i.relname::text NOT IN ('MovimentacaoEstoque_estornos_idx', 'SuplementacaoEvento_ponto_idx', 'SuplementacaoLote_evento_idx',
       'MovimentacaoMapa_cliente_id_createdAt_id_idx', 'OperacaoFinanceira_operacionais_idx')
  UNION ALL
  SELECT 'politica', p.tablename::text || '|' || p.policyname::text || '|' || p.cmd || '|' || array_to_string(p.roles, ',') || '|' || coalesce(p.qual, '') || '|' || coalesce(p.with_check, '')
    FROM pg_policies p JOIN tab t ON t.t = p.tablename::text WHERE p.schemaname = 'public'
  UNION ALL
  SELECT 'gatilho', t.t || '|' || g.tgname::text || '|' || pg_get_triggerdef(g.oid)
    FROM tab t JOIN pg_trigger g ON g.tgrelid = t.oid AND NOT g.tgisinternal
  UNION ALL
  SELECT 'fk_entrando', t.t || '<-' || k.conrelid::regclass::text || '|' || k.conname::text
    FROM tab t JOIN pg_constraint k ON k.confrelid = t.oid AND k.contype = 'f'
    JOIN pg_class o ON o.oid = k.conrelid
   WHERE o.relname NOT IN (SELECT t FROM patr)
)
SELECT categoria, n::int AS n, md5 FROM (
  SELECT cat AS categoria, count(*) AS n, md5(string_agg(l, E'\\n' ORDER BY l COLLATE "C")) AS md5 FROM linhas GROUP BY cat
  UNION ALL
  SELECT 'TOTAL', count(*), md5(string_agg(cat || ':' || l, E'\\n' ORDER BY cat COLLATE "C", l COLLATE "C")) FROM linhas
) r
ORDER BY categoria COLLATE "C"`;

const SQL_TABELAS_PUBLIC = `SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = 'public' AND c.relkind IN ('r', 'p')`;

/** Recusa (lança) qualquer URL que não seja desta máquina. Nunca devolve nem imprime a URL. */
export const exigirUrlLocal = (url) => {
  const motivo = motivoAlvoProtegido({}, url);
  if (!url || motivo) throw new Error(`ensaio D-PROD-162: só banco LOCAL e descartável (${motivo ?? 'URL ausente'}); nada foi feito`);
  return url;
};

/** Mesma URL, outro banco lógico. */
export const comBanco = (url, banco) => Object.assign(new URL(url), { pathname: `/${banco}` }).toString();
/** Mesma URL, outro usuário (para o cenário do papel que não é o dono). */
export const comUsuario = (url, usuario, senha) => Object.assign(new URL(url), { username: usuario, password: senha }).toString();
/** A impressão do GO (e o lock_timeout) pelas `options` da URL, como no caminho A do runbook. */
export const comImpressao = (url, impressao, { lockTimeout = '5s' } = {}) => {
  const opcoes = `${lockTimeout ? `-c lock_timeout=${lockTimeout} ` : ''}-c maike.simplifica_impressao=${impressao}`;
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
 * Todas as migrations do repositório menos esta CONTRACT e as `MIGRATIONS_DEPOIS_DO_CONTRACT` (MIGRATIONS_PARTIDA),
 * aplicadas pelo Prisma a partir de uma cópia temporária. Inclui as CONTRACT da D-PROD-183, da D-PROD-187, da
 * D-PROD-194 e da D-PROD-195, sem o runner: as guardas delas passam com TipoTarefa, CategoriaManejo/CADCATEGORIA e
 * CADCURVAGANHO vazias.
 */
export const aplicarMigrationsDaMain = async (url) => {
  const dir = mkdtempSync(join(tmpdir(), 'maike-simplifica-main-'));
  try {
    mkdirSync(join(dir, 'migrations'));
    for (const d of readdirSync(MIGRATIONS)) {
      if (d !== NOME_CONTRACT && !MIGRATIONS_DEPOIS_DO_CONTRACT.includes(d)) cpSync(join(MIGRATIONS, d), join(dir, 'migrations', d), { recursive: true });
    }
    writeFileSync(join(dir, 'schema.prisma'), 'datasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}\n');
    const r = await prisma(['migrate', 'deploy', '--schema', join(dir, 'schema.prisma')], url);
    if (r.status !== 0) throw new Error(`ensaio D-PROD-162: as migrations da main não subiram (exit ${r.status})`);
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

export const resolverRevertida = (url) => prisma(['migrate', 'resolve', '--rolled-back', NOME_CONTRACT, '--schema', SCHEMA], url);
export const migrateDiff = (url) => prisma(['migrate', 'diff', '--from-url', url, '--to-schema-datamodel', SCHEMA, '--exit-code'], url);

const um = async (db, sql) => (await db.$queryRawUnsafe(sql))[0];
export const contarTabelas = async (db) => (await um(db, SQL_TABELAS_PUBLIC)).n;
export const impressao = (db) => um(db, SQL_IMPRESSAO);
export const fingerprintV2 = (db) => db.$queryRawUnsafe(SQL_FINGERPRINT_V2);
export const sistema = async (db) => (await um(db, 'SELECT system_identifier::text AS sid FROM pg_control_system()')).sid;
export const historico = async (db) =>
  um(db, `SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS concluidas,
                 count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS abertas,
                 count(*) FILTER (WHERE rolled_back_at IS NOT NULL)::int AS revertidas,
                 count(*) FILTER (WHERE migration_name = '${NOME_CONTRACT}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS contract_concluida,
                 count(*) FILTER (WHERE migration_name = '${NOME_CONTRACT}' AND finished_at IS NULL AND rolled_back_at IS NULL)::int AS contract_aberta
            FROM "_prisma_migrations"`);

/**
 * D-PROD-274: colunas ANULÁVEIS que migrations POSTERIORES à CONTRACT acrescentam a tabelas do retrato. Ficam fora do
 * texto da linha (senão o texto mudaria sem nenhuma linha mudar), e o retrato conta as linhas em que alguma delas veio
 * preenchida (tem de ser 0: elas nascem nulas).
 */
// D-PROD-310: as 3 colunas da unidade de conversão no movimento de estoque (EXPAND posterior), também.
// D-PROD-323: a quantidade padrão por implemento cheio e a sua unidade no Produto (EXPAND posterior), também.
export const COLUNAS_POSTERIORES_NO_RETRATO = Object.freeze({
  // D-PROD-748: os campos a mais do produto (EXPAND posterior), também.
  Produto: Object.freeze(['carencia_dias', 'quantidade_padrao', 'quantidade_padrao_unidade', 'extras']),
  MovimentacaoEstoque: Object.freeze(['unidade_lancamento', 'quantidade_lancamento', 'fator_lancamento']),
  // D-PROD-672: os valores da aquisição no documento financeiro e na linha (EXPAND posterior), também.
  // D-PROD-671: o efeito no estoque do lançamento (EXPAND posterior; nulo nos documentos anteriores), também.
  OperacaoFinanceira: Object.freeze(['desconto_tipo', 'desconto_percentual', 'acrescimo_tipo', 'acrescimo_percentual', 'valor_desconto_geral', 'valor_acrescimo_geral', 'valor_despesas_documento', 'valor_despesas_externas', 'efeito_estoque']),
  OperacaoFinanceiraItem: Object.freeze(['desconto_tipo', 'desconto_informado', 'valor_desconto_item', 'acrescimo_tipo', 'acrescimo_informado', 'valor_acrescimo_item', 'valor_despesas_documento', 'valor_despesas_externas', 'lote_fabricante', 'data_validade']),
});

/**
 * D-PROD-552: colunas de custo que uma CONTRACT POSTERIOR alarga de DECIMAL(14,4) para DECIMAL(18,8). O valor não muda,
 * mas o texto muda (2.0000 vira 2.00000000): no retrato elas entram lidas como DECIMAL(14,4), para a linha antiga dar o
 * mesmo texto antes e depois.
 */
export const COLUNAS_ALARGADAS_NO_RETRATO = Object.freeze({
  EstoqueLoteNota: Object.freeze(['custo_unitario']),
  MovimentacaoEstoque: Object.freeze(['valor_unitario', 'custo_medio_antes', 'custo_medio_depois']),
});

/** Retrato das LINHAS: contagem e md5 de cada tabela apagada e das de estoque/P3 (texto da linha inteira, ordenado). */
export const retrato = async (db) => {
  const r = { tabelas: await contarTabelas(db) };
  for (const t of [...TABELAS_APAGADAS, ...TABELAS_ESTOQUE, 'TanqueBemProduto']) {
    const existe = (await um(db, `SELECT to_regclass('public."${t}"') IS NOT NULL AS e`)).e;
    const fora = COLUNAS_POSTERIORES_NO_RETRATO[t];
    const alargadas = COLUNAS_ALARGADAS_NO_RETRATO[t];
    const comoAntes = alargadas ? ` || jsonb_build_object(${alargadas.map((c) => `'${c}', (x."${c}")::numeric(14,4)`).join(', ')})` : '';
    if (!existe) {
      r[t] = null;
    } else if (!fora && !alargadas) {
      r[t] = await um(db, `SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, E'\\n' ORDER BY x::text COLLATE "C"), '')) AS md5 FROM public."${t}" x`);
    } else if (!fora) {
      const linha = `(to_jsonb(x)${comoAntes})::text`;
      r[t] = await um(db, `SELECT count(*)::int AS n, md5(coalesce(string_agg(${linha}, E'\\n' ORDER BY ${linha} COLLATE "C"), '')) AS md5 FROM public."${t}" x`);
    } else {
      const lista = `ARRAY[${fora.map((c) => `'${c}'`).join(', ')}]::text[]`;
      const linha = `((to_jsonb(x) - ${lista})${comoAntes})::text`;
      r[t] = await um(
        db,
        `SELECT count(*)::int AS n, md5(coalesce(string_agg(${linha}, E'\\n' ORDER BY ${linha} COLLATE "C"), '')) AS md5,
                count(*) FILTER (WHERE EXISTS (SELECT 1 FROM jsonb_each(to_jsonb(x)) e WHERE e.key = ANY(${lista}) AND e.value <> 'null'::jsonb))::int AS posteriores_preenchidas
           FROM public."${t}" x`
      );
    }
  }
  return r;
};

/** Dono e ACL (texto) das tabelas dadas. */
export const donoEAcl = async (db, tabelas) =>
  db.$queryRawUnsafe(
    `SELECT c.relname::text AS tabela, pg_get_userbyid(c.relowner) AS dono, coalesce(c.relacl::text, '') AS acl, c.relrowsecurity AS rls, c.relforcerowsecurity AS force
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1::text[]) ORDER BY 1`,
    tabelas
  );

/** Contagens estruturais das 7 novas: PK, FK, CHECK, índices e colunas por tabela. */
export const estruturaNovas = async (db) => {
  const k = await db.$queryRawUnsafe(
    `SELECT k.contype::text AS tipo, count(*)::int AS n FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1::text[]) GROUP BY 1`,
    TABELAS_NOVAS
  );
  const idx = await um(db, `SELECT count(*)::int AS n FROM pg_index x JOIN pg_class c ON c.oid = x.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname IN (${TABELAS_NOVAS.map((t) => `'${t}'`).join(',')})`);
  const colunas = await db.$queryRawUnsafe(
    `SELECT table_name::text AS tabela, count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1::text[]) GROUP BY 1 ORDER BY 1`,
    TABELAS_NOVAS
  );
  const porTipo = Object.fromEntries(k.map((x) => [x.tipo, x.n]));
  return { pk: porTipo.p ?? 0, fk: porTipo.f ?? 0, check: porTipo.c ?? 0, indices: idx.n, colunas: Object.fromEntries(colunas.map((c) => [c.tabela, c.n])) };
};

/** Políticas e grants para anon/authenticated das tabelas dadas. */
export const segurancaDe = async (db, tabelas) => ({
  politicas: await db.$queryRawUnsafe(`SELECT tablename::text AS tabela, policyname::text AS nome, cmd, array_to_string(roles, ',') AS papeis FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY($1::text[]) ORDER BY 1, 2`, tabelas),
  grants: (await um(db, `SELECT count(*)::int AS n FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name IN (${tabelas.map((t) => `'${t}'`).join(',')}) AND grantee IN ('anon', 'authenticated', 'PUBLIC')`)).n,
  vercel: (await um(db, `SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'maike_vercel') AS e`)).e,
});

/** Os 2 CHECKs de OperacaoFinanceiraItem como o banco os mostra. */
export const checksOperacaoItem = async (db) =>
  Object.fromEntries((await db.$queryRawUnsafe(`SELECT conname::text AS nome, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = '"OperacaoFinanceiraItem"'::regclass AND conname IN ('OperacaoFinanceiraItem_unidade_check', 'OperacaoFinanceiraItem_forma_check')`)).map((x) => [x.nome, x.def]));

/**
 * Item P3 MERCADORIA em 'L' numa tabela `LIKE "OperacaoFinanceiraItem" INCLUDING DEFAULTS INCLUDING CONSTRAINTS`
 * (temporária, sem FK): prova o achado B1 sem escrever na tabela real.
 */
export const itemEmLitros = async (db) => {
  try {
    await db.$executeRawUnsafe(`DO $$ BEGIN
      CREATE TEMP TABLE ensaio_item_l (LIKE "OperacaoFinanceiraItem" INCLUDING DEFAULTS INCLUDING CONSTRAINTS) ON COMMIT DROP;
      INSERT INTO ensaio_item_l (id, cliente_id, empresa_id, operacao_id, ordem, tipo_item, produto_id, local_estoque_id, unidade, quantidade, fator_kg, quantidade_estoque, valor_unitario, valor_total, valor_liquido, "updatedAt")
      VALUES ('ensaio-item-l', 'c', 'e', 'o', 1, 'MERCADORIA', 'p', 'l', 'L', 100, 1, 100, 6, 600, 600, now());
    END $$`);
    return { aceito: true };
  } catch (e) {
    return { aceito: false, erro: String(e?.meta?.message ?? e?.message ?? e) };
  }
};

/** Verifica que o estoque_atual de cada Produto semeado = Σ disponível dos lotes dele. */
export const estoqueCoerente = async (db) =>
  (await um(db, `SELECT count(*)::int AS n FROM "Produto" p WHERE p.estoque_atual <> coalesce((SELECT sum(l.quantidade_disponivel) FROM "EstoqueLoteNota" l WHERE l.cliente_id = p.cliente_id AND l.produto_id = p.id), 0)`)).n === 0;

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const inserir = (db, tabela, linha) => {
  const cols = Object.keys(linha);
  return db.$executeRawUnsafe(`INSERT INTO public."${tabela}" (${cols.map((c) => `"${c}"`).join(', ')}, "updatedAt") VALUES (${cols.map((c) => (linha[c] && typeof linha[c] === 'object' && 'sql' in linha[c] ? linha[c].sql : q(linha[c]))).join(', ')}, now())`);
};
const sql = (s) => ({ sql: s });

/**
 * Sementes no schema ANTIGO (todas as migrations menos esta CONTRACT e as `MIGRATIONS_DEPOIS_DO_CONTRACT`): por cliente, empresa, usuário, local, Produto diesel em KG com lote
 * (entrada de 1.000 kg), catálogos do Patrimônio antigo e `bens` bens com tanque, medição e combustível; o 1º
 * cliente recebe `cancelados` abastecimentos CANCELADOS (saída + estorno + fatia, lote devolvido) e uma compra P3
 * CONFIRMADA em KG ligada à entrada e ao lote.
 * @param {import('@prisma/client').PrismaClient} db
 * @param {{clientes?: number, bens?: number, cancelados?: number}} [opcoes]
 */
export const semear = async (db, { clientes = 2, bens = 1, cancelados = 1 } = {}) => {
  const ids = [];
  for (let k = 1; k <= clientes; k++) {
    const c = `sim-c${k}`;
    const id = (s, n = 1) => `${c}-${s}-${n}`;
    ids.push({ cliente: c, empresa: id('emp'), produto: id('prod'), lote: id('lote'), local: id('local'), usuario: id('usr') });
    await inserir(db, 'Cliente', { id: c, codigo: c, nome: `Cliente de ensaio ${k}` });
    await inserir(db, 'Empresa', { id: id('emp'), cliente_id: c, apelido: `Fazenda ${k}`, nome: `Fazenda de ensaio ${k}`, numero_empresa: 1 });
    await inserir(db, 'Usuario', { id: id('usr'), cliente_id: c, nome: 'Operador de ensaio', login: `ensaio${k}`, senha_hash: 'sem-senha-ensaio' });
    await inserir(db, 'LocalEstoque', { id: id('local'), cliente_id: c, numero_local: 'LOC-001', nome: 'Tanque de diesel' });
    await inserir(db, 'Fornecedor', { id: id('forn'), cliente_id: c, empresa_id: id('emp'), numero_cadastro: 'FOR-001', tipo_pessoa: 'juridica', nome: 'Posto de ensaio' });
    const estoqueFinal = 1000;
    await inserir(db, 'Produto', { id: id('prod'), cliente_id: c, empresa_id: id('emp'), numero_produto: 'PRO-001', nome_produto: 'Diesel S10', unidade_medida: 'KG', unidade_principal_estoque: 'KG', estoque_atual: estoqueFinal });
    await inserir(db, 'MovimentacaoEstoque', { id: id('mov-ent'), cliente_id: c, empresa_id: id('emp'), numero_movimentacao: 'MOV-001', tipo_movimentacao: 'Entrada', data_movimentacao: sql("'2026-10-20'"), produto_id: id('prod'), quantidade: 1000, unidade_medida: 'KG', valor_unitario: 6, valor_total: 6000, origem_sistema: 'gestao_p3' });
    await inserir(db, 'EstoqueLoteNota', { id: id('lote'), cliente_id: c, empresa_id: id('emp'), produto_id: id('prod'), local_estoque_id: id('local'), custo_unitario: 6, quantidade_entrada: 1000, quantidade_disponivel: estoqueFinal, movimentacao_entrada_id: id('mov-ent') });
    if (k === 1) {
      await inserir(db, 'OperacaoFinanceira', { id: id('op'), cliente_id: c, empresa_id: id('emp'), numero: 'LAN-0001', status: 'CONFIRMADO', direcao: 'PAGAR', conteudo: 'COM_PRODUTOS', condicao: 'AVISTA', parceiro_id: id('forn'), parceiro_nome: 'Posto de ensaio', data_emissao: sql("'2026-10-20'"), data_operacional: sql("'2026-10-20'"), moeda: 'BRL', moeda_casas: 2, valor_bruto: 6000, valor_total: 6000, rateio_modo: 'VALOR', confirmado_em: sql('now()') });
      await inserir(db, 'OperacaoFinanceiraItem', { id: id('op-item'), cliente_id: c, empresa_id: id('emp'), operacao_id: id('op'), ordem: 1, tipo_item: 'MERCADORIA', produto_id: id('prod'), produto_nome: 'Diesel S10', local_estoque_id: id('local'), unidade: 'KG', quantidade: 1000, fator_kg: 1, quantidade_estoque: 1000, valor_unitario: 6, valor_total: 6000, valor_liquido: 6000, movimentacao_estoque_id: id('mov-ent'), estoque_lote_nota_id: id('lote') });
    }
    await inserir(db, 'FamiliaPatrimonial', { id: id('fam'), cliente_id: c, codigo: 'MAQUINAS', nome: 'Máquinas', natureza: 'MAQUINA' });
    await inserir(db, 'TipoPatrimonial', { id: id('tipo'), cliente_id: c, familia_id: id('fam'), codigo: 'TRATOR', nome: 'Trator' });
    await inserir(db, 'PerfilMedicao', { id: id('perfil'), cliente_id: c, codigo: 'CAP_TANQUE', nome: 'Capacidade do tanque', dimensao: 'VOLUME', finalidade: 'CAPACIDADE', unidade_canonica: 'L', unidades_permitidas: sql("ARRAY['L','m3']::text[]") });
    await inserir(db, 'TipoPatrimonialPerfil', { id: id('tipo-perfil'), cliente_id: c, tipo_id: id('tipo'), perfil_id: id('perfil'), principal: sql('true'), ordem: 0 });
    await inserir(db, 'TipoCombustivel', { id: id('comb'), cliente_id: c, codigo: 'DIESEL_S10', nome: 'Diesel S10', unidade: 'L' });
    await inserir(db, 'TipoCombustivelProduto', { id: id('vinc'), cliente_id: c, empresa_id: id('emp'), tipo_combustivel_id: id('comb'), produto_id: id('prod'), ativo: sql('true'), ativo_chave: sql('true') });
    await inserir(db, 'ConversaoCombustivelProduto', { id: id('conv'), cliente_id: c, empresa_id: id('emp'), tipo_combustivel_id: id('comb'), produto_id: id('prod'), sequencia: 1, kg_por_litro: 0.84, declara_estoque_em_kg: sql('true'), ativo: sql('true'), ativo_chave: sql('true'), criado_por_usuario_id: id('usr') });
    for (let b = 1; b <= bens; b++) {
      await inserir(db, 'BemPatrimonial', { id: id('bem', b), cliente_id: c, empresa_id: id('emp'), numero: `BEM-${String(b).padStart(4, '0')}`, nome: `Trator ${b}`, natureza: 'MAQUINA', familia_id: id('fam'), tipo_id: id('tipo'), medidor_tipo: 'SEM_MEDIDOR', responsavel_usuario_id: id('usr') });
      await inserir(db, 'MedicaoBem', { id: id('med', b), cliente_id: c, bem_id: id('bem', b), perfil_id: id('perfil'), valor_informado: 300, unidade_informada: 'L', valor_normalizado: 300, unidade_canonica: 'L', principal: sql('true') });
      await inserir(db, 'TanqueBem', { id: id('tanque', b), cliente_id: c, bem_id: id('bem', b), identificador: 'Principal', capacidade_litros: 300 });
      await inserir(db, 'TanqueBemCombustivel', { id: id('tanque-comb', b), cliente_id: c, tanque_id: id('tanque', b), combustivel_id: id('comb') });
    }
    if (k === 1) {
      for (let a = 1; a <= cancelados; a++) {
        const ab = id('abast', a);
        await inserir(db, 'MovimentacaoEstoque', { id: `${ab}-saida`, cliente_id: c, empresa_id: id('emp'), numero_movimentacao: `MOV-S${a}`, tipo_movimentacao: 'Saída', data_movimentacao: sql("'2026-11-01'"), produto_id: id('prod'), quantidade: 84, unidade_medida: 'KG', valor_unitario: 6, valor_total: 504, origem_sistema: 'abastecimento_patrimonio' });
        await inserir(db, 'MovimentacaoEstoque', { id: `${ab}-estorno`, cliente_id: c, empresa_id: id('emp'), numero_movimentacao: `MOV-E${a}`, tipo_movimentacao: 'Entrada', data_movimentacao: sql("'2026-11-02'"), produto_id: id('prod'), quantidade: 84, unidade_medida: 'KG', valor_unitario: 6, valor_total: 504, origem_sistema: 'abastecimento_patrimonio', movimento_pai_id: `${ab}-saida` });
        await inserir(db, 'AbastecimentoBem', { id: ab, cliente_id: c, empresa_id: id('emp'), numero: `ABS-${String(a).padStart(4, '0')}`, status: 'CANCELADO', bem_id: id('bem'), tanque_id: id('tanque'), tipo_combustivel_id: id('comb'), produto_id: id('prod'), local_estoque_id: id('local'), conversao_id: id('conv'), data_operacional: sql("'2026-11-01'"), quantidade_litros: 100, kg_por_litro: 0.84, quantidade_kg: 84, custo_total: 504, custo_unitario_kg: 6, medidor_tipo: 'SEM_MEDIDOR', operation_id: `op-ensaio-cancelado-${a}`, movimentacao_estoque_id: `${ab}-saida`, movimentacao_estorno_id: `${ab}-estorno`, criado_por_usuario_id: id('usr'), cancelado_por_usuario_id: id('usr'), cancelado_em: sql('now()'), motivo_cancelamento: 'Ensaio D-PROD-162' });
        await inserir(db, 'AbastecimentoBemConsumoLote', { id: `${ab}-fatia`, cliente_id: c, empresa_id: id('emp'), abastecimento_id: ab, estoque_lote_nota_id: id('lote'), ordem: 1, quantidade: 84, custo_unitario: 6 });
      }
    }
  }
  return ids;
};

/**
 * Cenários RED: cada um prepara um estado, tem de ser RECUSADO com a mensagem própria e não pode mudar nada.
 * `impressao`: 'certa' (a do banco), 'ausente' ou 'errada'. `papel`: roda com um superusuário que não é o dono.
 * `trava`: segura ROW EXCLUSIVE em Produto numa outra sessão enquanto o runner roda.
 */
export const CENARIOS_RED = Object.freeze([
  {
    id: 'confirmado',
    esperado: /D-PROD-162: há 1 abastecimento\(s\) CONFIRMADO\(s\)/,
    impressao: 'certa',
    preparar: async (db) => {
      const c = 'sim-c1';
      await inserir(db, 'MovimentacaoEstoque', { id: 'sim-confirmado-saida', cliente_id: c, empresa_id: `${c}-emp-1`, numero_movimentacao: 'MOV-C1', tipo_movimentacao: 'Saída', data_movimentacao: sql("'2026-11-03'"), produto_id: `${c}-prod-1`, quantidade: 42, unidade_medida: 'KG', origem_sistema: 'abastecimento_patrimonio' });
      await inserir(db, 'AbastecimentoBem', { id: 'sim-confirmado', cliente_id: c, empresa_id: `${c}-emp-1`, numero: 'ABS-9001', status: 'CONFIRMADO', bem_id: `${c}-bem-1`, tanque_id: `${c}-tanque-1`, tipo_combustivel_id: `${c}-comb-1`, produto_id: `${c}-prod-1`, local_estoque_id: `${c}-local-1`, conversao_id: `${c}-conv-1`, data_operacional: sql("'2026-11-03'"), quantidade_litros: 50, kg_por_litro: 0.84, quantidade_kg: 42, custo_total: 252, custo_unitario_kg: 6, medidor_tipo: 'SEM_MEDIDOR', operation_id: 'op-ensaio-confirmado-1', movimentacao_estoque_id: 'sim-confirmado-saida' });
    },
    desfazer: async (db) => {
      await db.$executeRawUnsafe(`DELETE FROM "AbastecimentoBem" WHERE id = 'sim-confirmado'`);
      await db.$executeRawUnsafe(`DELETE FROM "MovimentacaoEstoque" WHERE id = 'sim-confirmado-saida'`);
    },
  },
  {
    id: 'fk_de_fora',
    esperado: /D-PROD-162: FK de fora do Patrimônio aponta para as tabelas apagadas \(.*Intruso/,
    impressao: 'certa',
    preparar: (db) => db.$executeRawUnsafe(`CREATE TABLE "Intruso" ("id" TEXT PRIMARY KEY, "cliente_id" VARCHAR(64), "combustivel_id" VARCHAR(64), CONSTRAINT "Intruso_combustivel_fkey" FOREIGN KEY ("cliente_id", "combustivel_id") REFERENCES "TipoCombustivel"("cliente_id", "id"))`),
    desfazer: (db) => db.$executeRawUnsafe(`DROP TABLE "Intruso"`),
  },
  {
    id: 'visao_dependente',
    esperado: /D-PROD-162: visão ou regra depende das tabelas apagadas \(v_intrusa\)/,
    impressao: 'certa',
    preparar: (db) => db.$executeRawUnsafe(`CREATE VIEW v_intrusa AS SELECT id, codigo FROM "PerfilMedicao"`),
    desfazer: (db) => db.$executeRawUnsafe(`DROP VIEW v_intrusa`),
  },
  {
    id: 'trava_concorrente',
    esperado: /55P03|lock timeout|canceling statement due to lock timeout/i,
    impressao: 'certa',
    trava: true,
  },
  { id: 'sem_impressao', esperado: /não são as aprovadas no GO \(maike\.simplifica_impressao = ausente\)/, impressao: 'ausente' },
  { id: 'impressao_errada', esperado: /não são as aprovadas no GO \(maike\.simplifica_impressao = abcdef123456\)/, impressao: 'errada' },
  { id: 'papel_nao_dono', esperado: /o papel da conexão \(maike_simplifica_outro\) não é o dono das tabelas apagadas/, impressao: 'certa', papel: true },
  {
    id: 'gatilho',
    esperado: /objeto criado fora das migrations nas tabelas apagadas \(.*gatilho t_intruso/,
    impressao: 'certa',
    preparar: async (db) => {
      await db.$executeRawUnsafe(`CREATE FUNCTION f_intrusa() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'`);
      await db.$executeRawUnsafe(`CREATE TRIGGER t_intruso BEFORE INSERT ON "TanqueBem" FOR EACH ROW EXECUTE FUNCTION f_intrusa()`);
    },
    desfazer: async (db) => {
      await db.$executeRawUnsafe(`DROP TRIGGER t_intruso ON "TanqueBem"`);
      await db.$executeRawUnsafe(`DROP FUNCTION f_intrusa()`);
    },
  },
  {
    id: 'politica',
    esperado: /objeto criado fora das migrations nas tabelas apagadas \(.*política p_intrusa/,
    impressao: 'certa',
    preparar: (db) => db.$executeRawUnsafe(`CREATE POLICY p_intrusa ON "PerfilMedicao" FOR SELECT USING (true)`),
    desfazer: (db) => db.$executeRawUnsafe(`DROP POLICY p_intrusa ON "PerfilMedicao"`),
  },
  {
    id: 'publicacao',
    esperado: /objeto criado fora das migrations nas tabelas apagadas \(.*publicação pub_intrusa/,
    impressao: 'certa',
    preparar: (db) => db.$executeRawUnsafe(`CREATE PUBLICATION pub_intrusa FOR TABLE "BemPatrimonial"`),
    desfazer: (db) => db.$executeRawUnsafe(`DROP PUBLICATION pub_intrusa`),
  },
]);

export const PAPEL_OUTRO = 'maike_simplifica_outro';

/** A sessão concorrente do cenário da trava: ROW EXCLUSIVE em Produto até `soltar()`. */
const segurarTrava = async (db) => {
  let soltar;
  const ate = new Promise((r) => (soltar = r));
  let travou;
  const travado = new Promise((r) => (travou = r));
  const tx = db.$transaction(async (t) => {
    await t.$executeRawUnsafe(`LOCK TABLE "Produto" IN ROW EXCLUSIVE MODE`);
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
 * Roda UM cenário RED pelo runner oficial e devolve o que aconteceu (sem asserções: quem chama decide).
 * Depois de uma falha aberta, resolve com `migrate resolve --rolled-back` e desfaz o estado preparado.
 */
export const rodarCenarioRed = async (cenario, { db, url }) => {
  if (cenario.preparar) await cenario.preparar(db);
  let soltar = null;
  let alvo = url;
  let senha = null;
  try {
    const antes = await retrato(db);
    const imp = (await impressao(db)).impressao;
    if (cenario.papel) {
      senha = randomUUID();
      await db.$executeRawUnsafe(`DROP ROLE IF EXISTS ${PAPEL_OUTRO}`); // sobra de uma rodada interrompida
      await db.$executeRawUnsafe(`CREATE ROLE ${PAPEL_OUTRO} LOGIN SUPERUSER PASSWORD '${senha}'`);
      alvo = comUsuario(url, PAPEL_OUTRO, senha);
    }
    const urlRunner = cenario.impressao === 'ausente' ? alvo : comImpressao(alvo, cenario.impressao === 'errada' ? 'abcdef123456' : imp);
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
    if (cenario.papel) await db.$executeRawUnsafe(`DROP ROLE IF EXISTS ${PAPEL_OUTRO}`);
    if (cenario.desfazer) await cenario.desfazer(db);
  }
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
  const banco = valor('--banco', 'maike_ensaio_simplifica');
  if (!/^maike_[a-z0-9_]+$/.test(banco)) throw new Error('ensaio D-PROD-162: --banco tem de ser maike_<letras/números>');
  const { PrismaClient } = await import('@prisma/client');
  const admin = new PrismaClient({ datasourceUrl: base });
  const url = comBanco(base, banco);
  const relatorio = { banco, red: [], green: null, ok: true };
  try {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${banco} WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE ${banco}`);
    await aplicarMigrationsDaMain(url);
    const db = new PrismaClient({ datasourceUrl: url });
    try {
      await semear(db, { clientes: Number(valor('--clientes', 2)), bens: Number(valor('--bens', 1)), cancelados: Number(valor('--cancelados', 1)) });
      const fpAntes = await fingerprintV2(db);
      const donosAntes = await donoEAcl(db, TABELAS_APAGADAS);
      const retratoAntes = await retrato(db);
      const imp = await impressao(db);
      relatorio.impressao = imp;
      relatorio.item_l_antes = await itemEmLitros(db);
      if (!args.includes('--sem-red')) {
        const superusuario = (await db.$queryRawUnsafe(`SELECT rolsuper FROM pg_roles WHERE rolname = current_user`))[0].rolsuper;
        for (const c of CENARIOS_RED) {
          if (c.papel && !superusuario) {
            relatorio.red.push({ id: c.id, ok: null, pulado: 'o papel da URL não cria superusuário' });
            continue;
          }
          const r = await rodarCenarioRed(c, { db, url });
          // Nada mudou: as mesmas tabelas (88, ou 89 com a "Intruso" do cenário da FK) e as mesmas linhas.
          const ok = r.status !== 0 && c.esperado.test(r.saida) && r.antes.tabelas >= 88 && JSON.stringify(r.depois) === JSON.stringify(r.antes) && r.historico.contract_concluida === 0;
          relatorio.red.push({ id: c.id, ok, status: r.status, ms: r.ms });
          if (!ok) relatorio.ok = false;
        }
      }
      const sid = await sistema(db);
      const semAutorizacao = await aplicarPeloRunner(comImpressao(url, imp.impressao), { runtime: url, extras: { MIGRATION_EXIGIR_CONFERENCIA: 'sim', MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: sid } });
      relatorio.runner_sem_autorizacao = { status: semAutorizacao.status, recusou: /DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED/.test(semAutorizacao.saida), tabelas: await contarTabelas(db) };
      // D-PROD-200: com a conferência e a decisão desta, a D-PROD-200 pende junto: recusa (nunca duas CONTRACT de uma vez).
      const autorizada = await aplicarPeloRunner(comImpressao(url, imp.impressao), { runtime: url, extras: { MIGRATION_EXIGIR_CONFERENCIA: 'sim', MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: sid, MIGRATION_CONTRACT_AUTORIZADO: DECISAO } });
      relatorio.runner_autorizado_com_outra_pendente = { status: autorizada.status, recusou: autorizada.saida.includes(`${NOME_ATIVIDADE_CABECALHO} (D-PROD-200)`) && !autorizada.saida.includes(`${NOME_CONTRACT} (${DECISAO})`), tabelas: await contarTabelas(db) };
      const green = await aplicarPeloRunner(comImpressao(url, imp.impressao));
      const fpDepois = await fingerprintV2(db);
      const retratoDepois = await retrato(db);
      relatorio.green = {
        status: green.status,
        historico: await historico(db),
        tabelas: await contarTabelas(db),
        estrutura: await estruturaNovas(db),
        donos_antes: [...new Set(donosAntes.map((d) => `${d.dono}|${d.acl}`))],
        donos_depois: [...new Set((await donoEAcl(db, TABELAS_NOVAS)).map((d) => `${d.dono}|${d.acl}`))],
        seguranca: await segurancaDe(db, TABELAS_NOVAS),
        fingerprint_v2_identica: JSON.stringify(fpAntes) === JSON.stringify(fpDepois),
        fingerprint_v2: fpDepois,
        checks_operacao_item: await checksOperacaoItem(db),
        item_l_depois: await itemEmLitros(db),
        estoque_identico: TABELAS_ESTOQUE.every((t) => JSON.stringify(retratoAntes[t]) === JSON.stringify(retratoDepois[t])),
        estoque_coerente: await estoqueCoerente(db),
        migrate_diff: (await migrateDiff(url)).status,
        segunda: /No pending migrations/.test((await aplicarPeloRunner(url)).saida),
      };
      const g = relatorio.green;
      // D-PROD-190/191/198: 84 = as 82 do formato novo (com a CADCURVAGANHO, D-PROD-189) + Atividade e AtividadeApontamento
      // (D-PROD-200); ApontamentoAtividade e os 2 de itens do apontamento sobem depois desta CONTRACT e saem com a D-PROD-200.
      // D-PROD-202: + as 3 das linhas de produto e de máquina = 87; D-PROD-203: + as 3 das Formulações = 90;
      // D-PROD-205: + a LEITURACOCHO = 91; D-PROD-207: + as 4 da mão de obra e do serviço = 95; D-PROD-208: − Funcionario = 94;
      // D-PROD-215: + a CADCULTURAS = 95; D-PROD-219: + a MEDICAOFORRAGEM = 96.
      if (g.status !== 0 || g.tabelas !== 96 || g.historico.concluidas !== TOTAL_MIGRATIONS || g.historico.contract_concluida !== 1 || !g.fingerprint_v2_identica || !g.estoque_identico || g.migrate_diff !== 0 || !g.segunda || !g.item_l_depois.aceito || relatorio.item_l_antes.aceito || !relatorio.runner_sem_autorizacao.recusou || !relatorio.runner_autorizado_com_outra_pendente.recusou) relatorio.ok = false;
    } finally {
      await db.$disconnect();
    }
  } finally {
    await admin.$disconnect();
  }
  console.log(JSON.stringify(relatorio, (k, v) => (typeof v === 'bigint' ? Number(v) : v), 2));
  console.log(`ensaio D-PROD-162: ${relatorio.ok ? 'OK' : 'FALHOU'} (banco local ${banco}; nada fora desta máquina foi tocado)`);
  process.exit(relatorio.ok ? 0 : 1);
}
/* c8 ignore stop */
