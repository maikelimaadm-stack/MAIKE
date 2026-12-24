/**
 * D-PROD-818 — documento num campo do MAK Studio: o que os bytes dizem, o nome limpo, escolher, tirar, enviar e baixar no computador e em
 * 390 px, a fila sem internet, só no Wi-Fi. Página, fila, porta e serviço reais (banco em memória).
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import * as S from '../../compartilhado/makStudio/index.js';
import { XLSX, nomeDoArquivo, tipoDoConteudo } from '../../compartilhado/makStudio/arquivos.js';
import { CATALOGO_DO_MAIKE as catalogo } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1', conexao: /** @type {any} */ (undefined) }));
const baixados = vi.hoisted(() => /** @type {any[]} */ ([]));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));
vi.mock('@/lib/baixarArquivo', async (o) => ({ .../** @type {any} */ (await o()), baixarArquivo: (nome, mime, conteudo) => { baixados.push([nome, mime, conteudo.byteLength ?? conteudo.size]); } }));

const PDF = '%PDF-1.7\n1 0 obj\n%%EOF\n';
const PLANILHA = 'PK\u0003\u0004......[Content_Types].xml...xl/workbook.xml';
const b64 = (/** @type {string} */ x) => Buffer.from(x, 'latin1').toString('base64');
const arquivo = (nome, conteudo, type = '') => new File([Buffer.from(conteudo, 'latin1')], nome, { type });
let servidor; let backend; let motor; let id; let n = 0;

