/**
 * D-PROD-644 — manutenção do bem, plano de preventiva e correção sem estorno do diário, contra PostgreSQL real e HTTP
 * autenticado (`app.inject`).
 *
 * - peças: lançar com peças baixa o saldo; corrigir a quantidade ajusta o saldo sem registro novo visível; excluir
 *   devolve o saldo e some da lista;
 * - tenancy: outra conta não lê nem mexe; idempotência por `operation_id`;
 * - medidor pela unidade do cadastro (h ou km); plano reprograma e vence por leitura e por data;
 * - aviso de manutenção aberta na entrada da máquina no serviço;
 * - diário: corrigir a quantidade dos insumos ajusta o saldo (um registro só na lista); excluir some da lista e devolve;
 *   serviço concluído recusa;
 * - antes da migration: 422 `manutencao_indisponivel`.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { esquecerManutencaoNoBanco, fixarManutencaoNoBancoParaTeste } from '../src/modules/manutencao/manutencaoBanco.js';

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
const op = () => `op-${randomUUID()}`;
const hojeReal = () => new Date().toISOString().slice(0, 10);
const URL_M = '/manutencoes-bem';
const URL_P = '/planos-manutencao-bem';
const URL_DIARIO = '/processos-area/diario-maquina';
let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const ok = async (p, status = 200) => {
    const r = await p;
    assert.equal(r.statusCode, status, r.body);
    return r.json();
  };

  // Estoque: filtro (UN), óleo (L) e ureia (KG) no galpão.
  const produto = (nome, unidade) =>
    prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: unidade } });
  const filtro = await produto('Filtro de óleo', 'UN');
  const oleo = await produto('Óleo 15W40', 'L');
  const ureia = await produto('Ureia', 'KG');
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const compra = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = (p, unidade, quantidade, custo) =>
    ok(req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: op(), motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: p.id, local_estoque_id: galpao.id, unidade, quantidade, custo_unitario: custo }],
    }), 201);
  await entrar(filtro, 'UN', '10', '50');
  await entrar(oleo, 'L', '100', '20');
  await entrar(ureia, 'KG', '100', '2');
  const saldo = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id } })).estoque_atual);

  // Bens: trator com horímetro (h), caminhão com odômetro (km), carreta sem medidor.
  const famMaq = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `MAQ_M${++seq}`, nome: `Máquinas ${seq}`, natureza: 'MAQUINA' } });
  const famVei = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `VEI_M${++seq}`, nome: `Veículos ${seq}`, natureza: 'VEICULO' } });
  const famImp = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `IMP_M${++seq}`, nome: `Implementos ${seq}`, natureza: 'IMPLEMENTO' } });
  const tTrator = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famMaq.id, codigo: `TRATOR_M${++seq}`, nome: 'Trator' } });
  const tCaminhao = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famVei.id, codigo: `CAM_M${++seq}`, nome: 'Caminhão' } });
  const tImpl = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famImp.id, codigo: `IMPL_M${++seq}`, nome: 'Implemento' } });
  const medidor = (tipo, unidade, leitura) => ({
    medidor_tipo: tipo, medidor_unidade: unidade, medidor_leitura_inicial: leitura, medidor_leitura_atual: leitura,
    medidor_data_leitura: new Date('2027-01-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL',
  });
  const bem = (nome, natureza, familia, tipoBem, extra = {}) =>
    prisma().bemPatrimonial.create({ data: { cliente_id: c, empresa_id: e.id, numero: `B-${++seq}`, nome, natureza, familia_id: familia.id, tipo_id: tipoBem.id, ...extra } });
  const trator = await bem('Trator 1', 'MAQUINA', famMaq, tTrator, medidor('HORIMETRO', 'h', 1000));
  const caminhao = await bem('Caminhão 1', 'VEICULO', famVei, tCaminhao, medidor('ODOMETRO', 'km', 50000));
  const carreta = await bem('Carreta', 'IMPLEMENTO', famImp, tImpl);
  const pessoa = (nome, tipos, extra = {}) =>
    prisma().fornecedor.create({ data: { cliente_id: c, empresa_id: e.id, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome, tipos, ...extra } });
  const joao = await pessoa('João', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });
  const oficina = await pessoa('Oficina do Zé', ['fornecedor']);

  const corpoM = (extra = {}) => ({
    empresa_id: e.id, bem_id: trator.id, tipo: 'CORRETIVA', descricao: 'Troca do filtro', data: '2027-06-10', operation_id: op(), ...extra,
  });
  return { adm, c, e, req, ok, filtro, oleo, ureia, galpao, saldo, trator, caminhao, carreta, joao, oficina, corpoM };
};

/** O serviço (um avulso de adubação) e a máquina nele, para o diário e o aviso. */
const servicoComMaquina = async (x) => {
  const g = await x.ok(x.req('POST', '/grupos-atividade', { nome_grupo: 'Trato do pasto' }), 201);
  const tipo = await x.ok(x.req('POST', '/tipos-atividade', { nome: 'Adubação', grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true }), 201);
  const setor = await prisma().setor.create({ data: { cliente_id: x.c, empresa_id: x.e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const pasto = await prisma().areaPastagem.create({
    data: { cliente_id: x.c, empresa_id: x.e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome: 'PASTO 1', tamanho_hectares: 60, tipo_cultura: 'Pastagem', ativo: true },
    select: { id: true, nome: true },
  });
  const servico = await x.ok(x.req('POST', '/processos-area/avulsos', { empresa_id: x.e.id, area_id: pasto.id, tipo_atividade_id: tipo.id, data: '2027-06-01', quantidade: 10 }), 201);
  return { servico, tipo, pasto };
};

describe('Manutenção do bem — peças e estoque, sem estorno visível', () => {
  test('lançar com peças baixa o saldo; corrigir a quantidade ajusta o saldo no próprio registro; excluir devolve e some da lista', async () => {
    const x = await cenario();
    const corpo = x.corpoM({
      oficina_id: x.oficina.id, valor_mao_de_obra: '150.50', valor_terceiro: '80', leitura: '1100', horas_parada: '6',
      itens: [
        { produto_id: x.filtro.id, local_estoque_id: x.galpao.id, quantidade: '2', unidade: 'UN' },
        { produto_id: x.oleo.id, local_estoque_id: x.galpao.id, quantidade: '15', unidade: 'L' },
      ],
    });
    const m = await x.ok(x.req('POST', URL_M, corpo), 201);
    assert.deepEqual([m.situacao, m.tipo, m.leitura, m.medidor_tipo, m.medidor_unidade, m.oficina_nome, m.valor_mao_de_obra, m.valor_terceiro, m.custo_pecas, m.custo_total], [
      'ABERTA', 'CORRETIVA', '1100.0000', 'HORIMETRO', 'h', 'Oficina do Zé', '150.50', '80.00', '400.00', '630.50',
    ]);
    assert.deepEqual(m.itens.map((i) => [i.produto_nome, i.quantidade, i.custo]), [['Filtro de óleo', '2.0000', '100.00'], ['Óleo 15W40', '15.0000', '300.00']]);
    assert.equal(await x.saldo(x.filtro), 8);
    assert.equal(await x.saldo(x.oleo), 85);
    const mov = await prisma().movimentacaoEstoque.findFirst({ where: { cliente_id: x.c, lancamento_origem_id: m.id } });
    assert.deepEqual([mov.tipo_movimentacao, mov.origem_sistema], ['Saída', 'processo_area']);
    assert.match(String(mov.motivo_movimentacao), /Manutenção: Trator 1/);

    // Repetir com o mesmo operation_id não baixa de novo; outro corpo é conflito.
    const rep = await x.ok(x.req('POST', URL_M, corpo), 201);
    assert.equal(rep.id, m.id);
    assert.equal(await x.saldo(x.filtro), 8);
    const outro = await x.req('POST', URL_M, { ...corpo, descricao: 'outra' });
    assert.deepEqual([outro.statusCode, outro.json().code], [409, 'IDEMPOTENCY_CONFLICT']);

    // Corrigir: o filtro passa a 3 e o óleo sai. Um registro só, com as peças novas.
    const semOp = await x.req('PATCH', `${URL_M}/${m.id}`, { itens: [] });
    assert.deepEqual([semOp.statusCode, razao(semOp)], [422, 'operation_id_obrigatorio']);
    const c1 = await x.ok(x.req('PATCH', `${URL_M}/${m.id}`, { operation_id: op(), descricao: 'Troca do filtro (corrigida)', itens: [{ produto_id: x.filtro.id, local_estoque_id: x.galpao.id, quantidade: '3', unidade: 'UN' }] }));
    assert.equal(c1.id, m.id);
    assert.deepEqual(c1.itens.map((i) => [i.produto_nome, i.quantidade]), [['Filtro de óleo', '3.0000']]);
    assert.equal(c1.descricao, 'Troca do filtro (corrigida)');
    assert.equal(c1.custo_pecas, '150.00');
    assert.equal(await x.saldo(x.filtro), 7);
    assert.equal(await x.saldo(x.oleo), 100);
    const lista = await x.ok(x.req('GET', `${URL_M}?empresa_id=${x.e.id}`));
    assert.deepEqual(lista.map((l) => l.id), [m.id], 'um registro só, sem lançamento de estorno');
    assert.equal(await prisma().manutencaoBem.count({ where: { cliente_id: x.c } }), 1);
    const auditoria = await prisma().auditLog.findFirst({ where: { cliente_id: x.c, entidade: 'ManutencaoBem', acao: 'update' } });
    assert.ok(auditoria, 'quem corrigiu fica na auditoria');
    // Só valor (sem peças): sem operation_id vale.
    const c2 = await x.ok(x.req('PATCH', `${URL_M}/${m.id}`, { valor_terceiro: null, leitura: '1110' }));
    assert.deepEqual([c2.valor_terceiro, c2.leitura, c2.itens.length], [null, '1110.0000', 1]);
    assert.equal(await x.saldo(x.filtro), 7);

    // Excluir: o filtro volta e a manutenção some da lista (a linha fica).
    await x.ok(x.req('DELETE', `${URL_M}/${m.id}`));
    assert.equal(await x.saldo(x.filtro), 10);
    assert.deepEqual(await x.ok(x.req('GET', `${URL_M}?empresa_id=${x.e.id}`)), []);
    const linha = await prisma().manutencaoBem.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: m.id } } });
    assert.ok(linha.excluido_em);
    assert.equal(linha.excluido_por_id, x.adm.usuario.id);
    assert.equal((await x.req('DELETE', `${URL_M}/${m.id}`)).statusCode, 404);
    const conf = await x.ok(x.req('GET', `/estoque-fisico/reconciliacao?empresa_id=${x.e.id}`));
    assert.deepEqual(conf.achados, []);
  });

  test('concluir, medidor pela unidade do cadastro (km) e recusas', async () => {
    const x = await cenario();
    const v = await x.ok(x.req('POST', URL_M, x.corpoM({ bem_id: x.caminhao.id, tipo: 'PREVENTIVA', descricao: 'Revisão', leitura: '50500' })), 201);
    assert.deepEqual([v.medidor_tipo, v.medidor_unidade, v.leitura], ['ODOMETRO', 'km', '50500.0000']);
    const abertas = await x.ok(x.req('GET', `${URL_M}?empresa_id=${x.e.id}&situacao=ABERTA`));
    assert.deepEqual(abertas.map((a) => a.id), [v.id]);
    const antes = await x.req('POST', `${URL_M}/${v.id}/concluir`, { data_conclusao: '2027-06-01' });
    assert.deepEqual([antes.statusCode, razao(antes)], [422, 'conclusao_antes_da_data']);
    const fut = await x.req('POST', `${URL_M}/${v.id}/concluir`, { data_conclusao: '2027-06-20' });
    assert.deepEqual([fut.statusCode, razao(fut)], [422, 'data_futura']);
    const conc = await x.ok(x.req('POST', `${URL_M}/${v.id}/concluir`, { data_conclusao: '2027-06-12', horas_parada: '16' }));
    assert.deepEqual([conc.situacao, conc.data_conclusao, conc.horas_parada], ['CONCLUIDA', '2027-06-12', '16.0000']);
    const de_novo = await x.req('POST', `${URL_M}/${v.id}/concluir`, { data_conclusao: '2027-06-12' });
    assert.deepEqual([de_novo.statusCode, razao(de_novo)], [422, 'manutencao_ja_concluida']);
    assert.deepEqual(await x.ok(x.req('GET', `${URL_M}?empresa_id=${x.e.id}&situacao=ABERTA`)), []);

    const casos = [
      [x.corpoM({ bem_id: x.carreta.id, leitura: '10' }), 422, 'bem_sem_medidor'],
      [x.corpoM({ tipo: 'REFORMA' }), 422, 'tipo_invalido'],
      [x.corpoM({ descricao: '   ' }), 422, 'descricao_obrigatoria'],
      [x.corpoM({ valor_mao_de_obra: '10.123' }), 422, 'valor_invalido'],
      [x.corpoM({ valor_mao_de_obra: 10 }), 400, 'valor_deve_ser_texto'],
      [x.corpoM({ data: '2027-06-16' }), 422, 'data_futura'],
      [x.corpoM({ oficina_id: 'nao-existe' }), 422, 'oficina_inexistente'],
      [x.corpoM({ bem_id: x.joao.id }), 422, 'bem_invalido'],
      [x.corpoM({ itens: [{ produto_id: x.filtro.id, local_estoque_id: x.galpao.id, quantidade: '99', unidade: 'UN' }] }), 422, undefined],
    ];
    for (const [corpo, status, motivo] of casos) {
      const r = await x.req('POST', URL_M, corpo);
      assert.equal(r.statusCode, status, `${JSON.stringify(corpo)} → ${r.body}`);
      if (motivo) assert.equal(razao(r), motivo, r.body);
    }
    assert.equal(await x.saldo(x.filtro), 10);
  });
});

