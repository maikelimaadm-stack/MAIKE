/** Produto, setor, marca, local, unidade e bebedouro mandam ao servidor a versão que a pessoa abriu (o servidor recusa se outra pessoa alterou). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const nativeRequest = vi.fn(async (_c, o) => ({ id: 'x', ...(o?.body ?? {}) }));
vi.mock('@/apis/_core/nativeHttpClient.js', async (original) => ({ ...(await original()), nativeRequest: (...a) => nativeRequest(...a) }));
beforeEach(() => nativeRequest.mockClear());
afterEach(() => vi.restoreAllMocks());

const V = '2026-12-20T10:00:00.000Z';
const corpos = () => nativeRequest.mock.calls.filter((c) => c[1]?.method === 'PATCH').map((c) => c[1].body);

describe('a versão vista vai na edição', () => {
  it.each([
    ['@/apis/setores/setorNativePort', { nome: 'A' }],
    ['@/apis/marcas/marcaNativePort', { nome: 'A' }],
    ['@/apis/unidades-medida/unidadeMedidaNativePort', { descricao: 'A' }],
    ['@/apis/locais-estoque/localEstoqueNativePort', { nome: 'A' }],
    ['@/apis/produtos/produtoNativePort', { nome_produto: 'A' }],
  ])('%s deixa passar versao_esperada na edição, nunca na criação', async (modulo, campos) => {
    const { operacoesNativas } = await import(/* @vite-ignore */ modulo);
    await operacoesNativas.update('r1', { ...campos, versao_esperada: V });
    await operacoesNativas.create({ ...campos, versao_esperada: V });
    expect(corpos()).toEqual([{ ...campos, versao_esperada: V }]);
    expect(nativeRequest.mock.calls.find((c) => c[1].method === 'POST')[1].body).not.toHaveProperty('versao_esperada');
  });

  it('as telas mandam a versão do registro aberto e releem a lista no conflito', () => {
    for (const tela of ['CadastroSetores', 'Marcas', 'UnidadesMedida', 'LocaisEstoque', 'Produtos']) {
      const fonte = readFileSync(`src/pages/${tela}.jsx`, 'utf8');
      expect(fonte, tela).toMatch(/\.\.\.versaoVista\(oldData\)/);
      expect(fonte, tela).toMatch(/oldData: controller\.editingItem/);
      expect(fonte, tela).toMatch(/alteradoPorOutraPessoa\(err\)\) queryClient\.invalidateQueries/);
    }
  });
});
