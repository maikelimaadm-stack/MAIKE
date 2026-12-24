/** D-PROD-856 — o que a sexta revisão achou em relatórios: os dois lados, a pizza, a variação da conta certa e os nomes no celular. */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { aplicarNoRelatorio, conferirRelatorio, montarRelatorio, relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { acertarGrafico, acertarLados, agruparPor, colunasDoGrafico, contasQueSaem, escolherDados, trocarConta, verColuna, virarIndicador, tirarColuna } from '@/domain/makRelatorios/editor';
import { contaNova, montarConta } from '@/domain/makRelatorios/conta';
import { painelPronto } from '@/domain/makRelatorios/painel';
import TabelaDoRelatorio, { TabelaDaPrevia } from '@/components/makRelatorios/TabelaDoRelatorio';

const existe = /** @type {any} */ (EXISTE);
const fazer = (doc, alteracoes) => { const r = /** @type {any} */ (aplicarNoRelatorio(doc, alteracoes)); if (!r.ok) throw new Error(JSON.stringify(r)); return r.definicao; };
const de = (fonte) => { const v = relatorioVazio('Teste'); return fazer(v, escolherDados(v, existe, fonte)); };
const juntar = (doc, ...campos) => fazer(doc, agruparPor(doc, existe, campos.map((campo) => ({ campo }))));
const comLado = { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } };
const SOMA = { id: 'valor', nome: 'Valor', conta: 'soma', campo: 'valor' };
const titulos = () => fazer(juntar(fazer(de('financeiro.titulos'), [comLado]), 'parceiro'), [{ op: 'definir_colunas', colunas: [SOMA] }]);
const montar = (doc, linhas) => montarRelatorio(doc, { linhas, anteriores: null }, { existe, hoje: '2026-12-24' });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('o que se paga não se soma com o que se recebe', () => {
  const semLado = { op: 'definir_condicao', condicao: null };
  it('tirar a condição do lado põe o lado nas linhas e tira o total', () => {
    const antes = titulos();
    const depois = fazer(antes, [semLado]);
    const certo = fazer(depois, acertarLados(antes, depois, existe));
    expect(certo.grupos.map((g) => g.campo)).toContain('direcao');
    expect(certo.totais).toBe(false);
    expect(conferirRelatorio(certo, { existe }).problemas).toEqual([]);
  });
  it('na lista, sem juntar, só o total sai', () => {
    const antes = fazer(de('financeiro.titulos'), [comLado, { op: 'definir_colunas', colunas: [{ id: 'p', campo: 'parceiro' }, { id: 'v', campo: 'valor', total: 'soma' }] }]);
    const depois = fazer(antes, [semLado]);
    const certo = fazer(depois, acertarLados(antes, depois, existe));
    expect(certo.grupos ?? []).toEqual([]);
    expect(certo.colunas.some((c) => c.total)).toBe(false);
  });
  it('quem já olhava os dois lados, ou tirou o lado das linhas, escolheu assim', () => {
    const misto = fazer(titulos(), [semLado]);
    expect(acertarLados(misto, fazer(misto, [{ op: 'mostrar', totais: true }]), existe)).toEqual([]);
    const separado = juntar(misto, 'parceiro', 'direcao');
    expect(acertarLados(separado, juntar(separado, 'parceiro'), existe)).toEqual([]);
  });
  it('a conta própria numa lista com os dois lados não soma no fim', () => {
    const doc = fazer(de('financeiro.titulos'), [semLado, { op: 'definir_colunas', colunas: [{ id: 'v', campo: 'valor' }, { id: 's', campo: 'saldo' }] }]);
    const nova = { ...contaNova(doc, existe), op: 'subtrair', a: { campo: 'v' }, b: { campo: 's' } };
    const com = fazer(doc, montarConta(doc, existe, null, nova, 'Pago').alteracoes);
    expect([com.colunas.length, com.colunas.at(-1).total]).toEqual([3, undefined]);
  });
  it('com o lado separando, a pizza vira barras, e o painel desenha todas', () => {
    const pizza = fazer(titulos(), [{ op: 'definir_grafico', grafico: { tipo: 'pizza', colunas: ['valor'] } }]);
    const doc = juntar(pizza, 'parceiro', 'direcao');
    expect(colunasDoGrafico(doc, existe, 'pizza')).toEqual([]);
    expect(fazer(doc, acertarGrafico(doc, existe)).grafico.tipo).toBe('barras');
    for (const g of painelPronto('financeiro.titulos', existe).graficos.filter((x) => x.documento.grupos.length > 1)) expect([g.id, g.documento.limite ?? null, g.documento.grafico.tipo === 'pizza']).toEqual([g.id, null, false]);
  });
});

