/**
 * D-PROD-814 — o que dava errado no encontro das partes do MAK Studio (etapas, quem vê, contas, itens, lista), provado antes do conserto.
 * O serviço, a fila e as telas são os reais; mocks só da borda. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';
import { comRecibo } from '../apoio/definicoesDeTeste.js';
import * as S from '../../compartilhado/makStudio/index.js';
import { linhaDaFonte } from '../../compartilhado/makStudio/fonte.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { criarArmazemEmMemoria, criarServicoDeDefinicoes, criarServicoDeRegistros } from '../../compartilhado/makStudio/servico/index.js';

const estado = vi.hoisted(() => ({ largura: 1280, conta: 'cli-1', rede: true }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }),
  getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: estado.conta, role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));
const avisos = vi.hoisted(() => []);
vi.mock('@/lib/maikeNotify', async (o) => ({ .../** @type {any} */ (await o()), notifyWarning: (...a) => { avisos.push(a.join(' | ')); }, notifySuccess: (...a) => { avisos.push(a.filter(Boolean).join(' | ')); } }));

const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const OPCOES = [{ id: 'o_pedido', rotulo: 'Pedido', cor: 'azul' }, { id: 'o_cortado', rotulo: 'Cortado' }, { id: 'o_entregue', rotulo: 'Entregue', cor: 'verde' }];
const ETAPAS = { campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'] };
const documento = (mais = {}, etapa = {}) => ({
  formato: 1, tipo: 'modulo', nome: 'Encomenda', titulo: ['c_cliente'], grupos_acesso: [{ id: 'g_chefes', nome: 'Chefes' }],
  campos: [
    { id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente', obrigatorio: true }, { id: 'c_peso', tipo: 'peso', rotulo: 'Peso' },
    { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', filtro: true, opcoes: OPCOES, ...etapa },
  ],
  fluxo: { confirmacao: true, etapas: ETAPAS }, ...mais,
});
const contexto = (o = {}) => ({ hoje: '2026-12-22', agora: '2026-12-22T12:00:00.000Z', grupos: null, ...o });
const camposDaTela = (f) => Object.fromEntries(f.secoes.flatMap((s) => s.grupos.flat()).map((c) => [c.id, c]));
const problemas = (d) => S.conferirModulo(d, { catalogo: CATALOGO_DO_MAIKE }).problemas.map((p) => p.codigo);

describe('no serviço', () => {
  let regs; let defs; let armazem; let n;
  const pessoa = (o = {}) => ({ clienteId: 'cli1', usuario: { id: 'u1', rotulo: 'Ana' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true, acoesDoModulo: () => TODAS, gruposDoModulo: () => null, hoje: (_e, i) => i.slice(0, 10), ...o });
  const dono = pessoa();
  beforeEach(() => {
    const cadastro = (id, rotulo, combustiveis) => ({ id, rotulo, ativo: true, dados: {}, listas: combustiveis ? { combustiveis } : {} });
    armazem = criarArmazemEmMemoria({ cadastros: { produto: { p1: cadastro('p1', 'Diesel S10'), p2: cadastro('p2', 'Gasolina') }, bem_patrimonial: { m1: cadastro('m1', 'Trator azul', ['p1']) } } }); n = 0;
    const porta = { catalogo: CATALOGO_DO_MAIKE, agora: () => '2026-12-22T12:00:00.000Z', novoId: () => `id${(n += 1)}`, transacao: armazem.transacao };
    defs = comRecibo(criarServicoDeDefinicoes(porta)); regs = criarServicoDeRegistros(porta);
  });
  const publicar = async (doc) => { const { definicao: d } = await defs.criar(dono, { documento: doc }); return (await defs.publicar(dono, { id: d.id, versao: 1, para: 'teste' })).definicao; };
  const mudar = async (d, ...alteracoes) => { await defs.alterar(dono, { id: d.id, versao: d.versao, alteracoes }); return (await defs.publicar(dono, { id: d.id, versao: d.versao + 1, para: 'teste' })).definicao; };
  const comando = (d, o) => ({ operation_id: `op-${(n += 1)}`, modulo_id: d.id, versao_definicao: d.versao_teste, empresa_id: 'e1', ambiente: 'teste', registro_id: 'r1', ...o });
  const listar = async (d, o = {}, quem = dono) => (await regs.listar(quem, { modulo_id: d.id, empresa_id: 'e1', ambiente: 'teste', ...o })).registros;

  it('quem não vê a etapa não descobre em qual o registro está, nem passando nem mandando um palpite', async () => {
    const d = await publicar(documento({}, { grupo_acesso: 'g_chefes' }));
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { c_cliente: 'Ana' } }));
    await regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 1, etapa: 'o_cortado' }));
    const fora = pessoa({ usuario: { id: 'u2', rotulo: 'Bia' }, gruposDoModulo: () => ({}) });
    const respostas = [];
    for (const etapa of ['o_pedido', 'o_cortado', 'o_entregue', 'o_nada']) respostas.push(await regs.executar(fora, comando(d, { acao: 'passar', versao_registro: 2, etapa })).then(() => 'passou', (e) => JSON.stringify([e.codigo, e.message, e.detalhes])));
    expect(new Set(respostas).size).toBe(1);
    expect(respostas[0]).toContain('sem_permissao_etapa');
    expect(respostas[0]).not.toContain('Cortado');
    const palpites = [];
    for (const c_etapa of ['o_pedido', 'o_cortado']) palpites.push(await regs.executar(fora, comando(d, { acao: 'alterar', versao_registro: 2, valores: { c_etapa } })).then((r) => JSON.stringify(r.avisos), (e) => e.codigo));
    expect(palpites).toEqual(['registro_invalido', 'registro_invalido']);
    // Lançar continua podendo: o aparelho manda a primeira etapa junto, e ela não diz nada de ninguém.
    expect(await regs.executar(fora, comando(d, { acao: 'criar', registro_id: 'r2', valores: { c_cliente: 'Caio', c_etapa: 'o_pedido' } }))).toMatchObject({ avisos: [] });
  });

  it('esvaziar a etapa por uma versão de antes das etapas não volta o registro à primeira', async () => {
    let d = await publicar(documento({ fluxo: { confirmacao: true } }));
    const velha = d.versao_teste;
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { c_cliente: 'Ana', c_etapa: 'o_cortado' } }));
    d = await mudar(d, { op: 'definir_etapas', etapas: { ...ETAPAS, passagens: [{ de: 'o_pedido', para: 'o_cortado' }] } });
    const r = await regs.executar(dono, comando(d, { acao: 'alterar', versao_definicao: velha, versao_registro: 1, valores: { c_etapa: null, c_peso: '5' } }));
    expect(r.registro.valores).toMatchObject({ c_etapa: 'o_cortado', c_peso: '5' });
    expect(r.avisos.map((a) => a.codigo)).toEqual(['etapa_so_passando']);
  });

  it('o registro de antes das etapas está na primeira em todo lugar: lista, filtro, aparelho e relatório', async () => {
    let d = await publicar(documento({ fluxo: { confirmacao: true } }));
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { c_cliente: 'Ana' } }));
    d = await mudar(d, { op: 'definir_etapas', etapas: ETAPAS });
    await regs.refazerIndice(dono, { id: d.id });
    expect((await listar(d))[0].valores.c_etapa).toBe('o_pedido');
    expect(await listar(d, { filtros: [{ campo: 'c_etapa', op: 'igual', valor: 'o_pedido' }] })).toHaveLength(1);
    expect(await listar(d, { filtros: [{ campo: 'c_etapa', op: 'vazio' }] })).toHaveLength(0);
    expect((await regs.mudancas(dono, { modulo_id: d.id, empresa_id: 'e1', ambiente: 'teste' })).itens[0].valores.c_etapa).toBe('o_pedido');
    const linha = linhaDaFonte(documento(), { id: 'r1', situacao: 'aberto', criado_em: '2026-12-22T12:00:00.000Z', alterado_em: '2026-12-22T12:00:00.000Z', valores: { c_cliente: 'Ana' } }, null);
    expect(linha).toMatchObject({ c_etapa: 'o_pedido', c_etapa_nome: 'Pedido' });
  });

  it('a recusa do que não serve para um cadastro restrito não diz o nome dele', async () => {
    const d = await publicar({ ...S.moduloVazio('Abastecida'), grupos_acesso: [{ id: 'g_chefes', nome: 'Chefes' }], campos: [
      { id: 'c_m', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina', grupo_acesso: 'g_chefes' }, { id: 'c_c', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'c_m', lista: 'combustiveis' } },
    ] });
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { c_m: { id: 'm1' }, c_c: { id: 'p1' } } }));
    const fora = pessoa({ usuario: { id: 'u2', rotulo: 'Bia' }, gruposDoModulo: () => ({}) });
    const erro = await regs.executar(fora, comando(d, { acao: 'alterar', versao_registro: 1, valores: { c_c: { id: 'p2' } } })).catch((e) => e);
    expect(erro.detalhes.erros[0].codigo).toBe('fora_da_lista');
    expect(erro.message).not.toContain('Trator');
  });
});

