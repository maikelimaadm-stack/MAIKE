/**
 * D-PROD-218 — barra do topo do Mapa Geral (⚙ · Lotes · Áreas · Pontos · Tarefas · Atividades, D-PROD-642) e o
 * foco do mapa. A parte integrada monta o MapaGeral REAL com os mesmos mocks
 * de borda de mapaPreferenciasIntegrada (cache do mapa, sessão, MapLibre falso
 * e renderer que registra a última chamada de cada `sync*`): o que o mapa
 * DESENHA em cada foco é lido dos argumentos do renderer.
 *
 * BARRA-1  regra pura do foco (src/lib/mapaFoco.js).
 * BARRA-2  barra: ⚙ "Filtros", segmentos por permissão, aria-pressed, Tarefas
 *          liga o foco (D-PROD-321: a lista abre pelo cartão de baixo do mapa), setas.
 * BARRA-3  MapaGeral: argumentos dos renderer.sync* em Lotes, Áreas, Pontos e Tarefas, e o
 *          cartão de baixo de cada aba; movimentações lidas só quando a cor pede e relidas
 *          no servidor pela atualização do mapa.
 * BARRA-4  rótulo da área: o texto embaixo do nome (UA, descanso, ocupação) não aparece em Pontos nem em Tarefas
 *          (D-PROD-471), só em Lotes (e em Áreas, D-PROD-642) com a cor "UA por hectare" ou "Situação do pasto".
 * BARRA-5  perdeu a permissão do foco atual → volta para Lotes.
 * BARRA-14 D-PROD-646 (C3): filtros e resumo da aba Atividades — valem só nela, pintam, escondem pastos, resumem e
 *          filtram a lista.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';

import MapaControlesMobile from '@/components/mapa/MapaControlesMobile';
import { FOCOS_MAPA, FOCO_PADRAO, acoesDoFoco, camadasDoFoco, coloracaoDoFoco, focoEmVigor, focosPermitidos, tiposDoEditor } from '@/lib/mapaFoco';
import { salvarFiltrosMapaGeral } from '@/lib/mapaGeralFiltrosStorage';

const sessao = vi.hoisted(() => ({ usuario: null, permissoes: null }));
/**
 * Dados "do servidor" por empresa, a cópia local (o IndexedDB do cache do mapa),
 * as chaves pedidas ao cache e, dessas, as pedidas com `force: true`.
 */
const dados = vi.hoisted(() => ({ porEmpresa: {}, local: {}, pedidas: [], forcadas: [] }));
const mapa = vi.hoisted(() => ({ atual: null }));
/** Última chamada de cada `sync*` do renderer: é o que aparece no mapa. */
const desenho = vi.hoisted(() => ({ ultimo: {} }));
/** D-PROD-561: os lançamentos de atividade "do servidor" (a aba Atividades). */
const atividades = vi.hoisted(() => ({ processos: [], avulsos: [], escala: [], conclusoes: [] }));

vi.mock('@/lib/AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({ clienteId: 'tenant-1', isAuthenticated: true, logout: vi.fn() }),
}));
vi.mock('@/services/sessionService', async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    getCurrentUser: vi.fn(async () => sessao.usuario),
    carregarPermissaoEfetiva: vi.fn(
      (u) => new Promise((ok) => setTimeout(() => ok(orig.permissaoEfetiva(u, sessao.permissoes ?? linha())), 20))
    ),
  };
});
vi.mock('@/services/tarefaCadastroService', async (importOriginal) => ({
  ...(await importOriginal()),
  listarProcessosArea: vi.fn(async () => atividades.processos),
  listarAvulsos: vi.fn(async () => atividades.avulsos),
  listarAreasDaFazenda: vi.fn(async () => []),
  listarTiposAtividade: vi.fn(async () => [{ id: 'tp1', nome: 'Roçada', ativo: true, medido_em: 'HA' }]),
  listarDepositosParaProcesso: vi.fn(async () => []),
  listarProdutosParaProcesso: vi.fn(async () => []),
  listarMaquinasParaProcesso: vi.fn(async () => []),
  listarImplementosParaProcesso: vi.fn(async () => []),
  listarFuncionariosParaProcesso: vi.fn(async () => []),
}));
// D-PROD-646: as máquinas do serviço e os serviços concluídos "do servidor" (a situação "em andamento" da aba).
vi.mock('@/services/maquinasServicoService', async (importOriginal) => ({
  ...(await importOriginal()),
  listarMaquinasDoServico: vi.fn(async () => atividades.escala),
  listarServicosConcluidos: vi.fn(async () => atividades.conclusoes),
  listarDiarioDasMaquinas: vi.fn(async () => []),
}));
vi.mock('@/services/mapaCacheService', () => ({
  getMapaCachedData: () => Promise.resolve([]),
  // Como o serviço real dentro da janela de 60 s: sem `force`, uma chave já
  // lida devolve a cópia local; com `force`, vai ao servidor e troca a cópia.
  refreshMapaCacheEntry: (k, emp, opts) => {
    const forcar = opts?.force === true;
    dados.pedidas.push(k);
    if (forcar) dados.forcadas.push(k);
    if (!dados.local[emp]) dados.local[emp] = {};
    const local = dados.local[emp];
    if (forcar || !(k in local)) local[k] = dados.porEmpresa[emp]?.[k] ?? [];
    return Promise.resolve(local[k]);
  },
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
// A Gestão de Tarefas que JÁ existe (o diálogo é o real; o painel fica de fora).
vi.mock('@/components/mapa/TarefasMapaPanel', async () => {
  const { createElement } = await import('react');
  // D-PROD-321: guarda as props (o "Nova tarefa" passa o local pela posição do celular).
  return { default: (props) => { globalThis.__painelTarefas = props; return createElement('p', null, 'Lista de tarefas'); } };
});
// D-PROD-325: os detalhes da tarefa ficam de fora (guarda as props: o ‹ Voltar só existe vindo da lista).
vi.mock('@/components/mapa/DetalhesTarefaMapa', async () => {
  const { createElement } = await import('react');
  return { default: (props) => { globalThis.__detalhesTarefa = props; return createElement('p', null, `Detalhes de ${props.tarefa?.titulo}`); } };
});
vi.mock('@/lib/maplibre/falhaWebGL', async (importOriginal) => ({
  ...(await importOriginal()),
  navegadorTemWebGL: () => true,
}));
vi.mock('@/lib/maplibre/lifecycle.js', async (importOriginal) => {
  const real = await importOriginal();
  const criarMapaFalso = () => {
    const ouvintes = new Map();
    let centro = { lat: -10, lng: -50 };
    let zoom = 15;
    const map = {
      fits: [],
      on(ev, fn) {
        if (!ouvintes.has(ev)) ouvintes.set(ev, new Set());
        ouvintes.get(ev).add(fn);
        return map;
      },
      off(ev, fn) {
        ouvintes.get(ev)?.delete(fn);
        return map;
      },
      disparar(ev) {
        for (const fn of [...(ouvintes.get(ev) || [])]) fn({});
      },
      getCenter: () => ({ ...centro }),
      getZoom: () => zoom,
      setMinZoom() {},
      setMaxZoom() {},
      isStyleLoaded: () => true,
      jumpTo({ center, zoom: z }) {
        centro = { lng: center[0], lat: center[1] };
        if (Number.isFinite(z)) zoom = z;
        map.disparar('moveend');
      },
      fitBounds(b) {
        map.fits.push(b);
        map.disparar('moveend');
      },
    };
    setTimeout(() => map.disparar('load'), 0);
    return map;
  };
  return {
    ...real,
    createEditorMap: () => {
      const map = criarMapaFalso();
      mapa.atual = map;
      return { map, dispose: () => {}, getCancelled: () => false };
    },
  };
});
// D-PROD-385: a régua e o "+" abrem o editor no próprio mapa (carregado sob demanda); aqui, um falso que mostra as props.
vi.mock('@/components/mapa/EditorNoMapa.jsx', () => ({
  default: (p) => (globalThis.__editorDoMapa = p,
    <div data-testid="editor-aberto" data-so-regua={String(!!p.soRegua)} data-pode={JSON.stringify(p.pode)} data-tem-mapa={String(typeof p.mapa?.aoMudarCamera === 'function')}>
      <button type="button" onClick={p.onFechar}>fechar editor</button>
    </div>
  ),
}));
vi.mock('@/components/mapa/useMapRenderer', () => {
  const registrar = (nome) => (...args) => { desenho.ultimo[nome] = args; };
  // Objeto ÚNICO: `clearAll` precisa ser estável (o init do mapa depende dele).
  const renderer = {
    clearAll: () => {},
    ensureLayers: () => {},
    hitArea: () => false,
    setEstiloPasto: registrar('estilo'),
    syncAreas: registrar('areas'),
    syncLabels: registrar('rotulos'),
    syncPontos: registrar('pontos'),
    syncLinhas: registrar('linhas'),
    syncPontosSuplementacao: registrar('suplementacao'),
    syncLotes: registrar('lotes'),
    syncTarefas: registrar('tarefas'),
    syncUserLocation: registrar('localizacao'),
  };
  return { default: () => renderer };
});
vi.mock('@/components/mapa/useBasemap', () => {
  const estado = { basemapId: 'satelite', status: 'pronto', provedor: 'teste', mensagem: null, atribuicao: null, setBasemap: () => {}, retry: () => {} };
  return { default: () => estado };
});

/** Linha Permissao do operador "ana" (tela do mapa visível). */
function linha(mapaGeral = {}, telasExtras = []) {
  return {
    user_email: 'ana', is_admin: false,
    modulos_permitidos: ['mapa', ...telasExtras.map((t) => t.modulo_id)],
    permissoes_telas: [{ modulo_id: 'mapa', tela_id: 'pec-mapa-geral', visualizar: true }, ...telasExtras],
    mapa_geral_permissoes: mapaGeral,
  };
}
const TELA_TAREFAS = { modulo_id: 'gestao-tarefas', tela_id: 'gt-lancamentos', visualizar: true };
const ANA = { id: 'u-a', login: 'ana', email: 'ana', cliente_id: 'tenant-1', administrador_fazenda: false };
const ADMIN = { ...ANA, administrador_fazenda: true };
const ESCOPO = { clienteId: 'tenant-1', login: 'ana', empresaId: 'emp-1' };

/** "AAAA-MM-DD" de `dias` atrás, no dia civil local (o que a situação do pasto lê). */
const diaCivilAtras = (dias) => {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  const dd = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
};
const quadrado = (lat, lng) => ({ coords: [
  { lat, lng }, { lat, lng: lng - 0.01 }, { lat: lat - 0.01, lng: lng - 0.01 }, { lat: lat - 0.01, lng },
] });
const area = (id, lat, extra = {}) => ({ id, empresa_id: 'emp-1', ativo: true, nome: id.toUpperCase(), setor_id: 's1', coordenadas: quadrado(lat, -47), ...extra });
// A1 com gado e hectares; A2 sem gado, em descanso há 21 dias; A3 sem gado nem
// histórico; A4 com gado e sem hectares.
const A1 = area('a1', -15, { tamanho_hectares: 4 });
const A2 = area('a2', -15.02, { tamanho_hectares: 6 });
const A3 = area('a3', -15.04, { tamanho_hectares: 3 });
const A4 = area('a4', -15.06);
const LOTES = [
  { id: 'l1', empresa_id: 'emp-1', status: 'Ativo', area_atual_id: 'a1', categoria: 'BOI', quantidade_cabecas: 10, peso_medio_kg: 450 },
  { id: 'l2', empresa_id: 'emp-1', status: 'Ativo', area_atual_id: 'a4', categoria: 'VACA', quantidade_cabecas: 3, peso_medio_kg: 300 },
];
const MOVIMENTACOES = [
  { id: 'm1', empresa_id: 'emp-1', tipo: 'Transferência de Área', lote_id: 'l1', area_origem_id: 'a2', area_destino_id: 'a1', data_movimentacao: diaCivilAtras(21) },
];
/** Chega ao servidor com o mapa já aberto: a saída do A3, há 5 dias. */
const SAIDA_DO_A3 = { id: 'm2', empresa_id: 'emp-1', tipo: 'Transferência de Área', lote_id: 'l2', area_origem_id: 'a3', area_destino_id: 'a4', data_movimentacao: diaCivilAtras(5) };
const PONTOS_SUPL = [
  { id: 'c1', empresa_id: 'emp-1', status: 'Ativo', categoria_ponto: 'COCHO', area_vinculada_ids: ['a1'], coordenadas: { lat: -15.005, lng: -47.005 } },
  { id: 'd1', empresa_id: 'emp-1', status: 'Ativo', categoria_ponto: 'DEPOSITO', nome_ponto: 'DEP. 01', coordenadas: { lat: -15.006, lng: -47.006 } },
];
const TAREFAS = [
  { id: 't1', empresa_id: 'emp-1', titulo: 'Consertar cerca', area_id: 'a1', prioridade: 'Alta', status: 'Pendente' },
];

const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 120)); });

