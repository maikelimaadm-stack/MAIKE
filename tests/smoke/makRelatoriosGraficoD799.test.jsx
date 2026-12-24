/** D-PROD-799 — o gráfico do relatório na tela: escolher, acompanhar o que muda no relatório e o que aparece desenhado. */
import { readFileSync } from 'node:fs';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import GraficoDoRelatorio from '@/components/makRelatorios/GraficoDoRelatorio';
import { acertarGrafico, agruparPor, colunasDoGrafico, desenharColunas, escolherDados, trocarGrafico, umaCorPorColuna } from '@/domain/makRelatorios/editor';
import { marcaNaTela, marcasDoEixo, nomeDoPonto, seriesNaTela } from '@/domain/makRelatorios/grafico';
import { nomeDoFato } from '@/domain/makAutomacoes/palavras';
import { PRONTOS, documentoPronto } from '@/domain/makRelatorios/prontos';
import { OUTROS, TIPOS_DE_GRAFICO } from '../../compartilhado/plataforma/relatorios/grafico.js';
import { aplicarNoRelatorio, conferirRelatorio, relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';

const existe = /** @type {any} */ (EXISTE);
const fazer = (doc, alteracoes) => { const r = /** @type {any} */ (aplicarNoRelatorio(doc, alteracoes)); if (!r.ok) throw new Error(JSON.stringify(r)); return r.definicao; };
const problemas = (doc) => conferirRelatorio(doc, { existe }).problemas.map((p) => p.mensagem);
const agrupado = (fonte, ...grupos) => { const v = relatorioVazio('Teste'); const d = fazer(v, escolherDados(v, existe, fonte)); return fazer(d, agruparPor(d, existe, grupos)); };
const texto = (el) => el.textContent.replace(/\s/g, ' ').trim();
afterEach(cleanup);

describe('escolher o gráfico', () => {
  it('cada tipo que a tela oferece já nasce certo, em qualquer lista de dados', () => {
    for (const [fonte, f] of Object.entries(existe.fontes)) {
      const campo = f.campos.find((c) => c.tipo === 'texto' && !c.interno);
      if (!campo) continue;
      const d = agrupado(fonte, { campo: campo.id });
      for (const tipo of TIPOS_DE_GRAFICO) {
        if (!colunasDoGrafico(d, existe, tipo).length) continue;
        const com = fazer(d, trocarGrafico(d, existe, tipo));
        expect([fonte, tipo, problemas(com)]).toEqual([fonte, tipo, []]);
        expect(com.grafico.tipo).toBe(tipo);
      }
    }
  });
  it('várias colunas no mesmo gráfico: só da mesma medida, e só com um grupo', () => {
    const d = agrupado('patrimonio.abastecimentos', { campo: 'bem' });
    const ids = colunasDoGrafico(d, existe, 'colunas').map((c) => c.value);
    expect(ids.length).toBeGreaterThan(1);
    expect(colunasDoGrafico(d, existe, 'colunas', ids[0]).map((c) => c.value)).toEqual([ids[0]]);
    expect(umaCorPorColuna(d, existe, 'colunas')).toBe(true);
    expect(umaCorPorColuna(d, existe, 'pizza')).toBe(false);
    expect(umaCorPorColuna(agrupado('patrimonio.abastecimentos', { campo: 'bem' }, { campo: 'local' }), existe, 'colunas')).toBe(false);
    expect(desenharColunas(d, existe, 'colunas', ids)).toEqual([{ op: 'definir_grafico', grafico: { tipo: 'colunas', colunas: [ids[0]] } }]);
    expect(desenharColunas(d, existe, 'colunas', [])).toEqual([]);
  });
  it('o relatório mudou: o gráfico se ajusta em vez de travar a gravação', () => {
    const base = agrupado('patrimonio.abastecimentos', { campo: 'bem' });
    const [primeira] = colunasDoGrafico(base, existe, 'colunas').map((c) => c.value);
    const outra = { id: 'outra', conta: 'media', campo: base.colunas.find((c) => c.id === primeira).campo };
    const dois = fazer(base, [{ op: 'definir_colunas', colunas: [...base.colunas, outra] }, { op: 'definir_grafico', grafico: { tipo: 'colunas', colunas: [primeira, 'outra'] } }]);
    expect([problemas(dois), acertarGrafico(dois, existe)]).toEqual([[], []]);
    const mais = fazer(dois, agruparPor(dois, existe, [{ campo: 'bem' }, { campo: 'local' }]));
    expect(problemas(mais).length).toBe(1);
    const pronto = fazer(mais, acertarGrafico(mais, existe));
    expect([problemas(pronto), pronto.grafico.colunas]).toEqual([[], [primeira]]);
    const media = fazer(base, [{ op: 'definir_colunas', colunas: [{ ...outra, id: primeira }] }, { op: 'definir_grafico', grafico: { tipo: 'pizza', colunas: [primeira] } }]);
    expect(problemas(media).length).toBe(1);
    expect(fazer(media, acertarGrafico(media, existe)).grafico ?? null).toBe(null);
  });
  it('os prontos com gráfico abrem', () => {
    const com = PRONTOS.map((p) => documentoPronto(p.id)).filter((d) => d.grafico);
    expect(com.length).toBeGreaterThan(1);
    for (const d of com) expect([d.nome, problemas(d)]).toEqual([d.nome, []]);
  });
});

const COLUNAS = [{ id: 'bem', nome: 'Máquina', tipo: 'texto', grupo: true }, { id: 'quem', nome: 'Quem', tipo: 'texto', grupo: true }, { id: 'custo', nome: 'Custo', tipo: 'decimal', casas: 2, grandeza: 'dinheiro' }];
const grafico = (o = {}) => ({ tipo: 'colunas', eixo: 'bem', separa: null, series: [{ id: 'custo', nome: 'Custo', coluna: 'custo' }], pontos: [{ valor: 'TP-02', valores: { custo: '7564.00' } }, { valor: 'TP-05', valores: { custo: '-120.50' } }], empilha: false, unidade: 'BRL', fora: 0, motivo: null, ...o });
const desenhar = (g) => { render(<GraficoDoRelatorio grafico={/** @type {any} */ (g)} colunas={/** @type {any} */ (COLUNAS)} />); return screen.getByTestId('relatorio-grafico'); };

describe('o desenho', () => {
  it('as marcas do eixo cobrem os valores, passam pelo zero e são redondas', () => {
    expect(marcasDoEixo([0, 7564])).toEqual([0, 2000, 4000, 6000, 8000]);
    expect(marcasDoEixo([-120, 300])[0]).toBeLessThanOrEqual(-120);
    expect(marcasDoEixo([-120, 300])).toContain(0);
    expect(marcasDoEixo([0, 0.3]).at(-1)).toBeGreaterThanOrEqual(0.3);
    expect(marcasDoEixo([]).length).toBeGreaterThan(1);
    for (const m of [1, 10, 999, 1000, 1001, 123456789]) { const r = marcasDoEixo([m]); expect([r[0], r.at(-1) >= m, r.length <= 6]).toEqual([0, true, true]); }
    expect(texto({ textContent: marcaNaTela(12000) })).toBe('12 mil');
  });
  it('o resultado novo com menos pontos não derruba a tela com um ponto marcado', async () => {
    const com = (g) => <GraficoDoRelatorio grafico={/** @type {any} */ (g)} colunas={/** @type {any} */ (COLUNAS)} />;
    const { rerender } = render(com(grafico()));
    const svg = within(screen.getByTestId('relatorio-grafico')).getByRole('img');
    for (let n = 0; n < 2; n += 1) await act(async () => { fireEvent.keyDown(svg, { key: 'ArrowRight' }); });
    expect(texto(screen.getByRole('status'))).toContain('TP-05');
    rerender(com(grafico({ pontos: grafico().pontos.slice(0, 1) })));
    expect(screen.getByTestId('relatorio-grafico')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('colunas: um valor em cada ponta, e o ponto tocado diz o valor inteiro; as setas andam pelos pontos', async () => {
    const el = desenhar(grafico());
    expect(within(el).getByText('Custo por máquina')).toBeInTheDocument();
    expect(el.querySelectorAll('path').length).toBe(2);
    expect(screen.queryByTestId('grafico-legenda')).toBeNull();
    const svg = within(el).getByRole('img');
    await act(async () => { fireEvent.keyDown(svg, { key: 'ArrowRight' }); });
    expect(texto(within(el).getByRole('status'))).toBe('TP-02R$ 7.564,00');
    await act(async () => { fireEvent.keyDown(svg, { key: 'ArrowRight' }); });
    expect(texto(within(el).getByRole('status'))).toBe('TP-05-R$ 120,50');
    await act(async () => { fireEvent.keyDown(svg, { key: 'Escape' }); });
    expect(within(el).queryByRole('status')).toBeNull();
  });
  it('duas séries ou mais têm legenda; "Outros" é cinza', () => {
    const g = grafico({ separa: 'quem', empilha: true, series: [{ id: '"A"', nome: 'A', coluna: 'custo' }, { id: OUTROS, nome: OUTROS, coluna: 'custo' }], pontos: [{ valor: 'TP-02', valores: { '"A"': '1', [OUTROS]: '2' } }] });
    const el = desenhar(g);
    expect(texto(screen.getByTestId('grafico-legenda'))).toBe('AOutros');
    expect(seriesNaTela(/** @type {any} */ (g), /** @type {any} */ (COLUNAS)).map((s) => s.cor)).toEqual(['1', 'outros']);
    expect(el.querySelectorAll('svg rect').length + el.querySelectorAll('svg path').length).toBe(2);
  });
  it('linha: onde não há valor, o traço para, e o ponto sozinho aparece', () => {
    const el = desenhar(grafico({ tipo: 'linha', pontos: ['1', '2', null, '4', null].map((custo, i) => ({ valor: `M${i}`, valores: { custo } })) }));
    const traco = /** @type {any} */ (el.querySelector('.mk-graf__linha')).getAttribute('d');
    expect((traco.match(/M/g) ?? []).length).toBe(2);
    expect(el.querySelectorAll('circle').length).toBe(1);
  });
  it('barras: o nome e o valor escritos', () => {
    const el = desenhar(grafico({ tipo: 'barras' }));
    expect(within(el).getAllByRole('listitem').map(texto)).toEqual(['TP-02R$ 7.564,00', 'TP-05-R$ 120,50']);
  });
  it('pizza: a parte de cada fatia ao lado; uma fatia só é o anel inteiro', () => {
    const el = desenhar(grafico({ tipo: 'pizza', pontos: [{ valor: 'TP-02', valores: { custo: '75' } }, { valor: OUTROS, valores: { custo: '25' } }] }));
    expect(within(el).getAllByRole('listitem').map(texto)).toEqual(['TP-02R$ 75,00 · 75,0%', 'OutrosR$ 25,00 · 25,0%']);
    cleanup();
    expect(desenhar(grafico({ tipo: 'pizza', pontos: [{ valor: 'TP-02', valores: { custo: '75' } }] })).querySelectorAll('circle.mk-graf__anel').length).toBe(1);
    // O contorno claro que separa as fatias não pode cobrir a cor do anel: no estilo, quem pinta o círculo é só o do ponto da linha.
    const estilo = readFileSync('src/styles/mak-relatorios.css', 'utf8');
    expect(estilo.match(/\.mk-graf circle(?!:not\(\.mk-graf__anel\))/)).toBeNull();
  });
  it('quando não dá para desenhar, diz por quê; e diz quantos ficaram de fora', () => {
    expect(texto(desenhar(grafico({ series: [], pontos: [], motivo: 'UNIDADES_MISTURADAS' })))).toMatch(/unidades ou moedas diferentes/);
    cleanup();
    expect(texto(desenhar(grafico({ fora: 3 })))).toMatch(/3 grupos não couberam/);
  });
  it('o mês sai curto, e o vazio tem nome', () => {
    expect(texto({ textContent: nomeDoPonto(/** @type {any} */ ({ id: 'd', nome: 'Data', tipo: 'data', por: 'mes' }), '2026-12') })).toBe('dez/26');
    expect(nomeDoPonto(/** @type {any} */ (COLUNAS[0]), null)).toBe('Não informado');
  });
});

describe('o que acontece num módulo criado', () => {
  it('vira uma frase com o nome do módulo; fato desconhecido usa a do servidor', () => {
    expect(nomeDoFato('studio.x.criado', { nome: 'Saídas: novo registro', passo: 'criado', de: 'Saídas' })).toBe('Saídas: quando nascer um registro');
    expect(nomeDoFato('studio.x.mudou.c', { nome: 'Saídas: mudou Etapa', passo: 'mudou', campo: 'Etapa', de: 'Saídas' })).toBe('Saídas: quando mudar Etapa');
    expect(nomeDoFato('studio.x.novo', { nome: 'Saídas: algo novo.', passo: 'novo', de: 'Saídas' })).toBe('Saídas: algo novo');
  });
});
