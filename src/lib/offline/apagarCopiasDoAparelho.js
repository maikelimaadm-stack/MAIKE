/**
 * D-PROD-655 — "Apagar cópias do aparelho" (Sistema, etapa 9).
 *
 * Apaga só o que o aparelho guardou para ler sem internet: as respostas guardadas, a cópia do mapa (da conta e da
 * empresa ativa), a data da última baixa e as leituras em memória. NUNCA toca a fila de envio nem rascunhos.
 *
 * Só é permitido com internet e com a fila vazia: registros aguardando envio aparecem nas telas junto da cópia
 * (ex.: transferência "aguardando envio" no histórico do depósito). Apagar a cópia com fila cheia, ou sem internet,
 * deixaria a pessoa sem ver o que fez até a próxima baixa.
 */

import { t } from '@/lib/i18n';

/**
 * @param {{ online?: boolean, naoEnviados?: number }} p
 * @returns {{ pode: boolean, motivo: string|null }}
 */
export function podeApagarCopias({ online = true, naoEnviados = 0 } = {}) {
  if (!online) return { pode: false, motivo: t('settings.apagarPrecisaDeInternet', 'Precisa de internet: sem a cópia, o aparelho não abre os dados sem conexão.') };
  const n = Number.isFinite(naoEnviados) && naoEnviados > 0 ? Math.trunc(naoEnviados) : 0;
  if (n > 0) {
    return {
      pode: false,
      motivo: t('settings.apagarComFila', { one: '{{count}} registro aguarda envio. Envie antes de apagar as cópias.', other: '{{count}} registros aguardam envio. Envie antes de apagar as cópias.' }, { count: n }),
    };
  }
  return { pode: true, motivo: null };
}

/** Pedido de confirmação (para `confirmar` de `maikeConfirmar`). */
export const PEDIDO_APAGAR_COPIAS = Object.freeze({
  get titulo() { return t('settings.apagarCopiasPergunta', 'Apagar cópias do aparelho?'); },
  get descricao() {
    return t('settings.apagarCopiasDescricao', 'Os dados guardados para usar sem internet saem deste aparelho e são baixados de novo na próxima abertura. Registros já enviados não são apagados do sistema.');
  },
  get textoConfirmar() { return t('settings.apagarCopias', 'Apagar cópias'); },
  perigo: true,
});

/**
 * @param {{
 *   tenant: string|null|undefined,
 *   empresaId: string|null|undefined,
 *   esquecerDadosOffline: (tenant: string) => void,
 *   esquecerCacheDoTenant: (tenant: string) => Promise<void>,
 *   esquecerCacheDaEmpresa: (empresaId: string) => Promise<void>,
 *   limparLeituras: () => void,
 * }} p
 * @returns {Promise<boolean>} `false` quando não havia conta (nada foi feito)
 */
export async function apagarCopiasDoAparelho({ tenant, empresaId, esquecerDadosOffline, esquecerCacheDoTenant, esquecerCacheDaEmpresa, limparLeituras }) {
  if (!tenant) return false;
  esquecerDadosOffline(tenant);
  await Promise.all([
    esquecerCacheDoTenant(tenant).catch(() => {}),
    empresaId ? esquecerCacheDaEmpresa(String(empresaId)).catch(() => {}) : Promise.resolve(),
  ]);
  limparLeituras();
  return true;
}
