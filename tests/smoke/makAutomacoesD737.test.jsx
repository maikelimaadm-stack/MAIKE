/**
 * D-PROD-737 — as automações dentro do MAK Studio, da lista ao lançamento confirmado: tela, service, porta HTTP e o serviço real
 * das definições por trás (em memória). Mocks só da borda: sessão. O caminho contra o banco está em plataformaAutomacoes. Dados inventados.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDasAutomacoes } from '../apoio/servidorDasAutomacoes.js';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { acertarAcoes } from '@/domain/makAutomacoes/editor';
import { documentoPronto } from '@/domain/makAutomacoes/prontas';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

const SIMULACAO = { agora: { total: 2, exemplos: ['Diesel: 40 L', 'Milho: 0 kg'], aviso: { titulo: 'Produtos para repor', texto: 'Diesel: 40 L\nMilho: 0 kg' } }, historico: { dias: 7, fatos: null, avisos: 3, cortado: false }, avisos: [] };
const PROPOSTA = { id: 'prop-1', titulo: 'Revisão de Trator 02', operacao_nome: 'Manutenção de máquina', vence_em: '2026-11-23T13:00:00.000Z', linhas: [{ rotulo: 'Máquina', valor: 'Trator 02' }, { rotulo: 'Tipo', valor: 'PREVENTIVA' }] };
let servidor; let backend; let cair; let segurar;
const ligarServidor = (o) => { servidor = criarServidorDasAutomacoes(o); };
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  ligarServidor({ simulacao: SIMULACAO });
  cair = null;
  segurar = null;
  backend = instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    const r = await servidor.responder(req);
    await segurar?.(req);
    if (cair?.(req)) { cair = null; throw new TypeError('Failed to fetch'); }
    return r ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const digitar = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
const Endereco = () => { const ir = useNavigate(); return <><output data-testid="endereco">{useLocation().search}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /></>; };
const abrirTela = async (endereco = '/makstudio?parte=automacoes') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><MakStudio /><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const endereco = () => screen.getByTestId('endereco').textContent;
const noDialogo = async (nome) => clicar(within(await screen.findByRole('alertdialog')).getByRole('button', { name: nome }));
const comecar = async (pronta) => {
  await clicar((await screen.findAllByRole('button', { name: /Nova/ }))[0]);
  await clicar(await screen.findByText(pronta ? 'Usar uma pronta' : 'Começar em branco'));
  if (pronta) await clicar(await within(await screen.findByTestId('automacao-janela-prontas')).findByText(pronta));
  return screen.findByTestId('automacao-detalhe');
};
const publicar = async () => {
  await clicar(await screen.findByTestId('automacao-publicar'));
  const janela = await screen.findByTestId('automacao-janela-publicar');
  await clicar(within(janela).getByTestId('automacao-confirmar-publicar'));
};

describe('a lista', () => {
  it('mostra o que está ligado, parado e em rascunho, com a barra do Studio em cima, e abre pelo endereço', async () => {
    const id = await servidor.semear(documentoPronto('ponto-de-reposicao'), { publicada: true, linha: { ativo: true, ultima_em: '2026-11-16T10:00:00.000Z', valendo_agora: 4 } });
    await servidor.semear(documentoPronto('abastecimento-grande'), { publicada: true, linha: { ativo: false, falhas: 8, ultimo_erro: 'a fonte não existe mais' } });
    await servidor.semear(documentoPronto('tarefa-atrasada'));
    await abrirTela();
    const linha = (await screen.findByText('Produto no ponto de reposição')).closest('tr');
    expect(within(screen.getByTestId('studio-partes')).getByRole('button', { name: 'Automações' })).toHaveAttribute('aria-current', 'page');
    for (const x of ['Todo dia, às 6h', 'Avisa', 'Ligada', '4']) expect(linha).toHaveTextContent(x);
    expect(screen.getByText('Abastecimento acima de 300 litros').closest('tr')).toHaveTextContent('Parou');
    expect(screen.getByText('Tarefa atrasada').closest('tr')).toHaveTextContent('Rascunho');
    expect(screen.queryByTestId('automacao-esperando')).toBeNull();
    await act(async () => { fireEvent.doubleClick(linha); });
    await screen.findByTestId('automacao-detalhe');
    expect(endereco()).toContain(`parte=automacoes&automacao=${id}`);
    expect(servidor.gravacoes).toEqual([]);
  });

  it('lançamento pronto: o que foi recusado continua com o motivo, e confirmar tira da lista', async () => {
    ligarServidor({ propostas: [{ ...PROPOSTA, recusa: 'a máquina está inativa' }, { ...PROPOSTA, id: 'prop-2', titulo: 'Revisão de Trator 03' }] });
    await abrirTela();
    const faixa = await screen.findByTestId('automacao-esperando');
    expect(faixa).toHaveTextContent('2 lançamentos prontos esperam a sua confirmação.');
    await clicar(within(faixa).getByRole('button', { name: 'Ver' }));
    const janela = await screen.findByTestId('automacao-janela-propostas');
    const [primeira, segunda] = await within(janela).findAllByTestId('automacao-proposta');
    expect(primeira).toHaveTextContent('TipoPreventiva');
    await clicar(within(primeira).getByRole('button', { name: 'Confirmar e lançar' }));
    expect(await within(janela).findByRole('alert')).toHaveTextContent('a máquina está inativa');
    await clicar(within(segunda).getByRole('button', { name: 'Confirmar e lançar' }));
    await waitFor(() => expect(within(janela).getAllByTestId('automacao-proposta')).toHaveLength(1));
    await clicar(within(janela).getByRole('button', { name: 'Recusar' }));
    await noDialogo('Recusar');
    await within(janela).findByText('Nenhum lançamento esperando.');
    expect(servidor.gravacoes.map((g) => g.split('/').slice(-2).join('/'))).toEqual(['prop-1/confirmar', 'prop-2/confirmar', 'prop-1/recusar']);
  });
});

describe('montar', () => {
  it('de uma pronta: simular não grava, publicar grava, testa, publica para todos e liga nesta fazenda', async () => {
    await abrirTela();
    await comecar('Produto no ponto de reposição');
    await clicar(screen.getByTestId('automacao-simular'));
    const simulada = await screen.findByTestId('automacao-simulacao');
    await waitFor(() => expect(simulada).toHaveTextContent('Se rodasse agora, acharia 2 casos.'));
    expect(simulada).toHaveTextContent('Nos últimos 7 dias, teria avisado 3 vezes.');
    expect(simulada).toHaveTextContent('Diesel: 40 L');
    expect(servidor.gravacoes).toEqual([]);
    await publicar();
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    await waitFor(() => expect(screen.getByTestId('automacao-ligar')).toHaveAttribute('aria-checked', 'true'));
    expect(servidor.gravacoes).toEqual(['POST /studio/definicoes', 'POST /studio/definicoes/aut_1/publicar', 'POST /studio/definicoes/aut_1/publicar', 'POST /plataforma/automacoes/ligar']);
    // Salvar não é sair: ninguém pergunta se quer perder o que já foi guardado.
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByTestId('automacao-pendente')).toBeNull();
    expect((await servidor.defs.abrir(servidor.EU, 'aut_1')).definicao).toMatchObject({ situacao: 'publicado', versao_real: 1 });
  });

  it('em branco: escolher os dados já escreve um aviso que serve; a condição vira a regra guardada', async () => {
    await abrirTela();
    const tela = await comecar(null);
    await clicar(screen.getByTestId('automacao-publicar'));
    await noDialogo(/Ok|Entendi|Fechar/i);
    expect(screen.queryByTestId('automacao-janela-publicar')).toBeNull();
    await escolherOpcao(screen.getByRole('combobox', { name: /Olhar/ }), 'Saldo do estoque por lote');
    await digitar(screen.getByTestId('automacao-nome'), 'Saldo alto');
    await clicar(screen.getByTestId('automacao-condicao-mais'));
    await escolherOpcao(screen.getByRole('combobox', { name: /Campo/ }), 'Saldo');
    await escolherOpcao(screen.getByRole('combobox', { name: /Comparação/ }), 'maior que');
    await digitar(within(screen.getByTestId('automacao-condicao')).getByRole('textbox'), '10,5');
    expect(tela).toHaveTextContent('SeSaldo maior que 10,5');
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    const { rascunho, situacao } = (await servidor.defs.abrir(servidor.EU, 'aut_1')).definicao;
    expect(situacao).toBe('rascunho');
    expect(rascunho).toMatchObject({ nome: 'Saldo alto', quando: { tipo: 'horario', hora: 7 }, olhar: { fonte: 'estoque.camadas' }, se: { campo: 'quantidade', op: 'maior', valor: '10.5' }, entao: [{ tipo: 'avisar', titulo: 'Saldo alto', texto: '{produto}: {quantidade}, {validade}' }] });
  });

  it('um módulo criado no MAK Studio serve de dados, com a situação e a escolha em palavras (D-PROD-773)', async () => {
    await abrirTela();
    await comecar(null);
    await escolherOpcao(screen.getByRole('combobox', { name: /Olhar/ }), 'Saídas de madeira');
    await clicar(screen.getByTestId('automacao-condicao-mais'));
    await escolherOpcao(screen.getByRole('combobox', { name: /Campo/ }), 'Espécie');
    await escolherOpcao(within(screen.getByTestId('automacao-condicao')).getAllByRole('combobox').at(-1), 'Teca');
    await digitar(screen.getByTestId('automacao-nome'), 'Saiu teca');
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    const { rascunho } = (await servidor.defs.abrir(servidor.EU, 'aut_1')).definicao;
    expect(rascunho).toMatchObject({ olhar: { fonte: 'studio.mod_madeira', periodo: { tipo: 'hoje' } }, se: { campo: 'c_especie_nome', op: 'igual', valor: 'Teca' }, entao: [{ texto: '{c_responsavel_nome}: {c_quantidade}, {c_data}' }] });
  });

  it('enquanto salva, nada muda; o que foi salvo é o que fica', async () => {
    await abrirTela();
    await comecar('Tarefa atrasada');
    let soltar = () => {};
    segurar = (req) => (req.method === 'POST' && req.path === '/studio/definicoes' ? new Promise((r) => { soltar = r; }) : null);
    await digitar(screen.getByTestId('automacao-nome'), 'Nome um');
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(() => expect(screen.getByTestId('automacao-nome').closest('[inert]')).not.toBeNull());
    await digitar(screen.getByTestId('automacao-nome'), 'Nome dois');
    await act(async () => { soltar(); });
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    await waitFor(() => expect(screen.getByTestId('automacao-nome').closest('[inert]')).toBeNull());
    expect(screen.getByTestId('automacao-nome')).toHaveValue('Nome um');
    await digitar(screen.getByTestId('automacao-nome'), 'Nome dois');
    expect(screen.getByTestId('automacao-nome')).toHaveValue('Nome dois');
  });

  it('o lançamento que veio da conversa, com a máquina escolhida, não some ao trocar o que ela olha', () => {
    const existe = EXISTE;
    const proposta = { id: 'p1', tipo: 'propor', titulo: 'Olhar o tanque', operacao: 'manutencao.confirmar', corpo: { bem_id: 'maq-1', tipo: 'CORRETIVA', descricao: 'Olhar o tanque', data: { hoje: true } } };
    const doc = { ...documentoPronto('tarefa-atrasada'), olhar: { fonte: 'estoque.camadas' }, se: null, entao: [proposta] };
    expect(acertarAcoes(doc, existe)).toEqual([]);
    const cita = { ...proposta, corpo: { ...proposta.corpo, descricao: { texto: 'Olhar {nao_existe}' } } };
    expect(acertarAcoes({ ...doc, entao: [cita] }, existe).map((a) => a.op)).toEqual(['remover_acao', 'avisar']);
  });

  it('a internet cai depois de guardar: publicar de novo não cria duas', async () => {
    await abrirTela();
    await comecar('Tarefa atrasada');
    cair = (req) => req.method === 'POST' && req.path === '/studio/definicoes';
    await publicar();
    await noDialogo(/Ok|Entendi|Fechar/i);
    await publicar();
    await waitFor(() => expect(endereco()).toContain('automacao='));
    expect(await servidor.defs.listar(servidor.EU)).toHaveLength(1);
    expect(backend.chamadas.filter((c) => c.path === '/studio/definicoes' && c.method === 'POST')).toHaveLength(2);
  });

  it('sair com mudança pergunta; ficar mantém o que foi mexido, sair não grava', async () => {
    const id = await servidor.semear(documentoPronto('tarefa-atrasada'), { publicada: true, linha: { ativo: true } });
    await abrirTela();
    const linha = (await screen.findByText('Tarefa atrasada')).closest('tr');
    await act(async () => { fireEvent.doubleClick(linha); });
    await digitar(await screen.findByTestId('automacao-nome'), 'Tarefa muito atrasada');
    await screen.findByTestId('automacao-pendente');
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await noDialogo('Cancelar');
    await waitFor(() => expect(endereco()).toContain(id));
    expect(screen.getByRole('heading', { name: 'Tarefa muito atrasada' })).toBeInTheDocument();
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await noDialogo('Sair');
    await screen.findByText('Tarefa atrasada');
    expect(servidor.gravacoes).toEqual([]);
  });
});

describe('depois de publicada', () => {
  it('versões: voltar traz o rascunho antigo, tirar de uso para, arquivar sai da lista', async () => {
    const id = await servidor.semear(documentoPronto('tarefa-atrasada'), { publicada: true, linha: { ativo: true } });
    await abrirTela(`/makstudio?parte=automacoes&automacao=${id}`);
    await digitar(await screen.findByTestId('automacao-nome'), 'Outro nome');
    await publicar();
    await waitFor(() => expect(screen.queryByTestId('automacao-janela-publicar')).toBeNull());
    await clicar(screen.getByRole('tab', { name: 'Versões' }));
    const versoes = await screen.findByTestId('automacao-versoes');
    await waitFor(() => expect(versoes).toHaveTextContent('Versão 2'));
    await clicar(within(versoes).getAllByRole('button', { name: 'Voltar' })[1]);
    await noDialogo('Voltar');
    await screen.findByText('O rascunho tem mudanças que ainda não foram publicadas.');
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao).toMatchObject({ versao_real: 2, rascunho: { nome: 'Tarefa atrasada' } });
    await clicar(screen.getByRole('button', { name: 'Tirar de uso' }));
    await noDialogo('Tirar de uso');
    await waitFor(() => expect(screen.getByTestId('automacao-situacao')).toHaveTextContent('Fora de uso'));
    await clicar(screen.getByRole('button', { name: 'Arquivar' }));
    await noDialogo('Arquivar');
    await screen.findByText('Nenhuma automação ainda');
    expect(endereco()).toBe('?parte=automacoes');
  });

  it('histórico diz o que ela fez e por que não rodou; a chave desliga', async () => {
    const id = await servidor.semear(documentoPronto('ponto-de-reposicao'), { publicada: true, linha: { ativo: true, falhas: 1, ultimo_erro: 'a consulta demorou demais' }, rodadas: [{ em: '2026-11-16T10:00:00.000Z', resultado: 'FALHOU', erro: 'a consulta demorou demais' }, { em: '2026-11-15T10:00:00.000Z', avisos: 1, propostas: 2 }] });
    await abrirTela(`/makstudio?parte=automacoes&automacao=${id}`);
    expect(await screen.findByTestId('automacao-erro')).toHaveTextContent('A última vez não rodou: a consulta demorou demais');
    await clicar(screen.getByRole('tab', { name: 'Histórico' }));
    const historico = await screen.findByTestId('automacao-historico');
    expect(historico).toHaveTextContent('Não rodou');
    expect(historico).toHaveTextContent('1 aviso · 2 lançamentos prontos');
    await clicar(screen.getByTestId('automacao-ligar'));
    await waitFor(() => expect(screen.getByTestId('automacao-ligar')).toHaveAttribute('aria-checked', 'false'));
  });
});
