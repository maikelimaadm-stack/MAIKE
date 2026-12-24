/** D-PROD-800 — o painel de uma lista de dados: o que já vem pronto, o que a pessoa põe nele e a tela. Conta e conferência reais. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDosRelatorios } from '../apoio/servidorDosRelatorios.js';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { FONTE_DO_MODULO, ID_DO_MODULO } from '../apoio/moduloComoFonte.js';
import { doPainel, linhasDosRelatorios } from '@/domain/makRelatorios/lista';
import { cartoesDoPainel, painelPronto, pedidoDoCartao } from '@/domain/makRelatorios/painel';
import { conferirRelatorio } from '../../compartilhado/plataforma/relatorios/index.js';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => ({ resolved: true, admin: true, construtor: ['visualizar', 'configurar', 'publicar'] })) }));

const existe = /** @type {any} */ ({ ...EXISTE, fontes: { ...EXISTE.fontes, ...FONTE_DO_MODULO } });
const texto = (el) => el.textContent.replace(/\s/g, ' ').trim();
const clicar = (el) => act(async () => { fireEvent.click(el); });

describe('o painel pronto', () => {
  it('toda lista de dados tem números e só gráficos que abrem', () => {
    for (const fonte of Object.keys(existe.fontes)) {
      const p = /** @type {any} */ (painelPronto(fonte, existe));
      expect([fonte, Boolean(p.numeros)]).toEqual([fonte, true]);
      for (const d of [p.numeros, ...p.graficos.map((g) => g.documento)]) expect([fonte, conferirRelatorio(d, { existe }).problemas]).toEqual([fonte, []]);
    }
    expect(painelPronto('nao.existe', existe)).toBe(null);
    expect(painelPronto('toString', existe)).toBe(null);
  });
  it('num módulo criado: o que ele calcula, por mês, por escolha e por quem', () => {
    const p = /** @type {any} */ (painelPronto(ID_DO_MODULO, existe));
    expect(p.graficos.map((g) => [g.titulo, g.documento.grafico.tipo])).toEqual([['Valor total por mês', 'colunas'], ['Valor total por espécie', 'pizza'], ['Valor total por responsável', 'barras'], ['Valor total por motorista', 'barras']]);
  });
  it('a pagar e a receber, ou o que entra e o que sai, nunca se somam: o alto só conta, e todo gráfico separa os dois', () => {
    for (const [fonte, lado] of [['financeiro.titulos', 'direcao'], ['financeiro.baixas', 'direcao'], ['estoque.movimentos', 'tipo'], ['rebanho.movimentos', 'tipo']]) {
      const p = /** @type {any} */ (painelPronto(fonte, existe));
      expect(p.numeros.colunas.filter((c) => c.conta).map((c) => c.conta)).toEqual(['contagem']);
      expect(p.graficos.length).toBeGreaterThan(0);
      for (const g of p.graficos) expect([g.titulo, g.documento.grupos.some((x) => x.campo === lado)]).toEqual([g.titulo, true]);
    }
  });
  it('módulo sem data obrigatória conta pela criação do registro; sem número, conta quantos', () => {
    const f = { nome: 'Visitas', modulo: 'studio', natureza: 'cadastro', periodo_livre: true, data: null, datas: ['c_volta', 'criado_em_dia'], registro: null, chave: ['registro'], campos: [{ id: 'c_volta', nome: 'Volta', tipo: 'data' }, { id: 'c_tipo_nome', nome: 'Tipo', tipo: 'opcao', opcoes: ['A', 'B'] }, { id: 'registro', nome: 'Código', tipo: 'texto', interno: true }, { id: 'numero', nome: 'Número', tipo: 'inteiro' }, { id: 'criado_em_dia', nome: 'Criado em', tipo: 'data' }] };
    const p = /** @type {any} */ (painelPronto('studio.v', { ...existe, fontes: { 'studio.v': f } }));
    expect(p.numeros.periodo).toEqual({ tipo: 'mes_ate_hoje', campo: 'criado_em_dia' });
    expect(p.graficos.map((g) => g.titulo)).toEqual(['Quantos por mês', 'Quantos por tipo']);
  });
  it('o da pessoa vem na frente e toma o lugar do que separa pelo mesmo campo; com quatro, ficam só os dela', () => {
    const p = /** @type {any} */ (painelPronto(ID_DO_MODULO, existe));
    const meu = (id, grupo) => /** @type {any} */ ({ id, nome: id, fonte: ID_DO_MODULO, periodo: null, painel: { grupo, por_tempo: false }, situacao: 'so_eu', motivo: null });
    expect(cartoesDoPainel([meu('g:1', 'c_especie_nome')], p.graficos).map((c) => c.titulo)).toEqual(['g:1', 'Valor total por mês', 'Valor total por responsável', 'Valor total por motorista']);
    expect(cartoesDoPainel([1, 2, 3, 4].map((n) => meu(`g:${n}`, 'x')), p.graficos).length).toBe(4);
  });
  it('só entra o que a pessoa abre e vale: rascunho, teste e de outra lista, não', () => {
    const r = (id, o = {}) => ({ id, nome: id, descricao: '', fonte: 'f', periodo: null, comparar: null, abre: true, painel: { grupo: null, por_tempo: false }, ...o });
    const linhas = linhasDosRelatorios({ meus: [r('m')], publicados: [{ ...r('p'), ambiente: 'real' }, { ...r('t'), ambiente: 'teste' }, { ...r('o', { fonte: 'outra' }), ambiente: 'real' }, { ...r('n', { painel: null }), ambiente: 'real' }], montados: [{ ...r('ra'), situacao: 'rascunho', versao_real: null }] });
    expect(doPainel(linhas, 'f').map((l) => l.id)).toEqual(['g:m', 'd:p']);
  });
  it('o período do painel vale para o cartão, pela data dele; a linha do tempo e a situação de agora ficam como estão', () => {
    const c = (o) => /** @type {any} */ ({ id: 'x', grupo: null, titulo: '', por_tempo: false, chave: 'd:9', periodo: { tipo: 'mes_atual', campo: 'emissao' }, ...o });
    const mes = { tipo: 'mes_anterior', campo: 'outra' };
    expect(pedidoDoCartao(c({}), mes)).toEqual({ id: '9', ajustes: { periodo: { tipo: 'mes_anterior', campo: 'emissao' } } });
    expect(pedidoDoCartao(c({ por_tempo: true, chave: 'g:7' }), mes)).toEqual({ salvo: '7' });
    expect(pedidoDoCartao(c({ periodo: null }), mes)).toEqual({ id: '9' });
  });
});

