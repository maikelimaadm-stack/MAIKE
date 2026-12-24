/**
 * PR145-G4-R2 (D-PROD-74) — scripts do SQL Editor (01 precheck, 02 reset +
 * bootstrap, 03 postcheck) executados de verdade com `psql` contra PostgreSQL.
 *
 * `psql -c` envia o arquivo inteiro numa só consulta (uma transação implícita),
 * como o SQL Editor do Supabase; `psql -f` executa instrução por instrução,
 * para provar a falha fechada nesse modo. O teste troca SÓ os valores dos
 * parâmetros (identificador e nome do banco local, nº de clientes, impressão);
 * o resto é o arquivo versionado, byte a byte.
 */

import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';

import { getPrismaClient } from '../src/database/prismaClient.js';
import { criarTenant, criarApp, autenticarNoApp, limparBanco, encerrar, criarEmpresaNoLedger } from './helpers.mjs';

const DIR = fileURLToPath(new URL('../../scripts/ops/sql-editor/', import.meta.url));
const ler = (f) => readFileSync(join(DIR, f), 'utf8');
const PRE = ler('01-precheck-somente-leitura.sql');
const RESET = ler('02-reset-e-bootstrap-maike-POS-25-MIGRATIONS.sql');
const POS = ler('03-postcheck-somente-leitura.sql');
const URL_PSQL = (() => {
  const u = new URL(process.env.DATABASE_URL);
  u.search = '';
  return u.toString();
})();
const prisma = () => getPrismaClient();
let SID;
let BANCO;
let TMP;

const psql = (sql, modo = 'c') => {
  const args = [URL_PSQL, '-X', '-q', '-A', '-t', '-F', '|', '-v', 'ON_ERROR_STOP=1'];
  if (modo === 'c') return spawnSync('psql', [...args, '-c', sql], { encoding: 'utf8' });
  const f = join(TMP, `s-${Date.now()}.sql`);
  writeFileSync(f, sql);
  return spawnSync('psql', [...args, '-f', f], { encoding: 'utf8' });
};
/** Troca só os valores esperados do alvo (o banco local não é o de produção). */
const precheck = () =>
  PRE.replace("'7692130048193495360'::text AS sid", `'${SID}'::text AS sid`).replace("'postgres'::text AS banco", `'${BANCO}'::text AS banco`);
const linhasDe = (r) =>
  Object.fromEntries(
    r.stdout.trim().split('\n').filter(Boolean).map((l) => {
      const [item, valor, esperado, status] = l.split('|');
      return [item.trim(), { valor, esperado, status }];
    })
  );
const impressaoAtual = () => {
  const r = psql(precheck());
  assert.equal(r.status, 0, r.stderr);
  return linhasDe(r)['impressao_inventario (copie para o 02 depois das migrations)'].valor;
};
const reset = ({ impressao, clientes = 1, sid = SID, banco = BANCO } = {}) =>
  RESET.replace("SET LOCAL maike_op.sid = '7692130048193495360';", `SET LOCAL maike_op.sid = '${sid}';`)
    .replace("SET LOCAL maike_op.banco = 'postgres';", `SET LOCAL maike_op.banco = '${banco}';`)
    .replace("SET LOCAL maike_op.clientes = '1';", `SET LOCAL maike_op.clientes = '${clientes}';`)
    .replace("SET LOCAL maike_op.impressao = 'COLE_AQUI_A_IMPRESSAO';", `SET LOCAL maike_op.impressao = '${impressao ?? 'COLE_AQUI_A_IMPRESSAO'}';`);
/** O resultado da ÚLTIMA instrução (é o que o SQL Editor mostra). */
const resultado = (r) => {
  const ultima = r.stdout.trim().split('\n').filter(Boolean).at(-1) ?? '';
  const [status, login, senha, apagadas, obs] = ultima.split('|');
  return { status, login, senha: senha || null, apagadas: Number(apagadas), obs };
};
const contar = async () => {
  const p = prisma();
  const tab = await p.$queryRawUnsafe(
    `SELECT (SELECT count(*) FROM "Cliente")::int c, (SELECT count(*) FROM "Usuario")::int u, (SELECT count(*) FROM "CADANIMAIS")::int l,
            (SELECT count(*) FROM "AuditLog")::int a, (SELECT count(*) FROM "Categoria")::int cat, (SELECT count(*) FROM "MovimentacaoMapa")::int mm,
            (SELECT count(*) FROM "CatalogoTipoEntidade")::int glob, (SELECT count(*) FROM "_prisma_migrations")::int mig`
  );
  return tab[0];
};

