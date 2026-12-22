/**
 * D-PROD-568 — visual do Financeiro e do Patrimônio (auditoria 05, itens visuais):
 *  - item 1: datas da baixa e da validade do lote no seletor de data padrão (dd/mm/aaaa), validade passada avisa;
 *  - item 2: janelas do Financeiro na janela padrão do motor (`B1Janela`); bloqueio no aviso do sistema (`avisar()`);
 *    o ✕ do `ui/dialog` lido como "Fechar";
 *  - item 3: "Natureza pai" no seletor paginado comum (sem o painel próprio);
 *  - itens 11 e 12: colunas padrão das tabelas cabem no iPad (≤ 660 px) e o selo não quebra;
 *  - item 13: alvos de toque de 44 pt no Patrimônio;
 *  - item 14: "Salvar alterações" do corpo some no celular;
 *  - item 15: Estado do Parceiro pela lista de UFs e Observações em texto longo.
 */
import React from 'react';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within, act, cleanup, fireEvent } from '@testing-library/react';
import { DialogoLiquidacao, avisarBloqueio } from '@/components/financeiroGestao/DialogosLancamento';
import LotesDaConfirmacao from '@/components/financeiroGestao/LotesDaConfirmacao';
import MaikeAvisosHost from '@/components/common/MaikeAvisosHost';
import FormularioParceiro from '@/components/gestao/FormularioParceiro';
import { FiltroOpcoes } from '@/components/patrimonio/PatrimonioFormParts';
import { LANCAMENTOS_STORAGE_KEY, LANCAMENTOS_TABELA_ESTREITA_KEY, LANCAMENTOS_TABELA_KEY, colunasEstreitas } from '@/components/financeiroGestao/TabelaLancamentos';
import { NATUREZAS_COLUNAS, NATUREZAS_STORAGE_KEY } from '@/components/gestao/TabelaNaturezas';
import { CENTROS_COLUNAS } from '@/components/gestao/TabelaCentros';
import { BENS_COLUNAS } from '@/components/patrimonio/TabelaBens';
import { PARCEIROS_COLUNAS, PARCEIROS_STORAGE_KEY } from '@/components/gestao/TabelaParceiros';
import { Selo } from '@/components/financeiroGestao/SeloLancamento';
import { semTraducao } from './helpers/semTraducao';

const ler = (arquivo) => semTraducao(readFileSync(arquivo, 'utf8'));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('item 1 e 2 — Registrar pagamento', () => {
  const perfil = { locale: 'pt-BR', moeda: 'BRL', moeda_casas: 2, metodos_permitidos: ['PIX', 'DINHEIRO'] };
  const titulo = { id: 't1', numero_parcela: 1, total_parcelas: 2, vencimento: '2026-12-01', saldo: '100.00', liquidacoes: [] };

  it('abre na janela padrão do motor, com a data em dd/mm/aaaa e o valor no campo de número', () => {
    render(
      <DialogoLiquidacao aberto titulo={titulo} registro={{ direcao: 'PAGAR', moeda: 'BRL', moeda_casas: 2 }} perfil={perfil} hoje="2026-12-12" fusoConfigurado onFechar={() => {}} onRegistrar={async () => {}} onConsultar={() => {}} />,
    );
    const janela = screen.getByTestId('dialogo-liquidacao');
    expect(janela.querySelector('.b1-janela')).toBeTruthy();
    expect(within(janela).getByTestId('liquidacao-data')).toHaveValue('12/12/2026');
    expect(within(janela).getByTestId('liquidacao-data').getAttribute('type')).toBe('text');
    expect(within(janela).getByTestId('liquidacao-valor')).toHaveValue('100,00');
    expect(janela.querySelector('input[type="date"]')).toBeNull();
    fireEvent.change(within(janela).getByTestId('liquidacao-valor'), { target: { value: '100,01' } });
    expect(within(janela).getByText(/Maior que o saldo/)).toBeTruthy();
  });
});

