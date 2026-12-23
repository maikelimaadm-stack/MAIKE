/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — os itens de `GET /rebanho/posicoes` do modelo novo passam
 * pelas derivações do app sem mudar o que a tela mostra.
 *
 * O item do modelo novo tem os mesmos campos do item de hoje, com `lote_entrada_id`, `origem` e `numero_lote` nulos,
 * `linhagem` vazia e, a mais, `origens[]` e `identificador_desde`. Para um item "equivalente" (mesmo id, área,
 * cabeças, peso, categoria, identificador, data de entrada e sistema produtivo), o marcador do mapa, a ocupação, a
 * situação do pasto, o diálogo de detalhes e a lista da suplementação saem iguais aos do item antigo.
 */
import { describe, it, expect, vi } from 'vitest';

import {
  calcularSituacaoPasto,
  filtrarLotesPorArea,
  statusOcupacaoPorArea,
} from '@/domain/mapa/mapaGeralDerivados';
import { montarModeloDetalhes, ordenarLotes } from '@/components/mapa/detalhes-lote/catalogo';
import { itensDosLotes } from '@/lib/maplibre/itensDoMapaGeral.js';

const listarPosicoes = vi.fn();
vi.mock('@/apis/lotes', async (original) => ({
  ...(await original()),
  listarPosicoesRebanhoServidor: (...a) => listarPosicoes(...a),
}));
const { listarRebanhoParaSuplementacao } = await import('@/services/suplementacaoService');

const EMPRESA = 'emp-1';
const HOJE = new Date(2026, 11, 1);
const quadrado = (lat, lng) => ({ coords: [[lat, lng], [lat, lng + 0.01], [lat - 0.01, lng + 0.01], [lat - 0.01, lng]] });
const AREAS = [
  { id: 'A', empresa_id: EMPRESA, nome: 'PASTO A', setor_id: 's1', tamanho_hectares: 10, capacidade_maxima: 40, coordenadas: quadrado(-15.6, -56.1) },
  { id: 'B', empresa_id: EMPRESA, nome: 'PASTO B', setor_id: 's1', tamanho_hectares: 8, capacidade_maxima: 5, coordenadas: quadrado(-15.7, -56.2) },
  { id: 'C', empresa_id: EMPRESA, nome: 'PASTO C', setor_id: 's2', tamanho_hectares: 5, coordenadas: quadrado(-15.8, -56.3) },
];

/** Campos em comum (o que a tela lê). */
const comum = (id, area, extra) => ({
  id,
  posicao_id: id,
  __posicao: true,
  empresa_id: EMPRESA,
  nome: `${area.nome} · ${extra.categoria}`,
  area_atual_id: area.id,
  area_atual_nome: area.nome,
  categoria_manejo_id: null,
  categoria_manejo_nome: null,
  identificador_nome: null,
  identificador_sigla: null,
  identificador_cor: null,
  status: extra.quantidade_cabecas > 0 ? 'Ativo' : 'Inativo',
  projecao_peso: { disponivel: true, peso_kg: (extra.peso_medio_kg ?? 0) + 12, data: '2026-12-01' },
  updated_date: '2026-11-20T10:00:00.000Z',
  created_date: '2026-10-05T10:00:00.000Z',
  ...extra,
});

/** Item do modelo de hoje (posição por origem). */
const antigo = (id, area, extra) => ({
  ...comum(id, area, extra),
  lote_entrada_id: `lote-${id}`,
  origem: `lote-${id}`,
  linhagem: [{ lote_id: `lote-${id}`, nome: 'LOTE', numero_lote: '7' }],
  numero_lote: '7',
});

/** O mesmo grupo no modelo novo. */
const novo = (id, area, extra, origens) => ({
  ...comum(id, area, extra),
  lote_entrada_id: null,
  origem: null,
  linhagem: [],
  numero_lote: null,
  identificador_desde: extra.identificador_sigla ? '2026-10-05' : null,
  origens,
});

