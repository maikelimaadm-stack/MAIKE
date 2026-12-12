/**
 * D-PROD-567 — correções de configuração do Financeiro e do Patrimônio (auditoria 05):
 *  - parcela vencida (vencimento antes de hoje da fazenda, em aberto) é "Vencido";
 *  - total de Abastecimentos vem do servidor (todos os confirmados com os filtros);
 *  - campo de dinheiro aceita vírgula ou ponto como decimal, sem errar milhar;
 *  - datas de aquisição/garantia com limite;
 *  - leitura do medidor menor que a última é recusada antes da Revisão.
 */
import { describe, it, expect } from 'vitest';
import { lerNumeroLocal } from '@/lib/dinheiroDecimal';
import { lancamentoVencido, situacaoNaLista, tituloVencido } from '@/components/financeiroGestao/lancamentoModelo';
import { valorDoCampoLancamento } from '@/components/financeiroGestao/TabelaLancamentos';
import { erroDaLeituraAbaixoDaVigente, totaisDaListagem, validarFormulario } from '@/lib/abastecimentoRegras';
import { estadoInicialDoBem, validarBem } from '@/components/patrimonio/bemFormulario';

const HOJE = '2026-12-12';

describe('item 5 — parcela vencida', () => {
  it('título Aberto/Parcial com vencimento antes de hoje é vencido; hoje ainda não', () => {
    expect(tituloVencido({ status: 'ABERTO', vencimento: '2026-12-11' }, HOJE)).toBe(true);
    expect(tituloVencido({ status: 'PARCIAL', vencimento: '2026-01-01' }, HOJE)).toBe(true);
    expect(tituloVencido({ status: 'ABERTO', vencimento: HOJE }, HOJE)).toBe(false);
    expect(tituloVencido({ status: 'QUITADO', vencimento: '2026-01-01' }, HOJE)).toBe(false);
    expect(tituloVencido({ status: 'ABERTO', vencimento: '2026-01-01' }, '')).toBe(false);
  });

  it('lista: confirmado com saldo e próximo vencimento passado mostra "Vencido"', () => {
    const linha = { status: 'CONFIRMADO', saldo_aberto: '150.00', proximo_vencimento: '2026-12-01' };
    expect(lancamentoVencido(linha, HOJE)).toBe(true);
    expect(situacaoNaLista(linha, HOJE)).toBe('VENCIDO');
    expect(valorDoCampoLancamento('pt-BR', HOJE)(linha, 'status')).toBe('Vencido');
    // Sem saldo, sem hoje, em dia, ou excluído: segue a situação do servidor.
    expect(situacaoNaLista({ ...linha, saldo_aberto: '0.00' }, HOJE)).toBe('CONFIRMADO');
    expect(situacaoNaLista({ ...linha, proximo_vencimento: HOJE }, HOJE)).toBe('CONFIRMADO');
    expect(valorDoCampoLancamento('pt-BR')(linha, 'status')).toBe('Confirmado');
    expect(situacaoNaLista({ ...linha, excluido_em: '2026-12-02T10:00:00Z' }, HOJE)).toBe('EXCLUIDO');
  });
});

describe('item 6 — totais de abastecimentos do servidor', () => {
  it('aceita o formato do servidor (L antes de KG) e recusa o resto', () => {
    expect(totaisDaListagem({ quantidade: 3, totais: [{ unidade: 'KG', total: '5.0000' }, { unidade: 'L', total: '120.5000' }] })).toEqual({
      quantidade: 3,
      totais: [
        { unidade: 'L', total: '120.5000' },
        { unidade: 'KG', total: '5.0000' },
      ],
    });
    expect(totaisDaListagem({ quantidade: 0, totais: [] })).toEqual({ quantidade: 0, totais: [] });
    expect(totaisDaListagem(null)).toBeNull();
    expect(totaisDaListagem({ quantidade: 1.5, totais: [] })).toBeNull();
    expect(totaisDaListagem({ quantidade: 1, totais: [{ unidade: 'L', total: '1e3' }] })).toBeNull();
  });
});

