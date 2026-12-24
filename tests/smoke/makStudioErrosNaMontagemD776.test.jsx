/** D-PROD-776 — montar um módulo: o que a pessoa fez não some nem se repete. Página real, com o serviço real do Studio em memória. */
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

const avisos = vi.hoisted(() => []);
vi.mock('@/lib/maikeNotify', async (o) => { const m = await o(); const g = (n) => (...a) => { avisos.push([n, ...a].join(' | ')); }; return { ...m, notifySuccess: g('ok'), notifyWarning: g('atencao') }; });
let servidor; let backend; let cairAGravacao; let segurar;
const preparar = (o) => {
  servidor = criarServidorDoStudio(o);
  backend = instalarBackendFake(async (req) => {
    if (segurar && req.method !== 'GET') await segurar;
    const r = await servidor.responder(req);
    if (r && cairAGravacao && req.method !== 'GET') { cairAGravacao = false; throw new TypeError('Failed to fetch'); }
    return r ?? undefined;
  });
};
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  cairAGravacao = false; segurar = null; avisos.length = 0;
  preparar();
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const Endereco = () => { const ir = useNavigate(); return <><output data-testid="endereco">{useLocation().search}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /></>; };
const abrirTela = async (endereco = '/makstudio') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AssistenteFlutuante } = await import('@/components/assistente/AssistenteFlutuante');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><MakStudio /><AssistenteFlutuante empresaId="emp-1" tela="MakStudio" /><ConfirmacaoHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const doc = (campos, mais = {}) => [{ chave: 'modulo', documento: { formato: 1, tipo: 'modulo', nome: 'Frete', categoria: 'outros', titulo: [], campos, ...mais } }];
const semear = async (pecas, o = {}) => (await servidor.semear({ pecas, alterado_em: '2026-11-16T12:00:00.000Z', ...o }))[0];
const lido = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao;
const aba = irParaParte;
const abrirCampos = async (id) => { await abrirTela(`/makstudio?definicao=${id}`); await aba('Campos'); };
const menu = async (rotulo, item) => { await clicar(screen.getByRole('button', { name: rotulo })); await clicar(await screen.findByRole('menuitem', { name: item })); };
const escolher = async (janela, rotulo, opcao) => { await clicar(within(janela).getByRole('combobox', { name: rotulo })); await clicar(await screen.findByRole('option', { name: opcao })); };
const janelaDoCampo = () => screen.findByTestId('studio-janela-campo');
const digitar = (janela, testId, value) => fireEvent.change(within(janela).getByTestId(testId), { target: { value } });
const salvar = async (janela, testId = 'studio-janela-campo') => { await clicar(within(janela).getByRole('button', { name: 'Salvar' })); await waitFor(() => expect(screen.queryByTestId(testId)).toBeNull()); };
const emBranco = async (nome) => {
  await abrirTela();
  await comecarPor('branco');
  fireEvent.change(await screen.findByTestId('studio-branco-nome'), { target: { value: nome } });
  await clicar(screen.getByRole('button', { name: 'Começar' }));
  await irParaParte('Campos');
};
const novoCampo = async (nome) => {
  await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
  const j = await janelaDoCampo();
  digitar(j, 'studio-campo-nome', nome);
  await salvar(j);
};
const TEXTOS = ['A', 'B', 'C', 'D'].map((r) => ({ id: `c_${r.toLowerCase()}1`, tipo: 'texto_curto', rotulo: `Campo ${r}` }));

