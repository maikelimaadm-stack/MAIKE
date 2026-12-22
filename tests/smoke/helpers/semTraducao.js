/**
 * D-PROD-712 — o código como era antes de `t()`: a frase em português no lugar da chamada. Serve aos testes que leem o
 * arquivo da tela para conferir a composição; o texto que aparece é conferido nos testes que desenham.
 * @param {string} codigo @param {'"'|"'"} [aspas] as aspas que o arquivo usava nos textos; sem isso, as do import
 */
export function semTraducao(codigo, aspas) {
  const importa = /^import \{[^}]*\btn?\b[^}]*\} from (["'])[^"']*i18n(?:\/estado\.js)?\1;?\n/m.exec(codigo);
  if (!importa) return codigo;
  const q = aspas ?? importa[1];
  const TEXTO = String.raw`"((?:[^"\\]|\\.)*)"`;
  const CHAMADA = String.raw`\bt\("[a-z]+\.[A-Za-z0-9]+", ${TEXTO}\)`;
  /** @param {string} s */
  const cru = (s) => JSON.parse(`"${s}"`);
  /** @param {string} s */
  const entreAspas = (s) => (q === '"' ? `"${s}"` : `'${cru(s).replace(/'/g, "\\'")}'`);
  return codigo
    .replace(importa[0], "")
    .replace(new RegExp(String.raw`get ([\w$]+|\[[^\]]+\])\(\) \{ return ${CHAMADA}; \}`, "g"), (_, nome, s) => `${nome}: ${entreAspas(s)}`)
    .replace(new RegExp(String.raw`=\{${CHAMADA}\}`, "g"), (_, s) => `="${cru(s)}"`)
    .replace(new RegExp(String.raw`(?<![$\w(,:?&|] ?)\{${CHAMADA}\}`, "g"), (_, s) => cru(s))
    .replace(new RegExp(CHAMADA, "g"), (_, s) => entreAspas(s));
}