describe('Manutenção do bem — casas da moeda da empresa (D-PROD-679)', () => {
  test('com o dinar (3 casas) aceita 10.125 e devolve 10.125; 4 casas são recusadas; com o Real segue em 2', async () => {
    const x = await cenario();
    const real = await x.req('POST', URL_M, x.corpoM({ valor_mao_de_obra: '10.125' }));
    assert.deepEqual([real.statusCode, razao(real)], [422, 'valor_invalido']);
    // A troca de moeda pela tela é recusada com estoque já custeado em Real; aqui a empresa já nasce no dinar.
    await prisma().perfilFinanceiroEmpresa.create({ data: { cliente_id: x.c, empresa_id: x.e.id, pais: 'KW', moeda: 'KWD', locale: 'en-US' } });
    const m = await x.ok(x.req('POST', URL_M, x.corpoM({ valor_mao_de_obra: '10.125', valor_terceiro: '0.005' })), 201);
    assert.deepEqual([m.valor_mao_de_obra, m.valor_terceiro, m.custo_total], ['10.125', '0.005', '10.13']);
    const gravado = await prisma().manutencaoBem.findFirst({ where: { id: m.id } });
    assert.equal(gravado.valor_mao_de_obra.toString(), '10.125');
    const quatro = await x.req('POST', URL_M, x.corpoM({ valor_mao_de_obra: '10.1234' }));
    assert.deepEqual([quatro.statusCode, razao(quatro)], [422, 'valor_invalido']);
  });
});

