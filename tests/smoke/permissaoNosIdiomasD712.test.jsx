/**
 * D-PROD-712 — a permissão não muda com o idioma. A casca lê o rótulo do botão; aqui ela é a de verdade, em português,
 * inglês e espanhol: quem só vê não salva, não edita e não exclui, e quem pode continua podendo. Dados fictícios.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const sessao = vi.hoisted(() => ({ usuario: /** @type {any} */ (null), permissoes: /** @type {any[]} */ ([]) }));
vi.mock('@/apis/_core/nativeHttpClient.js', () => ({ nativeRequest: vi.fn(async () => []) }));
vi.mock('@/services/mapaCacheService', () => ({
  getMapaCachedData: () => Promise.resolve([]),
  refreshMapaCacheEntry: () => Promise.resolve([]),
  updateMapaCachedData: () => Promise.resolve([]),
  warmMapaCache: () => Promise.resolve(),
  esquecerCacheDoTenant: () => Promise.resolve(),
  CACHE_KEYS: [],
}));
vi.mock('@/apis/session', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => sessao.usuario),
  listPermissoes: vi.fn(async () => sessao.permissoes),
}));

import enUS from '@/lib/i18n/catalogos/en-US.js';
import es419 from '@/lib/i18n/catalogos/es-419.js';
import { aplicarIdioma, t } from '@/lib/i18n';
import { acaoDoRotulo, detectPermissionAction } from '@/lib/permissions';

/** Os textos em português, por "dominio.chave". */
const EM_PORTUGUES = Object.entries(import.meta.glob('../../src/lib/i18n/catalogos/pt-BR/*.json', { eager: true, import: 'default' }))
  .flatMap(([arquivo, textos]) => Object.entries(/** @type {any} */ (textos)).map(([chave, texto]) => [`${arquivo.match(/([\w-]+)\.json$/)?.[1]}.${chave}`, texto]));

const IDIOMAS = ['pt-BR', 'en-US', 'es-419'];
const NADA = { novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false };

/** Os botões comuns das telas, escritos como elas escrevem. */
const BOTOES = {
  novo: () => t('common.novo', 'Novo'),
  salvar: () => t('common.salvar', 'Salvar'),
  editar: () => t('common.editar', 'Editar'),
  excluir: () => t('common.excluir', 'Excluir'),
  importar: () => t('common.importar', 'Importar'),
  exportar: () => t('common.exportar', 'Exportar'),
};
const LIVRES = { cancelar: () => t('common.cancelar', 'Cancelar'), fechar: () => t('common.fechar', 'Fechar') };

const abrir = async (/** @type {Record<string, boolean>} */ acoes) => {
  sessao.permissoes = [{
    id: 'p1', user_email: 'vaqueiro', is_admin: false, modulos_permitidos: ['gestao-rural'], mobile_menu_ids: [],
    permissoes_telas: [{ modulo_id: 'gestao-rural', tela_id: 'ges-parceiros', visualizar: true, ...NADA, ...acoes }],
  }];
  const { default: Layout } = await import('@/Layout');
  const { AuthProvider } = await import('@/lib/AuthContext');
  const { BootSplashProvider } = await import('@/lib/bootSplashContext');
  const passou = vi.fn();
  const Tela = () => Object.entries({ ...BOTOES, ...LIVRES }).map(([id, rotulo]) => (
    <button key={id} type="button" data-testid={`b-${id}`} onClick={() => passou(id)}>{rotulo()}</button>
  ));
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/parceiros']}>
        <QueryClientProvider client={cliente}>
          <AuthProvider><BootSplashProvider><Routes><Route path="*" element={<Layout currentPageName="Parceiros"><Tela /></Layout>} /></Routes></BootSplashProvider></AuthProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
  });
  await waitFor(() => expect(screen.getByTestId('b-salvar')).toBeTruthy());
  const tocar = (/** @type {string} */ id) => act(async () => { fireEvent.click(screen.getByTestId(`b-${id}`)); });
  return { passou, tocar };
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('empresa_selecionada_id', 'empresa-smoke');
  sessao.usuario = { id: 'u-op', login: 'vaqueiro', email: 'vaqueiro', nome: 'Vaqueiro', administrador_fazenda: false, cliente_id: 'fazenda-1' };
});
afterEach(async () => {
  cleanup();
  await aplicarIdioma('pt-BR');
});

