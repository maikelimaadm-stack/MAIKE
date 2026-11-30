/**
 * SQLite no app — etapa 1: onde ficam os dados guardados no aparelho.
 *
 * Só o APP (Android/iOS) que já traz os dois plugins novos (SQLite e arquivos) guarda no SQLite.
 * O site, os testes e o APK antigo que recebeu este pacote pela atualização automática (sem os
 * plugins) continuam no IndexedDB de sempre. Nunca lança.
 */
import { Capacitor } from '@capacitor/core';

/** Nome com que o plugin SQLite se registra no app nativo. */
export const PLUGIN_SQLITE = 'CapacitorSQLite';
/** Nome com que o plugin de arquivos se registra no app nativo. */
export const PLUGIN_ARQUIVOS = 'Filesystem';

/** @type {boolean|null} */
let forcadoPeloTeste = null;

/**
 * Só para teste: força o lado (true = SQLite, false = IndexedDB). `null` volta a detectar.
 * @param {boolean|null} valor
 */
export const definirUsaSQLiteDeTeste = (valor) => {
  forcadoPeloTeste = typeof valor === 'boolean' ? valor : null;
};

/**
 * Este aparelho guarda no SQLite? Só no app nativo que tem os dois plugins.
 * @returns {boolean}
 */
export const usaSQLite = () => {
  if (forcadoPeloTeste !== null) return forcadoPeloTeste;
  try {
    return (
      Capacitor.isNativePlatform() === true &&
      Capacitor.isPluginAvailable(PLUGIN_SQLITE) === true &&
      Capacitor.isPluginAvailable(PLUGIN_ARQUIVOS) === true
    );
  } catch {
    return false;
  }
};
