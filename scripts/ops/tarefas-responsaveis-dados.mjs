#!/usr/bin/env node
/**
 * D-PROD-389 (fatia 2) — copia o responsável antigo de cada tarefa (`responsavel_id`/`responsavel`) para a tabela nova
 * `TarefaResponsavel`, quando a tarefa ainda não tem nenhuma linha. Ver tarefasResponsaveisDadosLib.mjs.
 *
 * Uso (padrão = SIMULAÇÃO, nada é gravado):
 *   TAREFAS_RESPONSAVEIS_DATABASE_URL='postgresql://...' node scripts/ops/tarefas-responsaveis-dados.mjs
 * Gravar de verdade:
 *   TAREFAS_RESPONSAVEIS_CONFIRM=sim TAREFAS_RESPONSAVEIS_DATABASE_URL='...' node scripts/ops/tarefas-responsaveis-dados.mjs --aplicar
 *
 * Segurança:
 *   - Só lê TAREFAS_RESPONSAVEIS_DATABASE_URL (nunca DATABASE_URL, para não apontar sem querer para o banco da
 *     aplicação). Não imprime a URL nem ids: só os totais.
 *   - Alvo fora de localhost exige TAREFAS_RESPONSAVEIS_EXPECTED_SYSTEM_IDENTIFIER igual ao system_identifier do banco
 *     (a mesma trava dos outros scripts de dados).
 *   - --aplicar exige TAREFAS_RESPONSAVEIS_CONFIRM=sim.
 *   - Recusa se a migration da fatia 2 (`20261130200000_tarefas_padrao_campo`) ainda não estiver no banco.
 *   - Idempotente: rodar de novo não copia nada.
 *
 * Exit: 0 ok · 1 falha técnica · 2 uso incorreto · 3 recusado (nada gravado)
 */

import { PrismaClient } from '@prisma/client';

import { aplicarResponsaveis, planejarResponsaveis, tabelaNovaExiste } from './tarefasResponsaveisDadosLib.mjs';

const NOME = 'tarefas-responsaveis-dados';
const args = process.argv.slice(2);
const uso = (msg) => {
  console.error(`${NOME}: ${msg}`);
  process.exit(2);
};
const recusar = (msg) => {
  console.error(`${NOME}: RECUSADO — ${msg}; nada gravado`);
  process.exit(3);
};

for (const a of args) if (a !== '--aplicar') uso(`argumento desconhecido: ${a}`);
const aplicar = args.includes('--aplicar');
const url = process.env.TAREFAS_RESPONSAVEIS_DATABASE_URL;
if (!url) uso('TAREFAS_RESPONSAVEIS_DATABASE_URL ausente');
if (aplicar && process.env.TAREFAS_RESPONSAVEIS_CONFIRM !== 'sim') uso('--aplicar exige TAREFAS_RESPONSAVEIS_CONFIRM=sim');

let host;
try {
  host = new URL(url).hostname;
} catch {
  uso('TAREFAS_RESPONSAVEIS_DATABASE_URL inválida');
}
const local = ['localhost', '127.0.0.1', '::1'].includes(String(host));

const prisma = new PrismaClient({ datasources: { db: { url } } });
try {
  if (!local) {
    const esperado = process.env.TAREFAS_RESPONSAVEIS_EXPECTED_SYSTEM_IDENTIFIER;
    if (!esperado) uso('alvo remoto exige TAREFAS_RESPONSAVEIS_EXPECTED_SYSTEM_IDENTIFIER');
    const [{ sid }] = await prisma.$queryRaw`SELECT system_identifier::text AS sid FROM pg_control_system()`;
    if (sid !== esperado) recusar('system_identifier do alvo não confere');
  }
  if (!(await tabelaNovaExiste(prisma))) recusar('a tabela TarefaResponsavel não existe (aplique antes a migration 20261130200000_tarefas_padrao_campo)');

  const plano = await planejarResponsaveis(prisma);
  const { itens, ...totais } = plano;
  console.log(JSON.stringify({ modo: aplicar ? 'APLICACAO' : 'SIMULACAO', ...totais }, null, 2));
  if (aplicar) {
    const r = await aplicarResponsaveis(prisma, itens);
    console.log(JSON.stringify({ modo: 'APLICADO', ...r }, null, 2));
  } else {
    console.error(`${NOME}: simulação apenas (nada gravado). Para gravar: TAREFAS_RESPONSAVEIS_CONFIRM=sim … --aplicar`);
  }
} catch (e) {
  console.error(`${NOME}: FALHA TÉCNICA (${e?.code ?? e?.name ?? 'erro'})`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
