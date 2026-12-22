#!/usr/bin/env node
/**
 * Gate: catálogos de idioma (D-PROD-710). Reprova:
 *  - `t()` com chave ou texto que não é fixo, com domínio desconhecido, ou no topo do arquivo;
 *  - a mesma chave com dois textos;
 *  - catálogo pt-BR diferente do código (`npm run i18n:extrair` regrava);
 *  - tradução ausente, sobrando ou com variáveis diferentes em en-US e es-419.
 */
import { IDIOMAS_TRADUZIDOS, conferirIdioma, extrairCatalogo, lerCatalogo } from '../i18n/lib.mjs';
import { textosDeRegistro } from '../i18n/registros.mjs';

const raiz = process.env.I18N_ROOT || process.cwd();
const { catalogo, falhas } = extrairCatalogo(raiz, process.env.I18N_ROOT ? {} : await textosDeRegistro(raiz));
if (JSON.stringify(ordenar(lerCatalogo(raiz, 'pt-BR'))) !== JSON.stringify(ordenar(catalogo))) {
  falhas.push('pt-BR: o catálogo não bate com o código; rode "npm run i18n:extrair" e traduza o que ele listar');
}
for (const idioma of IDIOMAS_TRADUZIDOS) falhas.push(...conferirIdioma(catalogo, lerCatalogo(raiz, idioma), idioma));

/** @param {Record<string, Record<string, string>>} c */
function ordenar(c) {
  return Object.keys(c).sort().map((d) => [d, Object.entries(c[d]).sort(([a], [b]) => (a < b ? -1 : 1))]);
}

if (falhas.length) {
  console.error(`gate:i18n — ${falhas.length} falha(s)\n  ${falhas.slice(0, 60).join('\n  ')}${falhas.length > 60 ? '\n  …' : ''}`);
  process.exit(1);
}
const total = Object.values(catalogo).reduce((n, x) => n + Object.keys(x).length, 0);
console.log(`gate:i18n OK — ${total} textos, ${IDIOMAS_TRADUZIDOS.length} idiomas completos`);