beforeEach(async () => {
  vi.resetModules(); baixados.length = 0;
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  Object.assign(estado, { rede: true, largura: 1280, conexao: undefined, conta: `cli-${Math.random().toString(36).slice(2, 9)}` });
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.rede });
  Object.defineProperty(window.navigator, 'connection', { configurable: true, get: () => (estado.conexao ? { type: estado.conexao } : undefined) });
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.rede, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio({ efeitosLigados: ['estoque.saida'], cadastros: { produto: { p1: { id: 'p1', rotulo: 'Sal', ativo: true, dados: {}, listas: {} } }, local_estoque: { d1: { id: 'd1', rotulo: 'Galpão', ativo: true, dados: {}, listas: {} } } } });
  backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
  // A rota de baixar devolve bytes, e não JSON.
  const json = globalThis.fetch;
  vi.stubGlobal('fetch', async (url, init) => {
    const m = /\/registros\/([^/]+)\/arquivos\/([^/]+)\/baixar\?(.*)$/.exec(String(url));
    if (!m || !estado.rede) return json(url, init);
    backend.chamadas.push({ method: 'GET', path: 'baixar', query: {}, body: null });
    const f = await servidor.registros.arquivo(servidor.EU, { ...Object.fromEntries(new URLSearchParams(m[3])), registro_id: m[1], arquivo_id: m[2] });
    return new Response(Buffer.from(f.conteudo, 'base64'), { status: 200, headers: { 'content-type': f.mime } });
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrirTela = async (endereco) => {
  const { default: ModuloCriado } = await import('@/pages/ModuloCriado');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><ModuloCriado /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const DOC = { id: 'c_doc', tipo: 'documento', rotulo: 'Contrato', limite: 2 };
const modulo = async (o = {}) => { [id] = await servidor.semear({ pecas: [{ chave: 'm', documento: { formato: 1, tipo: 'modulo', nome: 'Acordo', nome_plural: 'Acordos', categoria: 'operacao', titulo: ['c_nome'], campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, DOC], ...o } }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' }); return id; };
const novoAcordo = async (o) => { await abrirTela(`/modulocriado?m=${await modulo(o)}`); await clicar((await screen.findAllByRole('button', { name: /^Novo acordo$/i }))[0]); };
const digitar = (rotulo, valor) => act(async () => { const c = screen.getByLabelText(rotulo, { exact: false, selector: 'input' }); fireEvent.focus(c); fireEvent.change(c, { target: { value: valor } }); fireEvent.blur(c); });
const escolher = async (...arquivos) => { await act(async () => { fireEvent.change(screen.getByTestId('uso-c_doc-arquivo'), { target: { files: arquivos } }); }); };
const enviar = () => act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
const gravados = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros').map((c) => c.body);
const documentos = () => screen.queryAllByTestId('uso-c_doc-documento').map((x) => x.textContent);
const dizer = async (texto) => { expect(await screen.findByText(texto)).toBeInTheDocument(); await clicar(screen.getByRole('button', { name: /^(OK|Entendi|Fechar)$/ })); };
const sinal = (rede) => act(async () => { estado.rede = rede; window.dispatchEvent(new Event(rede ? 'online' : 'offline')); if (rede) await motor.sincronizar(); });

describe('o que o arquivo é', () => {
  it('quem diz são os bytes', () => {
    const casos = { 'application/pdf': PDF, [XLSX]: PLANILHA, 'text/csv': 'a;b\n1;ação\n', 'image/jpeg': '\u00ff\u00d8\u00ff\u00e0xxxx', 'image/png': '\u0089PNG\r\n\u001a\n\u0000\u0000\u0000\r', 'image/webp': 'RIFF\u0000\u0000\u0000\u0000WEBPxx' };
    for (const [mime, bytes] of Object.entries(casos)) expect(tipoDoConteudo(b64(bytes)), mime).toBe(mime);
    for (const nada of ['MZ\u0000\u0001', '<html></html>', '\u00EF\u00BB\u00BF  <svg/>', 'PK\u0003\u0004[Content_Types].xml word/document.xml', `${PLANILHA} xl/vbaProject.bin`, '\u0000\u0001', '   ']) expect(tipoDoConteudo(b64(nada)), nada).toBeNull();
    for (const lixo of [null, 5, '', 'não é base64', {}]) expect(tipoDoConteudo(lixo)).toBeNull();
  });
  it('o nome sai limpo e com a extensão certa', () => {
    for (const [de, para, mime = 'application/pdf'] of [
      ['contrato.pdf', 'contrato.pdf'], ['../../etc/senha', 'senha.pdf'], ['C:\\tmp\\nota.PDF', 'nota.PDF'], ['nota.exe', 'nota.exe.pdf'], ['a\r\nb"<x>.pdf', 'a b x.pdf'], ['nota\u202Efdp.exe', 'notafdp.exe.pdf'], ['', 'arquivo.pdf'], ['...', 'arquivo.pdf'],
      ['contas.xlsm', 'contas.xlsm.xlsx', XLSX], ['foto.jpeg', 'foto.jpeg', 'image/jpeg'],
    ]) expect(nomeDoArquivo(de, mime), de).toBe(para);
    expect(nomeDoArquivo(`${'x'.repeat(400)}.pdf`, 'application/pdf').length).toBeLessThanOrEqual(120);
  });
  it('o campo publica, respeita quantidade e tamanho, e o anexo de definição antiga continua valendo sem aparecer duas vezes na escolha', () => {
    const def = { ...S.moduloVazio('Acordo'), campos: [DOC, { id: 'c_velho', tipo: 'anexo', rotulo: 'Anexo' }] };
    expect(S.conferirDefinicao(def, { catalogo }).problemas).toEqual([]);
    const um = { arquivo_id: 'a1', nome: 'x.pdf', mime: 'application/pdf', tamanho: S.LIMITES.bytesPorDocumento };
    expect(S.lerValor(DOC, [um])).toMatchObject({ ok: true });
    expect(S.lerValor(DOC, [um, { ...um, arquivo_id: 'a2' }, { ...um, arquivo_id: 'a3' }])).toMatchObject({ ok: false, codigo: 'quantidade' });
    for (const ruim of [{ tamanho: um.tamanho + 1 }, { mime: 'text/html' }, { mime: 'image/jpeg', tamanho: S.LIMITES.bytesPorArquivo + 1 }]) expect(S.lerValor(DOC, [{ ...um, ...ruim }])).toMatchObject({ ok: false, codigo: 'arquivo' });
    expect(S.lerValor({ id: 'c_foto', tipo: 'foto', rotulo: 'Foto' }, [{ ...um, tamanho: 10 }]), 'foto não vira porta de PDF').toMatchObject({ ok: false });
    // Em base64, o maior documento cabe no pedido de 4 MB do servidor e nos 4,5 MB da Vercel.
    expect(Math.ceil(S.LIMITES.bytesPorDocumento / 3) * 4).toBeLessThan(4 * 1024 * 1024 - 100_000);
  });
});

describe('na tela', () => {
  for (const largura of [1280, 390]) {
    it(`em ${largura} px: inclui PDF e planilha, tira um, recusa o falso e o grande com o motivo, envia e baixa sem abrir`, async () => {
      estado.largura = largura;
      await novoAcordo();
      await digitar('Nome', 'Ana');
      await escolher(arquivo('Contrato.pdf', PDF, 'application/pdf'), arquivo('contas.xlsx', PLANILHA));
      await waitFor(() => expect(documentos()).toHaveLength(2));
      expect(screen.getByTestId('uso-c_doc').parentElement).toHaveTextContent('2 de 2');
      expect(screen.queryByTestId('uso-c_doc-incluir')).toBeNull();
      await clicar(screen.getByRole('button', { name: 'Tirar contas.xlsx' }));
      expect(documentos()).toHaveLength(1);
      await escolher(arquivo('nota.pdf', 'MZ programa', 'application/pdf'));
      await dizer(/"nota\.pdf" não é um arquivo aceito/);
      const grande = arquivo('grande.pdf', PDF, 'application/pdf');
      Object.defineProperty(grande, 'size', { value: 9 * 1024 * 1024 });
      await escolher(grande);
      await dizer(/"grande\.pdf" tem 9.*limite é 2,5/);
      await escolher(arquivo('leia.txt', 'texto solto'));
      await dizer(/"leia\.txt" não é um arquivo aceito/);
      expect(documentos()).toHaveLength(1);

      await enviar();
      await waitFor(() => expect(gravados()).toHaveLength(1));
      const [{ valores, arquivos }] = gravados();
      expect(arquivos).toEqual([{ arquivo_id: valores.c_doc[0].arquivo_id, mime: 'application/pdf', conteudo: b64(PDF) }]);
      expect(valores.c_doc[0]).toMatchObject({ nome: 'Contrato.pdf', tamanho: PDF.length });

      const linha = largura === 390 ? await screen.findByTestId('uso-linha-celular') : (await screen.findByText('Ana')).closest('tr');
      await act(async () => { fireEvent.doubleClick(linha); });
      await clicar(await screen.findByRole('button', { name: 'Baixar Contrato.pdf' }));
      await waitFor(() => expect(baixados).toEqual([['Contrato.pdf', 'application/octet-stream', PDF.length]]));
      expect(backend.chamadas.some((c) => c.path === 'baixar')).toBe(true);
      const caixa = screen.getByTestId('uso-c_doc');
      expect([caixa.querySelector('img'), caixa.querySelector('iframe'), caixa.querySelector('a[href]')], 'nada se abre dentro do site').toEqual([null, null, null]);
      expect(within(caixa).queryByTestId('uso-c_doc-incluir')).toBeNull();
    });
  }

  it('sem internet fica na fila e sobe inteiro com o sinal; sem alcance, baixar é dito', async () => {
    estado.largura = 390;
    await abrirTela(`/modulocriado?m=${await modulo()}`);
    await screen.findAllByRole('button', { name: /^Novo acordo$/i });
    await act(async () => { await new Promise((r) => { setTimeout(r, 300); }); });
    await sinal(false);
    await clicar(screen.getAllByRole('button', { name: /^Novo acordo$/i })[0]);
    await digitar('Nome', 'Caio');
    await escolher(arquivo('itens.csv', 'a;b\n1;2\n'));
    await waitFor(() => expect(documentos()).toHaveLength(1));
    await enviar();
    const linha = await screen.findByTestId('uso-linha-celular');
    expect(gravados()).toEqual([]);
    await act(async () => { fireEvent.doubleClick(linha); });
    await clicar(await screen.findByRole('button', { name: 'Baixar itens.csv' }));
    await waitFor(() => expect(baixados).toEqual([['itens.csv', 'application/octet-stream', 8]]));
    await sinal(true);
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(gravados()[0].arquivos[0]).toMatchObject({ mime: 'text/csv', conteudo: b64('a;b\n1;2\n') });
  });

  it('só no Wi-Fi: no sinal do celular o registro sobe e o documento espera; no Wi-Fi ele vai', async () => {
    estado.conexao = 'cellular';
    await novoAcordo({ offline: { arquivos_so_wifi: true } });
    await digitar('Nome', 'Duda');
    await escolher(arquivo('Contrato.pdf', PDF));
    await waitFor(() => expect(documentos()).toHaveLength(1));
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(gravados()[0]).toMatchObject({ arquivos_depois: [expect.any(String)] });
    expect(gravados()[0].arquivos ?? []).toEqual([]);
    expect(await screen.findByText(/1 arquivo espera o Wi-Fi/)).toBeInTheDocument();
    estado.conexao = 'wifi';
    await act(async () => { await motor.sincronizar(); });
    await waitFor(() => expect(gravados().at(-1).arquivos).toHaveLength(1));
  });
});
