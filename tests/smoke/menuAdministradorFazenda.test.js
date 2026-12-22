/**
 * Menu administrativo só para o administrador da fazenda (D-PROD-77).
 *
 * Antes, o menu decidia "administrador" por `Permissao.is_admin` — e a
 * permissão mínima nativa marca `is_admin: true` para quem não tem registro, o
 * que mostrava Usuários, Permissões e Configurações Gerais a qualquer conta.
 * Agora vale só o papel relido do banco pelo servidor (`/auth/contexto`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

import { PAGINAS_SO_ADMINISTRADOR, DEFAULT_MENU } from '../../src/lib/menuConfig.js';
import * as sessao from '../../src/services/sessionService.js';

const { ehAdministrador, permissaoEfetiva } = sessao;

const codigoDe = (rel) =>
  readFileSync(rel, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('ADM — menu administrativo pelo papel do servidor', () => {
  it('ADM-01 Usuários, Permissões e Mapa e ícones são só do administrador', () => {
    const adm = DEFAULT_MENU.find((m) => m.id === 'administracao').submenu.map((p) => p.id);
    for (const id of ['adm-usuarios', 'adm-permissoes', 'adm-configuracoes', 'adm-mak-studio']) {
      expect(adm).toContain(id);
      expect(PAGINAS_SO_ADMINISTRADOR).toContain(id);
    }
  });

  it('ADM-02 conta sem registro de permissão NÃO recebe nada (antes: is_admin: true por fallback)', () => {
    expect(sessao.permissaoMinimaNativa).toBeUndefined();
    expect(permissaoEfetiva({ login: 'vaqueiro', administrador_fazenda: false }, null)).toBeNull();
    // `is_admin` da linha é concessão de telas, nunca papel de administrador da fazenda.
    expect(ehAdministrador({ login: 'vaqueiro', administrador_fazenda: false })).toBe(false);
    expect(ehAdministrador({ login: 'maike', administrador_fazenda: true })).toBe(true);
    expect(permissaoEfetiva({ login: 'maike', administrador_fazenda: true }, null)?.is_admin).toBe(true);
  });

  it('ADM-03 o Layout filtra o menu e bloqueia a URL direta pelo papel', () => {
    const layout = codigoDe('src/Layout.jsx');
    expect(layout).toMatch(/const isAdminUser = React\.useMemo\(\(\) => ehAdministrador\(user\)/);
    expect(layout).toMatch(/PAGINAS_SO_ADMINISTRADOR\.includes\(pageId\) \|\| isAdminUser/);
    expect(layout).toMatch(/if \(!podeVerPagina\(item\.id, moduleId\)\) return null;/);
    // D-PROD-405/408: a URL direta passa por podeVerEstaTela, que começa pela mesma regra (podeVerPagina) e só acrescenta
    // os pedidos do Cadastro do Mapa ao editor do Mapa Geral (lote, "+ Novo", "Editar no mapa")
    expect(layout).toMatch(/if \(podeVerEstaTela\(currentMenuPage\)\)/);
    expect(layout).toMatch(/const podeVerEstaTela = React\.useCallback\(\s*\(pagina\) => \{\s*if \(podeVerPagina\(pagina\.id, pagina\.moduleId\)\) return true;/);
    // D-PROD-408: o resto vale só para um pedido do Cadastro do Mapa ao editor, com a tela do cadastro e a ação que o
    // pedido exige (o administrador pelo papel real, como acima)
    expect(layout).toMatch(/lerPedido\(location\.search\)/);
    expect(layout).toMatch(/podeVerPagina\("pec-mapa-cadastro", pagina\.moduleId\)\s*&& \(isAdminUser \|\| canPerformAction\(normalizedPermissions, "pec-mapa-cadastro", pagina\.moduleId, permissaoDoPedido\(pedido\)\)\)/);
    expect(layout).not.toMatch(/isAdminUser[^\n]*is_admin/);
  });

  it('ADM-04 o usuário da sessão carrega administrador_fazenda vindo do /auth/contexto', () => {
    const api = codigoDe('src/apis/session/nativeSessionApi.js');
    expect(api).toMatch(/administrador_fazenda: contexto\.administrador_fazenda === true/);
  });
});
