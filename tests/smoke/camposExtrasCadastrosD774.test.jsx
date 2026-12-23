/**
 * D-PROD-774 — campos criados no MAK Studio em Parceiros, Setores e Depósitos: colunas, filtro, ficha, envio e, onde há,
 * a fila do aparelho, com o serviço real do Studio por trás. Mocks só da borda: sessão e empresas. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ largura: 1280, conta: 'cli-1', studio: true, rede: true }));
const permissao = { user_email: 'dono', modulos_permitidos: ['gestao-rural', 'pecuaria', 'suprimentos'], permissoes_telas: ['ges-parceiros', 'pec-setores', 'sup-locais'].map((tela_id) => ({ tela_id, visualizar: true, novo: true, salvar: true, editar: true, excluir: true, importar: true, exportar: true })) };
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => {
  const eu = () => ({ id: 'u1', login: 'dono', cliente_id: estado.conta, mak_studio: estado.studio, administrador_fazenda: true });
  return { .../** @type {any} */ (await importOriginal()), getCachedUser: eu, getCurrentUser: vi.fn(async () => eu()), carregarPermissaoEfetiva: vi.fn(async () => permissao) };
});
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const CAMPOS = [
  { id: 'c_obs', tipo: 'texto_curto', rotulo: 'Ponto de encontro' },
  { id: 'c_grupo', tipo: 'lista', rotulo: 'Grupo de rota', opcoes: [{ id: 'o_a', rotulo: 'Rota A' }, { id: 'o_b', rotulo: 'Rota B' }] },
];
const EXTRAS = { c_obs: 'Porteira 2', c_grupo: 'o_a' };
const comum = { empresa_id: 'emp-1', ativo: true, versao: 1 };
/** Cada cadastro: a página, a rota, duas linhas (a primeira preenchida) e a guia, onde a ficha tem guias. */
const CADASTROS = [
  { alvo: 'parceiro', nome: 'Parceiros', pagina: () => import('@/pages/Parceiros'), caminho: '/parceiros', emPaginas: true, form: 'b1-form', guia: '7. Mais campos',
    linhas: () => [{ ...comum, id: 'x1', numero_cadastro: '1', nome: 'AGRO SUL', tipo_pessoa: 'Jurídica', papeis: ['FORNECEDOR'], tipos: ['Fornecedor'], extras: EXTRAS }, { ...comum, id: 'x2', numero_cadastro: '2', nome: 'AGRO NORTE', tipo_pessoa: 'Jurídica', papeis: ['FORNECEDOR'], extras: {} }] },
  { alvo: 'setor', nome: 'Setores', pagina: () => import('@/pages/CadastroSetores'), caminho: '/setores', form: 'b1-form-setor', semInternet: true,
    linhas: () => [{ ...comum, id: 'x1', numero_setor: 1, nome: 'AGRO SUL', sigla: 'SUL', tipo: 'Próprio', endereco: 'ESTRADA 1', cidade: 'CUIABÁ', estado: 'MT', extras: EXTRAS }, { ...comum, id: 'x2', numero_setor: 2, nome: 'AGRO NORTE', sigla: 'NOR', tipo: 'Próprio', endereco: 'ESTRADA 2', cidade: 'CUIABÁ', estado: 'MT', extras: {} }] },
  { alvo: 'local_estoque', nome: 'Locais de Estoque', pagina: () => import('@/pages/LocaisEstoque'), caminho: '/locais-estoque', form: 'b1-form-local-estoque', semInternet: true,
    linhas: () => [{ ...comum, empresa_id: null, id: 'x1', numero_local: 1, nome: 'AGRO SUL', extras: EXTRAS }, { ...comum, empresa_id: null, id: 'x2', numero_local: 2, nome: 'AGRO NORTE', extras: {} }] },
];

let servidor; let backend; let linhas;
const preparar = async (c, campos = CAMPOS) => {
  linhas = c.linhas();
  await servidor.semearExtensao(c.alvo, c.nome, campos);
  const cadastro = servidor.cadastroComExtras(c.alvo, c.caminho, linhas, { emPaginas: c.emPaginas });
  backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? (await cadastro(req)) ?? undefined; });
};
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  Object.assign(estado, { largura: 1280, studio: true, rede: true, conta: `cli-${Math.random().toString(36).slice(2, 9)}` });
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.rede });
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  servidor = criarServidorDoStudio();
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const escrever = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
const abrir = async (c) => {
  const { default: Tela } = await c.pagina();
  const { default: Avisos } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' }, mutations: { retry: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter><QueryClientProvider client={cliente}><Tela /><Avisos /></QueryClientProvider></MemoryRouter>); });
};
const enviados = (c) => backend.chamadas.filter((x) => x.method === 'PATCH' && x.path.startsWith(c.caminho));
const cabecalhos = () => screen.getAllByRole('columnheader').map((x) => x.textContent.replace(/\W+$/, ''));
const editar = async (c, nome) => {
  await waitFor(() => expect(cabecalhos()).toContain('Grupo de rota'));
  const linha = (await screen.findByText(nome)).closest('tr');
  await act(async () => { fireEvent.doubleClick(linha); });
  await screen.findByTestId(c.form);
  await clicar(screen.getAllByRole('button', { name: /^Editar/ })[0]);
  if (c.guia) await clicar(screen.getByRole('tab', { name: c.guia }));
};
const salvar = (c) => act(async () => { fireEvent.submit(screen.getByTestId(c.form)); });
const campo = (rotulo) => within(screen.getByTestId('mais-campos')).getByLabelText(rotulo);

