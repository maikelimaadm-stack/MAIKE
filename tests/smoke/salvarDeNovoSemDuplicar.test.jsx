/**
 * Salvar de novo depois de a resposta se perder (sinal fraco) não grava em dobro: parceiro, bem, plano de manutenção,
 * categoria de manejo e ícone do mapa levam o MESMO id do aparelho em toda tentativa do mesmo formulário. Se a pessoa
 * mudou algo antes de salvar de novo, o que mudou é gravado no registro que já existe.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
vi.mock('@/config/runtimeConfig', async (o) => ({ .../** @type {any} */ (await o()), getNativeApiUrl: () => 'http://servidor' }));
vi.mock('@/lib/auth/nativeTokenStorage', async (o) => ({ .../** @type {any} */ (await o()), getNativeToken: () => 'tok', tokenLembrado: () => false }));
import { atualizarParceiro, criarParceiro } from '@/services/parceiroService';
import { completarBemCriado, criarBem } from '@/services/bemPatrimonialService';
import { alterarPlanoDoBem, criarPlanoDoBem } from '@/services/manutencaoBemService';
import { atualizarCategoriaManejo, criarCategoriaManejo } from '@/services/categoriaManejoService';
import { criarIcone } from '@/services/configuracaoIconeService';
import { criarSemDuplicar, novaTentativaDeCriacao } from '@/lib/offline/tentativaDeCriacao';
import { useTentativaDeCriacao } from '@/hooks/useTentativaDeCriacao';
import { syncOfflineEntityQueue } from '@/lib/offline/offlineEntityRuntime';
import { setOfflineTenant } from '@/lib/offline/offlineTenant';

/** O servidor: grava com o id do aparelho e, repetido, devolve o mesmo; a resposta das `perder` primeiras se perde. */
let gravados; let pedidos; let perder;
beforeEach(() => {
  setOfflineTenant('cli-1');
  gravados = new Map(); pedidos = []; perder = 1; let n = 0;
  vi.stubGlobal('fetch', async (url, o) => {
    const corpo = JSON.parse(o.body); pedidos.push([o.method, corpo]);
    let r;
    if (o.method === 'POST') {
      n += 1;
      const id = corpo.id ?? `srv-${n}`;
      if (!gravados.has(id)) gravados.set(id, { ...corpo, id, versao: 1, ...(corpo.tanques ? { tanques: corpo.tanques.map((t, i) => ({ ...t, id: `t${i}`, ativo: true, produtos: t.produto_ids.map((p) => ({ produto_id: p })) })) } : {}) });
      r = gravados.get(id);
    } else {
      const id = decodeURIComponent(String(url).split('/').at(-1));
      r = { ...gravados.get(id), ...corpo };
      gravados.set(id, r);
    }
    if (perder > 0) { perder -= 1; throw new TypeError('network'); }
    return new Response(JSON.stringify(r), { status: o.method === 'POST' ? 201 : 200 });
  });
});
const doServidor = () => [...gravados.values()];
const perdida = (p) => expect(p).rejects.toMatchObject({ code: 'API_PROVIDER_UNAVAILABLE' });

const PARCEIRO = { tipo_pessoa: 'Física', nome: 'JOÃO', telefone: '', papeis: ['fornecedor'] };
const BEM = { nome: 'TRATOR', natureza: 'MAQUINA', tipo_id: 't1', tanques: [{ identificador: 'PRINCIPAL', capacidade_litros: '100', produto_ids: ['d1'] }, { identificador: 'RESERVA', capacidade_litros: '20', produto_ids: [] }] };
const PLANO = { nome: 'TROCA DE ÓLEO', intervalo_dias: '180', empresa_id: 'emp-1', bem_id: 'b1' };
const CATEGORIA = { nome: 'novilha', sexo: 'Fêmea', especie: 'Bovino', curva_ganho_id: 'c1', idade_minima_meses: 0, idade_maxima_meses: 8 };
const salvar = {
  parceiro: (t, d) => criarSemDuplicar(t, d, (id) => criarParceiro('emp-1', d, id), async (r, m) => (await atualizarParceiro('emp-1', r, m)).registro),
  bem: (t, d) => criarSemDuplicar(t, d, (id) => criarBem('emp-1', d, id), (r, m) => completarBemCriado('emp-1', r, m)),
  plano: (t, d) => criarSemDuplicar(t, d, (id) => criarPlanoDoBem({ ...d, id }), (r) => alterarPlanoDoBem(r.id, d)),
  categoria: (t, d) => criarSemDuplicar(t, d, (id) => criarCategoriaManejo(d, { empresaId: 'emp-1', id }), (r) => atualizarCategoriaManejo(r.id, { ...d, faixa_idade_alterada: true }, { empresaId: 'emp-1' })),
};

