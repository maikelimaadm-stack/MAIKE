/**
 * Rotas públicas das páginas legais: /privacidade, /termos, /suporte e /excluir-conta.
 *
 * Não são páginas do produto: não entram em `pages.config.js` nem no menu. São
 * rotas manuais, permitidas em `config/mapa-manejo-scope.json` (`allowedManualRoutes`).
 *
 * O `App` decide antes do fluxo de sessão: se o caminho é uma destas, mostra a
 * página legal, sem login, sem splash de boot e sem o Layout autenticado.
 */

import React from 'react';
import { useAuth } from '@/lib/AuthContext';
import { normalizeAppPathname } from '@/lib/navigation/normalizeAppPathname';
import Privacidade from '@/pages/legais/Privacidade';
import Termos from '@/pages/legais/Termos';
import Suporte from '@/pages/legais/Suporte';
import ExcluirConta from '@/pages/legais/ExcluirConta';

/** @type {Record<string, React.ComponentType<{ autenticado: boolean }>>} */
const PAGINAS_LEGAIS_POR_CAMINHO = {
  '/privacidade': Privacidade,
  '/termos': Termos,
  '/suporte': Suporte,
  '/excluir-conta': ExcluirConta,
};

/**
 * Devolve o componente da página legal para o caminho, ou `null` se o caminho não é uma delas.
 * Aceita maiúsculas e barra final (o mesmo critério do shell SPA).
 *
 * @param {string} pathname
 * @returns {React.ComponentType<{ autenticado: boolean }> | null}
 */
export const paginaLegalDoPathname = (pathname) => {
  const normalizado = normalizeAppPathname(pathname);
  return Object.prototype.hasOwnProperty.call(PAGINAS_LEGAIS_POR_CAMINHO, normalizado)
    ? PAGINAS_LEGAIS_POR_CAMINHO[normalizado]
    : null;
};

/** @param {{ pathname: string }} props */
const RotaLegal = ({ pathname }) => {
  const { isAuthenticated } = useAuth();
  const Pagina = paginaLegalDoPathname(pathname);
  if (!Pagina) return null;
  return <Pagina autenticado={isAuthenticated === true} />;
};

export default RotaLegal;