describe.each(CADASTROS)('campos criados em $nome', (c) => {
  it('viram colunas no fim, com o valor escrito, e a lista vira filtro', async () => {
    await preparar(c);
    await abrir(c);
    await waitFor(() => expect(cabecalhos().slice(-2)).toEqual(CAMPOS.map((x) => x.rotulo)));
    const linha = (await screen.findByText('AGRO SUL')).closest('tr');
    for (const v of ['Porteira 2', 'Rota A']) expect(linha).toHaveTextContent(v);
    expect(document.querySelector('.b1-fr')).toHaveTextContent('Grupo de rota');
  });
  it('sem o Studio ligado, nada aparece nem é pedido', async () => {
    estado.studio = false;
    await preparar(c);
    await abrir(c);
    const linha = (await screen.findByText('AGRO SUL')).closest('tr');
    await act(async () => { fireEvent.doubleClick(linha); });
    await screen.findByTestId(c.form);
    expect(screen.queryByText(/Mais campos/)).toBeNull();
    expect(backend.chamadas.some((x) => x.path.startsWith('/studio'))).toBe(false);
  });
  it('editar manda só o campo que mudou, com a versão, e a ficha mostra o gravado', async () => {
    await preparar(c);
    await abrir(c);
    await editar(c, 'AGRO SUL');
    expect(campo('Ponto de encontro')).toHaveValue('Porteira 2');
    await escrever(campo('Ponto de encontro'), 'Porteira 5');
    await salvar(c);
    await waitFor(() => expect(enviados(c)).toHaveLength(1));
    expect(enviados(c)[0].body).toMatchObject({ extras: { c_obs: 'Porteira 5' }, extras_versao: 1 });
    expect(Object.keys(enviados(c)[0].body.extras)).toEqual(['c_obs']);
    expect(linhas[0].extras).toEqual({ c_obs: 'Porteira 5', c_grupo: 'o_a' });
    await waitFor(() => expect(campo('Ponto de encontro')).toHaveAttribute('readonly'));
    expect(campo('Ponto de encontro')).toHaveValue('Porteira 5');
  });
  it('o que outra pessoa mudou enquanto a ficha estava aberta aparece depois de salvar', async () => {
    await preparar(c);
    await abrir(c);
    await editar(c, 'AGRO SUL');
    linhas[0] = { ...linhas[0], extras: { ...linhas[0].extras, c_grupo: 'o_b' } };
    await escrever(campo('Ponto de encontro'), 'Porteira 5');
    await salvar(c);
    await waitFor(() => expect(campo('Ponto de encontro')).toHaveAttribute('readonly'));
    expect(campo('Ponto de encontro')).toHaveValue('Porteira 5');
    expect(campo('Grupo de rota')).toHaveValue('Rota B');
  });
  it('o obrigatório vazio não grava e fica vermelho', async () => {
    await preparar(c, [{ ...CAMPOS[0], obrigatorio: true }, CAMPOS[1]]);
    await abrir(c);
    await editar(c, 'AGRO NORTE');
    await salvar(c);
    expect(enviados(c)).toHaveLength(0);
    expect(screen.getByTestId('mais-campos').querySelector('.is-invalid')).not.toBeNull();
  });
  it('no celular, os valores abrem o detalhe da linha', async () => {
    estado.largura = 390;
    await preparar(c);
    await abrir(c);
    await waitFor(() => expect(screen.getAllByTestId('b1-linha-detalhe').some((x) => /^Porteira 2 · Rota A/.test(x.textContent))).toBe(true));
  });
  it.runIf(c.semInternet)('sem internet, a edição fica no aparelho com os outros campos no lugar', async () => {
    await preparar(c);
    await abrir(c);
    await editar(c, 'AGRO SUL');
    estado.rede = false;
    await escrever(campo('Ponto de encontro'), 'SEM SINAL');
    await salvar(c);
    await waitFor(() => expect(campo('Ponto de encontro')).toHaveAttribute('readonly'));
    expect(campo('Ponto de encontro')).toHaveValue('SEM SINAL');
    expect(campo('Grupo de rota')).toHaveValue('Rota A');
  });
});
