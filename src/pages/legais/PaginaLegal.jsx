/**
 * Casca das páginas legais públicas (/privacidade, /termos, /suporte).
 *
 * Renderizada SEM login e SEM o Layout autenticado: a App Store e a LGPD precisam
 * que o texto seja lido por qualquer pessoa, a qualquer momento. Visual do login
 * (fundo claro, marca, verde da entrada), em uma coluna de leitura.
 */

import React, { useEffect, useRef } from 'react';
import { ChevronLeft, LogIn } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useVoltar } from '@/lib/app/botaoVoltar';
import { DATA_VIGENCIA, EMAIL_SUPORTE, NOME_PRODUTO, ehMarcadorPendente } from '@/lib/legal/infoLegal';

/** Ordem e rótulos da navegação entre as páginas. */
export const PAGINAS_LEGAIS = [
  { slug: 'privacidade', rotulo: 'Privacidade' },
  { slug: 'termos', rotulo: 'Termos de uso' },
  { slug: 'suporte', rotulo: 'Suporte' },
  { slug: 'excluir-conta', rotulo: 'Excluir conta' },
];

/**
 * @param {{
 *   atual: 'privacidade' | 'termos' | 'suporte' | 'excluir-conta',
 *   titulo: string,
 *   autenticado: boolean,
 *   children: React.ReactNode,
 * }} props
 */
const PaginaLegal = ({ atual, titulo, autenticado, children }) => {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const anoAtual = new Date().getFullYear();
  // Rolagem própria desta página: o #root do app tem overflow hidden (regra global), então
  // a rolagem da página legal acontece neste contêiner, não no documento.
  const rolagemRef = useRef(null);

  // Âncora `#secao` (ex.: /privacidade#exclusao): como o documento não rola, o navegador não
  // leva sozinho até a seção. Rolamos o próprio contêiner até ela.
  useEffect(() => {
    let id = '';
    try {
      id = decodeURIComponent(hash.replace(/^#/, ''));
    } catch {
      return; // hash malformado: fica no topo
    }
    const area = rolagemRef.current;
    if (!id || !area) return;
    const secao = Array.from(area.querySelectorAll('[id]')).find((el) => el.id === id);
    if (!secao) return;
    const deslocamento = secao.getBoundingClientRect().top - area.getBoundingClientRect().top;
    area.scrollTop += deslocamento;
  }, [hash]);

  // Com histórico dentro do app, o voltar desfaz a navegação; sem histórico (página
  // aberta direto pelo link público), leva para a entrada do app.
  const voltar = () => {
    if (typeof window !== 'undefined' && window.history.state?.idx > 0) navigate(-1);
    else navigate('/');
  };
  // O voltar do Android faz o mesmo que o ‹ da página.
  useVoltar(voltar);

  return (
    <div
      ref={rolagemRef}
      data-testid="pagina-legal-rolagem"
      className="fixed inset-0 overflow-y-auto bg-[#FAFCFE] text-slate-800"
    >
      {/* No aparelho com câmera ou relógio por cima da tela, a marca começa abaixo deles. */}
      <header className="border-b border-slate-200/80 bg-white" style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" aria-label={`${NOME_PRODUTO} — início`} className="shrink-0">
            <img
              src="/brand/mak-gestao-logo-horizontal.png"
              alt={NOME_PRODUTO}
              className="h-9 w-auto object-contain"
            />
          </Link>
          <Link
            to="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-[#16a34a] transition hover:bg-green-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#40de63]"
          >
            <LogIn aria-hidden className="h-4 w-4" />
            {autenticado ? 'Abrir o app' : 'Entrar'}
          </Link>
        </div>
        <nav aria-label="Páginas legais" className="mx-auto max-w-3xl px-4 pb-3 sm:px-6">
          <ul className="flex flex-wrap gap-x-2 gap-y-3">
            {PAGINAS_LEGAIS.map((pagina) => {
              const ativa = pagina.slug === atual;
              return (
                <li key={pagina.slug}>
                  <Link
                    to={`/${pagina.slug}`}
                    aria-current={ativa ? 'page' : undefined}
                    className={`relative inline-flex h-8 items-center rounded-full px-3 after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-[''] text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#40de63] ${
                      ativa
                        ? 'bg-[#16a34a] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-800'
                    }`}
                  >
                    {pagina.rotulo}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <button
          type="button"
          onClick={voltar}
          aria-label="Voltar"
          title="Voltar"
          // D-PROD-565 (R16): voltar só com o ícone, à esquerda.
          className="mb-6 inline-flex h-10 w-10 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#40de63]"
        >
          <ChevronLeft aria-hidden className="h-5 w-5" />
        </button>

        <article className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm shadow-slate-900/5 sm:p-10">
          <header className="border-b border-slate-100 pb-6">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{titulo}</h1>
            <p className="mt-2 text-sm text-slate-500">Vigência: {DATA_VIGENCIA}</p>
          </header>
          <div className="legal-texto mt-6 space-y-5 text-[15px] leading-relaxed text-slate-700">
            {children}
          </div>
        </article>
      </main>

      <footer className="mx-auto max-w-3xl px-4 pb-10 text-center text-xs text-slate-400 sm:px-6">
        © {anoAtual} {NOME_PRODUTO}. Todos os direitos reservados.
      </footer>
    </div>
  );
};

/**
 * Valor ainda não preenchido (marcador PREENCHER_*): texto com fundo amarelo claro, para ficar
 * óbvio que falta preencher. Valor real sai como texto comum em negrito.
 * @param {{ valor: string }} props
 */
export const ValorLegal = ({ valor }) =>
  ehMarcadorPendente(valor) ? (
    <mark className="rounded bg-yellow-100 px-1 font-semibold text-slate-800">{valor}</mark>
  ) : (
    <strong>{valor}</strong>
  );

/**
 * E-mail de suporte. Com marcador pendente, mostra só o texto do marcador (sem `mailto:` quebrado);
 * com e-mail real, vira link `mailto:`.
 */
export const EmailSuporte = () =>
  ehMarcadorPendente(EMAIL_SUPORTE) ? (
    <mark className="rounded bg-yellow-100 px-1 font-medium text-slate-800">{EMAIL_SUPORTE}</mark>
  ) : (
    <a className="font-medium text-[#16a34a] underline underline-offset-2" href={`mailto:${EMAIL_SUPORTE}`}>
      {EMAIL_SUPORTE}
    </a>
  );

/** Título de seção dentro do texto legal. */
export const SecaoLegal = ({ id, titulo, children }) => (
  <section id={id} className="space-y-3 pt-2">
    <h2 className="text-lg font-semibold text-slate-900">{titulo}</h2>
    {children}
  </section>
);

export default PaginaLegal;