describe('Manutenção do bem — tenancy e antes da migration', () => {
  test('corrigir sem leitura nova mantém a foto do medidor gravada, mesmo com o cadastro do bem mudado depois', async () => {
    const x = await cenario();
    const m = await x.ok(x.req('POST', URL_M, x.corpoM({ leitura: '1100' })), 201);
    assert.deepEqual([m.leitura, m.medidor_tipo, m.medidor_unidade], ['1100.0000', 'HORIMETRO', 'h']);
    await prisma().bemPatrimonial.updateMany({ where: { cliente_id: x.c, id: x.trator.id }, data: { medidor_tipo: 'ODOMETRO', medidor_unidade: 'km' } });
    const c = await x.ok(x.req('PATCH', `${URL_M}/${m.id}`, { descricao: 'Troca do filtro (nota)' }));
    assert.deepEqual([c.descricao, c.leitura, c.medidor_tipo, c.medidor_unidade], ['Troca do filtro (nota)', '1100.0000', 'HORIMETRO', 'h']);
    const c2 = await x.ok(x.req('PATCH', `${URL_M}/${m.id}`, { leitura: '1150' }));
    assert.deepEqual([c2.leitura, c2.medidor_tipo, c2.medidor_unidade], ['1150.0000', 'ODOMETRO', 'km']);
  });

  test('plano desligado ou oficina inativada depois: corrige o resto; escolher um desses de novo segue recusado', async () => {
    const x = await cenario();
    const criarPlano = (nome) => x.ok(x.req('POST', URL_P, { empresa_id: x.e.id, bem_id: x.trator.id, nome, intervalo_dias: 90 }), 201);
    const plano = await criarPlano('Óleo');
    const outro = await criarPlano('Filtro');
    const m = await x.ok(x.req('POST', URL_M, x.corpoM({ tipo: 'PREVENTIVA', plano_id: plano.id, oficina_id: x.oficina.id })), 201);
    for (const p of [plano, outro]) await x.ok(x.req('DELETE', `${URL_P}/${p.id}`));
    const outra = await prisma().fornecedor.create({ data: { cliente_id: x.c, empresa_id: x.e.id, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome: 'Oficina velha', tipos: ['fornecedor'], ativo: false } });
    await prisma().fornecedor.update({ where: { id: x.oficina.id }, data: { ativo: false } });
    // A tela reenvia o plano e a oficina junto.
    const c = await x.ok(x.req('PATCH', `${URL_M}/${m.id}`, { descricao: 'Troca de óleo', plano_id: plano.id, oficina_id: x.oficina.id }));
    assert.deepEqual([c.descricao, c.plano_id, c.oficina_id], ['Troca de óleo', plano.id, x.oficina.id]);
    const trocaPlano = await x.req('PATCH', `${URL_M}/${m.id}`, { plano_id: outro.id });
    assert.deepEqual([trocaPlano.statusCode, razao(trocaPlano)], [422, 'plano_invalido']);
    const trocaOficina = await x.req('PATCH', `${URL_M}/${m.id}`, { oficina_id: outra.id });
    assert.deepEqual([trocaOficina.statusCode, razao(trocaOficina)], [422, 'oficina_inativa']);
  });

  test('outra conta não lê, não corrige, não conclui e não exclui; não lança no bem de outra conta', async () => {
    const x = await cenario();
    const m = await x.ok(x.req('POST', URL_M, x.corpoM({ itens: [{ produto_id: x.filtro.id, local_estoque_id: x.galpao.id, quantidade: '1', unidade: 'UN' }] })), 201);
    const plano = await x.ok(x.req('POST', URL_P, { empresa_id: x.e.id, bem_id: x.trator.id, nome: 'Troca de óleo', intervalo_dias: 30 }), 201);
    const y = await cenario();
    assert.equal((await y.req('GET', `${URL_M}?empresa_id=${x.e.id}`)).statusCode, 404);
    assert.deepEqual(await y.ok(y.req('GET', `${URL_M}?empresa_id=${y.e.id}`)), []);
    assert.equal((await y.req('PATCH', `${URL_M}/${m.id}`, { descricao: 'invasão' })).statusCode, 404);
    assert.equal((await y.req('POST', `${URL_M}/${m.id}/concluir`, { data_conclusao: '2027-06-12' })).statusCode, 404);
    assert.equal((await y.req('DELETE', `${URL_M}/${m.id}`)).statusCode, 404);
    assert.equal((await y.req('PATCH', `${URL_P}/${plano.id}`, { nome: 'invasão' })).statusCode, 404);
    assert.equal((await y.req('DELETE', `${URL_P}/${plano.id}`)).statusCode, 404);
    const noBemAlheio = await y.req('POST', URL_M, y.corpoM({ bem_id: x.trator.id }));
    assert.deepEqual([noBemAlheio.statusCode, razao(noBemAlheio)], [422, 'bem_invalido']);
    const intacta = await prisma().manutencaoBem.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: m.id } } });
    assert.deepEqual([intacta.descricao, intacta.situacao, intacta.excluido_em], ['Troca do filtro', 'ABERTA', null]);
    assert.equal(await x.saldo(x.filtro), 9);
  });

  test('antes da migration: as rotas novas recusam com frase clara (422), nada é gravado', async () => {
    const x = await cenario();
    fixarManutencaoNoBancoParaTeste(false);
    try {
      const r = await x.req('POST', URL_M, x.corpoM());
      assert.deepEqual([r.statusCode, razao(r)], [422, 'manutencao_indisponivel']);
      const p = await x.req('GET', `${URL_P}?empresa_id=${x.e.id}`);
      assert.deepEqual([p.statusCode, razao(p)], [422, 'manutencao_indisponivel']);
      const d = await x.req('DELETE', `${URL_DIARIO}/qualquer`);
      assert.deepEqual([d.statusCode, razao(d)], [422, 'manutencao_indisponivel']);
    } finally {
      esquecerManutencaoNoBanco();
    }
    assert.equal(await prisma().manutencaoBem.count({ where: { cliente_id: x.c } }), 0);
  });
});

