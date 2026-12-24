/** D-PROD-802 — a automação completa pela tela: juntar e somar, várias ações, várias horas e dias do mês. */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { escolherOpcao } from './fixtures/gestaoBackendFake.js';
import * as relatorios from '@/services/makRelatoriosService';
import EtapaEntao from '@/components/makAutomacoes/EtapaEntao';
import EtapaQuando from '@/components/makAutomacoes/EtapaQuando';
import EtapaSe from '@/components/makAutomacoes/EtapaSe';
import { acertarAcoes, acompanharTexto, avisoNovo, camposDaConta, comTipo, comecarAJuntar, contaNova, contasDaTela, escolherOlhar, juntarPor, opcoesDoOlhar, propostaDesenhavel, propostaNova, textoSugerido, trocarConta, trocarGatilho } from '@/domain/makAutomacoes/editor';
import { quandoEmPalavras } from '@/domain/makAutomacoes/palavras';
import { PRONTAS } from '@/domain/makAutomacoes/prontas';
import { aplicarNaAutomacao, automacaoVazia, camposDaRegra, conferirAutomacao } from '../../compartilhado/plataforma/automacoes/index.js';

const existe = /** @type {any} */ (EXISTE);
const fazer = (doc, alteracoes) => { const r = /** @type {any} */ (aplicarNaAutomacao(doc, alteracoes)); if (!r.ok) throw new Error(JSON.stringify(r)); return r.definicao; };
const problemas = (doc) => conferirAutomacao(doc, { existe }).problemas.map((p) => p.mensagem);
const olhando = (fonte) => { const d = fazer(automacaoVazia('Teste'), [{ op: 'no_horario', hora: 7 }]); const e = fazer(d, escolherOlhar(d, existe, `f:${fonte}`)); return fazer(e, acertarAcoes(e, existe)); };
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('juntar e somar', () => {
  it('em toda lista de dados, começa com contas que o servidor aceita, e volta a um caso por registro', () => {
    for (const fonte of Object.keys(existe.fontes)) {
      const d = olhando(fonte);
      const junto = d.olhar.agrupar ? d : fazer(d, comecarAJuntar(d, existe));
      const pronto = fazer(junto, [...acertarAcoes(junto, existe), { op: 'definir_condicao', condicao: { campo: 'quantos', op: 'maior', valor: '1' } }]);
      expect([fonte, problemas(pronto)]).toEqual([fonte, []]);
      expect('agrupar' in fazer(pronto, juntarPor(pronto, existe, null)).olhar).toBe(false);
    }
  });
  it('a lista que só se lê somada agora aparece, e já nasce somada', () => {
    const valores = opcoesDoOlhar({ quando: { tipo: 'horario' } }, existe).map((o) => o.value);
    expect(Object.keys(existe.fontes).every((f) => valores.includes(`f:${f}`))).toBe(true);
    const so = Object.entries(existe.fontes).filter(([, f]) => !f.registro && !f.chave?.length).map(([id]) => id);
    for (const f of so) expect([f, Boolean(olhando(f).olhar.agrupar)]).toEqual([f, true]);
  });
  it('somar quantidade traz a unidade junto; a condição do que sumiu sai, e a outra fica', () => {
    const d = fazer(olhando('estoque.camadas'), [{ op: 'definir_condicao', condicao: { e: [{ campo: 'quantidade', op: 'menor', valor: '5' }, { campo: 'produto', op: 'contem', valor: 'DIESEL' }] } }]);
    const junto = fazer(d, juntarPor(d, existe, { campos: ['produto'], contas: [contaNova(d, existe, 'soma', 'quantidade')] }));
    expect(junto.olhar.agrupar).toEqual({ campos: ['produto', 'unidade'], contas: [{ id: 'soma_quantidade', nome: existe.fontes['estoque.camadas'].campos.find((c) => c.id === 'quantidade').nome, conta: 'soma', campo: 'quantidade' }] });
    expect(junto.se).toEqual({ campo: 'produto', op: 'contem', valor: 'DIESEL' });
    expect(camposDaRegra(junto, existe).map((c) => c.id)).toEqual(['produto', 'unidade', 'soma_quantidade']);
  });
  it('o aviso diz o saldo, e não quantos lotes; o texto que a pessoa escreveu fica', () => {
    const d = olhando('estoque.camadas');
    const contas = [contaNova(d, existe, 'contagem'), contaNova(d, existe, 'soma', 'quantidade'), contaNova(d, existe, 'maximo', 'quantidade')];
    const [quantos, , maior] = contas;
    const junto = (/** @type {any[]} */ c, de = d) => { const n = fazer(de, juntarPor(de, existe, { campos: ['produto'], contas: c })); const mais = acertarAcoes(n, existe, de); return mais.length ? fazer(n, mais) : n; };
    expect(junto(contas).entao[0].texto).toBe('{produto}: {soma_quantidade}');
    expect(avisoNovo(junto(contas), existe).texto).toBe('{produto}: {soma_quantidade}');
    const so = junto([quantos]);
    expect(so.entao[0].texto).toBe('{produto}: {quantos}');
    // A soma que entra depois leva o texto junto, se ele ainda é o que a tela sugeriu.
    expect(junto(contas, so).entao[0].texto).toBe('{produto}: {soma_quantidade}');
    const meu = fazer(so, [{ op: 'avisar', aviso: { id: so.entao[0].id, texto: 'Há {quantos} lotes de {produto}' } }]);
    expect(junto(contas, meu).entao[0].texto).toBe('Há {quantos} lotes de {produto}');
    // Quando a condição compara outra conta, é dela que o aviso fala.
    expect(avisoNovo({ ...junto(contas), se: { campo: maior.id, op: 'menor', valor: '200' } }, existe).texto).toBe(`{produto}: {${maior.id}}`);
  });
  it('a preventiva diz a máquina e o plano pelo nome; código do sistema nunca é o assunto do aviso', () => {
    expect(avisoNovo(olhando('patrimonio.preventivas'), existe).texto).toBe('{bem} · {plano}: {situacao}');
    for (const fonte of Object.keys(existe.fontes)) expect([fonte, /_id\}/.test(avisoNovo(olhando(fonte), existe).texto)]).toEqual([fonte, false]);
  });
  it('o aviso do indicador leva o de antes, e a variação ou a meta quando a condição olha para elas', () => {
    const [id] = /** @type {any} */ (Object.entries(existe.indicadores).find(([, i]) => i.com_periodo));
    const com = { ...existe, indicadores: { ...existe.indicadores, [id]: { ...existe.indicadores[id], meta: { valor: '10', bom: 'subir' } } } };
    const d = { ...automacaoVazia('Teste'), quando: { tipo: 'horario', hora: 7 }, olhar: { indicador: id, periodo: { tipo: 'mes_atual' } } };
    const texto = (/** @type {any} */ se) => textoSugerido({ ...d, se }, com);
    expect(texto(null)).toBe('Agora: {valor}. Antes: {anterior}');
    expect(texto({ campo: 'variacao', op: 'maior', valor: '15' })).toBe('Agora: {valor}. Antes: {anterior} ({variacao}%)');
    expect(texto({ campo: 'valor', op: 'menor', valor: { campo: 'meta' } })).toBe('Agora: {valor}. Meta: {meta}');
    // A condição entra depois do aviso: o texto acompanha, a não ser que a pessoa tenha escrito o dela.
    const feito = fazer(d, [{ op: 'avisar', aviso: avisoNovo(d, com) }]);
    const novo = { ...feito, se: { campo: 'variacao', op: 'maior', valor: '15' } };
    expect(acompanharTexto(novo, com, feito)).toEqual([{ op: 'avisar', aviso: { id: feito.entao[0].id, texto: 'Agora: {valor}. Antes: {anterior} ({variacao}%)' } }]);
    const meu = { ...novo, entao: [{ ...feito.entao[0], texto: 'Subiu' }] };
    expect(acompanharTexto(meu, com, feito)).toEqual([]);
  });
  it('ao juntar, a pagar e a receber ficam separados, e horímetro não se soma (D-PROD-846)', () => {
    for (const [fonte, lado] of [['financeiro.titulos', 'direcao'], ['estoque.movimentos', 'tipo']]) {
      const d = olhando(fonte);
      const [{ campos }] = comecarAJuntar(d, existe);
      expect([fonte, campos.includes(lado)]).toEqual([fonte, true]);
    }
    // Parcela e medidor são números, e somados não querem dizer nada: nas listas do sistema também.
    const somado = (/** @type {string} */ fonte) => comecarAJuntar(olhando(fonte), existe)[0].contas.map((c) => c.campo).filter(Boolean);
    expect(['financeiro.titulos', 'patrimonio.diario', 'patrimonio.preventivas', 'patrimonio.bens'].filter((f) => existe.fontes[f]).flatMap(somado).filter((c) => /parcela|medidor|leitura/.test(c))).toEqual([]);
    expect(somado('financeiro.titulos')).toEqual(['valor']);
    const fonte = existe.fontes['patrimonio.abastecimentos'];
    const comLeitura = { ...existe, fontes: { ...existe.fontes, 'patrimonio.abastecimentos': { ...fonte, campos: fonte.campos.map((c) => (c.id === 'quantidade' ? { ...c, leitura: true } : c)) } } };
    expect(comecarAJuntar(olhando('patrimonio.abastecimentos'), comLeitura)[0].contas.map((c) => c.campo)).not.toContain('quantidade');
  });
  it('ao juntar, começa por quem interessa: o produto, o parceiro, a máquina (D-PROD-863)', () => {
    const quem = { 'estoque.movimentos': 'produto', 'financeiro.titulos': 'parceiro', 'financeiro.itens': 'item', 'atividades.maquinas': 'bem', 'patrimonio.diario': 'bem', 'patrimonio.abastecimentos': 'bem', 'estoque.camadas': 'produto' };
    for (const [fonte, campo] of Object.entries(quem)) expect([fonte, comecarAJuntar(olhando(fonte), existe)[0].campos[0]]).toEqual([fonte, campo]);
  });
  it('a revisão que fica pronta leva o plano e a leitura, e trocar o tipo tira o plano (D-PROD-846)', () => {
    const pronta = PRONTAS.find((x) => x.id === 'revisao-vencida').alteracoes().at(-1).proposta;
    const nova = propostaNova(olhando('patrimonio.preventivas'), existe);
    for (const p of [pronta, nova]) {
      expect([p.corpo.plano_id, p.corpo.leitura, propostaDesenhavel(p)]).toEqual([{ campo: 'plano_id' }, { campo: 'leitura' }, true]);
    }
    const campos = camposDaRegra(olhando('patrimonio.preventivas'), existe);
    const corretiva = comTipo(nova.corpo, 'CORRETIVA', campos);
    expect(['plano_id' in corretiva, corretiva.leitura]).toEqual([false, { campo: 'leitura' }]);
    expect(comTipo(corretiva, 'PREVENTIVA', campos).plano_id).toEqual({ campo: 'plano_id' });
    expect('plano_id' in propostaNova(olhando('patrimonio.bens'), existe).corpo).toBe(false);
  });
  it('trocar a conta por outra que também dá número mantém a condição; virar dia, não', () => {
    const d = olhando('patrimonio.abastecimentos');
    const junto = fazer(d, juntarPor(d, existe, { campos: ['bem'], contas: [contaNova(d, existe, 'soma', 'quantidade')] }));
    const com = fazer(junto, [{ op: 'definir_condicao', condicao: { campo: 'soma_quantidade', op: 'maior', valor: '500' } }]);
    const { contas } = com.olhar.agrupar;
    const media = fazer(com, juntarPor(com, existe, { ...com.olhar.agrupar, contas: trocarConta(com, existe, contas, 0, 'media', 'quantidade') }));
    expect([media.olhar.agrupar.contas[0], media.se]).toEqual([expect.objectContaining({ id: 'soma_quantidade', conta: 'media' }), com.se]);
    expect(problemas({ ...media, entao: [] }).filter((p) => /soma_quantidade/.test(p))).toEqual([]);
    const dia = trocarConta(com, existe, contas, 0, 'maximo', 'data');
    expect(dia[0].id).not.toBe('soma_quantidade');
    expect(juntarPor(com, existe, { ...com.olhar.agrupar, contas: dia })).toContainEqual({ op: 'definir_condicao', condicao: null });
  });
  it('de "quando acontecer" para só o horário, a condição do fato sai junto', () => {
    const d = { ...automacaoVazia('Teste'), quando: { tipo: 'evento', evento: 'manejo.concluido' }, olhar: null, se: { campo: 'x', op: 'preenchido' } };
    expect(trocarGatilho(d, existe, 'horario')).toContainEqual({ op: 'definir_condicao', condicao: null });
    expect(trocarGatilho({ ...d, se: null }, existe, 'horario').some((a) => a.op === 'definir_condicao')).toBe(false);
  });
  it('toda conta oferecida serve ao campo, e o nome dela nunca é o de um campo da lista', () => {
    const d = olhando('patrimonio.abastecimentos');
    const campos = existe.fontes['patrimonio.abastecimentos'].campos.map((c) => c.id);
    for (const conta of contasDaTela(d, existe)) for (const campo of conta === 'contagem' ? [undefined] : camposDaConta(d, existe, conta).map((c) => c.id)) {
      const nova = contaNova(d, existe, conta, campo);
      expect(campos).not.toContain(nova.id);
      const junto = fazer(d, juntarPor(d, existe, { campos: ['bem'], contas: [nova] }));
      expect([conta, campo, conferirAutomacao({ ...junto, entao: [], se: null }, { existe }).problemas.filter((p) => p.caminho.startsWith('olhar'))]).toEqual([conta, campo, []]);
    }
  });
});