let client;
/** Onde o roteador está (D-PROD-333: o "+" de Pontos leva ao cadastro). */
const rota = { atual: '' };
function SondaDeRota() {
  const l = useLocation();
  rota.atual = `${l.pathname}${l.search}`;
  return null;
}
const permissaoCarregada = () =>
  client.getQueryCache().findAll({ queryKey: ['permissao-efetiva'] })
    .some((q) => q.state.status === 'success' && q.state.fetchStatus === 'idle');
const abrir = async () => {
  const { default: MapaGeral } = await import('@/pages/MapaGeral');
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(<MemoryRouter><SondaDeRota /><QueryClientProvider client={client}><MapaGeral /></QueryClientProvider></MemoryRouter>);
  });
  await waitFor(() => {
    expect(permissaoCarregada()).toBe(true);
    expect(mapa.atual?.fits.length).toBeGreaterThan(0);
  }, { timeout: 8000 });
  await assentar();
};
const trocarPermissao = async (registro) => {
  sessao.permissoes = registro;
  await act(async () => { await client.invalidateQueries({ queryKey: ['permissao-efetiva'] }); });
  await assentar();
};

const barra = () => within(screen.getByRole('toolbar', { name: 'Mapa' }));
const nomesDaBarra = () => barra().getAllByRole('button').map((b) => b.getAttribute('aria-label') || b.textContent);
const pressionado = (nome) => screen.getByRole('button', { name: nome, hidden: true }).getAttribute('aria-pressed');
const tocar = async (nome) => {
  await act(async () => { fireEvent.click(barra().getByRole('button', { name: nome })); });
  await assentar();
};
// D-PROD-385: o botão "Atualizar mapa" saiu; o mapa relê o servidor sozinho. Aqui, pelo mesmo aviso das gravações.
const atualizarMapa = async () => {
  await act(async () => { window.dispatchEvent(new CustomEvent('atualizar-mapa')); });
  await assentar();
};

/** O que o mapa está desenhando agora, pela última chamada de cada `sync*`. */
const noMapa = () => ({
  lotes: desenho.ultimo.lotes?.[2],
  lotesNaLista: desenho.ultimo.lotes?.[0]?.length,
  cochos: desenho.ultimo.suplementacao?.[1],
  tarefas: desenho.ultimo.tarefas?.[0]?.length,
  textoNoRotulo: typeof desenho.ultimo.rotulos?.[2] === 'function',
});
const rotulo = (a) => desenho.ultimo.rotulos?.[2]?.(a) ?? null;

beforeEach(() => {
  cleanup();
  localStorage.clear();
  localStorage.setItem('empresa_selecionada_id', 'emp-1');
  sessao.usuario = ADMIN;
  sessao.permissoes = null;
  dados.porEmpresa = {
    'emp-1': { areas: [A1, A2, A3, A4], lotes: LOTES, movimentacoes: MOVIMENTACOES, pontosSuplementacao: PONTOS_SUPL, tarefas: TAREFAS },
  };
  dados.local = {};
  dados.pedidas = [];
  dados.forcadas = [];
  desenho.ultimo = {};
  mapa.atual = null;
});
afterEach(cleanup);

