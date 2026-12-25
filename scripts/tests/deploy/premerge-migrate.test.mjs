/**
 * PR174-R6/R7 — allowlist EXPAND fechada (manifesto pinado + conferência
 * estrutural), modo CONTRACT fechado (D-PROD-162, D-PROD-183, D-PROD-187, D-PROD-194, D-PROD-195, D-PROD-197, D-PROD-200,
 * esta no formato CONVERSÃO, D-PROD-208, com o DROP no fim sem conversão, D-PROD-209, a troca do CHECK do tipo do funcionário, D-PROD-210, a base do consumo na Formulação, D-PROD-211, o abastecimento ligado à atividade, e D-PROD-217, o reforço da FK do apontamento do abastecimento), EXPAND das linhas de produto e de máquina (D-PROD-202), das Formulações (D-PROD-203), da Leitura de cocho (D-PROD-205), da faixa de tolerância (D-PROD-206) e da mão de obra e do serviço (D-PROD-207), conferência do histórico do alvo, barreiras do runner pré-merge e da identidade de
 * produção (o cutover saiu na etapa 3C, D-PROD-413). Sem banco.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, mkdirSync, cpSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

import {
  classificarMigrations, conferirHistoricoRemoto, sha256, MIGRATIONS_APROVADAS, migrationsDoManifestoFaltando,
  MIGRATIONS_CONTRACT_APROVADAS, conferirReleaseContract, contractsPendentes, envDoDeployMigrate, DO_RLS_APROVADOS,
} from '../../deploy/premergeMigrateLib.mjs';

const NOMES = Object.keys(MIGRATIONS_APROVADAS);
const ler = (n) => ({ nome: n, sql: readFileSync(`backend/prisma/migrations/${n}/migration.sql`, 'utf8') });
const BASE = `CREATE TABLE "Nova" ("id" TEXT NOT NULL, "cliente_id" VARCHAR(64) NOT NULL);\n`;
/** Classifica SQL sintético com manifesto próprio (só para testar a conferência estrutural). */
const classificar = (sql, extra = {}) => classificarMigrations([{ nome: 'x', sql }], { manifesto: { x: sha256(sql) }, ...extra });

/** D-PROD-162 — a primeira migration CONTRACT aprovada (a segunda é a D-PROD-183, a terceira a D-PROD-187, a quarta a D-PROD-194, a quinta a D-PROD-195 e a sexta a D-PROD-197, logo abaixo). */
const NOME_C = '20261110300000_patrimonio_simplifica';
const SQL_C = readFileSync(`backend/prisma/migrations/${NOME_C}/migration.sql`, 'utf8');
const DROP_C = ['AbastecimentoBemConsumoLote', 'AbastecimentoBem', 'ConversaoCombustivelProduto', 'TipoCombustivelProduto', 'TanqueBemCombustivel', 'TanqueBem', 'MedicaoBem', 'BemPatrimonial', 'TipoPatrimonialPerfil', 'TipoPatrimonial', 'FamiliaPatrimonial', 'PerfilMedicao', 'TipoCombustivel'];
const NOVAS_C = ['AbastecimentoBem', 'AbastecimentoBemConsumoLote', 'BemPatrimonial', 'FamiliaPatrimonial', 'TanqueBem', 'TanqueBemProduto', 'TipoPatrimonial'];
const ALARGADAS_C = ['OperacaoFinanceiraItem.OperacaoFinanceiraItem_unidade_check', 'OperacaoFinanceiraItem.OperacaoFinanceiraItem_forma_check'];
/** D-PROD-187: os 4 campos descritivos novos ficam vazios nas CONTRACT que não os usam — D-PROD-162, D-PROD-183, D-PROD-194, D-PROD-195 e D-PROD-197 (o alargamento da D-PROD-162 recria as 2 constraints). */
const VAZIOS_187 = { constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [] };
/**
 * D-PROD-197: os 2 campos descritivos das instruções ADITIVAS (coluna e constraint que não existiam) ficam vazios nas
 * CONTRACT que nada acrescentam a tabela antiga — D-PROD-162, D-PROD-183, D-PROD-187 e D-PROD-194; a D-PROD-195 declara
 * neles a coluna e a FK composta que acrescenta à CADCATEGORIA. Na D-PROD-162 o `ADD CONSTRAINT` vem depois do `DROP
 * CONSTRAINT` do mesmo nome: é alargamento (`constraints_alargadas`), não constraint nova.
 */
const VAZIOS_196 = { colunas_adicionadas: [], constraints_adicionadas: [] };
/** D-PROD-200: o campo descritivo do formato CONVERSÃO (`conversoes`) fica vazio nas seis CONTRACT anteriores, que não têm `conversao`. */
const VAZIOS_199 = { conversoes: [] };
const CONTRACT_C = { migration: NOME_C, decisao: 'D-PROD-162', tabelas_removidas: DROP_C, constraints_alargadas: ALARGADAS_C, colunas_removidas: [], ...VAZIOS_187, ...VAZIOS_196, ...VAZIOS_199 };
/** D-PROD-183 — a segunda migration CONTRACT aprovada: DROP COLUMN das 4 colunas dormentes de TipoTarefa (sem DROP TABLE, sem tabela nova). */
const NOME_T = '20261113200000_tipo_tarefa_drop_colunas';
const SQL_T = readFileSync(`backend/prisma/migrations/${NOME_T}/migration.sql`, 'utf8');
const COLUNAS_T = ['exige_area', 'pode_ter_produto', 'pode_ter_maquina', 'pode_ter_implemento'];
const REMOVIDAS_T = COLUNAS_T.map((c) => `TipoTarefa.${c}`);
const ALTER_T = COLUNAS_T.map((c) => `ALTER TABLE "TipoTarefa" DROP COLUMN "${c}"`);
const CONTRACT_T = { migration: NOME_T, decisao: 'D-PROD-183', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: REMOVIDAS_T, ...VAZIOS_187, ...VAZIOS_196, ...VAZIOS_199 };
/**
 * D-PROD-187 — a terceira migration CONTRACT aprovada: DROP COLUMN das 15 colunas dormentes de CategoriaManejo e do
 * vínculo com o ícone oficial (com a FK e o índice), e o nome físico novo da tabela, CADCATEGORIA (sem DROP TABLE,
 * sem tabela nova). As 23 instruções pinadas, na ordem.
 */
const NOME_D = '20261113500000_categoria_manejo_cadcategoria';
const SQL_D = readFileSync(`backend/prisma/migrations/${NOME_D}/migration.sql`, 'utf8');
const MESES_D = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const COLUNAS_D = ['raca', 'categoria_oficial', 'ganho_peso_anual_kg', ...MESES_D.map((m) => `gmd_${m}`), 'catalogo_categoria_visual_id'];
const ALTER_D = [
  'ALTER TABLE "CategoriaManejo" DROP CONSTRAINT "CategoriaManejo_catalogo_categoria_visual_id_fkey"',
  'DROP INDEX "CategoriaManejo_cliente_id_catalogo_categoria_visual_id_idx"',
  ...COLUNAS_D.map((c) => `ALTER TABLE "CategoriaManejo" DROP COLUMN "${c}"`),
  'ALTER TABLE "CategoriaManejo" RENAME TO "CADCATEGORIA"',
  'ALTER TABLE "CADCATEGORIA" RENAME CONSTRAINT "CategoriaManejo_pkey" TO "CADCATEGORIA_pkey"',
  'ALTER INDEX "CategoriaManejo_cliente_id_id_key" RENAME TO "CADCATEGORIA_cliente_id_id_key"',
  'ALTER INDEX "CategoriaManejo_cliente_id_empresa_id_idx" RENAME TO "CADCATEGORIA_cliente_id_empresa_id_idx"',
  'ALTER TABLE "CADCATEGORIA" RENAME CONSTRAINT "CategoriaManejo_cliente_id_fkey" TO "CADCATEGORIA_cliente_id_fkey"',
];
const CONTRACT_D = {
  migration: NOME_D, decisao: 'D-PROD-187', tabelas_removidas: [], constraints_alargadas: [],
  colunas_removidas: COLUNAS_D.map((c) => `CategoriaManejo.${c}`),
  constraints_removidas: ['CategoriaManejo.CategoriaManejo_catalogo_categoria_visual_id_fkey'],
  indices_removidos: ['CategoriaManejo_cliente_id_catalogo_categoria_visual_id_idx'],
  tabelas_renomeadas: ['CategoriaManejo→CADCATEGORIA'],
  nomes_renomeados: [
    'CategoriaManejo_pkey→CADCATEGORIA_pkey', 'CategoriaManejo_cliente_id_id_key→CADCATEGORIA_cliente_id_id_key',
    'CategoriaManejo_cliente_id_empresa_id_idx→CADCATEGORIA_cliente_id_empresa_id_idx', 'CategoriaManejo_cliente_id_fkey→CADCATEGORIA_cliente_id_fkey',
  ],
  ...VAZIOS_196,
  ...VAZIOS_199,
};
/** D-PROD-194 — a quarta migration CONTRACT aprovada: DROP TABLE da CADCURVAGANHO VAZIA e a mesma tabela recriada com os 12 GMD mensais. */
const NOME_K = '20261114100000_cadcurvaganho_mensal';
const SQL_K = readFileSync(`backend/prisma/migrations/${NOME_K}/migration.sql`, 'utf8');
const DROP_K = 'DROP TABLE "CADCURVAGANHO";';
const CONTRACT_K = { migration: NOME_K, decisao: 'D-PROD-194', tabelas_removidas: ['CADCURVAGANHO'], constraints_alargadas: [], colunas_removidas: [], ...VAZIOS_187, ...VAZIOS_196, ...VAZIOS_199 };
/**
 * D-PROD-195 — a quinta migration CONTRACT aprovada: a Categoria de Manejo (CADCATEGORIA) ganha a curva de ganho
 * OBRIGATÓRIA, da mesma fazenda (sem DROP, sem tabela nova). As 5 instruções pinadas, na ordem. O descritor declara a
 * coluna nova e a FK composta como ADICIONADAS (`colunas_adicionadas`/`constraints_adicionadas`): nenhum `DROP
 * CONSTRAINT` do mesmo nome vem antes da FK, então nada é alargado. A ligação (UPDATE), o SET NOT NULL e o UNIQUE em
 * CADCURVAGANHO só existem como texto pinado (B18b e B18c).
 */
const NOME_G = '20261114200000_cadcategoria_curva_ganho';
/** D-PROD-198 — peso objetivo na CADCATEGORIA: EXPAND puro (uma coluna anulável em tabela antiga). */
const NOME_PO = '20261114400000_cadcategoria_peso_objetivo';
const SQL_G = readFileSync(`backend/prisma/migrations/${NOME_G}/migration.sql`, 'utf8');
const FK_G = 'CADCATEGORIA_cliente_id_empresa_id_curva_ganho_id_fkey';
const ALTER_G = [
  'ALTER TABLE "CADCATEGORIA" ADD COLUMN "curva_ganho_id" VARCHAR(64)',
  'UPDATE "CADCATEGORIA" AS c SET "curva_ganho_id" = k."id" FROM "CADCURVAGANHO" AS k WHERE k."cliente_id" = c."cliente_id" AND k."empresa_id" = c."empresa_id" AND k."nome" = \'CURVA PADRÃO\'',
  'ALTER TABLE "CADCATEGORIA" ALTER COLUMN "curva_ganho_id" SET NOT NULL',
  'CREATE UNIQUE INDEX "CADCURVAGANHO_cliente_id_empresa_id_id_key" ON "CADCURVAGANHO"("cliente_id", "empresa_id", "id")',
  `ALTER TABLE "CADCATEGORIA" ADD CONSTRAINT "${FK_G}" FOREIGN KEY ("cliente_id", "empresa_id", "curva_ganho_id") REFERENCES "CADCURVAGANHO"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE`,
];
const INDICE_G = 'CREATE INDEX "CADCATEGORIA_cliente_id_empresa_id_curva_ganho_id_idx" ON "CADCATEGORIA"("cliente_id", "empresa_id", "curva_ganho_id");';
const CONTRACT_G = {
  migration: NOME_G, decisao: 'D-PROD-195', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: [], ...VAZIOS_187,
  colunas_adicionadas: ['CADCATEGORIA.curva_ganho_id'], constraints_adicionadas: [`CADCATEGORIA.${FK_G}`], ...VAZIOS_199,
};
/**
 * D-PROD-197 — a sexta migration CONTRACT aprovada: o Tipo de Atividade ganha os padrões e as flags. ADITIVA (sem DROP
 * nenhum): depois da guarda, as 18 instruções pinadas em TipoAtividade, na ordem — 13 ADD COLUMN (5 anuláveis e as 8
 * flags NOT NULL DEFAULT false), 3 FKs compostas para tabelas antigas e 2 CHECKs — e, no resto, 3 CREATE INDEX.
 */
const NOME_P = '20261114300000_tipo_atividade_defaults';
const SQL_P = readFileSync(`backend/prisma/migrations/${NOME_P}/migration.sql`, 'utf8');
const ANULAVEIS_P = [['categoria', 'VARCHAR(24)'], ['centro_custo_padrao_id', 'VARCHAR(64)'], ['centro_resultado_padrao_id', 'VARCHAR(64)'], ['unidade_producao_id', 'VARCHAR(64)'], ['coeficiente_padrao', 'DECIMAL(14,4)']];
const FLAGS_P = ['exige_area', 'exige_safra', 'exige_maquina', 'permite_implemento', 'permite_produto', 'permite_servico', 'permite_mao_obra', 'exige_producao'];
const FKS_P = [['centro_custo_padrao_id', 'CentroCusto'], ['centro_resultado_padrao_id', 'CentroResultado'], ['unidade_producao_id', 'UnidadeMedida']];
const CATEGORIAS_P = ['PREPARO_SOLO', 'PLANTIO', 'TRATO_CULTURAL', 'APLICACAO', 'COLHEITA', 'PASTAGEM', 'BENFEITORIA', 'MANEJO_ANIMAL', 'OUTROS'];
const ALTER_P = [
  ...ANULAVEIS_P.map(([c, tipo]) => `ALTER TABLE "TipoAtividade" ADD COLUMN "${c}" ${tipo}`),
  ...FLAGS_P.map((c) => `ALTER TABLE "TipoAtividade" ADD COLUMN "${c}" BOOLEAN NOT NULL DEFAULT false`),
  ...FKS_P.map(([c, alvo]) => `ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_cliente_id_${c}_fkey" FOREIGN KEY ("cliente_id", "${c}") REFERENCES "${alvo}"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE`),
  `ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_categoria_check" CHECK ("categoria" IN (${CATEGORIAS_P.map((v) => `'${v}'`).join(', ')}))`,
  'ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_coeficiente_padrao_check" CHECK ("coeficiente_padrao" > 0)',
];
const INDICES_P = FKS_P.map(([c]) => `CREATE INDEX "TipoAtividade_cliente_id_${c}_idx" ON "TipoAtividade"("cliente_id", "${c}")`);
const CONTRACT_P = {
  migration: NOME_P, decisao: 'D-PROD-197', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: [], ...VAZIOS_187,
  colunas_adicionadas: [...ANULAVEIS_P.map(([c]) => c), ...FLAGS_P].map((c) => `TipoAtividade.${c}`),
  constraints_adicionadas: [...FKS_P.map(([c]) => `TipoAtividade_cliente_id_${c}_fkey`), 'TipoAtividade_categoria_check', 'TipoAtividade_coeficiente_padrao_check'].map((c) => `TipoAtividade.${c}`),
  ...VAZIOS_199,
};
/**
 * D-PROD-200 — a sétima migration CONTRACT aprovada, a primeira no formato CONVERSÃO: a atividade vira cabeçalho
 * (Atividade) e o apontamento de hoje vira filho dela (AtividadeApontamento). Depois da guarda, nenhuma instrução em
 * tabela antiga; no resto, as 2 tabelas novas pela allowlist EXPAND; e, como ÚLTIMAS instruções do arquivo, EXATAMENTE
 * as 3 da conversão pinada (2 INSERT … SELECT e o UPDATE do contador) e os 3 DROP TABLE das antigas, filhas primeiro.
 */
const NOME_V = '20261114500000_atividade_cabecalho';
const SQL_V = readFileSync(`backend/prisma/migrations/${NOME_V}/migration.sql`, 'utf8');
const DROP_V = ['ApontamentoAtividadeItemConsumoLote', 'ApontamentoAtividadeItem', 'ApontamentoAtividade'];
const NOVAS_V = ['Atividade', 'AtividadeApontamento'];
const DO_V = '8f0b1b5ccc478778e1f9aeb94945e9bfde631f4accb12a55abb09e944cc5b98c';
/** As 6 instruções da cauda, como estão no arquivo (com o ';'): 3 da conversão e os 3 DROP. */
const CAUDA_V = (() => {
  const sem = SQL_V.replace(/--[^\n]*/g, '');
  return sem.slice(sem.lastIndexOf('END $$;') + 'END $$;'.length).split(';').map((s) => s.trim()).filter(Boolean).map((s) => `${s};`);
})();
const [INS_ATIV_V, INS_APONT_V, UPD_SEQ_V, ...DROPS_V] = CAUDA_V;
const CONTRACT_V = {
  migration: NOME_V, decisao: 'D-PROD-200', tabelas_removidas: DROP_V, constraints_alargadas: [], colunas_removidas: [], ...VAZIOS_187, ...VAZIOS_196,
  conversoes: ['INSERT INTO Atividade', 'INSERT INTO AtividadeApontamento', 'UPDATE EntidadeCodigoSequencia'],
};
/**
 * D-PROD-202 (Fatia 3) — as linhas de produto e de máquina do apontamento: EXPAND puro. As 3 tabelas novas, o RLS
 * pinado delas e duas colunas ANULÁVEIS, sem DEFAULT, em tabelas antigas (BemPatrimonial e TipoPatrimonial). Nenhum
 * dado migrado; AtividadeApontamento (D-PROD-200) é ANTIGA nesta release.
 */
const NOME_L = '20261114600000_atividade_linhas_produto_maquina';
const NOVAS_L = ['AtividadeApontamentoMaquina', 'AtividadeApontamentoProduto', 'AtividadeApontamentoProdutoConsumoLote'];
const COLUNAS_L = ['BemPatrimonial.custo_uso_unitario', 'TipoPatrimonial.salto_maximo_medidor'];
const DO_L = '3991bb1cbddf3772bf580b1bf35de71580b77725d20e77c0d6df7d8a1f2e95d8';
/** D-PROD-203 — Formulações de suplemento: EXPAND puro, só as 3 tabelas novas (nenhuma tabela antiga alterada). */
const NOME_F = '20261114700000_cadformulacao';
const NOVAS_F = ['CADFORMULACAO', 'CADFORMULACAOINGREDIENTE', 'CADFORMULACAOREGRA'];
const DO_F = 'b04af24e7e13859c210fa6d93193be060fac3ea2f2fa90cc99f41d0ed028bfd6';
/** D-PROD-205 — Leitura de cocho: EXPAND puro, só a tabela nova LEITURACOCHO (nenhuma tabela antiga alterada). */
const NOME_LC = '20261115100000_leitura_cocho';
const NOVAS_LC = ['LEITURACOCHO'];
const DO_LC = '60149f94e07596da2c93471f82110e6f37b5f014bcf721c1dc366a2d4b4bcce8';
/** D-PROD-206 — Fechamento do consumo: EXPAND puro, só a coluna anulável CADFORMULACAO.faixa_tolerancia_percentual. */
const NOME_FT = '20261115200000_formulacao_faixa_tolerancia';
/**
 * D-PROD-207 (Fatia 4) — mão de obra e serviço de terceiro do apontamento: EXPAND puro. As 4 tabelas novas
 * (Funcionario, Servico e as 2 linhas) e o RLS pinado delas. Nenhuma coluna em tabela antiga, nenhum dado migrado;
 * AtividadeApontamento (D-PROD-200), Fornecedor, UnidadeMedida, CentroCusto e Usuario são ANTIGAS nesta release.
 */
const NOME_MO = '20261115900000_atividade_mao_obra_servico';
const NOVAS_MO = ['AtividadeApontamentoMaoObra', 'AtividadeApontamentoServico', 'Funcionario', 'Servico'];
const DO_MO = '16d2680d97d675bf0bd429eaee3ebe4caf5813473c43b9564698aa15c28f8403';
/**
 * D-PROD-208 — a oitava migration CONTRACT aprovada (ajuste da Fatia 4): o funcionário vira PAPEL do parceiro e a linha
 * de mão de obra aponta para o parceiro. CONTRACT condicionado a tabelas VAZIAS: depois da guarda, as 12 instruções
 * pinadas em tabela antiga, na ordem (sai a FK, o índice e a coluna funcionario_id; entram parceiro_id e origem NOT
 * NULL, as 4 colunas anuláveis do papel em Fornecedor, os 2 CHECKs e a FK para Fornecedor); no resto, só o índice
 * não-único da FK nova; e, como ÚLTIMA instrução (`drop_no_fim`, sem conversão), o DROP TABLE "Funcionario".
 */
const NOME_PP = '20261116000000_mao_obra_parceiro';
const SQL_PP = readFileSync(`backend/prisma/migrations/${NOME_PP}/migration.sql`, 'utf8');
const COLUNAS_FORNECEDOR_PP = [['funcionario_tipo', 'VARCHAR(16)'], ['funcionario_cargo', 'VARCHAR(120)'], ['funcionario_custo_hora', 'DECIMAL(14,4)'], ['funcionario_custo_diaria', 'DECIMAL(14,4)']];
const CHECK_FORNECEDOR_PP = 'ALTER TABLE "Fornecedor" ADD CONSTRAINT "Fornecedor_funcionario_check" CHECK (("funcionario_tipo" IS NULL OR "funcionario_tipo" IN (\'MENSALISTA\', \'DIARISTA\', \'TAREFEIRO\')) AND ("funcionario_custo_hora" IS NULL OR "funcionario_custo_hora" >= 0) AND ("funcionario_custo_diaria" IS NULL OR "funcionario_custo_diaria" >= 0))';
const CHECK_ORIGEM_PP = 'ALTER TABLE "AtividadeApontamentoMaoObra" ADD CONSTRAINT "AtividadeApontamentoMaoObra_origem_check" CHECK ("origem" IN (\'FUNCIONARIO\', \'TERCEIRO\'))';
const FK_PP = 'ALTER TABLE "AtividadeApontamentoMaoObra" ADD CONSTRAINT "AtividadeApontamentoMaoObra_parceiro_fkey" FOREIGN KEY ("cliente_id", "parceiro_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE';
const ALTER_PP = [
  'ALTER TABLE "AtividadeApontamentoMaoObra" DROP CONSTRAINT "AtividadeApontamentoMaoObra_funcionario_fkey"',
  'DROP INDEX "AtividadeApontamentoMaoObra_cliente_id_empresa_id_funcionar_idx"',
  'ALTER TABLE "AtividadeApontamentoMaoObra" DROP COLUMN "funcionario_id"',
  'ALTER TABLE "AtividadeApontamentoMaoObra" ADD COLUMN "parceiro_id" VARCHAR(64) NOT NULL',
  'ALTER TABLE "AtividadeApontamentoMaoObra" ADD COLUMN "origem" VARCHAR(12) NOT NULL',
  ...COLUNAS_FORNECEDOR_PP.map(([c, tipo]) => `ALTER TABLE "Fornecedor" ADD COLUMN "${c}" ${tipo}`),
  CHECK_FORNECEDOR_PP,
  CHECK_ORIGEM_PP,
  FK_PP,
];
const INDICE_PP = 'CREATE INDEX "AtividadeApontamentoMaoObra_cliente_id_parceiro_id_idx" ON "AtividadeApontamentoMaoObra"("cliente_id", "parceiro_id");';
const DROP_PP = 'DROP TABLE "Funcionario";';
const CONTRACT_PP = {
  migration: NOME_PP, decisao: 'D-PROD-208', tabelas_removidas: ['Funcionario'], constraints_alargadas: [],
  colunas_removidas: ['AtividadeApontamentoMaoObra.funcionario_id'],
  constraints_removidas: ['AtividadeApontamentoMaoObra.AtividadeApontamentoMaoObra_funcionario_fkey'],
  indices_removidos: ['AtividadeApontamentoMaoObra_cliente_id_empresa_id_funcionar_idx'],
  tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['AtividadeApontamentoMaoObra.parceiro_id', 'AtividadeApontamentoMaoObra.origem', ...COLUNAS_FORNECEDOR_PP.map(([c]) => `Fornecedor.${c}`)],
  constraints_adicionadas: ['Fornecedor.Fornecedor_funcionario_check', 'AtividadeApontamentoMaoObra.AtividadeApontamentoMaoObra_origem_check', 'AtividadeApontamentoMaoObra.AtividadeApontamentoMaoObra_parceiro_fkey'],
  ...VAZIOS_199,
};
/**
 * D-PROD-209 — a nona migration CONTRACT aprovada: o tipo do funcionário passa a ser Mensalista, Diarista ou Terceirizado.
 * No formato de sempre (sem DROP TABLE, sem conversão, sem `drop_no_fim`): depois da guarda (que confere o CHECK ainda
 * com TAREFEIRO e trava Fornecedor antes de conferir que nenhum parceiro tem TAREFEIRO), EXATAMENTE as 2 instruções
 * pinadas — o DROP e o ADD do mesmo CHECK, com TERCEIRIZADO no lugar de TAREFEIRO. Resto vazio.
 */
const NOME_TT = '20261116100000_funcionario_tipo_terceirizado';
const SQL_TT = readFileSync(`backend/prisma/migrations/${NOME_TT}/migration.sql`, 'utf8');
const DROP_CHECK_TT = 'ALTER TABLE "Fornecedor" DROP CONSTRAINT "Fornecedor_funcionario_check"';
const CHECK_TT = CHECK_FORNECEDOR_PP.replace("'TAREFEIRO'", "'TERCEIRIZADO'");
const ALTER_TT = [DROP_CHECK_TT, CHECK_TT];
const CONTRACT_TT = {
  migration: NOME_TT, decisao: 'D-PROD-209', tabelas_removidas: [], constraints_alargadas: ['Fornecedor.Fornecedor_funcionario_check'],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: [], constraints_adicionadas: [],
  ...VAZIOS_199,
};
/**
 * D-PROD-210 — a décima migration CONTRACT aprovada: a base do consumo na Formulação (% do peso vivo ou g/cab/dia).
 * Sem DROP TABLE e sem tabela nova: depois da guarda (que exige as 3 tabelas de Formulações VAZIAS), EXATAMENTE as 7
 * instruções pinadas — 2 colunas (base_consumo NOT NULL DEFAULT 'PV' e a g_cab_dia da regra), o %PV padrão anulável,
 * o CHECK do %PV padrão trocado pelo CHECK por base e o CHECK da forma da regra recriado. Não há resto.
 */
const NOME_BC = '20261116200000_formulacao_base_consumo';
const SQL_BC = readFileSync(`backend/prisma/migrations/${NOME_BC}/migration.sql`, 'utf8');
const CONTRACT_BC = {
  migration: NOME_BC, decisao: 'D-PROD-210', tabelas_removidas: [],
  constraints_alargadas: ['CADFORMULACAOREGRA.CADFORMULACAOREGRA_forma_check'], colunas_removidas: [],
  constraints_removidas: ['CADFORMULACAO.CADFORMULACAO_percentual_pv_padrao_check'], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['CADFORMULACAO.base_consumo', 'CADFORMULACAOREGRA.g_cab_dia'],
  constraints_adicionadas: ['CADFORMULACAO.CADFORMULACAO_base_consumo_check'],
  ...VAZIOS_199,
};
/**
 * D-PROD-211 — a décima primeira migration CONTRACT aprovada: o abastecimento ligado à atividade (Fatia 5). No formato
 * de sempre (sem DROP TABLE, sem conversão, sem `drop_no_fim`): depois da guarda (que confere as 5 tabelas, as colunas novas
 * ausentes, local e movimento NOT NULL, o CHECK de status antigo e os CHECKs novos ausentes, e trava AbastecimentoBem),
 * EXATAMENTE as 18 instruções pinadas — 7 ADD COLUMN, 2 DROP NOT NULL, o UPDATE do centro de custo vindo do bem, o CHECK
 * de status recriado, 3 CHECKs novos e 3 FKs. No resto, só os 3 índices não-únicos.
 */
const NOME_AB = '20261116300000_abastecimento_atividade';
const SQL_AB = readFileSync(`backend/prisma/migrations/${NOME_AB}/migration.sql`, 'utf8');
const ALTER_AB = Object.freeze([
  'ALTER TABLE "AbastecimentoBem" ADD COLUMN "origem" VARCHAR(8) NOT NULL DEFAULT \'ESTOQUE\'',
  'ALTER TABLE "AbastecimentoBem" ADD COLUMN "atividade_id" VARCHAR(64)',
  'ALTER TABLE "AbastecimentoBem" ADD COLUMN "apontamento_id" VARCHAR(64)',
  'ALTER TABLE "AbastecimentoBem" ADD COLUMN "centro_custo_id" VARCHAR(64)',
  'ALTER TABLE "AbastecimentoBem" ADD COLUMN "medidor_leitura_anterior" DECIMAL(14,4)',
  'ALTER TABLE "AbastecimentoBem" ADD COLUMN "medidor_delta" DECIMAL(14,4)',
  'ALTER TABLE "AbastecimentoBem" ADD COLUMN "intervalo_confiavel" BOOLEAN NOT NULL DEFAULT false',
  'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "local_estoque_id" DROP NOT NULL',
  'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "movimentacao_estoque_id" DROP NOT NULL',
  'UPDATE "AbastecimentoBem" AS a SET "centro_custo_id" = b."centro_custo_id" FROM "BemPatrimonial" AS b WHERE b."cliente_id" = a."cliente_id" AND b."empresa_id" = a."empresa_id" AND b."id" = a."bem_id" AND b."centro_custo_id" IS NOT NULL',
  'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_status_check"',
  'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_status_check" CHECK (("status" = \'CONFIRMADO\' AND "movimentacao_estorno_id" IS NULL AND "cancelado_em" IS NULL AND "cancelado_por_usuario_id" IS NULL AND "motivo_cancelamento" IS NULL) OR ("status" = \'CANCELADO\' AND ("origem" = \'EXTERNO\' OR "movimentacao_estorno_id" IS NOT NULL) AND "cancelado_em" IS NOT NULL AND "motivo_cancelamento" IS NOT NULL AND char_length(btrim("motivo_cancelamento")) >= 3))',
  'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_origem_check" CHECK (("origem" = \'ESTOQUE\' AND "local_estoque_id" IS NOT NULL AND "movimentacao_estoque_id" IS NOT NULL) OR ("origem" = \'EXTERNO\' AND "local_estoque_id" IS NULL AND "movimentacao_estoque_id" IS NULL AND "movimentacao_estorno_id" IS NULL))',
  'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_atividade_check" CHECK ("apontamento_id" IS NULL OR "atividade_id" IS NOT NULL)',
  'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_intervalo_check" CHECK ((("medidor_leitura_anterior" IS NULL AND "medidor_delta" IS NULL) OR ("medidor_leitura_anterior" IS NOT NULL AND "medidor_delta" IS NOT NULL AND "medidor_tipo" IN (\'HORIMETRO\', \'ODOMETRO\', \'CICLOS\') AND "medidor_leitura_anterior" >= 0 AND "medidor_delta" = "medidor_leitura" - "medidor_leitura_anterior")) AND ("intervalo_confiavel" = false OR ("medidor_leitura_anterior" IS NOT NULL AND "medidor_delta" IS NOT NULL AND "medidor_delta" > 0)))',
  'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_atividade_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "atividade_id") REFERENCES "Atividade"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
  'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_apontamento_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "apontamento_id") REFERENCES "AtividadeApontamento"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
  'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_centro_custo_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "centro_custo_id") REFERENCES "CentroCusto"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
]);
const INDICES_AB = ['atividade', 'apontamento', 'centro_custo'].map((c) => `CREATE INDEX "AbastecimentoBem_${c}_idx" ON "AbastecimentoBem"("cliente_id", "empresa_id", "${c}_id")`);
const CONTRACT_AB = {
  migration: NOME_AB, decisao: 'D-PROD-211', tabelas_removidas: [], constraints_alargadas: ['AbastecimentoBem.AbastecimentoBem_status_check'],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['origem', 'atividade_id', 'apontamento_id', 'centro_custo_id', 'medidor_leitura_anterior', 'medidor_delta', 'intervalo_confiavel'].map((c) => `AbastecimentoBem.${c}`),
  constraints_adicionadas: ['origem_check', 'atividade_check', 'intervalo_check', 'atividade_fkey', 'apontamento_fkey', 'centro_custo_fkey'].map((c) => `AbastecimentoBem.AbastecimentoBem_${c}`),
  ...VAZIOS_199,
};
/** D-PROD-215 — Cadastro de Culturas: EXPAND puro, só a tabela nova CADCULTURAS (nenhuma tabela antiga alterada, nenhum DML). */
const NOME_CU = '20261116500000_cadculturas';
const NOVAS_CU = ['CADCULTURAS'];
const DO_CU = 'cd8830aa244ba849ca957e7d480606bcd38e093e95e028b3e31973611784ea7b';
/**
 * D-PROD-216 — a Área ligada à Cultura: a décima segunda CONTRACT, ADITIVA (sem DROP, sem tabela nova, sem DML). Só é
 * CONTRACT porque a allowlist EXPAND recusa UNIQUE em tabela antiga e FK de tabela antiga para tabela antiga.
 */
const NOME_AC = '20261117000000_area_cultura';
const GUARDA_AC = 'e60b6bdc95568ba28c0406649d95cd76da6a2394dc3bdfdb1daf06a6469f3da6';
const ALTER_AC = Object.freeze([
  'ALTER TABLE "AreaPastagem" ADD COLUMN "cultura_id" VARCHAR(64)',
  'CREATE UNIQUE INDEX "CADCULTURAS_cliente_id_empresa_id_id_key" ON "CADCULTURAS"("cliente_id", "empresa_id", "id")',
  'ALTER TABLE "AreaPastagem" ADD CONSTRAINT "AreaPastagem_cliente_id_empresa_id_cultura_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "cultura_id") REFERENCES "CADCULTURAS"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
]);
const CONTRACT_AC = {
  migration: NOME_AC, decisao: 'D-PROD-216', tabelas_removidas: [], constraints_alargadas: [],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['AreaPastagem.cultura_id'],
  constraints_adicionadas: ['AreaPastagem.AreaPastagem_cliente_id_empresa_id_cultura_id_fkey'],
  ...VAZIOS_199,
};
/**
 * D-PROD-217 — a décima terceira migration CONTRACT aprovada: o reforço da D-PROD-211 (o apontamento do abastecimento é
 * da atividade gravada nele). No formato de sempre (sem DROP TABLE, sem conversão, sem `drop_no_fim`, sem resto): depois
 * da guarda (as 2 tabelas, a FK de 3 colunas, o CHECK da atividade, o UNIQUE novo ausente; trava as 2 e confere que
 * nenhum abastecimento aponta para um apontamento de outra atividade), EXATAMENTE as 3 instruções pinadas — o UNIQUE em
 * AtividadeApontamento, o DROP e o ADD da FK do apontamento com o mesmo nome, agora com a atividade.
 */
const NOME_FA = '20261117100000_abastecimento_fk_apontamento_atividade';
const SQL_FA = readFileSync(`backend/prisma/migrations/${NOME_FA}/migration.sql`, 'utf8');
const ALTER_FA = Object.freeze([
  'CREATE UNIQUE INDEX "AtividadeApontamento_empresa_atividade_id_key" ON "AtividadeApontamento"("cliente_id", "empresa_id", "atividade_id", "id")',
  'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_apontamento_fkey"',
  'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_apontamento_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "atividade_id", "apontamento_id") REFERENCES "AtividadeApontamento"("cliente_id", "empresa_id", "atividade_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
]);
const CONTRACT_FA = {
  migration: NOME_FA, decisao: 'D-PROD-217', tabelas_removidas: [], constraints_alargadas: ['AbastecimentoBem.AbastecimentoBem_apontamento_fkey'],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: [], constraints_adicionadas: [],
  ...VAZIOS_199,
};
/**
 * D-PROD-249 — a décima quarta migration CONTRACT aprovada: as áreas da atividade. Formato CONVERSÃO, sem DROP: a guarda,
 * a coluna nova em AtividadeApontamento (`alter_antigas`), a tabela nova AtividadeArea no resto (allowlist EXPAND) e, na
 * cauda pinada, o backfill (INSERT … SELECT e UPDATE) e a FK de 4 colunas do lançamento para a área.
 */
const CONTRACT_ARA = {
  migration: '20261118100000_atividade_areas', decisao: 'D-PROD-249', tabelas_removidas: [], constraints_alargadas: [],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['AtividadeApontamento.atividade_area_id'], constraints_adicionadas: [],
  conversoes: ['INSERT INTO AtividadeArea', 'UPDATE AtividadeApontamento', 'ADD CONSTRAINT AtividadeApontamento.AtividadeApontamento_atividade_area_fkey'],
};
/**
 * D-PROD-259 — a décima quinta migration CONTRACT aprovada: os motivos das Entradas. Formato de sempre: guarda, os CHECKs
 * trocados, as 5 colunas e as 3 FKs para tabelas antigas e o CHECK do fornecedor pinados; no resto (allowlist EXPAND), a
 * tabela nova MotivoEntradaEstoque, a coluna `motivo_id` e a FK para ela, e os índices.
 */
const NOME_EEM = '20261119200000_estoque_entradas_motivos';
const CONTRACT_EEM = {
  migration: NOME_EEM, decisao: 'D-PROD-259', tabelas_removidas: [], constraints_alargadas: ['EntradaEstoque.EntradaEstoque_motivo_check'],
  colunas_removidas: [], constraints_removidas: ['EntradaEstoque.EntradaEstoque_justificativa_check'], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['EntradaEstoque.fornecedor_id', 'EntradaEstoque.centro_custo_id', 'EntradaEstoque.centro_resultado_id', 'EntradaEstoqueItem.lote_fabricante', 'EntradaEstoqueItem.data_validade'],
  constraints_adicionadas: ['EntradaEstoque.EntradaEstoque_fornecedor_fkey', 'EntradaEstoque.EntradaEstoque_centro_custo_fkey', 'EntradaEstoque.EntradaEstoque_centro_resultado_fkey', 'EntradaEstoque.EntradaEstoque_fornecedor_check'],
  conversoes: [],
};
/**
 * D-PROD-264 — a saída manual do Estoque: EXPAND puro, só as 4 tabelas novas (MotivoSaidaEstoque, SaidaEstoque,
 * SaidaEstoqueItem e SaidaEstoqueEvento; nenhuma tabela antiga alterada, nenhum DML); a 71ª, depois dos motivos das
 * Entradas (D-PROD-259).
 */
const NOME_SAI = '20261120100000_estoque_saidas';
const NOVAS_SAI = ['MotivoSaidaEstoque', 'SaidaEstoque', 'SaidaEstoqueEvento', 'SaidaEstoqueItem'];
const DO_SAI = 'c0806122464b767913dd451fb066b803fb13451923a10b75462fc96038feffe3';
/**
 * D-PROD-265 — a data de término do registro de campo: CONTRACT ADITIVO (como a D-PROD-216), no formato de sempre (sem
 * DROP, sem conversão, sem resto): depois da guarda (a tabela existe; a coluna e o CHECK novos não; trava a tabela),
 * EXATAMENTE a coluna anulável "AtividadeApontamento"."data_termino" (DATE, que a allowlist EXPAND não aceita em tabela
 * antiga) e o CHECK término >= início. A 72ª, depois da saída manual do Estoque (D-PROD-264).
 */
const NOME_DT = '20261120200000_apontamento_data_termino';
const GUARDA_DT = '5518e0acb080aab98bd066d026d328d3cec549c763de6ad86ddd3f5d1735a4b4';
const ALTER_DT = Object.freeze([
  'ALTER TABLE "AtividadeApontamento" ADD COLUMN "data_termino" DATE',
  'ALTER TABLE "AtividadeApontamento" ADD CONSTRAINT "AtividadeApontamento_data_termino_check" CHECK ("data_termino" IS NULL OR "data_termino" >= "data_operacional")',
]);
const CONTRACT_DT = {
  migration: NOME_DT, decisao: 'D-PROD-265', tabelas_removidas: [], constraints_alargadas: [],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['AtividadeApontamento.data_termino'],
  constraints_adicionadas: ['AtividadeApontamento.AtividadeApontamento_data_termino_check'],
  ...VAZIOS_199,
};
/**
 * D-PROD-272 — o ajuste de inventário do Estoque: EXPAND puro, só as 3 tabelas novas (AjusteEstoque, AjusteEstoqueItem e
 * AjusteEstoqueEvento; nenhuma tabela antiga alterada, nenhum DML); a 73ª, depois da data de término do apontamento
 * (D-PROD-265).
 */
const NOME_AJU = '20261120300000_estoque_ajustes';
const NOVAS_AJU = ['AjusteEstoque', 'AjusteEstoqueEvento', 'AjusteEstoqueItem'];
const DO_AJU = '4825a207a444b5b3bff8ac669e4e6e4a4db95d5aebd68986125bc8db00094fb8';
/**
 * D-PROD-274 — os campos de cada tipo na Nova realização: EXPAND puro, a tabela nova AtividadePlantio e 5 colunas
 * anuláveis sem DEFAULT em tabelas antigas (nenhum CHECK nelas, nenhum DML); a 74ª, depois do ajuste de inventário
 * (D-PROD-272).
 */
const NOME_CPT = '20261121100000_atividade_campos_por_tipo';
const COLUNAS_CPT = ['Atividade.local', 'AtividadeApontamento.numero_receituario', 'AtividadeApontamentoProduto.vc_percentual', 'Produto.carencia_dias', 'TipoAtividade.alvo'];
const DO_CPT = 'e47bfde02699052ca52f4c6c750e9f28aec247d1fcaf5c2c308a05e006799765';
/**
 * D-PROD-276 — a reforma de pastagem como agrupador: EXPAND puro, as tabelas novas Planejamento e PlanejamentoArea (com os
 * CHECKs delas e o RLS) e, em tabela antiga, a coluna anulável sem DEFAULT Atividade.planejamento_id, o índice não-único
 * (cliente_id, planejamento_id) e a FK ("cliente_id", "planejamento_id") → Planejamento ("cliente_id", "id"); a 75ª, depois
 * dos campos por tipo (D-PROD-274).
 */
const NOME_RF = '20261122100000_reforma_planejamento';
const NOVAS_RF = ['Planejamento', 'PlanejamentoArea'];
const DO_RF = '3dd03bb8d852888ae7f058ec6eb8c6304f93d3dcdb3f4e946d03413a5565c654';
/**
 * D-PROD-279 — o produto do implemento: EXPAND puro, só as 4 colunas anuláveis sem DEFAULT (e sem CHECK) na tabela antiga
 * TipoPatrimonial; nenhuma tabela nova; a 76ª, depois da reforma (D-PROD-276).
 */
const NOME_TIP = '20261124100000_tipo_implemento_produto';
/**
 * D-PROD-282 — o controle de lote por produto: CONTRACT condicionado e ADITIVO (a décima sétima), depois do produto do implemento
 * (D-PROD-282); a 77ª. Guarda pinada, as 5 instruções em tabela antiga (2 Sim/Não NOT NULL DEFAULT false, o CHECK e as 2
 * colunas anuláveis da camada) e, no resto, o índice não-único do FEFO.
 */
const NOME_LOTE = '20261124200000_estoque_controle_lote';
const GUARDA_LOTE = '98e741eef93fcd2931fdea5ae8838c24fd842b89e161df32a6e4b66621c588fc';
const ALTER_LOTE = Object.freeze([
  'ALTER TABLE "Produto" ADD COLUMN "controla_lote" BOOLEAN NOT NULL DEFAULT false',
  'ALTER TABLE "Produto" ADD COLUMN "controla_validade" BOOLEAN NOT NULL DEFAULT false',
  'ALTER TABLE "Produto" ADD CONSTRAINT "Produto_controla_validade_check" CHECK ("controla_validade" = false OR "controla_lote" = true)',
  'ALTER TABLE "EstoqueLoteNota" ADD COLUMN "lote_fabricante" VARCHAR(64)',
  'ALTER TABLE "EstoqueLoteNota" ADD COLUMN "data_validade" DATE',
]);
const CONTRACT_LOTE = {
  migration: NOME_LOTE, decisao: 'D-PROD-282', tabelas_removidas: [], constraints_alargadas: [],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['Produto.controla_lote', 'Produto.controla_validade', 'EstoqueLoteNota.lote_fabricante', 'EstoqueLoteNota.data_validade'],
  constraints_adicionadas: ['Produto.Produto_controla_validade_check'],
  ...VAZIOS_199,
};
/**
 * D-PROD-283 — o insumo por jato: EXPAND puro, só a coluna anulável sem DEFAULT (e sem CHECK) `jato` na tabela antiga
 * AtividadeApontamentoProduto; nenhuma tabela nova; a 78ª, depois do controle de lote (D-PROD-282).
 */
const NOME_JATO = '20261125100000_insumo_por_jato';
/**
 * D-PROD-288 — as unidades de conversão do produto: CONTRACT condicionado no formato CONVERSÃO sem DROP (a décima
 * oitava), depois do controle de lote (D-PROD-282); a 78ª. Guarda pinada, os 5 CHECKs de unidade recriados (alargados),
 * no resto a tabela nova "ProdutoUnidadeConversao" e as 2 colunas anuláveis da Formulação e, na cauda, a cópia pinada
 * (peso por saco → conversão SACO; consumo mínimo/máximo → formulação).
 */
const NOME_UNID = '20261125200000_produto_unidades_conversao';
/**
 * D-PROD-297 — o produto do implemento no próprio bem: EXPAND puro, 4 colunas anuláveis sem DEFAULT (e sem CHECK) na
 * tabela antiga BemPatrimonial; nenhuma tabela nova; a 80ª, depois das unidades de conversão (D-PROD-288).
 */
const NOME_BEMP = '20261126100000_bem_implemento_produto';
/**
 * D-PROD-310 — a quantidade numa unidade de conversão no cocho, na transferência e na atividade: EXPAND puro, 6 colunas
 * anuláveis sem DEFAULT (e sem CHECK) em 2 tabelas antigas (MovimentacaoEstoque e AtividadeApontamentoProduto); nenhuma
 * tabela nova; a 81ª, depois do produto do implemento no bem (D-PROD-297).
 */
const NOME_UCL = '20261126200000_unidade_convertida_lancamentos';
/**
 * D-PROD-315 — os índices da sincronização incremental: EXPAND puro, 5 CREATE INDEX não-únicos, tenant primeiro, em
 * tabelas antigas (Lote, PontoSuplementacao, LEITURACOCHO, SuplementacaoEvento e AuditLog); nenhuma tabela nem coluna;
 * a 82ª, depois da unidade convertida (D-PROD-310).
 */
const NOME_SII = '20261126300000_sincronizacao_incremental_indices';
/** D-PROD-323: a mistura no implemento (EXPAND), a 83ª, depois dos índices da sincronização (D-PROD-315). */
const NOME_DM = '20261127100000_diario_maquina';
/** D-PROD-371: o estoque na unidade do cadastro (CONTRACT, os 6 CHECKs de unidade alargados), a 84ª, depois do diário da máquina. */
const NOME_EUC = '20261127200000_estoque_unidade_cadastro';
const GUARDA_EUC = '8d78338bcd424a644f78ea2a2bc2e506a71af7c57b23c87cf60271224b7a9af7';
const CONTRACT_EUC = {
  migration: NOME_EUC, decisao: 'D-PROD-371', tabelas_removidas: [],
  constraints_alargadas: ['ProdutoUnidadeConversao.ProdutoUnidadeConversao_sigla_check', 'EntradaEstoqueItem.EntradaEstoqueItem_unidade_check',
    'SaidaEstoqueItem.SaidaEstoqueItem_unidade_check', 'AjusteEstoqueItem.AjusteEstoqueItem_unidade_check',
    'OperacaoFinanceiraItem.OperacaoFinanceiraItem_forma_check', 'AtividadeApontamentoProduto.AtividadeApontamentoProduto_valores_check'],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
/**
 * D-PROD-383: o domínio das atividades sai (CONTRACT, formato `drop_no_fim` como a D-PROD-208), a 85ª, depois do estoque
 * na unidade do cadastro. Depois da guarda, as 7 instruções pinadas em AbastecimentoBem (o CHECK, as 2 FKs para as tabelas
 * que saem, os 2 índices e as 2 colunas) e, por último, os 16 DROP TABLE, filhas antes das mães. Sem resto.
 */
const NOME_RA = '20261128100000_remover_atividades';
const GUARDA_RA = 'ca4075a5b4e6fa90b0c17ae3d66135b0cabe06773aebf38e80d2ab6b899dfa53';
const DROP_RA = ['AtividadePlantio', 'AtividadeApontamentoProdutoConsumoLote', 'AtividadeApontamentoMaquina', 'AtividadeApontamentoMaoObra',
  'AtividadeApontamentoServico', 'AtividadeMisturaItem', 'AtividadeMisturaMovimento', 'PlanejamentoArea', 'AtividadeApontamentoProduto', 'Servico',
  'AtividadeMistura', 'AtividadeApontamento', 'AtividadeArea', 'Atividade', 'TipoAtividade', 'Planejamento'];
const ALTER_RA = [
  'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_atividade_check"',
  'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_apontamento_fkey"',
  'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_atividade_fkey"',
  'DROP INDEX "AbastecimentoBem_apontamento_idx"',
  'DROP INDEX "AbastecimentoBem_atividade_idx"',
  'ALTER TABLE "AbastecimentoBem" DROP COLUMN "apontamento_id"',
  'ALTER TABLE "AbastecimentoBem" DROP COLUMN "atividade_id"',
];
const CONTRACT_RA = {
  migration: NOME_RA, decisao: 'D-PROD-383', tabelas_removidas: DROP_RA, constraints_alargadas: [],
  colunas_removidas: ['AbastecimentoBem.apontamento_id', 'AbastecimentoBem.atividade_id'],
  constraints_removidas: ['AbastecimentoBem.AbastecimentoBem_atividade_check', 'AbastecimentoBem.AbastecimentoBem_apontamento_fkey', 'AbastecimentoBem.AbastecimentoBem_atividade_fkey'],
  indices_removidos: ['AbastecimentoBem_apontamento_idx', 'AbastecimentoBem_atividade_idx'],
  tabelas_renomeadas: [], nomes_renomeados: [], colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
/**
 * D-PROD-392 — as tarefas no padrão de campo (fatia 2): EXPAND puro, a 86ª, depois do domínio das atividades
 * (D-PROD-383). 3 tabelas novas com RLS (TarefaResponsavel, ComentarioTarefa e AnexoTarefa) e 5 colunas anuláveis sem
 * DEFAULT em tabelas antigas (LancamentoTarefa e HistoricoLancamentoTarefa); nenhum DROP, ALTER COLUMN ou DML.
 */
const NOME_TPC = '20261130200000_tarefas_padrao_campo';
const NOVAS_TPC = ['AnexoTarefa', 'ComentarioTarefa', 'TarefaResponsavel'];
const COLUNAS_TPC = ['HistoricoLancamentoTarefa.autor_id', 'HistoricoLancamentoTarefa.autor_nome', 'LancamentoTarefa.em_andamento_desde', 'LancamentoTarefa.hora_prevista', 'LancamentoTarefa.trabalhado_segundos'];
const DO_TPC = '5b97dc7ca6130629045022fa63afdcaea3a49152fbbd8b64885370ce9306246c';
/** D-PROD-396: as linhas da entrada de animais (EXPAND: CADANIMAISLINHA + 8 colunas anuláveis no Lote), a 87ª, depois das tarefas no padrão de campo (D-PROD-392). */
const NOME_EA = '20261201100000_entrada_animais_linhas';
/**
 * D-PROD-400: o modelo pasto × categoria do rebanho (etapa 3A), EXPAND puro, a 88ª, depois das linhas da entrada de
 * animais (D-PROD-396). 3 tabelas novas com RLS (a migração por fazenda e a volta), 7 colunas anuláveis sem DEFAULT em
 * tabelas antigas — entre elas a primeira DATE aceita pelo caminho EXPAND — e 3 índices não únicos nelas.
 */
const NOME_RMPC = '20261202100000_rebanho_modelo_pasto_categoria';
const NOVAS_RMPC = ['RebanhoMigracaoItem', 'RebanhoMigracaoModelo', 'RebanhoPosicaoMigrada'];
const COLUNAS_RMPC = ['Lote.nascimento_evento_id', 'PartidaRebanho.origem_id', 'PosicaoRebanho.identificador_desde', 'RebanhoLedgerAtivacao.modelo', 'RebanhoLedgerAtivacao.modelo_ativado_em', 'RebanhoLedgerAtivacao.modelo_ativado_por_usuario_id'];
const DO_RMPC = 'd7a1ba418a768c7d3f9c26b8b5824cefbed096b5c8f5bc1a56045a9fbeeaa335';
/**
 * D-PROD-411: o CONTRACT da etapa 3B-2 do rebanho (CADANIMAIS e limpeza do banco), a 89ª, depois do modelo pasto ×
 * categoria (D-PROD-400). Formato de sempre, sem resto: a guarda, os 3 DROP TABLE do rastreio da migração e as 37
 * instruções pinadas.
 */
const NOME_CAD = '20261203100000_rebanho_cadanimais_contract';
const DROP_CAD = ['RebanhoMigracaoItem', 'RebanhoPosicaoMigrada', 'RebanhoMigracaoModelo'];
const CONTRACT_CAD = {
  migration: NOME_CAD, decisao: 'D-PROD-411', tabelas_removidas: DROP_CAD, constraints_alargadas: [],
  colunas_removidas: ['PosicaoRebanho.lote_entrada_id', 'PosicaoRebanho.linhagem', 'PosicaoRebanho.numero_lote', 'CADANIMAIS.quantidade_entrada',
    'CADANIMAIS.categoria_entrada', 'CADANIMAIS.categoria_manejo_entrada_id', 'CADANIMAIS.categoria_manejo_entrada_nome', 'CADANIMAIS.peso_entrada_kg',
    'CADANIMAIS.idade_media_meses', 'CADANIMAIS.raca_predominante'],
  constraints_removidas: ['PosicaoRebanho.PosicaoRebanho_cliente_id_lote_entrada_id_fkey'],
  indices_removidos: ['PosicaoRebanho_cliente_id_lote_entrada_id_idx'],
  tabelas_renomeadas: ['Lote→CADANIMAIS'],
  nomes_renomeados: ['Lote_pkey→CADANIMAIS_pkey', 'Lote_cliente_id_fkey→CADANIMAIS_cliente_id_fkey', 'Lote_cliente_id_setor_id_fkey→CADANIMAIS_cliente_id_setor_id_fkey',
    'Lote_cliente_id_area_entrada_id_fkey→CADANIMAIS_cliente_id_area_entrada_id_fkey', 'Lote_cliente_id_area_atual_id_fkey→CADANIMAIS_cliente_id_area_atual_id_fkey',
    'Lote_cliente_id_id_key→CADANIMAIS_cliente_id_id_key', 'Lote_cliente_id_numero_lote_key→CADANIMAIS_cliente_id_numero_lote_key',
    'Lote_cliente_id_empresa_id_idx→CADANIMAIS_cliente_id_empresa_id_idx', 'Lote_cliente_id_setor_id_idx→CADANIMAIS_cliente_id_setor_id_idx',
    'Lote_cliente_id_area_atual_id_idx→CADANIMAIS_cliente_id_area_atual_id_idx', 'Lote_cliente_id_status_idx→CADANIMAIS_cliente_id_status_idx',
    'Lote_cliente_id_nome_idx→CADANIMAIS_cliente_id_nome_idx', 'Lote_cliente_id_updatedAt_id_idx→CADANIMAIS_cliente_id_updatedAt_id_idx',
    'Lote_cliente_nascimento_evento_idx→CADANIMAIS_cliente_nascimento_evento_idx'],
  colunas_adicionadas: [],
  constraints_adicionadas: ['PartidaRebanho.PartidaRebanho_cliente_id_empresa_id_origem_id_fkey', 'RebanhoLedgerAtivacao.RebanhoLedgerAtivacao_modelo_valido'],
  conversoes: [],
};
/**
 * D-PROD-413: o CONTRACT da etapa 3C do rebanho (o saldo e o nome saem do cabeçalho da entrada), a 90ª, depois do
 * CONTRACT da etapa 3B-2 (D-PROD-411). Formato de sempre, sem DROP TABLE e sem resto: a guarda e as 15 instruções
 * pinadas (a ativação das fazendas vazias, a FK, os 3 índices e as 10 colunas).
 */
const NOME_CAB = '20261204100000_rebanho_cadanimais_cabecalho_contract';
const COLUNAS_CAB = ['nome', 'quantidade_cabecas', 'categoria', 'categoria_manejo_id', 'categoria_manejo_nome', 'sexo', 'peso_medio_kg', 'area_atual_id', 'area_atual_nome', 'status'];
const CONTRACT_CAB = {
  migration: NOME_CAB, decisao: 'D-PROD-413', tabelas_removidas: [], constraints_alargadas: [],
  colunas_removidas: [...COLUNAS_CAB.map((c) => `CADANIMAIS.${c}`), 'LancamentoTarefa.lote_id', 'LancamentoTarefa.lote_nome'],
  constraints_removidas: ['CADANIMAIS.CADANIMAIS_cliente_id_area_atual_id_fkey', 'LancamentoTarefa.LancamentoTarefa_cliente_id_lote_id_fkey'],
  indices_removidos: ['CADANIMAIS_cliente_id_area_atual_id_idx', 'CADANIMAIS_cliente_id_status_idx', 'CADANIMAIS_cliente_id_nome_idx', 'LancamentoTarefa_cliente_id_lote_id_idx'],
  tabelas_renomeadas: [], nomes_renomeados: [], colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
/**
 * D-PROD-415: o CONTRACT da etapa 3D do rebanho (os nomes do plano nas colunas da entrada de animais), a 91ª, depois do
 * CONTRACT da etapa 3C (D-PROD-413). Formato de sempre, sem DROP e sem resto: a guarda e as 6 instruções pinadas (os 4
 * RENAME COLUMN, o RENAME do índice único e o da FK). Nada é apagado.
 */
const NOME_REN = '20261205100000_rebanho_cadanimais_renomes_contract';
/**
 * D-PROD-437 (cocho, fatia 1): a leitura de cocho com a sobra, EXPAND puro, a 92ª, depois do CONTRACT da etapa 3D
 * (D-PROD-415). 5 colunas anuláveis, sem DEFAULT, na LEITURACOCHO; nenhuma tabela nova, ALTER COLUMN, CHECK, DROP ou DML.
 */
const NOME_LCS = '20261206100000_leitura_cocho_sobra';
const COLUNAS_LCS = ['LEITURACOCHO.cocho_precisa', 'LEITURACOCHO.desvio_percentual', 'LEITURACOCHO.motivo_desvio', 'LEITURACOCHO.sobra_esperada_kg', 'LEITURACOCHO.sobra_estimada_kg'];
/**
 * D-PROD-438 (cocho, fatia 2): o fator de consumo do grupo, EXPAND puro, a 93ª, depois da leitura de cocho com a sobra
 * (D-PROD-437). 1 coluna anulável, sem DEFAULT, na PosicaoRebanho; nenhuma tabela nova, ALTER COLUMN, CHECK, DROP ou DML.
 */
const NOME_FCN = '20261207100000_posicao_rebanho_fator_consumo';
/**
 * ATIVIDADES-A (Tipo de atividade): EXPAND puro, a 94ª, depois do fator de consumo (D-PROD-438) e antes do CONTRACT do
 * acesso da leitura de cocho (D-PROD-442). A tabela nova TipoAtividade (recomeço depois da D-PROD-383) com RLS e 3 CHECKs
 * nela; no TipoTarefa, 2 colunas anuláveis sem DEFAULT, o índice não único e a FK composta para a tabela nova. Nenhum
 * ALTER COLUMN, CHECK em tabela antiga, DROP ou DML.
 */
const NOME_TAC = '20261208100000_tipo_atividade_cadastro';
/**
 * D-PROD-442 (cocho, fatia 5b): o CONTRACT da coluna "acesso" da leitura de cocho, a 95ª (o tipo de atividade, ATIVIDADES-A, é a 94ª), depois do fator de consumo do
 * grupo (D-PROD-438). Formato de sempre, sem DROP TABLE e sem resto: a guarda e as 2 instruções pinadas (o DROP do CHECK
 * do acesso e o DROP da coluna). Nada é criado.
 */
const NOME_LCA = '20261209100000_leitura_cocho_acesso_contract';
const CONTRACT_LCA = {
  migration: NOME_LCA, decisao: 'D-PROD-442', tabelas_removidas: [], constraints_alargadas: [],
  colunas_removidas: ['LEITURACOCHO.acesso'], constraints_removidas: ['LEITURACOCHO.LEITURACOCHO_acesso_check'], indices_removidos: [],
  tabelas_renomeadas: [], nomes_renomeados: [], colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
/**
 * MAIKE-UA-FORRAGEM (a UA da fazenda e a forragem em kg de MS): EXPAND puro, a 96ª, depois do CONTRACT do acesso da
 * leitura de cocho (D-PROD-442). 16 colunas anuláveis, sem DEFAULT, em 3 tabelas antigas: na Empresa, o modelo da UA e
 * o % do peso vivo; na CADCATEGORIA, a UA por cabeça; na CADCULTURAS, os kg de MS por cm e o crescimento de cada mês.
 * Nenhuma tabela nova, ALTER COLUMN, CHECK, DROP ou DML.
 */
const NOME_UAF = '20261210100000_ua_forragem';
/**
 * ATIVIDADES-B (Modelo de processo): EXPAND puro, a 97ª, depois da UA e da forragem (MAIKE-UA-FORRAGEM): as 2 tabelas
 * novas ModeloProcesso e ModeloProcessoEtapa, com RLS, índices tenant-first e 4 CHECKs; nenhuma tabela antiga muda.
 * A decisão fica fora do arquivo (renumerar não muda o checksum).
 */
const NOME_MPC = '20261211100000_modelo_processo_cadastro';
/**
 * ATIVIDADES-C (Processo na área): EXPAND puro, a 98ª, depois do modelo de processo (ATIVIDADES-B): as 2 tabelas novas
 * ProcessoArea e ProcessoAreaEtapa, com RLS, índices tenant-first, o índice único PARCIAL (1 processo ABERTO por área) e
 * 3 CHECKs; nenhuma tabela antiga muda. A decisão fica fora do arquivo (renumerar não muda o checksum).
 */
const NOME_PA = '20261212100000_processo_area';
/**
 * ATIVIDADES-D (Lançar a etapa): EXPAND puro, a 99ª, depois do processo na área (ATIVIDADES-C): 3 colunas novas na
 * ProcessoAreaEtapa (situacao, data_conclusao e motivo_pulo) e a tabela nova ApontamentoAtividade, com RLS, índices
 * tenant-first e 1 CHECK nela; nenhuma coluna antiga muda. A decisão fica fora do arquivo (renumerar não muda o checksum).
 * O nome ApontamentoAtividade já existiu (D-PROD-190) e saiu com a D-PROD-200; o bloco DO do RLS é o mesmo corpo pinado.
 */
const NOME_AA = '20261213100000_apontamento_atividade';
/**
 * ATIVIDADES-E1 (Produtos na atividade): EXPAND puro, a 100ª, depois do lançamento da etapa (ATIVIDADES-D): 3 tabelas
 * novas (ModeloProcessoEtapaProduto, ProcessoAreaEtapaProduto e ApontamentoAtividadeProduto), com RLS, índices
 * tenant-first e 3 CHECKs nelas, e 1 coluna nova anulável em tabela antiga (ApontamentoAtividade.excluido_em).
 */
const NOME_E1 = '20261214100000_atividades_produtos';
/**
 * ATIVIDADES-E2 (Máquina e mão de obra no lançamento): EXPAND puro, a 101ª, depois dos produtos na atividade
 * (ATIVIDADES-E1): 2 tabelas novas (ApontamentoAtividadeMaquina e ApontamentoAtividadeMaoObra), com RLS, índices
 * tenant-first e 4 CHECKs nelas; nenhuma coluna em tabela antiga.
 */
const NOME_E2 = '20261215100000_atividades_maquina_mao_de_obra';
/**
 * MAIKE-SITUACAO-CAPIM (o crescimento do capim por situação): EXPAND puro, a 102ª, depois da máquina e da mão de obra
 * no lançamento (ATIVIDADES-E2): 3 colunas anuláveis no CADCULTURAS (crescimento_aguas, crescimento_transicao e
 * crescimento_seca).
 */
const NOME_CS = '20261216100000_cultura_situacao';
/**
 * MAIKE-EXCLUIR-CONTA (exclusão de conta e de organização, D-PROD-512): EXPAND puro, a 103ª, depois do crescimento do
 * capim por situação (MAIKE-SITUACAO-CAPIM): 2 colunas anuláveis, uma em cada tabela antiga ("Usuario"."excluido_em" e
 * "Cliente"."excluido_em"); nenhuma tabela nova.
 */
const NOME_EC = '20261217100000_excluir_conta';

/**
 * MAIKE-DONO-ORGANIZACAO (o dono da organização): EXPAND puro, a 104ª, depois da exclusão de conta: 1 coluna anulável,
 * sem DEFAULT e sem FK, na tabela antiga ("Cliente"."dono_usuario_id"); nenhuma tabela nova.
 */
const NOME_DO = '20261217200000_dono_organizacao';
/**
 * MAIKE-ID-GLOBAL (o número de cada lançamento por organização): EXPAND puro, a 105ª, depois do dono da organização:
 * 1 tabela nova, "registro_global", com RLS, 2 uniques e 1 índice tenant-first e 1 CHECK; FKs para o Cliente e,
 * composta pelo tenant, para o Usuario. Nenhuma tabela antiga muda.
 */
const NOME_RG = '20261218100000_registro_global';
const DO_RG = 'a8dfa2a7cb8bb81da8990a1477e060edb3f1c7a97ed1d766d4e87db1627fd836';
/**
 * D-PROD-531 (o lançamento AVULSO de atividade): CONTRACT aditiva, a 106ª, depois do ID Global, e a vigésima quinta
 * CONTRACT: a etapa e a quantidade do apontamento anuláveis, 4 colunas anuláveis (pasto e tipo), 2 FKs compostas para
 * tabelas antigas e o CHECK etapa OU (pasto + tipo); no resto, os 2 índices. Nada sai, nada muda de nome ou de valor.
 */
const NOME_AVU = '20261219100000_atividades_avulsa';
const CONTRACT_AVU = {
  migration: NOME_AVU, decisao: 'D-PROD-531', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['ApontamentoAtividade.area_id', 'ApontamentoAtividade.area_nome', 'ApontamentoAtividade.tipo_atividade_id', 'ApontamentoAtividade.tipo_atividade_nome'],
  constraints_adicionadas: ['ApontamentoAtividade.ApontamentoAtividade_cliente_id_area_id_fkey', 'ApontamentoAtividade.ApontamentoAtividade_cliente_id_tipo_atividade_id_fkey', 'ApontamentoAtividade.ApontamentoAtividade_etapa_ou_avulso_check'],
  conversoes: [],
};
/**
 * D-PROD-552 (o custo unitário do estoque com 8 casas): CONTRACT que só alarga, a 107ª, depois do lançamento avulso, e a
 * vigésima sexta CONTRACT: as 10 colunas de custo unitário do estoque de DECIMAL(14,4) para DECIMAL(18,8). Nada sai, nada
 * muda de nome, de obrigatoriedade ou de valor; nenhuma coluna nova.
 */
const NOME_CCO = '20261220100000_estoque_custo_oito_casas';
const CONTRACT_CCO = {
  migration: NOME_CCO, decisao: 'D-PROD-552', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
/**
 * D-PROD-560 (o lançamento "Sem áreas" num centro de custo e a máquina sem horas): CONTRACT aditiva, a 108ª, depois do
 * custo com 8 casas, e a vigésima sétima CONTRACT: 2 colunas anuláveis e a FK do centro de custo no apontamento, o CHECK
 * etapa OU avulso recriado, as 3 leituras da máquina anuláveis e o CHECK das leituras recriado. Nada sai, nada muda de
 * nome ou de valor.
 */
const NOME_ASA = '20261221100000_atividades_sem_areas';
const CONTRACT_ASA = {
  migration: NOME_ASA, decisao: 'D-PROD-560', tabelas_removidas: [],
  constraints_alargadas: ['ApontamentoAtividade.ApontamentoAtividade_etapa_ou_avulso_check', 'ApontamentoAtividadeMaquina.ApontamentoAtividadeMaquina_leitura_check'],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['ApontamentoAtividade.centro_custo_id', 'ApontamentoAtividade.centro_custo_nome'],
  constraints_adicionadas: ['ApontamentoAtividade.ApontamentoAtividade_cliente_id_empresa_id_centro_custo_id_fkey'], conversoes: [],
};
/**
 * D-PROD-574 (o mesmo produto no mesmo depósito em várias linhas da entrada e da saída): CONTRACT que só afrouxa, a 109ª,
 * depois do lançamento sem áreas, e a vigésima oitava CONTRACT: saem os 2 índices únicos do par (o parcial da linha
 * vigente da entrada e o da saída). Nada mais sai, nada muda de nome ou de valor; o índice do ajuste fica.
 */
const NOME_ELR = '20261223100000_estoque_linhas_repetidas';
const CONTRACT_ELR = {
  migration: NOME_ELR, decisao: 'D-PROD-574', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: ['EntradaEstoqueItem_par_vigente_key', 'SaidaEstoqueItem_par_key'], tabelas_renomeadas: [],
  nomes_renomeados: [], colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
/**
 * D-PROD-575 (MAIKE-REBANHO-LOTES-01): EXPAND puro, a 111ª, depois do rateio de despesas (D-PROD-576):
 * tabela nova LoteOperacional (com RLS) + 3 colunas anuláveis (PosicaoRebanho.lote_operacional_id,
 * CADANIMAIS.lote_operacional_id e Empresa.visualizacao_rebanho).
 */
const NOME_LOTE_OP = '20261225100000_lote_operacional_independente';
/**
 * D-PROD-576 (rateio de despesas na entrada de estoque): EXPAND puro, a 110ª, depois do produto repetido e antes do lote
 * operacional (D-PROD-575): 1 tabela nova, "EntradaEstoqueDespesa", com RLS, e 1 coluna anulável em tabela antiga
 * ("EntradaEstoqueItem"."custo_despesas").
 */
const NOME_EED = '20261224100000_estoque_entrada_despesas';
const DO_EED = 'ae31de9c1c5f3a4bff0adb9ef10410ea333651bade3fb343a5da0ba86c2d414b';
/**
 * D-PROD-578 (ponto de reposição por depósito): EXPAND puro, a 112ª, depois do lote operacional (D-PROD-575): 1 tabela
 * nova, "ProdutoReposicaoLocal", com RLS; nenhuma coluna em tabela antiga.
 */
const NOME_ERL = '20261226100000_estoque_reposicao_local';
const DO_ERL = '5cc663ff521789068ff414f635d0ce5ae7ce53e389b576f78afe40864a5ea9fb';
/**
 * D-PROD-591 (automações do MAK IA): EXPAND puro, a 113ª, depois da reposição por depósito (D-PROD-578): 2 tabelas
 * novas, "Automacao" e "AvisoInterno", com RLS; nenhuma coluna em tabela antiga.
 */
const NOME_MAK = '20261227100000_mak_automacoes';
const DO_MAK = 'fa96e0673d845c36f0eeecf3b2f1e4923c315be7d4159045d9818ba7d4d891fd';
/**
 * D-PROD-592 (base de conhecimento do MAK IA): EXPAND puro, a 114ª, depois das automações (D-PROD-591): 2 tabelas
 * novas, "DocumentoConhecimento" e "MemoriaAssistente", com RLS; nenhuma coluna em tabela antiga.
 */
const NOME_MCO = '20261228100000_mak_conhecimento';
const DO_MCO = '21bdda28286c1f2dd0dc12bf7abdcb60216ba7c4b2c882a935b90ea9ed760a08';
/**
 * D-PROD-608 (máquinas do serviço): CONTRACT aditiva, a 115ª, depois da base de conhecimento do MAK IA (D-PROD-592), e a
 * vigésima nona CONTRACT: pinadas em tabela antiga, as 7 colunas anuláveis (o operador no lançamento e, na máquina do
 * lançamento, o operador, o serviço e a área feita), uma por instrução, as 3 FKs para tabelas antigas (o parceiro e o
 * tipo de atividade) e o CHECK da área feita; no resto, pela allowlist EXPAND, 4 tabelas novas, "MaquinaServico",
 * "DiarioMaquina", "DiarioMaquinaProduto" e "ServicoConcluido", com RLS, e os 3 índices não-únicos em tabela antiga.
 * Nada sai, nada muda de nome ou de valor.
 */
const NOME_MQS = '20261229100000_maquinas_do_servico';
const DO_MQS = 'b34196e0c4927b8bbd15ccea3afee73f8caefc68b224a105faa62a40622d9cef';
/**
 * D-PROD-623 (conversa do MAK IA guardada no servidor): EXPAND puro, a 116ª, depois das máquinas do serviço
 * (D-PROD-608): 1 tabela nova, "ConversaAssistente", com RLS; nenhuma coluna em tabela antiga.
 */
const NOME_MCV = '20261230100000_mak_conversa';
const DO_MCV = 'ac0aa69edf193dbde0a8f1a4cd56df39a6e0c275f5addf7fe21e3f979be46006';
/**
 * D-PROD-627 (vigência dos POPs do MAK IA, P4): EXPAND puro, a 117ª, depois da conversa do MAK IA (D-PROD-623): 7
 * colunas anuláveis em "DocumentoConhecimento"; nenhuma tabela nova.
 */
const NOME_PPV = '20261231100000_mak_pops_vigencia';
/**
 * D-PROD-629 (tarefas longas do MAK IA, P6): EXPAND puro, a 118ª, depois da vigência dos POPs (D-PROD-627): tabela nova
 * "TarefaAssistente" com RLS; nenhuma coluna em tabela antiga.
 */
const NOME_MKT = '20270101100000_mak_tarefas';
/**
 * D-PROD-644 (manutenção do bem): EXPAND puro, a 119ª, depois das tarefas longas do MAK IA (D-PROD-629): 3 tabelas novas,
 * "PlanoManutencaoBem", "ManutencaoBem" e "ManutencaoBemItem", com RLS; 5 colunas anuláveis em tabelas antigas
 * ("DiarioMaquina" e "DiarioMaquinaProduto") e 1 índice não único.
 */
const NOME_MBM = '20270103100000_manutencao_bem';
/**
 * D-PROD-672 (Estoque × Financeiro, etapa 03): duas EXPAND da mesma release, de nome posterior à manutenção do bem — a do
 * Financeiro (valores da aquisição na Central) e a do Estoque (desconto e acréscimo na entrada: 12 colunas anuláveis em
 * "EntradaEstoqueItem" e "EntradaEstoque", sem tabela nova, índice nem CHECK).
 */
const NOME_FVA = '20270104100000_financeiro_valores_aquisicao';
const NOME_EEA = '20270104110000_estoque_entrada_ajustes';
/**
 * D-PROD-671 (Estoque × Financeiro, etapa 05): EXPAND de nome posterior aos ajustes da entrada — vínculos entre o
 * documento do Estoque e o lançamento da Central (6 colunas anuláveis em "OperacaoFinanceira", "EntradaEstoque" e
 * "SaidaEstoque" e 4 índices não únicos; sem tabela nova, UNIQUE, CHECK nem FK).
 */
const NOME_EFV = '20270105100000_estoque_financeiro_vinculos';
/**
 * D-PROD-673 (Estoque × Financeiro, etapa 06): EXPAND de nome posterior aos vínculos — lote do fabricante e validade na
 * linha do lançamento da Central (2 colunas anuláveis em "OperacaoFinanceiraItem"; sem índice, tabela nova, UNIQUE,
 * CHECK nem FK).
 */
const NOME_FIL = '20270106100000_financeiro_item_lote';
/**
 * D-PROD-679 (os custos de máquina com 4 casas): CONTRACT que só alarga, a 124ª, depois do lote na linha do lançamento,
 * e a trigésima CONTRACT: as 3 colunas de custo de máquina ("DiarioMaquina".custo, "ManutencaoBem".valor_mao_de_obra e
 * valor_terceiro) de DECIMAL(14,2) para DECIMAL(16,4). Nada sai, nada muda de nome, de obrigatoriedade ou de valor;
 * nenhuma coluna nova. Formato da D-PROD-552.
 */
const NOME_CMQ = '20270107100000_custos_maquina_quatro_casas';
const CONTRACT_CMQ = {
  migration: NOME_CMQ, decisao: 'D-PROD-679', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
/**
 * D-PROD-703 (engenharia): CONTRACT aditiva de nome posterior aos custos de máquina — o bloco pinado das permissões da trilha (a 1ª
 * instrução), 5 índices NÃO únicos, tenant primeiro, em 5 tabelas antigas e 6 colunas anuláveis (4 na AuditLog, 2 no plano de manutenção).
 */
const NOME_IVO = '20270107110000_rastreabilidade_e_indices';
/** D-PROD-730 (lixeira): EXPAND de nome posterior à rastreabilidade — uma tabela nova, vazia. */
const NOME_LIX = '20270108100000_lixeira';
/** D-PROD-760 (abastecimento único): CONTRACT aditiva de nome posterior à lixeira — só em "AbastecimentoBem". */
const NOME_ABU = '20270109100000_abastecimento_unico';
/** D-PROD-731 e D-PROD-740 (automações com condição e a base de definições): CONTRACT aditiva de nome posterior ao abastecimento único. */
const NOME_ACC = '20270125100000_automacoes_com_condicao';
/** D-PROD-741 (registros do MAK Studio): EXPAND; referencia as definições, que vieram com as automações — quatro tabelas novas, vazias. */
const NOME_STR = '20270201100000_studio_registros';
/** D-PROD-755 e D-PROD-756 (documentos e canais do MAK IA): EXPAND — seis tabelas novas, vazias. */
const NOME_DCN = '20270202100000_mak_documentos_e_canais';
/** D-PROD-748 (campos a mais nos cadastros): EXPAND — uma coluna anulável em cinco tabelas. */
const NOME_CEX = '20270203100000_campos_extras_nos_cadastros';
/** D-PROD-817 (comentários e visões guardadas do MAK Studio): EXPAND, as duas de nome mais recente — uma tabela nova, vazia, em cada. */
const NOME_COM = '20270204100000_studio_comentarios';
const NOME_VIS = '20270204110000_studio_visoes';
/** D-PROD-818 (PDF e planilha num campo do MAK Studio): CONTRACT que só alarga ou acrescenta, de nome anterior ao do efeito de verdade. */
const NOME_DOC = '20270204120000_studio_documentos';
/** D-PROD-869 (o efeito de verdade marcado no MAK Studio): CONTRACT que só alarga ou acrescenta, de nome anterior ao do responsável pela manutenção. */
const NOME_EFE = '20270204130000_studio_efeito_real';
/** D-PROD-870 (o usuário responsável pela manutenção): CONTRACT que só alarga ou acrescenta, a de nome mais recente. */
const NOME_RES = '20270204140000_manutencao_responsavel';
/** D-PROD-875 (campos a mais nos lançamentos): EXPAND, as três de nome mais recente — uma coluna anulável em uma tabela, cada uma. */
const NOME_XAB = '20270205100000_campos_extras_no_abastecimento';
const NOME_XAT = '20270205110000_campos_extras_na_atividade';
const NOME_XAN = '20270205120000_campos_extras_na_entrada_de_animais';
/** D-PROD-732 e D-PROD-733 (relatórios e importador): EXPAND de nome posterior às automações — quatro tabelas novas, vazias. */
const NOME_REL = '20270130100000_relatorios_e_importador';
const CONTRACT_RES = {
  migration: NOME_RES, decisao: 'D-PROD-870', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [], colunas_adicionadas: ['ManutencaoBem.responsavel_usuario_id'],
  constraints_adicionadas: ['ManutencaoBem.ManutencaoBem_cliente_id_responsavel_usuario_id_fkey'], conversoes: [],
};
const CONTRACT_EFE = {
  migration: NOME_EFE, decisao: 'D-PROD-869', tabelas_removidas: [], constraints_alargadas: ['RegistroStudioEfeito.RegistroStudioEfeito_estado_check'], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [], colunas_adicionadas: ['RegistroStudioEfeito.destino_id', 'RegistroStudioEfeito.destino_numero'], constraints_adicionadas: [], conversoes: [],
};
const CONTRACT_DOC = {
  migration: NOME_DOC, decisao: 'D-PROD-818', tabelas_removidas: [], constraints_alargadas: ['RegistroStudioArquivo.RegistroStudioArquivo_foto_check'], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [], colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
const CONTRACT_ACC = {
  migration: NOME_ACC, decisao: 'D-PROD-731', tabelas_removidas: [], constraints_alargadas: ['Automacao.Automacao_acao_check'], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: [
    'Automacao.definicao_id', 'Automacao.definicao_versao', 'Automacao.falhas', 'Automacao.situacoes', 'AvisoInterno.campos',
    'AvisoInterno.categoria', 'AvisoInterno.dados', 'AvisoInterno.destinatarios', 'AvisoInterno.fonte', 'AvisoInterno.prioridade',
    'AvisoInterno.registro_id', 'AvisoInterno.registro_tipo', 'AvisoInterno.resolvido_em', 'AvisoInterno.situacoes',
  ],
  constraints_adicionadas: ['Automacao.Automacao_regra_check', 'AvisoInterno.AvisoInterno_prioridade_check'],
  conversoes: [],
};
const CONTRACT_ABU = {
  migration: NOME_ABU, decisao: 'D-PROD-760', tabelas_removidas: [], constraints_alargadas: ['AbastecimentoBem.AbastecimentoBem_medidor_check'], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: ['maquina_servico_id', 'servico_id', 'responsavel_id', 'responsavel_nome', 'setor_id', 'setor_nome', 'area_id', 'area_nome', 'versao_de_id'].map((x) => `AbastecimentoBem.${x}`),
  constraints_adicionadas: ['vinculos_check', 'maquina_servico_fkey', 'servico_fkey', 'responsavel_fkey', 'setor_fkey', 'area_fkey', 'versao_de_fkey'].map((x) => `AbastecimentoBem.AbastecimentoBem_${x}`),
  conversoes: [],
};
const CONTRACT_IVO = {
  migration: NOME_IVO, decisao: 'D-PROD-703', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
const CONTRACT_MQS = {
  migration: NOME_MQS, decisao: 'D-PROD-608', tabelas_removidas: [], constraints_alargadas: [], colunas_removidas: [],
  constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: [
    'ApontamentoAtividade.operador_id', 'ApontamentoAtividade.operador_nome', 'ApontamentoAtividadeMaquina.operador_id',
    'ApontamentoAtividadeMaquina.operador_nome', 'ApontamentoAtividadeMaquina.servico_tipo_id', 'ApontamentoAtividadeMaquina.servico_nome',
    'ApontamentoAtividadeMaquina.area_feita',
  ],
  constraints_adicionadas: [
    'ApontamentoAtividade.ApontamentoAtividade_cliente_id_operador_id_fkey', 'ApontamentoAtividadeMaquina.ApontamentoAtividadeMaquina_cliente_id_operador_id_fkey',
    'ApontamentoAtividadeMaquina.ApontamentoAtividadeMaquina_cliente_id_servico_tipo_id_fkey', 'ApontamentoAtividadeMaquina.ApontamentoAtividadeMaquina_area_feita_check',
  ],
  conversoes: [],
};
const COLUNAS_UAF = [
  'CADCATEGORIA.ua_cabeca', 'CADCULTURAS.crescimento_abr', 'CADCULTURAS.crescimento_ago', 'CADCULTURAS.crescimento_dez', 'CADCULTURAS.crescimento_fev',
  'CADCULTURAS.crescimento_jan', 'CADCULTURAS.crescimento_jul', 'CADCULTURAS.crescimento_jun', 'CADCULTURAS.crescimento_mai', 'CADCULTURAS.crescimento_mar',
  'CADCULTURAS.crescimento_nov', 'CADCULTURAS.crescimento_out', 'CADCULTURAS.crescimento_set', 'CADCULTURAS.kg_ms_por_cm', 'Empresa.ua_modelo', 'Empresa.ua_percentual_pv',
];
const RENOMES_REN = [['numero_lote', 'numero_entrada'], ['motivo_entrada', 'tipo'], ['area_entrada_id', 'area_destino_id'], ['area_entrada_nome', 'area_destino_nome']];
const CONTRACT_REN = {
  migration: NOME_REN, decisao: 'D-PROD-415', tabelas_removidas: [], constraints_alargadas: [],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [],
  nomes_renomeados: ['CADANIMAIS_cliente_id_numero_lote_key→CADANIMAIS_cliente_id_numero_entrada_key', 'CADANIMAIS_cliente_id_area_entrada_id_fkey→CADANIMAIS_cliente_id_area_destino_id_fkey'],
  colunas_adicionadas: [], constraints_adicionadas: [], conversoes: [],
};
const GUARDA_UNID = '86df7d20db22e4ae2596dba4c29788fa60537d41e6e4cfa35d68171266fd0ff8';
const CONTRACT_UNID = {
  migration: NOME_UNID, decisao: 'D-PROD-288', tabelas_removidas: [],
  constraints_alargadas: [
    'EntradaEstoqueItem.EntradaEstoqueItem_unidade_check', 'SaidaEstoqueItem.SaidaEstoqueItem_unidade_check', 'AjusteEstoqueItem.AjusteEstoqueItem_unidade_check',
    'OperacaoFinanceiraItem.OperacaoFinanceiraItem_unidade_check', 'OperacaoFinanceiraItem.OperacaoFinanceiraItem_forma_check',
  ],
  colunas_removidas: [], constraints_removidas: [], indices_removidos: [], tabelas_renomeadas: [], nomes_renomeados: [],
  colunas_adicionadas: [], constraints_adicionadas: [],
  conversoes: ['INSERT INTO ProdutoUnidadeConversao', 'UPDATE CADFORMULACAO'],
};
const COLUNAS_TIP = ['TipoPatrimonial.capacidade', 'TipoPatrimonial.capacidade_unidade', 'TipoPatrimonial.forma_produto', 'TipoPatrimonial.usa_produto'];
/** Variação do arquivo CONTRACT `nome` sob o MESMO nome, com manifesto sintético: o checksum passa e só a estrutura decide. */
const classificarContractDe = (nome) => (sql, extra = {}) => classificarMigrations([{ nome, sql }], { manifesto: { [nome]: sha256(sql) }, ...extra });
const classificarContract = classificarContractDe(NOME_C);
const classificarContractT = classificarContractDe(NOME_T);
const classificarContractD = classificarContractDe(NOME_D);
const classificarContractK = classificarContractDe(NOME_K);
const classificarContractG = classificarContractDe(NOME_G);
const classificarContractP = classificarContractDe(NOME_P);
const classificarContractV = classificarContractDe(NOME_V);
const classificarContractPP = classificarContractDe(NOME_PP);
const classificarContractTT = classificarContractDe(NOME_TT);
const classificarContractAB = classificarContractDe(NOME_AB);
const classificarContractFA = classificarContractDe(NOME_FA);
/** D-PROD-219 — Medição de Forragem: EXPAND puro, só a tabela nova MEDICAOFORRAGEM (nenhuma tabela antiga alterada, nenhum DML); a 66ª, depois do reforço (D-PROD-217). */
const NOME_MF = '20261117200000_medicao_forragem';
const NOVAS_MF = ['MEDICAOFORRAGEM'];
const DO_MF = 'b2d54fa5991b7a8200801a2cb5613fed353c1f1756d740268c27d3feadf92718';
/** D-PROD-223 — dias de descanso da cultura e parâmetros próprios do pasto: EXPAND puro, 4 colunas anuláveis (CADCULTURAS.dias_descanso e AreaPastagem.altura_entrada_cm/altura_saida_cm/dias_descanso; sem CHECK, sem DML); a 67ª, depois da Medição de Forragem (D-PROD-219). */
const NOME_DD = '20261117300000_descanso_e_alturas_por_area';
/** D-PROD-249 — as áreas da atividade: CONTRACT no formato CONVERSÃO, sem DROP (a tabela nova AtividadeArea, a coluna e a FK de 4 colunas do lançamento para a área e o backfill); a 68ª, depois dos dias de descanso (D-PROD-223). */
const NOME_ARA = '20261118100000_atividade_areas';
const codigos = (c) => [...new Set(c.violacoes.map((v) => v.codigo))].sort();
/** Troca um trecho que tem de aparecer EXATAMENTE uma vez (senão o teste não prova o que diz). */
const trocar = (sql, de, para) => {
  assert.equal(sql.split(de).length, 2, `trecho deveria aparecer 1 vez: ${de.slice(0, 60)}`);
  return sql.replace(de, () => para);
};

test('B1: as migrations do manifesto passam (pinadas + estrutura): só tabelas novas, LancamentoTarefa.posicao_id, Empresa.fuso_horario (D-PROD-122), as épocas de sessão (D-PROD-143) e a troca obrigatória (D-PROD-144) anuláveis; Gestão P1 (D-PROD-146), P2 (D-PROD-153) e P3-01 (D-PROD-155) só com tabelas novas; P3-02 (D-PROD-156) e P3-03 (D-PROD-158) com tabela nova; Patrimônio P1-01 (D-PROD-157) e P1-02 (D-PROD-159) só com tabelas novas; Patrimônio SIMPLIFICA-01 (D-PROD-162) pelo modo CONTRACT fechado; TipoAtividade (D-PROD-182) só com tabela nova; Tipo de Tarefa sem colunas (D-PROD-183) pelo modo CONTRACT fechado; CADESTACOES (D-PROD-188) e CADCURVAGANHO (D-PROD-189) só com tabela nova; CategoriaManejo → CADCATEGORIA (D-PROD-187), CADCURVAGANHO mensal (D-PROD-194) e curva de ganho obrigatória na CADCATEGORIA (D-PROD-195) pelo modo CONTRACT fechado; ApontamentoAtividade (D-PROD-190) só com tabela nova; itens do apontamento (D-PROD-193) só com as 2 tabelas novas; padrões e flags do TipoAtividade (D-PROD-197) pelo modo CONTRACT fechado; peso objetivo na CADCATEGORIA (D-PROD-198) só com a coluna anulável; Atividade cabeçalho (D-PROD-200) pelo modo CONTRACT fechado no formato conversão; linhas de produto e de máquina (D-PROD-202) só com as 3 tabelas novas e as 2 colunas anuláveis; Formulações (D-PROD-203) só com as 3 tabelas novas; Leitura de cocho (D-PROD-205) só com a tabela nova; faixa de tolerância na CADFORMULACAO (D-PROD-206) só com a coluna anulável; mão de obra e serviço (D-PROD-207) só com as 4 tabelas novas; funcionário como papel do parceiro (D-PROD-208) pelo modo CONTRACT fechado com o DROP no fim; tipo do funcionário com TERCEIRIZADO (D-PROD-209) pelo modo CONTRACT fechado; base do consumo na Formulação (D-PROD-210) pelo modo CONTRACT fechado; abastecimento ligado à atividade (D-PROD-211) pelo modo CONTRACT fechado; Cadastro de Culturas (D-PROD-215) só com a tabela nova; reforço da FK do apontamento do abastecimento (D-PROD-217) pelo modo CONTRACT fechado; Medição de Forragem (D-PROD-219) só com a tabela nova; parâmetros do pasto (D-PROD-223) só com as 3 colunas anuláveis em AreaPastagem; áreas da atividade (D-PROD-249) pelo modo CONTRACT fechado no formato conversão, sem DROP', () => {
  const c = classificarMigrations(NOMES.map(ler));
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false, 'com o CONTRACT no lote, a release não é EXPAND puro');
  assert.equal(c.modo, 'CONTRACT');
  // D-PROD-272: + as 3 tabelas do ajuste de inventário (AjusteEstoque*), EXPAND.
  // D-PROD-264: + as 4 tabelas da saída manual do Estoque (MotivoSaidaEstoque e as 3 SaidaEstoque*), EXPAND.
  // D-PROD-274: + a AtividadePlantio (os dados do Plantio de pastagem), EXPAND.
  // D-PROD-276: + o Planejamento e a PlanejamentoArea (a reforma de pastagem), EXPAND.
  // D-PROD-323: + as 3 tabelas da mistura no implemento (AtividadeMistura*), EXPAND.
  // ATIVIDADES-B: + o ModeloProcesso e a ModeloProcessoEtapa (o modelo de processo), EXPAND.
  // ATIVIDADES-C: + o ProcessoArea e a ProcessoAreaEtapa (o processo na área), EXPAND.
  // ATIVIDADES-D: a ApontamentoAtividade nova já está na lista (o mesmo nome da D-PROD-190, que saiu com a D-PROD-200), e
  // as 3 colunas da ProcessoAreaEtapa não entram nas colunas abaixo (a tabela é criada no próprio lote, ATIVIDADES-C).
  // ATIVIDADES-E2: + as 2 da máquina e da mão de obra no lançamento, EXPAND.
  // D-PROD-578: + a ProdutoReposicaoLocal (ponto de reposição por depósito), EXPAND.
  // D-PROD-591: + a Automacao e a AvisoInterno (automações do MAK IA), EXPAND.
  // D-PROD-592: + a DocumentoConhecimento e a MemoriaAssistente (base de conhecimento do MAK IA), EXPAND.
  // D-PROD-608: + a MaquinaServico, a DiarioMaquina, a DiarioMaquinaProduto e a ServicoConcluido (máquinas do serviço,
  // no resto da CONTRACT); as 7 colunas novas da ApontamentoAtividade e da ApontamentoAtividadeMaquina são texto pinado e
  // ficam no descritor da CONTRACT (colunas_adicionadas), fora das colunas abaixo.
  // D-PROD-576: + a EntradaEstoqueDespesa (rateio de despesas na entrada), EXPAND; a coluna custo_despesas da
  // EntradaEstoqueItem não entra nas colunas abaixo (a tabela é criada no próprio lote, D-PROD-257).
  // ATIVIDADES-E1: + as 3 dos produtos na atividade, EXPAND; a coluna excluido_em da ApontamentoAtividade também não
  // entra nas colunas abaixo (a tabela é criada no próprio lote, ATIVIDADES-D).
  // D-PROD-817: + a RegistroStudioComentario e a VisaoStudio (comentários e visões guardadas do MAK Studio), EXPAND.
  // D-PROD-755 e D-PROD-756: + a DocumentoAssistente, a VinculoCanal, a CodigoCanal, a MensagemCanal, a EnvioCanal e a PropostaCanal (MAK IA), EXPAND.
  // D-PROD-741: + a RegistroStudio, a RegistroStudioIndice, a RegistroStudioEfeito e a RegistroStudioArquivo (registros do MAK Studio), EXPAND.
  // D-PROD-740: + a Definicao e a DefinicaoVersao. D-PROD-731: + as 4 das automações com condição. As 6 no resto da mesma
  // CONTRACT; as 14 colunas novas são texto pinado e ficam no descritor dela.
  // D-PROD-730: + a ItemLixeira (lixeira de 30 dias), EXPAND.
  // D-PROD-672: + a OperacaoFinanceiraDespesa (despesas do documento financeiro), EXPAND; as 16 colunas novas da
  // OperacaoFinanceira e da OperacaoFinanceiraItem e as 12 da EntradaEstoque e da EntradaEstoqueItem não entram nas
  // colunas abaixo (as 4 tabelas são criadas no próprio lote).
  assert.deepEqual(c.tabelas_novas, [
    'AbastecimentoBem', 'AbastecimentoBemConsumoLote', 'AjusteEstoque', 'AjusteEstoqueEvento', 'AjusteEstoqueItem', 'AnexoTarefa', 'ApontamentoAtividade', 'ApontamentoAtividadeItem', 'ApontamentoAtividadeItemConsumoLote', 'ApontamentoAtividadeMaoObra', 'ApontamentoAtividadeMaquina', 'ApontamentoAtividadeProduto',
    'Atividade', 'AtividadeApontamento', 'AtividadeApontamentoMaoObra', 'AtividadeApontamentoMaquina', 'AtividadeApontamentoProduto', 'AtividadeApontamentoProdutoConsumoLote',
    'AtividadeApontamentoServico', 'AtividadeArea', 'AtividadeMistura', 'AtividadeMisturaItem', 'AtividadeMisturaMovimento', 'AtividadePlantio', 'Automacao', 'AutomacaoExecucao', 'AvisoDaPessoa', 'AvisoInterno', 'BemPatrimonial', 'CADANIMAISLINHA', 'CADCULTURAS', 'CADCURVAGANHO', 'CADESTACOES', 'CADFORMULACAO', 'CADFORMULACAOINGREDIENTE', 'CADFORMULACAOREGRA', 'CentroCusto', 'CentroCustoResultado', 'CentroResultado', 'CodigoCanal',
    'ComentarioTarefa', 'ConversaAssistente', 'ConversaoCombustivelProduto', 'Definicao', 'DefinicaoVersao', 'DiarioMaquina', 'DiarioMaquinaProduto', 'DocumentoAssistente', 'DocumentoConhecimento', 'EntradaEstoque', 'EntradaEstoqueDespesa', 'EntradaEstoqueEvento', 'EntradaEstoqueItem', 'EnvioCanal', 'EventoRebanho', 'FamiliaPatrimonial', 'Funcionario', 'Importacao', 'ImportacaoLinha', 'ItemLixeira', 'LEITURACOCHO',
    'LiquidacaoFinanceira', 'LiquidacaoFinanceiraEstorno', 'LoteOperacional', 'MEDICAOFORRAGEM', 'ManutencaoBem', 'ManutencaoBemItem', 'MaquinaServico', 'MedicaoBem', 'MemoriaAssistente', 'MensagemCanal', 'ModeloDeImportacao', 'ModeloProcesso', 'ModeloProcessoEtapa', 'ModeloProcessoEtapaProduto', 'MotivoEntradaEstoque', 'MotivoSaidaEstoque', 'NaturezaFinanceira', 'OperacaoFinanceira', 'OperacaoFinanceiraConsumoLote', 'OperacaoFinanceiraDespesa',
    'OperacaoFinanceiraEvento', 'OperacaoFinanceiraItem', 'OperacaoFinanceiraItemRateio', 'OperacaoFinanceiraRateio', 'PartidaRebanho', 'PerfilFinanceiroEmpresa', 'PerfilMedicao',
    'PesoRebanho', 'Planejamento', 'PlanejamentoArea', 'PlanoManutencaoBem', 'PosicaoRebanho', 'PreferenciaDeAviso', 'ProcessoArea', 'ProcessoAreaEtapa', 'ProcessoAreaEtapaProduto', 'ProdutoReposicaoLocal', 'ProdutoUnidadeConversao', 'PropostaAutomacao', 'PropostaCanal', 'RebanhoLedgerAtivacao', 'RebanhoMigracaoItem', 'RebanhoMigracaoModelo', 'RebanhoPosicaoMigrada', 'RegistroStudio', 'RegistroStudioArquivo', 'RegistroStudioComentario', 'RegistroStudioEfeito', 'RegistroStudioIndice', 'RelatorioSalvo', 'SaidaEstoque', 'SaidaEstoqueEvento', 'SaidaEstoqueItem', 'Servico', 'ServicoConcluido', 'TanqueBem', 'TanqueBemCombustivel', 'TanqueBemProduto', 'TarefaAssistente', 'TarefaResponsavel', 'TipoAtividade', 'TipoCombustivel',
    'TipoCombustivelProduto', 'TipoPatrimonial', 'TipoPatrimonialPerfil', 'TituloFinanceiro', 'VinculoCanal', 'VisaoStudio',
    // MAIKE-ID-GLOBAL: + a registro_global (o número de cada lançamento), EXPAND; minúsculas ordenam depois.
    'registro_global',
  ]);
  // D-PROD-202: as 2 colunas da Fatia 3 não entram aqui — no lote inteiro, BemPatrimonial e TipoPatrimonial são tabelas
  // criadas no próprio lote (D-PROD-162); classificada sozinha (B22a), a Fatia 3 as declara como colunas em tabela antiga.
  // D-PROD-274: das 5 colunas dos campos por tipo, só Produto.carencia_dias entra aqui (Atividade, AtividadeApontamento,
  // AtividadeApontamentoProduto e TipoAtividade são criadas no próprio lote; sozinha, B41a, a migration declara as 5).
  // D-PROD-276: Atividade.planejamento_id também fica fora (Atividade é criada no lote; sozinha, B42a, ela aparece).
  // D-PROD-310: das 6 colunas da unidade convertida, só as 3 de MovimentacaoEstoque entram aqui (AtividadeApontamentoProduto
  // é criada no próprio lote; sozinha, B46a, a migration declara as 6).
  // MAIKE-UA-FORRAGEM: das 16 colunas, só as 2 da Empresa e a da CADCATEGORIA entram aqui (a CADCULTURAS é criada no
  // próprio lote, D-PROD-215; sozinha, B61a, a migration declara as 16).
  // D-PROD-748: dos cinco cadastros, só o BemPatrimonial (criado no próprio lote) fica fora; sozinha, B98a, a migration declara os cinco.
  // D-PROD-875: dos três lançamentos, só a CADANIMAIS entra aqui (as outras duas são criadas no próprio lote); sozinhas, B103a, cada uma declara a sua.
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['AreaPastagem.altura_entrada_cm', 'AreaPastagem.altura_saida_cm', 'AreaPastagem.dias_descanso', 'AuditLog.aparelho_id', 'AuditLog.empresa_id', 'AuditLog.operacao_id', 'AuditLog.origem', 'CADANIMAIS.extras', 'CADANIMAIS.lote_operacional_id', 'CADCATEGORIA.peso_objetivo_kg', 'CADCATEGORIA.ua_cabeca', 'CADFORMULACAO.consumo_maximo_pv', 'CADFORMULACAO.consumo_minimo_pv', 'Cliente.dono_usuario_id', 'Cliente.excluido_em', 'Cliente.sessao_epoca', 'Empresa.fuso_horario', 'Empresa.ua_modelo', 'Empresa.ua_percentual_pv', 'Empresa.visualizacao_rebanho', 'EntradaEstoque.motivo_id', 'Fornecedor.extras', 'HistoricoLancamentoTarefa.autor_id', 'HistoricoLancamentoTarefa.autor_nome', 'LancamentoTarefa.em_andamento_desde', 'LancamentoTarefa.hora_prevista', 'LancamentoTarefa.posicao_id', 'LancamentoTarefa.trabalhado_segundos', 'LocalEstoque.extras', 'Lote.divisor_arroba', 'Lote.nascimento_evento_id', 'Lote.operacao_financeira_id', 'Lote.peso_chegada_total_kg', 'Lote.peso_origem_total_kg', 'Lote.preco_forma', 'Lote.preco_valor', 'Lote.valor_comissao', 'Lote.valor_outras_despesas', 'MovimentacaoEstoque.fator_lancamento', 'MovimentacaoEstoque.quantidade_lancamento', 'MovimentacaoEstoque.unidade_lancamento', 'PlanoManutencaoBem.base_data', 'PlanoManutencaoBem.base_leitura', 'Produto.carencia_dias', 'Produto.extras', 'Produto.quantidade_padrao', 'Produto.quantidade_padrao_unidade', 'Setor.extras', 'TipoTarefa.tipo_atividade_id', 'TipoTarefa.tipo_atividade_nome', 'Usuario.excluido_em', 'Usuario.sessao_epoca', 'Usuario.troca_senha_pendente']);
  // As sete CONTRACT, na ordem do manifesto: as colunas removidas não viram "coluna nova em tabela antiga", o RENAME
  // da D-PROD-187 não cria tabela nova, a CADCURVAGANHO recriada pela D-PROD-194 não aparece duas vezes em tabelas_novas,
  // as colunas que o texto pinado acrescenta — a NOT NULL da D-PROD-195 e as 13 da D-PROD-197 — ficam no descritor de
  // cada uma (colunas_adicionadas), fora da lista do caminho EXPAND acima, e a conversão da D-PROD-200 fica em `conversoes`.
  // D-PROD-208: a oitava, com o DROP de Funcionario no fim (criada no próprio lote pela D-PROD-207). D-PROD-209: a nona,
  // só com o CHECK de Fornecedor recriado (TERCEIRIZADO no lugar de TAREFEIRO). D-PROD-210: a décima, com a base do
  // consumo nas Formulações. D-PROD-211: a décima primeira, com as colunas, o backfill, os CHECKs e as FKs de
  // AbastecimentoBem. D-PROD-216: a décima segunda, aditiva (a Área ligada à Cultura). D-PROD-217: a décima terceira, por
  // último, com o UNIQUE e a FK do apontamento recriada. D-PROD-249: a décima quarta, as áreas da atividade (a tabela nova
  // no resto, a coluna nova no descritor e o backfill e a FK na cauda).
  // D-PROD-259: a décima quinta, os motivos das Entradas.
  // D-PROD-383: a vigésima, por último, com os 16 DROP TABLE das atividades no fim (as tabelas criadas no próprio lote
  // continuam em tabelas_novas, como a Funcionario da D-PROD-208).
  // D-PROD-411: a vigésima primeira, o CONTRACT da etapa 3B-2 do rebanho (CADANIMAIS e limpeza do banco).
  // D-PROD-413: a vigésima segunda, o CONTRACT da etapa 3C do rebanho (o saldo e o nome do cabeçalho saem).
  // D-PROD-415: a vigésima terceira, o CONTRACT da etapa 3D do rebanho (os renomes da entrada).
  // MAIKE-EXCLUIR-CONTA: a EXPAND das 2 colunas excluido_em (Usuario e Cliente) entra na lista de colunas novas.
  // D-PROD-442: a vigésima quarta, o CONTRACT da coluna "acesso" da leitura de cocho (fatia 5b).
  // D-PROD-531: a vigésima quinta, o CONTRACT aditivo do lançamento avulso de atividade.
  // D-PROD-552: a vigésima sexta, o CONTRACT que alarga o custo unitário do estoque para 8 casas.
  // D-PROD-560: a vigésima sétima, o CONTRACT aditivo do lançamento sem áreas e da máquina sem horas.
  // D-PROD-574: a vigésima oitava, o CONTRACT que tira os 2 índices do par (produto repetido no estoque).
  // D-PROD-608: a vigésima nona, o CONTRACT aditivo das máquinas do serviço.
  // D-PROD-679: a trigésima, o CONTRACT que alarga os custos de máquina para 4 casas.
  // D-PROD-703: a trigésima primeira, por último, a trilha só de acréscimo (as 6 colunas vêm do resto, pela allowlist EXPAND).
  // D-PROD-760: a trigésima segunda, por último, o abastecimento único (as 9 colunas são texto pinado, no descritor).
  assert.deepEqual(c.contract, [CONTRACT_C, CONTRACT_T, CONTRACT_D, CONTRACT_K, CONTRACT_G, CONTRACT_P, CONTRACT_V, CONTRACT_PP, CONTRACT_TT, CONTRACT_BC, CONTRACT_AB, CONTRACT_AC, CONTRACT_FA, CONTRACT_ARA, CONTRACT_EEM, CONTRACT_DT, CONTRACT_LOTE, CONTRACT_UNID, CONTRACT_EUC, CONTRACT_RA, CONTRACT_CAD, CONTRACT_CAB, CONTRACT_REN, CONTRACT_LCA, CONTRACT_AVU, CONTRACT_CCO, CONTRACT_ASA, CONTRACT_ELR, CONTRACT_MQS, CONTRACT_CMQ, CONTRACT_IVO, CONTRACT_ABU, CONTRACT_ACC, CONTRACT_DOC, CONTRACT_EFE, CONTRACT_RES]);
  // Todas as pastas de migration desde o manifesto da PR #174 estão nele; as 27 anteriores ficam fora por construção.
  const pastas = readdirSync('backend/prisma/migrations', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.equal(pastas.length, 140, 'D-PROD-875: + os campos a mais nos três lançamentos; D-PROD-870: + o usuário responsável pela manutenção; D-PROD-869: + o efeito de verdade marcado no MAK Studio; D-PROD-818: + PDF e planilha num campo do MAK Studio; D-PROD-817: + os comentários e as visões guardadas do MAK Studio; D-PROD-748: + os campos a mais nos cadastros; D-PROD-755 e D-PROD-756: + os documentos e os canais do MAK IA; D-PROD-741: + os registros do MAK Studio; D-PROD-732 e D-PROD-733: + os relatórios e o importador; D-PROD-731/D-PROD-740: + as automações com condição e as definições; D-PROD-760: + o abastecimento único; D-PROD-730: + a lixeira; D-PROD-703: + a rastreabilidade e os índices');
  assert.deepEqual(pastas.filter((n) => n >= NOMES[0]).sort(), [...NOMES].sort());
});

test('B1f (D-PROD-162): a migration CONTRACT classificada SOZINHA, como na release: ok, modo CONTRACT, exatamente as 7 tabelas do formato novo, nenhuma coluna em tabela antiga, as 13 removidas na ordem e os 2 CHECKs alargados', () => {
  const c = classificarMigrations([ler(NOME_C)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, NOVAS_C);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_C]);
  // O arquivo é o ensaiado (§0 do contrato), byte a byte.
  assert.equal(sha256(SQL_C), '787d6d118939c6eca4e3c3f45bf94a4f94d1f1625cbfb2ea2102b190ad944222');
  assert.equal(MIGRATIONS_APROVADAS[NOME_C], sha256(SQL_C));
});

test('B8-0 (D-PROD-162/D-PROD-183/D-PROD-187/D-PROD-194/D-PROD-195/D-PROD-197/D-PROD-200/D-PROD-208/D-PROD-209/D-PROD-210/D-PROD-211/D-PROD-216/D-PROD-217/D-PROD-249/D-PROD-259/D-PROD-265/D-PROD-282/D-PROD-288/D-PROD-371/D-PROD-383/D-PROD-411/D-PROD-413/D-PROD-415/D-PROD-442/D-PROD-531/D-PROD-552/D-PROD-560/D-PROD-574/D-PROD-608/D-PROD-679/D-PROD-703/D-PROD-760/D-PROD-731): MIGRATIONS_CONTRACT_APROVADAS é fechado e tem EXATAMENTE as trinta e três entradas (D-PROD-731 a última), na ordem; só a D-PROD-200, a D-PROD-249 e a D-PROD-288 têm `conversao` e só a D-PROD-208 e a D-PROD-383 têm `drop_no_fim`; o conteúdo pinado da D-PROD-162 é o ensaiado', () => {
  assert.deepEqual(Object.keys(MIGRATIONS_CONTRACT_APROVADAS), [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_AC, NOME_FA, NOME_ARA, NOME_EEM, NOME_DT, NOME_LOTE, NOME_UNID, NOME_EUC, NOME_RA, NOME_CAD, NOME_CAB, NOME_REN, NOME_LCA, NOME_AVU, NOME_CCO, NOME_ASA, NOME_ELR, NOME_MQS, NOME_CMQ, NOME_IVO, NOME_ABU, NOME_ACC, NOME_DOC, NOME_EFE, NOME_RES]);
  assert.deepEqual(Object.values(MIGRATIONS_CONTRACT_APROVADAS).map((k) => k.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200', 'D-PROD-208', 'D-PROD-209', 'D-PROD-210', 'D-PROD-211', 'D-PROD-216', 'D-PROD-217', 'D-PROD-249', 'D-PROD-259', 'D-PROD-265', 'D-PROD-282', 'D-PROD-288', 'D-PROD-371', 'D-PROD-383', 'D-PROD-411', 'D-PROD-413', 'D-PROD-415', 'D-PROD-442', 'D-PROD-531', 'D-PROD-552', 'D-PROD-560', 'D-PROD-574', 'D-PROD-608', 'D-PROD-679', 'D-PROD-703', 'D-PROD-760', 'D-PROD-731', 'D-PROD-818', 'D-PROD-869', 'D-PROD-870']);
  // O formato CONVERSÃO é escolha da entrada: as seis anteriores, a D-PROD-208, a D-PROD-209, a D-PROD-210, a D-PROD-211,
  // a D-PROD-216 e a D-PROD-217 não têm o campo.
  // D-PROD-249: a segunda no formato CONVERSÃO (sem DROP: a cauda é o backfill e a FK para a tabela nova).
  assert.deepEqual(Object.entries(MIGRATIONS_CONTRACT_APROVADAS).filter(([, k]) => k.conversao !== undefined).map(([n]) => n), [NOME_V, NOME_ARA, NOME_UNID]);
  // D-PROD-208: a cauda sem conversão (só os DROP no fim) também é escolha da entrada. D-PROD-383: a segunda (os 16 DROP
  // TABLE das atividades depois das 7 instruções em AbastecimentoBem).
  assert.deepEqual(Object.entries(MIGRATIONS_CONTRACT_APROVADAS).filter(([, k]) => k.drop_no_fim !== undefined).map(([n]) => n), [NOME_PP, NOME_RA]);
  // MIGRATION_CONTRACT_AUTORIZADO tem um só valor: duas entradas com a mesma decisão seriam autorizadas juntas.
  const decisoes = Object.values(MIGRATIONS_CONTRACT_APROVADAS).map((k) => k.decisao);
  assert.equal(new Set(decisoes).size, decisoes.length, 'cada CONTRACT tem decisão própria');
  assert.equal(Object.isFrozen(MIGRATIONS_CONTRACT_APROVADAS), true);
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_C];
  assert.equal(Object.isFrozen(k), true);
  assert.equal(k.decisao, 'D-PROD-162');
  assert.equal(k.guarda_sha256, '28d6c422968d961bbecd40459a7e6a337f36b9d66c121982f9c295065c149046');
  assert.deepEqual(k.drop, DROP_C);
  assert.deepEqual(k.literais_guarda, ['CONFIRMADO']);
  assert.equal(k.alter_antigas.length, 4);
  // Hashes das 4 instruções normalizadas, conferidos à parte no contrato (§0).
  const pontas = [['87133e46', '64be'], ['9c045859', 'dc4f'], ['0cad95f9', 'c9c7'], ['63e8e499', '413c']];
  k.alter_antigas.forEach((a, i) => {
    const h = sha256(a);
    assert.ok(h.startsWith(pontas[i][0]) && h.endsWith(pontas[i][1]), `alter_antigas[${i}] = ${h}`);
    assert.ok(a.startsWith('ALTER TABLE "OperacaoFinanceiraItem" '), a);
  });
  // Quem entra em MIGRATIONS_CONTRACT_APROVADAS também precisa estar no manifesto (checksum pinado).
  for (const n of Object.keys(MIGRATIONS_CONTRACT_APROVADAS)) assert.ok(n in MIGRATIONS_APROVADAS, n);
});

test('B8a–B8d (D-PROD-162): os 13 DROP são EXATAMENTE os do contrato, na ordem — CASCADE, troca de ordem, outra tabela ou IF EXISTS → CONTRACT_DROP_FORA_DO_CONTRATO', () => {
  const casos = {
    B8a: trocar(SQL_C, 'DROP TABLE "TanqueBem";', 'DROP TABLE "TanqueBem" CASCADE;'),
    B8b: trocar(SQL_C, 'DROP TABLE "MedicaoBem";\nDROP TABLE "BemPatrimonial";', 'DROP TABLE "BemPatrimonial";\nDROP TABLE "MedicaoBem";'),
    B8c: trocar(SQL_C, 'DROP TABLE "MedicaoBem";', 'DROP TABLE "Produto";'),
    B8d: trocar(SQL_C, 'DROP TABLE "TipoCombustivel";', 'DROP TABLE IF EXISTS "TipoCombustivel";'),
    restrict: trocar(SQL_C, 'DROP TABLE "TanqueBem";', 'DROP TABLE "TanqueBem" RESTRICT;'),
    duas: trocar(SQL_C, 'DROP TABLE "MedicaoBem";\nDROP TABLE "BemPatrimonial";', 'DROP TABLE "MedicaoBem", "BemPatrimonial";'),
  };
  for (const [caso, sql] of Object.entries(casos)) {
    const c = classificarContract(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_DROP_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, /^posição \d+: esperado /, caso);
  }
  assert.match(classificarContract(casos.B8c).violacoes[0].detalhe, /posição 6: esperado DROP TABLE "MedicaoBem"/);
});

test('B8e (D-PROD-162): um DROP a mais, depois do recorte, cai no caminho EXPAND do resto → SQL_NAO_RECONHECIDO', () => {
  const c = classificarContract(`${SQL_C}\nDROP TABLE "TanqueBemProduto";\n`);
  assert.deepEqual(codigos(c), ['SQL_NAO_RECONHECIDO']);
});

test('B8f–B8h (D-PROD-162): a guarda é a PRIMEIRA instrução e tem o hash pinado — alterada → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE', () => {
  const alterada = classificarContract(trocar(SQL_C, 'IF n_confirmados > 0 THEN', 'IF n_confirmados > 1 THEN'));
  assert.deepEqual(codigos(alterada), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  const inicio = SQL_C.indexOf('-- 1. Guarda');
  const fim = SQL_C.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_C.slice(0, inicio) + SQL_C.slice(fim);
  assert.ok(!semGuarda.includes('n_confirmados'));
  assert.deepEqual(codigos(classificarContract(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  const antes = classificarContract(`CREATE INDEX "x_idx" ON "Produto"("id");\n${SQL_C}`);
  assert.deepEqual(codigos(antes), ['CONTRACT_GUARDA_AUSENTE']);
});

test('B8i (D-PROD-162): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado', () => {
  const c = classificarMigrations([{ nome: '20261110300001_outro_nome', sql: SQL_C }], { manifesto: { '20261110300001_outro_nome': sha256(SQL_C) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  for (const codigo of ['DO_NAO_RECONHECIDO', 'DO_EM_TABELA_ANTIGA', 'SQL_NAO_RECONHECIDO', 'ALTER_EM_TABELA_ANTIGA']) {
    assert.ok(codigos(c).includes(codigo), `${codigo} ∉ ${codigos(c)}`);
  }
  // E um contrato vazio (opção) faz o nome real seguir o EXPAND também: nada é aprovado por fora da lista fechada.
  assert.equal(classificarMigrations([ler(NOME_C)], { contratos: {} }).ok, false);
});

test('B8j (D-PROD-162): o resto continua sendo EXPAND — DELETE, TRUNCATE e coluna NOT NULL em tabela antiga recusados como sempre', () => {
  const casos = {
    'DELETE FROM "Produto";': 'SQL_NAO_RECONHECIDO',
    'TRUNCATE "Lote";': 'SQL_NAO_RECONHECIDO',
    'ALTER TABLE "Produto" ADD COLUMN "x" INTEGER NOT NULL DEFAULT 0;': 'ALTER_EM_TABELA_ANTIGA',
    'UPDATE "Produto" SET "estoque_atual" = 0;': 'SQL_NAO_RECONHECIDO',
    'CREATE UNIQUE INDEX "Produto_cliente_id_empresa_id_id_key" ON "Produto"("cliente_id", "empresa_id", "id");': 'UNIQUE_EM_TABELA_ANTIGA',
  };
  for (const [ddl, codigo] of Object.entries(casos)) assert.deepEqual(codigos(classificarContract(`${SQL_C}\n${ddl}\n`)), [codigo], ddl);
});

test('B8k (D-PROD-162): 1 byte a mais no arquivo pinado → MIGRATION_CHECKSUM_DIVERGENTE', () => {
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_C, sql: `${SQL_C}\n` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B8l (D-PROD-162): guarda pinada que cita tabela antiga (contrato sintético) → DO_EM_TABELA_ANTIGA', () => {
  const corpo = " BEGIN PERFORM count(*) FROM public.\"Produto\"; RAISE NOTICE 'Produto'; END ";
  const sql = `DO $$${corpo}$$;\nDROP TABLE "Velha";\nCREATE TABLE "Nova" ("id" TEXT NOT NULL);\n`;
  const contratos = { x: { decisao: 'D-PROD-999', guarda_sha256: sha256(corpo.replace(/\s+/g, ' ').trim()), drop: ['Velha'], literais_guarda: [], alter_antigas: [] } };
  const c = classificarMigrations([{ nome: 'x', sql }], { manifesto: { x: sha256(sql) }, contratos });
  assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(c.violacoes.every((v) => v.detalhe === 'Produto'));
  // Controle positivo: a mesma guarda citando só a tabela removida e a nova passa.
  const corpoOk = " BEGIN PERFORM count(*) FROM public.\"Velha\"; RAISE NOTICE 'Nova'; END ";
  const sqlOk = `DO $$${corpoOk}$$;\nDROP TABLE "Velha";\nCREATE TABLE "Nova" ("id" TEXT NOT NULL);\n`;
  const ok = classificarMigrations([{ nome: 'x', sql: sqlOk }], { manifesto: { x: sha256(sqlOk) }, contratos: { x: { ...contratos.x, guarda_sha256: sha256(corpoOk.replace(/\s+/g, ' ').trim()) } } });
  assert.deepEqual(ok.violacoes, []);
  assert.deepEqual(ok.contract, [{ migration: 'x', decisao: 'D-PROD-999', tabelas_removidas: ['Velha'], constraints_alargadas: [], colunas_removidas: [], ...VAZIOS_187, ...VAZIOS_196, ...VAZIOS_199 }]);
});

test('B8m (D-PROD-162): DO de RLS que cita tabela antiga → DO_NAO_RECONHECIDO + DO_EM_TABELA_ANTIGA', () => {
  const sql = trocar(SQL_C, "ARRAY['AbastecimentoBem','AbastecimentoBemConsumoLote'", "ARRAY['Produto','AbastecimentoBem','AbastecimentoBemConsumoLote'");
  assert.deepEqual(codigos(classificarContract(sql)), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
});

test('B8n–B8r (D-PROD-162): os 4 alargamentos de OperacaoFinanceiraItem são EXATAMENTE os pinados, na ordem, logo depois dos DROP', () => {
  const ALTER1 = 'ALTER TABLE "OperacaoFinanceiraItem" DROP CONSTRAINT "OperacaoFinanceiraItem_unidade_check";';
  const casos = {
    B8n: trocar(SQL_C, ALTER1, 'ALTER TABLE "OperacaoFinanceira" DROP CONSTRAINT "OperacaoFinanceiraItem_unidade_check";'),
    B8o: trocar(SQL_C, "'SACO', 'UN', 'L')", "'SACO', 'UN', 'L', 'M3')"),
    B8p: trocar(SQL_C, '"fator_kg" IS NOT NULL AND "fator_kg" > 0 AND', '"fator_kg" IS NOT NULL AND "fator_kg" >= 0 AND'),
  };
  const ini = SQL_C.indexOf(ALTER1);
  const fimAlarga = SQL_C.indexOf('-- 4. Expansão');
  casos.B8q = SQL_C.slice(0, ini) + SQL_C.slice(fimAlarga);
  casos.troca = SQL_C.slice(0, ini) + SQL_C.slice(ini, fimAlarga).split('\n').filter(Boolean).reverse().join('\n') + '\n\n' + SQL_C.slice(fimAlarga);
  for (const [caso, sql] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_C, caso);
    const c = classificarContract(sql);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, /^posição \d: esperado /, caso);
  }
  assert.match(classificarContract(casos.B8q).violacoes[0].detalhe, /^posição 0: /);
  assert.match(classificarContract(casos.B8p).violacoes[0].detalhe, /^posição 3: /);
  // B8r: uma 5ª instrução na tabela antiga, depois das 4, cai no caminho EXPAND do resto.
  const quinta = trocar(SQL_C, '-- 4. Expansão', 'ALTER TABLE "OperacaoFinanceiraItem" ADD CONSTRAINT "x_check" CHECK ("quantidade" > 0);\n\n-- 4. Expansão');
  assert.deepEqual(codigos(classificarContract(quinta)), ['ALTER_EM_TABELA_ANTIGA']);
});

test('B10 (D-PROD-162): conferirReleaseContract — CONTRACT isolado e autorizado pela decisão exata; --contract sem CONTRACT é inesperado', () => {
  const comC = classificarMigrations([ler(NOME_C)]);
  const semC = classificarMigrations([ler('20261110200000_patrimonio_p1_02_abastecimentos')]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_C], classificacao: comC, autorizacao: 'D-PROD-162' }), { ok: true, codigo: null });
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_C, '20261110300001_outra'], classificacao: comC, autorizacao: 'D-PROD-162' }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' });
  for (const autorizacao of [undefined, '', 'D-PROD-999', 'd-prod-162', ' D-PROD-162']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_C], classificacao: comC, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  assert.deepEqual(conferirReleaseContract({ nomesNovas: ['20261110200000_patrimonio_p1_02_abastecimentos'], classificacao: semC, autorizacao: 'D-PROD-162' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [], classificacao: semC, autorizacao: undefined }), { ok: true, codigo: null });
});

test('B11a (D-PROD-162): contractsPendentes — CONTRACT local sem linha concluída e não revertida no alvo é pendente; concluído não é', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = ['20261110200000_patrimonio_p1_02_abastecimentos', NOME_C];
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }), [{ nome: NOME_C, decisao: 'D-PROD-162' }]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [linha(NOME_C, { finished_at: null })] }), [{ nome: NOME_C, decisao: 'D-PROD-162' }], 'falha aberta continua pendente');
  assert.deepEqual(contractsPendentes({ locais, linhas: [linha(NOME_C, { rolled_back_at: new Date() })] }), [{ nome: NOME_C, decisao: 'D-PROD-162' }], 'revertida continua pendente');
  assert.deepEqual(contractsPendentes({ locais, linhas: [linha(NOME_C, { rolled_back_at: new Date() }), linha(NOME_C)] }), []);
  assert.deepEqual(contractsPendentes({ locais: ['20261110200000_patrimonio_p1_02_abastecimentos'], linhas: [] }), [], 'sem a pasta local não há o que aplicar');
});

test('B11b (D-PROD-162): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO só vai ao subprocesso com CONTRACT e --contract conferido; nunca herdado', () => {
  const comC = classificarMigrations([ler(NOME_C)]);
  const semC = classificarMigrations([ler('20261110200000_patrimonio_p1_02_abastecimentos')]);
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: base, classificacao: comC, autorizacao: 'D-PROD-162' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-162');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(a.PATH, '/bin');
  for (const [classificacao, autorizacao] of [[semC, undefined], [semC, 'D-PROD-162'], [comC, undefined], [comC, 'D-PROD-999']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, String(autorizacao));
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
  assert.equal(base.MIGRATION_CONTRACT_AUTORIZADO, 'herdado', 'o ambiente do runner não é mutado');
});

test('B12a (D-PROD-183): a migration CONTRACT classificada SOZINHA, como na release: ok, modo CONTRACT, nenhuma tabela nova, nenhuma coluna em tabela antiga, nenhuma tabela removida e as 4 colunas de TipoTarefa removidas na ordem', () => {
  const c = classificarMigrations([ler(NOME_T)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_T]);
  // O arquivo é o ensaiado (validado à mão no PG 16), byte a byte.
  assert.equal(sha256(SQL_T), '47409bb1a7d371efe89fffba753ae292aec6f95e1ba7845d35dff74371136c17');
  assert.equal(MIGRATIONS_APROVADAS[NOME_T], sha256(SQL_T));
});

test('B12b (D-PROD-183): a entrada de MIGRATIONS_CONTRACT_APROVADAS é congelada e o conteúdo pinado é o do arquivo — guarda, nenhum DROP TABLE, literal TipoTarefa e os 4 DROP COLUMN exatos', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_T];
  assert.ok(NOME_T in MIGRATIONS_APROVADAS, 'quem é CONTRACT também está no manifesto (checksum pinado)');
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-183');
  assert.equal(k.guarda_sha256, '35e1a698b0567bf07f9e99943f7181a3a6ee8b1e03ea2ff423a939e755984878');
  assert.deepEqual(k.drop, []);
  assert.deepEqual(k.literais_guarda, ['TipoTarefa']);
  assert.deepEqual(k.alter_antigas, [
    'ALTER TABLE "TipoTarefa" DROP COLUMN "exige_area"',
    'ALTER TABLE "TipoTarefa" DROP COLUMN "pode_ter_produto"',
    'ALTER TABLE "TipoTarefa" DROP COLUMN "pode_ter_maquina"',
    'ALTER TABLE "TipoTarefa" DROP COLUMN "pode_ter_implemento"',
  ]);
  // O hash pinado é o do corpo da guarda do arquivo (sem comentários, espaços normalizados) e cada texto pinado está nele uma vez.
  const corpo = SQL_T.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1];
  assert.equal(sha256(corpo.replace(/\s+/g, ' ').trim()), k.guarda_sha256);
  for (const a of k.alter_antigas) assert.equal(SQL_T.split(`${a};`).length, 2, a);
});

test('B12c (D-PROD-183): os 4 DROP COLUMN são EXATAMENTE os do contrato, na ordem — CASCADE, RESTRICT, IF EXISTS, troca de ordem, outra coluna, outra tabela, um faltando ou os 4 numa instrução só → CONTRACT_ALTER_FORA_DO_CONTRATO', () => {
  const [A1, A2, A3, A4] = ALTER_T.map((a) => `${a};`);
  const casos = {
    cascade: trocar(SQL_T, A1, A1.replace(';', ' CASCADE;')),
    restrict: trocar(SQL_T, A4, A4.replace(';', ' RESTRICT;')),
    ifExists: trocar(SQL_T, A3, 'ALTER TABLE "TipoTarefa" DROP COLUMN IF EXISTS "pode_ter_maquina";'),
    ordem: trocar(SQL_T, `${A2}\n${A3}`, `${A3}\n${A2}`),
    outraColuna: trocar(SQL_T, A2, 'ALTER TABLE "TipoTarefa" DROP COLUMN "ativo";'),
    outraTabela: trocar(SQL_T, A1, 'ALTER TABLE "TipoAtividade" DROP COLUMN "exige_area";'),
    faltando: trocar(SQL_T, `${A4}\n`, ''),
    numaSo: trocar(SQL_T, `${A1}\n${A2}\n${A3}\n${A4}`, `ALTER TABLE "TipoTarefa" DROP COLUMN "exige_area", DROP COLUMN "pode_ter_produto", DROP COLUMN "pode_ter_maquina", DROP COLUMN "pode_ter_implemento";`),
  };
  for (const [caso, sql] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_T, caso);
    const c = classificarContractT(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, /^posição \d: esperado ALTER TABLE "TipoTarefa" DROP/, caso);
  }
  assert.match(classificarContractT(casos.cascade).violacoes[0].detalhe, /^posição 0: /);
  assert.match(classificarContractT(casos.outraColuna).violacoes[0].detalhe, /^posição 1: /);
  assert.match(classificarContractT(casos.ordem).violacoes[0].detalhe, /^posição 1: /);
  assert.match(classificarContractT(casos.faltando).violacoes[0].detalhe, /^posição 3: /);
});

test('B12d (D-PROD-183): o que vem depois dos 4 DROP COLUMN cai no caminho EXPAND do resto — 5º DROP COLUMN, coluna NOT NULL, UNIQUE, DELETE e DROP TABLE recusados; tabela nova aceita como sempre', () => {
  const casos = {
    'ALTER TABLE "TipoTarefa" DROP COLUMN "descricao";': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoTarefa" DROP COLUMN "exige_area";': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoTarefa" ADD COLUMN "x" BOOLEAN NOT NULL DEFAULT false;': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "TipoTarefa_cliente_id_nome_tipo_key" ON "TipoTarefa"("cliente_id", "nome_tipo");': 'UNIQUE_EM_TABELA_ANTIGA',
    'DELETE FROM "TipoTarefa";': 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "TipoTarefa";': 'SQL_NAO_RECONHECIDO',
    'UPDATE "TipoTarefa" SET "ativo" = false;': 'SQL_NAO_RECONHECIDO',
  };
  for (const [ddl, codigo] of Object.entries(casos)) assert.deepEqual(codigos(classificarContractT(`${SQL_T}\n${ddl}\n`)), [codigo], ddl);
  // Controle positivo: CREATE TABLE e índice não-único depois do recorte são o EXPAND de sempre (o checksum pinado é que prende o arquivo real).
  const comNova = classificarContractT(`${SQL_T}\n${BASE}CREATE INDEX "Nova_cliente_id_idx" ON "Nova"("cliente_id");\n`);
  assert.deepEqual(comNova.violacoes, []);
  assert.deepEqual(comNova.tabelas_novas, ['Nova']);
  assert.deepEqual(comNova.contract, [CONTRACT_T]);
});

test('B12e (D-PROD-183): a guarda é a PRIMEIRA instrução e tem o hash pinado — alterada → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE', () => {
  const alterada = classificarContractT(trocar(SQL_T, 'IF n_colunas <> 4 THEN', 'IF n_colunas <> 3 THEN'));
  assert.deepEqual(codigos(alterada), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  // Sem exigir a impressão quando há true, a guarda perde a razão de ser: também não é reconhecida.
  const semImpressao = classificarContractT(trocar(SQL_T, 'IF (total > 0 OR esperada IS NOT NULL) AND', 'IF esperada IS NOT NULL AND'));
  assert.deepEqual(codigos(semImpressao), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  const inicio = SQL_T.indexOf('-- 1. Guarda');
  const fim = SQL_T.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_T.slice(0, inicio) + SQL_T.slice(fim);
  assert.ok(!semGuarda.includes('n_colunas'));
  assert.deepEqual(codigos(classificarContractT(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  const antes = classificarContractT(`CREATE INDEX "x_idx" ON "TipoTarefa"("id");\n${SQL_T}`);
  assert.deepEqual(codigos(antes), ['CONTRACT_GUARDA_AUSENTE']);
});

test('B12f (D-PROD-183): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado; sem a entrada (ou com o contrato da D-PROD-162) o nome real é recusado', () => {
  const outro = '20261113200001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_T }], { manifesto: { [outro]: sha256(SQL_T) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(codigos(c), ['ALTER_EM_TABELA_ANTIGA', 'DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  assert.equal(c.violacoes.filter((x) => x.codigo === 'ALTER_EM_TABELA_ANTIGA').length, 4, 'cada DROP COLUMN é recusado');
  // Contrato vazio, ou só a entrada da D-PROD-162: nada é aprovado por fora da lista fechada.
  assert.equal(classificarMigrations([ler(NOME_T)], { contratos: {} }).ok, false);
  assert.equal(classificarMigrations([ler(NOME_T)], { contratos: { [NOME_C]: MIGRATIONS_CONTRACT_APROVADAS[NOME_C] } }).ok, false);
  // O contrato de um nome não serve ao SQL do outro: guarda e DROP TABLE da D-PROD-162 não batem com o arquivo da D-PROD-183.
  assert.deepEqual(codigos(classificarContract(SQL_T)), ['CONTRACT_DROP_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
});

test('B12g (D-PROD-183): conferirReleaseContract — a D-PROD-183 sozinha só com --contract D-PROD-183 exato; junto com outra migration ou com a D-PROD-162 é CONTRACT_NAO_ISOLADO; --contract D-PROD-183 sem CONTRACT é inesperado', () => {
  const comT = classificarMigrations([ler(NOME_T)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_T], classificacao: comT, autorizacao: 'D-PROD-183' }), { ok: true, codigo: null });
  // Como no B10: sem --contract (undefined) também é não autorizado, porque a release tem CONTRACT.
  for (const autorizacao of ['D-PROD-162', '', undefined, null, 'd-prod-183', ' D-PROD-183', 'D-PROD-183 ']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_T], classificacao: comT, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  const ATIV = '20261113100000_tipo_atividade_cadastro';
  const comOutra = classificarMigrations([ler(ATIV), ler(NOME_T)]);
  assert.deepEqual(comOutra.violacoes, []);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [ATIV, NOME_T], classificacao: comOutra, autorizacao: 'D-PROD-183' }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' });
  // As DUAS CONTRACT na mesma release: nenhuma autorização isola (a variável do runner oficial tem um só valor).
  const duas = classificarMigrations([ler(NOME_C), ler(NOME_T)]);
  assert.deepEqual(duas.violacoes, []);
  assert.equal(duas.contract.length, 2);
  for (const autorizacao of ['D-PROD-162', 'D-PROD-183', undefined]) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_C, NOME_T], classificacao: duas, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, String(autorizacao));
  }
  const semC = classificarMigrations([ler(ATIV)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [ATIV], classificacao: semC, autorizacao: 'D-PROD-183' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B12h (D-PROD-183): contractsPendentes com as duas CONTRACT locais — a D-PROD-162 concluída deixa só a D-PROD-183 pendente; histórico vazio, as duas; ambas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = ['20261110200000_patrimonio_p1_02_abastecimentos', NOME_C, '20261113100000_tipo_atividade_cadastro', NOME_T];
  const PEND_C = { nome: NOME_C, decisao: 'D-PROD-162' };
  const PEND_T = { nome: NOME_T, decisao: 'D-PROD-183' };
  assert.deepEqual(contractsPendentes({ locais, linhas: [linha(NOME_C)] }), [PEND_T], 'produção hoje: D-PROD-162 concluída');
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }), [PEND_C, PEND_T]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [linha(NOME_C), linha(NOME_T)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [linha(NOME_C), linha(NOME_T, { finished_at: null })] }), [PEND_T], 'falha aberta continua pendente');
  assert.deepEqual(contractsPendentes({ locais, linhas: [linha(NOME_C), linha(NOME_T, { rolled_back_at: new Date() })] }), [PEND_T], 'revertida continua pendente');
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_T), linhas: [linha(NOME_C)] }), [], 'sem a pasta local não há o que aplicar');
});

test('B12i (D-PROD-183): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-183 só com a D-PROD-183 sozinha e --contract D-PROD-183; a decisão da D-PROD-162 ou as duas CONTRACT juntas não autorizam', () => {
  const comT = classificarMigrations([ler(NOME_T)]);
  const duas = classificarMigrations([ler(NOME_C), ler(NOME_T)]);
  // Positivo com base 'herdado': prova que a função GRAVA a decisão (não só deixa passar o valor herdado).
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comT, autorizacao: 'D-PROD-183' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-183');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado', 'o ambiente do runner não é mutado');
  // Negativos com base JÁ igual à decisão: prova que ela nunca é herdada.
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-183' };
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  for (const [classificacao, autorizacao] of [[comT, 'D-PROD-162'], [comT, undefined], [comT, 'd-prod-183'], [duas, 'D-PROD-162'], [duas, 'D-PROD-183']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B1b: P3-02 (D-PROD-156) classificada SOZINHA, como na release (a P3-01 já está na main): só OperacaoFinanceira.rateio_escopo anulável numa tabela antiga e a tabela nova do rateio por item', () => {
  const c = classificarMigrations([ler('20261109200000_gestao_p3_02_rateio_por_item')]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.expand, true);
  assert.deepEqual(c.tabelas_novas, ['OperacaoFinanceiraItemRateio']);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, ['OperacaoFinanceira.rateio_escopo']);
  // Sem a tabela da P3-01 como "nova", um CHECK na coluna nova da tabela antiga é recusado.
  const comCheck = `${ler('20261109200000_gestao_p3_02_rateio_por_item').sql}\nALTER TABLE "OperacaoFinanceira" ADD CONSTRAINT "x" CHECK ("rateio_escopo" IN ('GERAL', 'POR_ITEM'));`;
  assert.ok(classificar(comCheck).violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'));
});

test('B1d: P3-03 (D-PROD-158) classificada SOZINHA, como na release (P3-01 e P3-02 já estão na main; aplicada em produção antes do Patrimônio): só OperacaoFinanceira.excluido_em/retificado_em anuláveis numa tabela antiga e a tabela nova de eventos', () => {
  const c = classificarMigrations([ler('20261109300000_gestao_p3_03_editar_excluir')]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.expand, true);
  assert.deepEqual(c.tabelas_novas, ['OperacaoFinanceiraEvento']);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, ['OperacaoFinanceira.excluido_em', 'OperacaoFinanceira.retificado_em']);
  // Sem a tabela da P3-01 como "nova": NOT NULL, DEFAULT ou CHECK nas colunas novas da tabela antiga são recusados.
  const base = ler('20261109300000_gestao_p3_03_editar_excluir').sql;
  const casos = [
    `${base}\nALTER TABLE "OperacaoFinanceira" ADD CONSTRAINT "x" CHECK ("excluido_em" IS NULL OR "status" = 'CANCELADO');`,
    base.replace('ADD COLUMN "excluido_em" TIMESTAMP(3);', 'ADD COLUMN "excluido_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;'),
    `${base}\nUPDATE "OperacaoFinanceira" SET "retificado_em" = now();`,
  ];
  for (const sql of casos) assert.ok(classificar(sql).violacoes.length > 0, sql.slice(-120));
});

test('B1c: Patrimônio P1-01 (D-PROD-157) classificado SOZINHO, como na release (a P3-02 já está na main): expand, exatamente as 10 tabelas novas (com o vínculo combustível × produto da R2), nenhuma coluna nem constraint em tabela antiga (Produto intacto)', () => {
  const m = ler('20261110100000_patrimonio_p1_01_cadastros');
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.expand, true);
  assert.deepEqual(c.tabelas_novas, [
    'BemPatrimonial', 'FamiliaPatrimonial', 'MedicaoBem', 'PerfilMedicao', 'TanqueBem', 'TanqueBemCombustivel', 'TipoCombustivel',
    'TipoCombustivelProduto', 'TipoPatrimonial', 'TipoPatrimonialPerfil',
  ]);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  // A coerência Produto.empresa_id = vínculo.empresa_id NÃO vira unique em Produto (tabela antiga): seria recusado.
  const comUnique = `${m.sql}\nCREATE UNIQUE INDEX "Produto_cliente_id_empresa_id_id_key" ON "Produto"("cliente_id", "empresa_id", "id");`;
  assert.ok(classificar(comUnique).violacoes.some((v) => v.codigo === 'UNIQUE_EM_TABELA_ANTIGA'));
});

test('B1e: Patrimônio P1-02 (D-PROD-159) classificado SOZINHO, como na release (a P1-01 já está na main): expand, exatamente as 3 tabelas novas de abastecimento, nenhuma coluna nem constraint em tabela antiga (BemPatrimonial e MovimentacaoEstoque intactos)', () => {
  const m = ler('20261110200000_patrimonio_p1_02_abastecimentos');
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.expand, true);
  assert.deepEqual(c.tabelas_novas, ['AbastecimentoBem', 'AbastecimentoBemConsumoLote', 'ConversaoCombustivelProduto']);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  // A leitura do medidor vive na tabela nova: aceitar 'ABASTECIMENTO' no CHECK do bem, um unique de empresa no bem
  // ou uma coluna DATE obrigatória no movimento seriam DDL em tabela antiga e são recusados (D-PROD-400: a DATE
  // anulável sem DEFAULT passou a ser aditiva; NOT NULL continua recusada).
  const casos = {
    [`ALTER TABLE "BemPatrimonial" ADD CONSTRAINT "BemPatrimonial_medidor_origem_abastecimento_check" CHECK ("medidor_origem" IS NULL OR "medidor_origem" IN ('CADASTRO_INICIAL', 'AJUSTE_CADASTRO', 'ABASTECIMENTO'));`]: 'ALTER_EM_TABELA_ANTIGA',
    [`ALTER TABLE "BemPatrimonial" DROP CONSTRAINT "BemPatrimonial_medidor_origem_check";`]: 'ALTER_EM_TABELA_ANTIGA',
    [`CREATE UNIQUE INDEX "BemPatrimonial_cliente_id_empresa_id_id_key" ON "BemPatrimonial"("cliente_id", "empresa_id", "id");`]: 'UNIQUE_EM_TABELA_ANTIGA',
    [`ALTER TABLE "MovimentacaoEstoque" ADD COLUMN "abastecimento_data" DATE NOT NULL;`]: 'ALTER_EM_TABELA_ANTIGA',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const r = classificar(`${m.sql}\n${ddl}\n`);
    assert.equal(r.expand, false, ddl);
    assert.deepEqual(r.violacoes.map((v) => v.codigo), [codigo], ddl);
  }
  // O bloco DO pinado não pode citar tabela antiga: incluir 'TanqueBem' na lista muda o hash e cita tabela antiga.
  const doComAntiga = m.sql.replace("ARRAY['AbastecimentoBem',", "ARRAY['TanqueBem','AbastecimentoBem',");
  assert.notEqual(doComAntiga, m.sql);
  assert.deepEqual(classificar(doComAntiga).violacoes.map((v) => v.codigo).sort(), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // 1 byte a mais no arquivo pinado → checksum divergente.
  assert.deepEqual(classificarMigrations([{ ...m, sql: `${m.sql}\n` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B2: padrão = RECUSAR — cada caso negativo é violação com código estável', () => {
  const casos = {
    'CREATE OR REPLACE FUNCTION f() RETURNS int AS $f$ SELECT 1 $f$ LANGUAGE sql;': 'SQL_NAO_RECONHECIDO',
    'CREATE OR REPLACE VIEW "v" AS SELECT 1;': 'SQL_NAO_RECONHECIDO',
    'GRANT ALL ON TABLE "Lote" TO anon;': 'SQL_NAO_RECONHECIDO',
    'REVOKE ALL ON TABLE "Usuario" FROM maike_vercel;': 'SQL_NAO_RECONHECIDO',
    'CREATE TRIGGER t AFTER INSERT ON "Lote" FOR EACH ROW EXECUTE FUNCTION f();': 'SQL_NAO_RECONHECIDO',
    'COPY "Lote" FROM \'/tmp/x\';': 'SQL_NAO_RECONHECIDO',
    'INSERT INTO "Lote" ("id") VALUES (\'x\');': 'SQL_NAO_RECONHECIDO',
    'SELECT pg_terminate_backend(1);': 'SQL_NAO_RECONHECIDO',
    "DO $$ BEGIN EXECUTE 'DELETE FROM \"Lote\"'; END $$;": 'DO_NAO_RECONHECIDO',
    'ALTER TABLE "Lote" DROP COLUMN "x";': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Lote" ALTER COLUMN "a" SET NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Lote" RENAME COLUMN "a" TO "b";': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Lote" ADD COLUMN "z" INTEGER NOT NULL DEFAULT 0;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Lote" ADD CONSTRAINT "c" CHECK ("x" > 0);': 'ALTER_EM_TABELA_ANTIGA',
    'TRUNCATE "Lote";': 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "Lote";': 'SQL_NAO_RECONHECIDO',
    'UPDATE "Lote" SET x = 1;': 'SQL_NAO_RECONHECIDO',
    'DELETE FROM "Lote";': 'SQL_NAO_RECONHECIDO',
    'CREATE UNIQUE INDEX "u" ON "Lote"("x");': 'UNIQUE_EM_TABELA_ANTIGA',
  };
  for (const [sql, codigo] of Object.entries(casos)) {
    const c = classificar(BASE + sql);
    assert.equal(c.expand, false, sql);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${sql} → ${JSON.stringify(c.violacoes)}`);
  }
});

test('B3: manifesto — migration fora da lista ou com 1 byte diferente é recusada; DO de RLS só com hash auditado e tabela nova', () => {
  const [a] = NOMES.map(ler);
  assert.equal(classificarMigrations([{ ...a, sql: `${a.sql}\n` }]).violacoes[0].codigo, 'MIGRATION_CHECKSUM_DIVERGENTE');
  assert.equal(classificarMigrations([{ nome: '29990101000000_x', sql: BASE }]).violacoes[0].codigo, 'MIGRATION_NAO_APROVADA');
  const doNovo = `${BASE}DO $$ BEGIN EXECUTE 'ALTER TABLE public."Nova" ENABLE ROW LEVEL SECURITY'; END $$;`;
  assert.ok(classificar(doNovo).violacoes.some((v) => v.codigo === 'DO_NAO_RECONHECIDO'), 'DO não auditado é recusado mesmo sobre tabela nova');
});

test('B4: compatível com o backend antigo passa (tabela nova, coluna anulável + FK para tabela nova, índice não-único)', () => {
  const sql = `${BASE}ALTER TABLE "Nova" ADD CONSTRAINT "n_ok" CHECK ("id" <> '');
ALTER TABLE "Lote" ADD COLUMN "nova_id" VARCHAR(64);
ALTER TABLE "Lote" ADD CONSTRAINT "f" FOREIGN KEY ("cliente_id", "nova_id") REFERENCES "Nova"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "i" ON "Lote"("cliente_id", "nova_id");
-- DROP TABLE "Lote"; (comentário não conta)`;
  assert.deepEqual(classificar(sql).violacoes, []);
});

test('B5: histórico do alvo — extra, checksum divergente, parcial ou pendência fora do manifesto → PREMERGE_MIGRATIONS_NAO_COMPROVADAS', () => {
  const locais = [{ nome: '20250101000000_base', checksum: 'b' }, ...NOMES.map((n) => ({ nome: n, checksum: MIGRATIONS_APROVADAS[n] }))];
  const ok = (n, c = 'b') => ({ migration_name: n, checksum: c, finished_at: new Date(), rolled_back_at: null });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: [ok('20250101000000_base')] }), { ok: true, codigo: null, pendentes: NOMES, falhas: [] });
  const casos = [
    [ok('20250101000000_base'), ok('29990101000000_extra')],
    [ok('20250101000000_base', 'outro')],
    [ok('20250101000000_base'), { migration_name: NOMES[0], checksum: MIGRATIONS_APROVADAS[NOMES[0]], finished_at: null, rolled_back_at: null }],
    [],
  ];
  for (const linhas of casos) assert.equal(conferirHistoricoRemoto({ locais, linhas }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', JSON.stringify(linhas));
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [ok('20250101000000_base'), ok(NOMES[0], MIGRATIONS_APROVADAS[NOMES[0]])] }).ok, true, 'aplicação parcial do manifesto ainda é retomável');
});

test('B5b: checksum histórico "manual" só é aceito para as 4 migrations documentadas; em qualquer outra é divergência', () => {
  const hist = '20260908174141_p3_foundation';
  const locais = [{ nome: hist, checksum: 'x' }, { nome: '20250101000000_base', checksum: 'b' }, ...NOMES.map((n) => ({ nome: n, checksum: MIGRATIONS_APROVADAS[n] }))];
  const ok = (n, c) => ({ migration_name: n, checksum: c, finished_at: new Date(), rolled_back_at: null });
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [ok(hist, 'manual'), ok('20250101000000_base', 'b')] }).ok, true);
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [ok(hist, 'manual'), ok('20250101000000_base', 'manual')] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [ok(hist, 'outro'), ok('20250101000000_base', 'b')] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
});

test('B6: runner — --base proibido, SHA inválido/errado → exit 3; nunca imprime URL', () => {
  const env = { ...process.env, MIGRATION_DATABASE_URL: 'postgresql://u:SEGREDO@h:5432/d', MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: '1' };
  const run = (...a) => spawnSync('node', ['scripts/deploy/premerge-migrate.mjs', ...a], { encoding: 'utf8', env });
  const r1 = run('--sha', 'a'.repeat(40), '--base', 'HEAD~1');
  assert.equal(r1.status, 3);
  assert.match(r1.stderr, /BASE_FIXA/);
  assert.equal(run('--sha', 'abc', '--aplicar').status, 3);
  const r3 = run('--sha', '0'.repeat(40), '--aplicar');
  assert.equal(r3.status, 3);
  assert.match(r3.stderr, /HEAD_DIVERGENTE/);
  for (const r of [r1, r3]) assert.doesNotMatch(r.stdout + r.stderr, /SEGREDO|postgresql:\/\//);
});

test('B7: runner no HEAD atual — sem credenciais só há análise local declarada "alvo remoto NÃO verificado"', () => {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const sujo = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() !== '';
  const env = { ...process.env, MIGRATION_DATABASE_URL: '', MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: '' };
  const r = spawnSync('node', ['scripts/deploy/premerge-migrate.mjs', '--sha', head], { encoding: 'utf8', env });
  if (sujo) return assert.match(r.stderr, /ARVORE_SUJA/);
  if (/MAIN_INDISPONIVEL|MAIN_DEFASADA/.test(r.stderr)) return assert.equal(r.status, 3); // CI sem remoto/defasado: fecha
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /alvo remoto NÃO verificado/);
  const a = spawnSync('node', ['scripts/deploy/premerge-migrate.mjs', '--sha', head, '--aplicar'], { encoding: 'utf8', env });
  assert.equal(a.status, 3);
  assert.match(a.stderr, /ALVO_SEM_CONFIGURACAO/);
});

/**
 * Repositório git descartável que reproduz a release de UMA migration CONTRACT (`nome`): `origin` (bare) com a
 * main = todas as migrations da pasta menos `nome`, e HEAD = main + `nome`. Árvore limpa e `origin/main` = remota,
 * então o runner real chega às barreiras do CONTRACT independentemente do estado desta árvore. As OUTRAS CONTRACT
 * (D-PROD-162, D-PROD-183, D-PROD-187, D-PROD-194, D-PROD-195 ou D-PROD-197) ficam na main: a release continua ISOLADA (uma só migration nova) e nada do manifesto falta.
 */
const repoDaReleaseContract = (nome) => {
  const dir = mkdtempSync(join(tmpdir(), 'maike-premerge-contract-'));
  const origem = join(dir, 'origin.git');
  const trabalho = join(dir, 'trabalho');
  const g = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=teste', '-c', 'user.email=teste@exemplo.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origem]);
  mkdirSync(trabalho);
  g(trabalho, 'init', '-q', '-b', 'main');
  const raiz = 'backend/prisma/migrations';
  for (const d of readdirSync(raiz)) if (d !== nome) cpSync(join(raiz, d), join(trabalho, raiz, d), { recursive: true });
  g(trabalho, 'add', '-A');
  g(trabalho, 'commit', '-q', '-m', 'main');
  g(trabalho, 'remote', 'add', 'origin', origem);
  g(trabalho, 'push', '-q', 'origin', 'main');
  g(trabalho, 'fetch', '-q', 'origin');
  g(trabalho, 'checkout', '-q', '-b', 'release');
  cpSync(join(raiz, nome), join(trabalho, raiz, nome), { recursive: true });
  g(trabalho, 'add', '-A');
  g(trabalho, 'commit', '-q', '-m', 'release');
  return { dir, trabalho, sha: g(trabalho, 'rev-parse', 'HEAD') };
};

const SCRIPT_PREMERGE = resolve('scripts/deploy/premerge-migrate.mjs');
const URL_FALSA = 'postgresql://u:SEGREDO@db.exemplo.invalid:5432/d';
const SEM_ALVO = { MIGRATION_DATABASE_URL: '', MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: '' };
const COM_ALVO = { MIGRATION_DATABASE_URL: URL_FALSA, MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: '7692130048193495360' };
/** Roda o runner real no repositório descartável, no SHA da release. */
const runnerDaRelease = (repo) => (env, ...a) => spawnSync(process.execPath, [SCRIPT_PREMERGE, '--sha', repo.sha, ...a], { cwd: repo.trabalho, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60_000 });
const semSegredo = (r) => assert.doesNotMatch(r.stdout + r.stderr, /SEGREDO|postgresql:\/\/|exemplo\.invalid/);
/** CONTRACT_NAO_AUTORIZADO ANTES de qualquer conexão ao alvo, sem URL na saída. */
const recusadoSemConectar = (r, decisao) => {
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /RECUSADO CONTRACT_NAO_AUTORIZADO/);
  assert.ok(r.stderr.includes(`exigem --contract ${decisao} exato`), r.stderr);
  assert.doesNotMatch(r.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS|alvo indisponível/, 'recusou ANTES de qualquer conexão');
  semSegredo(r);
};

test('B9 (D-PROD-162): runner real sobre a release do CONTRACT — análise local declara o CONTRACT; verificar/aplicar exigem --contract D-PROD-162 exato ANTES de conectar; nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_C);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    assert.match(analise.stdout, /ANÁLISE LOCAL OK \(CONTRACT D-PROD-162: 13 tabelas removidas, 2 CHECKs alargados\) — alvo remoto NÃO verificado/);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    // Isolada: a D-PROD-183, a D-PROD-187, a D-PROD-194, a D-PROD-195, a D-PROD-197 e a D-PROD-200 estão na main desta release sintética, então a única migration nova é a D-PROD-162.
    assert.deepEqual(json.migrations_novas, [NOME_C]);
    assert.deepEqual(json.contract.map((k) => k.decisao), ['D-PROD-162']);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-162').status, 0, 'a análise local aceita a decisão certa');
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-162');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-999'),
      run(COM_ALVO, '--verificar-alvo', '--contract'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-183'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-187'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-194'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-195'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-197'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-200'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-162');
    // Com a decisão exata a barreira passa e o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-162');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B13 (D-PROD-183): runner real sobre a release do DROP COLUMN de TipoTarefa — análise local declara as 4 colunas removidas; verificar/aplicar exigem --contract D-PROD-183 exato ANTES de conectar (a decisão da D-PROD-162 não serve); nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_T);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    assert.ok(analise.stdout.includes('ANÁLISE LOCAL OK (CONTRACT D-PROD-183: 4 colunas removidas (TipoTarefa.exige_area, TipoTarefa.pode_ter_produto, TipoTarefa.pode_ter_maquina, TipoTarefa.pode_ter_implemento)) — alvo remoto NÃO verificado'), analise.stdout);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    // Isolada: a D-PROD-162, a D-PROD-187, a D-PROD-194, a D-PROD-195, a D-PROD-197 e a D-PROD-200 estão na main desta release sintética, então a única nova é a D-PROD-183.
    assert.deepEqual(json.migrations_novas, [NOME_T]);
    assert.deepEqual(json.contract, [CONTRACT_T]);
    assert.deepEqual(json.tabelas_novas, []);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-183').status, 0, 'a análise local aceita a decisão certa');
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-183');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-162'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-162'),
      run(COM_ALVO, '--aplicar', '--contract', 'd-prod-183'), run(COM_ALVO, '--verificar-alvo', '--contract'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-200'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-183');
    // Com a decisão exata a barreira passa e o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-183');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

/** D-PROD-190 (Fatia C) — ApontamentoAtividade: EXPAND puro, só a tabela nova (nenhuma tabela antiga alterada). */
const NOME_A = '20261113700000_apontamento_atividade';

test('B14a (D-PROD-190): ApontamentoAtividade classificado SOZINHO, como na release (a D-PROD-183 já está na main): EXPAND puro, só a tabela nova, nenhuma coluna nem constraint em tabela antiga, DO de RLS pinado citando só a tabela nova; --contract é inesperado', () => {
  const m = ler(NOME_A);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(c.tabelas_novas, ['ApontamentoAtividade']);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  // Release EXPAND: sem --contract passa; qualquer --contract (inclusive o número desta decisão) é inesperado.
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_A], classificacao: c, autorizacao: undefined }), { ok: true, codigo: null });
  for (const autorizacao of ['D-PROD-190', 'D-PROD-183', '']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_A], classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_INESPERADO' }, autorizacao);
  }
  assert.equal(envDoDeployMigrate({ env: { PATH: '/bin' }, classificacao: c, autorizacao: 'D-PROD-190' }).MIGRATION_CONTRACT_AUTORIZADO, undefined);
  // Área e lançamento de tarefa só têm unique (cliente_id, id): a empresa deles é conferida no SERVIÇO, porque um
  // unique por empresa nas tabelas antigas seria DDL fora do EXPAND (recusado); idem CHECK/coluna NOT NULL em tabela antiga.
  const casos = {
    'CREATE UNIQUE INDEX "AreaPastagem_cliente_id_empresa_id_id_key" ON "AreaPastagem"("cliente_id", "empresa_id", "id");': 'UNIQUE_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "LancamentoTarefa_cliente_id_empresa_id_id_key" ON "LancamentoTarefa"("cliente_id", "empresa_id", "id");': 'UNIQUE_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoAtividade" ADD CONSTRAINT "x" CHECK ("ativo" IS NOT NULL);': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "BemPatrimonial" ADD COLUMN "ultimo_apontamento_id" VARCHAR(64) NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'DELETE FROM "TipoAtividade";': 'SQL_NAO_RECONHECIDO',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const r = classificar(`${m.sql}\n${ddl}\n`);
    assert.equal(r.expand, false, ddl);
    assert.deepEqual(r.violacoes.map((v) => v.codigo), [codigo], ddl);
  }
  // Na tabela nova, um CHECK continua aceito (o classificador permitiria endurecer o domínio depois, com novo pin).
  assert.deepEqual(classificar(`${m.sql}\nALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_status_check" CHECK ("status" IN ('CONFIRMADO', 'CANCELADO'));\n`).violacoes, []);
  // O bloco DO pinado não pode citar tabela antiga: incluir 'TipoAtividade' na lista muda o hash e cita tabela antiga.
  const doComAntiga = trocar(m.sql, "ARRAY['ApontamentoAtividade']", "ARRAY['TipoAtividade','ApontamentoAtividade']");
  assert.deepEqual(codigos(classificar(doComAntiga)), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // 1 byte a mais no arquivo pinado → checksum divergente; sem a entrada no manifesto → não aprovada.
  assert.deepEqual(classificarMigrations([{ ...m, sql: `${m.sql}\n` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
  const semEntrada = Object.fromEntries(Object.entries(MIGRATIONS_APROVADAS).filter(([n]) => n !== NOME_A));
  assert.deepEqual(classificarMigrations([m], { manifesto: semEntrada }).violacoes.map((v) => v.codigo), ['MIGRATION_NAO_APROVADA']);
  // Sem o hash do DO na allowlist, o mesmo arquivo é recusado (o pin do DO é desta decisão, não herdado).
  const semDo = DO_RLS_APROVADOS.filter((h) => h !== '5da2c547f176a4c49841f52ce19922b9f7c3150d3b1851cdc8e0554e408f1867');
  assert.equal(semDo.length, DO_RLS_APROVADOS.length - 1);
  assert.deepEqual(codigos(classificarMigrations([m], { doAprovados: semDo })), ['DO_NAO_RECONHECIDO']);
});

test('B14b (D-PROD-190): runner real sobre a release do ApontamentoAtividade — análise local EXPAND sem rótulo CONTRACT; --contract é CONTRACT_INESPERADO; verificar o alvo não pede --contract e segue para a conexão; nunca imprime URL', () => {
  // O mesmo repositório descartável dos CONTRACT serve para uma release EXPAND: main = pasta sem NOME_A, HEAD = main + NOME_A.
  const repo = repoDaReleaseContract(NOME_A);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    assert.ok(analise.stdout.includes('premerge-migrate: ANÁLISE LOCAL OK — alvo remoto NÃO verificado'), analise.stdout);
    assert.doesNotMatch(analise.stdout, /CONTRACT D-PROD/);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'EXPAND');
    assert.equal(json.expand, true);
    assert.deepEqual(json.migrations_novas, [NOME_A]);
    assert.deepEqual(json.contract, []);
    assert.deepEqual(json.tabelas_novas, ['ApontamentoAtividade']);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    for (const r of [run(SEM_ALVO, '--contract', 'D-PROD-190'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-183')]) {
      assert.equal(r.status, 3, r.stderr);
      assert.match(r.stderr, /RECUSADO CONTRACT_INESPERADO/);
      semSegredo(r);
    }
    const semConfig = run(SEM_ALVO, '--aplicar');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    // Sem CONTRACT a barreira de autorização não existe: o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const verificar = run(COM_ALVO, '--verificar-alvo');
    assert.equal(verificar.status, 3);
    assert.doesNotMatch(verificar.stderr, /CONTRACT_/);
    assert.match(verificar.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(verificar);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B15a (D-PROD-187): a migration CONTRACT classificada SOZINHA, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna em tabela antiga, e o descritor com as 16 colunas, a FK e o índice do ícone, a tabela renomeada e os 4 nomes novos', () => {
  const c = classificarMigrations([ler(NOME_D)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, [], 'o RENAME não conta como tabela nova');
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_D]);
  // O arquivo é o ensaiado (PG 16, ensaio e teste da migration), byte a byte.
  assert.equal(sha256(SQL_D), '83ca58a07439a1cf4e12671fd5f6b89bf62be2aef7ff64112cca6f1418d37e1c');
  assert.equal(MIGRATIONS_APROVADAS[NOME_D], sha256(SQL_D));
});

test('B15b (D-PROD-187): a entrada de MIGRATIONS_CONTRACT_APROVADAS é congelada e o conteúdo pinado é o do arquivo — guarda, nenhum DROP TABLE, literais CategoriaManejo e CADCATEGORIA e as 23 instruções exatas', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_D];
  assert.ok(NOME_D in MIGRATIONS_APROVADAS, 'quem é CONTRACT também está no manifesto (checksum pinado)');
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-187');
  assert.equal(k.guarda_sha256, '0efa2ef32dd4faf3d2419896521a6a62552f89c1af8d151b6cf1eb2495c3e384');
  assert.deepEqual(k.drop, []);
  assert.deepEqual(k.literais_guarda, ['CategoriaManejo', 'CADCATEGORIA']);
  assert.equal(k.alter_antigas.length, 23);
  assert.deepEqual(k.alter_antigas, ALTER_D);
  // O hash pinado é o do corpo da guarda do arquivo (sem comentários, espaços normalizados) e cada texto pinado está nele uma vez.
  const corpo = SQL_D.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1];
  assert.equal(sha256(corpo.replace(/\s+/g, ' ').trim()), k.guarda_sha256);
  for (const a of k.alter_antigas) assert.equal(SQL_D.split(`${a};`).length, 2, a);
  // O número da decisão fica fora do migration.sql (renumerar nunca muda o checksum aplicado).
  assert.doesNotMatch(SQL_D, /D-PROD-187/);
});

test('B15c (D-PROD-187): as 23 instruções são EXATAMENTE as do contrato, na ordem — CASCADE, IF EXISTS, CONCURRENTLY, troca de ordem, RENAME para outro nome, RENAME COLUMN no lugar do DROP, outra tabela ou uma faltando → CONTRACT_ALTER_FORA_DO_CONTRATO', () => {
  const [FK, IDX, RACA, OFICIAL] = ALTER_D.map((a) => `${a};`);
  const ICONE = `${ALTER_D[17]};`;
  const RENOMEIA = `${ALTER_D[18]};`;
  const ULTIMA = `${ALTER_D[22]};`;
  const casos = {
    fkCascade: [trocar(SQL_D, FK, FK.replace(';', ' CASCADE;')), 0],
    indiceIfExists: [trocar(SQL_D, IDX, 'DROP INDEX IF EXISTS "CategoriaManejo_cliente_id_catalogo_categoria_visual_id_idx";'), 1],
    indiceConcurrently: [trocar(SQL_D, IDX, 'DROP INDEX CONCURRENTLY "CategoriaManejo_cliente_id_catalogo_categoria_visual_id_idx";'), 1],
    semFk: [trocar(SQL_D, `${FK}\n`, ''), 0],
    colunaCascade: [trocar(SQL_D, RACA, RACA.replace(';', ' CASCADE;')), 2],
    ordem: [trocar(SQL_D, `${RACA}\n${OFICIAL}`, `${OFICIAL}\n${RACA}`), 2],
    renameColumn: [trocar(SQL_D, ICONE, 'ALTER TABLE "CategoriaManejo" RENAME COLUMN "catalogo_categoria_visual_id" TO "icone_antigo";'), 17],
    outraTabela: [trocar(SQL_D, OFICIAL, 'ALTER TABLE "Lote" DROP COLUMN "categoria_oficial";'), 3],
    outroNome: [trocar(SQL_D, RENOMEIA, 'ALTER TABLE "CategoriaManejo" RENAME TO "CADCATEGORIAS";'), 18],
    renameIfExists: [trocar(SQL_D, RENOMEIA, 'ALTER TABLE IF EXISTS "CategoriaManejo" RENAME TO "CADCATEGORIA";'), 18],
    faltando: [trocar(SQL_D, ULTIMA, ''), 22],
    numaSo: [trocar(SQL_D, `${RACA}\n${OFICIAL}`, 'ALTER TABLE "CategoriaManejo" DROP COLUMN "raca", DROP COLUMN "categoria_oficial";'), 2],
  };
  for (const [caso, [sql, posicao]] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_D, caso);
    const c = classificarContractD(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, new RegExp(`^posição ${posicao}: esperado `), `${caso}: ${c.violacoes[0].detalhe}`);
  }
});

test('B15d (D-PROD-187): o que vem depois das 23 cai no caminho EXPAND do resto — mais um RENAME (tabela, índice, coluna ou constraint), DROP INDEX, DROP COLUMN, UNIQUE, DELETE e DROP TABLE recusados; tabela nova aceita como sempre', () => {
  const casos = {
    'ALTER TABLE "CADCATEGORIA" RENAME TO "CategoriaManejo";': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "CADCATEGORIA" RENAME COLUMN "nome" TO "nome_categoria";': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Lote" RENAME CONSTRAINT "Lote_pkey" TO "LOTE_pkey";': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER INDEX "Lote_cliente_id_id_key" RENAME TO "x";': 'SQL_NAO_RECONHECIDO',
    'DROP INDEX "CADCATEGORIA_cliente_id_empresa_id_idx";': 'SQL_NAO_RECONHECIDO',
    'ALTER TABLE "CADCATEGORIA" DROP COLUMN "sigla";': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "CADCATEGORIA_cliente_id_nome_key" ON "CADCATEGORIA"("cliente_id", "nome");': 'UNIQUE_EM_TABELA_ANTIGA',
    'DELETE FROM "CADCATEGORIA";': 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "CatalogoCategoriaVisual";': 'SQL_NAO_RECONHECIDO',
  };
  for (const [ddl, codigo] of Object.entries(casos)) assert.deepEqual(codigos(classificarContractD(`${SQL_D}\n${ddl}\n`)), [codigo], ddl);
  // O RENAME só existe como texto pinado: no caminho EXPAND (outra migration qualquer) ele é recusado.
  assert.deepEqual(codigos(classificar('ALTER TABLE "CategoriaManejo" RENAME TO "CADCATEGORIA";\n')), ['ALTER_EM_TABELA_ANTIGA']);
  assert.deepEqual(codigos(classificar('ALTER INDEX "CategoriaManejo_pkey" RENAME TO "CADCATEGORIA_pkey";\n')), ['SQL_NAO_RECONHECIDO']);
  // Controle positivo: CREATE TABLE e índice não-único depois do recorte são o EXPAND de sempre.
  const comNova = classificarContractD(`${SQL_D}\n${BASE}CREATE INDEX "Nova_cliente_id_idx" ON "Nova"("cliente_id");\n`);
  assert.deepEqual(comNova.violacoes, []);
  assert.deepEqual(comNova.tabelas_novas, ['Nova']);
  assert.deepEqual(comNova.contract, [CONTRACT_D]);
});

test('B15e (D-PROD-187): a guarda é a PRIMEIRA instrução e tem o hash pinado — alterada → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE; citando outra tabela → DO_EM_TABELA_ANTIGA', () => {
  for (const [de, para] of [
    ['IF n_colunas <> 16 THEN', 'IF n_colunas <> 15 THEN'],
    ['IF (total > 0 OR esperada IS NOT NULL) AND', 'IF esperada IS NOT NULL AND'],
    ["AND k.conname = 'CategoriaManejo_catalogo_categoria_visual_id_fkey'));", "AND k.contype = 'f'));"],
    ['|catalogo_categoria_visual_id)\\M', ')\\M'],
  ]) {
    assert.deepEqual(codigos(classificarContractD(trocar(SQL_D, de, para))), ['CONTRACT_GUARDA_NAO_RECONHECIDA'], de);
  }
  const inicio = SQL_D.indexOf('-- 1. Guarda');
  const fim = SQL_D.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_D.slice(0, inicio) + SQL_D.slice(fim);
  assert.ok(!semGuarda.includes('n_colunas'));
  assert.deepEqual(codigos(classificarContractD(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  const antes = classificarContractD(`CREATE INDEX "x_idx" ON "CategoriaManejo"("id");\n${SQL_D}`);
  assert.deepEqual(codigos(antes), ['CONTRACT_GUARDA_AUSENTE']);
  // Guarda (com hash repinado num contrato sintético) que cita outra tabela: os literais só deixam CategoriaManejo e CADCATEGORIA.
  const outra = trocar(SQL_D, `tabela := to_regclass('public."CategoriaManejo"');`, `tabela := to_regclass('public."Lote"');`);
  const corpo = outra.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  const contratos = { [NOME_D]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_D], guarda_sha256: sha256(corpo) } };
  const c = classificarContractD(outra, { contratos });
  assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(c.violacoes.every((v) => v.detalhe === 'Lote'));
});

test('B15f (D-PROD-187): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado; sem a entrada (ou com o contrato de outra decisão) o nome real é recusado', () => {
  const outro = '20261113400001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_D }], { manifesto: { [outro]: sha256(SQL_D) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(codigos(c), ['ALTER_EM_TABELA_ANTIGA', 'DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO', 'SQL_NAO_RECONHECIDO']);
  assert.equal(c.violacoes.filter((x) => x.codigo === 'ALTER_EM_TABELA_ANTIGA').length, 20, 'DROP CONSTRAINT, 16 DROP COLUMN, RENAME TO e 2 RENAME CONSTRAINT');
  assert.equal(c.violacoes.filter((x) => x.codigo === 'SQL_NAO_RECONHECIDO').length, 3, 'DROP INDEX e 2 ALTER INDEX … RENAME');
  assert.equal(classificarMigrations([ler(NOME_D)], { contratos: {} }).ok, false);
  assert.equal(classificarMigrations([ler(NOME_D)], { contratos: { [NOME_T]: MIGRATIONS_CONTRACT_APROVADAS[NOME_T] } }).ok, false);
  // O contrato de um nome não serve ao SQL do outro: guarda e instruções da D-PROD-183 não batem com o arquivo da D-PROD-187.
  assert.deepEqual(codigos(classificarContractT(SQL_D)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
});

test('B15g (D-PROD-187): conferirReleaseContract — a D-PROD-187 sozinha só com --contract D-PROD-187 exato; junto com outra migration ou com outra CONTRACT é CONTRACT_NAO_ISOLADO; --contract D-PROD-187 sem CONTRACT é inesperado', () => {
  const comD = classificarMigrations([ler(NOME_D)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_D], classificacao: comD, autorizacao: 'D-PROD-187' }), { ok: true, codigo: null });
  for (const autorizacao of ['D-PROD-183', 'D-PROD-162', 'D-PROD-194', '', undefined, null, 'd-prod-187', ' D-PROD-187', 'D-PROD-187 ']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_D], classificacao: comD, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  const ATIV = '20261113100000_tipo_atividade_cadastro';
  const comOutra = classificarMigrations([ler(ATIV), ler(NOME_D)]);
  assert.deepEqual(comOutra.violacoes, []);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [ATIV, NOME_D], classificacao: comOutra, autorizacao: 'D-PROD-187' }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' });
  const duas = classificarMigrations([ler(NOME_T), ler(NOME_D)]);
  assert.deepEqual(duas.violacoes, []);
  for (const autorizacao of ['D-PROD-183', 'D-PROD-187', undefined]) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_T, NOME_D], classificacao: duas, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, String(autorizacao));
  }
  const semC = classificarMigrations([ler(ATIV)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [ATIV], classificacao: semC, autorizacao: 'D-PROD-187' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B15h (D-PROD-187): contractsPendentes com as três CONTRACT locais — produção hoje (D-PROD-162 e D-PROD-183 concluídas) deixa só a D-PROD-187 pendente; aberta ou revertida continua pendente; as três concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = [NOME_C, '20261113100000_tipo_atividade_cadastro', NOME_T, NOME_D];
  const PEND_D = { nome: NOME_D, decisao: 'D-PROD-187' };
  const producao = [linha(NOME_C), linha(NOME_T)];
  assert.deepEqual(contractsPendentes({ locais, linhas: producao }), [PEND_D], 'produção hoje');
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }).map((p) => p.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187']);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_D)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_D, { finished_at: null })] }), [PEND_D], 'falha aberta continua pendente');
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_D, { rolled_back_at: new Date() })] }), [PEND_D], 'revertida continua pendente');
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_D), linhas: producao }), [], 'sem a pasta local não há o que aplicar');
});

test('B15i (D-PROD-187): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-187 só com a D-PROD-187 sozinha e --contract D-PROD-187; outra decisão ou duas CONTRACT juntas não autorizam', () => {
  const comD = classificarMigrations([ler(NOME_D)]);
  const duas = classificarMigrations([ler(NOME_T), ler(NOME_D)]);
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comD, autorizacao: 'D-PROD-187' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-187');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado', 'o ambiente do runner não é mutado');
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-187' };
  for (const [classificacao, autorizacao] of [[comD, 'D-PROD-183'], [comD, undefined], [comD, 'd-prod-187'], [duas, 'D-PROD-183'], [duas, 'D-PROD-187']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B15j (D-PROD-187): runner real sobre a release de CategoriaManejo → CADCATEGORIA — análise local declara colunas, FK, índice e nomes; verificar/aplicar exigem --contract D-PROD-187 exato ANTES de conectar; nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_D);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    const rotulo = 'ANÁLISE LOCAL OK (CONTRACT D-PROD-187: '
      + `1 constraints removidas (${CONTRACT_D.constraints_removidas[0]}), 1 índices removidos (${CONTRACT_D.indices_removidos[0]}), `
      + `16 colunas removidas (${CONTRACT_D.colunas_removidas.join(', ')}), tabela renomeada (CategoriaManejo→CADCATEGORIA), `
      + `4 nomes renomeados (${CONTRACT_D.nomes_renomeados.join(', ')})) — alvo remoto NÃO verificado`;
    assert.ok(analise.stdout.includes(rotulo), analise.stdout);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    // Isolada: a D-PROD-162 e a D-PROD-183 estão na main desta release sintética (em produção já concluídas), e
    // também a CADCURVAGANHO (D-PROD-189), o ApontamentoAtividade (D-PROD-190), a curva mensal (D-PROD-194), a curva na categoria (D-PROD-195), os padrões do TipoAtividade (D-PROD-197) e a Atividade cabeçalho (D-PROD-200), de nome POSTERIOR a esta: a release adiciona uma migration que ordena
    // antes da última da main, e isso não é migration da main alterada nem migration nova a mais.
    assert.ok(readdirSync(join(repo.trabalho, 'backend/prisma/migrations')).some((d) => d > NOME_D), 'a main da release tem migration de nome posterior');
    assert.deepEqual(json.migrations_novas, [NOME_D]);
    assert.deepEqual(json.contract, [CONTRACT_D]);
    assert.deepEqual(json.tabelas_novas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-187').status, 0, 'a análise local aceita a decisão certa');
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-187');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-183'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-162'),
      run(COM_ALVO, '--aplicar', '--contract', 'd-prod-187'), run(COM_ALVO, '--verificar-alvo', '--contract'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-194'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-195'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-197'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-200'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-187');
    // Com a decisão exata a barreira passa e o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-187');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B15k (D-PROD-187/D-PROD-189/D-PROD-190): ordem de produção — alvo com todas as pastas menos esta CONTRACT concluídas, inclusive a CADCURVAGANHO e o ApontamentoAtividade, de nome POSTERIOR a ela: o histórico confere, a única pendente é a D-PROD-187 e a barreira do CONTRACT a exige; nenhuma conferência depende da ordem dos nomes', () => {
  // As duas EXPAND de nome posterior que produção concluiu ANTES desta CONTRACT, na ordem real: a CADCURVAGANHO
  // (D-PROD-189, 23:18 UTC de 2026-11-13) e depois o ApontamentoAtividade (D-PROD-190, 23:23 UTC).
  const POSTERIORES = ['20261113600000_cadcurvaganho_cadastro', '20261113700000_apontamento_atividade'];
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // Produção no dia desta CONTRACT: as pastas até a última POSTERIOR. As de releases seguintes, com nome depois dela
  // (os itens do apontamento, D-PROD-193, `20261113800000_apontamento_atividade_item`, a curva mensal, D-PROD-194, ver
  // B16k, a curva na categoria, D-PROD-195, ver B18k, os padrões do TipoAtividade, D-PROD-197, ver B19k, o peso
  // objetivo, D-PROD-198, ver B20k, a Atividade cabeçalho, D-PROD-200, ver B21m, as linhas de produto e de máquina,
  // D-PROD-202, ver B22k, as Formulações, D-PROD-203, ver B23k, e a mão de obra e o serviço, D-PROD-207, ver B26k), ainda não existiam: 47 pastas. A EXPAND que a main recebeu depois dela (D-PROD-185,
  // só índices, de nome anterior) não muda o que este teste prova.
  const locais = todas.filter((l) => l.nome <= POSTERIORES.at(-1));
  assert.equal(locais.length, 47);
  for (const n of ['20261113800000_apontamento_atividade_item', NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  for (const p of POSTERIORES) assert.ok(p > NOME_D && locais.some((l) => l.nome === p), p);
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 46 sem a D-PROD-187; por último a CADCURVAGANHO e, depois dela, o ApontamentoAtividade.
  const linhas = locais.filter((l) => l.nome !== NOME_D)
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 46);
  assert.equal(linhas.length, locais.length - 1);
  assert.deepEqual(linhas.slice(-2).map((l) => l.migration_name), POSTERIORES);
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_D], falhas: [] });
  // A ordem das linhas (ou das pastas) não muda nada: conferência por conjunto.
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_D, decisao: 'D-PROD-187' }]);
  // Depois da aplicação (a D-PROD-187 concluída DEPOIS da CADCURVAGANHO e do ApontamentoAtividade): 47, nada pendente, nada a autorizar.
  const depois = [...linhas, { migration_name: NOME_D, checksum: MIGRATIONS_APROVADAS[NOME_D], finished_at: new Date(t0 + 99_000), rolled_back_at: null }];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B16a (D-PROD-194): a migration CONTRACT classificada SOZINHA, como na release: ok, modo CONTRACT, só CADCURVAGANHO como tabela nova (a recriada), nenhuma coluna em tabela antiga e só CADCURVAGANHO removida', () => {
  const c = classificarMigrations([ler(NOME_K)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, ['CADCURVAGANHO']);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_K]);
  // O arquivo é o auditado, byte a byte.
  assert.equal(sha256(SQL_K), 'a18b2845815a637398ccd8d1e0f9cbcbad1bab8e8b628e988d26cf09c302953c');
  assert.equal(MIGRATIONS_APROVADAS[NOME_K], sha256(SQL_K));
  // A tabela volta com os 12 GMD mensais e sem os 3 por estação (estes só aparecem na guarda, antes do DROP).
  const resto = SQL_K.slice(SQL_K.indexOf(DROP_K));
  for (const m of ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']) assert.ok(resto.includes(`"gmd_${m}" DECIMAL(6,3) NOT NULL,`), m);
  assert.doesNotMatch(resto, /gmd_aguas|gmd_transicao|gmd_seca/);
});

test('B16b (D-PROD-194): a entrada de MIGRATIONS_CONTRACT_APROVADAS é congelada e o conteúdo pinado é o do arquivo — guarda, só o DROP TABLE "CADCURVAGANHO", nenhum literal e nenhuma instrução em tabela antiga; o RLS do resto é o corpo já aprovado na D-PROD-189', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_K];
  assert.ok(NOME_K in MIGRATIONS_APROVADAS, 'quem é CONTRACT também está no manifesto (checksum pinado)');
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-194');
  assert.equal(k.guarda_sha256, '3cd5adc49d6e0cab0e155b190d7c095a419b7ddbb0ef617bc5000bc9bdfb0b6d');
  assert.deepEqual(k.drop, ['CADCURVAGANHO']);
  assert.deepEqual(k.literais_guarda, []);
  assert.deepEqual(k.alter_antigas, []);
  // O hash pinado é o do corpo da guarda do arquivo (sem comentários, espaços normalizados); o DROP está nele uma vez.
  const corpos = [...SQL_K.replace(/--[^\n]*/g, '').matchAll(/DO\s+\$\$([\s\S]*?)\$\$\s*;/g)].map((x) => sha256(x[1].replace(/\s+/g, ' ').trim()));
  assert.equal(corpos.length, 2, 'guarda + RLS');
  assert.equal(corpos[0], k.guarda_sha256);
  assert.equal(SQL_K.split(DROP_K).length, 2);
  // O DO de RLS da tabela recriada não é corpo novo: é o mesmo hash da D-PROD-189 (já em DO_RLS_APROVADOS).
  const rls189 = readFileSync('backend/prisma/migrations/20261113600000_cadcurvaganho_cadastro/migration.sql', 'utf8').replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1];
  assert.equal(corpos[1], sha256(rls189.replace(/\s+/g, ' ').trim()));
  assert.ok(DO_RLS_APROVADOS.includes(corpos[1]));
});

test('B16c (D-PROD-194): o DROP é EXATAMENTE DROP TABLE "CADCURVAGANHO" — CASCADE, RESTRICT, IF EXISTS, outra tabela, duas numa instrução só ou ausente → CONTRACT_DROP_FORA_DO_CONTRATO', () => {
  const casos = {
    cascade: trocar(SQL_K, DROP_K, 'DROP TABLE "CADCURVAGANHO" CASCADE;'),
    restrict: trocar(SQL_K, DROP_K, 'DROP TABLE "CADCURVAGANHO" RESTRICT;'),
    ifExists: trocar(SQL_K, DROP_K, 'DROP TABLE IF EXISTS "CADCURVAGANHO";'),
    outraTabela: trocar(SQL_K, DROP_K, 'DROP TABLE "CADESTACOES";'),
    duas: trocar(SQL_K, DROP_K, 'DROP TABLE "CADCURVAGANHO", "CADESTACOES";'),
    ausente: trocar(SQL_K, DROP_K, ''),
  };
  for (const [caso, sql] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_K, caso);
    const c = classificarContractK(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_DROP_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, /^posição 0: esperado DROP TABLE "CADCURVAGANHO" encontrado /, caso);
  }
  assert.match(classificarContractK(casos.ausente).violacoes[0].detalhe, /encontrado CREATE TABLE "CADCURVA/);
});

test('B16d (D-PROD-194): depois do DROP o resto é o EXPAND da tabela recriada — segundo DROP TABLE, DROP de outra tabela, DELETE, UPDATE, TRUNCATE, ALTER e UNIQUE em tabela antiga recusados; sem o CREATE TABLE a CADCURVAGANHO volta a ser antiga', () => {
  const casos = {
    'DROP TABLE "CADCURVAGANHO";': 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "CADESTACOES";': 'SQL_NAO_RECONHECIDO',
    'DELETE FROM "CADCURVAGANHO";': 'SQL_NAO_RECONHECIDO',
    'UPDATE "CADESTACOES" SET "ativo" = false;': 'SQL_NAO_RECONHECIDO',
    'TRUNCATE "CADESTACOES";': 'SQL_NAO_RECONHECIDO',
    'ALTER TABLE "CADESTACOES" ADD COLUMN "x" INTEGER NOT NULL DEFAULT 0;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "CADESTACOES" DROP COLUMN "nome";': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "CADESTACOES_cliente_id_nome_key" ON "CADESTACOES"("cliente_id", "nome");': 'UNIQUE_EM_TABELA_ANTIGA',
  };
  for (const [ddl, codigo] of Object.entries(casos)) assert.deepEqual(codigos(classificarContractK(`${SQL_K}\n${ddl}\n`)), [codigo], ddl);
  // Um segundo DROP logo depois do primeiro (antes da recriação) também cai no resto, e não no recorte.
  const segundoDrop = classificarContractK(trocar(SQL_K, DROP_K, `${DROP_K}\nDROP TABLE "CADESTACOES";`));
  assert.deepEqual(codigos(segundoDrop), ['SQL_NAO_RECONHECIDO']);
  // O DO de RLS do resto não pode citar outra tabela: muda o hash e cita tabela antiga.
  const rlsComAntiga = classificarContractK(trocar(SQL_K, "ARRAY['CADCURVAGANHO']", "ARRAY['CADCURVAGANHO','CADESTACOES']"));
  assert.deepEqual(codigos(rlsComAntiga), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // Sem o CREATE TABLE no resto, a tabela removida não é "nova": índices únicos, FKs/CHECK e RLS sobre ela são recusados.
  const semCreate = classificarContractK(SQL_K.slice(0, SQL_K.indexOf('-- CreateTable')) + SQL_K.slice(SQL_K.indexOf('-- CreateIndex')));
  assert.deepEqual(codigos(semCreate), ['ALTER_EM_TABELA_ANTIGA', 'DO_EM_TABELA_ANTIGA', 'UNIQUE_EM_TABELA_ANTIGA']);
  // Controle positivo: CHECK na tabela recriada e tabela nova depois do recorte são o EXPAND de sempre.
  const ok = classificarContractK(`${SQL_K}\nALTER TABLE "CADCURVAGANHO" ADD CONSTRAINT "x_check" CHECK ("nome" <> '');\n${BASE}`);
  assert.deepEqual(ok.violacoes, []);
  assert.deepEqual(ok.tabelas_novas, ['CADCURVAGANHO', 'Nova']);
  assert.deepEqual(ok.contract, [CONTRACT_K]);
});

test('B16e (D-PROD-194): a guarda é a PRIMEIRA instrução e tem o hash pinado — alterada (vazia, FK externa, colunas, rotinas, trava) → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE', () => {
  const corte = (sql, de, ate) => {
    const i = sql.indexOf(de);
    const j = sql.indexOf(ate);
    assert.ok(i > 0 && j > i, `${de} … ${ate}`);
    return sql.slice(0, i) + sql.slice(j);
  };
  const alteradas = {
    vazia: trocar(SQL_K, 'IF curvas <> 0 THEN', 'IF curvas < 0 THEN'),
    semFkExterna: corte(SQL_K, '  SELECT string_agg(k.conname', '  SELECT string_agg(t.tgname'),
    semRotinas: corte(SQL_K, '  SELECT string_agg(p.oid::regprocedure', 'END $$;'),
    colunas: trocar(SQL_K, 'IF n_antigas <> 3 OR n_outras <> 0 THEN', 'IF n_antigas <> 3 THEN'),
    trava: trocar(SQL_K, 'LOCK TABLE public."CADCURVAGANHO" IN ACCESS EXCLUSIVE MODE;', 'LOCK TABLE public."CADCURVAGANHO" IN SHARE MODE;'),
  };
  for (const [caso, sql] of Object.entries(alteradas)) {
    assert.notEqual(sql, SQL_K, caso);
    assert.deepEqual(codigos(classificarContractK(sql)), ['CONTRACT_GUARDA_NAO_RECONHECIDA'], caso);
  }
  const inicio = SQL_K.indexOf('-- 1. Guarda');
  const fim = SQL_K.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_K.slice(0, inicio) + SQL_K.slice(fim);
  assert.ok(!semGuarda.includes('curvas bigint'));
  assert.deepEqual(codigos(classificarContractK(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  const antes = classificarContractK(`CREATE INDEX "x_idx" ON "CADCURVAGANHO"("id");\n${SQL_K}`);
  assert.deepEqual(codigos(antes), ['CONTRACT_GUARDA_AUSENTE']);
});

test('B16f (D-PROD-194): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado; sem a entrada (ou com os contratos da D-PROD-162/D-PROD-183/D-PROD-187) o nome real é recusado', () => {
  const outro = '20261114100001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_K }], { manifesto: { [outro]: sha256(SQL_K) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(codigos(c), ['DO_NAO_RECONHECIDO', 'SQL_NAO_RECONHECIDO']);
  assert.ok(c.violacoes.some((x) => x.codigo === 'SQL_NAO_RECONHECIDO' && x.detalhe === 'DROP TABLE "CADCURVAGANHO"'), 'o DROP TABLE é recusado');
  // Contrato vazio, ou só as entradas anteriores: nada é aprovado por fora da lista fechada.
  assert.equal(classificarMigrations([ler(NOME_K)], { contratos: {} }).ok, false);
  const antigos = { [NOME_C]: MIGRATIONS_CONTRACT_APROVADAS[NOME_C], [NOME_T]: MIGRATIONS_CONTRACT_APROVADAS[NOME_T], [NOME_D]: MIGRATIONS_CONTRACT_APROVADAS[NOME_D] };
  assert.equal(classificarMigrations([ler(NOME_K)], { contratos: antigos }).ok, false);
  // O contrato de um nome não serve ao SQL do outro: guarda, DROP e alterações das anteriores não batem com o arquivo da D-PROD-194.
  assert.deepEqual(codigos(classificarContract(SQL_K)), ['CONTRACT_DROP_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractT(SQL_K)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractD(SQL_K)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  // E o contrato da D-PROD-194 não serve aos arquivos das anteriores.
  assert.ok(codigos(classificarContractK(SQL_C)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
  assert.ok(codigos(classificarContractK(SQL_T)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
  assert.ok(codigos(classificarContractK(SQL_D)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
});

test('B16g (D-PROD-194): conferirReleaseContract — a D-PROD-194 sozinha só com --contract D-PROD-194 exato; junto com outra migration ou com outra CONTRACT é CONTRACT_NAO_ISOLADO; --contract D-PROD-194 sem CONTRACT é inesperado', () => {
  const comK = classificarMigrations([ler(NOME_K)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_K], classificacao: comK, autorizacao: 'D-PROD-194' }), { ok: true, codigo: null });
  // Os números antigos (D-PROD-190, hoje da PR #269, e D-PROD-191, hoje da PR #271) não autorizam: a decisão da curva mensal é a D-PROD-194.
  for (const autorizacao of ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-189', 'D-PROD-190', 'D-PROD-191', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200', '', undefined, null, 'd-prod-194', ' D-PROD-194', 'D-PROD-194 ']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_K], classificacao: comK, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  // Junto com a criação da tabela (D-PROD-189) ou com outra migration: não isolada.
  const CURVA = '20261113600000_cadcurvaganho_cadastro';
  const comOutra = classificarMigrations([ler(CURVA), ler(NOME_K)]);
  assert.deepEqual(comOutra.violacoes, []);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [CURVA, NOME_K], classificacao: comOutra, autorizacao: 'D-PROD-194' }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' });
  // Com outra CONTRACT (inclusive a Fatia D, D-PROD-187) ou várias: nenhuma autorização isola (a variável do runner oficial tem um só valor).
  for (const lote of [[NOME_C, NOME_K], [NOME_T, NOME_K], [NOME_D, NOME_K], [NOME_C, NOME_T, NOME_K], [NOME_C, NOME_T, NOME_D, NOME_K]]) {
    const c = classificarMigrations(lote.map(ler));
    assert.deepEqual(c.violacoes, []);
    assert.equal(c.contract.length, lote.length);
    for (const autorizacao of ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', undefined]) {
      assert.deepEqual(conferirReleaseContract({ nomesNovas: lote, classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, `${lote.length} CONTRACT, ${autorizacao}`);
    }
  }
  const semK = classificarMigrations([ler(CURVA)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [CURVA], classificacao: semK, autorizacao: 'D-PROD-194' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B16h (D-PROD-194): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-194 só com a D-PROD-194 sozinha e --contract D-PROD-194; outra decisão ou outra CONTRACT junto não autorizam', () => {
  const comK = classificarMigrations([ler(NOME_K)]);
  const duas = classificarMigrations([ler(NOME_T), ler(NOME_K)]);
  const tres = classificarMigrations([ler(NOME_C), ler(NOME_T), ler(NOME_K)]);
  const comFatiaD = classificarMigrations([ler(NOME_D), ler(NOME_K)]);
  const quatro = classificarMigrations([ler(NOME_C), ler(NOME_T), ler(NOME_D), ler(NOME_K)]);
  // Positivo com base 'herdado': prova que a função GRAVA a decisão (não só deixa passar o valor herdado).
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comK, autorizacao: 'D-PROD-194' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-194');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado', 'o ambiente do runner não é mutado');
  // Negativos com base JÁ igual à decisão: prova que ela nunca é herdada.
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-194' };
  for (const [classificacao, autorizacao] of [[comK, 'D-PROD-183'], [comK, 'D-PROD-187'], [comK, 'D-PROD-189'], [comK, 'D-PROD-190'], [comK, 'D-PROD-191'], [comK, undefined], [comK, 'd-prod-194'], [duas, 'D-PROD-194'], [tres, 'D-PROD-194'], [comFatiaD, 'D-PROD-194'], [comFatiaD, 'D-PROD-187'], [quatro, 'D-PROD-194']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B16i (D-PROD-194): contractsPendentes com as quatro CONTRACT locais — produção hoje (D-PROD-162, D-PROD-183 e D-PROD-187 concluídas) deixa só a D-PROD-194 pendente; histórico vazio, as quatro; todas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = [NOME_C, '20261113100000_tipo_atividade_cadastro', NOME_T, NOME_D, '20261113600000_cadcurvaganho_cadastro', NOME_K];
  const PEND_C = { nome: NOME_C, decisao: 'D-PROD-162' };
  const PEND_T = { nome: NOME_T, decisao: 'D-PROD-183' };
  const PEND_D = { nome: NOME_D, decisao: 'D-PROD-187' };
  const PEND_K = { nome: NOME_K, decisao: 'D-PROD-194' };
  const antigas = [linha(NOME_C), linha(NOME_T), linha(NOME_D)];
  assert.deepEqual(contractsPendentes({ locais, linhas: antigas }), [PEND_K], 'produção hoje: D-PROD-162, D-PROD-183 e D-PROD-187 concluídas');
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }), [PEND_C, PEND_T, PEND_D, PEND_K]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [linha(NOME_C)] }), [PEND_T, PEND_D, PEND_K]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [linha(NOME_C), linha(NOME_T)] }), [PEND_D, PEND_K], 'antes da Fatia D: as duas últimas pendentes');
  assert.deepEqual(contractsPendentes({ locais, linhas: [...antigas, linha(NOME_K)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...antigas, linha(NOME_K, { finished_at: null })] }), [PEND_K], 'falha aberta continua pendente');
  assert.deepEqual(contractsPendentes({ locais, linhas: [...antigas, linha(NOME_K, { rolled_back_at: new Date() })] }), [PEND_K], 'revertida continua pendente');
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_K), linhas: antigas }), [], 'sem a pasta local não há o que aplicar');
});

test('B16j (D-PROD-194): runner real sobre a release da CADCURVAGANHO mensal — análise local declara a tabela removida e recriada; verificar/aplicar exigem --contract D-PROD-194 exato ANTES de conectar (as decisões anteriores e os números antigos D-PROD-190 e D-PROD-191 não servem); nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_K);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    // O rótulo cita só a tabela removida (sem CHECK alargado, coluna, constraint, índice ou nome removido/renomeado); singular ou plural é do runner.
    assert.match(analise.stdout, /ANÁLISE LOCAL OK \(CONTRACT D-PROD-194: 1 tabelas? removidas?\) — alvo remoto NÃO verificado/);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    // Isolada: D-PROD-162, D-PROD-183 e D-PROD-187 (em produção já concluídas) e a D-PROD-195, a D-PROD-197 e a D-PROD-200 (posteriores) estão na main desta release sintética, então a única nova é a D-PROD-194.
    assert.deepEqual(json.migrations_novas, [NOME_K]);
    assert.deepEqual(json.contract, [CONTRACT_K]);
    assert.deepEqual(json.tabelas_novas, ['CADCURVAGANHO'], 'a tabela removida volta recriada');
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-194').status, 0, 'a análise local aceita a decisão certa');
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-194');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-189'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-183'),
      run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-162'), run(COM_ALVO, '--aplicar', '--contract', 'd-prod-194'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-187'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-190'),
      run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-191'), run(COM_ALVO, '--verificar-alvo', '--contract'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-195'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-197'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-200'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-194');
    // Com a decisão exata a barreira passa e o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-194');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B16k (D-PROD-194/D-PROD-187/D-PROD-189/D-PROD-190/D-PROD-185/D-PROD-193): ordem de produção no dia da D-PROD-194 — alvo com as 48 da main concluídas (por último a CADCURVAGANHO por estação, o ApontamentoAtividade, a D-PROD-187, o Estoque P1-03 e os itens do apontamento): o histórico confere, a única pendente é a D-PROD-194 e a barreira do CONTRACT a exige; depois dela, 49 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const ESTACAO = '20261113600000_cadcurvaganho_cadastro';
  const APONTAMENTO = '20261113700000_apontamento_atividade';
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const ITENS = '20261113800000_apontamento_atividade_item';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // Produção no dia desta CONTRACT: a curva mensal era a pasta de nome mais recente. A curva na categoria (D-PROD-195,
  // `20261114200000_cadcategoria_curva_ganho`, ver B18k), os padrões do TipoAtividade (D-PROD-197,
  // `20261114300000_tipo_atividade_defaults`, ver B19k), o peso objetivo (D-PROD-198,
  // `20261114400000_cadcategoria_peso_objetivo`, ver B20k), a Atividade cabeçalho (D-PROD-200,
  // `20261114500000_atividade_cabecalho`, ver B21m), as linhas de produto e de máquina (D-PROD-202,
  // `20261114600000_atividade_linhas_produto_maquina`, ver B22k), as Formulações (D-PROD-203,
  // `20261114700000_cadformulacao`, ver B23k) e a mão de obra e o serviço (D-PROD-207,
  // `20261115900000_atividade_mao_obra_servico`, ver B26k) vieram depois dela, em releases seguintes: 49 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_K);
  assert.equal(locais.length, 49);
  for (const n of [NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  for (const n of [ESTACAO, APONTAMENTO, P1_03, NOME_D, ITENS]) assert.ok(locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_K), 'na época, a curva mensal era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 48 sem a D-PROD-194, na ordem em que foram concluídas — a CADCURVAGANHO por estação (23:18 UTC de
  // 2026-11-13), o ApontamentoAtividade (23:23 UTC), depois a D-PROD-187 (00:37 UTC de 2026-11-14), o Estoque P1-03
  // (01:09 UTC) e, por último, os itens do apontamento (D-PROD-193, 12:51 UTC): as três últimas fora da ordem dos nomes.
  const fora = [NOME_K, NOME_D, P1_03, ITENS];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, ITENS].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 48);
  assert.deepEqual(linhas.slice(-5).map((l) => l.migration_name), [ESTACAO, APONTAMENTO, NOME_D, P1_03, ITENS]);
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_K], falhas: [] });
  // A ordem das linhas (ou das pastas) não muda nada: conferência por conjunto.
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_K, decisao: 'D-PROD-194' }]);
  // Depois da aplicação (a D-PROD-194 concluída por último): 49, nada pendente, nada a autorizar.
  const depois = [...linhas, { migration_name: NOME_K, checksum: MIGRATIONS_APROVADAS[NOME_K], finished_at: new Date(t0 + 99_000), rolled_back_at: null }];
  assert.equal(depois.length, 49);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B18a (D-PROD-195): a migration CONTRACT classificada SOZINHA, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND, nenhuma tabela removida e o descritor com a coluna e a FK composta ADICIONADAS (nenhuma constraint alargada)', () => {
  const c = classificarMigrations([ler(NOME_G)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  // A coluna nova nasce NOT NULL pelo texto pinado: não é "coluna anulável em tabela antiga" do EXPAND; fica no
  // descritor da CONTRACT (colunas_adicionadas).
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_G]);
  // A FK composta não existia (nenhum DROP CONSTRAINT do mesmo nome antes dela): é ADICIONADA, nunca "alargada".
  assert.deepEqual(c.contract[0].constraints_alargadas, []);
  assert.deepEqual(c.contract[0].colunas_adicionadas, ['CADCATEGORIA.curva_ganho_id']);
  assert.deepEqual(c.contract[0].constraints_adicionadas, [`CADCATEGORIA.${FK_G}`]);
  // O arquivo é o auditado, byte a byte.
  assert.equal(sha256(SQL_G), 'b509ee754722f5e9f70938f2c17ddbe253734c7c86e0aecb55498a37d44e68fb');
  assert.equal(MIGRATIONS_APROVADAS[NOME_G], sha256(SQL_G));
  // O número da decisão fica fora do migration.sql (renumerar nunca muda o checksum aplicado).
  assert.doesNotMatch(SQL_G, /D-PROD-195/);
  // O resto, depois das 5 instruções pinadas, é só o índice não-único da busca por curva.
  const semComentario = SQL_G.replace(/--[^\n]*/g, '');
  assert.ok(semComentario.trimEnd().endsWith(INDICE_G), 'o índice é a última instrução');
  assert.equal(semComentario.split(INDICE_G).length, 2);
});

test('B18b (D-PROD-195): a entrada de MIGRATIONS_CONTRACT_APROVADAS é congelada e o conteúdo pinado é o do arquivo — guarda, nenhum DROP, literais CADCATEGORIA e CADCURVAGANHO e as 5 instruções exatas', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_G];
  assert.ok(NOME_G in MIGRATIONS_APROVADAS, 'quem é CONTRACT também está no manifesto (checksum pinado)');
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-195');
  assert.equal(k.guarda_sha256, '292d2446635c3178f10af0d24c33df0d92513f3725efb1ed2059ccc713cb63a8');
  assert.deepEqual(k.drop, []);
  assert.deepEqual(k.literais_guarda, ['CADCATEGORIA', 'CADCURVAGANHO']);
  assert.equal(k.alter_antigas.length, 5);
  assert.deepEqual(k.alter_antigas, ALTER_G);
  // O hash pinado é o do corpo da guarda do arquivo (sem comentários, espaços normalizados); só há um bloco DO.
  const corpos = [...SQL_G.replace(/--[^\n]*/g, '').matchAll(/DO\s+\$\$([\s\S]*?)\$\$\s*;/g)].map((x) => sha256(x[1].replace(/\s+/g, ' ').trim()));
  assert.deepEqual(corpos, [k.guarda_sha256], 'só a guarda (nenhuma tabela nova, nenhum RLS)');
  // Cada texto pinado está no arquivo uma vez, numa linha só, na ordem.
  let ultimo = -1;
  for (const a of k.alter_antigas) {
    assert.equal(SQL_G.split(`${a};`).length, 2, a);
    assert.ok(SQL_G.indexOf(`${a};`) > ultimo, `fora de ordem: ${a}`);
    ultimo = SQL_G.indexOf(`${a};`);
  }
  // A guarda exige a 'CURVA PADRÃO' com o mesmo literal que o UPDATE pinado usa para ligar as categorias.
  assert.ok(SQL_G.includes("k.nome = 'CURVA PADRÃO'") && k.alter_antigas[1].endsWith(`k."nome" = 'CURVA PADRÃO'`));
  assert.match(SQL_G, /RAISE EXCEPTION 'cadcategoria_curva_ganho: /);
});

test('B18c (D-PROD-195): as 5 instruções são EXATAMENTE as do contrato, na ordem — NOT NULL direto, outro tipo, UPDATE sem o filtro da CURVA PADRÃO, troca de ordem, UNIQUE em outras colunas, FK com CASCADE/NOT VALID/sem empresa/outra tabela, uma faltando → CONTRACT_ALTER_FORA_DO_CONTRATO', () => {
  const [COLUNA, LIGA, NOT_NULL, UNICO, FK] = ALTER_G.map((a) => `${a};`);
  const casos = {
    colunaNotNull: [trocar(SQL_G, COLUNA, COLUNA.replace(';', ' NOT NULL;')), 0],
    colunaIfNotExists: [trocar(SQL_G, COLUNA, COLUNA.replace('ADD COLUMN', 'ADD COLUMN IF NOT EXISTS')), 0],
    colunaOutroTipo: [trocar(SQL_G, COLUNA, COLUNA.replace('VARCHAR(64)', 'TEXT')), 0],
    colunaComDefault: [trocar(SQL_G, COLUNA, COLUNA.replace(';', " DEFAULT 'x';")), 0],
    semColuna: [trocar(SQL_G, `${COLUNA}\n`, ''), 0],
    ligaSemFiltroDoNome: [trocar(SQL_G, LIGA, LIGA.replace(` AND k."nome" = 'CURVA PADRÃO'`, '')), 1],
    ligaOutroNome: [trocar(SQL_G, LIGA, LIGA.replace("'CURVA PADRÃO'", "'CURVA PADRAO'")), 1],
    ligaSemFazenda: [trocar(SQL_G, LIGA, LIGA.replace(` AND k."empresa_id" = c."empresa_id"`, '')), 1],
    semLigacao: [trocar(SQL_G, `${LIGA}\n`, ''), 1],
    ordem: [trocar(SQL_G, `${LIGA}\n${NOT_NULL}`, `${NOT_NULL}\n${LIGA}`), 1],
    semNotNull: [trocar(SQL_G, `${NOT_NULL}\n`, ''), 2],
    unicoOutrasColunas: [trocar(SQL_G, UNICO, UNICO.replace('("cliente_id", "empresa_id", "id")', '("cliente_id", "id")')), 3],
    unicoConcurrently: [trocar(SQL_G, UNICO, UNICO.replace('CREATE UNIQUE INDEX', 'CREATE UNIQUE INDEX CONCURRENTLY')), 3],
    unicoNaCategoria: [trocar(SQL_G, UNICO, 'CREATE UNIQUE INDEX "CADCATEGORIA_cliente_id_empresa_id_id_key" ON "CADCATEGORIA"("cliente_id", "empresa_id", "id");'), 3],
    fkCascade: [trocar(SQL_G, FK, FK.replace('ON DELETE RESTRICT', 'ON DELETE CASCADE')), 4],
    fkNotValid: [trocar(SQL_G, FK, FK.replace(';', ' NOT VALID;')), 4],
    fkSemEmpresa: [trocar(SQL_G, FK, FK.replace('("cliente_id", "empresa_id", "curva_ganho_id")', '("cliente_id", "curva_ganho_id")').replace('"CADCURVAGANHO"("cliente_id", "empresa_id", "id")', '"CADCURVAGANHO"("cliente_id", "id")')), 4],
    fkOutraTabela: [trocar(SQL_G, FK, FK.replace('REFERENCES "CADCURVAGANHO"', 'REFERENCES "CADESTACOES"')), 4],
    semFk: [trocar(SQL_G, `${FK}\n`, ''), 4],
  };
  for (const [caso, [sql, posicao]] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_G, caso);
    const c = classificarContractG(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, new RegExp(`^posição ${posicao}: esperado `), `${caso}: ${c.violacoes[0].detalhe}`);
  }
});

test('B18d (D-PROD-195): depois das 5 o resto só aceita o índice não-único — UNIQUE, coluna, UPDATE, DELETE, DROP, outra FK ou a mesma FK de novo recusados; tabela nova aceita como sempre', () => {
  const casos = {
    'CREATE UNIQUE INDEX "CADCATEGORIA_cliente_id_empresa_id_nome_key" ON "CADCATEGORIA"("cliente_id", "empresa_id", "nome");': 'UNIQUE_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "CADCURVAGANHO_cliente_id_nome_key" ON "CADCURVAGANHO"("cliente_id", "nome");': 'UNIQUE_EM_TABELA_ANTIGA',
    'ALTER TABLE "CADCATEGORIA" ADD COLUMN "x" VARCHAR(64) NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "CADCATEGORIA" ALTER COLUMN "curva_ganho_id" DROP NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "CADCATEGORIA" DROP CONSTRAINT "CADCATEGORIA_cliente_id_empresa_id_curva_ganho_id_fkey";': 'ALTER_EM_TABELA_ANTIGA',
    [`${ALTER_G[4]};`]: 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Lote" ADD CONSTRAINT "Lote_curva_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "id") REFERENCES "CADCURVAGANHO"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;': 'ALTER_EM_TABELA_ANTIGA',
    'UPDATE "CADCATEGORIA" SET "curva_ganho_id" = \'x\';': 'SQL_NAO_RECONHECIDO',
    'DELETE FROM "CADCURVAGANHO";': 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "CADESTACOES";': 'SQL_NAO_RECONHECIDO',
    'DROP INDEX "CADCATEGORIA_cliente_id_empresa_id_idx";': 'SQL_NAO_RECONHECIDO',
  };
  for (const [ddl, codigo] of Object.entries(casos)) assert.deepEqual(codigos(classificarContractG(`${SQL_G}\n${ddl}\n`)), [codigo], ddl);
  // As instruções pinadas só existem como texto pinado: no caminho EXPAND (outra migration qualquer) são recusadas.
  for (const [a, codigo] of [[ALTER_G[1], 'SQL_NAO_RECONHECIDO'], [ALTER_G[2], 'ALTER_EM_TABELA_ANTIGA'], [ALTER_G[3], 'UNIQUE_EM_TABELA_ANTIGA'], [ALTER_G[4], 'ALTER_EM_TABELA_ANTIGA']]) {
    assert.deepEqual(codigos(classificar(`${a};\n`)), [codigo], a);
  }
  // Controle positivo: sem o índice, ou com tabela nova e índice dela depois do recorte, é o EXPAND de sempre.
  const semIndice = classificarContractG(trocar(SQL_G, INDICE_G, ''));
  assert.deepEqual(semIndice.violacoes, []);
  const comNova = classificarContractG(`${SQL_G}\n${BASE}CREATE INDEX "Nova_cliente_id_idx" ON "Nova"("cliente_id");\n`);
  assert.deepEqual(comNova.violacoes, []);
  assert.deepEqual(comNova.tabelas_novas, ['Nova']);
  assert.deepEqual(comNova.contract, [CONTRACT_G]);
});

test('B18e (D-PROD-195): a guarda é a PRIMEIRA instrução e tem o hash pinado — alterada (aceitar duas CURVA PADRÃO, outro nome, sem trava, trava fraca, coluna já existente) → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE; citando outra tabela → DO_EM_TABELA_ANTIGA', () => {
  const alteradas = {
    aceitaDuas: trocar(SQL_G, 'IF sem_padrao <> 0 OR com_duas <> 0 THEN', 'IF sem_padrao <> 0 THEN'),
    aceitaSemPadrao: trocar(SQL_G, 'IF sem_padrao <> 0 OR com_duas <> 0 THEN', 'IF com_duas <> 0 THEN'),
    outroNome: trocar(SQL_G, "k.nome = 'CURVA PADRÃO') AS padroes", "k.nome ILIKE 'curva%') AS padroes"),
    colunaJaExistente: trocar(SQL_G, 'IF n_coluna <> 0 THEN', 'IF n_coluna > 1 THEN'),
    semAdvisory: trocar(SQL_G, '  PERFORM pg_advisory_xact_lock(72707369);\n', ''),
    travaFraca: trocar(SQL_G, 'LOCK TABLE public."CADCURVAGANHO" IN SHARE MODE;', 'LOCK TABLE public."CADCURVAGANHO" IN ACCESS SHARE MODE;'),
    semTravaCategoria: trocar(SQL_G, '  LOCK TABLE public."CADCATEGORIA" IN ACCESS EXCLUSIVE MODE;\n', ''),
    semTimeout: trocar(SQL_G, "PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '0', true);"),
  };
  for (const [caso, sql] of Object.entries(alteradas)) {
    assert.notEqual(sql, SQL_G, caso);
    assert.deepEqual(codigos(classificarContractG(sql)), ['CONTRACT_GUARDA_NAO_RECONHECIDA'], caso);
  }
  const inicio = SQL_G.indexOf('-- 1. Guarda');
  const fim = SQL_G.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_G.slice(0, inicio) + SQL_G.slice(fim);
  assert.ok(!semGuarda.includes('sem_padrao'));
  assert.deepEqual(codigos(classificarContractG(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  const antes = classificarContractG(`CREATE INDEX "x_idx" ON "CADCATEGORIA"("id");\n${SQL_G}`);
  assert.deepEqual(codigos(antes), ['CONTRACT_GUARDA_AUSENTE']);
  // Guarda (com hash repinado num contrato sintético) que cita outra tabela: os literais só deixam CADCATEGORIA e CADCURVAGANHO.
  const outra = trocar(SQL_G, `curvas := to_regclass('public."CADCURVAGANHO"');`, `curvas := to_regclass('public."Lote"');`);
  const corpo = outra.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  const repinado = { [NOME_G]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_G], guarda_sha256: sha256(corpo) } };
  const c = classificarContractG(outra, { contratos: repinado });
  assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(c.violacoes.every((v) => v.detalhe === 'Lote'));
  // E sem CADCURVAGANHO nos literais, a própria guarda do arquivo cita tabela antiga.
  const semLiteral = { [NOME_G]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_G], literais_guarda: ['CADCATEGORIA'] } };
  const s = classificarMigrations([ler(NOME_G)], { contratos: semLiteral });
  assert.deepEqual(codigos(s), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(s.violacoes.every((v) => v.detalhe === 'CADCURVAGANHO'));
});

test('B18f (D-PROD-195): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado; sem a entrada (ou só com as quatro anteriores) o nome real é recusado; os contratos não se servem entre si', () => {
  const outro = '20261114200001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_G }], { manifesto: { [outro]: sha256(SQL_G) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(codigos(c), ['ALTER_EM_TABELA_ANTIGA', 'DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO', 'SQL_NAO_RECONHECIDO', 'UNIQUE_EM_TABELA_ANTIGA']);
  assert.ok(c.violacoes.some((x) => x.codigo === 'SQL_NAO_RECONHECIDO' && x.detalhe.startsWith('UPDATE "CADCATEGORIA"')), 'o UPDATE é recusado');
  assert.equal(c.violacoes.filter((x) => x.codigo === 'ALTER_EM_TABELA_ANTIGA').length, 2, 'SET NOT NULL e a FK');
  // Contrato vazio, ou só as entradas anteriores: nada é aprovado por fora da lista fechada.
  assert.equal(classificarMigrations([ler(NOME_G)], { contratos: {} }).ok, false);
  const antigos = Object.fromEntries([NOME_C, NOME_T, NOME_D, NOME_K].map((n) => [n, MIGRATIONS_CONTRACT_APROVADAS[n]]));
  assert.equal(classificarMigrations([ler(NOME_G)], { contratos: antigos }).ok, false);
  // O contrato de um nome não serve ao SQL do outro.
  assert.deepEqual(codigos(classificarContract(SQL_G)), ['CONTRACT_DROP_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractT(SQL_G)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractD(SQL_G)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractK(SQL_G)), ['CONTRACT_DROP_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  for (const sql of [SQL_C, SQL_T, SQL_D, SQL_K]) assert.ok(codigos(classificarContractG(sql)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
});

test('B18g (D-PROD-195): conferirReleaseContract — a D-PROD-195 sozinha só com --contract D-PROD-195 exato; junto com outra migration ou com outra CONTRACT é CONTRACT_NAO_ISOLADO; --contract D-PROD-195 sem CONTRACT é inesperado', () => {
  const comG = classificarMigrations([ler(NOME_G)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_G], classificacao: comG, autorizacao: 'D-PROD-195' }), { ok: true, codigo: null });
  // As decisões das releases seguintes (D-PROD-197, padrões do TipoAtividade, e D-PROD-200, Atividade cabeçalho) também não autorizam esta.
  for (const autorizacao of ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-189', 'D-PROD-194', 'D-PROD-197', 'D-PROD-200', '', undefined, null, 'd-prod-195', ' D-PROD-195', 'D-PROD-195 ', 'D-PROD-19']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_G], classificacao: comG, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  // Junto com a criação da curva (D-PROD-189) ou com uma EXPAND qualquer: não isolada.
  const CURVA = '20261113600000_cadcurvaganho_cadastro';
  for (const outra of [CURVA, '20261113800000_apontamento_atividade_item']) {
    const comOutra = classificarMigrations([ler(outra), ler(NOME_G)]);
    assert.deepEqual(comOutra.violacoes, []);
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [outra, NOME_G], classificacao: comOutra, autorizacao: 'D-PROD-195' }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, outra);
  }
  // Com outra CONTRACT (inclusive a curva mensal, D-PROD-194, a de que esta depende, e a D-PROD-197, a seguinte) ou
  // várias: nenhuma autorização isola.
  for (const lote of [[NOME_K, NOME_G], [NOME_D, NOME_G], [NOME_C, NOME_G], [NOME_G, NOME_P], [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G]]) {
    const c = classificarMigrations(lote.map(ler));
    assert.deepEqual(c.violacoes, []);
    assert.equal(c.contract.length, lote.length);
    for (const autorizacao of ['D-PROD-162', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', undefined]) {
      assert.deepEqual(conferirReleaseContract({ nomesNovas: lote, classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, `${lote.length} CONTRACT, ${autorizacao}`);
    }
  }
  const semG = classificarMigrations([ler(CURVA)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [CURVA], classificacao: semG, autorizacao: 'D-PROD-195' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B18h (D-PROD-195): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-195 só com a D-PROD-195 sozinha e --contract D-PROD-195; outra decisão ou outra CONTRACT junto não autorizam', () => {
  const comG = classificarMigrations([ler(NOME_G)]);
  const comK = classificarMigrations([ler(NOME_K), ler(NOME_G)]);
  const cinco = classificarMigrations([NOME_C, NOME_T, NOME_D, NOME_K, NOME_G].map(ler));
  // Positivo com base 'herdado': prova que a função GRAVA a decisão (não só deixa passar o valor herdado).
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comG, autorizacao: 'D-PROD-195' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-195');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado', 'o ambiente do runner não é mutado');
  // Negativos com base JÁ igual à decisão: prova que ela nunca é herdada.
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-195' };
  for (const [classificacao, autorizacao] of [[comG, 'D-PROD-194'], [comG, 'D-PROD-187'], [comG, undefined], [comG, 'd-prod-195'], [comK, 'D-PROD-195'], [comK, 'D-PROD-194'], [cinco, 'D-PROD-195']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B18i (D-PROD-195): contractsPendentes com as cinco CONTRACT locais da release da D-PROD-195 — produção no dia dela (as quatro anteriores concluídas) deixa só a D-PROD-195 pendente; histórico vazio, as cinco; aberta ou revertida continua pendente; todas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  // As pastas da release da D-PROD-195 (a D-PROD-197 veio depois; ver B19i).
  const locais = [NOME_C, '20261113100000_tipo_atividade_cadastro', NOME_T, NOME_D, '20261113600000_cadcurvaganho_cadastro', NOME_K, NOME_G];
  const PEND_G = { nome: NOME_G, decisao: 'D-PROD-195' };
  const antigas = [linha(NOME_C), linha(NOME_T), linha(NOME_D), linha(NOME_K)];
  assert.deepEqual(contractsPendentes({ locais, linhas: antigas }), [PEND_G], 'produção no dia da D-PROD-195: as quatro anteriores concluídas');
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }).map((p) => p.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195']);
  assert.deepEqual(contractsPendentes({ locais, linhas: antigas.slice(0, 3) }), [{ nome: NOME_K, decisao: 'D-PROD-194' }, PEND_G], 'antes da curva mensal: as duas últimas pendentes');
  assert.deepEqual(contractsPendentes({ locais, linhas: [...antigas, linha(NOME_G)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...antigas, linha(NOME_G, { finished_at: null })] }), [PEND_G], 'falha aberta continua pendente');
  assert.deepEqual(contractsPendentes({ locais, linhas: [...antigas, linha(NOME_G, { rolled_back_at: new Date() })] }), [PEND_G], 'revertida continua pendente');
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_G), linhas: antigas }), [], 'sem a pasta local não há o que aplicar');
});

test('B18j (D-PROD-195): runner real sobre a release da curva na categoria — análise local declara a coluna e a FK composta ADICIONADAS (nada alargado); verificar/aplicar exigem --contract D-PROD-195 exato ANTES de conectar (as decisões anteriores e a seguinte não servem); nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_G);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    // O rótulo resume o descritor: a coluna e a FK composta são ADICIONADAS (a FK não existia; nenhum DROP CONSTRAINT do
    // mesmo nome vem antes dela). Nada aqui alarga constraint existente, remove ou renomeia: o rótulo não pode dizer
    // isso. Singular ou plural é do runner.
    const rotulo = analise.stdout.split('\n').find((l) => l.includes('ANÁLISE LOCAL OK'));
    assert.match(rotulo, new RegExp(`^premerge-migrate: ANÁLISE LOCAL OK \\(CONTRACT D-PROD-195: 1 colunas? adicionadas? \\(CADCATEGORIA\\.curva_ganho_id\\), 1 constraints? adicionadas? \\(CADCATEGORIA\\.${FK_G}\\)\\) — alvo remoto NÃO verificado`), rotulo);
    assert.doesNotMatch(rotulo, /alargad|removid|renomead|CHECK/, rotulo);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    // Isolada: as quatro anteriores (em produção já concluídas) e a D-PROD-197 e a D-PROD-200 (posteriores) estão na main
    // desta release sintética, então a única nova é a D-PROD-195.
    assert.deepEqual(json.migrations_novas, [NOME_G]);
    assert.deepEqual(json.contract, [CONTRACT_G]);
    assert.deepEqual(json.tabelas_novas, []);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-195').status, 0, 'a análise local aceita a decisão certa');
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-195');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-194'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-187'),
      run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-162'), run(COM_ALVO, '--aplicar', '--contract', 'd-prod-195'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-183'), run(COM_ALVO, '--verificar-alvo', '--contract'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-197'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-200'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-195');
    // Com a decisão exata a barreira passa e o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-195');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B18k (D-PROD-195/D-PROD-194): ordem de produção no dia da D-PROD-195 — alvo com as 49 da main concluídas (por último a curva mensal, D-PROD-194): o histórico confere, a única pendente é a D-PROD-195 e a barreira do CONTRACT a exige; depois dela, 50 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const ESTACAO = '20261113600000_cadcurvaganho_cadastro';
  const APONTAMENTO = '20261113700000_apontamento_atividade';
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const ITENS = '20261113800000_apontamento_atividade_item';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // Produção no dia desta CONTRACT: a curva na categoria era a pasta de nome mais recente. Os padrões do TipoAtividade
  // (D-PROD-197, `20261114300000_tipo_atividade_defaults`, ver B19k), o peso objetivo (D-PROD-198,
  // `20261114400000_cadcategoria_peso_objetivo`, ver B20k), a Atividade cabeçalho (D-PROD-200,
  // `20261114500000_atividade_cabecalho`, ver B21m), as linhas de produto e de máquina (D-PROD-202,
  // `20261114600000_atividade_linhas_produto_maquina`, ver B22k) as Formulações (D-PROD-203, ver B23k) e a mão de obra e o serviço (D-PROD-207, ver B26k) vieram
  // depois dela: 50 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_G);
  assert.equal(locais.length, 50);
  for (const n of [NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_G), 'na época, a curva na categoria era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 49 da main, na ordem em que foram concluídas — como em B16k, e por último a curva mensal (D-PROD-194,
  // 13:29 UTC de 2026-11-14).
  const fora = [NOME_G, NOME_K, NOME_D, P1_03, ITENS];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, ITENS, NOME_K].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 49);
  assert.deepEqual(linhas.slice(-6).map((l) => l.migration_name), [ESTACAO, APONTAMENTO, NOME_D, P1_03, ITENS, NOME_K]);
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_G], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_G, decisao: 'D-PROD-195' }]);
  // Depois da aplicação (a D-PROD-195 concluída por último): 50, nada pendente, nada a autorizar.
  const depois = [...linhas, { migration_name: NOME_G, checksum: MIGRATIONS_APROVADAS[NOME_G], finished_at: new Date(t0 + 99_000), rolled_back_at: null }];
  assert.equal(depois.length, 50);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B20a (D-PROD-198): o peso objetivo classificado SOZINHO, como na release: ok, EXPAND puro, só a coluna anulável CADCATEGORIA.peso_objetivo_kg, nenhum CONTRACT', () => {
  const c = classificarMigrations([ler(NOME_PO)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, ['CADCATEGORIA.peso_objetivo_kg']);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_PO], sha256(readFileSync(`backend/prisma/migrations/${NOME_PO}/migration.sql`, 'utf8')));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_PO), false, 'EXPAND: sem entrada CONTRACT');
});

test('B20b (D-PROD-198): o mesmo ADD COLUMN com NOT NULL ou DEFAULT volátil, ou num ALTER COLUMN, é recusado (a allowlist EXPAND não afrouxou)', () => {
  for (const ruim of [
    'ALTER TABLE "CADCATEGORIA" ADD COLUMN "peso_objetivo_kg" DECIMAL(10,2) NOT NULL',
    'ALTER TABLE "CADCATEGORIA" ADD COLUMN "peso_objetivo_kg" DECIMAL(10,2) DEFAULT random()',
    'ALTER TABLE "CADCATEGORIA" ALTER COLUMN "peso_objetivo_kg" SET NOT NULL',
  ]) {
    const c = classificarMigrations([{ nome: NOME_PO, sql: `${ruim};\n` }]);
    assert.equal(c.ok, false, ruim);
    // Recusa ESTRUTURAL, além do checksum divergente: a conferência estrutural roda sempre.
    assert.ok(c.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  // O SQL aprovado, com o mesmo texto da estrutura e sem o cabeçalho, só diverge no checksum.
  const so = classificarMigrations([{ nome: NOME_PO, sql: 'ALTER TABLE "CADCATEGORIA" ADD COLUMN "peso_objetivo_kg" DECIMAL(10,2);\n' }]);
  assert.deepEqual(so.violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B20k (D-PROD-198): ordem de produção no dia da D-PROD-198 — alvo com as 51 da main concluídas (por último os padrões do TipoAtividade, D-PROD-197): o histórico confere, a única pendente é o peso objetivo, nenhum CONTRACT a autorizar; depois dela, 52 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-198 o peso objetivo era a pasta de nome mais recente; a Atividade cabeçalho (D-PROD-200,
  // `20261114500000_atividade_cabecalho`, ver B21m), as linhas de produto e de máquina (D-PROD-202,
  // `20261114600000_atividade_linhas_produto_maquina`, ver B22k) as Formulações (D-PROD-203, ver B23k) e a mão de obra e o serviço (D-PROD-207, ver B26k) vieram depois
  // dela, em releases seguintes: 52 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_PO);
  assert.equal(locais.length, 52);
  for (const n of [NOME_V, NOME_L, NOME_F, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_PO), 'na época, o peso objetivo era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_PO)
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 51);
  assert.ok(linhas.some((l) => l.migration_name === NOME_P), 'os padrões do TipoAtividade (D-PROD-197) já estão concluídos');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_PO], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), []);
  const depois = [...linhas, { migration_name: NOME_PO, checksum: MIGRATIONS_APROVADAS[NOME_PO], finished_at: new Date(t0 + 99_000), rolled_back_at: null }];
  assert.equal(depois.length, 52);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
});

/** D-PROD-193 (Fatia D) — itens do apontamento: EXPAND puro, só as 2 tabelas novas (ApontamentoAtividade agora é ANTIGA). */
const NOME_I = '20261113800000_apontamento_atividade_item';
const NOVAS_I = ['ApontamentoAtividadeItem', 'ApontamentoAtividadeItemConsumoLote'];
const DO_I = '7aaa176ccec3645fe0730b5aaedee8882b1a276e3912f3360c8d0d2c1b67f710';

test('B17a (D-PROD-193): itens do apontamento classificados SOZINHOS, como na release (a D-PROD-190 já está em produção): EXPAND puro, só as 2 tabelas novas, nenhuma coluna nem constraint em tabela antiga, DO de RLS pinado citando só as tabelas novas; --contract é inesperado', () => {
  const m = ler(NOME_I);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(c.tabelas_novas, NOVAS_I);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  // Junto com a Fatia C (um banco que ainda não tem nenhuma das duas) continua EXPAND, sem violação.
  const cd = classificarMigrations([ler(NOME_A), m]);
  assert.deepEqual(cd.violacoes, []);
  assert.equal(cd.modo, 'EXPAND');
  assert.deepEqual(cd.tabelas_novas, ['ApontamentoAtividade', ...NOVAS_I]);
  // Release EXPAND: sem --contract passa; qualquer --contract (inclusive o número desta decisão) é inesperado.
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_I], classificacao: c, autorizacao: undefined }), { ok: true, codigo: null });
  for (const autorizacao of ['D-PROD-193', 'D-PROD-190', 'D-PROD-183', '']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_I], classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_INESPERADO' }, autorizacao);
  }
  assert.equal(envDoDeployMigrate({ env: { PATH: '/bin' }, classificacao: c, autorizacao: 'D-PROD-193' }).MIGRATION_CONTRACT_AUTORIZADO, undefined);
  // ApontamentoAtividade é ANTIGA nesta release: o total de custo, a chave de idempotência e qualquer CHECK/UNIQUE
  // novo ficariam nela fora do EXPAND (recusado). Por isso tudo o que é novo mora nas 2 tabelas novas.
  const casos = {
    'CREATE UNIQUE INDEX "ApontamentoAtividade_cliente_id_operation_id_key" ON "ApontamentoAtividade"("cliente_id", "operation_id");': 'UNIQUE_EM_TABELA_ANTIGA',
    'ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_status_check" CHECK ("status" IN (\'CONFIRMADO\', \'CANCELADO\'));': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "custo_itens_total" DECIMAL(18,4) NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "MovimentacaoEstoque" ADD CONSTRAINT "MovimentacaoEstoque_origem_check" CHECK ("origem_sistema" IS NOT NULL);': 'ALTER_EM_TABELA_ANTIGA',
    'DELETE FROM "ApontamentoAtividade";': 'SQL_NAO_RECONHECIDO',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const r = classificar(`${m.sql}\n${ddl}\n`);
    assert.equal(r.expand, false, ddl);
    assert.deepEqual(r.violacoes.map((v) => v.codigo), [codigo], ddl);
  }
  // Nas tabelas novas, um CHECK a mais continua aceito (endurecer o domínio depois exige novo pin).
  assert.deepEqual(classificar(`${m.sql}\nALTER TABLE "ApontamentoAtividadeItem" ADD CONSTRAINT "ApontamentoAtividadeItem_ordem_check" CHECK ("ordem" <= 200);\n`).violacoes, []);
  // O bloco DO pinado não pode citar tabela antiga: incluir 'ApontamentoAtividade' na lista muda o hash e cita tabela antiga.
  const doComAntiga = trocar(m.sql, "ARRAY['ApontamentoAtividadeItem','ApontamentoAtividadeItemConsumoLote']", "ARRAY['ApontamentoAtividade','ApontamentoAtividadeItem','ApontamentoAtividadeItemConsumoLote']");
  assert.deepEqual(codigos(classificar(doComAntiga)), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // 1 byte a mais no arquivo pinado → checksum divergente; sem a entrada no manifesto → não aprovada.
  assert.deepEqual(classificarMigrations([{ ...m, sql: `${m.sql}\n` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
  const semEntrada = Object.fromEntries(Object.entries(MIGRATIONS_APROVADAS).filter(([n]) => n !== NOME_I));
  assert.deepEqual(classificarMigrations([m], { manifesto: semEntrada }).violacoes.map((v) => v.codigo), ['MIGRATION_NAO_APROVADA']);
  // Sem o hash do DO na allowlist, o mesmo arquivo é recusado (o pin do DO é desta decisão, não herdado da Fatia C).
  const semDo = DO_RLS_APROVADOS.filter((h) => h !== DO_I);
  assert.equal(semDo.length, DO_RLS_APROVADOS.length - 1);
  assert.deepEqual(codigos(classificarMigrations([m], { doAprovados: semDo })), ['DO_NAO_RECONHECIDO']);
  // Nenhum ponto e vírgula dentro de CHECK (o classificador corta por ';'): 7 CHECKs, cada um inteiro numa instrução própria.
  const comCheck = m.sql.replace(/--[^\n]*/g, '').split(';').filter((st) => / ADD CONSTRAINT "[^"]+" CHECK \(/.test(st));
  assert.equal(comCheck.length, 7);
  for (const st of comCheck) assert.match(st.trim(), /^ALTER TABLE "ApontamentoAtividadeItem(ConsumoLote)?" ADD CONSTRAINT "[A-Za-z_]+_check" CHECK \(.*\)$/s);
});

test('B17b (D-PROD-193): runner real sobre a release dos itens do apontamento — análise local EXPAND sem rótulo CONTRACT; --contract é CONTRACT_INESPERADO; verificar o alvo não pede --contract e segue para a conexão; nunca imprime URL', () => {
  // main = pasta sem NOME_I (já com a Fatia C), HEAD = main + NOME_I.
  const repo = repoDaReleaseContract(NOME_I);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    assert.ok(analise.stdout.includes('premerge-migrate: ANÁLISE LOCAL OK — alvo remoto NÃO verificado'), analise.stdout);
    assert.doesNotMatch(analise.stdout, /CONTRACT D-PROD/);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'EXPAND');
    assert.equal(json.expand, true);
    assert.deepEqual(json.migrations_novas, [NOME_I]);
    assert.deepEqual(json.contract, []);
    assert.deepEqual(json.tabelas_novas, NOVAS_I);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    for (const r of [run(SEM_ALVO, '--contract', 'D-PROD-193'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-190')]) {
      assert.equal(r.status, 3, r.stderr);
      assert.match(r.stderr, /RECUSADO CONTRACT_INESPERADO/);
      semSegredo(r);
    }
    const semConfig = run(SEM_ALVO, '--aplicar');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    // Sem CONTRACT a barreira de autorização não existe: o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const verificar = run(COM_ALVO, '--verificar-alvo');
    assert.equal(verificar.status, 3);
    assert.doesNotMatch(verificar.stderr, /CONTRACT_/);
    assert.match(verificar.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(verificar);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B19a (D-PROD-197): a migration CONTRACT classificada SOZINHA, como na release: ok, modo CONTRACT, nenhuma tabela nova nem removida, nenhuma coluna no caminho EXPAND e o descritor com as 13 colunas e as 5 constraints ADICIONADAS (nenhuma alargada)', () => {
  const c = classificarMigrations([ler(NOME_P)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, [], 'as 13 colunas são do recorte CONTRACT, não do caminho EXPAND');
  assert.deepEqual(c.contract, [CONTRACT_P]);
  assert.equal(CONTRACT_P.colunas_adicionadas.length, 13);
  assert.equal(CONTRACT_P.constraints_adicionadas.length, 5);
  // O arquivo é o auditado, byte a byte.
  assert.equal(sha256(SQL_P), 'b65d4f08de5f587cd69b893bcb2626df5cc775e1f4ca5b68fdaac863aab55dbf');
  assert.equal(MIGRATIONS_APROVADAS[NOME_P], sha256(SQL_P));
});

test('B19b (D-PROD-197): a entrada de MIGRATIONS_CONTRACT_APROVADAS é congelada e o conteúdo pinado é o do arquivo — guarda, nenhum DROP, os 4 literais e as 18 instruções exatas (13 ADD COLUMN, 3 FKs, 2 CHECKs, nesta ordem); o resto são só os 3 CREATE INDEX', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_P];
  assert.ok(NOME_P in MIGRATIONS_APROVADAS, 'quem é CONTRACT também está no manifesto (checksum pinado)');
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-197');
  assert.equal(k.guarda_sha256, 'e15780190baf9494f20535c2e3ced21eb20ea6b8f362eeac0b2477dcf6dab3b0');
  assert.deepEqual(k.drop, []);
  assert.deepEqual(k.literais_guarda, ['TipoAtividade', 'CentroCusto', 'CentroResultado', 'UnidadeMedida']);
  assert.equal(k.alter_antigas.length, 18);
  assert.deepEqual(k.alter_antigas, ALTER_P);
  assert.ok(k.alter_antigas.slice(0, 13).every((a) => a.startsWith('ALTER TABLE "TipoAtividade" ADD COLUMN "')));
  assert.ok(k.alter_antigas.slice(13, 16).every((a) => / FOREIGN KEY \("cliente_id", "[a-z_]+"\) REFERENCES "[A-Za-z]+"\("cliente_id", "id"\) ON DELETE RESTRICT ON UPDATE CASCADE$/.test(a)));
  assert.ok(k.alter_antigas.slice(16).every((a) => / CHECK \(/.test(a)));
  assert.ok(k.alter_antigas.every((a) => !a.includes(';') && a === a.replace(/\s+/g, ' ').trim()), 'texto normalizado, sem o ";"');
  // O hash pinado é o do corpo da guarda do arquivo (sem comentários, espaços normalizados) e cada texto pinado está nele uma vez.
  const semComent = SQL_P.replace(/--[^\n]*/g, '');
  const corpos = [...semComent.matchAll(/DO\s+\$\$([\s\S]*?)\$\$\s*;/g)].map((x) => x[1]);
  assert.equal(corpos.length, 1, 'um único DO: a guarda (a migration não mexe em RLS)');
  assert.equal(sha256(corpos[0].replace(/\s+/g, ' ').trim()), k.guarda_sha256);
  for (const a of k.alter_antigas) assert.equal(SQL_P.split(`${a};`).length, 2, a);
  // O resto: exatamente os 3 CREATE INDEX não-únicos, um por FK, começando por cliente_id (R10).
  const ultima = `${ALTER_P.at(-1)};`;
  const resto = semComent.slice(semComent.indexOf(ultima) + ultima.length).split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(resto, INDICES_P);
  // A guarda só cita TipoAtividade e os 3 alvos das FKs (os literais pinados).
  const citadas = [...new Set([...corpos[0].matchAll(/'([A-Z][A-Za-z]+)'|public\."([A-Za-z]+)"/g)].map((x) => x[1] ?? x[2]))].sort();
  assert.deepEqual(citadas, [...k.literais_guarda].sort());
  // O número da decisão fica fora do migration.sql (renumerar nunca muda o checksum aplicado) e nada além do que a
  // decisão descreve: nenhum DROP, DML, UNIQUE, ALTER COLUMN, NOT VALID, SET NULL nem exclusão em cascata.
  assert.doesNotMatch(SQL_P, /D-PROD-197/);
  assert.doesNotMatch(semComent, /\bDROP\b|DELETE FROM|\bUPDATE "|\bINSERT\b|\bTRUNCATE\b|CREATE UNIQUE|ALTER COLUMN|NOT VALID|SET NULL|ON DELETE CASCADE/);
});

test('B19c (D-PROD-197): as 18 instruções são EXATAMENTE as do contrato, na ordem — outro tipo, NOT NULL a mais ou a menos, DEFAULT trocado, nome aposentado no lugar da flag, IF NOT EXISTS, SET NULL, outro alvo, NOT VALID, CHECK alargado ou afrouxado, troca de ordem, uma faltando, uma a mais na sequência, duas numa só ou outra tabela → CONTRACT_ALTER_FORA_DO_CONTRATO', () => {
  const s = ALTER_P.map((a) => `${a};`);
  const casos = {
    tipo: [trocar(SQL_P, s[0], s[0].replace('VARCHAR(24)', 'VARCHAR(25)')), 0],
    notNullAMais: [trocar(SQL_P, s[1], s[1].replace('VARCHAR(64);', 'VARCHAR(64) NOT NULL;')), 1],
    decimal: [trocar(SQL_P, s[4], s[4].replace('DECIMAL(14,4)', 'DECIMAL(18,4)')), 4],
    defaultTrue: [trocar(SQL_P, s[5], s[5].replace('DEFAULT false', 'DEFAULT true')), 5],
    semNotNull: [trocar(SQL_P, s[7], s[7].replace(' NOT NULL', '')), 7],
    nomeAposentado: [trocar(SQL_P, s[9], s[9].replace('"permite_produto"', '"pode_ter_produto"')), 9],
    ifNotExists: [trocar(SQL_P, s[12], s[12].replace('ADD COLUMN', 'ADD COLUMN IF NOT EXISTS')), 12],
    setNull: [trocar(SQL_P, s[13], s[13].replace('ON DELETE RESTRICT', 'ON DELETE SET NULL')), 13],
    outroAlvo: [trocar(SQL_P, s[14], s[14].replace('REFERENCES "CentroResultado"', 'REFERENCES "CentroCusto"')), 14],
    notValid: [trocar(SQL_P, s[15], s[15].replace(' ON UPDATE CASCADE;', ' ON UPDATE CASCADE NOT VALID;')), 15],
    checkAlargado: [trocar(SQL_P, s[16], s[16].replace("'OUTROS'))", "'OUTROS', 'XYZ'))")), 16],
    coeficienteZero: [trocar(SQL_P, s[17], s[17].replace('> 0)', '>= 0)')), 17],
    ordem: [trocar(SQL_P, `${s[6]}\n${s[7]}`, `${s[7]}\n${s[6]}`), 6],
    faltando: [trocar(SQL_P, `${s[8]}\n`, ''), 8],
    aMaisNaSequencia: [trocar(SQL_P, `${s[12]}\n`, `${s[12]}\nALTER TABLE "TipoAtividade" ALTER COLUMN "exige_area" DROP DEFAULT;\n`), 13],
    numaSo: [trocar(SQL_P, `${s[10]}\n${s[11]}`, 'ALTER TABLE "TipoAtividade" ADD COLUMN "permite_servico" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "permite_mao_obra" BOOLEAN NOT NULL DEFAULT false;'), 10],
    outraTabela: [trocar(SQL_P, s[3], s[3].replace('"TipoAtividade"', '"TipoTarefa"')), 3],
  };
  for (const [caso, [sql, posicao]] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_P, caso);
    const c = classificarContractP(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, new RegExp(`^posição ${posicao}: esperado ALTER TABLE "TipoAtividade" `), `${caso}: ${c.violacoes[0].detalhe}`);
  }
});

test('B19d (D-PROD-197): o que vem depois das 18 cai no caminho EXPAND do resto — UNIQUE em TipoAtividade (a mais ou no lugar de um dos 3 índices), ALTER COLUMN, flag nova NOT NULL DEFAULT, FK ou CHECK a mais, DROP CONSTRAINT, DO, DML e DROP recusados; índice não-único e tabela nova aceitos como sempre', () => {
  const casos = {
    'CREATE UNIQUE INDEX "TipoAtividade_cliente_id_categoria_nome_tipo_key" ON "TipoAtividade"("cliente_id", "categoria", "nome_tipo");': 'UNIQUE_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoAtividade" ALTER COLUMN "exige_area" DROP DEFAULT;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoAtividade" ALTER COLUMN "categoria" SET NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoAtividade" ADD COLUMN "permite_maquina" BOOLEAN NOT NULL DEFAULT false;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoAtividade" ADD CONSTRAINT "x_fkey" FOREIGN KEY ("cliente_id", "centro_custo_padrao_id") REFERENCES "CentroCusto"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoAtividade" ADD CONSTRAINT "x_check" CHECK ("coeficiente_padrao" < 1000);': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoAtividade" DROP CONSTRAINT "TipoAtividade_categoria_check";': 'ALTER_EM_TABELA_ANTIGA',
    'UPDATE "TipoAtividade" SET "exige_area" = true;': 'SQL_NAO_RECONHECIDO',
    'DELETE FROM "TipoAtividade";': 'SQL_NAO_RECONHECIDO',
    'DROP INDEX "TipoAtividade_cliente_id_ativo_idx";': 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "TipoAtividade";': 'SQL_NAO_RECONHECIDO',
  };
  for (const [ddl, codigo] of Object.entries(casos)) assert.deepEqual(codigos(classificarContractP(`${SQL_P}\n${ddl}\n`)), [codigo], ddl);
  // Um dos 3 índices do resto trocado por UNIQUE: recusado como em qualquer tabela antiga.
  const unico = classificarContractP(trocar(SQL_P, `${INDICES_P[0]};`, `${INDICES_P[0].replace('CREATE INDEX', 'CREATE UNIQUE INDEX')};`));
  assert.deepEqual(codigos(unico), ['UNIQUE_EM_TABELA_ANTIGA']);
  // Um segundo DO no resto (não é a guarda): hash desconhecido e cita tabela antiga.
  const outroDo = classificarContractP(`${SQL_P}\nDO $$ BEGIN PERFORM 1 FROM public."TipoAtividade"; END $$;\n`);
  assert.deepEqual(codigos(outroDo), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // Controle positivo: mais um índice não-único em TipoAtividade, ou tabela nova com índice, depois do recorte, são o
  // EXPAND de sempre (o checksum pinado é que prende o arquivo real).
  const ok = classificarContractP(`${SQL_P}\nCREATE INDEX "TipoAtividade_cliente_id_categoria_idx" ON "TipoAtividade"("cliente_id", "categoria");\n${BASE}CREATE INDEX "Nova_cliente_id_idx" ON "Nova"("cliente_id");\n`);
  assert.deepEqual(ok.violacoes, []);
  assert.deepEqual(ok.tabelas_novas, ['Nova']);
  assert.deepEqual(ok.contract, [CONTRACT_P]);
});

test('B19e (D-PROD-197): a guarda é a PRIMEIRA instrução e tem o hash pinado — alterada (tempo, trava, coluna, constraint, alvo, índice único) → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE; citando outra tabela → DO_EM_TABELA_ANTIGA', () => {
  for (const [de, para] of [
    ["PERFORM set_config('lock_timeout', '5s', true);", "PERFORM set_config('lock_timeout', '60s', true);"],
    ['PERFORM pg_advisory_xact_lock(72707369);', 'PERFORM pg_advisory_xact_lock(1);'],
    ['LOCK TABLE public."TipoAtividade" IN ACCESS EXCLUSIVE MODE;', 'LOCK TABLE public."TipoAtividade" IN SHARE MODE;'],
    ["'permite_mao_obra','exige_producao'];", "'permite_mao_obra'];"],
    ["'TipoAtividade_coeficiente_padrao_check'];", "'TipoAtividade_categoria_check'];"],
    ["ARRAY['CentroCusto','CentroResultado','UnidadeMedida'];", "ARRAY['CentroCusto','CentroResultado'];"],
    ['WHERE i.indrelid = alvo_oid AND i.indisunique AND', 'WHERE i.indrelid = alvo_oid AND'],
    ["= ARRAY['cliente_id','id']", "= ARRAY['id']"],
  ]) {
    assert.deepEqual(codigos(classificarContractP(trocar(SQL_P, de, para))), ['CONTRACT_GUARDA_NAO_RECONHECIDA'], de);
  }
  const inicio = SQL_P.indexOf('-- 1. Guarda');
  const fim = SQL_P.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_P.slice(0, inicio) + SQL_P.slice(fim);
  assert.ok(!semGuarda.includes('constraints_novas constant'));
  assert.deepEqual(codigos(classificarContractP(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  const antes = classificarContractP(`CREATE INDEX "x_idx" ON "TipoAtividade"("id");\n${SQL_P}`);
  assert.deepEqual(codigos(antes), ['CONTRACT_GUARDA_AUSENTE']);
  // Guarda (com hash repinado num contrato sintético) que cita outra tabela: os literais só deixam TipoAtividade e os 3 alvos.
  for (const [de, para, tabela] of [
    ["ARRAY['CentroCusto','CentroResultado','UnidadeMedida'];", "ARRAY['CentroCusto','CentroResultado','UnidadeMedida','Produto'];", 'Produto'],
    [`tabela := to_regclass('public."TipoAtividade"');`, `tabela := to_regclass('public."TipoTarefa"');`, 'TipoTarefa'],
  ]) {
    const outra = trocar(SQL_P, de, para);
    const corpo = outra.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
    const contratos = { [NOME_P]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_P], guarda_sha256: sha256(corpo) } };
    const c = classificarContractP(outra, { contratos });
    assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA'], tabela);
    assert.ok(c.violacoes.every((v) => v.detalhe === tabela), JSON.stringify(c.violacoes));
  }
});

test('B19f (D-PROD-197): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado (as 8 flags, as 3 FKs para tabela antiga e os 2 CHECKs); sem a entrada, ou só com as cinco CONTRACT anteriores, o nome real é recusado; os contratos não se servem entre si', () => {
  const outro = '20261114300001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_P }], { manifesto: { [outro]: sha256(SQL_P) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(codigos(c), ['ALTER_EM_TABELA_ANTIGA', 'DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  assert.equal(c.violacoes.filter((x) => x.codigo === 'ALTER_EM_TABELA_ANTIGA').length, 13, 'as 8 flags NOT NULL DEFAULT, as 3 FKs para tabela antiga e os 2 CHECKs');
  // As 5 colunas anuláveis sem DEFAULT são o EXPAND de sempre; o que faz a migration ser CONTRACT é o resto.
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, ANULAVEIS_P.map(([col]) => `TipoAtividade.${col}`).sort());
  assert.equal(classificarMigrations([ler(NOME_P)], { contratos: {} }).ok, false);
  const anteriores = Object.fromEntries([NOME_C, NOME_T, NOME_D, NOME_K, NOME_G].map((n) => [n, MIGRATIONS_CONTRACT_APROVADAS[n]]));
  assert.equal(classificarMigrations([ler(NOME_P)], { contratos: anteriores }).ok, false);
  // O contrato de um nome não serve ao SQL do outro, nos dois sentidos.
  assert.deepEqual(codigos(classificarContract(SQL_P)), ['CONTRACT_DROP_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractT(SQL_P)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractD(SQL_P)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractK(SQL_P)), ['CONTRACT_DROP_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractG(SQL_P)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  for (const sql of [SQL_C, SQL_T, SQL_D, SQL_K, SQL_G]) assert.ok(codigos(classificarContractP(sql)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
});

test('B19g (D-PROD-197): conferirReleaseContract — a D-PROD-197 sozinha só com --contract D-PROD-197 exato; junto com outra migration ou com outra CONTRACT é CONTRACT_NAO_ISOLADO; --contract D-PROD-197 sem CONTRACT é inesperado', () => {
  const comP = classificarMigrations([ler(NOME_P)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_P], classificacao: comP, autorizacao: 'D-PROD-197' }), { ok: true, codigo: null });
  // A D-PROD-182 (criação da tabela), as CONTRACT anteriores (inclusive a D-PROD-195, a curva na categoria) e a seguinte
  // (D-PROD-200, Atividade cabeçalho) não autorizam esta.
  for (const autorizacao of ['D-PROD-162', 'D-PROD-182', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-200', '', undefined, null, 'd-prod-195', 'd-prod-197', 'D-PROD-196', ' D-PROD-197', 'D-PROD-197 ', 'D-PROD-19']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_P], classificacao: comP, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  // Junto com a criação da tabela (D-PROD-182) ou com outra migration: não isolada.
  const ATIV = '20261113100000_tipo_atividade_cadastro';
  const comOutra = classificarMigrations([ler(ATIV), ler(NOME_P)]);
  assert.deepEqual(comOutra.violacoes, []);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [ATIV, NOME_P], classificacao: comOutra, autorizacao: 'D-PROD-197' }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' });
  // Com outra CONTRACT (inclusive a curva na categoria, D-PROD-195, a anterior, e a curva mensal, D-PROD-194) ou várias:
  // nenhuma autorização isola.
  for (const lote of [[NOME_G, NOME_P], [NOME_K, NOME_P], [NOME_C, NOME_P], [NOME_T, NOME_D, NOME_P], [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P]]) {
    const c = classificarMigrations(lote.map(ler));
    assert.deepEqual(c.violacoes, []);
    assert.equal(c.contract.length, lote.length);
    for (const autorizacao of ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', undefined]) {
      assert.deepEqual(conferirReleaseContract({ nomesNovas: lote, classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, `${lote.length} CONTRACT, ${autorizacao}`);
    }
  }
  const semP = classificarMigrations([ler(ATIV)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [ATIV], classificacao: semP, autorizacao: 'D-PROD-197' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B19h (D-PROD-197): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-197 só com a D-PROD-197 sozinha e --contract D-PROD-197; outra decisão ou outra CONTRACT junto não autorizam; nunca herdado', () => {
  const comP = classificarMigrations([ler(NOME_P)]);
  const comK = classificarMigrations([ler(NOME_K), ler(NOME_P)]);
  const comG = classificarMigrations([ler(NOME_G), ler(NOME_P)]);
  const seis = classificarMigrations([NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P].map(ler));
  // Positivo com base 'herdado': prova que a função GRAVA a decisão (não só deixa passar o valor herdado).
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comP, autorizacao: 'D-PROD-197' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-197');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado', 'o ambiente do runner não é mutado');
  // Negativos com base JÁ igual à decisão: prova que ela nunca é herdada.
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-197' };
  for (const [classificacao, autorizacao] of [[comP, 'D-PROD-194'], [comP, 'D-PROD-195'], [comP, 'D-PROD-182'], [comP, 'D-PROD-200'], [comP, undefined], [comP, 'd-prod-195'], [comP, 'd-prod-197'], [comP, 'D-PROD-196'], [comK, 'D-PROD-197'], [comK, 'D-PROD-194'], [comG, 'D-PROD-197'], [comG, 'D-PROD-195'], [seis, 'D-PROD-197']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B19i (D-PROD-197): contractsPendentes com as seis CONTRACT locais — produção hoje (D-PROD-162, D-PROD-183, D-PROD-187, D-PROD-194 e D-PROD-195 concluídas) deixa só a D-PROD-197 pendente; histórico vazio, as seis; aberta ou revertida continua pendente; todas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = [NOME_C, '20261113100000_tipo_atividade_cadastro', NOME_T, NOME_D, NOME_K, NOME_G, NOME_P];
  const PEND_P = { nome: NOME_P, decisao: 'D-PROD-197' };
  const producao = [linha(NOME_C), linha(NOME_T), linha(NOME_D), linha(NOME_K), linha(NOME_G)];
  assert.deepEqual(contractsPendentes({ locais, linhas: producao }), [PEND_P], 'produção hoje: as cinco anteriores concluídas (a D-PROD-195 por último)');
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }).map((p) => p.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197']);
  assert.deepEqual(contractsPendentes({ locais, linhas: producao.slice(0, 4) }), [{ nome: NOME_G, decisao: 'D-PROD-195' }, PEND_P], 'antes da curva na categoria: as duas últimas pendentes');
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_P)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_P, { finished_at: null })] }), [PEND_P], 'falha aberta continua pendente');
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_P, { rolled_back_at: new Date() })] }), [PEND_P], 'revertida continua pendente');
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_P), linhas: producao }), [], 'sem a pasta local não há o que aplicar');
});

test('B19j (D-PROD-197): runner real sobre a release dos padrões do TipoAtividade — análise local declara o CONTRACT D-PROD-197 sem falar em alargamento ou remoção; verificar/aplicar exigem --contract D-PROD-197 exato ANTES de conectar (as decisões anteriores, inclusive a D-PROD-195, e a D-PROD-182 não servem); nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_P);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    // O rótulo resume o descritor; as instruções aditivas (colunas/constraints adicionadas) estão no JSON. Nada aqui
    // alarga CHECK, remove ou renomeia coisa alguma: o rótulo não pode dizer isso.
    const rotulo = analise.stdout.split('\n').find((l) => l.includes('ANÁLISE LOCAL OK'));
    assert.match(rotulo, /^premerge-migrate: ANÁLISE LOCAL OK \(CONTRACT D-PROD-197: .*\) — alvo remoto NÃO verificado/);
    assert.doesNotMatch(rotulo, /alargad|removid|renomead/, rotulo);
    // O rótulo declara o que a CONTRACT aditiva faz: as 13 colunas e as 5 constraints novas, nunca um rótulo vazio.
    assert.match(rotulo, /13 colunas adicionadas \(TipoAtividade\.categoria, /, rotulo);
    assert.match(rotulo, /5 constraints adicionadas \(/, rotulo);
    assert.doesNotMatch(rotulo, /CONTRACT D-PROD-197: \)/, rotulo);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    // Isolada: as cinco CONTRACT anteriores (em produção, concluídas) e a D-PROD-200 (posterior) estão na main desta release sintética; a única nova é a D-PROD-197.
    assert.deepEqual(json.migrations_novas, [NOME_P]);
    assert.deepEqual(json.contract, [CONTRACT_P]);
    assert.deepEqual(json.tabelas_novas, []);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-197').status, 0, 'a análise local aceita a decisão certa');
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-197');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-194'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-182'),
      run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-183'), run(COM_ALVO, '--aplicar', '--contract', 'd-prod-195'),
      run(COM_ALVO, '--verificar-alvo', '--contract'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-195'),
      run(COM_ALVO, '--aplicar', '--contract', 'd-prod-197'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-200'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-197');
    // Com a decisão exata a barreira passa e o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-197');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B19k (D-PROD-197/D-PROD-195): ordem de produção no dia da D-PROD-197 — alvo com as 50 da main concluídas (por último a curva mensal, D-PROD-194, e a curva na categoria, D-PROD-195): o histórico confere, a única pendente é a D-PROD-197 e a barreira do CONTRACT a exige; checksum diferente do arquivo é divergência; depois dela, 51 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const ITENS = '20261113800000_apontamento_atividade_item';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // Produção no dia desta CONTRACT: os padrões do TipoAtividade eram a pasta de nome mais recente. O peso objetivo
  // (D-PROD-198, `20261114400000_cadcategoria_peso_objetivo`, ver B20k), a Atividade cabeçalho (D-PROD-200,
  // `20261114500000_atividade_cabecalho`, ver B21m), as linhas de produto e de máquina (D-PROD-202,
  // `20261114600000_atividade_linhas_produto_maquina`, ver B22k) as Formulações (D-PROD-203, ver B23k) e a mão de obra e o serviço (D-PROD-207, ver B26k) vieram depois
  // dela, em releases seguintes: 51 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_P);
  assert.equal(locais.length, 51);
  for (const n of [NOME_PO, NOME_V, NOME_L, NOME_F, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_P), 'na época, os padrões do TipoAtividade eram a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 50 sem a D-PROD-197, na ordem em que foram concluídas (a D-PROD-187, o Estoque P1-03 e os itens do
  // apontamento fora da ordem dos nomes, ver B16k), depois a curva mensal (13:29 UTC de 2026-11-14) e, por último, a
  // curva na categoria (D-PROD-195, 14:51:56 UTC de 2026-11-14).
  const fora = [NOME_P, NOME_G, NOME_K, NOME_D, P1_03, ITENS];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, ITENS, NOME_K, NOME_G].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 50);
  assert.deepEqual(linhas.slice(-5).map((l) => l.migration_name), [NOME_D, P1_03, ITENS, NOME_K, NOME_G]);
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_P], falhas: [] });
  // A ordem das linhas (ou das pastas) não muda nada: conferência por conjunto.
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_P, decisao: 'D-PROD-197' }]);
  // O caminho B registra o checksum = SHA-256 do arquivo; qualquer outro valor é divergência, não "aplicada".
  const linhaP = (checksum) => ({ migration_name: NOME_P, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_K], MIGRATIONS_APROVADAS[NOME_G], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_P].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaP(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  // Depois da aplicação (a D-PROD-197 concluída por último): 51, nada pendente, nada a autorizar.
  const depois = [...linhas, linhaP(MIGRATIONS_APROVADAS[NOME_P])];
  assert.equal(depois.length, 51);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B21a (D-PROD-200): a migration CONTRACT classificada SOZINHA, como na release: ok, modo CONTRACT, exatamente as 2 tabelas novas, nenhuma coluna em tabela antiga e o descritor com as 3 conversões e as 3 tabelas removidas (filhas primeiro); nada alargado, acrescentado ou renomeado', () => {
  const c = classificarMigrations([ler(NOME_V)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, NOVAS_V);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_V]);
  // O arquivo é o auditado, byte a byte.
  assert.equal(sha256(SQL_V), 'c288cf47c1bbb1de1b25295ffc57c37185c2ce1060e092eec7088d9d501f1feb');
  assert.equal(MIGRATIONS_APROVADAS[NOME_V], sha256(SQL_V));
  // O número da decisão fica fora do migration.sql (renumerar nunca muda o checksum aplicado).
  assert.doesNotMatch(SQL_V, /D-PROD-200/);
});

test('B21b (D-PROD-200): a entrada é congelada e o conteúdo pinado é o do arquivo — guarda, os 3 DROP (filhas primeiro), os 3 literais, nenhuma instrução em tabela antiga e as 3 conversões; as 6 ÚLTIMAS instruções do arquivo são as 3 conversões e os 3 DROP, nessa ordem; a guarda trava as antigas antes de conferir; o RLS do resto é corpo novo, pinado, só das 2 novas', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_V];
  assert.ok(NOME_V in MIGRATIONS_APROVADAS, 'quem é CONTRACT também está no manifesto (checksum pinado)');
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas, k.conversao]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-200');
  assert.equal(k.guarda_sha256, '6d192b5423d728d425d20d4a98d28335b7617a6261ae96999162a71578856f64');
  assert.deepEqual(k.drop, DROP_V);
  assert.deepEqual(k.literais_guarda, ['CONFIRMADO', 'CANCELADO', 'EntidadeCodigoSequencia']);
  assert.deepEqual(k.alter_antigas, []);
  assert.equal(k.conversao.length, 3);
  assert.ok(k.conversao.every((a) => !a.includes(';') && a === a.replace(/\s+/g, ' ').trim()), 'texto normalizado, sem o ";"');
  assert.match(k.conversao[0], /^INSERT INTO "Atividade" \(/);
  assert.match(k.conversao[1], /^INSERT INTO "AtividadeApontamento" \(/);
  assert.match(k.conversao[2], /^UPDATE "EntidadeCodigoSequencia" SET "entidade" = 'Atividade', /);
  // A cauda do arquivo: as 6 últimas instruções são as 3 conversões e os 3 DROP, nessa ordem, cada uma uma vez só, e nada depois.
  assert.equal(CAUDA_V.length, 6);
  assert.deepEqual(CAUDA_V.map((s) => s.slice(0, -1).replace(/\s+/g, ' ').trim()), [...k.conversao, ...DROP_V.map((t) => `DROP TABLE "${t}"`)]);
  for (const s of CAUDA_V) assert.equal(SQL_V.split(s).length, 2, s.slice(0, 60));
  const semComent = SQL_V.replace(/--[^\n]*/g, '');
  assert.ok(semComent.trimEnd().endsWith(DROPS_V.at(-1)), 'o DROP de ApontamentoAtividade é a última instrução');
  // Os 2 blocos DO: a guarda (PRIMEIRA instrução, hash pinado) e o RLS das novas (hash novo em DO_RLS_APROVADOS).
  assert.ok(semComent.trimStart().startsWith('DO $$'), 'a guarda é a primeira instrução');
  const corpos = [...semComent.matchAll(/DO\s+\$\$([\s\S]*?)\$\$\s*;/g)].map((x) => x[1].replace(/\s+/g, ' ').trim());
  assert.equal(corpos.length, 2, 'guarda + RLS');
  assert.equal(sha256(corpos[0]), k.guarda_sha256);
  assert.equal(sha256(corpos[1]), DO_V);
  assert.ok(DO_RLS_APROVADOS.includes(DO_V));
  // A guarda só cita as 3 removidas, as 2 criadas no resto e os 3 literais; o RLS só as 2 novas.
  const citadas = (corpo) => [...new Set([...corpo.matchAll(/'([A-Z][A-Za-z]+)'|public\."([A-Za-z]+)"/g)].map((x) => x[1] ?? x[2]))].sort();
  assert.deepEqual(citadas(corpos[0]), [...DROP_V, ...NOVAS_V, ...k.literais_guarda].sort());
  assert.deepEqual(citadas(corpos[1]), NOVAS_V);
  // A guarda trava as 3 antigas em ACCESS EXCLUSIVE ANTES de conferir o que há nelas (sem a trava, um item gravado por
  // uma transação concorrente depois da conferência seria apagado com a tabela), com lock_timeout e a trava consultiva.
  const trava = corpos[0].indexOf('LOCK TABLE public."ApontamentoAtividade", public."ApontamentoAtividadeItem", public."ApontamentoAtividadeItemConsumoLote" IN ACCESS EXCLUSIVE MODE;');
  const confere = corpos[0].indexOf('IF EXISTS (SELECT 1 FROM public."ApontamentoAtividadeItem")');
  assert.ok(trava > 0 && confere > trava, 'a trava vem antes da primeira conferência de conteúdo');
  assert.ok(corpos[0].startsWith("BEGIN PERFORM set_config('lock_timeout', '5s', true); PERFORM set_config('statement_timeout', '120s', true); PERFORM pg_advisory_xact_lock(72707369);"));
  // O resto (entre a guarda e a conversão, sem o bloco DO do RLS): só tabelas novas (CREATE TABLE, índices, CHECKs e
  // FKs); nenhuma instrução de tabela antiga.
  const comRls = semComent.slice(semComent.indexOf('END $$;') + 'END $$;'.length, semComent.indexOf(INS_ATIV_V));
  const resto = comRls.replace(/DO\s+\$\$[\s\S]*?\$\$\s*;/g, '');
  assert.equal(comRls.length - resto.length > 0 && (comRls.match(/DO\s+\$\$/g) ?? []).length, 1, 'um só bloco DO no resto: o RLS');
  const instrucoesDoResto = resto.split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.equal(instrucoesDoResto.length, 2 + 15 + 14 + 21, '2 CREATE TABLE, 15 índices, 14 CHECKs e 21 FKs');
  for (const st of instrucoesDoResto) {
    assert.match(st, /^(CREATE TABLE "(Atividade|AtividadeApontamento)" \(|CREATE (UNIQUE )?INDEX "[A-Za-z_]+" ON "(Atividade|AtividadeApontamento)"\(|ALTER TABLE "(Atividade|AtividadeApontamento)" ADD CONSTRAINT "[A-Za-z_]+" (CHECK|FOREIGN KEY) )/, st.slice(0, 80));
  }
  // O unique (atividade, dia, turno, sequência) é NULLS NOT DISTINCT: turno nulo conta como valor.
  assert.ok(semComent.includes('CREATE UNIQUE INDEX "AtividadeApontamento_atividade_dia_turno_sequencia_key" ON "AtividadeApontamento"("cliente_id", "atividade_id", "data_operacional", "turno", "sequencia") NULLS NOT DISTINCT;'));
  assert.doesNotMatch(semComent, /\bTRUNCATE\b|\bDELETE FROM\b|DROP TABLE [^;]*(CASCADE|IF EXISTS)|ON DELETE (CASCADE|SET NULL)|NOT VALID/);
});

test('B21c (D-PROD-200): as 3 conversões são EXATAMENTE as do contrato, na ordem, logo antes dos DROP — alterada (id, nome, setor, quantidade do cancelado, status, JOIN interno, ON CONFLICT, filtro, turno, contador), faltando, trocada de ordem, DML a mais entre elas ou o UPDATE do contador levado para o resto → CONTRACT_CONVERSAO_FORA_DO_CONTRATO', () => {
  const ancoraResto = '-- CreateTable\nCREATE TABLE "Atividade" (';
  const casos = {
    idDaAtividade: [trocar(SQL_V, INS_ATIV_V, INS_ATIV_V.replace(`SELECT 'atv_' || a."id"`, `SELECT 'atx_' || a."id"`)), 0],
    nome: [trocar(SQL_V, INS_ATIV_V, INS_ATIV_V.replace(`' (apontamento nº '`, `' (apontamento '`)), 0],
    setorDaArea: [trocar(SQL_V, INS_ATIV_V, INS_ATIV_V.replace('ar."setor_id",\n    ar."setor_nome"', 'NULL,\n    NULL')), 0],
    quantidadeDoCancelado: [trocar(SQL_V, INS_ATIV_V, INS_ATIV_V.replace(`CASE WHEN a."status" = 'CONFIRMADO' THEN a."quantidade_produzida" END`, 'a."quantidade_produzida"')), 0],
    status: [trocar(SQL_V, INS_ATIV_V, INS_ATIV_V.replace(`ELSE 'ABERTA' END`, `ELSE 'CONCLUIDA' END`)), 0],
    joinInterno: [trocar(SQL_V, INS_ATIV_V, INS_ATIV_V.replace('LEFT JOIN "AreaPastagem"', 'JOIN "AreaPastagem"')), 0],
    onConflict: [trocar(SQL_V, INS_ATIV_V, INS_ATIV_V.replace(/;$/, ' ON CONFLICT DO NOTHING;')), 0],
    filtroNoFilho: [trocar(SQL_V, INS_APONT_V, INS_APONT_V.replace(/;$/, ` WHERE a."status" = 'CONFIRMADO';`)), 1],
    idDoFilho: [trocar(SQL_V, INS_APONT_V, INS_APONT_V.replace('SELECT a."id", a."cliente_id"', `SELECT 'apt_' || a."id", a."cliente_id"`)), 1],
    turno: [trocar(SQL_V, INS_APONT_V, INS_APONT_V.replace('a."data_operacional", NULL, 1,', `a."data_operacional", 'MANHA', 1,`)), 1],
    contadorOutraEntidade: [trocar(SQL_V, UPD_SEQ_V, UPD_SEQ_V.replace(`SET "entidade" = 'Atividade'`, `SET "entidade" = 'AtividadeApontamento'`)), 2],
    contadorSemFiltro: [trocar(SQL_V, UPD_SEQ_V, UPD_SEQ_V.replace(/\s+WHERE "entidade" = 'ApontamentoAtividade';$/, ';')), 2],
    semContador: [trocar(SQL_V, `${UPD_SEQ_V}\n`, ''), 2],
    semFilho: [trocar(SQL_V, `${INS_APONT_V}\n`, ''), 1],
    semAtividade: [trocar(SQL_V, `${INS_ATIV_V}\n`, ''), 0],
    ordem: [trocar(SQL_V, `${INS_ATIV_V}\n\n${INS_APONT_V}`, `${INS_APONT_V}\n\n${INS_ATIV_V}`), 1],
    contadorAntes: [trocar(trocar(SQL_V, `${UPD_SEQ_V}\n`, ''), INS_ATIV_V, `${UPD_SEQ_V}\n${INS_ATIV_V}`), 2],
    dmlEntre: [trocar(SQL_V, `${INS_APONT_V}\n`, `${INS_APONT_V}\nDELETE FROM "ApontamentoAtividadeItem";\n`), 1],
    // DML levado para o resto (antes das tabelas novas): a cauda fica sem ele e o recorte recusa antes do EXPAND.
    contadorNoResto: [trocar(trocar(SQL_V, `${UPD_SEQ_V}\n`, ''), ancoraResto, `${UPD_SEQ_V}\n\n${ancoraResto}`), 2],
  };
  for (const [caso, [sql, posicao]] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_V, caso);
    const c = classificarContractV(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_CONVERSAO_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, new RegExp(`^posição ${posicao}: esperado (INSERT INTO|UPDATE) "`), `${caso}: ${c.violacoes[0].detalhe}`);
  }
});

test('B21d (D-PROD-200): os 3 DROP são EXATAMENTE os do contrato, na ordem, e as ÚLTIMAS instruções — antes da conversão, de volta logo depois da guarda (formato antigo), fora de ordem, CASCADE, IF EXISTS, outra tabela, um faltando, dois numa só ou qualquer instrução depois deles → CONTRACT_DROP_FORA_DO_CONTRATO', () => {
  const [D1, D2, D3] = DROPS_V;
  const fimDaGuarda = 'END $$;\n\n-- CreateTable\nCREATE TABLE "Atividade" (';
  const semDrops = trocar(SQL_V, `${D1}\n\n${D2}\n\n${D3}\n`, '');
  const casos = {
    antesDaConversao: [trocar(trocar(SQL_V, `${D1}\n`, ''), INS_ATIV_V, `${D1}\n${INS_ATIV_V}`), 0],
    formatoAntigo: [trocar(semDrops, fimDaGuarda, `END $$;\n${D1}\n${D2}\n${D3}\n\n-- CreateTable\nCREATE TABLE "Atividade" (`), 2],
    ordem: [trocar(SQL_V, `${D1}\n\n${D2}\n\n${D3}`, `${D3}\n\n${D2}\n\n${D1}`), 2],
    cascade: [trocar(SQL_V, D3, D3.replace(';', ' CASCADE;')), 2],
    ifExists: [trocar(SQL_V, D2, 'DROP TABLE IF EXISTS "ApontamentoAtividadeItem";'), 1],
    outraTabela: [trocar(SQL_V, D2, 'DROP TABLE "Produto";'), 1],
    faltando: [trocar(SQL_V, `\n${D3}`, ''), 2],
    doisNumaSo: [trocar(SQL_V, `${D1}\n\n${D2}`, 'DROP TABLE "ApontamentoAtividadeItemConsumoLote", "ApontamentoAtividadeItem";'), 1],
    selectDepois: [`${SQL_V}\nSELECT 1;\n`, 2],
    semPontoEVirgula: [`${SQL_V}\nSELECT 1`, 2],
    outroDropDepois: [`${SQL_V}\nDROP TABLE "Lote";\n`, 2],
    insertDepois: [`${SQL_V}\nINSERT INTO "Atividade" ("id") VALUES ('x');\n`, 2],
    rlsDepois: [`${SQL_V}\nALTER TABLE public."Atividade" DISABLE ROW LEVEL SECURITY;\n`, 2],
  };
  for (const [caso, [sql, posicao]] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_V, caso);
    const c = classificarContractV(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_DROP_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, new RegExp(`^posição ${posicao}: esperado DROP TABLE "${DROP_V[posicao]}" encontrado`), `${caso}: ${c.violacoes[0].detalhe}`);
  }
  // Comentário e linha em branco depois dos DROP não são instrução (o checksum pinado é que prende o arquivo real).
  assert.deepEqual(classificarContractV(`${SQL_V}\n-- fim\n\n`).violacoes, []);
});

test('B21e (D-PROD-200): o resto (entre a guarda e a conversão) é EXPAND — DML (DELETE, UPDATE, INSERT, TRUNCATE, cópia de uma conversão), DROP, ALTER e UNIQUE em tabela antiga recusados como sempre; sem o CREATE TABLE, a tabela volta a ser antiga; CHECK, índice e UNIQUE nas 2 novas aceitos', () => {
  const ancora = '-- CONVERSÃO (pinada)';
  const noResto = (ddl) => trocar(SQL_V, ancora, `${ddl}\n\n${ancora}`);
  const casos = {
    'DELETE FROM "ApontamentoAtividadeItem";': 'SQL_NAO_RECONHECIDO',
    'UPDATE "AreaPastagem" SET "setor_nome" = \'x\';': 'SQL_NAO_RECONHECIDO',
    'INSERT INTO "Atividade" ("id") VALUES (\'x\');': 'SQL_NAO_RECONHECIDO',
    'TRUNCATE "ApontamentoAtividade";': 'SQL_NAO_RECONHECIDO',
    [UPD_SEQ_V]: 'SQL_NAO_RECONHECIDO',
    [INS_APONT_V]: 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "ApontamentoAtividadeItemConsumoLote";': 'SQL_NAO_RECONHECIDO',
    'ALTER TABLE "ApontamentoAtividade" RENAME TO "Atividade_antiga";': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "AreaPastagem" ADD COLUMN "x" INTEGER NOT NULL DEFAULT 0;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "x_check" CHECK ("numero" <> \'\');': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "AreaPastagem_cliente_id_empresa_id_id_key" ON "AreaPastagem"("cliente_id", "empresa_id", "id");': 'UNIQUE_EM_TABELA_ANTIGA',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const c = classificarContractV(noResto(ddl));
    assert.deepEqual(codigos(c), [codigo], ddl.slice(0, 60));
    assert.deepEqual(c.contract, [CONTRACT_V], 'a cauda casou: a recusa é do resto');
  }
  // As instruções da cauda só existem como texto pinado: no caminho EXPAND (outra migration qualquer) são recusadas.
  for (const s of CAUDA_V) assert.deepEqual(codigos(classificar(`${BASE}${s}\n`)), ['SQL_NAO_RECONHECIDO'], s.slice(0, 40));
  // Sem o CREATE TABLE de AtividadeApontamento no resto, ela é antiga: o RLS e a guarda passam a citar tabela antiga,
  // e os índices únicos, as FKs e os CHECKs dela são recusados.
  const semCreate = SQL_V.slice(0, SQL_V.indexOf('-- CreateTable\nCREATE TABLE "AtividadeApontamento"')) + SQL_V.slice(SQL_V.indexOf('-- CreateIndex'));
  assert.ok(!semCreate.includes('CREATE TABLE "AtividadeApontamento"'));
  assert.deepEqual(codigos(classificarContractV(semCreate)), ['ALTER_EM_TABELA_ANTIGA', 'DO_EM_TABELA_ANTIGA', 'UNIQUE_EM_TABELA_ANTIGA']);
  // Controle positivo: CHECK, índice e UNIQUE a mais nas 2 novas, no resto, são o EXPAND de sempre (o checksum pinado é que prende o arquivo real).
  const ok = classificarContractV(noResto([
    'ALTER TABLE "Atividade" ADD CONSTRAINT "Atividade_nome_check" CHECK (char_length(btrim("nome")) > 0);',
    'CREATE INDEX "Atividade_cliente_id_numero_idx" ON "Atividade"("cliente_id", "numero");',
    'CREATE UNIQUE INDEX "AtividadeApontamento_x_key" ON "AtividadeApontamento"("cliente_id", "id", "sequencia");',
  ].join('\n')));
  assert.deepEqual(ok.violacoes, []);
  assert.deepEqual(ok.tabelas_novas, NOVAS_V);
  assert.deepEqual(ok.contract, [CONTRACT_V]);
});

test('B21f (D-PROD-200): a guarda é a PRIMEIRA instrução e tem o hash pinado — sem a trava das 3 antigas, trava fraca, sem tempo limite ou trava consultiva, sem conferir as fatias, as horas, o cancelamento ou o contador → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE; citando outra tabela ou sem um literal → DO_EM_TABELA_ANTIGA', () => {
  for (const [de, para] of [
    ['  LOCK TABLE public."ApontamentoAtividade", public."ApontamentoAtividadeItem", public."ApontamentoAtividadeItemConsumoLote" IN ACCESS EXCLUSIVE MODE;\n', ''],
    ['IN ACCESS EXCLUSIVE MODE;', 'IN SHARE MODE;'],
    ['LOCK TABLE public."ApontamentoAtividade", public."ApontamentoAtividadeItem", public."ApontamentoAtividadeItemConsumoLote"', 'LOCK TABLE public."ApontamentoAtividade"'],
    ["PERFORM set_config('lock_timeout', '5s', true);", "PERFORM set_config('lock_timeout', '0', true);"],
    ["PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '0', true);"],
    ['PERFORM pg_advisory_xact_lock(72707369);', 'PERFORM pg_advisory_xact_lock(1);'],
    [' OR EXISTS (SELECT 1 FROM public."ApontamentoAtividadeItemConsumoLote")', ''],
    [' OR "hora_fim" IS NOT NULL', ''],
    ['\n                 OR "horas_trabalhadas" IS NOT NULL', ''],
    [`\n                OR ("status" = 'CANCELADO') <> ("cancelado_em" IS NOT NULL)) THEN`, ') THEN'],
    [`WHERE "entidade" = 'Atividade') THEN`, `WHERE "entidade" = 'atividade') THEN`],
  ]) {
    assert.deepEqual(codigos(classificarContractV(trocar(SQL_V, de, para))), ['CONTRACT_GUARDA_NAO_RECONHECIDA'], de);
  }
  const inicio = SQL_V.indexOf('-- Guarda: falha fechada');
  const fim = SQL_V.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_V.slice(0, inicio) + SQL_V.slice(fim);
  assert.ok(!semGuarda.includes('pg_advisory_xact_lock'));
  assert.deepEqual(codigos(classificarContractV(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  assert.deepEqual(codigos(classificarContractV(`CREATE INDEX "x_idx" ON "ApontamentoAtividade"("id");\n${SQL_V}`)), ['CONTRACT_GUARDA_AUSENTE']);
  // Guarda (com hash repinado num contrato sintético) que cita outra tabela: só as 3 removidas, as 2 criadas e os 3 literais.
  const outra = trocar(SQL_V, `IF to_regclass('public."Atividade"') IS NOT NULL`, `IF to_regclass('public."Lote"') IS NOT NULL`);
  const corpo = outra.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  const c = classificarContractV(outra, { contratos: { [NOME_V]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_V], guarda_sha256: sha256(corpo) } } });
  assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(c.violacoes.every((v) => v.detalhe === 'Lote'), JSON.stringify(c.violacoes));
  // E sem EntidadeCodigoSequencia nos literais, a própria guarda do arquivo cita tabela antiga.
  const semLiteral = { [NOME_V]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_V], literais_guarda: ['CONFIRMADO', 'CANCELADO'] } };
  const s = classificarMigrations([ler(NOME_V)], { contratos: semLiteral });
  assert.deepEqual(codigos(s), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(s.violacoes.every((v) => v.detalhe === 'EntidadeCodigoSequencia'));
});

test('B21g (D-PROD-200): o RLS do resto só passa com o corpo pinado e só das 2 novas — citando uma antiga, sem uma das novas ou com FORCE → DO_NAO_RECONHECIDO (e DO_EM_TABELA_ANTIGA se cita antiga); sem o hash na allowlist, o mesmo arquivo é recusado', () => {
  const lista = "ARRAY['Atividade','AtividadeApontamento']";
  assert.deepEqual(codigos(classificarContractV(trocar(SQL_V, lista, "ARRAY['Atividade','AtividadeApontamento','ApontamentoAtividade']"))), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  assert.deepEqual(codigos(classificarContractV(trocar(SQL_V, lista, "ARRAY['Atividade']"))), ['DO_NAO_RECONHECIDO']);
  assert.deepEqual(codigos(classificarContractV(trocar(SQL_V, 'ENABLE ROW LEVEL SECURITY', 'FORCE ROW LEVEL SECURITY'))), ['DO_NAO_RECONHECIDO']);
  const semDo = DO_RLS_APROVADOS.filter((h) => h !== DO_V);
  assert.equal(semDo.length, DO_RLS_APROVADOS.length - 1);
  assert.deepEqual(codigos(classificarMigrations([ler(NOME_V)], { doAprovados: semDo })), ['DO_NAO_RECONHECIDO']);
  // 1 byte a mais no arquivo pinado → checksum divergente.
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_V, sql: `${SQL_V}\n` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B21h (D-PROD-200): o contrato é do NOME e o formato é da ENTRADA — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado (os 2 INSERT, o UPDATE e os 3 DROP); sem a entrada, ou só com as seis anteriores, o nome real é recusado; a entrada sem `conversao` (formato de sempre) recusa o arquivo, e `conversao` numa entrada antiga recusa o dela; os contratos não se servem entre si', () => {
  const outro = '20261114400001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_V }], { manifesto: { [outro]: sha256(SQL_V) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO', 'SQL_NAO_RECONHECIDO']);
  assert.deepEqual(c.violacoes.filter((x) => x.codigo === 'SQL_NAO_RECONHECIDO').map((x) => x.detalhe.split(' (')[0].split(' SET ')[0]),
    ['INSERT INTO "Atividade"', 'INSERT INTO "AtividadeApontamento"', 'UPDATE "EntidadeCodigoSequencia"', ...DROP_V.map((t) => `DROP TABLE "${t}"`)]);
  assert.equal(classificarMigrations([ler(NOME_V)], { contratos: {} }).ok, false);
  const anteriores = Object.fromEntries([NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P].map((n) => [n, MIGRATIONS_CONTRACT_APROVADAS[n]]));
  assert.equal(classificarMigrations([ler(NOME_V)], { contratos: anteriores }).ok, false);
  // A mesma entrada sem `conversao` (ou com ela vazia) é o formato de sempre: DROP logo depois da guarda, e o arquivo não casa.
  const { conversao, ...semConversao } = MIGRATIONS_CONTRACT_APROVADAS[NOME_V];
  assert.equal(conversao.length, 3);
  for (const k of [semConversao, { ...semConversao, conversao: [] }]) {
    const r = classificarContractV(SQL_V, { contratos: { [NOME_V]: k } });
    assert.deepEqual(codigos(r), ['CONTRACT_DROP_FORA_DO_CONTRATO']);
    // (O detalhe é cortado em 80 caracteres: com o nome longo da tabela, o "encontrado" fica de fora.)
    assert.match(r.violacoes[0].detalhe, /^posição 0: esperado DROP TABLE "ApontamentoAtividadeItemConsumoLote"/);
  }
  // E `conversao` numa entrada do formato de sempre exige a cauda: a D-PROD-194 com uma conversão qualquer recusa o próprio arquivo.
  const comCauda = { [NOME_K]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_K], conversao: ['UPDATE "CADESTACOES" SET "ativo" = true'] } };
  assert.deepEqual(codigos(classificarContractK(SQL_K, { contratos: comCauda })), ['CONTRACT_DROP_FORA_DO_CONTRATO']);
  // O contrato de um nome não serve ao SQL do outro, nos dois sentidos.
  assert.deepEqual(codigos(classificarContract(SQL_V)), ['CONTRACT_DROP_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractT(SQL_V)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractD(SQL_V)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractK(SQL_V)), ['CONTRACT_DROP_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractG(SQL_V)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarContractP(SQL_V)), ['CONTRACT_ALTER_FORA_DO_CONTRATO', 'CONTRACT_GUARDA_NAO_RECONHECIDA']);
  for (const sql of [SQL_C, SQL_T, SQL_D, SQL_K, SQL_G, SQL_P]) assert.ok(codigos(classificarContractV(sql)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
});

test('B21i (D-PROD-200): conferirReleaseContract — a D-PROD-200 sozinha só com --contract D-PROD-200 exato; junto com outra migration ou com outra CONTRACT é CONTRACT_NAO_ISOLADO; --contract D-PROD-200 sem CONTRACT é inesperado', () => {
  const comV = classificarMigrations([ler(NOME_V)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_V], classificacao: comV, autorizacao: 'D-PROD-200' }), { ok: true, codigo: null });
  // As decisões que criaram as tabelas antigas (D-PROD-190, D-PROD-193) e as CONTRACT anteriores (inclusive a D-PROD-197) não autorizam esta.
  for (const autorizacao of ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-190', 'D-PROD-193', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', '', undefined, null, 'd-prod-200', ' D-PROD-200', 'D-PROD-200 ', ' D-PROD-200 ', 'D-PROD-19', 'D-PROD-1980']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_V], classificacao: comV, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  // Junto com a criação das tabelas que ela apaga (D-PROD-190, D-PROD-193) ou com outra migration: não isolada.
  for (const outra of [NOME_A, NOME_I]) {
    const comOutra = classificarMigrations([ler(outra), ler(NOME_V)]);
    assert.deepEqual(comOutra.violacoes, []);
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [outra, NOME_V], classificacao: comOutra, autorizacao: 'D-PROD-200' }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, outra);
  }
  // Com outra CONTRACT (inclusive a D-PROD-197, a anterior) ou várias: nenhuma autorização isola.
  for (const lote of [[NOME_P, NOME_V], [NOME_K, NOME_V], [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V]]) {
    const c = classificarMigrations(lote.map(ler));
    assert.deepEqual(c.violacoes, []);
    assert.equal(c.contract.length, lote.length);
    for (const autorizacao of ['D-PROD-162', 'D-PROD-194', 'D-PROD-197', 'D-PROD-200', undefined]) {
      assert.deepEqual(conferirReleaseContract({ nomesNovas: lote, classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, `${lote.length} CONTRACT, ${autorizacao}`);
    }
  }
  const semV = classificarMigrations([ler(NOME_I)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_I], classificacao: semV, autorizacao: 'D-PROD-200' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B21j (D-PROD-200): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-200 só com a D-PROD-200 sozinha e --contract D-PROD-200; outra decisão ou outra CONTRACT junto não autorizam; nunca herdado', () => {
  const comV = classificarMigrations([ler(NOME_V)]);
  const comP = classificarMigrations([ler(NOME_P), ler(NOME_V)]);
  const sete = classificarMigrations([NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V].map(ler));
  // Positivo com base 'herdado': prova que a função GRAVA a decisão (não só deixa passar o valor herdado).
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comV, autorizacao: 'D-PROD-200' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-200');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado', 'o ambiente do runner não é mutado');
  // Negativos com base JÁ igual à decisão: prova que ela nunca é herdada.
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-200' };
  for (const [classificacao, autorizacao] of [[comV, 'D-PROD-197'], [comV, 'D-PROD-193'], [comV, undefined], [comV, 'd-prod-200'], [comV, ' D-PROD-200 '], [comP, 'D-PROD-200'], [comP, 'D-PROD-197'], [sete, 'D-PROD-200']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B21k (D-PROD-200): contractsPendentes com as sete CONTRACT locais — produção hoje (as seis anteriores concluídas, a D-PROD-197 por último) deixa só a D-PROD-200 pendente; histórico vazio, as sete; aberta ou revertida continua pendente; todas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = [NOME_C, NOME_T, NOME_D, NOME_A, NOME_I, NOME_K, NOME_G, NOME_P, NOME_V];
  const PEND_V = { nome: NOME_V, decisao: 'D-PROD-200' };
  const producao = [NOME_C, NOME_T, NOME_D, NOME_A, NOME_I, NOME_K, NOME_G, NOME_P].map((n) => linha(n));
  assert.deepEqual(contractsPendentes({ locais, linhas: producao }), [PEND_V], 'produção hoje: as seis anteriores concluídas');
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }).map((p) => p.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200']);
  assert.deepEqual(contractsPendentes({ locais, linhas: producao.filter((l) => l.migration_name !== NOME_P) }), [{ nome: NOME_P, decisao: 'D-PROD-197' }, PEND_V], 'antes da D-PROD-197: as duas últimas pendentes');
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_V)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_V, { finished_at: null })] }), [PEND_V], 'falha aberta continua pendente');
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_V, { rolled_back_at: new Date() })] }), [PEND_V], 'revertida continua pendente');
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_V), linhas: producao }), [], 'sem a pasta local não há o que aplicar');
});

test('B21l (D-PROD-200): runner real sobre a release da Atividade cabeçalho — análise local declara as 3 conversões e as 3 tabelas removidas; verificar/aplicar exigem --contract D-PROD-200 exato ANTES de conectar (as decisões anteriores, inclusive a D-PROD-197, as das tabelas antigas e as quase iguais não servem); nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_V);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    const rotulo = analise.stdout.split('\n').find((l) => l.includes('ANÁLISE LOCAL OK'));
    assert.equal(rotulo, 'premerge-migrate: ANÁLISE LOCAL OK (CONTRACT D-PROD-200: 3 conversões (INSERT INTO Atividade, INSERT INTO AtividadeApontamento, UPDATE EntidadeCodigoSequencia), 3 tabelas removidas) — alvo remoto NÃO verificado (isto não autoriza aplicar; use --verificar-alvo)');
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    // Isolada: as seis CONTRACT anteriores (em produção, concluídas) estão na main desta release sintética; a única nova é a D-PROD-200.
    assert.deepEqual(json.migrations_novas, [NOME_V]);
    assert.deepEqual(json.contract, [CONTRACT_V]);
    assert.deepEqual(json.tabelas_novas, NOVAS_V);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-200').status, 0, 'a análise local aceita a decisão certa');
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-200');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-197'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-197'),
      run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-190'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-193'),
      run(COM_ALVO, '--aplicar', '--contract', 'd-prod-200'), run(COM_ALVO, '--verificar-alvo', '--contract', ' D-PROD-200 '),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-1980'), run(COM_ALVO, '--verificar-alvo', '--contract'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-200');
    // Com a decisão exata a barreira passa e o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-200');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B21m (D-PROD-200/D-PROD-198/D-PROD-197): ordem de produção no dia da D-PROD-200 — alvo com as 52 da main concluídas (por último os padrões do TipoAtividade, D-PROD-197, e o peso objetivo, D-PROD-198): o histórico confere, a única pendente é a D-PROD-200 e a barreira do CONTRACT a exige; checksum diferente do arquivo é divergência; depois dela, 53 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-200 a Atividade cabeçalho era a pasta de nome mais recente; as linhas de produto e de máquina
  // (D-PROD-202, `20261114600000_atividade_linhas_produto_maquina`, ver B22k) e as Formulações (D-PROD-203,
  // `20261114700000_cadformulacao`, ver B23k) e a mão de obra e o serviço (D-PROD-207,
  // `20261115900000_atividade_mao_obra_servico`, ver B26k) vieram depois dela: 53 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_V);
  assert.equal(locais.length, 53);
  for (const n of [NOME_L, NOME_F, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_V), 'na época, a Atividade cabeçalho era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 52 sem a D-PROD-200, na ordem em que foram concluídas (como em B19k), depois os padrões do
  // TipoAtividade (D-PROD-197, 17:05:05 UTC de 2026-11-14) e, por último, o peso objetivo (D-PROD-198, EXPAND).
  const fora = [NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 52);
  assert.deepEqual(linhas.slice(-4).map((l) => l.migration_name), [NOME_K, NOME_G, NOME_P, NOME_PO]);
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_V], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_V, decisao: 'D-PROD-200' }]);
  // O caminho B registra o checksum = SHA-256 do arquivo; qualquer outro valor é divergência, não "aplicada".
  const linhaV = (checksum) => ({ migration_name: NOME_V, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_P], MIGRATIONS_APROVADAS[NOME_PO], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_V].guarda_sha256, DO_V]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaV(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  // Depois da aplicação (a D-PROD-200 concluída por último): 53, nada pendente, nada a autorizar.
  const depois = [...linhas, linhaV(MIGRATIONS_APROVADAS[NOME_V])];
  assert.equal(depois.length, 53);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B22a (D-PROD-202): as linhas de produto e de máquina classificadas SOZINHAS, como na release (a D-PROD-200 já está em produção): EXPAND puro, só as 3 tabelas novas e as 2 colunas anuláveis em tabela antiga, DO de RLS pinado citando só as novas; --contract é inesperado; o que tocaria AtividadeApontamento, BemPatrimonial ou TipoPatrimonial além disso é recusado', () => {
  const m = ler(NOME_L);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(c.tabelas_novas, NOVAS_L);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, COLUNAS_L);
  // O arquivo é o auditado, byte a byte; EXPAND não tem entrada CONTRACT; o número da decisão fica fora do arquivo.
  assert.equal(sha256(m.sql), 'e374c81d448711894a19825e319ed0d760128c9b77a02953647e4cf7a09a5489');
  assert.equal(MIGRATIONS_APROVADAS[NOME_L], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_L), false, 'EXPAND: sem entrada CONTRACT');
  assert.doesNotMatch(m.sql, /D-PROD-\d+/);
  assert.ok(DO_RLS_APROVADOS.includes(DO_L));
  // Release EXPAND: sem --contract passa; qualquer --contract (inclusive o número desta decisão e o da anterior) é inesperado.
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_L], classificacao: c, autorizacao: undefined }), { ok: true, codigo: null });
  for (const autorizacao of ['D-PROD-202', 'D-PROD-200', '']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_L], classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_INESPERADO' }, autorizacao);
  }
  assert.equal(envDoDeployMigrate({ env: { PATH: '/bin' }, classificacao: c, autorizacao: 'D-PROD-202' }).MIGRATION_CONTRACT_AUTORIZADO, undefined);
  // AtividadeApontamento, BemPatrimonial e TipoPatrimonial são ANTIGAS nesta release: as 2 colunas só passam anuláveis,
  // sem DEFAULT; qualquer CHECK, UNIQUE, NOT NULL, DEFAULT, ALTER COLUMN ou DML nelas fica fora do EXPAND.
  const casos = {
    'ALTER TABLE "AtividadeApontamento" ADD CONSTRAINT "AtividadeApontamento_custo_check" CHECK ("ordem" >= 1);': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "AtividadeApontamento" ADD COLUMN "custo_linhas_total" DECIMAL(14,4) NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "BemPatrimonial" ADD COLUMN "custo_uso_padrao" DECIMAL(14,4) DEFAULT 0;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "BemPatrimonial" ALTER COLUMN "custo_uso_unitario" SET NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "TipoPatrimonial" ADD CONSTRAINT "TipoPatrimonial_salto_check" CHECK ("salto_maximo_medidor" > 0);': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "BemPatrimonial_cliente_id_custo_key" ON "BemPatrimonial"("cliente_id", "custo_uso_unitario");': 'UNIQUE_EM_TABELA_ANTIGA',
    'UPDATE "BemPatrimonial" SET "custo_uso_unitario" = 0;': 'SQL_NAO_RECONHECIDO',
    'DELETE FROM "AtividadeApontamento";': 'SQL_NAO_RECONHECIDO',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const r = classificar(`${m.sql}\n${ddl}\n`);
    assert.equal(r.expand, false, ddl);
    assert.deepEqual(r.violacoes.map((v) => v.codigo), [codigo], ddl);
  }
  // As 2 colunas com NOT NULL, DEFAULT ou outro tipo fora da lista também são recusadas (a allowlist não afrouxou).
  for (const [de, para] of [
    ['ADD COLUMN     "custo_uso_unitario" DECIMAL(14,4);', 'ADD COLUMN     "custo_uso_unitario" DECIMAL(14,4) NOT NULL;'],
    ['ADD COLUMN     "salto_maximo_medidor" DECIMAL(14,4);', 'ADD COLUMN     "salto_maximo_medidor" DECIMAL(14,4) DEFAULT 1000;'],
    ['ADD COLUMN     "salto_maximo_medidor" DECIMAL(14,4);', 'ADD COLUMN     "salto_maximo_medidor" DOUBLE PRECISION;'],
  ]) assert.deepEqual(codigos(classificar(trocar(m.sql, de, para))), ['ALTER_EM_TABELA_ANTIGA'], para);
  // Nas tabelas novas, um CHECK a mais continua aceito (endurecer o domínio depois exige novo pin).
  assert.deepEqual(classificar(`${m.sql}\nALTER TABLE "AtividadeApontamentoMaquina" ADD CONSTRAINT "AtividadeApontamentoMaquina_ordem_check" CHECK ("ordem" <= 200);\n`).violacoes, []);
  // O bloco DO pinado não pode citar tabela antiga: incluir 'AtividadeApontamento' na lista muda o hash e cita tabela antiga.
  const doComAntiga = trocar(m.sql, "ARRAY['AtividadeApontamentoProduto',", "ARRAY['AtividadeApontamento','AtividadeApontamentoProduto',");
  assert.deepEqual(codigos(classificar(doComAntiga)), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // Sem uma das 3 novas na lista, o corpo muda e o hash não confere (a lista é a auditada).
  const doSemUma = trocar(m.sql, ",'AtividadeApontamentoMaquina'];", '];');
  assert.deepEqual(codigos(classificar(doSemUma)), ['DO_NAO_RECONHECIDO']);
  // 1 byte a mais no arquivo pinado → checksum divergente; sem a entrada no manifesto → não aprovada.
  assert.deepEqual(classificarMigrations([{ ...m, sql: `${m.sql}\n` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
  const semEntrada = Object.fromEntries(Object.entries(MIGRATIONS_APROVADAS).filter(([n]) => n !== NOME_L));
  assert.deepEqual(classificarMigrations([m], { manifesto: semEntrada }).violacoes.map((v) => v.codigo), ['MIGRATION_NAO_APROVADA']);
  // Sem o hash do DO na allowlist, o mesmo arquivo é recusado (o pin do DO é desta decisão, não herdado da D-PROD-200).
  const semDo = DO_RLS_APROVADOS.filter((h) => h !== DO_L);
  assert.equal(semDo.length, DO_RLS_APROVADOS.length - 1);
  assert.deepEqual(codigos(classificarMigrations([m], { doAprovados: semDo })), ['DO_NAO_RECONHECIDO']);
  // Nenhum ponto e vírgula dentro de CHECK (o classificador corta por ';'): 9 CHECKs, cada um inteiro numa instrução própria.
  const comCheck = m.sql.replace(/--[^\n]*/g, '').split(';').filter((st) => / ADD CONSTRAINT "[^"]+" CHECK \(/.test(st));
  assert.equal(comCheck.length, 9);
  for (const st of comCheck) assert.match(st.trim(), /^ALTER TABLE "AtividadeApontamento(Produto|ProdutoConsumoLote|Maquina)" ADD CONSTRAINT "[A-Za-z_]+_check" CHECK \(.*\)$/s);
});

test('B22b (D-PROD-202): runner real sobre a release das linhas de produto e de máquina — análise local EXPAND sem rótulo CONTRACT, com as 3 tabelas e as 2 colunas; --contract é CONTRACT_INESPERADO; verificar o alvo não pede --contract e segue para a conexão; nunca imprime URL', () => {
  // main = pasta sem NOME_L (já com a D-PROD-200), HEAD = main + NOME_L.
  const repo = repoDaReleaseContract(NOME_L);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    assert.ok(analise.stdout.includes('premerge-migrate: ANÁLISE LOCAL OK — alvo remoto NÃO verificado'), analise.stdout);
    assert.doesNotMatch(analise.stdout, /CONTRACT D-PROD/);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'EXPAND');
    assert.equal(json.expand, true);
    assert.deepEqual(json.migrations_novas, [NOME_L]);
    assert.deepEqual(json.contract, []);
    assert.deepEqual(json.tabelas_novas, NOVAS_L);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, COLUNAS_L);
    assert.deepEqual(json.violacoes, []);
    for (const r of [run(SEM_ALVO, '--contract', 'D-PROD-202'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-200')]) {
      assert.equal(r.status, 3, r.stderr);
      assert.match(r.stderr, /RECUSADO CONTRACT_INESPERADO/);
      semSegredo(r);
    }
    const semConfig = run(SEM_ALVO, '--aplicar');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    // Sem CONTRACT a barreira de autorização não existe: o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const verificar = run(COM_ALVO, '--verificar-alvo');
    assert.equal(verificar.status, 3);
    assert.doesNotMatch(verificar.stderr, /CONTRACT_/);
    assert.match(verificar.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(verificar);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B22k (D-PROD-202/D-PROD-200): ordem de produção no dia da D-PROD-202 — alvo com as 53 da main concluídas (por último a Atividade cabeçalho, D-PROD-200, 2026-11-14 20:25:14 UTC): o histórico confere, a única pendente é a D-PROD-202, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 54 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-202 as linhas de produto e de máquina eram a pasta de nome mais recente; as Formulações
  // (D-PROD-203, `20261114700000_cadformulacao`, ver B23k) e a mão de obra e o serviço (D-PROD-207,
  // `20261115900000_atividade_mao_obra_servico`, ver B26k) vieram depois dela, nas releases seguintes: 54 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_L);
  assert.equal(locais.length, 54);
  for (const n of [NOME_F, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_L), 'na época, as linhas de produto e de máquina eram a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 53 sem a D-PROD-202, na ordem em que foram concluídas (como em B21m) e, por último, a Atividade
  // cabeçalho (D-PROD-200).
  const fora = [NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 53);
  assert.deepEqual(linhas.slice(-3).map((l) => l.migration_name), [NOME_P, NOME_PO, NOME_V]);
  assert.equal(linhas.find((l) => l.migration_name === NOME_V).checksum, 'c288cf47c1bbb1de1b25295ffc57c37185c2ce1060e092eec7088d9d501f1feb');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_L], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  // O caminho B registra o checksum = SHA-256 do arquivo; qualquer outro valor é divergência, não "aplicada".
  const linhaL = (checksum, extra = {}) => ({ migration_name: NOME_L, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_V], 'manual', DO_L]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  // Registro aberto (finished_at nulo) é aplicação parcial: recusa.
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_L], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  // Depois da aplicação (a D-PROD-202 concluída por último): 54, nada pendente, nada a autorizar.
  const depois = [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_L])];
  assert.equal(depois.length, 54);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B23a (D-PROD-203): as Formulações classificadas SOZINHAS, como na release: ok, EXPAND puro, exatamente as 3 tabelas novas, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados', () => {
  const c = classificarMigrations([ler(NOME_F)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, NOVAS_F);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_F], sha256(readFileSync(`backend/prisma/migrations/${NOME_F}/migration.sql`, 'utf8')));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_F), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_F), 'o RLS das 3 novas é corpo pinado');
});

test('B23b (D-PROD-203): o mesmo arquivo com DDL em tabela antiga (coluna em Produto, CHECK na CADCATEGORIA, UNIQUE em SuplementacaoEvento, DML de semente) ou com o RLS citando tabela antiga é recusado (a allowlist EXPAND não afrouxou)', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_F}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_F, sql: s }], { manifesto: { [NOME_F]: sha256(s) } });
  for (const [ruim, codigo] of [
    ['ALTER TABLE "Produto" ADD COLUMN "formulacao_id" VARCHAR(64) NOT NULL;', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "CADCATEGORIA" ADD CONSTRAINT "x_check" CHECK ("nome" <> \'\');', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "SuplementacaoEvento"("cliente_id", "empresa_id");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['INSERT INTO "CADFORMULACAO" ("id") VALUES (\'x\');', 'SQL_NAO_RECONHECIDO'],
    ['UPDATE "SuplementacaoEvento" SET "dados" = \'{}\';', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const doAntiga = comManifesto(trocar(sql, "ARRAY['CADFORMULACAO', 'CADFORMULACAOINGREDIENTE', 'CADFORMULACAOREGRA']", "ARRAY['CADFORMULACAO', 'CADFORMULACAOINGREDIENTE', 'CADFORMULACAOREGRA', 'Produto']"));
  assert.deepEqual(codigos(doAntiga), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // Byte a byte: o mesmo SQL com um espaço a mais só diverge no checksum.
  assert.deepEqual(classificarMigrations([{ nome: NOME_F, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B23k (D-PROD-203/D-PROD-202): ordem de produção no dia da D-PROD-203 — alvo com as 54 da main concluídas (por último as linhas de produto e de máquina, D-PROD-202, 2026-11-14 22:57:20 UTC): o histórico confere, a única pendente é a das Formulações, nenhum CONTRACT a autorizar; checksum diferente do arquivo é divergência; depois dela, 55 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-203 as Formulações eram a pasta de nome mais recente; a Leitura de cocho (D-PROD-205,
  // `20261115100000_leitura_cocho`, ver B24k), a faixa de tolerância (D-PROD-206,
  // `20261115200000_formulacao_faixa_tolerancia`, ver B25k) e a mão de obra e o serviço (D-PROD-207,
  // `20261115900000_atividade_mao_obra_servico`, ver B26k) vieram depois dela, em releases seguintes: 55 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_F);
  assert.equal(locais.length, 55);
  for (const n of [NOME_LC, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_F), 'na época, as Formulações eram a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 53 de B22k, na ordem em que foram concluídas (por último a Atividade cabeçalho, D-PROD-200), e depois
  // as linhas de produto e de máquina (D-PROD-202), concluídas antes das Formulações.
  const fora = [NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 54);
  assert.deepEqual(linhas.slice(-2).map((l) => l.migration_name), [NOME_V, NOME_L]);
  assert.equal(linhas.at(-1).checksum, 'e374c81d448711894a19825e319ed0d760128c9b77a02953647e4cf7a09a5489');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_F], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  // O caminho B registra o checksum = SHA-256 do arquivo; qualquer outro valor é divergência.
  const linhaF = (checksum, extra = {}) => ({ migration_name: NOME_F, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_L], MIGRATIONS_APROVADAS[NOME_V], 'manual', DO_F]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaF(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  // Registro aberto (finished_at nulo) é aplicação parcial: recusa.
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaF(MIGRATIONS_APROVADAS[NOME_F], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  // Depois da aplicação (as Formulações concluídas por último): 55, nada pendente, nada a autorizar.
  const depois = [...linhas, linhaF(MIGRATIONS_APROVADAS[NOME_F])];
  assert.equal(depois.length, 55);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B24a (D-PROD-205): a Leitura de cocho classificada SOZINHA, como na release: ok, EXPAND puro, exatamente a tabela nova, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados', () => {
  const c = classificarMigrations([ler(NOME_LC)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, NOVAS_LC);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_LC], sha256(readFileSync(`backend/prisma/migrations/${NOME_LC}/migration.sql`, 'utf8')));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_LC), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_LC), 'o RLS da nova é corpo pinado');
});

test('B24b (D-PROD-205): o mesmo arquivo com DDL em tabela antiga (coluna em PontoSuplementacao, CHECK em Empresa, UNIQUE em SuplementacaoEvento, DML de semente) ou com o RLS citando tabela antiga é recusado (a allowlist EXPAND não afrouxou)', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_LC}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_LC, sql: s }], { manifesto: { [NOME_LC]: sha256(s) } });
  for (const [ruim, codigo] of [
    ['ALTER TABLE "PontoSuplementacao" ADD COLUMN "ultima_leitura" VARCHAR(16) NOT NULL;', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "Empresa" ADD CONSTRAINT "x_check" CHECK ("nome" <> \'\');', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "SuplementacaoEvento"("cliente_id", "empresa_id");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['INSERT INTO "LEITURACOCHO" ("id") VALUES (\'x\');', 'SQL_NAO_RECONHECIDO'],
    ['UPDATE "PontoSuplementacao" SET "status" = \'Ativo\';', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const doAntiga = comManifesto(trocar(sql, "ARRAY['LEITURACOCHO']", "ARRAY['LEITURACOCHO', 'PontoSuplementacao']"));
  assert.deepEqual(codigos(doAntiga), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // Byte a byte: o mesmo SQL com um espaço a mais só diverge no checksum.
  assert.deepEqual(classificarMigrations([{ nome: NOME_LC, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B24k (D-PROD-205/D-PROD-203): ordem de produção no dia da D-PROD-205 — alvo com as 55 da main concluídas (por último as Formulações, D-PROD-203, 2026-11-14 23:41:42 UTC): o histórico confere, a única pendente é a da Leitura de cocho, nenhum CONTRACT a autorizar; checksum diferente do arquivo é divergência; depois dela, 56 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-205 a Leitura de cocho era a pasta de nome mais recente; a faixa de tolerância (D-PROD-206,
  // `20261115200000_formulacao_faixa_tolerancia`, ver B25k) e a mão de obra e o serviço (D-PROD-207,
  // `20261115900000_atividade_mao_obra_servico`, ver B26k) vieram depois dela, em releases seguintes: 56 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_LC);
  assert.equal(locais.length, 56);
  for (const n of [NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_LC), 'na época, a Leitura de cocho era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 54 de B23k, na ordem em que foram concluídas, e depois as Formulações (D-PROD-203).
  const fora = [NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 55);
  assert.deepEqual(linhas.slice(-2).map((l) => l.migration_name), [NOME_L, NOME_F]);
  assert.equal(linhas.at(-1).checksum, '96f3f3641815960335ddd5321896258a4114a42f62f46448ae53a35907784524');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_LC], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  // O caminho B registra o checksum = SHA-256 do arquivo; qualquer outro valor é divergência.
  const linhaLC = (checksum, extra = {}) => ({ migration_name: NOME_LC, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_F], MIGRATIONS_APROVADAS[NOME_L], 'manual', DO_LC]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaLC(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  // Registro aberto (finished_at nulo) é aplicação parcial: recusa.
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaLC(MIGRATIONS_APROVADAS[NOME_LC], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  // Depois da aplicação (a Leitura de cocho concluída por último): 56, nada pendente, nada a autorizar.
  const depois = [...linhas, linhaLC(MIGRATIONS_APROVADAS[NOME_LC])];
  assert.equal(depois.length, 56);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B25a (D-PROD-206): a faixa de tolerância classificada SOZINHA, como na release: ok, EXPAND puro, só a coluna anulável CADFORMULACAO.faixa_tolerancia_percentual, nenhum CONTRACT', () => {
  const c = classificarMigrations([ler(NOME_FT)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, ['CADFORMULACAO.faixa_tolerancia_percentual']);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_FT], sha256(readFileSync(`backend/prisma/migrations/${NOME_FT}/migration.sql`, 'utf8')));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_FT), false, 'EXPAND: sem entrada CONTRACT');
});

test('B25b (D-PROD-206): o mesmo ADD COLUMN com NOT NULL ou DEFAULT volátil, um CHECK ou um ALTER COLUMN na tabela antiga é recusado (a allowlist EXPAND não afrouxou)', () => {
  for (const ruim of [
    'ALTER TABLE "CADFORMULACAO" ADD COLUMN "faixa_tolerancia_percentual" DECIMAL(5,2) NOT NULL',
    'ALTER TABLE "CADFORMULACAO" ADD COLUMN "faixa_tolerancia_percentual" DECIMAL(5,2) DEFAULT random()',
    'ALTER TABLE "CADFORMULACAO" ADD CONSTRAINT "x_check" CHECK ("faixa_tolerancia_percentual" > 0)',
    'ALTER TABLE "CADFORMULACAO" ALTER COLUMN "faixa_tolerancia_percentual" SET NOT NULL',
  ]) {
    const c = classificarMigrations([{ nome: NOME_FT, sql: `${ruim};\n` }]);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const so = classificarMigrations([{ nome: NOME_FT, sql: 'ALTER TABLE "CADFORMULACAO" ADD COLUMN "faixa_tolerancia_percentual" DECIMAL(5,2);\n' }]);
  assert.deepEqual(so.violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B25k (D-PROD-206/D-PROD-205): ordem de produção hoje — alvo com as 56 da main concluídas (por último a Leitura de cocho, D-PROD-205, 2026-11-15 15:20:55 UTC): o histórico confere, a única pendente é a faixa de tolerância, nenhum CONTRACT a autorizar; checksum diferente do arquivo é divergência; depois dela, 57 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-206 a faixa de tolerância era a pasta de nome mais recente; a mão de obra e o serviço (D-PROD-207,
  // `20261115900000_atividade_mao_obra_servico`, ver B26k) vieram depois dela, na release seguinte: 57 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_FT);
  assert.equal(locais.length, 57);
  for (const n of [NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_FT), 'na época, a faixa de tolerância era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 55 de B24k, na ordem em que foram concluídas, e depois a Leitura de cocho (D-PROD-205).
  const fora = [NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 56);
  assert.deepEqual(linhas.slice(-2).map((l) => l.migration_name), [NOME_F, NOME_LC]);
  assert.equal(linhas.at(-1).checksum, 'f31cb0b8dace187b3b7bc76d6b989c0b6f2f0cd96c623834efcd23c0a9bcd1a1');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_FT], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaFT = (checksum, extra = {}) => ({ migration_name: NOME_FT, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_LC], MIGRATIONS_APROVADAS[NOME_PO], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaFT(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaFT(MIGRATIONS_APROVADAS[NOME_FT], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaFT(MIGRATIONS_APROVADAS[NOME_FT])];
  assert.equal(depois.length, 57);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B26a (D-PROD-207): a mão de obra e o serviço classificados SOZINHOS, como na release (a D-PROD-202, a D-PROD-203, a D-PROD-205 e a D-PROD-206 já estão em produção): EXPAND puro, só as 4 tabelas novas, nenhuma coluna em tabela antiga, DO de RLS pinado citando só as novas; --contract é inesperado; o que tocaria AtividadeApontamento, Fornecedor, UnidadeMedida, CentroCusto ou Usuario é recusado', () => {
  const m = ler(NOME_MO);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.deepEqual(c.tabelas_novas, NOVAS_MO);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  // O arquivo é o auditado, byte a byte; EXPAND não tem entrada CONTRACT; o número da decisão fica fora do arquivo.
  assert.equal(sha256(m.sql), '79f139a0ea5b55253db522f00af78dd4e252529ee259da59ada7b4932dad0725');
  assert.equal(MIGRATIONS_APROVADAS[NOME_MO], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_MO), false, 'EXPAND: sem entrada CONTRACT');
  assert.doesNotMatch(m.sql, /D-PROD-\d+/);
  assert.ok(DO_RLS_APROVADOS.includes(DO_MO));
  assert.notEqual(DO_MO, DO_L, 'lista nova, hash novo');
  assert.notEqual(DO_MO, DO_F, 'lista nova, hash novo');
  assert.notEqual(DO_MO, DO_LC, 'lista nova, hash novo');
  // Release EXPAND: sem --contract passa; qualquer --contract (inclusive o número desta decisão e o da anterior) é inesperado.
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_MO], classificacao: c, autorizacao: undefined }), { ok: true, codigo: null });
  for (const autorizacao of ['D-PROD-207', 'D-PROD-206', 'D-PROD-205', 'D-PROD-203', 'D-PROD-202', '']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_MO], classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_INESPERADO' }, autorizacao);
  }
  assert.equal(envDoDeployMigrate({ env: { PATH: '/bin' }, classificacao: c, autorizacao: 'D-PROD-207' }).MIGRATION_CONTRACT_AUTORIZADO, undefined);
  // As tabelas que as FKs novas referenciam são ANTIGAS nesta release: nenhuma coluna, CHECK, UNIQUE, ALTER COLUMN ou
  // DML nelas cabe no EXPAND — nem a coluna anulável que a allowlist aceitaria (esta migration não tem nenhuma).
  const casos = {
    'ALTER TABLE "AtividadeApontamento" ADD CONSTRAINT "AtividadeApontamento_mao_obra_check" CHECK ("sequencia" >= 1);': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "AtividadeApontamento" ADD COLUMN "custo_mao_obra_total" DECIMAL(14,4) NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Fornecedor" ADD COLUMN "prestador" BOOLEAN DEFAULT false;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "UnidadeMedida" ALTER COLUMN "sigla" TYPE VARCHAR(64);': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "Fornecedor_cliente_id_empresa_id_id_key" ON "Fornecedor"("cliente_id", "empresa_id", "id");': 'UNIQUE_EM_TABELA_ANTIGA',
    'ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_funcionario_fkey" FOREIGN KEY ("cliente_id", "id") REFERENCES "Funcionario"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;': 'ALTER_EM_TABELA_ANTIGA',
    'INSERT INTO "Funcionario" SELECT * FROM "Usuario";': 'SQL_NAO_RECONHECIDO',
    'DELETE FROM "AtividadeApontamento";': 'SQL_NAO_RECONHECIDO',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const r = classificar(`${m.sql}\n${ddl}\n`);
    assert.equal(r.expand, false, ddl);
    assert.deepEqual(r.violacoes.map((v) => v.codigo), [codigo], ddl);
  }
  // Nas tabelas novas, um CHECK a mais continua aceito (endurecer o domínio depois exige novo pin).
  assert.deepEqual(classificar(`${m.sql}\nALTER TABLE "AtividadeApontamentoServico" ADD CONSTRAINT "AtividadeApontamentoServico_ordem_check" CHECK ("ordem" <= 200);\n`).violacoes, []);
  // O bloco DO pinado não pode citar tabela antiga: incluir 'AtividadeApontamento' na lista muda o hash e cita tabela antiga.
  const doComAntiga = trocar(m.sql, "ARRAY['Funcionario',", "ARRAY['AtividadeApontamento','Funcionario',");
  assert.deepEqual(codigos(classificar(doComAntiga)), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // Sem uma das 4 novas na lista, o corpo muda e o hash não confere (a lista é a auditada).
  const doSemUma = trocar(m.sql, ",'AtividadeApontamentoServico'];", '];');
  assert.deepEqual(codigos(classificar(doSemUma)), ['DO_NAO_RECONHECIDO']);
  // 1 byte a mais no arquivo pinado → checksum divergente; sem a entrada no manifesto → não aprovada.
  assert.deepEqual(classificarMigrations([{ ...m, sql: `${m.sql}\n` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
  const semEntrada = Object.fromEntries(Object.entries(MIGRATIONS_APROVADAS).filter(([n]) => n !== NOME_MO));
  assert.deepEqual(classificarMigrations([m], { manifesto: semEntrada }).violacoes.map((v) => v.codigo), ['MIGRATION_NAO_APROVADA']);
  // Sem o hash do DO na allowlist, o mesmo arquivo é recusado (o pin do DO é desta decisão, não herdado da D-PROD-202).
  const semDo = DO_RLS_APROVADOS.filter((h) => h !== DO_MO);
  assert.equal(semDo.length, DO_RLS_APROVADOS.length - 1);
  assert.deepEqual(codigos(classificarMigrations([m], { doAprovados: semDo })), ['DO_NAO_RECONHECIDO']);
  // Nenhum ponto e vírgula dentro de CHECK (o classificador corta por ';'): 8 CHECKs, cada um inteiro numa instrução própria.
  const comCheck = m.sql.replace(/--[^\n]*/g, '').split(';').filter((st) => / ADD CONSTRAINT "[^"]+" CHECK \(/.test(st));
  assert.equal(comCheck.length, 8);
  for (const st of comCheck) assert.match(st.trim(), /^ALTER TABLE "(Funcionario|Servico|AtividadeApontamentoMaoObra|AtividadeApontamentoServico)" ADD CONSTRAINT "[A-Za-z_]+_check" CHECK \(.*\)$/s);
  // Toda FK nova sai de uma tabela NOVA (o ALTER é na nova) e é RESTRICT: 17 FKs, nenhuma CASCADE nem SET NULL.
  const fks = m.sql.replace(/--[^\n]*/g, '').split(';').filter((st) => / FOREIGN KEY /.test(st)).map((st) => st.trim());
  assert.equal(fks.length, 17);
  for (const st of fks) {
    assert.match(st, /^ALTER TABLE "(Funcionario|Servico|AtividadeApontamentoMaoObra|AtividadeApontamentoServico)" ADD CONSTRAINT /, st);
    assert.match(st, /ON DELETE RESTRICT ON UPDATE CASCADE$/, st);
  }
});

test('B26b (D-PROD-207): runner real sobre a release da mão de obra e do serviço — análise local EXPAND sem rótulo CONTRACT, com as 4 tabelas e nenhuma coluna em tabela antiga; --contract é CONTRACT_INESPERADO; verificar o alvo não pede --contract e segue para a conexão; nunca imprime URL', () => {
  // main = pasta sem NOME_MO (já com a D-PROD-202, a D-PROD-203, a D-PROD-205 e a D-PROD-206), HEAD = main + NOME_MO.
  const repo = repoDaReleaseContract(NOME_MO);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    assert.ok(analise.stdout.includes('premerge-migrate: ANÁLISE LOCAL OK — alvo remoto NÃO verificado'), analise.stdout);
    assert.doesNotMatch(analise.stdout, /CONTRACT D-PROD/);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'EXPAND');
    assert.equal(json.expand, true);
    assert.deepEqual(json.migrations_novas, [NOME_MO]);
    assert.deepEqual(json.contract, []);
    assert.deepEqual(json.tabelas_novas, NOVAS_MO);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    for (const r of [run(SEM_ALVO, '--contract', 'D-PROD-207'), run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-202')]) {
      assert.equal(r.status, 3, r.stderr);
      assert.match(r.stderr, /RECUSADO CONTRACT_INESPERADO/);
      semSegredo(r);
    }
    const semConfig = run(SEM_ALVO, '--aplicar');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    // Sem CONTRACT a barreira de autorização não existe: o runner segue para a conexão (aqui inalcançável: recusa fechada, sem URL).
    const verificar = run(COM_ALVO, '--verificar-alvo');
    assert.equal(verificar.status, 3);
    assert.doesNotMatch(verificar.stderr, /CONTRACT_/);
    assert.match(verificar.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(verificar);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B26k (D-PROD-207/D-PROD-206): ordem de produção no dia da D-PROD-207 — alvo com as 57 da main concluídas (por último a faixa de tolerância, D-PROD-206, 2026-11-15 17:27:54 UTC): o histórico confere, a única pendente é a D-PROD-207, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 58 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-207 a mão de obra e o serviço eram a pasta de nome mais recente; o ajuste (D-PROD-208,
  // `20261116000000_mao_obra_parceiro`, ver B27m) veio depois dela, na release seguinte: 58 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_MO);
  assert.equal(locais.length, 58);
  for (const n of [NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_MO), 'na época, a mão de obra e o serviço eram a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 57 sem a D-PROD-207, na ordem em que foram concluídas (como em B25k): as 53 de B22k, as linhas de
  // produto e de máquina (D-PROD-202), as Formulações (D-PROD-203), a Leitura de cocho (D-PROD-205) e, por último, a
  // faixa de tolerância (D-PROD-206).
  const fora = [NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 57);
  assert.deepEqual(linhas.slice(-4).map((l) => l.migration_name), [NOME_L, NOME_F, NOME_LC, NOME_FT]);
  // A anterior concluída com o checksum do arquivo (o mesmo que o preflight do runbook confere).
  assert.equal(linhas.find((l) => l.migration_name === NOME_FT).checksum, 'bb8be379c241341e1ba45a7d7da8258aef77d5f4e089db302c8d655608d58e4c');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_MO], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  // O caminho B registra o checksum = SHA-256 do arquivo; qualquer outro valor é divergência, não "aplicada".
  const linhaMO = (checksum, extra = {}) => ({ migration_name: NOME_MO, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_FT], MIGRATIONS_APROVADAS[NOME_LC], MIGRATIONS_APROVADAS[NOME_F], 'manual', DO_MO]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaMO(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  // Registro aberto (finished_at nulo) é aplicação parcial: recusa.
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaMO(MIGRATIONS_APROVADAS[NOME_MO], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  // Depois da aplicação (a D-PROD-207 concluída por último): 58, nada pendente, nada a autorizar.
  const depois = [...linhas, linhaMO(MIGRATIONS_APROVADAS[NOME_MO])];
  assert.equal(depois.length, 58);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B27a (D-PROD-208): o ajuste da Fatia 4 classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND, Funcionario removida e o descritor com a coluna, a FK e o índice que saem, as 6 colunas e as 3 constraints que entram; nenhuma conversão', () => {
  const c = classificarMigrations([ler(NOME_PP)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_PP]);
  // O arquivo é o auditado, byte a byte; o número da decisão fica fora do migration.sql.
  assert.equal(sha256(SQL_PP), '65a8a4eb8abc7b44e24d3121605a375fee34ea88968bffe875c53b30e9cf9dd0');
  assert.equal(MIGRATIONS_APROVADAS[NOME_PP], sha256(SQL_PP));
  assert.doesNotMatch(SQL_PP, /D-PROD-\d+/);
  // Nenhum bloco DO além da guarda: não há tabela nova, então não há RLS novo a pinar.
  assert.equal((SQL_PP.replace(/--[^\n]*/g, '').match(/DO\s+\$\$/g) ?? []).length, 1);
});

test('B27b (D-PROD-208): a entrada é congelada e o conteúdo pinado é o do arquivo — guarda, o DROP de Funcionario no fim (drop_no_fim), os 2 literais, as 12 instruções em tabela antiga na ordem, nenhuma conversão; a guarda trava as 2 tabelas antes de conferir que estão vazias; o resto é só o índice pelo cliente; o DROP é a última instrução', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_PP];
  assert.ok(NOME_PP in MIGRATIONS_APROVADAS);
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-208');
  assert.equal(k.guarda_sha256, '9ec960b559bb4173342ed76302c828b04b207f07381f5f39b74aea606751d387');
  assert.deepEqual(k.drop, ['Funcionario']);
  assert.equal(k.drop_no_fim, true);
  assert.equal(k.conversao, undefined);
  assert.deepEqual(k.literais_guarda, ['AtividadeApontamentoMaoObra', 'Fornecedor']);
  assert.deepEqual(k.alter_antigas, ALTER_PP);
  assert.ok(k.alter_antigas.every((a) => !a.includes(';') && a === a.replace(/\s+/g, ' ').trim()), 'texto normalizado, sem o ";"');
  const semComent = SQL_PP.replace(/--[^\n]*/g, '');
  // A guarda é a PRIMEIRA instrução (único bloco DO); o DROP é a ÚLTIMA; entre os dois, as 12 pinadas e o índice.
  assert.ok(semComent.trimStart().startsWith('DO $$'));
  assert.ok(semComent.trimEnd().endsWith(DROP_PP));
  const corpo = semComent.match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  assert.equal(sha256(corpo), k.guarda_sha256);
  const depois = semComent.slice(semComent.indexOf('END $$;') + 'END $$;'.length).split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(depois, [...ALTER_PP, INDICE_PP.slice(0, -1), DROP_PP.slice(0, -1)]);
  for (const st of [...ALTER_PP, INDICE_PP, DROP_PP]) assert.equal(SQL_PP.split(st.endsWith(';') ? st : `${st};`).length, 2, st.slice(0, 60));
  // A guarda só cita a removida e as 2 antigas tocadas; trava as 2 em ACCESS EXCLUSIVE ANTES de conferir as linhas.
  const citadas = [...new Set([...corpo.matchAll(/'([A-Z][A-Za-z]+)'|public\."([A-Za-z]+)"/g)].map((x) => x[1] ?? x[2]))].sort();
  assert.deepEqual(citadas, ['AtividadeApontamentoMaoObra', 'Fornecedor', 'Funcionario']);
  assert.ok(corpo.startsWith("BEGIN PERFORM set_config('lock_timeout', '5s', true); PERFORM set_config('statement_timeout', '120s', true); PERFORM pg_advisory_xact_lock(72707369);"));
  const trava = corpo.indexOf('LOCK TABLE public."Funcionario", public."AtividadeApontamentoMaoObra" IN ACCESS EXCLUSIVE MODE;');
  const vazia1 = corpo.indexOf('IF EXISTS (SELECT 1 FROM public."Funcionario") THEN');
  const vazia2 = corpo.indexOf('IF EXISTS (SELECT 1 FROM public."AtividadeApontamentoMaoObra") THEN');
  assert.ok(trava > 0 && vazia1 > trava && vazia2 > trava, 'a trava vem antes das conferências de conteúdo');
  // Nada de CASCADE, IF EXISTS, SET NULL, NOT VALID, DEFAULT ou DML fora da guarda.
  const semGuarda = semComent.slice(semComent.indexOf('END $$;'));
  assert.doesNotMatch(semGuarda, /DROP [^;]*CASCADE|IF EXISTS|ON DELETE (CASCADE|SET NULL)|NOT VALID|\bDEFAULT\b|\bINSERT\b|\bUPDATE "|\bDELETE FROM\b|\bTRUNCATE\b/);
});

test('B27c (D-PROD-208): as 12 instruções são EXATAMENTE as do contrato, na ordem — CASCADE, IF EXISTS, DEFAULT na coluna NOT NULL, coluna anulável, outro tipo, CHECK mais largo, FK SET NULL, NOT VALID, uma faltando, trocada de ordem ou outra tabela → CONTRACT_ALTER_FORA_DO_CONTRATO', () => {
  const casos = {
    dropFkCascade: [trocar(SQL_PP, `"AtividadeApontamentoMaoObra_funcionario_fkey";`, `"AtividadeApontamentoMaoObra_funcionario_fkey" CASCADE;`), 0],
    dropIndexIfExists: [trocar(SQL_PP, 'DROP INDEX "AtividadeApontamentoMaoObra_cliente_id_empresa_id_funcionar_idx";', 'DROP INDEX IF EXISTS "AtividadeApontamentoMaoObra_cliente_id_empresa_id_funcionar_idx";'), 1],
    dropColunaCascade: [trocar(SQL_PP, 'DROP COLUMN "funcionario_id";', 'DROP COLUMN "funcionario_id" CASCADE;'), 2],
    parceiroComDefault: [trocar(SQL_PP, '"parceiro_id" VARCHAR(64) NOT NULL;', `"parceiro_id" VARCHAR(64) NOT NULL DEFAULT 'x';`), 3],
    parceiroAnulavel: [trocar(SQL_PP, '"parceiro_id" VARCHAR(64) NOT NULL;', '"parceiro_id" VARCHAR(64);'), 3],
    origemOutroTipo: [trocar(SQL_PP, '"origem" VARCHAR(12) NOT NULL;', '"origem" TEXT NOT NULL;'), 4],
    custoOutroTipo: [trocar(SQL_PP, '"funcionario_custo_hora" DECIMAL(14,4);', '"funcionario_custo_hora" DECIMAL(18,4);'), 7],
    checkMaisLargo: [trocar(SQL_PP, "IN ('MENSALISTA', 'DIARISTA', 'TAREFEIRO')", "IN ('MENSALISTA', 'DIARISTA', 'TAREFEIRO', 'CLT')"), 9],
    origemMaisLarga: [trocar(SQL_PP, "IN ('FUNCIONARIO', 'TERCEIRO')", "IN ('FUNCIONARIO', 'TERCEIRO', 'OUTRO')"), 10],
    fkSetNull: [trocar(SQL_PP, 'REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT', 'REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE SET NULL'), 11],
    fkSemTenant: [trocar(SQL_PP, 'FOREIGN KEY ("cliente_id", "parceiro_id") REFERENCES "Fornecedor"("cliente_id", "id")', 'FOREIGN KEY ("parceiro_id") REFERENCES "Fornecedor"("id")'), 11],
    fkNotValid: [trocar(SQL_PP, 'ON DELETE RESTRICT ON UPDATE CASCADE;', 'ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;'), 11],
    semDropColuna: [trocar(SQL_PP, 'ALTER TABLE "AtividadeApontamentoMaoObra" DROP COLUMN "funcionario_id";\n', ''), 2],
    ordemTrocada: [trocar(SQL_PP, 'ALTER TABLE "AtividadeApontamentoMaoObra" ADD COLUMN "parceiro_id" VARCHAR(64) NOT NULL;\nALTER TABLE "AtividadeApontamentoMaoObra" ADD COLUMN "origem" VARCHAR(12) NOT NULL;',
      'ALTER TABLE "AtividadeApontamentoMaoObra" ADD COLUMN "origem" VARCHAR(12) NOT NULL;\nALTER TABLE "AtividadeApontamentoMaoObra" ADD COLUMN "parceiro_id" VARCHAR(64) NOT NULL;'), 3],
    outraTabela: [trocar(SQL_PP, 'ALTER TABLE "Fornecedor" ADD COLUMN "funcionario_cargo" VARCHAR(120);', 'ALTER TABLE "Usuario" ADD COLUMN "funcionario_cargo" VARCHAR(120);'), 6],
    instrucaoAMais: [trocar(SQL_PP, '-- DropForeignKey\n', '-- DropForeignKey\nALTER TABLE "Fornecedor" ADD COLUMN "matricula" VARCHAR(20);\n'), 0],
  };
  for (const [caso, [sql, posicao]] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_PP, caso);
    const c = classificarContractPP(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, new RegExp(`^posição ${posicao}: `), `${caso}: ${c.violacoes[0].detalhe}`);
  }
  // As instruções pinadas só existem como texto de uma entrada: no caminho EXPAND (outra migration qualquer), o NOT NULL,
  // o DROP, o CHECK e a FK para tabela antiga são recusados.
  for (const a of [ALTER_PP[0], ALTER_PP[2], ALTER_PP[3], CHECK_FORNECEDOR_PP, CHECK_ORIGEM_PP, FK_PP]) {
    assert.equal(classificar(`${BASE}${a};\n`).ok, false, a.slice(0, 60));
  }
});

test('B27d (D-PROD-208): o DROP de Funcionario é a ÚLTIMA instrução, exatamente o do contrato — logo depois da guarda (formato de sempre), antes do índice, CASCADE, IF EXISTS, outra tabela, faltando ou qualquer instrução depois dele → CONTRACT_DROP_FORA_DO_CONTRATO', () => {
  const semDrop = trocar(SQL_PP, `-- DropTable (vazia, conferida pela guarda)\n${DROP_PP}\n`, '');
  const casos = {
    logoDepoisDaGuarda: trocar(semDrop, 'END $$;\n', `END $$;\n${DROP_PP}\n`),
    antesDoIndice: trocar(semDrop, `-- CreateIndex\n${INDICE_PP}`, `${DROP_PP}\n${INDICE_PP}`),
    cascade: trocar(SQL_PP, DROP_PP, 'DROP TABLE "Funcionario" CASCADE;'),
    ifExists: trocar(SQL_PP, DROP_PP, 'DROP TABLE IF EXISTS "Funcionario";'),
    outraTabela: trocar(SQL_PP, DROP_PP, 'DROP TABLE "Servico";'),
    faltando: semDrop,
    selectDepois: `${SQL_PP}\nSELECT 1;\n`,
    outroDropDepois: `${SQL_PP}\nDROP TABLE "Servico";\n`,
    insertDepois: `${SQL_PP}\nINSERT INTO "Fornecedor" ("id") VALUES ('x');\n`,
  };
  for (const [caso, sql] of Object.entries(casos)) {
    const c = classificarContractPP(sql);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes('CONTRACT_DROP_FORA_DO_CONTRATO') || codigos(c).includes('CONTRACT_ALTER_FORA_DO_CONTRATO'), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  // Os casos de cauda (o arquivo até o índice está intacto) caem exatamente no DROP.
  for (const caso of ['cascade', 'ifExists', 'outraTabela', 'selectDepois', 'outroDropDepois', 'insertDepois', 'antesDoIndice']) {
    const c = classificarContractPP(casos[caso]);
    assert.deepEqual(codigos(c), ['CONTRACT_DROP_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, /^posição 0: esperado DROP TABLE "Funcionario" encontrado/, caso);
  }
  // Comentário e linha em branco depois do DROP não são instrução.
  assert.deepEqual(classificarContractPP(`${SQL_PP}\n-- fim\n\n`).violacoes, []);
  // Sem `drop_no_fim` (o formato de sempre) a mesma entrada exige o DROP logo depois da guarda: o arquivo real não casa.
  const { drop_no_fim: _, ...semCauda } = MIGRATIONS_CONTRACT_APROVADAS[NOME_PP];
  const r = classificarContractPP(SQL_PP, { contratos: { [NOME_PP]: semCauda } });
  assert.deepEqual(codigos(r), ['CONTRACT_DROP_FORA_DO_CONTRATO']);
  assert.match(r.violacoes[0].detalhe, /^posição 0: esperado DROP TABLE "Funcionario"/);
});

test('B27e (D-PROD-208): o resto (entre as 12 e o DROP) é EXPAND — DML, DROP, UNIQUE, CHECK, NOT NULL e FK em tabela antiga recusados como sempre; um índice não-único a mais é aceito', () => {
  const noResto = (ddl) => trocar(SQL_PP, `-- CreateIndex\n${INDICE_PP}`, `-- CreateIndex\n${INDICE_PP}\n${ddl}`);
  const casos = {
    'DELETE FROM "Funcionario";': 'SQL_NAO_RECONHECIDO',
    'UPDATE "Fornecedor" SET "funcionario_tipo" = \'DIARISTA\';': 'SQL_NAO_RECONHECIDO',
    'INSERT INTO "Fornecedor" ("id") VALUES (\'x\');': 'SQL_NAO_RECONHECIDO',
    'TRUNCATE "AtividadeApontamentoMaoObra";': 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "Servico";': 'SQL_NAO_RECONHECIDO',
    'ALTER TABLE "Fornecedor" ADD COLUMN "funcionario_matricula" VARCHAR(20) NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Fornecedor" ADD CONSTRAINT "Fornecedor_x_check" CHECK ("nome" <> \'\');': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "AtividadeApontamentoMaoObra" ALTER COLUMN "origem" DROP NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "Fornecedor_x_key" ON "Fornecedor"("cliente_id", "funcionario_cargo");': 'UNIQUE_EM_TABELA_ANTIGA',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const c = classificarContractPP(noResto(ddl));
    assert.deepEqual(codigos(c), [codigo], ddl.slice(0, 60));
    assert.deepEqual(c.contract, [CONTRACT_PP]);
  }
  const ok = classificarContractPP(noResto('CREATE INDEX "Fornecedor_cliente_id_funcionario_tipo_idx" ON "Fornecedor"("cliente_id", "funcionario_tipo");'));
  assert.deepEqual(ok.violacoes, []);
});

test('B27f (D-PROD-208): a guarda é a PRIMEIRA instrução e tem o hash pinado — sem a trava, trava fraca, trava de uma só, sem tempo limite ou trava consultiva, sem conferir uma das tabelas vazias ou o formato da Fatia 4 → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE; citando outra tabela ou sem um literal → DO_EM_TABELA_ANTIGA', () => {
  for (const [de, para] of [
    ['  LOCK TABLE public."Funcionario", public."AtividadeApontamentoMaoObra" IN ACCESS EXCLUSIVE MODE;\n', ''],
    ['IN ACCESS EXCLUSIVE MODE;', 'IN SHARE MODE;'],
    ['LOCK TABLE public."Funcionario", public."AtividadeApontamentoMaoObra"', 'LOCK TABLE public."Funcionario"'],
    ["PERFORM set_config('lock_timeout', '5s', true);", "PERFORM set_config('lock_timeout', '0', true);"],
    ["PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '0', true);"],
    ['PERFORM pg_advisory_xact_lock(72707369);', 'PERFORM pg_advisory_xact_lock(1);'],
    ['IF EXISTS (SELECT 1 FROM public."Funcionario") THEN', 'IF false THEN'],
    ['IF EXISTS (SELECT 1 FROM public."AtividadeApontamentoMaoObra") THEN', 'IF false THEN'],
    ["AND column_name = 'funcionario_id')", "AND column_name = 'parceiro_id')"],
    [", 'funcionario_custo_diaria')) THEN", ')) THEN'],
  ]) {
    assert.deepEqual(codigos(classificarContractPP(trocar(SQL_PP, de, para))), ['CONTRACT_GUARDA_NAO_RECONHECIDA'], de);
  }
  const inicio = SQL_PP.indexOf('-- Guarda: falha fechada');
  const fim = SQL_PP.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_PP.slice(0, inicio) + SQL_PP.slice(fim);
  assert.ok(!semGuarda.includes('pg_advisory_xact_lock'));
  assert.deepEqual(codigos(classificarContractPP(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  assert.deepEqual(codigos(classificarContractPP(`CREATE INDEX "x_idx" ON "Fornecedor"("id");\n${SQL_PP}`)), ['CONTRACT_GUARDA_AUSENTE']);
  // Guarda (com hash repinado num contrato sintético) que cita outra tabela: só a removida e os 2 literais.
  const outra = trocar(SQL_PP, `OR to_regclass('public."Fornecedor"') IS NULL THEN`, `OR to_regclass('public."Servico"') IS NULL THEN`);
  const corpo = outra.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  const c = classificarContractPP(outra, { contratos: { [NOME_PP]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_PP], guarda_sha256: sha256(corpo) } } });
  assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(c.violacoes.every((v) => v.detalhe === 'Servico'), JSON.stringify(c.violacoes));
  const semLiteral = { [NOME_PP]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_PP], literais_guarda: ['AtividadeApontamentoMaoObra'] } };
  const s = classificarMigrations([ler(NOME_PP)], { contratos: semLiteral });
  assert.deepEqual(codigos(s), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(s.violacoes.every((v) => v.detalhe === 'Fornecedor'));
  // 1 byte a mais no arquivo pinado → checksum divergente.
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_PP, sql: `${SQL_PP}\n` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B27h (D-PROD-208): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado; sem a entrada, ou só com as sete anteriores, o nome real é recusado; os contratos não se servem entre si', () => {
  const outro = '20261116000001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_PP }], { manifesto: { [outro]: sha256(SQL_PP) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.ok(codigos(c).includes('DO_NAO_RECONHECIDO'));
  assert.ok(codigos(c).includes('ALTER_EM_TABELA_ANTIGA'));
  assert.ok(codigos(c).includes('SQL_NAO_RECONHECIDO'));
  assert.equal(classificarMigrations([ler(NOME_PP)], { contratos: {} }).ok, false);
  const anteriores = Object.fromEntries([NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V].map((n) => [n, MIGRATIONS_CONTRACT_APROVADAS[n]]));
  assert.equal(classificarMigrations([ler(NOME_PP)], { contratos: anteriores }).ok, false);
  for (const cl of [classificarContract, classificarContractT, classificarContractD, classificarContractK, classificarContractG, classificarContractP, classificarContractV]) {
    assert.ok(codigos(cl(SQL_PP)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
  }
  for (const sql of [SQL_C, SQL_T, SQL_D, SQL_K, SQL_G, SQL_P, SQL_V]) assert.ok(codigos(classificarContractPP(sql)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
});

test('B27i (D-PROD-208): conferirReleaseContract — a D-PROD-208 sozinha só com --contract D-PROD-208 exato; junto com outra migration ou com outra CONTRACT é CONTRACT_NAO_ISOLADO; --contract D-PROD-208 sem CONTRACT é inesperado', () => {
  const comPP = classificarMigrations([ler(NOME_PP)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_PP], classificacao: comPP, autorizacao: 'D-PROD-208' }), { ok: true, codigo: null });
  // A decisão que criou a tabela (D-PROD-207) e as CONTRACT anteriores não autorizam esta.
  for (const autorizacao of ['D-PROD-162', 'D-PROD-197', 'D-PROD-200', 'D-PROD-207', '', undefined, null, 'd-prod-208', ' D-PROD-208', 'D-PROD-208 ', 'D-PROD-20', 'D-PROD-2080']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_PP], classificacao: comPP, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  // Junto com a criação da tabela que ela apaga (D-PROD-207): não isolada.
  const comMO = classificarMigrations([ler(NOME_MO), ler(NOME_PP)]);
  assert.deepEqual(comMO.violacoes, []);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_MO, NOME_PP], classificacao: comMO, autorizacao: 'D-PROD-208' }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' });
  for (const lote of [[NOME_V, NOME_PP], [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_PP]]) {
    const c = classificarMigrations(lote.map(ler));
    assert.deepEqual(c.violacoes, []);
    assert.equal(c.contract.length, lote.length);
    for (const autorizacao of ['D-PROD-200', 'D-PROD-208', undefined]) {
      assert.deepEqual(conferirReleaseContract({ nomesNovas: lote, classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, `${lote.length} CONTRACT, ${autorizacao}`);
    }
  }
  const semPP = classificarMigrations([ler(NOME_MO)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_MO], classificacao: semPP, autorizacao: 'D-PROD-208' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B27j (D-PROD-208): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-208 só com a D-PROD-208 sozinha e --contract D-PROD-208; outra decisão ou outra CONTRACT junto não autorizam; nunca herdado', () => {
  const comPP = classificarMigrations([ler(NOME_PP)]);
  const comV = classificarMigrations([ler(NOME_V), ler(NOME_PP)]);
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comPP, autorizacao: 'D-PROD-208' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-208');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado');
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-208' };
  for (const [classificacao, autorizacao] of [[comPP, 'D-PROD-207'], [comPP, 'D-PROD-200'], [comPP, undefined], [comPP, 'd-prod-208'], [comPP, ' D-PROD-208 '], [comV, 'D-PROD-208'], [comV, 'D-PROD-200']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B27k (D-PROD-208): contractsPendentes com as oito CONTRACT locais — produção hoje (as sete anteriores concluídas, a D-PROD-200 por último) deixa só a D-PROD-208 pendente; histórico vazio, as oito; aberta ou revertida continua pendente; todas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO, NOME_PP];
  const PEND = { nome: NOME_PP, decisao: 'D-PROD-208' };
  const producao = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO].map((n) => linha(n));
  assert.deepEqual(contractsPendentes({ locais, linhas: producao }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }).map((p) => p.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200', 'D-PROD-208']);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_PP)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_PP, { finished_at: null })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_PP, { rolled_back_at: new Date() })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_PP), linhas: producao }), []);
});

test('B27l (D-PROD-208): runner real sobre a release do ajuste — análise local declara a tabela, a coluna, a constraint e o índice removidos e as colunas e constraints adicionadas; verificar/aplicar exigem --contract D-PROD-208 exato ANTES de conectar; nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_PP);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    const rotulo = analise.stdout.split('\n').find((l) => l.includes('ANÁLISE LOCAL OK'));
    assert.equal(rotulo, 'premerge-migrate: ANÁLISE LOCAL OK (CONTRACT D-PROD-208: 1 tabela removida, '
      + '1 constraints removidas (AtividadeApontamentoMaoObra.AtividadeApontamentoMaoObra_funcionario_fkey), '
      + '1 índices removidos (AtividadeApontamentoMaoObra_cliente_id_empresa_id_funcionar_idx), '
      + '1 colunas removidas (AtividadeApontamentoMaoObra.funcionario_id), '
      + `6 colunas adicionadas (${CONTRACT_PP.colunas_adicionadas.join(', ')}), `
      + `3 constraints adicionadas (${CONTRACT_PP.constraints_adicionadas.join(', ')})) — alvo remoto NÃO verificado (isto não autoriza aplicar; use --verificar-alvo)`);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    assert.deepEqual(json.migrations_novas, [NOME_PP]);
    assert.deepEqual(json.contract, [CONTRACT_PP]);
    assert.deepEqual(json.tabelas_novas, []);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-208').status, 0);
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-208');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-207'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-200'),
      run(COM_ALVO, '--aplicar', '--contract', 'd-prod-208'), run(COM_ALVO, '--verificar-alvo', '--contract', ' D-PROD-208 '),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-2080'), run(COM_ALVO, '--verificar-alvo', '--contract'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-208');
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-208');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B27m (D-PROD-208/D-PROD-207): ordem de produção no dia da D-PROD-208 — alvo com as 58 da main concluídas (por último a mão de obra e o serviço, D-PROD-207): o histórico confere, a única pendente é a D-PROD-208 e a barreira do CONTRACT a exige; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 59 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-208 o ajuste era a pasta de nome mais recente; o tipo Terceirizado (D-PROD-209,
  // `20261116100000_funcionario_tipo_terceirizado`, ver B28m) veio depois dela, na release seguinte: 59 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_PP);
  assert.equal(locais.length, 59);
  for (const n of [NOME_TT, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_PP), 'na época, o ajuste era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 58 de B26k (depois da D-PROD-207), na ordem em que foram concluídas; por último a D-PROD-207.
  const fora = [NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 58);
  assert.equal(linhas.at(-1).migration_name, NOME_MO);
  // A anterior concluída com o checksum do arquivo (o mesmo que o preflight do runbook confere).
  assert.equal(linhas.at(-1).checksum, '79f139a0ea5b55253db522f00af78dd4e252529ee259da59ada7b4932dad0725');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_PP], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_PP, decisao: 'D-PROD-208' }]);
  const linhaPP = (checksum, extra = {}) => ({ migration_name: NOME_PP, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MO], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_PP].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaPP(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaPP(MIGRATIONS_APROVADAS[NOME_PP], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaPP(MIGRATIONS_APROVADAS[NOME_PP])];
  assert.equal(depois.length, 59);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B28a (D-PROD-209): o tipo Terceirizado classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND, só o CHECK de Fornecedor recriado; nenhuma conversão', () => {
  const c = classificarMigrations([ler(NOME_TT)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_TT]);
  // O arquivo é o auditado, byte a byte; o número da decisão fica fora do migration.sql.
  assert.equal(sha256(SQL_TT), '44dd42d800de7b5db034af1c42e0b0425f18666b5e73d260ed599d95d73adab6');
  assert.equal(MIGRATIONS_APROVADAS[NOME_TT], sha256(SQL_TT));
  assert.doesNotMatch(SQL_TT, /D-PROD-\d+/);
  assert.equal((SQL_TT.replace(/--[^\n]*/g, '').match(/DO\s+\$\$/g) ?? []).length, 1);
  // O CHECK novo é o da D-PROD-208 com UMA troca: TERCEIRIZADO no lugar de TAREFEIRO (o resto não muda).
  assert.equal(CHECK_TT, CHECK_FORNECEDOR_PP.split("'TAREFEIRO'").join("'TERCEIRIZADO'"));
  assert.notEqual(CHECK_TT, CHECK_FORNECEDOR_PP);
  assert.ok(MIGRATIONS_CONTRACT_APROVADAS[NOME_PP].alter_antigas.includes(CHECK_FORNECEDOR_PP));
});

test('B28b (D-PROD-209): a entrada é congelada e o conteúdo pinado é o do arquivo — guarda, nenhum DROP TABLE, os 2 literais, as 2 instruções na ordem, nenhuma conversão nem drop_no_fim; a guarda trava Fornecedor antes de conferir o TAREFEIRO; resto vazio', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_TT];
  assert.ok(NOME_TT in MIGRATIONS_APROVADAS);
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-209');
  assert.equal(k.guarda_sha256, '93612d85d6cc9ec3c39b9586619deedb8db72e5198d1ab64fa3ee9d8e911cca9');
  assert.deepEqual(k.drop, []);
  assert.equal(k.drop_no_fim, undefined);
  assert.equal(k.conversao, undefined);
  assert.deepEqual(k.literais_guarda, ['Fornecedor', 'TAREFEIRO']);
  assert.deepEqual(k.alter_antigas, ALTER_TT);
  assert.ok(k.alter_antigas.every((a) => !a.includes(';') && a === a.replace(/\s+/g, ' ').trim()), 'texto normalizado, sem o ";"');
  const semComent = SQL_TT.replace(/--[^\n]*/g, '');
  assert.ok(semComent.trimStart().startsWith('DO $$'));
  const corpo = semComent.match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  assert.equal(sha256(corpo), k.guarda_sha256);
  const depois = semComent.slice(semComent.indexOf('END $$;') + 'END $$;'.length).split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(depois, ALTER_TT);
  // A guarda só cita Fornecedor e o valor que sai; trava Fornecedor em ACCESS EXCLUSIVE ANTES de conferir as linhas.
  const citadas = [...new Set([...corpo.matchAll(/'([A-Z][A-Za-z]+)'|public\."([A-Za-z]+)"/g)].map((x) => x[1] ?? x[2]))].sort();
  assert.deepEqual(citadas, ['Fornecedor', 'TAREFEIRO']);
  assert.ok(corpo.startsWith("BEGIN PERFORM set_config('lock_timeout', '5s', true); PERFORM set_config('statement_timeout', '120s', true); PERFORM pg_advisory_xact_lock(72707369);"));
  const formato = corpo.indexOf("AND conname = 'Fornecedor_funcionario_check' AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%''TAREFEIRO''%') THEN");
  const trava = corpo.indexOf('LOCK TABLE public."Fornecedor" IN ACCESS EXCLUSIVE MODE;');
  const linhas = corpo.indexOf(`IF EXISTS (SELECT 1 FROM public."Fornecedor" WHERE "funcionario_tipo" = 'TAREFEIRO') THEN`);
  assert.ok(formato > 0 && trava > formato && linhas > trava, 'o formato, depois a trava, depois a conferência de conteúdo');
  const semGuarda = semComent.slice(semComent.indexOf('END $$;'));
  assert.doesNotMatch(semGuarda, /CASCADE|IF EXISTS|NOT VALID|\bDEFAULT\b|\bINSERT\b|\bUPDATE "|\bDELETE FROM\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN|ADD COLUMN/);
});

test('B28c (D-PROD-209): as 2 instruções são EXATAMENTE as do contrato, na ordem — CHECK com TAREFEIRO de volta ou junto, outro valor, NOT VALID, IF EXISTS, CASCADE, outro nome, ordem trocada, uma faltando, outra tabela ou instrução a mais → CONTRACT_ALTER_FORA_DO_CONTRATO', () => {
  const casos = {
    checkAindaTarefeiro: [trocar(SQL_TT, "'DIARISTA', 'TERCEIRIZADO'))", "'DIARISTA', 'TAREFEIRO'))"), 1],
    checkComOsDois: [trocar(SQL_TT, "'DIARISTA', 'TERCEIRIZADO'))", "'DIARISTA', 'TAREFEIRO', 'TERCEIRIZADO'))"), 1],
    outroValor: [trocar(SQL_TT, "'TERCEIRIZADO'", "'TERCEIRO'"), 1],
    semCusto: [trocar(SQL_TT, ' AND ("funcionario_custo_diaria" IS NULL OR "funcionario_custo_diaria" >= 0));', ');'), 1],
    notValid: [trocar(SQL_TT, '"funcionario_custo_diaria" >= 0));', '"funcionario_custo_diaria" >= 0)) NOT VALID;'), 1],
    dropIfExists: [trocar(SQL_TT, 'DROP CONSTRAINT "Fornecedor_funcionario_check";', 'DROP CONSTRAINT IF EXISTS "Fornecedor_funcionario_check";'), 0],
    dropCascade: [trocar(SQL_TT, 'DROP CONSTRAINT "Fornecedor_funcionario_check";', 'DROP CONSTRAINT "Fornecedor_funcionario_check" CASCADE;'), 0],
    outroNome: [trocar(SQL_TT, 'ADD CONSTRAINT "Fornecedor_funcionario_check"', 'ADD CONSTRAINT "Fornecedor_funcionario_tipo_check"'), 1],
    semDrop: [trocar(SQL_TT, `${DROP_CHECK_TT};\n`, ''), 0],
    ordemTrocada: [trocar(SQL_TT, `${DROP_CHECK_TT};\n${CHECK_TT};`, `${CHECK_TT};\n${DROP_CHECK_TT};`), 0],
    outraTabela: [trocar(SQL_TT, `${DROP_CHECK_TT};`, 'ALTER TABLE "Usuario" DROP CONSTRAINT "Fornecedor_funcionario_check";'), 0],
    instrucaoAntes: [trocar(SQL_TT, '-- AlterTable (o CHECK volta igual', 'ALTER TABLE "Fornecedor" ADD COLUMN "funcionario_matricula" VARCHAR(20);\n-- AlterTable (o CHECK volta igual'), 0],
  };
  for (const [caso, [sql, posicao]] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_TT, caso);
    const c = classificarContractTT(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, new RegExp(`^posição ${posicao}: `), `${caso}: ${c.violacoes[0].detalhe}`);
  }
  // As 2 instruções só existem como texto de uma entrada: no caminho EXPAND, DROP e CHECK em tabela antiga são recusados.
  for (const a of ALTER_TT) assert.equal(classificar(`${BASE}${a};\n`).ok, false, a.slice(0, 60));
});

test('B28d (D-PROD-209): depois das 2 instruções, o resto é EXPAND — DML, DROP, CHECK, NOT NULL, UNIQUE em tabela antiga recusados como sempre; um índice não-único a mais é aceito', () => {
  const noResto = (ddl) => `${SQL_TT}\n${ddl}\n`;
  const casos = {
    'UPDATE "Fornecedor" SET "funcionario_tipo" = \'TERCEIRIZADO\' WHERE "funcionario_tipo" = \'TAREFEIRO\';': 'SQL_NAO_RECONHECIDO',
    'DELETE FROM "Fornecedor";': 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "Servico";': 'SQL_NAO_RECONHECIDO',
    'ALTER TABLE "Fornecedor" ADD CONSTRAINT "Fornecedor_x_check" CHECK ("nome" <> \'\');': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Fornecedor" ADD COLUMN "funcionario_matricula" VARCHAR(20) NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "Fornecedor" ALTER COLUMN "funcionario_tipo" SET NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "Fornecedor_x_key" ON "Fornecedor"("cliente_id", "funcionario_tipo");': 'UNIQUE_EM_TABELA_ANTIGA',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const c = classificarContractTT(noResto(ddl));
    assert.deepEqual(codigos(c), [codigo], ddl.slice(0, 60));
    assert.deepEqual(c.contract, [CONTRACT_TT]);
  }
  assert.deepEqual(classificarContractTT(noResto('CREATE INDEX "Fornecedor_cliente_id_funcionario_tipo_idx" ON "Fornecedor"("cliente_id", "funcionario_tipo");')).violacoes, []);
  assert.deepEqual(classificarContractTT(`${SQL_TT}\n-- fim\n\n`).violacoes, []);
});

test('B28f (D-PROD-209): a guarda é a PRIMEIRA instrução e tem o hash pinado — sem a trava, trava fraca, sem tempo limite ou trava consultiva, sem conferir o TAREFEIRO nas linhas ou o formato do CHECK → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE; citando outra tabela ou sem um literal → DO_EM_TABELA_ANTIGA', () => {
  for (const [de, para] of [
    ['  LOCK TABLE public."Fornecedor" IN ACCESS EXCLUSIVE MODE;\n', ''],
    ['IN ACCESS EXCLUSIVE MODE;', 'IN SHARE MODE;'],
    ["PERFORM set_config('lock_timeout', '5s', true);", "PERFORM set_config('lock_timeout', '0', true);"],
    ["PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '0', true);"],
    ['PERFORM pg_advisory_xact_lock(72707369);', 'PERFORM pg_advisory_xact_lock(1);'],
    [`IF EXISTS (SELECT 1 FROM public."Fornecedor" WHERE "funcionario_tipo" = 'TAREFEIRO') THEN`, 'IF false THEN'],
    ["AND pg_get_constraintdef(oid) LIKE '%''TAREFEIRO''%') THEN", ') THEN'],
  ]) {
    assert.deepEqual(codigos(classificarContractTT(trocar(SQL_TT, de, para))), ['CONTRACT_GUARDA_NAO_RECONHECIDA'], de);
  }
  const inicio = SQL_TT.indexOf('-- Guarda: falha fechada');
  const fim = SQL_TT.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_TT.slice(0, inicio) + SQL_TT.slice(fim);
  assert.ok(!semGuarda.includes('pg_advisory_xact_lock'));
  assert.deepEqual(codigos(classificarContractTT(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  assert.deepEqual(codigos(classificarContractTT(`CREATE INDEX "x_idx" ON "Fornecedor"("id");\n${SQL_TT}`)), ['CONTRACT_GUARDA_AUSENTE']);
  // Guarda (com hash repinado num contrato sintético) que cita outra tabela: só Fornecedor e 'TAREFEIRO'.
  const outra = trocar(SQL_TT, `IF to_regclass('public."Fornecedor"') IS NULL THEN`, `IF to_regclass('public."Usuario"') IS NULL THEN`);
  const corpo = outra.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  const c = classificarContractTT(outra, { contratos: { [NOME_TT]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_TT], guarda_sha256: sha256(corpo) } } });
  assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(c.violacoes.every((v) => v.detalhe === 'Usuario'), JSON.stringify(c.violacoes));
  const semLiteral = { [NOME_TT]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_TT], literais_guarda: ['Fornecedor'] } };
  const s = classificarMigrations([ler(NOME_TT)], { contratos: semLiteral });
  assert.deepEqual(codigos(s), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(s.violacoes.every((v) => v.detalhe === 'TAREFEIRO'));
  // 1 byte a mais no arquivo pinado → checksum divergente.
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_TT, sql: `${SQL_TT}\n` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B28h (D-PROD-209): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado; sem a entrada, ou só com as oito anteriores, o nome real é recusado; os contratos não se servem entre si', () => {
  const outro = '20261116100001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_TT }], { manifesto: { [outro]: sha256(SQL_TT) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  assert.ok(codigos(c).includes('DO_NAO_RECONHECIDO'));
  assert.ok(codigos(c).includes('ALTER_EM_TABELA_ANTIGA'));
  assert.equal(classificarMigrations([ler(NOME_TT)], { contratos: {} }).ok, false);
  const anteriores = Object.fromEntries([NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_PP].map((n) => [n, MIGRATIONS_CONTRACT_APROVADAS[n]]));
  assert.equal(classificarMigrations([ler(NOME_TT)], { contratos: anteriores }).ok, false);
  for (const cl of [classificarContract, classificarContractT, classificarContractD, classificarContractK, classificarContractG, classificarContractP, classificarContractV, classificarContractPP]) {
    assert.ok(codigos(cl(SQL_TT)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
  }
  for (const sql of [SQL_C, SQL_T, SQL_D, SQL_K, SQL_G, SQL_P, SQL_V, SQL_PP]) assert.ok(codigos(classificarContractTT(sql)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
});

test('B28i (D-PROD-209): conferirReleaseContract — a D-PROD-209 sozinha só com --contract D-PROD-209 exato; junto com a D-PROD-208 ou outra CONTRACT é CONTRACT_NAO_ISOLADO; --contract D-PROD-209 sem CONTRACT é inesperado', () => {
  const comTT = classificarMigrations([ler(NOME_TT)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_TT], classificacao: comTT, autorizacao: 'D-PROD-209' }), { ok: true, codigo: null });
  for (const autorizacao of ['D-PROD-162', 'D-PROD-200', 'D-PROD-208', '', undefined, null, 'd-prod-209', ' D-PROD-209', 'D-PROD-209 ', 'D-PROD-20', 'D-PROD-2090']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_TT], classificacao: comTT, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  for (const lote of [[NOME_PP, NOME_TT], [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_PP, NOME_TT]]) {
    const c = classificarMigrations(lote.map(ler));
    assert.deepEqual(c.violacoes, []);
    assert.equal(c.contract.length, lote.length);
    for (const autorizacao of ['D-PROD-208', 'D-PROD-209', undefined]) {
      assert.deepEqual(conferirReleaseContract({ nomesNovas: lote, classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, `${lote.length} CONTRACT, ${autorizacao}`);
    }
  }
  const semTT = classificarMigrations([ler(NOME_MO)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_MO], classificacao: semTT, autorizacao: 'D-PROD-209' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B28j (D-PROD-209): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-209 só com a D-PROD-209 sozinha e --contract D-PROD-209; outra decisão ou outra CONTRACT junto não autorizam; nunca herdado', () => {
  const comTT = classificarMigrations([ler(NOME_TT)]);
  const comPP = classificarMigrations([ler(NOME_PP), ler(NOME_TT)]);
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comTT, autorizacao: 'D-PROD-209' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-209');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado');
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-209' };
  for (const [classificacao, autorizacao] of [[comTT, 'D-PROD-208'], [comTT, undefined], [comTT, 'd-prod-209'], [comTT, ' D-PROD-209 '], [comPP, 'D-PROD-209'], [comPP, 'D-PROD-208']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B28k (D-PROD-209): contractsPendentes com as nove CONTRACT locais — produção hoje (as oito anteriores concluídas, a D-PROD-208 por último) deixa só a D-PROD-209 pendente; histórico vazio, as nove; aberta ou revertida continua pendente; todas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO, NOME_PP, NOME_TT];
  const PEND = { nome: NOME_TT, decisao: 'D-PROD-209' };
  const producao = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO, NOME_PP].map((n) => linha(n));
  assert.deepEqual(contractsPendentes({ locais, linhas: producao }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }).map((p) => p.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200', 'D-PROD-208', 'D-PROD-209']);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_TT)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_TT, { finished_at: null })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_TT, { rolled_back_at: new Date() })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_TT), linhas: producao }), []);
});

test('B28l (D-PROD-209): runner real sobre a release do tipo Terceirizado — análise local declara o CHECK recriado; verificar/aplicar exigem --contract D-PROD-209 exato ANTES de conectar; nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_TT);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    const rotulo = analise.stdout.split('\n').find((l) => l.includes('ANÁLISE LOCAL OK'));
    assert.equal(rotulo, 'premerge-migrate: ANÁLISE LOCAL OK (CONTRACT D-PROD-209: 1 CHECKs alargados) — alvo remoto NÃO verificado (isto não autoriza aplicar; use --verificar-alvo)');
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    assert.deepEqual(json.migrations_novas, [NOME_TT]);
    assert.deepEqual(json.contract, [CONTRACT_TT]);
    assert.deepEqual(json.tabelas_novas, []);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-209').status, 0);
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-209');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-208'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-200'),
      run(COM_ALVO, '--aplicar', '--contract', 'd-prod-209'), run(COM_ALVO, '--verificar-alvo', '--contract', ' D-PROD-209 '),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-2090'), run(COM_ALVO, '--verificar-alvo', '--contract'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-209');
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-209');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B28m (D-PROD-209/D-PROD-208): ordem de produção no dia da D-PROD-209 — alvo com as 59 da main concluídas (por último o ajuste da Fatia 4, D-PROD-208): o histórico confere, a única pendente é a D-PROD-209 e a barreira do CONTRACT a exige; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 60 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-209 o tipo Terceirizado era a pasta de nome mais recente; a base do consumo (D-PROD-210,
  // `20261116200000_formulacao_base_consumo`, ver B29m) e o abastecimento ligado à atividade (D-PROD-211,
  // `20261116300000_abastecimento_atividade`, ver B30m) vieram depois dela, nas releases seguintes: 60 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_TT);
  assert.equal(locais.length, 60);
  for (const n of [NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_TT), 'na época, o tipo Terceirizado era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 59 de B27m (depois da D-PROD-208), na ordem em que foram concluídas; por último a D-PROD-208.
  const fora = [NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 59);
  assert.equal(linhas.at(-1).migration_name, NOME_PP);
  // A anterior concluída com o checksum do arquivo (o mesmo que o preflight do runbook confere).
  assert.equal(linhas.at(-1).checksum, '65a8a4eb8abc7b44e24d3121605a375fee34ea88968bffe875c53b30e9cf9dd0');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_TT], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_TT, decisao: 'D-PROD-209' }]);
  const linhaTT = (checksum, extra = {}) => ({ migration_name: NOME_TT, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_PP], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_TT].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaTT(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaTT(MIGRATIONS_APROVADAS[NOME_TT], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaTT(MIGRATIONS_APROVADAS[NOME_TT])];
  assert.equal(depois.length, 60);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B30a (D-PROD-211): o abastecimento ligado à atividade classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND; as 7 colunas, o CHECK de status recriado e as 6 constraints novas no descritor; nenhuma conversão', () => {
  const c = classificarMigrations([ler(NOME_AB)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_AB]);
  // O arquivo é o auditado, byte a byte; o número da decisão fica fora do migration.sql.
  assert.equal(sha256(SQL_AB), '6dfc825cb908c28e903e66b25d16f2628db5da2cb50b9af73c6f1711b7faa436');
  assert.equal(MIGRATIONS_APROVADAS[NOME_AB], sha256(SQL_AB));
  assert.doesNotMatch(SQL_AB, /D-PROD-\d+/);
  assert.equal((SQL_AB.replace(/--[^\n]*/g, '').match(/DO\s+\$\$/g) ?? []).length, 1);
});

test('B30b (D-PROD-211): a entrada é congelada e o conteúdo pinado é o do arquivo — guarda, nenhum DROP TABLE, os 5 literais, as 18 instruções na ordem, nenhuma conversão nem drop_no_fim; a guarda confere o formato e trava AbastecimentoBem; o resto são só os 3 índices', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_AB];
  assert.ok(NOME_AB in MIGRATIONS_APROVADAS);
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-211');
  assert.equal(k.guarda_sha256, '3f5a3a37959e571e3d2ee68cd2ec87e15138aa1b59903db0f13dbe4c90b502fa');
  assert.deepEqual(k.drop, []);
  assert.equal(k.drop_no_fim, undefined);
  assert.equal(k.conversao, undefined);
  assert.deepEqual(k.literais_guarda, ['AbastecimentoBem', 'Atividade', 'AtividadeApontamento', 'CentroCusto', 'BemPatrimonial']);
  assert.deepEqual(k.alter_antigas, ALTER_AB);
  assert.equal(k.alter_antigas.length, 18);
  assert.ok(k.alter_antigas.every((a) => !a.includes(';') && a === a.replace(/\s+/g, ' ').trim()), 'texto normalizado, sem o ";"');
  const semComent = SQL_AB.replace(/--[^\n]*/g, '');
  assert.ok(semComent.trimStart().startsWith('DO $$'));
  const corpo = semComent.match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  assert.equal(sha256(corpo), k.guarda_sha256);
  const depois = semComent.slice(semComent.indexOf('END $$;') + 'END $$;'.length).split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(depois, [...ALTER_AB, ...INDICES_AB]);
  // A guarda só cita as 5 tabelas; confere o formato (colunas, NOT NULL, CHECKs) e só então trava AbastecimentoBem.
  const citadas = [...new Set([...corpo.matchAll(/'([A-Z][A-Za-z]+)'|public\."([A-Za-z]+)"/g)].map((x) => x[1] ?? x[2]))].sort();
  assert.deepEqual(citadas, [...k.literais_guarda].sort());
  assert.ok(corpo.startsWith("BEGIN PERFORM set_config('lock_timeout', '5s', true); PERFORM set_config('statement_timeout', '120s', true); PERFORM pg_advisory_xact_lock(72707369);"));
  const colunas = corpo.indexOf("column_name IN ('origem', 'atividade_id', 'apontamento_id', 'centro_custo_id', 'medidor_leitura_anterior', 'medidor_delta', 'intervalo_confiavel'))");
  const notNull = corpo.indexOf("AND attname IN ('local_estoque_id', 'movimentacao_estoque_id') AND attnotnull AND NOT attisdropped) <> 2 THEN");
  const status = corpo.indexOf("AND conname = 'AbastecimentoBem_status_check' AND contype = 'c' AND pg_get_constraintdef(oid) NOT LIKE '%origem%')");
  const novos = corpo.indexOf("AND conname IN ('AbastecimentoBem_origem_check', 'AbastecimentoBem_atividade_check', 'AbastecimentoBem_intervalo_check')) THEN");
  const trava = corpo.indexOf('LOCK TABLE public."AbastecimentoBem" IN ACCESS EXCLUSIVE MODE; END');
  assert.ok(colunas > 0 && notNull > colunas && status > notNull && novos > status && trava > novos, 'o formato inteiro, depois a trava');
  const semGuarda = semComent.slice(semComent.indexOf('END $$;'));
  assert.doesNotMatch(semGuarda, /ON DELETE (CASCADE|SET NULL)|" CASCADE;|IF EXISTS|NOT VALID|\bINSERT\b|\bDELETE FROM\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN|SET NOT NULL|UNIQUE/);
  assert.equal(semGuarda.split('UPDATE "').length, 2, 'um só UPDATE: o backfill do centro de custo');
});

test('B30c (D-PROD-211): as 18 instruções são EXATAMENTE as do contrato, na ordem — DEFAULT ou tipo trocado, outra coluna, backfill sem a empresa, CHECK de status exigindo o estorno sempre, CHECK de origem frouxo, delta sem > 0, NOT VALID, IF EXISTS, SET NULL, FK sem a empresa, ordem trocada, uma faltando, outra tabela ou instrução a mais → CONTRACT_ALTER_FORA_DO_CONTRATO', () => {
  const casos = {
    origemSemDefault: [trocar(SQL_AB, `"origem" VARCHAR(8) NOT NULL DEFAULT 'ESTOQUE';`, '"origem" VARCHAR(8) NOT NULL;'), 0],
    origemOutroTipo: [trocar(SQL_AB, `"origem" VARCHAR(8) NOT NULL DEFAULT 'ESTOQUE';`, `"origem" VARCHAR(16) NOT NULL DEFAULT 'ESTOQUE';`), 0],
    instrucaoAntes: [trocar(SQL_AB, '-- AlterTable (origem e intervalo_confiavel', 'ALTER TABLE "AbastecimentoBem" ADD COLUMN "posto" VARCHAR(64);\n-- AlterTable (origem e intervalo_confiavel'), 0],
    outraTabela: [trocar(SQL_AB, 'ALTER TABLE "AbastecimentoBem" ADD COLUMN "atividade_id"', 'ALTER TABLE "BemPatrimonial" ADD COLUMN "atividade_id"'), 1],
    intervaloTrue: [trocar(SQL_AB, '"intervalo_confiavel" BOOLEAN NOT NULL DEFAULT false;', '"intervalo_confiavel" BOOLEAN NOT NULL DEFAULT true;'), 6],
    outraColunaAnulavel: [trocar(SQL_AB, '"local_estoque_id" DROP NOT NULL;', '"produto_id" DROP NOT NULL;'), 7],
    ordemTrocada: [trocar(SQL_AB, 'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "local_estoque_id" DROP NOT NULL;\nALTER TABLE "AbastecimentoBem" ALTER COLUMN "movimentacao_estoque_id" DROP NOT NULL;', 'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "movimentacao_estoque_id" DROP NOT NULL;\nALTER TABLE "AbastecimentoBem" ALTER COLUMN "local_estoque_id" DROP NOT NULL;'), 7],
    backfillSemEmpresa: [trocar(SQL_AB, 'b."empresa_id" = a."empresa_id" AND ', ''), 9],
    semBackfill: [trocar(SQL_AB, /^UPDATE "AbastecimentoBem" AS a .*;\n/m.exec(SQL_AB)[0], ''), 9],
    dropIfExists: [trocar(SQL_AB, 'DROP CONSTRAINT "AbastecimentoBem_status_check";', 'DROP CONSTRAINT IF EXISTS "AbastecimentoBem_status_check";'), 10],
    statusEstornoSempre: [trocar(SQL_AB, `("origem" = 'EXTERNO' OR "movimentacao_estorno_id" IS NOT NULL)`, '"movimentacao_estorno_id" IS NOT NULL'), 11],
    externoComLocal: [trocar(SQL_AB, `"origem" = 'EXTERNO' AND "local_estoque_id" IS NULL AND `, `"origem" = 'EXTERNO' AND `), 12],
    notValid: [trocar(SQL_AB, '"atividade_id" IS NOT NULL);', '"atividade_id" IS NOT NULL) NOT VALID;'), 13],
    deltaSemPositivo: [trocar(SQL_AB, ' AND "medidor_delta" > 0)))', ')))'), 14],
    fkSetNull: [trocar(SQL_AB, 'REFERENCES "Atividade"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT', 'REFERENCES "Atividade"("cliente_id", "empresa_id", "id") ON DELETE SET NULL'), 15],
    fkSemEmpresa: [trocar(SQL_AB, 'FOREIGN KEY ("cliente_id", "empresa_id", "centro_custo_id") REFERENCES "CentroCusto"("cliente_id", "empresa_id", "id")', 'FOREIGN KEY ("cliente_id", "centro_custo_id") REFERENCES "CentroCusto"("cliente_id", "id")'), 17],
  };
  for (const [caso, [sql, posicao]] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_AB, caso);
    const c = classificarContractAB(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, new RegExp(`^posição ${posicao}: `), `${caso}: ${c.violacoes[0].detalhe}`);
  }
  // As instruções só existem como texto de uma entrada: no caminho EXPAND, coluna NOT NULL DEFAULT, ALTER COLUMN, DML,
  // DROP/CHECK e FK para tabela antiga são recusados; só as 5 colunas anuláveis sem DEFAULT a allowlist aceitaria sozinhas.
  const anulaveis = ALTER_AB.filter((a) => /ADD COLUMN "[a-z_]+" (VARCHAR\(64\)|DECIMAL\(14,4\))$/.test(a));
  assert.equal(anulaveis.length, 5);
  for (const a of ALTER_AB) assert.equal(classificar(`${BASE}${a};\n`).ok, anulaveis.includes(a), a.slice(0, 60));
});

test('B30d (D-PROD-211): depois das 18 instruções, o resto é EXPAND — DML, DROP, CHECK, NOT NULL, UNIQUE e FK para tabela antiga recusados como sempre; um índice não-único a mais é aceito', () => {
  const noResto = (ddl) => `${SQL_AB}\n${ddl}\n`;
  const casos = {
    'UPDATE "AbastecimentoBem" SET "origem" = \'EXTERNO\';': 'SQL_NAO_RECONHECIDO',
    'DELETE FROM "AbastecimentoBem";': 'SQL_NAO_RECONHECIDO',
    'DROP TABLE "AbastecimentoBemConsumoLote";': 'SQL_NAO_RECONHECIDO',
    'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_x_check" CHECK ("origem" <> \'\');': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "local_estoque_id" SET NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "AbastecimentoBem" ADD COLUMN "posto" VARCHAR(64) NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_y_fkey" FOREIGN KEY ("cliente_id", "atividade_id") REFERENCES "Atividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "AbastecimentoBem_x_key" ON "AbastecimentoBem"("cliente_id", "apontamento_id");': 'UNIQUE_EM_TABELA_ANTIGA',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const c = classificarContractAB(noResto(ddl));
    assert.deepEqual(codigos(c), [codigo], ddl.slice(0, 60));
    assert.deepEqual(c.contract, [CONTRACT_AB]);
  }
  assert.deepEqual(classificarContractAB(noResto('CREATE INDEX "AbastecimentoBem_cliente_id_origem_idx" ON "AbastecimentoBem"("cliente_id", "origem");')).violacoes, []);
  assert.deepEqual(classificarContractAB(`${SQL_AB}\n-- fim\n\n`).violacoes, []);
});

test('B30f (D-PROD-211): a guarda é a PRIMEIRA instrução e tem o hash pinado — sem a trava, trava fraca, sem tempo limite ou trava consultiva, sem conferir o CHECK de status antigo ou o NOT NULL → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE; citando outra tabela ou sem um literal → DO_EM_TABELA_ANTIGA', () => {
  for (const [de, para] of [
    ['  LOCK TABLE public."AbastecimentoBem" IN ACCESS EXCLUSIVE MODE;\n', ''],
    ['IN ACCESS EXCLUSIVE MODE;', 'IN SHARE MODE;'],
    ["PERFORM set_config('lock_timeout', '5s', true);", "PERFORM set_config('lock_timeout', '0', true);"],
    ["PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '0', true);"],
    ['PERFORM pg_advisory_xact_lock(72707369);', 'PERFORM pg_advisory_xact_lock(1);'],
    ["AND pg_get_constraintdef(oid) NOT LIKE '%origem%')", ')'],
    ['AND attnotnull AND NOT attisdropped) <> 2 THEN', 'AND NOT attisdropped) <> 2 THEN'],
  ]) {
    assert.deepEqual(codigos(classificarContractAB(trocar(SQL_AB, de, para))), ['CONTRACT_GUARDA_NAO_RECONHECIDA'], de);
  }
  const inicio = SQL_AB.indexOf('-- Guarda: falha fechada');
  const fim = SQL_AB.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_AB.slice(0, inicio) + SQL_AB.slice(fim);
  assert.ok(!semGuarda.includes('pg_advisory_xact_lock'));
  assert.deepEqual(codigos(classificarContractAB(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  assert.deepEqual(codigos(classificarContractAB(`CREATE INDEX "x_idx" ON "AbastecimentoBem"("id");\n${SQL_AB}`)), ['CONTRACT_GUARDA_AUSENTE']);
  // Guarda (com hash repinado num contrato sintético) que cita outra tabela: só as 5 da entrada.
  const outra = trocar(SQL_AB, `OR to_regclass('public."BemPatrimonial"') IS NULL THEN`, `OR to_regclass('public."Usuario"') IS NULL THEN`);
  const corpo = outra.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  const c = classificarContractAB(outra, { contratos: { [NOME_AB]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_AB], guarda_sha256: sha256(corpo) } } });
  assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(c.violacoes.every((v) => v.detalhe === 'Usuario'), JSON.stringify(c.violacoes));
  const semLiteral = { [NOME_AB]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_AB], literais_guarda: ['AbastecimentoBem', 'Atividade', 'AtividadeApontamento', 'CentroCusto'] } };
  const s = classificarMigrations([ler(NOME_AB)], { contratos: semLiteral });
  assert.deepEqual(codigos(s), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(s.violacoes.every((v) => v.detalhe === 'BemPatrimonial'));
  // 1 byte a mais no arquivo pinado → checksum divergente.
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_AB, sql: `${SQL_AB}\n` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B30h (D-PROD-211): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado; sem a entrada, ou só com as dez anteriores, o nome real é recusado; os contratos não se servem entre si', () => {
  const outro = '20261116200001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_AB }], { manifesto: { [outro]: sha256(SQL_AB) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  for (const codigo of ['DO_NAO_RECONHECIDO', 'ALTER_EM_TABELA_ANTIGA', 'SQL_NAO_RECONHECIDO']) assert.ok(codigos(c).includes(codigo), codigo);
  assert.equal(classificarMigrations([ler(NOME_AB)], { contratos: {} }).ok, false);
  const anteriores = Object.fromEntries([NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_PP, NOME_TT, NOME_BC].map((n) => [n, MIGRATIONS_CONTRACT_APROVADAS[n]]));
  assert.equal(classificarMigrations([ler(NOME_AB)], { contratos: anteriores }).ok, false);
  for (const cl of [classificarContract, classificarContractT, classificarContractD, classificarContractK, classificarContractG, classificarContractP, classificarContractV, classificarContractPP, classificarContractTT, classificarContractDe(NOME_BC)]) {
    assert.ok(codigos(cl(SQL_AB)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
  }
  for (const sql of [SQL_C, SQL_T, SQL_D, SQL_K, SQL_G, SQL_P, SQL_V, SQL_PP, SQL_TT, SQL_BC]) assert.ok(codigos(classificarContractAB(sql)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
});

test('B30i (D-PROD-211): conferirReleaseContract — a D-PROD-211 sozinha só com --contract D-PROD-211 exato; junto com a D-PROD-210 ou outra CONTRACT é CONTRACT_NAO_ISOLADO; --contract D-PROD-211 sem CONTRACT é inesperado', () => {
  const comAB = classificarMigrations([ler(NOME_AB)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_AB], classificacao: comAB, autorizacao: 'D-PROD-211' }), { ok: true, codigo: null });
  for (const autorizacao of ['D-PROD-162', 'D-PROD-200', 'D-PROD-209', 'D-PROD-210', '', undefined, null, 'd-prod-211', ' D-PROD-211', 'D-PROD-211 ', 'D-PROD-21', 'D-PROD-2110']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_AB], classificacao: comAB, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  for (const lote of [[NOME_BC, NOME_AB], [NOME_TT, NOME_AB], [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_PP, NOME_TT, NOME_BC, NOME_AB]]) {
    const c = classificarMigrations(lote.map(ler));
    assert.deepEqual(c.violacoes, []);
    assert.equal(c.contract.length, lote.length);
    for (const autorizacao of ['D-PROD-210', 'D-PROD-211', undefined]) {
      assert.deepEqual(conferirReleaseContract({ nomesNovas: lote, classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, `${lote.length} CONTRACT, ${autorizacao}`);
    }
  }
  const semAB = classificarMigrations([ler(NOME_MO)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_MO], classificacao: semAB, autorizacao: 'D-PROD-211' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B30j (D-PROD-211): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-211 só com a D-PROD-211 sozinha e --contract D-PROD-211; outra decisão ou outra CONTRACT junto não autorizam; nunca herdado', () => {
  const comAB = classificarMigrations([ler(NOME_AB)]);
  const comBC = classificarMigrations([ler(NOME_BC), ler(NOME_AB)]);
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comAB, autorizacao: 'D-PROD-211' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-211');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado');
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-211' };
  for (const [classificacao, autorizacao] of [[comAB, 'D-PROD-210'], [comAB, undefined], [comAB, 'd-prod-211'], [comAB, ' D-PROD-211 '], [comBC, 'D-PROD-211'], [comBC, 'D-PROD-210']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B30k (D-PROD-211): contractsPendentes com as onze CONTRACT locais — produção hoje (as dez anteriores concluídas, a D-PROD-210 por último) deixa só a D-PROD-211 pendente; histórico vazio, as onze; aberta ou revertida continua pendente; todas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB];
  const PEND = { nome: NOME_AB, decisao: 'D-PROD-211' };
  const producao = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO, NOME_PP, NOME_TT, NOME_BC].map((n) => linha(n));
  assert.deepEqual(contractsPendentes({ locais, linhas: producao }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }).map((p) => p.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200', 'D-PROD-208', 'D-PROD-209', 'D-PROD-210', 'D-PROD-211']);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_AB)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_AB, { finished_at: null })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_AB, { rolled_back_at: new Date() })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_AB), linhas: producao }), []);
});

test('B30l (D-PROD-211): runner real sobre a release do abastecimento ligado à atividade — análise local declara o CHECK recriado, as 7 colunas e as 6 constraints; verificar/aplicar exigem --contract D-PROD-211 exato ANTES de conectar; nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_AB);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    const rotulo = analise.stdout.split('\n').find((l) => l.includes('ANÁLISE LOCAL OK'));
    const partes = [
      '1 CHECKs alargados',
      `7 colunas adicionadas (${CONTRACT_AB.colunas_adicionadas.join(', ')})`,
      `6 constraints adicionadas (${CONTRACT_AB.constraints_adicionadas.join(', ')})`,
    ];
    assert.equal(rotulo, `premerge-migrate: ANÁLISE LOCAL OK (CONTRACT D-PROD-211: ${partes.join(', ')}) — alvo remoto NÃO verificado (isto não autoriza aplicar; use --verificar-alvo)`);
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    assert.deepEqual(json.migrations_novas, [NOME_AB]);
    assert.deepEqual(json.contract, [CONTRACT_AB]);
    assert.deepEqual(json.tabelas_novas, []);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-211').status, 0);
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-211');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-210'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-200'),
      run(COM_ALVO, '--aplicar', '--contract', 'd-prod-211'), run(COM_ALVO, '--verificar-alvo', '--contract', ' D-PROD-211 '),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-2110'), run(COM_ALVO, '--verificar-alvo', '--contract'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-211');
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-211');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B30m (D-PROD-211/D-PROD-210): ordem de produção no dia da D-PROD-211 — alvo com as 61 da main concluídas (por último a base do consumo, D-PROD-210): o histórico confere, a única pendente é a D-PROD-211 e a barreira do CONTRACT a exige; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 62 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-211 o abastecimento ligado à atividade era a pasta de nome mais recente; o Cadastro de Culturas
  // (D-PROD-215, `20261116500000_cadculturas`, ver B31k), a Área ligada à Cultura (D-PROD-216, ver B32k) e o reforço
  // (D-PROD-217, `20261117100000_abastecimento_fk_apontamento_atividade`, ver B33m) vieram depois dele, em releases
  // seguintes: 62 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_AB);
  assert.equal(locais.length, 62);
  for (const n of [NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_AB), 'na época, o abastecimento ligado à atividade era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 61 de B29m (depois da D-PROD-210), na ordem em que foram concluídas; por último a D-PROD-210.
  const fora = [NOME_AB, NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 61);
  assert.equal(linhas.at(-1).migration_name, NOME_BC);
  // A anterior concluída com o checksum do arquivo (o mesmo que o preflight do runbook confere).
  assert.equal(linhas.at(-1).checksum, 'a8c42eeb8c1fc7667833213d2d87c5a7dffd460ad1dea279ab6d5338732c3171');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_AB], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_AB, decisao: 'D-PROD-211' }]);
  const linhaAB = (checksum, extra = {}) => ({ migration_name: NOME_AB, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_BC], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_AB].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaAB(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaAB(MIGRATIONS_APROVADAS[NOME_AB], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaAB(MIGRATIONS_APROVADAS[NOME_AB])];
  assert.equal(depois.length, 62);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B31a (D-PROD-215): o Cadastro de Culturas classificado SOZINHO, como na release: ok, EXPAND puro, exatamente a tabela nova, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados', () => {
  const c = classificarMigrations([ler(NOME_CU)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, NOVAS_CU);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_CU], sha256(readFileSync(`backend/prisma/migrations/${NOME_CU}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_CU], '37a71c46f138f457022fbab8316d645eb4f39a6e2a3ddfe4c8a3394e19665715');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_CU), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_CU), 'o RLS da nova é corpo pinado');
  assert.equal(NOMES.at(-78), NOME_CU, 'a décima quarta a contar do fim do manifesto (D-PROD-274: os campos por tipo também; D-PROD-272: o ajuste de inventário também; D-PROD-265: a data de término do apontamento também; D-PROD-264: a saída manual do Estoque também; D-PROD-259: os motivos das Entradas também; depois dela vieram a Área ligada à Cultura, D-PROD-216, o reforço, D-PROD-217, a Medição de Forragem, D-PROD-219, os dias de descanso, D-PROD-223, as áreas da atividade, D-PROD-249, e as Entradas do Estoque, D-PROD-257)');
});

test('B31b (D-PROD-215): o mesmo arquivo com DDL em tabela antiga (coluna da cultura em AreaPastagem, CHECK em Empresa, UNIQUE em Cliente), a lista de referência como DML de semente ou o RLS citando tabela antiga é recusado (a allowlist EXPAND não afrouxou)', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_CU}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_CU, sql: s }], { manifesto: { [NOME_CU]: sha256(s) } });
  for (const [ruim, codigo] of [
    ['ALTER TABLE "AreaPastagem" ADD COLUMN "cultura_id" VARCHAR(64) NOT NULL;', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "Empresa" ADD CONSTRAINT "x_check" CHECK ("nome" <> \'\');', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "Cliente"("nome");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['INSERT INTO "CADCULTURAS" ("id", "codigo", "nome") VALUES (\'x\', \'001\', \'MARANDU\');', 'SQL_NAO_RECONHECIDO'],
    ['UPDATE "AreaPastagem" SET "tipo_cultura" = \'MARANDU\';', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const doAntiga = comManifesto(trocar(sql, "ARRAY['CADCULTURAS']", "ARRAY['CADCULTURAS', 'AreaPastagem']"));
  assert.deepEqual(codigos(doAntiga), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  // Byte a byte: o mesmo SQL com um espaço a mais só diverge no checksum.
  assert.deepEqual(classificarMigrations([{ nome: NOME_CU, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B31k (D-PROD-215/D-PROD-211): ordem de produção no dia da D-PROD-215 — alvo com as 62 da main concluídas (por último o abastecimento ligado à atividade, D-PROD-211): o histórico confere, a única pendente é o Cadastro de Culturas, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 63 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-215 o Cadastro de Culturas era a pasta de nome mais recente; a Área ligada à Cultura (D-PROD-216,
  // `20261117000000_area_cultura`, ver B32k) e o reforço (D-PROD-217, `20261117100000_abastecimento_fk_apontamento_atividade`,
  // ver B33m) vieram depois dele, nas releases seguintes: 63 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_CU);
  assert.equal(locais.length, 63);
  for (const n of [NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 62 de B30m (depois da D-PROD-211), na ordem em que foram concluídas; por último a D-PROD-211.
  const fora = [NOME_CU, NOME_AB, NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 62);
  assert.equal(linhas.at(-1).migration_name, NOME_AB);
  // A anterior concluída com o checksum do arquivo (o mesmo que a guarda do caminho B confere).
  assert.equal(linhas.at(-1).checksum, MIGRATIONS_APROVADAS[NOME_AB]);
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_CU], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  // O caminho B registra o checksum = SHA-256 do arquivo; qualquer outro valor é divergência.
  const linhaCU = (checksum, extra = {}) => ({ migration_name: NOME_CU, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_AB], MIGRATIONS_APROVADAS[NOME_LC], 'manual', DO_CU]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaCU(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  // Registro aberto (finished_at nulo) é aplicação parcial: recusa.
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaCU(MIGRATIONS_APROVADAS[NOME_CU], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  // Depois da aplicação (o Cadastro de Culturas concluído por último): 63, nada pendente, nada a autorizar.
  const depois = [...linhas, linhaCU(MIGRATIONS_APROVADAS[NOME_CU])];
  assert.equal(depois.length, 63);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B32a (D-PROD-216): a Área ligada à Cultura classificada SOZINHA, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND, nenhuma tabela removida e o descritor com a coluna e a FK composta ADICIONADAS; checksum, guarda e texto pinados', () => {
  const c = classificarMigrations([ler(NOME_AC)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_AC]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_AC], sha256(readFileSync(`backend/prisma/migrations/${NOME_AC}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_AC], 'e7fd7ee674a8cadff6c4b9fc9ee496e04d9157b19f231e97bff1abb758d8ff26');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_AC];
  assert.equal(Object.isFrozen(k), true);
  assert.deepEqual([k.decisao, k.guarda_sha256, [...k.drop], [...k.literais_guarda]], ['D-PROD-216', GUARDA_AC, [], ['AreaPastagem', 'CADCULTURAS']]);
  assert.deepEqual([...k.alter_antigas], [...ALTER_AC]);
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
  assert.equal(NOMES.at(-77), NOME_AC, 'a décima terceira a contar do fim do manifesto (D-PROD-274: os campos por tipo também; D-PROD-272: o ajuste de inventário também; D-PROD-265: a data de término do apontamento também; D-PROD-264: a saída manual do Estoque também; D-PROD-259: os motivos das Entradas também; D-PROD-217: o reforço, D-PROD-219: a Medição de Forragem, D-PROD-223: os dias de descanso, D-PROD-249: as áreas da atividade e D-PROD-257: as Entradas do Estoque, depois dela)');
});

test('B32b (D-PROD-216): o mesmo arquivo com a coluna NOT NULL, a FK por SET NULL/CASCADE ou só pelo tenant, o UNIQUE trocado, DML (backfill) ou DROP é recusado; guarda alterada ou ausente também; o contrato é do NOME', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_AC}/migration.sql`, 'utf8');
  const classificarAC = classificarContractDe(NOME_AC);
  for (const [de, para] of [
    ['ADD COLUMN "cultura_id" VARCHAR(64);', 'ADD COLUMN "cultura_id" VARCHAR(64) NOT NULL;'],
    ['ON DELETE RESTRICT ON UPDATE CASCADE;\n\n-- CreateIndex\nCREATE INDEX', 'ON DELETE SET NULL ON UPDATE CASCADE;\n\n-- CreateIndex\nCREATE INDEX'],
    ['FOREIGN KEY ("cliente_id", "empresa_id", "cultura_id") REFERENCES "CADCULTURAS"("cliente_id", "empresa_id", "id")', 'FOREIGN KEY ("cliente_id", "cultura_id") REFERENCES "CADCULTURAS"("cliente_id", "id")'],
    ['ON "CADCULTURAS"("cliente_id", "empresa_id", "id");', 'ON "CADCULTURAS"("empresa_id", "id");'],
  ]) {
    const c = classificarAC(trocar(sql, de, para));
    assert.equal(c.ok, false, para);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${para}: ${JSON.stringify(c.violacoes)}`);
  }
  for (const [ruim, codigo] of [
    ['UPDATE "AreaPastagem" SET "cultura_id" = NULL;', 'SQL_NAO_RECONHECIDO'],
    ['DROP INDEX "AreaPastagem_cliente_id_nome_idx";', 'SQL_NAO_RECONHECIDO'],
    ['ALTER TABLE "AreaPastagem" ALTER COLUMN "cultura_id" SET NOT NULL;', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "AreaPastagem"("cliente_id", "cultura_id");', 'UNIQUE_EM_TABELA_ANTIGA'],
  ]) {
    const c = classificarAC(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarAC(trocar(sql, "column_name = 'cultura_id')", "column_name = 'outra')"))), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  const inicio = sql.indexOf('DO $$');
  const fim = sql.indexOf('END $$;', inicio) + 'END $$;'.length;
  assert.deepEqual(codigos(classificarAC(sql.slice(0, inicio) + sql.slice(fim))), ['CONTRACT_GUARDA_AUSENTE']);
  // O contrato é do NOME: o mesmo SQL com outro nome segue o caminho EXPAND e é recusado.
  const outro = classificarMigrations([{ nome: '20261117000001_outro_nome', sql }], { manifesto: { '20261117000001_outro_nome': sha256(sql) } });
  assert.equal(outro.ok, false);
  assert.equal(outro.modo, 'EXPAND');
  // Byte a byte: o mesmo SQL com um espaço a mais só diverge no checksum.
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_AC, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B32k (D-PROD-216/D-PROD-215): ordem de produção no dia da D-PROD-216 — alvo com as 63 da main concluídas (por último o Cadastro de Culturas, D-PROD-215): o histórico confere, a única pendente é a D-PROD-216 e a barreira do CONTRACT a exige; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 64 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-216 a Área ligada à Cultura era a pasta de nome mais recente; o reforço (D-PROD-217,
  // `20261117100000_abastecimento_fk_apontamento_atividade`, ver B33m) veio depois dela, na release seguinte: 64 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_AC);
  assert.equal(locais.length, 64);
  for (const n of [NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_AC), 'na época, a Área ligada à Cultura era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 63 de B31k (depois da D-PROD-215), na ordem em que foram concluídas; por último a D-PROD-215.
  const fora = [NOME_AC, NOME_CU, NOME_AB, NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 63);
  assert.equal(linhas.at(-1).migration_name, NOME_CU);
  // A anterior concluída com o checksum do arquivo (o mesmo que a guarda do caminho B confere).
  assert.equal(linhas.at(-1).checksum, '37a71c46f138f457022fbab8316d645eb4f39a6e2a3ddfe4c8a3394e19665715');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_AC], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_AC, decisao: 'D-PROD-216' }]);
  // O caminho B registra o checksum = SHA-256 do arquivo; qualquer outro valor é divergência.
  const linhaAC = (checksum, extra = {}) => ({ migration_name: NOME_AC, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_CU], 'manual', GUARDA_AC]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaAC(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaAC(MIGRATIONS_APROVADAS[NOME_AC], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaAC(MIGRATIONS_APROVADAS[NOME_AC])];
  assert.equal(depois.length, 64);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B8 (D-PROD-113): migration aprovada que já está na main não "falta"; a que não está nem na main nem na release continua recusada', () => {
  const manifesto = { m_antiga: 'h1', m_nova: 'h2', m_sumida: 'h3' };
  const naMain = (n) => n === 'm_antiga';
  assert.deepEqual(migrationsDoManifestoFaltando(manifesto, ['m_nova'], naMain), ['m_sumida']);
  assert.deepEqual(migrationsDoManifestoFaltando(manifesto, ['m_nova', 'm_sumida'], naMain), []);
  assert.deepEqual(migrationsDoManifestoFaltando(manifesto, [], () => false), ['m_antiga', 'm_nova', 'm_sumida'], 'sem main: tudo falta (fail-closed)');
  // Cada migration aprovada ou já está na main ou é nova NESTA árvore (a release a
  // traz): nada do manifesto "falta". Na main (sem migration nova) a release vazia passa.
  const naMainReal = (n) => { try { execFileSync('git', ['cat-file', '-e', `origin/main:backend/prisma/migrations/${n}/migration.sql`], { stdio: 'ignore' }); return true; } catch { return false; } };
  const temMain = (() => { try { execFileSync('git', ['rev-parse', '--verify', 'origin/main'], { stdio: 'ignore' }); return true; } catch { return false; } })();
  if (temMain) {
    const novasNaArvore = NOMES.filter((n) => !naMainReal(n) && existsSync(`backend/prisma/migrations/${n}/migration.sql`));
    assert.deepEqual(migrationsDoManifestoFaltando(MIGRATIONS_APROVADAS, novasNaArvore, naMainReal), []);
  }
});

test('B29a (D-PROD-210): a base do consumo classificada SOZINHA, como na release: ok, modo CONTRACT, nenhuma tabela nova nem removida, nenhuma coluna no caminho EXPAND e o descritor com as 2 colunas, o CHECK novo, o CHECK da regra alargado e o do %PV padrão removido', () => {
  const c = classificarMigrations([ler(NOME_BC)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_BC]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_BC], sha256(SQL_BC));
});

test('B29b (D-PROD-210): a entrada de MIGRATIONS_CONTRACT_APROVADAS é congelada e o conteúdo pinado é o do arquivo — guarda, nenhum DROP, os 3 literais (as tabelas de Formulações) e as 7 instruções exatas, nesta ordem; não há resto', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_BC];
  assert.equal(Object.isFrozen(k), true);
  assert.equal(k.decisao, 'D-PROD-210');
  assert.deepEqual(k.drop, []);
  assert.deepEqual(k.literais_guarda, ['CADFORMULACAO', 'CADFORMULACAOINGREDIENTE', 'CADFORMULACAOREGRA']);
  assert.equal(k.conversao, undefined);
  const limpo = SQL_BC.replace(/--[^\n]*/g, '').trim();
  const guarda = limpo.match(/^DO\s+\$\$([\s\S]*?)\$\$\s*;/);
  assert.ok(guarda, 'a guarda é a 1ª instrução');
  assert.equal(sha256(guarda[1].replace(/\s+/g, ' ').trim()), k.guarda_sha256);
  // A guarda exige as 3 tabelas VAZIAS (o proprietário autorizou: os dados eram só teste) e trava as 3.
  assert.match(guarda[1], /esta CONTRACT só roda com as Formulações vazias/);
  assert.match(guarda[1], /LOCK TABLE public\."CADFORMULACAO", public\."CADFORMULACAOINGREDIENTE", public\."CADFORMULACAOREGRA" IN ACCESS EXCLUSIVE MODE/);
  const resto = limpo.slice(guarda[0].length).split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(resto, [...k.alter_antigas]);
  assert.equal(k.alter_antigas.length, 7);
  assert.ok(k.alter_antigas.every((a) => a.startsWith('ALTER TABLE "CADFORMULACAO" ') || a.startsWith('ALTER TABLE "CADFORMULACAOREGRA" ')));
});

test('B29c (D-PROD-210): as 7 instruções são EXATAMENTE as do contrato — DEFAULT trocado, NOT NULL a menos, SET NOT NULL, CHECK afrouxado, outra tabela, troca de ordem, uma faltando ou uma a mais → recusa; o resto não aceita DML nem DDL em tabela antiga', () => {
  const classificarBC = classificarContractDe(NOME_BC);
  assert.deepEqual(classificarBC(SQL_BC).violacoes, []);
  const variacoes = [
    trocar(SQL_BC, `ADD COLUMN "base_consumo" VARCHAR(16) NOT NULL DEFAULT 'PV';`, `ADD COLUMN "base_consumo" VARCHAR(16) NOT NULL DEFAULT 'G_CAB_DIA';`),
    trocar(SQL_BC, `ADD COLUMN "base_consumo" VARCHAR(16) NOT NULL DEFAULT 'PV';`, `ADD COLUMN "base_consumo" VARCHAR(16) DEFAULT 'PV';`),
    trocar(SQL_BC, '"percentual_pv_padrao" DROP NOT NULL;', '"percentual_pv_padrao" SET NOT NULL;'),
    trocar(SQL_BC, '"percentual_pv_padrao" <= 5) OR ("base_consumo"', '"percentual_pv_padrao" <= 50) OR ("base_consumo"'),
    trocar(SQL_BC, 'ALTER TABLE "CADFORMULACAOREGRA" ADD COLUMN "g_cab_dia" DECIMAL(10,2);', 'ALTER TABLE "CADFORMULACAOINGREDIENTE" ADD COLUMN "g_cab_dia" DECIMAL(10,2);'),
    trocar(SQL_BC, 'ALTER TABLE "CADFORMULACAOREGRA" ADD COLUMN "g_cab_dia" DECIMAL(10,2);\n', ''),
    `${SQL_BC}\nALTER TABLE "CADFORMULACAO" ADD COLUMN "x" INTEGER NOT NULL DEFAULT 0;\n`,
    `${SQL_BC}\nUPDATE "CADFORMULACAO" SET "base_consumo" = 'G_CAB_DIA';\n`,
    `${SQL_BC}\nDROP TABLE "CADFORMULACAOINGREDIENTE";\n`,
  ];
  for (const sql of variacoes) {
    const c = classificarBC(sql);
    assert.equal(c.ok, false, sql.slice(-160));
  }
});

test('B29e (D-PROD-210): a guarda é a PRIMEIRA instrução e tem o hash pinado — alterada (vazias, trava, coluna) → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente → CONTRACT_GUARDA_AUSENTE; citando outra tabela → DO_EM_TABELA_ANTIGA', () => {
  const classificarBC = classificarContractDe(NOME_BC);
  const codigos = (sql) => classificarBC(sql).violacoes.map((v) => v.codigo);
  assert.ok(codigos(trocar(SQL_BC, 'IF n <> 0 THEN', 'IF n > 1000 THEN')).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
  assert.ok(codigos(trocar(SQL_BC, "PERFORM set_config('lock_timeout', '5s', true);", '')).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
  assert.ok(codigos(trocar(SQL_BC, "a.attname = 'base_consumo'", "a.attname = 'outra'")).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
  const semGuarda = SQL_BC.replace(/--[^\n]*/g, '').replace(/^\s*DO \$\$[\s\S]*?END \$\$;/, '');
  assert.ok(codigos(semGuarda).includes('CONTRACT_GUARDA_AUSENTE'));
  assert.ok(codigos(trocar(SQL_BC, "'CADFORMULACAOINGREDIENTE','CADFORMULACAOREGRA'];", "'CADFORMULACAOINGREDIENTE','CADFORMULACAOREGRA','Produto'];")).includes('DO_EM_TABELA_ANTIGA'));
});

test('B29f (D-PROD-210): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado; sem a entrada, o nome real é recusado; os contratos não se servem entre si', () => {
  const outroNome = classificarMigrations([{ nome: '20261115300001_x', sql: SQL_BC }], { manifesto: { '20261115300001_x': sha256(SQL_BC) } });
  assert.equal(outroNome.ok, false);
  const semEntrada = { ...MIGRATIONS_CONTRACT_APROVADAS };
  delete semEntrada[NOME_BC];
  assert.equal(classificarMigrations([ler(NOME_BC)], { contratos: semEntrada }).ok, false);
  const comOutra = { [NOME_BC]: MIGRATIONS_CONTRACT_APROVADAS[NOME_P] };
  assert.equal(classificarMigrations([ler(NOME_BC)], { contratos: comOutra }).ok, false);
});

test('B29g (D-PROD-210): conferirReleaseContract e envDoDeployMigrate — a D-PROD-210 sozinha só com --contract D-PROD-210 exato; junto de outra migration é CONTRACT_NAO_ISOLADO; MIGRATION_CONTRACT_AUTORIZADO só com ela sozinha e a decisão exata', () => {
  const comBC = classificarMigrations([ler(NOME_BC)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_BC], classificacao: comBC, autorizacao: 'D-PROD-210' }), { ok: true, codigo: null });
  for (const autorizacao of ['D-PROD-203', 'D-PROD-206', 'D-PROD-200', '', undefined, null, 'd-prod-207', ' D-PROD-210']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_BC], classificacao: comBC, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  const comOutra = classificarMigrations([ler(NOME_FT), ler(NOME_BC)]);
  assert.deepEqual(comOutra.violacoes, []);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_FT, NOME_BC], classificacao: comOutra, autorizacao: 'D-PROD-210' }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' });
  assert.equal(envDoDeployMigrate({ env: {}, classificacao: comBC, autorizacao: 'D-PROD-210' }).MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-210');
  assert.equal(envDoDeployMigrate({ env: { MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-210' }, classificacao: comBC, autorizacao: 'D-PROD-206' }).MIGRATION_CONTRACT_AUTORIZADO, undefined);
});

test('B29k (D-PROD-210): contractsPendentes com as dez CONTRACT locais — produção hoje (as nove anteriores concluídas, a D-PROD-209 por último) deixa só a D-PROD-210 pendente; histórico vazio, as dez; aberta ou revertida continua pendente; todas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO, NOME_PP, NOME_TT, NOME_BC];
  const PEND = { nome: NOME_BC, decisao: 'D-PROD-210' };
  const producao = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO, NOME_PP, NOME_TT].map((n) => linha(n));
  assert.deepEqual(contractsPendentes({ locais, linhas: producao }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }).map((p) => p.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200', 'D-PROD-208', 'D-PROD-209', 'D-PROD-210']);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_BC)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_BC, { finished_at: null })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_BC, { rolled_back_at: new Date() })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_BC), linhas: producao }), []);
});

test('B29m (D-PROD-210/D-PROD-209): ordem de produção no dia da D-PROD-210 — alvo com as 60 da main concluídas (por último o tipo Terceirizado, D-PROD-209): o histórico confere, a única pendente é a D-PROD-210 e a barreira do CONTRACT a exige; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 61 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-210 a base do consumo era a pasta de nome mais recente; o abastecimento ligado à atividade
  // (D-PROD-211, `20261116300000_abastecimento_atividade`, ver B30m) veio depois dela, na release seguinte: 61 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_BC);
  assert.equal(locais.length, 61);
  for (const n of [NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.ok(locais.every((l) => l.nome <= NOME_BC), 'na época, a base do consumo era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 60 de B28m (depois da D-PROD-209), na ordem em que foram concluídas; por último a D-PROD-209.
  const fora = [NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 60);
  assert.equal(linhas.at(-1).migration_name, NOME_TT);
  // A anterior concluída com o checksum do arquivo (o mesmo que o preflight do runbook confere).
  assert.equal(linhas.at(-1).checksum, '44dd42d800de7b5db034af1c42e0b0425f18666b5e73d260ed599d95d73adab6');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_BC], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_BC, decisao: 'D-PROD-210' }]);
  const linhaBC = (checksum, extra = {}) => ({ migration_name: NOME_BC, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_TT], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_BC].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaBC(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaBC(MIGRATIONS_APROVADAS[NOME_BC], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaBC(MIGRATIONS_APROVADAS[NOME_BC])];
  assert.equal(depois.length, 61);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B33a (D-PROD-217): o reforço da FK do apontamento classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND; a FK do apontamento recriada no descritor; nenhuma conversão', () => {
  const c = classificarMigrations([ler(NOME_FA)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_FA]);
  // O arquivo é o auditado, byte a byte; o número da decisão fica fora do migration.sql.
  assert.equal(MIGRATIONS_APROVADAS[NOME_FA], sha256(SQL_FA));
  assert.doesNotMatch(SQL_FA, /D-PROD-\d+/);
  assert.equal((SQL_FA.replace(/--[^\n]*/g, '').match(/DO\s+\$\$/g) ?? []).length, 1);
});

test('B33b (D-PROD-217): a entrada é congelada e o conteúdo pinado é o do arquivo — guarda, nenhum DROP TABLE, os 2 literais, as 3 instruções na ordem, nenhuma conversão nem drop_no_fim nem resto; a guarda confere o formato, trava a referenciada e depois a referenciadora, e só então confere o conteúdo', () => {
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_FA];
  assert.ok(NOME_FA in MIGRATIONS_APROVADAS);
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.equal(k.decisao, 'D-PROD-217');
  assert.deepEqual(k.drop, []);
  assert.equal(k.drop_no_fim, undefined);
  assert.equal(k.conversao, undefined);
  assert.deepEqual(k.literais_guarda, ['AbastecimentoBem', 'AtividadeApontamento']);
  assert.deepEqual(k.alter_antigas, ALTER_FA);
  assert.ok(k.alter_antigas.every((a) => !a.includes(';') && a === a.replace(/\s+/g, ' ').trim()), 'texto normalizado, sem o ";"');
  const semComent = SQL_FA.replace(/--[^\n]*/g, '');
  assert.ok(semComent.trimStart().startsWith('DO $$'));
  const corpo = semComent.match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  assert.equal(sha256(corpo), k.guarda_sha256);
  const depois = semComent.slice(semComent.indexOf('END $$;') + 'END $$;'.length).split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(depois, [...ALTER_FA], 'sem resto: só as 3 instruções pinadas');
  const citadas = [...new Set([...corpo.matchAll(/'([A-Z][A-Za-z]+)'|public\."([A-Za-z]+)"/g)].map((x) => x[1] ?? x[2]))].sort();
  assert.deepEqual(citadas, [...k.literais_guarda].sort());
  assert.ok(corpo.startsWith("BEGIN PERFORM set_config('lock_timeout', '5s', true); PERFORM set_config('statement_timeout', '120s', true); PERFORM pg_advisory_xact_lock(72707369);"));
  const fk = corpo.indexOf("AND conname = 'AbastecimentoBem_apontamento_fkey' AND contype = 'f' AND confrelid = to_regclass('public.\"AtividadeApontamento\"') AND array_length(conkey, 1) = 3)");
  const check = corpo.indexOf("AND conname = 'AbastecimentoBem_atividade_check' AND contype = 'c')");
  const unico = corpo.indexOf("OR to_regclass('public.\"AtividadeApontamento_empresa_atividade_id_key\"') IS NOT NULL THEN");
  const trava1 = corpo.indexOf('LOCK TABLE public."AtividadeApontamento" IN ACCESS EXCLUSIVE MODE;');
  const trava2 = corpo.indexOf('LOCK TABLE public."AbastecimentoBem" IN ACCESS EXCLUSIVE MODE;');
  const conteudo = corpo.indexOf('WHERE a.apontamento_id IS NOT NULL AND p.atividade_id IS DISTINCT FROM a.atividade_id) THEN');
  assert.ok(fk > 0 && check > fk && unico > check && trava1 > unico && trava2 > trava1 && conteudo > trava2, 'o formato, as travas (referenciada primeiro) e só então o conteúdo');
  const semGuarda = semComent.slice(semComent.indexOf('END $$;'));
  assert.doesNotMatch(semGuarda, /ON DELETE (CASCADE|SET NULL)|" CASCADE;|IF EXISTS|NOT VALID|\bINSERT\b|\bUPDATE "|\bDELETE FROM\b|\bTRUNCATE\b|DROP TABLE|DROP COLUMN|ADD COLUMN|NOT NULL/);
});

test('B33c (D-PROD-217): as 3 instruções são EXATAMENTE as do contrato, na ordem — UNIQUE sem a atividade ou noutra tabela, FK sem a atividade, SET NULL, NOT VALID, DROP IF EXISTS, ordem trocada, uma faltando ou outra antes → CONTRACT_ALTER_FORA_DO_CONTRATO', () => {
  const casos = {
    uniqueSemAtividade: [trocar(SQL_FA, 'ON "AtividadeApontamento"("cliente_id", "empresa_id", "atividade_id", "id");', 'ON "AtividadeApontamento"("cliente_id", "empresa_id", "id");'), 0],
    uniqueNaoUnico: [trocar(SQL_FA, 'CREATE UNIQUE INDEX "AtividadeApontamento_empresa_atividade_id_key"', 'CREATE INDEX "AtividadeApontamento_empresa_atividade_id_key"'), 0],
    uniqueOutraTabela: [trocar(SQL_FA, 'ON "AtividadeApontamento"("cliente_id", "empresa_id", "atividade_id", "id");', 'ON "Atividade"("cliente_id", "empresa_id", "atividade_id", "id");'), 0],
    instrucaoAntes: [trocar(SQL_FA, '-- CreateIndex (o alvo', 'CREATE INDEX "x_idx" ON "AbastecimentoBem"("cliente_id");\n-- CreateIndex (o alvo'), 0],
    semUnique: [trocar(SQL_FA, /^CREATE UNIQUE INDEX .*;\n/m.exec(SQL_FA)[0], ''), 0],
    dropIfExists: [trocar(SQL_FA, 'DROP CONSTRAINT "AbastecimentoBem_apontamento_fkey";', 'DROP CONSTRAINT IF EXISTS "AbastecimentoBem_apontamento_fkey";'), 1],
    fkSemAtividade: [trocar(SQL_FA, 'FOREIGN KEY ("cliente_id", "empresa_id", "atividade_id", "apontamento_id") REFERENCES "AtividadeApontamento"("cliente_id", "empresa_id", "atividade_id", "id")', 'FOREIGN KEY ("cliente_id", "empresa_id", "apontamento_id") REFERENCES "AtividadeApontamento"("cliente_id", "empresa_id", "id")'), 2],
    fkSetNull: [trocar(SQL_FA, 'ON DELETE RESTRICT ON UPDATE CASCADE;', 'ON DELETE SET NULL ON UPDATE CASCADE;'), 2],
    fkNotValid: [trocar(SQL_FA, 'ON DELETE RESTRICT ON UPDATE CASCADE;', 'ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;'), 2],
    fkOutroNome: [trocar(SQL_FA, 'ADD CONSTRAINT "AbastecimentoBem_apontamento_fkey"', 'ADD CONSTRAINT "AbastecimentoBem_apontamento_atividade_fkey"'), 2],
    semFk: [trocar(SQL_FA, /^ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT .*;\n/m.exec(SQL_FA)[0], ''), 2],
  };
  for (const [caso, [sql, posicao]] of Object.entries(casos)) {
    assert.notEqual(sql, SQL_FA, caso);
    const c = classificarContractFA(sql);
    assert.equal(c.ok, false, caso);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(c.violacoes)}`);
    assert.match(c.violacoes[0].detalhe, new RegExp(`^posição ${posicao}: `), `${caso}: ${c.violacoes[0].detalhe}`);
  }
  // As 3 instruções só existem como texto de uma entrada: no caminho EXPAND, UNIQUE em tabela antiga, DROP CONSTRAINT e
  // FK para tabela antiga são recusados.
  for (const a of ALTER_FA) assert.equal(classificar(`${BASE}${a};\n`).ok, false, a.slice(0, 60));
});

test('B33d (D-PROD-217): depois das 3 instruções, o resto é EXPAND — DML, DROP, CHECK, NOT NULL, UNIQUE e FK para tabela antiga recusados como sempre; um índice não-único a mais é aceito', () => {
  const noResto = (ddl) => `${SQL_FA}\n${ddl}\n`;
  const casos = {
    'UPDATE "AbastecimentoBem" SET "apontamento_id" = NULL;': 'SQL_NAO_RECONHECIDO',
    'DELETE FROM "AbastecimentoBem";': 'SQL_NAO_RECONHECIDO',
    'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_atividade_fkey";': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "atividade_id" SET NOT NULL;': 'ALTER_EM_TABELA_ANTIGA',
    'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_x_check" CHECK ("apontamento_id" IS NULL);': 'ALTER_EM_TABELA_ANTIGA',
    'CREATE UNIQUE INDEX "AbastecimentoBem_x_key" ON "AbastecimentoBem"("cliente_id", "apontamento_id");': 'UNIQUE_EM_TABELA_ANTIGA',
  };
  for (const [ddl, codigo] of Object.entries(casos)) {
    const c = classificarContractFA(noResto(ddl));
    assert.deepEqual(codigos(c), [codigo], ddl.slice(0, 60));
    assert.deepEqual(c.contract, [CONTRACT_FA]);
  }
  assert.deepEqual(classificarContractFA(noResto('CREATE INDEX "AbastecimentoBem_x_idx" ON "AbastecimentoBem"("cliente_id", "origem");')).violacoes, []);
  assert.deepEqual(classificarContractFA(`${SQL_FA}\n-- fim\n\n`).violacoes, []);
});

test('B33f (D-PROD-217): a guarda é a PRIMEIRA instrução e tem o hash pinado — sem uma trava, trava fraca, ordem das travas trocada, sem tempo limite ou trava consultiva, sem conferir o conteúdo, a FK antiga ou o UNIQUE → CONTRACT_GUARDA_NAO_RECONHECIDA; ausente ou precedida de outra instrução → CONTRACT_GUARDA_AUSENTE; citando outra tabela ou sem um literal → DO_EM_TABELA_ANTIGA', () => {
  const travas = '  LOCK TABLE public."AtividadeApontamento" IN ACCESS EXCLUSIVE MODE;\n  LOCK TABLE public."AbastecimentoBem" IN ACCESS EXCLUSIVE MODE;\n';
  for (const [de, para] of [
    ['  LOCK TABLE public."AbastecimentoBem" IN ACCESS EXCLUSIVE MODE;\n', ''],
    ['  LOCK TABLE public."AtividadeApontamento" IN ACCESS EXCLUSIVE MODE;\n', ''],
    ['"AbastecimentoBem" IN ACCESS EXCLUSIVE MODE;', '"AbastecimentoBem" IN SHARE MODE;'],
    ['"AtividadeApontamento" IN ACCESS EXCLUSIVE MODE;', '"AtividadeApontamento" IN ROW SHARE MODE;'],
    // A trava da referenciada que o ADD FOREIGN KEY pede (SHARE ROW EXCLUSIVE) não basta: o DROP CONSTRAINT pede ACCESS
    // EXCLUSIVE nela, e subir de trava no meio da transação fecha ciclo com o app (lê o apontamento, grava o abastecimento).
    ['"AtividadeApontamento" IN ACCESS EXCLUSIVE MODE;', '"AtividadeApontamento" IN SHARE ROW EXCLUSIVE MODE;'],
    [travas, '  LOCK TABLE public."AbastecimentoBem" IN ACCESS EXCLUSIVE MODE;\n  LOCK TABLE public."AtividadeApontamento" IN ACCESS EXCLUSIVE MODE;\n'],
    ["PERFORM set_config('lock_timeout', '5s', true);", "PERFORM set_config('lock_timeout', '0', true);"],
    ["PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '0', true);"],
    ['PERFORM pg_advisory_xact_lock(72707369);', 'PERFORM pg_advisory_xact_lock(1);'],
    ['p.atividade_id IS DISTINCT FROM a.atividade_id', 'p.atividade_id IS NULL'],
    ['AND array_length(conkey, 1) = 3)', ')'],
    ["     OR to_regclass('public.\"AtividadeApontamento_empresa_atividade_id_key\"') IS NOT NULL THEN", '     THEN'],
  ]) {
    assert.deepEqual(codigos(classificarContractFA(trocar(SQL_FA, de, para))), ['CONTRACT_GUARDA_NAO_RECONHECIDA'], de);
  }
  const inicio = SQL_FA.indexOf('-- Guarda: falha fechada');
  const fim = SQL_FA.indexOf('END $$;', inicio) + 'END $$;'.length;
  const semGuarda = SQL_FA.slice(0, inicio) + SQL_FA.slice(fim);
  assert.ok(!semGuarda.includes('pg_advisory_xact_lock'));
  assert.deepEqual(codigos(classificarContractFA(semGuarda)), ['CONTRACT_GUARDA_AUSENTE']);
  assert.deepEqual(codigos(classificarContractFA(`CREATE INDEX "x_idx" ON "AbastecimentoBem"("id");\n${SQL_FA}`)), ['CONTRACT_GUARDA_AUSENTE']);
  // Guarda (com hash repinado num contrato sintético) que cita outra tabela: só as 2 da entrada.
  const outra = trocar(SQL_FA, `OR to_regclass('public."AtividadeApontamento"') IS NULL THEN`, `OR to_regclass('public."AtividadeApontamento"') IS NULL OR to_regclass('public."Atividade"') IS NULL THEN`);
  const corpo = outra.replace(/--[^\n]*/g, '').match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  const c = classificarContractFA(outra, { contratos: { [NOME_FA]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_FA], guarda_sha256: sha256(corpo) } } });
  assert.deepEqual(codigos(c), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(c.violacoes.every((v) => v.detalhe === 'Atividade'), JSON.stringify(c.violacoes));
  const semLiteral = { [NOME_FA]: { ...MIGRATIONS_CONTRACT_APROVADAS[NOME_FA], literais_guarda: ['AbastecimentoBem'] } };
  const s = classificarMigrations([ler(NOME_FA)], { contratos: semLiteral });
  assert.deepEqual(codigos(s), ['DO_EM_TABELA_ANTIGA']);
  assert.ok(s.violacoes.every((v) => v.detalhe === 'AtividadeApontamento'));
  // 1 byte a mais no arquivo pinado → checksum divergente.
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_FA, sql: `${SQL_FA}\n` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B33h (D-PROD-217): o contrato é do NOME — o mesmo SQL com outro nome segue o caminho EXPAND e é recusado; sem a entrada, ou só com as doze anteriores, o nome real é recusado; os contratos não se servem entre si', () => {
  const outro = '20261116300001_outro_nome';
  const c = classificarMigrations([{ nome: outro, sql: SQL_FA }], { manifesto: { [outro]: sha256(SQL_FA) } });
  assert.equal(c.ok, false);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.contract, []);
  for (const codigo of ['DO_NAO_RECONHECIDO', 'UNIQUE_EM_TABELA_ANTIGA', 'ALTER_EM_TABELA_ANTIGA']) assert.ok(codigos(c).includes(codigo), codigo);
  assert.equal(classificarMigrations([ler(NOME_FA)], { contratos: {} }).ok, false);
  const anteriores = Object.fromEntries([NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_AC].map((n) => [n, MIGRATIONS_CONTRACT_APROVADAS[n]]));
  assert.equal(classificarMigrations([ler(NOME_FA)], { contratos: anteriores }).ok, false);
  for (const cl of [classificarContract, classificarContractT, classificarContractD, classificarContractK, classificarContractG, classificarContractP, classificarContractV, classificarContractPP, classificarContractTT, classificarContractDe(NOME_BC), classificarContractAB, classificarContractDe(NOME_AC)]) {
    assert.ok(codigos(cl(SQL_FA)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
  }
  for (const sql of [SQL_C, SQL_T, SQL_D, SQL_K, SQL_G, SQL_P, SQL_V, SQL_PP, SQL_TT, SQL_BC, SQL_AB, readFileSync(`backend/prisma/migrations/${NOME_AC}/migration.sql`, 'utf8')]) assert.ok(codigos(classificarContractFA(sql)).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'));
});

test('B33i (D-PROD-217): conferirReleaseContract — a D-PROD-217 sozinha só com --contract D-PROD-217 exato; junto com a D-PROD-211 ou outra CONTRACT é CONTRACT_NAO_ISOLADO; --contract D-PROD-217 sem CONTRACT é inesperado', () => {
  const comFA = classificarMigrations([ler(NOME_FA)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_FA], classificacao: comFA, autorizacao: 'D-PROD-217' }), { ok: true, codigo: null });
  for (const autorizacao of ['D-PROD-162', 'D-PROD-200', 'D-PROD-210', 'D-PROD-211', 'D-PROD-212', '', undefined, null, 'd-prod-216', ' D-PROD-217', 'D-PROD-217 ', 'D-PROD-21', 'D-PROD-2170']) {
    assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_FA], classificacao: comFA, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' }, String(autorizacao));
  }
  for (const lote of [[NOME_AB, NOME_FA], [NOME_BC, NOME_FA], [NOME_AC, NOME_FA], [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_AC, NOME_FA]]) {
    const c = classificarMigrations(lote.map(ler));
    assert.deepEqual(c.violacoes, []);
    assert.equal(c.contract.length, lote.length);
    for (const autorizacao of ['D-PROD-211', 'D-PROD-216', 'D-PROD-217', undefined]) {
      assert.deepEqual(conferirReleaseContract({ nomesNovas: lote, classificacao: c, autorizacao }), { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' }, `${lote.length} CONTRACT, ${autorizacao}`);
    }
  }
  const semFA = classificarMigrations([ler(NOME_MO)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_MO], classificacao: semFA, autorizacao: 'D-PROD-217' }), { ok: false, codigo: 'CONTRACT_INESPERADO' });
});

test('B33j (D-PROD-217): envDoDeployMigrate — MIGRATION_CONTRACT_AUTORIZADO=D-PROD-217 só com a D-PROD-217 sozinha e --contract D-PROD-217; outra decisão ou outra CONTRACT junto não autorizam; nunca herdado', () => {
  const comFA = classificarMigrations([ler(NOME_FA)]);
  const comAB = classificarMigrations([ler(NOME_AB), ler(NOME_FA)]);
  const herdado = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'herdado' };
  const a = envDoDeployMigrate({ env: herdado, classificacao: comFA, autorizacao: 'D-PROD-217' });
  assert.equal(a.MIGRATION_CONTRACT_AUTORIZADO, 'D-PROD-217');
  assert.equal(a.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  assert.equal(herdado.MIGRATION_CONTRACT_AUTORIZADO, 'herdado');
  const base = { PATH: '/bin', MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-217' };
  for (const [classificacao, autorizacao] of [[comFA, 'D-PROD-211'], [comFA, undefined], [comFA, 'd-prod-216'], [comFA, ' D-PROD-217 '], [comAB, 'D-PROD-217'], [comAB, 'D-PROD-211']]) {
    const e = envDoDeployMigrate({ env: base, classificacao, autorizacao });
    assert.equal('MIGRATION_CONTRACT_AUTORIZADO' in e, false, `${classificacao.contract.length} CONTRACT, ${autorizacao}: nunca herdado`);
    assert.equal(e.MIGRATION_EXIGIR_CONFERENCIA, 'sim');
  }
});

test('B33k (D-PROD-217): contractsPendentes com as treze CONTRACT locais — a partida da aplicação em produção (as doze anteriores concluídas, a D-PROD-216 por último entre elas; a D-PROD-215 é EXPAND) deixa só a D-PROD-217 pendente; histórico vazio, as treze; aberta ou revertida continua pendente; todas concluídas, nenhuma', () => {
  const linha = (n, extra = {}) => ({ migration_name: n, checksum: 'c', finished_at: new Date(), rolled_back_at: null, ...extra });
  const locais = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_AC, NOME_FA];
  const PEND = { nome: NOME_FA, decisao: 'D-PROD-217' };
  const producao = [NOME_C, NOME_T, NOME_D, NOME_K, NOME_G, NOME_P, NOME_V, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_AC].map((n) => linha(n));
  assert.deepEqual(contractsPendentes({ locais, linhas: producao }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [] }).map((p) => p.decisao), ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200', 'D-PROD-208', 'D-PROD-209', 'D-PROD-210', 'D-PROD-211', 'D-PROD-216', 'D-PROD-217']);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_FA)] }), []);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_FA, { finished_at: null })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais, linhas: [...producao, linha(NOME_FA, { rolled_back_at: new Date() })] }), [PEND]);
  assert.deepEqual(contractsPendentes({ locais: locais.filter((n) => n !== NOME_FA), linhas: producao }), []);
});

test('B33l (D-PROD-217): runner real sobre a release do reforço — análise local declara a FK recriada; verificar/aplicar exigem --contract D-PROD-217 exato ANTES de conectar; nunca imprime URL', () => {
  const repo = repoDaReleaseContract(NOME_FA);
  const run = runnerDaRelease(repo);
  try {
    const analise = run(SEM_ALVO);
    assert.equal(analise.status, 0, analise.stderr);
    const rotulo = analise.stdout.split('\n').find((l) => l.includes('ANÁLISE LOCAL OK'));
    // O rótulo das constraints recriadas é o de sempre ("CHECKs alargados"): aqui, a FK do apontamento, recriada com o mesmo nome.
    assert.equal(rotulo, 'premerge-migrate: ANÁLISE LOCAL OK (CONTRACT D-PROD-217: 1 CHECKs alargados) — alvo remoto NÃO verificado (isto não autoriza aplicar; use --verificar-alvo)');
    const json = JSON.parse(analise.stdout.slice(0, analise.stdout.lastIndexOf('}') + 1));
    assert.equal(json.modo, 'CONTRACT');
    assert.equal(json.expand, false);
    assert.deepEqual(json.migrations_novas, [NOME_FA]);
    assert.deepEqual(json.contract, [CONTRACT_FA]);
    assert.deepEqual(json.tabelas_novas, []);
    assert.deepEqual(json.colunas_novas_em_tabelas_antigas, []);
    assert.deepEqual(json.violacoes, []);
    assert.equal(run(SEM_ALVO, '--contract', 'D-PROD-217').status, 0);
    const semConfig = run(SEM_ALVO, '--aplicar', '--contract', 'D-PROD-217');
    assert.equal(semConfig.status, 3);
    assert.match(semConfig.stderr, /ALVO_SEM_CONFIGURACAO/);
    const recusas = [
      run(COM_ALVO, '--verificar-alvo'), run(COM_ALVO, '--aplicar'),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-211'), run(COM_ALVO, '--aplicar', '--contract', 'D-PROD-212'),
      run(COM_ALVO, '--aplicar', '--contract', 'd-prod-216'), run(COM_ALVO, '--verificar-alvo', '--contract', ' D-PROD-217 '),
      run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-2170'), run(COM_ALVO, '--verificar-alvo', '--contract'),
    ];
    for (const r of recusas) recusadoSemConectar(r, 'D-PROD-217');
    const certo = run(COM_ALVO, '--verificar-alvo', '--contract', 'D-PROD-217');
    assert.equal(certo.status, 3);
    assert.match(certo.stderr, /PREMERGE_MIGRATIONS_NAO_COMPROVADAS/);
    semSegredo(certo);
  } finally {
    rmSync(repo.dir, { recursive: true, force: true });
  }
});

test('B33m (D-PROD-217/D-PROD-216): ordem de produção — alvo com as 64 da main concluídas (por último a Área ligada à Cultura, D-PROD-216, depois do Cadastro de Culturas, D-PROD-215): o histórico confere, a única pendente é a D-PROD-217 e a barreira do CONTRACT a exige; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 65 e nada pendente (produção hoje); nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-217 o reforço era a pasta de nome mais recente; a Medição de Forragem (D-PROD-219,
  // `20261117200000_medicao_forragem`, ver B34k) veio depois dele, em release seguinte: 65 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_FA);
  assert.equal(locais.length, 65);
  assert.ok(todas.some((l) => l.nome === NOME_MF) && !locais.some((l) => l.nome === NOME_MF), NOME_MF);
  assert.ok(locais.every((l) => l.nome <= NOME_FA), 'na época, o reforço era a migration de nome mais recente: a ordem do repositório era a de produção');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // A partida da aplicação: as 62 de B30m (depois da D-PROD-211), na ordem em que foram concluídas, a D-PROD-215 (B31k)
  // e por último a D-PROD-216 (B32k).
  const fora = [NOME_FA, NOME_AC, NOME_CU, NOME_AB, NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 64);
  assert.deepEqual(linhas.slice(-3).map((l) => l.migration_name), [NOME_AB, NOME_CU, NOME_AC]);
  // As três últimas concluídas com o checksum do arquivo (os mesmos que o preflight do runbook confere: a D-PROD-211 e a
  // anterior, D-PROD-216).
  assert.equal(linhas.at(-3).checksum, '6dfc825cb908c28e903e66b25d16f2628db5da2cb50b9af73c6f1711b7faa436');
  assert.equal(linhas.at(-2).checksum, '37a71c46f138f457022fbab8316d645eb4f39a6e2a3ddfe4c8a3394e19665715');
  assert.equal(linhas.at(-1).checksum, 'e7fd7ee674a8cadff6c4b9fc9ee496e04d9157b19f231e97bff1abb758d8ff26');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_FA], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_FA, decisao: 'D-PROD-217' }]);
  // Sem a D-PROD-216 concluída (a partida das tentativas anteriores), as duas CONTRACT pendem e o runner recusaria as duas
  // juntas; sem a D-PROD-215 também, pendem as três (a EXPAND não pede decisão).
  const semAC = linhas.filter((l) => l.migration_name !== NOME_AC);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: semAC }).pendentes, [NOME_AC, NOME_FA]);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: semAC }), [{ nome: NOME_AC, decisao: 'D-PROD-216' }, { nome: NOME_FA, decisao: 'D-PROD-217' }]);
  const semCU = semAC.filter((l) => l.migration_name !== NOME_CU);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: semCU }).pendentes, [NOME_CU, NOME_AC, NOME_FA]);
  const linhaFA = (checksum, extra = {}) => ({ migration_name: NOME_FA, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_AB], MIGRATIONS_APROVADAS[NOME_CU], MIGRATIONS_APROVADAS[NOME_AC], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_FA].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaFA(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaFA(MIGRATIONS_APROVADAS[NOME_FA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  // Produção hoje (postcheck de 2026-11-17): 65 concluídas, a D-PROD-217 por último com o checksum do arquivo; nada pendente.
  const depois = [...linhas, linhaFA(MIGRATIONS_APROVADAS[NOME_FA])];
  assert.equal(depois.length, 65);
  assert.equal(depois.at(-1).checksum, '1ee8d5a3c3dd64e59d27459bd51224795b69f691c7358088fd5bbec375561c0e');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B34a (D-PROD-219): a Medição de Forragem classificada SOZINHA, como na release: ok, EXPAND puro, exatamente a tabela nova, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados', () => {
  const c = classificarMigrations([ler(NOME_MF)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, NOVAS_MF);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_MF], sha256(readFileSync(`backend/prisma/migrations/${NOME_MF}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_MF], '66f5fb51b3d2c92419bd8d2320f33b7c632b03edf29a0b598686622e92e7b62f');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_MF), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_MF), 'o RLS da nova é corpo pinado');
  assert.equal(NOMES.at(-75), NOME_MF, 'a décima primeira a contar do fim do manifesto (D-PROD-274: os campos por tipo também; D-PROD-272: o ajuste de inventário também; D-PROD-265: a data de término do apontamento também; D-PROD-264: a saída manual do Estoque também; D-PROD-259: os motivos das Entradas também; D-PROD-223: os dias de descanso, D-PROD-249: as áreas da atividade e D-PROD-257: as Entradas do Estoque vieram depois)');
  assert.equal(NOMES.at(-76), NOME_FA, 'depois do reforço (D-PROD-217)');
});

test('B34b (D-PROD-219): o mesmo arquivo com DDL em tabela antiga (coluna NOT NULL em AreaPastagem, CHECK em CADCULTURAS, UNIQUE em AreaPastagem), DML (semente ou backfill) ou o RLS citando tabela antiga é recusado (a allowlist EXPAND não afrouxou)', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_MF}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_MF, sql: s }], { manifesto: { [NOME_MF]: sha256(s) } });
  for (const [ruim, codigo] of [
    ['ALTER TABLE "AreaPastagem" ADD COLUMN "ultima_medicao_id" VARCHAR(64) NOT NULL;', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "CADCULTURAS" ADD CONSTRAINT "x_check" CHECK ("nome" <> \'\');', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "AreaPastagem"("nome");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['INSERT INTO "MEDICAOFORRAGEM" ("id", "metodo") VALUES (\'x\', \'OLHO\');', 'SQL_NAO_RECONHECIDO'],
    ['UPDATE "AreaPastagem" SET "tipo_pastagem" = \'MARANDU\';', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const doAntiga = comManifesto(trocar(sql, "ARRAY['MEDICAOFORRAGEM']", "ARRAY['MEDICAOFORRAGEM', 'AreaPastagem']"));
  assert.deepEqual(codigos(doAntiga), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  assert.deepEqual(classificarMigrations([{ nome: NOME_MF, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B34k (D-PROD-219/D-PROD-217): ordem de produção no dia da D-PROD-219 — alvo com as 65 da main concluídas (por último o reforço, D-PROD-217): o histórico confere, a única pendente é a Medição de Forragem, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 66 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-219 a Medição de Forragem era a pasta de nome mais recente; os dias de descanso (D-PROD-223,
  // `20261117300000_descanso_e_alturas_por_area`, ver B35k) vieram depois, em release seguinte: 66 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_MF);
  assert.equal(locais.length, 66);
  assert.ok(todas.some((l) => l.nome === NOME_DD) && !locais.some((l) => l.nome === NOME_DD), NOME_DD);
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 65 de B33m (depois da D-PROD-217), na ordem em que foram concluídas; por último a D-PROD-217.
  const fora = [NOME_MF, NOME_FA, NOME_AC, NOME_CU, NOME_AB, NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 65);
  assert.equal(linhas.at(-1).migration_name, NOME_FA);
  // A anterior concluída com o checksum do arquivo (o mesmo que a guarda do caminho B confere).
  assert.equal(linhas.at(-1).checksum, '1ee8d5a3c3dd64e59d27459bd51224795b69f691c7358088fd5bbec375561c0e');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_MF], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaMF = (checksum, extra = {}) => ({ migration_name: NOME_MF, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_FA], MIGRATIONS_APROVADAS[NOME_AC], 'manual', DO_MF]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaMF(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaMF(MIGRATIONS_APROVADAS[NOME_MF], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaMF(MIGRATIONS_APROVADAS[NOME_MF])];
  assert.equal(depois.length, 66);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B35a (D-PROD-223): os dias de descanso e os parâmetros do pasto classificados SOZINHOS, como na release: ok, EXPAND puro, só as 4 colunas anuláveis, nenhuma tabela nova, nenhum CONTRACT; checksum pinado', () => {
  const c = classificarMigrations([ler(NOME_DD)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['AreaPastagem.altura_entrada_cm', 'AreaPastagem.altura_saida_cm', 'AreaPastagem.dias_descanso', 'CADCULTURAS.dias_descanso']);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_DD], sha256(readFileSync(`backend/prisma/migrations/${NOME_DD}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_DD], 'c391e4b0c28dbefdafa8d0819d948efde952bf8ee5adc20ff58aa930239b477e');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_DD), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-74), NOME_DD, 'a décima a contar do fim do manifesto (D-PROD-274: os campos por tipo também; D-PROD-272: o ajuste de inventário também; D-PROD-265: a data de término do apontamento também; D-PROD-264: a saída manual do Estoque também; D-PROD-259: os motivos das Entradas também; D-PROD-249: as áreas da atividade e D-PROD-257: as Entradas do Estoque vieram depois)');
  assert.equal(NOMES.at(-75), NOME_MF, 'depois da Medição de Forragem (D-PROD-219)');
});

test('B35b (D-PROD-223): o mesmo arquivo com CHECK em CADCULTURAS ou AreaPastagem, coluna NOT NULL ou semente dos dias (UPDATE) é recusado; byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_DD}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_DD, sql: s }], { manifesto: { [NOME_DD]: sha256(s) } });
  for (const ruim of [
    'ALTER TABLE "CADCULTURAS" ADD CONSTRAINT "CADCULTURAS_dias_descanso_check" CHECK ("dias_descanso" BETWEEN 1 AND 365);',
    'ALTER TABLE "CADCULTURAS" ADD COLUMN "dias_minimos" INTEGER NOT NULL;',
    'UPDATE "CADCULTURAS" SET "dias_descanso" = 30 WHERE "codigo" = \'001\';',
    'ALTER TABLE "AreaPastagem" ADD CONSTRAINT "AreaPastagem_alturas_check" CHECK ("altura_saida_cm" < "altura_entrada_cm");',
    'ALTER TABLE "AreaPastagem" ADD COLUMN "dias_minimos" INTEGER NOT NULL;',
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.length > 0, ruim);
  }
  assert.deepEqual(classificarMigrations([{ nome: NOME_DD, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B35k (D-PROD-223/D-PROD-219): ordem de produção no dia da D-PROD-223 — alvo com as 66 da main concluídas (por último a Medição de Forragem, D-PROD-219): o histórico confere, a única pendente são os dias de descanso, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 67 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // No dia da D-PROD-223 os dias de descanso eram a migration de nome mais recente; as áreas da atividade (D-PROD-249,
  // ver B36k) vieram depois.
  const locais = todas.filter((l) => l.nome <= NOME_DD);
  assert.equal(locais.length, 67);
  assert.ok(!locais.some((l) => l.nome === NOME_ARA));
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 66 de B34k (depois da D-PROD-219), na ordem em que foram concluídas; por último a D-PROD-219.
  const fora = [NOME_DD, NOME_MF, NOME_FA, NOME_AC, NOME_CU, NOME_AB, NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 66);
  assert.equal(linhas.at(-1).migration_name, NOME_MF);
  // A anterior concluída com o checksum do arquivo (o mesmo que a guarda do caminho B confere).
  assert.equal(linhas.at(-1).checksum, '66f5fb51b3d2c92419bd8d2320f33b7c632b03edf29a0b598686622e92e7b62f');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_DD], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaDD = (checksum, extra = {}) => ({ migration_name: NOME_DD, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MF], MIGRATIONS_APROVADAS[NOME_FA], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaDD(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaDD(MIGRATIONS_APROVADAS[NOME_DD], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaDD(MIGRATIONS_APROVADAS[NOME_DD])];
  assert.equal(depois.length, 67);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B36a (D-PROD-249): as áreas da atividade classificadas SOZINHAS, como na release: ok, modo CONTRACT (CONVERSÃO, sem DROP), a tabela nova AtividadeArea, a coluna nova no descritor, o backfill e a FK na cauda; checksum, guarda, RLS e texto pinados; a última do manifesto', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_ARA}/migration.sql`, 'utf8');
  const c = classificarMigrations([ler(NOME_ARA)]);
  assert.deepEqual(c.violacoes, []);
  assert.deepEqual([c.ok, c.expand, c.modo], [true, false, 'CONTRACT']);
  assert.deepEqual(c.tabelas_novas, ['AtividadeArea']);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_ARA]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_ARA], sha256(sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_ARA], '098f0d06d45922886f64cb4e2f4bd00644dac26b833e8020feeed2632d31ec06');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_ARA];
  assert.equal(Object.isFrozen(k), true);
  assert.equal(k.guarda_sha256, '0afbc9bb3eab69cdbe52452425b0829c74c68398d44fc81781e70b8c4800ab7e');
  assert.deepEqual([...k.drop], []);
  assert.equal(k.drop_no_fim, undefined);
  assert.deepEqual([...k.literais_guarda], ['AreaPastagem', 'Atividade', 'AtividadeApontamento', 'CONCLUIDA']);
  assert.deepEqual([...k.alter_antigas], ['ALTER TABLE "AtividadeApontamento" ADD COLUMN "atividade_area_id" VARCHAR(64)']);
  assert.equal(k.conversao.length, 3);
  assert.ok(DO_RLS_APROVADOS.includes('7121f5a6d09747d8c3479411ef0be47cc92eb9a11cf59865429134b18fdd6984'), 'o RLS da nova é corpo pinado');
  assert.equal(NOMES.at(-73), NOME_ARA, 'a nona a contar do fim do manifesto (D-PROD-257: as Entradas do Estoque, D-PROD-259: os motivos delas, D-PROD-264: a saída manual, D-PROD-265: a data de término, D-PROD-272: o ajuste de inventário e D-PROD-274: os campos por tipo vieram depois)');
  assert.equal(NOMES.at(-72), '20261119100000_estoque_entradas', 'a oitava a contar do fim do manifesto: as Entradas do Estoque (D-PROD-257), EXPAND');
  assert.equal(NOMES.at(-71), '20261119200000_estoque_entradas_motivos', 'a sétima a contar do fim do manifesto: os motivos das Entradas (D-PROD-259), CONTRACT');
  assert.equal(NOMES.at(-70), '20261120100000_estoque_saidas', 'a sexta a contar do fim do manifesto: a saída manual do Estoque (D-PROD-264), EXPAND');
  assert.equal(NOMES.at(-69), '20261120200000_apontamento_data_termino', 'a quinta a contar do fim do manifesto: a data de término do apontamento (D-PROD-265), CONTRACT');
  assert.equal(NOMES.at(-68), '20261120300000_estoque_ajustes', 'a quarta a contar do fim do manifesto: o ajuste de inventário (D-PROD-272), EXPAND');
  assert.equal(NOMES.at(-67), '20261121100000_atividade_campos_por_tipo', 'a antepenúltima do manifesto: os campos por tipo (D-PROD-274), EXPAND');
  assert.equal(NOMES.at(-74), NOME_DD, 'depois dos dias de descanso (D-PROD-223)');
});

test('B36b (D-PROD-249): o mesmo arquivo sem a FK na cauda, com a FK no resto, com o backfill trocado, com DML a mais, com DROP ou com a guarda mexida é recusado; byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_ARA}/migration.sql`, 'utf8');
  const c = (s) => classificarMigrations([{ nome: NOME_ARA, sql: s }], { manifesto: { [NOME_ARA]: sha256(s) } });
  const fk = sql.slice(sql.indexOf('ALTER TABLE "AtividadeApontamento" ADD CONSTRAINT'));
  const semFk = sql.replace(fk, '');
  assert.ok(codigos(c(semFk)).includes('CONTRACT_CONVERSAO_FORA_DO_CONTRATO'), 'sem a FK na cauda');
  // A FK antes do backfill (no resto): a allowlist EXPAND recusa a FK de 4 colunas de tabela antiga.
  const fkNoResto = trocar(semFk, '-- Supabase Data API', `${fk.trim()}\n\n-- Supabase Data API`);
  assert.equal(c(fkNoResto).ok, false, 'a FK no resto');
  assert.ok(codigos(c(trocar(sql, "'ara_' || a.\"id\"", "'x_' || a.\"id\""))).includes('CONTRACT_CONVERSAO_FORA_DO_CONTRATO'), 'o backfill trocado');
  assert.equal(c(`${sql}\nDELETE FROM "AtividadeArea";\n`).ok, false, 'DML a mais no fim');
  assert.equal(c(trocar(sql, '-- CreateTable', 'DROP TABLE "Lote";\n-- CreateTable')).ok, false, 'DROP no resto');
  assert.ok(codigos(c(trocar(sql, "PERFORM set_config('lock_timeout', '5s', true);", "PERFORM set_config('lock_timeout', '50s', true);"))).includes('CONTRACT_GUARDA_NAO_RECONHECIDA'), 'a guarda mexida');
  assert.ok(codigos(c(trocar(sql, 'ADD COLUMN "atividade_area_id" VARCHAR(64);', 'ADD COLUMN "atividade_area_id" VARCHAR(64) NOT NULL;'))).includes('CONTRACT_ALTER_FORA_DO_CONTRATO'), 'a coluna NOT NULL');
  assert.deepEqual(classificarMigrations([{ nome: NOME_ARA, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B36k (D-PROD-249/D-PROD-223): ordem de produção hoje — alvo com as 67 da main concluídas (por último os dias de descanso, D-PROD-223): o histórico confere, a única pendente são as áreas da atividade e a barreira do CONTRACT a exige; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 68 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const raiz = 'backend/prisma/migrations';
  // D-PROD-259: "hoje" é o dia da D-PROD-249; os motivos das Entradas (D-PROD-259, ver B37k) vieram depois: 69 pastas.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }))
    .filter((l) => l.nome <= '20261119100000_estoque_entradas');
  assert.equal(locais.length, 69);
  assert.ok(locais.every((l) => l.nome <= '20261119100000_estoque_entradas'), 'as Entradas do Estoque (D-PROD-257) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 67 de B35k (depois da D-PROD-223), na ordem em que foram concluídas; por último a D-PROD-223.
  const NOME_ENT = '20261119100000_estoque_entradas';
  const fora = [NOME_ENT, NOME_ARA, NOME_DD, NOME_MF, NOME_FA, NOME_AC, NOME_CU, NOME_AB, NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 67);
  assert.equal(linhas.at(-1).migration_name, NOME_DD);
  assert.equal(linhas.at(-1).checksum, 'c391e4b0c28dbefdafa8d0819d948efde952bf8ee5adc20ff58aa930239b477e');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_ARA, NOME_ENT], falhas: [] });
  const invertido = conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() });
  assert.deepEqual({ ...invertido, pendentes: [...invertido.pendentes].sort() }, { ...h, pendentes: [...h.pendentes].sort() });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_ARA, decisao: 'D-PROD-249' }]);
  const linhaARA = (checksum, extra = {}) => ({ migration_name: NOME_ARA, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_DD], MIGRATIONS_APROVADAS[NOME_FA], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaARA(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaARA(MIGRATIONS_APROVADAS[NOME_ARA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaARA(MIGRATIONS_APROVADAS[NOME_ARA])];
  assert.equal(depois.length, 68);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [NOME_ENT], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
  // D-PROD-257: as Entradas do Estoque (EXPAND) sobem depois das áreas da atividade, pelo caminho normal de deploy; com elas, 69 e nada pendente.
  const comEntradas = [...depois, { migration_name: NOME_ENT, checksum: MIGRATIONS_APROVADAS[NOME_ENT], finished_at: new Date(t0 + 100_000), rolled_back_at: null }];
  assert.equal(comEntradas.length, 69);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: comEntradas }), { ok: true, codigo: null, pendentes: [], falhas: [] });
});

test('B37a (D-PROD-259): os motivos das Entradas classificados SOZINHOS, como na release: ok, modo CONTRACT, a tabela nova MotivoEntradaEstoque, a coluna motivo_id no caminho EXPAND, o descritor com os CHECKs, as colunas e as FKs; checksum, guarda, RLS e texto pinados', () => {
  const c = classificarMigrations([ler(NOME_EEM)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, ['MotivoEntradaEstoque']);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, ['EntradaEstoque.motivo_id']);
  assert.deepEqual(c.contract, [CONTRACT_EEM]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_EEM], sha256(ler(NOME_EEM).sql));
  assert.equal(MIGRATIONS_CONTRACT_APROVADAS[NOME_EEM].guarda_sha256, 'a6db1e3e10a7cef99976c687b88c46ad7555528a3bbcce9a41fed61ac841a0b1');
  assert.ok(DO_RLS_APROVADOS.includes('82d403a361510ea74e0216379f21912e5a4b68493eac13786fbbb9334f8c0f70'));
  assert.equal(NOMES.at(-71), NOME_EEM, 'a sétima a contar do fim do manifesto (D-PROD-264: a saída manual do Estoque, D-PROD-265: a data de término, D-PROD-272: o ajuste de inventário e D-PROD-274: os campos por tipo vieram depois)');
  assert.equal(NOMES.at(-70), NOME_SAI, 'a sexta a contar do fim do manifesto: a saída manual do Estoque (D-PROD-264), EXPAND');
  assert.equal(NOMES.at(-69), NOME_DT, 'a quinta a contar do fim do manifesto: a data de término do apontamento (D-PROD-265), CONTRACT');
  assert.equal(NOMES.at(-68), NOME_AJU, 'a quarta a contar do fim do manifesto: o ajuste de inventário (D-PROD-272), EXPAND');
  assert.equal(NOMES.at(-67), NOME_CPT, 'a antepenúltima do manifesto: os campos por tipo (D-PROD-274), EXPAND');
});

test('B37b (D-PROD-259): o mesmo arquivo com a guarda mexida, um CHECK diferente, uma FK com CASCADE ou a FK do motivo para tabela antiga é recusado', () => {
  const sql = ler(NOME_EEM).sql;
  const classificarEEM = classificarContractDe(NOME_EEM);
  assert.equal(classificarEEM(sql).ok, true, 'o original passa com o manifesto sintético');
  const variacoes = {
    guarda: trocar(sql, "LOCK TABLE public.\"EntradaEstoque\", public.\"EntradaEstoqueItem\", public.\"EntradaEstoqueEvento\" IN ACCESS EXCLUSIVE MODE;", ''),
    check: trocar(sql, "CHECK (\"motivo\" IN ('SALDO_IMPLANTACAO', 'ENTRADA'))", "CHECK (\"motivo\" IN ('SALDO_IMPLANTACAO', 'ENTRADA', 'X'))"),
    cascade: trocar(sql, 'REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT', 'REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE CASCADE'),
    fkAntiga: trocar(sql, 'REFERENCES "MotivoEntradaEstoque"("cliente_id", "id")', 'REFERENCES "Produto"("cliente_id", "id")'),
  };
  for (const [nome, v] of Object.entries(variacoes)) assert.equal(classificarEEM(v).ok, false, nome);
});

test('B37k (D-PROD-259/D-PROD-257): ordem de produção hoje — alvo com as 69 da main concluídas (por último as Entradas do Estoque, D-PROD-257, 2026-11-19 17:54:41 UTC): o histórico confere, a única pendente são os motivos e a barreira do CONTRACT a exige; depois dela, 70 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-264: "hoje" é o dia da D-PROD-259; a saída manual do Estoque (D-PROD-264, ver B38k) veio depois: 70 pastas.
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  const locais = todas.filter((l) => l.nome <= NOME_EEM);
  for (const n of [NOME_SAI, NOME_DT, NOME_AJU, NOME_CPT]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.equal(locais.length, 70);
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_EEM).map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 69);
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_EEM], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_EEM, decisao: 'D-PROD-259' }]);
  const depois = [...linhas, { migration_name: NOME_EEM, checksum: MIGRATIONS_APROVADAS[NOME_EEM], finished_at: new Date(t0 + 99_000), rolled_back_at: null }];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B38a (D-PROD-264): a saída manual do Estoque classificada SOZINHA, como na release: ok, EXPAND puro, exatamente as 4 tabelas novas, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados', () => {
  const c = classificarMigrations([ler(NOME_SAI)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas].sort(), NOVAS_SAI);
  assert.equal(c.tabelas_novas.length, 4);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_SAI], sha256(readFileSync(`backend/prisma/migrations/${NOME_SAI}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_SAI], '3cc70cddeb743261344ea1641f2e81e6294ed31d077fbef812f55444888114e0');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_SAI), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_SAI), 'o RLS das novas é corpo pinado');
  assert.equal(NOMES.at(-70), NOME_SAI, 'a sexta a contar do fim do manifesto (D-PROD-265: a data de término, D-PROD-272: o ajuste de inventário e D-PROD-274: os campos por tipo vieram depois)');
  assert.equal(NOMES.at(-69), NOME_DT, 'a quinta a contar do fim do manifesto: a data de término do apontamento (D-PROD-265), CONTRACT');
  assert.equal(NOMES.at(-68), NOME_AJU, 'a quarta a contar do fim do manifesto: o ajuste de inventário (D-PROD-272), EXPAND');
  assert.equal(NOMES.at(-67), NOME_CPT, 'a antepenúltima do manifesto: os campos por tipo (D-PROD-274), EXPAND');
  assert.equal(NOMES.at(-71), NOME_EEM, 'depois dos motivos das Entradas (D-PROD-259)');
});

test('B38b (D-PROD-264): o mesmo arquivo com DDL em tabela antiga (coluna NOT NULL em MovimentacaoEstoque, CHECK em Produto, UNIQUE em LocalEstoque), DML (semente dos motivos ou backfill) ou o RLS citando tabela antiga é recusado (a allowlist EXPAND não afrouxou); byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_SAI}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_SAI, sql: s }], { manifesto: { [NOME_SAI]: sha256(s) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const [ruim, codigo] of [
    ['ALTER TABLE "MovimentacaoEstoque" ADD COLUMN "saida_id" VARCHAR(64) NOT NULL;', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "Produto" ADD CONSTRAINT "x_check" CHECK ("nome" <> \'\');', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "LocalEstoque"("nome");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['INSERT INTO "MotivoSaidaEstoque" ("id", "cliente_id", "nome", "chave", "updatedAt") VALUES (\'x\', \'c\', \'Consumo\', \'consumo\', now());', 'SQL_NAO_RECONHECIDO'],
    ['UPDATE "MovimentacaoEstoque" SET "observacao" = \'saida\';', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const doAntiga = comManifesto(trocar(sql, "'SaidaEstoqueEvento'];", "'SaidaEstoqueEvento', 'MovimentacaoEstoque'];"));
  assert.deepEqual(codigos(doAntiga), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  assert.deepEqual(classificarMigrations([{ nome: NOME_SAI, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B38k (D-PROD-264/D-PROD-259): ordem de produção hoje — alvo com as 70 da main concluídas (por último os motivos das Entradas, D-PROD-259, 2026-11-19 19:33:14 UTC): o histórico confere, a única pendente é a saída manual, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 71 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const NOME_ENT = '20261119100000_estoque_entradas';
  const raiz = 'backend/prisma/migrations';
  // D-PROD-265/D-PROD-272/D-PROD-274: "hoje" é o dia da D-PROD-264; a data de término do apontamento (D-PROD-265, ver B39k), o ajuste de inventário (D-PROD-272, ver B40k) e os campos por tipo (D-PROD-274, ver B41k) vieram depois: 71 pastas; a reforma (D-PROD-276, ver B42k), também depois.
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  const locais = todas.filter((l) => l.nome <= NOME_SAI);
  for (const n of [NOME_DT, NOME_AJU, NOME_CPT]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.equal(locais.length, 71);
  assert.ok(locais.every((l) => l.nome <= NOME_SAI), 'no dia dela, a saída manual do Estoque (D-PROD-264) era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 68 de B36k (por último as áreas da atividade, D-PROD-249), depois as Entradas do Estoque (D-PROD-257,
  // 2026-11-19 17:54:41 UTC) e, por último, os motivos delas (D-PROD-259, 2026-11-19 19:33:14 UTC).
  const fora = [NOME_SAI, NOME_EEM, NOME_ENT, NOME_ARA, NOME_DD, NOME_MF, NOME_FA, NOME_AC, NOME_CU, NOME_AB, NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA, NOME_ENT, NOME_EEM].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 70);
  assert.deepEqual(linhas.slice(-3).map((l) => l.migration_name), [NOME_ARA, NOME_ENT, NOME_EEM]);
  // A anterior concluída com o checksum do arquivo (o pinado no manifesto).
  assert.equal(linhas.at(-1).checksum, 'ebb37b6886e71847c61eaab28e1c90a7c29069f6e3924055dfb65e7adf101c25');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_SAI], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaSAI = (checksum, extra = {}) => ({ migration_name: NOME_SAI, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_EEM], MIGRATIONS_APROVADAS[NOME_ENT], 'manual', DO_SAI]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaSAI(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaSAI(MIGRATIONS_APROVADAS[NOME_SAI], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaSAI(MIGRATIONS_APROVADAS[NOME_SAI])];
  assert.equal(depois.length, 71);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B39a (D-PROD-265): a data de término do apontamento classificada SOZINHA, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND, nenhuma tabela removida e o descritor com a coluna e o CHECK ADICIONADOS; checksum, guarda e texto pinados; a antepenúltima do manifesto (D-PROD-272: o ajuste de inventário e D-PROD-274: os campos por tipo vieram depois)', () => {
  const c = classificarMigrations([ler(NOME_DT)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_DT]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_DT], sha256(readFileSync(`backend/prisma/migrations/${NOME_DT}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_DT], 'a1f8a13c782cfc4fe3d3050749ebb0663eb943d039231db0490ce89fea90c84b');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_DT];
  assert.equal(Object.isFrozen(k), true);
  assert.deepEqual([k.decisao, k.guarda_sha256, [...k.drop], [...k.literais_guarda]], ['D-PROD-265', GUARDA_DT, [], ['AtividadeApontamento']]);
  assert.deepEqual([...k.alter_antigas], [...ALTER_DT]);
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
  assert.equal(NOMES.at(-69), NOME_DT, 'a quinta a contar do fim do manifesto (D-PROD-272: o ajuste de inventário e D-PROD-274: os campos por tipo vieram depois)');
  assert.equal(NOMES.at(-68), NOME_AJU, 'a quarta a contar do fim do manifesto: o ajuste de inventário (D-PROD-272), EXPAND');
  assert.equal(NOMES.at(-67), NOME_CPT, 'a antepenúltima do manifesto: os campos por tipo (D-PROD-274), EXPAND');
  assert.equal(NOMES.at(-70), NOME_SAI, 'depois da saída manual do Estoque (D-PROD-264)');
});

test('B39b (D-PROD-265): o mesmo arquivo com a coluna NOT NULL ou com DEFAULT, o CHECK trocado ou NOT VALID, DML (backfill), índice único ou DROP é recusado; guarda alterada ou ausente também; o contrato é do NOME; sozinho no caminho EXPAND, DATE e CHECK em tabela antiga continuam recusados', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_DT}/migration.sql`, 'utf8');
  const classificarDT = classificarContractDe(NOME_DT);
  assert.equal(classificarDT(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const [de, para] of [
    ['ADD COLUMN "data_termino" DATE;', 'ADD COLUMN "data_termino" DATE NOT NULL;'],
    ['ADD COLUMN "data_termino" DATE;', 'ADD COLUMN "data_termino" DATE DEFAULT CURRENT_DATE;'],
    ['"data_termino" >= "data_operacional");', '"data_termino" > "data_operacional");'],
    ['"data_termino" >= "data_operacional");', '"data_termino" >= "data_operacional") NOT VALID;'],
  ]) {
    const c = classificarDT(trocar(sql, de, para));
    assert.equal(c.ok, false, para);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${para}: ${JSON.stringify(c.violacoes)}`);
  }
  for (const [ruim, codigo] of [
    ['UPDATE "AtividadeApontamento" SET "data_termino" = "data_operacional";', 'SQL_NAO_RECONHECIDO'],
    ['DROP INDEX "AtividadeApontamento_cliente_id_empresa_id_atividade_id_idx";', 'SQL_NAO_RECONHECIDO'],
    ['ALTER TABLE "AtividadeApontamento" ALTER COLUMN "data_termino" SET NOT NULL;', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "AtividadeApontamento"("cliente_id", "data_termino");', 'UNIQUE_EM_TABELA_ANTIGA'],
  ]) {
    const c = classificarDT(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarDT(trocar(sql, "column_name = 'data_termino')", "column_name = 'outra')"))), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  const inicio = sql.indexOf('DO $$');
  const fim = sql.indexOf('END $$;', inicio) + 'END $$;'.length;
  assert.deepEqual(codigos(classificarDT(sql.slice(0, inicio) + sql.slice(fim))), ['CONTRACT_GUARDA_AUSENTE']);
  // O contrato é do NOME: o mesmo SQL com outro nome segue o caminho EXPAND e é recusado (o CHECK em tabela antiga; a
  // DATE anulável sem DEFAULT passou a ser aditiva na D-PROD-400, a guarda DO e o CHECK continuam recusados).
  const outro = classificarMigrations([{ nome: '20261120200001_outro_nome', sql }], { manifesto: { '20261120200001_outro_nome': sha256(sql) } });
  assert.equal(outro.ok, false);
  assert.equal(outro.modo, 'EXPAND');
  assert.ok(outro.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA' && /ADD CONSTRAINT "AtividadeApontamento_data_termino_check"/.test(v.detalhe)), JSON.stringify(outro.violacoes));
  assert.ok(outro.violacoes.some((v) => v.codigo === 'DO_NAO_RECONHECIDO'), JSON.stringify(outro.violacoes));
  const outroNotNull = trocar(sql, 'ADD COLUMN "data_termino" DATE;', 'ADD COLUMN "data_termino" DATE NOT NULL;');
  const r = classificarMigrations([{ nome: '20261120200001_outro_nome', sql: outroNotNull }], { manifesto: { '20261120200001_outro_nome': sha256(outroNotNull) } });
  assert.ok(r.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA' && /ADD COLUMN "data_termino" DATE NOT NULL$/.test(v.detalhe)), JSON.stringify(r.violacoes));
  // Byte a byte: o mesmo SQL com um espaço a mais só diverge no checksum.
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_DT, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B39k (D-PROD-265/D-PROD-264): ordem de produção hoje — alvo com as 71 da main concluídas (por último a saída manual, D-PROD-264): o histórico confere, a única pendente é a data de término e a barreira do CONTRACT a exige; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 72 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-272/D-PROD-274: "hoje" é o dia da D-PROD-265; o ajuste de inventário (D-PROD-272, ver B40k) e os campos por tipo (D-PROD-274, ver B41k) vieram depois: 72 pastas; a reforma (D-PROD-276, ver B42k), também depois.
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  const locais = todas.filter((l) => l.nome <= NOME_DT);
  for (const n of [NOME_AJU, NOME_CPT]) assert.ok(todas.some((l) => l.nome === n) && !locais.some((l) => l.nome === n), n);
  assert.equal(locais.length, 72);
  assert.ok(locais.every((l) => l.nome <= NOME_DT), 'no dia dela, a data de término do apontamento (D-PROD-265) era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 71 pastas concluídas (a ordem real de aplicação até a D-PROD-264 está provada em B38k; aqui basta que a
  // anterior seja a saída manual) e a única pendente é esta.
  const anteriores = locais.filter((l) => l.nome !== NOME_DT && l.nome !== NOME_SAI);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_SAI)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 71);
  assert.equal(linhas.at(-1).migration_name, NOME_SAI);
  assert.equal(linhas.at(-1).checksum, MIGRATIONS_APROVADAS[NOME_SAI]);
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_DT], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_DT, decisao: 'D-PROD-265' }]);
  const linhaDT = (checksum, extra = {}) => ({ migration_name: NOME_DT, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_SAI], 'manual', GUARDA_DT]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaDT(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaDT(MIGRATIONS_APROVADAS[NOME_DT], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaDT(MIGRATIONS_APROVADAS[NOME_DT])];
  assert.equal(depois.length, 72);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B40a (D-PROD-272): o ajuste de inventário classificado SOZINHO, como na release: ok, EXPAND puro, exatamente as 3 tabelas novas, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados', () => {
  const c = classificarMigrations([ler(NOME_AJU)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas].sort(), NOVAS_AJU);
  assert.equal(c.tabelas_novas.length, 3);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_AJU], sha256(readFileSync(`backend/prisma/migrations/${NOME_AJU}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_AJU], 'ac836ddf1b4830c4cd73ca1894e9925a77a8ea6c2bda735ad1859c830f26ccc9');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_AJU), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_AJU), 'o RLS das novas é corpo pinado');
  assert.equal(NOMES.at(-68), NOME_AJU, 'a quarta a contar do fim do manifesto (D-PROD-274: os campos por tipo vieram depois)');
  assert.equal(NOMES.at(-67), NOME_CPT, 'a antepenúltima do manifesto: os campos por tipo (D-PROD-274), EXPAND');
  assert.equal(NOMES.at(-69), NOME_DT, 'depois da data de término do apontamento (D-PROD-265)');
  assert.equal(NOMES.at(-70), NOME_SAI, 'e da saída manual do Estoque (D-PROD-264)');
});

test('B40b (D-PROD-272): o mesmo arquivo com DDL em tabela antiga (coluna NOT NULL em MovimentacaoEstoque, CHECK em EstoqueLoteNota, UNIQUE em LocalEstoque), DML (semente ou acerto de saldo no lote) ou o RLS citando tabela antiga é recusado (a allowlist EXPAND não afrouxou); byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_AJU}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_AJU, sql: s }], { manifesto: { [NOME_AJU]: sha256(s) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const [ruim, codigo] of [
    ['ALTER TABLE "MovimentacaoEstoque" ADD COLUMN "ajuste_id" VARCHAR(64) NOT NULL;', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "EstoqueLoteNota" ADD CONSTRAINT "x_check" CHECK ("quantidade_restante" >= 0);', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "LocalEstoque"("nome");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['INSERT INTO "AjusteEstoque" ("id", "cliente_id", "empresa_id", "updatedAt") VALUES (\'x\', \'c\', \'e\', now());', 'SQL_NAO_RECONHECIDO'],
    ['UPDATE "EstoqueLoteNota" SET "quantidade_restante" = 0;', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const doAntiga = comManifesto(trocar(sql, "'AjusteEstoqueEvento'];", "'AjusteEstoqueEvento', 'EstoqueLoteNota'];"));
  assert.deepEqual(codigos(doAntiga), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  assert.deepEqual(classificarMigrations([{ nome: NOME_AJU, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B40k (D-PROD-272/D-PROD-265): ordem de produção hoje — alvo com as 72 da main concluídas (por último a data de término do apontamento, D-PROD-265, depois da saída manual do Estoque, D-PROD-264, 2026-11-20 01:15:39 UTC): o histórico confere, a única pendente é o ajuste de inventário, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dele, 73 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const P1_03 = '20261113300000_estoque_p1_03_indices';
  const NOME_ENT = '20261119100000_estoque_entradas';
  const raiz = 'backend/prisma/migrations';
  // D-PROD-274: "hoje" é o dia da D-PROD-272; os campos por tipo (D-PROD-274, ver B41k) vieram depois: 73 pastas; a reforma (D-PROD-276, ver B42k), também depois.
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  const locais = todas.filter((l) => l.nome <= NOME_AJU);
  assert.ok(todas.some((l) => l.nome === NOME_CPT) && !locais.some((l) => l.nome === NOME_CPT), NOME_CPT);
  assert.equal(locais.length, 73);
  assert.ok(locais.every((l) => l.nome <= NOME_AJU), 'no dia dele, o ajuste de inventário (D-PROD-272) era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 70 de B38k (por último os motivos das Entradas, D-PROD-259, 2026-11-19 19:33:14 UTC), depois a
  // saída manual (D-PROD-264, 2026-11-20 01:15:39 UTC) e, por último, a data de término do apontamento (D-PROD-265).
  const fora = [NOME_AJU, NOME_DT, NOME_SAI, NOME_EEM, NOME_ENT, NOME_ARA, NOME_DD, NOME_MF, NOME_FA, NOME_AC, NOME_CU, NOME_AB, NOME_BC, NOME_TT, NOME_PP, NOME_MO, NOME_FT, NOME_LC, NOME_F, NOME_L, NOME_V, NOME_PO, NOME_P, NOME_G, NOME_K, NOME_D, P1_03, NOME_I];
  const ordem = [...locais.filter((l) => !fora.includes(l.nome)), ...[NOME_D, P1_03, NOME_I, NOME_K, NOME_G, NOME_P, NOME_PO, NOME_V, NOME_L, NOME_F, NOME_LC, NOME_FT, NOME_MO, NOME_PP, NOME_TT, NOME_BC, NOME_AB, NOME_CU, NOME_AC, NOME_FA, NOME_MF, NOME_DD, NOME_ARA, NOME_ENT, NOME_EEM, NOME_SAI, NOME_DT].map((n) => locais.find((l) => l.nome === n))];
  const linhas = ordem.map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 72);
  assert.deepEqual(linhas.slice(-3).map((l) => l.migration_name), [NOME_EEM, NOME_SAI, NOME_DT]);
  // A anterior concluída com o checksum do arquivo (o pinado no manifesto).
  assert.equal(linhas.at(-1).checksum, 'a1f8a13c782cfc4fe3d3050749ebb0663eb943d039231db0490ce89fea90c84b');
  assert.equal(linhas.at(-2).checksum, '3cc70cddeb743261344ea1641f2e81e6294ed31d077fbef812f55444888114e0');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_AJU], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar (a CONTRACT da D-PROD-265 já está concluída)');
  const linhaAJU = (checksum, extra = {}) => ({ migration_name: NOME_AJU, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_DT], MIGRATIONS_APROVADAS[NOME_SAI], MIGRATIONS_APROVADAS[NOME_EEM], 'manual', DO_AJU]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaAJU(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaAJU(MIGRATIONS_APROVADAS[NOME_AJU], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaAJU(MIGRATIONS_APROVADAS[NOME_AJU])];
  assert.equal(depois.length, 73);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B41a (D-PROD-274): os campos por tipo classificados SOZINHOS, como na release: ok, EXPAND puro, exatamente a tabela nova AtividadePlantio e as 5 colunas anuláveis em tabelas antigas, nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const c = classificarMigrations([ler(NOME_CPT)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, ['AtividadePlantio']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), COLUNAS_CPT);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_CPT], sha256(readFileSync(`backend/prisma/migrations/${NOME_CPT}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_CPT], '9e6487ffddb92a35945c675c1924f363c3396e97dac52e56e8d3c94c20a32a58');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_CPT), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_CPT), 'o RLS da nova é corpo pinado');
  assert.equal(NOMES.at(-67), NOME_CPT, 'a antepenúltima do manifesto (D-PROD-276: a reforma veio depois)');
  assert.equal(NOMES.at(-68), NOME_AJU, 'depois do ajuste de inventário (D-PROD-272)');
  assert.equal(NOMES.at(-69), NOME_DT, 'e da data de término do apontamento (D-PROD-265)');
});

test('B41b (D-PROD-274): o mesmo arquivo com coluna NOT NULL ou com DEFAULT em tabela antiga, CHECK em tabela antiga (a faixa do VC ou da carência), UNIQUE em tabela antiga, DML (backfill do capim ou da safra) ou o RLS citando tabela antiga é recusado (a allowlist EXPAND não afrouxou); byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_CPT}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_CPT, sql: s }], { manifesto: { [NOME_CPT]: sha256(s) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const [de, para] of [
    ['ADD COLUMN     "local" VARCHAR(120);', 'ADD COLUMN     "local" VARCHAR(120) NOT NULL;'],
    ['ADD COLUMN     "carencia_dias" INTEGER;', 'ADD COLUMN     "carencia_dias" INTEGER DEFAULT 0;'],
    // D-PROD-400: DATE anulável sem DEFAULT passou a ser aditiva; com DEFAULT continua recusada.
    ['ADD COLUMN     "alvo" VARCHAR(60);', 'ADD COLUMN     "alvo" DATE DEFAULT CURRENT_DATE;'],
  ]) {
    const c = comManifesto(trocar(sql, de, para));
    assert.equal(c.ok, false, para);
    assert.ok(c.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'), `${para} → ${JSON.stringify(c.violacoes)}`);
  }
  for (const [ruim, codigo] of [
    ['ALTER TABLE "AtividadeApontamentoProduto" ADD CONSTRAINT "x_check" CHECK ("vc_percentual" > 0 AND "vc_percentual" <= 100);', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "Produto" ADD CONSTRAINT "x_check" CHECK ("carencia_dias" BETWEEN 0 AND 365);', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "Atividade"("cliente_id", "local");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['UPDATE "Atividade" SET "safra_ciclo" = \'2026/27\' WHERE "safra_ciclo" IS NULL;', 'SQL_NAO_RECONHECIDO'],
    ['INSERT INTO "AtividadePlantio" ("id", "cliente_id", "empresa_id", "atividade_id", "cultura_id", "updatedAt") VALUES (\'x\', \'c\', \'e\', \'a\', \'k\', now());', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const doAntiga = comManifesto(trocar(sql, "ARRAY['AtividadePlantio'];", "ARRAY['AtividadePlantio', 'Atividade'];"));
  assert.deepEqual(codigos(doAntiga), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  assert.deepEqual(classificarMigrations([{ nome: NOME_CPT, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B41k (D-PROD-274/D-PROD-272): ordem de produção hoje — alvo com as 73 da main concluídas (por último o ajuste de inventário, D-PROD-272, aplicado em 2026-11-23): o histórico confere, a única pendente são os campos por tipo, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 74 e nada pendente; nenhuma conferência depende da ordem dos nomes', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-276: "hoje" é o dia da D-PROD-274; a reforma (D-PROD-276, ver B42k) veio depois: 75 pastas.
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  const locais = todas.filter((l) => l.nome <= NOME_CPT);
  assert.ok(todas.some((l) => l.nome === NOME_RF) && !locais.some((l) => l.nome === NOME_RF), NOME_RF);
  assert.equal(locais.length, 74);
  assert.ok(locais.every((l) => l.nome <= NOME_CPT), 'no dia dela, os campos por tipo (D-PROD-274) eram a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 73 pastas concluídas (a ordem real até a D-PROD-265 está provada em B40k; aqui basta que a anterior
  // seja o ajuste de inventário, D-PROD-272) e a única pendente é esta.
  const anteriores = locais.filter((l) => l.nome !== NOME_CPT && l.nome !== NOME_AJU);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_AJU)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 73);
  assert.equal(linhas.at(-1).migration_name, NOME_AJU);
  assert.equal(linhas.at(-1).checksum, MIGRATIONS_APROVADAS[NOME_AJU]);
  assert.equal(linhas.at(-1).checksum, 'ac836ddf1b4830c4cd73ca1894e9925a77a8ea6c2bda735ad1859c830f26ccc9');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_CPT], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaCPT = (checksum, extra = {}) => ({ migration_name: NOME_CPT, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_AJU], MIGRATIONS_APROVADAS[NOME_DT], 'manual', DO_CPT]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaCPT(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaCPT(MIGRATIONS_APROVADAS[NOME_CPT], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaCPT(MIGRATIONS_APROVADAS[NOME_CPT])];
  assert.equal(depois.length, 74);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B42a (D-PROD-276): a reforma classificada SOZINHA, como na release: ok, EXPAND puro, exatamente as 2 tabelas novas e a coluna anulável Atividade.planejamento_id (com a FK composta pelo tenant para a tabela nova), nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const c = classificarMigrations([ler(NOME_RF)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, NOVAS_RF);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, ['Atividade.planejamento_id']);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_RF], sha256(readFileSync(`backend/prisma/migrations/${NOME_RF}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_RF], '27f16e1d44df673e97a62ef2122199c94d8d6adcdd07d006180ef0f90b873a10');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_RF), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_RF), 'o RLS das novas é corpo pinado');
  assert.equal(NOMES.at(-66), NOME_RF, 'a penúltima do manifesto (D-PROD-282: o produto do implemento veio depois)');
  assert.equal(NOMES.at(-67), NOME_CPT, 'depois dos campos por tipo (D-PROD-274)');
  assert.equal(NOMES.at(-68), NOME_AJU, 'e do ajuste de inventário (D-PROD-272)');
});

test('B42b (D-PROD-276): o mesmo arquivo com a coluna NOT NULL, com DEFAULT ou DATE em tabela antiga, a FK pela fazenda (3 colunas) ou para tabela antiga, CHECK ou UNIQUE em tabela antiga, DML (ligar as atividades que já existem) ou o RLS citando tabela antiga é recusado (a allowlist EXPAND não afrouxou); byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_RF}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_RF, sql: s }], { manifesto: { [NOME_RF]: sha256(s) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const [de, para] of [
    ['ADD COLUMN     "planejamento_id" VARCHAR(64);', 'ADD COLUMN     "planejamento_id" VARCHAR(64) NOT NULL;'],
    ['ADD COLUMN     "planejamento_id" VARCHAR(64);', 'ADD COLUMN     "planejamento_id" VARCHAR(64) DEFAULT \'x\';'],
    // D-PROD-400: DATE anulável sem DEFAULT passou a ser aditiva; NOT NULL continua recusada.
    ['ADD COLUMN     "planejamento_id" VARCHAR(64);', 'ADD COLUMN     "planejamento_id" DATE NOT NULL;'],
    [
      'FOREIGN KEY ("cliente_id", "planejamento_id") REFERENCES "Planejamento"("cliente_id", "id")',
      'FOREIGN KEY ("cliente_id", "empresa_id", "planejamento_id") REFERENCES "Planejamento"("cliente_id", "empresa_id", "id")',
    ],
    ['FOREIGN KEY ("cliente_id", "planejamento_id") REFERENCES "Planejamento"("cliente_id", "id")', 'FOREIGN KEY ("cliente_id", "planejamento_id") REFERENCES "AreaPastagem"("cliente_id", "id")'],
  ]) {
    const c = comManifesto(trocar(sql, de, para));
    assert.equal(c.ok, false, para);
    assert.ok(c.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'), `${para} → ${JSON.stringify(c.violacoes)}`);
  }
  for (const [ruim, codigo] of [
    ['ALTER TABLE "Atividade" ADD CONSTRAINT "x_check" CHECK ("planejamento_id" IS NULL OR "planejamento_id" <> \'\');', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "Atividade"("cliente_id", "planejamento_id");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['UPDATE "Atividade" SET "planejamento_id" = NULL WHERE "planejamento_id" IS NOT NULL;', 'SQL_NAO_RECONHECIDO'],
    ['INSERT INTO "Planejamento" ("id", "cliente_id", "empresa_id", "numero", "nome", "tipo", "data_inicio", "updatedAt") VALUES (\'x\', \'c\', \'e\', \'1\', \'n\', \'REFORMA\', now(), now());', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const doAntiga = comManifesto(trocar(sql, "ARRAY['Planejamento', 'PlanejamentoArea'];", "ARRAY['Planejamento', 'PlanejamentoArea', 'Atividade'];"));
  assert.deepEqual(codigos(doAntiga), ['DO_EM_TABELA_ANTIGA', 'DO_NAO_RECONHECIDO']);
  assert.deepEqual(classificarMigrations([{ nome: NOME_RF, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B42k (D-PROD-276/D-PROD-274): ordem de produção hoje — alvo com as 74 da main concluídas (por último os campos por tipo, D-PROD-274, aplicados em 2026-11-23, checksum 9e6487ff…2a58): o histórico confere, a única pendente é a reforma, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 75 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // D-PROD-279: "hoje" é o dia da D-PROD-276; o produto do implemento (D-PROD-279, ver B43k) veio depois: 75 pastas.
  const locais = todas.filter((l) => l.nome <= NOME_RF);
  assert.equal(locais.length, 75);
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 74 pastas concluídas (a ordem real até a D-PROD-272 está provada em B41k; aqui basta que a anterior
  // seja a dos campos por tipo, D-PROD-274, com o checksum aplicado) e a única pendente é esta.
  const anteriores = locais.filter((l) => l.nome !== NOME_RF && l.nome !== NOME_CPT);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_CPT)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 74);
  assert.equal(linhas.at(-1).migration_name, NOME_CPT);
  assert.equal(linhas.at(-1).checksum, MIGRATIONS_APROVADAS[NOME_CPT]);
  assert.equal(linhas.at(-1).checksum, '9e6487ffddb92a35945c675c1924f363c3396e97dac52e56e8d3c94c20a32a58');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_RF], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaRF = (checksum, extra = {}) => ({ migration_name: NOME_RF, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_CPT], MIGRATIONS_APROVADAS[NOME_AJU], 'manual', DO_RF]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaRF(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaRF(MIGRATIONS_APROVADAS[NOME_RF], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaRF(MIGRATIONS_APROVADAS[NOME_RF])];
  assert.equal(depois.length, 75);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B43a (D-PROD-279): o produto do implemento classificado SOZINHO, como na release: ok, EXPAND puro, exatamente as 4 colunas anuláveis em TipoPatrimonial, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a última do manifesto', () => {
  const c = classificarMigrations([ler(NOME_TIP)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), COLUNAS_TIP);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_TIP], sha256(readFileSync(`backend/prisma/migrations/${NOME_TIP}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_TIP], 'a18362400ec4345487bca6bb4b6c94c62991cb120bb36786448a46c39a64ae45');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_TIP), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-65), NOME_TIP, 'a última do manifesto no dia dele (depois vieram o controle de lote e o insumo por jato)');
  assert.equal(NOMES.at(-66), NOME_RF, 'depois da reforma (D-PROD-276)');
  assert.equal(NOMES.at(-67), NOME_CPT, 'e dos campos por tipo (D-PROD-274)');
});

test('B43b (D-PROD-279): o mesmo arquivo com coluna NOT NULL ou com DEFAULT, CHECK (a forma, a unidade ou a faixa da capacidade), UNIQUE em TipoPatrimonial ou DML (preencher os tipos que já existem) é recusado (a allowlist EXPAND não afrouxou); byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_TIP}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_TIP, sql: s }], { manifesto: { [NOME_TIP]: sha256(s) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const [de, para] of [
    ['ADD COLUMN     "usa_produto" BOOLEAN;', 'ADD COLUMN     "usa_produto" BOOLEAN NOT NULL;'],
    ['ADD COLUMN     "usa_produto" BOOLEAN;', 'ADD COLUMN     "usa_produto" BOOLEAN DEFAULT false;'],
    ['ADD COLUMN     "forma_produto" VARCHAR(16);', 'ADD COLUMN     "forma_produto" VARCHAR(16) DEFAULT \'JATO\';'],
  ]) {
    const c = comManifesto(trocar(sql, de, para));
    assert.equal(c.ok, false, para);
    assert.ok(c.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'), `${para} → ${JSON.stringify(c.violacoes)}`);
  }
  for (const [ruim, codigo] of [
    ['ALTER TABLE "TipoPatrimonial" ADD CONSTRAINT "x_check" CHECK ("forma_produto" IS NULL OR "forma_produto" = \'JATO\');', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "TipoPatrimonial" ADD CONSTRAINT "x_check" CHECK ("capacidade" IS NULL OR "capacidade" > 0);', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "TipoPatrimonial"("cliente_id", "capacidade");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['UPDATE "TipoPatrimonial" SET "usa_produto" = false;', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(classificarMigrations([{ nome: NOME_TIP, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B43k (D-PROD-279/D-PROD-276): ordem de produção hoje — alvo com as 75 da main concluídas (por último a reforma, D-PROD-276, checksum 27f16e1d…3a10): o histórico confere, a única pendente é o produto do implemento, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 76 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // D-PROD-282 e D-PROD-283: o controle de lote e o insumo por jato vieram depois; no dia dele, o produto do implemento era a mais recente.
  const locais = todas.filter((l) => l.nome <= NOME_TIP);
  assert.equal(locais.length, 76);
  assert.ok(locais.every((l) => l.nome <= NOME_TIP), 'no dia dele, o produto do implemento (D-PROD-279) era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  // Produção: as 75 pastas concluídas (a ordem real até a D-PROD-274 está provada em B42k; aqui basta que a anterior
  // seja a da reforma, D-PROD-276, com o checksum aplicado) e a única pendente é esta.
  const anteriores = locais.filter((l) => l.nome !== NOME_TIP && l.nome !== NOME_RF);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_RF)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 75);
  assert.equal(linhas.at(-1).migration_name, NOME_RF);
  assert.equal(linhas.at(-1).checksum, MIGRATIONS_APROVADAS[NOME_RF]);
  assert.equal(linhas.at(-1).checksum, '27f16e1d44df673e97a62ef2122199c94d8d6adcdd07d006180ef0f90b873a10');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_TIP], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais: [...locais].reverse(), linhas: [...linhas].reverse() }), h);
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaTIP = (checksum, extra = {}) => ({ migration_name: NOME_TIP, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_RF], MIGRATIONS_APROVADAS[NOME_CPT], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaTIP(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaTIP(MIGRATIONS_APROVADAS[NOME_TIP], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaTIP(MIGRATIONS_APROVADAS[NOME_TIP])];
  assert.equal(depois.length, 76);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B43m (D-PROD-282): o controle de lote classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND, o descritor com as 4 colunas e o CHECK ADICIONADOS; checksum, guarda e texto pinados; a última do manifesto', () => {
  const c = classificarMigrations([ler(NOME_LOTE)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_LOTE]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_LOTE], sha256(readFileSync(`backend/prisma/migrations/${NOME_LOTE}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_LOTE], 'b6b33b0ebb35f44d91d7b3766525a51e839d68348aca78388fd26ab2645948fc');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_LOTE];
  assert.equal(Object.isFrozen(k), true);
  assert.deepEqual([k.decisao, k.guarda_sha256, [...k.drop], [...k.literais_guarda]], ['D-PROD-282', GUARDA_LOTE, [], ['Produto', 'EstoqueLoteNota']]);
  assert.deepEqual([...k.alter_antigas], [...ALTER_LOTE]);
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
  assert.equal(NOMES.at(-64), NOME_LOTE, 'a última do manifesto no dia dele (depois veio o insumo por jato, D-PROD-283)');
  assert.equal(NOMES.at(-65), NOME_TIP, 'depois do produto do implemento (D-PROD-279)');
});

test('B43n (D-PROD-282): o mesmo arquivo com o Sim/Não sem DEFAULT ou true, o CHECK trocado, DML (marcar produtos), índice único, DROP ou índice sem o tenant na frente é recusado; guarda alterada ou ausente também; o contrato é do NOME', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_LOTE}/migration.sql`, 'utf8');
  const classificarL = classificarContractDe(NOME_LOTE);
  assert.equal(classificarL(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const [de, para] of [
    ['ADD COLUMN "controla_lote" BOOLEAN NOT NULL DEFAULT false;', 'ADD COLUMN "controla_lote" BOOLEAN NOT NULL DEFAULT true;'],
    ['ADD COLUMN "controla_validade" BOOLEAN NOT NULL DEFAULT false;', 'ADD COLUMN "controla_validade" BOOLEAN;'],
    ['CHECK ("controla_validade" = false OR "controla_lote" = true);', 'CHECK ("controla_validade" = false OR "controla_lote" = true) NOT VALID;'],
    ['ADD COLUMN "data_validade" DATE;', 'ADD COLUMN "data_validade" DATE NOT NULL;'],
  ]) {
    const c = classificarL(trocar(sql, de, para));
    assert.equal(c.ok, false, para);
    assert.deepEqual(codigos(c), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], `${para}: ${JSON.stringify(c.violacoes)}`);
  }
  for (const [ruim, codigo] of [
    ['UPDATE "Produto" SET "controla_lote" = true;', 'SQL_NAO_RECONHECIDO'],
    ['DROP INDEX "EstoqueLoteNota_cliente_id_produto_id_idx";', 'SQL_NAO_RECONHECIDO'],
    ['CREATE UNIQUE INDEX "x_key" ON "EstoqueLoteNota"("cliente_id", "lote_fabricante");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "EstoqueLoteNota" ADD CONSTRAINT "x_check" CHECK ("data_validade" IS NULL OR "lote_fabricante" IS NOT NULL);', 'ALTER_EM_TABELA_ANTIGA'],
  ]) {
    const c = classificarL(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarL(trocar(sql, "column_name IN ('lote_fabricante', 'data_validade')", "column_name IN ('lote_fabricante')"))), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  const inicio = sql.indexOf('DO $$');
  const fim = sql.indexOf('END $$;', inicio) + 'END $$;'.length;
  assert.deepEqual(codigos(classificarL(sql.slice(0, inicio) + sql.slice(fim))), ['CONTRACT_GUARDA_AUSENTE']);
  const outro = classificarMigrations([{ nome: '20261124200001_outro_nome', sql }], { manifesto: { '20261124200001_outro_nome': sha256(sql) } });
  assert.equal(outro.ok, false);
  assert.equal(outro.modo, 'EXPAND');
  assert.ok(outro.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'), JSON.stringify(outro.violacoes));
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_LOTE, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B43l (D-PROD-282/D-PROD-279): ordem de produção hoje — alvo com as 76 da main concluídas (por último o produto do implemento, D-PROD-279, checksum a1836240…ae45): o histórico confere, a única pendente é o controle de lote e a barreira do CONTRACT a exige; checksum diferente ou registro parcial é divergência; depois dela, 76 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const todas = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(todas.length, 102);
  // D-PROD-283: o insumo por jato veio depois; no dia dele, o controle de lote era a mais recente.
  const locais = todas.filter((l) => l.nome <= NOME_LOTE);
  assert.equal(locais.length, 77);
  assert.ok(locais.every((l) => l.nome <= NOME_LOTE), 'o controle de lote (D-PROD-282) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_LOTE && l.nome !== NOME_TIP);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_TIP)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 76);
  assert.equal(linhas.at(-1).checksum, 'a18362400ec4345487bca6bb4b6c94c62991cb120bb36786448a46c39a64ae45');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_LOTE], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_LOTE, decisao: 'D-PROD-282' }], 'CONTRACT: a barreira exige a D-PROD-282');
  const linhaL = (checksum, extra = {}) => ({ migration_name: NOME_LOTE, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_TIP], 'manual', GUARDA_LOTE]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_LOTE], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_LOTE])];
  assert.equal(depois.length, 77);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B43o (D-PROD-283): o insumo por jato classificado SOZINHO, como na release: ok, EXPAND puro, exatamente a coluna anulável `jato` em AtividadeApontamentoProduto, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a última do manifesto', () => {
  const c = classificarMigrations([ler(NOME_JATO)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], ['AtividadeApontamentoProduto.jato']);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_JATO], sha256(readFileSync(`backend/prisma/migrations/${NOME_JATO}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_JATO], '725a8c5ac873ad19d0c191cd7c2f303dc84ef97170b74c0bb2133479c76d3551');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_JATO), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-63), NOME_JATO, 'a última do manifesto');
  assert.equal(NOMES.at(-64), NOME_LOTE, 'depois do controle de lote (D-PROD-282)');
});

test('B43p (D-PROD-283): o mesmo arquivo com a coluna NOT NULL ou com DEFAULT, CHECK da faixa, UNIQUE por jato ou DML (numerar as linhas antigas) é recusado; byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_JATO}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_JATO, sql: s }], { manifesto: { [NOME_JATO]: sha256(s) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const para of ['ADD COLUMN     "jato" INTEGER NOT NULL;', 'ADD COLUMN     "jato" INTEGER DEFAULT 1;']) {
    const c = comManifesto(trocar(sql, 'ADD COLUMN     "jato" INTEGER;', para));
    assert.equal(c.ok, false, para);
    assert.ok(c.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'), `${para} → ${JSON.stringify(c.violacoes)}`);
  }
  for (const [ruim, codigo] of [
    ['ALTER TABLE "AtividadeApontamentoProduto" ADD CONSTRAINT "x_check" CHECK ("jato" IS NULL OR "jato" BETWEEN 1 AND 999);', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "x_key" ON "AtividadeApontamentoProduto"("cliente_id", "apontamento_id", "jato", "produto_id");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['UPDATE "AtividadeApontamentoProduto" SET "jato" = 1;', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(classificarMigrations([{ nome: NOME_JATO, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B43q (D-PROD-283/D-PROD-282): ordem de produção hoje — alvo com as 77 da main concluídas (por último o controle de lote, D-PROD-282, checksum b6b33b0e…48fc): o histórico confere, a única pendente é o insumo por jato, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 78 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  // D-PROD-288: as unidades de conversão vieram depois (e o produto do implemento no bem, D-PROD-297); no dia dele, o insumo por jato era a mais recente.
  assert.equal(locais.length, 102);
  locais.splice(0, locais.length, ...locais.filter((l) => l.nome <= NOME_JATO));
  assert.equal(locais.length, 78);
  assert.ok(locais.every((l) => l.nome <= NOME_JATO), 'no dia dele, o insumo por jato (D-PROD-283) era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_JATO && l.nome !== NOME_LOTE);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_LOTE)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 77);
  assert.equal(linhas.at(-1).checksum, 'b6b33b0ebb35f44d91d7b3766525a51e839d68348aca78388fd26ab2645948fc');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_JATO], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaJ = (checksum, extra = {}) => ({ migration_name: NOME_JATO, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_LOTE], MIGRATIONS_APROVADAS[NOME_TIP], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaJ(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaJ(MIGRATIONS_APROVADAS[NOME_JATO], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaJ(MIGRATIONS_APROVADAS[NOME_JATO])];
  assert.equal(depois.length, 78);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B44a (D-PROD-288): as unidades de conversão classificadas SOZINHAS, como na release: ok, modo CONTRACT (CONVERSÃO, sem DROP), a tabela nova, as 2 colunas da Formulação no caminho EXPAND, os 5 CHECKs alargados e a cópia na cauda; checksum, guarda, RLS e texto pinados; a última do manifesto', () => {
  const c = classificarMigrations([ler(NOME_UNID)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, ['ProdutoUnidadeConversao']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['CADFORMULACAO.consumo_maximo_pv', 'CADFORMULACAO.consumo_minimo_pv']);
  assert.deepEqual(c.contract, [CONTRACT_UNID]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_UNID], sha256(readFileSync(`backend/prisma/migrations/${NOME_UNID}/migration.sql`, 'utf8')));
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_UNID];
  assert.equal(Object.isFrozen(k), true);
  assert.deepEqual([k.decisao, k.guarda_sha256, [...k.drop]], ['D-PROD-288', GUARDA_UNID, []]);
  assert.deepEqual([...k.literais_guarda], ['Produto', 'CADFORMULACAO', 'EntradaEstoqueItem', 'SaidaEstoqueItem', 'AjusteEstoqueItem', 'OperacaoFinanceiraItem']);
  assert.equal(k.alter_antigas.length, 10);
  assert.equal(k.conversao.length, 2);
  assert.ok(k.conversao[0].startsWith('INSERT INTO "ProdutoUnidadeConversao"') && k.conversao[0].includes('\'SACO\', \'MULTIPLICA\', p."peso_por_saco_kg"'));
  assert.ok(k.conversao[0].includes('p."unidade_principal_estoque" <> \'L\''), 'produto de litros não ganha SACO');
  assert.ok(k.conversao[1].startsWith('UPDATE "CADFORMULACAO" AS f SET "consumo_minimo_pv"'));
  assert.equal(NOMES.at(-62), NOME_UNID, 'a última do manifesto');
  assert.equal(NOMES.at(-63), NOME_JATO, 'depois do insumo por jato (D-PROD-283)');
});

test('B44n (D-PROD-288): o mesmo arquivo com CHECK trocado, cópia alterada (sem o filtro de litros), DML no resto, único sem o tenant na frente, DROP ou guarda alterada/ausente é recusado; o contrato é do NOME', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_UNID}/migration.sql`, 'utf8');
  const classificarU = classificarContractDe(NOME_UNID);
  assert.equal(classificarU(sql).ok, true, 'o original passa com o manifesto sintético');
  const alterado = classificarU(trocar(sql, 'CHECK (char_length(btrim("unidade")) > 0);', 'CHECK (true);'));
  assert.deepEqual(codigos(alterado), ['CONTRACT_ALTER_FORA_DO_CONTRATO']);
  const semFiltro = classificarU(trocar(sql, ' AND p."unidade_principal_estoque" <> \'L\';', ';'));
  assert.deepEqual(codigos(semFiltro), ['CONTRACT_CONVERSAO_FORA_DO_CONTRATO']);
  for (const [ruim, codigo] of [
    ['DELETE FROM "Produto";', 'SQL_NAO_RECONHECIDO'],
    ['DROP TABLE "SaidaEstoqueItem";', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const meio = sql.replace('-- RLS da tabela nova', `${ruim}\n-- RLS da tabela nova`);
    const c = classificarU(meio);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarU(trocar(sql, "'OperacaoFinanceiraItem_unidade_check', 'OperacaoFinanceiraItem_forma_check')) <> 5", "'OperacaoFinanceiraItem_unidade_check')) <> 4"))), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  const inicio = sql.indexOf('DO $$');
  const fim = sql.indexOf('END $$;', inicio) + 'END $$;'.length;
  assert.equal(classificarU(sql.slice(0, inicio) + sql.slice(fim)).ok, false);
  const outro = classificarMigrations([{ nome: '20261125200001_outro_nome', sql }], { manifesto: { '20261125200001_outro_nome': sha256(sql) } });
  assert.equal(outro.ok, false);
  assert.equal(outro.modo, 'EXPAND');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_UNID, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B44l (D-PROD-288/D-PROD-283): ordem de produção hoje — alvo com as 78 da main concluídas (por último o insumo por jato, D-PROD-283, checksum 725a8c5a…3551): o histórico confere, a única pendente são as unidades de conversão e a barreira do CONTRACT a exige; checksum diferente ou registro parcial é divergência; depois dela, 79 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  // D-PROD-297: o produto do implemento no bem veio depois; no dia dela, as unidades de conversão eram a mais recente.
  assert.equal(locais.length, 102);
  locais.splice(0, locais.length, ...locais.filter((l) => l.nome <= NOME_UNID));
  assert.equal(locais.length, 79);
  assert.ok(locais.every((l) => l.nome <= NOME_UNID), 'as unidades de conversão (D-PROD-288) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_UNID && l.nome !== NOME_JATO);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_JATO)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 78);
  assert.equal(linhas.at(-1).checksum, '725a8c5ac873ad19d0c191cd7c2f303dc84ef97170b74c0bb2133479c76d3551');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_UNID], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_UNID, decisao: 'D-PROD-288' }], 'CONTRACT: a barreira exige a D-PROD-288');
  const linhaU = (checksum, extra = {}) => ({ migration_name: NOME_UNID, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_JATO], 'manual', GUARDA_UNID]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaU(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaU(MIGRATIONS_APROVADAS[NOME_UNID], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaU(MIGRATIONS_APROVADAS[NOME_UNID])];
  assert.equal(depois.length, 79);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B45a (D-PROD-297): o produto do implemento no bem classificado SOZINHO, como na release: ok, EXPAND puro, exatamente as 4 colunas anuláveis em BemPatrimonial, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a última do manifesto', () => {
  const c = classificarMigrations([ler(NOME_BEMP)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['BemPatrimonial.capacidade', 'BemPatrimonial.capacidade_unidade', 'BemPatrimonial.forma_produto', 'BemPatrimonial.usa_produto']);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_BEMP], sha256(readFileSync(`backend/prisma/migrations/${NOME_BEMP}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_BEMP], '330d9318d1658720ffd0871eff4577d7367e5fca58d765fb50b7ab0dde6defbe');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_BEMP), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-61), NOME_BEMP, 'a penúltima do manifesto (D-PROD-310: a unidade convertida veio depois)');
  assert.equal(NOMES.at(-62), NOME_UNID, 'depois das unidades de conversão (D-PROD-288)');
});

test('B45b (D-PROD-297): o mesmo arquivo com coluna NOT NULL ou com DEFAULT, CHECK do domínio ou DML (marcar os bens antigos) é recusado; byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_BEMP}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_BEMP, sql: s }], { manifesto: { [NOME_BEMP]: sha256(s) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const para of ['ADD COLUMN     "usa_produto" BOOLEAN NOT NULL;', 'ADD COLUMN     "usa_produto" BOOLEAN DEFAULT false;']) {
    const c = comManifesto(trocar(sql, 'ADD COLUMN     "usa_produto" BOOLEAN;', para));
    assert.equal(c.ok, false, para);
    assert.ok(c.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'), `${para} → ${JSON.stringify(c.violacoes)}`);
  }
  for (const [ruim, codigo] of [
    ['ALTER TABLE "BemPatrimonial" ADD CONSTRAINT "x_check" CHECK ("capacidade" IS NULL OR "capacidade" > 0);', 'ALTER_EM_TABELA_ANTIGA'],
    ['UPDATE "BemPatrimonial" SET "usa_produto" = false;', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(classificarMigrations([{ nome: NOME_BEMP, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B45c (D-PROD-297/D-PROD-288): ordem de produção hoje — alvo com as 79 da main concluídas (por último as unidades de conversão, D-PROD-288, checksum 779347bf…863b): o histórico confere, a única pendente é o produto do implemento no bem, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 80 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  // D-PROD-310: a unidade convertida veio depois; no dia dela, o produto do implemento no bem era a mais recente.
  assert.equal(locais.length, 102);
  locais.splice(0, locais.length, ...locais.filter((l) => l.nome <= NOME_BEMP));
  assert.equal(locais.length, 80);
  assert.ok(locais.every((l) => l.nome <= NOME_BEMP), 'o produto do implemento no bem (D-PROD-297) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_BEMP && l.nome !== NOME_UNID);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_UNID)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 79);
  assert.equal(linhas.at(-1).checksum, '779347bf9780ecb391dc76e64048601e6adcad449b5b868a44811def12be863b');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_BEMP], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaB = (checksum, extra = {}) => ({ migration_name: NOME_BEMP, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_UNID], MIGRATIONS_APROVADAS[NOME_JATO], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaB(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaB(MIGRATIONS_APROVADAS[NOME_BEMP], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaB(MIGRATIONS_APROVADAS[NOME_BEMP])];
  assert.equal(depois.length, 80);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B46a (D-PROD-310): a unidade convertida classificada SOZINHA, como na release: ok, EXPAND puro, exatamente as 6 colunas anuláveis em MovimentacaoEstoque e AtividadeApontamentoProduto, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a última do manifesto', () => {
  const c = classificarMigrations([ler(NOME_UCL)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), [
    'AtividadeApontamentoProduto.fator_lancamento', 'AtividadeApontamentoProduto.quantidade_lancamento', 'AtividadeApontamentoProduto.unidade_lancamento',
    'MovimentacaoEstoque.fator_lancamento', 'MovimentacaoEstoque.quantidade_lancamento', 'MovimentacaoEstoque.unidade_lancamento',
  ]);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_UCL], sha256(readFileSync(`backend/prisma/migrations/${NOME_UCL}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_UCL], '3644b7fd9aef0362ecfb8584904aaee6c3844cd1ca981c9691c3db8a1ccbf169');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_UCL), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-60), NOME_UCL, 'a penúltima do manifesto (D-PROD-315: os índices da sincronização vieram depois)');
  assert.equal(NOMES.at(-61), NOME_BEMP, 'depois do produto do implemento no bem (D-PROD-297)');
});

test('B46b (D-PROD-310): o mesmo arquivo com coluna NOT NULL ou com DEFAULT, CHECK da unidade ou DML (converter os movimentos antigos) é recusado; byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_UCL}/migration.sql`, 'utf8');
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_UCL, sql: s }], { manifesto: { [NOME_UCL]: sha256(s) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const original = 'ALTER TABLE "MovimentacaoEstoque" ADD COLUMN     "unidade_lancamento" VARCHAR(8);';
  for (const para of [original.replace('VARCHAR(8);', 'VARCHAR(8) NOT NULL;'), original.replace('VARCHAR(8);', "VARCHAR(8) DEFAULT 'KG';")]) {
    const c = comManifesto(trocar(sql, original, para));
    assert.equal(c.ok, false, para);
    assert.ok(c.violacoes.some((v) => v.codigo === 'ALTER_EM_TABELA_ANTIGA'), `${para} → ${JSON.stringify(c.violacoes)}`);
  }
  for (const [ruim, codigo] of [
    ['ALTER TABLE "AtividadeApontamentoProduto" ADD CONSTRAINT "x_check" CHECK ("fator_lancamento" IS NULL OR "fator_lancamento" > 0);', 'ALTER_EM_TABELA_ANTIGA'],
    ['UPDATE "MovimentacaoEstoque" SET "unidade_lancamento" = \'KG\';', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(classificarMigrations([{ nome: NOME_UCL, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B46c (D-PROD-310/D-PROD-297): ordem de produção hoje — alvo com as 80 da main concluídas (por último o produto do implemento no bem, D-PROD-297, checksum 330d9318…efbe): o histórico confere, a única pendente é a unidade convertida, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 81 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  // D-PROD-315: os índices da sincronização vieram depois; no dia dela, a unidade convertida era a mais recente.
  assert.equal(locais.length, 102);
  locais.splice(0, locais.length, ...locais.filter((l) => l.nome <= NOME_UCL));
  assert.equal(locais.length, 81);
  assert.ok(locais.every((l) => l.nome <= NOME_UCL), 'a unidade convertida (D-PROD-310) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_UCL && l.nome !== NOME_BEMP);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_BEMP)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 80);
  assert.equal(linhas.at(-1).checksum, '330d9318d1658720ffd0871eff4577d7367e5fca58d765fb50b7ab0dde6defbe');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_UCL], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaC = (checksum, extra = {}) => ({ migration_name: NOME_UCL, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_BEMP], MIGRATIONS_APROVADAS[NOME_UNID], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaC(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaC(MIGRATIONS_APROVADAS[NOME_UCL], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaC(MIGRATIONS_APROVADAS[NOME_UCL])];
  assert.equal(depois.length, 81);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B48a (D-PROD-323): o diário da máquina classificado SOZINHO, como na release: ok, EXPAND, três tabelas novas com RLS, quatro colunas anuláveis em tabelas antigas, checksum pinado e nenhum DROP/RENAME/ALTER COLUMN fora dos comentários', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_DM}/migration.sql`, 'utf8');
  const c = classificarMigrations([{ nome: NOME_DM, sql }]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, ['AtividadeMistura', 'AtividadeMisturaItem', 'AtividadeMisturaMovimento']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['AtividadeApontamentoProduto.mistura_id', 'AtividadeApontamentoProduto.volume_aplicado', 'Produto.quantidade_padrao', 'Produto.quantidade_padrao_unidade']);
  assert.deepEqual(c.contract, []);
  assert.equal(sha256(sql), MIGRATIONS_APROVADAS[NOME_DM]);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  const semComentarios = sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');
  // O `DROP POLICY IF EXISTS` do bloco de RLS é permitido (política de tabela nova); o resto de DROP não.
  assert.doesNotMatch(semComentarios, /\bDROP\s+(TABLE|COLUMN|CONSTRAINT|INDEX)\b|\bRENAME\b|ALTER COLUMN/);
});

test('B47a (D-PROD-315): os índices da sincronização classificados SOZINHOS, como na release: ok, EXPAND puro, nenhuma tabela nova, nenhuma coluna em tabela antiga, nenhum CONTRACT; os 5 índices começam por cliente_id; checksum pinado; a última do manifesto', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_SII}/migration.sql`, 'utf8');
  const c = classificarMigrations([{ nome: NOME_SII, sql }]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const indices = [...sql.matchAll(/^CREATE INDEX "([^"]+)" ON "([^"]+)"\(([^)]*)\);$/gm)].map((m) => [m[2], m[1], m[3]]);
  assert.deepEqual(indices, [
    ['Lote', 'Lote_cliente_id_updatedAt_id_idx', '"cliente_id", "updatedAt", "id"'],
    ['PontoSuplementacao', 'PontoSuplementacao_cliente_id_updatedAt_id_idx', '"cliente_id", "updatedAt", "id"'],
    ['LEITURACOCHO', 'LEITURACOCHO_cliente_id_updatedAt_id_idx', '"cliente_id", "updatedAt", "id"'],
    ['SuplementacaoEvento', 'SuplementacaoEvento_cliente_id_updatedAt_id_idx', '"cliente_id", "updatedAt", "id"'],
    ['AuditLog', 'AuditLog_cliente_id_entidade_acao_createdAt_id_idx', '"cliente_id", "entidade", "acao", "createdAt", "id"'],
  ], 'os 5 índices, na ordem das travas (domínio primeiro, AuditLog por último), tenant primeiro (R10)');
  assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /\b(CONCURRENTLY|UNIQUE|DROP|ALTER|UPDATE|INSERT|DELETE)\b/, 'só CREATE INDEX não-único');
  assert.equal(MIGRATIONS_APROVADAS[NOME_SII], sha256(sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_SII], 'a1cdcd2f6f4b21499f5d1b1b5a905abeb1ef84e426d85c460bb03a8edb5ffc3c');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_SII), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-59), NOME_SII, 'a última do manifesto');
  assert.equal(NOMES.at(-60), NOME_UCL, 'depois da unidade convertida (D-PROD-310)');
});

test('B47b (D-PROD-315): o mesmo arquivo com índice ÚNICO em tabela antiga ou com DML é recusado; byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_SII}/migration.sql`, 'utf8');
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_SII, sql: x }], { manifesto: { [NOME_SII]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const unico = comManifesto(trocar(sql, 'CREATE INDEX "Lote_cliente_id_updatedAt_id_idx"', 'CREATE UNIQUE INDEX "Lote_cliente_id_updatedAt_id_idx"'));
  assert.equal(unico.ok, false, 'UNIQUE em tabela antiga');
  const dml = comManifesto(`${sql}\nUPDATE "Lote" SET "updatedAt" = now();\n`);
  assert.equal(dml.ok, false, 'DML');
  assert.ok(dml.violacoes.some((v) => v.codigo === 'SQL_NAO_RECONHECIDO'), JSON.stringify(dml.violacoes));
  assert.deepEqual(classificarMigrations([{ nome: NOME_SII, sql: `${sql} ` }]).violacoes.map((v) => v.codigo), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B47c (D-PROD-315/D-PROD-310): ordem de produção hoje — alvo com as 81 da main concluídas (por último a unidade convertida, D-PROD-310, checksum 3644b7fd…f169): o histórico confere, a única pendente são os índices, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 82 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-323: a mistura no implemento (NOME_DM) é de release posterior; "hoje" a main ainda não a tem.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_DM && d.name !== NOME_EUC && d.name !== NOME_RA && d.name !== NOME_TPC && d.name !== NOME_EA && d.name !== NOME_RMPC && d.name !== NOME_CAD && d.name !== NOME_CAB && d.name !== NOME_REN && d.name !== NOME_LCS && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 82);
  assert.ok(locais.every((l) => l.nome <= NOME_SII), 'os índices da sincronização (D-PROD-315) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_SII && l.nome !== NOME_UCL);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_UCL)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 81);
  assert.equal(linhas.at(-1).checksum, '3644b7fd9aef0362ecfb8584904aaee6c3844cd1ca981c9691c3db8a1ccbf169');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_SII], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaI = (checksum, extra = {}) => ({ migration_name: NOME_SII, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_UCL], MIGRATIONS_APROVADAS[NOME_BEMP], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaI(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaI(MIGRATIONS_APROVADAS[NOME_SII], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaI(MIGRATIONS_APROVADAS[NOME_SII])];
  assert.equal(depois.length, 82);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B49a (D-PROD-371): o estoque na unidade do cadastro classificado SOZINHO, como na release: ok, modo CONTRACT (formato de sempre, sem DROP TABLE e sem resto), nenhuma tabela nova nem coluna, os 6 CHECKs de unidade alargados; checksum, guarda e texto pinados; a penúltima do manifesto', () => {
  const c = classificarMigrations([ler(NOME_EUC)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, [CONTRACT_EUC]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_EUC], sha256(readFileSync(`backend/prisma/migrations/${NOME_EUC}/migration.sql`, 'utf8')));
  assert.equal(MIGRATIONS_APROVADAS[NOME_EUC], 'f9719220fd738d6a522fa0c0967c77dcde0dd6fa498d9ef31744b2387878a77f');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_EUC];
  assert.equal(Object.isFrozen(k), true);
  assert.deepEqual([k.decisao, k.guarda_sha256, [...k.drop]], ['D-PROD-371', GUARDA_EUC, []]);
  assert.deepEqual([...k.literais_guarda], ['ProdutoUnidadeConversao', 'EntradaEstoqueItem', 'SaidaEstoqueItem', 'AjusteEstoqueItem', 'OperacaoFinanceiraItem', 'AtividadeApontamentoProduto', 'UN', 'KG']);
  assert.equal(k.alter_antigas.length, 12);
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
  // Mais largos: nenhum CHECK novo recusa UN, nem exige KG/L; o serviço do financeiro continua só em UN.
  const novos = k.alter_antigas.filter((a) => a.includes(' ADD CONSTRAINT '));
  assert.equal(novos.length, 6);
  for (const a of novos) assert.ok(!a.includes('<> \'UN\'') && !a.includes('NOT IN') && !a.includes('IN (\'L\', \'KG\')'), a);
  assert.ok(novos[4].includes('"tipo_item" = \'SERVICO\'') && novos[4].includes('"unidade" = \'UN\''), 'o serviço continua em UN');
  assert.equal(NOMES.at(-57), NOME_EUC, 'a penúltima do manifesto (D-PROD-383: o domínio das atividades saiu depois)');
  assert.equal(NOMES.at(-58), NOME_DM, 'depois do diário da máquina (D-PROD-323)');
});

test('B49b (D-PROD-371): o mesmo arquivo com CHECK trocado (ainda recusando UN), DML (mudar a unidade dos produtos), DROP, coluna nova ou guarda alterada/ausente é recusado; o contrato é do NOME', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_EUC}/migration.sql`, 'utf8');
  const classificarE = classificarContractDe(NOME_EUC);
  assert.equal(classificarE(sql).ok, true, 'o original passa com o manifesto sintético');
  const alterado = classificarE(trocar(sql, 'ADD CONSTRAINT "EntradaEstoqueItem_unidade_check" CHECK (char_length(btrim("unidade")) > 0);', 'ADD CONSTRAINT "EntradaEstoqueItem_unidade_check" CHECK (char_length(btrim("unidade")) > 0 AND "unidade" <> \'UN\');'));
  assert.deepEqual(codigos(alterado), ['CONTRACT_ALTER_FORA_DO_CONTRATO']);
  for (const [ruim, codigo] of [
    ['UPDATE "Produto" SET "unidade_principal_estoque" = "unidade_medida";', 'SQL_NAO_RECONHECIDO'],
    ['DROP TABLE "SaidaEstoqueItem";', 'SQL_NAO_RECONHECIDO'],
    ['ALTER TABLE "Produto" ADD COLUMN "unidade_estoque" VARCHAR(8) NOT NULL DEFAULT \'KG\';', 'ALTER_EM_TABELA_ANTIGA'],
  ]) {
    const c = classificarE(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarE(trocar(sql, "'AjusteEstoqueItem_unidade_check') AND pg_get_constraintdef(oid) LIKE '%''UN''%') <> 4", "'AjusteEstoqueItem_unidade_check')) <> 4"))), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  const inicio = sql.indexOf('DO $$');
  const fim = sql.indexOf('END $$;', inicio) + 'END $$;'.length;
  assert.equal(classificarE(sql.slice(0, inicio) + sql.slice(fim)).ok, false);
  const outro = classificarMigrations([{ nome: '20261127200001_outro_nome', sql }], { manifesto: { '20261127200001_outro_nome': sha256(sql) } });
  assert.equal(outro.ok, false);
  assert.equal(outro.modo, 'EXPAND');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_EUC, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B49c (D-PROD-371/D-PROD-323): ordem de produção hoje — alvo com as 83 da main concluídas (por último o diário da máquina, D-PROD-323, checksum b1896a7c…aeb): o histórico confere, a única pendente é o estoque na unidade do cadastro e a barreira do CONTRACT a exige; checksum diferente ou registro parcial é divergência; depois dela, 84 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-383: o domínio das atividades (NOME_RA) é de release posterior; "hoje" a main ainda não o tem (nem as tarefas, D-PROD-392).
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_RA && d.name !== NOME_TPC && d.name !== NOME_EA && d.name !== NOME_RMPC && d.name !== NOME_CAD && d.name !== NOME_CAB && d.name !== NOME_REN && d.name !== NOME_LCS && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 84);
  assert.ok(locais.every((l) => l.nome <= NOME_EUC), 'o estoque na unidade do cadastro (D-PROD-371) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_EUC && l.nome !== NOME_DM);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_DM)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 83);
  assert.equal(linhas.at(-1).checksum, 'b1896a7c2d350fe31a313563f97192bd961db4c9b905b235bbecced90bfc0aeb');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_EUC], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_EUC, decisao: 'D-PROD-371' }], 'CONTRACT: a barreira exige a D-PROD-371');
  const linhaE = (checksum, extra = {}) => ({ migration_name: NOME_EUC, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_DM], 'manual', GUARDA_EUC]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaE(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaE(MIGRATIONS_APROVADAS[NOME_EUC], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaE(MIGRATIONS_APROVADAS[NOME_EUC])];
  assert.equal(depois.length, 84);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B50a (D-PROD-383): o domínio das atividades classificado SOZINHO, como na release: ok, modo CONTRACT com o DROP no fim (drop_no_fim, como a D-PROD-208), nenhuma tabela nova nem coluna, as 16 tabelas removidas na ordem e o descritor com o CHECK, as 2 FKs, os 2 índices e as 2 colunas que saem de AbastecimentoBem; checksum, guarda e texto pinados; a última do manifesto', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_RA}/migration.sql`, 'utf8');
  const c = classificarMigrations([ler(NOME_RA)]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, [CONTRACT_RA]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_RA], sha256(sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_RA], 'ea08ab3db62c39d402cbfe53ddd6524dff22c0036bf7d3dd2b2c4eba45736139');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_RA];
  for (const o of [k, k.drop, k.literais_guarda, k.alter_antigas]) assert.equal(Object.isFrozen(o), true);
  assert.deepEqual([k.decisao, k.guarda_sha256], ['D-PROD-383', GUARDA_RA]);
  assert.deepEqual([...k.drop], DROP_RA);
  assert.equal(k.drop_no_fim, true);
  assert.equal(k.conversao, undefined);
  assert.deepEqual([...k.literais_guarda], ['AbastecimentoBem']);
  assert.deepEqual([...k.alter_antigas], ALTER_RA);
  assert.ok(k.alter_antigas.every((a) => !a.includes(';') && a === a.replace(/\s+/g, ' ').trim()), 'texto normalizado, sem o ";"');
  // A guarda é a PRIMEIRA instrução (único bloco DO: nada é criado, então não há RLS novo); depois, EXATAMENTE as 7
  // instruções em AbastecimentoBem e os 16 DROP TABLE, nesta ordem, sem resto entre elas; o último DROP fecha o arquivo.
  const semComent = sql.replace(/--[^\n]*/g, '');
  assert.equal((semComent.match(/DO\s+\$\$/g) ?? []).length, 1);
  assert.ok(semComent.trimStart().startsWith('DO $$'));
  assert.ok(semComent.trimEnd().endsWith('DROP TABLE "Planejamento";'));
  const corpo = semComent.match(/DO\s+\$\$([\s\S]*?)\$\$\s*;/)[1].replace(/\s+/g, ' ').trim();
  assert.equal(sha256(corpo), k.guarda_sha256);
  const depois = semComent.slice(semComent.indexOf('END $$;') + 'END $$;'.length).split(';').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepEqual(depois, [...ALTER_RA, ...DROP_RA.map((t) => `DROP TABLE "${t}"`)]);
  // A guarda só cita as 16 que saem e AbastecimentoBem; trava as 17 em ACCESS EXCLUSIVE ANTES de contar as linhas.
  const citadas = [...new Set([...corpo.matchAll(/'([A-Z][A-Za-z]+)'|public\."([A-Za-z]+)"/g)].map((x) => x[1] ?? x[2]))].sort();
  assert.deepEqual(citadas, ['AbastecimentoBem', ...DROP_RA].sort());
  assert.ok(corpo.includes("PERFORM set_config('lock_timeout', '5s', true); PERFORM set_config('statement_timeout', '120s', true); PERFORM pg_advisory_xact_lock(72707369);"));
  const trava = corpo.indexOf(`LOCK TABLE public."AbastecimentoBem", ${DROP_RA.map((t) => `public."${t}"`).join(', ')} IN ACCESS EXCLUSIVE MODE;`);
  const ligados = corpo.indexOf('SELECT count(*) INTO n_ligados FROM public."AbastecimentoBem"');
  const contagens = corpo.indexOf('FROM public.%I GROUP BY cliente_id');
  assert.ok(trava > 0 && ligados > trava && contagens > trava, 'a trava vem antes das conferências de conteúdo');
  // Nada de CASCADE, IF EXISTS, NOT VALID, DEFAULT, criação ou DML fora da guarda.
  const semGuarda = semComent.slice(semComent.indexOf('END $$;'));
  assert.doesNotMatch(semGuarda, /CASCADE|IF EXISTS|NOT VALID|\bDEFAULT\b|\bCREATE\b|\bADD\b|\bINSERT\b|\bUPDATE\b|\bDELETE\b|\bTRUNCATE\b/);
  assert.equal(NOMES.at(-56), NOME_RA, 'a penúltima do manifesto (D-PROD-392: as tarefas no padrão de campo vieram depois)');
  assert.equal(NOMES.at(-57), NOME_EUC, 'depois do estoque na unidade do cadastro (D-PROD-371)');
});

test('B50b (D-PROD-383): o mesmo arquivo com uma das 7 instruções em AbastecimentoBem trocada, faltando ou fora de ordem, um DROP com CASCADE, IF EXISTS, fora de ordem, faltando, de outra tabela ou com instrução depois, DML no resto, a guarda alterada, ausente ou citando outra tabela é recusado; sem `drop_no_fim` o arquivo real não casa; o contrato é do NOME', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_RA}/migration.sql`, 'utf8');
  const classificarR = classificarContractDe(NOME_RA);
  assert.deepEqual(classificarR(sql).violacoes, [], 'o original passa com o manifesto sintético');
  const alteracoes = {
    checkCascade: trocar(sql, 'DROP CONSTRAINT "AbastecimentoBem_atividade_check";', 'DROP CONSTRAINT "AbastecimentoBem_atividade_check" CASCADE;'),
    fkIfExists: trocar(sql, 'DROP CONSTRAINT "AbastecimentoBem_apontamento_fkey";', 'DROP CONSTRAINT IF EXISTS "AbastecimentoBem_apontamento_fkey";'),
    indiceIfExists: trocar(sql, 'DROP INDEX "AbastecimentoBem_atividade_idx";', 'DROP INDEX IF EXISTS "AbastecimentoBem_atividade_idx";'),
    colunaCascade: trocar(sql, 'DROP COLUMN "atividade_id";', 'DROP COLUMN "atividade_id" CASCADE;'),
    semUmaColuna: trocar(sql, 'ALTER TABLE "AbastecimentoBem" DROP COLUMN "apontamento_id";\n', ''),
    ordemTrocada: trocar(sql, 'DROP INDEX "AbastecimentoBem_apontamento_idx";\nDROP INDEX "AbastecimentoBem_atividade_idx";', 'DROP INDEX "AbastecimentoBem_atividade_idx";\nDROP INDEX "AbastecimentoBem_apontamento_idx";'),
    outraColuna: trocar(sql, 'DROP COLUMN "atividade_id";', 'DROP COLUMN "bem_id";'),
  };
  for (const [caso, ruim] of Object.entries(alteracoes)) {
    assert.deepEqual(codigos(classificarR(ruim)), ['CONTRACT_ALTER_FORA_DO_CONTRATO'], caso);
  }
  const drops = {
    cascade: trocar(sql, 'DROP TABLE "Servico";', 'DROP TABLE "Servico" CASCADE;'),
    ifExists: trocar(sql, 'DROP TABLE "TipoAtividade";', 'DROP TABLE IF EXISTS "TipoAtividade";'),
    ordemTrocada: trocar(sql, 'DROP TABLE "Atividade";\nDROP TABLE "TipoAtividade";', 'DROP TABLE "TipoAtividade";\nDROP TABLE "Atividade";'),
    outraTabela: trocar(sql, 'DROP TABLE "Planejamento";', 'DROP TABLE "AbastecimentoBem";'),
    faltando: trocar(sql, 'DROP TABLE "AtividadePlantio";\n', ''),
    dropDepois: `${sql}\nDROP TABLE "GrupoAtividade";\n`,
    dmlDepois: `${sql}\nDELETE FROM "AbastecimentoBem";\n`,
  };
  for (const [caso, ruim] of Object.entries(drops)) {
    assert.deepEqual(codigos(classificarR(ruim)), ['CONTRACT_DROP_FORA_DO_CONTRATO'], `${caso}: ${JSON.stringify(classificarR(ruim).violacoes)}`);
  }
  // O resto (entre as 7 e os DROP) é EXPAND: DML e DROP recusados como sempre.
  const noResto = (ddl) => trocar(sql, 'DROP TABLE "AtividadePlantio";', `${ddl}\nDROP TABLE "AtividadePlantio";`);
  for (const ddl of ['UPDATE "AbastecimentoBem" SET "observacao" = NULL;', 'DELETE FROM "Atividade";', 'DROP TABLE "GrupoAtividade";']) {
    assert.deepEqual(codigos(classificarR(noResto(ddl))), ['SQL_NAO_RECONHECIDO'], ddl);
  }
  // A guarda: alterada → não reconhecida; ausente → ausente; citando outra tabela → DO_EM_TABELA_ANTIGA.
  assert.deepEqual(codigos(classificarR(trocar(sql, 'IF n_ligados > 0 THEN', 'IF n_ligados > 1 THEN'))), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.deepEqual(codigos(classificarR(trocar(sql, "PERFORM set_config('lock_timeout', '5s', true);\n", ''))), ['CONTRACT_GUARDA_NAO_RECONHECIDA']);
  assert.ok(codigos(classificarR(trocar(sql, "'TipoAtividade','Planejamento'];", "'TipoAtividade','Planejamento','GrupoAtividade'];"))).includes('DO_EM_TABELA_ANTIGA'));
  const inicio = sql.indexOf('DO $$');
  const fim = sql.indexOf('END $$;', inicio) + 'END $$;'.length;
  assert.deepEqual(codigos(classificarR(sql.slice(0, inicio) + sql.slice(fim))), ['CONTRACT_GUARDA_AUSENTE']);
  // Sem `drop_no_fim` (o formato de sempre) a mesma entrada exige os DROP logo depois da guarda: o arquivo real não casa.
  const { drop_no_fim: _, ...semCauda } = MIGRATIONS_CONTRACT_APROVADAS[NOME_RA];
  const r = classificarR(sql, { contratos: { [NOME_RA]: semCauda } });
  assert.deepEqual(codigos(r), ['CONTRACT_DROP_FORA_DO_CONTRATO']);
  assert.match(r.violacoes[0].detalhe, /^posição 0: esperado DROP TABLE "AtividadePlantio"/);
  const outro = classificarMigrations([{ nome: '20261128100001_outro_nome', sql }], { manifesto: { '20261128100001_outro_nome': sha256(sql) } });
  assert.equal(outro.ok, false);
  assert.equal(outro.modo, 'EXPAND');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_RA, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B50c (D-PROD-383/D-PROD-371): ordem de produção hoje — alvo com as 84 da main concluídas (por último o estoque na unidade do cadastro, D-PROD-371, checksum f9719220…877f): o histórico confere, a única pendente é o domínio das atividades e a barreira do CONTRACT a exige; checksum diferente ou registro parcial é divergência; depois dela, 85 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-392: as tarefas no padrão de campo (NOME_TPC) vieram depois; "hoje" a main ainda não as tem (nem a D-PROD-396).
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_TPC && d.name !== NOME_EA && d.name !== NOME_RMPC && d.name !== NOME_CAD && d.name !== NOME_CAB && d.name !== NOME_REN && d.name !== NOME_LCS && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 85);
  assert.ok(locais.every((l) => l.nome <= NOME_RA), 'o domínio das atividades (D-PROD-383) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_RA && l.nome !== NOME_EUC);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_EUC)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 84);
  assert.equal(linhas.at(-1).checksum, 'f9719220fd738d6a522fa0c0967c77dcde0dd6fa498d9ef31744b2387878a77f');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_RA], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_RA, decisao: 'D-PROD-383' }], 'CONTRACT: a barreira exige a D-PROD-383');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_RA, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_EUC], 'manual', GUARDA_RA]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_RA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_RA])];
  assert.equal(depois.length, 85);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B51a (D-PROD-392): as tarefas no padrão de campo classificadas SOZINHAS, como na release: ok, EXPAND puro, as 3 tabelas novas com RLS, as 5 colunas anuláveis em tabelas antigas, nenhum CONTRACT; checksum e RLS pinados; a antepenúltima do manifesto', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_TPC}/migration.sql`, 'utf8');
  const c = classificarMigrations([{ nome: NOME_TPC, sql }]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, NOVAS_TPC);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), COLUNAS_TPC);
  assert.deepEqual(c.contract, []);
  assert.equal(MIGRATIONS_APROVADAS[NOME_TPC], sha256(sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_TPC], '4c4b47208b9e37ad728c12f55c1f46170cce09b4714dfdb15a66a28628c196fd');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_TPC), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_TPC), 'o RLS das novas é corpo pinado');
  // As colunas novas são anuláveis e sem DEFAULT; as FKs das tabelas novas começam pelo tenant.
  const semComentarios = sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');
  assert.doesNotMatch(semComentarios, /\bDROP\s+(TABLE|COLUMN|CONSTRAINT|INDEX)\b|\bRENAME\b|ALTER COLUMN|^\s*(UPDATE|INSERT|DELETE|TRUNCATE)\b/m);
  for (const col of COLUNAS_TPC) {
    const [t, nome] = col.split('.');
    assert.match(sql, new RegExp(`ALTER TABLE "${t}" ADD COLUMN\\s+"${nome}" (VARCHAR\\(\\d+\\)|INTEGER|TIMESTAMP\\(3\\));`), col);
  }
  for (const fk of sql.matchAll(/FOREIGN KEY \(([^)]*)\)/g)) assert.ok(fk[1].startsWith('"cliente_id"'), fk[0]);
  assert.equal(NOMES.at(-55), NOME_TPC, 'a antepenúltima do manifesto (D-PROD-396: as linhas da entrada de animais e D-PROD-400: o modelo pasto × categoria vieram depois)');
  assert.equal(NOMES.at(-56), NOME_RA, 'depois do domínio das atividades (D-PROD-383)');
});

test('B51b (D-PROD-392): o mesmo arquivo com DML (copiar os responsáveis na migration), coluna NOT NULL com DEFAULT em tabela antiga, UNIQUE em tabela antiga ou RLS citando tabela antiga é recusado; byte diferente do pinado diverge', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_TPC}/migration.sql`, 'utf8');
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_TPC, sql: x }], { manifesto: { [NOME_TPC]: sha256(x) }, doAprovados: [...DO_RLS_APROVADOS] });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const [ruim, codigo] of [
    ['INSERT INTO "TarefaResponsavel" ("id", "cliente_id", "tarefa_id", "usuario_id", "updatedAt") SELECT "id", "cliente_id", "id", "responsavel_id", now() FROM "LancamentoTarefa" WHERE "responsavel_id" IS NOT NULL;', 'SQL_NAO_RECONHECIDO'],
    ['ALTER TABLE "LancamentoTarefa" ADD COLUMN "trabalhado_total" INTEGER NOT NULL DEFAULT 0;', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "LancamentoTarefa_hora_key" ON "LancamentoTarefa"("cliente_id", "hora_prevista");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "LancamentoTarefa" DROP COLUMN "responsavel";', 'ALTER_EM_TABELA_ANTIGA'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const rlsAntiga = trocar(sql, "ARRAY['TarefaResponsavel', 'ComentarioTarefa', 'AnexoTarefa']", "ARRAY['TarefaResponsavel', 'ComentarioTarefa', 'AnexoTarefa', 'LancamentoTarefa']");
  assert.ok(codigos(classificarMigrations([{ nome: NOME_TPC, sql: rlsAntiga }], { manifesto: { [NOME_TPC]: sha256(rlsAntiga) } })).includes('DO_EM_TABELA_ANTIGA'));
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_TPC, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B51c (D-PROD-392/D-PROD-383): ordem de produção — alvo com as 85 da main concluídas (por último o domínio das atividades, D-PROD-383, checksum ea08ab3d…6139): o histórico confere, a única pendente são as tarefas no padrão de campo, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 86 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-396: as linhas da entrada de animais (NOME_EA) são de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_EA && d.name !== NOME_RMPC && d.name !== NOME_CAD && d.name !== NOME_CAB && d.name !== NOME_REN && d.name !== NOME_LCS && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 86);
  assert.ok(locais.every((l) => l.nome <= NOME_TPC), 'as tarefas no padrão de campo (D-PROD-392) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_TPC && l.nome !== NOME_RA);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_RA)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 85);
  assert.equal(linhas.at(-1).checksum, 'ea08ab3db62c39d402cbfe53ddd6524dff22c0036bf7d3dd2b2c4eba45736139');
  const h = conferirHistoricoRemoto({ locais, linhas });
  assert.deepEqual(h, { ok: true, codigo: null, pendentes: [NOME_TPC], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nada a autorizar');
  const linhaT = (checksum, extra = {}) => ({ migration_name: NOME_TPC, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_RA], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaT(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaT(MIGRATIONS_APROVADAS[NOME_TPC], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaT(MIGRATIONS_APROVADAS[NOME_TPC])];
  assert.equal(depois.length, 86);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B52a (D-PROD-396): as linhas da entrada de animais classificadas SOZINHAS, como na release: ok, EXPAND puro, a tabela nova CADANIMAISLINHA e as 8 colunas anuláveis no Lote, nenhum CONTRACT; checksum e RLS pinados; a penúltima do manifesto', () => {
  assert.equal(NOMES.at(-54), NOME_EA, 'a penúltima do manifesto (D-PROD-400: o modelo pasto × categoria veio depois)');
  assert.equal(NOMES.at(-55), NOME_TPC, 'depois das tarefas no padrão de campo (D-PROD-392)');
  const sql = readFileSync(`backend/prisma/migrations/${NOME_EA}/migration.sql`, 'utf8');
  assert.equal(sha256(sql), MIGRATIONS_APROVADAS[NOME_EA]);
  const c = classificarMigrations([{ nome: NOME_EA, sql }]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, ['CADANIMAISLINHA']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['Lote.divisor_arroba', 'Lote.operacao_financeira_id', 'Lote.peso_chegada_total_kg', 'Lote.peso_origem_total_kg', 'Lote.preco_forma', 'Lote.preco_valor', 'Lote.valor_comissao', 'Lote.valor_outras_despesas']);
  assert.deepEqual(c.contract, []);
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_EA, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B52c (D-PROD-396/D-PROD-392): ordem de produção — alvo com as 86 da main concluídas (por último as tarefas no padrão de campo, D-PROD-392, checksum 4c4b4720…96fd): o histórico confere, a única pendente são as linhas da entrada de animais, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 87 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-400: o modelo pasto × categoria do rebanho (NOME_RMPC) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_RMPC && d.name !== NOME_CAD && d.name !== NOME_CAB && d.name !== NOME_REN && d.name !== NOME_LCS && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 87);
  assert.ok(locais.every((l) => l.nome <= NOME_EA), 'as linhas da entrada de animais (D-PROD-396) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_EA && l.nome !== NOME_TPC);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_TPC)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 86);
  assert.equal(linhas.at(-1).migration_name, NOME_TPC);
  assert.equal(linhas.at(-1).checksum, '4c4b47208b9e37ad728c12f55c1f46170cce09b4714dfdb15a66a28628c196fd');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_EA], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaE = (checksum, extra = {}) => ({ migration_name: NOME_EA, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_TPC], MIGRATIONS_APROVADAS[NOME_RA], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaE(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaE(MIGRATIONS_APROVADAS[NOME_EA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaE(MIGRATIONS_APROVADAS[NOME_EA])];
  assert.equal(depois.length, 87);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B53a (D-PROD-400): o modelo pasto × categoria do rebanho classificado SOZINHO, como na release: ok, EXPAND puro, as 3 tabelas novas com RLS, as 7 colunas anuláveis em tabelas antigas (uma DATE), nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  assert.equal(NOMES.at(-53), NOME_RMPC, 'a última do manifesto');
  assert.equal(NOMES.at(-54), NOME_EA, 'depois das linhas da entrada de animais (D-PROD-396)');
  const sql = readFileSync(`backend/prisma/migrations/${NOME_RMPC}/migration.sql`, 'utf8');
  assert.equal(sha256(sql), MIGRATIONS_APROVADAS[NOME_RMPC]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_RMPC], '2b5e34d81081c5664ca08635b6d5511ca3a605e5abc855c687496033efb265b0');
  const c = classificarMigrations([{ nome: NOME_RMPC, sql }]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, NOVAS_RMPC);
  // RebanhoLedgerAtivacao.modelo_ativado_em é TIMESTAMP(3): as 3 da ativação, a origem da partida, a data do
  // identificador e o evento do nascimento — 7 colunas, 6 nomes distintos por tabela.coluna mais a data.
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), COLUNAS_RMPC);
  assert.equal(c.colunas_novas_em_tabelas_antigas.length, 6);
  assert.deepEqual(c.contract, []);
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_RMPC), false, 'EXPAND: sem entrada CONTRACT');
  assert.ok(DO_RLS_APROVADOS.includes(DO_RMPC), 'o RLS das novas é corpo pinado');
  // Sem DROP, RENAME, ALTER COLUMN, DML; sem FK, UNIQUE, CHECK ou DEFAULT em tabela antiga; FKs das novas começam pelo tenant.
  const semComentarios = sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');
  assert.doesNotMatch(semComentarios, /\bDROP\s+(TABLE|COLUMN|INDEX)\b|\bRENAME\b|ALTER COLUMN|^\s*(UPDATE|INSERT|DELETE|TRUNCATE)\b/m);
  for (const antiga of ['PartidaRebanho', 'RebanhoLedgerAtivacao', 'PosicaoRebanho', 'Lote']) {
    assert.doesNotMatch(semComentarios, new RegExp(`ALTER TABLE "${antiga}" ADD CONSTRAINT`), antiga);
    assert.doesNotMatch(semComentarios, new RegExp(`CREATE UNIQUE INDEX "[^"]+" ON "${antiga}"`), antiga);
  }
  assert.match(sql, /ALTER TABLE "PosicaoRebanho" ADD COLUMN "identificador_desde" DATE;/);
  for (const fk of sql.matchAll(/FOREIGN KEY \(([^)]*)\)/g)) assert.ok(fk[1].startsWith('"cliente_id"'), fk[0]);
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_RMPC, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B53b (D-PROD-400): DATE anulável sem DEFAULT em tabela antiga passa pelo caminho EXPAND; DATE NOT NULL, DATE com DEFAULT, FK/CHECK/UNIQUE em tabela antiga ou RLS citando tabela antiga é recusado', () => {
  const sql = readFileSync(`backend/prisma/migrations/${NOME_RMPC}/migration.sql`, 'utf8');
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_RMPC, sql: x }], { manifesto: { [NOME_RMPC]: sha256(x) }, doAprovados: [...DO_RLS_APROVADOS] });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const soDate = (linha) => classificarMigrations([{ nome: '20990101000000_so_date', sql: linha }], { manifesto: { '20990101000000_so_date': sha256(linha) } });
  const ok = soDate('ALTER TABLE "PosicaoRebanho" ADD COLUMN "outra_data" DATE;');
  assert.deepEqual(ok.violacoes, []);
  assert.deepEqual(ok.colunas_novas_em_tabelas_antigas, ['PosicaoRebanho.outra_data']);
  for (const ruim of [
    'ALTER TABLE "PosicaoRebanho" ADD COLUMN "outra_data" DATE NOT NULL;',
    'ALTER TABLE "PosicaoRebanho" ADD COLUMN "outra_data" DATE DEFAULT CURRENT_DATE;',
    'ALTER TABLE "PosicaoRebanho" ADD COLUMN "outra_data" DATE NOT NULL DEFAULT \'2026-01-01\';',
    'ALTER TABLE "PosicaoRebanho" ADD COLUMN "outra_data" DATE[];',
  ]) {
    assert.deepEqual(codigos(soDate(ruim)), ['ALTER_EM_TABELA_ANTIGA'], ruim);
  }
  for (const [ruim, codigo] of [
    ['ALTER TABLE "PartidaRebanho" ADD CONSTRAINT "PartidaRebanho_origem_fkey" FOREIGN KEY ("cliente_id", "origem_id") REFERENCES "Lote"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "RebanhoLedgerAtivacao" ADD CONSTRAINT "RebanhoLedgerAtivacao_modelo_check" CHECK ("modelo" IN (\'por_origem\', \'pasto_categoria\'));', 'ALTER_EM_TABELA_ANTIGA'],
    ['ALTER TABLE "RebanhoLedgerAtivacao" ADD COLUMN "modelo_padrao" VARCHAR(24) DEFAULT \'por_origem\';', 'ALTER_EM_TABELA_ANTIGA'],
    ['CREATE UNIQUE INDEX "Lote_nascimento_key" ON "Lote"("cliente_id", "nascimento_evento_id");', 'UNIQUE_EM_TABELA_ANTIGA'],
    ['UPDATE "RebanhoLedgerAtivacao" SET "modelo" = \'por_origem\';', 'SQL_NAO_RECONHECIDO'],
  ]) {
    const c = comManifesto(`${sql}\n${ruim}\n`);
    assert.equal(c.ok, false, ruim);
    assert.ok(c.violacoes.some((v) => v.codigo === codigo), `${ruim} → ${JSON.stringify(c.violacoes)}`);
  }
  const rlsAntiga = trocar(sql, "ARRAY['RebanhoMigracaoModelo', 'RebanhoPosicaoMigrada', 'RebanhoMigracaoItem']", "ARRAY['RebanhoMigracaoModelo', 'RebanhoPosicaoMigrada', 'RebanhoMigracaoItem', 'PartidaRebanho']");
  assert.ok(codigos(classificarMigrations([{ nome: NOME_RMPC, sql: rlsAntiga }], { manifesto: { [NOME_RMPC]: sha256(rlsAntiga) } })).includes('DO_EM_TABELA_ANTIGA'));
});

test('B53c (D-PROD-400/D-PROD-396): ordem de produção — alvo com as 87 da main concluídas (por último as linhas da entrada de animais, D-PROD-396, checksum 0b15862d…7f39): o histórico confere, a única pendente é o modelo pasto × categoria, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 88 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-411: o CONTRACT da etapa 3B-2 (NOME_CAD) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_CAD && d.name !== NOME_CAB && d.name !== NOME_REN && d.name !== NOME_LCS && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 88);
  assert.ok(locais.every((l) => l.nome <= NOME_RMPC), 'o modelo pasto × categoria (D-PROD-400) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const anteriores = locais.filter((l) => l.nome !== NOME_RMPC && l.nome !== NOME_EA);
  const linhas = [...anteriores, locais.find((l) => l.nome === NOME_EA)].map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 87);
  assert.equal(linhas.at(-1).migration_name, NOME_EA);
  assert.equal(linhas.at(-1).checksum, '0b15862d085c60833bdbea25b71fe524db72382e836892914a1ec49922e87f39');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_RMPC], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaM = (checksum, extra = {}) => ({ migration_name: NOME_RMPC, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_EA], MIGRATIONS_APROVADAS[NOME_TPC], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaM(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaM(MIGRATIONS_APROVADAS[NOME_RMPC], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaM(MIGRATIONS_APROVADAS[NOME_RMPC])];
  assert.equal(depois.length, 88);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B54a (D-PROD-411): o CONTRACT da etapa 3B-2 classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND (sem resto), o descritor com os 3 DROP do rastreio, as 10 colunas removidas, o RENAME Lote → CADANIMAIS com os 14 nomes e a FK e o CHECK adicionados; checksum, guarda e as 37 instruções pinados', () => {
  const m = ler(NOME_CAD);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_CAD]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_CAD], sha256(m.sql));
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_CAD];
  assert.equal(Object.isFrozen(k), true);
  assert.deepEqual(k.drop, DROP_CAD);
  assert.equal(k.conversao, undefined, 'formato de sempre: sem conversão');
  assert.equal(k.drop_no_fim, undefined, 'os DROP vêm logo depois da guarda');
  assert.equal(k.alter_antigas.length, 37);
  assert.match(k.alter_antigas[0], /^INSERT INTO "CADANIMAISLINHA" .* SELECT 'linha_' \|\| l\."id", .* FROM "Lote" AS l WHERE l\."quantidade_entrada" > 0 AND NOT EXISTS/);
  assert.deepEqual(k.alter_antigas.slice(1, 4).map((a) => a.split(' ').slice(0, 3).join(' ')), ['DELETE FROM "PesoRebanho"', 'DELETE FROM "PartidaRebanho"', 'DELETE FROM "PosicaoRebanho"']);
  assert.equal(k.alter_antigas[9], 'ALTER TABLE "Lote" RENAME TO "CADANIMAIS"');
  assert.deepEqual(k.alter_antigas.slice(-3), [
    'ALTER TABLE "RebanhoLedgerAtivacao" ALTER COLUMN "modelo" SET DEFAULT \'pasto_categoria\'',
    'ALTER TABLE "RebanhoLedgerAtivacao" ALTER COLUMN "modelo" SET NOT NULL',
    'ALTER TABLE "RebanhoLedgerAtivacao" ADD CONSTRAINT "RebanhoLedgerAtivacao_modelo_valido" CHECK ("modelo" = \'pasto_categoria\')',
  ]);
  // Nenhuma instrução pinada usa CASCADE (fora do ON UPDATE CASCADE da FK) nem IF EXISTS.
  assert.ok(k.alter_antigas.every((a) => !/\bCASCADE\b/.test(a.replace(/ ON UPDATE CASCADE$/, '')) && !/IF (NOT )?EXISTS/.test(a)));
});

test('B54b (D-PROD-411): fora do contrato → recusa — instrução pinada alterada, trocada de ordem ou com CASCADE; DROP do rastreio trocado; guarda alterada; instrução a mais depois (o resto é EXPAND e recusa DML e RENAME); o mesmo SQL com outro nome', () => {
  const { sql } = ler(NOME_CAD);
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_CAD, sql: s }], { manifesto: { [NOME_CAD]: sha256(s) } });
  const casos = {
    cascade: [trocar(sql, 'ALTER TABLE "CADANIMAIS" DROP COLUMN "raca_predominante";', 'ALTER TABLE "CADANIMAIS" DROP COLUMN "raca_predominante" CASCADE;'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    outra_coluna: [trocar(sql, 'ALTER TABLE "CADANIMAIS" DROP COLUMN "raca_predominante";', 'ALTER TABLE "CADANIMAIS" DROP COLUMN "quantidade_cabecas";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    ordem: [trocar(sql, 'ALTER TABLE "PosicaoRebanho" DROP COLUMN "linhagem";\nALTER TABLE "PosicaoRebanho" DROP COLUMN "numero_lote";', 'ALTER TABLE "PosicaoRebanho" DROP COLUMN "numero_lote";\nALTER TABLE "PosicaoRebanho" DROP COLUMN "linhagem";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    check_largo: [trocar(sql, 'CHECK ("modelo" = \'pasto_categoria\');', 'CHECK ("modelo" IN (\'pasto_categoria\', \'por_origem\'));'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    fk_set_null: [trocar(sql, 'REFERENCES "CADANIMAIS"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT', 'REFERENCES "CADANIMAIS"("cliente_id", "empresa_id", "id") ON DELETE SET NULL'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    delete_tudo: [trocar(sql, 'DELETE FROM "PosicaoRebanho" WHERE left("chave_identidade", 6) <> \'["pc",\';', 'DELETE FROM "PosicaoRebanho";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    drop_trocado: [trocar(sql, 'DROP TABLE "RebanhoMigracaoItem";\nDROP TABLE "RebanhoPosicaoMigrada";', 'DROP TABLE "RebanhoPosicaoMigrada";\nDROP TABLE "RebanhoMigracaoItem";'), 'CONTRACT_DROP_FORA_DO_CONTRATO'],
    guarda: [trocar(sql, "WHERE a.modelo IS DISTINCT FROM 'pasto_categoria';", "WHERE a.modelo = 'por_origem';"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    dml_a_mais: [`${sql}\nDELETE FROM "CADANIMAISLINHA";\n`, 'SQL_NAO_RECONHECIDO'],
    rename_a_mais: [`${sql}\nALTER TABLE "CADANIMAISLINHA" RENAME TO "EntradaAnimaisLinha";\n`, 'ALTER_EM_TABELA_ANTIGA'],
  };
  for (const [caso, [s, codigo]] of Object.entries(casos)) {
    const c = comManifesto(s);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20261203100001_outro_nome', sql }], { manifesto: { '20261203100001_outro_nome': sha256(sql) } });
  assert.equal(outroNome.ok, false);
  assert.ok(codigos(outroNome).includes('DO_NAO_RECONHECIDO'), JSON.stringify(outroNome.violacoes));
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_CAD, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B54c (D-PROD-411/D-PROD-400): ordem de produção — alvo com as 88 da main concluídas (por último o modelo pasto × categoria, D-PROD-400, checksum 2b5e34d8…65b0): o histórico confere, a única pendente é o CONTRACT da etapa 3B-2 e a barreira o exige (só com a decisão exata, release isolada); checksum diferente ou registro parcial é divergência; depois dela, 89 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-413: o CONTRACT da etapa 3C (NOME_CAB) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_CAB && d.name !== NOME_REN && d.name !== NOME_LCS && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 89);
  assert.ok(locais.every((l) => l.nome <= NOME_CAD), 'o CONTRACT da etapa 3B-2 (D-PROD-411) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_CAD).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 88);
  assert.equal(linhas.at(-1).migration_name, NOME_RMPC);
  assert.equal(linhas.at(-1).checksum, '2b5e34d81081c5664ca08635b6d5511ca3a605e5abc855c687496033efb265b0');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_CAD], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_CAD, decisao: 'D-PROD-411' }], 'CONTRACT: a barreira exige a D-PROD-411');
  const classificacao = classificarMigrations([ler(NOME_CAD)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_CAD], classificacao, autorizacao: 'D-PROD-411' }), { ok: true, codigo: null });
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_CAD], classificacao, autorizacao: 'D-PROD-400' }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_CAD], classificacao, autorizacao: null }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_RMPC, NOME_CAD], classificacao, autorizacao: 'D-PROD-411' }).codigo, 'CONTRACT_NAO_ISOLADO');
  const linhaC = (checksum, extra = {}) => ({ migration_name: NOME_CAD, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_RMPC], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_CAD].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaC(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaC(MIGRATIONS_APROVADAS[NOME_CAD], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaC(MIGRATIONS_APROVADAS[NOME_CAD])];
  assert.equal(depois.length, 89);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B55a (D-PROD-413): o CONTRACT da etapa 3C classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND (sem resto), o descritor com as 10 colunas, a FK e os 3 índices da entrada e as 2 colunas, a FK e o índice de lote da tarefa removidos; checksum, guarda e as 19 instruções pinados', () => {
  const m = ler(NOME_CAB);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_CAB]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_CAB], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_CAB], '7953afced1792d00879da9d9e7fa1b6009efbc2e06ba733913ad05c5ce960c2e');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_CAB];
  assert.equal(Object.isFrozen(k), true);
  assert.equal(k.guarda_sha256, '60dc50d91af154d66a8186b4c92667159c8ab29e9188220a782733d6dd729a90');
  assert.deepEqual(k.drop, []);
  assert.equal(k.conversao, undefined, 'formato de sempre: sem conversão');
  assert.equal(k.drop_no_fim, undefined);
  assert.equal(k.alter_antigas.length, 19);
  assert.match(k.alter_antigas[0], /^INSERT INTO "RebanhoLedgerAtivacao" .* SELECT 'ativacao_' \|\| e\."id", .* FROM "Empresa" AS e WHERE NOT EXISTS/);
  assert.equal(k.alter_antigas[1], 'ALTER TABLE "CADANIMAIS" DROP CONSTRAINT "CADANIMAIS_cliente_id_area_atual_id_fkey"');
  assert.deepEqual(k.alter_antigas.slice(5, 15), COLUNAS_CAB.map((c) => `ALTER TABLE "CADANIMAIS" DROP COLUMN "${c}"`));
  assert.deepEqual(k.alter_antigas.slice(15), [
    'ALTER TABLE "LancamentoTarefa" DROP CONSTRAINT "LancamentoTarefa_cliente_id_lote_id_fkey"',
    'DROP INDEX "LancamentoTarefa_cliente_id_lote_id_idx"',
    'ALTER TABLE "LancamentoTarefa" DROP COLUMN "lote_id"',
    'ALTER TABLE "LancamentoTarefa" DROP COLUMN "lote_nome"',
  ]);
  assert.ok(k.alter_antigas.every((a) => !/\bCASCADE\b/.test(a) && !/IF (NOT )?EXISTS/.test(a)));
  assert.equal(NOMES.at(-51), NOME_CAB, 'a penúltima do manifesto (D-PROD-415: os renomes da etapa 3D vieram depois)');
  assert.equal(NOMES.at(-52), NOME_CAD, 'depois do CONTRACT da etapa 3B-2 (D-PROD-411)');
});

test('B55b (D-PROD-413): fora do contrato → recusa — instrução pinada alterada, trocada de ordem ou com CASCADE; ativação de toda fazenda; guarda alterada; instrução a mais depois (o resto é EXPAND e recusa DML e DROP COLUMN); o mesmo SQL com outro nome', () => {
  const { sql } = ler(NOME_CAB);
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_CAB, sql: s }], { manifesto: { [NOME_CAB]: sha256(s) } });
  const casos = {
    cascade: [trocar(sql, 'ALTER TABLE "CADANIMAIS" DROP COLUMN "status";', 'ALTER TABLE "CADANIMAIS" DROP COLUMN "status" CASCADE;'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    outra_coluna: [trocar(sql, 'ALTER TABLE "CADANIMAIS" DROP COLUMN "status";', 'ALTER TABLE "CADANIMAIS" DROP COLUMN "numero_lote";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    ordem: [trocar(sql, 'ALTER TABLE "CADANIMAIS" DROP COLUMN "nome";\nALTER TABLE "CADANIMAIS" DROP COLUMN "quantidade_cabecas";', 'ALTER TABLE "CADANIMAIS" DROP COLUMN "quantidade_cabecas";\nALTER TABLE "CADANIMAIS" DROP COLUMN "nome";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    ativacao_de_todas: [trocar(sql, 'FROM "Empresa" AS e WHERE NOT EXISTS (SELECT 1 FROM "RebanhoLedgerAtivacao" AS a WHERE a."cliente_id" = e."cliente_id" AND a."empresa_id" = e."id");', 'FROM "Empresa" AS e;'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    guarda: [trocar(sql, "WHERE a.modelo IS DISTINCT FROM 'pasto_categoria';", "WHERE a.modelo = 'por_origem';"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    coluna_a_mais: [`${sql}\nALTER TABLE "CADANIMAIS" DROP COLUMN "numero_lote";\n`, 'ALTER_EM_TABELA_ANTIGA'],
    tarefa_outra_coluna: [trocar(sql, 'ALTER TABLE "LancamentoTarefa" DROP COLUMN "lote_nome";', 'ALTER TABLE "LancamentoTarefa" DROP COLUMN "posicao_id";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    guarda_tarefa: [trocar(sql, 'WHERE t.lote_id IS NOT NULL;', 'WHERE false;'), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    dml_a_mais: [`${sql}\nDELETE FROM "CADANIMAISLINHA";\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [s, codigo]] of Object.entries(casos)) {
    const c = comManifesto(s);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20261204100001_outro_nome', sql }], { manifesto: { '20261204100001_outro_nome': sha256(sql) } });
  assert.equal(outroNome.ok, false);
  assert.ok(codigos(outroNome).includes('DO_NAO_RECONHECIDO'), JSON.stringify(outroNome.violacoes));
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_CAB, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B55c (D-PROD-413/D-PROD-411): ordem de produção — alvo com as 89 da main concluídas (por último o CONTRACT da etapa 3B-2, checksum 8d7b442e…d485): o histórico confere, a única pendente é o CONTRACT da etapa 3C e a barreira o exige (só com a decisão exata, release isolada); checksum diferente ou registro parcial é divergência; depois dela, 90 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-415: o CONTRACT da etapa 3D (NOME_REN) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_REN && d.name !== NOME_LCS && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 90);
  assert.ok(locais.every((l) => l.nome <= NOME_CAB), 'o CONTRACT da etapa 3C (D-PROD-413) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_CAB).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 89);
  assert.equal(linhas.at(-1).migration_name, NOME_CAD);
  assert.equal(linhas.at(-1).checksum, '8d7b442ed35e8bcd8a66ed249aff0aa5079c8380c3492bb087495f0faecbd485');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_CAB], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_CAB, decisao: 'D-PROD-413' }], 'CONTRACT: a barreira exige a D-PROD-413');
  const classificacao = classificarMigrations([ler(NOME_CAB)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_CAB], classificacao, autorizacao: 'D-PROD-413' }), { ok: true, codigo: null });
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_CAB], classificacao, autorizacao: 'D-PROD-411' }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_CAB], classificacao, autorizacao: null }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_CAD, NOME_CAB], classificacao, autorizacao: 'D-PROD-413' }).codigo, 'CONTRACT_NAO_ISOLADO');
  const linhaC = (checksum, extra = {}) => ({ migration_name: NOME_CAB, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_CAD], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_CAB].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaC(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaC(MIGRATIONS_APROVADAS[NOME_CAB], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaC(MIGRATIONS_APROVADAS[NOME_CAB])];
  assert.equal(depois.length, 90);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B56a (D-PROD-415): o CONTRACT da etapa 3D classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND (sem resto), nada removido, o descritor com o índice único e a FK renomeados; checksum, guarda e as 6 instruções pinados', () => {
  const m = ler(NOME_REN);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_REN]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_REN], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_REN], '87fae5a710d21d02ba916644ff2941f1af150074ea4ff528192a4a048c722185');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_REN];
  assert.equal(Object.isFrozen(k), true);
  assert.equal(k.guarda_sha256, '2ce27b4205ea46248b4a4e38204005104a3929d9739eb0c16df28050930b3a8c');
  assert.deepEqual(k.drop, []);
  assert.deepEqual(k.literais_guarda, ['CADANIMAIS']);
  assert.equal(k.conversao, undefined, 'formato de sempre: sem conversão');
  assert.equal(k.drop_no_fim, undefined);
  assert.deepEqual(k.alter_antigas, [
    ...RENOMES_REN.map(([a, n]) => `ALTER TABLE "CADANIMAIS" RENAME COLUMN "${a}" TO "${n}"`),
    'ALTER INDEX "CADANIMAIS_cliente_id_numero_lote_key" RENAME TO "CADANIMAIS_cliente_id_numero_entrada_key"',
    'ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "CADANIMAIS_cliente_id_area_entrada_id_fkey" TO "CADANIMAIS_cliente_id_area_destino_id_fkey"',
  ]);
  assert.ok(k.alter_antigas.every((a) => !/\bCASCADE\b/.test(a) && !/IF (NOT )?EXISTS/.test(a) && !/\bDROP\b/.test(a)), 'nada é apagado');
  assert.equal(NOMES.at(-50), NOME_REN, 'a penúltima do manifesto (D-PROD-437: a leitura de cocho com a sobra veio depois)');
  assert.equal(NOMES.at(-51), NOME_CAB, 'depois do CONTRACT da etapa 3C (D-PROD-413)');
});

test('B56b (D-PROD-415): fora do contrato → recusa — RENAME para outro nome, trocado de ordem ou com CASCADE; guarda alterada; instrução a mais depois (o resto é EXPAND e recusa RENAME, DML e DROP COLUMN); o mesmo SQL com outro nome', () => {
  const { sql } = ler(NOME_REN);
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_REN, sql: s }], { manifesto: { [NOME_REN]: sha256(s) } });
  const casos = {
    outro_nome: [trocar(sql, 'RENAME COLUMN "motivo_entrada" TO "tipo";', 'RENAME COLUMN "motivo_entrada" TO "tipo_entrada";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    drop_no_lugar: [trocar(sql, 'ALTER TABLE "CADANIMAIS" RENAME COLUMN "area_entrada_nome" TO "area_destino_nome";', 'ALTER TABLE "CADANIMAIS" DROP COLUMN "area_entrada_nome";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    ordem: [trocar(sql, 'ALTER TABLE "CADANIMAIS" RENAME COLUMN "numero_lote" TO "numero_entrada";\nALTER TABLE "CADANIMAIS" RENAME COLUMN "motivo_entrada" TO "tipo";', 'ALTER TABLE "CADANIMAIS" RENAME COLUMN "motivo_entrada" TO "tipo";\nALTER TABLE "CADANIMAIS" RENAME COLUMN "numero_lote" TO "numero_entrada";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    indice_outro_nome: [trocar(sql, 'RENAME TO "CADANIMAIS_cliente_id_numero_entrada_key";', 'RENAME TO "CADANIMAIS_numero";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    guarda: [trocar(sql, "AND p.prosrc ~ '\"CADANIMAIS\"';", 'AND false;'), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    drop_a_mais: [`${sql}\nALTER TABLE "CADANIMAIS" DROP COLUMN "origem";\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml_a_mais: [`${sql}\nUPDATE "CADANIMAIS" SET "tipo" = 'Compra';\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [s, codigo]] of Object.entries(casos)) {
    const c = comManifesto(s);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20261205100001_outro_nome', sql }], { manifesto: { '20261205100001_outro_nome': sha256(sql) } });
  assert.equal(outroNome.ok, false);
  assert.ok(codigos(outroNome).includes('DO_NAO_RECONHECIDO'), JSON.stringify(outroNome.violacoes));
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_REN, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B56c (D-PROD-415/D-PROD-413): ordem de produção — alvo com as 90 da main concluídas (por último o CONTRACT da etapa 3C, checksum 7953afce…0c2e): o histórico confere, a única pendente é o CONTRACT da etapa 3D e a barreira o exige (só com a decisão exata, release isolada); checksum diferente ou registro parcial é divergência; depois dela, 91 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-437: a leitura de cocho com a sobra (NOME_LCS) é de release posterior; D-PROD-438: o fator de consumo
  // (NOME_FCN) também.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_LCS && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 91);
  assert.ok(locais.every((l) => l.nome <= NOME_REN), 'o CONTRACT da etapa 3D (D-PROD-415) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_REN).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 90);
  assert.equal(linhas.at(-1).migration_name, NOME_CAB);
  assert.equal(linhas.at(-1).checksum, '7953afced1792d00879da9d9e7fa1b6009efbc2e06ba733913ad05c5ce960c2e');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_REN], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_REN, decisao: 'D-PROD-415' }], 'CONTRACT: a barreira exige a D-PROD-415');
  const classificacao = classificarMigrations([ler(NOME_REN)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_REN], classificacao, autorizacao: 'D-PROD-415' }), { ok: true, codigo: null });
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_REN], classificacao, autorizacao: 'D-PROD-413' }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_REN], classificacao, autorizacao: null }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_CAB, NOME_REN], classificacao, autorizacao: 'D-PROD-415' }).codigo, 'CONTRACT_NAO_ISOLADO');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_REN, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_CAB], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_REN].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_REN], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_REN])];
  assert.equal(depois.length, 91);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B57a (D-PROD-437): a leitura de cocho com a sobra classificada SOZINHA, como na release: ok, EXPAND puro, exatamente as 5 colunas anuláveis na LEITURACOCHO, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_LCS);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), COLUNAS_LCS);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\b(DROP|RENAME|UPDATE|INSERT|DELETE|CHECK|DEFAULT|NOT NULL)\b|ALTER COLUMN/, 'só ADD COLUMN anulável, sem DEFAULT');
  assert.equal(MIGRATIONS_APROVADAS[NOME_LCS], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_LCS], '323e6faab3786cb214dc9537195a5af94767e189bbce917c7bee9ffa944e1b2f');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_LCS), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-49), NOME_LCS, 'a penúltima do manifesto (D-PROD-438: o fator de consumo do grupo veio depois)');
  assert.equal(NOMES.at(-50), NOME_REN, 'depois do CONTRACT da etapa 3D (D-PROD-415)');
});

test('B57b (D-PROD-437): o mesmo arquivo com ALTER COLUMN (escore anulável), CHECK em tabela antiga, DEFAULT ou DML é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_LCS);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_LCS, sql: x }], { manifesto: { [NOME_LCS]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    alter_column: [`${sql}\nALTER TABLE "LEITURACOCHO" ALTER COLUMN "escore" DROP NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "LEITURACOCHO" ADD CONSTRAINT "LEITURACOCHO_cocho_precisa_check" CHECK ("cocho_precisa" IN ('NADA'));\n`, 'ALTER_EM_TABELA_ANTIGA'],
    default: [trocar(sql, '"cocho_precisa" VARCHAR(16);', '"cocho_precisa" VARCHAR(16) DEFAULT \'NADA\';'), 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "LEITURACOCHO" SET "cocho_precisa" = 'NADA';\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_LCS, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B57c (D-PROD-437/D-PROD-415): ordem de produção — alvo com as 91 da main concluídas (por último o CONTRACT da etapa 3D, checksum 87fae5a7…2185): o histórico confere, a única pendente é a leitura de cocho com a sobra, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 92 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-438: o fator de consumo do grupo (NOME_FCN) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_FCN && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 92);
  assert.ok(locais.every((l) => l.nome <= NOME_LCS), 'a leitura de cocho com a sobra (D-PROD-437) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_LCS).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 91);
  assert.equal(linhas.at(-1).migration_name, NOME_REN);
  assert.equal(linhas.at(-1).checksum, '87fae5a710d21d02ba916644ff2941f1af150074ea4ff528192a4a048c722185');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_LCS], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaL = (checksum, extra = {}) => ({ migration_name: NOME_LCS, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_REN], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_LCS], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_LCS])];
  assert.equal(depois.length, 92);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B58a (D-PROD-438): o fator de consumo do grupo classificado SOZINHO, como na release: ok, EXPAND puro, exatamente a coluna anulável na PosicaoRebanho, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_FCN);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['PosicaoRebanho.fator_consumo']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\b(DROP|RENAME|UPDATE|INSERT|DELETE|CHECK|DEFAULT|NOT NULL)\b|ALTER COLUMN/, 'só ADD COLUMN anulável, sem DEFAULT');
  assert.equal(MIGRATIONS_APROVADAS[NOME_FCN], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_FCN], '2d6ec9875b1b099a1968f8e5a8b1329ecc327085c9f8b803e1d2c60ddfb1ea89');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_FCN), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-48), NOME_FCN, 'a penúltima do manifesto (D-PROD-442: o CONTRACT do acesso da leitura de cocho veio depois)');
  assert.equal(NOMES.at(-49), NOME_LCS, 'depois da leitura de cocho com a sobra (D-PROD-437)');
});

test('B58b (D-PROD-438): o mesmo arquivo com DEFAULT, NOT NULL, CHECK em tabela antiga ou DML (preencher 1,00) é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_FCN);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_FCN, sql: x }], { manifesto: { [NOME_FCN]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    default: [trocar(sql, '"fator_consumo" DECIMAL(6,4);', '"fator_consumo" DECIMAL(6,4) DEFAULT 1;'), 'ALTER_EM_TABELA_ANTIGA'],
    not_null: [trocar(sql, '"fator_consumo" DECIMAL(6,4);', '"fator_consumo" DECIMAL(6,4) NOT NULL;'), 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "PosicaoRebanho" ADD CONSTRAINT "PosicaoRebanho_fator_consumo_check" CHECK ("fator_consumo" > 0);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "PosicaoRebanho" SET "fator_consumo" = 1;\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_FCN, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B58c (D-PROD-438/D-PROD-437): ordem de produção — alvo com as 92 da main concluídas (por último a leitura de cocho com a sobra, checksum 323e6faa…1b2f): o histórico confere, a única pendente é o fator de consumo do grupo, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 93 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-442: o CONTRACT da coluna "acesso" da leitura de cocho (NOME_LCA) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_TAC && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 93);
  assert.ok(locais.every((l) => l.nome <= NOME_FCN), 'o fator de consumo do grupo (D-PROD-438) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_FCN).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 92);
  assert.equal(linhas.at(-1).migration_name, NOME_LCS);
  assert.equal(linhas.at(-1).checksum, '323e6faab3786cb214dc9537195a5af94767e189bbce917c7bee9ffa944e1b2f');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_FCN], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaF = (checksum, extra = {}) => ({ migration_name: NOME_FCN, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_LCS], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaF(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaF(MIGRATIONS_APROVADAS[NOME_FCN], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaF(MIGRATIONS_APROVADAS[NOME_FCN])];
  assert.equal(depois.length, 93);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B59a (D-PROD-442): o CONTRACT da coluna "acesso" da leitura de cocho classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova nem coluna no caminho EXPAND (sem resto), o descritor com a coluna e o CHECK removidos; checksum, guarda e as 2 instruções pinados; a penúltima do manifesto', () => {
  const m = ler(NOME_LCA);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, [CONTRACT_LCA]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_LCA], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_LCA], '1c07e99df30c30ff96526145db1fd43ec58f20704f130209accc8ac9a122d340');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_LCA];
  assert.equal(Object.isFrozen(k), true);
  assert.equal(k.decisao, 'D-PROD-442');
  assert.equal(k.guarda_sha256, 'bd057cd4662224aa459be59167ecc240aa2be871c2dcba8ee947cfd06722043a');
  assert.deepEqual(k.drop, []);
  assert.deepEqual(k.literais_guarda, ['LEITURACOCHO']);
  assert.equal(k.conversao, undefined, 'formato de sempre: sem conversão');
  assert.equal(k.drop_no_fim, undefined);
  assert.deepEqual(k.alter_antigas, [
    'ALTER TABLE "LEITURACOCHO" DROP CONSTRAINT "LEITURACOCHO_acesso_check"',
    'ALTER TABLE "LEITURACOCHO" DROP COLUMN "acesso"',
  ]);
  assert.ok(k.alter_antigas.every((a) => !/\bCASCADE\b/.test(a) && !/IF (NOT )?EXISTS/.test(a)), 'sem CASCADE e sem IF EXISTS');
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\b(DROP TABLE|CREATE|UPDATE|INSERT|DELETE|RENAME)\b/, 'só o CHECK e a coluna saem; nada é criado nem reescrito');
  assert.equal(NOMES.at(-46), NOME_LCA, 'a penúltima do manifesto (MAIKE-UA-FORRAGEM: a UA e a forragem vieram depois)');
  assert.equal(NOMES.at(-47), NOME_TAC, 'depois do tipo de atividade (ATIVIDADES-A)');
  assert.equal(NOMES.at(-48), NOME_FCN, 'e antes dele o fator de consumo do grupo (D-PROD-438)');
});

test('B59b (D-PROD-442): fora do contrato → recusa — CASCADE, IF EXISTS, outra coluna, ordem trocada, sem o DROP do CHECK; guarda alterada; instrução a mais depois (o resto é EXPAND e recusa DROP COLUMN e DML); o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_LCA);
  const comManifesto = (s) => classificarMigrations([{ nome: NOME_LCA, sql: s }], { manifesto: { [NOME_LCA]: sha256(s) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const dropCheck = 'ALTER TABLE "LEITURACOCHO" DROP CONSTRAINT "LEITURACOCHO_acesso_check";';
  const dropColuna = 'ALTER TABLE "LEITURACOCHO" DROP COLUMN "acesso";';
  const casos = {
    cascade: [trocar(sql, dropColuna, 'ALTER TABLE "LEITURACOCHO" DROP COLUMN "acesso" CASCADE;'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    if_exists: [trocar(sql, dropColuna, 'ALTER TABLE "LEITURACOCHO" DROP COLUMN IF EXISTS "acesso";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    outra_coluna: [trocar(sql, dropColuna, 'ALTER TABLE "LEITURACOCHO" DROP COLUMN "estrutura";'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    ordem: [trocar(sql, `${dropCheck}\n${dropColuna}`, `${dropColuna}\n${dropCheck}`), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    sem_drop_check: [trocar(sql, `${dropCheck}\n`, ''), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    guarda: [trocar(sql, "AND p.prosrc ~ '\"LEITURACOCHO\"';", 'AND false;'), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    drop_a_mais: [`${sql}\nALTER TABLE "LEITURACOCHO" DROP COLUMN "observacoes";\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml_a_mais: [`${sql}\nUPDATE "LEITURACOCHO" SET "estrutura" = 'BOA';\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [s, codigo]] of Object.entries(casos)) {
    const c = comManifesto(s);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20261208100001_outro_nome', sql }], { manifesto: { '20261208100001_outro_nome': sha256(sql) } });
  assert.equal(outroNome.ok, false);
  assert.ok(codigos(outroNome).includes('DO_NAO_RECONHECIDO'), JSON.stringify(outroNome.violacoes));
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_LCA, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B59c (D-PROD-442/D-PROD-438): ordem de produção — alvo com as 94 concluídas (por último o tipo de atividade, ATIVIDADES-A, checksum 262a31e7…d43d, e antes o fator de consumo do grupo, 2d6ec987…ea89): o histórico confere, a única pendente é o CONTRACT do acesso da leitura de cocho e a barreira o exige (só com a decisão exata, release isolada); checksum diferente ou registro parcial é divergência; depois dela, 94 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // MAIKE-UA-FORRAGEM: a UA e a forragem (NOME_UAF) são de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 95);
  assert.ok(locais.every((l) => l.nome <= NOME_LCA), 'o CONTRACT do acesso da leitura de cocho (D-PROD-442) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_LCA).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 94);
  // ATIVIDADES-A: o tipo de atividade (EXPAND) entrou antes, aplicado em produção antes do merge dele.
  assert.equal(linhas.at(-1).migration_name, NOME_TAC);
  assert.equal(linhas.at(-1).checksum, '262a31e7b1f1ba0ecd65a0af63e0c3aa3b63304cd67634e0eaed58aa8b54d43d');
  assert.equal(linhas.at(-2).migration_name, NOME_FCN);
  assert.equal(linhas.at(-2).checksum, '2d6ec9875b1b099a1968f8e5a8b1329ecc327085c9f8b803e1d2c60ddfb1ea89');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_LCA], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_LCA, decisao: 'D-PROD-442' }], 'CONTRACT: a barreira exige a D-PROD-442');
  const classificacao = classificarMigrations([ler(NOME_LCA)]);
  assert.deepEqual(conferirReleaseContract({ nomesNovas: [NOME_LCA], classificacao, autorizacao: 'D-PROD-442' }), { ok: true, codigo: null });
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_LCA], classificacao, autorizacao: 'D-PROD-441' }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_LCA], classificacao, autorizacao: 'D-PROD-415' }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_LCA], classificacao, autorizacao: null }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_FCN, NOME_LCA], classificacao, autorizacao: 'D-PROD-442' }).codigo, 'CONTRACT_NAO_ISOLADO');
  const linhaL = (checksum, extra = {}) => ({ migration_name: NOME_LCA, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_FCN], 'manual', MIGRATIONS_CONTRACT_APROVADAS[NOME_LCA].guarda_sha256]) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_LCA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_LCA])];
  assert.equal(depois.length, 95);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B60a (ATIVIDADES-A): o tipo de atividade classificado SOZINHO, como na release: ok, EXPAND puro, a tabela nova TipoAtividade e as 2 colunas anuláveis no TipoTarefa, nenhum CONTRACT; checksum pinado; a penúltima do manifesto (o CONTRACT do acesso da leitura de cocho, D-PROD-442, veio depois)', () => {
  const m = ler(NOME_TAC);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, ['TipoAtividade']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['TipoTarefa.tipo_atividade_id', 'TipoTarefa.tipo_atividade_nome']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai nem muda de valor');
  assert.doesNotMatch(semComentarios, /ALTER TABLE "TipoTarefa" ADD CONSTRAINT "[^"]+" CHECK/, 'sem CHECK na tabela antiga');
  assert.equal(MIGRATIONS_APROVADAS[NOME_TAC], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_TAC], '262a31e7b1f1ba0ecd65a0af63e0c3aa3b63304cd67634e0eaed58aa8b54d43d');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_TAC), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-47), NOME_TAC, 'a penúltima do manifesto');
  assert.equal(NOMES.at(-46), NOME_LCA, 'depois dela, o CONTRACT do acesso da leitura de cocho (D-PROD-442)');
  assert.equal(NOMES.at(-48), NOME_FCN, 'antes dela, o fator de consumo (D-PROD-438)');
});

test('B60b (ATIVIDADES-A): o mesmo arquivo com DEFAULT ou NOT NULL nas colunas do TipoTarefa, CHECK ou UNIQUE na tabela antiga, ou DML (ligar os tipos existentes) é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_TAC);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_TAC, sql: x }], { manifesto: { [NOME_TAC]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const coluna = 'ALTER TABLE "TipoTarefa" ADD COLUMN "tipo_atividade_id" VARCHAR(64);';
  const casos = {
    default: [trocar(sql, coluna, 'ALTER TABLE "TipoTarefa" ADD COLUMN "tipo_atividade_id" VARCHAR(64) DEFAULT \'x\';'), 'ALTER_EM_TABELA_ANTIGA'],
    not_null: [trocar(sql, coluna, 'ALTER TABLE "TipoTarefa" ADD COLUMN "tipo_atividade_id" VARCHAR(64) NOT NULL;'), 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "TipoTarefa" ADD CONSTRAINT "TipoTarefa_gera_check" CHECK ("tipo_atividade_id" IS NOT NULL);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}\nCREATE UNIQUE INDEX "TipoTarefa_gera_key" ON "TipoTarefa"("cliente_id", "tipo_atividade_id");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "TipoTarefa" SET "tipo_atividade_nome" = 'X';\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_TAC, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B60c (ATIVIDADES-A/D-PROD-438): ordem de produção — alvo com as 93 da main concluídas (por último o fator de consumo, checksum 2d6ec987…ea89): o histórico confere, a única pendente é o tipo de atividade, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 94 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-442: o CONTRACT do acesso da leitura de cocho (NOME_LCA) é de release posterior; MAIKE-UA-FORRAGEM: a UA e a
  // forragem (NOME_UAF) também.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_LCA && d.name !== NOME_UAF && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 94);
  assert.ok(locais.every((l) => l.nome <= NOME_TAC), 'o tipo de atividade (ATIVIDADES-A) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_TAC).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 93);
  assert.equal(linhas.at(-1).migration_name, NOME_FCN);
  assert.equal(linhas.at(-1).checksum, '2d6ec9875b1b099a1968f8e5a8b1329ecc327085c9f8b803e1d2c60ddfb1ea89');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_TAC], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaT = (checksum, extra = {}) => ({ migration_name: NOME_TAC, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_FCN], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaT(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaT(MIGRATIONS_APROVADAS[NOME_TAC], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaT(MIGRATIONS_APROVADAS[NOME_TAC])];
  assert.equal(depois.length, 94);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B61a (MAIKE-UA-FORRAGEM): a UA e a forragem classificadas SOZINHAS, como na release: ok, EXPAND puro, exatamente as 16 colunas anuláveis na Empresa, na CADCATEGORIA e na CADCULTURAS, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a última do manifesto', () => {
  const m = ler(NOME_UAF);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), COLUNAS_UAF);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\b(DROP|RENAME|UPDATE|INSERT|DELETE|CHECK|DEFAULT|NOT NULL)\b|ALTER COLUMN/, 'só ADD COLUMN anulável, sem DEFAULT');
  assert.equal(MIGRATIONS_APROVADAS[NOME_UAF], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_UAF], 'd0f90b0e0b714694d3e96262389c781fb6af9ecc119930132bac43af4000dacb');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_UAF), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-45), NOME_UAF, 'a penúltima do manifesto (ATIVIDADES-B: o modelo de processo veio depois)');
  assert.equal(NOMES.at(-46), NOME_LCA, 'depois do CONTRACT do acesso da leitura de cocho (D-PROD-442)');
});

test('B61b (MAIKE-UA-FORRAGEM): o mesmo arquivo com DEFAULT, NOT NULL, ALTER COLUMN, CHECK em tabela antiga ou DML (preencher o modelo da UA) é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_UAF);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_UAF, sql: x }], { manifesto: { [NOME_UAF]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    default: [trocar(sql, '"ua_modelo" VARCHAR(16);', '"ua_modelo" VARCHAR(16) DEFAULT \'PESO\';'), 'ALTER_EM_TABELA_ANTIGA'],
    not_null: [trocar(sql, '"ua_cabeca" DECIMAL(5,3);', '"ua_cabeca" DECIMAL(5,3) NOT NULL;'), 'ALTER_EM_TABELA_ANTIGA'],
    alter_column: [`${sql}\nALTER TABLE "CADCULTURAS" ALTER COLUMN "dias_descanso" SET NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "CADCULTURAS" ADD CONSTRAINT "CADCULTURAS_kg_ms_por_cm_check" CHECK ("kg_ms_por_cm" > 0);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "Empresa" SET "ua_modelo" = 'PESO';\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_UAF, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B61c (MAIKE-UA-FORRAGEM/D-PROD-442): ordem de produção — alvo com as 95 da main concluídas (por último o CONTRACT do acesso da leitura de cocho, checksum 1c07e99d…d340): o histórico confere, a única pendente é a UA e a forragem, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, 96 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // ATIVIDADES-B: o modelo de processo (NOME_MPC) é de release posterior.
  // ATIVIDADES-C: o processo na área (NOME_PA) também.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_MPC && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 96);
  assert.ok(locais.every((l) => l.nome <= NOME_UAF), 'a UA e a forragem (MAIKE-UA-FORRAGEM) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_UAF).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 95);
  assert.equal(linhas.at(-1).migration_name, NOME_LCA);
  assert.equal(linhas.at(-1).checksum, '1c07e99df30c30ff96526145db1fd43ec58f20704f130209accc8ac9a122d340');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_UAF], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaU = (checksum, extra = {}) => ({ migration_name: NOME_UAF, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_LCA], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaU(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaU(MIGRATIONS_APROVADAS[NOME_UAF], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaU(MIGRATIONS_APROVADAS[NOME_UAF])];
  assert.equal(depois.length, 96);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B62a (ATIVIDADES-B): o modelo de processo classificado SOZINHO, como na release: ok, EXPAND puro, exatamente as 2 tabelas novas ModeloProcesso e ModeloProcessoEtapa, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const m = ler(NOME_MPC);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, ['ModeloProcesso', 'ModeloProcessoEtapa']);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai nem muda de valor');
  assert.match(semComentarios, /REFERENCES "ModeloProcesso"\("cliente_id", "id"\) ON DELETE CASCADE/, 'a etapa sai junto com o modelo');
  assert.match(semComentarios, /REFERENCES "TipoAtividade"\("cliente_id", "id"\) ON DELETE RESTRICT/, 'o tipo de atividade com etapa ligada não sai');
  assert.equal(MIGRATIONS_APROVADAS[NOME_MPC], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_MPC], '4d5d92e4cc32b513a7883d37c2e534bef937f1a691e4f5c6f9630079cfcae34f');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_MPC), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-44), NOME_MPC, 'a penúltima do manifesto (ATIVIDADES-C: o processo na área veio depois)');
  assert.equal(NOMES.at(-45), NOME_UAF, 'antes dela, a UA e a forragem (MAIKE-UA-FORRAGEM)');
  assert.equal(NOMES.at(-46), NOME_LCA, 'e o CONTRACT do acesso da leitura de cocho (D-PROD-442)');
});

test('B62b (ATIVIDADES-B): o mesmo arquivo com coluna NOT NULL, CHECK, UNIQUE ou DML em tabela antiga, ou sem o RLS pinado, é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_MPC);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_MPC, sql: x }], { manifesto: { [NOME_MPC]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "TipoAtividade" ADD COLUMN "modelo_processo_id" VARCHAR(64) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_x_check" CHECK ("ativo");\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}\nCREATE UNIQUE INDEX "TipoAtividade_x_key" ON "TipoAtividade"("cliente_id", "nome");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "TipoAtividade" SET "ativo" = true;\n`, 'SQL_NAO_RECONHECIDO'],
    rls: [trocar(sql, "ARRAY['ModeloProcesso', 'ModeloProcessoEtapa']", "ARRAY['ModeloProcesso']"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_MPC, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B62c (ATIVIDADES-B/MAIKE-UA-FORRAGEM): ordem de produção — alvo com as 95 da main concluídas (por último o CONTRACT do acesso da leitura de cocho, checksum 1c07e99d…d340): o histórico confere, a única pendente é o modelo de processo, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 96 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // ATIVIDADES-C: o processo na área (NOME_PA) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_PA && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 97);
  assert.ok(locais.every((l) => l.nome <= NOME_MPC), 'o modelo de processo (ATIVIDADES-B) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_MPC).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 96);
  assert.equal(linhas.at(-1).migration_name, NOME_UAF);
  assert.equal(linhas.at(-1).checksum, 'd0f90b0e0b714694d3e96262389c781fb6af9ecc119930132bac43af4000dacb');
  assert.equal(linhas.at(-2).migration_name, NOME_LCA);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_MPC], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaM = (checksum, extra = {}) => ({ migration_name: NOME_MPC, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_TAC], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaM(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaM(MIGRATIONS_APROVADAS[NOME_MPC], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaM(MIGRATIONS_APROVADAS[NOME_MPC])];
  assert.equal(depois.length, 97);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B63a (ATIVIDADES-C): o processo na área classificado SOZINHO, como na release: ok, EXPAND puro, exatamente as 2 tabelas novas ProcessoArea e ProcessoAreaEtapa, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const m = ler(NOME_PA);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, ['ProcessoArea', 'ProcessoAreaEtapa']);
  assert.deepEqual(c.colunas_novas_em_tabelas_antigas, []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai nem muda de valor');
  assert.match(semComentarios, /REFERENCES "ProcessoArea"\("cliente_id", "id"\) ON DELETE CASCADE/, 'a etapa sai junto com o processo');
  assert.match(semComentarios, /REFERENCES "AreaPastagem"\("cliente_id", "id"\) ON DELETE RESTRICT/, 'a área com processo não sai');
  assert.match(semComentarios, /REFERENCES "ModeloProcesso"\("cliente_id", "id"\) ON DELETE RESTRICT/, 'o modelo com processo não sai');
  assert.match(semComentarios, /REFERENCES "TipoAtividade"\("cliente_id", "id"\) ON DELETE RESTRICT/, 'o tipo de atividade com etapa ligada não sai');
  assert.match(semComentarios, /CREATE UNIQUE INDEX "ProcessoArea_area_aberto_key" ON "ProcessoArea"\("cliente_id", "area_id"\) WHERE "situacao" = 'ABERTO'/, 'só 1 processo ABERTO por área');
  assert.equal(MIGRATIONS_APROVADAS[NOME_PA], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_PA], '558ef3f0561da82072cd53191e10a9d82c19e9ca15f7715ba31a90b938e7b1ce');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_PA), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-43), NOME_PA, 'a penúltima do manifesto (ATIVIDADES-D: o lançamento da etapa veio depois)');
  assert.equal(NOMES.at(-44), NOME_MPC, 'antes dela, o modelo de processo (ATIVIDADES-B)');
  assert.equal(NOMES.at(-45), NOME_UAF, 'e a UA e a forragem (MAIKE-UA-FORRAGEM)');
});

test('B63b (ATIVIDADES-C): o mesmo arquivo com coluna NOT NULL, CHECK, UNIQUE ou DML em tabela antiga, ou sem o RLS pinado, é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_PA);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_PA, sql: x }], { manifesto: { [NOME_PA]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "AreaPastagem" ADD COLUMN "processo_area_id" VARCHAR(64) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "ModeloProcesso" ADD CONSTRAINT "ModeloProcesso_x_check" CHECK ("ativo");\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}\nCREATE UNIQUE INDEX "AreaPastagem_x_key" ON "AreaPastagem"("cliente_id", "nome") WHERE "ativo";\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "AreaPastagem" SET "ativo" = true;\n`, 'SQL_NAO_RECONHECIDO'],
    rls: [trocar(sql, "ARRAY['ProcessoArea', 'ProcessoAreaEtapa']", "ARRAY['ProcessoArea']"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_PA, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B63c (ATIVIDADES-C/ATIVIDADES-B): ordem de produção — alvo com as 97 da main concluídas (por último o modelo de processo, checksum 4d5d92e4…e34f): o histórico confere, a única pendente é o processo na área, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 98 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // ATIVIDADES-D: o lançamento da etapa (NOME_AA) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_AA && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 98);
  assert.ok(locais.every((l) => l.nome <= NOME_PA), 'o processo na área (ATIVIDADES-C) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_PA).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 97);
  assert.equal(linhas.at(-1).migration_name, NOME_MPC);
  assert.equal(linhas.at(-1).checksum, '4d5d92e4cc32b513a7883d37c2e534bef937f1a691e4f5c6f9630079cfcae34f');
  assert.equal(linhas.at(-2).migration_name, NOME_UAF);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_PA], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaP = (checksum, extra = {}) => ({ migration_name: NOME_PA, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MPC], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaP(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaP(MIGRATIONS_APROVADAS[NOME_PA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaP(MIGRATIONS_APROVADAS[NOME_PA])];
  assert.equal(depois.length, 98);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B64a (ATIVIDADES-D): o lançamento da etapa classificado SOZINHO, como na release: ok, EXPAND puro, exatamente a tabela nova ApontamentoAtividade e as 3 colunas novas na ProcessoAreaEtapa, nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const m = ler(NOME_AA);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual(c.tabelas_novas, ['ApontamentoAtividade']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['ProcessoAreaEtapa.data_conclusao', 'ProcessoAreaEtapa.motivo_pulo', 'ProcessoAreaEtapa.situacao']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai nem muda de valor');
  assert.match(semComentarios, /REFERENCES "ProcessoAreaEtapa"\("cliente_id", "id"\) ON DELETE RESTRICT/, 'a etapa com apontamento não sai (nem o processo dela)');
  assert.match(semComentarios, /REFERENCES "Empresa"\("cliente_id", "id"\) ON DELETE RESTRICT/, 'a fazenda com apontamento não sai');
  assert.match(semComentarios, /CHECK \("quantidade" > 0\)/, 'a quantidade é positiva');
  assert.equal(MIGRATIONS_APROVADAS[NOME_AA], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_AA], '6f510c33a771a20a0b24a99f1ff937fe7c1e70a4c5da538b16014fb7e07b29b7');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_AA), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-42), NOME_AA, 'a última do manifesto');
  assert.equal(NOMES.at(-43), NOME_PA, 'antes dela, o processo na área (ATIVIDADES-C)');
  assert.equal(NOMES.at(-44), NOME_MPC, 'e o modelo de processo (ATIVIDADES-B)');
});

test('B64b (ATIVIDADES-D): o mesmo arquivo com coluna NOT NULL, CHECK, UNIQUE ou DML em tabela antiga, ou com o RLS citando tabela antiga, é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_AA);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_AA, sql: x }], { manifesto: { [NOME_AA]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "ProcessoAreaEtapa" ADD COLUMN "apontamento_id" VARCHAR(64) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "ProcessoAreaEtapa" ADD CONSTRAINT "ProcessoAreaEtapa_x_check" CHECK ("ordem" > 0);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}\nCREATE UNIQUE INDEX "ProcessoAreaEtapa_x_key" ON "ProcessoAreaEtapa"("cliente_id", "processo_area_id", "ordem");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "ProcessoAreaEtapa" SET "situacao" = 'PENDENTE';\n`, 'SQL_NAO_RECONHECIDO'],
    rls: [trocar(sql, "ARRAY['ApontamentoAtividade']", "ARRAY['ApontamentoAtividade', 'ProcessoAreaEtapa']"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_AA, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B64c (ATIVIDADES-D/ATIVIDADES-C): ordem de produção — alvo com as 98 da main concluídas (por último o processo na área, checksum 558ef3f0…7b1ce): o histórico confere, a única pendente é o lançamento da etapa, nenhum CONTRACT a autorizar; checksum diferente do arquivo ou registro parcial é divergência; depois dela, 99 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // ATIVIDADES-E1: os produtos na atividade (NOME_E1) são de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_E1 && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 99);
  assert.ok(locais.every((l) => l.nome <= NOME_AA), 'o lançamento da etapa (ATIVIDADES-D) era a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_AA).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.length, 98);
  assert.equal(linhas.at(-1).migration_name, NOME_PA);
  assert.equal(linhas.at(-1).checksum, '558ef3f0561da82072cd53191e10a9d82c19e9ca15f7715ba31a90b938e7b1ce');
  assert.equal(linhas.at(-2).migration_name, NOME_MPC);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_AA], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaA = (checksum, extra = {}) => ({ migration_name: NOME_AA, checksum, finished_at: new Date(t0 + 99_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_PA], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaA(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaA(MIGRATIONS_APROVADAS[NOME_AA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaA(MIGRATIONS_APROVADAS[NOME_AA])];
  assert.equal(depois.length, 99);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B65a (ATIVIDADES-E1): os produtos na atividade classificados SOZINHOS, como na release: ok, EXPAND puro, exatamente as 3 tabelas novas e a coluna anulável excluido_em na ApontamentoAtividade, nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const m = ler(NOME_E1);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas].sort(), ['ApontamentoAtividadeProduto', 'ModeloProcessoEtapaProduto', 'ProcessoAreaEtapaProduto']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['ApontamentoAtividade.excluido_em']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai nem muda de valor');
  assert.match(semComentarios, /ADD COLUMN\s+"excluido_em" TIMESTAMP\(3\);/, 'a exclusão lógica é anulável e sem padrão');
  assert.match(semComentarios, /REFERENCES "MovimentacaoEstoque"\("cliente_id", "id"\) ON DELETE RESTRICT/, 'o movimento do estoque com produto gasto não sai');
  assert.match(semComentarios, /CHECK \("dose_por_ha" > 0\)/, 'a dose é positiva');
  assert.equal(NOMES.at(-41), NOME_E1, 'a penúltima do manifesto (a máquina e a mão de obra, ATIVIDADES-E2, veio depois)');
  assert.equal(NOMES.at(-42), NOME_AA, 'antes dela, o lançamento da etapa (ATIVIDADES-D)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_E1], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_E1], '3d47e5b42f69728f65efd1b8e6bb9b3e9abcc10f508872c13c0952e8d7d1d77f');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_E1), false, 'EXPAND: sem entrada CONTRACT');
});

test('B65b (ATIVIDADES-E1): o mesmo arquivo com coluna NOT NULL, CHECK, UNIQUE ou DML em tabela antiga, ou com o RLS citando tabela antiga, é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_E1);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_E1, sql: x }], { manifesto: { [NOME_E1]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "ApontamentoAtividade" ADD COLUMN "custo_produtos" DECIMAL(18,4) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_x_check" CHECK ("quantidade" > 1);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}\nCREATE UNIQUE INDEX "MovimentacaoEstoque_x_key" ON "MovimentacaoEstoque"("cliente_id", "origem_id");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "ApontamentoAtividade" SET "excluido_em" = NULL;\n`, 'SQL_NAO_RECONHECIDO'],
    rls: [trocar(sql, "'ApontamentoAtividadeProduto'];", "'ApontamentoAtividadeProduto', 'ApontamentoAtividade'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_E1, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B65c (ATIVIDADES-E1/ATIVIDADES-D): ordem de produção — alvo com as 99 da main concluídas (por último o lançamento da etapa, checksum 6f510c33…29b7): o histórico confere, a única pendente é a dos produtos na atividade, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // ATIVIDADES-E2: a máquina e a mão de obra no lançamento (NOME_E2) são de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_E2 && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 100);
  assert.ok(locais.every((l) => l.nome <= NOME_E1), 'os produtos na atividade (ATIVIDADES-E1) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_E1).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_AA);
  assert.equal(linhas.at(-1).checksum, '6f510c33a771a20a0b24a99f1ff937fe7c1e70a4c5da538b16014fb7e07b29b7');
  assert.equal(linhas.at(-2).migration_name, NOME_PA);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_E1], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaE = (checksum, extra = {}) => ({ migration_name: NOME_E1, checksum, finished_at: new Date(t0 + 100_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_AA], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaE(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaE(MIGRATIONS_APROVADAS[NOME_E1], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaE(MIGRATIONS_APROVADAS[NOME_E1])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B66a (ATIVIDADES-E2): a máquina e a mão de obra no lançamento classificadas SOZINHAS, como na release: ok, EXPAND puro, exatamente as 2 tabelas novas, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const m = ler(NOME_E2);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas].sort(), ['ApontamentoAtividadeMaoObra', 'ApontamentoAtividadeMaquina']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai nem muda de valor');
  assert.match(semComentarios, /REFERENCES "BemPatrimonial"\("cliente_id", "empresa_id", "id"\) ON DELETE RESTRICT/, 'o bem com uso lançado não sai');
  assert.match(semComentarios, /REFERENCES "ApontamentoAtividade"\("cliente_id", "id"\) ON DELETE RESTRICT/, 'o apontamento com linha de custo não sai');
  assert.match(semComentarios, /CHECK \("leitura_inicial" >= 0 AND "leitura_final" > "leitura_inicial"/, 'a leitura final passa a inicial');
  assert.match(semComentarios, /"unidade" IN \('HORA', 'DIARIA'\)/, 'a mão de obra é em horas ou diárias');
  assert.equal(NOMES.at(-40), NOME_E2, 'a penúltima do manifesto (o crescimento por situação do capim, MAIKE-SITUACAO-CAPIM, veio depois)');
  assert.equal(NOMES.at(-41), NOME_E1, 'antes dela, os produtos na atividade (ATIVIDADES-E1)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_E2], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_E2], 'e2445c700f5d37d9f718d037df6e2ccefd6115555e3b7ea0d5de891747abec4e');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_E2), false, 'EXPAND: sem entrada CONTRACT');
});

test('B66b (ATIVIDADES-E2): o mesmo arquivo com coluna NOT NULL, CHECK, UNIQUE ou DML em tabela antiga, ou com o RLS citando tabela antiga, é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_E2);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_E2, sql: x }], { manifesto: { [NOME_E2]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "BemPatrimonial" ADD COLUMN "ultima_leitura" DECIMAL(18,4) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_x_check" CHECK ("quantidade" > 1);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}\nCREATE UNIQUE INDEX "BemPatrimonial_x_key" ON "BemPatrimonial"("cliente_id", "nome");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "BemPatrimonial" SET "custo_uso_unitario" = NULL;\n`, 'SQL_NAO_RECONHECIDO'],
    rls: [trocar(sql, "'ApontamentoAtividadeMaoObra'];", "'ApontamentoAtividadeMaoObra', 'ApontamentoAtividade'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_E2, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B66c (ATIVIDADES-E2/ATIVIDADES-E1): ordem de produção — alvo com as 100 da main concluídas (por último os produtos na atividade, checksum 3d47e5b4…d77f): o histórico confere, a única pendente é a da máquina e da mão de obra, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // MAIKE-SITUACAO-CAPIM: o crescimento por situação do capim (NOME_CS) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_CS && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 101);
  assert.ok(locais.every((l) => l.nome <= NOME_E2), 'a máquina e a mão de obra (ATIVIDADES-E2) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_E2).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_E1);
  assert.equal(linhas.at(-1).checksum, '3d47e5b42f69728f65efd1b8e6bb9b3e9abcc10f508872c13c0952e8d7d1d77f');
  assert.equal(linhas.at(-2).migration_name, NOME_AA);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_E2], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaE = (checksum, extra = {}) => ({ migration_name: NOME_E2, checksum, finished_at: new Date(t0 + 200_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_E1], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaE(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaE(MIGRATIONS_APROVADAS[NOME_E2], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaE(MIGRATIONS_APROVADAS[NOME_E2])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B67a (MAIKE-SITUACAO-CAPIM): o crescimento por situação do capim classificado SOZINHO, como na release: ok, EXPAND puro, exatamente as 3 colunas anuláveis no CADCULTURAS, nenhuma tabela nova nem CONTRACT; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_CS);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['CADCULTURAS.crescimento_aguas', 'CADCULTURAS.crescimento_seca', 'CADCULTURAS.crescimento_transicao']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN|NOT NULL|DEFAULT|CHECK/m, 'nada sai, nada muda de valor, sem padrão nem CHECK');
  for (const coluna of ['crescimento_aguas', 'crescimento_transicao', 'crescimento_seca']) {
    assert.match(semComentarios, new RegExp(`ADD COLUMN\\s+"${coluna}" DECIMAL\\(6,1\\);`), `${coluna} anulável, como o crescimento por mês`);
  }
  assert.equal(NOMES.at(-39), NOME_CS, 'a penúltima do manifesto (a última é a exclusão de conta, MAIKE-EXCLUIR-CONTA)');
  assert.equal(NOMES.at(-40), NOME_E2, 'antes dela, a máquina e a mão de obra no lançamento (ATIVIDADES-E2)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_CS], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_CS], '5a26f37b341f6ded351624e4dec182ba69f16ab9a5a1be011ffcf867d2808596');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_CS), false, 'EXPAND: sem entrada CONTRACT');
});

test('B67b (MAIKE-SITUACAO-CAPIM): o mesmo arquivo com coluna NOT NULL, CHECK, UNIQUE ou DML em tabela antiga é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_CS);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_CS, sql: x }], { manifesto: { [NOME_CS]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "CADCULTURAS" ADD COLUMN "crescimento_x" DECIMAL(6,1) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}\nALTER TABLE "CADCULTURAS" ADD CONSTRAINT "CADCULTURAS_crescimento_aguas_check" CHECK ("crescimento_aguas" >= 0);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}\nCREATE UNIQUE INDEX "CADCULTURAS_x_key" ON "CADCULTURAS"("cliente_id", "crescimento_aguas");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "CADCULTURAS" SET "crescimento_aguas" = 51;\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_CS, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B67c (MAIKE-SITUACAO-CAPIM/ATIVIDADES-E2): ordem de produção — alvo com as 101 da main concluídas (por último a máquina e a mão de obra, checksum e2445c70…bec4e): o histórico confere, a única pendente é a do crescimento por situação, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EC && d.name !== NOME_DO && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 102);
  assert.ok(locais.every((l) => l.nome <= NOME_CS), 'o crescimento por situação (MAIKE-SITUACAO-CAPIM) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_CS).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_E2);
  assert.equal(linhas.at(-1).checksum, 'e2445c700f5d37d9f718d037df6e2ccefd6115555e3b7ea0d5de891747abec4e');
  assert.equal(linhas.at(-2).migration_name, NOME_E1);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_CS], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaC = (checksum, extra = {}) => ({ migration_name: NOME_CS, checksum, finished_at: new Date(t0 + 300_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_E2], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaC(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaC(MIGRATIONS_APROVADAS[NOME_CS], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaC(MIGRATIONS_APROVADAS[NOME_CS])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B68a (MAIKE-EXCLUIR-CONTA): a exclusão de conta classificada SOZINHA, como na release: ok, EXPAND puro, exatamente as 2 colunas anuláveis excluido_em (Usuario e Cliente), nenhuma tabela nova nem CONTRACT; checksum pinado; a última do manifesto', () => {
  const m = ler(NOME_EC);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['Cliente.excluido_em', 'Usuario.excluido_em']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN|NOT NULL|DEFAULT|CHECK/m, 'nada sai, nada muda de valor, sem padrão nem CHECK');
  assert.equal(NOMES.at(-38), NOME_EC, 'a penúltima do manifesto (a última é o dono da organização, MAIKE-DONO-ORGANIZACAO)');
  assert.equal(NOMES.at(-39), NOME_CS, 'antes dela, o crescimento do capim por situação (MAIKE-SITUACAO-CAPIM)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_EC], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_EC), false, 'EXPAND: sem entrada CONTRACT');
});

test('B68b (MAIKE-EXCLUIR-CONTA): o mesmo arquivo com coluna NOT NULL, CHECK, UNIQUE ou DML em tabela antiga é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_EC);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_EC, sql: x }], { manifesto: { [NOME_EC]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "Usuario" ADD COLUMN "x" TIMESTAMP(3) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}\nCREATE UNIQUE INDEX "Usuario_x_key" ON "Usuario"("cliente_id", "excluido_em");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "Usuario" SET "excluido_em" = now();\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_EC, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B68c (MAIKE-EXCLUIR-CONTA/MAIKE-SITUACAO-CAPIM): ordem de produção — alvo com as 102 da main concluídas (por último o crescimento por situação, checksum 5a26f37b…8596): o histórico confere, a única pendente é a da exclusão de conta, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.ok(locais.some((l) => l.nome === NOME_EC));
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_EC && l.nome !== NOME_DO && l.nome !== NOME_RG).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  const ate = linhas.filter((l) => l.migration_name <= NOME_CS);
  assert.equal(ate.at(-1).migration_name, NOME_CS);
  assert.equal(ate.at(-1).checksum, '5a26f37b341f6ded351624e4dec182ba69f16ab9a5a1be011ffcf867d2808596');
  const base = locais.filter((l) => l.nome <= NOME_CS);
  const linhasBase = ate;
  assert.deepEqual(conferirHistoricoRemoto({ locais: base, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  const comEc = [...base, locais.find((l) => l.nome === NOME_EC)];
  assert.deepEqual(conferirHistoricoRemoto({ locais: comEc, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [NOME_EC], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: comEc.map((l) => l.nome), linhas: linhasBase }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaX = (checksum, extra = {}) => ({ migration_name: NOME_EC, checksum, finished_at: new Date(t0 + 400_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_CS], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais: comEc, linhas: [...linhasBase, linhaX(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais: comEc, linhas: [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_EC], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_EC])];
  assert.deepEqual(conferirHistoricoRemoto({ locais: comEc, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: comEc.map((l) => l.nome), linhas: depois }), []);
});

test('B69a (MAIKE-DONO-ORGANIZACAO): o dono da organização classificado SOZINHO, como na release: ok, EXPAND puro, exatamente a coluna anulável Cliente.dono_usuario_id, nenhuma tabela nova, FK nem CONTRACT; checksum pinado; a última do manifesto', () => {
  const m = ler(NOME_DO);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], ['Cliente.dono_usuario_id']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN|NOT NULL|DEFAULT|CHECK|FOREIGN KEY|REFERENCES/m, 'nada sai, nada muda de valor, sem padrão, CHECK nem FK');
  assert.equal(NOMES.at(-37), NOME_DO, 'a penúltima do manifesto (o ID Global, MAIKE-ID-GLOBAL, veio depois)');
  assert.equal(NOMES.at(-38), NOME_EC, 'antes dela, a exclusão de conta (MAIKE-EXCLUIR-CONTA)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_DO], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_DO), false, 'EXPAND: sem entrada CONTRACT');
});

test('B69b (MAIKE-DONO-ORGANIZACAO): o mesmo arquivo com coluna NOT NULL, FK em tabela antiga, UNIQUE ou DML é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_DO);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_DO, sql: x }], { manifesto: { [NOME_DO]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "Cliente" ADD COLUMN "x" TIMESTAMP(3) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    fk_em_tabela_antiga: [`${sql}\nALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_dono_fkey" FOREIGN KEY ("cliente_id", "dono_usuario_id") REFERENCES "Usuario"("cliente_id", "id") ON DELETE SET NULL ON UPDATE CASCADE;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}\nCREATE UNIQUE INDEX "Cliente_dono_key" ON "Cliente"("dono_usuario_id");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "Cliente" SET "dono_usuario_id" = NULL;\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_DO, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B69c (MAIKE-DONO-ORGANIZACAO): ordem de produção — alvo com as 103 da main concluídas (por último a exclusão de conta): o histórico confere, a única pendente é a do dono da organização, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_RG && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.ok(locais.some((l) => l.nome === NOME_DO));
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhasBase = locais.filter((l) => l.nome !== NOME_DO).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhasBase.at(-1).migration_name, NOME_EC);
  const base = locais.filter((l) => l.nome !== NOME_DO);
  assert.deepEqual(conferirHistoricoRemoto({ locais: base, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [NOME_DO], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: linhasBase }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaX = (checksum, extra = {}) => ({ migration_name: NOME_DO, checksum, finished_at: new Date(t0 + 500_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_EC], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_DO], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_DO])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B70a (MAIKE-ID-GLOBAL): o ID Global classificado SOZINHO, como na release: ok, EXPAND puro, exatamente a tabela nova registro_global, nenhuma coluna em tabela antiga nem CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const m = ler(NOME_RG);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['registro_global']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai, nada muda de nome ou de valor');
  assert.ok(DO_RLS_APROVADOS.includes(DO_RG), 'o RLS da nova é corpo pinado');
  assert.equal(NOMES.at(-36), NOME_RG, 'a antepenúltima do manifesto (D-PROD-531 e D-PROD-552 vieram depois)');
  assert.equal(NOMES.at(-37), NOME_DO, 'antes dela, o dono da organização (MAIKE-DONO-ORGANIZACAO)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_RG], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_RG], 'b8df7723cd7db8bb724b7814a73de19b2e6cd9ad083018999353965913cf5558');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_RG), false, 'EXPAND: sem entrada CONTRACT');
});

test('B70b (MAIKE-ID-GLOBAL): o mesmo arquivo com coluna em tabela antiga, UNIQUE ou CHECK em tabela antiga, DML ou o RLS citando tabela antiga é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_RG);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_RG, sql: x }], { manifesto: { [NOME_RG]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "Cliente" ADD COLUMN "ultimo_id_global" INTEGER NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique_antiga: [`${sql}\nCREATE UNIQUE INDEX "AuditLog_x_key" ON "AuditLog"("cliente_id", "request_id");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nINSERT INTO "registro_global" ("id") VALUES ('x');\n`, 'SQL_NAO_RECONHECIDO'],
    rls_antiga: [trocar(sql, "ARRAY['registro_global'];", "ARRAY['registro_global', 'AuditLog'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_RG, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B70c (MAIKE-ID-GLOBAL/MAIKE-DONO-ORGANIZACAO): ordem de produção — alvo com as 104 da main concluídas (por último o dono da organização): o histórico confere, a única pendente é a do ID Global, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-531: o lançamento avulso de atividade (NOME_AVU) é de release posterior (e o custo com 8 casas, D-PROD-552).
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_AVU && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 105);
  assert.ok(locais.every((l) => l.nome <= NOME_RG), 'o ID Global (MAIKE-ID-GLOBAL) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhasBase = locais.filter((l) => l.nome !== NOME_RG).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhasBase.at(-1).migration_name, NOME_DO);
  const base = locais.filter((l) => l.nome !== NOME_RG);
  assert.deepEqual(conferirHistoricoRemoto({ locais: base, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [NOME_RG], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: linhasBase }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaX = (checksum, extra = {}) => ({ migration_name: NOME_RG, checksum, finished_at: new Date(t0 + 600_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_DO], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_RG], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_RG])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B71a (D-PROD-531): o lançamento avulso de atividade classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova, as 4 colunas no descritor (nenhuma pelo caminho EXPAND, que só leva os 2 índices); checksum, guarda e as 9 instruções pinados; a última do manifesto', () => {
  const m = ler(NOME_AVU);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, [CONTRACT_AVU]);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b/m, 'nada sai, nada muda de nome ou de valor');
  assert.equal(NOMES.at(-35), NOME_AVU, 'a penúltima do manifesto (D-PROD-552: o custo com 8 casas veio depois)');
  assert.equal(NOMES.at(-36), NOME_RG, 'antes dela, o ID Global (MAIKE-ID-GLOBAL)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_AVU], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_AVU], '18ec8661c2c704c95ada504fff678bd5eacb280ba5ec1ef8dab8ba84c54919aa');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_AVU];
  assert.equal(k.decisao, 'D-PROD-531');
  assert.equal(k.guarda_sha256, 'cbbb5276a52325f2d246b3a9a0bd0a2e8f5473377c2cade89bfe573de5be0642');
  assert.deepEqual([...k.drop], []);
  assert.deepEqual([...k.literais_guarda], ['ApontamentoAtividade', 'AreaPastagem', 'TipoAtividade']);
  assert.equal(k.alter_antigas.length, 9);
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
});

test('B71b (D-PROD-531): fora do contrato → recusa — sem a guarda, guarda alterada, ordem trocada, NOT NULL a mais, DML ou DROP COLUMN depois; o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_AVU);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_AVU, sql: x }], { manifesto: { [NOME_AVU]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    ordem_trocada: [trocar(trocar(trocar(sql, 'ALTER COLUMN "quantidade" DROP NOT NULL', 'ALTER COLUMN "QTD_TMP" DROP NOT NULL'), 'ALTER COLUMN "processo_area_etapa_id" DROP NOT NULL', 'ALTER COLUMN "quantidade" DROP NOT NULL'), 'ALTER COLUMN "QTD_TMP" DROP NOT NULL', 'ALTER COLUMN "processo_area_etapa_id" DROP NOT NULL'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    not_null: [trocar(sql, 'ADD COLUMN "area_id" VARCHAR(64);', 'ADD COLUMN "area_id" VARCHAR(64) NOT NULL;'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    dml_depois: [`${sql}\nUPDATE "ApontamentoAtividade" SET "quantidade" = NULL;\n`, 'SQL_NAO_RECONHECIDO'],
    drop_depois: [`${sql}\nALTER TABLE "ApontamentoAtividade" DROP COLUMN "observacao";\n`, 'ALTER_EM_TABELA_ANTIGA'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20261219200000_atividades_avulsa_copia', sql }], { manifesto: { '20261219200000_atividades_avulsa_copia': sha256(sql) } });
  assert.equal(outroNome.ok, false, 'sem a entrada CONTRACT, o mesmo SQL cai no EXPAND e é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_AVU, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B71c (D-PROD-531/MAIKE-ID-GLOBAL): ordem de produção — alvo com as 105 da main concluídas (por último o ID Global): o histórico confere, a única pendente é o lançamento avulso de atividade e a barreira o exige (só com a decisão exata, release isolada); checksum diferente ou registro parcial é divergência; depois dela, 106 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-552: o custo com 8 casas (NOME_CCO) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_CCO && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 106);
  assert.ok(locais.every((l) => l.nome <= NOME_AVU), 'o lançamento avulso de atividade (D-PROD-531) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhasBase = locais.filter((l) => l.nome !== NOME_AVU).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhasBase.at(-1).migration_name, NOME_RG);
  const base = locais.filter((l) => l.nome !== NOME_AVU);
  assert.deepEqual(conferirHistoricoRemoto({ locais: base, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [NOME_AVU], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: linhasBase }), [{ nome: NOME_AVU, decisao: 'D-PROD-531' }], 'CONTRACT: a barreira exige a D-PROD-531');
  const linhaX = (checksum, extra = {}) => ({ migration_name: NOME_AVU, checksum, finished_at: new Date(t0 + 600_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_RG], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_AVU], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_AVU])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B72a (D-PROD-552): o custo com 8 casas classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nem coluna nova; checksum, guarda e as 10 instruções pinados; a última do manifesto', () => {
  const m = ler(NOME_CCO);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, [CONTRACT_CCO]);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP\b|\bRENAME\b|\bADD\b|^\s*(UPDATE|INSERT|DELETE)\b/m, 'nada sai, nada entra, nada muda de nome ou de valor');
  assert.equal(NOMES.at(-34), NOME_CCO, 'a antepenúltima do manifesto (D-PROD-560 e D-PROD-574 vieram depois)');
  assert.equal(NOMES.at(-35), NOME_AVU, 'antes dela, o lançamento avulso de atividade (D-PROD-531)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_CCO], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_CCO], '67cdd4027ba2b46f6e5420580b4af4ddceb9c2b2645d4467346251d1240f3b74');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_CCO];
  assert.equal(k.decisao, 'D-PROD-552');
  assert.equal(k.guarda_sha256, 'f93222cddbde58439997a49cc51bf95621b00b8d953cbe8a7b24d516e76700ad');
  assert.deepEqual([...k.drop], []);
  assert.deepEqual([...k.literais_guarda], ['EntradaEstoqueItem', 'EstoqueLoteNota', 'MovimentacaoEstoque', 'SaidaEstoqueItem', 'AjusteEstoqueItem', 'OperacaoFinanceiraConsumoLote', 'AbastecimentoBemConsumoLote']);
  assert.equal(k.alter_antigas.length, 10);
  assert.ok(k.alter_antigas.every((a) => /^ALTER TABLE "[A-Za-z]+" ALTER COLUMN "[a-z_]+" SET DATA TYPE DECIMAL\(18,8\)$/.test(a)), 'só alarga para DECIMAL(18,8)');
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
});

test('B72b (D-PROD-552): fora do contrato → recusa — guarda alterada, ordem trocada, tipo que estreita, DML ou DROP COLUMN depois; o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_CCO);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_CCO, sql: x }], { manifesto: { [NOME_CCO]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '300s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    ordem_trocada: [trocar(trocar(trocar(sql, 'ALTER COLUMN "custo_kg" SET', 'ALTER COLUMN "TMP" SET'), 'ALTER TABLE "EntradaEstoqueItem" ALTER COLUMN "custo_unitario" SET', 'ALTER TABLE "EntradaEstoqueItem" ALTER COLUMN "custo_kg" SET'), 'ALTER COLUMN "TMP" SET', 'ALTER COLUMN "custo_unitario" SET'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    estreita: [trocar(sql, 'ALTER TABLE "EstoqueLoteNota" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8);', 'ALTER TABLE "EstoqueLoteNota" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(12,2);'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    dml_depois: [`${sql}\nUPDATE "EstoqueLoteNota" SET "custo_unitario" = 0;\n`, 'SQL_NAO_RECONHECIDO'],
    drop_depois: [`${sql}\nALTER TABLE "EstoqueLoteNota" DROP COLUMN "lote_fabricante";\n`, 'ALTER_EM_TABELA_ANTIGA'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20261220200000_estoque_custo_copia', sql }], { manifesto: { '20261220200000_estoque_custo_copia': sha256(sql) } });
  assert.equal(outroNome.ok, false, 'sem a entrada CONTRACT, o mesmo SQL cai no EXPAND e é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_CCO, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B72c (D-PROD-552/D-PROD-531): ordem de produção — alvo com as 106 da main concluídas (por último o lançamento avulso): o histórico confere, a única pendente é o custo com 8 casas e a barreira o exige; checksum diferente ou registro parcial é divergência; depois dela, 107 e nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-560: o lançamento sem áreas (NOME_ASA) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_ASA && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 107);
  assert.ok(locais.every((l) => l.nome <= NOME_CCO), 'o custo com 8 casas (D-PROD-552) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhasBase = locais.filter((l) => l.nome !== NOME_CCO).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhasBase.at(-1).migration_name, NOME_AVU);
  const base = locais.filter((l) => l.nome !== NOME_CCO);
  assert.deepEqual(conferirHistoricoRemoto({ locais: base, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [NOME_CCO], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: linhasBase }), [{ nome: NOME_CCO, decisao: 'D-PROD-552' }], 'CONTRACT: a barreira exige a D-PROD-552');
  const linhaX = (checksum, extra = {}) => ({ migration_name: NOME_CCO, checksum, finished_at: new Date(t0 + 600_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_AVU], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_CCO], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_CCO])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B73a (D-PROD-560): o lançamento sem áreas classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova; checksum, guarda e as 10 instruções pinados; a última do manifesto', () => {
  const m = ler(NOME_ASA);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual(c.contract, [CONTRACT_ASA]);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b/m, 'nada sai, nada muda de nome ou de valor');
  assert.equal(NOMES.at(-33), NOME_ASA, 'a quinta a contar do fim do manifesto (D-PROD-574, D-PROD-576, D-PROD-575 e D-PROD-578 vieram depois)');
  assert.equal(NOMES.at(-34), NOME_CCO, 'antes dela, o custo com 8 casas (D-PROD-552)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_ASA], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_ASA], '07c88c1572ee3f20a470bc92963912126fced9b6224b4ecb7680e837129d7d1b');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_ASA];
  assert.equal(k.decisao, 'D-PROD-560');
  assert.equal(k.guarda_sha256, 'ae6ad66ea10b2f0fcf41f36af989cf2b66f23d54f12b88ab3b8f03c752772320');
  assert.deepEqual([...k.drop], []);
  assert.deepEqual([...k.literais_guarda], ['ApontamentoAtividade', 'ApontamentoAtividadeMaquina', 'CentroCusto']);
  assert.equal(k.alter_antigas.length, 10);
  assert.ok(k.alter_antigas.every((a) => /^ALTER TABLE "ApontamentoAtividade(Maquina)?" /.test(a)), 'só o apontamento e a máquina');
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
});

test('B73b (D-PROD-560): fora do contrato → recusa — guarda alterada, ordem trocada, CHECK diferente, DML ou DROP COLUMN depois; o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_ASA);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_ASA, sql: x }], { manifesto: { [NOME_ASA]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    ordem_trocada: [trocar(trocar(trocar(sql, 'ALTER COLUMN "leitura_final" DROP', 'ALTER COLUMN "TMP" DROP'), 'ALTER COLUMN "leitura_inicial" DROP', 'ALTER COLUMN "leitura_final" DROP'), 'ALTER COLUMN "TMP" DROP', 'ALTER COLUMN "leitura_inicial" DROP'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    check_diferente: [trocar(sql, '"leitura_inicial" >= 0 AND', '"leitura_inicial" >= -1 AND'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    dml_depois: [`${sql}\nUPDATE "ApontamentoAtividadeMaquina" SET "uso" = NULL;\n`, 'SQL_NAO_RECONHECIDO'],
    drop_depois: [`${sql}\nALTER TABLE "ApontamentoAtividade" DROP COLUMN "observacao";\n`, 'ALTER_EM_TABELA_ANTIGA'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20261221200000_atividades_copia', sql }], { manifesto: { '20261221200000_atividades_copia': sha256(sql) } });
  assert.equal(outroNome.ok, false, 'sem a entrada CONTRACT, o mesmo SQL cai no EXPAND e é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_ASA, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B73c (D-PROD-560/D-PROD-552): ordem de produção — alvo com as 107 da main concluídas (por último o custo com 8 casas): o histórico confere, a única pendente é o lançamento sem áreas e a barreira o exige; checksum diferente ou registro parcial é recusado', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-574: o produto repetido (NOME_ELR) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_ELR && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 108);
  assert.ok(locais.every((l) => l.nome <= NOME_ASA), 'o lançamento sem áreas (D-PROD-560) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhasBase = locais.filter((l) => l.nome !== NOME_ASA).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhasBase.at(-1).migration_name, NOME_CCO);
  const base = locais.filter((l) => l.nome !== NOME_ASA);
  assert.deepEqual(conferirHistoricoRemoto({ locais: base, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [NOME_ASA], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: linhasBase }), [{ nome: NOME_ASA, decisao: 'D-PROD-560' }], 'CONTRACT: a barreira exige a D-PROD-560');
  const linhaX = (checksum, extra = {}) => ({ migration_name: NOME_ASA, checksum, finished_at: new Date(t0 + 600_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_CCO], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_ASA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_ASA])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B74a (D-PROD-574): o produto repetido no estoque classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova; checksum, guarda e os 2 DROP INDEX pinados; a última do manifesto', () => {
  const m = ler(NOME_ELR);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual(c.contract, [CONTRACT_ELR]);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b/m, 'só os 2 índices saem; nada muda de nome ou de valor');
  assert.doesNotMatch(semComentarios, /AjusteEstoqueItem_par_key/, 'o índice do ajuste fica');
  assert.equal(NOMES.at(-32), NOME_ELR, 'a quarta a contar do fim do manifesto (D-PROD-576, D-PROD-575 e D-PROD-578 vieram depois)');
  assert.equal(NOMES.at(-33), NOME_ASA, 'antes dela, o lançamento sem áreas (D-PROD-560)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_ELR], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_ELR], 'd25ffc2ad9ade2ddb4c31e6716c484a21d7bcdff72b46317b3bab91bb39b2797');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_ELR];
  assert.equal(k.decisao, 'D-PROD-574');
  assert.equal(k.guarda_sha256, 'cc556632aaf38b2a3be598abd73ca6ed8ee6fad57ef0887c91d284c7d57aa115');
  assert.deepEqual([...k.drop], []);
  assert.deepEqual([...k.literais_guarda], ['EntradaEstoqueItem', 'SaidaEstoqueItem']);
  assert.deepEqual([...k.alter_antigas], ['DROP INDEX "EntradaEstoqueItem_par_vigente_key"', 'DROP INDEX "SaidaEstoqueItem_par_key"']);
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
});

test('B74b (D-PROD-574): fora do contrato → recusa — guarda alterada, ordem trocada, outro índice, DML ou DROP COLUMN depois; o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_ELR);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_ELR, sql: x }], { manifesto: { [NOME_ELR]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '300s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    ordem_trocada: [trocar(trocar(trocar(sql, 'DROP INDEX "SaidaEstoqueItem_par_key"', 'DROP INDEX "TMP"'), 'DROP INDEX "EntradaEstoqueItem_par_vigente_key"', 'DROP INDEX "SaidaEstoqueItem_par_key"'), 'DROP INDEX "TMP"', 'DROP INDEX "EntradaEstoqueItem_par_vigente_key"'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    outro_indice: [trocar(sql, 'DROP INDEX "SaidaEstoqueItem_par_key"', 'DROP INDEX "AjusteEstoqueItem_par_key"'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    dml_depois: [`${sql}\nDELETE FROM "SaidaEstoqueItem";\n`, 'SQL_NAO_RECONHECIDO'],
    drop_depois: [`${sql}\nALTER TABLE "SaidaEstoqueItem" DROP COLUMN "observacao";\n`, 'ALTER_EM_TABELA_ANTIGA'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20261223200000_estoque_copia', sql }], { manifesto: { '20261223200000_estoque_copia': sha256(sql) } });
  assert.equal(outroNome.ok, false, 'sem a entrada CONTRACT, o mesmo SQL cai no EXPAND e é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_ELR, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B74c (D-PROD-574/D-PROD-560): ordem de produção — alvo com as 108 da main concluídas (por último o lançamento sem áreas): o histórico confere, a única pendente é o produto repetido e a barreira o exige; checksum diferente ou registro parcial é recusado', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-576 e D-PROD-575: o rateio de despesas (NOME_EED) e o lote operacional (NOME_LOTE_OP) são de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EED && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 109);
  assert.ok(locais.every((l) => l.nome <= NOME_ELR), 'o produto repetido (D-PROD-574) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhasBase = locais.filter((l) => l.nome !== NOME_ELR).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhasBase.at(-1).migration_name, NOME_ASA);
  const base = locais.filter((l) => l.nome !== NOME_ELR);
  assert.deepEqual(conferirHistoricoRemoto({ locais: base, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [NOME_ELR], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: linhasBase }), [{ nome: NOME_ELR, decisao: 'D-PROD-574' }], 'CONTRACT: a barreira exige a D-PROD-574');
  const linhaX = (checksum, extra = {}) => ({ migration_name: NOME_ELR, checksum, finished_at: new Date(t0 + 600_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_ASA], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_ELR], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_ELR])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B75a (D-PROD-575): o lote operacional independente classificado SOZINHO, como na release: ok, EXPAND puro, tabela nova LoteOperacional (com RLS) e 3 colunas anuláveis; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_LOTE_OP);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['LoteOperacional']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai nem muda de valor');
  assert.match(semComentarios, /ADD COLUMN\s+"visualizacao_rebanho" VARCHAR\(24\);/, 'Empresa.visualizacao_rebanho anulável');
  assert.match(semComentarios, /ADD COLUMN\s+"lote_operacional_id" VARCHAR\(64\);/, 'lote_operacional_id anulável');
  assert.equal(NOMES.at(-30), NOME_LOTE_OP, 'a penúltima do manifesto (D-PROD-578: a reposição por depósito veio depois)');
  assert.equal(NOMES.at(-31), NOME_EED, 'antes dela, o rateio de despesas (D-PROD-576)');
  assert.equal(NOMES.at(-32), NOME_ELR, 'e antes, as linhas repetidas do estoque (D-PROD-574)');
  assert.equal(NOMES.at(-33), NOME_ASA, 'e o lançamento sem áreas (D-PROD-560)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_LOTE_OP], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_LOTE_OP], '253883ec2c75720a9df0d3fc136b1619536ced1e940841a23da53a0d48b431fe');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_LOTE_OP), false, 'EXPAND: sem entrada CONTRACT');
});

test('B75b (D-PROD-575): o mesmo arquivo com coluna NOT NULL, CHECK, UNIQUE ou DML em tabela antiga, ou RLS citando tabela antiga, é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_LOTE_OP);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_LOTE_OP, sql: x }], { manifesto: { [NOME_LOTE_OP]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}
ALTER TABLE "Empresa" ADD COLUMN "modo_extra" VARCHAR(24) NOT NULL;
`, 'ALTER_EM_TABELA_ANTIGA'],
    check: [`${sql}
ALTER TABLE "Empresa" ADD CONSTRAINT "Empresa_visualizacao_check" CHECK ("visualizacao_rebanho" IS NOT NULL);
`, 'ALTER_EM_TABELA_ANTIGA'],
    unique: [`${sql}
CREATE UNIQUE INDEX "Empresa_vis_key" ON "Empresa"("cliente_id", "visualizacao_rebanho");
`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}
UPDATE "Empresa" SET "visualizacao_rebanho" = 'por_lote';
`, 'SQL_NAO_RECONHECIDO'],
    rls: [trocar(sql, "'LoteOperacional'];", "'LoteOperacional', 'PosicaoRebanho'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_LOTE_OP, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B75c (D-PROD-575/D-PROD-576): ordem de produção — alvo com as 110 da main concluídas (por último o rateio de despesas): o histórico confere, a única pendente é o lote operacional, nenhum CONTRACT a autorizar; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-578: a reposição por depósito (NOME_ERL) é de release posterior.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 111);
  assert.ok(locais.every((l) => l.nome <= NOME_LOTE_OP), 'sem a reposição, o lote operacional independente (D-PROD-575) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_LOTE_OP).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_EED);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_LOTE_OP], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaL = (checksum, extra = {}) => ({ migration_name: NOME_LOTE_OP, checksum, finished_at: new Date(t0 + 700_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_EED], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_LOTE_OP], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaL(MIGRATIONS_APROVADAS[NOME_LOTE_OP])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B76a (D-PROD-576): o rateio de despesas classificado SOZINHO, como na release: ok, EXPAND puro, exatamente a tabela nova EntradaEstoqueDespesa e a coluna anulável EntradaEstoqueItem.custo_despesas, nenhum CONTRACT; checksum e RLS pinados; a antepenúltima do manifesto', () => {
  const m = ler(NOME_EED);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['EntradaEstoqueDespesa']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], ['EntradaEstoqueItem.custo_despesas']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai, nada muda de nome ou de valor');
  assert.ok(DO_RLS_APROVADOS.includes(DO_EED), 'o RLS da nova é corpo pinado');
  assert.equal(NOMES.at(-31), NOME_EED, 'a antepenúltima do manifesto (D-PROD-575: o lote operacional e D-PROD-578: a reposição vieram depois)');
  assert.equal(NOMES.at(-32), NOME_ELR, 'antes dela, o produto repetido (D-PROD-574)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_EED], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_EED], '549f1b949a613a9955d97409ec3adb50119ec3d39d66390504dc08cc3b278674');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_EED), false, 'EXPAND: sem entrada CONTRACT');
});

test('B76b (D-PROD-576): o mesmo arquivo com a coluna NOT NULL, UNIQUE em tabela antiga, DML ou o RLS citando tabela antiga é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_EED);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_EED, sql: x }], { manifesto: { [NOME_EED]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [trocar(sql, 'ADD COLUMN "custo_despesas" DECIMAL(18,4);', 'ADD COLUMN "custo_despesas" DECIMAL(18,4) NOT NULL;'), 'ALTER_EM_TABELA_ANTIGA'],
    unique_antiga: [`${sql}\nCREATE UNIQUE INDEX "EntradaEstoqueItem_x_key" ON "EntradaEstoqueItem"("cliente_id", "produto_id");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "EntradaEstoqueItem" SET "custo_despesas" = 0;\n`, 'SQL_NAO_RECONHECIDO'],
    rls_antiga: [trocar(sql, "ARRAY['EntradaEstoqueDespesa'];", "ARRAY['EntradaEstoqueDespesa', 'EntradaEstoqueItem'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_EED, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B76c (D-PROD-576/D-PROD-574): ordem de produção — alvo com as 109 da main concluídas (por último o produto repetido): o histórico confere, a única pendente é o rateio de despesas, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é divergência', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-575 e D-PROD-578: o lote operacional (NOME_LOTE_OP) e a reposição (NOME_ERL) vieram depois desta.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_LOTE_OP && d.name !== NOME_ERL && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 110);
  assert.ok(locais.every((l) => l.nome <= NOME_EED), 'sem o lote operacional, o rateio de despesas (D-PROD-576) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhasBase = locais.filter((l) => l.nome !== NOME_EED).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhasBase.at(-1).migration_name, NOME_ELR);
  const base = locais.filter((l) => l.nome !== NOME_EED);
  assert.deepEqual(conferirHistoricoRemoto({ locais: base, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: linhasBase }), { ok: true, codigo: null, pendentes: [NOME_EED], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: linhasBase }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaX = (checksum, extra = {}) => ({ migration_name: NOME_EED, checksum, finished_at: new Date(t0 + 600_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_ELR], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_EED], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhasBase, linhaX(MIGRATIONS_APROVADAS[NOME_EED])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B78a (D-PROD-578): a reposição por depósito classificada SOZINHA, como na release: ok, EXPAND puro, exatamente a tabela nova ProdutoReposicaoLocal (com RLS), nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const m = ler(NOME_ERL);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['ProdutoReposicaoLocal']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai, nada muda de nome ou de valor');
  assert.ok(DO_RLS_APROVADOS.includes(DO_ERL), 'o RLS da nova é corpo pinado');
  assert.equal(NOMES.at(-29), NOME_ERL, 'a antepenúltima do manifesto (depois dela, as automações e a base de conhecimento do MAK IA, D-PROD-591/592)');
  assert.equal(NOMES.at(-30), NOME_LOTE_OP, 'antes dela, o lote operacional (D-PROD-575)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_ERL], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_ERL], '6cc5c3eb4a328bd2694742ece701e71490ba9876ce89f4d611a75bd6784650f7');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_ERL), false, 'EXPAND: sem entrada CONTRACT');
});

test('B78b (D-PROD-578): o mesmo arquivo com coluna NOT NULL ou UNIQUE em tabela antiga, DML ou o RLS citando tabela antiga é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_ERL);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_ERL, sql: x }], { manifesto: { [NOME_ERL]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "Produto" ADD COLUMN "ponto_extra" DECIMAL(14,4) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique_antiga: [`${sql}\nCREATE UNIQUE INDEX "Produto_x_key" ON "Produto"("cliente_id", "estoque_minimo");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "Produto" SET "estoque_minimo" = 0;\n`, 'SQL_NAO_RECONHECIDO'],
    rls_antiga: [trocar(sql, "ARRAY['ProdutoReposicaoLocal'];", "ARRAY['ProdutoReposicaoLocal', 'Produto'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_ERL, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B78c (D-PROD-578/D-PROD-575): ordem de produção — alvo com as 111 da main concluídas (por último o lote operacional): o histórico confere, a única pendente é a reposição por depósito, nenhum CONTRACT a autorizar; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-591: as automações do MAK IA (NOME_MAK) vieram depois desta.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_MAK && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 112);
  assert.ok(locais.every((l) => l.nome <= NOME_ERL), 'a reposição por depósito (D-PROD-578) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_ERL).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_LOTE_OP);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_ERL], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_ERL, checksum, finished_at: new Date(t0 + 800_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_LOTE_OP], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_ERL], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_ERL])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B79a (D-PROD-591): as automações do MAK IA classificadas SOZINHAS, como na release: ok, EXPAND puro, exatamente as tabelas novas Automacao e AvisoInterno (com RLS), nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados; a penúltima do manifesto', () => {
  const m = ler(NOME_MAK);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['Automacao', 'AvisoInterno']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai, nada muda de nome ou de valor');
  assert.ok(DO_RLS_APROVADOS.includes(DO_MAK), 'o RLS das novas é corpo pinado');
  assert.equal(NOMES.at(-28), NOME_MAK, 'a antepenúltima do manifesto (depois dela, a base de conhecimento do MAK IA, D-PROD-592, e as máquinas do serviço, D-PROD-608)');
  assert.equal(NOMES.at(-29), NOME_ERL, 'antes dela, a reposição por depósito (D-PROD-578)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_MAK], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_MAK], '7fb447dc2617f085c012fc62a9b9c23cd004e88771589df9f47b1aaf4a5797bc');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_MAK), false, 'EXPAND: sem entrada CONTRACT');
});

test('B79b (D-PROD-591): o mesmo arquivo com coluna NOT NULL ou UNIQUE em tabela antiga, DML ou o RLS citando tabela antiga é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_MAK);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_MAK, sql: x }], { manifesto: { [NOME_MAK]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "Empresa" ADD COLUMN "automacoes_ligadas" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique_antiga: [`${sql}\nCREATE UNIQUE INDEX "AuditLog_x_key" ON "AuditLog"("cliente_id", "acao");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nDELETE FROM "AuditLog";\n`, 'SQL_NAO_RECONHECIDO'],
    rls_antiga: [trocar(sql, "ARRAY['Automacao', 'AvisoInterno'];", "ARRAY['Automacao', 'AvisoInterno', 'AuditLog'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_MAK, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B79c (D-PROD-591/D-PROD-578): ordem de produção — alvo com as 112 concluídas (por último a reposição por depósito): o histórico confere, a única pendente são as automações do MAK IA, nenhum CONTRACT a autorizar; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-592: a base de conhecimento do MAK IA (NOME_MCO) veio depois desta. D-PROD-608: as máquinas do serviço (NOME_MQS) também.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_MCO && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 113);
  assert.ok(locais.every((l) => l.nome <= NOME_MAK), 'as automações do MAK IA (D-PROD-591) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_MAK).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_ERL);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_MAK], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_MAK, checksum, finished_at: new Date(t0 + 800_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_ERL], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MAK], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MAK])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B80a (D-PROD-592): a base de conhecimento do MAK IA classificada SOZINHA, como na release: ok, EXPAND puro, exatamente as tabelas novas DocumentoConhecimento e MemoriaAssistente (com RLS), nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados; a antepenúltima do manifesto', () => {
  const m = ler(NOME_MCO);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['DocumentoConhecimento', 'MemoriaAssistente']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai, nada muda de nome ou de valor');
  assert.ok(DO_RLS_APROVADOS.includes(DO_MCO), 'o RLS das novas é corpo pinado');
  assert.equal(NOMES.at(-27), NOME_MCO, 'a antepenúltima do manifesto (depois dela, as máquinas do serviço, D-PROD-608, e a conversa do MAK IA, D-PROD-623)');
  assert.equal(NOMES.at(-28), NOME_MAK, 'antes dela, as automações do MAK IA (D-PROD-591)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_MCO], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_MCO], 'e5cf50b664e81e95ec14de3d99db23b307f4fc704fa45ef68f36cc8bba9610d5');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_MCO), false, 'EXPAND: sem entrada CONTRACT');
});

test('B80b (D-PROD-592): o mesmo arquivo com coluna NOT NULL ou UNIQUE em tabela antiga, DML ou o RLS citando tabela antiga é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_MCO);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_MCO, sql: x }], { manifesto: { [NOME_MCO]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "Empresa" ADD COLUMN "conhecimento_ligado" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique_antiga: [`${sql}\nCREATE UNIQUE INDEX "AuditLog_x_key" ON "AuditLog"("cliente_id", "acao");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nDELETE FROM "AuditLog";\n`, 'SQL_NAO_RECONHECIDO'],
    rls_antiga: [trocar(sql, "ARRAY['DocumentoConhecimento', 'MemoriaAssistente'];", "ARRAY['DocumentoConhecimento', 'MemoriaAssistente', 'AuditLog'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_MCO, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B80c (D-PROD-592/D-PROD-591): ordem de produção — alvo com as 113 concluídas (por último as automações do MAK IA): o histórico confere, a única pendente é a base de conhecimento do MAK IA, nenhum CONTRACT a autorizar; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-608: as máquinas do serviço (NOME_MQS) vieram depois desta.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_MQS && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 114);
  assert.ok(locais.every((l) => l.nome <= NOME_MCO), 'a base de conhecimento do MAK IA (D-PROD-592) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_MCO).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_MAK);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_MCO], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_MCO, checksum, finished_at: new Date(t0 + 800_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MAK], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MCO], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MCO])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B81a (D-PROD-608): as máquinas do serviço classificadas SOZINHAS, como na release: ok, modo CONTRACT, exatamente as tabelas novas MaquinaServico, DiarioMaquina, DiarioMaquinaProduto e ServicoConcluido (com RLS) no resto; checksum, guarda e as 11 instruções pinados; a penúltima do manifesto', () => {
  const m = ler(NOME_MQS);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual([...c.tabelas_novas], ['DiarioMaquina', 'DiarioMaquinaProduto', 'MaquinaServico', 'ServicoConcluido']);
  // As 7 colunas em tabela antiga são texto pinado da CONTRACT (colunas_adicionadas), não do caminho EXPAND.
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, [CONTRACT_MQS]);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai, nada muda de nome ou de valor');
  assert.ok(DO_RLS_APROVADOS.includes(DO_MQS), 'o RLS das novas é corpo pinado');
  assert.equal(NOMES.at(-26), NOME_MQS, 'a penúltima do manifesto (depois dela, a conversa do MAK IA, D-PROD-623)');
  assert.equal(NOMES.at(-27), NOME_MCO, 'antes dela, a base de conhecimento do MAK IA (D-PROD-592)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_MQS], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_MQS], '75d94ef52420ebc1d3fc26a6098372ded386ddcff0c17f2fa72aaf4eb5772082');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_MQS];
  assert.equal(k.decisao, 'D-PROD-608');
  assert.equal(k.guarda_sha256, '9e2bbc615444eac635667ffc8e44c62776b4632e0391001a984c885b0bd25de0');
  assert.deepEqual([...k.drop], []);
  assert.deepEqual([...k.literais_guarda], ['ApontamentoAtividade', 'ApontamentoAtividadeMaquina', 'Fornecedor', 'TipoAtividade']);
  assert.equal(k.alter_antigas.length, 11);
  assert.ok(k.alter_antigas.every((a) => /^ALTER TABLE "ApontamentoAtividade(Maquina)?" ADD (COLUMN|CONSTRAINT) /.test(a)), 'só ADD no apontamento e na máquina');
  assert.equal(k.alter_antigas.filter((a) => / ADD COLUMN "[a-z_]+" (VARCHAR\(\d+\)|DECIMAL\(14,4\))$/.test(a)).length, 7, 'as 7 colunas anuláveis, sem DEFAULT');
  assert.equal(k.alter_antigas.filter((a) => / FOREIGN KEY .* ON DELETE RESTRICT ON UPDATE CASCADE$/.test(a)).length, 3, 'as 3 FKs RESTRICT');
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
});

test('B81b (D-PROD-608): fora do contrato → recusa — guarda alterada, ordem trocada, FK ou CHECK diferente, colunas juntas numa instrução, coluna NOT NULL, UNIQUE em tabela antiga, DML ou o RLS citando tabela antiga; o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_MQS);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_MQS, sql: x }], { manifesto: { [NOME_MQS]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    ordem_trocada: [trocar(trocar(trocar(sql, 'ADD COLUMN "servico_nome" VARCHAR(255);', 'ADD COLUMN "TMP";'), 'ADD COLUMN "servico_tipo_id" VARCHAR(64);', 'ADD COLUMN "servico_nome" VARCHAR(255);'), 'ADD COLUMN "TMP";', 'ADD COLUMN "servico_tipo_id" VARCHAR(64);'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    fk_cascade: [trocar(sql, 'REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT', 'REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE CASCADE'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    check_diferente: [trocar(sql, '"area_feita" IS NULL OR "area_feita" >= 0);', '"area_feita" IS NULL OR "area_feita" >= -1);'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    colunas_juntas: [trocar(sql, 'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "operador_id" VARCHAR(64);\nALTER TABLE "ApontamentoAtividade" ADD COLUMN "operador_nome" VARCHAR(255);', 'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "operador_id" VARCHAR(64), ADD COLUMN "operador_nome" VARCHAR(255);'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    coluna_not_null: [`${sql}\nALTER TABLE "Empresa" ADD COLUMN "maquinas_ligadas" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique_antiga: [`${sql}\nCREATE UNIQUE INDEX "AuditLog_x_key" ON "AuditLog"("cliente_id", "acao");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nDELETE FROM "AuditLog";\n`, 'SQL_NAO_RECONHECIDO'],
    rls_antiga: [trocar(sql, "ARRAY['MaquinaServico', 'DiarioMaquina', 'DiarioMaquinaProduto', 'ServicoConcluido'];", "ARRAY['MaquinaServico', 'DiarioMaquina', 'DiarioMaquinaProduto', 'ServicoConcluido', 'AuditLog'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20261229200000_maquinas_copia', sql }], { manifesto: { '20261229200000_maquinas_copia': sha256(sql) } });
  assert.equal(outroNome.ok, false, 'sem a entrada CONTRACT, o mesmo SQL cai no EXPAND e é recusado');
  assert.ok(codigos(outroNome).includes('ALTER_EM_TABELA_ANTIGA'), JSON.stringify(outroNome.violacoes));
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_MQS, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B81c (D-PROD-608/D-PROD-592): ordem de produção — alvo com as 114 concluídas (por último a base de conhecimento do MAK IA): o histórico confere, a única pendente são as máquinas do serviço e a barreira exige a D-PROD-608; checksum diferente ou registro parcial é recusado; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-623: a conversa do MAK IA (NOME_MCV) veio depois desta.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_MCV && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 115);
  assert.ok(locais.every((l) => l.nome <= NOME_MQS), 'as máquinas do serviço (D-PROD-608) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_MQS).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_MCO);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_MQS], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_MQS, decisao: 'D-PROD-608' }], 'CONTRACT: a barreira exige a D-PROD-608');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_MQS, checksum, finished_at: new Date(t0 + 800_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MCO], '32d0a54cf470e33420e9c18a0e076bc8d444bec9123e8f77a35659da2c23b229', 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MQS], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MQS], { rolled_back_at: new Date(t0 + 900_000) })] }), [{ nome: NOME_MQS, decisao: 'D-PROD-608' }], 'revertida continua pendente');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MQS])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B82a (D-PROD-623): a conversa do MAK IA classificada SOZINHA, como na release: ok, EXPAND puro, exatamente a tabela nova ConversaAssistente (com RLS), nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum e RLS pinados; a última do manifesto', () => {
  const m = ler(NOME_MCV);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['ConversaAssistente']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai, nada muda de nome ou de valor');
  assert.ok(DO_RLS_APROVADOS.includes(DO_MCV), 'o RLS da nova é corpo pinado');
  assert.equal(NOMES.at(-25), NOME_MCV, 'a penúltima do manifesto (D-PROD-627 veio depois)');
  assert.equal(NOMES.at(-26), NOME_MQS, 'antes dela, as máquinas do serviço (D-PROD-608)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_MCV], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_MCV], 'b4e201dc164a418d0e4f1283324a0fe1ef9cc1b36e4f0ac846d412123dd307ea');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_MCV), false, 'EXPAND: sem entrada CONTRACT');
});

test('B82b (D-PROD-623): o mesmo arquivo com coluna NOT NULL ou UNIQUE em tabela antiga, DML ou o RLS citando tabela antiga é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_MCV);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_MCV, sql: x }], { manifesto: { [NOME_MCV]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "Usuario" ADD COLUMN "conversa_ligada" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique_antiga: [`${sql}\nCREATE UNIQUE INDEX "AuditLog_x_key" ON "AuditLog"("cliente_id", "acao");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nDELETE FROM "MemoriaAssistente";\n`, 'SQL_NAO_RECONHECIDO'],
    rls_antiga: [trocar(sql, "ARRAY['ConversaAssistente'];", "ARRAY['ConversaAssistente', 'AuditLog'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_MCV, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B82c (D-PROD-623/D-PROD-608): ordem de produção — alvo com as 115 concluídas (por último as máquinas do serviço): o histórico confere, a única pendente é a conversa do MAK IA, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial é recusado; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_PPV && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 116);
  assert.ok(locais.every((l) => l.nome <= NOME_MCV), 'a conversa do MAK IA (D-PROD-623) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_MCV).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_MQS);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_MCV], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_MCV, checksum, finished_at: new Date(t0 + 800_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MQS], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MCV], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MCV])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B83a (D-PROD-627): a vigência dos POPs do MAK IA classificada SOZINHA, como na release: ok, EXPAND puro, nenhuma tabela nova, exatamente as 7 colunas anuláveis em DocumentoConhecimento, nenhum CONTRACT; checksum pinado; a última do manifesto', () => {
  const m = ler(NOME_PPV);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['DocumentoConhecimento.aprovado_em', 'DocumentoConhecimento.aprovado_por', 'DocumentoConhecimento.revogado_em', 'DocumentoConhecimento.situacao', 'DocumentoConhecimento.substitui_id', 'DocumentoConhecimento.vigente_ate', 'DocumentoConhecimento.vigente_de']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN|NOT NULL|DEFAULT|CHECK/m, 'só colunas anuláveis, sem default e sem check');
  assert.equal(NOMES.at(-24), NOME_PPV, 'a penúltima do manifesto (D-PROD-629: as tarefas longas do MAK IA depois)');
  assert.equal(NOMES.at(-25), NOME_MCV, 'antes dela, a conversa do MAK IA (D-PROD-623)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_PPV], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_PPV], '374d23f4a5bd760f32d7998f56190a16f7ec2fa8aa4e29e1213a86d8b1126905');
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_PPV), false, 'EXPAND: sem entrada CONTRACT');
});

test('B83b (D-PROD-627): o mesmo arquivo com coluna NOT NULL, UNIQUE em tabela antiga ou DML é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_PPV);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_PPV, sql: x }], { manifesto: { [NOME_PPV]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "DocumentoConhecimento" ADD COLUMN "aprovado" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique_antiga: [`${sql}\nCREATE UNIQUE INDEX "DocumentoConhecimento_x_key" ON "DocumentoConhecimento"("cliente_id", "situacao");\n`, 'UNIQUE_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "DocumentoConhecimento" SET "situacao" = 'publicado';\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_PPV, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B83c (D-PROD-627/D-PROD-623): ordem de produção — alvo com as 116 concluídas (por último a conversa do MAK IA): o histórico confere, a única pendente é a vigência dos POPs, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_MKT && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 117);
  assert.ok(locais.every((l) => l.nome <= NOME_PPV), 'a vigência dos POPs (D-PROD-627) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_PPV).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_MCV);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_PPV], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_PPV, checksum, finished_at: new Date(t0 + 800_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MCV], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_PPV], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_PPV])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B84a (D-PROD-629): as tarefas longas do MAK IA classificadas SOZINHAS, como na release: ok, EXPAND puro, exatamente a tabela nova TarefaAssistente, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_MKT);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['TarefaAssistente']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada de DROP, RENAME, DML ou ALTER COLUMN');
  assert.match(semComentarios, /ENABLE ROW LEVEL SECURITY/);
  assert.equal(NOMES.at(-23), NOME_MKT, 'a penúltima do manifesto (depois dela, a manutenção do bem, D-PROD-644)');
  assert.equal(NOMES.at(-24), NOME_PPV, 'antes dela, a vigência dos POPs (D-PROD-627)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_MKT], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_MKT), false, 'EXPAND: sem entrada CONTRACT');
});

test('B84b (D-PROD-629): o mesmo arquivo com coluna em tabela antiga, DML ou bloco DO mexido é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_MKT);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_MKT, sql: x }], { manifesto: { [NOME_MKT]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_antiga: [`${sql}\nALTER TABLE "DocumentoConhecimento" ADD COLUMN "tarefa_id" VARCHAR(64) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "TarefaAssistente" SET "estado" = 'concluida';\n`, 'SQL_NAO_RECONHECIDO'],
    do_mexido: [sql.replace("FOR ALL TO maike_vercel USING (true)", "FOR ALL TO anon USING (true)"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_MKT, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B84c (D-PROD-629/D-PROD-627): ordem de produção — alvo com as 117 concluídas (por último a vigência dos POPs): o histórico confere, a única pendente é a das tarefas longas, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_MBM && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 118);
  assert.ok(locais.every((l) => l.nome <= NOME_MKT), 'sem a manutenção do bem (D-PROD-644), as tarefas longas (D-PROD-629) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_MKT).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_PPV);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_MKT], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_MKT, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_PPV], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MKT], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MKT])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B85a (D-PROD-644): a manutenção do bem classificada SOZINHA, como na release: ok, EXPAND puro, exatamente as 3 tabelas novas e as 5 colunas anuláveis em tabela antiga, nenhum CONTRACT; checksum pinado; a última do manifesto', () => {
  const m = ler(NOME_MBM);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas].sort(), ['ManutencaoBem', 'ManutencaoBemItem', 'PlanoManutencaoBem']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), [
    'DiarioMaquina.excluido_em', 'DiarioMaquina.excluido_por_id', 'DiarioMaquina.excluido_por_nome',
    'DiarioMaquinaProduto.excluido_em', 'DiarioMaquinaProduto.movimentacao_estorno_id',
  ]);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada de DROP, RENAME, DML ou ALTER COLUMN');
  assert.match(semComentarios, /ENABLE ROW LEVEL SECURITY/);
  assert.equal(NOMES.at(-22), NOME_MBM, 'a antepenúltima do manifesto (D-PROD-672: os valores da aquisição no Financeiro e os ajustes da entrada do Estoque depois)');
  assert.equal(NOMES.at(-23), NOME_MKT, 'antes dela, as tarefas longas do MAK IA (D-PROD-629)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_MBM], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_MBM), false, 'EXPAND: sem entrada CONTRACT');
});

test('B85b (D-PROD-644): o mesmo arquivo com coluna NOT NULL em tabela antiga, DML, FK entre tabelas antigas ou bloco DO mexido é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_MBM);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_MBM, sql: x }], { manifesto: { [NOME_MBM]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "DiarioMaquina" ADD COLUMN "corrigido" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    fk_antiga: [`${sql}\nALTER TABLE "DiarioMaquinaProduto" ADD CONSTRAINT "x_fkey" FOREIGN KEY ("cliente_id", "movimentacao_estorno_id") REFERENCES "MovimentacaoEstoque"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "DiarioMaquina" SET "excluido_em" = now();\n`, 'SQL_NAO_RECONHECIDO'],
    do_mexido: [sql.replace('FOR ALL TO maike_vercel USING (true)', 'FOR ALL TO anon USING (true)'), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_MBM, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B85c (D-PROD-644/D-PROD-629): ordem de produção — alvo com as 118 concluídas (por último as tarefas longas): o histórico confere, a única pendente é a da manutenção do bem, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_FVA && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 119);
  assert.ok(locais.every((l) => l.nome <= NOME_MBM), 'sem as da D-PROD-672, a manutenção do bem (D-PROD-644) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_MBM).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_MKT);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_MBM], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_MBM, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MKT], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MBM], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_MBM])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B86a (D-PROD-672): os valores da aquisição no Financeiro classificados SOZINHOS, como na release: ok, EXPAND puro, exatamente a tabela nova OperacaoFinanceiraDespesa (com RLS) e as 16 colunas anuláveis em 2 tabelas antigas, nenhum CONTRACT; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_FVA);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['OperacaoFinanceiraDespesa']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), [
    'OperacaoFinanceira.acrescimo_percentual', 'OperacaoFinanceira.acrescimo_tipo', 'OperacaoFinanceira.desconto_percentual', 'OperacaoFinanceira.desconto_tipo',
    'OperacaoFinanceira.valor_acrescimo_geral', 'OperacaoFinanceira.valor_desconto_geral', 'OperacaoFinanceira.valor_despesas_documento', 'OperacaoFinanceira.valor_despesas_externas',
    'OperacaoFinanceiraItem.acrescimo_informado', 'OperacaoFinanceiraItem.acrescimo_tipo', 'OperacaoFinanceiraItem.desconto_informado', 'OperacaoFinanceiraItem.desconto_tipo',
    'OperacaoFinanceiraItem.valor_acrescimo_item', 'OperacaoFinanceiraItem.valor_desconto_item', 'OperacaoFinanceiraItem.valor_despesas_documento', 'OperacaoFinanceiraItem.valor_despesas_externas',
  ]);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada de DROP, RENAME, DML ou ALTER COLUMN');
  assert.doesNotMatch(semComentarios, /ALTER TABLE "OperacaoFinanceira(Item)?" ADD CONSTRAINT/, 'nenhum CHECK nem FK em tabela antiga');
  assert.match(semComentarios, /ENABLE ROW LEVEL SECURITY/);
  assert.equal(NOMES.at(-21), NOME_FVA, 'a penúltima do manifesto (depois dela, os ajustes da entrada do Estoque, da mesma release)');
  assert.equal(NOMES.at(-22), NOME_MBM, 'antes dela, a manutenção do bem (D-PROD-644)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_FVA], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_FVA), false, 'EXPAND: sem entrada CONTRACT');
});

test('B86b (D-PROD-672): o mesmo arquivo com coluna NOT NULL ou CHECK em tabela antiga, DML ou bloco DO mexido é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_FVA);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_FVA, sql: x }], { manifesto: { [NOME_FVA]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "OperacaoFinanceira" ADD COLUMN "com_despesas" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check_antiga: [`${sql}\nALTER TABLE "OperacaoFinanceiraItem" ADD CONSTRAINT "x_check" CHECK ("valor_desconto_item" >= 0);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "OperacaoFinanceira" SET "valor_despesas_documento" = 0;\n`, 'SQL_NAO_RECONHECIDO'],
    do_mexido: [sql.replace('FOR ALL TO maike_vercel USING (true)', 'FOR ALL TO anon USING (true)'), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_FVA, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B86c (D-PROD-672/D-PROD-644): ordem de produção — alvo com as 119 concluídas (por último a manutenção do bem): o histórico confere, a única pendente é a dos valores da aquisição, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EEA && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 120);
  assert.ok(locais.every((l) => l.nome <= NOME_FVA), 'sem a dos ajustes da entrada, os valores da aquisição (D-PROD-672) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_FVA).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_MBM);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_FVA], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_FVA, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MBM], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_FVA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_FVA])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B87a (D-PROD-672): os ajustes da entrada do Estoque classificados SOZINHOS, como na release: ok, EXPAND puro, exatamente as 12 colunas anuláveis em 2 tabelas antigas, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a última do manifesto', () => {
  const m = ler(NOME_EEA);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), [
    'EntradaEstoque.acrescimo_geral_informado', 'EntradaEstoque.acrescimo_geral_tipo', 'EntradaEstoque.desconto_geral_informado', 'EntradaEstoque.desconto_geral_tipo',
    'EntradaEstoque.valor_acrescimo_geral', 'EntradaEstoque.valor_desconto_geral',
    'EntradaEstoqueItem.acrescimo_informado', 'EntradaEstoqueItem.acrescimo_tipo', 'EntradaEstoqueItem.desconto_informado', 'EntradaEstoqueItem.desconto_tipo',
    'EntradaEstoqueItem.valor_acrescimo', 'EntradaEstoqueItem.valor_desconto',
  ]);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN|\bCHECK\b|\bDEFAULT\b|NOT NULL/m, 'nada de DROP, RENAME, DML, ALTER COLUMN, CHECK, DEFAULT ou NOT NULL');
  assert.equal(NOMES.at(-20), NOME_EEA, 'a penúltima do manifesto (D-PROD-671: os vínculos Estoque × Financeiro depois)');
  assert.equal(NOMES.at(-21), NOME_FVA, 'antes dela, os valores da aquisição no Financeiro (D-PROD-672, mesma release)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_EEA], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_EEA), false, 'EXPAND: sem entrada CONTRACT');
});

test('B87b (D-PROD-672): o mesmo arquivo com coluna NOT NULL, CHECK em tabela antiga ou DML é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_EEA);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_EEA, sql: x }], { manifesto: { [NOME_EEA]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "EntradaEstoqueItem" ADD COLUMN "ajustada" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check_antiga: [`${sql}\nALTER TABLE "EntradaEstoqueItem" ADD CONSTRAINT "x_check" CHECK ("valor_desconto" >= 0);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "EntradaEstoqueItem" SET "valor_desconto" = 0;\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_EEA, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B87c (D-PROD-672): ordem de produção — alvo com todas as outras concluídas (a do Financeiro da mesma release inclusive): o histórico confere, a única pendente é a dos ajustes da entrada, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EFV && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 121);
  assert.ok(locais.every((l) => l.nome <= NOME_EEA), 'sem a dos vínculos (D-PROD-671), os ajustes da entrada (D-PROD-672) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_EEA).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_FVA);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_EEA], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_EEA, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_MBM], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_EEA], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_EEA])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B88a (D-PROD-671): os vínculos Estoque × Financeiro classificados SOZINHOS, como na release: ok, EXPAND puro, exatamente as 6 colunas anuláveis em 3 tabelas antigas e 4 índices não únicos, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_EFV);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), [
    'EntradaEstoque.documento_chave', 'EntradaEstoque.operacao_financeira_id', 'OperacaoFinanceira.efeito_estoque',
    'SaidaEstoque.documento_chave', 'SaidaEstoque.documento_numero', 'SaidaEstoque.operacao_financeira_id',
  ]);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN|\bCHECK\b|\bDEFAULT\b|NOT NULL|\bUNIQUE\b|FOREIGN KEY/m, 'nada de DROP, RENAME, DML, ALTER COLUMN, CHECK, DEFAULT, NOT NULL, UNIQUE ou FK');
  assert.equal((semComentarios.match(/^CREATE INDEX "/gm) ?? []).length, 4, 'os 4 índices não únicos');
  for (const idx of semComentarios.match(/^CREATE INDEX .*$/gm) ?? []) assert.match(idx, /\("cliente_id", /, `tenant-first: ${idx}`);
  assert.equal(MIGRATIONS_APROVADAS[NOME_EFV], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_EFV), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-19), NOME_EFV, 'a penúltima do manifesto (D-PROD-673: o lote na linha do lançamento depois)');
  assert.equal(NOMES.at(-20), NOME_EEA, 'antes dela, os ajustes da entrada do Estoque (D-PROD-672)');
});

test('B88b (D-PROD-671): o mesmo arquivo com coluna NOT NULL, CHECK, UNIQUE ou FK em tabela antiga ou DML (o backfill do efeito) é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_EFV);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_EFV, sql: x }], { manifesto: { [NOME_EFV]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "OperacaoFinanceira" ADD COLUMN "vinculada" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check_antiga: [`${sql}\nALTER TABLE "OperacaoFinanceira" ADD CONSTRAINT "x_check" CHECK ("efeito_estoque" IN ('GERA', 'VINCULADO', 'NENHUM'));\n`, 'ALTER_EM_TABELA_ANTIGA'],
    unique_antiga: [`${sql}\nCREATE UNIQUE INDEX "EntradaEstoque_vinculo_key" ON "EntradaEstoque"("cliente_id", "operacao_financeira_id");\n`, null],
    fk_antigas: [`${sql}\nALTER TABLE "EntradaEstoque" ADD CONSTRAINT "x_fkey" FOREIGN KEY ("cliente_id", "operacao_financeira_id") REFERENCES "OperacaoFinanceira"("cliente_id", "id");\n`, null],
    backfill: [`${sql}\nUPDATE "OperacaoFinanceira" SET "efeito_estoque" = 'GERA';\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    if (codigo) assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_EFV, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B88c (D-PROD-671/D-PROD-672): ordem de produção — alvo com todas as outras concluídas (por último os ajustes da entrada): o histórico confere, a única pendente é a dos vínculos, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_FIL && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 122);
  assert.ok(locais.every((l) => l.nome <= NOME_EFV), 'sem a do lote na linha (D-PROD-673), os vínculos Estoque × Financeiro (D-PROD-671) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_EFV).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_EEA);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_EFV], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_EFV, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_EEA], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_EFV], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_EFV])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B89a (D-PROD-673): o lote na linha do lançamento classificado SOZINHO, como na release: ok, EXPAND puro, exatamente as 2 colunas anuláveis em "OperacaoFinanceiraItem", nenhum índice, nenhuma tabela nova, nenhum CONTRACT; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_FIL);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['OperacaoFinanceiraItem.data_validade', 'OperacaoFinanceiraItem.lote_fabricante']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN|\bCHECK\b|\bDEFAULT\b|NOT NULL|\bUNIQUE\b|FOREIGN KEY|CREATE INDEX/m, 'nada de DROP, RENAME, DML, ALTER COLUMN, CHECK, DEFAULT, NOT NULL, UNIQUE, FK ou índice');
  assert.equal(MIGRATIONS_APROVADAS[NOME_FIL], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_FIL), false, 'EXPAND: sem entrada CONTRACT');
  assert.equal(NOMES.at(-18), NOME_FIL, 'a antepenúltima do manifesto (D-PROD-679 e D-PROD-703 vieram depois)');
  assert.equal(NOMES.at(-19), NOME_EFV, 'antes dela, os vínculos Estoque × Financeiro (D-PROD-671)');
});

test('B89b (D-PROD-673): o mesmo arquivo com coluna NOT NULL, CHECK ou FK em tabela antiga ou DML (cópia do lote da confirmação) é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_FIL);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_FIL, sql: x }], { manifesto: { [NOME_FIL]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_not_null: [`${sql}\nALTER TABLE "OperacaoFinanceiraItem" ADD COLUMN "com_lote" BOOLEAN NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    check_antiga: [`${sql}\nALTER TABLE "OperacaoFinanceiraItem" ADD CONSTRAINT "x_check" CHECK ("lote_fabricante" <> '');\n`, 'ALTER_EM_TABELA_ANTIGA'],
    fk_antigas: [`${sql}\nALTER TABLE "OperacaoFinanceiraItem" ADD CONSTRAINT "x_fkey" FOREIGN KEY ("cliente_id", "operacao_id") REFERENCES "OperacaoFinanceira"("cliente_id", "id");\n`, null],
    backfill: [`${sql}\nUPDATE "OperacaoFinanceiraItem" SET "lote_fabricante" = 'X';\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    if (codigo) assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_FIL, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B89c (D-PROD-673/D-PROD-671): ordem de produção — alvo com todas as outras concluídas (por último os vínculos): o histórico confere, a única pendente é a do lote na linha, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  // D-PROD-679 e D-PROD-703: os custos de máquina (NOME_CMQ) e a rastreabilidade (NOME_IVO) vieram depois desta.
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_CMQ && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 123);
  assert.ok(locais.every((l) => l.nome <= NOME_FIL), 'sem a dos custos de máquina (D-PROD-679), o lote na linha (D-PROD-673) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_FIL).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_EFV);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_FIL], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_FIL, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_EFV], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_FIL], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_FIL])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B90a (D-PROD-679): os custos de máquina com 4 casas classificados SOZINHOS, como na release: ok, modo CONTRACT, nenhuma tabela nem coluna nova; checksum, guarda e as 3 instruções pinados; a penúltima do manifesto (D-PROD-703 veio depois)', () => {
  const m = ler(NOME_CMQ);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, [CONTRACT_CMQ]);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP\b|\bRENAME\b|\bADD\b|^\s*(UPDATE|INSERT|DELETE)\b/m, 'nada sai, nada entra, nada muda de nome ou de valor');
  assert.equal(NOMES.at(-17), NOME_CMQ, 'a antepenúltima do manifesto (D-PROD-703 e D-PROD-730 vieram depois)');
  assert.equal(NOMES.at(-18), NOME_FIL, 'antes dela, o lote na linha do lançamento (D-PROD-673)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_CMQ], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_CMQ], '369ba9e8deb3b375e641ffef1cdf087d748e299742205950635d4633c9967fdf');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_CMQ];
  assert.equal(k.decisao, 'D-PROD-679');
  assert.equal(k.guarda_sha256, 'e77b122b26259835a6e71deadbd86c9a2e8c0c238e60570df84ab86f941afa3b');
  assert.deepEqual([...k.drop], []);
  assert.deepEqual([...k.literais_guarda], ['DiarioMaquina', 'ManutencaoBem']);
  assert.deepEqual([...k.alter_antigas], [
    'ALTER TABLE "DiarioMaquina" ALTER COLUMN "custo" SET DATA TYPE DECIMAL(16,4)',
    'ALTER TABLE "ManutencaoBem" ALTER COLUMN "valor_mao_de_obra" SET DATA TYPE DECIMAL(16,4)',
    'ALTER TABLE "ManutencaoBem" ALTER COLUMN "valor_terceiro" SET DATA TYPE DECIMAL(16,4)',
  ]);
  assert.ok(k.alter_antigas.every((a) => /^ALTER TABLE "[A-Za-z]+" ALTER COLUMN "[a-z_]+" SET DATA TYPE DECIMAL\(16,4\)$/.test(a)), 'só alarga para DECIMAL(16,4)');
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
});

test('B90b (D-PROD-679): fora do contrato → recusa — guarda alterada, ordem trocada, tipo que estreita, coluna a mais, DML ou DROP COLUMN depois; o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_CMQ);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_CMQ, sql: x }], { manifesto: { [NOME_CMQ]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '300s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    ordem_trocada: [trocar(trocar(trocar(sql, 'ALTER COLUMN "valor_terceiro" SET', 'ALTER COLUMN "TMP" SET'), 'ALTER COLUMN "valor_mao_de_obra" SET', 'ALTER COLUMN "valor_terceiro" SET'), 'ALTER COLUMN "TMP" SET', 'ALTER COLUMN "valor_mao_de_obra" SET'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    estreita: [trocar(sql, 'ALTER TABLE "DiarioMaquina" ALTER COLUMN "custo" SET DATA TYPE DECIMAL(16,4);', 'ALTER TABLE "DiarioMaquina" ALTER COLUMN "custo" SET DATA TYPE DECIMAL(12,2);'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    coluna_a_mais: [`${sql}\nALTER TABLE "ManutencaoBem" ALTER COLUMN "valor_pecas" SET DATA TYPE DECIMAL(16,4);\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml_depois: [`${sql}\nUPDATE "DiarioMaquina" SET "custo" = 0;\n`, 'SQL_NAO_RECONHECIDO'],
    drop_depois: [`${sql}\nALTER TABLE "ManutencaoBem" DROP COLUMN "valor_terceiro";\n`, 'ALTER_EM_TABELA_ANTIGA'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outroNome = classificarMigrations([{ nome: '20270107200000_custos_maquina_copia', sql }], { manifesto: { '20270107200000_custos_maquina_copia': sha256(sql) } });
  assert.equal(outroNome.ok, false, 'sem a entrada CONTRACT, o mesmo SQL cai no EXPAND e é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_CMQ, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B90c (D-PROD-679/D-PROD-673): ordem de produção — alvo com todas as outras concluídas (por último o lote na linha do lançamento): o histórico confere, a única pendente são os custos de máquina e a barreira exige a D-PROD-679; checksum diferente ou registro parcial é divergência; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_IVO && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 124);
  assert.ok(locais.every((l) => l.nome <= NOME_CMQ), 'os custos de máquina com 4 casas (D-PROD-679) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_CMQ).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_FIL);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_CMQ], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_CMQ, decisao: 'D-PROD-679' }], 'CONTRACT: a barreira exige a D-PROD-679');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_CMQ, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_FIL], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_CMQ], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_CMQ], { rolled_back_at: new Date(t0 + 950_000) })] }), [{ nome: NOME_CMQ, decisao: 'D-PROD-679' }], 'revertida continua pendente');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_CMQ])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

const GUARDA_IVO = 'e81a29868132879ccbc39ba9ea5b3d4b43243ad74b0279198ba0ba220e102d82';
const COLUNAS_IVO = ['AuditLog.aparelho_id', 'AuditLog.empresa_id', 'AuditLog.operacao_id', 'AuditLog.origem', 'PlanoManutencaoBem.base_data', 'PlanoManutencaoBem.base_leitura'];
const classificarContractIVO = classificarContractDe(NOME_IVO);

test('B91a (D-PROD-703): a rastreabilidade e os índices classificados SOZINHOS, como na release: ok, modo CONTRACT só pelo bloco pinado das permissões; o resto é EXPAND (5 índices não únicos com cliente_id na frente e 6 colunas anuláveis); checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_IVO);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], COLUNAS_IVO);
  assert.deepEqual(c.contract, [CONTRACT_IVO]);
  const semDo = m.sql.replace(/^--.*$/gm, '').replace(/DO \$\$[\s\S]*?\$\$;/, '');
  assert.deepEqual(semDo.split(';').map((x) => x.trim()).filter(Boolean), [
    'CREATE INDEX "MovimentacaoEstoque_estornos_idx" ON "MovimentacaoEstoque"("cliente_id", "empresa_id", "movimento_pai_id") WHERE "movimento_pai_id" IS NOT NULL',
    `CREATE INDEX "SuplementacaoEvento_ponto_idx" ON "SuplementacaoEvento"("cliente_id", (dados->>'ponto_suplementacao_id'))`,
    `CREATE INDEX "SuplementacaoLote_evento_idx" ON "SuplementacaoLote"("cliente_id", (dados->>'suplementacao_evento_id'))`,
    'CREATE INDEX "MovimentacaoMapa_cliente_id_createdAt_id_idx" ON "MovimentacaoMapa"("cliente_id", "createdAt", "id")',
    'CREATE INDEX "OperacaoFinanceira_operacionais_idx" ON "OperacaoFinanceira"("cliente_id", "empresa_id", "createdAt", "id") WHERE "excluido_em" IS NULL AND "retificado_em" IS NULL',
    'ALTER TABLE "PlanoManutencaoBem" ADD COLUMN "base_leitura" DECIMAL(14,4)',
    'ALTER TABLE "PlanoManutencaoBem" ADD COLUMN "base_data" DATE',
    'ALTER TABLE "AuditLog" ADD COLUMN "empresa_id" VARCHAR(64)',
    'ALTER TABLE "AuditLog" ADD COLUMN "origem" VARCHAR(16)',
    'ALTER TABLE "AuditLog" ADD COLUMN "operacao_id" VARCHAR(128)',
    'ALTER TABLE "AuditLog" ADD COLUMN "aparelho_id" VARCHAR(64)',
  ]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_IVO], sha256(m.sql));
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_IVO];
  assert.equal(k.decisao, 'D-PROD-703');
  assert.equal(k.guarda_sha256, GUARDA_IVO);
  assert.deepEqual([...k.drop], []);
  assert.deepEqual([...k.alter_antigas], []);
  assert.deepEqual([...k.literais_guarda], ['AuditLog', 'EventoSegurancaAdminMaike', 'AuditoriaCatalogoGlobal']);
  assert.equal(NOMES.at(-16), NOME_IVO, 'a penúltima do manifesto (depois dela, a lixeira, D-PROD-730)');
  assert.equal(NOMES.at(-17), NOME_CMQ, 'antes dela, os custos de máquina com 4 casas (D-PROD-679)');
});

test('B91b (D-PROD-703): o bloco das permissões não pode mudar nem sair; GRANT ou REVOKE fora dele, índice único, coluna NOT NULL ou com DEFAULT, DROP e DML são recusados; o contrato é do NOME; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_IVO);
  assert.equal(classificarContractIVO(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    outra_tabela: [trocar(sql, "'AuditoriaCatalogoGlobal']", "'AuditoriaCatalogoGlobal', 'Usuario']"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    outro_papel: [sql.replaceAll('maike_vercel', 'anon'), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    grant_mais_largo: [trocar(sql, 'GRANT UPDATE (dados_anteriores, dados_novos)', 'GRANT UPDATE'), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    sem_o_bloco: [sql.replace(/DO \$\$[\s\S]*?\$\$;/, ''), 'CONTRACT_GUARDA_AUSENTE'],
    grant_solto: [`${sql}\nGRANT DELETE ON "AuditLog" TO maike_vercel;\n`, 'SQL_NAO_RECONHECIDO'],
    revoke_solto: [`${sql}\nREVOKE SELECT ON "AuditLog" FROM maike_vercel;\n`, 'SQL_NAO_RECONHECIDO'],
    unico: [trocar(sql, 'CREATE INDEX "SuplementacaoLote', 'CREATE UNIQUE INDEX "SuplementacaoLote'), 'UNIQUE_EM_TABELA_ANTIGA'],
    concorrente: [trocar(sql, 'CREATE INDEX "MovimentacaoMapa', 'CREATE INDEX CONCURRENTLY "MovimentacaoMapa'), 'SQL_NAO_RECONHECIDO'],
    not_null: [trocar(sql, '"origem" VARCHAR(16)', '"origem" VARCHAR(16) NOT NULL'), 'ALTER_EM_TABELA_ANTIGA'],
    com_default: [trocar(sql, '"origem" VARCHAR(16)', '"origem" VARCHAR(16) DEFAULT \'app\''), 'ALTER_EM_TABELA_ANTIGA'],
    drop: [`${sql}\nDROP INDEX "MovimentacaoMapa_cliente_id_empresa_id_idx";\n`, 'SQL_NAO_RECONHECIDO'],
    dml: [`${sql}\nUPDATE "AuditLog" SET "origem" = 'app';\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    assert.notEqual(x, sql, caso);
    const c = classificarContractIVO(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outro = '20270107110001_outra';
  const comOutroNome = classificarMigrations([{ nome: outro, sql }], { manifesto: { [outro]: sha256(sql) } });
  assert.ok(codigos(comOutroNome).includes('DO_NAO_RECONHECIDO'), 'a allowlist EXPAND segue recusando o bloco');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_IVO, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B91c (D-PROD-703/D-PROD-679): ordem de produção — alvo com todas as outras concluídas (por último os custos de máquina): o histórico confere, a única pendente é a da rastreabilidade e dos índices e a barreira do CONTRACT a exige; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_LIX && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 125);
  assert.ok(locais.every((l) => l.nome <= NOME_IVO), 'a rastreabilidade e os índices (D-PROD-703) são a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_IVO).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_CMQ);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_IVO], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_IVO, decisao: 'D-PROD-703' }]);
  const classificacao = classificarMigrations([ler(NOME_IVO)]);
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_IVO], classificacao }).codigo, 'CONTRACT_NAO_AUTORIZADO');
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_IVO], classificacao, autorizacao: 'D-PROD-703' }).ok, true);
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_IVO, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_CMQ], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_IVO], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_IVO])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B92a (D-PROD-730): a lixeira classificada SOZINHA, como na release: ok, EXPAND puro, exatamente a tabela nova ItemLixeira, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_LIX);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['ItemLixeira']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada de DROP, RENAME, DML ou ALTER COLUMN');
  assert.match(semComentarios, /ENABLE ROW LEVEL SECURITY/);
  assert.equal(NOMES.at(-15), NOME_LIX, 'a penúltima do manifesto (depois dela, o abastecimento único, D-PROD-760)');
  assert.equal(NOMES.at(-16), NOME_IVO, 'antes dela, a rastreabilidade e os índices (D-PROD-703)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_LIX], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_LIX), false, 'EXPAND: sem entrada CONTRACT');
});

test('B92b (D-PROD-730): o mesmo arquivo com coluna em tabela antiga, DML ou bloco DO mexido é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_LIX);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_LIX, sql: x }], { manifesto: { [NOME_LIX]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_antiga: [`${sql}\nALTER TABLE "LancamentoTarefa" ADD COLUMN "lixeira_id" VARCHAR(64) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "ItemLixeira" SET "situacao" = 'REMOVIDO';\n`, 'SQL_NAO_RECONHECIDO'],
    do_mexido: [sql.replace("FOR ALL TO maike_vercel USING (true)", "FOR ALL TO anon USING (true)"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_LIX, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B92c (D-PROD-730/D-PROD-703): ordem de produção — alvo com as 125 concluídas (por último a rastreabilidade e os índices): o histórico confere, a única pendente é a da lixeira, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_ABU && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 126);
  assert.ok(locais.every((l) => l.nome <= NOME_LIX), 'a lixeira (D-PROD-730) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_LIX).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_IVO);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_LIX], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_LIX, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_IVO], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_LIX], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_LIX])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B93a (D-PROD-760): o abastecimento único classificado SOZINHO, como na release: ok, modo CONTRACT, nenhuma tabela nova; checksum, guarda e as 20 instruções pinados; nada sai, nada muda de valor; a última do manifesto', () => {
  const m = ler(NOME_ABU);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, false);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, [CONTRACT_ABU]);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|\bDEFAULT\b/m, 'nenhuma tabela, coluna ou índice sai; nenhum DML');
  assert.equal((semComentarios.match(/^CREATE INDEX "/gm) ?? []).length, 6, 'os 6 índices não únicos');
  for (const idx of semComentarios.match(/^CREATE INDEX [^;]*;/gm) ?? []) assert.match(idx, /\("cliente_id", /, `tenant-first: ${idx}`);
  assert.equal(NOMES.at(-14), NOME_ABU, 'a penúltima do manifesto (D-PROD-731 veio depois)');
  assert.equal(NOMES.at(-15), NOME_LIX, 'antes dela, a lixeira (D-PROD-730)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_ABU], sha256(m.sql));
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_ABU];
  assert.equal(k.decisao, 'D-PROD-760');
  assert.deepEqual([...k.drop], []);
  assert.deepEqual([...k.literais_guarda], ['AbastecimentoBem', 'MaquinaServico', 'ApontamentoAtividade', 'Fornecedor', 'Setor', 'AreaPastagem']);
  assert.equal(k.alter_antigas.length, 20);
  assert.ok(k.alter_antigas.every((a) => a.startsWith('ALTER TABLE "AbastecimentoBem" ')), 'só mexe na AbastecimentoBem');
  assert.equal(k.alter_antigas.filter((a) => /ADD COLUMN "[a-z_]+" VARCHAR\(\d+\)$/.test(a)).length, 9, 'as 9 colunas, todas anuláveis e sem DEFAULT');
  assert.equal(k.alter_antigas.filter((a) => a.endsWith('ON DELETE RESTRICT ON UPDATE CASCADE')).length, 6);
  assert.equal(k.conversao, undefined);
  assert.equal(k.drop_no_fim, undefined);
});

test('B93b (D-PROD-760): fora do contrato → recusa — guarda alterada, coluna obrigatória, observação menor, CHECK mais largo, FK em CASCADE, índice único, DROP COLUMN ou DML; o contrato é do NOME; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_ABU);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_ABU, sql: x }], { manifesto: { [NOME_ABU]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [sql.replace('IN ACCESS EXCLUSIVE MODE', 'IN SHARE MODE'), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    not_null: [sql.replace('"servico_id" VARCHAR(64);', '"servico_id" VARCHAR(64) NOT NULL;'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    observacao_menor: [sql.replace('VARCHAR(2000);', 'VARCHAR(100);'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    fk_cascade: [sql.replace('ON DELETE RESTRICT', 'ON DELETE CASCADE'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    unico: [sql.replace(/CREATE INDEX "AbastecimentoBem/, 'CREATE UNIQUE INDEX "AbastecimentoBem'), 'UNIQUE_EM_TABELA_ANTIGA'],
    drop_depois: [`${sql}\nALTER TABLE "AbastecimentoBem" DROP COLUMN "referencia_externa";\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml_depois: [`${sql}\nUPDATE "AbastecimentoBem" SET "observacao" = NULL;\n`, 'SQL_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    assert.notEqual(x, sql, caso);
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const outro = '20270109100001_abastecimento_copia';
  assert.equal(classificarMigrations([{ nome: outro, sql }], { manifesto: { [outro]: sha256(sql) } }).ok, false, 'sem a entrada CONTRACT, o mesmo SQL é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_ABU, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B93c (D-PROD-760/D-PROD-730): ordem de produção — alvo com as 126 concluídas (por último a lixeira): o histórico confere, a única pendente é a do abastecimento único e a barreira exige a D-PROD-760; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_ACC && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 127);
  assert.ok(locais.every((l) => l.nome <= NOME_ABU), 'o abastecimento único (D-PROD-760) é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_ABU).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_LIX);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_ABU], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [{ nome: NOME_ABU, decisao: 'D-PROD-760' }]);
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_ABU, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_LIX], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_ABU], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_ABU])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
});

test('B94a (D-PROD-731): as automações com condição classificadas SOZINHAS, como na release: ok, modo CONTRACT aditivo, as 6 tabelas novas no resto (a base de definições e as 4 das automações); checksum, guarda e as 20 instruções pinados; a penúltima do manifesto', () => {
  const m = ler(NOME_ACC);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.modo, 'CONTRACT');
  assert.deepEqual([...c.tabelas_novas], ['AutomacaoExecucao', 'AvisoDaPessoa', 'Definicao', 'DefinicaoVersao', 'PreferenciaDeAviso', 'PropostaAutomacao']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, [CONTRACT_ACC]);
  const semComentarios = m.sql.replace(/^\s*--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada sai, nada muda de nome ou de valor');
  assert.deepEqual(semComentarios.match(/DROP CONSTRAINT "[^"]+"/g), ['DROP CONSTRAINT "Automacao_acao_check"'], 'o único que sai volta mais largo');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_ACC];
  assert.equal(k.alter_antigas.length, 20);
  assert.deepEqual([...k.drop], []);
  assert.ok(k.alter_antigas.every((a) => /^(ALTER TABLE "(Automacao|AvisoInterno)" |CREATE (UNIQUE )?INDEX "[^"]+" ON "(Automacao|AvisoInterno)"\("cliente_id", )/.test(a)), 'só nas 2 tabelas, tenant primeiro');
  assert.ok(k.alter_antigas.filter((a) => / NOT NULL/.test(a) && / ADD COLUMN /.test(a)).every((a) => / NOT NULL DEFAULT ('[^']*'|\d+)$/.test(a)), 'coluna obrigatória só com padrão constante');
  assert.equal(NOMES.at(-13), NOME_ACC, 'a antepenúltima do manifesto (os relatórios e o importador e os registros do MAK Studio vieram depois)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_ACC], sha256(m.sql));
});

test('B94b (D-PROD-731): fora do contrato → recusa — guarda, CHECK, padrão ou ordem diferentes, DML, RLS citando tabela antiga e o mesmo SQL com outro nome', () => {
  const { sql } = ler(NOME_ACC);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_ACC, sql: x }], { manifesto: { [NOME_ACC]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    check_mais_estreito: [trocar(sql, "('aviso_eventos', 'aviso_reposicao', 'regra')", "('aviso_eventos', 'regra')"), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    sem_padrao: [trocar(sql, '"falhas" INTEGER NOT NULL DEFAULT 0', '"falhas" INTEGER NOT NULL'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    dml: [`${sql}\nDELETE FROM "AvisoInterno";\n`, 'SQL_NAO_RECONHECIDO'],
    rls_antiga: [trocar(sql, "'AvisoDaPessoa', 'PreferenciaDeAviso'];", "'AvisoDaPessoa', 'PreferenciaDeAviso', 'AuditLog'];"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.equal(classificarMigrations([{ nome: '20270125200000_copia', sql }], { manifesto: { '20270125200000_copia': sha256(sql) } }).ok, false, 'sem a entrada CONTRACT, o mesmo SQL é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_ACC, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B94c (D-PROD-731/D-PROD-740): ordem de produção — com as 127 concluídas (por último o abastecimento único) pende só o CONTRACT, que leva as definições junto e exige a decisão exata', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_REL && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 128);
  assert.ok(locais.every((l) => l.nome <= NOME_ACC), 'as automações com condição são a migration de nome mais recente');
  const nomes = locais.map((l) => l.nome);
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linha = (l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null });
  const base = locais.filter((l) => l.nome !== NOME_ACC).sort((a, b) => a.nome.localeCompare(b.nome)).map(linha);
  assert.equal(base.at(-1).migration_name, NOME_ABU);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: base }), { ok: true, codigo: null, pendentes: [NOME_ACC], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas: base }), [{ nome: NOME_ACC, decisao: 'D-PROD-731' }]);
  const classificacao = classificarMigrations([ler(NOME_ACC)]);
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_ACC], classificacao, autorizacao: 'D-PROD-731' }).ok, true);
  assert.equal(conferirReleaseContract({ nomesNovas: [NOME_ACC], classificacao, autorizacao: 'D-PROD-703' }).ok, false);
  const depois = [...base, linha(locais.find((l) => l.nome === NOME_ACC), 901)];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas: depois }), []);
});

test('B95 (D-PROD-732/D-PROD-733): os relatórios e o importador classificados SOZINHOS: ok, EXPAND puro, exatamente as 4 tabelas novas, nenhuma coluna em tabela antiga; checksum pinado; a penúltima do manifesto; na ordem de produção, a única pendente', () => {
  const m = ler(NOME_REL);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas], ['Importacao', 'ImportacaoLinha', 'ModeloDeImportacao', 'RelatorioSalvo']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  assert.equal(NOMES.at(-12), NOME_REL, 'depois dela vieram os registros do MAK Studio e os documentos e canais do MAK IA');
  assert.equal(MIGRATIONS_APROVADAS[NOME_REL], sha256(m.sql));
  const mexido = `${m.sql}\nUPDATE "Importacao" SET "situacao" = 'LIDA';\n`;
  assert.ok(codigos(classificarMigrations([{ nome: NOME_REL, sql: mexido }], { manifesto: { [NOME_REL]: sha256(mexido) } })).includes('SQL_NAO_RECONHECIDO'));
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_STR && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 129);
  assert.ok(locais.every((l) => l.nome <= NOME_REL));
  const linhas = locais.filter((l) => l.nome !== NOME_REL).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(Date.parse('2026-01-01T00:00:00Z') + i * 1000), rolled_back_at: null }));
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_REL], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), []);
});

test('B96a (D-PROD-741): os registros do MAK Studio classificados SOZINHOS, como na release: ok, EXPAND puro, exatamente as 4 tabelas novas, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum pinado; a última do manifesto', () => {
  const m = ler(NOME_STR);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas].sort(), ['RegistroStudio', 'RegistroStudioArquivo', 'RegistroStudioEfeito', 'RegistroStudioIndice']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada de DROP, RENAME, DML ou ALTER COLUMN');
  assert.match(semComentarios, /ENABLE ROW LEVEL SECURITY/);
  assert.equal(NOMES.at(-11), NOME_STR, 'a penúltima do manifesto (os documentos e os canais do MAK IA vieram depois)');
  assert.equal(NOMES.at(-12), NOME_REL, 'antes dela, os relatórios e o importador (D-PROD-732 e D-PROD-733)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_STR], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_STR), false, 'EXPAND: sem entrada CONTRACT');
});

test('B96b (D-PROD-741): o mesmo arquivo com coluna em tabela antiga, DML ou bloco DO mexido é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_STR);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_STR, sql: x }], { manifesto: { [NOME_STR]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_antiga: [`${sql}\nALTER TABLE "Empresa" ADD COLUMN "registro_studio_id" VARCHAR(64) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "RegistroStudio" SET "situacao" = 'cancelado';\n`, 'SQL_NAO_RECONHECIDO'],
    do_mexido: [sql.replace("FOR ALL TO maike_vercel USING (true)", "FOR ALL TO anon USING (true)"), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_STR, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B96c (D-PROD-741/D-PROD-733): ordem de produção — alvo com as 129 concluídas (por último os relatórios e o importador): o histórico confere, a única pendente é a dos registros do MAK Studio, nenhum CONTRACT a autorizar; checksum diferente ou registro parcial não comprovam', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_DCN && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 130);
  assert.ok(locais.every((l) => l.nome <= NOME_STR), 'os registros do MAK Studio (D-PROD-741) eram a migration de nome mais recente no dia dela');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_STR).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_REL);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_STR], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), [], 'EXPAND: nenhum CONTRACT a autorizar');
  const linhaR = (checksum, extra = {}) => ({ migration_name: NOME_STR, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra });
  for (const errado of [MIGRATIONS_APROVADAS[NOME_REL], 'manual']) {
    assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(errado)] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS', errado);
  }
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_STR], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  const depois = [...linhas, linhaR(MIGRATIONS_APROVADAS[NOME_STR])];
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: depois }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: depois }), []);
  // Sem nenhuma das duas aplicada, as pendentes são as duas, os relatórios e o importador primeiro.
  const semAsDuas = linhas.filter((l) => l.migration_name !== NOME_REL);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: semAsDuas }), { ok: true, codigo: null, pendentes: [NOME_REL, NOME_STR], falhas: [] });
});

test('B97a (D-PROD-755/D-PROD-756): os documentos e os canais do MAK IA classificados SOZINHOS, como na release: ok, EXPAND puro, exatamente as 6 tabelas novas, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum pinado; a penúltima do manifesto', () => {
  const m = ler(NOME_DCN);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.equal(c.ok, true);
  assert.equal(c.expand, true);
  assert.equal(c.modo, 'EXPAND');
  assert.deepEqual([...c.tabelas_novas].sort(), ['CodigoCanal', 'DocumentoAssistente', 'EnvioCanal', 'MensagemCanal', 'PropostaCanal', 'VinculoCanal']);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas], []);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada de DROP, RENAME, DML ou ALTER COLUMN');
  assert.match(semComentarios, /ENABLE ROW LEVEL SECURITY/);
  assert.equal(NOMES.at(-10), NOME_DCN, 'a penúltima do manifesto (os campos a mais nos cadastros vieram depois)');
  assert.equal(NOMES.at(-11), NOME_STR, 'antes dela, os registros do MAK Studio (D-PROD-741)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_DCN], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_DCN), false, 'EXPAND: sem entrada CONTRACT');
});

test('B97b (D-PROD-755/D-PROD-756): o mesmo arquivo com coluna em tabela antiga, DML ou bloco DO mexido é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_DCN);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_DCN, sql: x }], { manifesto: { [NOME_DCN]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    coluna_antiga: [`${sql}\nALTER TABLE "Empresa" ADD COLUMN "canal_id" VARCHAR(64) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
    dml: [`${sql}\nUPDATE "EnvioCanal" SET "situacao" = 'falhou';\n`, 'SQL_NAO_RECONHECIDO'],
    do_mexido: [sql.replace('FOR ALL TO maike_vercel USING (true)', 'FOR ALL TO anon USING (true)'), 'DO_NAO_RECONHECIDO'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_DCN, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B97c (D-PROD-755/D-PROD-756): ordem de produção — alvo com as 130 concluídas (por último os registros do MAK Studio): o histórico confere, a única pendente é a dos documentos e canais do MAK IA e nenhuma CONTRACT; falha ou checksum errado barram', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_CEX && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 131);
  assert.ok(locais.every((l) => l.nome <= NOME_DCN), 'os documentos e os canais do MAK IA são a migration de nome mais recente daquele dia');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_DCN).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_STR);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_DCN], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), []);
  const linhaD = (checksum, extra = {}) => ({ migration_name: NOME_DCN, checksum, finished_at: new Date(t0 + 900000), rolled_back_at: null, ...extra });
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaD('manual')] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaD(MIGRATIONS_APROVADAS[NOME_DCN], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaD(MIGRATIONS_APROVADAS[NOME_DCN])] }), { ok: true, codigo: null, pendentes: [], falhas: [] });
});

test('B98a (D-PROD-748): os campos a mais dos cadastros classificados SOZINHOS, como na release: ok, EXPAND puro, nenhuma tabela nova, exatamente a coluna "extras" nas 5 tabelas, nenhum CONTRACT; checksum pinado; a antepenúltima do manifesto', () => {
  const m = ler(NOME_CEX);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.deepEqual([c.ok, c.expand, c.modo], [true, true, 'EXPAND']);
  assert.deepEqual([...c.tabelas_novas], []);
  assert.deepEqual([...c.colunas_novas_em_tabelas_antigas].sort(), ['BemPatrimonial.extras', 'Fornecedor.extras', 'LocalEstoque.extras', 'Produto.extras', 'Setor.extras']);
  assert.deepEqual(c.contract, []);
  const semComentarios = m.sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(semComentarios, /\bDROP\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN|NOT NULL|DEFAULT|INDEX|CONSTRAINT/m, 'só ADD COLUMN anulável, sem valor padrão');
  assert.equal(NOMES.at(-9), NOME_CEX, 'a antepenúltima do manifesto (os comentários e as visões guardadas do MAK Studio vieram depois)');
  assert.equal(NOMES.at(-10), NOME_DCN, 'antes dela, os documentos e os canais do MAK IA (D-PROD-755 e D-PROD-756)');
  assert.equal(MIGRATIONS_APROVADAS[NOME_CEX], sha256(m.sql));
  assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, NOME_CEX), false, 'EXPAND: sem entrada CONTRACT');
});

test('B98b (D-PROD-748): o mesmo arquivo com coluna obrigatória, DML ou DROP é recusado; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_CEX);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_CEX, sql: x }], { manifesto: { [NOME_CEX]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  for (const x of ['ALTER TABLE "Produto" ADD COLUMN "outra" JSONB NOT NULL;', 'ALTER TABLE "Produto" ADD COLUMN "outra" JSONB DEFAULT \'{}\';', 'UPDATE "Produto" SET "extras" = \'{}\';', 'ALTER TABLE "Produto" DROP COLUMN "extras";']) {
    assert.equal(comManifesto(`${sql}\n${x}\n`).ok, false, x);
  }
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_CEX, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B98c (D-PROD-748): ordem de produção — alvo com as 130 concluídas (por último os registros do MAK Studio): pendem as duas, os documentos e canais primeiro; com 131, só a dos campos a mais; nenhuma CONTRACT; falha ou checksum errado barram', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_COM && d.name !== NOME_VIS && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 132);
  assert.ok(locais.every((l) => l.nome <= NOME_CEX), 'os campos a mais dos cadastros são a migration de nome mais recente daquele dia');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_CEX).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_DCN);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: linhas.slice(0, -1) }), { ok: true, codigo: null, pendentes: [NOME_DCN, NOME_CEX], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_CEX], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), []);
  const linhaD = (checksum, extra = {}) => ({ migration_name: NOME_CEX, checksum, finished_at: new Date(t0 + 900000), rolled_back_at: null, ...extra });
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaD('manual')] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaD(MIGRATIONS_APROVADAS[NOME_CEX], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaD(MIGRATIONS_APROVADAS[NOME_CEX])] }), { ok: true, codigo: null, pendentes: [], falhas: [] });
});

test('B99a (D-PROD-817): os comentários e as visões guardadas do MAK Studio, cada um classificado SOZINHO, como na release: ok, EXPAND puro, exatamente a tabela nova, nenhuma coluna em tabela antiga, nenhum CONTRACT; checksum pinado; no fim do manifesto (PDF e planilha num campo, D-PROD-818, vieram depois)', () => {
  assert.deepEqual(NOMES.slice(-9, -6), [NOME_CEX, NOME_COM, NOME_VIS]);
  for (const [nome, tabela] of [[NOME_COM, 'RegistroStudioComentario'], [NOME_VIS, 'VisaoStudio']]) {
    const m = ler(nome);
    const c = classificarMigrations([m]);
    assert.deepEqual(c.violacoes, [], nome);
    assert.deepEqual([c.ok, c.expand, c.modo], [true, true, 'EXPAND']);
    assert.deepEqual([[...c.tabelas_novas], [...c.colunas_novas_em_tabelas_antigas], c.contract], [[tabela], [], []]);
    const semComentarios = m.sql.replace(/^--.*$/gm, '');
    assert.doesNotMatch(semComentarios, /\bDROP (TABLE|COLUMN|INDEX|CONSTRAINT)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN/m, 'nada de DROP, RENAME, DML ou ALTER COLUMN');
    assert.match(semComentarios, /ENABLE ROW LEVEL SECURITY/);
    assert.equal(MIGRATIONS_APROVADAS[nome], sha256(m.sql));
    assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, nome), false, 'EXPAND: sem entrada CONTRACT');
  }
});

test('B99b (D-PROD-817): os mesmos arquivos com coluna em tabela antiga, DML ou bloco DO mexido são recusados; byte diferente do pinado diverge', () => {
  for (const [nome, tabela] of [[NOME_COM, 'RegistroStudioComentario'], [NOME_VIS, 'VisaoStudio']]) {
    const { sql } = ler(nome);
    const comManifesto = (x) => classificarMigrations([{ nome, sql: x }], { manifesto: { [nome]: sha256(x) } });
    assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
    const casos = {
      coluna_antiga: [`${sql}\nALTER TABLE "RegistroStudio" ADD COLUMN "outra" VARCHAR(64) NOT NULL;\n`, 'ALTER_EM_TABELA_ANTIGA'],
      dml: [`${sql}\nUPDATE "${tabela}" SET "cliente_id" = 'x';\n`, 'SQL_NAO_RECONHECIDO'],
      do_mexido: [sql.replace('FOR ALL TO maike_vercel USING (true)', 'FOR ALL TO anon USING (true)'), 'DO_NAO_RECONHECIDO'],
    };
    for (const [caso, [x, codigo]] of Object.entries(casos)) {
      const c = comManifesto(x);
      assert.equal(c.ok, false, caso);
      assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
    }
    assert.deepEqual(codigos(classificarMigrations([{ nome, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
  }
});

test('B99c (D-PROD-817): ordem de produção — alvo com as 132 concluídas (por último os campos a mais dos cadastros): pendem as duas, os comentários primeiro; com 133, só a das visões; nenhuma CONTRACT; falha ou checksum errado barram', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_DOC && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 134);
  assert.ok(locais.every((l) => l.nome <= NOME_VIS), 'as visões guardadas do MAK Studio são a migration de nome mais recente daquele dia');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_VIS).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_COM);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: linhas.slice(0, -1) }), { ok: true, codigo: null, pendentes: [NOME_COM, NOME_VIS], falhas: [] });
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_VIS], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas: linhas.slice(0, -1) }), []);
  const linhaV = (checksum, extra = {}) => ({ migration_name: NOME_VIS, checksum, finished_at: new Date(t0 + 900000), rolled_back_at: null, ...extra });
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaV('manual')] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaV(MIGRATIONS_APROVADAS[NOME_VIS], { finished_at: null })] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: [...linhas, linhaV(MIGRATIONS_APROVADAS[NOME_VIS])] }), { ok: true, codigo: null, pendentes: [], falhas: [] });
});

test('B100a (D-PROD-818): PDF e planilha num campo do MAK Studio, classificados SOZINHOS, como na release: ok, modo CONTRACT, só o CHECK do arquivo alargado; checksum, guarda e as 3 instruções pinados', () => {
  const m = ler(NOME_DOC);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.deepEqual([c.ok, c.expand, c.modo], [true, false, 'CONTRACT']);
  assert.deepEqual([[...c.tabelas_novas], [...c.colunas_novas_em_tabelas_antigas], c.contract], [[], [], [CONTRACT_DOC]]);
  assert.doesNotMatch(m.sql.replace(/^--.*$/gm, ''), /\bDROP (TABLE|COLUMN|INDEX)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b/m, 'nada sai, nada muda de nome ou de valor');
  assert.deepEqual(NOMES.slice(-7, -5), [NOME_VIS, NOME_DOC]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_DOC], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_DOC], 'd53854560054c561d42f097cbf753e8e4dfc4d21932a1fa2d13e5aa7dc248063');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_DOC];
  assert.deepEqual([k.decisao, k.guarda_sha256, [...k.drop], [...k.literais_guarda], k.conversao, k.drop_no_fim], ['D-PROD-818', '6761993703bffa7f877e7557944c5eaaf0d38bc3dea2be9a6c656bdc7d826cd6', [], ['RegistroStudioArquivo'], undefined, undefined]);
  assert.deepEqual([...k.alter_antigas].map((a) => a.slice(0, 95)), [
    'ALTER TABLE "RegistroStudioArquivo" ALTER COLUMN "mime" SET DATA TYPE VARCHAR(100)',
    'ALTER TABLE "RegistroStudioArquivo" DROP CONSTRAINT "RegistroStudioArquivo_foto_check"',
    'ALTER TABLE "RegistroStudioArquivo" ADD CONSTRAINT "RegistroStudioArquivo_foto_check" CHECK (("mime" IN (\'image/jpeg\''.slice(0, 95),
  ]);
  assert.ok(k.alter_antigas[2].includes(`("mime" IN ('image/jpeg', 'image/png', 'image/webp') AND "tamanho" BETWEEN 1 AND 716800)`), 'a foto continua com os mesmos tipos e o mesmo tamanho');
});

test('B100b (D-PROD-818): fora do contrato → recusa — guarda alterada, tipo que estreita, CHECK que não volta ou volta diferente, DML ou DROP COLUMN depois; o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_DOC);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_DOC, sql: x }], { manifesto: { [NOME_DOC]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    estreita: [trocar(sql, 'SET DATA TYPE VARCHAR(100);', 'SET DATA TYPE VARCHAR(10);'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    check_nao_volta: [sql.slice(0, sql.indexOf('ALTER TABLE "RegistroStudioArquivo" ADD CONSTRAINT')), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    check_diferente: [trocar(sql, "BETWEEN 1 AND 2621440));", "BETWEEN 1 AND 99999999));"), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    dml_depois: [`${sql}\nUPDATE "RegistroStudioArquivo" SET "mime" = 'image/png';\n`, 'SQL_NAO_RECONHECIDO'],
    drop_depois: [`${sql}\nALTER TABLE "RegistroStudioArquivo" DROP COLUMN "conteudo";\n`, 'ALTER_EM_TABELA_ANTIGA'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const copia = '20270204120001_studio_documentos_copia';
  assert.equal(classificarMigrations([{ nome: copia, sql }], { manifesto: { [copia]: sha256(sql) } }).ok, false, 'sem a entrada CONTRACT, o mesmo SQL cai no EXPAND e é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_DOC, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B100c (D-PROD-818): ordem de produção — alvo com as 134 concluídas (por último as visões guardadas): só ela pende e a barreira exige a D-PROD-818; falha ou checksum errado barram; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_EFE && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 135);
  assert.ok(locais.every((l) => l.nome <= NOME_DOC), 'PDF e planilha num campo são a migration de nome mais recente daquele dia');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_DOC).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_VIS);
  const pendente = [{ nome: NOME_DOC, decisao: 'D-PROD-818' }];
  const nomes = locais.map((l) => l.nome);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_DOC], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas }), pendente);
  const com = (checksum, extra = {}) => [...linhas, { migration_name: NOME_DOC, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra }];
  const certo = MIGRATIONS_APROVADAS[NOME_DOC];
  for (const errado of [com('manual'), com(MIGRATIONS_APROVADAS[NOME_VIS]), com(certo, { finished_at: null })]) assert.equal(conferirHistoricoRemoto({ locais, linhas: errado }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas: com(certo, { rolled_back_at: new Date(t0 + 950_000) }) }), pendente, 'revertida continua pendente');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: com(certo) }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas: com(certo) }), []);
});

test('B101a (D-PROD-869): o efeito de verdade marcado no MAK Studio, classificado SOZINHO, como na release: ok, modo CONTRACT, duas colunas anuláveis e só o CHECK do efeito alargado; checksum, guarda e as 4 instruções pinados', () => {
  const m = ler(NOME_EFE);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.deepEqual([c.ok, c.expand, c.modo], [true, false, 'CONTRACT']);
  assert.deepEqual([[...c.tabelas_novas], c.contract], [[], [CONTRACT_EFE]]);
  assert.doesNotMatch(m.sql.replace(/^--.*$/gm, ''), /\bDROP (TABLE|COLUMN|INDEX)\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b/m, 'nada sai, nada muda de nome ou de valor');
  assert.deepEqual(NOMES.slice(-6, -4), [NOME_DOC, NOME_EFE]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_EFE], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_EFE], 'f481e64b2a918d9ee8e6c77b176d261d30ca7f95457ed763abd5796932948e63');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_EFE];
  assert.deepEqual([k.decisao, k.guarda_sha256, [...k.drop], [...k.literais_guarda], k.conversao, k.drop_no_fim], ['D-PROD-869', 'b5dea898e15406ad006423427c2f69f0921033870f53af79a6b2273c2b59422c', [], ['RegistroStudioEfeito'], undefined, undefined]);
  assert.deepEqual([...k.alter_antigas], [
    'ALTER TABLE "RegistroStudioEfeito" ADD COLUMN "destino_id" VARCHAR(64)',
    'ALTER TABLE "RegistroStudioEfeito" ADD COLUMN "destino_numero" VARCHAR(40)',
    'ALTER TABLE "RegistroStudioEfeito" DROP CONSTRAINT "RegistroStudioEfeito_estado_check"',
    'ALTER TABLE "RegistroStudioEfeito" ADD CONSTRAINT "RegistroStudioEfeito_estado_check" CHECK (("modo" = \'simulado\' AND "estado" IN (\'simulado\', \'desfeito\') AND "destino_id" IS NULL) OR ("modo" = \'real\' AND "estado" IN (\'feito\', \'desfeito\') AND "destino_id" IS NOT NULL))',
  ]);
});

test('B101b (D-PROD-869): fora do contrato → recusa — guarda alterada, coluna obrigatória, CHECK que não volta ou volta diferente, DML ou DROP COLUMN depois; o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_EFE);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_EFE, sql: x }], { manifesto: { [NOME_EFE]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    coluna_obrigatoria: [trocar(sql, 'ADD COLUMN "destino_id" VARCHAR(64);', 'ADD COLUMN "destino_id" VARCHAR(64) NOT NULL;'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    check_nao_volta: [sql.slice(0, sql.indexOf('ALTER TABLE "RegistroStudioEfeito" ADD CONSTRAINT')), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    check_diferente: [trocar(sql, `AND "destino_id" IS NOT NULL));`, `));`), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    dml_depois: [`${sql}\nUPDATE "RegistroStudioEfeito" SET "estado" = 'feito';\n`, 'SQL_NAO_RECONHECIDO'],
    drop_depois: [`${sql}\nALTER TABLE "RegistroStudioEfeito" DROP COLUMN "pedido";\n`, 'ALTER_EM_TABELA_ANTIGA'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  const copia = '20270204130001_studio_efeito_real_copia';
  assert.equal(classificarMigrations([{ nome: copia, sql }], { manifesto: { [copia]: sha256(sql) } }).ok, false, 'sem a entrada CONTRACT, o mesmo SQL cai no EXPAND e é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_EFE, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B101c (D-PROD-869): ordem de produção — alvo com as 135 concluídas (por último PDF e planilha): só ela pende e a barreira exige a D-PROD-869; falha ou checksum errado barram; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_RES && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 136);
  assert.ok(locais.every((l) => l.nome <= NOME_EFE), 'o efeito de verdade é a migration de nome mais recente daquele dia');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_EFE).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_DOC);
  const pendente = [{ nome: NOME_EFE, decisao: 'D-PROD-869' }];
  const nomes = locais.map((l) => l.nome);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_EFE], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas }), pendente);
  const com = (checksum, extra = {}) => [...linhas, { migration_name: NOME_EFE, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra }];
  const certo = MIGRATIONS_APROVADAS[NOME_EFE];
  for (const errado of [com('manual'), com(MIGRATIONS_APROVADAS[NOME_DOC]), com(certo, { finished_at: null })]) assert.equal(conferirHistoricoRemoto({ locais, linhas: errado }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas: com(certo, { rolled_back_at: new Date(t0 + 950_000) }) }), pendente, 'revertida continua pendente');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: com(certo) }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas: com(certo) }), []);
});

test('B102a (D-PROD-870): o usuário responsável pela manutenção, classificado SOZINHO, como na release: ok, modo CONTRACT, uma coluna anulável e a FK dela; checksum, guarda e as 2 instruções pinados; a última do manifesto', () => {
  const m = ler(NOME_RES);
  const c = classificarMigrations([m]);
  assert.deepEqual(c.violacoes, []);
  assert.deepEqual([c.ok, c.expand, c.modo], [true, false, 'CONTRACT']);
  assert.deepEqual([[...c.tabelas_novas], c.contract], [[], [CONTRACT_RES]]);
  assert.doesNotMatch(m.sql.replace(/^--.*$/gm, ''), /\bDROP\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b/m, 'nada sai, nada muda de nome ou de valor');
  assert.deepEqual(NOMES.slice(-5, -3), [NOME_EFE, NOME_RES]);
  assert.equal(MIGRATIONS_APROVADAS[NOME_RES], sha256(m.sql));
  assert.equal(MIGRATIONS_APROVADAS[NOME_RES], 'eecc2a2072f222c0014038a6a3701e49591f490642cbc96a5551d1f9166419a3');
  const k = MIGRATIONS_CONTRACT_APROVADAS[NOME_RES];
  assert.deepEqual([k.decisao, k.guarda_sha256, [...k.drop], [...k.literais_guarda], k.conversao, k.drop_no_fim], ['D-PROD-870', '1e3630a4c3bc50be198c20366cb69108f0a86acaf60e89bfb222a13d398c633b', [], ['ManutencaoBem', 'Usuario'], undefined, undefined]);
  assert.deepEqual([...k.alter_antigas], [
    'ALTER TABLE "ManutencaoBem" ADD COLUMN "responsavel_usuario_id" VARCHAR(64)',
    'ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_responsavel_usuario_id_fkey" FOREIGN KEY ("cliente_id", "responsavel_usuario_id") REFERENCES "Usuario"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
  ]);
});

test('B102b (D-PROD-870): fora do contrato → recusa — guarda alterada, coluna obrigatória, FK sem o cliente ou que apaga junto, índice único, DML ou DROP COLUMN depois; o mesmo SQL com outro nome; byte diferente do pinado diverge', () => {
  const { sql } = ler(NOME_RES);
  const comManifesto = (x) => classificarMigrations([{ nome: NOME_RES, sql: x }], { manifesto: { [NOME_RES]: sha256(x) } });
  assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
  const casos = {
    guarda_alterada: [trocar(sql, "PERFORM set_config('statement_timeout', '120s', true);", "PERFORM set_config('statement_timeout', '600s', true);"), 'CONTRACT_GUARDA_NAO_RECONHECIDA'],
    coluna_obrigatoria: [trocar(sql, 'ADD COLUMN "responsavel_usuario_id" VARCHAR(64);', 'ADD COLUMN "responsavel_usuario_id" VARCHAR(64) NOT NULL;'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    fk_sem_cliente: [trocar(sql, 'FOREIGN KEY ("cliente_id", "responsavel_usuario_id") REFERENCES "Usuario"("cliente_id", "id")', 'FOREIGN KEY ("responsavel_usuario_id") REFERENCES "Usuario"("id")'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    fk_apaga_junto: [trocar(sql, 'ON DELETE RESTRICT ON UPDATE CASCADE;', 'ON DELETE CASCADE ON UPDATE CASCADE;'), 'CONTRACT_ALTER_FORA_DO_CONTRATO'],
    dml_depois: [`${sql}\nUPDATE "ManutencaoBem" SET "observacao" = NULL;\n`, 'SQL_NAO_RECONHECIDO'],
    drop_depois: [`${sql}\nALTER TABLE "ManutencaoBem" DROP COLUMN "descricao";\n`, 'ALTER_EM_TABELA_ANTIGA'],
  };
  for (const [caso, [x, codigo]] of Object.entries(casos)) {
    const c = comManifesto(x);
    assert.equal(c.ok, false, caso);
    assert.ok(codigos(c).includes(codigo), `${caso}: ${JSON.stringify(c.violacoes)}`);
  }
  assert.equal(comManifesto(trocar(sql, 'CREATE INDEX', 'CREATE UNIQUE INDEX')).ok, false, 'índice único em tabela antiga');
  const copia = '20270204140001_manutencao_responsavel_copia';
  assert.equal(classificarMigrations([{ nome: copia, sql }], { manifesto: { [copia]: sha256(sql) } }).ok, false, 'sem a entrada CONTRACT, o mesmo SQL cai no EXPAND e é recusado');
  assert.deepEqual(codigos(classificarMigrations([{ nome: NOME_RES, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
});

test('B102c (D-PROD-870): ordem de produção — alvo com as 136 concluídas (por último o efeito de verdade): só ela pende e a barreira exige a D-PROD-870; falha ou checksum errado barram; depois dela, nada pendente', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== NOME_XAB && d.name !== NOME_XAT && d.name !== NOME_XAN)
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  assert.equal(locais.length, 137);
  assert.ok(locais.every((l) => l.nome <= NOME_RES), 'o responsável pela manutenção é a migration de nome mais recente daquele dia');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const linhas = locais.filter((l) => l.nome !== NOME_RES).sort((a, b) => a.nome.localeCompare(b.nome))
    .map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  assert.equal(linhas.at(-1).migration_name, NOME_EFE);
  const pendente = [{ nome: NOME_RES, decisao: 'D-PROD-870' }];
  const nomes = locais.map((l) => l.nome);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: [NOME_RES], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas }), pendente);
  const com = (checksum, extra = {}) => [...linhas, { migration_name: NOME_RES, checksum, finished_at: new Date(t0 + 900_000), rolled_back_at: null, ...extra }];
  const certo = MIGRATIONS_APROVADAS[NOME_RES];
  for (const errado of [com('manual'), com(MIGRATIONS_APROVADAS[NOME_EFE]), com(certo, { finished_at: null })]) assert.equal(conferirHistoricoRemoto({ locais, linhas: errado }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas: com(certo, { rolled_back_at: new Date(t0 + 950_000) }) }), pendente, 'revertida continua pendente');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: com(certo) }), { ok: true, codigo: null, pendentes: [], falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: nomes, linhas: com(certo) }), []);
});

test('B103a (D-PROD-875): os campos a mais dos lançamentos, cada migration classificada SOZINHA, como na release: ok, EXPAND puro, exatamente a coluna "extras" na tabela dela, nenhum CONTRACT; checksum pinado; as três últimas do manifesto', () => {
  assert.deepEqual(NOMES.slice(-4), [NOME_RES, NOME_XAB, NOME_XAT, NOME_XAN]);
  for (const [nome, coluna, checksum] of [
    [NOME_XAB, 'AbastecimentoBem.extras', '550fab10e33ec26266fefab1915d27624cfdd47181db927a7374c07c62e80637'],
    [NOME_XAT, 'ApontamentoAtividade.extras', 'f45143d724424aea6445b3b049fe249d5ec4804a6c5afe3822d82635544c582e'],
    [NOME_XAN, 'CADANIMAIS.extras', '13db9aadc2993be9a1b8df616a405aa6fcbd3155a85cd378d74aff67f2d6f52c'],
  ]) {
    const m = ler(nome);
    const c = classificarMigrations([m]);
    assert.deepEqual([c.violacoes, c.ok, c.expand, c.modo], [[], true, true, 'EXPAND'], nome);
    assert.deepEqual([[...c.tabelas_novas], [...c.colunas_novas_em_tabelas_antigas], c.contract], [[], [coluna], []], nome);
    assert.doesNotMatch(m.sql.replace(/^--.*$/gm, ''), /\bDROP\b|\bRENAME\b|^\s*(UPDATE|INSERT|DELETE)\b|ALTER COLUMN|NOT NULL|DEFAULT|INDEX|CONSTRAINT/m, 'só ADD COLUMN anulável, sem valor padrão');
    assert.deepEqual([MIGRATIONS_APROVADAS[nome], sha256(m.sql)], [checksum, checksum], 'o mesmo byte aplicado em produção');
    assert.equal(Object.prototype.hasOwnProperty.call(MIGRATIONS_CONTRACT_APROVADAS, nome), false, 'EXPAND: sem entrada CONTRACT');
  }
});

test('B103b (D-PROD-875): o mesmo arquivo com coluna obrigatória, valor padrão, DML ou DROP é recusado; byte diferente do pinado diverge', () => {
  for (const [nome, tabela] of [[NOME_XAB, 'AbastecimentoBem'], [NOME_XAT, 'ApontamentoAtividade'], [NOME_XAN, 'CADANIMAIS']]) {
    const { sql } = ler(nome);
    const comManifesto = (x) => classificarMigrations([{ nome, sql: x }], { manifesto: { [nome]: sha256(x) } });
    assert.equal(comManifesto(sql).ok, true, 'o original passa com o manifesto sintético');
    for (const x of [`ALTER TABLE "${tabela}" ADD COLUMN "outra" JSONB NOT NULL;`, `ALTER TABLE "${tabela}" ADD COLUMN "outra" JSONB DEFAULT '{}';`, `UPDATE "${tabela}" SET "extras" = '{}';`, `ALTER TABLE "${tabela}" DROP COLUMN "extras";`]) {
      assert.equal(comManifesto(`${sql}\n${x}\n`).ok, false, x);
    }
    assert.deepEqual(codigos(classificarMigrations([{ nome, sql: `${sql} ` }])), ['MIGRATION_CHECKSUM_DIVERGENTE']);
  }
});

test('B103c (D-PROD-875): ordem de produção — alvo com as 137 concluídas (por último o responsável pela manutenção): pendem as três, na ordem do nome, e nenhuma CONTRACT; com as 140, nada; falha ou checksum errado barram', () => {
  const raiz = 'backend/prisma/migrations';
  const locais = readdirSync(raiz, { withFileTypes: true }).filter((d) => d.isDirectory())
    .map((d) => ({ nome: d.name, checksum: sha256(readFileSync(`${raiz}/${d.name}/migration.sql`, 'utf8')) }));
  const novas = [NOME_XAB, NOME_XAT, NOME_XAN];
  assert.equal(locais.length, 140);
  assert.ok(locais.every((l) => l.nome <= NOME_XAN), 'a entrada de animais é a migration de nome mais recente');
  const t0 = Date.parse('2026-01-01T00:00:00Z');
  const todas = [...locais].sort((a, b) => a.nome.localeCompare(b.nome)).map((l, i) => ({ migration_name: l.nome, checksum: l.checksum, finished_at: new Date(t0 + i * 1000), rolled_back_at: null }));
  const linhas = todas.slice(0, -3);
  assert.equal(linhas.at(-1).migration_name, NOME_RES);
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas }), { ok: true, codigo: null, pendentes: novas, falhas: [] });
  assert.deepEqual(contractsPendentes({ locais: locais.map((l) => l.nome), linhas }), []);
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, { ...todas.at(-3), checksum: 'manual' }] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.equal(conferirHistoricoRemoto({ locais, linhas: [...linhas, { ...todas.at(-3), finished_at: null }] }).codigo, 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS');
  assert.deepEqual(conferirHistoricoRemoto({ locais, linhas: todas }), { ok: true, codigo: null, pendentes: [], falhas: [] });
});
