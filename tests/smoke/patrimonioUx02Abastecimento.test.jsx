/**
 * D-PROD-160 (Patrimônio UX-02), na tela real (página, motor Base1, service, API, porta e nativeHttpClient reais) sobre
 * o backend falso. O formulário por etapas saiu na D-PROD-760 (o lançamento único: `patrimonioAbastecimentos` e
 * `abastecimentoLancamentoD760`); aqui fica o que continua valendo da consulta e da lista:
 *
 *  UX-A10 o histórico fica com o Produto da época
 *  UX-A12 lista: colunas padrão exatas (Quantidade com a unidade), preferência antiga não volta; celular (cards)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { acrescentarProduto, semearAbastecimento } from './fixtures/abastecimentosFakeCore.js';
import { montar, permissaoCom, prepararAmbiente } from './fixtures/abastecimentosTela.jsx';

const sessao = vi.hoisted(() => ({ permissao: /** @type {any} */ (null), clienteId: 'cli-1' }));

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: sessao.clienteId, user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: sessao.clienteId })),
  carregarPermissaoEfetiva: vi.fn(async () => sessao.permissao),
}));
vi.mock('@/services/mapaCacheService', async (importOriginal) => ({
  ...(await importOriginal()),
  refreshMapaCacheEntry: vi.fn(async () => []),
}));

let amb;
let matchMediaOriginal;

beforeEach(async () => {
  sessao.permissao = permissaoCom({ novo: true });
  matchMediaOriginal = window.matchMedia;
  amb = await prepararAmbiente(vi);
});

afterEach(() => {
  cleanup();
  window.matchMedia = matchMediaOriginal;
  window.innerWidth = 1024;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('UX-A10 — Produtos aceitos trocados A → B no tanque (cadastro de Bens)', () => {
  it('histórico: o abastecimento feito com A continua A (Produto, quantidade, unidade) depois da troca para B', async () => {
    await semearAbastecimento(amb.estado, {
      bem_id: 'b1', tanque_id: 'tq1', produto_id: 'p1', local_estoque_id: 'l1', data_operacional: '2026-06-10', quantidade: '80', medidor_leitura: '1550.5',
    });
    acrescentarProduto(amb.estado, 'p4', 'Diesel S10 estoque novo');
    amb.estado.tanques.b1[0].produtos = ['p4'];
    await montar();
    fireEvent.doubleClick(await screen.findByTestId('abastecimento-bem-ab-1'));
    const consulta = await screen.findByTestId('abastecimento-consulta');
    expect(within(consulta).getByTestId('consulta-produto')).toHaveTextContent('Diesel S10 granel');
    expect(within(consulta).getByTestId('consulta-quantidade')).toHaveTextContent('80,0000 L');
  });
});

describe('UX-A12 — lista', () => {
  const semear = (extra) =>
    semearAbastecimento(amb.estado, {
      bem_id: 'b1', tanque_id: 'tq1', produto_id: 'p1', local_estoque_id: 'l1', quantidade: '10', ...extra,
    });

  it('colunas padrão Data | Máquina/Veículo | Produto | Quantidade | Medidor | Situação (sem "Litros"/"KG"); mais recente primeiro', async () => {
    // Preferências antigas (v1 com Combustível; v2 com Litros e KG) não ressuscitam colunas que saíram.
    window.localStorage.setItem('colunas_abastecimentos_v1', JSON.stringify({ order: ['tipo_combustivel'], visible: { tipo_combustivel: true } }));
    window.localStorage.setItem('colunas_abastecimentos_v2', JSON.stringify({ order: ['quantidade_kg', 'quantidade_litros'], visible: { quantidade_kg: true, quantidade_litros: true } }));
    await semear({ data_operacional: '2026-06-05', medidor_leitura: '1525.0' });
    await semear({ data_operacional: '2026-06-10', medidor_leitura: '1535.0' });
    await semear({ data_operacional: '2026-06-08', medidor_leitura: '1530.0' });
    await montar();
    await screen.findByTestId('abastecimento-bem-ab-1');
    const cabecalhos = screen.getAllByRole('columnheader').map((c) => c.textContent.trim()).filter(Boolean);
    expect(cabecalhos).toEqual(['Data', 'Máquina/Veículo', 'Produto', 'Quantidade', 'Medidor', 'Situação']);
    for (const antigo of ['Combustível', 'Litros', 'KG']) expect(cabecalhos).not.toContain(antigo);
    const linhas = screen.getAllByRole('row').slice(1);
    expect(linhas.find((l) => l.textContent.includes('10/06/2026'))).toHaveTextContent(/10\/06\/2026.*TP-02 — Trator TP-02.*Diesel S10 granel.*10,0000 L.*1.535 h.*Confirmado/);
    // Ordem padrão = Nº desc, a do servidor (createdAt desc): o último lançado primeiro (L1; ver patrimonioUx02ListaOrdem).
    expect(linhas.map((l) => (l.textContent.match(/\d{2}\/06\/2026/) ?? [''])[0])).toEqual(['08/06/2026', '10/06/2026', '05/06/2026']);
  });

  it('celular (390 px): cards com máquina + Produto + quantidade + data, sem tabela', async () => {
    window.matchMedia = vi.fn().mockImplementation((q) => ({ matches: /max-width:\s*639px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    window.innerWidth = 390;
    await semear({ data_operacional: '2026-06-10', medidor_leitura: '1535.0' });
    await montar();
    const [card] = await screen.findAllByTestId('b1-card');
    expect(card).toHaveTextContent('TP-02 — Trator TP-02');
    expect(card).toHaveTextContent('Diesel S10 granel');
    expect(card).toHaveTextContent('10,0000 L');
    expect(card).toHaveTextContent('10/06/2026');
    expect(card).not.toHaveTextContent(/Combustível|kg/);
    expect(screen.queryByRole('columnheader')).toBeNull();
  });

  it('celular (390 px): o card mostra a Situação (Cancelado ≠ Confirmado sem abrir o registro) — contrato §1.4', async () => {
    window.matchMedia = vi.fn().mockImplementation((q) => ({ matches: /max-width:\s*639px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    window.innerWidth = 390;
    const antigo = await semear({ data_operacional: '2026-06-08', medidor_leitura: '1530.0' });
    await semear({ data_operacional: '2026-06-10', medidor_leitura: '1535.0' });
    amb.estado.abastecimentos.find((a) => a.id === antigo.id).status = 'CANCELADO';
    await montar();
    await waitFor(() => expect(screen.getAllByTestId('b1-card')).toHaveLength(2));
    const cardDo = (dia) => screen.getAllByTestId('b1-card').find((c) => c.textContent.includes(dia));
    expect(cardDo('10/06/2026')).toHaveTextContent('Confirmado');
    expect(cardDo('10/06/2026')).not.toHaveTextContent('Cancelado');
    expect(cardDo('08/06/2026')).toHaveTextContent('Cancelado');
    expect(cardDo('08/06/2026')).not.toHaveTextContent('Confirmado');
    // Continua: máquina no título + Produto · Quantidade · Data.
    for (const c of screen.getAllByTestId('b1-card')) {
      expect(c.querySelector('.ds-linha__nome')).toHaveTextContent('TP-02 — Trator TP-02');
      expect(c).toHaveTextContent('Diesel S10 granel');
      expect(c).toHaveTextContent('10,0000 L');
    }
  });
});
