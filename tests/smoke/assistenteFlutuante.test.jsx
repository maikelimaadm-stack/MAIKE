/**
 * D-PROD-230 — Assistente só de leitura: botão flutuante, painel, envio com histórico,
 * erro de "não configurado", conversa preservada ao fechar/reabrir e ao trocar de tela
 * (o componente vive no Layout), e o Layout monta o botão uma vez.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError, API_ERROR_CODES } from '@/apis/_core/ApiError';

const plataforma = vi.hoisted(() => ({ atual: 'web' }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => plataforma.atual, isPluginAvailable: () => false }, registerPlugin: () => ({}) }));

const perguntar = vi.fn();
const confirmar = vi.fn();
const cancelar = vi.fn(() => Promise.resolve({ cancelado: true }));
const listarAvisos = vi.fn();
const carregarConversa = vi.fn();
let opcoesDoFluxo = null;
vi.mock('@/services/assistenteService', () => ({
  perguntarAssistenteAoVivo: (d, o) => {
    opcoesDoFluxo = o;
    return perguntar(d, o);
  },
  confirmarLancamento: (vale) => confirmar(vale),
  cancelarLancamento: (vale) => cancelar(vale),
  listarAvisos: (empresaId) => listarAvisos(empresaId),
  carregarConversa: (empresaId) => carregarConversa(empresaId),
  // D-PROD-605: sem a voz natural no servidor; a fala sai pela voz do aparelho, como estes testes esperam.
  vozNaturalDaResposta: () => Promise.reject(new ApiError(API_ERROR_CODES.ASSISTENTE_VOZ_NAO_CONFIGURADA)),
}));

import AssistenteFlutuante, { falasDoServidor, comandoDeVoz, PRAZO_RESPOSTA_MS, MENSAGEM_DEMOROU } from '@/components/assistente/AssistenteFlutuante';
import { textoParaFalar, mensagemDoErroDeVoz, ehEco, MENSAGEM_NAO_OUVI, MENSAGEM_SEM_PERMISSAO_VOZ } from '@/hooks/useVozDoAssistente';
import { avisosNovos } from '@/hooks/useAvisosDoAssistente';

beforeEach(() => {
  perguntar.mockReset();
  confirmar.mockReset();
  listarAvisos.mockReset();
  listarAvisos.mockReturnValue(new Promise(() => {})); // por padrão, sem resposta: os outros testes não veem o sino
  carregarConversa.mockReset();
  carregarConversa.mockReturnValue(new Promise(() => {})); // por padrão, nada guardado chega: os outros testes começam vazios
  window.localStorage?.clear?.();
});
afterEach(() => cleanup());

const perguntarPeloCampo = (texto) => {
  fireEvent.change(screen.getByTestId('assistente-campo'), { target: { value: texto } });
  fireEvent.click(screen.getByTestId('assistente-enviar'));
};

const CARTAO = {
  tipo: 'lancamento',
  operacao: 'estoque.entrada.confirmar',
  titulo: 'Entrada no estoque',
  resumo: 'Entrada de 40 kg de ureia no Galpão',
  linhas: [{ rotulo: 'Item', valor: 'Ureia · 40 kg · no Galpão · a R$ 3,5' }],
  vale: 'abcdefghijklmnop.assinatura',
  perigoso: false,
};

describe('AssistenteFlutuante — o que foi criado no MAK Studio (D-PROD-781)', () => {
  const criar = async (no_studio) => {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const cliente = new QueryClient();
    for (const k of [['mak-studio', 'definicoes'], ['mak-relatorios', 'lista'], ['estoque-saldos']]) cliente.setQueryData(k, []);
    const navegar = vi.fn();
    perguntar.mockResolvedValueOnce({ resposta: 'Confira.', acoes: [{ ...CARTAO, operacao: 'studio.definicao.criar', titulo: 'Criar no MAK Studio' }] });
    confirmar.mockResolvedValueOnce({ lancado: true, status: 201, registro: { id: 'x', numero: null }, no_studio });
    render(<QueryClientProvider client={cliente}><AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" navegar={navegar} /></QueryClientProvider>);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('me crie um controle');
    fireEvent.click(await screen.findByTestId('assistente-lancamento-confirmar'));
    await screen.findByTestId('assistente-lancamento-ok');
    return { cliente, navegar };
  };
  it.each([
    [{ tipo: 'modulo', id: 'd1' }, 'definicao=d1'],
    [{ tipo: 'extensao', id: 'd2' }, 'definicao=d2'],
    [{ tipo: 'relatorio', id: 'd3' }, 'parte=relatorios&relatorio=d:d3'],
    [{ tipo: 'painel', id: 'd5' }, 'parte=relatorios&ver=paineis&painel=d:d5'],
    [{ tipo: 'automacao', id: 'd4' }, 'parte=automacoes&automacao=d4'],
  ])('%o: o botão abre na tela certa e as listas do Studio se atualizam', async (no_studio, endereco) => {
    const { cliente, navegar } = await criar(no_studio);
    expect(screen.getByTestId('assistente-lancamento-ok').textContent).toContain('Salvo no MAK Studio');
    expect(['mak-studio', 'mak-relatorios'].every((k) => cliente.getQueryCache().find({ queryKey: [k], exact: false }).state.isInvalidated)).toBe(true);
    expect(cliente.getQueryState(['estoque-saldos']).isInvalidated).toBe(false);
    fireEvent.click(screen.getByTestId('assistente-abrir-no-studio'));
    expect(navegar.mock.calls[0][0].toLowerCase()).toContain('makstudio?');
    expect(navegar.mock.calls[0][0]).toContain(endereco);
  });
  it.each([
    ['Lançado', {}, 'm=m1'], ['Lançado', { teste: true }, 'm=m1&teste=1'],
    ['Salvo no MAK Studio', { tipo: 'comentario' }, 'm=m1'], ['Salvo no MAK Studio', { tipo: 'visao', teste: true }, 'm=m1&teste=1'],
  ])('num controle criado, "%s" %o, e o botão leva à lista dele', async (diz, extra, endereco) => {
    const { cliente, navegar } = await criar({ tipo: 'registro', id: 'r1', modulo: 'm1', ...extra });
    expect(screen.getByTestId('assistente-lancamento-ok').textContent).toContain(diz);
    expect(cliente.getQueryCache().find({ queryKey: ['mak-studio'], exact: false }).state.isInvalidated).toBe(true);
    const botao = screen.getByTestId('assistente-abrir-no-studio');
    expect(botao.textContent).toBe('Ver os lançamentos');
    fireEvent.click(botao);
    expect(navegar.mock.calls[0][0].toLowerCase()).toContain('modulocriado?');
    expect(navegar.mock.calls[0][0].endsWith(endereco)).toBe(true);
  });
  it('id fora do formato não vira botão; a conversa guardada volta com ele', async () => {
    await criar({ tipo: 'modulo', id: '../x?y' });
    expect(screen.queryByTestId('assistente-abrir-no-studio')).toBeNull();
    const [f] = falasDoServidor([{ papel: 'assistente', texto: 'ok', cartoes: [{ ...CARTAO, vale: undefined, estado: 'lancado', no_studio: { tipo: 'modulo', id: 'd1' } }] }]);
    expect(f.lancamentos[0]).toMatchObject({ estado: 'lancado', noStudio: { tipo: 'modulo', id: 'd1' } });
  });
});

describe('AssistenteFlutuante — lançamento com Confirmar (D-PROD-596)', () => {
  it('mostra o cartão, só grava no Confirmar e leva o resultado no histórico', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Preparei a entrada. Confira e toque em Confirmar.', acoes: [CARTAO] }).mockResolvedValueOnce({ resposta: 'ok' });
    confirmar.mockResolvedValueOnce({ lancado: true, status: 201, registro: { id: 'x', numero: 12 } });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('lança 40 kg de ureia no galpão');
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento')).toBeTruthy());
    expect(screen.getByText('Ureia · 40 kg · no Galpão · a R$ 3,5')).toBeTruthy();
    expect(confirmar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('assistente-lancamento-confirmar'));
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento-ok').textContent).toContain('Lançado nº 12'));
    expect(confirmar).toHaveBeenCalledWith('abcdefghijklmnop.assinatura');
    expect(screen.queryByTestId('assistente-lancamento-confirmar')).toBeNull();
    perguntarPeloCampo('obrigado');
    await waitFor(() => expect(perguntar).toHaveBeenCalledTimes(2));
    const historico = perguntar.mock.calls[1][0].historico;
    expect(historico[1].texto).toContain('Entrada no estoque: confirmado e lançado nº 12.');
    expect(JSON.stringify(historico)).not.toContain('assinatura');
  });

  it('D-PROD-638: "confirma" escrito confirma o cartão sem nova pergunta à IA', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Preparei. Confira.', acoes: [CARTAO] });
    confirmar.mockResolvedValueOnce({ lancado: true, status: 201, registro: { id: 'x', numero: 7 } });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('lança 40 kg de ureia no galpão');
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento')).toBeTruthy());
    perguntarPeloCampo('Confirma');
    await waitFor(() => expect(confirmar).toHaveBeenCalledWith('abcdefghijklmnop.assinatura'));
    expect(perguntar).toHaveBeenCalledTimes(1);
  });

  it('D-PROD-638: cartão de exclusão só confirma com "confirma excluir"', async () => {
    const EXCLUIR = { ...CARTAO, operacao: 'estoque.entrada.excluir', titulo: 'Excluir entrada', perigoso: true };
    perguntar.mockResolvedValueOnce({ resposta: 'Vou excluir a entrada nº 12.', acoes: [EXCLUIR] });
    confirmar.mockResolvedValueOnce({ lancado: true, status: 200, registro: { id: 'x', numero: 12 } });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('exclui a entrada 12');
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento')).toBeTruthy());
    expect(screen.getByTestId('assistente-lancamento-confirmar').textContent).toContain('Confirmar exclusão');
    perguntarPeloCampo('confirma');
    await waitFor(() => expect(screen.getByText(/diga ou escreva "confirma excluir"/)).toBeTruthy());
    expect(confirmar).not.toHaveBeenCalled();
    perguntarPeloCampo('confirma excluir');
    await waitFor(() => expect(confirmar).toHaveBeenCalledWith('abcdefghijklmnop.assinatura'));
    expect(perguntar).toHaveBeenCalledTimes(1);
  });

  it('erro do servidor fica no cartão com "Tentar de novo"; Cancelar não grava nada', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Preparei.', acoes: [CARTAO, { ...CARTAO, titulo: 'Saída do estoque' }] });
    confirmar.mockResolvedValueOnce({ lancado: false, status: 409, mensagem: 'Saldo insuficiente no Galpão.' });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('lança');
    await waitFor(() => expect(screen.getAllByTestId('assistente-lancamento')).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId('assistente-lancamento-confirmar')[0]);
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento-erro').textContent).toContain('Saldo insuficiente no Galpão.'));
    expect(screen.getAllByTestId('assistente-lancamento-confirmar')[0].textContent).toContain('Tentar de novo');
    fireEvent.click(screen.getAllByTestId('assistente-lancamento-cancelar')[1]);
    expect(screen.getByText('Cancelado. Nada foi gravado.')).toBeTruthy();
    expect(confirmar).toHaveBeenCalledTimes(1);
    // D-PROD-628: o servidor também fica sabendo (outra aba não confirma mais o cartão cancelado).
    expect(cancelar).toHaveBeenCalledWith(CARTAO.vale);
  });

  it('ignora cartão sem vale', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'x', acoes: [{ ...CARTAO, vale: undefined }] });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('lança');
    await waitFor(() => expect(screen.getByText('x')).toBeTruthy());
    expect(screen.queryByTestId('assistente-lancamento')).toBeNull();
  });
});

describe('AssistenteFlutuante — conversa guardada no servidor (D-PROD-623)', () => {
  const GUARDADAS = [
    { papel: 'usuario', texto: 'lança 40 kg de ureia no galpão' },
    { papel: 'assistente', texto: 'Preparei a entrada.', cartoes: [CARTAO] },
    { papel: 'usuario', texto: 'e a outra?' },
    { papel: 'assistente', texto: 'Lancei.', cartoes: [{ ...CARTAO, vale: undefined, estado: 'lancado', mensagem: 'nº 9' }] },
  ];

  it('falasDoServidor: cartão com vale volta pendente, lançado volta com o número, lixo fica de fora', () => {
    const falas = falasDoServidor([...GUARDADAS, { papel: 'sistema', texto: 'x' }, null, { papel: 'usuario', texto: '  ' }]);
    expect(falas).toHaveLength(4);
    expect(falas[1].lancamentos[0]).toMatchObject({ titulo: 'Entrada no estoque', vale: CARTAO.vale, estado: 'pendente' });
    expect(falas[3].lancamentos[0]).toMatchObject({ estado: 'lancado', mensagem: 'nº 9', vale: '' });
    expect(falas[0].lancamentos).toBeUndefined();
    expect(falasDoServidor(undefined)).toEqual([]);
  });

  it('ao abrir com a lista vazia, mostra a conversa guardada com o cartão pendente e o já lançado', async () => {
    carregarConversa.mockResolvedValueOnce({ mensagens: GUARDADAS });
    confirmar.mockResolvedValueOnce({ lancado: true, status: 201, registro: { id: 'x', numero: 12 } });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    expect(carregarConversa).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await waitFor(() => expect(screen.getAllByTestId('assistente-lancamento')).toHaveLength(2));
    expect(carregarConversa).toHaveBeenCalledWith('emp-1');
    expect(screen.getByText('Preparei a entrada.')).toBeTruthy();
    expect(screen.getByTestId('assistente-lancamento-ok').textContent).toContain('Lançado nº 9');
    fireEvent.click(screen.getByTestId('assistente-lancamento-confirmar'));
    await waitFor(() => expect(confirmar).toHaveBeenCalledWith(CARTAO.vale));
  });

  it('falha ao carregar é ignorada e a conversa fica vazia; reabrir com falas não busca de novo', async () => {
    carregarConversa.mockRejectedValueOnce(new Error('sem rede'));
    perguntar.mockResolvedValueOnce({ resposta: 'Olá!' });
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await waitFor(() => expect(carregarConversa).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('assistente-lancamento')).toBeNull();
    perguntarPeloCampo('oi');
    await waitFor(() => expect(screen.getByText('Olá!')).toBeTruthy());
    fireEvent.click(screen.getByTestId('assistente-fechar'));
    fireEvent.click(screen.getByTestId('assistente-botao'));
    expect(carregarConversa).toHaveBeenCalledTimes(1);
  });

  it('a conversa de outra fazenda que chega atrasada é descartada', async () => {
    let entregar;
    carregarConversa.mockReturnValueOnce(new Promise((r) => { entregar = r; }));
    const { rerender } = render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await waitFor(() => expect(carregarConversa).toHaveBeenCalledWith('emp-1'));
    rerender(<AssistenteFlutuante empresaId="emp-2" />);
    await act(async () => { entregar({ mensagens: GUARDADAS }); });
    expect(screen.queryByText('Preparei a entrada.')).toBeNull();
  });
});

describe('AssistenteFlutuante', () => {
  it('abre pelo botão, envia a pergunta com fazenda e tela e mostra a resposta', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'O PASTO 3 está pronto.', ferramentas: ['listar_pastos'], recusada: false });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    expect(screen.queryByTestId('assistente-painel')).toBeNull();
    fireEvent.click(screen.getByTestId('assistente-botao'));
    expect(screen.getByTestId('assistente-painel')).toBeTruthy();
    perguntarPeloCampo('Quais pastos estão prontos?');
    await waitFor(() => expect(screen.getByText('O PASTO 3 está pronto.')).toBeTruthy());
    expect(perguntar.mock.calls[0][0]).toEqual({ empresa_id: 'emp-1', pergunta: 'Quais pastos estão prontos?', tela: 'MapaGeral', historico: [] });
  });

  it('leva o histórico na segunda pergunta e mantém a conversa ao fechar, reabrir e trocar de tela', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Resposta 1' }).mockResolvedValueOnce({ resposta: 'Resposta 2' });
    const { rerender } = render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('Pergunta 1');
    await waitFor(() => expect(screen.getByText('Resposta 1')).toBeTruthy());
    fireEvent.click(screen.getByTestId('assistente-fechar'));
    rerender(<AssistenteFlutuante empresaId="emp-1" tela="CadastroLotes" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    expect(screen.getByText('Resposta 1')).toBeTruthy();
    perguntarPeloCampo('Pergunta 2');
    await waitFor(() => expect(screen.getByText('Resposta 2')).toBeTruthy());
    expect(perguntar.mock.calls[1][0]).toEqual({
      empresa_id: 'emp-1',
      pergunta: 'Pergunta 2',
      tela: 'CadastroLotes',
      historico: [{ papel: 'usuario', texto: 'Pergunta 1' }, { papel: 'assistente', texto: 'Resposta 1' }],
    });
  });

  it('trocar de fazenda começa outra conversa e descarta a resposta atrasada da fazenda anterior', async () => {
    let soltar;
    perguntar.mockImplementationOnce(() => new Promise((r) => { soltar = r; })).mockResolvedValueOnce({ resposta: 'Resposta da fazenda 2' });
    const { rerender } = render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('Pergunta na fazenda 1');
    expect(screen.getByText('Pergunta na fazenda 1')).toBeTruthy();
    rerender(<AssistenteFlutuante empresaId="emp-2" tela="MapaGeral" />);
    expect(screen.queryByText('Pergunta na fazenda 1')).toBeNull();
    soltar({ resposta: 'Resposta atrasada da fazenda 1' });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText('Resposta atrasada da fazenda 1')).toBeNull();
    perguntarPeloCampo('Pergunta na fazenda 2');
    await waitFor(() => expect(screen.getByText('Resposta da fazenda 2')).toBeTruthy());
    expect(perguntar.mock.calls[1][0]).toEqual({ empresa_id: 'emp-2', pergunta: 'Pergunta na fazenda 2', tela: 'MapaGeral', historico: [] });
  });

  it('mostra a resposta aos pedaços, com o status da consulta, e troca pelo texto final', async () => {
    let soltar;
    perguntar.mockImplementationOnce(() => new Promise((r) => { soltar = r; }));
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('Quais pastos estão prontos?');
    expect(screen.getByTestId('assistente-status').textContent).toBe('Pensando…');
    act(() => opcoesDoFluxo.aoFerramenta('listar_pastos'));
    expect(screen.getByTestId('assistente-status').textContent).toBe('Vendo os pastos…');
    act(() => opcoesDoFluxo.aoTexto('O **PASTO 3** '));
    expect(screen.getByTestId('assistente-fala-parcial').textContent).toContain('O PASTO 3');
    expect(screen.getByTestId('assistente-fala-parcial').querySelector('strong').textContent).toBe('PASTO 3');
    act(() => opcoesDoFluxo.aoTexto('está pronto.'));
    expect(screen.getByTestId('assistente-fala-parcial').textContent).toContain('está pronto.');
    // Enquanto responde, o botão é "Parar" (não dá para mandar outra).
    expect(screen.queryByTestId('assistente-enviar')).toBeNull();
    expect(screen.getByTestId('assistente-parar')).toBeTruthy();
    await act(async () => soltar({ resposta: 'O **PASTO 3** está pronto.' }));
    expect(screen.queryByTestId('assistente-fala-parcial')).toBeNull();
    expect(screen.getByTestId('assistente-fala-resposta').textContent).toBe('O PASTO 3 está pronto.');
    expect(screen.getByTestId('assistente-enviar')).toBeTruthy();
  });

  it('a prévia não emenda o texto de antes da consulta com a resposta', async () => {
    let soltar;
    perguntar.mockImplementationOnce(() => new Promise((r) => { soltar = r; }));
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('Quais pastos estão prontos?');
    act(() => opcoesDoFluxo.aoTexto('Vou ver os pastos.'));
    act(() => opcoesDoFluxo.aoFerramenta('listar_pastos'));
    expect(screen.queryByTestId('assistente-fala-parcial')).toBeNull();
    expect(screen.getByTestId('assistente-status').textContent).toBe('Vendo os pastos…');
    act(() => opcoesDoFluxo.aoTexto('O PASTO 3 está pronto.'));
    expect(screen.getByTestId('assistente-fala-parcial').textContent).not.toContain('Vou ver');
    await act(async () => soltar({ resposta: 'O PASTO 3 está pronto.' }));
  });

  it('resposta que não chega no prazo é encerrada com aviso (a tela não fica presa)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      perguntar.mockImplementationOnce(
        (_d, o) =>
          new Promise((_r, rejeitar) => {
            o.signal.addEventListener('abort', () => rejeitar(Object.assign(new Error('cancelado'), { name: 'AbortError' })));
          }),
      );
      render(<AssistenteFlutuante empresaId="emp-1" />);
      fireEvent.click(screen.getByTestId('assistente-botao'));
      perguntarPeloCampo('Quantas cabeças?');
      expect(screen.getByTestId('assistente-carregando')).toBeTruthy();
      await act(async () => vi.advanceTimersByTime(PRAZO_RESPOSTA_MS + 10));
      expect(screen.getByText(MENSAGEM_DEMOROU)).toBeTruthy();
      expect(screen.queryByTestId('assistente-carregando')).toBeNull();
      expect(screen.queryByTestId('assistente-parar')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('"Parar" cancela e mantém o que já chegou, marcado como interrompido', async () => {
    perguntar.mockImplementationOnce(
      (_d, o) =>
        new Promise((_r, rejeitar) => {
          o.signal.addEventListener('abort', () => rejeitar(Object.assign(new Error('cancelado'), { name: 'AbortError' })));
        }),
    );
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('Pergunta longa');
    act(() => opcoesDoFluxo.aoTexto('Parte da resposta'));
    fireEvent.click(screen.getByTestId('assistente-parar'));
    await waitFor(() => expect(screen.getByTestId('assistente-fala-resposta').textContent).toContain('Parte da resposta'));
    expect(screen.getByTestId('assistente-fala-resposta').textContent).toContain('(resposta interrompida)');
    expect(screen.getByTestId('assistente-enviar')).toBeTruthy();
  });

  it('mostra a mensagem de "não configurado" e não manda o erro como histórico', async () => {
    perguntar.mockRejectedValueOnce(new ApiError(API_ERROR_CODES.ASSISTENTE_NAO_CONFIGURADO));
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('oi');
    await waitFor(() => expect(screen.getByText(/não está configurado/)).toBeTruthy());
  });

  it('sem fazenda escolhida não chama o servidor', () => {
    render(<AssistenteFlutuante empresaId={null} />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('oi');
    expect(perguntar).not.toHaveBeenCalled();
    expect(screen.getByText(/Escolha uma fazenda/)).toBeTruthy();
  });

  it('o Layout monta o assistente uma vez, para todas as telas logadas, só com a permissão do chat (D-PROD-595)', () => {
    const layout = readFileSync('src/Layout.jsx', 'utf8');
    expect(layout.match(/<AssistenteFlutuante /g)?.length).toBe(1);
    expect(layout).toMatch(/assistenteLigado\(\) && podeUsarChatMakIa \? \(<AssistenteFlutuante /);
    expect(layout).toMatch(/podeUsarChatMakIa = isAdminUser \|\| canAccessPage\(normalizedPermissions, PERMISSAO_CHAT_MAK_IA\.tela, PERMISSAO_CHAT_MAK_IA\.modulo\)/);
  });

  it('interruptor: desligado sem VITE_ASSISTENTE_LIGADO=true', async () => {
    const carregar = async () => {
      vi.resetModules();
      return (await import('@/components/assistente/assistenteLigado')).assistenteLigado();
    };
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', '');
    expect(await carregar()).toBe(false);
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', 'false');
    expect(await carregar()).toBe(false);
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', 'true');
    expect(await carregar()).toBe(true);
    vi.unstubAllEnvs();
  });

  it('iOS: fica desligado mesmo com VITE_ASSISTENTE_LIGADO=true', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', 'true');
    plataforma.atual = 'ios';
    try {
      const { assistenteLigado } = await import('@/components/assistente/assistenteLigado');
      expect(assistenteLigado()).toBe(false);
    } finally {
      plataforma.atual = 'web';
      vi.unstubAllEnvs();
    }
  });

  it('Android: segue a variável de build (ligado com VITE_ASSISTENTE_LIGADO=true)', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', 'true');
    plataforma.atual = 'android';
    try {
      const { assistenteLigado } = await import('@/components/assistente/assistenteLigado');
      expect(assistenteLigado()).toBe(true);
    } finally {
      plataforma.atual = 'web';
      vi.unstubAllEnvs();
    }
  });
});

/** Reconhecedor de voz falso do navegador: o teste dispara a fala. */
class ReconhecedorFalso {
  static ultimo = null;
  constructor() {
    ReconhecedorFalso.ultimo = this;
    this.abortado = false;
  }
  start() {
    this.iniciado = true;
  }
  abort() {
    this.abortado = true;
    this.onend?.();
  }
  stop() {
    this.parado = true;
    this.onend?.();
  }
  /** @param {string} texto @param {boolean} final */
  dizer(texto, final) {
    const r = [{ transcript: texto }];
    r.isFinal = final;
    this.onresult?.({ results: [r] });
    if (final) this.onend?.();
  }
}

