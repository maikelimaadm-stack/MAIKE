/**
 * D-PROD-560 — lançamento de atividade "Sem áreas" (num centro de custo) e em vários pastos de uma vez, contra
 * PostgreSQL real e HTTP autenticado (`app.inject`).
 *
 * - sem áreas: o centro de custo no lugar do pasto (ok; inativo; de outra fazenda; os dois ou nenhum); sem teto de ha;
 *   o produto baixa do estoque com o centro de custo no motivo; a lista traz e filtra `onde`; editar não muda o lugar;
 * - vários pastos (`/processos-area/avulsos/lote`): um avulso por pasto, a quantidade, os produtos, a mão de obra e as
 *   horas da máquina repartidos pelo tamanho (4 casas, o resto no último); idempotência; lote à mão recusado; pasto
 *   sem tamanho; soma de ha;
 * - as opções do Lançar: o centro de custo da máquina e a lista de centros de custo ativos.
 *
 * Depende da migration 20261221100000_atividades_sem_areas (D-PROD-560): o banco de teste aplica todas.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { repartir, repartirAte } from '../src/modules/processosArea/apontamentoAvulsoService.js';
import { Dec } from '../src/modules/financeiro/decimalFinanceiro.js';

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
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const ok = async (r, status = 200) => {
    const resp = await r;
    assert.equal(resp.statusCode, status, resp.body);
    return resp.json();
  };

  const ureia = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: 'Ureia', unidade_principal_estoque: 'KG' } });
  const vermifugo = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: 'Vermifugo', unidade_principal_estoque: 'KG' } });
  await ok(req('PATCH', `/produtos/${vermifugo.id}`, { controla_lote: true, controla_validade: true }));
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const compra = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = (p, kg, custo, lote = null, validade = null) =>
    ok(req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: opId(), motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: p.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: kg, custo_unitario: custo, lote_fabricante: lote, data_validade: validade }],
    }), 201);

  const g = await ok(req('POST', '/grupos-atividade', { nome_grupo: 'Trato' }), 201);
  const tipo = (nome, flags = {}, medido_em = 'HA') =>
    ok(req('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em, ...flags }), 201);
  const tipoAdubacao = await tipo('Adubação', { pede_produto: true, pede_maquina: true, pede_mao_de_obra: true });
  const tipoManutencao = await tipo('Manutenção de cerca', { pede_produto: true, pede_maquina: true, pede_mao_de_obra: true }, 'UNIDADE');

  const centro = (nome, extra = {}, empresa = e) =>
    prisma().centroCusto.create({ data: { cliente_id: c, empresa_id: empresa.id, numero: `CC-${++seq}`, nome, ...extra } });
  const sede = await centro('Sede');

  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const area = (nome, tamanho = 60) =>
    prisma().areaPastagem.create({
      data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome, tamanho_hectares: tamanho, tipo_cultura: 'Pastagem', ativo: true },
      select: { id: true, nome: true },
    });

  const famMaq = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `MAQ_${++seq}`, nome: 'Máquinas', natureza: 'MAQUINA' } });
  const tTrator = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famMaq.id, codigo: `TRATOR_${++seq}`, nome: 'Trator', salto_maximo_medidor: '50' } });
  const bem = (nome, leitura, extra = {}) =>
    prisma().bemPatrimonial.create({
      data: {
        cliente_id: c, empresa_id: e.id, numero: `B-${++seq}`, nome, natureza: 'MAQUINA', familia_id: famMaq.id, tipo_id: tTrator.id,
        medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: '0', medidor_leitura_atual: leitura,
        medidor_data_leitura: new Date('2027-01-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL', ...extra,
      },
    });
  const trator = await bem('Trator 1', '1000', { custo_uso_unitario: '150', centro_custo_id: sede.id });
  const trator2 = await bem('Trator 2', '200', { custo_uso_unitario: '100' });
  const joao = await prisma().fornecedor.create({
    data: { cliente_id: c, empresa_id: e.id, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome: 'João', tipos: ['funcionario'], funcionario_tipo: 'DIARISTA', funcionario_custo_hora: '20' },
  });
  const saldo = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id } })).estoque_atual);
  const conferenciaLimpa = async () => {
    const rec = await ok(req('GET', `/estoque-fisico/reconciliacao?empresa_id=${e.id}`));
    assert.deepEqual(rec.achados, [], JSON.stringify(rec.achados).slice(0, 800));
  };
  const avulso = (corpoExtra = {}) =>
    req('POST', '/processos-area/avulsos', { empresa_id: e.id, tipo_atividade_id: tipoAdubacao.id, data: '2027-06-10', quantidade: 20, ...corpoExtra });
  const lote = (corpoExtra = {}) =>
    req('POST', '/processos-area/avulsos/lote', { empresa_id: e.id, tipo_atividade_id: tipoAdubacao.id, data: '2027-06-10', operation_id: opId(), ...corpoExtra });
  return { c, e, e2, req, ok, ureia, vermifugo, galpao, entrar, tipoAdubacao, tipoManutencao, centro, sede, area, trator, trator2, joao, saldo, conferenciaLimpa, avulso, lote };
};

const produto = (x, p, quantidade) => ({ produto_id: p.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade });

describe('D-PROD-560 — Sem áreas: o centro de custo no lugar do pasto', () => {
  test('lança no centro de custo, sem teto de ha; grava o nome; a lista traz e filtra onde; editar não muda o lugar', async () => {
    const x = await cenario();
    const r = await x.avulso({ centro_custo_id: x.sede.id, quantidade: 5000 });
    assert.equal(r.statusCode, 201, r.body);
    const a = r.json();
    assert.deepEqual([a.area_id, a.area_nome, a.centro_custo_id, a.centro_custo_nome, a.sem_areas, a.quantidade], [null, null, x.sede.id, 'Sede', true, 5000]);
    const gravado = await prisma().apontamentoAtividade.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: a.id } } });
    assert.deepEqual([gravado.area_id, gravado.centro_custo_id, gravado.centro_custo_nome], [null, x.sede.id, 'Sede']);

    const pasto = await x.area('PASTO 1');
    const comArea = await x.ok(x.avulso({ area_id: pasto.id }), 201);
    assert.deepEqual([comArea.centro_custo_id, comArea.centro_custo_nome, comArea.sem_areas], [null, null, false]);

    const lista = (q = '') => x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}${q}`));
    assert.deepEqual((await lista()).map((i) => i.id).sort(), [a.id, comArea.id].sort(), 'a lista traz os dois');
    assert.deepEqual((await lista('&onde=sem_areas')).map((i) => [i.id, i.centro_custo_nome]), [[a.id, 'Sede']]);
    assert.deepEqual((await lista('&onde=com_areas')).map((i) => i.id), [comArea.id]);
    assert.deepEqual(await lista(`&onde=sem_areas&area_id=${pasto.id}`), [], 'sem áreas e um pasto: nada');
    assert.equal((await x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}&onde=outro`)).statusCode, 400);

    const ed = await x.req('PATCH', `/processos-area/avulsos/${a.id}`, { observacao: 'portão da sede' });
    assert.equal(ed.statusCode, 200, ed.body);
    assert.deepEqual([ed.json().centro_custo_id, ed.json().observacao], [x.sede.id, 'PORTÃO DA SEDE']);
    const mudar = await x.req('PATCH', `/processos-area/avulsos/${a.id}`, { area_id: pasto.id });
    assert.equal(mudar.statusCode, 400, 'editar não troca o lugar');
  });

  test('recusas: centro inativo, de outra fazenda, inexistente; os dois ou nenhum (nada gravado)', async () => {
    const x = await cenario();
    const inativo = await x.centro('Antigo', { ativo: false });
    const daOutra = await x.centro('Sede 2', {}, x.e2);
    const pasto = await x.area('PASTO 1');
    const casos = [
      [{ centro_custo_id: inativo.id }, 'avulso_centro_custo_inativo'],
      [{ centro_custo_id: daOutra.id }, 'avulso_centro_custo_nao_encontrado'],
      [{ centro_custo_id: 'nao-existe' }, 'avulso_centro_custo_nao_encontrado'],
      [{ centro_custo_id: x.sede.id, area_id: pasto.id }, 'avulso_onde_invalido'],
      [{}, 'avulso_onde_invalido'],
      [{ area_id: null, centro_custo_id: null }, 'avulso_onde_invalido'],
    ];
    for (const [corpo, motivo] of casos) {
      const r = await x.avulso(corpo);
      assert.deepEqual([r.statusCode, razao(r)], [422, motivo], `${JSON.stringify(corpo)} ${r.body}`);
    }
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0);
  });

  test('com produto, máquina e mão de obra: baixa do estoque com o centro de custo no motivo; excluir devolve', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, '100', '2');
    const r = await x.avulso({
      centro_custo_id: x.sede.id, operation_id: opId(),
      produtos: [produto(x, x.ureia, '30')],
      maquinas: [{ bem_id: x.trator.id, leitura_final: '1004' }],
      mao_de_obra: [{ parceiro_id: x.joao.id, unidade: 'HORA', quantidade: '3' }],
    });
    assert.equal(r.statusCode, 201, r.body);
    const a = r.json();
    assert.deepEqual(a.produtos.map((l) => [l.quantidade_estoque, l.valor_total]), [[30, 60]]);
    assert.deepEqual(a.maquinas.map((l) => [l.leitura_inicial, l.leitura_final, l.uso, l.custo]), [[1000, 1004, 4, 600]]);
    assert.deepEqual(a.mao_de_obra.map((l) => [l.quantidade, l.custo]), [[3, 60]]);
    assert.equal(await x.saldo(x.ureia), 70);
    const mov = await prisma().movimentacaoEstoque.findFirst({ where: { cliente_id: x.c, origem_sistema: 'processo_area' } });
    assert.match(JSON.stringify(mov), /Centro de custo Sede/);
    assert.doesNotMatch(JSON.stringify(mov), /PASTO/);
    await x.conferenciaLimpa();
    const del = await x.req('DELETE', `/processos-area/avulsos/${a.id}`);
    assert.equal(del.statusCode, 204, del.body);
    assert.equal(await x.saldo(x.ureia), 100);
    await x.conferenciaLimpa();
  });
});

describe('D-PROD-560 — vários pastos de uma vez', () => {
  test('repartir: 4 casas, o resto no último', () => {
    const r = repartir(new Dec('10'), [new Dec('10'), new Dec('10'), new Dec('10')]).map((d) => d.toFixed(4));
    assert.deepEqual(r, ['3.3333', '3.3333', '3.3334']);
    assert.deepEqual(repartir(new Dec('50'), [new Dec('60'), new Dec('40')]).map((d) => d.toFixed(4)), ['30.0000', '20.0000']);
  });

  test('repartirAte: em ha, nenhum pasto passa do seu tamanho e a soma fica igual', () => {
    const dez = [new Dec('10'), new Dec('10'), new Dec('10')];
    const r = repartirAte(new Dec('29.9999'), dez, dez);
    assert.ok(r.every((d, i) => d.lte(dez[i])));
    assert.equal(r.reduce((t, d) => t.plus(d), new Dec(0)).toFixed(4), '29.9999');
    assert.deepEqual(repartirAte(new Dec('30'), dez, dez).map((d) => d.toFixed(4)), ['10.0000', '10.0000', '10.0000']);
    assert.deepEqual(repartirAte(new Dec('10'), dez, dez).map((d) => d.toFixed(4)), ['3.3333', '3.3333', '3.3334']);
  });

  test('um avulso por pasto: quantidade, produto, mão de obra e horas repartidos pelo tamanho; a máquina sem horas vai sem leitura', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, '100', '2');
    const p1 = await x.area('PASTO 1', 60);
    const p2 = await x.area('PASTO 2', 40);
    const corpo = {
      area_ids: [p1.id, p2.id], quantidade: 50, observacao: 'em lote', operation_id: opId(),
      produtos: [produto(x, x.ureia, '25')],
      maquinas: [{ bem_id: x.trator.id, leitura_final: '1010' }, { bem_id: x.trator2.id }],
      mao_de_obra: [{ parceiro_id: x.joao.id, unidade: 'HORA', quantidade: '10' }],
    };
    const r = await x.lote(corpo);
    assert.equal(r.statusCode, 201, r.body);
    const { apontamentos } = r.json();
    assert.deepEqual(apontamentos.map((a) => [a.area_nome, a.quantidade, a.observacao, a.centro_custo_id]), [['PASTO 1', 30, 'EM LOTE', null], ['PASTO 2', 20, 'EM LOTE', null]]);
    assert.deepEqual(apontamentos.map((a) => a.produtos.map((l) => [l.quantidade_estoque, l.valor_total])), [[[15, 30]], [[10, 20]]]);
    assert.deepEqual(apontamentos.map((a) => a.mao_de_obra.map((l) => [l.quantidade, l.custo])), [[[6, 120]], [[4, 80]]]);
    assert.deepEqual(
      apontamentos.map((a) => a.maquinas.map((l) => [l.bem_nome, l.leitura_inicial, l.leitura_final, l.uso, l.sem_horas, l.custo])),
      [
        [['Trator 1', 1000, 1006, 6, false, 900], ['Trator 2', null, null, null, true, 0]],
        [['Trator 1', 1006, 1010, 4, false, 600], ['Trator 2', null, null, null, true, 0]],
      ]
    );
    assert.equal(await x.saldo(x.ureia), 75);
    await x.conferenciaLimpa();

    // A próxima leitura parte da final do último pasto.
    const leitura = await x.ok(x.req('GET', `/processos-area/opcoes/maquinas/${x.trator.id}/leitura?data=2027-06-11`));
    assert.deepEqual([leitura.leitura_inicial.leitura, leitura.leitura_inicial.origem], ['1010.0000', 'APONTAMENTO']);

    // Repetir devolve o mesmo; outro corpo com a mesma operation_id, conflito.
    const rep = await x.req('POST', '/processos-area/avulsos/lote', { empresa_id: x.e.id, tipo_atividade_id: x.tipoAdubacao.id, data: '2027-06-10', ...corpo });
    assert.equal(rep.statusCode, 201, rep.body);
    assert.deepEqual(rep.json().apontamentos.map((a) => a.id), apontamentos.map((a) => a.id));
    const outro = await x.req('POST', '/processos-area/avulsos/lote', { empresa_id: x.e.id, tipo_atividade_id: x.tipoAdubacao.id, data: '2027-06-10', ...corpo, quantidade: 40 });
    assert.equal(outro.statusCode, 409, outro.body);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 2);
    assert.equal(await x.saldo(x.ureia), 75);
  });

  test('três pastos iguais: o resto das 4 casas fica no último', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, '100', '1');
    const ps = [await x.area('A', 10), await x.area('B', 10), await x.area('C', 10)];
    const r = await x.lote({ area_ids: ps.map((p) => p.id), quantidade: 10, produtos: [produto(x, x.ureia, '10')] });
    assert.equal(r.statusCode, 201, r.body);
    const ap = r.json().apontamentos;
    assert.deepEqual(ap.map((a) => a.quantidade), [3.3333, 3.3333, 3.3334]);
    assert.deepEqual(ap.map((a) => a.produtos[0].quantidade_estoque), [3.3333, 3.3333, 3.3334]);
    assert.equal(await x.saldo(x.ureia), 90);
    await x.conferenciaLimpa();
  });

  test('recusas: lote escolhido à mão, pasto sem tamanho, soma de ha, repetido, um só, estoque curto (nada gravado)', async () => {
    const x = await cenario();
    await x.entrar(x.vermifugo, '10', '5', 'L1', '2028-01-01');
    await x.entrar(x.ureia, '10', '2');
    const p1 = await x.area('PASTO 1', 60);
    const p2 = await x.area('PASTO 2', 40);
    const zero = await x.area('PASTO ZERO', 0);
    const casos = [
      [{ area_ids: [p1.id, p2.id], produtos: [{ ...produto(x, x.vermifugo, '2'), lotes: [{ estoque_lote_nota_id: 'qualquer', quantidade: '2' }] }] }, 422, 'lote_manual_varios_pastos'],
      [{ area_ids: [p1.id, zero.id] }, 422, 'avulso_area_sem_tamanho'],
      [{ area_ids: [p1.id, p2.id], quantidade: 101 }, 422, 'avulso_quantidade_passou_areas'],
      [{ area_ids: [p1.id, p2.id], produtos: [produto(x, x.ureia, '11')] }, 422, null],
    ];
    for (const [corpo, status, motivo] of casos) {
      const r = await x.lote(corpo);
      assert.equal(r.statusCode, status, r.body);
      if (motivo) assert.equal(razao(r), motivo, r.body);
    }
    const repetido = await x.lote({ area_ids: [p1.id, p1.id] });
    assert.deepEqual([repetido.statusCode, razao(repetido)], [422, 'avulso_areas_repetidas']);
    assert.equal((await x.lote({ area_ids: [p1.id] })).statusCode, 400, 'um pasto só: use o avulso simples');
    assert.equal((await x.lote({ area_ids: [p1.id, p2.id], operation_id: undefined })).statusCode, 400, 'sem operation_id');
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0);
    assert.equal(await x.saldo(x.ureia), 10);
  });
});

describe('D-PROD-560 — opções do Lançar', () => {
  test('a máquina traz o centro de custo; os centros de custo ativos da fazenda', async () => {
    const x = await cenario();
    await x.centro('Antigo', { ativo: false });
    await x.centro('Sede 2', {}, x.e2);
    await x.centro('Oficina');
    const maq = await x.ok(x.req('GET', `/processos-area/opcoes/maquinas?empresa_id=${x.e.id}`));
    const itens = maq.itens;
    assert.deepEqual(
      itens.map((m) => [m.nome, m.centro_custo_id, m.centro_custo_nome]).sort(),
      [['Trator 1', x.sede.id, 'Sede'], ['Trator 2', null, null]]
    );
    const cc = await x.ok(x.req('GET', `/processos-area/opcoes/centros-custo?empresa_id=${x.e.id}`));
    assert.deepEqual(cc.itens.map((i) => i.nome), ['Oficina', 'Sede']);
    assert.equal((await x.req('GET', '/processos-area/opcoes/centros-custo')).statusCode, 400, 'sem a fazenda recusa');
  });
});
