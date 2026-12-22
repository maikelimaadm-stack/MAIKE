/**
 * Deep links SPA vs API same-origin (R4 — namespace `/api/native`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createPageUrl } from '../../src/utils/index.ts';
import { buildNativeApiRewrites } from '../../scripts/vercel/nativeApiRewriteRules.mjs';
import { NATIVE_API_PATH_PREFIX } from '../../config/nativeApiPath.js';
import { normalizarIngressoServerlessVercel } from '../../config/vercelFastifyIngress.js';
import { resolveRewrite } from '../../scripts/vercel/vercelAcceptMatch.mjs';

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const rewrites = buildNativeApiRewrites();

const CHROME_ACCEPT =
  'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8';

/** Páginas cujo pathname coincidia com prefixo REST antes do R4. */
const PAGINAS_COLISAO_HISTORICA = [
  'Bebedouros',
  'Marcas',
  'Usuarios',
  'Produtos',
  'Categorias',
];

/**
 * Todas as páginas permitidas (32: +3 de Gestão Rural, D-PROD-146; +1 Naturezas
 * Financeiras, D-PROD-153; +1 Lançamentos Financeiros, D-PROD-155; +5 Patrimônio
 * e Frota, D-PROD-157; +1 Abastecimentos, D-PROD-159; −4 Famílias, Tipos, Perfis
 * de Medição e Combustíveis, D-PROD-162; +1 Tipos de Atividade, D-PROD-182;
 * +1 Estações, D-PROD-188; +1 Curvas de Ganho, D-PROD-189; +1 Apontamentos de
 * Atividade, D-PROD-190; trocado por Lançamento de Atividades, D-PROD-200; +1 Formulações, D-PROD-203;
 * +2 Funcionários e Serviços, D-PROD-207; −1 Funcionários, papel do parceiro, D-PROD-208;
 * +1 Culturas, D-PROD-215; +1 Estoque, D-PROD-255; −3 Tipos de Atividade, Lançamento de Atividades e Serviços,
 * D-PROD-383; +1 Tipos de Atividade, ATIVIDADES-A: voltou com cadastro novo; +1 Modelos de Processo, ATIVIDADES-B; +1 Processos, ATIVIDADES-C; +1 Início, D-PROD-504; +1 Minha conta, D-PROD-512; +1 Atividades, D-PROD-540; +1 Configurações, D-PROD-650; +1 Lixeira, D-PROD-735; +1 MAK Studio, D-PROD-743: 38).
 */
const TODAS_PAGINAS_SPA = [
  // D-PROD-512: Minha conta (excluir a conta), fora do menu.
  'MinhaConta',
  // D-PROD-650: Configurações, fora do menu (abre pelo menu da conta).
  'Configuracoes',
  // D-PROD-504: Início, a primeira aba e a tela em que o app abre.
  'Inicio',
  'Bebedouros',
  'CadastroLotes',
  'CadastroSetores',
  'Categorias',
  'CategoriasManejo',
  'ConfiguracoesGerais',
  'Lixeira',
  'CurvasGanho',
  'Formulacoes',
  'Estacoes',
  'Culturas',
  'Estoque',
  'Empresa',
  'GruposAtividades',
  'LocaisEstoque',
  'MapaCadastro',
  'MapaGeral',
  'Marcas',
  'Produtos',
  'TiposTarefa',
  // ATIVIDADES-A: Tipos de Atividade voltou com cadastro novo.
  'TiposAtividade',
  // ATIVIDADES-B: Modelos de Processo.
  'ModelosProcesso',
  // ATIVIDADES-C: Processos (o modelo aplicado nas áreas).
  'ProcessosArea',
  // D-PROD-540: Atividades (menu Manejo).
  'LancarAtividade',
  'UnidadesMedida',
  'Usuarios',
  'Permissoes',
  // D-PROD-743: a tela de criar módulos.
  'MakStudio',
  'ModuloCriado',
  'Parceiros',
  'CentrosCusto',
  'CentrosResultado',
  'NaturezasFinanceiras',
  'LancamentosFinanceiros',
  'BensPatrimoniais',
  'Abastecimentos',
];