const DADOS = [
  ['g1', AREAS[0], { categoria: 'Boi', sexo: 'Macho', quantidade_cabecas: 75, peso_medio_kg: 400, data_entrada: '2026-10-05', sistema_produtivo: 'Confinamento', identificador_sigla: 'AZ', identificador_nome: 'AZ', identificador_cor: '#0000ff' },
    [
      { origem_id: 'L2', cabecas: 50, numero_entrada: '3', tipo: 'Saldo inicial', data_entrada: '2026-09-01', rotulo: 'Saldo inicial · Goiânia/GO · 01/09/2026' },
      { origem_id: 'L1', cabecas: 20, numero_entrada: '7', tipo: 'Compra', data_entrada: '2026-10-05', rotulo: 'Compra · Fazenda Boa Vista · 05/10/2026' },
      { origem_id: 'N', cabecas: 5, numero_entrada: '9', tipo: 'NASCIMENTO', data_entrada: '2026-11-10', rotulo: 'Nascimento · Nº 9 · 10/11/2026' },
    ]],
  ['g2', AREAS[1], { categoria: 'Vaca', sexo: 'Fêmea', quantidade_cabecas: 10, peso_medio_kg: 450, data_entrada: '2026-11-01', sistema_produtivo: 'Pasto' },
    [
      { origem_id: 'L2', cabecas: 4, numero_entrada: '3', tipo: 'Saldo inicial', data_entrada: '2026-09-01', rotulo: 'Saldo inicial · Goiânia/GO · 01/09/2026' },
      { origem_id: 'L1', cabecas: 6, numero_entrada: '7', tipo: 'Compra', data_entrada: '2026-10-05', rotulo: 'Compra · Fazenda Boa Vista · 05/10/2026' },
    ]],
  ['g3', AREAS[0], { categoria: 'Novilha', sexo: 'Fêmea', quantidade_cabecas: 12, peso_medio_kg: null, data_entrada: '2026-11-15', sistema_produtivo: null },
    [{ origem_id: 'L1', cabecas: 12, numero_entrada: '7', tipo: 'Compra', data_entrada: '2026-10-05', rotulo: 'Compra · Fazenda Boa Vista · 05/10/2026' }]],
];
const ANTIGOS = DADOS.map(([id, area, extra]) => antigo(id, area, extra));
const NOVOS = DADOS.map(([id, area, extra, origens]) => novo(id, area, extra, origens));

/** Transferências do mapa: o grupo g2 chegou a B em 01/11 vindo de C (o grupo na origem esvaziou). */
const MOVIMENTACOES = [
  {
    id: 'm1', tipo: 'Transferência de Área', empresa_id: EMPRESA, data_movimentacao: '2026-11-01', area_origem_id: 'C', area_destino_id: 'B',
    lote_ids: ['g2'], linhas: [{ origem_posicao_id: 'gc', destino_posicao_id: 'g2', area_origem_id: 'C', quantidade: 10 }],
  },
  { id: 'm2', tipo: 'Pesagem', empresa_id: EMPRESA, data_movimentacao: '2026-11-20', situacao: 'ativo', created_date: '2026-11-20T10:00:00Z', linhas: [{ posicao_id: 'g1', peso_novo_kg: 400 }] },
];

/** O modelo do diálogo sem o `raw` (que é o próprio item, diferente por definição). */
const semRaw = (modelo) => ({ ...modelo, lotes: modelo.lotes.map(({ raw: _raw, ...vm }) => vm) });

