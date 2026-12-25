/**
 * D-PROD-875 — campos criados no MAK Studio dentro de Abastecimentos: o lançamento, a correção, a consulta, a tabela, os filtros
 * e a linha do celular, com o serviço real do Studio e o servidor de mentira dos abastecimentos por trás. Mocks só da borda.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { semearAbastecimento, rotearAbastecimentos } from './fixtures/abastecimentosFakeCore.js';
import { abrirNovo, montar, permissaoCom, preencherTrator, prepararAmbiente, salvar } from './fixtures/abastecimentosTela.jsx';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ largura: 1280, studio: true, permissao: /** @type {any} */ (null) }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => {
  const eu = () => ({ id: 'u1', login: 'dono', cliente_id: 'cli-1', mak_studio: estado.studio });
  return { .../** @type {any} */ (await importOriginal()), getCachedUser: eu, getCurrentUser: vi.fn(async () => eu()), carregarPermissaoEfetiva: vi.fn(async () => estado.permissao) };
});
vi.mock('@/services/mapaCacheService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), refreshMapaCacheEntry: vi.fn(async () => []) }));

const CAMPOS = [
  { id: 'c_bomba', tipo: 'texto_curto', rotulo: 'Número da bomba' },
  { id: 'c_turno', tipo: 'lista', rotulo: 'Turno', opcoes: [{ id: 'o_dia', rotulo: 'Dia' }, { id: 'o_noite', rotulo: 'Noite' }] },
  { id: 'c_nivel', tipo: 'volume', rotulo: 'Nível do tanque da fazenda' },
];
let amb; let servidor; let extras;
beforeEach(async () => {
  Object.assign(estado, { largura: 1280, studio: true, permissao: permissaoCom({ novo: true, cancelar: true }) });
  amb = await prepararAmbiente(vi);
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  servidor = criarServidorDoStudio();
  extras = {};
  const abastecimentos = servidor.lancamentoComExtras('abastecimento', '/patrimonio-abastecimentos', (req) => rotearAbastecimentos(amb.estado, req), extras);
  amb.falhar = async (req) => (await servidor.responder(req)) ?? abastecimentos(req);
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const semearCampos = (campos = CAMPOS) => servidor.semearExtensao('abastecimento', 'Abastecimentos', campos);
const semear = async (valores, extra = {}) => {
  const a = await semearAbastecimento(amb.estado, { bem_id: 'b1', tanque_id: 'tq1', produto_id: 'p1', local_estoque_id: 'l1', data_operacional: '2026-06-10', quantidade: '10', medidor_leitura: '1530.5', tanque_cheio: false, ...extra });
  const id = amb.estado.abastecimentos.at(-1).id;
  if (valores) extras[id] = valores;
  return a?.id ?? id;
};
const enviados = (metodo) => amb.backend.chamadas.filter((c) => c.method === metodo && c.path.startsWith('/patrimonio-abastecimentos'));
const cabecalhos = () => screen.getAllByRole('columnheader').map((x) => x.textContent.replace(/\W+$/, ''));
const escrever = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
const clicar = (el) => act(async () => { fireEvent.click(el); });
const doBloco = async (rotulo) => within(await screen.findByTestId('mais-campos')).getByLabelText(rotulo);
const abrirRegistro = async (id) => { await act(async () => { fireEvent.doubleClick(await screen.findByTestId(`abastecimento-bem-${id}`)); }); return screen.findByTestId('abastecimento-consulta'); };

describe('campos criados em Abastecimentos', () => {
  it('sem o Studio ligado, ou sem campo criado, a tela é a de antes', async () => {
    estado.studio = false;
    await semearCampos();
    const id = await semear({ c_bomba: '7' });
    await montar();
    await screen.findByTestId(`abastecimento-bem-${id}`);
    expect(cabecalhos().join()).not.toContain('bomba');
    expect(amb.backend.chamadas.some((c) => c.path.startsWith('/studio'))).toBe(false);
    await abrirNovo();
    expect(screen.queryByTestId('lancamento-cartao-mais')).toBeNull();
  });

  it('viram colunas no fim, com o valor escrito, e a lista vira filtro', async () => {
    await semearCampos();
    const id = await semear({ c_bomba: 'BOMBA 7', c_turno: 'o_noite' });
    await montar();
    await waitFor(() => expect(cabecalhos().slice(-3)).toEqual(CAMPOS.map((c) => c.rotulo)));
    const linha = (await screen.findByTestId(`abastecimento-bem-${id}`)).closest('tr');
    for (const v of ['BOMBA 7', 'Noite']) expect(linha).toHaveTextContent(v);
    expect(document.querySelector('.b1-fr')).toHaveTextContent('Turno');
  });

  it('no lançamento novo, um cartão no fim; o preenchido vai no mesmo envio e aparece na consulta', async () => {
    await semearCampos();
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form);
    const bomba = await doBloco('Número da bomba');
    const cartoes = [...form.querySelectorAll('h3')].map((h) => h.textContent);
    expect(cartoes.at(-1)).toBe('Mais campos');
    await escrever(bomba, 'BOMBA 3');
    await salvar(form);
    await waitFor(() => expect(enviados('POST')).toHaveLength(1));
    expect(enviados('POST')[0].body).toMatchObject({ quantidade: '80', extras: { c_bomba: 'BOMBA 3' }, extras_versao: 1 });
    expect(await screen.findByTestId('consulta-extra-c_bomba')).toHaveTextContent('BOMBA 3');
    expect(screen.queryByTestId('consulta-extra-c_turno')).toBeNull();
  });

  it('sem preencher nada, o envio é o de antes', async () => {
    await semearCampos();
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form);
    await screen.findByTestId('mais-campos');
    await salvar(form);
    await waitFor(() => expect(enviados('POST')).toHaveLength(1));
    expect(Object.keys(enviados('POST')[0].body)).not.toContain('extras');
  });

  it('corrigir só o campo criado manda só ele, mesmo num registro antigo sem responsável', async () => {
    await semearCampos();
    const id = await semear({ c_bomba: 'BOMBA 7' });
    await montar();
    await screen.findByText('BOMBA 7');
    await abrirRegistro(id);
    await clicar(await screen.findByTestId('abastecimento-corrigir'));
    expect(await doBloco('Número da bomba')).toHaveValue('BOMBA 7');
    await escrever(await doBloco('Número da bomba'), 'BOMBA 8');
    await salvar(screen.getByTestId('lancamento-abastecimento'));
    await waitFor(() => expect(enviados('PATCH')).toHaveLength(1));
    const { operation_id: _op, ...corpo } = enviados('PATCH')[0].body;
    expect(corpo).toEqual({ empresa_id: 'emp-1', versao: 1, extras: { c_bomba: 'BOMBA 8' }, extras_versao: 1 });
    await waitFor(() => expect(screen.getByTestId('consulta-extra-c_bomba')).toHaveTextContent('BOMBA 8'));
  });

  it('o obrigatório vazio fica vermelho e não grava', async () => {
    await semearCampos([{ ...CAMPOS[0], obrigatorio: true }]);
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form);
    await screen.findByTestId('mais-campos');
    await salvar(form);
    await waitFor(() => expect(screen.getByTestId('mais-campos').querySelector('.is-invalid')).not.toBeNull());
    expect(enviados('POST')).toHaveLength(0);
  });

  it('no celular, os valores vêm logo depois do combustível, que não se repete', async () => {
    estado.largura = 390;
    await semearCampos();
    await semear({ c_bomba: 'BOMBA 7', c_turno: 'o_dia' });
    await montar();
    await waitFor(() => expect(screen.getAllByTestId('b1-linha-detalhe')[0]).toHaveTextContent(/^Diesel S10 granel · BOMBA 7 · Dia/));
    expect(screen.getAllByTestId('b1-linha-detalhe')[0].textContent.match(/Diesel/g)).toHaveLength(1);
  });
});