describe('item 7 — vírgula ou ponto como decimal, qualquer perfil', () => {
  it.each([
    ['pt-BR', '12.5', 2, '12.5'],
    ['pt-BR', '1.50', 2, '1.5'],
    ['en-US', '12,5', 2, '12.5'],
    ['en-US', '0,05', 2, '0.05'],
    ['pt-BR', '1.2345', 4, '1.2345'],
    ['de-DE', '10.5', 2, '10.5'],
  ])('%s: "%s" → %s', (locale, texto, casas, esperado) => {
    expect(lerNumeroLocal(texto, locale, { casas, inteiros: 14 })).toEqual({ ok: true, valor: esperado });
  });

  it('três dígitos depois do sinal seguem o milhar do perfil (nunca viram decimal)', () => {
    expect(lerNumeroLocal('1.234', 'pt-BR', { casas: 2 })).toEqual({ ok: true, valor: '1234' });
    expect(lerNumeroLocal('1,234', 'en-US', { casas: 2 })).toEqual({ ok: true, valor: '1234' });
    expect(lerNumeroLocal('1.234', 'pt-BR', { casas: 4 })).toEqual({ ok: true, valor: '1234' });
  });

  it('o separador do perfil continua valendo; ambíguo ou misturado é recusado', () => {
    expect(lerNumeroLocal('1.234,56', 'pt-BR', { casas: 2 })).toEqual({ ok: true, valor: '1234.56' });
    expect(lerNumeroLocal('1,234.56', 'en-US', { casas: 2 })).toEqual({ ok: true, valor: '1234.56' });
    expect(lerNumeroLocal('1.2.3', 'pt-BR', { casas: 2 }).ok).toBe(false);
    expect(lerNumeroLocal('1,234.56', 'pt-BR', { casas: 2 }).ok).toBe(false);
    expect(lerNumeroLocal('1.2345', 'pt-BR', { casas: 2 }).ok).toBe(false);
    expect(lerNumeroLocal('5.5', 'ja-JP', { casas: 0 }).ok).toBe(false);
  });
});

describe('item 9 — datas do bem com limite', () => {
  const ctx = { editando: false, medidorOriginal: null, hoje: HOJE };
  const base = () => ({ ...estadoInicialDoBem(null), nome: 'Bem' });

  it('aquisição futura é recusada; hoje vale', () => {
    const e = base();
    e.aquisicao = { ...e.aquisicao, data_aquisicao: '2026-12-13' };
    expect(validarBem(e, ctx)['aquisicao.data_aquisicao']).toBe('Não pode ser futura');
    e.aquisicao = { ...e.aquisicao, data_aquisicao: HOJE };
    expect(validarBem(e, ctx)['aquisicao.data_aquisicao']).toBeUndefined();
  });

  it('garantia antes da aquisição é recusada', () => {
    const e = base();
    e.aquisicao = { ...e.aquisicao, data_aquisicao: '2026-06-10', garantia_ate: '2026-06-09' };
    expect(validarBem(e, ctx)['aquisicao.garantia_ate']).toBe('Garantia antes da aquisição');
    e.aquisicao = { ...e.aquisicao, garantia_ate: '2026-06-10' };
    expect(validarBem(e, ctx)['aquisicao.garantia_ate']).toBeUndefined();
  });
});

describe('item 10 — leitura do medidor menor que a última', () => {
  const vigente = { leitura: '1200.0000', data: '2026-12-01', origem: 'CADASTRO' };
  const form = (medidor_leitura, data_operacional = '2026-12-10') => ({ medidor_leitura, data_operacional });

  it('menor que a última, no mesmo dia ou depois: mensagem com a leitura e a data', () => {
    expect(erroDaLeituraAbaixoDaVigente(form('1199,5'), vigente, 'h')).toBe('Menor que a última leitura (1.200 h em 01/12/2026).');
    expect(erroDaLeituraAbaixoDaVigente(form('1100', '2026-12-01'), vigente, 'h')).toMatch(/^Menor que a última leitura/);
  });

  it('igual ou maior, dia anterior à última, ou sem última leitura: o servidor decide', () => {
    expect(erroDaLeituraAbaixoDaVigente(form('1200'), vigente, 'h')).toBeNull();
    expect(erroDaLeituraAbaixoDaVigente(form('1300'), vigente, 'h')).toBeNull();
    expect(erroDaLeituraAbaixoDaVigente(form('1100', '2026-11-30'), vigente, 'h')).toBeNull();
    expect(erroDaLeituraAbaixoDaVigente(form('1100'), null, 'h')).toBeNull();
    expect(erroDaLeituraAbaixoDaVigente(form('abc'), vigente, 'h')).toBeNull();
  });

  it('validarFormulario recusa a leitura menor quando recebe a última leitura', () => {
    const f = {
      bem: { id: 'b1', medidor: { tipo: 'HORIMETRO' } },
      data_operacional: '2026-12-10',
      quantidade: '',
      medidor_leitura: '1000',
    };
    expect(validarFormulario(f, { hoje: HOJE, leituraVigente: vigente, unidadeMedidor: 'h' }).erros.medidor_leitura).toBe(
      'Menor que a última leitura (1.200 h em 01/12/2026).',
    );
    expect(validarFormulario(f, { hoje: HOJE }).erros.medidor_leitura).toBeUndefined();
  });
});
