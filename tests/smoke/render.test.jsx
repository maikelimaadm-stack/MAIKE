import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import React from 'react';
import { AuthProvider } from '@/lib/AuthContext';

// ── Nenhuma chamada real à Base44 ─────────────────────────────────────────
vi.mock('@/api/base44Client', async () => {
  const { createBase44Stub } = await import('./base44Stub.js');
  return { base44: createBase44Stub() };
});
vi.mock('@/apis/_core/nativeHttpClient.js', () => ({
  nativeRequest: vi.fn(async () => []),
}));

// O cache offline usa IndexedDB, que não existe no jsdom. Desde a P1.2 a
// política vive em `@/services/mapaCacheService`; o arquivo antigo não existe
// mais e não há shim com o nome anterior.
vi.mock('@/services/mapaCacheService', () => ({
  getMapaCachedData: () => Promise.resolve([]),
  refreshMapaCacheEntry: () => Promise.resolve([]),
  updateMapaCachedData: () => Promise.resolve([]),
  warmMapaCache: () => Promise.resolve(),
}));

const wrapper = ({ children }) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('empresa_selecionada_id', 'empresa-smoke');
});

describe('MapaGeral — superfície primária', () => {
  // D-PROD-65: Mapa Geral é MapLibre. Sem chave Google ele continua abrindo (ruas);
  // no jsdom não há WebGL — a tela mostra fallback controlado, não fica em branco.
  it('sem WebGL/chave, mostra fallback controlado e não fica em branco', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', '');
    const { default: MapaGeral } = await import('@/pages/MapaGeral');

    const { container } = render(<MapaGeral />, { wrapper });

    await waitFor(() => {
      expect(screen.getByText('Mapa indisponível')).toBeInTheDocument();
    });

    expect(screen.getByText(/WebGL/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
    expect(container.textContent.trim().length).toBeGreaterThan(0);
    expect(container.querySelectorAll('*').length).toBeGreaterThan(10);
  });

  it('a mensagem de fallback não vaza nenhuma chave', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'AIzaFAKEFAKEFAKEFAKEFAKE');
    // D-PROD-445: com a chave, o mapa do Google é sempre o mapa; só a falha dele nesta sessão leva ao outro mapa,
    // que no jsdom (sem WebGL) mostra o fallback
    sessionStorage.setItem('mk_mapa_google_falhou', '1');
    const { default: MapaGeral } = await import('@/pages/MapaGeral');
    const { container } = render(<MapaGeral />, { wrapper });

    await waitFor(() => expect(screen.getByText('Mapa indisponível')).toBeInTheDocument());
    expect(container.innerHTML).not.toMatch(/AIza[0-9A-Za-z_-]{10,}/);
  });
});

describe('MapaCadastro — editor geográfico', () => {
  it('inicializa com o SDK do Google Maps mockado', async () => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'chave-de-teste');

    const listener = { remove: vi.fn() };
    const mapsStub = {
      Map: vi.fn(() => ({
        addListener: vi.fn(() => listener),
        setOptions: vi.fn(),
        fitBounds: vi.fn(),
        getZoom: vi.fn(() => 15),
        setZoom: vi.fn(),
        getProjection: vi.fn(() => null),
      })),
      OverlayView: class {
        setMap() {}
        getPanes() {
          return { overlayLayer: document.createElement('div') };
        }
        getProjection() {
          return null;
        }
      },
      Marker: vi.fn(() => ({ setMap: vi.fn(), addListener: vi.fn(), setIcon: vi.fn() })),
      Polygon: vi.fn(() => ({ setMap: vi.fn(), addListener: vi.fn(), setOptions: vi.fn() })),
      Polyline: vi.fn(() => ({ setMap: vi.fn(), addListener: vi.fn() })),
      LatLngBounds: vi.fn(() => ({ extend: vi.fn(), isEmpty: () => true })),
      LatLng: vi.fn(),
      Size: vi.fn(),
      Point: vi.fn(),
      SymbolPath: { CIRCLE: 0 },
      geometry: { spherical: { computeDistanceBetween: vi.fn(() => 0) } },
      event: { addListenerOnce: vi.fn(), removeListener: vi.fn(), clearInstanceListeners: vi.fn() },
    };
    vi.stubGlobal('google', { maps: mapsStub });
    window.google = { maps: mapsStub };

    const { default: MapaCadastro } = await import('@/pages/MapaCadastro');
    const { container } = render(<MapaCadastro />, { wrapper });

    await waitFor(() => {
      expect(container.querySelectorAll('*').length).toBeGreaterThan(10);
    });

    delete window.google;
  });
});