describe('BARRA-1 — regra pura do foco (src/lib/mapaFoco.js)', () => {
  it('segmentos na ordem da tela; Lotes é o padrão', () => {
    // D-PROD-642: cinco abas — a antiga "Pastos" (que a barra chamava de "Pontos") virou Áreas, e Pontos é nova.
    expect(FOCOS_MAPA.map((f) => [f.id, f.rotulo])).toEqual([
      ['lotes', 'Lotes'], ['areas', 'Áreas'], ['pontos', 'Pontos'], ['tarefas', 'Tarefas'], ['atividades', 'Atividades'],
    ]);
    expect(FOCO_PADRAO).toBe('lotes');
  });

  it('focos por permissão: Lotes sempre; Áreas com "Ver áreas"; Pontos com ver pontos; Tarefas com o uso das tarefas no mapa', () => {
    expect(focosPermitidos()).toEqual(['lotes']);
    expect(focosPermitidos({ visualizarAreas: true })).toEqual(['lotes', 'areas']);
    expect(focosPermitidos({ verPontos: true })).toEqual(['lotes', 'pontos']);
    expect(focosPermitidos({ usarTarefas: true })).toEqual(['lotes', 'tarefas']);
    expect(focosPermitidos({ visualizarAreas: true, verPontos: true, usarTarefas: true })).toEqual(['lotes', 'areas', 'pontos', 'tarefas']);
    expect(focosPermitidos(/** @type {any} */ ({ visualizarAreas: 1, verPontos: 'sim', usarTarefas: 'sim' })), 'só true libera').toEqual(['lotes']);
  });

  it('D-PROD-561: a aba Atividades só com a permissão de ver atividades (e a de ver áreas, que ela pinta)', () => {
    expect(focosPermitidos({ visualizarAreas: true, verPontos: true, usarTarefas: true, verAtividades: true }))
      .toEqual(['lotes', 'areas', 'pontos', 'tarefas', 'atividades']);
    expect(focosPermitidos({ visualizarAreas: true, verAtividades: true })).toEqual(['lotes', 'areas', 'atividades']);
    expect(focosPermitidos({ verAtividades: true }), 'sem ver áreas, não há o que pintar').toEqual(['lotes']);
    expect(focosPermitidos({ verPontos: true, verAtividades: true }), 'ver pontos não basta').toEqual(['lotes', 'pontos']);
    expect(focosPermitidos({ visualizarAreas: true, usarTarefas: true }), 'sem a permissão').toEqual(['lotes', 'areas', 'tarefas']);
    expect(focosPermitidos(/** @type {any} */ ({ visualizarAreas: true, verAtividades: 1 })), 'só true libera').toEqual(['lotes', 'areas']);
    expect(focoEmVigor('atividades', ['lotes', 'areas'])).toBe('lotes');
    expect(focoEmVigor('atividades', ['lotes', 'areas', 'atividades'])).toBe('atividades');
  });

  it('foco em vigor: sem a permissão (ou desconhecido) volta para Lotes; o id antigo "pastos" vale como Áreas', () => {
    expect(focoEmVigor('areas', ['lotes', 'areas'])).toBe('areas');
    expect(focoEmVigor('pontos', ['lotes', 'areas', 'pontos'])).toBe('pontos');
    expect(focoEmVigor('pontos', ['lotes', 'areas']), 'sem ver pontos').toBe('lotes');
    expect(focoEmVigor('areas', ['lotes', 'pontos', 'tarefas'])).toBe('lotes');
    expect(focoEmVigor('tarefas', ['lotes'])).toBe('lotes');
    expect(focoEmVigor('mapa', ['lotes', 'areas', 'pontos', 'tarefas'])).toBe('lotes');
    // D-PROD-642: quem ainda pede "pastos" cai na aba Áreas (e não na nova aba Pontos).
    expect(focoEmVigor('pastos', ['lotes', 'areas', 'pontos'])).toBe('areas');
    expect(focoEmVigor('pastos', ['lotes', 'pontos'])).toBe('lotes');
  });

  it('o que cada foco deixa no mapa (o mesmo objeto a cada chamada)', () => {
    // D-PROD-326: cada aba com as suas coisas — Lotes sem cochos/depósitos e sem tarefas.
    expect(camadasDoFoco('lotes')).toEqual({ lotes: true, suplementacao: false, tarefas: false, textoNoRotulo: true });
    // D-PROD-642: Áreas é o território (sem lotes nem cochos, com o texto do rótulo); Pontos é a infraestrutura.
    expect(camadasDoFoco('areas')).toEqual({ lotes: false, suplementacao: false, tarefas: false, textoNoRotulo: true });
    expect(camadasDoFoco('pontos')).toEqual({ lotes: false, suplementacao: true, tarefas: false, textoNoRotulo: false });
    expect(camadasDoFoco('tarefas')).toEqual({ lotes: false, suplementacao: false, tarefas: true, textoNoRotulo: false });
    expect(camadasDoFoco('pastos'), 'o id antigo vale como Áreas').toBe(camadasDoFoco('areas'));
    expect(camadasDoFoco('outro')).toBe(camadasDoFoco('lotes'));
    expect(camadasDoFoco('pontos')).toBe(camadasDoFoco('pontos'));
    expect(Object.isFrozen(camadasDoFoco('tarefas'))).toBe(true);
    // D-PROD-561: na aba Atividades, só os pastos (sem lotes, tarefas, cochos nem depósitos).
    expect(camadasDoFoco('atividades')).toEqual({ lotes: false, suplementacao: false, tarefas: false, textoNoRotulo: false });
  });

  it('D-PROD-642: o que dá para fazer em cada aba', () => {
    const tabela = Object.fromEntries(FOCOS_MAPA.map(({ id }) => {
      const a = acoesDoFoco(id);
      return [id, [a.editor, a.moverLotes, a.toqueLongoTarefa, a.forragemNaArea, a.atividadesNaArea, a.toqueNaArea, a.resumo]];
    }));
    expect(tabela).toEqual({
      lotes: [null, true, false, false, false, 'detalhes', 'rebanho'],
      areas: ['areas', false, false, true, false, 'detalhes', 'areas'],
      pontos: ['pontos', false, false, false, false, 'detalhes', 'pontos'],
      tarefas: [null, false, true, false, false, 'detalhes', 'tarefas'],
      atividades: [null, false, false, false, false, 'atividades', 'atividades'],
    });
    // O botão principal: "Nova tarefa" só em Tarefas; lançar atividade só em Atividades.
    expect(FOCOS_MAPA.filter(({ id }) => acoesDoFoco(id).criarTarefa).map((f) => f.id)).toEqual(['tarefas']);
    expect(FOCOS_MAPA.filter(({ id }) => acoesDoFoco(id).lancarAtividade).map((f) => f.id)).toEqual(['atividades']);
    expect(acoesDoFoco('pastos'), 'o id antigo vale como Áreas').toBe(acoesDoFoco('areas'));
    expect(acoesDoFoco('outro')).toBe(acoesDoFoco('lotes'));
    expect(Object.isFrozen(acoesDoFoco('pontos'))).toBe(true);
  });

  it('D-PROD-642: as cores de área de cada aba', () => {
    expect(acoesDoFoco('lotes').cores).toEqual(['padrao', 'categoria_gado', 'ocupacao', 'ua_ha', 'situacao_pasto']);
    expect(acoesDoFoco('areas').cores).toEqual(['padrao', 'tipo_cultura', 'tipo_pastagem', 'aproveitamento', 'ocupacao', 'situacao_pasto', 'forragem']);
    expect(acoesDoFoco('pontos').cores, 'Pontos não colore').toEqual([]);
    expect(acoesDoFoco('tarefas').cores, 'Tarefas não colore').toEqual([]);
    expect(acoesDoFoco('atividades').cores, 'a cor da última atividade, sem escolha').toBe('atividade');
  });

  it('D-PROD-642: o "+" de Áreas abre o editor só com áreas e linhas; o de Pontos, só com pontos', () => {
    expect(tiposDoEditor('areas')).toEqual(['area', 'linha']);
    expect(tiposDoEditor('pastos')).toEqual(['area', 'linha']);
    expect(tiposDoEditor('pontos')).toEqual(['ponto']);
    for (const id of ['lotes', 'tarefas', 'atividades', 'outro']) expect(tiposDoEditor(id), id).toBeNull();
  });

  it('D-PROD-642: a cor em vigor é a escolhida para a aba, quando a aba a tem; senão a cor da área', () => {
    const escolhas = { lotes: 'categoria_gado', areas: 'forragem' };
    expect(coloracaoDoFoco('lotes', escolhas)).toBe('categoria_gado');
    expect(coloracaoDoFoco('areas', escolhas)).toBe('forragem');
    expect(coloracaoDoFoco('pastos', escolhas), 'o id antigo usa a escolha de Áreas').toBe('forragem');
    // Cada aba guarda a sua: uma cor que só existe na outra aba não vale aqui.
    expect(coloracaoDoFoco('lotes', { lotes: 'forragem' }), 'forragem não é de Lotes').toBe('padrao');
    expect(coloracaoDoFoco('areas', { areas: 'categoria_gado' }), 'categoria do gado não é de Áreas').toBe('padrao');
    expect(coloracaoDoFoco('areas', { lotes: 'situacao_pasto' }), 'a escolha de Lotes não passa para Áreas').toBe('padrao');
    // Situação do pasto existe nas duas.
    expect(coloracaoDoFoco('areas', { areas: 'situacao_pasto' })).toBe('situacao_pasto');
    expect(coloracaoDoFoco('lotes', { lotes: 'situacao_pasto' })).toBe('situacao_pasto');
    for (const id of ['pontos', 'tarefas', 'atividades']) expect(coloracaoDoFoco(id, escolhas), id).toBe('padrao');
    expect(coloracaoDoFoco('lotes', /** @type {any} */ ({})), 'sem escolha').toBe('padrao');
  });
});

