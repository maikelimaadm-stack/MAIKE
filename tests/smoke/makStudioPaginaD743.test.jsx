/**
 * D-PROD-743 — a tela do MAK Studio de ponta a ponta: página, motor Base1, chat, service, porta HTTP e o serviço real das
 * definições por trás (armazém em memória). Mocks só da borda: sessão. Dados inventados.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { comecarPor, irParaParte } from '../apoio/telasDoStudio.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

let servidor; let backend; let cairAGravacao;
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  servidor = criarServidorDoStudio();
  cairAGravacao = false;
  backend = instalarBackendFake(async (req) => {
    const r = await servidor.responder(req);
    if (r && cairAGravacao && req.method !== 'GET') { cairAGravacao = false; throw new TypeError('Failed to fetch'); }
    return r ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
/** O botão aparece antes de o módulo abrir, e desligado não ouve o toque. */
const clicarQuandoLigar = async (testId) => { await waitFor(() => expect(screen.getByTestId(testId)).toBeEnabled()); await clicar(screen.getByTestId(testId)); };
const Endereco = () => { const ir = useNavigate(); return <><output data-testid="endereco">{useLocation().search}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /></>; };
const abrirTela = async (endereco = '/makstudio', emVolta = (/** @type {any} */ tela) => tela) => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AssistenteFlutuante } = await import('@/components/assistente/AssistenteFlutuante');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}>{emVolta(<MakStudio />)}<AssistenteFlutuante empresaId="emp-1" tela="MakStudio" /><ConfirmacaoHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const gravacoes = () => backend.chamadas.filter((c) => c.method !== 'GET');
const falar = async (texto) => {
  const campo = await screen.findByTestId('assistente-campo');
  await act(async () => { fireEvent.change(campo, { target: { value: texto } }); });
  await act(async () => { fireEvent.submit(campo.closest('form')); });
};

describe('lista', () => {
  it('mostra o módulo e o aplicativo dele como uma linha só, com a situação, e abre pelo endereço', async () => {
    const [id] = await servidor.semear({ pecas: servidor.doModelo('checklist-de-maquinas'), ate: 'todos', versoes: 2, alterado_em: '2026-11-12T12:00:00.000Z', registros: 48 });
    await servidor.semear({ pecas: servidor.doModelo('saida-de-madeira'), alterado_em: '2026-11-16T12:00:00.000Z' });
    await abrirTela('/makstudio?tabela=1');
    const linha = (await screen.findByText('Checklist de máquina')).closest('tr');
    expect(linha).toHaveTextContent('Módulo e aplicativo');
    expect(linha).toHaveTextContent('Em uso');
    expect(linha).toHaveTextContent('48');
    expect(linha).toHaveTextContent('12/11/2026');
    const outra = screen.getByText('Saída de madeira').closest('tr');
    expect(outra).toHaveTextContent('Montando');
    expect(outra).toHaveTextContent('–');
    await act(async () => { fireEvent.doubleClick(linha); });
    await screen.findByTestId('studio-detalhe');
    expect(screen.getByTestId('endereco')).toHaveTextContent(`definicao=${id}`);
    expect(gravacoes()).toEqual([]);
  });
});

describe('a moldura', () => {
  it('com uma parte só não há faixa; com mais, cada uma tem o seu endereço', async () => {
    const { default: BarraDePartes } = await import('@/components/makStudio/BarraDePartes');
    const { PARTES_DO_STUDIO } = await import('@/components/makStudio/partesDoStudio');
    const outra = { id: 'outra', rotulo: 'Outra parte', Tela: () => null };
    const tela = (partes) => render(<MemoryRouter initialEntries={['/makstudio']}><BarraDePartes partes={partes} atual="modulos" /><Endereco /></MemoryRouter>);
    tela([PARTES_DO_STUDIO[0]]);
    expect(screen.queryByTestId('studio-partes')).toBeNull();
    cleanup();
    tela([PARTES_DO_STUDIO[0], outra]);
    expect(screen.getByRole('button', { name: 'Módulos' })).toHaveAttribute('aria-current', 'page');
    await clicar(screen.getByRole('button', { name: 'Outra parte' }));
    expect(screen.getByTestId('endereco')).toHaveTextContent('?parte=outra');
  });
  it('parte que não existe abre os módulos', async () => {
    await abrirTela('/makstudio?parte=nada');
    expect(await screen.findByText('O que você quer controlar?')).toBeInTheDocument();
    expect(within(screen.getByTestId('studio-partes')).getByRole('button', { name: 'Módulos' })).toHaveAttribute('aria-current', 'page');
  });
});