/**
 * Páginas removidas — sem rewrite SPA (o deep link cai no 404 da Vercel, não no app): D-PROD-162 e o
 * antigo Apontamentos de Atividade (D-PROD-200); D-PROD-383: as telas das atividades (ATIVIDADES-A: Tipos de
 * Atividade voltou com cadastro novo e saiu desta lista).
 */
const PAGINAS_REMOVIDAS = ['FamiliasPatrimoniais', 'TiposPatrimoniais', 'PerfisMedicao', 'Combustiveis', 'ApontamentosAtividade', 'LancamentoAtividades', 'Servicos'];

describe('VERCEL-INGRESS — contrato handler ↔ normalizador (PR #107)', () => {
  it('counterexample /api/native/{rota}?__native_route= não vaza metadado', () => {
    expect(
      normalizarIngressoServerlessVercel('/api/native/empresas?__native_route=empresas&limit=200'),
    ).toBe('/empresas?limit=200');
  });
});

describe('VERCEL-SPA — vercel.json sincronizado', () => {
  it('vercel.json está sincronizado com o gerador SSOT', () => {
    expect(vercel.rewrites).toEqual(rewrites);
  });

  it('não há rewrite de API no path SPA colidente (sem /api/native)', () => {
    for (const nome of PAGINAS_COLISAO_HISTORICA) {
      const path = createPageUrl(nome);
      const apiRewrite = rewrites.find(
        (r) => r.source === path && r.destination === '/api/fastify',
      );
      expect(apiRewrite, `API rewrite ainda presente em ${path}`).toBeFalsy();
    }
  });
});

describe('VERCEL-SPA — documento vs JSON', () => {
  it('/produtos documento → index.html', () => {
    const html = resolveRewrite(rewrites, {
      pathname: '/produtos',
      headers: { accept: CHROME_ACCEPT },
    });
    expect(html?.destination).toBe('/index.html');
  });

  it('/produtos JSON no path legado não roteia para Fastify', () => {
    const json = resolveRewrite(rewrites, {
      pathname: '/produtos',
      headers: { accept: 'application/json' },
    });
    expect(json?.destination).not.toBe('/api/fastify');
  });

  it(`${NATIVE_API_PATH_PREFIX}/produtos JSON → API`, () => {
    const json = resolveRewrite(rewrites, {
      pathname: `${NATIVE_API_PATH_PREFIX}/produtos`,
      headers: { accept: 'application/json' },
    });
    expect(json?.destination).toBe('/api/fastify?__native_route=:path*');
  });

  it('alias PascalCase /Produtos → index.html', () => {
    const hit = resolveRewrite(rewrites, {
      pathname: '/Produtos',
      headers: { accept: CHROME_ACCEPT },
    });
    expect(hit?.destination).toBe('/index.html');
  });

  it('trailing slash /marcas/ → index.html', () => {
    const hit = resolveRewrite(rewrites, {
      pathname: '/marcas/',
      headers: { accept: CHROME_ACCEPT },
    });
    expect(hit?.destination).toBe('/index.html');
  });

  it('asset inexistente não recebe rewrite SPA conhecido', () => {
    const hit = resolveRewrite(rewrites, {
      pathname: '/assets/nao-existe-12345.js',
      headers: { accept: CHROME_ACCEPT },
    });
    expect(hit).toBeNull();
  });
});

