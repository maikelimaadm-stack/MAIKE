/**
 * Páginas legais públicas (/privacidade, /termos, /suporte): abrem sem login,
 * mostram os marcadores de preenchimento e não puxam a tela de entrada.
 */
import { readFileSync } from 'node:fs';
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import RotaLegal, { paginaLegalDoPathname } from '@/pages/legais/RotaLegal';
import { EMAIL_SUPORTE, RESPONSAVEL, ehMarcadorPendente } from '@/lib/legal/infoLegal';

// Sem sessão: a página legal não pode depender do contexto de autenticação ter usuário.
vi.mock('@/lib/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: false }),
}));

const renderizar = (caminho) =>
  render(
    <MemoryRouter initialEntries={[caminho]}>
      <RotaLegal pathname={caminho} />
    </MemoryRouter>,
  );

/** Casos de rolagem sobre o contêiner próprio da página legal (o #root do app não rola). */
const contenedorDeRolagem = () => screen.getByTestId('pagina-legal-rolagem');

describe('LEGAL — roteamento público', () => {
  it('reconhece as quatro rotas, com maiúsculas e barra final', () => {
    expect(paginaLegalDoPathname('/privacidade')).toBeTruthy();
    expect(paginaLegalDoPathname('/Termos/')).toBeTruthy();
    expect(paginaLegalDoPathname('/SUPORTE')).toBeTruthy();
    expect(paginaLegalDoPathname('/excluir-conta')).toBeTruthy();
    expect(paginaLegalDoPathname('/Excluir-Conta/')).toBeTruthy();
  });

  it('não captura as outras rotas (o resto segue pelo fluxo de sessão)', () => {
    expect(paginaLegalDoPathname('/')).toBeNull();
    expect(paginaLegalDoPathname('/mapageral')).toBeNull();
    expect(paginaLegalDoPathname('/privacidade-antiga')).toBeNull();
  });
});