describe('criar pela conversa', () => {
  it('do pedido ao rascunho guardado: a prévia muda na hora e nada é gravado antes do Confirmar', async () => {
    await abrirTela('/makstudio?novo=1');
    await clicar(await screen.findByTestId('assistente-botao'));
    await falar('Crie um aplicativo offline de saída de madeira com comprador e aprovação acima de 10 mil reais');
    await screen.findByText('Só entra em uso quando você tocar em Usar agora.');
    expect(screen.getByTestId('assistente-painel')).toHaveTextContent('Valor total acima de R$');
    expect(screen.getByTestId('assistente-painel')).toHaveTextContent('Receita no Financeiro');
    expect(screen.getByTestId('studio-detalhe')).toHaveTextContent('Comprador');
    expect(gravacoes()).toEqual([]);
    await clicar(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(gravacoes().map((c) => `${c.method} ${c.path}`)).toEqual(['POST /studio/definicoes', 'POST /studio/definicoes']));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('definicao=mod_1'));
    const guardado = await servidor.defs.abrir(servidor.EU, 'mod_1');
    expect(guardado.definicao.situacao).toBe('rascunho');
    expect(guardado.definicao.rascunho.campos.some((c) => c.rotulo === 'Comprador')).toBe(true);
  });

  it('cancelar o cartão não grava nada', async () => {
    await abrirTela('/makstudio?novo=1');
    await clicar(await screen.findByTestId('assistente-botao'));
    // Antes da primeira frase, a conversa diz como responde nesta tela.
    expect(screen.getByTestId('assistente-nota-da-tela')).toHaveTextContent('Pedido simples muda a prévia na hora');
    await falar('Crie um checklist de máquinas');
    await screen.findByText('Só entra em uso quando você tocar em Usar agora.');
    await clicar(screen.getByRole('button', { name: 'Cancelar' }));
    expect(gravacoes()).toEqual([]);
  });

  it('a internet cai depois de gravar: confirmar de novo não cria duas vezes', async () => {
    await abrirTela('/makstudio?novo=1');
    await clicar(await screen.findByTestId('assistente-botao'));
    await falar('Crie um checklist de máquinas');
    await screen.findByText('Só entra em uso quando você tocar em Usar agora.');
    cairAGravacao = true;
    await clicar(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(gravacoes().length).toBeGreaterThan(0));
    await screen.findByText('Não deu para guardar agora. Confira a internet e tente de novo.');
    expect(await servidor.defs.listar(servidor.EU)).toHaveLength(1);
    await falar('confirma');
    await waitFor(async () => expect(await servidor.defs.listar(servidor.EU)).toHaveLength(2));
  });
});

