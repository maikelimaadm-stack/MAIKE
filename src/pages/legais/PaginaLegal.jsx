/**
 * Casca das páginas legais públicas (/privacidade, /termos, /suporte, /excluir-conta).
 *
 * Renderizada SEM login e SEM o Layout autenticado. Usa o layout do site
 * (`LayoutSite`): cabeçalho com o menu do site, rolagem própria e rodapé. Aqui
 * ficam o título, o botão voltar, o índice das seções (quando o texto é longo) e
 * o corpo do texto, em uma coluna de leitura.
 */

import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { DATA_VIGENCIA, EMAIL_SUPORTE, ehMarcadorPendente } from '@/lib/legal/infoLegal';
import LayoutSite from '@/pages/site/LayoutSite';

/**
 * @typedef {{ id: string, titulo: string }} SecaoDoIndice
 */

/**
 * @param {{
 *   atual: 'privacidade' | 'termos' | 'suporte' | 'excluir-conta',
 *   titulo: string,
 *   autenticado: boolean,
 *   indice?: SecaoDoIndice[],
 *   children: React.ReactNode,
 * }} props
 */
const PaginaLegal = ({ atual, titulo, autenticado, indice = [], children }) => {
  const navigate = useNavigate();

  // Com histórico dentro do app, o voltar desfaz a navegação; sem histórico (página
  // aberta direto pelo link público), leva para a entrada do site.
  const voltar = () => {
    if (typeof window !== 'undefined' && window.history.state?.idx > 0) navigate(-1);
    else navigate('/');
  };

  return (
    <LayoutSite autenticado={autenticado}>
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <button
          type="button"
          onClick={voltar}
          className="mb-6 inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#40de63]"
        >
          <ArrowLeft aria-hidden className="h-4 w-4" />
          Voltar
        </button>

        <article className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm shadow-slate-900/5 sm:p-10">
          <header className="border-b border-slate-100 pb-6">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{titulo}</h1>
            <p className="mt-2 text-sm text-slate-500">Vigência: {DATA_VIGENCIA}</p>
          </header>

          {indice.length > 0 ? (
            <nav aria-label="Seções desta página" className="mt-6 rounded-2xl bg-slate-50 p-5">
              <p className="text-sm font-semibold text-slate-800">Nesta página</p>
              <ol className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                {indice.map((secao) => (
                  <li key={secao.id}>
                    <Link
                      className="text-[#16a34a] underline-offset-2 hover:underline"
                      to={`/${atual}#${secao.id}`}
                    >
                      {secao.titulo}
                    </Link>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}

          <div className="legal-texto mt-6 space-y-5 text-[15px] leading-relaxed text-slate-700">{children}</div>
        </article>
      </div>
    </LayoutSite>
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

/** Título de seção dentro do texto legal. `scroll-mt` deixa o título visível ao abrir a âncora. */
export const SecaoLegal = ({ id, titulo, children }) => (
  <section id={id} className="scroll-mt-6 space-y-3 pt-2">
    <h2 className="text-lg font-semibold text-slate-900">{titulo}</h2>
    {children}
  </section>
);

export default PaginaLegal;
