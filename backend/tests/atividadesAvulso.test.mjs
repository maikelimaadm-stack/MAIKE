/**
 * D-PROD-531 — lançamento de atividade SEM planejamento (avulso), contra PostgreSQL real e HTTP autenticado (`app.inject`).
 *
 * - lançar, listar, editar e excluir (lógico) o avulso; recusas de pasto, data, quantidade e corpo;
 * - tenancy: outra conta não vê, não edita, não exclui e não lança na fazenda de outra; `cliente_id` no corpo recusa;
 * - idempotência por `operation_id` (repetir devolve o mesmo; outro corpo, conflito);
 * - CHECK do banco: todo lançamento tem etapa OU (pasto + tipo);
 * - produto: a baixa e a devolução do estoque pelo motor, e o lote automático FEFO (o vencido primeiro, sem pedir
 *   confirmação nem recusar);
 * - unidade de lançamento (D-PROD-310): `unidade_lancamento` + `quantidade_lancamento` no avulso e no planejamento;
 * - opções do produto: `locais_estoque_ids` traz só os depósitos com registro do produto, mesmo com saldo zero.
 *
 * Depende da migration 20261219100000_atividades_avulsa (D-PROD-531): o banco de teste aplica todas.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();

before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const razao = (r) => r.json().reason ?? r.json().details?.reason;
const hojeReal = () => new Date().toISOString().slice(0, 10);
const opId = () => `op-${randomUUID()}`;
let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
  const produto = (nome, extra = {}) =>
    prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: 'KG', ...extra } });
  const ureia = await produto('Ureia');
  const vermifugo = await produto('Vermifugo');
  const nunca = await produto('Nunca entrou');
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const barracao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Barracão' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const ok = async (r, status = 200) => {
    const resp = await r;
    assert.equal(resp.statusCode, status, resp.body);
    return resp.json();
  };
  await ok(req('PATCH', `/produtos/${ureia.id}`, { unidades_conversao: [{ sigla: 'SACO', operacao: 'MULTIPLICA', fator: '25' }] }));
  await ok(req('PATCH', `/produtos/${vermifugo.id}`, { controla_lote: true, controla_validade: true }));
  const compra = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = (p, local, kg, custo, lote = null, validade = null) =>
    ok(req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: opId(), motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: p.id, local_estoque_id: local.id, unidade: 'KG', quantidade: kg, custo_unitario: custo, lote_fabricante: lote, data_validade: validade }],
    }), 201);
  const g = await ok(req('POST', '/grupos-atividade', { nome_grupo: 'Trato do pasto' }), 201);
  const tipo = (nome, pede_produto, medido_em = 'HA') =>
    ok(req('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em, pede_produto }), 201);
  const tipoAdubacao = await tipo('Adubação', true);
  const tipoRocada = await tipo('Roçada', false);
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const area = (nome, tamanho = 60, empresa = e) =>
    prisma().areaPastagem.create({
      data: { cliente_id: c, empresa_id: empresa.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome, tamanho_hectares: tamanho, tipo_cultura: 'Pastagem', ativo: true },
      select: { id: true, nome: true },
    });
  const pasto = await area('PASTO 1');
  const saldo = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id } })).estoque_atual);
  const conferenciaLimpa = async () => {
    const rec = await ok(req('GET', `/estoque-fisico/reconciliacao?empresa_id=${e.id}`));
    assert.deepEqual(rec.achados, [], JSON.stringify(rec.achados).slice(0, 800));
  };
  const lancarAvulso = (corpoExtra = {}) =>
    req('POST', '/processos-area/avulsos', { empresa_id: e.id, area_id: pasto.id, tipo_atividade_id: tipoAdubacao.id, data: '2027-06-10', quantidade: 20, ...corpoExtra });
  return { adm, c, e, e2, ureia, vermifugo, nunca, galpao, barracao, req, ok, entrar, tipoAdubacao, tipoRocada, area, pasto, saldo, conferenciaLimpa, lancarAvulso };
};

const linha = (x, produto, quantidade, local = x.galpao) => ({ produto_id: produto.id, local_estoque_id: local.id, unidade: 'KG', quantidade });

describe('D-PROD-531 — avulso: lançar, listar, editar e excluir', () => {
  test('lançar sem produto grava o pasto e o tipo; a lista traz o avulso e filtra por pasto, tipo e período', async () => {
    const x = await cenario();
    const r = await x.lancarAvulso({ observacao: 'beira do córrego' });
    assert.equal(r.statusCode, 201, r.body);
    const a = r.json();
    assert.deepEqual([a.avulso, a.area_id, a.area_nome, a.tipo_atividade_id, a.tipo_atividade_nome, a.data, a.quantidade, a.medido_em, a.observacao], [
      true, x.pasto.id, 'PASTO 1', x.tipoAdubacao.id, 'ADUBAÇÃO', '2027-06-10', 20, 'HA', 'BEIRA DO CÓRREGO',
    ]);
    const gravado = await prisma().apontamentoAtividade.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: a.id } } });
    assert.equal(gravado.processo_area_etapa_id, null);

    const outroPasto = await x.area('PASTO 2', 30);
    await x.ok(x.req('POST', '/processos-area/avulsos', { empresa_id: x.e.id, area_id: outroPasto.id, tipo_atividade_id: x.tipoRocada.id, data: '2027-05-01', quantidade: 10 }), 201);
    const todos = await x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}`));
    assert.deepEqual(todos.map((i) => i.area_nome), ['PASTO 1', 'PASTO 2'], 'mais recente primeiro');
    assert.deepEqual((await x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}&area_id=${outroPasto.id}`))).map((i) => i.tipo_atividade_nome), ['ROÇADA']);
    assert.deepEqual((await x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}&tipo_atividade_id=${x.tipoAdubacao.id}`))).map((i) => i.id), [a.id]);
    assert.deepEqual((await x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}&de=2027-06-01&ate=2027-06-30`))).map((i) => i.id), [a.id]);
    assert.deepEqual(await x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e2.id}`)), [], 'outra fazenda: nada');
    assert.equal((await x.req('GET', '/processos-area/avulsos')).statusCode, 400, 'sem a fazenda recusa');
  });

  test('recusas: data futura, mais ha que o pasto, pasto de outra fazenda, quantidade zero, cliente_id no corpo (nada gravado)', async () => {
    const x = await cenario();
    const futura = await x.lancarAvulso({ data: '2027-07-01' });
    assert.deepEqual([futura.statusCode, razao(futura)], [422, 'data_futura']);
    const passou = await x.lancarAvulso({ quantidade: 61 });
    assert.deepEqual([passou.statusCode, razao(passou)], [422, 'avulso_quantidade_passou_area']);
    const pastoE2 = await x.area('PASTO DA FAZENDA 2', 50, x.e2);
    const outra = await x.lancarAvulso({ area_id: pastoE2.id });
    assert.deepEqual([outra.statusCode, razao(outra)], [422, 'avulso_area_nao_encontrada']);
    const zero = await x.lancarAvulso({ quantidade: 0 });
    assert.notEqual(zero.statusCode, 201, zero.body);
    const tenant = await x.lancarAvulso({ cliente_id: 'outro' });
    assert.equal(tenant.statusCode, 400, tenant.body);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0);
  });

  test('com produto: baixa pelo motor; repetir a operation_id devolve o mesmo; outro corpo, conflito; sem operation_id, recusa', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '100', '2');
    const sem = await x.lancarAvulso({ produtos: [linha(x, x.ureia, '40')] });
    assert.deepEqual([sem.statusCode, razao(sem)], [422, 'operation_id_obrigatorio']);
    const corpo = { operation_id: opId(), produtos: [linha(x, x.ureia, '40')] };
    const r = await x.lancarAvulso(corpo);
    assert.equal(r.statusCode, 201, r.body);
    const a = r.json();
    assert.deepEqual(a.produtos.map((l) => [l.produto_nome, l.local_nome, l.quantidade, l.quantidade_estoque, l.valor_total]), [['Ureia', 'Galpão', 40, 40, 80]]);
    assert.equal(await x.saldo(x.ureia), 60);
    const mov = await prisma().movimentacaoEstoque.findFirst({ where: { cliente_id: x.c, origem_sistema: 'processo_area' } });
    assert.deepEqual([mov.tipo_movimentacao, mov.lancamento_origem_id, mov.data_movimentacao.toISOString().slice(0, 10)], ['Saída', a.id, '2027-06-10']);

    const rep = await x.lancarAvulso(corpo);
    assert.equal(rep.statusCode, 201, rep.body);
    assert.equal(rep.json().id, a.id);
    assert.equal(await x.saldo(x.ureia), 60);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 1);
    const outro = await x.lancarAvulso({ ...corpo, quantidade: 10 });
    assert.deepEqual([outro.statusCode, outro.json().code], [409, 'IDEMPOTENCY_CONFLICT']);
    await x.conferenciaLimpa();
  });

  test('editar: quantidade sem produto muda; data com produto recusa; trocar os produtos estorna e lança de novo', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '100', '2');
    const a = await x.ok(x.lancarAvulso({ operation_id: opId(), produtos: [linha(x, x.ureia, '40')] }), 201);
    const url = `/processos-area/avulsos/${a.id}`;
    const data = await x.req('PATCH', url, { data: '2027-06-11' });
    assert.deepEqual([data.statusCode, razao(data)], [422, 'data_com_produto']);
    const qtd = await x.ok(x.req('PATCH', url, { quantidade: 25 }));
    assert.deepEqual([qtd.quantidade, qtd.produtos.length], [25, 1]);
    const troca = await x.ok(x.req('PATCH', url, { data: '2027-06-11', operation_id: opId(), produtos: [linha(x, x.ureia, '30')] }));
    assert.deepEqual([troca.data, troca.produtos.map((l) => l.quantidade)], ['2027-06-11', [30]]);
    assert.equal(await x.saldo(x.ureia), 70);
    assert.equal(await prisma().apontamentoAtividadeProduto.count({ where: { cliente_id: x.c } }), 2, 'a linha estornada fica');
    await x.conferenciaLimpa();
  });

  test('D-PROD-554: duas edições ao mesmo tempo num avulso sem produto não dão baixa em dobro (a segunda estorna a primeira)', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '100', '2');
    const a = await x.ok(x.lancarAvulso(), 201);
    const url = `/processos-area/avulsos/${a.id}`;
    const [r1, r2] = await Promise.all([
      x.req('PATCH', url, { operation_id: opId(), produtos: [linha(x, x.ureia, '30')] }),
      x.req('PATCH', url, { operation_id: opId(), produtos: [linha(x, x.ureia, '30')] }),
    ]);
    assert.deepEqual([r1.statusCode, r2.statusCode], [200, 200], `${r1.body} | ${r2.body}`);
    assert.equal(await x.saldo(x.ureia), 70, 'só a última lista vale: 30 de baixa, não 60');
    const vigentes = await prisma().apontamentoAtividadeProduto.count({ where: { cliente_id: x.c, apontamento_atividade_id: a.id, movimentacao_estorno_id: null } });
    assert.equal(vigentes, 1, 'uma linha em vigor; a outra estornada');
    await x.conferenciaLimpa();
  });

  test('D-PROD-554: editar e excluir ao mesmo tempo devolvem tudo ao estoque (nada fica baixado sem lançamento)', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '100', '2');
    const a = await x.ok(x.lancarAvulso(), 201);
    const url = `/processos-area/avulsos/${a.id}`;
    const [ed, del] = await Promise.all([
      x.req('PATCH', url, { operation_id: opId(), produtos: [linha(x, x.ureia, '30')] }),
      x.req('DELETE', url),
    ]);
    assert.equal(del.statusCode, 204, del.body);
    assert.ok([200, 404].includes(ed.statusCode), ed.body);
    assert.equal(await x.saldo(x.ureia), 100);
    await x.conferenciaLimpa();
  });

  test('excluir: lógico, devolve o estoque, some da lista; excluir de novo, 404', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '100', '2');
    const a = await x.ok(x.lancarAvulso({ operation_id: opId(), produtos: [linha(x, x.ureia, '40')] }), 201);
    assert.equal(await x.saldo(x.ureia), 60);
    const del = await x.req('DELETE', `/processos-area/avulsos/${a.id}`);
    assert.equal(del.statusCode, 204, del.body);
    assert.equal(await x.saldo(x.ureia), 100);
    const gravado = await prisma().apontamentoAtividade.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: a.id } } });
    assert.ok(gravado.excluido_em, 'exclusão lógica');
    assert.ok((await prisma().apontamentoAtividadeProduto.findFirst({ where: { cliente_id: x.c } })).movimentacao_estorno_id, 'a linha ganha o estorno');
    assert.deepEqual(await x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}`)), []);
    assert.equal((await x.req('DELETE', `/processos-area/avulsos/${a.id}`)).statusCode, 404);
    assert.equal((await x.req('PATCH', `/processos-area/avulsos/${a.id}`, { quantidade: 5 })).statusCode, 404);
    await x.conferenciaLimpa();
  });
});

describe('D-PROD-531 — avulso: tenancy e o CHECK do banco', () => {
  test('outra conta não vê, não edita, não exclui e não lança na fazenda de outra', async () => {
    const x = await cenario();
    const a = await x.ok(x.lancarAvulso(), 201);
    const y = await cenario();
    assert.deepEqual(await y.ok(y.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}`)), []);
    assert.equal((await y.req('PATCH', `/processos-area/avulsos/${a.id}`, { quantidade: 5 })).statusCode, 404);
    assert.equal((await y.req('DELETE', `/processos-area/avulsos/${a.id}`)).statusCode, 404);
    const invade = await y.req('POST', '/processos-area/avulsos', { empresa_id: x.e.id, area_id: x.pasto.id, tipo_atividade_id: x.tipoAdubacao.id, data: '2027-06-10', quantidade: 5 });
    assert.ok(invade.statusCode >= 400 && invade.statusCode < 500, invade.body);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: y.c } }), 0);
    const intacto = await prisma().apontamentoAtividade.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: a.id } } });
    assert.deepEqual([Number(intacto.quantidade), intacto.excluido_em], [20, null]);
  });

  test('CHECK: sem etapa e sem pasto + tipo, o banco recusa; com pasto sem o tipo, também', async () => {
    const x = await cenario();
    const base = { cliente_id: x.c, empresa_id: x.e.id, data: new Date('2027-06-10T00:00:00.000Z'), quantidade: 1, medido_em: 'HA', usuario_id: 'u', usuario_nome: 'U' };
    await assert.rejects(prisma().apontamentoAtividade.create({ data: base }), /etapa_ou_avulso_check|23514|check constraint/i);
    await assert.rejects(prisma().apontamentoAtividade.create({ data: { ...base, area_id: x.pasto.id, area_nome: 'PASTO 1' } }), /etapa_ou_avulso_check|23514|check constraint/i);
    const certo = await prisma().apontamentoAtividade.create({
      data: { ...base, area_id: x.pasto.id, area_nome: 'PASTO 1', tipo_atividade_id: x.tipoAdubacao.id, tipo_atividade_nome: 'Adubação' },
    });
    assert.ok(certo.id);
  });
});

describe('D-PROD-531 — lote automático (FEFO) no lançamento da atividade', () => {
  test('sem escolher lote, sai o que vence primeiro; o vencido vai primeiro e não pede confirmação nem recusa', async () => {
    const x = await cenario();
    await x.entrar(x.vermifugo, x.galpao, '10', '3', 'VELHO', '2027-01-10');
    await x.entrar(x.vermifugo, x.galpao, '50', '6', 'B', '2027-08-01');
    await x.entrar(x.vermifugo, x.galpao, '100', '4', 'A', '2027-12-31');
    const r = await x.lancarAvulso({ operation_id: opId(), produtos: [linha(x, x.vermifugo, '20')] });
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().produtos[0].valor_total, 90, '10 × 3 (VELHO) + 10 × 6 (B)');
    const lotes = await prisma().estoqueLoteNota.findMany({ where: { produto_id: x.vermifugo.id }, orderBy: { lote_fabricante: 'asc' } });
    assert.deepEqual(lotes.map((l) => [l.lote_fabricante, Number(l.quantidade_disponivel), l.status]), [
      ['A', 100, 'Disponivel'],
      ['B', 40, 'Disponivel'],
      ['VELHO', 0, 'Esgotado'],
    ]);
    // Excluir devolve aos mesmos lotes.
    assert.equal((await x.req('DELETE', `/processos-area/avulsos/${r.json().id}`)).statusCode, 204);
    const depois = await prisma().estoqueLoteNota.findMany({ where: { produto_id: x.vermifugo.id, status: 'Disponivel' } });
    assert.equal(depois.reduce((s, l) => s + Number(l.quantidade_disponivel), 0), 160);
    await x.conferenciaLimpa();
  });
});

describe('D-PROD-310 / D-PROD-531 — unidade de lançamento no produto da atividade', () => {
  test('avulso: 2 SACO = 50 KG; a linha mostra a unidade de lançamento; a conta divergente recusa', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '100', '2');
    const saco = (extra = {}) => ({ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade_lancamento: 'SACO', quantidade_lancamento: '2', ...extra });
    const div = await x.lancarAvulso({ operation_id: opId(), produtos: [saco({ quantidade: '40' })] });
    assert.deepEqual([div.statusCode, div.json().code, razao(div)], [422, 'UNIDADE_LANCAMENTO_INVALIDA', 'quantidade_divergente']);
    const numero = await x.lancarAvulso({ operation_id: opId(), produtos: [saco({ quantidade_lancamento: 2 })] });
    assert.equal(numero.statusCode, 400, numero.body);
    const r = await x.lancarAvulso({ operation_id: opId(), produtos: [saco({ quantidade: '50' })] });
    assert.equal(r.statusCode, 201, r.body);
    const l = r.json().produtos[0];
    assert.deepEqual([l.unidade, l.quantidade_estoque, l.unidade_lancamento, l.quantidade_lancamento, l.fator_lancamento], ['SACO', 50, 'SACO', '2.0000', '25.0000']);
    assert.equal(await x.saldo(x.ureia), 50);
    const kg = await x.lancarAvulso({ operation_id: opId(), produtos: [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade_lancamento: 'KG', quantidade_lancamento: '5' }] });
    assert.equal(kg.statusCode, 201, kg.body);
    assert.deepEqual([kg.json().produtos[0].unidade_lancamento, kg.json().produtos[0].quantidade_estoque], [null, 5]);
    assert.equal(await x.saldo(x.ureia), 45);
    await x.conferenciaLimpa();
  });

  test('planejamento: o mesmo corpo na etapa baixa 50 KG (pela conversão, também pelo id dela)', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '200', '2');
    const m = await x.ok(x.req('POST', '/modelos-processo', { nome: `Reforma ${++seq}`, vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: x.tipoAdubacao.id }] }), 201);
    const [processo] = await x.ok(x.req('POST', '/processos-area', { modelo_processo_id: m.id, area_ids: [x.pasto.id], data_inicio: '2027-01-05' }), 201);
    const url = `/processos-area/${processo.id}/etapas/${processo.etapas[0].id}/apontamentos`;
    const r = await x.req('POST', url, {
      data: '2027-01-10', quantidade: 20, operation_id: opId(),
      produtos: [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade_lancamento: 'SACO', quantidade_lancamento: '2' }],
    });
    assert.equal(r.statusCode, 201, r.body);
    const l = r.json().etapas[0].apontamentos[0].produtos[0];
    assert.deepEqual([l.quantidade_estoque, l.unidade_lancamento, l.quantidade_lancamento], [50, 'SACO', '2.0000']);
    assert.equal(await x.saldo(x.ureia), 150);
    const conv = await prisma().produtoUnidadeConversao.findFirst({ where: { produto_id: x.ureia.id, sigla: 'SACO' } });
    const porId = await x.req('POST', url, {
      data: '2027-01-11', quantidade: 10, operation_id: opId(),
      produtos: [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade_lancamento: conv.id, quantidade_lancamento: '1' }],
    });
    assert.equal(porId.statusCode, 201, porId.body);
    assert.equal(await x.saldo(x.ureia), 125);
    await x.conferenciaLimpa();
  });
});

describe('D-PROD-531 — depósitos do produto nas opções: só os com registro, mesmo com saldo zero', () => {
  test('as opções de produto do Lançar, da entrada/saída do estoque e do financeiro mandam locais_estoque_ids', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '10', '2');
    await x.entrar(x.ureia, x.barracao, '5', '2');
    // Zera a Ureia no Barracão: o depósito continua (já teve registro do produto).
    await x.ok(x.lancarAvulso({ operation_id: opId(), produtos: [linha(x, x.ureia, '5', x.barracao)] }), 201);
    const porNome = (itens) => Object.fromEntries(itens.map((i) => [i.nome ?? i.nome_produto, i.locais_estoque_ids]));
    const proc = await x.ok(x.req('GET', `/processos-area/opcoes/produtos?empresa_id=${x.e.id}`));
    const esperado = { Ureia: [x.galpao.id, x.barracao.id].sort(), 'Nunca entrou': [], Vermifugo: [] };
    const p1 = porNome(proc.itens);
    for (const [nome, ids] of Object.entries(esperado)) assert.deepEqual([...(p1[nome] ?? ['ausente'])].sort(), ids, nome);
    for (const url of [`/estoque/entradas/opcoes/produtos?empresa_id=${x.e.id}`, `/operacoes-financeiras-opcoes/produtos?empresa_id=${x.e.id}`]) {
      const r = await x.req('GET', url);
      assert.equal(r.statusCode, 200, r.body);
      const corpo = r.json();
      const itens = corpo.itens ?? corpo.items ?? corpo;
      const ureia = itens.find((i) => i.id === x.ureia.id);
      assert.deepEqual([...ureia.locais_estoque_ids].sort(), esperado.Ureia, url);
      assert.deepEqual(itens.find((i) => i.id === x.nunca.id).locais_estoque_ids, [], url);
    }
  });
});

describe('D-PROD-531 — escolher lote no produto da atividade (sem planejamento)', () => {
  /** Vermífugo com 3 lotes no Galpão (VELHO vencido, B e A) e 1 no Barracão (C); caixa de 10 kg. */
  const comLotes = async () => {
    const x = await cenario();
    await x.ok(x.req('PATCH', `/produtos/${x.vermifugo.id}`, { unidades_conversao: [{ sigla: 'CX', operacao: 'MULTIPLICA', fator: '10' }] }));
    await x.entrar(x.vermifugo, x.galpao, '10', '3', 'VELHO', '2027-01-10');
    await x.entrar(x.vermifugo, x.galpao, '50', '6', 'B', '2027-08-01');
    await x.entrar(x.vermifugo, x.galpao, '100', '4', 'A', '2027-12-31');
    await x.entrar(x.vermifugo, x.barracao, '30', '5', 'C', '2027-12-31');
    const lotes = await prisma().estoqueLoteNota.findMany({ where: { produto_id: x.vermifugo.id } });
    const lote = Object.fromEntries(lotes.map((l) => [l.lote_fabricante, l.id]));
    const disp = async () =>
      Object.fromEntries((await prisma().estoqueLoteNota.findMany({ where: { produto_id: x.vermifugo.id } })).map((l) => [l.lote_fabricante, Number(l.quantidade_disponivel)]));
    const comEscolha = (escolha, extra = {}) => ({
      ...linha(x, x.vermifugo, String(escolha.reduce((s, [, q]) => s + Number(q), 0))),
      lotes: escolha.map(([nome, quantidade]) => ({ estoque_lote_nota_id: lote[nome], quantidade })),
      ...extra,
    });
    return { x, lote, disp, comEscolha };
  };

  test('sai dos lotes escolhidos (o custo de cada um); o vencido escolhido não pede confirmação; sem lotes, o FEFO de sempre', async () => {
    const { x, disp, comEscolha } = await comLotes();
    const r = await x.lancarAvulso({ operation_id: opId(), produtos: [comEscolha([['A', '15'], ['VELHO', '5']])] });
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().produtos[0].valor_total, 75, '15 × 4 (A) + 5 × 3 (VELHO, vencido)');
    assert.deepEqual(await disp(), { VELHO: 5, B: 50, A: 85, C: 30 });
    const mov = await prisma().movimentacaoEstoque.findFirst({ where: { cliente_id: x.c, origem_sistema: 'processo_area', lancamento_origem_id: r.json().id } });
    assert.equal(mov.modo_saida_fifo, 'LOTE');
    // Sem `lotes`: FEFO (o vencido primeiro).
    const f = await x.lancarAvulso({ operation_id: opId(), data: '2027-06-11', produtos: [linha(x, x.vermifugo, '10')] });
    assert.equal(f.statusCode, 201, f.body);
    assert.deepEqual(await disp(), { VELHO: 0, B: 45, A: 85, C: 30 });
    await x.conferenciaLimpa();
  });

  test('os lotes são na unidade de estoque: 2 CX = 20 KG fecha com 20 nos lotes; 2 não fecha', async () => {
    const { x, lote, disp } = await comLotes();
    const cx = (lotes) => ({ produto_id: x.vermifugo.id, local_estoque_id: x.galpao.id, unidade_lancamento: 'CX', quantidade_lancamento: '2', quantidade: '20', lotes });
    const errado = await x.lancarAvulso({ operation_id: opId(), produtos: [cx([{ estoque_lote_nota_id: lote.A, quantidade: '2' }])] });
    assert.deepEqual([errado.statusCode, razao(errado)], [422, 'lotes_nao_somam']);
    const certo = await x.lancarAvulso({ operation_id: opId(), produtos: [cx([{ estoque_lote_nota_id: lote.A, quantidade: '12' }, { estoque_lote_nota_id: lote.B, quantidade: '8' }])] });
    assert.equal(certo.statusCode, 201, certo.body);
    assert.deepEqual([certo.json().produtos[0].quantidade_estoque, certo.json().produtos[0].unidade_lancamento], [20, 'CX']);
    assert.deepEqual(await disp(), { VELHO: 10, B: 42, A: 88, C: 30 });
    await x.conferenciaLimpa();
  });

  test('recusas (nada gravado): soma que não fecha, lote de outro depósito, lote sem saldo, lote de outro produto, produto sem lote', async () => {
    const { x, lote, disp, comEscolha } = await comLotes();
    await x.entrar(x.ureia, x.galpao, '100', '2');
    const casos = [
      [{ ...comEscolha([['A', '15']]), quantidade: '20' }, 'lotes_nao_somam'],
      [comEscolha([['C', '5']]), 'lote_indisponivel'],
      [comEscolha([['VELHO', '11']]), 'lote_sem_saldo'],
      [{ ...linha(x, x.ureia, '5'), lotes: [{ estoque_lote_nota_id: lote.A, quantidade: '5' }] }, 'produto_sem_controle_de_lote'],
    ];
    for (const [produto, reason] of casos) {
      const r = await x.lancarAvulso({ operation_id: opId(), produtos: [produto] });
      assert.deepEqual([r.statusCode, r.json().code, razao(r)], [422, 'ESTOQUE_LOTE_INVALIDO', reason], r.body);
    }
    const ureiaLote = (await prisma().estoqueLoteNota.findFirst({ where: { produto_id: x.ureia.id } })).id;
    const outroProduto = await x.lancarAvulso({ operation_id: opId(), produtos: [{ ...linha(x, x.vermifugo, '5'), lotes: [{ estoque_lote_nota_id: ureiaLote, quantidade: '5' }] }] });
    assert.deepEqual([outroProduto.statusCode, razao(outroProduto)], [422, 'lote_indisponivel']);
    const numero = await x.lancarAvulso({ operation_id: opId(), produtos: [{ ...linha(x, x.vermifugo, '5'), lotes: [{ estoque_lote_nota_id: lote.A, quantidade: 5 }] }] });
    assert.equal(numero.statusCode, 400, 'a quantidade do lote é texto');
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0);
    assert.deepEqual(await disp(), { VELHO: 10, B: 50, A: 100, C: 30 });
  });

  test('editar devolve os lotes antigos e baixa os novos; excluir devolve aos lotes escolhidos', async () => {
    const { x, disp, comEscolha } = await comLotes();
    const a = await x.ok(x.lancarAvulso({ operation_id: opId(), produtos: [comEscolha([['A', '20']])] }), 201);
    assert.deepEqual(await disp(), { VELHO: 10, B: 50, A: 80, C: 30 });
    const url = `/processos-area/avulsos/${a.id}`;
    // Trocar para o mesmo lote com tudo + outro: o estorno devolve antes de baixar de novo.
    const e = await x.ok(x.req('PATCH', url, { operation_id: opId(), produtos: [comEscolha([['A', '100'], ['B', '5']])] }));
    assert.equal(e.produtos[0].quantidade_estoque, 105);
    assert.deepEqual(await disp(), { VELHO: 10, B: 45, A: 0, C: 30 });
    const f = await x.ok(x.req('PATCH', url, { operation_id: opId(), produtos: [comEscolha([['B', '30']])] }));
    assert.equal(f.produtos[0].valor_total, 180);
    assert.deepEqual(await disp(), { VELHO: 10, B: 20, A: 100, C: 30 });
    assert.equal((await x.req('DELETE', url)).statusCode, 204);
    assert.deepEqual(await disp(), { VELHO: 10, B: 50, A: 100, C: 30 });
    await x.conferenciaLimpa();
  });
});