describe('etapa 3A — itens do modelo novo nas derivações do mapa', () => {
  it('o item novo carrega origens[] e os campos de origem nulos', () => {
    const g1 = NOVOS[0];
    expect([g1.lote_entrada_id, g1.origem, g1.numero_lote, g1.linhagem]).toEqual([null, null, null, []]);
    expect(g1.origens.reduce((t, o) => t + o.cabecas, 0)).toBe(g1.quantidade_cabecas);
  });

  it('marcador do mapa (itensDosLotes): mesmo ícone, contagem, identificador e pedidos de imagem', () => {
    const p = { areas: AREAS, show: true, categoriasManejo: [], blinkAlerts: true, pixelRatio: 2 };
    const a = itensDosLotes({ ...p, lotesFiltrados: ANTIGOS });
    const n = itensDosLotes({ ...p, lotesFiltrados: NOVOS });
    expect([...n.itens.keys()]).toEqual([...a.itens.keys()]);
    for (const [k, v] of a.itens) expect(n.itens.get(k)?.item).toEqual(v.item);
    expect(n.pedidos.map((x) => x.chave)).toEqual(a.pedidos.map((x) => x.chave));
    expect(n.itens.get('A')?.item.cabecas).toBe(87);
  });

  it('filtro por área, ocupação e situação do pasto saem iguais', () => {
    const filtro = { filtroAreaAtivo: true, areaIdsFiltrados: new Set(['A']) };
    expect(filtrarLotesPorArea(NOVOS, filtro).map((l) => l.id)).toEqual(filtrarLotesPorArea(ANTIGOS, filtro).map((l) => l.id));
    expect(statusOcupacaoPorArea(AREAS, NOVOS)).toEqual(statusOcupacaoPorArea(AREAS, ANTIGOS));
    const descansos = [{ area_id: 'C', ocupada: false, ultima_saida: '2026-11-01' }];
    const hoje = '2026-12-01';
    const sa = calcularSituacaoPasto({ areas: AREAS, lotes: ANTIGOS, descansos, hoje });
    const sn = calcularSituacaoPasto({ areas: AREAS, lotes: NOVOS, descansos, hoje });
    expect(sn).toEqual(sa);
    // data_entrada do modelo novo já é o início da ocupação contínua: A desde 05/10, B desde 01/11.
    expect(sn.A).toEqual({ tipo: 'ocupado', dias: 57 });
    expect(sn.B).toEqual({ tipo: 'ocupado', dias: 30 });
    expect(sn.C).toEqual({ tipo: 'descanso', dias: 30 });
  });

  it('diálogo de detalhes (montarModeloDetalhes) e a ordenação mostram os mesmos valores', () => {
    for (const area of AREAS.slice(0, 2)) {
      const da = (lista) => lista.filter((l) => l.area_atual_id === area.id);
      const p = { area, movimentacoes: MOVIMENTACOES, categoriasManejo: [], hoje: HOJE };
      const ma = montarModeloDetalhes({ ...p, lotes: da(ANTIGOS), lotesDaArea: da(ANTIGOS) });
      const mn = montarModeloDetalhes({ ...p, lotes: da(NOVOS), lotesDaArea: da(NOVOS) });
      expect(semRaw(mn)).toEqual(semRaw(ma));
      for (const chave of ['cab', 'nome', 'diasPastejo']) {
        expect(ordenarLotes(mn.lotes, { chave, dir: -1 }).map((l) => l.id)).toEqual(ordenarLotes(ma.lotes, { chave, dir: -1 }).map((l) => l.id));
      }
    }
    const g1 = montarModeloDetalhes({ area: AREAS[0], lotes: [NOVOS[0]], movimentacoes: MOVIMENTACOES, hoje: HOJE }).lotes[0];
    expect([g1.ident.sistema, g1.ident.entrada, g1.diasPastejo, g1.cab]).toEqual(['CONFINAMENTO', '2026-10-05', 57, 75]);
  });

  it('suplementação lê as posições do modelo novo da mesma forma (só as ativas)', async () => {
    const vazio = novo('g4', AREAS[2], { categoria: 'Boi', sexo: 'Macho', quantidade_cabecas: 0, peso_medio_kg: null, data_entrada: null, sistema_produtivo: null }, []);
    listarPosicoes.mockResolvedValueOnce({ ativo: true, modo: 'entradas', data_corte: '2026-09-01', modelo: 'pasto_categoria', itens: [...NOVOS, vazio] });
    const lista = await listarRebanhoParaSuplementacao(EMPRESA);
    expect(lista.map((l) => l.id)).toEqual(['g1', 'g2', 'g3']);
    expect(lista[0].origens).toHaveLength(3);
  });
});
