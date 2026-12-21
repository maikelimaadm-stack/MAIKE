#!/usr/bin/env node
/**
 * D-PROD-710 — `npm run i18n:extrair`: regrava o catálogo pt-BR a partir do código, tira dos outros idiomas o que o
 * código não usa mais e lista o que falta traduzir. Não inventa tradução.
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IDIOMAS_TRADUZIDOS, PASTA_CATALOGOS, conferirIdioma, extrairCatalogo, lerCatalogo } from './lib.mjs';
import { textosDeRegistro } from './registros.mjs';

const raiz = process.cwd();
const { catalogo, falhas } = extrairCatalogo(raiz, await textosDeRegistro(raiz));
if (falhas.length) {
  console.error(falhas.join('\n'));
  process.exit(1);
}

/** @param {string} idioma @param {Record<string, Record<string, string>>} dados */
function gravar(idioma, dados) {
  const pasta = join(raiz, PASTA_CATALOGOS, idioma);
  mkdirSync(pasta, { recursive: true });
  for (const n of readdirSync(pasta)) if (n.endsWith('.json') && !dados[n.slice(0, -5)]) rmSync(join(pasta, n));
  for (const [dominio, textos] of Object.entries(dados)) writeFileSync(join(pasta, `${dominio}.json`), `${JSON.stringify(textos, null, 2)}\n`);
}

gravar('pt-BR', catalogo);
let faltando = 0;
for (const idioma of IDIOMAS_TRADUZIDOS) {
  const atual = lerCatalogo(raiz, idioma);
  /** @type {Record<string, Record<string, string>>} */
  const limpo = {};
  for (const [dominio, textos] of Object.entries(catalogo)) {
    const pares = Object.keys(textos).flatMap((c) => {
      const extras = c.endsWith('_other') ? Object.keys(atual[dominio] ?? {}).filter((k) => /_(zero|two|few|many)$/.test(k) && k.replace(/_\w+$/, '') === c.slice(0, -6)) : [];
      return [c, ...extras].filter((k) => atual[dominio]?.[k]).map((k) => [k, atual[dominio][k]]);
    });
    if (pares.length) limpo[dominio] = Object.fromEntries(pares);
  }
  gravar(idioma, limpo);
  const falta = conferirIdioma(catalogo, limpo, idioma);
  faltando += falta.length;
  if (falta.length) console.log(falta.join('\n'));
  const linhas = Object.keys(limpo).map((d, i) => `import d${i} from "./${idioma}/${d}.json";`);
  const mapa = Object.keys(limpo).map((d, i) => `  ${d}: d${i},`);
  writeFileSync(
    join(raiz, PASTA_CATALOGOS, `${idioma}.js`),
    `// Gerado por \`npm run i18n:extrair\` (D-PROD-710). Não edite: as traduções ficam nos JSON.\n${linhas.join('\n')}\n\nexport default {\n${mapa.join('\n')}\n};\n`,
  );
}
const total = Object.values(catalogo).reduce((n, x) => n + Object.keys(x).length, 0);
console.log(`i18n:extrair — ${total} textos em ${Object.keys(catalogo).length} domínios; ${faltando} tradução(ões) faltando.`);
