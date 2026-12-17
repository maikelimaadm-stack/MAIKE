#!/usr/bin/env node
/**
 * Descoberta do sistema (D-PROD-603) — linha de comando local.
 *
 *   npm run descoberta:sistema                         gera .descoberta/{inventario.json,resumo.md,contratos.json}
 *   npm run descoberta:sistema -- --saida=<pasta>      gera noutra pasta
 *   npm run descoberta:sistema -- --comparar=<json>    compara com um inventário anterior (outra revisão)
 *   npm run descoberta:sistema -- --atualizar-base     regrava config/descoberta-contratos-publicados.json
 *   npm run conhecimento:produto                       regrava o conhecimento do produto (D-PROD-604)
 *
 * Lê o registro de rotas do app num processo isolado: sem banco, sem porta, sem handler, sem dado de cliente.
 * Os artefatos são derivados e determinísticos (sem data/hora); `.descoberta/` fica fora do git.
 * Sai com 1 se houver regressão de contrato publicado ou divergência catálogo × registro.
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const RAIZ = process.cwd();
const BASE = resolve(RAIZ, 'config/descoberta-contratos-publicados.json');
const args = process.argv.slice(2);
const valor = (nome) => args.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3);
const desconhecidos = args.filter((a) => !/^--(saida|comparar)=/.test(a) && a !== '--atualizar-base' && a !== '--conhecimento');
if (desconhecidos.length) {
  console.error(`descoberta:sistema — argumento desconhecido: ${desconhecidos.join(' ')}`);
  process.exit(2);
}

// O Fastify avisa sobre opção obsoleta via process.emitWarning; não é desta ferramenta.
process.removeAllListeners('warning');

const { coletarFontes } = await import('../../backend/src/descobertaSistema/coletaFontes.js');
const { montarInventario } = await import('../../backend/src/descobertaSistema/inventario.js');
const { contratosPublicados, regressoes, compararInventarios } = await import('../../backend/src/descobertaSistema/comparacao.js');
const { renderizarResumo } = await import('../../backend/src/descobertaSistema/resumo.js');

const inventario = montarInventario(await coletarFontes());
// Depois da coleta: ela prepara o ambiente do app antes de qualquer módulo do servidor carregar.
const { montarConhecimento, renderizarModulo } = await import('../../backend/src/conhecimentoProduto/montarConhecimento.js');
const { CATALOGO } = await import('../../backend/src/catalogoSistema/catalogoSistema.js');
const { TELAS } = await import('../../backend/src/shared/auth/autorizacaoTela.js');
const { DEFAULT_MENU } = await import('../../src/lib/menuConfig.js');
const ARQUIVO_CONHECIMENTO = resolve(RAIZ, 'backend/src/conhecimentoProduto/conhecimento.gerado.js');
const contratos = contratosPublicados(inventario);

if (args.includes('--atualizar-base')) {
  writeFileSync(BASE, `${JSON.stringify(contratos, null, 2)}\n`);
  console.log(`descoberta:sistema — base regravada: ${Object.keys(contratos.contratos).length} contratos publicados.`);
}

const base = existsSync(BASE) ? JSON.parse(readFileSync(BASE, 'utf8')) : { formato: 1, contratos: {} };
const reg = regressoes(base, contratos);
const anterior = valor('comparar');
const comparacao = anterior ? compararInventarios(JSON.parse(readFileSync(resolve(RAIZ, anterior), 'utf8')), inventario) : undefined;

const saida = resolve(RAIZ, valor('saida') ?? '.descoberta');
mkdirSync(saida, { recursive: true });
writeFileSync(resolve(saida, 'inventario.json'), `${JSON.stringify(inventario, null, 2)}\n`);
writeFileSync(resolve(saida, 'contratos.json'), `${JSON.stringify({ ...contratos, regressoes: reg }, null, 2)}\n`);
writeFileSync(resolve(saida, 'resumo.md'), renderizarResumo(inventario, { comparacao, regressoes: reg }));
if (comparacao) writeFileSync(resolve(saida, 'comparacao.json'), `${JSON.stringify(comparacao, null, 2)}\n`);

// D-PROD-604: o conhecimento do produto sai do inventário revisado (o gate compara com o arquivo do repositório).
const conhecimento = renderizarModulo(montarConhecimento({ catalogo: CATALOGO, inventario, menu: DEFAULT_MENU, telas: TELAS }));
writeFileSync(resolve(saida, 'conhecimento.gerado.js'), conhecimento);
if (args.includes('--conhecimento')) {
  writeFileSync(ARQUIVO_CONHECIMENTO, conhecimento);
  console.log('descoberta:sistema — conhecimento do produto regravado.');
}

const t = inventario.totais;
console.log(
  `descoberta:sistema — ${t.rotas} rotas, ${t.operacoes_de_rota} operações de rota, ${t.operacoes_catalogo} no catálogo ` +
    `(${t.operacoes_executaveis} executáveis), ${t.lacunas} lacunas, ${t.divergencias} divergências, ${reg.regressoes.length} regressões.`,
);
console.log(`  artefatos em ${saida}`);
if (reg.regressoes.length || t.divergencias) {
  for (const r of reg.regressoes) console.error(`  - regressão em ${r.operacao}: ${r.motivo}`);
  for (const d of inventario.divergencias) console.error(`  - divergência ${d.tipo} em ${d.alvo}: ${d.detalhe}`);
  process.exit(1);
}