/** Dados de teste no formato de produção (FK composta de AuditLog, auto-referência, cascata). */
const semear = async ({ clientes = 1 } = {}) => {
  const p = prisma();
  const criados = [];
  for (let i = 0; i < clientes; i += 1) {
    const t = await criarTenant({ semPermissao: true, login: i === 0 ? 'legado.admin' : undefined });
    const c = t.cliente.id;
    await p.permissao.create({ data: { cliente_id: c, user_email: t.usuario.login, is_admin: true } });
    const emp = await criarEmpresaNoLedger(p, { data: { cliente_id: c, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'E', nome: 'EMPRESA' } });
    const setor = await p.setor.create({ data: { cliente_id: c, empresa_id: emp.id, numero_setor: '1', nome: 'S' } });
    // D-PROD-216: a área ligada a uma cultura (FK RESTRICT) prova a ordem AreaPastagem → CADCULTURAS → Empresa.
    const culturaDaArea = await p.cultura.create({ data: { cliente_id: c, empresa_id: emp.id, codigo: '001', tipo: 'PASTAGEM', nome: 'MARANDU' } });
    await p.areaPastagem.create({ data: { cliente_id: c, empresa_id: emp.id, setor_id: setor.id, setor_nome: 'S', numero_area: '1', nome: 'A', tamanho_hectares: 1, cultura_id: culturaDaArea.id } });
    const lote = await p.entradaAnimais.create({ data: { cliente_id: c, empresa_id: emp.id, numero_entrada: '1', tipo: 'Compra' } });
    const pai = await p.categoria.create({ data: { cliente_id: c, numero_categoria: '1', nome: 'PAI' } });
    await p.categoria.create({ data: { cliente_id: c, numero_categoria: '2', nome: 'FILHA', categoria_pai_id: pai.id } });
    const g = await p.grupoAtividade.create({ data: { cliente_id: c, nome_grupo: 'G' } });
    const tt = await p.tipoTarefa.create({ data: { cliente_id: c, nome_tipo: 'T', grupo_atividade_id: g.id, grupo_atividade_nome: 'G' } });
    const tarefa = await p.lancamentoTarefa.create({ data: { cliente_id: c, empresa_id: emp.id, titulo: 'X', tipo: 'Tarefa', tipo_tarefa_id: tt.id, tipo_tarefa_nome: 'T' } });
    await p.historicoLancamentoTarefa.create({ data: { cliente_id: c, empresa_id: emp.id, tarefa_id: tarefa.id, evento: 'criada', data_evento: new Date() } });
    // D-PROD-383: as atividades (Atividade*, TipoAtividade, Servico, Planejamento*) saíram; a semente ainda cria centros,
    // unidade, estoque, bem e parceiros para provar a ordem de exclusão do que ficou.
    await p.centroCusto.create({ data: { cliente_id: c, empresa_id: emp.id, numero: '1', nome: 'CUSTEIO' } });
    await p.centroResultado.create({ data: { cliente_id: c, empresa_id: emp.id, numero: '1', nome: 'PECUÁRIA' } });
    await p.unidadeMedida.create({ data: { cliente_id: c, numero_unidade: '1', sigla: 'HA', descricao: 'Hectare' } });
    // Estoque (produto, local, lote e uma saída) entra direto aqui, só como semente: o 02 só apaga tudo se o lote e o
    // movimento vierem antes do produto e do local na ordem de exclusão.
    const produto = await p.produto.create({ data: { cliente_id: c, empresa_id: emp.id, numero_produto: '1', nome_produto: 'HERBICIDA', unidade_principal_estoque: 'L', estoque_atual: '8' } });
    const local = await p.localEstoque.create({ data: { cliente_id: c, numero_local: '1', nome: 'GALPÃO' } });
    await p.estoqueLoteNota.create({ data: {
      cliente_id: c, empresa_id: emp.id, produto_id: produto.id, local_estoque_id: local.id, custo_unitario: '5', quantidade_entrada: '10', quantidade_disponivel: '8',
    } });
    await p.movimentacaoEstoque.create({ data: {
      cliente_id: c, empresa_id: emp.id, numero_movimentacao: '1', tipo_movimentacao: 'Saída', data_movimentacao: new Date('2026-11-01T12:00:00Z'),
      produto_id: produto.id, quantidade: '2', unidade_medida: 'L', valor_unitario: '5', valor_total: '10',
    } });
    const familia = await p.familiaPatrimonial.create({ data: { cliente_id: c, codigo: 'MAQUINAS', nome: 'Máquinas', natureza: 'MAQUINA' } });
    const tipoBem = await p.tipoPatrimonial.create({ data: { cliente_id: c, familia_id: familia.id, codigo: 'TRATOR', nome: 'Trator', salto_maximo_medidor: '24' } });
    await p.bemPatrimonial.create({ data: {
      cliente_id: c, empresa_id: emp.id, numero: '1', nome: 'TRATOR 01', natureza: 'MAQUINA', familia_id: familia.id, tipo_id: tipoBem.id,
      medidor_tipo: 'SEM_MEDIDOR', custo_uso_unitario: '150',
    } });
    // D-PROD-208: o funcionário é PAPEL do parceiro (a tabela Funcionario saiu).
    await p.fornecedor.create({ data: {
      cliente_id: c, empresa_id: emp.id, numero_cadastro: '2', tipo_pessoa: 'Física', nome: 'JOÃO', tipos: ['funcionario'],
      funcionario_tipo: 'DIARISTA', funcionario_custo_diaria: '120',
    } });
    await p.fornecedor.create({ data: {
      cliente_id: c, empresa_id: emp.id, numero_cadastro: '1', tipo_pessoa: 'Jurídica', nome: 'AVIAÇÃO AGRÍCOLA', tipos: ['prestador_servico'],
    } });
    for (let k = 0; k < 3; k += 1) await p.movimentacaoMapa.create({ data: { cliente_id: c, empresa_id: emp.id } });
    for (let k = 0; k < 5; k += 1) await p.auditLog.create({ data: { cliente_id: c, usuario_id: t.usuario.id, acao: 'criar', entidade: 'Lote', entidade_id: lote.id, request_id: 'req-teste' } });
    criados.push(t);
  }
  return criados;
};