describe('a conta que se troca', () => {
  const maquinas = (colunas) => fazer(juntar(de('patrimonio.abastecimentos'), 'bem'), [{ op: 'definir_periodo', periodo: { tipo: 'mes_ate_hoje' }, comparar: 'periodo_anterior' }, { op: 'definir_colunas', colunas }]);
  const L = { conta: 'soma', campo: 'custo' };
  it('a variação sai da mesma conta que estava na coluna, e não da soma', () => {
    const doc = maquinas([{ id: 'maior', nome: 'Maior', conta: 'maximo', campo: 'custo' }, { id: 'total', nome: 'Total', ...L }, { id: 'outro', nome: 'Outro', conta: 'maximo', campo: 'custo' }]);
    const novo = fazer(doc, trocarConta(doc, existe, 'outro', 'variacao'));
    expect(novo.colunas.find((c) => c.variacao)?.variacao).toBe('maior');
  });
  it('avisa que a comparação também sai, e que o indicador vai junto', () => {
    const doc = maquinas([{ id: 'total', nome: 'Total', ...L }, { id: 'var', nome: 'Contra antes', variacao: 'total' }]);
    expect(contasQueSaem(doc, [{ op: 'definir_periodo', periodo: { tipo: 'mes_ate_hoje' }, comparar: null }, { op: 'definir_colunas', colunas: [doc.colunas[0]] }], existe)).toEqual(['Contra antes']);
    const outro = maquinas([{ id: 'total', nome: 'Total', ...L }, { id: 'n', nome: 'Quantos', conta: 'contagem' }]);
    const com = fazer(outro, virarIndicador(outro, existe));
    expect(com.indicador.coluna).toBe('total');
    expect(tirarColuna(com, existe, com.indicador.coluna).juntas).toContain('o indicador deste relatório');
  });
  it('a coluna de um campo que saiu não mostra código', () => {
    const doc = maquinas([{ id: 'c_9f3a', conta: 'soma', campo: 'sumiu' }]);
    expect(verColuna(doc, existe, doc.colunas[0]).nome).toBe('Campo que saiu');
    const [p] = conferirRelatorio(doc, { existe, daTela: true }).problemas.filter((x) => x.codigo === 'campo_desconhecido');
    expect(p.mensagem).not.toMatch(/sumiu|c_9f3a/);
  });
});

describe('o que aparece', () => {
  const DOC = () => fazer(juntar(fazer(de('financeiro.titulos'), [comLado]), 'parceiro'), [{ op: 'definir_colunas', colunas: [SOMA, { id: 'saldo', nome: 'Falta', conta: 'soma', campo: 'saldo' }] }]);
  const linha = (parceiro, valor, saldo) => ({ vencimento: '2026-11-10', direcao: 'PAGAR', situacao: 'ABERTO', parceiro, moeda: 'BRL', valor, saldo });
  it('no celular, o segundo valor em dinheiro tem nome, e o grupo vazio diz "Não informado"', () => {
    vi.stubGlobal('innerWidth', 390);
    vi.stubGlobal('matchMedia', (q) => ({ matches: /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    const r = montar(DOC(), [linha(null, '100', '40')]);
    render(<TabelaDoRelatorio colunas={r.colunas} linhas={r.linhas} total={r.total} />);
    const [primeira] = screen.getAllByTestId('relatorio-linha');
    expect(primeira.querySelector('b').textContent).toBe('Não informado');
    expect(primeira.textContent.replace(/\s/g, ' ')).toMatch(/R\$ 100,00.*Falta: R\$ 40,00/);
  });
  it('a prévia diz quantas linhas não mostra, e que o total é de todas', () => {
    const r = montar(DOC(), ['A', 'B', 'C'].map((p) => linha(p, '10', '5')));
    render(<TabelaDaPrevia resultado={{ ...r, linhas: r.linhas.slice(0, 1), linhas_no_total: 3 }} />);
    expect(screen.getByTestId('relatorio-previa-mais')).toHaveTextContent('Mais 2 linhas. O total é de todas.');
    cleanup();
    render(<TabelaDaPrevia resultado={{ ...r, linhas_no_total: 3 }} />);
    expect(screen.queryByTestId('relatorio-previa-mais')).toBeNull();
  });
});
