import { useSyncExternalStore } from 'react';
import { estadoDaConversaDaTela, ouvirConversaDaTela } from '@/domain/assistente/conversaDaTela';

/** D-PROD-743 — o chat do MAK IA visto pela tela: se existe aqui, se está aberto, e como abrir. */
export default function useChatDaTela() {
  const { painel, aberto } = useSyncExternalStore(ouvirConversaDaTela, estadoDaConversaDaTela);
  return { existe: Boolean(painel), aberto, abrir: () => painel?.abrir() };
}
