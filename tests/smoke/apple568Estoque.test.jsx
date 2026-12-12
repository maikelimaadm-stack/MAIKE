/**
 * D-PROD-568 — correções VISUAIS do Estoque (auditoria do iPhone, relatório 04), iguais na web, no Android e no iPhone:
 *  2. a lista em cartões deixa folga no fim do tamanho real dos botões flutuantes (nada fica coberto);
 *  8. janela em tela cheia respeita a área segura (barra de status e indicador de início);
 *  9. no celular o "Novo movimento" não repete Cancelar/Lançar no rodapé (ficam na barra de cima);
 * 10. diálogos web trocados pela janela do sistema (B1Janela);
 * 11. o período do filtro usa o seletor de data padrão (B1DatePicker);
 * 12. Categorias: recuo nos cartões, alvo de 44 pt no abrir/fechar, cores pelos tokens;
 * 17. Motivos: voltar só ícone à esquerda; Renomear/Desativar no ⚡ da linha;
 * 18. Documentos em cartões: os produtos abrem numa lista agrupada;
 * 19. abas do Estoque e tipo do movimento no controle segmentado padrão; lotes em lista agrupada.
 */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AbasEstoque from '@/components/estoque/AbasEstoque';
import { EscolhaSegmentada } from '@/components/financeiroGestao/CamposLancamento';
import { CartaoDoDocumento } from '@/components/estoque/TabelaDocumentosEstoque';
import CadastroMotivosEstoque from '@/components/estoque/CadastroMotivosEstoque';
import JanelaExcluirTransferenciaGrupo from '@/components/estoque/JanelaExcluirTransferenciaGrupo';

const ler = (arquivo) => fs.readFileSync(path.resolve(process.cwd(), arquivo), 'utf8');
const comConsulta = (no) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{no}</QueryClientProvider>);

afterEach(() => cleanup());

describe('item 2 — folga no fim da lista do tamanho dos botões flutuantes', () => {
  it('a pilha mede a própria altura e a lista em cartões usa essa medida', () => {
    const dial = ler('src/components/cadastro/base1/CadastroMobileDial.jsx');
    expect(dial).toMatch(/--mk-altura-da-pilha/);
    expect(dial).toMatch(/getBoundingClientRect/);
    const css = ler('src/styles/base1-design-ajustes.css');
    expect(css).toMatch(/padding-bottom:\s*calc\(var\(--mk-altura-da-pilha, 68px\) \+ 28px\)/);
  });
});