describe('em branco, como na primeira vez de verdade', () => {
  it('nome, três campos e Usar agora: num toque só ele entra em uso e abre o lançamento', async () => {
    await abrirTela();
    await comecarPor('branco');
    fireEvent.change(await screen.findByTestId('studio-branco-nome'), { target: { value: 'Controle de madeira' } });
    await clicar(screen.getByRole('button', { name: 'Começar' }));
    await screen.findByTestId('studio-montar');
    expect(gravacoes()).toEqual([]);
    for (const nome of ['Data', 'Quantidade', 'Responsável']) {
      await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
      const janela = await screen.findByTestId('studio-janela-campo');
      fireEvent.change(within(janela).getByTestId('studio-campo-nome'), { target: { value: nome } });
      await clicar(within(janela).getByRole('button', { name: 'Salvar' }));
      await waitFor(() => expect(screen.queryByTestId('studio-janela-campo')).toBeNull());
    }
    // O que se monta fica guardado sozinho, e não vale para ninguém antes do toque.
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('definicao='));
    expect((await servidor.defs.listar(servidor.EU)).map((d) => [d.nome, d.versao_teste, d.versao_real])).toEqual([['Controle de madeira', null, null]]);
    await clicarQuandoLigar('studio-publicar');
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('&lancar=1'));
    expect(screen.getByTestId('endereco')).not.toHaveTextContent('teste=1');
    const [criado] = await servidor.defs.listar(servidor.EU);
    expect([criado.nome, criado.versao_teste, criado.versao_real]).toEqual(['Controle de madeira', 1, 1]);
    // O rótulo fica como foi digitado, e o código sai dele; o tipo nasce do nome.
    const { definicao } = await servidor.defs.abrir(servidor.EU, criado.id);
    expect(definicao.rascunho.campos.map((c) => [c.id, c.rotulo, c.tipo])).toEqual([['c_data', 'Data', 'data'], ['c_quantidade', 'Quantidade', 'quantidade'], ['c_responsavel', 'Responsável', 'vinculo']]);
  });
});