before(async () => {
  TMP = mkdtempSync(join(tmpdir(), 'maike-sqled-'));
  const p = prisma();
  // Como no Supabase: pgcrypto no schema "extensions".
  await p.$executeRawUnsafe('CREATE SCHEMA IF NOT EXISTS extensions');
  await p.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions');
  const [r] = await p.$queryRawUnsafe(`SELECT system_identifier::text AS sid, current_database() AS banco FROM pg_control_system()`);
  SID = r.sid;
  BANCO = r.banco;
});
after(async () => {
  rmSync(TMP, { recursive: true, force: true });
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
  await prisma().catalogoTipoEntidade.deleteMany({ where: { codigo: 'lote-teste-sqled' } });
});

describe('SQL Editor — 01 precheck', () => {
  test('SE-01 só leitura, veredito e impressão estável; mudança de distribuição muda a impressão', async () => {
    const [t] = await semear();
    const antes = await contar();
    const r = psql(precheck());
    assert.equal(r.status, 0, r.stderr);
    const l = linhasDe(r);
    assert.equal(l['alvo: system_identifier'].status, 'OK');
    // Todas as do repositório (25 até a PR #145; a D-PROD-79 acrescentou mais).
    assert.ok(Number(l['migrations concluídas'].valor) >= 25);
    assert.equal(l['migrations concluídas'].status, 'OK');
    assert.equal(l['tabelas em public'].valor, '155', '+ RegistroStudioComentario e VisaoStudio (D-PROD-817) + PropostaCanal, EnvioCanal, MensagemCanal, CodigoCanal, VinculoCanal e DocumentoAssistente (D-PROD-755 e D-PROD-756) + RegistroStudioIndice, RegistroStudioEfeito, RegistroStudioArquivo e RegistroStudio (D-PROD-741) + Importacao, ImportacaoLinha, ModeloDeImportacao e RelatorioSalvo (D-PROD-732 e D-PROD-733) + Definicao e DefinicaoVersao (D-PROD-740) + AutomacaoExecucao, PropostaAutomacao, AvisoDaPessoa e PreferenciaDeAviso (D-PROD-731) + ItemLixeira (D-PROD-730) + OperacaoFinanceiraDespesa (D-PROD-672) + ManutencaoBem, ManutencaoBemItem e PlanoManutencaoBem (D-PROD-644) + TarefaAssistente (D-PROD-629) + ConversaAssistente (D-PROD-623) + MaquinaServico, DiarioMaquina, DiarioMaquinaProduto e ServicoConcluido (D-PROD-608) + DocumentoConhecimento e MemoriaAssistente (D-PROD-592) + Automacao e AvisoInterno (D-PROD-591) + ProdutoReposicaoLocal (D-PROD-578) + EntradaEstoqueDespesa (D-PROD-576) + 53 + 5 do ledger R2E-P1/R1 (D-PROD-107) + 3 de Gestão P1 (D-PROD-146) + 1 de Gestão P2 (D-PROD-153) + 8 de Gestão P3-01 (D-PROD-155) + 1 de Gestão P3-02 (D-PROD-156) + 1 de Gestão P3-03 (D-PROD-158) + 10 de Patrimônio P1-01 (D-PROD-157) + 3 de Patrimônio P1-02 (D-PROD-159) − 13 + 7 do Patrimônio simplificado (D-PROD-162) + 1 TipoAtividade (D-PROD-182) + 1 CADESTACOES (D-PROD-188) + 1 CADCURVAGANHO (D-PROD-189) + 1 ApontamentoAtividade (D-PROD-190) + 2 de itens do apontamento (D-PROD-193) − 3 do apontamento antigo + 2 da atividade em dois níveis (D-PROD-200) + 3 das linhas de produto e de máquina (D-PROD-202) + 3 das Formulações (D-PROD-203) + 1 LEITURACOCHO (D-PROD-205) + 4 da mão de obra e do serviço (D-PROD-207) − Funcionario (D-PROD-208) + CADCULTURAS (D-PROD-215) + MEDICAOFORRAGEM (D-PROD-219) + AtividadeArea (D-PROD-249) + 3 das Entradas do Estoque (D-PROD-257) + MotivoEntradaEstoque (D-PROD-259) + 4 da saída manual do Estoque (D-PROD-264) + 3 do ajuste de inventário (D-PROD-272) + AtividadePlantio (D-PROD-274) + Planejamento e PlanejamentoArea (D-PROD-276) + ProdutoUnidadeConversao (D-PROD-288) + 3 do Diário da máquina (D-PROD-323, − 16 das atividades, D-PROD-383) + 3 das tarefas no padrão de campo (D-PROD-392) + CADANIMAISLINHA (D-PROD-396) + 3 da migração do modelo do rebanho (D-PROD-400) − essas 3 e Lote → CADANIMAIS (D-PROD-411) + TipoAtividade (Atividades, fatia A) + ModeloProcesso e ModeloProcessoEtapa (Atividades, fatia B) + ProcessoArea e ProcessoAreaEtapa (Atividades, fatia C) + ApontamentoAtividade (Atividades, fatia D) + ModeloProcessoEtapaProduto, ProcessoAreaEtapaProduto e ApontamentoAtividadeProduto (Atividades, fatia E1) + ApontamentoAtividadeMaquina e ApontamentoAtividadeMaoObra (Atividades, fatia E2) + registro_global (ID Global) + LoteOperacional (D-PROD-575)');
    assert.match(l.VEREDITO.valor, /PRONTO PARA O 02/);
    assert.deepEqual(await contar(), antes, 'precheck não altera nada');
    const i1 = impressaoAtual();
    assert.equal(impressaoAtual(), i1, 'estável');
    // mesmo total, outra distribuição → outra impressão
    const p = prisma();
    await p.movimentacaoMapa.deleteMany({ where: { id: (await p.movimentacaoMapa.findFirst()).id } });
    await p.permissao.create({ data: { cliente_id: t.cliente.id, user_email: 'troca@x', is_admin: false } });
    assert.notEqual(impressaoAtual(), i1);
    // produção (valores reais) num banco que não é ela → PARAR
    assert.match(linhasDe(psql(PRE)).VEREDITO.valor, /PARAR: banco errado/);
  });
});