describe('D-PROD-531 — área opcional no lançamento sem planejamento', () => {
  test('sem quantidade (ou nula) grava nula; editar põe e tira; zero e mais que o pasto continuam recusados', async () => {
    const x = await cenario();
    const semCampo = await x.req('POST', '/processos-area/avulsos', { empresa_id: x.e.id, area_id: x.pasto.id, tipo_atividade_id: x.tipoRocada.id, data: '2027-06-10' });
    assert.equal(semCampo.statusCode, 201, semCampo.body);
    assert.equal(semCampo.json().quantidade, null);
    const nula = await x.ok(x.lancarAvulso({ quantidade: null }), 201);
    assert.equal(nula.quantidade, null);
    const gravado = await prisma().apontamentoAtividade.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: nula.id } } });
    assert.equal(gravado.quantidade, null);
    const lista = await x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}`));
    assert.deepEqual(lista.map((i) => i.quantidade), [null, null]);
    const url = `/processos-area/avulsos/${nula.id}`;
    assert.equal((await x.ok(x.req('PATCH', url, { quantidade: 12 }))).quantidade, 12);
    assert.equal((await x.ok(x.req('PATCH', url, { observacao: 'só a nota' }))).quantidade, 12, 'sem o campo, fica a gravada');
    assert.equal((await x.ok(x.req('PATCH', url, { quantidade: null }))).quantidade, null);
    for (const [q, reason] of [[0, 'quantidade_invalida'], [61, 'avulso_quantidade_passou_area']]) {
      const r = await x.req('PATCH', url, { quantidade: q });
      assert.deepEqual([r.statusCode, razao(r)], [422, reason]);
    }
    // Com produto e sem área: a baixa sai igual.
    await x.entrar(x.ureia, x.galpao, '100', '2');
    const comProduto = await x.ok(x.lancarAvulso({ quantidade: null, operation_id: opId(), produtos: [linha(x, x.ureia, '30')] }), 201);
    assert.deepEqual([comProduto.quantidade, comProduto.custo.total], [null, 60]);
    assert.equal(await x.saldo(x.ureia), 70);
    await x.conferenciaLimpa();
  });
});
