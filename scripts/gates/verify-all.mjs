#!/usr/bin/env node
/**
 * Executa toda a cadeia de verificação, na ordem: contratos baratos primeiro,
 * build por último.
 *
 * Nenhuma etapa tem o exit code ignorado ou convertido em sucesso.
 * Qualquer falha encerra o processo com 1.
 */

import { spawnSync } from 'node:child_process';

const npm = (script, env) => ({
  cmd: 'npm',
  args: ['run', '--silent', script],
  label: `npm run ${script}`,
  env,
});

const ETAPAS = [
  ['test:gates', npm('test:gates')],
  ['governance-paths', npm('gate:governance-paths')],
  ['package-sync', npm('gate:package-sync')],
  ['product-scope', npm('gate:product-scope')],
  ['api-boundary', npm('gate:api-boundary')],
  // Logo depois da fronteira da Base44, porque verifica a fronteira gêmea: o
  // transporte nativo criado na P4.0. As duas respondem à mesma pergunta —
  // quem tem permissão de falar com o mundo lá fora — e ler uma ao lado da
  // outra é como se percebe que uma abriu uma porta que a outra fechou.
  ['native-api', npm('gate:native-api')],
  // Logo depois do transporte nativo, porque é a primeira capacidade que passa
  // por ele. `gate:native-api` prova que existe um caminho até o backend
  // próprio; este prova que Setor usa esse caminho e nenhum outro — e que a
  // Base44 não voltou a ser origem, destino ou fallback do dado dele.
  ['setor-native', npm('gate:setor-native')],
  ['marca-native', npm('gate:marca-native')],
  ['unidade-medida-native', npm('gate:unidade-medida-native')],
  ['tarefa-cadastro-native', npm('gate:tarefa-cadastro-native')],
  ['lote-native', npm('gate:lote-native')],
  ['lancamento-tarefa-native', npm('gate:lancamento-tarefa-native')],
  ['p52-cadastros-estoque-native', npm('gate:p52-cadastros-estoque-native')],
  ['p54-base44-exit', npm('gate:p54-base44-exit')],
  ['p55-base44-exit-final', npm('gate:p55-base44-exit-final')],
  // Logo depois, porque depende do que ele garante: a FK composta de
  // `AreaPastagem` só é tenant-aware se `Setor` mantiver o
  // `@@unique([cliente_id, id])` que `gate:setor-native` cobra.
  ['area-pastagem-native', npm('gate:area-pastagem-native')],
  ['map-geography-native', npm('gate:map-geography-native')],
  ['usuario-admin', npm('gate:usuario-admin')],
  ['source-closure', npm('gate:source-closure')],
  ['import-integrity', npm('gate:import-integrity')],
  // D-PROD-70: MAIKE Admin e SPA dos clientes sem ponte de código, API ou credencial.
  ['admin-isolation', npm('gate:admin-isolation')],
  ['no-secrets', npm('gate:no-secrets')],
  // R13 (D-PROD-393): nenhum nome de outro aplicativo ou empresa de software.
  ['sem-referencias-externas', npm('gate:sem-referencias-externas')],
  // R14 (D-PROD-445): o que vale no app vale no site; só o que é do aparelho pergunta pela plataforma.
  ['paridade-app-site', npm('gate:paridade-app-site')],
  // D-PROD-710: catálogos de idioma completos e formatação regional só na camada própria.
  ['i18n', npm('gate:i18n')],
  ['formatos-regionais', npm('gate:formatos-regionais')],
  // D-PROD-704: nenhum import em roda além dos que já existiam.
  ['ciclos', npm('gate:ciclos')],
  // D-PROD-704: nenhum arquivo do backend sem uso (o par de source-closure, que só olha src/).
  ['backend-alcance', npm('gate:backend-alcance')],
  // D-PROD-734: o módulo de automações, relatórios e Studio só fala com o MAIKE pela porta.
  ['fronteira-plataforma', npm('gate:fronteira-plataforma')],
  // G4: regras CSS exatamente repetidas só podem diminuir.
  ['css-repetido', npm('gate:css-repetido')],
  // D-PROD-690: a contagem de !important só pode diminuir.
  ['css-importante', npm('gate:css-importante')],
  ['base44', npm('gate:base44')],
  ['modelobase1-pecuario', npm('gate:modelobase1-pecuario')],
  ['motorbase1-independence', npm('gate:motorbase1-independence')],
  ['tenancy', npm('gate:tenancy')],
  ['rebanho-ssot', npm('gate:rebanho-ssot')],
  ['indices', npm('gate:indices')],
  // Depois dos gates de schema e antes de qualquer coisa que toque banco: ele
  // verifica o **caminho** pelo qual a migration chega ao banco, não o schema
  // em si. Vem antes de `test:backend` de propósito — é esse mesmo caminho que
  // o runner de teste passa a exercitar logo em seguida, e se a barreira
  // estiver quebrada é melhor saber antes de subir PostgreSQL (D-PROD-28).
  ['deploy-migrations', npm('gate:deploy-migrations')],
  // Depois da barreira de deploy: a migration P8 de REVOKE/RLS precisa existir
  // e não pode degradar para FORCE nem política aberta de Data API (D-PROD-56).
  ['supabase-public-grants', npm('gate:supabase-public-grants')],
  ['prisma:generate', npm('prisma:generate')],
  // D-PROD-603: precisa do cliente do Prisma gerado (lê os metadados das entidades); não usa banco.
  ['descoberta-sistema', npm('gate:descoberta-sistema')],
  ['types', npm('gate:types')],
  ['typecheck:backend', npm('typecheck:backend')],
  ['lint', npm('lint')],
  ['test:backend', npm('test:backend')],
  ['test:smoke', npm('test:smoke')],
  // O build roda com NODE_ENV fixado em `production`, e não com o que estiver
  // no ambiente. Build de produção medido sob outro NODE_ENV não é o artefato
  // que vai a produção: React e várias bibliotecas trocam para o bundle de
  // desenvolvimento, e a medição infla ~1 MB sem que uma linha de código tenha
  // mudado. Foi exatamente o que aconteceu na primeira versão da P3, quando o
  // workflow passou a definir `NODE_ENV: test` no nível do job.
  ['build', npm('build', { NODE_ENV: 'production' })],
  // D-PROD-704: precisa do build pronto.
  ['tamanho-do-app', npm('gate:tamanho-do-app')],
  // Build separado do MAIKE Admin (D-PROD-70); o gate de isolamento roda de novo
  // para inspecionar os dois bundles recém-gerados.
  ['build:admin', npm('build:admin', { NODE_ENV: 'production' })],
  ['admin-isolation:bundles', npm('gate:admin-isolation')],
];

