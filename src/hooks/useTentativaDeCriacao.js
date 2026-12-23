import { useRef } from 'react';
import { novaTentativaDeCriacao } from '@/lib/offline/tentativaDeCriacao';

/**
 * A tentativa de criação do formulário aberto (ver `tentativaDeCriacao`): a mesma enquanto `abertura` não muda, outra a
 * cada formulário novo.
 * @param {unknown} abertura identifica o formulário aberto (ex.: a época do formulário na tela de cadastro)
 */
export function useTentativaDeCriacao(abertura) {
  const ref = useRef({ abertura, tentativa: novaTentativaDeCriacao() });
  if (ref.current.abertura !== abertura) ref.current = { abertura, tentativa: novaTentativaDeCriacao() };
  return ref.current.tentativa;
}
