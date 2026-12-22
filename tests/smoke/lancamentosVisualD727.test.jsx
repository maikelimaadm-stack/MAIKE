/**
 * D-PROD-727 — Lançamentos Financeiros mais fáceis de ler, com o fundo, os botões e a moldura da tabela de antes:
 *  - a tabela abre com o parceiro na frente e o em aberto no fim; no tablet e no celular, valor e vencimento logo depois dele;
 *  - o vencimento conta os dias, e só do que está em aberto;
 *  - o card mostra o valor em aberto grande e respeita os campos escolhidos;
 *  - a soma do rodapé é exata, por direção, e não mistura moedas;
 *  - o registro começa por quanto falta e pelo botão da baixa; campo vazio não aparece.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { LANCAMENTOS_CAMPOS_CARD, LANCAMENTOS_COLUNAS, colunasEstreitas, valorDoCampoLancamento } from '@/components/financeiroGestao/TabelaLancamentos';
import { CorpoDoCardLancamento, TotaisEmAberto, corDoPonto, prazoDoVencimento, somaEmAberto, valorNaColuna } from '@/components/financeiroGestao/LancamentoNaLista';
import ConsultaLancamento from '@/components/financeiroGestao/ConsultaLancamento';

afterEach(() => cleanup());

const HOJE = '2026-11-16';
const vencida = { id: 'a', numero: 101, parceiro_nome: 'AGRO', direcao: 'PAGAR', status: 'CONFIRMADO', moeda: 'BRL', moeda_casas: 2, valor_total: '1250.00', saldo_aberto: '1250.00', proximo_vencimento: '2026-11-08' };
const emDia = { ...vencida, id: 'b', numero: 102, direcao: 'RECEBER', valor_total: '30000.10', saldo_aberto: '30000.10', proximo_vencimento: '2026-12-08' };
const rascunho = { ...vencida, id: 'c', numero: 103, status: 'RASCUNHO', valor_total: '480.00', saldo_aberto: null };
const ids = (colunas) => colunas.filter((c) => c.default !== false).map((c) => c.id);

describe('a tabela', () => {
  it('computador: parceiro na frente e em aberto por último; estreita: valor e vencimento logo depois do parceiro', () => {
    expect(ids(LANCAMENTOS_COLUNAS)).toEqual(['numero', 'parceiro', 'direcao', 'proximo_vencimento', 'status', 'valor_total', 'saldo_aberto']);
    expect(ids(colunasEstreitas(true)).slice(0, 3)).toEqual(['parceiro', 'saldo_aberto', 'proximo_vencimento']);
    // As mesmas colunas nas duas formas: filtro, ordem e exportação não mudam com o aparelho.
    const todas = (colunas) => colunas.map((c) => c.id).sort();
    expect(todas(colunasEstreitas(false))).toEqual(todas(LANCAMENTOS_COLUNAS));
    expect(LANCAMENTOS_COLUNAS.every((c) => c.label && c.sortable)).toBe(true);
    // No celular as três primeiras e a caixa de marcar (36 px) cabem na tela de 390 px.
    expect(colunasEstreitas(true).slice(0, 3).reduce((n, c) => n + c.width, 36)).toBeLessThanOrEqual(366);
  });

  it('o prazo em palavras, com o dia no singular', () => {
    expect(prazoDoVencimento('2026-11-08', HOJE)).toBe('há 8 dias');
    expect(prazoDoVencimento('2026-11-15', HOJE)).toBe('há 1 dia');
    expect(prazoDoVencimento(HOJE, HOJE)).toBe('hoje');
    expect(prazoDoVencimento('2026-12-08', HOJE)).toBe('em 22 dias');
    expect(prazoDoVencimento('', HOJE)).toBe('');
  });

  it('dinheiro sem símbolo só na moeda da empresa', () => {
    expect(valorNaColuna(vencida, 'valor_total', { locale: 'pt-BR', moeda: 'BRL' })).toBe('1.250,00');
    expect(valorNaColuna({ ...vencida, moeda: 'USD' }, 'valor_total', { locale: 'pt-BR', moeda: 'BRL' })).toMatch(/US\$/);
    expect(valorNaColuna(rascunho, 'saldo_aberto', { locale: 'pt-BR', moeda: 'BRL' })).toBe('–');
  });

  it('soma do rodapé: exata, por direção, sem rascunho e sem misturar moedas', () => {
    expect(somaEmAberto([vencida, emDia, rascunho], 'BRL')).toEqual({ pagar: '1250.00', receber: '30000.10', moeda: 'BRL', casas: 2 });
    expect(somaEmAberto([vencida, { ...emDia, moeda: 'USD' }], 'BRL')).toBeNull();
    expect(somaEmAberto([rascunho], 'BRL')).toBeNull();
    render(<TotaisEmAberto linhas={[vencida, emDia]} locale="pt-BR" moeda="BRL" parcial />);
    expect(screen.getByTestId('lancamentos-totais')).toHaveTextContent(/A pagar \(carregados\)R\$\s1\.250,00A receber \(carregados\)R\$\s30\.000,10/);
  });
});

describe('o card', () => {
  const card = (item, extra = {}) =>
    render(<CorpoDoCardLancamento item={item} locale="pt-BR" hoje={HOJE} campos={LANCAMENTOS_CAMPOS_CARD} colunas={LANCAMENTOS_COLUNAS} valorDoCampo={valorDoCampoLancamento('pt-BR', HOJE)} celular={false} {...extra} />).container;

  it('vencido: valor em aberto grande, situação e o atraso', () => {
    const c = card(vencida);
    expect(c.querySelector('.lf-card__valor')).toHaveTextContent(/Em abertoR\$\s1\.250,00/);
    expect(screen.getByTestId('lancamento-situacao-a')).toHaveTextContent('Vencido');
    expect(c.querySelector('.lf-card__pe.is-vencido')).toHaveTextContent('Venceu 08/11/2026há 8 dias');
  });

  it('rascunho mostra o total, sem contar dias', () => {
    const c = card(rascunho);
    expect(c.querySelector('.lf-card__valor')).toHaveTextContent(/TotalR\$\s480,00/);
    expect(c.querySelector('.lf-card__prazo')).toBeNull();
  });

  it('campo desligado some e campo a mais entra com o rótulo', () => {
    const c = card({ ...vencida, data_emissao: '2026-11-01' }, { campos: ['saldo_aberto', 'data_emissao'] });
    expect(c.querySelector('.lf-card__pe')).toBeNull();
    expect(screen.queryByTestId('lancamento-situacao-a')).toBeNull();
    expect(c.querySelector('.b1-card__par')).toHaveTextContent('Emissão01/11/2026');
  });

  it('celular: a linha da lista do sistema, com o ponto na cor da situação', () => {
    const c = card(vencida, { celular: true });
    expect(c.querySelector('.ds-linha__detalhe')).toHaveTextContent('Venceu 08/11/2026 · há 8 dias');
    // o valor em cima e a direção embaixo, cada um no par da sua linha: o prazo usa a largura que sobra
    const [cima, baixo] = c.querySelectorAll('.lf-linha__par');
    expect(cima).toHaveTextContent(/R\$\s1\.250,00$/);
    expect(baixo).toHaveTextContent('Venceu 08/11/2026 · há 8 diasA pagar');
    expect([vencida, emDia, rascunho].map((i) => corDoPonto(i, HOJE))).toEqual(['var(--ds-erro)', 'var(--ds-acento)', 'var(--ds-texto-3)']);
  });
});

describe('o registro', () => {
  const titulo = (n, extra = {}) => ({ id: `t${n}`, numero_parcela: n, total_parcelas: 1, vencimento: '2026-11-14', valor: '250.00', valor_liquidado: '0.00', saldo: '250.00', status: 'ABERTO', liquidacoes: [], ...extra });
  const base = {
    id: 'v', numero: 105, status: 'CONFIRMADO', direcao: 'RECEBER', conteudo: 'COM_PRODUTOS', condicao: 'A_VISTA', parceiro_nome: 'COOPERATIVA', moeda: 'BRL', moeda_casas: 2,
    data_emissao: '2026-11-14', valor_bruto: '250.00', valor_desconto: '0.00', valor_acrescimo: '0.00', valor_total: '250.00', rateios: [{ ordem: 1, natureza_nome: 'VENDA', valor: '250.00' }], titulos: [titulo(1)],
  };
  const abrir = (d) =>
    render(
      <ConsultaLancamento detalhe={d} perfil={{ locale: 'pt-BR', moeda: 'BRL', moeda_casas: 2 }} fuso="America/Cuiaba" hoje={HOJE} acoes={{ liquidar: true, estornar: true, cancelar: true, excluir: true }} onLiquidar={vi.fn()} onEstornar={vi.fn()} onCancelar={vi.fn()} onExcluir={vi.fn()} />,
    );

  it('uma parcela em aberto: o topo diz tudo, e campo vazio não aparece', () => {
    abrir(base);
    expect(screen.getByTestId('status-lancamento')).toHaveTextContent('Vencido');
    const topo = screen.getByTestId('titulo-1');
    expect(topo).toHaveTextContent(/Em abertoR\$\s250,00Vencimento14\/11\/2026vencido há 2 dias/);
    expect(within(topo).getByTestId('botao-liquidar-1')).toHaveTextContent('Registrar recebimento');
    expect(screen.queryByText('Títulos a receber')).toBeNull();
    expect(screen.getByTestId('aviso-sem-conciliacao')).toBeInTheDocument();
    for (const vazio of ['Nº do documento', 'Forma preferida', 'Histórico (descrição)', 'Desconto', 'Valor bruto']) expect(screen.queryByText(vazio)).toBeNull();
  });

  it('parcelado: soma o que falta, conta o próximo vencimento, e cada parcela tem o seu botão', () => {
    abrir({
      ...base, condicao: 'PARCELADO', valor_total: '500.00', valor_bruto: '500.00',
      titulos: [titulo(2, { total_parcelas: 2, vencimento: '2027-01-07' }), titulo(1, { total_parcelas: 2, vencimento: '2026-12-08', status: 'PARCIAL', saldo: '100.00', valor_liquidado: '150.00' })],
    });
    expect(screen.getByTestId('consulta-em-aberto')).toHaveTextContent(/R\$\s350,00/);
    expect(screen.getByText('08/12/2026', { selector: '.lf-numeros__dia' })).toBeInTheDocument();
    expect(screen.getByTestId('status-lancamento')).toHaveTextContent('Confirmado');
    expect(within(screen.getByTestId('titulo-2')).getByTestId('botao-liquidar-2')).toBeInTheDocument();
    expect(within(screen.getByTestId('titulo-1')).getByTestId('botao-liquidar-1')).toBeInTheDocument();
  });

  it('quitado: sem botão, com a parcela e a situação', () => {
    abrir({ ...base, titulos: [titulo(1, { status: 'QUITADO', saldo: '0.00', valor_liquidado: '250.00' })] });
    expect(screen.getByTestId('titulo-1-status')).toHaveTextContent('Quitado');
    expect(screen.queryByTestId('botao-liquidar-1')).toBeNull();
    expect(screen.queryByTestId('consulta-em-aberto')).toBeNull();
  });
});

it('nada de fundo novo: a folha não pinta a tela nem mexe na grade do Base1', () => {
  const css = readFileSync('src/styles/lancamentos-financeiros.css', 'utf8');
  expect(css).not.toMatch(/!important/);
  expect(css).not.toMatch(/\.(mg-shell|mg-grid|cadastro-b1|mk-btn|ds-botao)/);
});
