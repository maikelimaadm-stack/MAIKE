/**
 * D-PROD-333 — cadastro do mapa no celular:
 *  - "+" da aba Pontos abre o cadastro direto no ponto (`/mapacadastro?novo=ponto`); desde a D-PROD-408 esse pedido
 *    antigo segue para o editor do Mapa Geral (`/mapageral?editor=novo&tipo=ponto`), como o "+ Novo" do cadastro;
 *  - o cadastro por GPS (e o desenho antigo do cadastro com "Usar minha localização") saiu: o cadastro no mapa é
 *    feito no editor do Mapa Geral.
 * O botão "Novo ponto" no Mapa Geral está em mapaFocoBarraV12.test.jsx (BARRA-9).
 */
import React, { useContext } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MobileSheetPortalCtx } from '@/components/common/MobileSheet';

const capturado = vi.hoisted(() => ({ ponto: null, alvo: undefined, aoCarregar: [] }));

vi.mock('maplibre-gl', () => {
  const Map = vi.fn(function Map() {
    return {
      dragPan: { disable: vi.fn(), enable: vi.fn() },
      touchZoomRotate: { disableRotation: vi.fn() },
      addControl: vi.fn(), remove: vi.fn(), getZoom: () => 14, setZoom: vi.fn(), setCenter: vi.fn(), fitBounds: vi.fn(), jumpTo: vi.fn(),
      isStyleLoaded: () => true, project: vi.fn(() => ({ x: 0, y: 0 })), unproject: vi.fn(() => ({ lng: 0, lat: 0 })),
      getSource: () => null, getLayer: () => null, addSource: vi.fn(), addLayer: vi.fn(), setPaintProperty: vi.fn(), setStyle: vi.fn(),
      queryRenderedFeatures: vi.fn(() => []), once: vi.fn(), off: vi.fn(),
      on: vi.fn((ev, a) => { if (ev === 'load' && typeof a === 'function') capturado.aoCarregar.push(a); }), getCanvas: () => document.createElement('canvas'),
    };
  });
  class LngLatBounds { extend() { return this; } }
  const Marker = vi.fn(function Marker() {
    const m = { setLngLat: () => m, addTo: () => m, remove: vi.fn(), getElement: () => document.createElement('div'), on: vi.fn() };
    return m;
  });
  return { default: { Map, NavigationControl: vi.fn(), Marker, LngLatBounds }, Map, NavigationControl: vi.fn(), Marker, LngLatBounds };
});
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
vi.mock('@/hooks/useEmpresaSelecionadaId', () => ({ useEmpresaSelecionadaId: () => 'emp-1' }));
vi.mock('@/services/mapaService', () => ({
  listarAreasAtivas: vi.fn(async () => []),
  listarPontosAtivos: vi.fn(async () => []),
  listarLinhasAtivas: vi.fn(async () => []),
  listarIconesAtivos: vi.fn(async () => []),
  listarSetoresAtivos: vi.fn(async () => []),
  listarPontosSuplementacaoDaEmpresa: vi.fn(async () => []),
  listarBebedourosAtivos: vi.fn(async () => []),
}));
/** O formulário de ponto falso guarda o que recebeu e para onde as listas dele abririam. */
function PontoFalso(props) {
  capturado.ponto = props;
  capturado.alvo = useContext(MobileSheetPortalCtx);
  return <p>formulário do ponto</p>;
}
vi.mock('@/components/mapa/FormularioPonto', () => ({ default: PontoFalso, FORMULARIO_PONTO_ID: 'f-ponto' }));
vi.mock('@/components/mapa/FormularioArea', () => ({ default: () => null, FORMULARIO_AREA_ID: 'f-area' }));
vi.mock('@/components/mapa/FormularioLinha', () => ({ default: () => null, FORMULARIO_LINHA_ID: 'f-linha' }));
vi.mock('@/components/mapa/cadastro/TelaCadastroMapa', () => ({ default: () => <p>lista do cadastro</p> }));
vi.mock('@/components/mapa/cadastro/AcoesEmLoteAreas', () => ({ default: () => null }));
vi.mock('@/components/mapa/importacaoAreas/ImportarAreasDialog', () => ({ default: () => null }));
vi.mock('@/components/mapa/SelecaoAreasMapa', () => ({ default: () => null }));

const AQUI = { latitude: -15.6, longitude: -56.1, accuracy: 4 };
let qc;
const rota = { atual: '' };
function SondaDeRota() {
  const l = useLocation();
  rota.atual = `${l.pathname}${l.search}`;
  return null;
}
const geolocalizacaoOriginal = navigator.geolocation;

beforeEach(() => {
  cleanup();
  capturado.ponto = null;
  capturado.alvo = undefined;
  capturado.aoCarregar = [];
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      watchPosition: vi.fn(() => 1),
      clearWatch: vi.fn(),
      getCurrentPosition: vi.fn((ok) => ok({ coords: AQUI, timestamp: Date.now() })),
    },
  });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocalizacaoOriginal });
});

describe('D-PROD-333 — "+" da aba Pontos abre o cadastro direto no ponto', () => {
  it('D408: /mapacadastro?novo=ponto segue para o editor do Mapa Geral, sem mostrar a lista nem o desenho antigo', async () => {
    const { default: MapaCadastro } = await import('@/pages/MapaCadastro.jsx');
    await act(async () => {
      render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={['/mapacadastro?novo=ponto']}><SondaDeRota /><MapaCadastro /></MemoryRouter></QueryClientProvider>);
    });
    expect(screen.queryByText('lista do cadastro')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Usar minha localização' })).toBeNull();
    expect(rota.atual, 'no lugar do endereço antigo: voltar não cai de novo nele').toBe('/mapageral?editor=novo&tipo=ponto');
  });

  it('sem o pedido, o cadastro abre na lista, como antes', async () => {
    const { default: MapaCadastro } = await import('@/pages/MapaCadastro.jsx');
    await act(async () => {
      render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={['/mapacadastro']}><MapaCadastro /></MemoryRouter></QueryClientProvider>);
    });
    expect(screen.getByText('lista do cadastro')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Usar minha localização' })).toBeNull();
  });
});

