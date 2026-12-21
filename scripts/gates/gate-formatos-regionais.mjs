#!/usr/bin/env node
/**
 * Gate: formatação regional num lugar só (D-PROD-710). Catraca, não faxina: conta em `src/` as formas fixas de número,
 * moeda, data e fuso FORA das camadas responsáveis e reprova só quando o total de uma delas passa do limite de
 * `config/formatos-regionais.json`. O legado não gera aviso; código novo usa as camadas. O limite só desce.
 */
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { arquivosDeCodigo } from '../i18n/lib.mjs';

export const CONFIG = 'config/formatos-regionais.json';

/** @type {Record<string, { padrao: RegExp, uso: string }>} */
export const FORMAS = {
  'locale-fixo': { padrao: /["'`](?:pt-BR|en-US|es-ES)["'`]/g, uso: 'os formatadores de src/lib/regional' },
  'moeda-fixa': { padrao: /R\$|["'`]BRL["'`]/g, uso: 'formatarDinheiro de src/lib/regional (a moeda é da empresa)' },
  'fuso-fixo': { padrao: /["'`]America\/[A-Za-z_]+["'`]/g, uso: 'o fuso da fazenda (src/lib/diaCivil.js)' },
  'formato-solto': { padrao: /\.toLocale(?:Date|Time)?String\(/g, uso: 'os formatadores de src/lib/regional' },
};

/** Tira comentários, para a explicação do código não contar. @param {string} c */
const semComentarios = (c) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'`])\/\/.*$/gm, '$1');

/** @param {string} raiz @param {string[]} camadas */
export function contar(raiz, camadas) {
  /** @type {Record<string, number>} */
  const total = Object.fromEntries(Object.keys(FORMAS).map((k) => [k, 0]));
  /** @type {Record<string, Record<string, number>>} */
  const porArquivo = Object.fromEntries(Object.keys(FORMAS).map((k) => [k, {}]));
  for (const abs of arquivosDeCodigo(join(raiz, 'src'))) {
    const rel = relative(raiz, abs).replaceAll('\\', '/');
    if (camadas.some((c) => rel === c || (c.endsWith('/') && rel.startsWith(c)))) continue;
    const codigo = semComentarios(readFileSync(abs, 'utf8'));
    for (const [nome, { padrao }] of Object.entries(FORMAS)) {
      const n = codigo.match(padrao)?.length ?? 0;
      if (n) {
        total[nome] += n;
        porArquivo[nome][rel] = n;
      }
    }
  }
  return { total, porArquivo };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const raiz = process.env.FORMATOS_ROOT || process.cwd();
  const { camadas, limites } = JSON.parse(readFileSync(join(raiz, CONFIG), 'utf8'));
  const { total, porArquivo } = contar(raiz, camadas);
  if (process.argv.includes('--detalhe')) console.log(JSON.stringify(porArquivo, null, 1));
  const passou = Object.keys(FORMAS).filter((k) => total[k] > (limites[k] ?? 0));
  if (passou.length) {
    for (const k of passou) console.error(`[FORMATO-${k.toUpperCase()}] ${total[k]} usos fora da camada (limite ${limites[k] ?? 0}). Use ${FORMAS[k].uso}.`);
    console.error('Veja onde: node scripts/gates/gate-formatos-regionais.mjs --detalhe');
    process.exit(1);
  }
  const folga = Object.keys(FORMAS).filter((k) => total[k] < limites[k] - 15);
  console.log(`gate:formatos-regionais OK — ${Object.entries(total).map(([k, n]) => `${k} ${n}/${limites[k]}`).join(', ')}${folga.length ? `; baixe o limite de ${folga.join(', ')} em ${CONFIG}` : ''}`);
}
