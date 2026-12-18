/**
 * Teste-guarda: em src/ só o adaptador `src/lib/nativo/localizacaoNativa.js` pode tocar em `navigator.geolocation`.
 * Todo o resto usa `localizacaoNativa` / `localizacaoDisponivel`, para o iPhone não mostrar o pedido com "localhost".
 *
 * Exceção fechada: `src/lib/maplibre/gpsCapture.js` tem helpers com `navigator.geolocation` como valor padrão.
 * Hoje só os testes os usam (nenhum código de src chama esses helpers). Se algum código de src passar a usá-los,
 * esse arquivo deve ser trocado por `localizacaoNativa` e sai desta lista.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

// Os testes rodam a partir da raiz do repositório (como os outros testes de guarda).
const RAIZ_REPO = resolve('.');
const RAIZ_SRC = join(RAIZ_REPO, 'src');

const PERMITIDOS = new Set([
  'src/lib/nativo/localizacaoNativa.js',
  // Exceção documentada acima (só testes usam estes helpers).
  'src/lib/maplibre/gpsCapture.js',
]);

/** `navigator.geolocation` e `navigator["geolocation"]`, com espaços. */
const USO_DIRETO = /navigator\s*(?:\.\s*geolocation\b|\[\s*['"`]geolocation['"`]\s*\])/;

/** @param {string} dir @returns {string[]} */
const listarFontes = (dir) => {
  const achados = [];
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) {
      achados.push(...listarFontes(caminho));
    } else if (/\.(js|jsx|ts|tsx)$/.test(nome)) {
      achados.push(caminho);
    }
  }
  return achados;
};

describe('localização — teste-guarda do navigator.geolocation', () => {
  it('nenhum uso de navigator.geolocation em src/ fora do adaptador (e da exceção documentada)', () => {
    const infratores = listarFontes(RAIZ_SRC)
      .map((arquivo) => ({ arquivo: relative(RAIZ_REPO, arquivo).split(sep).join('/'), texto: readFileSync(arquivo, 'utf8') }))
      .filter(({ arquivo, texto }) => !PERMITIDOS.has(arquivo) && USO_DIRETO.test(texto))
      .map(({ arquivo }) => arquivo);
    expect(infratores).toEqual([]);
  });

  it('o adaptador continua sendo o único lugar que chama navigator.geolocation na web', () => {
    const texto = readFileSync(join(RAIZ_SRC, 'lib/nativo/localizacaoNativa.js'), 'utf8');
    expect(USO_DIRETO.test(texto)).toBe(true);
  });
});
