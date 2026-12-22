import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  rebanhoPorCategoria,
  totalDeCabecas,
  gruposEPastos,
  caminhoDaSerie,
  escalaDaSerie,
  partesDoValor,
  datasDaSerie,
  ocupacaoDosPastos,
  resumoDoEstoque,
  pesoPorCategoria,
  tarefasDeHoje,
  reaisCurto,
  diaCurto,
} from '@/domain/inicio/resumoInicio';
import { SIMBOLO_DA_ABA } from '@/lib/nativo/abasNativasIos';

const ler = (p) => readFileSync(join(process.cwd(), p), 'utf8');

describe('D-PROD-504 — tela Início', () => {
  it('I1: rebanho por categoria soma, ordena e junta o resto em "Outras"', () => {
    const itens = [
      { quantidade_cabecas: 10, categoria_manejo_nome: 'Vacas', area_atual_id: 'a' },
      { quantidade_cabecas: 5, categoria: 'Bois', area_atual_id: 'b' },
      { quantidade_cabecas: 7, categoria_manejo_nome: 'Vacas', area_atual_id: 'a' },
      { quantidade_cabecas: 0, categoria_manejo_nome: 'Touros' },
      { quantidade_cabecas: 2, categoria_manejo_nome: 'Novilhas', area_atual_id: 'c' },
      { quantidade_cabecas: 1, categoria_manejo_nome: 'Bezerros', area_atual_id: 'c' },
    ];
    expect(rebanhoPorCategoria(itens)).toEqual([
      { nome: 'Vacas', cabecas: 17 },
      { nome: 'Bois', cabecas: 5 },
      { nome: 'Novilhas', cabecas: 2 },
      { nome: 'Bezerros', cabecas: 1 },
    ]);
    expect(rebanhoPorCategoria(itens, 3)).toEqual([
      { nome: 'Vacas', cabecas: 17 },
      { nome: 'Bois', cabecas: 5 },
      { nome: 'Outras', cabecas: 3 },
    ]);
    expect(totalDeCabecas(itens)).toBe(25);
    expect(gruposEPastos(itens)).toEqual({ grupos: 5, pastos: 3 });
  });

  it('I2: a linha dos 30 dias tem 7 datas e precisa de 2 pontos', () => {
    const datas = datasDaSerie(new Date(2026, 11, 9));
    expect(datas).toEqual(['2026-11-09', '2026-11-14', '2026-11-19', '2026-11-24', '2026-11-29', '2026-12-04', '2026-12-09']);
    expect(caminhoDaSerie([{ data: 'x', total: 1 }], { largura: 100, altura: 50 })).toBeNull();
    const c = caminhoDaSerie([{ data: 'a', total: 10 }, { data: 'b', total: 20 }], { largura: 100, altura: 50 });
    expect(c?.linha.startsWith('M0 ')).toBe(true);
    expect(c?.ultimo.x).toBe(100);
  });

  it('I2b: a régua tem três marcas redondas que cobrem as leituras', () => {
    expect(escalaDaSerie([1212, 1252, 1248])).toEqual({ min: 1200, max: 1260, marcas: [1260, 1230, 1200] });
    expect(escalaDaSerie([0, 0])).toEqual({ min: 0, max: 2, marcas: [2, 1, 0] });
    expect(escalaDaSerie([])).toBeNull();
    // sem variação a linha não encosta em nenhuma ponta; uma cabeça a mais não vira um salto
    const parada = /** @type {any} */ (escalaDaSerie([1248, 1248]));
    expect(parada.min).toBeLessThan(1248);
    expect(parada.max).toBeGreaterThan(1248);
    expect(/** @type {any} */ (escalaDaSerie([1248, 1249])).max - /** @type {any} */ (escalaDaSerie([1248, 1249])).min).toBeGreaterThanOrEqual(24);
    for (const serie of [[7, 9], [95, 105], [999, 1001], [1, 5000], [88888, 91234]]) {
      const e = /** @type {any} */ (escalaDaSerie(serie));
      expect(e.min).toBeLessThanOrEqual(Math.min(...serie));
      expect(e.max).toBeGreaterThanOrEqual(Math.max(...serie));
      expect(e.min).toBeGreaterThanOrEqual(0);
    }
    const c = /** @type {any} */ (caminhoDaSerie([{ data: 'a', total: 1200 }, { data: 'b', total: 1260 }], { largura: 100, altura: 50, escala: { min: 1200, max: 1260 } }));
    expect(c.coords).toEqual([{ x: 0, y: 50 }, { x: 100, y: 0 }]);
  });

  it('I2c: o número grande separa a unidade do valor', () => {
    expect(partesDoValor(86400)).toEqual({ valor: 'R$ 86,4', unidade: 'mil' });
    expect(partesDoValor(1200000)).toEqual({ valor: 'R$ 1,2', unidade: 'mi' });
    expect(partesDoValor(912)).toEqual({ valor: 'R$ 912', unidade: '' });
  });

  it('I3: ocupação conta as faixas só da fazenda e lista os 3 mais carregados', () => {
    const areas = [
      { id: '1', empresa_id: 'E', nome: 'P1', status_ocupacao: 'Disponível', capacidade_maxima: 10, quantidade_atual: 0 },
      { id: '2', empresa_id: 'E', nome: 'P2', status_ocupacao: 'Sobrepastoreado', capacidade_maxima: 10, quantidade_atual: 13, tamanho_hectares: 5 },
      { id: '3', empresa_id: 'E', nome: 'P3', status_ocupacao: 'Médio', capacidade_maxima: 10, quantidade_atual: 5 },
      { id: '4', empresa_id: 'OUTRA', nome: 'X', status_ocupacao: 'Alto', capacidade_maxima: 10, quantidade_atual: 9 },
      { id: '5', empresa_id: 'E', nome: 'P5', status_ocupacao: 'Alto', ativo: false },
    ];
    // A carga é em UA (cabeças × peso ÷ 450), não em cabeças: 20 cabeças de 225 kg = 10 UA.
    const grupos = [
      { area_atual_id: '2', quantidade_cabecas: 20, peso_medio_kg: 225 },
      { area_atual_id: '3', quantidade_cabecas: 9, peso_medio_kg: 450 },
      { area_atual_id: '1', quantidade_cabecas: 5 },
    ];
    const o = ocupacaoDosPastos(areas, 'E', grupos);
    expect(o.total).toBe(3);
    expect(o.contagem).toEqual({ Disponível: 1, Médio: 1, Alto: 0, Sobrepastoreado: 1 });
    expect(o.maisCarregados.map((a) => [a.nome, a.carga])).toEqual([['P2', 1], ['P3', 0.9]]);
    expect(o.maisCarregados[0].uaPorHa).toBeCloseTo(2);
    expect(ocupacaoDosPastos(areas, 'E').maisCarregados).toEqual([]);
  });

  it('I4: estoque lê o total do relatório, junta "Outros" e acha zerados e abaixo do mínimo', () => {
    const relatorio = {
      total: { categorias: 3, produtos: 3, valor: '600.00' },
      categorias: [
        { categoria: 'Suplementos', valor: '400.00', produtos: 1, itens: [{ produto_id: 'p1', nome: 'Proteinado', unidade: 'kg', saldo: '50.000' }] },
        { categoria: 'Remédios', valor: '150.00', produtos: 1, itens: [{ produto_id: 'p2', nome: 'Vacina', unidade: 'un', saldo: '0.000' }] },
        { categoria: 'Outra', valor: '50.00', produtos: 1, itens: [{ produto_id: 'p3', nome: 'Prego', unidade: 'un', saldo: '9' }] },
      ],
    };
    const produtos = [
      { id: 'p1', estoque_minimo: 100, empresa_id: 'E' },
      { id: 'p2', estoque_minimo: 5, empresa_id: 'E' },
      { id: 'p4', nome_produto: 'Sal mineral', estoque_minimo: 10, empresa_id: 'E' },
      { id: 'p5', nome_produto: 'De outra fazenda', estoque_minimo: 10, empresa_id: 'X' },
    ];
    const r = resumoDoEstoque(relatorio, produtos, 'E', 2);
    expect(r.total).toBe(600);
    expect(r.porValor).toEqual([
      { nome: 'Suplementos', valor: 400, produtos: 1 },
      { nome: 'Outros', valor: 200, produtos: 0 },
    ]);
    expect(r.alertas.map((a) => [a.nome, a.situacao])).toEqual([
      ['Sal mineral', 'zerado'],
      ['Vacina', 'zerado'],
      ['Proteinado', 'abaixo'],
    ]);
    expect(reaisCurto(37100)).toBe('R$ 37,1 mil');
    expect(reaisCurto(150)).toBe('R$ 150');
  });

  it('I5: peso projetado por categoria é a média pelas cabeças, com o objetivo e a data', () => {
    const itens = [
      { quantidade_cabecas: 10, categoria_manejo_nome: 'Bois', projecao_peso: { disponivel: true, peso_kg: 400, peso_objetivo_kg: 500, data_prevista_objetivo: '2027-02-01', gmd_hoje_kg: 1 } },
      { quantidade_cabecas: 30, categoria_manejo_nome: 'Bois', projecao_peso: { disponivel: true, peso_kg: 480, peso_objetivo_kg: 540, data_prevista_objetivo: '2027-02-12', gmd_hoje_kg: 0.8 } },
      { quantidade_cabecas: 50, categoria_manejo_nome: 'Vacas', projecao_peso: { disponivel: false } },
    ];
    const [bois] = pesoPorCategoria(itens);
    expect(bois.nome).toBe('Bois');
    expect(bois.pesoKg).toBe(460);
    expect(bois.objetivoKg).toBe(530);
    expect(bois.data).toBe('2027-02-12');
    expect(pesoPorCategoria(itens)).toHaveLength(1);
    expect(diaCurto('2027-02-12')).toBe('12 de fev');
  });

  it('I6: tarefas de hoje por hora, atrasadas contadas, fechadas e de outra fazenda fora', () => {
    const tarefas = [
      { id: '1', empresa_id: 'E', titulo: 'B', status: 'Pendente', data_prevista: '2026-12-09', hora_prevista: '10:30' },
      { id: '2', empresa_id: 'E', titulo: 'A', status: 'Pendente', data_prevista: '2026-12-09', hora_prevista: '08:00' },
      { id: '3', empresa_id: 'E', titulo: 'Velha', status: 'Pendente', data_prevista: '2026-12-01' },
      { id: '4', empresa_id: 'E', titulo: 'Feita', status: 'Concluída', data_prevista: '2026-12-09' },
      { id: '5', empresa_id: 'X', titulo: 'Outra', status: 'Pendente', data_prevista: '2026-12-09' },
    ];
    const r = tarefasDeHoje(tarefas, 'E', '2026-12-09', (t) => t.data_prevista < '2026-12-09');
    expect(r.atrasadas).toBe(1);
    expect(r.deHoje).toBe(2);
    expect(r.lista.map((t) => [t.titulo, t.quando])).toEqual([
      ['A', '08:00'],
      ['B', '10:30'],
      ['Velha', 'atrasada'],
    ]);
  });

  it('I7: Início é a primeira aba, sempre liberada, com símbolo no iPhone; o app abre nela', () => {
    const layout = ler('src/Layout.jsx');
    const bloco = layout.slice(layout.indexOf('const FIXED_MOBILE_NAV_ITEMS = ['), layout.indexOf('}];', layout.indexOf('const FIXED_MOBILE_NAV_ITEMS = [')));
    expect(bloco.match(/\{ id: "([^"]+)"/)?.[1]).toBe('inicio');
    expect(layout).toContain('new Set([PAGINA_INICIO, ...flattenMenuPages(menuItemsFiltered)');
    expect(SIMBOLO_DA_ABA).toHaveProperty('inicio', 'house');
    expect(ler('src/pages.config.js')).toMatch(/openingPage:\s*"Inicio"/);
    expect(ler('src/pages.config.js')).toMatch(/mainPage:\s*"MapaGeral"/);
    expect(ler('src/App.jsx')).toContain('createPageUrl(openingPage)');
    const escopo = JSON.parse(ler('config/mapa-manejo-scope.json'));
    expect(escopo.openingPage).toBe('Inicio');
    expect(escopo.primarySurface).toBe('MapaGeral');
    expect(escopo.allowedPages).toContain('Inicio');
  });

  it('I8: a tela só desenha gráficos — sem ícones — e some o bloco sem permissão (403)', () => {
    const tela = ler('src/pages/Inicio.jsx');
    expect(tela).not.toMatch(/lucide-react/);
    expect(tela).toContain('@/services/inicioService');
    expect(tela).toContain('!estoqueSemAcesso');
    const css = ler('src/styles/inicio-d504.css');
    expect(css).toContain('[data-tema="escuro"] .mk-inicio');
    // D-PROD-568: até 5 abas (as sem permissão somem), dividindo a largura.
    expect(ler('src/styles/maike-mobile-shell.css')).toMatch(/\.mk-tabbar \{\s*display: grid;[^}]*grid-auto-flow: column;\s*grid-auto-columns: minmax\(0, 1fr\);/);
  });

  it('I9 (D-PROD-728): sem painel branco e na largura toda, com um lugar para cada cartão', () => {
    const css = ler('src/styles/inicio-d504.css');
    const pagina = css.match(/\.mk-inicio__pagina \{[^}]*\}/)?.[0] ?? '';
    expect(css.match(/\.mk-inicio \{[^}]*\}/)?.[0]).toContain('background: var(--ds-bg)');
    expect(css).not.toMatch(/\.mk-inicio \{ background: var\(--ds-superficie\)/);
    expect(pagina).not.toContain('max-width');
    expect(ler('src/Layout.jsx') + ler('src/styles/mk-menu-lateral.css')).not.toContain('mk-painel');
    // Todo desenho da grade usa só os cartões que estão na tela, e usa todos eles.
    const todos = ['serie', 'hoje', 'categorias', 'pastos', 'estoque', 'peso'];
    const grades = [...css.matchAll(/\.mk-inicio__grade(?:\[data-sem="([^"]+)"\])? \{[^}]*grid-template-areas:([^;]+);/g)];
    expect(grades).toHaveLength(10);
    for (const [, sem = '', areas] of grades) {
      const fora = sem.split(' ').filter(Boolean);
      expect([...new Set(areas.match(/[a-z]+/g))].sort()).toEqual(todos.filter((c) => !fora.includes(c)).sort());
    }
    const tela = ler('src/pages/Inicio.jsx');
    for (const lugar of todos) expect(tela).toContain(`lugar="${lugar}"`);
  });
});
