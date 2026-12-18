/**
 * iOS — o build de Release não pode carregar o debug.xcconfig (CAPACITOR_DEBUG = true).
 *
 * Guarda estática: lê ios/App/App.xcodeproj/project.pbxproj e separa os blocos
 * XCBuildConfiguration (de "isa = XCBuildConfiguration;" até a linha "name = X;").
 *  G1: nenhum bloco Release aponta para debug.xcconfig nem contém CAPACITOR_DEBUG.
 *  G2: os blocos Debug continuam apontando para debug.xcconfig (o debug não pode sumir).
 *  G3: existe pelo menos um bloco Debug e um Release.
 *  G4: ios/debug.xcconfig define CAPACITOR_DEBUG = true (premissa do teste).
 *  G5: o próprio parser acusa a regressão (texto sintético e cópia em memória do pbxproj real).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PBXPROJ = 'ios/App/App.xcodeproj/project.pbxproj';
const DEBUG_XCCONFIG = 'ios/debug.xcconfig';

/** Ids (24 hex) de referências de arquivo cujo nome é debug.xcconfig. */
export function idsDoDebugXcconfig(texto) {
  const ids = new Set();
  const re = /([0-9A-Fa-f]{24})\s*\/\*\s*debug\.xcconfig\s*\*\/\s*=\s*\{/g;
  let m;
  while ((m = re.exec(texto)) !== null) ids.add(m[1].toUpperCase());
  return ids;
}

/**
 * Separa os blocos XCBuildConfiguration: de "isa = XCBuildConfiguration;" até a
 * linha "name = X;". Devolve [{ nome, corpo, base }], onde `base` indica se o bloco
 * tem baseConfigurationReference apontando para debug.xcconfig.
 */
export function blocosDeConfiguracao(texto) {
  const ids = idsDoDebugXcconfig(texto);
  const re = /isa\s*=\s*XCBuildConfiguration\s*;([\s\S]*?)^\s*name\s*=\s*([A-Za-z0-9_]+)\s*;/gm;
  const blocos = [];
  let m;
  while ((m = re.exec(texto)) !== null) {
    const corpo = m[1];
    const nome = m[2];
    const base = /baseConfigurationReference\s*=\s*([0-9A-Fa-f]{24})?\s*(\/\*\s*([^*]*?)\s*\*\/)?/.exec(corpo);
    let apontaDebug = false;
    if (base) {
      const id = (base[1] || '').toUpperCase();
      const comentario = base[3] || '';
      apontaDebug = /^debug\.xcconfig$/.test(comentario) || (id !== '' && ids.has(id));
    }
    const temCapacitorDebug = /CAPACITOR_DEBUG\b/.test(corpo);
    blocos.push({ nome, corpo, base: apontaDebug, capacitorDebug: temCapacitorDebug });
  }
  return blocos;
}

/** Lista de violações de "Release sem debug" para um texto de pbxproj. Vazia = ok. */
export function violacoesDeRelease(texto) {
  const erros = [];
  for (const b of blocosDeConfiguracao(texto)) {
    if (b.nome !== 'Release') continue;
    if (b.base) erros.push('Release com baseConfigurationReference para debug.xcconfig');
    if (b.capacitorDebug) erros.push('Release com CAPACITOR_DEBUG no buildSettings');
  }
  return erros;
}

const pbxproj = readFileSync(resolve(PBXPROJ), 'utf8');
const blocos = blocosDeConfiguracao(pbxproj);

describe('iOS — Release sem CAPACITOR_DEBUG', () => {
  it('G1: nenhum bloco Release aponta para debug.xcconfig nem contém CAPACITOR_DEBUG', () => {
    expect(violacoesDeRelease(pbxproj)).toEqual([]);
  });

  it('G2: os blocos Debug continuam com baseConfigurationReference para debug.xcconfig', () => {
    const debugs = blocos.filter((b) => b.nome === 'Debug');
    expect(debugs.length).toBeGreaterThan(0);
    for (const b of debugs) expect(b.base).toBe(true);
  });

  it('G3: existe pelo menos um bloco Debug e um Release', () => {
    expect(blocos.some((b) => b.nome === 'Debug')).toBe(true);
    expect(blocos.some((b) => b.nome === 'Release')).toBe(true);
  });

  it('G4: ios/debug.xcconfig define CAPACITOR_DEBUG = true', () => {
    const xc = readFileSync(resolve(DEBUG_XCCONFIG), 'utf8');
    expect(xc).toMatch(/^\s*CAPACITOR_DEBUG\s*=\s*true\s*$/m);
  });

  it('G5: o parser acusa a regressão (texto sintético e cópia em memória do pbxproj real)', () => {
    const sintetico = [
      '/* Begin XCBuildConfiguration section */',
      '\t\t0AAAAAAAAAAAAAAAAAAAAAAA /* Debug */ = {',
      '\t\t\tisa = XCBuildConfiguration;',
      '\t\t\tbaseConfigurationReference = 958DCC722DB07C7200EA8C5F /* debug.xcconfig */;',
      '\t\t\tbuildSettings = {',
      '\t\t\t};',
      '\t\t\tname = Debug;',
      '\t\t};',
      '\t\t0BBBBBBBBBBBBBBBBBBBBBBB /* Release */ = {',
      '\t\t\tisa = XCBuildConfiguration;',
      '\t\t\tbaseConfigurationReference = 958DCC722DB07C7200EA8C5F /* debug.xcconfig */;',
      '\t\t\tbuildSettings = {',
      '\t\t\t};',
      '\t\t\tname = Release;',
      '\t\t};',
      '/* End XCBuildConfiguration section */',
    ].join('\n');
    expect(violacoesDeRelease(sintetico)).toContain('Release com baseConfigurationReference para debug.xcconfig');

    const comCapacitor = [
      '\t\t0CCCCCCCCCCCCCCCCCCCCCCC /* Release */ = {',
      '\t\t\tisa = XCBuildConfiguration;',
      '\t\t\tbuildSettings = {',
      '\t\t\t\tCAPACITOR_DEBUG = true;',
      '\t\t\t};',
      '\t\t\tname = Release;',
      '\t\t};',
    ].join('\n');
    expect(violacoesDeRelease(comCapacitor)).toContain('Release com CAPACITOR_DEBUG no buildSettings');

    // Cópia em memória do pbxproj real: injeta a referência no primeiro bloco Release.
    const refId = /([0-9A-Fa-f]{24})\s*\/\*\s*debug\.xcconfig\s*\*\/\s*=\s*\{/.exec(pbxproj)[1];
    const mutado = pbxproj.replace(
      /(\/\*\s*Release\s*\*\/\s*=\s*\{\s*isa\s*=\s*XCBuildConfiguration\s*;)/,
      (cabeca) => `${cabeca}\n\t\t\tbaseConfigurationReference = ${refId} /* debug.xcconfig */;`,
    );
    expect(mutado).not.toBe(pbxproj);
    expect(violacoesDeRelease(mutado)).not.toEqual([]);
  });
});
