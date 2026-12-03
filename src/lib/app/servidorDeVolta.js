/**
 * D-PROD-426 — o servidor voltou a responder depois de a abertura não conseguir falar com ele.
 *
 * O aviso `online` do navegador só vem quando o aparelho ganha uma rede. Mas a primeira conversa com o servidor
 * também falha com a rede "ligada" (o Wi-Fi ainda conectando ao destravar o celular, rede sem internet de verdade): a
 * sessão confirmava sozinha na volta, só que as listas do mapa ficavam até 2 minutos na cópia do aparelho. Quem
 * confirma a sessão avisa aqui; as leituras do mapa e a sincronização respondem a este aviso como a `online`.
 */
export const EVENTO_SERVIDOR_DE_VOLTA = 'maike:servidor-de-volta';

export const avisarServidorDeVolta = () => {
  try {
    window.dispatchEvent(new Event(EVENTO_SERVIDOR_DE_VOLTA));
  } catch {
    // sem window (teste em Node): nada a avisar
  }
};
