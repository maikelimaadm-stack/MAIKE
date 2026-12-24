/**
 * D-PROD-813 — ligar um módulo criado a outros módulos: a saída com lista de itens, a manutenção e o Financeiro. O contrato no
 * núcleo, o que a janela grava, e as telas com o serviço real do Studio por trás. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';
import { definirEfeito, escolhasDoEfeito, faltaParaOEfeito, informacoesDoEfeito, problemaDasEscolhas } from '@/domain/makStudio/efeitos';
import { OPERACOES_COMUNS, OPERACOES_DO_MODULO, aplicarNaDefinicao } from '../../compartilhado/makStudio/alteracoes.js';
import { conferirModulo } from '../../compartilhado/makStudio/definicao.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { MODELOS_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import { ondeSeUsa } from '../../compartilhado/makStudio/ondeSeUsa.js';
import { pedidosDeIntegracao } from '../../compartilhado/makStudio/registro.js';
import { criarConversaSimulada } from '../../compartilhado/makStudio/simulado/index.js';
import { compararVersoes } from '../../compartilhado/makStudio/versoes.js';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-802', user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-802', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const ITEM = [
  { id: 'i_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true }, { id: 'i_quantidade', tipo: 'quantidade', rotulo: 'Quantidade', obrigatorio: true },
  { id: 'i_unidade', tipo: 'lista', rotulo: 'Unidade', opcoes: [{ id: 'o_kg', rotulo: 'kg' }, { id: 'o_sc', rotulo: 'Saca' }] },
];
const CAMPOS = [
  { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true }, { id: 'c_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito', obrigatorio: true }, { id: 'c_obs', tipo: 'texto_curto', rotulo: 'Onde usou' },
  { id: 'c_itens', tipo: 'subtabela', rotulo: 'Insumos', campos: ITEM },
];
const doItem = (campo, itens = 'c_itens') => ({ itens, campo });
const LIGA = { produto: doItem('i_produto'), quantidade: doItem('i_quantidade'), unidade: doItem('i_unidade'), deposito: { campo: 'c_deposito' }, data: { campo: 'c_data' } };
const M = (liga = LIGA, campos = CAMPOS, tipo = 'estoque.saida') => ({ formato: 1, tipo: 'modulo', nome: 'Uso de insumos', nome_plural: 'Usos de insumos', categoria: 'operacao', titulo: ['c_data'], campos, fluxo: { confirmacao: true }, integracoes: [{ id: 'i_s', tipo, liga }] });
const codigos = (def) => conferirModulo(def, { catalogo: CATALOGO_DO_MAIKE }).problemas.map((p) => p.codigo);

describe('o contrato', () => {
  it('a ligação com item é conferida: a lista, o campo, a mesma lista, a unidade e a medida', () => {
    expect(codigos(M())).toEqual([]);
    expect(codigos(M({ ...LIGA, data: doItem('i_produto') }))).toEqual(['ligacao_no_item']);
    expect(codigos(M({ ...LIGA, produto: doItem('i_produto', 'c_sumiu') }))).toContain('ligacao_invalida');
    expect(codigos(M({ ...LIGA, produto: doItem('i_quantidade') }))).toEqual(['ligacao_invalida']);
    const q = { id: 'c_q', tipo: 'peso', rotulo: 'Peso' };
    expect(codigos(M({ ...LIGA, unidade: undefined, quantidade: { campo: 'c_q' } }, [...CAMPOS, q]))).toEqual(['ligacao_fora_do_item']);
    expect(codigos(M({ ...LIGA, quantidade: doItem('i_quantidade', 'c_outros') }, [...CAMPOS, { ...CAMPOS[3], id: 'c_outros', rotulo: 'Outros' }]))).toContain('ligacao_de_duas_listas');
    const emKg = CAMPOS.map((c) => (c.id === 'c_itens' ? { ...c, campos: ITEM.map((f) => (f.id === 'i_quantidade' ? { ...f, tipo: 'peso' } : f)) } : c));
    expect(codigos(M(LIGA, emKg))).toEqual(['ligacao_com_duas_unidades']);
    const emDinheiro = CAMPOS.map((c) => (c.id === 'c_itens' ? { ...c, campos: ITEM.map((f) => (f.id === 'i_quantidade' ? { ...f, tipo: 'monetario' } : f)) } : c));
    expect(codigos(M(LIGA, emDinheiro))).toContain('ligacao_sem_medida');
    // Desligada, nada disso prende o módulo.
    const desligada = M({ ...LIGA, data: doItem('i_produto') });
    desligada.integracoes[0].ativa = false;
    expect(codigos(desligada)).toEqual([]);
  });
  it('as definições de antes e os modelos continuam valendo; a escolha fechada só aceita as suas opções', () => {
    for (const m of MODELOS_DO_MAIKE) for (const p of m.pecas) if (p.documento.tipo === 'modulo') expect([m.id, codigos(p.documento)]).toEqual([m.id, []]);
    const maquina = [{ id: 'c_data', tipo: 'data', rotulo: 'Data' }, { id: 'c_m', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' }];
    const liga = (tipo) => ({ maquina: { campo: 'c_m' }, descricao: { fixo: 'Revisão' }, tipo: { fixo: tipo } });
    expect([codigos(M(liga('Preventiva'), maquina, 'manutencao.tarefa')), codigos(M(liga('Outra'), maquina, 'manutencao.tarefa'))]).toEqual([[], ['ligacao_invalida']]);
  });
  it('cada item vira uma linha do pedido, com o texto da opção; retirar o campo do item avisa a ligação; mudar a ligação é atenção na versão', () => {
    const valores = { c_data: '2026-11-15', c_deposito: { id: 'd1' }, c_itens: [{ linha_id: 'a', valores: { i_produto: { id: 'p1' }, i_quantidade: '2', i_unidade: 'o_sc' } }, { linha_id: 'b', valores: { i_produto: { id: 'p2' }, i_quantidade: '3' } }] };
    expect(pedidosDeIntegracao(M(), valores)).toEqual([{
      integracao_id: 'i_s', tipo: 'estoque.saida', lista: 'c_itens', campos: ['c_itens', 'c_deposito', 'c_data'], unidades: {},
      pedido: { deposito: { id: 'd1' }, data: '2026-11-15', itens: [{ produto: { id: 'p1' }, quantidade: '2', unidade: 'Saca' }, { produto: { id: 'p2' }, quantidade: '3', unidade: '' }] },
    }]);
    expect(ondeSeUsa(M(), 'c_itens.i_quantidade').integracoes.map((x) => x.id)).toEqual(['i_s']);
    const { unidade: _u, ...semUnidade } = LIGA;
    const r = aplicarNaDefinicao(M(), [{ op: 'definir_integracao', item: { id: 'i_s', tipo: 'estoque.saida', liga: semUnidade } }], { operacoes: { ...OPERACOES_COMUNS, ...OPERACOES_DO_MODULO } });
    expect([r.ok, compararVersoes(M(), r.definicao).map((x) => [x.nivel, x.codigo])]).toEqual([true, [['atencao', 'integracoes']]]);
  });
});

describe('pela conversa do Studio', () => {
  it('pedir a saída não inventa o motivo: com o nome do módulo no lugar dele, nenhum registro confirmaria', () => {
    const c = criarConversaSimulada({ hoje: '2026-11-16', catalogo: CATALOGO_DO_MAIKE, podeAbrir: () => true });
    const documento = { ...M(), integracoes: [], campos: [...CAMPOS.slice(0, 2), { id: 'c_p', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'c_q', tipo: 'peso', rotulo: 'Quantidade' }] };
    const { mesa } = c.dizer(c.abrir([{ chave: 'modulo', id: 'mod1', versao: 1, documento, publicados: [] }]), 'Dê saída no estoque');
    expect(mesa.pecas[0].documento.integracoes[0].liga).toEqual({ produto: { campo: 'c_p' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_q' }, data: { campo: 'c_data' } });
  });
});

describe('o que a janela oferece e grava', () => {
  it('D-PROD-870: o responsável da manutenção sai de um usuário ou de um texto, e de mais nenhum cadastro', () => {
    const def = { ...M(), integracoes: [], campos: [{ id: 'c_u', tipo: 'vinculo', alvo: 'usuario', rotulo: 'Quem' }, { id: 'c_t', tipo: 'texto_curto', rotulo: 'Equipe' }, { id: 'c_p', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }] };
    const quem = informacoesDoEfeito(def, 'manutencao.tarefa').find((i) => i.id === 'responsavel');
    expect([quem.campos.map((c) => c.value), quem.texto]).toEqual([['c_u', 'c_t'], false]);
  });

  it('sem produto no registro, liga sozinha os campos da lista de itens, com a unidade do item', () => {
    const def = { ...M(), integracoes: [] };
    const infos = informacoesDoEfeito(def, 'estoque.saida');
    const f = escolhasDoEfeito(infos);
    expect([f.produto, f.quantidade, f.deposito, f.data, f.motivo, problemaDasEscolhas(infos, f), faltaParaOEfeito(infos)]).toEqual(['c_itens.i_produto', 'c_itens.i_quantidade', 'c_deposito', 'c_data', '', '', []]);
    const [{ item }] = definirEfeito(def, 'estoque.saida', f);
    expect(item.liga).toEqual(LIGA);
    expect(codigos({ ...def, integracoes: [item] })).toEqual([]);
    expect(escolhasDoEfeito(infos, item)).toEqual(f);
  });
  it('produto no registro e quantidade no item não se misturam, e a tela diz', () => {
    const def = M(LIGA, [...CAMPOS, { id: 'c_p', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'c_kg', tipo: 'peso', rotulo: 'Peso' }]);
    const infos = informacoesDoEfeito(def, 'estoque.saida');
    const f = escolhasDoEfeito(infos);
    expect([f.produto, f.quantidade]).toEqual(['c_p', 'c_kg']);
    expect(problemaDasEscolhas(infos, { ...f, unidade: '', quantidade: 'c_itens.i_quantidade' })).toMatch(/mesmo lugar/);
    expect(problemaDasEscolhas(infos, { ...f, unidade: 'KG' })).toMatch(/já tem unidade/);
  });
  it('o texto que saía de um campo não se perde ao mudar outra coisa', () => {
    const def = M({ ...LIGA, motivo: { campo: 'c_obs' }, unidade: { fixo: 'SC' } });
    const infos = informacoesDoEfeito(def, 'estoque.saida');
    const [{ item }] = definirEfeito(def, 'estoque.saida', escolhasDoEfeito(infos, def.integracoes[0]), def.integracoes[0]);
    expect([item.liga.motivo, item.liga.unidade]).toEqual([{ campo: 'c_obs' }, { fixo: 'SC' }]);
  });
  it('no Financeiro pede parceiro e categoria, e o vencimento só vem do campo que diz isso', () => {
    const campos = [{ id: 'c_data', tipo: 'data', rotulo: 'Data' }, { id: 'c_v', tipo: 'data', rotulo: 'Vence em' }, { id: 'c_kg', tipo: 'peso', rotulo: 'Peso' }, { id: 'c_valor', tipo: 'monetario', rotulo: 'Total' }];
    const infos = informacoesDoEfeito({ campos }, 'financeiro.receita');
    expect(faltaParaOEfeito(infos)).toEqual(['Parceiro', 'Categoria financeira']);
    const f = escolhasDoEfeito(infos);
    expect([f.valor, f.data, f.vencimento]).toEqual(['c_valor', 'c_data', 'c_v']);
  });
});

// ─── as telas ────────────────────────────────────────────────────────────────
const cadastros = {
  produto: { p1: { id: 'p1', rotulo: 'Sal mineral', ativo: true, dados: {}, listas: {} }, p2: { id: 'p2', rotulo: 'Ureia', ativo: true, dados: {}, listas: {} } },
  local_estoque: { d1: { id: 'd1', rotulo: 'Galpão', ativo: true, dados: {}, listas: {} } },
  parceiro: { f1: { id: 'f1', rotulo: 'Frigorífico', ativo: true, dados: {}, listas: {} } }, categoria_financeira: { n1: { id: 'n1', rotulo: 'Vendas', ativo: true, dados: {}, listas: {} } },
};
let servidor;
const preparar = (efeitosLigados) => { servidor = criarServidorDoStudio({ cadastros, efeitosLigados }); instalarBackendFake(async (req) => (await servidor.responder(req)) ?? undefined); };
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-802');
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli-802');
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrir = async (Pagina, endereco) => {
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><Pagina /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const semear = async (documento, ate) => (await servidor.semear({ pecas: [{ chave: 'modulo', documento }], ate, alterado_em: '2026-11-16T12:00:00.000Z' }))[0];
const confirmado = async (id, valores) => {
  const base = { modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID() };
  const { registro } = await servidor.registros.executar(servidor.EU, { ...base, operation_id: crypto.randomUUID(), acao: 'criar', valores });
  return (await servidor.registros.executar(servidor.EU, { ...base, operation_id: crypto.randomUUID(), acao: 'confirmar', versao_registro: registro.versao })).registro;
};

describe('nas telas', () => {
  it('na aba Regras, liga a saída com a lista de itens e a definição guardada sai certa', async () => {
    preparar(['estoque.saida']);
    const { integracoes: _i, fluxo: _f, ...doc } = M();
    const id = await semear(doc, 'rascunho');
    await abrir((await import('@/pages/MakStudio')).default, `/makstudio?definicao=${id}`);
    await screen.findByTestId('studio-detalhe');
    await clicar(await screen.findByRole('tab', { name: 'Regras' }));
    await clicar(await screen.findByTestId('studio-novo-efeito-estoque.saida'));
    const janela = within(await screen.findByTestId('studio-janela-efeito'));
    expect(janela.getAllByText(/Produto \(de cada item de Insumos\)/).length).toBeGreaterThan(0);
    await act(async () => { fireEvent.submit(document.getElementById('studio-efeito')); });
    await waitFor(() => expect(screen.queryByTestId('studio-janela-efeito')).toBeNull());
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao.rascunho.integracoes[0].liga).toEqual(LIGA);
  });

  it('o registro com itens deixa uma proposta só, com todos os produtos para conferir', async () => {
    preparar(['estoque.saida']);
    const id = await semear(M(), 'todos');
    await confirmado(id, { c_data: '2026-11-15', c_deposito: { id: 'd1', rotulo: 'Galpão' }, c_itens: [{ linha_id: 'a', valores: { i_produto: { id: 'p1', rotulo: 'Sal mineral' }, i_quantidade: '2', i_unidade: 'o_sc' } }, { linha_id: 'b', valores: { i_produto: { id: 'p2', rotulo: 'Ureia' }, i_quantidade: '3' } }] });
    await abrir((await import('@/pages/ModuloCriado')).default, `/modulocriado?m=${id}`);
    expect(await screen.findByTestId('automacao-esperando')).toHaveTextContent('1 lançamento pronto');
    await clicar(within(screen.getByTestId('automacao-esperando')).getByRole('button'));
    const [proposta, ...mais] = await screen.findAllByTestId('automacao-proposta');
    expect(mais).toEqual([]);
    for (const nome of ['Sal mineral', 'Ureia', 'Galpão']) expect(proposta).toHaveTextContent(nome);
  });

  const RECEITA = M(
    { valor: { campo: 'c_valor' }, data: { campo: 'c_data' }, parceiro: { campo: 'c_parceiro' }, natureza: { campo: 'c_cat' } },
    [CAMPOS[0], { id: 'c_valor', tipo: 'monetario', rotulo: 'Total' }, { id: 'c_parceiro', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Comprador' }, { id: 'c_cat', tipo: 'vinculo', alvo: 'categoria_financeira', rotulo: 'Categoria' }], 'financeiro.receita',
  );
  const VENDA = { c_data: '2026-11-15', c_valor: '100', c_parceiro: { id: 'f1', rotulo: 'Frigorífico' }, c_cat: { id: 'n1', rotulo: 'Vendas' } };
  it('receita lançada: o registro diz que está no Financeiro como rascunho', async () => {
    preparar(['financeiro.receita']);
    const id = await semear(RECEITA, 'todos');
    await confirmado(id, VENDA);
    servidor.propostas[0].estado = 'lancado';
    await abrir((await import('@/pages/ModuloCriado')).default, `/modulocriado?m=${id}`);
    const linha = (await screen.findByText('Frigorífico')).closest('tr');
    await act(async () => { fireEvent.doubleClick(linha); });
    expect(await screen.findByTestId('uso-efeito')).toHaveTextContent('Receita no Financeiro: está no Financeiro como rascunho; falta confirmar lá.');
  });
  it('com o Financeiro desligado: a tela diz que é só simulado, nem oferece ligar, e confirmar não deixa nada pronto', async () => {
    preparar(['estoque.saida']);
    const id = await semear(RECEITA, 'rascunho');
    await abrir((await import('@/pages/MakStudio')).default, `/makstudio?definicao=${id}`);
    await screen.findByTestId('studio-detalhe');
    await clicar(await screen.findByRole('tab', { name: 'Regras' }));
    expect(await screen.findByTestId('studio-efeitos')).toHaveTextContent('Só simulada: nada é lançado de verdade.');
    expect(screen.queryByTestId('studio-novo-efeito-financeiro.despesa')).toBeNull();
    const outro = await semear(RECEITA, 'todos');
    await confirmado(outro, VENDA);
    expect(servidor.propostas).toEqual([]);
  });
});