describe('mudar na tela', () => {
  let id;
  beforeEach(async () => { [id] = await servidor.semear({ pecas: servidor.doModelo('saida-de-madeira'), alterado_em: '2026-11-16T12:00:00.000Z' }); });

  it('campo novo pela aba Campos já fica guardado no rascunho', async () => {
    await abrirTela(`/makstudio?definicao=${id}`);
    await irParaParte('Campos');
    await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
    const janela = await screen.findByTestId('studio-janela-campo');
    fireEvent.change(within(janela).getByTestId('studio-campo-nome'), { target: { value: 'Nota do transporte' } });
    await clicar(within(janela).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(gravacoes().map((c) => c.method)).toEqual(['PATCH']));
    const { definicao } = await servidor.defs.abrir(servidor.EU, id);
    expect(definicao.rascunho.campos.at(-1).rotulo).toBe('Nota do transporte');
    await waitFor(() => expect(screen.queryByTestId('studio-janela-campo')).toBeNull());
  });

  it('parte nova, conta e condição pela tela; a ligação traz a placa da máquina', async () => {
    const [vazio] = await servidor.semear({ pecas: [{ chave: 'modulo', documento: { formato: 1, tipo: 'modulo', nome: 'Frete', categoria: 'outros', titulo: [], campos: [
      { id: 'c_quantidade', tipo: 'quantidade', rotulo: 'Quantidade' }, { id: 'c_valor', tipo: 'monetario', rotulo: 'Valor por carga' }, { id: 'c_pago', tipo: 'sim_nao', rotulo: 'Pago' }, { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Caminhão' },
    ] } }], alterado_em: '2026-11-16T12:00:00.000Z' });
    await abrirTela(`/makstudio?definicao=${vazio}`);
    await irParaParte('Campos');
    const mudarEm = async (janela, rotulo, opcao) => { await clicar(within(janela).getByRole('combobox', { name: rotulo })); await clicar(await screen.findByRole('option', { name: opcao })); };
    const salvar = async (janela, testId) => { await clicar(within(janela).getByRole('button', { name: 'Salvar' })); await waitFor(() => expect(screen.queryByTestId(testId)).toBeNull()); };

    await clicar(screen.getByTestId('studio-nova-parte'));
    const parte = await screen.findByTestId('studio-janela-parte');
    fireEvent.change(within(parte).getByTestId('studio-parte-nome'), { target: { value: 'Pagamento' } });
    await salvar(parte, 'studio-janela-parte');

    await clicar(screen.getAllByRole('button', { name: /Novo campo/ }).at(-1));
    const janela = await screen.findByTestId('studio-janela-campo');
    fireEvent.change(within(janela).getByTestId('studio-campo-nome'), { target: { value: 'Total do frete' } });
    await mudarEm(janela, 'Tipo', /^campo calculado$/i);
    await clicar(within(janela).getByRole('button', { name: 'Salvar' }));
    expect(within(janela).getByRole('alert')).toHaveTextContent('Complete a conta');
    await mudarEm(janela, 'Primeiro valor', /^quantidade$/i);
    await mudarEm(janela, 'Valor 2', /^valor por carga$/i);
    expect(janela).toHaveTextContent('= Quantidade × Valor por carga');
    await mudarEm(janela, 'Aparece', /só quando/i);
    await mudarEm(janela, 'Quando o campo', /^pago$/i);
    await mudarEm(janela, 'Valor', /^sim$/i);
    await salvar(janela, 'studio-janela-campo');
    expect(screen.getByTestId('studio-campo-c_total_do_frete')).toHaveTextContent('Quantidade × Valor por carga · aparece quando: Pago é Sim');

    await clicar(within(screen.getByTestId('studio-ligacoes')).getByRole('button', { name: 'Trazer dados de Caminhão' }));
    await clicar(await screen.findByRole('menuitem', { name: 'Trazer Placa' }));
    await waitFor(() => expect(screen.getByTestId('studio-ligacao-c_maquina')).toHaveTextContent('traz Placa'));

    const { definicao } = await servidor.defs.abrir(servidor.EU, vazio);
    expect(definicao.rascunho.telas.formulario.secoes.map((s) => [s.rotulo, s.grupos.flat()])).toEqual([['Dados', ['c_quantidade', 'c_valor', 'c_pago', 'c_maquina', 'c_placa']], ['Pagamento', ['c_total_do_frete']]]);
    expect(definicao.rascunho.campos.find((c) => c.id === 'c_total_do_frete')).toMatchObject({ tipo: 'formula', grandeza: 'dinheiro', visivel_se: { campo: 'c_pago', op: 'igual', valor: true } });
  });

  it('experimentar cria a versão 1 dos dois; usar com a receita só simulada pergunta, desliga a receita e põe o resto em uso', async () => {
    await abrirTela(`/makstudio?definicao=${id}`);
    await clicarQuandoLigar('studio-testar');
    await waitFor(() => expect(gravacoes().filter((c) => c.path.endsWith('/publicar'))).toHaveLength(2));
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao.versao_teste).toBe(1);
    // Experimentar já leva ao lançamento novo, na versão em teste.
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent(`m=${id}&teste=1&lancar=1`));
    cleanup();
    await abrirTela(`/makstudio?definicao=${id}`);
    await screen.findByText('Experimentando');
    await clicarQuandoLigar('studio-publicar');
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao.versao_real).toBeNull();
    expect(gravacoes().filter((c) => c.path.endsWith('/publicar'))).toHaveLength(2);
    await screen.findAllByText('Usar sem Receita no Financeiro?');
    await clicar(screen.getAllByRole('button', { name: 'Cancelar' }).at(-1));
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao.versao_real).toBeNull();
    await clicarQuandoLigar('studio-publicar');
    await clicar(await screen.findByRole('button', { name: 'Usar assim' }));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent(`m=${id}&lancar=1`));
    const { definicao } = await servidor.defs.abrir(servidor.EU, id);
    expect(definicao.versao_real).toBe(definicao.versao_teste);
    expect(definicao.rascunho.integracoes.map((x) => x.ativa)).toEqual([false]);
  });

  it('sem a receita simulada, usa num toque, atualiza com pergunta e volta para uma versão', async () => {
    await abrirTela(`/makstudio?definicao=${id}`);
    await irParaParte('Regras');
    await clicar(screen.getByRole('switch', { name: 'Receita no Financeiro' }));
    await waitFor(() => expect(screen.getByTestId('studio-publicar')).toBeEnabled());
    expect(screen.getByTestId('studio-publicar')).toHaveTextContent('Usar agora');
    await clicar(screen.getByTestId('studio-publicar'));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent(`m=${id}&lancar=1`));
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao).toMatchObject({ versao_teste: 1, versao_real: 1 });
    cleanup();
    await abrirTela(`/makstudio?definicao=${id}`);
    await screen.findByText('Em uso');
    await waitFor(() => expect(screen.getByTestId('studio-publicar')).toHaveTextContent('Abrir e lançar'));
    await irParaParte('Campos');
    await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
    const janela = await screen.findByTestId('studio-janela-campo');
    fireEvent.change(within(janela).getByTestId('studio-campo-nome'), { target: { value: 'Nota do transporte' } });
    await clicar(within(janela).getByRole('button', { name: 'Salvar' }));
    // Já em uso, a mudança fica guardada e só vale para quem usa depois do sim.
    await waitFor(() => expect(screen.getByTestId('studio-publicar')).toHaveTextContent('Atualizar'));
    await clicarQuandoLigar('studio-publicar');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Por enquanto, só quem tem o MAK Studio ligado usa');
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao.versao_real).toBe(1);
    await clicar(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Atualizar' }));
    await waitFor(async () => expect((await servidor.defs.abrir(servidor.EU, id)).definicao.versao_real).toBe(2));
    cleanup();
    await abrirTela(`/makstudio?definicao=${id}`);
    await irParaParte('Versões');
    expect(await screen.findByTestId('studio-versoes')).toHaveTextContent('Versão 2');
    // Em uso não quer dizer que todo mundo já usa: a tela diz.
    expect(screen.getByTestId('studio-em-uso')).toHaveTextContent('Por enquanto, só quem tem o MAK Studio ligado usa');
  });

  it('depois de publicar, os lotes que faltam do índice vão até o fim, e param se nada anda', async () => {
    const { definicoesDoStudio } = await import('@/apis/mak-studio');
    const { terminarIndice } = await import('@/services/makStudioService');
    const respostas = [5, 2, 0, 9, 9];
    const pedido = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ feitos: 1, faltam: respostas.shift() }), { status: 200, headers: { 'content-type': 'application/json' } }));
    try {
      await terminarIndice('d1');
      expect(pedido).toHaveBeenCalledTimes(3);
      await terminarIndice('d1');
      expect(pedido).toHaveBeenCalledTimes(5);
      expect(typeof definicoesDoStudio.refazerIndice).toBe('function');
    } finally { pedido.mockRestore(); }
  });

  it('as abas Regras, Aplicativo e Versões abrem com o que está guardado', async () => {
    await abrirTela(`/makstudio?definicao=${id}`);
    await irParaParte('Regras');
    expect(screen.getByTestId('studio-aprovacao')).toHaveTextContent('10.000,00');
    expect(screen.getByTestId('studio-efeitos')).toHaveTextContent('Receita no Financeiro');
    await irParaParte('Aplicativo');
    expect(screen.getByTestId('studio-aplicativo')).toHaveTextContent('Android');
    expect(screen.getByTestId('studio-sem-internet')).toHaveTextContent('Consultar');
    await irParaParte('Versões');
    expect(screen.getByTestId('studio-rascunho')).toHaveTextContent('Ainda não está em uso.');
  });
});

