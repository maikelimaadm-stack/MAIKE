import { readFileSync } from 'node:fs';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** O iPad de mentira: o menu do sistema aberto fica em `pedidos`, e a resposta vem de `respostas`, na ordem. */
const sistema = vi.hoisted(() => ({ ligado: true, pedidos: /** @type {any[]} */ ([]), respostas: /** @type {any[]} */ ([]) }));
vi.mock('@/lib/nativo/menuDoSistema', async (original) => ({
  .../** @type {Record<string, any>} */ (await original()),
  menuDoSistemaLigado: () => sistema.ligado,
  abrirMenuDoSistema: async (/** @type {any} */ botao, /** @type {any} */ pedido) => {
    sistema.pedidos.push({ botao, ...pedido });
    return sistema.respostas.length ? sistema.respostas.shift() : { cancelou: true };
  },
}));

import SeletorDeEmpresa from '@/components/navigation/SeletorDeEmpresa';
import MenuDaContaSuspenso from '@/components/navigation/MenuDaContaSuspenso';
import NavegacaoLateral from '@/components/navigation/NavegacaoLateral';
import { montarMenuDaConta } from '@/lib/conta/menuDaConta';
import { DEFAULT_MENU } from '@/lib/menuConfig';

const EMPRESAS = [{ id: 'e1', nome: 'Retiro' }, { id: 'e2', nome: 'Fazenda Boa Vista' }];
/** @param {Element} el */
const abrir = (el) => act(async () => { fireEvent.keyDown(el, { key: 'Enter' }); });
const Onde = () => <output data-testid="onde">{useLocation().pathname}</output>;

beforeEach(() => { sistema.ligado = true; sistema.pedidos = []; sistema.respostas = []; });
afterEach(cleanup);

describe('D-PROD-722 — no iPad, os menus do topo e do menu lateral são os do sistema', () => {
  it('trocar empresa: o menu do sistema preso ao nome, com o ✓ na atual; a página não abre o dela', async () => {
    const aoTrocarEmpresa = vi.fn();
    sistema.respostas = [{ id: 'e2' }];
    render(<SeletorDeEmpresa empresas={EMPRESAS} empresaSelecionada="e1" empresaNome="Retiro" aoTrocarEmpresa={aoTrocarEmpresa} />);
    const botao = screen.getByTestId('topo-empresa');
    await abrir(botao);
    await waitFor(() => expect(aoTrocarEmpresa).toHaveBeenCalledWith('e2'));
    expect(sistema.pedidos[0].botao).toBe(botao);
    expect(sistema.pedidos[0].opcoes).toEqual([{ id: 'e1', titulo: 'Retiro', marcado: true }, { id: 'e2', titulo: 'Fazenda Boa Vista' }]);
    expect(screen.queryByTestId('topo-empresas')).toBeNull();
  });

  it('conta: Tema abre as opções num segundo menu do sistema e a escolha chega como sempre', async () => {
    const aoEscolher = vi.fn();
    sistema.respostas = [{ id: 'tema' }, { id: 'tema:escuro' }];
    const grupos = montarMenuDaConta({ nome: 'Dono', email: 'dono@fazenda', empresas: EMPRESAS, empresaSelecionada: 'e1', empresaNome: 'Retiro', temaPreferencia: 'claro' });
    render(<MenuDaContaSuspenso grupos={grupos} aoEscolher={aoEscolher} inicial="D" tituloDoBotao="Dono" versao={null} />);
    await abrir(screen.getByTestId('menu-do-usuario'));
    await waitFor(() => expect(aoEscolher).toHaveBeenCalledWith('tema:escuro'));
    expect(aoEscolher).toHaveBeenCalledTimes(1);
    const titulos = sistema.pedidos[0].opcoes.map((/** @type {any} */ o) => o.titulo);
    expect(titulos[0]).toBe('Minha conta');
    expect(titulos).toContain('Tema: Claro');
    expect(titulos).toContain('Trocar empresa: Retiro');
    expect(sistema.pedidos[0].opcoes.at(-1)).toMatchObject({ id: 'sair', destrutivo: true });
    expect(sistema.pedidos[1].opcoes.some((/** @type {any} */ o) => o.grupo)).toBe(false);
    expect(sistema.pedidos[1].opcoes.find((/** @type {any} */ o) => o.marcado)?.id).toBe('tema:claro');
  });

  it('módulo recolhido: a tela escolhida abre pela mesma trava dos links', async () => {
    const tela = /** @type {any} */ (DEFAULT_MENU.find((m) => m.id === 'manejo')?.submenu?.[0]);
    const aoClicarMenu = vi.fn();
    const props = { menuItems: DEFAULT_MENU, paginaAtualUrl: null, moduloAtualId: null, naInicio: true, urlInicio: '/inicio', recolhido: true, aoRecolher: vi.fn(), aoBuscar: vi.fn(), aoClicarMenu };
    sistema.respostas = [{ id: tela.id }, { id: tela.id }];
    render(<MemoryRouter initialEntries={['/inicio']}><NavegacaoLateral {.../** @type {any} */ (props)} /><Onde /></MemoryRouter>);
    const botao = /** @type {Element} */ (document.querySelector('[data-modulo="manejo"]'));
    aoClicarMenu.mockImplementationOnce((/** @type {any} */ e) => e.preventDefault());
    await abrir(botao);
    await waitFor(() => expect(aoClicarMenu).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('onde').textContent).toBe('/inicio');
    await abrir(botao);
    await waitFor(() => expect(screen.getByTestId('onde').textContent?.toLowerCase()).toBe(`/${tela.url.toLowerCase()}`));
    expect(screen.queryByTestId('menu-lateral-flutuante-manejo')).toBeNull();
  });

  it('o sistema não abriu (app antigo): a página abre o menu dela; no site nem pergunta', async () => {
    sistema.respostas = [null];
    const props = { empresas: EMPRESAS, empresaSelecionada: 'e1', empresaNome: 'Retiro', aoTrocarEmpresa: vi.fn() };
    render(<SeletorDeEmpresa {...props} />);
    await abrir(screen.getByTestId('topo-empresa'));
    expect(await screen.findByTestId('topo-empresas')).toBeTruthy();
    cleanup();
    sistema.ligado = false;
    sistema.pedidos = [];
    render(<SeletorDeEmpresa {...props} />);
    await abrir(screen.getByTestId('topo-empresa'));
    expect(await screen.findByTestId('topo-empresas')).toBeTruthy();
    expect(sistema.pedidos).toHaveLength(0);
  });

  it('D-PROD-723: o segundo menu espera o primeiro acabar de fechar, em vez de o aparelho recusar', () => {
    const plugin = readFileSync('ios/App/App/NavegacaoNativa.swift', 'utf8');
    const corpo = plugin.slice(plugin.indexOf('private func apresentarMenu('), plugin.indexOf('@objc func fecharMenu('));
    expect(corpo).toMatch(/if aberta\.isBeingDismissed, tentativa < 4 \{/);
    expect(corpo).toContain('tentativa: tentativa + 1)');
    // A desistência da página é conferida a cada tentativa, antes de abrir.
    expect(corpo.indexOf('menuFechadoAntes == sessao')).toBeLessThan(corpo.indexOf('isBeingDismissed'));
  });
});