describe('item 8 — tela cheia respeita a área segura', () => {
  it('cabeçalho, rodapé e corpo final somam os recuos do aparelho', () => {
    const css = ler('src/styles/base1-design-ajustes.css');
    expect(css).toMatch(/b1-janela--tela-cheia \.mdl-h:not\(#mk-a\)\s*\{[^}]*env\(safe-area-inset-top/);
    expect(css).toMatch(/b1-janela--tela-cheia \.mdl-f:not\(#mk-a\)\s*\{[^}]*env\(safe-area-inset-bottom/);
    expect(css).toMatch(/b1-janela__corpo:last-child:not\(#mk-a\)\s*\{[^}]*env\(safe-area-inset-bottom/);
  });
});

describe('item 9 — sem Cancelar/Lançar repetidos no rodapé do celular', () => {
  it('o rodapé some no celular (a barra de cima já tem ✕ e ✓)', () => {
    expect(ler('src/components/estoque/TelaNovoMovimentoEstoque.jsx')).toMatch(/const rodape = modoMotivos \|\| celular \? null :/);
  });
});

describe('item 10 — janela do sistema no lugar do diálogo web', () => {
  it('as janelas do Estoque e de Produtos não usam mais o diálogo web', () => {
    for (const arquivo of [
      'src/components/estoque/JanelaExcluirTransferenciaGrupo.jsx',
      'src/components/mapa/deposito/CancelarTransferenciaDeposito.jsx',
      'src/pages/Produtos.jsx',
      'src/components/produtos/FichaProduto.jsx',
    ]) {
      const fonte = ler(arquivo);
      expect(fonte, arquivo).not.toMatch(/@\/components\/ui\/dialog/);
      expect(fonte, arquivo).toMatch(/B1Janela/);
    }
  });

  it('excluir a transferência de vários produtos mostra cada produto com a quantidade', () => {
    render(
      <JanelaExcluirTransferenciaGrupo
        documento={{
          numero: 12,
          transferencia_grupo_id: 'g1',
          local_origem: 'Galpão 1',
          local_destino: 'Galpão 2',
          itens: [
            { id: 'i1', produto_nome: 'Ureia', quantidade: '10', unidade: 'SC', tipo: 'Transferência' },
            { id: 'i2', produto_nome: 'Sal mineral', quantidade: '5', unidade: 'KG', tipo: 'Transferência' },
          ],
        }}
        empresaId="emp-1"
        onFechar={() => {}}
        onExcluido={() => {}}
      />,
    );
    const janela = screen.getByRole('dialog');
    expect(within(janela).getByText('Excluir transferência nº 12')).toBeTruthy();
    expect(within(janela).getByText('Ureia')).toBeTruthy();
    expect(within(janela).getByText('Sal mineral')).toBeTruthy();
    expect(within(janela).getByTestId('transferencia-grupo-confirmar').className).toMatch(/min-h-11/);
  });
});

describe('item 11 — período com o seletor de data padrão', () => {
  it('a janela do período usa o B1DatePicker e o foco segue o token do acento', () => {
    expect(ler('src/components/cadastro/base1/FiltrosRapidos.jsx')).toMatch(/<B1DatePicker[\s\S]*?className="b1-fr-periodo__in"/);
    const css = ler('src/styles/cadastro-base1.css');
    expect(css).toMatch(/\.b1-fr-periodo__in:focus-within[^{]*\{[^}]*var\(--ds-acento\)/);
  });
});

describe('item 12 — Categorias: recuo nos cartões e alvo de 44 pt', () => {
  it('os cartões recuam pelo nível e o abrir/fechar tem 44 pt', () => {
    const fonte = ler('src/components/categorias-produto/TabelaCategoriasProduto.jsx');
    expect(fonte).toMatch(/cardsBody=\{emCartoes \? corpoDoCartao : undefined\}/);
    expect(fonte).toMatch(/paddingLeft/);
    expect(fonte).toMatch(/h-11 w-11/);
    expect(fonte).not.toMatch(/text-slate-|text-gray-/);
  });
});

describe('item 17 — Motivos: voltar só ícone e ações no ⚡ da linha', () => {
  it('o voltar fica à esquerda, só com ícone, e Renomear/Desativar ficam no menu da linha', async () => {
    const onVoltar = vi.fn();
    comConsulta(
      <CadastroMotivosEstoque
        titulo="Motivos de saída"
        explicacao="Explicação"
        chave={['motivos-teste-568']}
        listar={async () => [{ id: 'm1', nome: 'Perda', ativo: true }]}
        criar={async () => ({})}
        editar={async () => ({})}
        mensagemErro={(_e, p) => p}
        rotuloVoltar="Voltar ao movimento"
        testId="motivos-teste"
        onVoltar={onVoltar}
      />,
    );
    const voltar = screen.getByTestId('motivos-voltar');
    expect(voltar.textContent?.trim()).toBe('');
    expect(voltar.getAttribute('aria-label')).toBe('Voltar ao movimento');
    fireEvent.click(voltar);
    expect(onVoltar).toHaveBeenCalled();
    expect(await screen.findByTestId('motivo-m1-acoes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Desativar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Renomear' })).toBeNull();
  });
});

describe('item 18 — Documentos em cartões: produtos numa lista agrupada', () => {
  it('o cartão mostra "Ver os N produtos" e abre a lista com a quantidade de cada um', () => {
    const documento = {
      id: 'd1',
      itens: [
        { id: 'i1', produto_nome: 'Ureia', quantidade: '10', unidade: 'SC', tipo: 'Entrada', local_destino: 'Galpão 1' },
        { id: 'i2', produto_nome: 'Sal mineral', quantidade: '5', unidade: 'KG', tipo: 'Entrada', local_destino: 'Galpão 1' },
      ],
    };
    const onAlternar = vi.fn();
    const { rerender } = render(<CartaoDoDocumento documento={documento} aberto={false} onAlternar={onAlternar} />);
    const abrir = screen.getByTestId('documento-cartao-abrir-d1');
    expect(abrir.textContent).toMatch(/Ver os 2 produtos/);
    expect(abrir.className).toMatch(/min-h-11/);
    fireEvent.click(abrir);
    expect(onAlternar).toHaveBeenCalledTimes(1);
    rerender(<CartaoDoDocumento documento={documento} aberto onAlternar={onAlternar} />);
    const lista = screen.getByTestId('documento-produtos-d1');
    expect(lista.className).toMatch(/bg-\[var\(--ds-bg\)\]/);
    expect(lista.className).toMatch(/divide-\[var\(--ds-linha\)\]/);
    expect(within(lista).getAllByTestId('documento-produto')).toHaveLength(2);
    expect(within(lista).getByText('Ureia')).toBeTruthy();
  });
});

describe('item 19 — controle segmentado padrão e lista agrupada dos lotes', () => {
  it('as abas do Estoque usam o controle segmentado padrão', () => {
    render(<AbasEstoque aba="saldo" onChange={() => {}} />);
    const lista = screen.getByRole('tablist', { name: 'Estoque' });
    expect(lista.className).toMatch(/\bds-segmentado\b/);
    expect(screen.getByRole('tab', { name: 'Saldo' }).getAttribute('aria-selected')).toBe('true');
  });

  it('o tipo do movimento usa o controle segmentado e continua rádio acessível', () => {
    const onChange = vi.fn();
    render(
      <EscolhaSegmentada
        rotulo="Tipo de movimento"
        testId="tipo"
        segmentado
        opcoes={[
          { value: 'e', label: 'Entrada' },
          { value: 't', label: 'Transferência' },
        ]}
        value="e"
        onChange={onChange}
      />,
    );
    expect(screen.getByTestId('tipo').className).toMatch(/\bds-segmentado\b/);
    expect(screen.getByRole('radio', { name: 'Entrada' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Transferência' }));
    expect(onChange).toHaveBeenCalledWith('t');
    expect(ler('src/components/estoque/TelaNovoMovimentoEstoque.jsx')).toMatch(/testId="movimento-tipo"\s+segmentado/);
  });

  it('o padrão do sistema pinta o `.ds-segmentado` (trilho cinza, escolhida em branco)', () => {
    const css = ler('src/styles/ds-padrao-sistema.css');
    expect(css).toMatch(/\.ds-segmentado\s*\n\)/);
    expect(css).toMatch(/\.ds-segmentado > button:is\(\.is-active, \[aria-checked="true"\]\)/);
  });

  it('os lotes do saldo ficam numa lista agrupada', () => {
    expect(ler('src/components/estoque/JanelaLotesSaldo.jsx')).toMatch(/divide-y divide-\[var\(--ds-linha\)\] rounded-\[var\(--ds-r-campo\)\] bg-\[var\(--ds-bg\)\]/);
  });
});
