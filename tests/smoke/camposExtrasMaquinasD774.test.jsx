/**
 * D-PROD-774 — campos criados no MAK Studio dentro de Máquinas (Bens Patrimoniais): a ficha, a tabela, os filtros, a linha do
 * celular e o que vai no envio, com o serviço real do Studio por trás. Mocks só da borda: sessão e empresas. Dados inventados.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ largura: 1280, conta: 'cli-1', studio: true }));
const permissao = { user_email: 'dono', modulos_permitidos: ['patrimonio'], permissoes_telas: [{ tela_id: 'pat-bens-patrimoniais', visualizar: true, novo: true, salvar: true, editar: true, excluir: true, inativar: true, importar: true, exportar: true }] };
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => {
  const eu = () => ({ id: 'u1', login: 'dono', cliente_id: estado.conta, mak_studio: estado.studio, administrador_fazenda: true });
  return { .../** @type {any} */ (await importOriginal()), getCachedUser: eu, getCurrentUser: vi.fn(async () => eu()), carregarPermissaoEfetiva: vi.fn(async () => permissao) };
});
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const CAMPOS = [
  { id: 'c_apolice', tipo: 'texto_curto', rotulo: 'Número da apólice' },
  { id: 'c_seguro', tipo: 'lista', rotulo: 'Situação do seguro', opcoes: [{ id: 'o_dia', rotulo: 'Em dia' }, { id: 'o_venc', rotulo: 'Vencido' }] },
  { id: 'c_vence', tipo: 'data', rotulo: 'Seguro vence em' },
];
const bem = (id, numero, nome, frota, extras = {}) => ({
  id, empresa_id: 'emp-1', numero: String(numero), nome, codigo_frota: frota, natureza: 'MAQUINA', tipo: { id: 't2', nome: 'Trator de pneus', ativo: true }, propriedade: 'PROPRIO', ativo: true, versao: 4,
  marca: 'Valtra', modelo: 'A950', medidor_tipo: 'HORIMETRO', medidor: { tipo: 'HORIMETRO', leitura_inicial: '1250.0000', leitura_atual: '1300.0000', data_leitura: '2026-11-01' }, tanques: [], extras,
});
let servidor; let backend; let linhas;
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  Object.assign(estado, { largura: 1280, studio: true, conta: `cli-${Math.random().toString(36).slice(2, 9)}` });
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  servidor = criarServidorDoStudio();
  linhas = [bem('b1', 7, 'Trator TP-02', 'TP-02', { c_apolice: 'AP-1020', c_seguro: 'o_dia', c_vence: '2027-06-30' }), bem('b2', 8, 'Trator TP-05', 'TP-05')];
  const bens = servidor.cadastroComExtras('bem_patrimonial', '/bens-patrimoniais', linhas, { emPaginas: true });
  backend = instalarBackendFake(async (req) => (await servidor.responder(req)) ?? (await bens(req)) ?? undefined);
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const escrever = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
const abrir = async () => {
  const { default: Tela } = await import('@/pages/BensPatrimoniais');
  const { default: Avisos } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } } });
  await act(async () => { render(<MemoryRouter><QueryClientProvider client={cliente}><Tela /><Avisos /></QueryClientProvider></MemoryRouter>); });
};
const enviados = (metodo) => backend.chamadas.filter((c) => c.method === metodo && c.path.startsWith('/bens-patrimoniais'));
const cabecalhos = () => screen.getAllByRole('columnheader').map((x) => x.textContent.replace(/\W+$/, ''));
const guias = () => screen.getAllByRole('tab').map((x) => x.textContent);
const editar = async (id) => {
  if (estado.studio) await waitFor(() => expect(cabecalhos()).toContain('Seguro vence em'));
  await act(async () => { fireEvent.doubleClick(await screen.findByTestId(`bem-nome-${id}`)); });
  await screen.findByTestId('b1-form');
  await clicar(screen.getAllByRole('button', { name: /^Editar/ })[0]);
};
const salvar = () => act(async () => { fireEvent.submit(screen.getByTestId('b1-form')); });
const semear = (campos = CAMPOS) => servidor.semearExtensao('bem_patrimonial', 'Bens Patrimoniais', campos);