describe('voltar a uma versão e o que ficou de fora dela', () => {
  const passagens = [{ de: 'o_pedido', para: 'o_cortado' }, { de: 'o_cortado', para: 'o_entregue' }];
  it('o registro numa etapa desligada e sem passagem de saída não fica preso; a que encerra e a ligada seguem como montadas', () => {
    // O que sobra ao voltar para uma versão de antes da etapa "Cobrado": a opção volta desligada, e nenhuma passagem a cita.
    const d = documento({ fluxo: { confirmacao: true, etapas: { ...ETAPAS, passagens } } });
    d.campos[2].opcoes = [...OPCOES, { id: 'o_cobrado', rotulo: 'Cobrado', inativa: true }];
    expect(problemas(d)).toEqual([]);
    const para = (c_etapa, def = d, acoes = TODAS) => S.passagensPossiveis(def, { situacao: 'aberto', valores: { c_etapa } }, { acoes, grupos: null }).map((o) => o.id);
    expect([para('o_cobrado'), para('o_pedido'), para('o_entregue')]).toEqual([['o_pedido', 'o_cortado', 'o_entregue'], ['o_cortado'], []]);
    expect(para('o_cobrado', d, ['visualizar'])).toEqual([]);
    expect(S.passarDeEtapa(d, { situacao: 'aberto', valores: { c_etapa: 'o_cobrado' } }, 'o_cortado', contexto({ acoes: TODAS }))).toMatchObject({ ok: true });
    const comSaida = documento({ fluxo: { etapas: { ...ETAPAS, passagens: [...passagens, { de: 'o_cobrado', para: 'o_pedido' }] } } });
    comSaida.campos[2].opcoes = d.campos[2].opcoes;
    expect(para('o_cobrado', comSaida)).toEqual(['o_pedido']);
  });
});