describe('SQL Editor — 02 reset + bootstrap (falha fechada)', () => {
  test('SE-02 parâmetro não preenchido, banco errado ou nº de clientes divergente: nada muda', async () => {
    await semear({ clientes: 2 });
    const antes = await contar();
    const imp = impressaoAtual();
    const casos = [
      [reset({}), /cole no parâmetro a impressao_inventario/],
      [reset({ impressao: imp, sid: '1234567' }), /NÃO é o banco esperado/],
      [reset({ impressao: imp, banco: 'outro_banco' }), /NÃO é o banco esperado/],
      [reset({ impressao: imp, clientes: 1 }), /2 cliente\(s\) no banco; o parâmetro autoriza 1/],
    ];
    for (const [sql, re] of casos) {
      const r = psql(sql);
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, re);
      assert.match(r.stderr, /Nada foi alterado/);
    }
    assert.deepEqual(await contar(), antes);
  });

  test('SE-03 executado instrução por instrução (não numa transação): para ANTES de alterar', async () => {
    await semear();
    const antes = await contar();
    const r = psql(reset({ impressao: impressaoAtual() }), 'f');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /rode o arquivo INTEIRO de uma vez|parâmetros ausentes/);
    assert.deepEqual(await contar(), antes);
  });

  test('SE-04 schema 18/25 (migration não concluída), tabela intrusa ou view em public: recusa', async () => {
    await semear();
    const antes = await contar();
    const p = prisma();
    const imp = impressaoAtual();
    const ultima = '20261029400000_usuario_papel_tenant';
    await p.$executeRawUnsafe(`UPDATE "_prisma_migrations" SET finished_at = NULL WHERE migration_name = $1`, ultima);
    try {
      const r = psql(reset({ impressao: imp }));
      assert.match(r.stderr, /precisa das 25 migrations/);
    } finally {
      await p.$executeRawUnsafe(`UPDATE "_prisma_migrations" SET finished_at = now() WHERE migration_name = $1`, ultima);
    }
    await p.$executeRawUnsafe('CREATE TABLE public."TabelaIntrusa" (id int)');
    try {
      assert.match(psql(reset({ impressao: imp })).stderr, /fora do schema conhecido: TabelaIntrusa/);
    } finally {
      await p.$executeRawUnsafe('DROP TABLE public."TabelaIntrusa"');
    }
    await p.$executeRawUnsafe('CREATE VIEW public."VisaoIntrusa" AS SELECT 1 AS x');
    try {
      assert.match(psql(reset({ impressao: imp })).stderr, /view\/partição\/tabela estrangeira/);
    } finally {
      await p.$executeRawUnsafe('DROP VIEW public."VisaoIntrusa"');
    }
    assert.deepEqual(await contar(), antes);
  });

  test('SE-05 mudança entre o precheck e a execução (mesmo total): recusa', async () => {
    const [t] = await semear();
    const antes = await contar();
    const imp = impressaoAtual();
    const p = prisma();
    await p.movimentacaoMapa.deleteMany({ where: { id: (await p.movimentacaoMapa.findFirst()).id } });
    await p.permissao.create({ data: { cliente_id: t.cliente.id, user_email: 'concorrente@x', is_admin: false } });
    const r = psql(reset({ impressao: imp }));
    assert.match(r.stderr, /o inventário mudou desde o 01/);
    assert.equal((await contar()).c, antes.c);
  });

  test('SE-06 linha em tabela preservada que pode referenciar o tenant: recusa; preservada sem vínculo: intacta', async () => {
    const [t] = await semear();
    const p = prisma();
    await p.operadorProdutoMaike.create({ data: { cliente_id: t.cliente.id, usuario_id: t.usuario.id } });
    const r = psql(reset({ impressao: impressaoAtual() }));
    assert.match(r.stderr, /tabela preservada OperadorProdutoMaike tem linhas/);
    assert.equal(await p.cliente.count(), 1);
    await p.operadorProdutoMaike.deleteMany();
  });

  test('SE-07 falha no meio (depois dos DELETEs): tudo desfeito', async () => {
    await semear();
    const antes = await contar();
    const p = prisma();
    const imp = impressaoAtual();
    await p.$executeRawUnsafe(`ALTER TABLE "Usuario" ADD CONSTRAINT "teste_bloqueia_maike" CHECK (login <> 'maike') NOT VALID`);
    let r;
    try {
      r = psql(reset({ impressao: imp }));
    } finally {
      await p.$executeRawUnsafe(`ALTER TABLE "Usuario" DROP CONSTRAINT "teste_bloqueia_maike"`);
    }
    assert.notEqual(r.status, 0);
    assert.deepEqual(await contar(), antes);
  });

  test('SE-07b (D-PROD-383) sem as 16 tabelas das atividades; o abastecimento depois do bem: a conferência da árvore real de FKs recusa antes de apagar', async () => {
    await semear();
    const antes = await contar();
    // Atividades, fatia A: o nome TipoAtividade volta como tabela NOVA (o cadastro recomeçado do zero); não entra aqui.
    for (const nome of ['Atividade', 'AtividadeApontamento', 'AtividadeArea', 'AtividadePlantio', 'AtividadeMistura', 'Servico', 'Planejamento', 'PlanejamentoArea']) {
      assert.ok(!RESET.includes(`'${nome}'`) && !RESET.includes(`"${nome}"`), `D-PROD-383: ${nome} não está nem na lista nem no LOCK`);
    }
    const ABASTECIMENTO = "    'AbastecimentoBemConsumoLote','AbastecimentoBem',\n";
    const PATRIMONIO = "'TanqueBemProduto','TanqueBem','BemPatrimonial','TipoPatrimonial','FamiliaPatrimonial',";
    assert.equal(RESET.split(ABASTECIMENTO).length, 2, 'o 02 tem o abastecimento');
    assert.ok(RESET.indexOf(ABASTECIMENTO) < RESET.indexOf(PATRIMONIO), 'abastecimento → bem');
    // A conferência da ordem (passo 5) vem antes da impressão (passo 7): a recusa é pela árvore de FKs.
    const ordemErrada = reset({ impressao: impressaoAtual() })
      .replace(ABASTECIMENTO, '')
      .replace(PATRIMONIO, `${PATRIMONIO}'AbastecimentoBemConsumoLote','AbastecimentoBem',`);
    const r = psql(ordemErrada);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /ordem de FK inválida \(AbastecimentoBem(ConsumoLote)? → [A-Za-z]+\)/);
    assert.match(r.stderr, /Nada foi alterado/);
    assert.deepEqual(await contar(), antes);
  });

  test('SE-07f (D-PROD-216) a área ligada à cultura: com a CADCULTURAS antes da AreaPastagem, ou a Empresa antes da CADCULTURAS, a conferência da árvore real de FKs recusa antes de apagar', async () => {
    await semear();
    const antes = await contar();
    const FIM = "'TipoTarefa','ProcessoAreaEtapa','ProcessoArea','ModeloProcessoEtapa','ModeloProcesso','TipoAtividade','AreaPastagem','CADCULTURAS','GrupoAtividade','Setor','Empresa'";
    assert.equal(RESET.split(FIM).length, 2, 'a Área sai antes da cultura, e a cultura antes da Empresa (no fim)');
    for (const [ordemErrada, re] of [
      [reset({ impressao: impressaoAtual() }).replace(FIM, "'TipoTarefa','ProcessoAreaEtapa','ProcessoArea','ModeloProcessoEtapa','ModeloProcesso','TipoAtividade','CADCULTURAS','AreaPastagem','GrupoAtividade','Setor','Empresa'"), /ordem de FK inválida \(AreaPastagem → CADCULTURAS\)/],
      [reset({ impressao: impressaoAtual() }).replace(FIM, "'TipoTarefa','ProcessoAreaEtapa','ProcessoArea','ModeloProcessoEtapa','ModeloProcesso','TipoAtividade','AreaPastagem','Empresa','CADCULTURAS','GrupoAtividade','Setor'"), /ordem de FK inválida \(CADCULTURAS → Empresa\)/],
    ]) {
      const r = psql(ordemErrada);
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, re);
      assert.match(r.stderr, /Nada foi alterado/);
    }
    assert.deepEqual(await contar(), antes);
  });

  test('SE-08 login "maike" já existe (fora do escopo) ou conta maike com papel errado: ANOMALIA, nada apagado', async () => {
    const [t] = await semear();
    const p = prisma();
    await p.usuario.create({ data: { cliente_id: t.cliente.id, nome: 'X', login: 'maike', senha_hash: 'x' } });
    const antes = await contar();
    assert.match(psql(reset({ impressao: impressaoAtual() })).stderr, /ANOMALIA/);
    assert.deepEqual(await contar(), antes);
  });
});