describe('item 1 — validade do lote na confirmação', () => {
  const efeitos = [{ item_ordem: 1, controla_lote: true, controla_validade: true, produto_nome: 'RAÇÃO', kg: '10', local_nome: 'GALPÃO' }];

  it('mostra dd/mm/aaaa no seletor padrão e avisa quando a validade já passou', () => {
    const onMudar = vi.fn();
    const { rerender } = render(<LotesDaConfirmacao empresaId="emp-1" direcao="PAGAR" efeitos={efeitos} estado={{ 1: { validade: '2027-03-31' } }} onMudar={onMudar} hoje="2026-12-12" />);
    expect(screen.getByTestId('confirmacao-lote-1-validade')).toHaveValue('31/03/2027');
    expect(screen.queryByTestId('confirmacao-lote-1-validade-vencida')).toBeNull();
    fireEvent.change(screen.getByTestId('confirmacao-lote-1-validade'), { target: { value: '2026-01-10' } });
    expect(onMudar).toHaveBeenCalledWith(1, { validade: '2026-01-10' });
    rerender(<LotesDaConfirmacao empresaId="emp-1" direcao="PAGAR" efeitos={efeitos} estado={{ 1: { validade: '2026-01-10' } }} onMudar={onMudar} hoje="2026-12-12" />);
    expect(screen.getByTestId('confirmacao-lote-1-validade-vencida')).toHaveTextContent('Esta validade já passou.');
  });
});

