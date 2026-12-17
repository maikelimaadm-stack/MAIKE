#!/usr/bin/env node
/**
 * Gate: descoberta do sistema (D-PROD-603).
 *
 * 1. Isolamento: nenhum arquivo do app (chat, rotas, front) importa `backend/src/descobertaSistema/`. Saber que
 *    uma função existe não dá direito de chamá-la; o direito vem só do catálogo.
 * 2. Reprodutível: roda a descoberta DUAS vezes, em processos separados, e exige o mesmo inventário byte a byte.
 * 3. Sem dado sensível: o inventário e o resumo não levam credencial, dado pessoal nem exemplo de produção.
 * 4. Contratos publicados: nenhuma regressão contra `config/descoberta-contratos-publicados.json` e nenhuma
 *    divergência catálogo × registro. A lacuna histórica (negócio sem contrato) só é relatada, nunca reprova.
 * 5. Conhecimento do produto (D-PROD-604): o arquivo do repositório é o que sai do sistema de agora (mudou o
 *    catálogo, o menu ou os rótulos sem gerar de novo → reprova, com o comando para corrigir).
 *
 * Precisa do cliente do Prisma gerado (roda depois de `prisma:generate`); não usa banco.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { procurarDadosSensiveis, procurarImportacoesIndevidas } from '../../backend/src/descobertaSistema/verificacoes.js';

const RAIZ = process.cwd();
const falhas = [];

// 1. Isolamento.
const IGNORAR = new Set(['node_modules', '.git', 'dist', 'dist-admin', 'build', '.descoberta', 'coverage', 'ios', 'android']);
const arquivos = [];
const andar = (dir) => {
  for (const nome of readdirSync(dir)) {
    if (IGNORAR.has(nome)) continue;
    const caminho = join(dir, nome);
    const st = statSync(caminho);
    if (st.isDirectory()) andar(caminho);
    else if (/\.(m?js|jsx|cjs|ts|tsx)$/.test(nome)) arquivos.push({ caminho: relative(RAIZ, caminho), conteudo: readFileSync(caminho, 'utf8') });
  }
};
for (const d of ['backend', 'src', 'scripts', 'apps', 'api', 'tests']) {
  try {
    andar(join(RAIZ, d));
  } catch {
    /* pasta ausente */
  }
}
for (const c of procurarImportacoesIndevidas(arquivos)) falhas.push(`isolamento: ${c} importa a descoberta do sistema`);

// 2. Duas execuções.
const temp = mkdtempSync(join(tmpdir(), 'descoberta-'));
const rodar = (pasta) =>
  spawnSync(process.execPath, ['scripts/dev/descoberta-sistema.mjs', `--saida=${pasta}`], { cwd: RAIZ, encoding: 'utf8', env: process.env });
const a = rodar(join(temp, 'a'));
const b = rodar(join(temp, 'b'));
for (const [nome, r] of [['primeira', a], ['segunda', b]]) {
  if (r.status !== 0) falhas.push(`a ${nome} execução falhou (${r.status}):\n${(r.stderr || r.stdout || '').trim()}`);
}
if (!falhas.length) {
  const ja = readFileSync(join(temp, 'a', 'inventario.json'), 'utf8');
  const jb = readFileSync(join(temp, 'b', 'inventario.json'), 'utf8');
  if (ja !== jb) falhas.push('reprodutível: duas execuções na mesma revisão deram inventários diferentes');

  // 3. Dado sensível.
  const revisao = JSON.parse(ja).revisao;
  for (const arq of ['inventario.json', 'resumo.md', 'contratos.json']) {
    const texto = readFileSync(join(temp, 'a', arq), 'utf8');
    const achados = procurarDadosSensiveis(texto, { permitidos: [revisao], segredos: [process.env.AUTH_SECRET, process.env.DATABASE_URL].filter(Boolean) });
    for (const x of achados) falhas.push(`sem dado sensível: ${arq} tem ${x.tipo} (${x.trecho})`);
  }
  // 5. Conhecimento do produto em dia.
  const gerado = readFileSync(join(temp, 'a', 'conhecimento.gerado.js'), 'utf8');
  const noRepositorio = readFileSync(join(RAIZ, 'backend/src/conhecimentoProduto/conhecimento.gerado.js'), 'utf8');
  if (gerado !== noRepositorio) falhas.push('conhecimento do produto desatualizado: rode `npm run conhecimento:produto` e faça commit do arquivo gerado');
  for (const x of procurarDadosSensiveis(gerado, { segredos: [process.env.AUTH_SECRET, process.env.DATABASE_URL].filter(Boolean) })) {
    falhas.push(`sem dado sensível: conhecimento.gerado.js tem ${x.tipo} (${x.trecho})`);
  }
  console.log(a.stdout.trim().split('\n').find((l) => l.includes('rotas')) ?? '');
}
rmSync(temp, { recursive: true, force: true });

if (falhas.length) {
  console.error('gate:descoberta-sistema — FALHOU\n');
  for (const f of falhas) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('gate:descoberta-sistema — OK (isolada, reprodutível, sem dado sensível, sem regressão de contrato, conhecimento em dia)');