describe('salvar de novo o mesmo formulário', () => {
  it.each([['parceiro', PARCEIRO], ['bem', BEM], ['plano', PLANO], ['categoria', CATEGORIA]])('%s: um registro só, sem edição à toa', async (qual, dados) => {
    const t = novaTentativaDeCriacao();
    const { id } = t;
    await perdida(salvar[qual](t, dados));
    expect((await salvar[qual](t, dados)).id).toBe(id);
    expect(doServidor()).toHaveLength(1);
    expect(pedidos.map(([m, c]) => [m, c.id])).toEqual([['POST', id], ['POST', id]]);
    // O formulário seguinte é outro registro.
    await salvar[qual](t, dados);
    expect(doServidor()).toHaveLength(2);
  });

  it.each([
    ['parceiro', PARCEIRO, { nome: 'JOÃO DA SILVA' }],
    ['plano', PLANO, { nome: 'TROCA DO FILTRO' }],
    ['categoria', CATEGORIA, { nome: 'VACA' }],
  ])('%s: o que a pessoa mudou antes de salvar de novo é gravado no mesmo registro', async (qual, dados, mudanca) => {
    const t = novaTentativaDeCriacao();
    await perdida(salvar[qual](t, dados));
    await salvar[qual](t, { ...dados, ...mudanca });
    expect(doServidor()).toHaveLength(1);
    expect(doServidor()[0].nome).toBe(mudanca.nome);
    expect(pedidos.map(([m]) => m)).toEqual(['POST', 'POST', 'PATCH']);
  });

  it('bem: só o que mudou; o tanque renomeado é o mesmo e o retirado fica inativo', async () => {
    const t = novaTentativaDeCriacao();
    await perdida(salvar.bem(t, BEM));
    await salvar.bem(t, { ...BEM, nome: 'TRATOR NOVO', tanques: [{ ...BEM.tanques[0], identificador: 'GRANDE' }] });
    const [metodo, corpo] = pedidos.at(-1);
    expect([metodo, corpo.nome, corpo.tipo_id]).toEqual(['PATCH', 'TRATOR NOVO', undefined]);
    expect(corpo.tanques.map((x) => [x.id, x.identificador, x.ativo])).toEqual([['t0', 'GRANDE', true], ['t1', 'RESERVA', false]]);
    expect(doServidor()).toHaveLength(1);
  });

  it('recusa do servidor (nada gravado): a correção vai na criação, sem edição', async () => {
    perder = 0;
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ code: 'REQUEST_VALIDATION_FAILED' }), { status: 400 }));
    const t = novaTentativaDeCriacao();
    await expect(salvar.parceiro(t, PARCEIRO)).rejects.toBeTruthy();
    vi.stubGlobal('fetch', original);
    await salvar.parceiro(t, { ...PARCEIRO, nome: 'MARIA' });
    expect(pedidos.map(([m]) => m)).toEqual(['POST']);
  });

  it('o registro foi criado e excluído no meio: a tentativa seguinte leva outro id', async () => {
    const t = novaTentativaDeCriacao();
    const { id } = t;
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ code: 'ID_DO_APARELHO_EXCLUIDO' }), { status: 409 }));
    await expect(salvar.parceiro(t, PARCEIRO)).rejects.toBeTruthy();
    expect(t.id).not.toBe(id);
  });

  it('ícone do mapa: sem resposta vai para a fila do aparelho e sobe com o mesmo id', async () => {
    const criado = await criarIcone({ tipo_entidade: 'Ponto', categoria: 'PORTEIRA', icone_url: 'data:x' });
    expect(criado._isOffline).toBe(true);
    await syncOfflineEntityQueue();
    expect(pedidos.map(([m, c]) => [m, c.id])).toEqual([['POST', criado.id], ['POST', criado.id]]);
    expect(doServidor()).toHaveLength(1);
  });

  it('cada formulário aberto tem o seu id; o mesmo enquanto ele está aberto', () => {
    const h = renderHook(({ epoca }) => useTentativaDeCriacao(epoca).id, { initialProps: { epoca: 1 } });
    const primeiro = h.result.current;
    h.rerender({ epoca: 1 });
    expect(h.result.current).toBe(primeiro);
    h.rerender({ epoca: 2 });
    expect(h.result.current).not.toBe(primeiro);
  });
});