describe('BARRA-2 — barra do topo (MapaControlesMobile)', () => {
  const montar = (extra = {}) => {
    const props = {
      mapType: 'roadmap', setMapType: vi.fn(), onToggleDrag: vi.fn(),
      onOpenTarefas: vi.fn(), onOpenFiltros: vi.fn(), onFoco: vi.fn(),
      focosPermitidos: ['lotes', 'areas', 'tarefas'], ...extra,
    };
    render(<MapaControlesMobile {...props} />);
    return props;
  };

  it('⚙ "Filtros" abre o painel Filtro de hoje; segmentos na ordem, Lotes pressionado', () => {
    const p = montar();
    expect(nomesDaBarra()).toEqual(['Filtros', 'Lotes', 'Áreas', 'Tarefas', 'Visualização do mapa: Mapa']);
    const cfg = barra().getByRole('button', { name: 'Filtros' });
    expect(cfg).toHaveAttribute('title', 'Filtros');
    expect(cfg.className).toBe('mk-mapa-barra__cfg');
    expect(pressionado('Lotes')).toBe('true');
    expect(pressionado('Áreas')).toBe('false');
    expect(pressionado('Tarefas')).toBe('false');
    fireEvent.click(cfg);
    expect(p.onOpenFiltros).toHaveBeenCalledTimes(1);
    expect(p.onFoco).not.toHaveBeenCalled();
    expect(barra().getByRole('button', { name: /Visualização do mapa:/ }).closest('.mk-mapa-dir')).toBeNull();
  });

  it('Áreas liga o foco das áreas; Pontos o dos pontos; Tarefas (D-PROD-321) só liga o foco, sem abrir a lista', () => {
    const p = montar({ focosPermitidos: ['lotes', 'areas', 'pontos', 'tarefas'] });
    fireEvent.click(barra().getByRole('button', { name: 'Áreas' }));
    expect(p.onFoco).toHaveBeenLastCalledWith('areas');
    fireEvent.click(barra().getByRole('button', { name: 'Pontos' }));
    expect(p.onFoco).toHaveBeenLastCalledWith('pontos');
    fireEvent.click(barra().getByRole('button', { name: 'Tarefas' }));
    expect(p.onFoco).toHaveBeenLastCalledWith('tarefas');
    expect(p.onOpenTarefas).not.toHaveBeenCalled();
  });

  it('segmentos por permissão; mesmo sem filtros e com um segmento, Visualização permanece na barra', () => {
    montar({ focosPermitidos: ['lotes'] });
    expect(nomesDaBarra()).toEqual(['Filtros', 'Lotes', 'Visualização do mapa: Mapa']);
    cleanup();
    montar({ focosPermitidos: ['lotes', 'pontos'], showFiltrosButton: false });
    expect(nomesDaBarra()).toEqual(['Lotes', 'Pontos', 'Visualização do mapa: Mapa']);
    expect(screen.getByRole('toolbar', { name: 'Mapa' }).className).toContain('mk-mapa-barra--sem-cfg');
    cleanup();
    montar({ focosPermitidos: ['lotes'], showFiltrosButton: false });
    expect(barra().getByRole('button', { name: /Visualização do mapa:/ })).toBeInTheDocument();
    // Os botões da direita continuam iguais.
    expect(screen.getByRole('button', { name: 'Visualização do mapa: Mapa' })).toBeInTheDocument();
    // D-PROD-385: sem botão Atualizar (o mapa se atualiza sozinho ao voltar para a tela).
    expect(screen.queryByRole('button', { name: 'Atualizar mapa' })).toBeNull();
  });

  it('D-PROD-561: com 4 abas a barra ganha a classe que a alarga (e a letra menor só no celular)', () => {
    const p = montar({ focosPermitidos: ['lotes', 'areas', 'tarefas', 'atividades'] });
    expect(nomesDaBarra()).toEqual(['Filtros', 'Lotes', 'Áreas', 'Tarefas', 'Atividades', 'Visualização do mapa: Mapa']);
    const classe = () => screen.getByRole('toolbar', { name: 'Mapa' }).className;
    expect(classe()).toContain('mk-mapa-barra--4');
    expect(classe(), 'com 4 abas ainda não é a de 5').not.toContain('mk-mapa-barra--5');
    fireEvent.click(barra().getByRole('button', { name: 'Atividades' }));
    expect(p.onFoco).toHaveBeenLastCalledWith('atividades');
    cleanup();
    montar();
    expect(classe()).not.toContain('mk-mapa-barra--4');
  });

  it('D-PROD-642: com as 5 abas a barra ganha também a classe de 5 segmentos', () => {
    montar({ focosPermitidos: ['lotes', 'areas', 'pontos', 'tarefas', 'atividades'] });
    expect(nomesDaBarra()).toEqual(['Filtros', 'Lotes', 'Áreas', 'Pontos', 'Tarefas', 'Atividades', 'Visualização do mapa: Mapa']);
    const classe = screen.getByRole('toolbar', { name: 'Mapa' }).className;
    expect(classe).toContain('mk-mapa-barra--4');
    expect(classe).toContain('mk-mapa-barra--5');
  });

  it('padrão fechado: sem focosPermitidos só existe Lotes; os chips antigos sumiram', () => {
    render(<MapaControlesMobile mapType="roadmap" setMapType={() => {}} onToggleDrag={() => {}} onOpenTarefas={() => {}} onOpenFiltros={() => {}} />);
    expect(nomesDaBarra()).toEqual(['Filtros', 'Lotes', 'Visualização do mapa: Mapa']);
    expect(document.querySelector('.mk-mapa-chip, .mk-mapa-topo')).toBeNull();
    // Classes próprias: nada do !important de .mk-mapa-btn/.mk-mapa-card na barra.
    expect(document.querySelector('.mk-mapa-barra :is(.mk-mapa-btn, .mk-mapa-card, .mk-mapa-chip)')).toBeNull();
  });

  it('setas, Home e End andam entre os botões da barra', () => {
    montar();
    const botao = (nome) => barra().getByRole('button', { name: nome });
    botao('Lotes').focus();
    fireEvent.keyDown(botao('Lotes'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(botao('Áreas'));
    fireEvent.keyDown(botao('Áreas'), { key: 'End' });
    expect(document.activeElement).toBe(botao('Visualização do mapa: Mapa'));
    fireEvent.keyDown(botao('Visualização do mapa: Mapa'), { key: 'ArrowRight' });
    expect(document.activeElement, 'dá a volta').toBe(botao('Filtros'));
    fireEvent.keyDown(botao('Filtros'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(botao('Visualização do mapa: Mapa'));
    fireEvent.keyDown(botao('Áreas'), { key: 'Home' });
    expect(document.activeElement).toBe(botao('Filtros'));
  });
});

describe('BARRA-3 — MapaGeral real: o que cada foco desenha', () => {
  it('abre em Lotes (como hoje); Áreas tira lotes e cochos; Pontos mostra cochos e depósitos; Tarefas (D-PROD-321) tira lotes e cochos, mostra o resumo das tarefas e abre a lista pelo cartão', async () => {
    const cartaoDoRebanho = () => document.querySelector('[data-mk-resumo-rebanho]:not([data-mk-resumo-tarefas])');
    await abrir();
    expect(nomesDaBarra()).toEqual(['Filtros', 'Lotes', 'Áreas', 'Pontos', 'Tarefas', 'Atividades']);
    expect(pressionado('Lotes')).toBe('true');
    expect(noMapa()).toEqual({ lotes: true, lotesNaLista: 2, cochos: false, tarefas: 0, textoNoRotulo: false });
    // D-PROD-642: o cartão do rebanho conta as áreas ocupadas pelos lotes (A1 e A4), não todas as áreas.
    expect(cartaoDoRebanho()?.textContent).toContain('2áreas ocupadas');
    expect(document.querySelector('[data-mk-resumo-areas], [data-mk-resumo-pontos]')).toBeNull();

    // D-PROD-642: Áreas é o território — sem lotes, sem cochos e sem tarefas; o cartão resume as áreas.
    await tocar('Áreas');
    expect(pressionado('Áreas')).toBe('true');
    expect(noMapa()).toEqual({ lotes: false, lotesNaLista: 2, cochos: false, tarefas: 0, textoNoRotulo: false });
    const resumoAreas = screen.getByLabelText('Resumo das áreas');
    expect(resumoAreas).toHaveAttribute('data-mk-resumo-areas');
    expect(resumoAreas.textContent).toContain('4áreas');
    expect(resumoAreas.textContent).toContain('13 ha');
    expect(resumoAreas.textContent).toContain('2ocupadas');
    expect(resumoAreas.textContent).toContain('2livres');
    expect(cartaoDoRebanho(), 'sem o cartão do rebanho').toBeNull();

    // D-PROD-642: Pontos é a infraestrutura — cochos e depósitos no mapa e no cartão, no lugar do rebanho.
    await tocar('Pontos');
    expect(pressionado('Pontos')).toBe('true');
    expect(noMapa(), 'D-PROD-471: em Pontos o pasto mostra só o nome').toEqual({ lotes: false, lotesNaLista: 2, cochos: true, tarefas: 0, textoNoRotulo: false });
    expect(desenho.ultimo.suplementacao[0].map((p) => p.id)).toEqual(['c1', 'd1']);
    const resumoPontos = screen.getByLabelText('Resumo dos pontos');
    expect(resumoPontos).toHaveAttribute('data-mk-resumo-pontos');
    expect(resumoPontos.textContent).toContain('1cocho');
    expect(resumoPontos.textContent).toContain('1depósito');
    expect(resumoPontos.textContent, 'nada do rebanho').not.toMatch(/animais|cabeças/);
    expect(cartaoDoRebanho(), 'sem o cartão do rebanho').toBeNull();
    expect(screen.queryByLabelText('Resumo das áreas')).toBeNull();

    await tocar('Tarefas');
    expect(pressionado('Tarefas')).toBe('true');
    expect(noMapa()).toMatchObject({ lotes: false, cochos: false, tarefas: 1, textoNoRotulo: false });
    // O cartão de baixo resume as tarefas (no lugar dos animais) e abre a lista; "Nova tarefa" ao lado.
    const cartao = screen.getByRole('button', { name: 'Resumo das tarefas' });
    expect(cartao.textContent).toContain('1tarefa');
    expect(screen.getByRole('button', { name: 'Nova tarefa' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Tarefas' })).toBeNull();
    await act(async () => { fireEvent.click(cartao); });
    expect(within(screen.getByRole('dialog', { name: 'Tarefas' })).getByText('Lista de tarefas')).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });

    await tocar('Lotes');
    expect(pressionado('Lotes')).toBe('true');
    expect(noMapa()).toEqual({ lotes: true, lotesNaLista: 2, cochos: false, tarefas: 0, textoNoRotulo: false });
  });

  it('o ⚙ abre o painel Filtro de sempre', async () => {
    await abrir();
    await act(async () => { fireEvent.click(barra().getByRole('button', { name: 'Filtros' })); });
    expect(within(screen.getByRole('dialog', { name: 'Filtros' })).getByRole('switch', { name: 'Lotes' })).toBeInTheDocument();
  });

  it('D-PROD-471: as movimentações (dias de descanso) só são lidas com a cor "Situação do pasto"; a aba Pontos não lê mais', async () => {
    await abrir();
    expect(dados.pedidas).not.toContain('movimentacoes');
    await atualizarMapa();
    expect(dados.pedidas, 'foco Lotes: nem a atualização lê').not.toContain('movimentacoes');
    await tocar('Pontos');
    await atualizarMapa();
    expect(dados.pedidas, 'aba Pontos: também não').not.toContain('movimentacoes');
  });

  it('com a cor "Situação do pasto", a atualização do mapa relê as movimentações no servidor', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { modoColoracao: 'situacao_pasto' });
    await abrir();
    await waitFor(() => expect(dados.pedidas).toContain('movimentacoes'));
    await waitFor(() => expect(rotulo(A2)).toBe('Descanso 21d'));

    // Sem `force` a leitura devolveria a cópia local: a atualização tem de
    // ir ao servidor E reler a consulta para o rótulo do A3 mudar.
    dados.porEmpresa['emp-1'].movimentacoes = [...MOVIMENTACOES, SAIDA_DO_A3];
    dados.forcadas = [];
    await atualizarMapa();
    expect(dados.forcadas, 'vai ao servidor').toContain('movimentacoes');
    await waitFor(() => expect(rotulo(A3), 'e o rótulo usa o dado novo').toBe('Descanso 5d'));
  });
});

describe('BARRA-13 — D-PROD-561: aba Atividades', () => {
  beforeEach(() => {
    atividades.processos = [];
    atividades.avulsos = [
      { id: 'av1', empresa_id: 'emp-1', area_id: 'a1', area_nome: 'A1', tipo_atividade_id: 'tp1', tipo_atividade_nome: 'Roçada', data: diaCivilAtras(5), quantidade: 2, medido_em: 'HA' },
      { id: 'av2', empresa_id: 'emp-1', area_id: 'a2', area_nome: 'A2', tipo_atividade_id: 'tp1', tipo_atividade_nome: 'Adubação', data: diaCivilAtras(40), quantidade: 1, medido_em: 'HA' },
      { id: 'av3', empresa_id: 'emp-1', area_id: null, centro_custo_id: 'cc1', centro_custo_nome: 'Oficina', tipo_atividade_id: 'tp1', tipo_atividade_nome: 'Roçada', data: diaCivilAtras(1), quantidade: null, medido_em: 'HA' },
    ];
  });

  it('pinta cada pasto pela última atividade, mostra o texto, a legenda, o resumo (abre "Atividades da fazenda") e o "+"; sem lotes, tarefas nem cochos', async () => {
    await abrir();
    expect(screen.queryByTestId('mapa-atividades-legenda')).toBeNull();
    await tocar('Atividades');
    expect(pressionado('Atividades')).toBe('true');
    expect(noMapa()).toMatchObject({ lotes: false, cochos: false, tarefas: 0, textoNoRotulo: true });
    await waitFor(() => expect(rotulo(A1)).toBe('ROÇADA · 5 dias'));
    expect(rotulo(A2)).toBe('ADUBAÇÃO · 40 dias');
    expect(rotulo(A3), 'o sem áreas não pinta pasto nenhum').toBe('Nada lançado');
    const cor = desenho.ultimo.areas?.[4];
    expect(cor(A1), 'até 30 dias: verde').toBe('#34C759');
    expect(cor(A2), 'de 31 a 90: amarelo').toBe('#D97706');
    expect(cor(A3), 'nada: cinza').toBe('#8E8E93');
    expect(screen.getByTestId('mapa-atividades-legenda').textContent).toContain('Até 30 dias');
    // D-PROD-646 (visual): os nomes do plano — a legenda e o resumo que abre "Atividades da fazenda".
    expect(screen.getByTestId('mapa-atividades-legenda').textContent).toBe('Até 30 dias31 a 90 diasMais de 90 dias ou sem registro');
    const cartao = screen.getByTestId('mapa-atividades-lista');
    expect(cartao.className).toContain('mk-mapa-resumo');
    expect(cartao.hasAttribute('data-mk-resumo-atividades')).toBe(true);
    expect(cartao.getAttribute('title')).toBe('Abrir Atividades da fazenda');
    expect(document.querySelector('.mk-mapa-legenda'), 'a legenda dos filtros sai').toBeNull();
    expect(screen.getByTestId('mapa-atividades-nova')).toBeInTheDocument();
    expect(screen.queryByTestId('abrir-editor-mapa'), 'o "+" do editor é só das abas Áreas e Pontos').toBeNull();

    // D-PROD-701: as janelas da aba vêm sob demanda; no app elas já estão carregadas (`precargaDoMapa`).
    await import('@/components/mapa/JanelasDasAtividades');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resumo das atividades' })); });
    const janela = await screen.findByTestId('mapa-atividades-tela-lista');
    expect(screen.getAllByText('Atividades da fazenda').length, 'o título da lista').toBeGreaterThan(0);
    expect(screen.queryByText('Lista de atividades')).toBeNull();
    await waitFor(() => expect(within(janela).getAllByTestId('atividade-lancada-etiqueta').map((e) => e.textContent)).toEqual(expect.arrayContaining(['A1', 'OFICINA'])));
    expect(within(janela).getByTestId('atividade-lista-lancar')).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
    await assentar();

    // Tocar no pasto abre o que foi feito nele (e não os Detalhes da Área): com um serviço só em andamento (a roçada,
    // 2 de 4 ha), o painel abre direto nele.
    await act(async () => { desenho.ultimo.areas[2](A1); });
    expect(await screen.findByTestId('atividade-tela-andamento')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Detalhes da Área' })).toBeNull();
    // O Esc é o ‹ Voltar: do serviço volta ao painel do pasto; do painel, fecha.
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
    expect(await screen.findByTestId('atividade-tela-quadros')).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
    await assentar();

    await tocar('Lotes');
    expect(noMapa()).toEqual({ lotes: true, lotesNaLista: 2, cochos: false, tarefas: 0, textoNoRotulo: false });
    expect(screen.queryByTestId('mapa-atividades-legenda')).toBeNull();
  });
});

describe('BARRA-14 — D-PROD-646: filtros e resumo da aba Atividades', () => {
  beforeEach(() => {
    atividades.processos = [];
    atividades.avulsos = [
      { id: 'av1', empresa_id: 'emp-1', area_id: 'a1', area_nome: 'A1', tipo_atividade_id: 'tp1', tipo_atividade_nome: 'Roçada', data: diaCivilAtras(5), quantidade: 2, medido_em: 'HA' },
      { id: 'av2', empresa_id: 'emp-1', area_id: 'a2', area_nome: 'A2', tipo_atividade_id: 'tp2', tipo_atividade_nome: 'Adubação', data: diaCivilAtras(40), quantidade: 1, medido_em: 'HA' },
      { id: 'av3', empresa_id: 'emp-1', area_id: null, centro_custo_id: 'cc1', centro_custo_nome: 'Oficina', tipo_atividade_id: 'tp1', tipo_atividade_nome: 'Roçada', data: diaCivilAtras(1), quantidade: null, medido_em: 'HA' },
    ];
    // Um serviço com máquina em andamento no A3 (não concluído) e um concluído no A4.
    atividades.escala = [
      { id: 'ms1', servico_id: 'sv1', area_id: 'a3', tipo_atividade_id: 'tp1', bem_id: 'b1', bem_nome: 'Trator', operador_id: 'p1', operador_nome: 'Zé', ativo: true },
      { id: 'ms2', servico_id: 'sv2', area_id: 'a4', tipo_atividade_id: 'tp1', bem_id: 'b1', operador_id: 'p1', ativo: true },
    ];
    atividades.conclusoes = [{ id: 'c1', servico_id: 'sv2' }];
  });
  afterEach(() => {
    atividades.escala = [];
    atividades.conclusoes = [];
  });
  const resumo = () => ['andamento', 'feitas', 'sem'].map((k) => screen.getByTestId(`mapa-atividades-resumo-${k}`).textContent);
  const areasNoMapa = () => (desenho.ultimo.areas?.[0] || []).map((a) => a.id);

  it('sem filtro: todos os pastos e o resumo em andamento · feitas · sem atividade', async () => {
    await abrir();
    await tocar('Atividades');
    await waitFor(() => expect(resumo()).toEqual(['1em andamento', '2feitas', '1sem atividade']));
    expect(areasNoMapa()).toEqual(['a1', 'a2', 'a3', 'a4']);
  });

  it('"Última atividade: até 30 dias" esconde os outros pastos só na aba Atividades; a lista segue o mapa', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { filtroAtividadeUltima: ['recente'] });
    await abrir();
    expect(areasNoMapa(), 'na aba Lotes o filtro da aba Atividades não vale').toEqual(['a1', 'a2', 'a3', 'a4']);
    await tocar('Atividades');
    await waitFor(() => expect(areasNoMapa()).toEqual(['a1']));
    expect(resumo()).toEqual(['0em andamento', '1feita', '0sem atividade']);

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resumo das atividades' })); });
    const janela = await screen.findByTestId('mapa-atividades-tela-lista');
    await waitFor(() => expect(within(janela).getAllByTestId('atividade-lancada-etiqueta').map((e) => e.textContent)).toEqual(['A1']));
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
    await assentar();

    await tocar('Tarefas');
    expect(areasNoMapa(), 'nem na aba Tarefas').toEqual(['a1', 'a2', 'a3', 'a4']);
  });

  it('"Tipo de atividade" muda a cor e o texto do pasto (a última daquele tipo) sem esconder pastos', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { filtroAtividadeTipo: ['tp2'] });
    await abrir();
    await tocar('Atividades');
    await waitFor(() => expect(rotulo(A2)).toBe('ADUBAÇÃO · 40 dias'));
    expect(rotulo(A1), 'a roçada não conta').toBe('Nada lançado');
    expect(areasNoMapa()).toEqual(['a1', 'a2', 'a3', 'a4']);
    // O serviço em andamento no A3 é de roçada: com o filtro de adubação, o A3 fica sem atividade.
    expect(resumo()).toEqual(['0em andamento', '1feita', '3sem atividade']);
  });

  it('"Situação: em andamento" deixa só o pasto com o serviço aberto', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { filtroAtividadeSituacao: ['em_andamento'] });
    await abrir();
    await tocar('Atividades');
    await waitFor(() => expect(areasNoMapa()).toEqual(['a3']));
    expect(resumo()).toEqual(['1em andamento', '0feitas', '0sem atividade']);
  });
});