describe.each(IDIOMAS)('a casca de verdade em %s', (idioma) => {
  it('quem só vê: novo, salvar, editar, excluir, importar e exportar não chegam ao botão', async () => {
    await aplicarIdioma(idioma);
    const { passou, tocar } = await abrir({});
    for (const id of Object.keys(BOTOES)) {
      await tocar(id);
      expect(passou, id).not.toHaveBeenCalled();
    }
    expect(document.body.textContent).toContain(t('navigation.acaoBloqueada', 'Ação bloqueada'));
    for (const id of Object.keys(LIVRES)) await tocar(id);
    expect(passou.mock.calls.flat()).toEqual(Object.keys(LIVRES));
  });

  it('quem pode tudo: todos chegam; quem só edita continua sem excluir', async () => {
    await aplicarIdioma(idioma);
    const tudo = await abrir({ novo: true, salvar: true, editar: true, excluir: true, importar: true, exportar: true });
    for (const id of Object.keys(BOTOES)) await tudo.tocar(id);
    expect(tudo.passou.mock.calls.flat()).toEqual(Object.keys(BOTOES));
    cleanup();
    const edita = await abrir({ salvar: true, editar: true });
    await edita.tocar('editar');
    await edita.tocar('salvar');
    await edita.tocar('excluir');
    expect(edita.passou.mock.calls.flat()).toEqual(['editar', 'salvar']);
  });
});

describe('todos os textos do app', () => {
  it.each([['en-US', enUS], ['es-419', es419]])('%s: cada rótulo pede a mesma ação que em português', async (idioma, catalogo) => {
    await aplicarIdioma(idioma);
    const diferentes = [];
    /** @param {string} chave */
    const traducao = (chave) => { const i = chave.indexOf('.'); return /** @type {any} */ (catalogo)[chave.slice(0, i)]?.[chave.slice(i + 1)]; };
    const simples = EM_PORTUGUES.filter(([chave, pt]) => typeof pt === 'string' && typeof traducao(chave) === 'string' && !pt.includes('{{'));
    // Dois textos com a mesma tradução não podem pedir ações diferentes: o rótulo volta para um só português.
    /** @type {Map<string, Map<string|null, string>>} */
    const acoes = new Map();
    for (const [chave, pt] of EM_PORTUGUES) {
      const na = traducao(chave);
      if (typeof pt !== 'string' || typeof na !== 'string') continue;
      const deste = acoes.get(na) ?? new Map();
      acoes.set(na, deste.set(detectPermissionAction(pt, 'pt-BR'), `${chave} (${pt})`));
    }
    expect([...acoes].filter(([, deste]) => deste.size > 1).map(([na, deste]) => `${na}: ${[...deste.values()].join(', ')}`)).toEqual([]);
    for (const [chave, pt] of simples) t(chave, pt);
    for (const [chave, pt] of simples) {
      if (acaoDoRotulo(traducao(chave), idioma) !== detectPermissionAction(pt, 'pt-BR')) diferentes.push(`${pt} → ${traducao(chave)}`);
    }
    expect(simples.length).toBeGreaterThan(5000);
    expect(diferentes).toEqual([]);
  });

  it('rótulo que não veio dos catálogos: vale o verbo do idioma da tela', async () => {
    await aplicarIdioma('es-419');
    expect(acaoDoRotulo('Quitar foto', 'es-419')).toBe('excluir');
    expect(acaoDoRotulo('Quitar foto', 'pt-BR')).toBeNull();
  });
});
