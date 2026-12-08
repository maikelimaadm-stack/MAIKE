/**
 * D-PROD-230 — interruptor do assistente (pedido do proprietário em 2026-11-17: desligado
 * por enquanto). A leitura da variável de build fica em `@/config/runtimeConfig`
 * (`VITE_ASSISTENTE_LIGADO=true` liga). Para religar: definir a variável na Vercel e
 * publicar de novo.
 *
 * Decisão do dono: a IA fica desligada no iOS, independentemente da variável de build.
 * Por isso, quando `Capacitor.getPlatform()` é `'ios'`, a função retorna `false`. No web
 * e no Android o comportamento segue a variável. Se o Capacitor não puder ser lido,
 * a falha cai no comportamento atual (variável de build), sem quebrar a tela.
 */
import { Capacitor } from '@capacitor/core';
import { isAssistenteLigado } from '@/config/runtimeConfig';

const plataformaEhIos = () => {
  try {
    return Capacitor.getPlatform() === 'ios';
  } catch {
    return false;
  }
};

export const assistenteLigado = () => {
  if (plataformaEhIos()) return false;
  return isAssistenteLigado();
};
