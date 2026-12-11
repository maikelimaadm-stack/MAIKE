/**
 * Build de loja (Apple, Google Play, Microsoft): a IA fica DESLIGADA na v1 e o canal é o oficial.
 * Nenhum arquivo de CI de loja pode ligar `VITE_ASSISTENTE_LIGADO` nem usar `VITE_CANAL_APP=teste`.
 * A única exceção é o workflow `app-teste` (canal de TESTE, nunca vai para loja). Ver docs/build-vars-lojas.md.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DIR = '.github/workflows';
const workflows = readdirSync(DIR)
  .filter((f) => /\.ya?ml$/.test(f) && f !== 'app-teste.yml')
  .map((f) => [`${DIR}/${f}`, readFileSync(`${DIR}/${f}`, 'utf8')]);
const arquivosDeLoja = [...workflows, ['codemagic.yaml', readFileSync('codemagic.yaml', 'utf8')]];

// linhas de definição (`VITE_X: valor`, `VITE_X=valor`), sem as de comentário
const definicoes = (texto, nome) =>
  texto
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'))
    .filter((l) => new RegExp(`\\b${nome}\\s*[:=]\\s*\\S`).test(l))
    // valor vazio ("" ou '') é o jeito de DESLIGAR, não conta
    .filter((l) => !new RegExp(`\\b${nome}\\s*[:=]\\s*(""|'')\\s*$`).test(l.trim()));

describe('variáveis de build de loja', () => {
  it.each(arquivosDeLoja)('%s: sem VITE_ASSISTENTE_LIGADO ligada, sem canal de teste', (_nome, texto) => {
    expect(definicoes(texto, 'VITE_ASSISTENTE_LIGADO')).toEqual([]);
    expect(definicoes(texto, 'VITE_CANAL_APP')).toEqual([]);
    expect(definicoes(texto, 'VITE_CANAL_TESTE_URL')).toEqual([]);
  });

  it('codemagic.yaml zera a IA e o canal antes do build do frontend do iPhone', () => {
    const cm = readFileSync('codemagic.yaml', 'utf8');
    const build = cm.indexOf('vite.js build');
    for (const v of ['VITE_ASSISTENTE_LIGADO', 'VITE_CANAL_APP', 'VITE_CANAL_TESTE_URL']) {
      const i = cm.indexOf(`export ${v}=""`);
      expect(i).toBeGreaterThan(-1);
      expect(i).toBeLessThan(build);
    }
  });

  it('o pacote do app (Vercel) zera a IA sempre e o canal de teste fora do canal de teste', () => {
    const pacote = readFileSync('scripts/app/pacote-atualizacao.mjs', 'utf8');
    expect(pacote).toMatch(/VITE_ASSISTENTE_LIGADO: ''/);
    expect(pacote).toMatch(/if \(!pacoteDeTeste\) \{[^}]*VITE_CANAL_APP = '';[^}]*VITE_CANAL_TESTE_URL = '';/s);
  });

  it('o AAB da Play (quando ativado em .github/workflows) fixa IA e canal vazios', () => {
    const caminhos = [`${DIR}/app-android-aab.yml`, 'docs/android-aab/app-android-aab.yml'].filter(existsSync);
    for (const c of caminhos) {
      const t = readFileSync(c, 'utf8');
      expect(t).toContain("VITE_ASSISTENTE_LIGADO: ''");
      expect(t).toContain("VITE_CANAL_APP: ''");
    }
  });
});