describe('BARRA-6 — D-PROD-321: "Nova tarefa" já sabe onde a pessoa está', () => {
  const posicao = (resultado) => {
    Object.defineProperty(window.navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (ok, falha) => (resultado ? ok({ coords: resultado }) : falha({ code: 1 })) },
    });
  };

  it('dentro de um pasto: a tarefa nova abre com esse pasto e o ponto', async () => {
    posicao({ latitude: -15.005, longitude: -47.005 });
    await abrir();
    await tocar('Tarefas');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Nova tarefa' })); });
    const p = /** @type {any} */ (globalThis).__painelTarefas;
    expect(p).toMatchObject({ areaId: 'a1', areaNome: 'A1', initialCoordinates: { lat: -15.005, lng: -47.005 } });
    // D-PROD-325: o formulário abre na própria janela (pelo mapa: ao sair, fecha tudo).
    expect(p.formulario).toEqual({ tarefa: null, voltarParaLista: false });
    expect(screen.getByRole('dialog', { name: 'Nova tarefa' })).toBeInTheDocument();
    expect(typeof p.onNovaTarefa).toBe('function');
    expect(typeof p.onAbrirTarefa).toBe('function');
  });

  it('sem a posição (sem permissão): abre a tarefa nova sem local, para escolher setor e pasto', async () => {
    posicao(null);
    await abrir();
    await tocar('Tarefas');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Nova tarefa' })); });
    const p = /** @type {any} */ (globalThis).__painelTarefas;
    expect(p).toMatchObject({ formulario: { tarefa: null, voltarParaLista: false }, initialCoordinates: null });
    expect(p.areaId).toBeUndefined();
  });
});

