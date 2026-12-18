/**
 * D-PROD-436 — aviso de tarefa nova no celular (teste, sem serviço externo).
 *
 *  AT-05 com "Manter conectado": a sessão e o endereço vão ao Android, que confere; pede a permissão de avisos uma vez
 *  AT-06 sessão só da aba (sem "Manter conectado") ou sem sessão: nada sai do app e o Android esquece a sessão
 *  AT-07 sem o plugin (iPhone, web): nada acontece e nunca lança
 *  AT-08 a parte nativa: conferência periódica só com internet, rota certa, sessão recusada para de conferir,
 *        notificação "Nova tarefa para você" que abre o app
 *  AT-09 o token não vai em texto puro: cofre com AndroidKeyStore e AES/GCM, sem androidx.security
 *  AT-10 sessão recusada (401/403) esquece o token e cancela as conferências; trocar de usuário recomeça do zero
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

  it('AT-09 o token não vai em texto puro: cofre AndroidKeyStore com AES/GCM, sem androidx.security', () => {
    const java = (n) => readFileSync(`android/app/src/main/java/com/makgestao/app/${n}.java`, 'utf8');
    const cofre = java('CofreDoAviso');
    const plug = java('AvisoDeEnvioPlugin');
    const worker = java('AvisoDeTarefaWorker');
    expect(cofre).toContain('"AndroidKeyStore"');
    expect(cofre).toContain('"AES/GCM/NoPadding"');
    expect(cofre).toContain('KeyProperties.BLOCK_MODE_GCM');
    expect(cofre).toContain('KeyProperties.ENCRYPTION_PADDING_NONE');
    expect(cofre).toMatch(/TAMANHO_IV = 12;/);
    expect(cofre).toMatch(/TAMANHO_TAG_BITS = 128;/);
    expect(cofre).toMatch(/new GCMParameterSpec\(TAMANHO_TAG_BITS, iv\)/);
    expect(cofre).toContain('Base64.NO_WRAP');
    // Nenhuma das duas telas grava o token na chave antiga em texto puro.
    for (const fonte of [plug, worker]) expect(fonte).not.toMatch(/putString\(\s*[\w.]*\bTOKEN\s*,/);
    expect(plug).toContain('CofreDoAviso.guardar(prefs, token)');
    expect(worker).toContain('CofreDoAviso.ler(prefs)');
    // Não agenda se não conseguiu cifrar: o cofre vem antes do agendamento.
    const configurar = plug.slice(plug.indexOf('public void configurarAvisoDeTarefas'), plug.indexOf('public void pararAvisoDeTarefas'));
    expect(configurar.indexOf('CofreDoAviso.guardar(')).toBeLessThan(configurar.indexOf('enqueueUniquePeriodicWork('));
    const gradle = readFileSync('android/app/build.gradle', 'utf8');
    expect(gradle).not.toMatch(/androidx\.security/);
  });

  it('AT-10 sessão recusada esquece o token e cancela; trocar de usuário recomeça do zero', () => {
    const java = (n) => readFileSync(`android/app/src/main/java/com/makgestao/app/${n}.java`, 'utf8');
    const plug = java('AvisoDeEnvioPlugin');
    const worker = java('AvisoDeTarefaWorker');
    // Worker: em 401/403 apaga token (cifrado e antigo), ponto de partida e avisos, e cancela os dois trabalhos.
    expect(worker).toMatch(/codigo == 401 \|\| codigo == 403[\s\S]*remove\(TOKEN\)\.remove\(CofreDoAviso\.TOKEN_CIFRADO\)\.remove\(DESDE\)\.remove\(AVISADAS\)/);
    expect(worker.indexOf('pararConferencias(contexto);')).toBeGreaterThan(worker.indexOf('codigo == 401'));
    expect(worker).toContain('cancelUniqueWork(AvisoDeEnvioPlugin.TRABALHO_TAREFAS)');
    expect(worker).toContain('cancelUniqueWork(AvisoDeEnvioPlugin.CONFERENCIA_TAREFAS)');
    // Plugin: se o usuário mudou (identidade do JWT diferente), zera o ponto de partida e os avisos.
    expect(plug).toMatch(/identidadeDoToken\(token\)/);
    expect(plug).toMatch(/trocouDeUsuario = usuario != null && usuarioAnterior != null && !usuarioAnterior\.equals\(usuario\)/);
    expect(plug).toMatch(/if \(trocouDeServidor \|\| trocouDeUsuario\) edicao\.remove\(AvisoDeTarefaWorker\.DESDE\)\.remove\(AvisoDeTarefaWorker\.AVISADAS\)/);
    // O pararAvisoDeTarefas continua limpando tudo.
    expect(plug).toMatch(/public void pararAvisoDeTarefas[\s\S]*edit\(\)\.clear\(\)\.apply\(\)/);
  });
});