describe('Plano de preventiva', () => {
  test('por leitura (na unidade do bem): em dia, perto, vencido; a manutenção do plano reprograma', async () => {
    const x = await cenario();
    const p = await x.ok(x.req('POST', URL_P, { empresa_id: x.e.id, bem_id: x.trator.id, nome: 'Troca de óleo', intervalo_medidor: '250' }), 201);
    assert.deepEqual([p.medidor_tipo, p.medidor_unidade, p.ultima_leitura, p.proxima_leitura, p.leitura_atual, p.situacao], ['HORIMETRO', 'h', '1000.0000', '1250.0000', '1000.0000', 'EM_DIA']);
    // Uma corretiva com leitura 1240 (a leitura vigente do bem sobe): faltam 10 h ≤ 25 h (10%).
    await x.ok(x.req('POST', URL_M, x.corpoM({ leitura: '1240' })), 201);
    let [s] = await x.ok(x.req('GET', `${URL_P}?empresa_id=${x.e.id}&bem_id=${x.trator.id}`));
    assert.deepEqual([s.leitura_atual, s.faltam_medidor, s.situacao], ['1240.0000', '10.0000', 'PROXIMO']);
    await x.ok(x.req('POST', URL_M, x.corpoM({ leitura: '1260', data: '2027-06-11' })), 201);
    [s] = await x.ok(x.req('GET', `${URL_P}?empresa_id=${x.e.id}`));
    assert.deepEqual([s.faltam_medidor, s.situacao], ['-10.0000', 'VENCIDO']);
    // A preventiva que cumpre o plano reprograma a base: próxima 1510.
    const prev = await x.ok(x.req('POST', URL_M, x.corpoM({ tipo: 'PREVENTIVA', descricao: 'Troca de óleo', plano_id: p.id, leitura: '1262', data: '2027-06-12' })), 201);
    assert.equal(prev.plano_nome, 'Troca de óleo');
    [s] = await x.ok(x.req('GET', `${URL_P}?empresa_id=${x.e.id}`));
    assert.deepEqual([s.ultima_leitura, s.ultima_data, s.proxima_leitura, s.situacao], ['1262.0000', '2027-06-12', '1512.0000', 'EM_DIA']);
    // Corretiva não cumpre plano; plano por medidor em bem sem medidor recusa.
    const corr = await x.req('POST', URL_M, x.corpoM({ plano_id: p.id }));
    assert.deepEqual([corr.statusCode, razao(corr)], [422, 'plano_so_preventiva']);
    const semMed = await x.req('POST', URL_P, { empresa_id: x.e.id, bem_id: x.carreta.id, nome: 'Graxa', intervalo_medidor: '50' });
    assert.deepEqual([semMed.statusCode, razao(semMed)], [422, 'bem_sem_medidor']);
    const semIntervalo = await x.req('POST', URL_P, { empresa_id: x.e.id, bem_id: x.trator.id, nome: 'Nada' });
    assert.deepEqual([semIntervalo.statusCode, razao(semIntervalo)], [422, 'intervalo_obrigatorio']);
  });

  test('por data: vencido, perto e em dia; alterar e desligar', async () => {
    const x = await cenario();
    const venc = await x.ok(x.req('POST', URL_P, { empresa_id: x.e.id, bem_id: x.carreta.id, nome: 'Graxa', intervalo_dias: 30, ultima_data: '2027-05-01' }), 201);
    assert.deepEqual([venc.proxima_data, venc.faltam_dias, venc.situacao, venc.leitura_atual], ['2027-05-31', -15, 'VENCIDO', null]);
    const perto = await x.ok(x.req('PATCH', `${URL_P}/${venc.id}`, { ultima_data: '2027-05-18' }));
    assert.deepEqual([perto.proxima_data, perto.faltam_dias, perto.situacao], ['2027-06-17', 2, 'PROXIMO']);
    const emDia = await x.ok(x.req('PATCH', `${URL_P}/${venc.id}`, { ultima_data: '2027-05-20', nome: 'Graxa geral' }));
    assert.deepEqual([emDia.nome, emDia.faltam_dias, emDia.situacao], ['Graxa geral', 4, 'EM_DIA']);
    // A preventiva concluída depois reprograma pela data de conclusão.
    const m = await x.ok(x.req('POST', URL_M, x.corpoM({ bem_id: x.carreta.id, tipo: 'PREVENTIVA', descricao: 'Graxa', plano_id: venc.id, data: '2027-06-13' })), 201);
    await x.ok(x.req('POST', `${URL_M}/${m.id}/concluir`, { data_conclusao: '2027-06-14' }));
    const [s] = await x.ok(x.req('GET', `${URL_P}?empresa_id=${x.e.id}`));
    assert.deepEqual([s.ultima_data, s.proxima_data], ['2027-06-14', '2027-07-14']);
    await x.ok(x.req('DELETE', `${URL_P}/${venc.id}`));
    assert.deepEqual(await x.ok(x.req('GET', `${URL_P}?empresa_id=${x.e.id}`)), []);
    const desligado = await x.req('POST', URL_M, x.corpoM({ bem_id: x.carreta.id, tipo: 'PREVENTIVA', plano_id: venc.id }));
    assert.deepEqual([desligado.statusCode, razao(desligado)], [422, 'plano_invalido']);
  });
});

