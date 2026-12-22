/**
 * D-PROD-702 / D-PROD-704 — apoio dos testes que lançam pela API e passam o diagnóstico de integridade a cada passo
 * (não é arquivo de teste): as ações do estoque e da Central, a fazenda com pastos e a conferência de zero achados.
 * Cada arquivo de teste roda no seu processo; `usarApp` liga estas ações ao servidor dele.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { acoes, docCom, montarTenant, opId, prisma } from './gestaoP3Cenario.mjs';

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof acoes>} */
let A;
/** @param {import('fastify').FastifyInstance} servidor @returns {ReturnType<typeof acoes>} as ações da Central no mesmo servidor */
export const usarApp = (servidor) => {
  app = servidor;
  A = acoes(app);
  return A;
};

/** O dia dos lançamentos de estoque destes cenários. */
export const DIA = '2027-06-10';

/** Todos os achados do cliente, pela rota, seguindo o cursor até a cobertura fechar. @param {string} token @returns {Promise<any[]>} */
const diagnosticar = async (token) => {
  const achados = [];
  let cursor = null;
  for (let volta = 0; volta < 50; volta += 1) {
    const r = await A.ok(A.req('GET', `/diagnostico/integridade?limite=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, token));
    assert.deepEqual(r.cobertura.com_erro, [], 'nenhuma regra pode falhar');
    achados.push(...r.achados);
    cursor = r.cobertura.proximo_cursor;
    if (!cursor) return achados;
  }
  return assert.fail('o diagnóstico não terminou');
};
const resumo = (achados) => achados.map((a) => `${a.codigo} ${a.motivo} ${a.entidade}:${a.registro_id} ${JSON.stringify(a.encontrado)}`);
/** O estado do cliente não tem nenhum achado. @param {{ token: string }} s @param {string} passo */
export const limpo = async (s, passo) => assert.deepEqual(resumo(await diagnosticar(s.token)), [], passo);

export const motivos = async (s) => {
  const ent = (await A.ok(A.req('GET', '/estoque/motivos-entrada', s.token))).items;
  const sai = (await A.ok(A.req('GET', '/estoque/motivos-saida', s.token))).items;
  return { compra: ent.find((m) => m.nome === 'Compra').id, perda: sai.find((m) => m.nome === 'Perda').id };
};
export const linhaEstoque = (produto, local, unidade, quantidade, extra = {}) => ({ produto_id: produto.id, local_estoque_id: local.id, unidade, quantidade, ...extra });
export const entrada = (s, m, e, itens, extra = {}) =>
  A.ok(A.req('POST', '/estoque/entradas', s.token, { empresa_id: e.id, operation_id: opId(), motivo_id: m.compra, data_entrada: DIA, itens, ...extra }), 201);
export const saida = (s, m, e, itens, extra = {}) =>
  A.ok(A.req('POST', '/estoque/saidas', s.token, { empresa_id: e.id, operation_id: opId(), motivo_id: m.perda, data_saida: DIA, itens, ...extra }), 201);
export const doc = (s, tipo, e, d, acao, extra = {}, status = 200) =>
  A.ok(A.req(acao === 'editar' ? 'PATCH' : 'POST', `/estoque/${tipo}/${d.id}${acao === 'editar' ? '' : `/${acao}`}`, s.token, { empresa_id: e.id, versao: d.versao, operation_id: opId(), ...extra }), status);

export const retificar = (s, d, corpo) => A.ok(A.req('POST', `/operacoes-financeiras/${d.id}/retificar`, s.token, { ...corpo, versao: d.versao, operation_id: opId(), motivo: 'correção do valor' }));
export const excluirLancamento = (s, d, e) => A.ok(A.req('POST', `/operacoes-financeiras/${d.id}/excluir`, s.token, { empresa_id: e.id, versao: d.versao, operation_id: opId(), motivo: 'lançado em dobro' }));
/** A compra da Central com desconto e acréscimo por linha (o `docCom` do cenário não os repassa). */
export const compraComAjustes = (e, local, itens, extra) => {
  const base = docCom(e, local, itens, extra);
  return { ...base, itens: base.itens.map((l, i) => ({ ...l, ...(itens[i].desconto ? { desconto: itens[i].desconto } : {}), ...(itens[i].acrescimo ? { acrescimo: itens[i].acrescimo } : {}) })) };
};

/** Fazenda com dois pastos do mesmo setor, um cocho e uma natureza de compra. */
export const montarPecuaria = async () => {
  const s = await montarTenant(app);
  const base = { cliente_id: s.c, empresa_id: s.e1.id };
  const p = prisma();
  const setor = await p.setor.create({ data: { ...base, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n, nome) => p.areaPastagem.create({ data: { ...base, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  const x = { ...s, setor, pastoA: await area(1, 'PASTO A'), pastoB: await area(2, 'PASTO B') };
  const cocho = await p.pontoSuplementacao.create({ data: { ...base, numero_ponto: `C-${randomUUID().slice(0, 6)}`, nome_ponto: 'COCHO 1', categoria_ponto: 'COCHO' } });
  const comprar = (extra = {}) => A.ok(A.req('POST', '/lotes', s.token, {
    empresa_id: s.e1.id, setor_id: setor.id, area_destino_id: x.pastoA.id, area_atual_id: x.pastoA.id, data_entrada: '2027-05-10', tipo: 'Compra', status: 'Ativo',
    fornecedor_id: s.e1.forn.id, fornecedor_nome: 'Fazenda vizinha', linhas: [{ categoria: 'Garrote 13 a 24 meses', sexo: 'Macho', cabecas: 40, peso_medio_kg: 300 }],
    preco_forma: 'por_cabeca', preco_valor: 3000, valor_frete: 2000, ...extra,
  }), 201);
  const mapa = (rota, tipo, pasto, dia, extra) => A.ok(A.req('POST', `/movimentacoes-mapa/comandos/${rota}`, s.token, { operation_id: opId(), tipo, empresa_id: s.e1.id, area_id: pasto.id, data_movimentacao: dia, ...extra }), 201);
  const transferir = (posicao, quantidade, dia) => A.ok(A.req('POST', '/rebanho/comandos/transferencia', s.token, {
    operation_id: opId(), empresa_id: s.e1.id, area_destino_id: x.pastoB.id, data_movimentacao: dia, itens: [{ posicao_id: posicao.id, quantidade }],
  }), 201);
  const desfazer = (movimentacao, rota) => A.req('POST', `/movimentacoes-mapa/${movimentacao.id}/${rota}`, s.token, { operation_id: opId(), motivo: 'lançado errado' });
  return { ...x, cocho, comprar, mapa, transferir, desfazer };
};
