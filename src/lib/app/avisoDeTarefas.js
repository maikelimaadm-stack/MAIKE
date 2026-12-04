/**
 * D-PROD-436 — aviso de tarefa nova no celular (teste, sem serviço externo; Android, APK com o plugin).
 *
 * Com a sessão "Manter conectado", o app passa ao plugin nativo `AvisoDeEnvio` o endereço do servidor e a sessão.
 * O Android confere a cada ~15 minutos (mesmo com o app fechado) se a pessoa foi incluída como responsável em alguma
 * tarefa e mostra "Nova tarefa para você". Com o app aberto, confere também a cada minuto.
 *
 * Sessão só desta aba (sem "Manter conectado") nunca sai do app: aí o aviso fica desligado. Sair da conta desliga.
 * No APK antigo, no iPhone e na web, nada acontece. Nunca lança.
 */
import { registerPlugin } from '@capacitor/core';
import { credencialDoAvisoNativo } from '@/apis/_core/nativeHttpClient';
import { avisoDeEnvioDisponivel } from '@/lib/app/avisoDeEnvio';

/** @type {any} */
const AvisoDeEnvio = registerPlugin('AvisoDeEnvio');

/** Com o app aberto, uma conferência por minuto. */
const INTERVALO_MS = 60 * 1000;

/** @type {ReturnType<typeof setInterval>|null} */
let relogio = null;
let permissaoPedida = false;
let ligadoNoNativo = false;

/** O plugin instalado sabe avisar tarefa? (APK anterior a esta versão não sabe.) */
const temAvisoDeTarefa = () => avisoDeEnvioDisponivel() && typeof AvisoDeEnvio?.configurarAvisoDeTarefas === 'function';

/** Passa a sessão atual ao Android e pede uma conferência agora. Sem "Manter conectado", desliga. */
export const conferirAvisosDeTarefa = async () => {
  if (!avisoDeEnvioDisponivel()) return;
  try {
    const credencial = credencialDoAvisoNativo();
    if (!credencial) {
      await desligarAvisosDeTarefa();
      return;
    }
    if (!permissaoPedida) {
      permissaoPedida = true;
      await AvisoDeEnvio.pedirPermissao().catch(() => undefined);
    }
    await AvisoDeEnvio.configurarAvisoDeTarefas(credencial);
    ligadoNoNativo = true;
  } catch {
    // APK sem o aviso de tarefa (ou falha do Android): tudo continua como antes.
  }
};

/** Liga com a sessão aberta. */
export const ligarAvisosDeTarefa = () => {
  if (typeof window === 'undefined' || !temAvisoDeTarefa()) return;
  void conferirAvisosDeTarefa();
  if (!relogio) relogio = setInterval(() => void conferirAvisosDeTarefa(), INTERVALO_MS);
};

/** Sem sessão: para de conferir e o Android esquece a sessão. */
export const desligarAvisosDeTarefa = async () => {
  if (relogio) clearInterval(relogio);
  relogio = null;
  if (!ligadoNoNativo && !temAvisoDeTarefa()) return;
  ligadoNoNativo = false;
  try {
    await AvisoDeEnvio.pararAvisoDeTarefas();
  } catch {
    // Nada a fazer.
  }
};

/** Só para testes. */
export const resetAvisosDeTarefa = () => {
  if (relogio) clearInterval(relogio);
  relogio = null;
  permissaoPedida = false;
  ligadoNoNativo = false;
};