describe('AssistenteFlutuante — falar e ouvir (D-PROD-598)', () => {
  let falado;
  beforeEach(() => {
    falado = [];
    window.webkitSpeechRecognition = ReconhecedorFalso;
    window.SpeechSynthesisUtterance = function (t) {
      this.text = t;
    };
    window.speechSynthesis = { speaking: true, speak: (u) => falado.push(u), cancel: vi.fn(), getVoices: () => [{ lang: 'pt-BR', name: 'Luciana' }] };
  });
  afterEach(() => {
    delete window.webkitSpeechRecognition;
    delete window.SpeechSynthesisUtterance;
    delete window.speechSynthesis;
  });

  it('o microfone transcreve, envia como pergunta falada e lê a resposta em voz alta', async () => {
    perguntar.mockResolvedValueOnce({ resposta: '**Preparei** a entrada de 40 kg. Confira o cartão e toque em Confirmar.', acoes: [CARTAO] });
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    fireEvent.click(screen.getByTestId('assistente-microfone'));
    expect(ReconhecedorFalso.ultimo.lang).toBe('pt-BR');
    act(() => ReconhecedorFalso.ultimo.dizer('lança quarenta quilos', false));
    expect(screen.getByTestId('assistente-campo').value).toBe('lança quarenta quilos');
    expect(screen.getByTestId('assistente-parar-de-ouvir')).toBeTruthy();
    act(() => ReconhecedorFalso.ultimo.dizer('lança 40 kg de ureia no galpão', true));
    await waitFor(() => expect(perguntar).toHaveBeenCalledTimes(1));
    expect(perguntar.mock.calls[0][0]).toMatchObject({ pergunta: 'lança 40 kg de ureia no galpão', por_voz: true });
    await waitFor(() => expect(falado.length).toBe(1));
    expect(falado[0].text).toBe('Preparei a entrada de 40 kg. Confira o cartão e toque em Confirmar.');
    expect(falado[0].lang).toBe('pt-BR');
    // O cartão continua esperando o toque: a fala não grava nada.
    expect(screen.getByTestId('assistente-lancamento-confirmar')).toBeTruthy();
    expect(confirmar).not.toHaveBeenCalled();
    expect(screen.getByTestId('assistente-calar')).toBeTruthy();
  });

  it('fechado o painel antes da resposta chegar, a resposta falada não toca', async () => {
    let responder;
    perguntar.mockReturnValueOnce(new Promise((r) => { responder = r; }));
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    fireEvent.click(screen.getByTestId('assistente-microfone'));
    act(() => ReconhecedorFalso.ultimo.dizer('quanto tem de ureia', true));
    await waitFor(() => expect(perguntar).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId('assistente-fechar'));
    await act(async () => responder({ resposta: 'Tem 40 kg no Galpão.' }));
    expect(falado).toHaveLength(0);
  });

  it('pergunta escrita não é marcada como voz nem lida em voz alta; sem fala, avisa', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Tem 120 cabeças.' });
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('quantas cabeças?');
    await waitFor(() => expect(screen.getByText('Tem 120 cabeças.')).toBeTruthy());
    expect(perguntar.mock.calls[0][0].por_voz).toBeUndefined();
    expect(falado.length).toBe(0);
    fireEvent.click(screen.getByTestId('assistente-microfone'));
    act(() => {
      ReconhecedorFalso.ultimo.onerror?.({ error: 'no-speech' });
      ReconhecedorFalso.ultimo.onend?.();
    });
    expect(screen.getByTestId('assistente-voz-erro').textContent).toBe(MENSAGEM_NAO_OUVI);
    expect(perguntar).toHaveBeenCalledTimes(1);
  });

  it('segurar o microfone grava enquanto segura e envia ao soltar (como áudio do WhatsApp)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      perguntar.mockResolvedValueOnce({ resposta: 'Tem 40 kg.' });
      render(<AssistenteFlutuante empresaId="emp-1" />);
      fireEvent.click(screen.getByTestId('assistente-botao'));
      const mic = screen.getByTestId('assistente-microfone');
      fireEvent.pointerDown(mic, { button: 0, pointerId: 1 });
      act(() => vi.advanceTimersByTime(350));
      expect(screen.getByTestId('assistente-gravando').textContent).toContain('solte para enviar');
      expect(ReconhecedorFalso.ultimo.continuous).toBe(true);
      act(() => ReconhecedorFalso.ultimo.dizer('quanto tem de ureia no galpão', false));
      fireEvent.pointerUp(screen.getByTestId('assistente-microfone'), { pointerId: 1 });
      expect(ReconhecedorFalso.ultimo.parado).toBe(true);
      await waitFor(() => expect(perguntar).toHaveBeenCalledTimes(1));
      expect(perguntar.mock.calls[0][0]).toMatchObject({ pergunta: 'quanto tem de ureia no galpão', por_voz: true });
      expect(screen.queryByTestId('assistente-gravando')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('"confirma" falado confirma o cartão que está esperando, sem nova pergunta à IA', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Preparei a entrada. Confira e diga confirma.', acoes: [CARTAO] });
    confirmar.mockResolvedValueOnce({ lancado: true, registro: { numero: 7 } });
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('lança 40 kg de ureia');
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento')).toBeTruthy());
    fireEvent.click(screen.getByTestId('assistente-microfone'));
    act(() => ReconhecedorFalso.ultimo.dizer('Confirma', true));
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento-ok').textContent).toContain('Lançado nº 7'));
    expect(confirmar).toHaveBeenCalledWith('abcdefghijklmnop.assinatura');
    expect(perguntar).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(falado.at(-1).text).toBe('Pronto, lançado número 7.'));
  });

  it('D-PROD-609: a esfera do MAK IA acompanha o estado da conversa', async () => {
    render(<AssistenteFlutuante empresaId="emp-1" />);
    expect(screen.getByTestId('assistente-esfera-botao')).toBeTruthy();
    fireEvent.click(screen.getByTestId('assistente-botao'));
    expect(screen.getByTestId('assistente-esfera').getAttribute('data-estado')).toBe('esperando');
    fireEvent.click(screen.getByTestId('assistente-conversar'));
    expect(screen.getByTestId('assistente-esfera-conversa').getAttribute('data-estado')).toBe('ouvindo');
    expect(screen.getByTestId('assistente-conversa-sair').getAttribute('aria-label')).toBe('Encerrar conversa');
  });

  it('D-PROD-613: na conversa por voz só flutuam a última resposta (com o cartão) e a pílula sobre a tela', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Tem 120 cabeças.' }).mockResolvedValueOnce({ resposta: 'Preparei a entrada. Confira e diga confirma.', acoes: [CARTAO] });
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    expect(screen.getByTestId('assistente-painel').getAttribute('data-modo')).toBe('painel');
    perguntarPeloCampo('quantas cabeças tenho');
    await waitFor(() => expect(screen.getByTestId('assistente-fala-resposta').textContent).toContain('120'));
    fireEvent.click(screen.getByTestId('assistente-conversar'));
    const painel = screen.getByTestId('assistente-painel');
    expect(painel.getAttribute('data-modo')).toBe('conversa');
    // Sem fundo de folha nem cabeçalho: a tela do sistema fica visível atrás.
    expect(painel.className).toContain('pointer-events-none');
    expect(painel.className).not.toContain('bg-[color:var(--ds-superficie)]');
    expect(painel.querySelector('header').className).toContain('hidden');
    act(() => ReconhecedorFalso.ultimo.dizer('lança 40 kg de ureia', true));
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento')).toBeTruthy());
    // A pergunta e a resposta antigas ficam escondidas; a última resposta flutua com o cartão.
    const respostas = screen.getAllByTestId('assistente-fala-resposta');
    expect(respostas[0].parentElement.className).toContain('hidden');
    expect(respostas.at(-1).parentElement.className).not.toContain('hidden');
    expect(respostas.at(-1).contains(screen.getByTestId('assistente-lancamento'))).toBe(true);
    for (const u of screen.getAllByTestId('assistente-fala-usuario')) expect(u.parentElement.className).toContain('hidden');
    expect(screen.getByTestId('assistente-conversa')).toBeTruthy();
    // Encerrar a conversa volta o painel.
    fireEvent.click(screen.getByTestId('assistente-conversa-sair'));
    await waitFor(() => expect(screen.getByTestId('assistente-painel').getAttribute('data-modo')).toBe('painel'));
  });

  it('modo conversa: ouve, responde falando, ouve de novo sozinho e "tchau" encerra', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Tem 120 cabeças.' });
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    fireEvent.click(screen.getByTestId('assistente-conversar'));
    expect(screen.getByTestId('assistente-conversa-estado').textContent).toBe('Ouvindo… pode falar');
    const primeiro = ReconhecedorFalso.ultimo;
    act(() => primeiro.dizer('quantas cabeças tenho', true));
    await waitFor(() => expect(perguntar).toHaveBeenCalledTimes(1));
    expect(perguntar.mock.calls[0][0].por_voz).toBe(true);
    await waitFor(() => expect(falado.length).toBe(1));
    expect(falado[0].text).toBe('Tem 120 cabeças.');
    // Acabou de falar: ouve de novo sem ninguém tocar.
    await act(async () => falado[0].onend());
    await waitFor(() => expect(ReconhecedorFalso.ultimo).not.toBe(primeiro));
    await waitFor(() => expect(screen.getByTestId('assistente-conversa-estado').textContent).toBe('Ouvindo… pode falar'));
    act(() => ReconhecedorFalso.ultimo.dizer('tchau', true));
    await waitFor(() => expect(screen.queryByTestId('assistente-conversa')).toBeNull());
    expect(falado.at(-1).text).toBe('Até mais.');
    expect(perguntar).toHaveBeenCalledTimes(1);
  });

  it('modo conversa: o eco da própria fala é descartado; palavras novas interrompem', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'O pasto três está pronto para entrar com o lote.' }).mockResolvedValueOnce({ resposta: 'Ok.' });
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    fireEvent.click(screen.getByTestId('assistente-conversar'));
    const primeiro = ReconhecedorFalso.ultimo;
    act(() => primeiro.dizer('qual pasto está pronto', true));
    await waitFor(() => expect(falado.length).toBe(1));
    // Ouve enquanto fala (para dar para interromper).
    await waitFor(() => expect(screen.getByTestId('assistente-conversa-estado').textContent).toBe('Falando… fale para interromper'));
    await waitFor(() => expect(ReconhecedorFalso.ultimo).not.toBe(primeiro));
    const escuta = ReconhecedorFalso.ultimo;
    const calados = window.speechSynthesis.cancel.mock.calls.length;
    act(() => escuta.dizer('o pasto três está pronto', false));
    expect(window.speechSynthesis.cancel.mock.calls.length).toBe(calados);
    act(() => escuta.dizer('espera mostra o rebanho do lote dois', false));
    expect(window.speechSynthesis.cancel.mock.calls.length).toBeGreaterThan(calados);
    act(() => escuta.dizer('espera mostra o rebanho do lote dois', true));
    await waitFor(() => expect(perguntar).toHaveBeenCalledTimes(2));
    expect(perguntar.mock.calls[1][0].pergunta).toBe('espera mostra o rebanho do lote dois');
  });

  it('comandos falados e eco', () => {
    expect(comandoDeVoz('Tchau!')).toBe('tchau');
    expect(comandoDeVoz('até mais, MAK')).toBe('tchau');
    expect(comandoDeVoz('Confirma')).toBe('confirma');
    expect(comandoDeVoz('pode lançar')).toBe('confirma');
    expect(comandoDeVoz('cancela')).toBe('cancela');
    expect(comandoDeVoz('Confirma excluir')).toBe('confirma_excluir');
    expect(comandoDeVoz('pode excluir')).toBe('confirma_excluir');
    expect(comandoDeVoz('confirma quantas cabeças tenho')).toBeNull();
    expect(comandoDeVoz('quanto tem de ureia')).toBeNull();
    expect(ehEco('o pasto três está', 'O pasto três está pronto.')).toBe(true);
    expect(ehEco('mostra o rebanho do lote dois', 'O pasto três está pronto.')).toBe(false);
    expect(ehEco('tchau', 'Tem 120 cabeças.')).toBe(false);
    expect(ehEco('o pasto três está pronta', 'O pasto três está pronto.')).toBe(true);
  });

  it('sem reconhecedor no aparelho, não mostra o microfone', () => {
    delete window.webkitSpeechRecognition;
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    expect(screen.queryByTestId('assistente-microfone')).toBeNull();
    expect(screen.getByTestId('assistente-enviar')).toBeTruthy();
  });

  it('texto para falar sai sem markdown, sem tabela e com limite; erros viram mensagens', () => {
    expect(textoParaFalar('## Resumo\n- **Pasto 3**: 40 cab.\n- [Pasto 4](/x): 12 cab.')).toBe('Resumo. Pasto 3: 40 cab. Pasto 4: 12 cab.');
    expect(textoParaFalar('| Pasto | Cab |\n|---|---|\n| P1 | 4 |')).not.toContain('|');
    expect(textoParaFalar('a. '.repeat(500)).endsWith('O resto está na tela.')).toBe(true);
    expect(mensagemDoErroDeVoz('not-allowed')).toBe(MENSAGEM_SEM_PERMISSAO_VOZ);
    expect(mensagemDoErroDeVoz('sem_permissao')).toBe(MENSAGEM_SEM_PERMISSAO_VOZ);
    expect(mensagemDoErroDeVoz('aborted')).toBeNull();
  });
});

