import { describe, it, expect, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

// pages.config importa as páginas registradas, que importavam o cliente Base44.
// Sem este mock o SDK real tentaria rede durante a coleta.
vi.mock('@/api/base44Client', async () => {
  const { createBase44Stub } = await import('./base44Stub.js');
  return { base44: createBase44Stub() };
});

import { pagesConfig, PAGES } from '@/pages.config';
import { DEFAULT_MENU, flattenMenuPages } from '@/lib/menuConfig';

const scope = JSON.parse(readFileSync('config/mapa-manejo-scope.json', 'utf8'));

describe('escopo do produto', () => {
  it('pages.config registra exatamente as páginas do manifesto', () => {
    expect(Object.keys(PAGES).sort()).toEqual([...scope.allowedPages].sort());
  });

  it('toda página permitida é um módulo importável', () => {
    for (const nome of scope.allowedPages) {
      expect(typeof PAGES[nome], `página ${nome}`).toBe('function');
    }
  });

  it('a superfície primária é MapaGeral', () => {
    expect(pagesConfig.mainPage).toBe(scope.primarySurface);
    expect(pagesConfig.mainPage).toBe('MapaGeral');
  });

  it('a raiz encaminha para a tela de abertura, o Início (D-PROD-504); o mapa segue a superfície primária', () => {
    const app = readFileSync('src/App.jsx', 'utf8');
    expect(app).toContain('createPageUrl(openingPage)');
    expect(pagesConfig.openingPage).toBe('Inicio');
    expect(pagesConfig.mainPage).toBe('MapaGeral');
  });

  it('rotas registradas batem com createPageUrl do menu', () => {
    const app = readFileSync('src/App.jsx', 'utf8');
    expect(app).toContain('path={createPageUrl(path)}');
  });

  it('Layout monta uma vez via AppShell + AppRouteContent (sem remount do Layout por rota)', () => {
    const app = readFileSync('src/App.jsx', 'utf8');
    expect(app).toContain('AppShell');
    expect(app).toContain('AppRouteContent');
    expect(app).not.toMatch(/LayoutWrapper currentPageName=\{path\}[\s\S]*<Page \/>/);
  });

  it('Layout não empilha rotas com AnimatePresence (evita freeze entre menus)', () => {
    const layout = readFileSync('src/Layout.jsx', 'utf8');
    expect(layout).not.toContain('AnimatePresence');
    expect(layout).not.toContain('framer-motion');
  });

  it('o menu só aponta para páginas permitidas', () => {
    const permitidas = new Set(scope.allowedPages);
    for (const page of flattenMenuPages(DEFAULT_MENU)) {
      expect(permitidas.has(page.url), `menu aponta para ${page.url}`).toBe(true);
    }
  });

  it('D-PROD-162: Famílias, Tipos, Perfis de Medição e Combustíveis saíram (página, registro, manifesto e menu)', () => {
    const removidas = ['FamiliasPatrimoniais', 'TiposPatrimoniais', 'PerfisMedicao', 'Combustiveis'];
    const doMenu = flattenMenuPages(DEFAULT_MENU).map((page) => page.url);
    for (const nome of removidas) {
      expect(PAGES[nome], nome).toBeUndefined();
      expect(scope.allowedPages, nome).not.toContain(nome);
      expect(doMenu, nome).not.toContain(nome);
      expect(existsSync(`src/pages/${nome}.jsx`), nome).toBe(false);
    }
    // Patrimônio e Frota fica com as duas páginas.
    expect(scope.allowedPages.filter((p) => ['BensPatrimoniais', 'Abastecimentos'].includes(p))).toEqual(['BensPatrimoniais', 'Abastecimentos']);
    // +1 Tipos de Atividade (D-PROD-182); +1 Estações (D-PROD-188); +1 Curvas de Ganho (D-PROD-189);
    // +1 Apontamentos de Atividade (D-PROD-190), trocado por Lançamento de Atividades (D-PROD-200, uma por uma);
    // +1 Formulações (D-PROD-203); +2 Funcionários e Serviços (D-PROD-207); −1 Funcionários (D-PROD-208: papel do parceiro);
    // +1 Culturas (D-PROD-215); +1 Estoque (D-PROD-255); −3 Tipos de Atividade, Lançamento de Atividades e Serviços
    // (D-PROD-383); +1 Tipos de Atividade (ATIVIDADES-A: voltou com cadastro novo); +1 Modelos de Processo (ATIVIDADES-B);
    // +1 Processos (ATIVIDADES-C); +1 Início (D-PROD-504); +1 Minha conta (D-PROD-512); +1 Atividades (D-PROD-540);
    // +1 Configurações (D-PROD-650); +1 Lixeira (D-PROD-735); +1 MAK Studio (D-PROD-743).
    expect(scope.allowedPages).toHaveLength(39);
  });

  it('D-PROD-208: a tela Funcionários saiu (o funcionário é papel do parceiro)', () => {
    const doMenu = flattenMenuPages(DEFAULT_MENU).map((page) => page.url);
    expect(PAGES.Funcionarios).toBeUndefined();
    expect(scope.allowedPages).not.toContain('Funcionarios');
    expect(doMenu).not.toContain('Funcionarios');
    expect(existsSync('src/pages/Funcionarios.jsx')).toBe(false);
    expect(existsSync('src/components/funcionarios')).toBe(false);
    expect(existsSync('src/apis/funcionarios')).toBe(false);
    expect(existsSync('src/services/funcionarioCadastroService.js')).toBe(false);
  });

  // ATIVIDADES-A: Tipos de Atividade voltou com cadastro novo (página, componentes e módulo do servidor `tiposAtividade`);
  // os demais continuam fora.
  it('D-PROD-383: as atividades saíram para recomeçar do zero — Lançamento de Atividades e Serviços (página, registro, manifesto e menu); Grupos de Atividades fica (é das tarefas)', () => {
    const doMenu = flattenMenuPages(DEFAULT_MENU).map((page) => page.url);
    for (const nome of ['ApontamentosAtividade', 'LancamentoAtividades', 'Servicos']) {
      expect(PAGES[nome], nome).toBeUndefined();
      expect(scope.allowedPages, nome).not.toContain(nome);
      expect(doMenu, nome).not.toContain(nome);
      expect(existsSync(`src/pages/${nome}.jsx`), nome).toBe(false);
    }
    for (const pasta of ['src/components/lancamento-atividades', 'src/components/servicos', 'src/apis/atividades', 'src/apis/servicos', 'backend/src/modules/atividades', 'backend/src/modules/servicos']) {
      expect(existsSync(pasta), pasta).toBe(false);
    }
    expect(typeof PAGES.GruposAtividades).toBe('function');
    expect(scope.allowedPages).toContain('GruposAtividades');
    expect(doMenu).toContain('GruposAtividades');
  });

  it('ATIVIDADES-A: Tipos de Atividade voltou com cadastro novo (página, manifesto e menu, id de tela novo)', () => {
    const paginas = flattenMenuPages(DEFAULT_MENU);
    expect(typeof PAGES.TiposAtividade).toBe('function');
    expect(scope.allowedPages).toContain('TiposAtividade');
    const doMenu = paginas.find((page) => page.url === 'TiposAtividade');
    expect(doMenu?.id).toBe('sup-tipos-de-atividade');
    expect(paginas.some((page) => page.id === 'sup-tipos-atividade')).toBe(false);
  });

  it('ATIVIDADES-B: Modelos de Processo (página, manifesto e menu ao lado dos Tipos de Atividade, id de tela próprio)', () => {
    const paginas = flattenMenuPages(DEFAULT_MENU);
    expect(typeof PAGES.ModelosProcesso).toBe('function');
    expect(scope.allowedPages).toContain('ModelosProcesso');
    const doMenu = paginas.find((page) => page.url === 'ModelosProcesso');
    expect(doMenu?.id).toBe('sup-modelos-de-processo');
    const suporte = DEFAULT_MENU.find((modulo) => modulo.id === 'suporte-mapa');
    const urls = (suporte?.submenu ?? []).map((page) => page.url);
    expect(urls.indexOf('ModelosProcesso')).toBe(urls.indexOf('TiposAtividade') + 1);
  });

  it('ATIVIDADES-C: Processos (página, manifesto e menu Manejo, id de tela pec-processos, como o servidor)', () => {
    const paginas = flattenMenuPages(DEFAULT_MENU);
    expect(typeof PAGES.ProcessosArea).toBe('function');
    expect(scope.allowedPages).toContain('ProcessosArea');
    const doMenu = paginas.find((page) => page.url === 'ProcessosArea');
    expect(doMenu?.id).toBe('pec-processos');
    expect(doMenu?.title).toBe('Planejamento');
    // PLANEJAMENTO-PRODUTOS: o cadastro continua com o nome dele.
    expect(paginas.find((page) => page.url === 'ModelosProcesso')?.title).toBe('Modelos de Processo');
    expect(doMenu?.moduleId).toBe('manejo');
    const servidor = readFileSync('backend/src/shared/auth/autorizacaoTela.js', 'utf8');
    expect(servidor).toMatch(/PROCESSOS_AREA: Object\.freeze\(\{ modulo: 'manejo', tela: 'pec-processos' \}\)/);
  });

  it('PageNotFound continua registrado como catch-all', () => {
    const app = readFileSync('src/App.jsx', 'utf8');
    expect(app).toContain('path="*"');
    expect(app).toContain('<PageNotFound />');
  });
});