describe('sem perder o que estava sendo feito', () => {
  const pedir = async (frase) => { await clicar(await screen.findByTestId('assistente-botao')); await falar(frase); await screen.findByText('Só entra em uso quando você tocar em Usar agora.'); };
  const voltarDoAparelho = () => clicar(screen.getByTestId('voltar-do-aparelho'));

  it('o Voltar do aparelho com proposta nova pergunta antes; ficar mantém tudo', async () => {
    await abrirTela();
    await pedir('Crie um checklist de máquinas');
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('?novo=1'));
    await voltarDoAparelho();
    await screen.findAllByText('Sair sem salvar?');
    await clicar(screen.getAllByRole('button', { name: 'Cancelar' }).at(-1));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('?novo=1'));
    expect(screen.getByTestId('studio-detalhe')).toHaveTextContent('Checklist de máquina');
    await voltarDoAparelho();
    await screen.findAllByText('Sair sem salvar?');
    await clicar(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(screen.queryByText('Sair sem salvar?')).toBeNull());
    expect(screen.getByTestId('endereco')).toHaveTextContent('');
    expect(screen.queryByTestId('studio-detalhe')).toBeNull();
    expect(gravacoes()).toEqual([]);
  });

  it('trocar de fazenda com proposta por guardar: a moldura fica sabendo, e descartar sai sem perguntar de novo', async () => {
    const { MobileShellProvider, useMobileShellState } = await import('@/lib/mobileShellContext');
    let registro = null;
    const Moldura = () => { registro = useMobileShellState()?.record ?? null; return null; };
    await abrirTela('/makstudio', (tela) => <MobileShellProvider>{tela}<Moldura /></MobileShellProvider>);
    await pedir('Crie um checklist de máquinas');
    await waitFor(() => expect(registro).toMatchObject({ editing: false, pendente: true }));
    await act(async () => { registro.onBack({ descartar: true }); });
    await waitFor(() => expect(screen.queryByTestId('studio-detalhe')).toBeNull());
    expect(screen.queryByText('Sair sem salvar?')).toBeNull();
    expect(gravacoes()).toEqual([]);
  });

  it('o mesmo num módulo que já existe', async () => {
    const [id] = await servidor.semear({ pecas: servidor.doModelo('saida-de-madeira'), alterado_em: '2026-11-16T12:00:00.000Z' });
    await abrirTela();
    await clicar(await screen.findByRole('button', { name: 'Continuar: Saída de madeira' }));
    await screen.findByTestId('studio-detalhe');
    await pedir('Adicione um campo de comprador');
    await voltarDoAparelho();
    await screen.findAllByText('Sair sem salvar?');
    await clicar(screen.getAllByRole('button', { name: 'Cancelar' }).at(-1));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent(id));
    expect(await screen.findByTestId('studio-detalhe')).toHaveTextContent('Comprador');
  });

  it('gravou mas a resposta se perdeu: a mudança seguinte entra, sem "outra pessoa mudou"', async () => {
    const [id] = await servidor.semear({ pecas: servidor.doModelo('saida-de-madeira'), alterado_em: '2026-11-16T12:00:00.000Z' });
    await abrirTela(`/makstudio?definicao=${id}`);
    await irParaParte('Regras');
    const chave = () => screen.getByRole('switch', { name: 'Receita no Financeiro' });
    cairAGravacao = true;
    await clicar(chave());
    // O servidor gravou: a tela relê e mostra o que ficou lá.
    await waitFor(() => expect(chave()).toHaveAttribute('aria-checked', 'false'));
    await waitFor(() => expect(chave()).toBeEnabled());
    await clicar(chave());
    await waitFor(async () => expect((await servidor.defs.abrir(servidor.EU, id)).definicao.rascunho.integracoes.every((x) => x.ativa !== false)).toBe(true));
  });

  it('Testar num módulo desativado não o liga de novo para todos', async () => {
    const [id] = await servidor.semear({ pecas: servidor.doModelo('saida-de-madeira'), ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' });
    const versao = (await servidor.defs.abrir(servidor.EU, id)).definicao.versao;
    await servidor.defs.mudarSituacao(servidor.EU, { operation_id: 'desativa-1', id, versao, situacao: 'desativado' });
    await abrirTela(`/makstudio?definicao=${id}`);
    await clicarQuandoLigar('studio-testar');
    await screen.findAllByText(/está desativado/);
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao.situacao).toBe('desativado');
    expect(gravacoes()).toEqual([]);
  });
});