describe('a tela', () => {
  let doc;
  const consultas = new QueryClient();
  const clicar = (el) => act(async () => { fireEvent.click(el); });
  const Tela = ({ Etapa, inicio }) => {
    const [d, setD] = React.useState(inicio);
    doc = d;
    const mudar = (/** @type {any[]} */ a, acertar = false) => { let novo = a.length ? fazer(d, a) : d; if (acertar) { const mais = acertarAcoes(novo, existe); if (mais.length) novo = fazer(novo, mais); } setD(novo); };
    return <QueryClientProvider client={consultas}><Etapa mesa={/** @type {any} */ ({ doc: d, existe, campos: camposDaRegra(d, existe), pessoas: [] })} mudar={mudar} /></QueryClientProvider>;
  };
  const lista = (nome) => screen.getByRole('combobox', { name: nome });
  const naLista = async (opcao) => clicar(within(await screen.findByRole('dialog', { name: 'Horas' })).getByText(opcao));

  it('o aviso abre um relatório publicado, e volta a abrir o registro (D-PROD-850)', async () => {
    const linha = (id, nome, situacao) => ({ id, nome, situacao, descricao: '', fonte: null, periodo: null, comparar: null, motivo: null, painel: null });
    vi.spyOn(relatorios, 'listarRelatorios').mockResolvedValue([linha('d:r1', 'Gasto da semana', 'todos'), linha('g:meu', 'Só meu', 'so_eu'), linha('d:r2', 'Em teste', 'teste')]);
    render(<Tela Etapa={EtapaEntao} inicio={olhando('patrimonio.abastecimentos')} />);
    await screen.findByRole('combobox', { name: 'Abrir pelo aviso' });
    fireEvent.click(lista('Abrir pelo aviso'));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['O registro, quando houver', 'Gasto da semana']);
    await clicar(screen.getByRole('option', { name: 'Gasto da semana' }));
    expect([doc.entao[0].relatorio, problemas(doc)]).toEqual(['r1', []]);
    await escolherOpcao(lista('Abrir pelo aviso'), 'O registro, quando houver');
    expect('relatorio' in doc.entao[0]).toBe(false);
    expect(problemas({ ...doc, entao: [{ ...doc.entao[0], relatorio: 'Gasto da semana' }] })).toEqual(['o relatório que o aviso abre é o código dele']);
  });
  it('juntar por máquina com a soma e a média, e desligar', async () => {
    render(<Tela Etapa={EtapaSe} inicio={olhando('patrimonio.abastecimentos')} />);
    await clicar(screen.getByRole('switch', { name: 'Juntar e somar' }));
    expect(doc.olhar.agrupar.contas.map((c) => c.conta)).toEqual(['contagem', 'soma']);
    await clicar(screen.getByTestId('automacao-mais-conta'));
    await escolherOpcao(screen.getAllByRole('combobox', { name: 'Conta' }).at(-1), 'Maior');
    expect(doc.olhar.agrupar.contas.map((c) => c.conta)).toEqual(['contagem', 'soma', 'maximo']);
    await escolherOpcao(screen.getAllByRole('combobox', { name: 'Conta' })[0], 'Tirar esta conta');
    expect(doc.olhar.agrupar.contas.map((c) => c.conta)).toEqual(['soma', 'maximo']);
    expect(problemas(doc)).toEqual([]);
    await clicar(screen.getByRole('switch', { name: 'Juntar e somar' }));
    expect(doc.olhar.agrupar).toBeUndefined();
  });
  it('vários avisos e um lançamento pronto na mesma automação', async () => {
    render(<Tela Etapa={EtapaEntao} inicio={olhando('patrimonio.preventivas')} />);
    await clicar(screen.getByTestId('automacao-mais-aviso'));
    await clicar(screen.getByTestId('automacao-mais-pronto'));
    expect(doc.entao.map((a) => a.tipo)).toEqual(['avisar', 'avisar', 'propor']);
    expect(new Set(doc.entao.map((a) => a.id)).size).toBe(3);
    expect(screen.queryByTestId('automacao-acao')).toBeNull();
    await clicar(screen.getByRole('button', { name: 'Tirar a ação 1' }));
    await clicar(screen.getByRole('button', { name: 'Tirar a ação 1' }));
    expect(doc.entao.map((a) => a.tipo)).toEqual(['propor']);
  });
  it('várias horas no dia, e dias do mês no lugar dos da semana', async () => {
    render(<Tela Etapa={EtapaQuando} inicio={olhando('financeiro.titulos')} />);
    await clicar(lista(/Horas/));
    await naLista('17:00');
    expect(doc.quando).toEqual({ tipo: 'horario', hora: 7, mais_horas: [17] });
    await naLista('05:00');
    expect(doc.quando).toEqual({ tipo: 'horario', hora: 5, mais_horas: [7, 17] });
    await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }); });
    await escolherOpcao(lista('Em que dias'), 'Dias do mês');
    expect(doc.quando.dias_do_mes).toEqual([1]);
    expect(quandoEmPalavras(doc.quando)).toBe('Dia 1 de cada mês, às 5h, 7h e 17h');
    await escolherOpcao(lista('Em que dias'), 'Dias da semana');
    expect(doc.quando).toEqual({ tipo: 'horario', hora: 5, mais_horas: [7, 17] });
  });
});