describe('campos criados em Máquinas', () => {
  it('sem o Studio ligado nada é pedido e só os números das guias mudam', async () => {
    estado.studio = false;
    await semear();
    await abrir();
    await screen.findByTestId('bem-nome-b1');
    expect(cabecalhos().join()).not.toContain('Seguro');
    expect(backend.chamadas.some((c) => c.path.startsWith('/studio'))).toBe(false);
    await editar('b1');
    expect(guias()).toEqual(['1. Identificação', '2. Propriedade e responsáveis', '3. Características', '4. Operação', '5. Aquisição e depreciação']);
  });
  it('viram colunas no fim, com o valor escrito, e a lista vira filtro', async () => {
    await semear();
    await abrir();
    await waitFor(() => expect(cabecalhos().slice(-3)).toEqual(CAMPOS.map((c) => c.rotulo)));
    const linha = (await screen.findByTestId('bem-nome-b1')).closest('tr');
    for (const v of ['AP-1020', 'Em dia', '30/06/2027']) expect(linha).toHaveTextContent(v);
    expect(document.querySelector('.b1-fr')).toHaveTextContent('Situação do seguro');
  });
  it('na ficha, a última guia; editar manda só o que mudou, com a versão do bem e a dos campos', async () => {
    await semear();
    await abrir();
    await editar('b1');
    await clicar(screen.getByRole('tab', { name: '6. Mais campos' }));
    const apolice = () => within(screen.getByTestId('mais-campos')).getByLabelText('Número da apólice');
    expect(apolice()).toHaveValue('AP-1020');
    await escrever(apolice(), 'AP-3000');
    await salvar();
    await waitFor(() => expect(enviados('PATCH')).toHaveLength(1));
    expect(enviados('PATCH')[0].body).toEqual({ empresa_id: 'emp-1', versao: 4, extras: { c_apolice: 'AP-3000' }, extras_versao: 1 });
    expect(linhas[0].extras).toEqual({ c_apolice: 'AP-3000', c_seguro: 'o_dia', c_vence: '2027-06-30' });
  });
  it('quem não mexe em nada não manda nada', async () => {
    await semear();
    await abrir();
    await editar('b1');
    await salvar();
    expect(enviados('PATCH')).toHaveLength(0);
  });
  it('o obrigatório vazio leva à guia e não grava', async () => {
    await semear([CAMPOS[0], { ...CAMPOS[2], obrigatorio: true }]);
    await abrir();
    await editar('b2');
    await salvar();
    await waitFor(() => expect(screen.getByRole('tab', { name: '6. Mais campos' })).toHaveAttribute('aria-selected', 'true'));
    expect(enviados('PATCH')).toHaveLength(0);
    expect(screen.getByTestId('mais-campos').querySelector('.is-invalid')).not.toBeNull();
  });
  it('a cópia leva os campos criados', async () => {
    await semear();
    await abrir();
    await waitFor(() => expect(cabecalhos()).toContain('Seguro vence em'));
    await act(async () => { fireEvent.doubleClick(await screen.findByTestId('bem-nome-b1')); });
    await screen.findByTestId('b1-form');
    await clicar(screen.getAllByRole('button', { name: /Duplicar/ })[0]);
    await waitFor(() => expect(screen.getByLabelText(/^Nome/)).not.toHaveAttribute('readonly'));
    await clicar(screen.getByRole('tab', { name: '6. Mais campos' }));
    expect(within(screen.getByTestId('mais-campos')).getByLabelText('Número da apólice')).toHaveValue('AP-1020');
  });
  it('no celular, os valores abrem o detalhe da linha', async () => {
    estado.largura = 390;
    await semear();
    await abrir();
    await waitFor(() => expect(screen.getAllByTestId('b1-linha-detalhe')[0]).toHaveTextContent(/^AP-1020 · Em dia · TP-02/));
    expect(screen.getAllByTestId('b1-linha-detalhe')[1]).toHaveTextContent(/^TP-05/);
  });
});