describe('AssistenteFlutuante — avisos das automações (D-PROD-599)', () => {
  const AVISOS = [
    { id: 'a2', modulo: 'estoque', titulo: 'Reposição', texto: 'Ureia abaixo do mínimo no Galpão.', createdAt: '2027-06-15T12:00:00.000Z' },
    { id: 'a1', modulo: 'estoque', titulo: 'Entradas', texto: '2 entradas confirmadas.', createdAt: '2027-06-15T10:00:00.000Z' },
  ];

  it('mostra a contagem no botão, abre com os avisos novos e "Ok, visto" zera', async () => {
    listarAvisos.mockResolvedValue({ items: AVISOS });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    await waitFor(() => expect(screen.getByTestId('assistente-avisos-contagem').textContent).toBe('2'));
    expect(listarAvisos).toHaveBeenCalledWith('emp-1');
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await act(async () => {}); // abrir relê os avisos
    expect(listarAvisos).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('assistente-avisos')).toBeTruthy();
    expect(screen.getAllByTestId('assistente-aviso')).toHaveLength(2);
    expect(screen.getByText('Ureia abaixo do mínimo no Galpão.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('assistente-avisos-visto'));
    expect(screen.queryByTestId('assistente-avisos')).toBeNull();
    expect(screen.queryByTestId('assistente-avisos-contagem')).toBeNull();
    expect(window.localStorage.getItem('mak-ia:avisos-vistos:emp-1')).toBe('2027-06-15T12:00:00.000Z');
    // O sino continua mostrando os últimos avisos, sem marca de novo.
    fireEvent.click(screen.getByTestId('assistente-avisos-abrir'));
    expect(screen.getByTestId('assistente-avisos').textContent).toContain('Últimos avisos');
  });

  it('o aviso que abre um relatório tem o botão, só para quem abre o MAK Studio (D-PROD-851)', async () => {
    listarAvisos.mockResolvedValue({ items: [{ ...AVISOS[0], no_studio: { tipo: 'relatorio', id: 'rel_1' } }, AVISOS[1]] });
    const navegar = vi.fn();
    const { rerender } = render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" navegar={navegar} />);
    await waitFor(() => expect(screen.getByTestId('assistente-avisos-contagem').textContent).toBe('2'));
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await act(async () => {});
    expect(screen.queryByTestId('assistente-aviso-abrir')).toBeNull();
    rerender(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" navegar={navegar} noStudio />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir o relatório: Reposição' }));
    expect(navegar).toHaveBeenCalledWith(expect.stringMatching(/makstudio\?parte=relatorios&relatorio=d:rel_1$/i));
  });

  it('mostra todos os avisos novos que vieram (com rolagem), não só os primeiros', async () => {
    const muitos = Array.from({ length: 8 }, (_, n) => ({ id: `m${n}`, modulo: 'estoque', titulo: `Aviso ${n}`, texto: 'x', createdAt: `2027-06-15T1${n}:00:00.000Z` }));
    listarAvisos.mockResolvedValue({ items: muitos });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    await waitFor(() => expect(screen.getByTestId('assistente-avisos-contagem').textContent).toBe('8'));
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await act(async () => {});
    expect(screen.getAllByTestId('assistente-aviso')).toHaveLength(8);
  });

  it('"O que eu faço?" pergunta ao chat sobre os avisos', async () => {
    listarAvisos.mockResolvedValue({ items: AVISOS });
    perguntar.mockResolvedValueOnce({ resposta: 'Peça ureia ao fornecedor.' });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    await waitFor(() => expect(screen.getByTestId('assistente-avisos-contagem')).toBeTruthy());
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await act(async () => {});
    fireEvent.click(screen.getByTestId('assistente-avisos-perguntar'));
    await waitFor(() => expect(perguntar).toHaveBeenCalledTimes(1));
    expect(perguntar.mock.calls[0][0].pergunta).toContain('avisos');
    await waitFor(() => expect(screen.getByText('Peça ureia ao fornecedor.')).toBeTruthy());
  });

  it('sem avisos, ou com erro ao ler, nada de contagem nem sino', async () => {
    listarAvisos.mockRejectedValue(new Error('sem rede'));
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    await waitFor(() => expect(listarAvisos).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await act(async () => {});
    expect(screen.queryByTestId('assistente-avisos-contagem')).toBeNull();
    expect(screen.queryByTestId('assistente-avisos-abrir')).toBeNull();
    expect(screen.queryByTestId('assistente-avisos')).toBeNull();
  });

  it('novos são só os depois do último visto', () => {
    expect(avisosNovos(AVISOS, '')).toHaveLength(2);
    expect(avisosNovos(AVISOS, '2027-06-15T10:00:00.000Z').map((a) => a.id)).toEqual(['a2']);
    expect(avisosNovos(AVISOS, '2027-06-15T12:00:00.000Z')).toEqual([]);
  });
});
