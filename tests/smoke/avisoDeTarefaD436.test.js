/**
 * D-PROD-436 — aviso de tarefa nova no celular (teste, sem serviço externo).
 *
 *  AT-05 com "Manter conectado": a sessão e o endereço vão ao Android, que confere; pede a permissão de avisos uma vez
 *  AT-06 sessão só da aba (sem "Manter conectado") ou sem sessão: nada sai do app e o Android esquece a sessão
 *  AT-07 sem o plugin (iPhone, web): nada acontece e nunca lança
 *  AT-08 a parte nativa: conferência periódica só com internet, rota certa, sessão recusada para de conferir,
 *        notificação "Nova tarefa para você" que abre o app
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

const plugin = {
  configurarAvisoDeTarefas: vi.fn(async () => undefined),
  pararAvisoDeTarefas: vi.fn(async () => undefined),
  pedirPermissao: vi.fn(async () => ({ concedida: true })),
};
let disponivel = true;
/** @type {{url: string, token: string}|null} */
let credencial = { url: 'https://servidor.exemplo', token: 'tok' };

vi.mock('@capacitor/core', async (original) => ({
  ...(await original()),
  Capacitor: { isPluginAvailable: () => disponivel, isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => plugin,
}));
vi.mock('@/config/runtimeConfig', async (original) => ({ ...(await original()), isAppNativo: () => true }));
vi.mock('@/apis/_core/nativeHttpClient', () => ({ credencialDoAvisoNativo: () => credencial }));

beforeEach(async () => {
  disponivel = true;
  credencial = { url: 'https://servidor.exemplo', token: 'tok' };
  for (const f of Object.values(plugin)) f.mockClear();
  (await import('@/lib/app/avisoDeTarefas')).resetAvisosDeTarefa();
});

describe('D-PROD-436 — aviso de tarefa nova', () => {
  it('AT-05 com "Manter conectado" passa a sessão ao Android e pede a permissão uma vez', async () => {
    const a = await import('@/lib/app/avisoDeTarefas');
    await a.conferirAvisosDeTarefa();
    await a.conferirAvisosDeTarefa();
    expect(plugin.configurarAvisoDeTarefas).toHaveBeenCalledTimes(2);
    expect(plugin.configurarAvisoDeTarefas).toHaveBeenCalledWith({ url: 'https://servidor.exemplo', token: 'tok' });
    expect(plugin.pedirPermissao).toHaveBeenCalledTimes(1);
  });

  it('AT-06 sem "Manter conectado" (ou sem sessão) nada sai e o Android esquece', async () => {
    const a = await import('@/lib/app/avisoDeTarefas');
    await a.conferirAvisosDeTarefa();
    credencial = null;
    await a.conferirAvisosDeTarefa();
    expect(plugin.configurarAvisoDeTarefas).toHaveBeenCalledTimes(1);
    expect(plugin.pararAvisoDeTarefas).toHaveBeenCalledTimes(1);
    await a.desligarAvisosDeTarefa();
    expect(plugin.configurarAvisoDeTarefas).toHaveBeenCalledTimes(1);
  });

  it('AT-07 sem o plugin nada acontece', async () => {
    disponivel = false;
    const a = await import('@/lib/app/avisoDeTarefas');
    await expect(a.conferirAvisosDeTarefa()).resolves.toBeUndefined();
    a.ligarAvisosDeTarefa();
    expect(plugin.configurarAvisoDeTarefas).not.toHaveBeenCalled();
  });

  it('AT-08 parte nativa', () => {
    const java = (n) => readFileSync(`android/app/src/main/java/com/makgestao/app/${n}.java`, 'utf8');
    const plug = java('AvisoDeEnvioPlugin');
    const worker = java('AvisoDeTarefaWorker');
    expect(plug).toMatch(/public void configurarAvisoDeTarefas/);
    expect(plug).toMatch(/public void pararAvisoDeTarefas/);
    expect(plug).toMatch(/PeriodicWorkRequest\.Builder\(AvisoDeTarefaWorker\.class, 15, TimeUnit\.MINUTES\)\.setConstraints\(comInternet\)/);
    expect(worker).toContain('/api/native/lancamentos-tarefa/avisos');
    expect(worker).toMatch(/codigo == 401 \|\| codigo == 403[\s\S]*remove\(TOKEN\)/);
    expect(worker).toContain('"Nova tarefa para você"');
    expect(worker).toContain('R.drawable.ic_stat_mak');
    expect(worker).toContain('setLargeIcon(logo)');
    expect(worker).toContain('new Intent(contexto, MainActivity.class)');
  });
});