describe('MAK Studio: montar', () => {
  it('descartar um módulo em branco, na aba Campos, não derruba a tela', async () => {
    const erros = vi.spyOn(console, 'error').mockImplementation(() => {});
    await emBranco('Controle');
    // Ainda sem nada montado não há o que perder: sair não pergunta, e a tela volta ao começo.
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await screen.findByTestId('studio-inicio');
    expect(erros).not.toHaveBeenCalled();
    erros.mockRestore();
    expect(await servidor.defs.listar(servidor.EU)).toEqual([]);
  });

  it('duas mudanças seguidas enquanto a primeira ainda grava: as duas ficam', async () => {
    const id = await semear(doc(TEXTOS));
    await abrirCampos(id);
    let soltar; segurar = new Promise((r) => { soltar = r; });
    await menu('Opções de Campo A', 'Descer');
    // A tela já mostra a primeira mudança e deixa fazer a segunda.
    await menu('Opções de Campo D', 'Subir');
    expect(screen.queryByText(/Não deu para mudar/)).toBeNull();
    await act(async () => { soltar(); segurar = null; });
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Novo campo/ })[0]).toBeEnabled());
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    const nomes = screen.getAllByTestId(/^studio-campo-c_/).map((x) => x.querySelector('b').textContent);
    expect(nomes).toEqual(['Campo B', 'Campo A', 'Campo D', 'Campo C']);
  });

  it('campo mudado e salvo enquanto outra mudança grava não some', async () => {
    const id = await semear(doc(TEXTOS));
    await abrirCampos(id);
    let soltar; segurar = new Promise((r) => { soltar = r; });
    await menu('Opções de Campo A', 'Descer');
    await menu('Opções de Campo C', 'Editar');
    const j = await janelaDoCampo();
    digitar(j, 'studio-campo-nome', 'Nome corrigido');
    // A janela só fecha quando gravou de verdade.
    await clicar(within(j).getByRole('button', { name: 'Salvar' }));
    expect(within(j).getByRole('button', { name: 'Salvando…' })).toBeDisabled();
    await act(async () => { soltar(); segurar = null; });
    await waitFor(() => expect(screen.queryByTestId('studio-janela-campo')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('studio-campo-c_c1')).toHaveTextContent('Nome corrigido'));
    expect((await lido(id)).rascunho.campos.map((c) => c.rotulo)).toEqual(['Campo B', 'Campo A', 'Nome corrigido', 'Campo D']);
  });

  it('a resposta se perde ao criar, a pessoa inclui mais um campo e salva: continua um módulo só', async () => {
    await emBranco('Controle');
    cairAGravacao = true;
    await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
    const j = await janelaDoCampo();
    digitar(j, 'studio-campo-nome', 'Data');
    await clicar(within(j).getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Não deu para guardar agora. Confira a internet e tente de novo.');
    // A janela continua aberta com o que ela escreveu: tentar de novo é o mesmo toque.
    digitar(j, 'studio-campo-nome', 'Quantidade');
    await salvar(j);
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('definicao='));
    expect((await servidor.defs.listar(servidor.EU)).map((d) => d.nome)).toEqual(['Controle']);
  });

  it('cancelar o cartão da conversa, na aba Regras, também não derruba a tela', async () => {
    const erros = vi.spyOn(console, 'error').mockImplementation(() => {});
    await abrirTela('/makstudio?novo=1');
    await clicar(await screen.findByTestId('assistente-botao'));
    const campo = await screen.findByTestId('assistente-campo');
    await act(async () => { fireEvent.change(campo, { target: { value: 'Crie um checklist de máquinas' } }); });
    await act(async () => { fireEvent.submit(campo.closest('form')); });
    await aba('Regras');
    await clicar(screen.getByRole('button', { name: 'Cancelar' }));
    erros.mockRestore();
    expect(screen.getByTestId('studio-detalhe')).toBeInTheDocument();
  });

  it('cadastro existente: a segunda mudança seguida entra, e ninguém é acusado de ter mudado', async () => {
    const id = await servidor.semearExtensao('produto', 'Produtos', TEXTOS);
    await abrirTela(`/makstudio?definicao=${id}`);
    await screen.findByTestId('studio-extensao');
    let soltar; segurar = new Promise((r) => { soltar = r; });
    await menu('Opções de Campo A', 'Descer');
    await menu('Opções de Campo D', 'Subir');
    await act(async () => { soltar(); segurar = null; });
    await act(async () => { await new Promise((r) => setTimeout(r, 150)); });
    expect(avisos.join()).not.toMatch(/Outra pessoa mudou/);
    expect((await lido(id)).rascunho.campos.map((c) => c.rotulo)).toEqual(['Campo B', 'Campo A', 'Campo D', 'Campo C']);
  });
});
