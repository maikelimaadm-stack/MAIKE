/**
 * Layout do site institucional (www.makgestao.com) e das páginas públicas.
 *
 * Fica separado do login e do sistema: cabeçalho com a marca e o menu, o conteúdo
 * e o rodapé. A rolagem é do próprio layout: uma caixa `fixed` que ocupa a
 * janela e rola sozinho. A regra global de `src/index.css` (html, body e #root com
 * `overflow: hidden`) é do aplicativo logado e continua como está.
 *
 * "Excluir conta" não está no cabeçalho. Aparece só no rodapé, em letra pequena.
 */

import React, { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { NOME_PRODUTO } from '@/lib/legal/infoLegal';

const LINK_MENU = 'inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#40de63]';

/** @param {{ autenticado: boolean }} props */
const itensDoMenu = ({ autenticado }) => [
  { rotulo: 'Início', to: '/' },
  { rotulo: 'Privacidade', to: '/privacidade' },
  { rotulo: 'Termos', to: '/termos' },
  { rotulo: 'Suporte', to: '/suporte' },
  autenticado ? { rotulo: 'Abrir o app', to: '/', destaque: true } : { rotulo: 'Entrar', to: '/entrar', destaque: true },
];

/**
 * @param {{ autenticado?: boolean, children: React.ReactNode }} props
 */
const LayoutSite = ({ autenticado = false, children }) => {
  const { pathname, hash } = useLocation();
  const rolagemRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const anoAtual = new Date().getFullYear();

  // Âncora (#secao) rola até a seção dentro desta caixa; sem âncora, volta ao topo.
  useEffect(() => {
    const caixa = rolagemRef.current;
    if (!caixa) return;
    if (!hash) {
      caixa.scrollTop = 0;
      return;
    }
    const alvo = document.getElementById(decodeURIComponent(hash.slice(1)));
    alvo?.scrollIntoView?.({ block: 'start' });
  }, [pathname, hash]);

  return (
    <div
      ref={rolagemRef}
      data-testid="layout-site"
      className="fixed inset-0 overflow-y-auto overscroll-contain bg-[#FAFCFE] text-slate-800"
    >
      <div className="flex min-h-full flex-col">
        <header className="border-b border-slate-200/80 bg-white">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-4 sm:px-6">
            <Link to="/" aria-label={`${NOME_PRODUTO} — início`} className="shrink-0">
              <img src="/brand/mak-gestao-logo-horizontal.png" alt={NOME_PRODUTO} className="h-9 w-auto object-contain" />
            </Link>
            <nav aria-label="Menu do site" className="flex flex-wrap items-center gap-1">
              {itensDoMenu({ autenticado }).map((item) => {
                const caminho = pathname.toLowerCase();
                const ativo = item.to === '/' ? caminho === '/' : caminho.startsWith(item.to);
                const classe = item.destaque
                  ? `${LINK_MENU} bg-[#16a34a] text-white hover:bg-[#15803d]`
                  : `${LINK_MENU} ${ativo ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`;
                return (
                  <Link key={item.rotulo} to={item.to} className={classe} aria-current={!item.destaque && ativo ? 'page' : undefined}>
                    {item.rotulo}
                  </Link>
                );
              })}
            </nav>
          </div>
        </header>

        <main className="flex-1">{children}</main>

        <footer className="border-t border-slate-200/80 bg-white">
          <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-sm text-slate-500 sm:px-6">
            <nav aria-label="Links do rodapé" className="flex flex-wrap gap-x-5 gap-y-2">
              <Link className="hover:text-slate-800 hover:underline" to="/">Início</Link>
              <Link className="hover:text-slate-800 hover:underline" to="/privacidade">Privacidade</Link>
              <Link className="hover:text-slate-800 hover:underline" to="/termos">Termos</Link>
              <Link className="hover:text-slate-800 hover:underline" to="/suporte">Suporte</Link>
            </nav>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-slate-400">
              <p>
                © {anoAtual} {NOME_PRODUTO}. Todos os direitos reservados.
              </p>
              <Link className="underline-offset-2 hover:text-slate-500 hover:underline" to="/excluir-conta">
                Excluir conta
              </Link>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};

export default LayoutSite;
