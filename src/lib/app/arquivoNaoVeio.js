/**
 * D-PROD-477 — um arquivo da tela (um pedaço carregado sob demanda) não veio do servidor.
 *
 * No site, com internet, quase sempre é versão nova publicada: o arquivo antigo não existe mais no servidor
 * (D-PROD-304, D-PROD-474). Quem pediu o arquivo avisa aqui; a conferência de versão do site
 * (`versaoDoSite.js`) confere na hora e mostra o aviso com "Atualizar agora". No app ninguém escuta.
 */
export const EVENTO_ARQUIVO_NAO_VEIO = 'maike:arquivo-nao-veio';

export const avisarArquivoNaoVeio = () => {
  try {
    window.dispatchEvent(new Event(EVENTO_ARQUIVO_NAO_VEIO));
  } catch {
    // sem window (teste em Node): nada a avisar
  }
};
