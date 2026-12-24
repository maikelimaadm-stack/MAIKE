import { defineConfig, devices } from '@playwright/test';

/**
 * Imagens de referência das telas (D-PROD-690). Só desenvolvimento e CI: nada daqui entra no site nem no app.
 *
 * As imagens valem para UM ambiente (o contêiner fixado em `.github/workflows/visual.yml`): letra e suavização mudam
 * de um computador para outro. Por isso quem compara e quem gera a referência é sempre a CI. Ver
 * `docs/engineering/TESTES-VISUAIS.md`.
 */
const PORTA = 4183;

const celular = { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
const tablet = { ...devices['Pixel 7'], viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1 };
const computador = { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 };

/** Confere medidas, sem imagem de referência (D-PROD-693): roda uma vez só, no projeto dela. */
const SEM_IMAGEM = '**/larguras.spec.mjs';

export default defineConfig({
  testDir: 'tests/visual',
  testMatch: '**/*.spec.mjs',
  outputDir: 'tests/visual/.resultados',
  snapshotPathTemplate: '{testDir}/referencias/{projectName}/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // Na CI uma imagem que falta reprova, em vez de nascer sozinha sem ninguém olhar.
  updateSnapshots: process.env.CI ? 'none' : 'missing',
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['html', { outputFolder: 'tests/visual/.relatorio', open: 'never' }]] : 'list',
  expect: {
    timeout: 15_000,
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', scale: 'css', threshold: 0.1, maxDiffPixels: 20 },
  },
  use: {
    baseURL: `http://127.0.0.1:${PORTA}`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    // O service worker do site só mostra a página "sem internet"; aqui ele só atrapalharia as respostas simuladas.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'celular-claro', use: celular, testIgnore: SEM_IMAGEM },
    { name: 'celular-escuro', use: celular, metadata: { tema: 'escuro' }, testIgnore: SEM_IMAGEM },
    { name: 'tablet-claro', use: tablet, testIgnore: ['**/componentes.spec.mjs', SEM_IMAGEM] },
    { name: 'larguras', use: tablet, testMatch: SEM_IMAGEM },
    { name: 'computador-claro', use: computador, testIgnore: SEM_IMAGEM },
    { name: 'computador-escuro', use: computador, metadata: { tema: 'escuro' }, testIgnore: SEM_IMAGEM },
  ],
  webServer: {
    // O laboratório de componentes só entra no build com as duas variáveis (scripts/vite/designLabBuild.mjs).
    // O MAK IA vai ligado como no site; o botão dele só aparece no teste que pede (`comMakIa`, telaDeTeste.mjs).
    command: `npx vite build --outDir dist-visual && npx vite preview --outDir dist-visual --host 127.0.0.1 --port ${PORTA} --strictPort`,
    env: { VERCEL_ENV: 'preview', MAIKE_DESIGN_LAB: '1', NODE_ENV: 'production', VITE_ASSISTENTE_LIGADO: 'true' },
    url: `http://127.0.0.1:${PORTA}`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  },
});