describe('VERCEL-SPA — matriz das páginas', () => {
  it('a matriz tem as 39 páginas do manifesto, nem mais nem menos', () => {
    const scope = JSON.parse(readFileSync('config/mapa-manejo-scope.json', 'utf8'));
    expect(TODAS_PAGINAS_SPA).toHaveLength(39);
    expect([...TODAS_PAGINAS_SPA].sort()).toEqual([...scope.allowedPages].sort());
    // 2 rewrites da API nativa + 4 por página (minúsculas e PascalCase, com e sem barra final)
    // + 4 por rota manual pública (designlab, privacidade, termos, suporte, excluir-conta — páginas legais)
    // + 2 para /Excluir-Conta (cada palavra em maiúscula, com e sem barra final).
    expect(rewrites).toHaveLength(2 + 4 * 39 + 4 * 5 + 2);
  });

  it('as páginas removidas (as quatro da D-PROD-162, o Apontamentos de Atividade, D-PROD-200, e Lançamento de Atividades e Serviços, D-PROD-383) não têm rewrite (nem no vercel.json)', () => {
    expect(PAGINAS_REMOVIDAS).toHaveLength(7);
    for (const nome of PAGINAS_REMOVIDAS) {
      for (const source of [`/${nome.toLowerCase()}`, `/${nome.toLowerCase()}/`, `/${nome}`, `/${nome}/`]) {
        expect(rewrites.find((r) => r.source === source), source).toBeUndefined();
        expect(vercel.rewrites.find((r) => r.source === source), source).toBeUndefined();
      }
    }
  });

  it('cada página permitida tem rewrite SPA para index.html', () => {
    for (const nome of TODAS_PAGINAS_SPA) {
      const path = createPageUrl(nome);
      const spa = rewrites.find((r) => r.source === path && r.destination === '/index.html');
      expect(spa, `SPA rewrite ausente para ${path}`).toBeTruthy();
      const pascal = rewrites.find(
        (r) => r.source === `/${nome}` && r.destination === '/index.html',
      );
      expect(pascal, `SPA rewrite PascalCase ausente para /${nome}`).toBeTruthy();
    }
  });
});

describe('MAP-LOOP — init do Google Maps não depende do objeto renderer', () => {
  const fonte = readFileSync('src/pages/MapaGeral.jsx', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  it('teardownMapInstance usa dependência estável (clearAll)', () => {
    expect(fonte).toMatch(/teardownMapInstance = useCallback\([\s\S]*?\[renderer\.clearAll\]/);
    expect(fonte).not.toMatch(/teardownMapInstance = useCallback\([\s\S]*?\[renderer\]\s*\)/);
  });
});

describe('MAP-LOOP — AppRouteContent: um Mapa Geral só, nunca em paralelo com o da rota (D-PROD-305)', () => {
  const fonte = readFileSync('src/components/navigation/AppRouteContent.jsx', 'utf8');

  it('o Outlet não renderiza o Mapa Geral de novo na rota dele; o mapa vivo é um só', () => {
    expect(fonte).toContain('<Outlet />');
    expect(fonte).toMatch(/naMapa \? null : <Outlet \/>/);
    expect(fonte.match(/<MapaGeral /g)).toHaveLength(1);
    expect(fonte).not.toContain('data-persistent-map');
  });
});

describe('VERCEL-LEGAL — páginas legais públicas (rotas manuais)', () => {
  const LEGAIS = ['privacidade', 'termos', 'suporte', 'excluir-conta'];

  it('o manifesto declara as quatro rotas legais e o designlab, e o gerador as emite', () => {
    const scope = JSON.parse(readFileSync('config/mapa-manejo-scope.json', 'utf8'));
    expect([...scope.allowedManualRoutes].sort()).toEqual([...LEGAIS, 'designlab'].sort());
  });

  for (const nome of LEGAIS) {
    const Nome = nome.charAt(0).toUpperCase() + nome.slice(1);
    for (const path of [`/${nome}`, `/${nome}/`, `/${Nome}`, `/${Nome}/`]) {
      it(`${path} → index.html (documento HTML)`, () => {
        const hit = resolveRewrite(rewrites, {
          pathname: path,
          headers: { accept: CHROME_ACCEPT },
        });
        expect(hit?.destination).toBe('/index.html');
      });
    }
  }

  for (const path of ['/Excluir-Conta', '/Excluir-Conta/']) {
    it(`${path} → index.html (documento HTML)`, () => {
      const hit = resolveRewrite(rewrites, { pathname: path, headers: { accept: CHROME_ACCEPT } });
      expect(hit?.destination).toBe('/index.html');
    });
  }

  it('o vercel.json traz as rotas legais (sincronizado com o gerador)', () => {
    for (const nome of LEGAIS) {
      const source = `/${nome}`;
      expect(vercel.rewrites.find((r) => r.source === source && r.destination === '/index.html')).toBeTruthy();
    }
  });
});
