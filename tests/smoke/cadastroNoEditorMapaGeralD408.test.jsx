/**
 * D-PROD-408 — o Mapa Geral atende os pedidos do Cadastro do Mapa ao editor (`?editor=novo|editar|pontos-lote`), com o
 * MapaGeral REAL montado (mocks só nas bordas: sessão, cache do mapa, MapLibre falso, renderer; o editor é um falso
 * que mostra o pedido recebido e tem o "fechar").
 *  G1. `editor=novo&tipo=…`: abre o editor já no tipo; fechar volta ao cadastro, na aba do tipo, no lugar do endereço.
 *  G2. `editor=editar&tipo=…&id=…`: abre na edição do item do mapa (o registro do mapa, achado pelo id).
 *  G3. Pedido inválido (tipo ou id desconhecido) ou sem a ação certa: avisa e volta ao cadastro, sem abrir o editor.
 *  G4. O pedido fica no endereço enquanto o editor está aberto e não reabre o editor de novo; o voltar do aparelho ou
 *      do navegador (o Mapa Geral fica escondido) fecha o editor, sem deixá-lo aberto escondido.
 *  G5. Aberto pelo Mapa Geral (o "+" dele), o editor não volta ao cadastro.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';

const sessao = vi.hoisted(() => ({ usuario: null, permissoes: null }));
const dados = vi.hoisted(() => ({ porEmpresa: {} }));
const avisos = vi.hoisted(() => ({ erros: /** @type {string[]} */ ([]) }));
const editor = vi.hoisted(() => ({ montagens: 0 }));

vi.mock('sonner', async (importOriginal) => {
  const t = /** @type {any} */ (() => {});
  for (const k of ['success', 'warning', 'info', 'message', 'dismiss', 'loading', 'custom']) t[k] = () => {};
  t.error = (m) => { avisos.erros.push(String(m)); };
  return { ...(await importOriginal()), toast: t };
});
vi.mock('@/lib/AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({ clienteId: 'tenant-1', isAuthenticated: true, logout: vi.fn() }),
}));
vi.mock('@/services/sessionService', async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    getCurrentUser: vi.fn(async () => sessao.usuario),
    carregarPermissaoEfetiva: vi.fn(async (u) => orig.permissaoEfetiva(u, sessao.permissoes)),
  };
});
vi.mock('@/services/mapaCacheService', () => ({
  getMapaCachedData: () => Promise.resolve([]),
  refreshMapaCacheEntry: (k, emp) => Promise.resolve(dados.porEmpresa[emp]?.[k] ?? []),
  updateMapaCachedData: () => Promise.resolve([]),
}));
vi.mock('@/services/mapaService', async (importOriginal) => ({
  ...(await importOriginal()),
  listarSetoresAtivos: async () => [],
  listarAreasAtivas: async () => [],
  listarBebedourosAtivos: async () => [],
}));
vi.mock('@/services/bebedouroDataService', async (importOriginal) => ({
  ...(await importOriginal()),
  listarBebedouros: async () => [],
}));
vi.mock('@/lib/maplibre/falhaWebGL', async (importOriginal) => ({ ...(await importOriginal()), navegadorTemWebGL: () => true }));
vi.mock('@/lib/maplibre/lifecycle.js', async (importOriginal) => {
  const real = await importOriginal();
  const mapaFalso = () => {
    const ouvintes = new Map();
    const map = {
      on(ev, fn) { if (!ouvintes.has(ev)) ouvintes.set(ev, new Set()); ouvintes.get(ev).add(fn); return map; },
      off(ev, fn) { ouvintes.get(ev)?.delete(fn); return map; },
      getCenter: () => ({ lat: -15, lng: -47 }),
      getZoom: () => 15,
      setMinZoom() {}, setMaxZoom() {},
      isStyleLoaded: () => true,
      jumpTo() {}, fitBounds() {}, resize() {},
    };
    setTimeout(() => { for (const fn of [...(ouvintes.get('load') || [])]) fn({}); }, 0);
    return map;
  };
  return { ...real, createEditorMap: () => ({ map: mapaFalso(), dispose: () => {}, getCancelled: () => false }) };
});
vi.mock('@/components/mapa/useMapRenderer', () => {
  const nada = () => {};
  const renderer = {
    clearAll: nada, ensureLayers: nada, hitArea: () => false, setEstiloPasto: nada, syncAreas: nada, syncLabels: nada, syncPontos: nada,
    syncLinhas: nada, syncPontosSuplementacao: nada, syncLotes: nada, syncTarefas: nada, syncUserLocation: nada,
  };
  return { default: () => renderer };
});
vi.mock('@/components/mapa/useBasemap', () => {
  const estado = { basemapId: 'satelite', status: 'pronto', provedor: 'teste', mensagem: null, atribuicao: null, setBasemap: () => {}, retry: () => {} };
  return { default: () => estado };
});
// o editor falso: mostra o pedido recebido (a ação, o tipo e o id do item achado no mapa) e fecha como o de verdade
vi.mock('@/components/mapa/EditorNoMapa.jsx', async () => {
  const { useEffect } = await import('react');
  return {
    default: function EditorFalso(p) {
      useEffect(() => { editor.montagens += 1; }, []);
      return (
        <div data-testid="editor-aberto" data-acao={p.pedido?.acao ?? ''} data-tipo={p.pedido?.tipo ?? ''} data-item={p.pedido?.item?.id ?? ''} data-so-regua={String(!!p.soRegua)}>
          <button type="button" onClick={p.onFechar}>fechar editor</button>
        </div>
      );
    },
  };
});