describe('App — montagem completa', () => {
  /**
   * Monta o `App` real com o `useAuth` substituído pelo estado que se quer
   * observar.
   *
   * O mock antigo trazia a forma pré-P4.0 (`navigateToLogin`, sem
   * `isAuthenticated`). O teste continuava passando — a asserção era só
   * "montou mais de cinco elementos" — mas tinha deixado de provar o que o
   * nome dizia: sem `isAuthenticated`, o `App` caía no formulário de login.
   */
  const montarAppCom = async (auth) => {
    vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', '');
    vi.resetModules();

    vi.doMock('@/lib/AuthContext', () => ({
      AuthProvider: ({ children }) => <>{children}</>,
      useAuth: () => ({
        isLoadingAuth: false,
        isLoadingPublicSettings: false,
        authError: null,
        isAuthenticated: false,
        sessionValidationError: null,
        entrar: vi.fn(),
        revalidarSessao: vi.fn(),
        logout: vi.fn(),
        ...auth,
      }),
    }));

    const { default: App } = await import('@/App');
    return render(<App />);
  };

  it('monta com autenticação e providers mockados', async () => {
    const { container } = await montarAppCom({ isAuthenticated: true });

    await waitFor(() => {
      expect(container.querySelectorAll('*').length).toBeGreaterThan(5);
    });
    // D-PROD-504: a raiz abre o Início, que carrega sob demanda — espera ele chegar aqui, não no teste seguinte.
    expect(await screen.findByTestId('tela-inicio', {}, { timeout: 5000 })).toBeInTheDocument();

    expect(container.innerHTML).not.toMatch(/AIza[0-9A-Za-z_-]{10,}/);
    vi.doUnmock('@/lib/AuthContext');
  });

  it('P4R1-T06 — durante indisponibilidade não mostra login NEM conteúdo protegido', async () => {
    // As duas ausências são o ponto. Mostrar o login diria "sua senha não
    // serve" quando o servidor apenas não respondeu; mostrar o aplicativo
    // seria confiar num token que ninguém validou.
    await montarAppCom({
      isAuthenticated: false,
      sessionValidationError: 'Serviço de dados indisponível no momento.',
    });

    expect(await screen.findByText('Não foi possível validar sua sessão.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();

    // Login ausente: nenhum campo de credencial na tela.
    expect(screen.queryByLabelText('Cliente')).toBeNull();
    expect(screen.queryByLabelText('Usuário')).toBeNull();
    expect(screen.queryByLabelText('Senha')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Entrar' })).toBeNull();

    // Conteúdo protegido ausente: nenhuma navegação do aplicativo.
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Mapa Geral/i);

    vi.doUnmock('@/lib/AuthContext');
  });

  it('P4R1-T06b — sem sessão e sem falha de validação, o login aparece', async () => {
    // Controle positivo: o ramo de indisponibilidade não pode ter engolido o
    // caminho normal de "precisa entrar". A tela de login agora é /entrar: em `/`,
    // no navegador comum, o site institucional aparece (SITE-01).
    window.history.replaceState({}, '', '/entrar');
    await montarAppCom({ isAuthenticated: false, sessionValidationError: null });

    expect(await screen.findByLabelText('Usuário')).toBeInTheDocument();
    expect(screen.queryByLabelText('Cliente')).toBeNull();
    expect(screen.getByLabelText('Senha')).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível validar sua sessão.')).toBeNull();

    window.history.replaceState({}, '', '/');
    vi.doUnmock('@/lib/AuthContext');
  });
});