describe('BARRA-4 — rótulo da área em cada aba', () => {
  it('D-PROD-471: na aba Pontos o pasto mostra só o nome (sem UA e sem dias de descanso)', async () => {
    await abrir();
    expect(rotulo(A1), 'foco Lotes com a cor padrão: sem texto extra').toBeNull();
    await tocar('Pontos');
    for (const area of [A1, A2, A3, A4]) expect(rotulo(area)).toBeNull();
  });

  it('D-PROD-471: com a cor "Situação do pasto", o texto aparece em Lotes e some em Pontos e em Tarefas', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { modoColoracao: 'situacao_pasto' });
    await abrir();
    await waitFor(() => expect(rotulo(A1)).toBe('Ocupado 21d'));
    expect(rotulo(A2)).toBe('Descanso 21d');
    // D-PROD-642: a aba Áreas também tem a cor "Situação do pasto" (a escolha antiga vale para as duas) e mostra o texto.
    await tocar('Áreas');
    await waitFor(() => expect(rotulo(A2)).toBe('Descanso 21d'));
    await tocar('Pontos');
    await waitFor(() => expect(rotulo(A1)).toBeNull());
    expect(rotulo(A2)).toBeNull();
    await tocar('Tarefas');
    expect(rotulo(A2)).toBeNull();
    await tocar('Lotes');
    await waitFor(() => expect(rotulo(A2), 'de volta em Lotes, o texto volta').toBe('Descanso 21d'));
  });

  it('D-PROD-471: com a cor "UA por hectare", a soma de UA aparece em Lotes e some em Pontos e em Tarefas', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { modoColoracao: 'ua_ha' });
    await abrir();
    expect(rotulo(A1)).toBe('10,0 UA (2,50/ha)');
    await tocar('Pontos');
    await waitFor(() => expect(rotulo(A1)).toBeNull());
    await tocar('Tarefas');
    expect(rotulo(A1)).toBeNull();
  });

  it('foco Lotes com "UA por hectare": área sem gado não mostra descanso (como hoje)', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { modoColoracao: 'ua_ha' });
    await abrir();
    expect(rotulo(A1)).toBe('10,0 UA (2,50/ha)');
    expect(rotulo(A2)).toBeNull();
  });
});