const EMPRESA = 'emp-1';
const quadrado = (lat) => ({ coords: [[lat, -47], [lat, -47.01], [lat - 0.01, -47.01], [lat - 0.01, -47]] });
const A1 = { id: 'a1', empresa_id: EMPRESA, ativo: true, nome: 'PASTO 1', coordenadas: quadrado(-15) };
const L1 = { id: 'l1', empresa_id: EMPRESA, nome: 'CERCA', coordenadas: { coords: [[-15, -47], [-15.01, -47.01]] } };
const P1 = { id: 'p1', empresa_id: EMPRESA, nome: 'PORTEIRA', tipo: 'Porteira', coordenadas: { lat: -15.005, lng: -47.005 } };

const operador = { id: 'u-op', login: 'vaqueiro', email: 'vaqueiro', nome: 'Vaqueiro', cliente_id: 'tenant-1', administrador_fazenda: false };
const tela = (tela_id, acoes = {}) => ({ modulo_id: 'mapa', tela_id, visualizar: true, novo: false, salvar: false, editar: false, excluir: false, ...acoes });
/** Só o Cadastro do Mapa (sem a tela Mapa Geral), com as ações dadas. */
const soCadastro = (acoes) => ({
  user_email: 'vaqueiro', is_admin: false, modulos_permitidos: ['mapa'],
  permissoes_telas: [tela('pec-mapa-geral', { visualizar: false }), tela('pec-mapa-cadastro', acoes)],
  mapa_geral_permissoes: {},
});

const rota = { atual: '', voltar: /** @type {null | (() => void)} */ (null), ir: /** @type {null | ((u: string) => void)} */ (null) };
let MapaGeral = /** @type {any} */ (null);
/** Como o AppRouteContent: o Mapa Geral fica montado e escondido (`ativo={false}`) fora da rota dele. */
function Casca() {
  const l = useLocation();
  const navegar = useNavigate();
  rota.atual = `${l.pathname}${l.search}`;
  rota.voltar = () => navegar(-1);
  rota.ir = (u) => navegar(u);
  return <MapaGeral ativo={l.pathname === '/mapageral'} />;
}
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 120)); });
const abrir = async (entradas) => {
  MapaGeral = (await import('@/pages/MapaGeral')).default;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(<MemoryRouter initialEntries={entradas} initialIndex={entradas.length - 1}><QueryClientProvider client={client}><Casca /></QueryClientProvider></MemoryRouter>);
  });
  await assentar();
};
const aberto = () => screen.queryByTestId('editor-aberto');

beforeEach(() => {
  cleanup();
  localStorage.clear();
  localStorage.setItem('empresa_selecionada_id', EMPRESA);
  sessao.usuario = operador;
  sessao.permissoes = soCadastro({ novo: true, editar: true });
  dados.porEmpresa = { [EMPRESA]: { areas: [A1], linhas: [L1], pontos: [P1] } };
  avisos.erros = [];
  editor.montagens = 0;
});
afterEach(cleanup);

describe('G1 — D408 "+ Novo": o editor abre já no tipo e volta ao cadastro, na aba dele', () => {
  it.each([
    ['area', 'aba=areas'],
    ['linha', 'aba=linhas'],
    ['ponto', 'aba=pontos'],
  ])('novo %s', async (tipo, aba) => {
    await abrir(['/mapacadastro', `/mapageral?editor=novo&tipo=${tipo}`]);
    await waitFor(() => expect(aberto()).not.toBeNull());
    expect(aberto().dataset).toMatchObject({ acao: 'novo', tipo, item: '', soRegua: 'false' });
    expect(rota.atual, 'o pedido fica no endereço enquanto o editor está aberto').toBe(`/mapageral?editor=novo&tipo=${tipo}`);
    await act(async () => { fireEvent.click(screen.getByText('fechar editor')); });
    await assentar();
    expect(rota.atual).toBe(`/mapacadastro?${aba}`);
    expect(aberto()).toBeNull();
    // a volta ficou no lugar do endereço do pedido: voltar não reabre o editor
    await act(async () => { rota.voltar(); });
    await assentar();
    expect(rota.atual).toBe('/mapacadastro');
    expect(aberto()).toBeNull();
  });
});

