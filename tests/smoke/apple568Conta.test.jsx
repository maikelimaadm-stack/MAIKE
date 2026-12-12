/**
 * D-PROD-568 (auditoria 07, itens visuais 16 a 23) — casca do app, conta, menu e sincronia.
 * Topo nativo com o tamanho de texto do sistema, alvos de toque de 44 px, "Sincronizar agora" à vista, telas nas
 * cores do tema e 404 sem número, "Fechar" no diálogo, textos sem gênero presumido, sem o nome interno da rota nas
 * permissões, sem a coluna "Mobile" nos usuários e abas sem permissão fora da barra.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

const RAIZ = path.resolve(__dirname, '../..');
const ler = (caminho) => readFileSync(path.join(RAIZ, caminho), 'utf8');

describe('16 — topo nativo acompanha o tamanho de texto do sistema', () => {
  const swift = ler('ios/App/App/TopoNativo.swift');
  it('título e subtítulo com a fonte preferida do sistema, sem tamanho fixo', () => {
    expect(swift).not.toMatch(/systemFont\(ofSize:/);
    expect(swift).toContain('preferredFont(forTextStyle: estilo)');
    expect(swift).toContain('TopoDoSistema.fonte(.headline');
    expect(swift).toContain('TopoDoSistema.fonte(.caption1');
  });
  it('refaz o título quando o tamanho de texto muda', () => {
    expect(swift).toContain('UIContentSizeCategory.didChangeNotification');
  });
});

describe('17 — alvos de toque de 44 px', () => {
  it('links legais do login e botões da sessão indisponível', () => {
    const login = ler('src/components/auth/NativeLoginForm.jsx');
    expect(login.match(/inline-flex min-h-\[44px\] items-center px-1/g)).toHaveLength(4);
    const sessao = ler('src/components/auth/NativeSessionUnavailable.jsx');
    expect(sessao.match(/min-h-\[44px\]/g)).toHaveLength(2);
  });
  it('"Enviar agora" e as ações da fila recebem toque em 44 px', () => {
    const css = ler('src/styles/mk-sincronia.css');
    expect(css).toMatch(/\.mk-sinc__enviar::after,\s*\.mk-sinc__acao::after\s*\{[^}]*height: 44px;/);
  });
  it('pílulas das permissões e chips das páginas legais', () => {
    expect(ler('src/components/usuarios/ConfiguracaoPermissoesTelas.jsx')).toContain('inline-flex min-h-[44px] cursor-pointer');
    expect(ler('src/pages/legais/PaginaLegal.jsx')).toContain("after:-inset-y-1.5 after:content-['']");
  });
});

describe('19 — telas nas cores do tema e 404 sem número', () => {
  it('login, sessão indisponível, preparo e abertura sem cor clara fixa', () => {
    for (const arquivo of [
      'src/components/auth/NativeSessionUnavailable.jsx',
      'src/components/offline/PreparoDoApp.jsx',
      'src/components/common/SplashScreen.jsx',
      'src/lib/PageNotFound.jsx',
    ]) {
      const fonte = ler(arquivo);
      expect(fonte, arquivo).not.toMatch(/bg-white|#FAFCFE|emerald-|amber-/);
    }
    // No login só fica branca a caixa do símbolo, sobre o painel verde da marca (computador).
    expect(ler('src/components/auth/NativeLoginForm.jsx')).not.toMatch(/bg-\[#FAFCFE\]|lg:bg-white|bg-white pl-11|bg-red-50|bg-amber-50/);
  });

  it('404: "Página não encontrada" e "Voltar ao início", sem o número', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const { default: PageNotFound } = await import('@/lib/PageNotFound');
    render(
      <MemoryRouter initialEntries={['/NaoExiste']}>
        <PageNotFound />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Página não encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Voltar ao início' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/404/);
  });
});

describe('18, 20, 21, 22 — textos e botões', () => {
  it('18: "Sincronizar agora" é um botão à vista, fora do cartão do estado', () => {
    const fonte = ler('src/components/offline/DadosOffline.jsx');
    expect(fonte).toMatch(/<Button[\s\S]*?data-testid="sincronizar-agora"/);
    expect(fonte).not.toMatch(/Toque para (sincronizar|baixar|tentar)/);
  });
  it('20: o fechar dos diálogos é lido como "Fechar"', () => {
    const dialogo = ler('src/components/ui/dialog.jsx');
    expect(dialogo).toContain('<span className="sr-only">Fechar</span>');
    expect(dialogo).not.toContain('>Close<');
  });
  it('21: sem gênero presumido', () => {
    const conta = ler('src/pages/MinhaConta.jsx');
    expect(conta).not.toMatch(/Ele passou|Se ele ainda/);
    expect(ler('src/components/usuarios/ConfiguracaoPermissoesTelas.jsx')).not.toContain('o que ele vê');
  });
  it('22: as permissões não mostram o nome interno da rota', () => {
    expect(ler('src/components/usuarios/ConfiguracaoPermissoesTelas.jsx')).not.toContain('{page.url}');
  });
});

describe('Usuários — sem a coluna "Mobile" (o ajuste dela não tem efeito)', () => {
  it('a lista de colunas não tem "mobile"', async () => {
    const { USUARIOS_LIST_COLUNAS } = await import('@/components/usuarios/TabelaUsuarios');
    expect(USUARIOS_LIST_COLUNAS.map((c) => c.id)).not.toContain('mobile');
    expect(ler('src/components/usuarios/TabelaUsuarios.jsx')).not.toMatch(/>Mobile<|Smartphone/);
  });
});

describe('23 — aba sem permissão some da barra de baixo', () => {
  const abas = [
    { id: 'inicio', url: 'Inicio' },
    { id: 'pec-mapa-geral', url: 'MapaGeral' },
    { id: '__modulos', url: null },
    { id: 'pec-lotes', url: 'CadastroLotes' },
    { id: 'pec-bebedouros', url: 'Bebedouros' },
  ];
  it('só fica o que a pessoa pode abrir, com Início e Módulos sempre', async () => {
    const { abasVisiveis } = await import('@/Layout');
    expect(abasVisiveis(abas, (url) => url === 'MapaGeral').map((a) => a.id)).toEqual(['inicio', 'pec-mapa-geral', '__modulos']);
    expect(abasVisiveis(abas, () => false).map((a) => a.id)).toEqual(['inicio', '__modulos']);
    expect(abasVisiveis(abas, () => true)).toHaveLength(5);
  });
  it('a barra da página divide a largura entre as abas que ficam', () => {
    const css = ler('src/styles/maike-mobile-shell.css');
    expect(css).not.toContain('repeat(5, minmax(0, 1fr))');
    expect(css).toContain('grid-auto-columns: minmax(0, 1fr)');
  });
});
