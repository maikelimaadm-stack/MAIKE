/**
 * D-PROD-680 — Sistema, etapa 10: as peças da organização do sistema conferidas juntas.
 *
 * O que outras suítes já cobrem e aqui não se repete: telas em 17 larguras no navegador (`larguras.spec`, D-PROD-693),
 * permissão de cada tela no shell (`permissoesPontaAPonta`), dono protegido no servidor (DN-02b), girar o tablet
 * (`girarTabletD656`). Aqui: a matriz de papéis da auditoria (seção 18) nas Configurações e no menu da conta, o
 * aparelho sem internet (troca de empresa, sincronização, apagar cópias, preferências) e as faixas nas larguras
 * de referência do plano de testes.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { categoriasVisiveis } from '@/lib/configuracoes/categorias';
import { montarMenuDaConta } from '@/lib/conta/menuDaConta';
import { PAGINAS_SO_ADMINISTRADOR, getMenuModules } from '@/lib/menuConfig';
import { canAccessPage } from '@/lib/permissions';
import { ehAdministrador, permissaoEfetiva } from '@/services/sessionService';
import { planoDaTrocaDeEmpresa } from '@/lib/empresa/trocarEmpresa';
import { estadoDaSincronizacao } from '@/lib/offline/estadoDaSincronizacao';
import { podeApagarCopias } from '@/lib/offline/apagarCopiasDoAparelho';
import { resolverContratos, lerPreferenciasDeAparencia, salvarPreferenciaDeAparencia, CHAVE_APARENCIA } from '@/lib/preferencias/contratos';
import { faixaDaLargura } from '@/lib/tela/faixas';

/** Os seis papéis da matriz (auditoria, seção 18), como o login devolve o usuário. */
const PAPEIS = {
  dono: { administrador_fazenda: true, is_admin: true },
  administrador: { administrador_fazenda: true, is_admin: true },
  acessoTotal: { administrador_fazenda: false, is_admin: true },
  operacional: { administrador_fazenda: false, is_admin: false },
  leitura: { administrador_fazenda: false, is_admin: false },
  semPermissao: { administrador_fazenda: false, is_admin: false },
};
const SO_ADMINISTRACAO = new Set(['dono', 'administrador']);

const categoriasDo = (usuario) =>
  categoriasVisiveis({ administrador: ehAdministrador(usuario), temaPreferencia: 'sistema', naoEnviados: 0, versao: '1.0.0', online: true })
    .map((c) => c.categoria.id);

afterEach(() => {
  localStorage.clear();
});

describe('D-PROD-680 — matriz de papéis nas Configurações', () => {
  for (const [papel, usuario] of Object.entries(PAPEIS)) {
    it(`${papel}: Configurações traz só o que é da pessoa; a Administração do menu, só para dono e administrador`, () => {
      expect(categoriasDo(usuario)).toEqual(['aparencia', 'regiao', 'sincronizacao', 'ajuda']);
      // D-PROD-729: o que saiu de Configurações continua no módulo Administração, com a mesma regra de quem vê.
      const permissao = permissaoEfetiva({ login: papel, ...usuario }, { user_email: papel, is_admin: usuario.is_admin });
      const modulo = getMenuModules().find((m) => m.id === 'administracao');
      const vistas = modulo.pages
        .filter((tela) => (!PAGINAS_SO_ADMINISTRADOR.includes(tela.id) || ehAdministrador(usuario)) && canAccessPage(permissao, tela.id, 'administracao'))
        .map((tela) => tela.url);
      if (SO_ADMINISTRACAO.has(papel)) expect(vistas).toEqual(['Empresa', 'ConfiguracoesGerais', 'Usuarios', 'Permissoes', 'MakStudio', 'Lixeira']);
      else expect(vistas).toEqual(papel === 'acessoTotal' ? ['Empresa', 'Lixeira'] : []);
    });
  }

  it('acesso total (is_admin) não é administrador: não vê usuários, permissões nem fuso', () => {
    expect(ehAdministrador(PAPEIS.acessoTotal)).toBe(false);
    expect(ehAdministrador(null)).toBe(false);
  });

  it('o menu da conta é o mesmo para todos os papéis (a permissão fica nas telas)', () => {
    const ids = (m) => m.flatMap((g) => [g.id, ...(g.filhos ?? []).map((f) => f.id)]);
    const base = ids(montarMenuDaConta({ nome: 'Ana', email: 'a@x', empresas: [{ id: 'e1', nome: 'Fazenda 1' }], empresaSelecionada: 'e1' }));
    expect(base).toContain('minha-conta');
    expect(base).toContain('central-de-configuracoes');
    expect(new Set(base).size).toBe(base.length);
  });
});

describe('D-PROD-680 — aparelho sem internet', () => {
  it('troca de empresa com registros esperando: avisa, não bloqueia e não pergunta sem edição aberta', () => {
    const plano = planoDaTrocaDeEmpresa({ registroAberto: true, registroEmEdicao: false, naoEnviados: 3 });
    expect(plano.confirmar).toBeNull();
    expect(plano.fecharRegistro).toBe(true);
    expect(plano.aviso).toMatch(/3 registros aguardam/);
  });

  it('com edição aberta, a troca pede confirmação antes de descartar', () => {
    const plano = planoDaTrocaDeEmpresa({ registroAberto: true, registroEmEdicao: true, naoEnviados: 0 });
    expect(plano.confirmar?.perigo).toBe(true);
    expect(plano.aviso).toBeNull();
  });

  it('sincronização mostra "sem internet" com a contagem, e apagar cópias fica bloqueado', () => {
    const fila = { aguardando: 2, atencao: 0, enviando: false, itens: [], outrosAguardando: 0, carregado: true };
    expect(estadoDaSincronizacao({ online: false, fila })).toMatchObject({ estado: 'offline', quantos: 2 });
    expect(podeApagarCopias({ online: false, naoEnviados: 0 }).pode).toBe(false);
    expect(podeApagarCopias({ online: true, naoEnviados: 2 }).pode).toBe(false);
  });

  it('preferências de aparência são gravadas e aplicadas sem servidor, e o html diz que está sem conexão', () => {
    const campo = Object.keys(lerPreferenciasDeAparencia())[0];
    const atual = lerPreferenciasDeAparencia()[campo];
    salvarPreferenciaDeAparencia(/** @type {any} */ (campo), atual);
    expect(localStorage.getItem(CHAVE_APARENCIA)).not.toBeNull();
    const contratos = resolverContratos(lerPreferenciasDeAparencia(), { online: false, largura: 390, contrasteAlto: false, menosMovimento: false });
    expect(contratos['data-conexao']).toBe('offline');
    expect(contratos['data-faixa']).toBe('celular');
  });
});

describe('D-PROD-680 — faixas nas larguras do plano de testes', () => {
  it.each([
    [320, 'celular'], [390, 'celular'], [640, 'celular'], [767, 'celular'],
    [768, 'tablet'], [820, 'tablet'], [1023, 'tablet'],
    [1024, 'computador'], [1180, 'computador'], [1280, 'computador'], [1920, 'computador'],
  ])('%i px → %s', (largura, faixa) => {
    expect(faixaDaLargura(largura)).toBe(faixa);
  });
});