describe('Máquina em manutenção e diário sem estorno', () => {
  test('a entrada da máquina num serviço avisa a manutenção aberta (não bloqueia); concluída, sem aviso', async () => {
    const x = await cenario();
    const { servico, tipo, pasto } = await servicoComMaquina(x);
    const m = await x.ok(x.req('POST', URL_M, x.corpoM({ descricao: 'Vazamento hidráulico' })), 201);
    const corpo = { servico_id: servico.id, area_id: pasto.id, tipo_atividade_id: tipo.id, bem_id: x.trator.id, operador_id: x.joao.id };
    const entrou = await x.ok(x.req('POST', '/processos-area/maquinas-servico', corpo), 201);
    assert.deepEqual(entrou.aviso, { motivo: 'maquina_em_manutencao', manutencao_id: m.id, descricao: 'Vazamento hidráulico' });
    await x.ok(x.req('POST', `${URL_M}/${m.id}/concluir`, { data_conclusao: '2027-06-11' }));
    const de_novo = await x.ok(x.req('POST', '/processos-area/maquinas-servico', corpo), 200);
    assert.equal(de_novo.aviso, undefined);
    // Lançada de dentro do serviço: o serviço vem da máquina do serviço.
    const doServico = await x.ok(x.req('POST', URL_M, x.corpoM({ maquina_servico_id: entrou.id })), 201);
    assert.deepEqual([doServico.maquina_servico_id, doServico.servico_id], [entrou.id, servico.id]);
    const outraMaquina = await x.req('POST', URL_M, x.corpoM({ bem_id: x.caminhao.id, maquina_servico_id: entrou.id }));
    assert.deepEqual([outraMaquina.statusCode, razao(outraMaquina)], [422, 'maquina_servico_invalida']);
  });

  test('diário: corrigir a quantidade dos insumos ajusta o saldo no próprio registro; excluir devolve e some; serviço concluído recusa', async () => {
    const x = await cenario();
    const { servico, tipo, pasto } = await servicoComMaquina(x);
    const ms = await x.ok(x.req('POST', '/processos-area/maquinas-servico', { servico_id: servico.id, area_id: pasto.id, tipo_atividade_id: tipo.id, bem_id: x.trator.id, operador_id: x.joao.id }), 201);
    const base = { maquina_servico_id: ms.id, data: '2027-06-10', operador_id: x.joao.id };
    const d = await x.ok(x.req('POST', URL_DIARIO, { ...base, tipo: 'insumos', operation_id: op(), volume_l: '400', local_estoque_id: x.galpao.id, produtos: [{ produto_id: x.ureia.id, quantidade: '30', unidade: 'KG' }] }), 201);
    assert.equal(await x.saldo(x.ureia), 70);

    const semOp = await x.req('PATCH', `${URL_DIARIO}/${d.id}/corrigir`, { produtos: [{ produto_id: x.ureia.id, quantidade: '20', unidade: 'KG' }] });
    assert.deepEqual([semOp.statusCode, razao(semOp)], [422, 'operation_id_obrigatorio']);
    const opC = op();
    const corpoC = { operation_id: opC, volume_l: '350', produtos: [{ produto_id: x.ureia.id, quantidade: '20', unidade: 'KG' }] };
    const c = await x.ok(x.req('PATCH', `${URL_DIARIO}/${d.id}/corrigir`, corpoC));
    assert.deepEqual([c.id, c.volume_l, c.produtos.length, c.produtos[0].quantidade, c.produtos[0].custo], [d.id, '350.0000', 1, '20.0000', '40.00']);
    assert.equal(await x.saldo(x.ureia), 80);
    const rep = await x.ok(x.req('PATCH', `${URL_DIARIO}/${d.id}/corrigir`, corpoC));
    assert.equal(rep.produtos[0].quantidade, '20.0000');
    assert.equal(await x.saldo(x.ureia), 80, 'repetir a correção não mexe de novo');
    const lista = await x.ok(x.req('GET', `${URL_DIARIO}?empresa_id=${x.e.id}&servico_id=${servico.id}`));
    assert.deepEqual(lista.map((l) => [l.id, l.produtos.length, l.produtos[0].quantidade]), [[d.id, 1, '20.0000']], 'um registro só, sem estorno visível');
    const tipoMuda = await x.req('PATCH', `${URL_DIARIO}/${d.id}/corrigir`, { tipo: 'dia' });
    assert.deepEqual([tipoMuda.statusCode, razao(tipoMuda)], [422, 'tipo_nao_muda']);
    const doDia = await x.req('PATCH', `${URL_DIARIO}/${d.id}/corrigir`, { area_feita: '3' });
    assert.deepEqual([doDia.statusCode, razao(doDia)], [422, 'campo_do_dia_em_insumos']);
    const obs = await x.ok(x.req('PATCH', `${URL_DIARIO}/${d.id}/corrigir`, { observacao: 'calda fraca' }));
    assert.equal(obs.observacao, 'calda fraca');
    assert.equal(await x.saldo(x.ureia), 80);

    // Um registro do dia, excluído: some da lista.
    const dia = await x.ok(x.req('POST', URL_DIARIO, { ...base, tipo: 'dia', operation_id: op(), horimetro_inicial: '1000', horimetro_final: '1008' }), 201);
    await x.ok(x.req('DELETE', `${URL_DIARIO}/${dia.id}`));
    // O de insumos, excluído: a ureia volta.
    await x.ok(x.req('DELETE', `${URL_DIARIO}/${d.id}`));
    assert.equal(await x.saldo(x.ureia), 100);
    assert.deepEqual(await x.ok(x.req('GET', `${URL_DIARIO}?empresa_id=${x.e.id}`)), []);
    const linha = await prisma().diarioMaquina.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: d.id } } });
    assert.ok(linha.excluido_em);
    assert.equal(linha.excluido_por_id, x.adm.usuario.id);
    assert.equal((await x.req('PATCH', `${URL_DIARIO}/${d.id}/corrigir`, { observacao: 'x' })).statusCode, 404);
    assert.equal((await x.req('PATCH', `${URL_DIARIO}/${dia.id}`, { hora_fim: '10:00' })).statusCode, 404);
    const conf = await x.ok(x.req('GET', `/estoque-fisico/reconciliacao?empresa_id=${x.e.id}`));
    assert.deepEqual(conf.achados, []);

    // Serviço concluído: corrigir e excluir recusam.
    const d2 = await x.ok(x.req('POST', URL_DIARIO, { ...base, tipo: 'dia', operation_id: op(), area_feita: '5' }), 201);
    await prisma().servicoConcluido.create({
      data: { cliente_id: x.c, empresa_id: x.e.id, servico_id: servico.id, area_id: pasto.id, area_nome: pasto.nome, tipo_atividade_id: tipo.id, tipo_atividade_nome: 'Adubação', data: new Date('2027-06-12T00:00:00Z'), por_id: x.adm.usuario.id, por_nome: 'Adm' },
    });
    const fechado = await x.req('PATCH', `${URL_DIARIO}/${d2.id}/corrigir`, { area_feita: '6' });
    assert.deepEqual([fechado.statusCode, razao(fechado)], [422, 'servico_concluido']);
    const fechadoDel = await x.req('DELETE', `${URL_DIARIO}/${d2.id}`);
    assert.deepEqual([fechadoDel.statusCode, razao(fechadoDel)], [422, 'servico_concluido']);

    // Outra conta não corrige nem exclui.
    const y = await cenario();
    assert.equal((await y.req('PATCH', `${URL_DIARIO}/${d2.id}/corrigir`, { area_feita: '1' })).statusCode, 404);
    assert.equal((await y.req('DELETE', `${URL_DIARIO}/${d2.id}`)).statusCode, 404);
  });
});