describe('BARRA-5 — perdeu a permissão do foco atual: volta para Lotes', () => {
  it('Áreas some sem "Ver áreas"; o mapa volta a mostrar os lotes e o foco não volta sozinho', async () => {
    sessao.usuario = ANA;
    sessao.permissoes = linha({}, [TELA_TAREFAS]);
    await abrir();
    await tocar('Áreas');
    expect(noMapa().lotes).toBe(false);

    await trocarPermissao(linha({ visualizar_areas: false }, [TELA_TAREFAS]));
    expect(nomesDaBarra(), 'a aba Pontos não depende de ver áreas').toEqual(['Filtros', 'Lotes', 'Pontos', 'Tarefas']);
    expect(pressionado('Lotes')).toBe('true');
    expect(noMapa().lotes).toBe(true);

    await trocarPermissao(linha({}, [TELA_TAREFAS]));
    expect(nomesDaBarra()).toEqual(['Filtros', 'Lotes', 'Áreas', 'Pontos', 'Tarefas']);
    expect(pressionado('Lotes'), 'o foco foi reposto, não só escondido').toBe('true');
  });

  it('D-PROD-642: Pontos some sem ver cochos nem pontos de referência; basta uma das duas para a aba ficar', async () => {
    sessao.usuario = ANA;
    sessao.permissoes = linha({}, [TELA_TAREFAS]);
    await abrir();
    await tocar('Pontos');
    expect(noMapa()).toMatchObject({ lotes: false, cochos: true });

    await trocarPermissao(linha({ visualizar_cochos_suplementacao: false }, [TELA_TAREFAS]));
    expect(nomesDaBarra(), 'só com os pontos de referência').toEqual(['Filtros', 'Lotes', 'Áreas', 'Pontos', 'Tarefas']);
    expect(pressionado('Pontos')).toBe('true');

    await trocarPermissao(linha({ visualizar_cochos_suplementacao: false, visualizar_pontos_referencia: false }, [TELA_TAREFAS]));
    expect(nomesDaBarra()).toEqual(['Filtros', 'Lotes', 'Áreas', 'Tarefas']);
    expect(pressionado('Lotes')).toBe('true');
    expect(noMapa().lotes).toBe(true);
  });

  it('Tarefas some sem a tela de Tarefas; a lista de tarefas fecha e o foco volta para Lotes', async () => {
    sessao.usuario = ANA;
    sessao.permissoes = linha({}, [TELA_TAREFAS]);
    await abrir();
    await tocar('Tarefas');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resumo das tarefas' })); });
    expect(screen.getByRole('dialog', { name: 'Tarefas' })).toBeInTheDocument();

    await trocarPermissao(linha({}, []));
    expect(screen.queryByRole('dialog', { name: 'Tarefas' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nova tarefa' })).toBeNull();
    expect(nomesDaBarra()).toEqual(['Filtros', 'Lotes', 'Áreas', 'Pontos']);
    expect(pressionado('Lotes')).toBe('true');
    expect(noMapa()).toMatchObject({ lotes: true, cochos: false, tarefas: 0 });
  });

  it('sem filtros a Visualização continua (olho no mapa) e a barra só tem os segmentos autorizados', async () => {
    sessao.usuario = ANA;
    sessao.permissoes = linha({ visualizar_filtros_camadas: false, visualizar_areas: false });
    await abrir();
    // D-PROD-641: no computador a Visualização é o olho no canto do mapa, fora da barra
    expect(screen.getByTestId('mapa-visualizacao')).toBeInTheDocument();
    expect(noMapa().lotes).toBe(true);

    await trocarPermissao(linha({ visualizar_filtros_camadas: false }));
    expect(nomesDaBarra()).toEqual(['Lotes', 'Áreas', 'Pontos']);
  });
});

describe('BARRA-7 — D-PROD-325: a tarefa abre numa janela só', () => {
  const janelas = () => screen.queryAllByRole('dialog');

  it('da lista: os detalhes entram NO LUGAR da lista (uma janela) e o ‹ volta para ela', async () => {
    await abrir();
    await tocar('Tarefas');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resumo das tarefas' })); });
    expect(janelas()).toHaveLength(1);
    await act(async () => { /** @type {any} */ (globalThis).__painelTarefas.onAbrirTarefa({ id: 't-9', titulo: 'CERCA' }); });

    expect(janelas(), 'sem a lista atrás').toHaveLength(1);
    const detalhes = screen.getByRole('dialog');
    expect(within(detalhes).getByText('Detalhes de CERCA')).toBeInTheDocument();
    expect(screen.queryByText('Lista de tarefas')).toBeNull();
    const props = /** @type {any} */ (globalThis).__detalhesTarefa;
    expect(typeof props.onVoltar).toBe('function');
    expect(props.anim).toBe('empurrar');

    await act(async () => { props.onVoltar(); });
    expect(janelas()).toHaveLength(1);
    expect(within(screen.getByRole('dialog', { name: 'Tarefas' })).getByText('Lista de tarefas')).toBeInTheDocument();
  });

  it('o formulário entra na mesma janela, com o título certo e o ✓; ao sair volta a ser a lista', async () => {
    await abrir();
    await tocar('Tarefas');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resumo das tarefas' })); });
    const painel = () => /** @type {any} */ (globalThis).__painelTarefas;
    await act(async () => { painel().onFormularioChange({ tarefa: null, voltarParaLista: true }); });
    expect(janelas()).toHaveLength(1);
    const form = screen.getByRole('dialog', { name: 'Nova tarefa' });
    expect(within(form).getByRole('button', { name: 'Salvar' })).toBeInTheDocument();

    await act(async () => { painel().onFormularioChange({ tarefa: { id: 't-1' }, voltarParaLista: true }); });
    expect(screen.getByRole('dialog', { name: 'Editar tarefa' })).toBeInTheDocument();
    await act(async () => { painel().onFormularioChange(null); });
    expect(screen.getByRole('dialog', { name: 'Tarefas' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull();
  });

  it('"Nova tarefa" pela lista volta para a lista ao sair; pelo mapa, fecha tudo', async () => {
    Object.defineProperty(window.navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (_ok, falha) => falha({ code: 1 }) } });
    await abrir();
    await tocar('Tarefas');
    const painel = () => /** @type {any} */ (globalThis).__painelTarefas;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Nova tarefa' })); });
    expect(painel().formulario).toEqual({ tarefa: null, voltarParaLista: false });
    await act(async () => { painel().onClose(); });
    expect(janelas()).toHaveLength(0);

    // Abrir a lista de novo começa pela lista (o formulário de antes não volta).
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resumo das tarefas' })); });
    expect(painel().formulario).toBeNull();
    await act(async () => { painel().onNovaTarefa(); });
    expect(painel().formulario).toEqual({ tarefa: null, voltarParaLista: true });
    expect(janelas()).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'Nova tarefa' })).toBeInTheDocument();
  });
});

describe('BARRA-8 — D-PROD-326: cada aba com as suas camadas e os seus filtros', () => {
  const filtro = async () => {
    await act(async () => { fireEvent.click(barra().getByRole('button', { name: 'Filtros' })); });
    return within(screen.getByRole('dialog', { name: 'Filtros' }));
  };
  // D-PROD-564: as camadas são chaves (papel `switch`).
  const caixas = (f) => f.queryAllByRole('switch').map((c) => c.getAttribute('aria-label'));
  const fecharFiltro = async () => { await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); }); };

  it('o painel mostra só o que é da aba', async () => {
    await abrir();
    let f = await filtro();
    expect(caixas(f)).toEqual(['Áreas', 'Nomes das áreas', 'Hectares', 'Pontos de referência', 'Lotes', 'Linhas (cercas, rios)', 'Alertas', 'Minha localização']);
    expect(f.getByText('Filtros de áreas')).toBeInTheDocument();
    expect(f.getByText('Filtros de lotes')).toBeInTheDocument();
    expect(f.queryByText('Filtros de tarefas')).toBeNull();
    await fecharFiltro();

    // D-PROD-642: Áreas — o território, com todos os filtros de área (e a ocupação); sem lotes, cochos nem depósitos.
    await tocar('Áreas');
    f = await filtro();
    expect(caixas(f)).toEqual(['Áreas', 'Nomes das áreas', 'Hectares', 'Pontos de referência', 'Linhas (cercas, rios)', 'Minha localização']);
    expect(f.getByText('Filtros de áreas')).toBeInTheDocument();
    for (const campo of ['Setor', 'Uso da área', 'Tipo de pastagem', 'Ocupação']) expect(f.getByRole('combobox', { name: campo }), campo).toBeInTheDocument();
    expect(f.queryByText('Filtros de lotes')).toBeNull();
    expect(f.queryByText('Filtros de pontos')).toBeNull();
    await fecharFiltro();

    // D-PROD-642: Pontos — cochos, depósitos e pontos; o setor (filtro geral) e o tipo de ponto.
    await tocar('Pontos');
    f = await filtro();
    expect(caixas(f)).toEqual(['Áreas', 'Nomes das áreas', 'Pontos de referência', 'Linhas (cercas, rios)', 'Cochos', 'Depósitos', 'Minha localização']);
    expect(f.getByText('Filtros de pontos')).toBeInTheDocument();
    for (const campo of ['Setor', 'Tipo de ponto']) expect(f.getByRole('combobox', { name: campo }), campo).toBeInTheDocument();
    expect(f.queryByRole('combobox', { name: 'Uso da área' }), 'os outros filtros de área são da aba Áreas').toBeNull();
    expect(f.queryByText('Filtros de lotes')).toBeNull();
    await fecharFiltro();

    await tocar('Tarefas');
    f = await filtro();
    expect(caixas(f)).toEqual(['Áreas', 'Nomes das áreas', 'Pontos de referência', 'Linhas (cercas, rios)', 'Minha localização']);
    expect(f.getByText('Filtros de tarefas')).toBeInTheDocument();
    // D-PROD-642: o Setor é o filtro geral, o mesmo em todas as abas.
    for (const campo of ['Setor', 'Situação', 'Prioridade', 'Responsável', 'Prazo']) expect(f.getByRole('combobox', { name: campo }), campo).toBeInTheDocument();
    expect(f.queryByRole('combobox', { name: 'Uso da área' })).toBeNull();
    expect(f.queryByRole('combobox', { name: 'Ocupação' })).toBeNull();
    expect(f.queryByText('Filtros de pontos')).toBeNull();
    expect(f.queryByText('Filtros de lotes')).toBeNull();
  });

  it('o filtro de lote só vale na aba Lotes', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { filtroCategoria: ['VACA'] });
    await abrir();
    expect(noMapa().lotesNaLista).toBe(1);
    await tocar('Áreas');
    expect(noMapa().lotesNaLista, 'na aba Áreas o filtro de lote não vale').toBe(2);
    await tocar('Pontos');
    expect(noMapa().lotesNaLista, 'na aba Pontos também não').toBe(2);
  });

  it('na aba Tarefas valem os filtros de tarefa (e não a cultura/pastagem das áreas)', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { filtroTarefaPrioridade: ['Baixa'], filtroTipoCultura: ['Agricultura'] });
    await abrir();
    await tocar('Tarefas');
    expect(noMapa().tarefas, 'prioridade Baixa: a tarefa Alta sai').toBe(0);
    expect(screen.getByRole('button', { name: 'Resumo das tarefas' }).textContent).toContain('0tarefas');
  });

  it('sem filtro de tarefa, a cultura escolhida na aba Lotes não esconde a tarefa', async () => {
    salvarFiltrosMapaGeral(ESCOPO, { filtroTarefaPrioridade: ['Alta'], filtroTipoCultura: ['Agricultura'] });
    await abrir();
    await tocar('Tarefas');
    expect(noMapa().tarefas).toBe(1);
  });
});

describe('BARRA-9 — D-PROD-333/359/385/642: botão redondo "+" nas abas Áreas e Pontos abre o editor no próprio mapa', () => {
  const novoPonto = () => screen.queryByRole('button', { name: /^Editar (áreas e linhas|pontos)$/ });

  it('D-PROD-642: o "+" só existe em Áreas e em Pontos; cada um abre o editor só com os itens da aba', async () => {
    await abrir();
    expect(novoPonto(), 'na aba Lotes não aparece').toBeNull();
    await tocar('Áreas');
    await act(async () => { fireEvent.click(novoPonto()); });
    await screen.findByTestId('editor-aberto');
    expect(globalThis.__editorDoMapa.tipos, 'Áreas: áreas e linhas').toEqual(['area', 'linha']);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'fechar editor' })); });

    await tocar('Pontos');
    await act(async () => { fireEvent.click(novoPonto()); });
    await screen.findByTestId('editor-aberto');
    expect(globalThis.__editorDoMapa.tipos, 'Pontos: só os pontos').toEqual(['ponto']);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'fechar editor' })); });

    for (const aba of ['Tarefas', 'Atividades']) {
      await tocar(aba);
      expect(novoPonto(), `na aba ${aba} não aparece`).toBeNull();
    }
  });

  it('na aba Pontos abre o editor no mapa do site, sem trocar de tela', async () => {
    await abrir();
    await tocar('Pontos');
    expect(novoPonto()).toBeInTheDocument();
    const rotaAntes = rota.atual;
    await act(async () => { fireEvent.click(novoPonto()); });
    const editor = await screen.findByTestId('editor-aberto');
    expect(editor).toHaveAttribute('data-so-regua', 'false');
    expect(editor, 'o mapa do site no mesmo contrato do mapa do Google').toHaveAttribute('data-tem-mapa', 'true');
    expect(JSON.parse(editor.getAttribute('data-pode'))).toEqual({ novo: true, editar: true, excluir: true });
    expect(rota.atual, 'não troca de tela').toBe(rotaAntes);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'fechar editor' })); });
    expect(screen.queryByTestId('editor-aberto')).toBeNull();
  });

  it('sem permissão de cadastrar no mapa, o botão não aparece', async () => {
    sessao.usuario = ANA;
    sessao.permissoes = linha();
    await abrir();
    await tocar('Pontos');
    expect(novoPonto()).toBeNull();
  });

  it('com permissão de novo cadastro no mapa, o botão aparece', async () => {
    sessao.usuario = ANA;
    sessao.permissoes = linha({}, [{ modulo_id: 'mapa', tela_id: 'pec-mapa-cadastro', visualizar: true, novo: true }]);
    await abrir();
    await tocar('Pontos');
    expect(novoPonto()).toBeInTheDocument();
  });
});

