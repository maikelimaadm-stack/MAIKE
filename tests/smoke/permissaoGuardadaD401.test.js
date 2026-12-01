/**
 * D-PROD-401 — o usuário e a permissão guardados no aparelho que o app usa para abrir a tela antes de o servidor
 * responder: só os da MESMA conta e do MESMO tenant, e só o que o servidor deu por último.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const servidor = vi.hoisted(() => ({ usuario: null, permissoes: [], pedidos: 0 }));
vi.mock('@/apis/session', async (original) => ({
  .../** @type {any} */ (await original()),
  getCurrentUser: vi.fn(async () => {
    servidor.pedidos += 1;
    return servidor.usuario;
  }),
  listPermissoes: vi.fn(async () => {
    servidor.pedidos += 1;
    return servidor.permissoes;
  }),
}));

const { getCurrentUser, carregarPermissaoEfetiva, usuarioEPermissaoGuardados, sairDaSessaoNativa } = await import('@/services/sessionService');

const OPERADOR = { id: 'u1', login: 'vaqueiro', nome: 'Vaqueiro', administrador_fazenda: false, cliente_id: 'cli_1' };
const ADMIN = { id: 'u2', login: 'dono', nome: 'Dono', administrador_fazenda: true, cliente_id: 'cli_1' };
const LINHA = { id: 'p1', user_email: 'vaqueiro', is_admin: false, modulos_permitidos: ['pecuaria'], permissoes_telas: [], mobile_menu_ids: [] };

/** Uma abertura com internet: o servidor responde e o app guarda. */
const abrirComInternet = async (usuario, permissoes) => {
  servidor.usuario = usuario;
  servidor.permissoes = permissoes;
  await carregarPermissaoEfetiva(await getCurrentUser());
};

beforeEach(() => {
  localStorage.clear();
  servidor.pedidos = 0;
});

describe('D-PROD-401 — usuário e permissão guardados', () => {
  it('PG-01 depois de uma abertura com internet, devolve o usuário e a permissão da conta, sem ir ao servidor', async () => {
    await abrirComInternet(OPERADOR, [LINHA]);
    servidor.pedidos = 0;
    const g = usuarioEPermissaoGuardados({ clienteId: 'cli_1', login: 'vaqueiro' });
    expect(g?.usuario).toMatchObject({ login: 'vaqueiro', cliente_id: 'cli_1' });
    expect(g?.permissao).toMatchObject({ user_email: 'vaqueiro', modulos_permitidos: ['pecuaria'] });
    expect(g?.permissao.is_admin).not.toBe(true);
    expect(servidor.pedidos).toBe(0);
  });

  it('PG-02 administrador da fazenda: acesso total pelo papel guardado, mesmo sem linha de permissão', async () => {
    await abrirComInternet(ADMIN, []);
    expect(usuarioEPermissaoGuardados({ clienteId: 'cli_1', login: 'dono' })?.permissao.is_admin).toBe(true);
  });

  it('PG-03 nada guardado, conta comum sem linha, outro login ou outro tenant: null (espera o servidor)', async () => {
    expect(usuarioEPermissaoGuardados({ clienteId: 'cli_1', login: 'vaqueiro' })).toBeNull();
    await abrirComInternet(OPERADOR, []);
    expect(usuarioEPermissaoGuardados({ clienteId: 'cli_1', login: 'vaqueiro' })).toBeNull();
    await abrirComInternet(OPERADOR, [LINHA]);
    expect(usuarioEPermissaoGuardados({ clienteId: 'cli_1', login: 'outro' })).toBeNull();
    expect(usuarioEPermissaoGuardados({ clienteId: 'cli_2', login: 'vaqueiro' })).toBeNull();
    expect(usuarioEPermissaoGuardados({ clienteId: null, login: 'vaqueiro' })).toBeNull();
    expect(usuarioEPermissaoGuardados({ clienteId: 'cli_1', login: null })).toBeNull();
  });

  it('PG-04 a linha guardada de outra conta nunca serve; sair apaga tudo', async () => {
    await abrirComInternet(OPERADOR, [LINHA]);
    localStorage.setItem('maike_permissao_efetiva:cli_1:vaqueiro', JSON.stringify({ ...LINHA, user_email: 'dono', is_admin: true }));
    expect(usuarioEPermissaoGuardados({ clienteId: 'cli_1', login: 'vaqueiro' })).toBeNull();
    await abrirComInternet(OPERADOR, [LINHA]);
    sairDaSessaoNativa();
    expect(usuarioEPermissaoGuardados({ clienteId: 'cli_1', login: 'vaqueiro' })).toBeNull();
  });
});
