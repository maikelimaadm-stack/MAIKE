/**
 * Rodapé da tela de entrada: links discretos para as páginas legais.
 * Usa <a href> (sem Router), como a tela de login exige.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import NativeLoginForm from '@/components/auth/NativeLoginForm';

describe('NativeLoginForm — links das páginas legais', () => {
  it('LOG-LEGAL-01 tem links para privacidade, termos e suporte', () => {
    render(<NativeLoginForm entrar={vi.fn()} onAutenticado={vi.fn()} />);
    const nav = screen.getByRole('navigation', { name: 'Documentos legais' });
    expect(nav.querySelector('a[href="/privacidade"]')).toBeTruthy();
    expect(nav.querySelector('a[href="/termos"]')).toBeTruthy();
    expect(nav.querySelector('a[href="/suporte"]')).toBeTruthy();
  });

  it('LOG-LEGAL-02 o rodapé do login NÃO tem "Excluir conta" (fica só no site)', () => {
    render(<NativeLoginForm entrar={vi.fn()} onAutenticado={vi.fn()} />);
    const nav = screen.getByRole('navigation', { name: 'Documentos legais' });
    expect(nav.querySelector('a[href="/excluir-conta"]')).toBeNull();
    expect(screen.queryByText('Excluir conta')).toBeNull();
  });
});