describe('LEGAL — páginas sem login', () => {
  it('Privacidade: título, seções da LGPD e exclusão de conta sem afirmar que o botão existe', () => {
    renderizar('/privacidade');
    expect(screen.getByRole('heading', { level: 1, name: 'Política de Privacidade' })).toBeTruthy();
    expect(screen.getByText(/Lei 13\.709\/2018/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: '8. Exclusão de conta' })).toBeTruthy();
    expect(screen.queryByText(/ainda está em preparação/)).toBeNull();
    expect(screen.getAllByText(/apagados ou anonimizados/).length).toBeGreaterThan(0);
    expect(screen.getByText(/só pode ser feito pelo dono da organização/)).toBeTruthy();
    expect(screen.queryByText(/todos os dados dela/)).toBeNull();
    expect(document.querySelector('a[href="/excluir-conta"]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /excluir conta/i })).toBeNull();
  });

  it('Termos e Suporte abrem com o título certo', () => {
    const { unmount } = renderizar('/termos');
    expect(screen.getByRole('heading', { level: 1, name: 'Termos de Uso' })).toBeTruthy();
    unmount();
    renderizar('/suporte');
    expect(screen.getByRole('heading', { level: 1, name: 'Suporte' })).toBeTruthy();
  });

  it('mostra o responsável real (Maike Lima), sem CNPJ e sem nenhum PREENCHER_ visível', () => {
    expect(RESPONSAVEL).toBe('Maike Lima');
    expect(ehMarcadorPendente(RESPONSAVEL)).toBe(false);
    ['/privacidade', '/termos', '/suporte', '/excluir-conta'].forEach((caminho) => {
      const { unmount, container } = renderizar(caminho);
      expect(container.textContent).not.toMatch(/PREENCHER_/);
      // "CPF ou CNPJ" segue só na frase sobre dados de terceiros da fazenda; nada do responsável.
      expect(container.textContent).not.toMatch(/,\s*CNPJ|\(CNPJ|CNPJ do respons|CNPJ <|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
      if (caminho !== '/excluir-conta') expect(screen.getAllByText(RESPONSAVEL).length).toBeGreaterThan(0);
      unmount();
    });
  });

  it('Excluir conta: abre sem sessão com as regras de quem pode excluir e o e-mail', () => {
    renderizar('/Excluir-Conta/');
    expect(screen.getByRole('heading', { level: 1, name: 'Excluir conta' })).toBeTruthy();
    expect(screen.getByText('Qualquer usuário')).toBeTruthy();
    expect(screen.getAllByText(/dono da organização/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/administrador da organização/)).toBeNull();
    expect(screen.getAllByText(/em até 15 dias/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(EMAIL_SUPORTE).length).toBeGreaterThan(0);
    expect(document.querySelector('a[href="/privacidade"]')).toBeTruthy();
    expect(document.querySelector('a[href="/suporte"]')).toBeTruthy();
    expect(screen.queryByText('Bem-vindo de volta')).toBeNull();
  });

  it('e-mail de suporte é link mailto: normal, em todas as páginas legais', () => {
    expect(EMAIL_SUPORTE).toBe('maike.lima.adm@gmail.com');
    expect(ehMarcadorPendente(EMAIL_SUPORTE)).toBe(false);
    renderizar('/excluir-conta');
    const link = document.querySelector('a[href="mailto:maike.lima.adm@gmail.com"]');
    expect(link).toBeTruthy();
    expect(link.textContent).toBe('maike.lima.adm@gmail.com');
    expect(document.querySelector('mark')).toBeNull();
  });

  it('a casca tem rolagem própria: fixa na tela e com overflow-y-auto', () => {
    renderizar('/privacidade');
    const area = contenedorDeRolagem();
    expect(area.className).toContain('fixed');
    expect(area.className).toContain('overflow-y-auto');
    expect(area.className).toContain('inset-0');
    expect(area.className).not.toContain('min-h-screen');
  });

  it('âncora #secao rola o contêiner até a seção', () => {
    // jsdom não faz layout: simula a posição da seção (740px) e da área de rolagem (40px).
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const topo = this.id === 'exclusao' ? 740 : this.dataset?.testid === 'pagina-legal-rolagem' ? 40 : 0;
      return { top: topo, bottom: topo, left: 0, right: 0, width: 0, height: 0, x: 0, y: topo, toJSON() {} };
    });
    try {
      // O app recebe só o pathname (sem hash); o hash fica na URL, como no navegador.
      render(
        <MemoryRouter initialEntries={['/privacidade#exclusao']}>
          <RotaLegal pathname="/privacidade" />
        </MemoryRouter>,
      );
      expect(contenedorDeRolagem().scrollTop).toBe(700);
    } finally {
      rect.mockRestore();
    }
  });

  it('sem sessão mostra "Entrar" e não a tela de login', () => {
    renderizar('/termos');
    expect(screen.getByRole('link', { name: 'Entrar' })).toBeTruthy();
    expect(screen.queryByText('Bem-vindo de volta')).toBeNull();
  });

  it('a navegação entre as páginas existe', () => {
    renderizar('/suporte');
    const nav = screen.getByRole('navigation', { name: 'Páginas legais' });
    expect(nav.querySelector('a[href="/privacidade"]')).toBeTruthy();
    expect(nav.querySelector('a[href="/termos"]')).toBeTruthy();
    expect(nav.querySelector('a[href="/excluir-conta"]')?.textContent).toBe('Excluir conta');
    expect(nav.querySelector('a[aria-current="page"]').textContent).toBe('Suporte');
  });
});

it('LEGAL — o topo reserva a área do relógio e da câmera', () => {
  // O jsdom não guarda `env()` no estilo: a conferência é no código.
  expect(readFileSync('src/pages/legais/PaginaLegal.jsx', 'utf8')).toMatch(/<header[^>]*paddingTop: 'env\(safe-area-inset-top, 0px\)'/);
});

describe('LEGAL — voltar do Android', () => {
  it('na página aberta direto pelo link, volta para a entrada do app em vez de sair dele', async () => {
    const { voltarUmPasso } = await import('@/lib/app/botaoVoltar');
    const Onde = () => <output data-testid="onde">{useLocation().pathname}</output>;
    render(
      <MemoryRouter initialEntries={['/termos']}>
        <Onde />
        <Routes>
          <Route path="/termos" element={<RotaLegal pathname="/termos" />} />
          <Route path="*" element={<p>entrada</p>} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1 });
    const sair = vi.fn();
    act(() => { expect(voltarUmPasso({ sair })).toBe('tela'); });
    expect(sair).not.toHaveBeenCalled();
    expect(screen.getByTestId('onde').textContent).toBe('/');
  });
});