describe('Histórico da máquina com manutenção e diário corrigido (D-PROD-643 + D-PROD-644)', () => {
  test('a manutenção entra no histórico e no custo; o registro excluído some; a leitura corrigida é conferida no medidor', async () => {
    const x = await cenario();
    const { servico, tipo, pasto } = await servicoComMaquina(x);
    const ms = await x.ok(x.req('POST', '/processos-area/maquinas-servico', { servico_id: servico.id, area_id: pasto.id, tipo_atividade_id: tipo.id, bem_id: x.trator.id, operador_id: x.joao.id }), 201);
    const base = { maquina_servico_id: ms.id, data: '2027-06-10', operador_id: x.joao.id };
    const d1 = await x.ok(x.req('POST', URL_DIARIO, { ...base, tipo: 'dia', operation_id: op(), horimetro_inicial: '1000', horimetro_final: '1010' }), 201);
    const d2 = await x.ok(x.req('POST', URL_DIARIO, { ...base, tipo: 'dia', operation_id: op(), horimetro_inicial: '1010', horimetro_final: '1020' }), 201);
    await x.ok(x.req('POST', URL_M, x.corpoM({ valor_mao_de_obra: '100', itens: [{ produto_id: x.filtro.id, local_estoque_id: x.galpao.id, quantidade: '2', unidade: 'UN' }] })), 201);

    // Corrigir a final do 1º dia para abaixo do cadastro (1000) recusa; para cima da inicial do 2º dia, também.
    const abaixo = await x.req('PATCH', `${URL_DIARIO}/${d1.id}/corrigir`, { horimetro_inicial: '990' });
    assert.deepEqual([abaixo.statusCode, razao(abaixo)], [422, 'leitura_menor_que_anterior']);
    await x.ok(x.req('PATCH', `${URL_DIARIO}/${d1.id}/corrigir`, { horimetro_final: '1008' }));

    await x.ok(x.req('DELETE', `${URL_DIARIO}/${d2.id}`));
    const h = await x.ok(x.req('GET', `/processos-area/maquinas/${x.trator.id}/historico?empresa_id=${x.e.id}`));
    assert.deepEqual(h.diario.map((d) => d.id), [d1.id], 'o excluído não aparece');
    assert.equal(h.manutencoes.length, 1);
    assert.deepEqual([h.manutencoes[0].custo, h.resumo.uso, h.resumo.manutencao.registros, h.resumo.manutencao.custo, h.resumo.custo_unitario], ['200.00', '8.0000', 1, '200.00', '25.00']);
    assert.deepEqual(h.bem.leitura_atual, { leitura: '1008.0000', data: '2027-06-10', origem: 'DIARIO' });
  });
});

