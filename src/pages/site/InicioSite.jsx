/**
 * Página inicial do site (`/` para quem não entrou no sistema).
 *
 * Só apresenta o que o produto faz hoje. Sem números, clientes, preços ou
 * depoimentos: nada disso existe no repositório e não será inventado aqui.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import LayoutSite from '@/pages/site/LayoutSite';
import { NOME_PRODUTO } from '@/lib/legal/infoLegal';

const RECURSOS = [
  {
    titulo: 'Rebanho',
    texto: 'Lotes, categorias e manejos do rebanho, com o registro de quem fez cada um.',
  },
  {
    titulo: 'Mapa de pastagens',
    texto: 'Áreas, pastos, pontos e linhas da fazenda desenhados no mapa.',
  },
  {
    titulo: 'Estoque',
    texto: 'Produtos, locais e movimentações do estoque da fazenda.',
  },
  {
    titulo: 'Financeiro',
    texto: 'Lançamentos gerenciais a pagar e a receber, ligados à fazenda.',
  },
  {
    titulo: 'App no celular',
    texto: 'Use no celular, com ou sem internet para o que já foi baixado. O que foi feito é enviado quando a internet volta.',
  },
];

const botaoPrincipal =
  'inline-flex h-12 items-center justify-center rounded-xl bg-[#16a34a] px-6 text-base font-semibold text-white shadow-lg shadow-green-600/25 transition hover:bg-[#15803d] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#40de63]/40';
const botaoSecundario =
  'inline-flex h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-6 text-base font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#40de63]/40';

const InicioSite = () => (
  <LayoutSite autenticado={false}>
    <section className="mx-auto max-w-4xl px-4 pb-10 pt-12 sm:px-6 sm:pt-20">
      <p className="text-sm font-semibold uppercase tracking-wide text-[#16a34a]">Gestão pecuária e de fazendas</p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl">
        A fazenda inteira em um só sistema
      </h1>
      <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
        O {NOME_PRODUTO} reúne o rebanho, o mapa de pastagens, o estoque e o financeiro da fazenda. Funciona no
        computador e no celular.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link to="/entrar" className={botaoPrincipal}>
          Entrar
        </Link>
        <Link to="/suporte" className={botaoSecundario}>
          Fale conosco
        </Link>
      </div>
    </section>

    <section aria-labelledby="site-recursos" className="mx-auto max-w-4xl px-4 pb-14 sm:px-6">
      <h2 id="site-recursos" className="text-xl font-semibold text-slate-900">
        O que você encontra no sistema
      </h2>
      <ul className="mt-5 grid gap-4 sm:grid-cols-2">
        {RECURSOS.map((recurso) => (
          <li key={recurso.titulo} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-900/5">
            <h3 className="font-semibold text-slate-900">{recurso.titulo}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{recurso.texto}</p>
          </li>
        ))}
      </ul>
    </section>

    <section aria-labelledby="site-acesso" className="mx-auto max-w-4xl px-4 pb-16 sm:px-6">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-8">
        <h2 id="site-acesso" className="text-lg font-semibold text-slate-900">
          Já tem acesso?
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Entre com o seu usuário e a sua senha. Ainda não tem acesso? Fale com a gente pelo{' '}
          <Link className="font-medium text-[#16a34a] underline underline-offset-2" to="/suporte">
            suporte
          </Link>
          .
        </p>
      </div>
    </section>
  </LayoutSite>
);

export default InicioSite;