describe('a tela', () => {
  let servidor; let cair;
  beforeEach(async () => {
    vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
    window.localStorage.clear(); window.sessionStorage.clear();
    window.localStorage.setItem('empresa_selecionada_id', 'emp-1'); window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
    (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
    servidor = criarServidorDosRelatorios();
    cair = null;
    instalarBackendFake(async (req) => {
      if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
      if (cair?.(req)) throw new TypeError('Failed to fetch');
      return (await servidor.responder(req)) ?? undefined;
    });
  });
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const Endereco = () => <output data-testid="endereco">{useLocation().search}</output>;
  const abrir = async (de = '') => {
    const { default: MakStudio } = await import('@/pages/MakStudio');
    render(<MemoryRouter initialEntries={[`/makstudio?parte=relatorios&ver=paineis${de}`]}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })}><MakStudio /><Endereco /></QueryClientProvider></MemoryRouter>);
  };
  const cartao = (nome) => screen.findByRole('region', { name: nome }, { timeout: 4000 });

  it('abre no módulo criado, com os números e os gráficos; trocar o período refaz as contas, menos a do ano', async () => {
    await abrir();
    expect(await screen.findByTestId('painel-dados', {}, { timeout: 4000 })).toHaveTextContent('Saídas de madeira');
    await waitFor(() => expect(texto(screen.getByTestId('painel-numeros'))).toMatch(/^Quantos\d+.*Quantidade \(m³\)[\d.,]+ m³.*Valor totalR\$ [\d.,]+/));
    expect(within(await cartao('Valor total por espécie')).getByTestId('grafico-legenda')).toHaveTextContent('Teca');
    const antes = servidor.pedidos.length;
    await clicar(screen.getByTestId('relatorio-periodo'));
    await clicar(await within(await screen.findByTestId('relatorio-periodo-itens')).findByText('Mês passado'));
    await waitFor(() => expect(servidor.pedidos.slice(antes).map((p) => p.ajustes.periodo?.tipo)).toEqual(['mes_anterior', 'mes_anterior', 'mes_anterior', 'mes_anterior']));
    expect(servidor.gravacoes).toEqual([]);
  });
  it('ajustar um pronto abre o montador com ele, já marcado para o painel; guardado, entra no lugar', async () => {
    await abrir();
    await clicar(within(await cartao('Valor total por espécie')).getByRole('button', { name: 'Ajustar Valor total por espécie' }));
    expect(await screen.findByTestId('relatorio-detalhe')).toBeInTheDocument();
    await clicar(screen.getByRole('tab', { name: 'Mudar' }));
    await act(async () => { fireEvent.change(screen.getByTestId('relatorio-nome'), { target: { value: 'Madeira por espécie' } }); });
    await clicar(screen.getByTestId('relatorio-guardar'));
    await waitFor(() => expect(servidor.meus.size).toBe(1));
    expect([...servidor.meus.values()][0].documento).toMatchObject({ painel: true, grafico: { tipo: 'pizza' } });
    cleanup();
    await abrir(`&de=${ID_DO_MODULO}`);
    expect(await cartao('Madeira por espécie')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Valor total por espécie' })).toBeNull();
    await clicar(screen.getByRole('button', { name: 'Ajustar Madeira por espécie' }));
    await waitFor(() => expect(texto(screen.getByTestId('endereco'))).toMatch(/relatorio=g/));
  });
  it('um cartão que não veio diz por quê, e os outros aparecem', async () => {
    cair = (req) => req.path.endsWith('/gerar') && req.body?.documento?.grupos[0]?.campo === 'c_especie_nome';
    await abrir();
    expect(await within(await cartao('Valor total por espécie')).findByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
    expect(await within(await cartao('Valor total por mês')).findByRole('img')).toBeInTheDocument();
    cair = null;
    await clicar(within(await cartao('Valor total por espécie')).getByRole('button', { name: 'Tentar novamente' }));
    expect(await within(await cartao('Valor total por espécie')).findByRole('img')).toBeInTheDocument();
  });
  it('dados que ela não vê', async () => {
    await abrir('&de=studio.outro');
    expect(await screen.findByTestId('painel-sem-dados')).toBeInTheDocument();
  });
});