describe('INT-11 (D-PROD-703) — excluída a única manutenção do plano, ele volta à base que a pessoa informou', () => {
  const planoDe = async (x) => (await x.ok(x.req('GET', `${URL_P}?empresa_id=${x.e.id}`)))[0];
  const base = (p) => [p.ultima_leitura, p.ultima_data];
  const criar = (x, extra = {}) => x.ok(x.req('POST', URL_P, { empresa_id: x.e.id, bem_id: x.trator.id, nome: 'Óleo', intervalo_medidor: '250', intervalo_dias: 180, ultima_leitura: '900', ultima_data: '2027-01-10', ...extra }), 201);
  const cumprir = (x, p, leitura, data) => x.ok(x.req('POST', URL_M, x.corpoM({ tipo: 'PREVENTIVA', descricao: 'Óleo', plano_id: p.id, data, ...(leitura ? { leitura } : {}) })), 201);
  const guardada = async (p) => {
    const l = await prisma().planoManutencaoBem.findUnique({ where: { id: p.id }, select: { base_leitura: true, base_data: true } });
    return [l.base_leitura?.toFixed(4) ?? null, l.base_data?.toISOString().slice(0, 10) ?? null];
  };

  test('a base da criação volta; com outra manutenção em vigor vale a dela; sem leitura informada volta a ficar sem leitura', async () => {
    const x = await cenario();
    const p = await criar(x);
    assert.equal('base_data' in p, false, 'a base guardada é interna: a resposta não muda');
    assert.deepEqual(await guardada(p), ['900.0000', '2027-01-10']);
    const a = await cumprir(x, p, '1100', '2027-06-01');
    const b = await cumprir(x, p, '1200', '2027-06-10');
    assert.deepEqual(base(await planoDe(x)), ['1200.0000', '2027-06-10']);
    await x.ok(x.req('DELETE', `${URL_M}/${b.id}`));
    assert.deepEqual(base(await planoDe(x)), ['1100.0000', '2027-06-01'], 'a outra manutenção vale');
    await x.ok(x.req('DELETE', `${URL_M}/${a.id}`));
    const s = await planoDe(x);
    assert.deepEqual([...base(s), s.proxima_leitura], ['900.0000', '2027-01-10', '1150.0000']);
    assert.deepEqual(await guardada(p), ['900.0000', '2027-01-10']);

    await x.ok(x.req('DELETE', `${URL_P}/${p.id}`));
    const soDias = await criar(x, { intervalo_medidor: undefined, ultima_leitura: undefined });
    const m = await cumprir(x, soDias, '1300', '2027-06-12');
    assert.deepEqual(base(await planoDe(x)), ['1300.0000', '2027-06-12']);
    await x.ok(x.req('DELETE', `${URL_M}/${m.id}`));
    assert.deepEqual(base(await planoDe(x)), [null, '2027-01-10']);
  });

  test('alterar o plano: só o que a pessoa mudou vira base; gravar o formulário sem mexer na leitura nem na data não troca a base', async () => {
    const x = await cenario();
    const p = await criar(x);
    const m = await cumprir(x, p, '1100', '2027-06-01');
    // O formulário manda os valores que estavam na tela (os da manutenção).
    await x.ok(x.req('PATCH', `${URL_P}/${p.id}`, { nome: 'Óleo e filtro', ultima_leitura: '1100', ultima_data: '2027-06-01' }));
    assert.deepEqual(await guardada(p), ['900.0000', '2027-01-10']);
    await x.ok(x.req('PATCH', `${URL_P}/${p.id}`, { ultima_leitura: '950', ultima_data: '2027-06-01' }));
    assert.deepEqual(await guardada(p), ['950.0000', '2027-01-10']);
    await x.ok(x.req('DELETE', `${URL_M}/${m.id}`));
    assert.deepEqual(base(await planoDe(x)), ['950.0000', '2027-01-10']);
  });

  test('apagada a leitura (ou excluída a manutenção que a tinha), o plano volta à última leitura que ainda vale', async () => {
    const x = await cenario();
    const p = await criar(x);
    const a = await cumprir(x, p, '1100', '2027-06-01');
    await cumprir(x, p, null, '2027-06-05');
    assert.deepEqual(base(await planoDe(x)), ['1100.0000', '2027-06-05'], 'a mais recente sem leitura não apaga a anterior');
    const c = await cumprir(x, p, '10500', '2027-06-10');
    assert.equal((await planoDe(x)).ultima_leitura, '10500.0000');
    await x.ok(x.req('PATCH', `${URL_M}/${c.id}`, { leitura: null }));
    assert.deepEqual(base(await planoDe(x)), ['1100.0000', '2027-06-10'], 'leitura errada apagada');
    await x.ok(x.req('DELETE', `${URL_M}/${a.id}`));
    assert.deepEqual(base(await planoDe(x)), ['900.0000', '2027-06-10'], 'nenhuma com leitura: a base informada');
    // A pessoa corrige a leitura do plano na mão: mexer numa manutenção sem leitura não a derruba.
    await x.ok(x.req('PATCH', `${URL_P}/${p.id}`, { ultima_leitura: '1150' }));
    await x.ok(x.req('PATCH', `${URL_M}/${c.id}`, { descricao: 'Óleo e filtro' }));
    assert.deepEqual(base(await planoDe(x)), ['1150.0000', '2027-06-10']);
  });

  test('trocar a manutenção de plano devolve a base ao plano que ficou sem nenhuma', async () => {
    const x = await cenario();
    const p = await criar(x);
    const outro = await criar(x, { nome: 'Filtro' });
    const m = await cumprir(x, p, '1100', '2027-06-01');
    await x.ok(x.req('PATCH', `${URL_M}/${m.id}`, { plano_id: outro.id }));
    const planos = await x.ok(x.req('GET', `${URL_P}?empresa_id=${x.e.id}`));
    assert.deepEqual(planos.map((q) => [q.nome, ...base(q)]), [['Filtro', '1100.0000', '2027-06-01'], ['Óleo', '900.0000', '2027-01-10']]);
  });

  test('plano antigo (base nula) segue como antes; quando a pessoa muda a base, as duas ficam guardadas', async () => {
    const x = await cenario();
    const p = await criar(x);
    await prisma().planoManutencaoBem.update({ where: { id: p.id }, data: { base_leitura: null, base_data: null } });
    const m = await cumprir(x, p, '1100', '2027-06-01');
    await x.ok(x.req('DELETE', `${URL_M}/${m.id}`));
    assert.deepEqual(base(await planoDe(x)), ['1100.0000', '2027-06-01'], 'como antes da D-PROD-703');
    await x.ok(x.req('PATCH', `${URL_P}/${p.id}`, { observacao: 'nada da base' }));
    assert.deepEqual(await guardada(p), [null, null]);
    await x.ok(x.req('PATCH', `${URL_P}/${p.id}`, { ultima_leitura: '1000' }));
    assert.deepEqual(await guardada(p), ['1000.0000', '2027-06-01']);
  });
});