describe('passar de etapa e as regras do módulo', () => {
  const pessoa = (o = {}) => contexto({ acoes: TODAS, ...o });
  const quando = { campo: 'c_etapa', op: 'igual', valor: 'o_entregue' };
  const com = (campo) => { const d = documento(); d.campos.push({ id: 'c_dia', tipo: 'data', rotulo: 'Dia da entrega', ...campo }); return d; };
  const passar = (d, situacao, valores = {}, o = {}) => S.passarDeEtapa(d, { situacao, valores: { c_cliente: 'Ana', ...valores } }, 'o_entregue', pessoa(o));
  it('o campo obrigatório por causa da etapa nova é cobrado antes de passar', () => {
    const d = com({ obrigatorio_se: quando });
    expect(passar(d, 'aberto')).toMatchObject({ ok: false, codigo: 'registro_invalido', detalhes: { erros: [{ campo: 'c_dia', codigo: 'obrigatorio' }] } });
    expect(passar(d, 'aberto', { c_dia: '2026-12-22' })).toMatchObject({ ok: true, avisos: [] });
    // Confirmado, não dá mais para preencher: passa, e a tela avisa.
    expect(passar(d, 'confirmado')).toMatchObject({ ok: true, avisos: [{ campo: 'c_dia', codigo: 'obrigatorio' }] });
  });
  it('o que só aparece na etapa nova não a impede: antes dela ninguém teria como preencher', () => {
    expect(passar(com({ obrigatorio: true, visivel_se: quando }), 'aberto')).toMatchObject({ ok: true, avisos: [{ campo: 'c_dia', codigo: 'obrigatorio' }] });
  });
  it('o aviso sobre um valor restrito não chega a quem não o vê', () => {
    const d = documento({ regras: [{ id: 'r_a', quando: { e: [quando, { campo: 'c_peso', op: 'maior', valor: '5' }] }, entao: 'avisar', mensagem: 'Peso alto' }, { id: 'r_b', quando: { campo: 'c_peso', op: 'maior', valor: '5' }, entao: 'avisar', mensagem: 'Peso alto' }] });
    d.campos[1].grupo_acesso = 'g_chefes';
    const avisa = (grupos) => S.prepararRegistro(d, { c_cliente: 'Bia' }, contexto({ grupos, anteriores: { c_cliente: 'Ana', c_peso: '9' } })).avisos.length;
    expect([avisa(null), avisa({ g_chefes: 'ver' }), avisa({})]).toEqual([1, 1, 0]);
    expect([passar(d, 'aberto', { c_peso: '9' }).avisos.length, passar(d, 'aberto', { c_peso: '9' }, { grupos: {} }).avisos.length]).toEqual([1, 0]);
  });
});

