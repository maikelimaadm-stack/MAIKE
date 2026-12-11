/**
 * Páginas legais públicas (/privacidade, /termos, /suporte): abrem sem login,
 * mostram os marcadores de preenchimento e não puxam a tela de entrada.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RotaLegal, { paginaLegalDoPathname } from '@/pages/legais/RotaLegal';
import { EMAIL_SUPORTE, RESPONSAVEL, CNPJ, ehMarcadorPendente } from '@/lib/legal/infoLegal';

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
    expect(screen.getByText(/apagados ou anonimizados/)).toBeTruthy();
    expect(screen.getByText(/só pode ser feito pelo administrador da organização/)).toBeTruthy();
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

  it('mostra os marcadores de preenchimento (responsável, CNPJ e e-mail), sem inventar dados', () => {
    renderizar('/privacidade');
    expect(screen.getAllByText(RESPONSAVEL).length).toBeGreaterThan(0);
    expect(screen.getAllByText(CNPJ).length).toBeGreaterThan(0);
    expect(screen.getAllByText(EMAIL_SUPORTE).length).toBeGreaterThan(0);
    expect(ehMarcadorPendente(RESPONSAVEL)).toBe(true);
    expect(ehMarcadorPendente(CNPJ)).toBe(true);
    expect(ehMarcadorPendente(EMAIL_SUPORTE)).toBe(true);
  });

  it('Excluir conta: abre sem sessão com as regras de quem pode excluir e o e-mail', () => {
    renderizar('/Excluir-Conta/');
    expect(screen.getByRole('heading', { level: 1, name: 'Excluir conta' })).toBeTruthy();
    expect(screen.getByText('Qualquer usuário')).toBeTruthy();
    expect(screen.getAllByText(/administrador da organização/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/em até 15 dias/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(EMAIL_SUPORTE).length).toBeGreaterThan(0);
    expect(document.querySelector('a[href="/privacidade"]')).toBeTruthy();
    expect(document.querySelector('a[href="/suporte"]')).toBeTruthy();
    expect(screen.queryByText('Bem-vindo de volta')).toBeNull();
  });

  it('e-mail com marcador não vira link mailto (e fica destacado)', () => {
    renderizar('/excluir-conta');
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(document.querySelector(`mark`)?.textContent).toMatch(/^PREENCHER_/);
  });

  it('sem sessão mostra "Entrar" e não a tela de login', () => {
    renderizar('/termos');
    expect(screen.getByRole('link', { name: 'Entrar' })).toBeTruthy();
    expect(screen.queryByText('Bem-vindo de volta')).toBeNull();
  });

  it('o menu do site leva às páginas legais, sem "Excluir conta"', () => {
    renderizar('/suporte');
    const menu = screen.getByRole('navigation', { name: 'Menu do site' });
    expect(menu.querySelector('a[href="/privacidade"]')).toBeTruthy();
    expect(menu.querySelector('a[href="/termos"]')).toBeTruthy();
    expect(menu.querySelector('a[href="/suporte"]').getAttribute('aria-current')).toBe('page');
    expect(menu.querySelector('a[href="/entrar"]')?.textContent).toBe('Entrar');
    expect(within(menu).queryByText('Excluir conta')).toBeNull();
  });

  it('o rodapé tem o link discreto para /excluir-conta, junto dos links legais', () => {
    renderizar('/termos');
    const rodape = screen.getByRole('navigation', { name: 'Links do rodapé' });
    expect(rodape.querySelector('a[href="/privacidade"]')).toBeTruthy();
    expect(rodape.querySelector('a[href="/termos"]')).toBeTruthy();
    expect(rodape.querySelector('a[href="/suporte"]')).toBeTruthy();
    expect(document.querySelector('footer a[href="/excluir-conta"]')?.textContent).toBe('Excluir conta');
  });

  it('usa o layout do site (cabeçalho, rodapé e contêiner com rolagem)', () => {
    renderizar('/privacidade');
    const caixa = screen.getByTestId('layout-site');
    expect(caixa.className).toContain('overflow-y-auto');
    expect(caixa.className).toContain('fixed');
    expect(screen.getByRole('navigation', { name: 'Menu do site' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Links do rodapé' })).toBeTruthy();
  });

  it('Privacidade e Termos têm índice de seções, e cada link aponta para uma seção que existe', () => {
    const { unmount } = renderizar('/privacidade');
    let indice = screen.getByRole('navigation', { name: 'Seções desta página' });
    let links = [...indice.querySelectorAll('a')];
    expect(links.length).toBe(9);
    for (const link of links) {
      const id = link.getAttribute('href').split('#')[1];
      expect(link.getAttribute('href')).toBe(`/privacidade#${id}`);
      expect(document.getElementById(id), id).toBeTruthy();
    }
    unmount();

    renderizar('/termos');
    indice = screen.getByRole('navigation', { name: 'Seções desta página' });
    links = [...indice.querySelectorAll('a')];
    expect(links.length).toBe(10);
    for (const link of links) {
      const id = link.getAttribute('href').split('#')[1];
      expect(document.getElementById(id), id).toBeTruthy();
    }
  });

  it('Suporte e Excluir conta não têm índice de seções', () => {
    const { unmount } = renderizar('/suporte');
    expect(screen.queryByRole('navigation', { name: 'Seções desta página' })).toBeNull();
    unmount();
    renderizar('/excluir-conta');
    expect(screen.queryByRole('navigation', { name: 'Seções desta página' })).toBeNull();
  });
});