describe('BARRA-12 — D-PROD-471: o formulário do cocho escolhe os pastos e o depósito no próprio mapa', () => {
  const editor = () => globalThis.__editorDoMapa;
  const abrirEditor = async () => {
    await abrir();
    await tocar('Pontos');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Editar (áreas e linhas|pontos)$/ })); });
    await screen.findByTestId('editor-aberto');
  };

  it('depósito: o mapa mostra SÓ os depósitos, o toque neles vai para o editor, e tudo volta ao terminar', async () => {
    await abrirEditor();
    expect(desenho.ultimo.suplementacao[0].map((p) => p.id), 'antes: cochos e depósitos da aba').toEqual(['c1', 'd1']);
    await act(async () => { editor().onEscolhaNoMapa({ tipo: 'deposito', ids: [] }); });
    expect(desenho.ultimo.suplementacao[0].map((p) => p.id)).toEqual(['d1']);
    expect(desenho.ultimo.suplementacao[1]).toBe(true);
    expect(desenho.ultimo.pontos[1], 'sem os pontos de referência').toBe(false);
    expect(noMapa().lotes).toBe(false);
    expect(noMapa().tarefas).toBe(0);
    // o toque no depósito chega ao editor como "deposito", com o registro dele
    await act(async () => { desenho.ultimo.suplementacao[3](desenho.ultimo.suplementacao[0][0]); });
    expect(editor().itemTocado).toMatchObject({ tipo: 'deposito', item: { id: 'd1' } });
    await act(async () => { editor().onEscolhaNoMapa(null); });
    expect(desenho.ultimo.suplementacao[0].map((p) => p.id)).toEqual(['c1', 'd1']);
  });

  it('pastos: os já marcados ficam azuis; o toque no pasto vai para o editor; ao terminar a cor volta', async () => {
    await abrirEditor();
    const corAntes = desenho.ultimo.areas[4](A1);
    await act(async () => { editor().onEscolhaNoMapa({ tipo: 'areas', ids: ['a1'] }); });
    expect(desenho.ultimo.areas[4](A1)).toBe('#2563eb');
    expect(desenho.ultimo.areas[4](A2)).not.toBe('#2563eb');
    expect(rotulo(A1), 'e leva o aviso embaixo do nome').toBe('✓ Marcado');
    expect(rotulo(A2)).toBeNull();
    expect(desenho.ultimo.suplementacao[0].map((p) => p.id), 'os cochos continuam no mapa').toEqual(['c1', 'd1']);
    await act(async () => { desenho.ultimo.areas[2](A2); });
    expect(editor().itemTocado).toMatchObject({ tipo: 'area', item: { id: 'a2' } });
    await act(async () => { editor().onEscolhaNoMapa(null); });
    expect(desenho.ultimo.areas[4](A1)).toBe(corAntes);
    expect(rotulo(A1)).toBeNull();
  });
});

describe('BARRA-11 — D-PROD-385: o mapa se atualiza sozinho ao voltar para a tela', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('app de volta à frente: relê o servidor sem aviso; não repete antes do intervalo', async () => {
    await abrir();
    expect(screen.queryByRole('button', { name: 'Atualizar mapa' })).toBeNull();
    const voltar = async () => {
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      await assentar();
    };
    dados.forcadas = [];
    await voltar();
    expect(dados.forcadas, 'acabou de abrir: ainda não').toEqual([]);

    const agora = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(agora + 60_000);
    await voltar();
    expect(dados.forcadas, 'voltou depois do intervalo: vai ao servidor').toEqual(expect.arrayContaining(['lotes', 'areas']));

    dados.forcadas = [];
    await voltar();
    expect(dados.forcadas, 'de novo em seguida: não repete').toEqual([]);
  });
});

describe('BARRA-10 — D-PROD-364/385: régua no Mapa Geral', () => {
  it('aparece em qualquer aba e abre a régua no próprio mapa (também no mapa do site); fechar volta ao mapa', async () => {
    await abrir();
    const regua = () => screen.getByRole('button', { name: 'Medir distância e área' });
    expect(regua(), 'na aba Lotes').toBeInTheDocument();
    await act(async () => { fireEvent.click(regua()); });
    expect(await screen.findByTestId('editor-aberto')).toHaveAttribute('data-so-regua', 'true');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'fechar editor' })); });
    expect(screen.queryByTestId('editor-aberto')).toBeNull();
    await tocar('Áreas');
    expect(regua(), 'na aba Áreas também').toBeInTheDocument();
    await tocar('Pontos');
    expect(regua(), 'e na aba Pontos').toBeInTheDocument();
  });
});

describe('BARRA-13 — D-PROD-726: ponto comum, setor nas linhas e prazos no cartão', () => {
  const PORTEIRA = { id: 'p1', empresa_id: 'emp-1', ativo: true, nome: 'PORTEIRA GRANDE', tipo: 'PORTEIRA', numero_ponto: '12', coordenadas: { lat: -15.005, lng: -47.005 } };
  const cerca = (id, lat) => ({ id, empresa_id: 'emp-1', ativo: true, nome: id, tipo: 'Cerca', coordenadas: { coords: [{ lat, lng: -47.008 }, { lat, lng: -47.002 }] } });

  /** Abre o mapa de novo como num aparelho limpo (sem a vista guardada, ele volta a enquadrar a fazenda). */
  const recomecar = () => {
    cleanup();
    localStorage.clear();
    localStorage.setItem('empresa_selecionada_id', 'emp-1');
    mapa.atual = null;
  };

  it('o toque no ponto comum abre o detalhe com a área onde ele está; fechar volta ao mapa', async () => {
    dados.porEmpresa['emp-1'].pontos = [PORTEIRA];
    await abrir();
    const [pontos, , , aoTocar] = desenho.ultimo.pontos;
    expect(pontos.map((p) => p.id)).toEqual(['p1']);
    await act(async () => { await aoTocar(PORTEIRA); });
    const janela = await screen.findByRole('dialog');
    await waitFor(() => expect(janela.textContent).toContain('PORTEIRA GRANDE'));
    expect(janela.textContent).toContain('ÁreaA1');
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' }); });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('com o editor aberto, o toque no ponto continua indo para o editor', async () => {
    dados.porEmpresa['emp-1'].pontos = [PORTEIRA];
    await abrir();
    await tocar('Pontos');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Editar pontos' })); });
    await screen.findByTestId('editor-aberto');
    await act(async () => { await desenho.ultimo.pontos[3](PORTEIRA); });
    expect(globalThis.__editorDoMapa.itemTocado).toMatchObject({ tipo: 'ponto', item: { id: 'p1' } });
    expect(screen.queryByText('PORTEIRA GRANDE')).toBeNull();
  });

  it('com o filtro de setor, ficam as linhas e os pontos daquele setor', async () => {
    dados.porEmpresa['emp-1'].areas = [A1, { ...A2, setor_id: 's2' }];
    dados.porEmpresa['emp-1'].pontos = [PORTEIRA];
    dados.porEmpresa['emp-1'].linhas = [cerca('no-a1', -15.005), cerca('no-a2', -15.025)];
    await abrir();
    expect(desenho.ultimo.linhas[0].map((l) => l.id), 'sem filtro, todas').toEqual(['no-a1', 'no-a2']);
    recomecar();
    salvarFiltrosMapaGeral(ESCOPO, { filtroSetor: ['s2'] });
    await abrir();
    expect(desenho.ultimo.linhas[0].map((l) => l.id)).toEqual(['no-a2']);
    expect(desenho.ultimo.pontos[0]).toEqual([]);
  });

  it('o cartão de Tarefas conta as que vencem hoje e as atrasadas; "Minhas tarefas" usa a conta da sessão', async () => {
    dados.porEmpresa['emp-1'].tarefas = [
      { ...TAREFAS[0], id: 'h', data_prevista: diaCivilAtras(0), responsavel_id: 'u-a' },
      { ...TAREFAS[0], id: 'a', data_prevista: diaCivilAtras(2), responsavel_id: 'u-b' },
      { ...TAREFAS[0], id: 'd', data_prevista: null },
    ];
    await abrir();
    await tocar('Tarefas');
    expect(screen.getByRole('button', { name: 'Resumo das tarefas' }).textContent).toBe('3tarefas1hoje1atrasada');
    recomecar();
    salvarFiltrosMapaGeral(ESCOPO, { filtroTarefaResponsavel: ['__minhas__'] });
    await abrir();
    await tocar('Tarefas');
    expect(desenho.ultimo.tarefas[0].map((x) => x.id)).toEqual(['h']);
    expect(screen.getByRole('button', { name: 'Resumo das tarefas' }).textContent).toBe('1tarefa1hoje');
  });
});