describe('os itens', () => {
  const lista = (campos) => ({ id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos });
  it('retirar a opção com que o item começa tira também o valor inicial: sem isso não se publica nem se conserta pela tela', async () => {
    const { alteracoesDoCampoDoItem, dependeDe } = await import('@/domain/makStudio/listaDeItens');
    const campo = (mais) => ({ id: 'i_un', tipo: 'lista', rotulo: 'Unidade', opcoes: [{ id: 'o_1', rotulo: 'Saca' }, { id: 'o_2', rotulo: 'Quilo' }], ...mais });
    const mudar = (c) => {
      const d = { ...S.moduloVazio('M'), campos: [lista([c, { id: 'i_n', tipo: 'inteiro', rotulo: 'N' }])] };
      const f = { rotulo: c.rotulo, tipo: c.tipo, alvo: '', obrigatorio: false, ajuda: '', opcoes: 'Quilo', unidade: '', casas: '', depende: dependeDe(c), montado: {} };
      const nova = S.CONSTRUTOR_DO_MODULO.aplicar(d, alteracoesDoCampoDoItem(d.campos[0], c, f)).definicao;
      return [problemas(nova), nova.campos[0].campos[0].padrao];
    };
    expect(mudar(campo({ padrao: 'o_1' }))).toEqual([[], undefined]);
    expect(mudar(campo({ padrao: 'o_2' }))).toEqual([[], 'o_2']);
    expect(mudar(campo({ tipo: 'lista_multipla', padrao: ['o_1', 'o_2'] }))).toEqual([[], ['o_2']]);
  });
  it('duplicar um item que tem valor em campo já retirado não diz que algo digitado vai se perder', () => {
    const d = { ...S.moduloVazio('M'), campos: [lista([{ id: 'i_n', tipo: 'inteiro', rotulo: 'N' }, { id: 'i_velho', tipo: 'texto_curto', rotulo: 'Lote', aposentado: true }])] };
    const antes = { c_itens: [{ linha_id: 'a', valores: { i_n: '1', i_velho: 'L9' } }] };
    const [item] = camposDaTela(S.formularioDoRegistro(d, { registro: { situacao: 'aberto', valores: antes }, contexto: contexto(), acoes: TODAS })).c_itens.itens;
    const entrada = { c_itens: [{ linha_id: 'a', valores: item.valores }, { linha_id: 'b', valores: { ...item.valores } }] };
    expect(S.soOQueExiste(d, entrada, antes).sairam).toEqual([]);
    // O que já estava gravado no campo retirado continua gravado.
    expect(S.prepararRegistro(d, S.soOQueExiste(d, entrada, antes).entrada, contexto({ anteriores: antes }))).toMatchObject({ ok: true, valores: { c_itens: [{ valores: { i_n: '1', i_velho: 'L9' } }, { valores: { i_n: '1' } }] } });
  });
});

