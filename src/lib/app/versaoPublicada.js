/**
 * A versão publicada no endereço desta janela: `/app-versao.json`, gravado no build (o commit).
 *
 * No app Android/iOS é a versão do pacote carregado (D-PROD-294); no site é a versão que o servidor está
 * entregando agora (D-PROD-477). Sempre sem cache. Sem internet, sem o arquivo ou com uma resposta que não é a
 * esperada: `null`, sem erro.
 *
 * @returns {Promise<string|null>}
 */
export const lerVersaoPublicada = async () => {
  try {
    const r = await fetch('/app-versao.json', { cache: 'no-store' });
    return r.ok ? (await r.json())?.versao ?? null : null;
  } catch {
    return null;
  }
};
