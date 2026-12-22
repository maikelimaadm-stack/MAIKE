#!/usr/bin/env node
/**
 * D-PROD-710 — `npm run i18n:traduzir -- <arquivo.json>`: põe nos catálogos as traduções de um arquivo
 * `{ "dominio.chave": ["inglês", "espanhol"] }`. Depois rode `npm run i18n:extrair` para conferir.
 * `--faltando` escreve na saída o que falta, no formato `{ "dominio.chave": "texto em português" }`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IDIOMAS_TRADUZIDOS, PASTA_CATALOGOS, extrairCatalogo, lerCatalogo } from './lib.mjs';
import { textosDeRegistro } from './registros.mjs';

const raiz = process.cwd();
const arg = process.argv[2];
if (arg === '--faltando') {
  const { catalogo } = extrairCatalogo(raiz, await textosDeRegistro(raiz));
  const prontos = IDIOMAS_TRADUZIDOS.map((i) => lerCatalogo(raiz, i));
  /** @type {Record<string, string>} */
  const falta = {};
  for (const [d, textos] of Object.entries(catalogo)) for (const [c, v] of Object.entries(textos)) if (prontos.some((p) => !p[d]?.[c])) falta[`${d}.${c}`] = v;
  console.log(JSON.stringify(falta, null, 1));
} else {
  const novos = JSON.parse(readFileSync(arg, 'utf8'));
  IDIOMAS_TRADUZIDOS.forEach((idioma, i) => {
    /** @type {Record<string, Record<string, string>>} */
    const porDominio = {};
    for (const [chave, pares] of Object.entries(novos)) {
      const ponto = chave.indexOf('.');
      (porDominio[chave.slice(0, ponto)] ??= {})[chave.slice(ponto + 1)] = /** @type {any} */ (pares)[i];
    }
    const pasta = join(raiz, PASTA_CATALOGOS, idioma);
    mkdirSync(pasta, { recursive: true });
    for (const [d, textos] of Object.entries(porDominio)) {
      const arq = join(pasta, `${d}.json`);
      const atual = existsSync(arq) ? JSON.parse(readFileSync(arq, 'utf8')) : {};
      writeFileSync(arq, `${JSON.stringify({ ...atual, ...textos }, null, 2)}\n`);
    }
  });
}
