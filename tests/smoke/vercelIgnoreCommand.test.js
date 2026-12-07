/**
 * O "pular build" da Vercel (ignoreCommand) dos dois projetos: o site (raiz) e o admin.
 *
 * A Vercel lê a saída do comando assim: 0 = pula o build; 1 = faz o build. Qualquer
 * outro código vira deploy com FALHA. Foi o que aconteceu no admin no merge da PR #548:
 * o último deploy bom não estava no clone, o `git diff` saiu com 128 ("bad object")
 * e o deploy falhou. A regra é falha aberta para publicar: na dúvida, faz o build.
 *
 * Cada cenário roda o comando de verdade, com `sh`, num repositório git temporário.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const SITE = JSON.parse(readFileSync('vercel.json', 'utf8')).ignoreCommand;
const ADMIN = JSON.parse(readFileSync('apps/admin/vercel.json', 'utf8')).ignoreCommand;

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'teste',
  GIT_AUTHOR_EMAIL: 'teste@exemplo.invalid',
  GIT_COMMITTER_NAME: 'teste',
  GIT_COMMITTER_EMAIL: 'teste@exemplo.invalid',
};

let raiz;
const git = (...args) => execFileSync('git', args, { cwd: raiz, env: GIT_ENV }).toString().trim();
const grava = (arquivo, texto) => {
  const caminho = join(raiz, arquivo);
  mkdirSync(join(caminho, '..'), { recursive: true });
  writeFileSync(caminho, texto);
};
const commit = (msg) => {
  git('add', '-A');
  git('commit', '-q', '-m', msg);
  return git('rev-parse', 'HEAD');
};

/** Roda o ignoreCommand em `pasta` (relativa à raiz do repositório) e devolve o código de saída. */
function roda(comando, pasta, ref, anterior) {
  const env = { ...GIT_ENV, VERCEL_GIT_COMMIT_REF: ref };
  if (anterior === undefined) delete env.VERCEL_GIT_PREVIOUS_SHA;
  else env.VERCEL_GIT_PREVIOUS_SHA = anterior;
  return spawnSync('sh', ['-c', comando], { cwd: join(raiz, pasta), env }).status;
}

const AUSENTE = 'bd9fc99b65d65e71260af38af1871d0af0bba2b7';
let base;

beforeAll(() => {
  raiz = mkdtempSync(join(tmpdir(), 'vercel-ignore-'));
  git('init', '-q', '-b', 'main');
  grava('package.json', '{}\n');
  grava('package-lock.json', '{}\n');
  grava('src/a.js', 'export const a = 1;\n');
  grava('apps/admin/src/b.js', 'export const b = 1;\n');
  grava('docs/nota.txt', 'x\n');
  base = commit('base');
});

afterAll(() => {
  if (raiz) rmSync(raiz, { recursive: true, force: true });
});

describe.each([
  ['site (vercel.json)', () => SITE, '.'],
  ['admin (apps/admin/vercel.json)', () => ADMIN, 'apps/admin'],
])('ignoreCommand do %s', (_nome, comando, pasta) => {
  it('VI0 cabe no limite da Vercel (256 caracteres; acima disso o deploy é recusado)', () => {
    expect(comando().length).toBeLessThanOrEqual(256);
  });

  it('VI1 fora da main: pula (0)', () => {
    expect(roda(comando(), pasta, 'claude/qualquer', base)).toBe(0);
  });

  it('VI2 main sem o SHA do último deploy: faz o build (1)', () => {
    expect(roda(comando(), pasta, 'main', undefined)).toBe(1);
    expect(roda(comando(), pasta, 'main', '')).toBe(1);
  });

  it('VI3 main com o SHA fora do clone: faz o build (1), nunca falha', () => {
    expect(roda(comando(), pasta, 'main', AUSENTE)).toBe(1);
  });

  it('VI4 main sem mudança desde o último deploy: pula (0)', () => {
    expect(roda(comando(), pasta, 'main', git('rev-parse', 'HEAD'))).toBe(0);
  });
});

describe('o que conta como mudança', () => {
  it('VI5 só documentação: os dois pulam', () => {
    const antes = git('rev-parse', 'HEAD');
    grava('docs/nota.txt', 'x2\n');
    commit('so-documentacao');
    expect(roda(SITE, '.', 'main', antes)).toBe(0);
    expect(roda(ADMIN, 'apps/admin', 'main', antes)).toBe(0);
  });

  it('VI6 código do site: o site faz o build, o admin pula', () => {
    const antes = git('rev-parse', 'HEAD');
    grava('src/a.js', 'export const a = 2;\n');
    commit('site');
    expect(roda(SITE, '.', 'main', antes)).toBe(1);
    expect(roda(ADMIN, 'apps/admin', 'main', antes)).toBe(0);
  });

  it('VI7 código do admin: os dois fazem o build', () => {
    const antes = git('rev-parse', 'HEAD');
    grava('apps/admin/src/b.js', 'export const b = 2;\n');
    commit('admin');
    expect(roda(SITE, '.', 'main', antes)).toBe(1);
    expect(roda(ADMIN, 'apps/admin', 'main', antes)).toBe(1);
  });

  it('VI8 dependências da raiz: os dois fazem o build', () => {
    const antes = git('rev-parse', 'HEAD');
    grava('package-lock.json', '{"v":2}\n');
    commit('deps');
    expect(roda(SITE, '.', 'main', antes)).toBe(1);
    expect(roda(ADMIN, 'apps/admin', 'main', antes)).toBe(1);
  });
});