/**
 * MAIKE-CI-PARALELO-PR02: `--pular=a,b` deixa de fora etapas que a CI roda em
 * jobs paralelos próprios (test:backend e test:smoke, em shards). Só aceita
 * nomes que existem; sem o argumento, roda a cadeia inteira, como sempre.
 */
const argPular = process.argv.slice(2).find((a) => a.startsWith('--pular='));
const extras = process.argv.slice(2).filter((a) => !a.startsWith('--pular='));
if (extras.length > 0) {
  console.error(`verify:all — argumento desconhecido: ${extras.join(' ')}`);
  process.exit(1);
}
const PULAR = new Set(argPular ? argPular.slice('--pular='.length).split(',').filter(Boolean) : []);
const NOMES = new Set(ETAPAS.map(([nome]) => nome));
const desconhecidas = [...PULAR].filter((nome) => !NOMES.has(nome));
if (desconhecidas.length > 0) {
  console.error(`verify:all — etapa inexistente em --pular: ${desconhecidas.join(', ')}`);
  process.exit(1);
}

const resultado = [];
let falhou = 0;

for (const [nome, { cmd, args, label, env }] of ETAPAS) {
  if (PULAR.has(nome)) {
    console.log(`\n${'='.repeat(70)}\nETAPA: ${nome} — PULADA (roda em job próprio da CI)\n${'='.repeat(70)}`);
    continue;
  }
  console.log(`\n${'='.repeat(70)}\nETAPA: ${nome}\n  $ ${label}\n${'='.repeat(70)}`);
  const inicio = process.hrtime.bigint();
  const r = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: env ? { ...process.env, ...env } : process.env,
  });
  const duracaoMs = Number((process.hrtime.bigint() - inicio) / 1000000n);

  const status = r.status === null ? 1 : r.status;
  const ok = status === 0;
  resultado.push({ nome, ok, status, duracaoMs, label });
  if (!ok) falhou += 1;
}

const pad = (s, n) => String(s).padEnd(n);
const padLeft = (s, n) => String(s).padStart(n);

console.log(`\n${'='.repeat(70)}\nRESUMO\n${'='.repeat(70)}`);
console.log(`  ${pad('ETAPA', 20)} ${pad('RESULTADO', 10)} ${padLeft('EXIT', 5)} ${padLeft('DURAÇÃO', 10)}  COMANDO`);
for (const r of resultado) {
  const tempo = r.duracaoMs >= 1000 ? `${(r.duracaoMs / 1000).toFixed(1)}s` : `${r.duracaoMs}ms`;
  console.log(
    `  ${pad(r.nome, 20)} ${pad(r.ok ? 'PASS' : 'FAIL', 10)} ${padLeft(r.status, 5)} ${padLeft(tempo, 10)}  ${r.label}`
  );
}

const total = resultado.reduce((soma, r) => soma + r.duracaoMs, 0);
console.log(`\n  Total: ${(total / 1000).toFixed(1)}s`);
if (PULAR.size > 0) console.log(`  Puladas (rodam em outro job): ${[...PULAR].join(', ')}`);
console.log(`\n${falhou === 0 ? 'TODAS AS ETAPAS PASSARAM' : `${falhou} ETAPA(S) FALHARAM`}\n`);

process.exit(falhou === 0 ? 0 : 1);