describe('item 2 — bloqueio no aviso do sistema e o ✕ do ui/dialog', () => {
  it('avisarBloqueio mostra título, descrição, um motivo por linha e o rodapé, com "Entendi"', async () => {
    render(<MaikeAvisosHost />);
    let fim;
    await act(async () => {
      fim = avisarBloqueio({ titulo: 'Exclusão bloqueada', descricao: 'O lançamento nº 7 não pode ser excluído agora.', motivos: [], rodape: 'Use Duplicar.' });
    });
    const aviso = await screen.findByRole('alertdialog');
    expect(aviso).toHaveTextContent('Exclusão bloqueada');
    expect(aviso).toHaveTextContent('• O servidor não liberou esta ação agora.');
    expect(aviso).toHaveTextContent('Use Duplicar.');
    expect(within(aviso).queryByRole('button', { name: 'Cancelar' })).toBeNull();
    await act(async () => {
      fireEvent.click(within(aviso).getByRole('button', { name: 'Entendi' }));
      await fim;
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('o Financeiro não usa mais a caixa centrada da web; o ✕ do ui/dialog é "Fechar"', () => {
    for (const arquivo of ['src/components/financeiroGestao/DialogosLancamento.jsx', 'src/components/financeiroGestao/LancamentosFinanceirosTela.jsx']) {
      expect(ler(arquivo)).not.toMatch(/components\/ui\/dialog/);
      expect(ler(arquivo)).not.toMatch(/DialogoMotivos/);
    }
    expect(ler('src/components/ui/dialog.jsx')).toMatch(/sr-only">Fechar</);
    expect(ler('src/components/ui/dialog.jsx')).not.toMatch(/>Close</);
  });
});

describe('item 3 — Natureza pai', () => {
  it('usa o seletor paginado comum (lista do sistema no iPhone); o painel próprio saiu', () => {
    expect(existsSync('src/components/gestao/SeletorPaiNatureza.jsx')).toBe(false);
    const form = ler('src/components/gestao/FormularioNatureza.jsx');
    expect(form).toMatch(/<SeletorPaginadoGestao[\s\S]*testId="seletor-pai-natureza"[\s\S]*permitirLimpar/);
    expect(form).toMatch(/listarOpcoesPaiNatureza\(empresaId/);
  });
});

describe('itens 11 e 12 — tabelas no iPad', () => {
  const soma = (colunas) => colunas.filter((c) => c.default !== false).reduce((t, c) => t + c.width, 0);

  it.each([
    // D-PROD-727: até 1023 px a tabela abre com as colunas estreitas; as do computador são mais largas.
    ['Lançamentos', colunasEstreitas(false)],
    ['Naturezas', NATUREZAS_COLUNAS],
    ['Centros', CENTROS_COLUNAS],
    ['Bens', BENS_COLUNAS],
    ['Parceiros', PARCEIROS_COLUNAS],
  ])('%s: as colunas padrão somam no máximo 660 px', (_nome, colunas) => {
    expect(soma(colunas)).toBeLessThanOrEqual(660);
    expect(colunas.filter((c) => c.default !== false).length).toBeGreaterThanOrEqual(3);
  });

  it('as chaves das colunas subiram de versão (a preferência larga antiga não volta)', () => {
    expect(LANCAMENTOS_STORAGE_KEY).toBe('colunas_lancamentos_financeiros_v2');
    expect([LANCAMENTOS_TABELA_KEY, LANCAMENTOS_TABELA_ESTREITA_KEY]).toEqual(['colunas_lancamentos_financeiros_v3', 'colunas_lancamentos_financeiros_v3_estreita']);
    expect(NATUREZAS_STORAGE_KEY).toBe('colunas_naturezas_financeiras_v2');
    expect(PARCEIROS_STORAGE_KEY).toBe('colunas_parceiros_v2');
    expect(ler('src/components/gestao/CentrosCadastroTela.jsx')).toMatch(/colunas_centros_custo_v2[\s\S]*colunas_centros_resultado_v2/);
    expect(ler('src/components/patrimonio/TabelaBens.jsx')).toMatch(/colunas_bens_patrimoniais_v2/);
  });

  it('o selo da Situação não quebra linha', () => {
    render(<Selo status="SUBSTITUIDO" rotulo="Substituído" testId="selo" />);
    expect(screen.getByTestId('selo').className).toMatch(/whitespace-nowrap/);
  });
});

describe('item 13 — alvos de toque de 44 pt', () => {
  it('o filtro em pílula ganha 44 px no toque', () => {
    const { container } = render(<FiltroOpcoes rotulo="Filtrar por tipo de bem" value="" onChange={() => {}} opcoes={[{ value: '', label: 'Todos' }]} />);
    expect(container.firstElementChild?.className).toMatch(/\[@media\(pointer:coarse\)\]:h-11/);
  });

  it('tanques e o aviso de tipo existente: 44 px no toque; o ✕ do Produto tem área de 44 px', () => {
    const tanques = ler('src/components/patrimonio/TanquesBem.jsx');
    expect(tanques).toMatch(/px-3 text-xs font-medium \[@media\(pointer:coarse\)\]:min-h-11/);
    expect(tanques).toMatch(/h-8 w-8[^"]*\[@media\(pointer:coarse\)\]:h-11 \[@media\(pointer:coarse\)\]:w-11/);
    expect(tanques).toMatch(/relative inline-flex h-6 w-6[^"]*after:-inset-2\.5/);
    expect(ler('src/components/patrimonio/FormularioBem.jsx')).toMatch(/\[@media\(pointer:coarse\)\]:min-h-11/);
  });
});

describe('item 14 — "Salvar alterações" repetido', () => {
  it('no celular o botão do corpo some (Salvar fica só no topo)', () => {
    expect(ler('src/components/financeiroGestao/FormularioLancamento.jsx')).toMatch(/\{!celular \? \(\s*<div className="mt-2 flex flex-wrap gap-2">\s*<button\s+type="submit"[\s\S]*?botao-salvar-correcao/);
  });
});

describe('item 15 — Parceiro: Estado e Observações', () => {
  const parceiro = { id: 'pa-1', tipo_pessoa: 'Jurídica', nome: 'AGRO', papeis: ['fornecedor'], estado: 'MG', observacoes: 'linha 1' };

  it('Estado é escolha da lista de UFs e Observações é texto longo', () => {
    render(<FormularioParceiro initialData={parceiro} hoje="2026-12-12" onSubmit={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: /Endereço/ }));
    expect(screen.getByRole('combobox', { name: 'Estado' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Estado' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: /Observações/ }));
    const obs = screen.getByDisplayValue('linha 1');
    expect(obs.tagName).toBe('TEXTAREA');
  });
});