describe('SQL Editor — 02 sucesso + 03 postcheck + API real', () => {
  test('SE-09 apaga só o teste, cria maike administradora, senha só uma vez (bcryptjs), preservados intactos', async () => {
    const [t] = await semear();
    const p = prisma();
    await p.catalogoTipoEntidade.create({ data: { codigo: 'lote-teste-sqled', nome: 'Lote' } });
    const app = await criarApp();
    const tokenAntigo = (await autenticarNoApp(app, t.credenciais)).corpo.token;
    const antes = await contar();
    const rls = await p.$queryRawUnsafe(`SELECT count(*) FILTER (WHERE relrowsecurity)::int n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND relkind='r'`);

    const r = psql(reset({ impressao: impressaoAtual() }));
    assert.equal(r.status, 0, r.stderr);
    const res = resultado(r);
    assert.equal(res.status, 'CONCLUIDO');
    assert.equal(res.login, 'maike');
    assert.match(res.senha, /^[A-Za-z0-9_-]{24}$/);
    assert.ok(res.apagadas > 0);

    const conta = await p.usuario.findFirst({ include: { cliente: true } });
    assert.deepEqual(
      [conta.login, conta.nome, conta.ativo, conta.papel_tenant, conta.cliente.codigo, conta.cliente.nome, conta.cliente.ativo],
      ['maike', 'Maike', true, 'administrador', 'maike', 'MAIKE', true]
    );
    assert.match(conta.senha_hash, /^\$2a\$10\$/);
    assert.equal(await bcrypt.compare(res.senha, conta.senha_hash), true, 'hash do pgcrypto compatível com bcryptjs');
    const depois = await contar();
    assert.deepEqual(depois, { c: 1, u: 1, l: 0, a: 2, cat: 0, mm: 0, glob: antes.glob, mig: antes.mig });
    // O 02 apagou o estoque (lote e movimento → produto e local), o bem, os parceiros (D-PROD-208: o funcionário é um
    // deles), os centros e a unidade. D-PROD-383: as atividades, os tipos, os serviços e a reforma saíram do schema.
    assert.deepEqual(
      [await p.fornecedor.count(), await p.estoqueLoteNota.count(), await p.movimentacaoEstoque.count(), await p.produto.count(),
        await p.localEstoque.count(), await p.bemPatrimonial.count(), await p.tipoPatrimonial.count(), await p.familiaPatrimonial.count(),
        await p.centroCusto.count(), await p.centroResultado.count(), await p.unidadeMedida.count()],
      [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    );
    const auditoria = await p.auditLog.findMany({ orderBy: { acao: 'asc' } });
    assert.deepEqual(auditoria.map((a) => a.acao), ['ops_inicializacao', 'papel_tenant']);
    const texto = JSON.stringify(auditoria);
    assert.equal(texto.includes(res.senha) || texto.includes(conta.senha_hash), false, 'auditoria sem senha nem hash');
    assert.equal(await p.permissao.count(), 0, 'sem Permissao.is_admin artificial');
    assert.deepEqual(
      await p.$queryRawUnsafe(`SELECT count(*) FILTER (WHERE relrowsecurity)::int n FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE ns.nspname='public' AND relkind='r'`),
      rls
    );

    // 03 postcheck
    const pos = linhasDe(psql(POS));
    assert.match(pos.VEREDITO.valor, /^INICIALIZADO/);
    for (const [item, v] of Object.entries(pos)) if (item !== 'VEREDITO') assert.notEqual(v.status, 'PARAR', item);

    // API real do MAIKE (backend desta PR)
    const get = (url, tok) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tok}` } });
    assert.equal((await get('/lotes', tokenAntigo)).statusCode, 401, 'JWT da conta apagada');
    const login = await autenticarNoApp(app, { login: 'maike', senha: res.senha });
    assert.equal(login.resposta.statusCode, 200);
    const tok = login.corpo.token;
    assert.equal((await get('/lotes', tok)).statusCode, 200);
    const us = await get('/usuarios', tok);
    assert.equal(us.statusCode, 200);
    const criar = await app.inject({ method: 'POST', url: '/usuarios', headers: { authorization: `Bearer ${tok}` }, payload: { nome: 'Vaqueiro', login: 'sqled.vaqueiro', senha: 'Vaqueiro-SqlEd-2026' } });
    assert.equal(criar.statusCode, 201, 'administrador da fazenda cria conta');
    const tokComum = (await autenticarNoApp(app, { login: 'sqled.vaqueiro', senha: 'Vaqueiro-SqlEd-2026' })).corpo.token;
    const comumCria = await app.inject({ method: 'POST', url: '/usuarios', headers: { authorization: `Bearer ${tokComum}` }, payload: { nome: 'Y', login: 'sqled.y', senha: 'Y-SqlEd-2026-abc' } });
    assert.equal(comumCria.statusCode, 403, 'usuário comum não cria');
    await p.usuario.update({ where: { login: undefined, id: (await p.usuario.findFirst({ where: { login: 'sqled.vaqueiro' } })).id }, data: { ativo: false } });
    assert.equal((await get('/lotes', tokComum)).statusCode, 401, 'conta desativada');
    await p.cliente.update({ where: { id: conta.cliente_id }, data: { ativo: false } });
    assert.equal((await get('/lotes', tok)).statusCode, 401, 'cliente desativado');
    await app.close();
  });

  test('SE-10 reexecução: JA_INICIALIZADO, sem senha, sem alterar; com dado extra: ANOMALIA sem apagar', async () => {
    await semear();
    const r1 = resultado(psql(reset({ impressao: impressaoAtual() })));
    assert.equal(r1.status, 'CONCLUIDO');
    const p = prisma();
    const conta = await p.usuario.findFirst();
    assert.match(linhasDe(psql(precheck())).VEREDITO.valor, /^INICIALIZADO/);
    const r2 = psql(reset({ impressao: impressaoAtual() }));
    assert.equal(r2.status, 0, r2.stderr);
    const res2 = resultado(r2);
    assert.equal(res2.status, 'JA_INICIALIZADO');
    assert.equal(res2.senha, null, 'senha nunca é mostrada de novo');
    const depois = await p.usuario.findFirst();
    assert.deepEqual([depois.id, depois.senha_hash], [conta.id, conta.senha_hash]);
    await criarEmpresaNoLedger(p, { data: { cliente_id: conta.cliente_id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'REAL', nome: 'REAL' } });
    assert.match(psql(reset({ impressao: impressaoAtual() })).stderr, /ANOMALIA/);
    assert.equal(await p.empresa.count(), 1);
    assert.equal(await p.usuario.count(), 1);
  });
});