describe('o registro que só se vê', () => {
  it('confirmado, mostra a conta como foi gravada, e não refeita com o dia de hoje ou com a etapa nova', () => {
    const def = documento();
    def.campos.push(
      { id: 'c_dia', tipo: 'data', rotulo: 'Dia' },
      { id: 'c_dias', tipo: 'formula', casas: 0, rotulo: 'Dias', formula: { op: 'dias_entre', args: [{ campo: 'c_dia' }, { hoje: true }] } },
      { id: 'c_taxa', tipo: 'formula', casas: 0, rotulo: 'Taxa', formula: { op: 'se', condicao: { campo: 'c_etapa', op: 'igual', valor: 'o_pedido' }, args: [{ valor: '1' }, { valor: '2' }] } },
      { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_dia', tipo: 'data', rotulo: 'Dia' }, { id: 'i_dias', tipo: 'formula', casas: 0, rotulo: 'Dias', formula: { op: 'dias_entre', args: [{ campo: 'i_dia' }, { hoje: true }] } }] },
    );
    const valores = { c_cliente: 'Ana', c_etapa: 'o_cortado', c_dia: '2026-12-01', c_dias: '9', c_taxa: '1', c_itens: [{ linha_id: 'a', valores: { i_dia: '2026-12-01', i_dias: '9' } }] };
    const ver = (situacao, acoes) => camposDaTela(S.formularioDoRegistro(def, { registro: { situacao, valores }, contexto: contexto(), acoes }));
    const confirmado = ver('confirmado', []);
    expect([confirmado.c_dias.valor, confirmado.c_taxa.valor, confirmado.c_itens.itens[0].campos.at(-1).valor]).toEqual(['9', '1', '9']);
    // Quem está corrigindo vê a conta de agora, que é a que vai ser gravada.
    const corrigindo = ver('aberto', TODAS);
    expect([corrigindo.c_dias.valor, corrigindo.c_taxa.valor, corrigindo.c_itens.itens[0].campos.at(-1).valor]).toEqual(['21', '2', '21']);
  });
});

describe('a lista e os 16 campos com filtro', () => {
  it('quem passou do máximo sai dele ao mexer na lista, em vez de ficar preso sem publicar', async () => {
    const { ligarNaLista, mudarLista } = await import('@/domain/makStudio/lista');
    const campos = Array.from({ length: 17 }, (_, i) => ({ id: `c_${String.fromCharCode(97 + i)}x`, tipo: 'data', rotulo: `Dia ${i}`, filtro: true }));
    const def = { ...S.moduloVazio('M'), campos, telas: { listagem: { filtros_rapidos: ['c_ax', 'c_bx'] } } };
    expect(problemas(def)).toEqual(['limite']);
    for (const r of [ligarNaLista(def, 'filtros_rapidos', 'c_ax', false), mudarLista(def, { modo: 'cartoes' })]) {
      expect(problemas(S.CONSTRUTOR_DO_MODULO.aplicar(def, r.alteracoes).definicao)).toEqual([]);
    }
    // Todos ligados a outro cadastro: não há marca para tirar, e desligar um filtro não pode dar erro.
    const presos = { ...def, campos: campos.map((c) => ({ id: c.id, tipo: 'vinculo', alvo: 'produto', rotulo: c.rotulo })) };
    expect(ligarNaLista(presos, 'filtros_rapidos', 'c_ax', false)).toHaveProperty('alteracoes');
  });
  it('criar as etapas num módulo que já tem 16 não o deixa sem publicar', async () => {
    const { criarEtapas } = await import('@/domain/makStudio/etapas');
    const def = { ...S.moduloVazio('M'), campos: Array.from({ length: 16 }, (_, i) => ({ id: `c_${String.fromCharCode(97 + i)}x`, tipo: 'data', rotulo: `Dia ${i}`, filtro: true })) };
    expect(problemas(S.CONSTRUTOR_DO_MODULO.aplicar(def, criarEtapas(def, { campo: '', nomes: ['Pedido', 'Entregue'] })).definicao)).toEqual([]);
  });
});

describe('nas telas', () => {
  let servidor; let motor; let backend; let n = 0;
  beforeEach(async () => {
    vi.resetModules(); avisos.length = 0;
    vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
    window.localStorage.clear(); window.sessionStorage.clear();
    estado.largura = 1280; estado.rede = true; Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.rede }); estado.conta = `cli-${Math.random().toString(36).slice(2, 9)}`;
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
    const cadastro = (id, rotulo, combustiveis) => ({ id, rotulo, ativo: true, dados: {}, listas: combustiveis ? { combustiveis } : {} });
    servidor = criarServidorDoStudio({ cadastros: { produto: { p1: cadastro('p1', 'Diesel S10'), p2: cadastro('p2', 'Gasolina') }, bem_patrimonial: { m1: cadastro('m1', 'Trator azul', ['p1']), m2: cadastro('m2', 'Moto', ['p2']) } } });
    backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
  });
  afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const semear = async (doc, ate = 'todos') => (await servidor.semear({ pecas: [{ chave: 'modulo', documento: doc }], ate, alterado_em: '2026-11-16T12:00:00.000Z' }))[0];
  const rascunho = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao.rascunho;
  const comando = (id, o) => servidor.registros.executar(servidor.EU, { operation_id: `uso-revisao-${(n += 1)}`, modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), ...o });
  const lancar = async (id, valores) => (await comando(id, { acao: 'criar', valores })).registro;
  const noServidor = async (id) => Object.fromEntries((await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real' })).registros.map((r) => [r.valores.c_cliente, r]));
  const clicar = (el) => act(async () => { fireEvent.click(el); });
  const abrir = async (pagina, endereco) => {
    const { default: Pagina } = await (pagina === 'MakStudio' ? import('@/pages/MakStudio') : import('@/pages/ModuloCriado'));
    const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
    await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><Pagina /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
  };
  const noAparelho = async (id) => {
    await abrir('ModuloCriado', `/modulocriado?m=${id}`); await screen.findByText('Ana'); cleanup();
    const { usoDoStudio } = await import('@/services/usoDoStudioService');
    const quem = { empresa_id: 'emp-1', ambiente: 'real', hoje: '2026-11-16', usuario: { id: 'u1', rotulo: 'Dono' } };
    const modulo = (await usoDoStudio.disponiveis(quem)).find((x) => x.id === id);
    const aqui = async () => (await usoDoStudio.lista(modulo, quem)).registros[0];
    return { aqui, salvar: async (o) => usoDoStudio.salvar(modulo, quem, { registro: await aqui(), ...o }) };
  };

  it('a passagem com condição de número quebrado se abre e se salva sem mudar o número', async () => {
    const quando = { campo: 'c_peso', op: 'maior', valor: '1.234' };
    const id = await semear(documento({ fluxo: { confirmacao: true, etapas: { ...ETAPAS, passagens: [{ de: 'o_pedido', para: 'o_cortado', quando }] } } }), 'rascunho');
    await abrir('MakStudio', `/makstudio?definicao=${id}`);
    await clicar(await screen.findByRole('tab', { name: 'Regras' }));
    await clicar(within(screen.getByTestId('studio-passagem-o_pedido-o_cortado')).getByRole('button'));
    await clicar(await screen.findByRole('menuitem', { name: 'Editar' }));
    expect(screen.getByTestId('studio-condicao-valor')).toHaveValue('1,234');
    await act(async () => { fireEvent.submit(document.getElementById('studio-janela-passagem-form')); });
    await waitFor(() => expect(screen.queryByTestId('studio-janela-passagem')).toBeNull());
    expect((await rascunho(id)).fluxo.etapas.passagens).toEqual([{ de: 'o_pedido', para: 'o_cortado', quando }]);
  });

  it('a etapa recusada por conflito não volta sozinha quando a pessoa corrige outra coisa, e a tela avisa', async () => {
    const id = await semear(documento());
    const ana = await lancar(id, { c_cliente: 'Ana', c_peso: '9' });
    const { aqui, salvar } = await noAparelho(id);
    estado.rede = false;
    await salvar({ acao: 'passar', etapa: 'o_entregue' });
    // Enquanto isso, outra pessoa passou para Cortado.
    await comando(id, { acao: 'passar', registro_id: ana.id, versao_registro: 1, etapa: 'o_cortado' });
    estado.rede = true; await motor.sincronizar();
    expect(await aqui()).toMatchObject({ _estado: 'em_conflito', valores: { c_etapa: 'o_cortado' } });
    const r = await salvar({ acao: 'alterar', entrada: { c_peso: '8' } });
    expect(r).toMatchObject({ ok: true, avisos: [{ campo: 'c_etapa', codigo: 'etapa_so_passando' }] });
    expect((await noServidor(id)).Ana.valores).toMatchObject({ c_peso: '8', c_etapa: 'o_cortado' });
  });

  it('a etapa que esperava atrás do envio corrigido e não pôde seguir é dita, e não some calada', async () => {
    const id = await semear(documento({ fluxo: { confirmacao: true, etapas: { ...ETAPAS, passagens: [{ de: 'o_pedido', para: 'o_entregue' }, { de: 'o_pedido', para: 'o_cortado' }] } } }));
    const ana = await lancar(id, { c_cliente: 'Ana', c_peso: '9' });
    const { salvar } = await noAparelho(id);
    estado.rede = false;
    await salvar({ acao: 'alterar', entrada: { c_peso: '7' } });
    await salvar({ acao: 'passar', etapa: 'o_entregue' });
    await comando(id, { acao: 'passar', registro_id: ana.id, versao_registro: 1, etapa: 'o_cortado' });
    estado.rede = true; await motor.sincronizar();
    expect(await salvar({ acao: 'alterar', entrada: { c_peso: '8' } })).toMatchObject({ ok: true, avisos: [{ campo: 'c_etapa', codigo: 'etapa_so_passando' }] });
    expect((await noServidor(id)).Ana.valores).toMatchObject({ c_peso: '8', c_etapa: 'o_cortado' });
  });

  it('o envio parado na fila diz as etapas pelo nome, e não uma frase com buracos', async () => {
    const { fraseDaRecusa } = await import('@/domain/makStudio/frasesDoUso');
    const mensagem = 'neste módulo não se passa de "Pedido" para "Entregue"';
    expect(fraseDaRecusa(documento(), { codigo: 'passagem_nao_permitida', mensagem })).toBe(mensagem);
    expect(fraseDaRecusa(documento(), { codigo: 'passagem_nao_permitida', mensagem, detalhes: { de: 'o_pedido', para: 'o_entregue' } })).toBe('Neste módulo não se passa de Pedido para Entregue');
  });

  it('no quadro por uma lista, o cartão em que ela está escondida não se move', async () => {
    const doc = documento({ telas: { listagem: { modo: 'quadro', quadro_por: 'c_tipo' } } });
    doc.campos.push({ id: 'c_tipo', tipo: 'lista', rotulo: 'Tipo', opcoes: [{ id: 'o_a', rotulo: 'Bruta' }, { id: 'o_b', rotulo: 'Serrada' }], visivel_se: { campo: 'c_peso', op: 'nao_vazio' } });
    const id = await semear(doc);
    const ana = await lancar(id, { c_cliente: 'Ana' });
    const bia = await lancar(id, { c_cliente: 'Bia', c_peso: '3' });
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    expect(await screen.findByTestId(`quadro-passar-${bia.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`quadro-passar-${ana.id}`)).toBeNull();
  });

  it('o exemplo da conta usa as casas do campo, as mesmas que vão ser gravadas', async () => {
    const doc = documento();
    doc.campos.push({ id: 'c_terco', tipo: 'formula', casas: 0, rotulo: 'Terço', formula: { op: 'dividir', args: [{ valor: '10' }, { valor: '4' }] } });
    const id = await semear(doc, 'rascunho');
    await abrir('MakStudio', `/makstudio?definicao=${id}`);
    await clicar(await screen.findByRole('tab', { name: 'Campos' }));
    await clicar(within(screen.getByTestId('studio-campo-c_terco')).getByRole('button'));
    await clicar(await screen.findByRole('menuitem', { name: 'Editar' }));
    expect(screen.getByTestId('studio-conta-resultado')).toHaveTextContent('= 3');
  });

  for (const noItem of [false, true]) {
    it(`trocar a máquina com o combustível escondido por uma condição salva, em vez de recusar um campo que não se vê (${noItem ? 'no item' : 'no registro'})`, async () => {
      const campos = [
        { id: 'c_nota', tipo: 'inteiro', rotulo: 'Nota' }, { id: 'c_m', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' },
        { id: 'c_c', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'c_m', lista: 'combustiveis' }, visivel_se: { campo: 'c_nota', op: 'menor', valor: '5' } },
      ];
      const id = await semear({ ...S.moduloVazio('Carga'), campos: noItem ? [{ id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos }] : campos });
      await abrir('ModuloCriado', `/modulocriado?m=${id}`);
      await clicar((await screen.findAllByRole('button', { name: 'Nova carga' }))[0]);
      if (noItem) await clicar(screen.getByRole('button', { name: /^Item$/ }));
      const nota = (value) => act(async () => { const c = screen.getByLabelText('Nota', { selector: 'input' }); fireEvent.focus(c); fireEvent.change(c, { target: { value } }); fireEvent.blur(c); });
      const escolher = async (campo, opcao) => {
        await clicar(document.querySelector(`[data-testid^="uso-"][data-testid$="${noItem ? '.' : '-'}${campo}"]`));
        await clicar(await waitFor(() => { const o = screen.getAllByRole('option').find((x) => opcao.test(x.textContent)); expect(o).toBeTruthy(); return o; }));
      };
      await nota('3');
      await escolher('c_m', /Trator azul/i);
      await escolher('c_c', /Diesel/i);
      await nota('8');
      expect(screen.queryByText('Combustível')).toBeNull();
      await escolher('c_m', /Moto/i);
      await act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
      const lidos = async () => (await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real' })).registros.map((r) => (noItem ? r.valores.c_itens[0].valores : r.valores));
      await waitFor(async () => expect(await lidos()).toHaveLength(1));
      expect((await lidos())[0]).toMatchObject({ c_nota: '8', c_m: { id: 'm2' }, c_c: null });
    }, 20000);
  }
});
