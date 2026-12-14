/**
 * D-PROD-567 (auditoria 07, item 3) — tela de erro: um filho que lança erro ao desenhar mostra "Algo deu errado
 * nesta tela" com "Tentar de novo" e "Voltar ao início", em vez de deixar o app em branco. App e Layout usam a mesma.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import ErroDaTela from '@/components/common/ErroDaTela';

let quebrar = true;
const TelaQueQuebra = () => {
  if (quebrar) throw new Error('falha de teste');
  return <p>Tela ok</p>;
};
const Inicio = () => <p>Início</p>;
const LinkParaOutra = () => {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate('/outra')}>ir</button>;
};

let erroOriginal;
beforeEach(() => {
  quebrar = true;
  erroOriginal = console.error;
  // O React e a própria tela registram o erro de propósito; o teste só confere o que a pessoa vê.
  console.error = vi.fn();
});
afterEach(() => {
  console.error = erroOriginal;
});

const montar = (inicial = '/tela') =>
  render(
    <MemoryRouter initialEntries={[inicial]}>
      <LinkParaOutra />
      <ErroDaTela>
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/tela" element={<TelaQueQuebra />} />
          <Route path="/outra" element={<p>Outra tela</p>} />
        </Routes>
      </ErroDaTela>
    </MemoryRouter>
  );

describe('ErroDaTela', () => {
  it('filho que lança erro mostra a tela de erro com as duas saídas', () => {
    montar();
    expect(screen.getByTestId('erro-da-tela')).toBeInTheDocument();
    expect(screen.getByText('Algo deu errado nesta tela')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Voltar ao início' })).toBeInTheDocument();
  });

  it('"Tentar de novo" desenha a tela outra vez', () => {
    montar();
    quebrar = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(screen.getByText('Tela ok')).toBeInTheDocument();
    expect(screen.queryByTestId('erro-da-tela')).toBeNull();
  });

  it('"Voltar ao início" vai para a raiz', () => {
    const { unmount } = montar();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao início' }));
    expect(screen.getByText('Início')).toBeInTheDocument();
    unmount();
  });

  it('com a tela de erro à vista, navegar pelo menu leva a outra tela sem o erro', () => {
    montar();
    expect(screen.getByTestId('erro-da-tela')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ir' }));
    expect(screen.getByText('Outra tela')).toBeInTheDocument();
    expect(screen.queryByTestId('erro-da-tela')).toBeNull();
  });

  it('App envolve as rotas e o Layout envolve o conteúdo da tela (o menu continua usável)', () => {
    const app = readFileSync('src/App.jsx', 'utf8');
    const layout = readFileSync('src/Layout.jsx', 'utf8');
    expect(app).toMatch(/<ErroDaTela>\s*<Routes>/);
    expect(layout).toMatch(/paginaLiberada \? <ErroDaTela>\{children\}<\/ErroDaTela>/);
  });
});