describe('G2 — D408 "Editar no mapa": o editor abre na edição do item do mapa', () => {
  it.each([
    ['area', 'a1', 'aba=areas'],
    ['linha', 'l1', 'aba=linhas'],
    ['ponto', 'p1', 'aba=pontos'],
  ])('editar %s', async (tipo, id, aba) => {
    await abrir(['/mapacadastro', `/mapageral?editor=editar&tipo=${tipo}&id=${id}`]);
    await waitFor(() => expect(aberto()).not.toBeNull());
    expect(aberto().dataset).toMatchObject({ acao: 'editar', tipo, item: id });
    await act(async () => { fireEvent.click(screen.getByText('fechar editor')); });
    await assentar();
    expect(rota.atual).toBe(`/mapacadastro?${aba}`);
  });

  it('o lote de pontos (D-PROD-405) segue igual: abre o lote e volta à aba Pontos', async () => {
    await abrir(['/mapacadastro', '/mapageral?editor=pontos-lote']);
    await waitFor(() => expect(aberto()).not.toBeNull());
    expect(aberto().dataset).toMatchObject({ acao: 'lote', tipo: 'ponto' });
    await act(async () => { fireEvent.click(screen.getByText('fechar editor')); });
    await assentar();
    expect(rota.atual).toBe('/mapacadastro?aba=pontos');
  });
});

describe('G3 — D408 pedido inválido ou sem a ação certa: avisa e volta, sem abrir o editor', () => {
  it('tipo desconhecido', async () => {
    await abrir(['/mapacadastro', '/mapageral?editor=novo&tipo=curral']);
    await waitFor(() => expect(rota.atual).toBe('/mapacadastro?aba=areas'));
    expect(avisos.erros).toEqual(['Não foi possível abrir o editor do mapa: o pedido do cadastro não é válido.']);
    expect(editor.montagens).toBe(0);
  });

  it('edição sem o id', async () => {
    await abrir(['/mapacadastro', '/mapageral?editor=editar&tipo=linha']);
    await waitFor(() => expect(rota.atual).toBe('/mapacadastro?aba=linhas'));
    expect(avisos.erros).toHaveLength(1);
    expect(editor.montagens).toBe(0);
  });

  it('id que não está no mapa (as listas já lidas)', async () => {
    await abrir(['/mapacadastro', '/mapageral?editor=editar&tipo=ponto&id=nao-existe']);
    await waitFor(() => expect(rota.atual).toBe('/mapacadastro?aba=pontos'));
    expect(avisos.erros).toEqual(['Não achei este ponto no mapa. Atualize o cadastro e tente de novo.']);
    expect(editor.montagens).toBe(0);
  });

  it('sem "novo" o "+ Novo" não abre; sem "editar" o "Editar no mapa" não abre', async () => {
    sessao.permissoes = soCadastro({ editar: true });
    await abrir(['/mapacadastro', '/mapageral?editor=novo&tipo=area']);
    await waitFor(() => expect(rota.atual).toBe('/mapacadastro?aba=areas'));
    expect(avisos.erros).toEqual(['Você não tem permissão para cadastrar no mapa.']);
    cleanup();
    avisos.erros = [];
    sessao.permissoes = soCadastro({ novo: true });
    await abrir(['/mapacadastro', '/mapageral?editor=editar&tipo=area&id=a1']);
    await waitFor(() => expect(rota.atual).toBe('/mapacadastro?aba=areas'));
    expect(avisos.erros).toEqual(['Você não tem permissão para editar no mapa.']);
    expect(editor.montagens).toBe(0);
  });
});

describe('G4 — D408 o voltar do aparelho ou do navegador com o editor aberto pelo cadastro', () => {
  it('volta ao cadastro e o editor fecha (não fica aberto escondido); o Mapa Geral depois abre sem ele', async () => {
    await abrir(['/mapacadastro', '/mapageral?editor=editar&tipo=area&id=a1']);
    await waitFor(() => expect(aberto()).not.toBeNull());
    await act(async () => { rota.voltar(); });
    await assentar();
    expect(rota.atual).toBe('/mapacadastro');
    expect(aberto(), 'o editor fechou com o Mapa Geral escondido').toBeNull();
    // o Mapa Geral aberto de novo (sem pedido) não traz o editor de antes
    await act(async () => { rota.ir('/mapageral'); });
    await assentar();
    expect(aberto()).toBeNull();
    // e um pedido novo abre o editor de novo, uma vez só
    const antes = editor.montagens;
    await act(async () => { rota.ir('/mapageral?editor=novo&tipo=linha'); });
    await assentar();
    expect(aberto()?.dataset.tipo).toBe('linha');
    expect(editor.montagens).toBe(antes + 1);
  });
});

describe('G5 — D408 aberto pelo próprio Mapa Geral, o editor não leva ao cadastro', () => {
  it('a régua abre e fecha no Mapa Geral', async () => {
    sessao.permissoes = { ...soCadastro({ novo: true }), permissoes_telas: [tela('pec-mapa-geral'), tela('pec-mapa-cadastro', { novo: true })] };
    await abrir(['/mapageral']);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Medir distância e área' })); });
    await assentar();
    expect(aberto()?.dataset).toMatchObject({ soRegua: 'true', acao: '' });
    await act(async () => { fireEvent.click(screen.getByText('fechar editor')); });
    await assentar();
    expect(rota.atual).toBe('/mapageral');
    expect(aberto()).toBeNull();
  });
});
