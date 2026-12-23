/**
 * Máquinas do serviço — o diário da máquina, contra PostgreSQL real e HTTP autenticado (`app.inject`).
 *
 * - o serviço é um avulso lançado pela rota; a máquina do serviço (e a conclusão) são criadas direto no banco;
 * - tenancy: outra conta não lança, não fecha e não lê;
 * - idempotência: o mesmo `operation_id` com o mesmo corpo devolve o mesmo registro (uma saída só); com outro corpo,
 *   conflito;
 * - estoque: insumos e abastecimento baixam o saldo pelo motor do lançamento da atividade, com a linha do diário
 *   apontando para o serviço (o custo é da atividade);
 * - regras: horímetro, decimal em número, tipo, campo de outro tipo, máquina fora do serviço, serviço concluído, data
 *   futura e antes do serviço, troca de implemento (atualiza a máquina do serviço) e o PATCH do deslocamento aberto.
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
const op = () => `op-${randomUUID()}`;
const hojeReal = () => new Date().toISOString().slice(0, 10);
const URL_DIARIO = '/processos-area/diario-maquina';
let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const ok = async (p, status = 200) => {
    const r = await p;
    assert.equal(r.statusCode, status, r.body);
    return r.json();
  };

  // Estoque: ureia (kg) e diesel (litros) no galpão.
  const produto = (nome, unidade) =>
    prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: unidade } });
  const ureia = await produto('Ureia', 'KG');
  const diesel = await produto('Diesel', 'L');
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const compra = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = (p, unidade, quantidade, custo) =>
    ok(req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: op(), motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: p.id, local_estoque_id: galpao.id, unidade, quantidade, custo_unitario: custo }],
    }), 201);
  await entrar(ureia, 'KG', '100', '2');
  await entrar(diesel, 'L', '500', '6');
  const saldo = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id } })).estoque_atual);

  // O serviço: um avulso de adubação no pasto.
  const g = await ok(req('POST', '/grupos-atividade', { nome_grupo: 'Trato do pasto' }), 201);
  const tipo = await ok(req('POST', '/tipos-atividade', { nome: 'Adubação', grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true }), 201);
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const pasto = await prisma().areaPastagem.create({
    data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome: 'PASTO 1', tamanho_hectares: 60, tipo_cultura: 'Pastagem', ativo: true },
    select: { id: true, nome: true },
  });
  const servico = await ok(req('POST', '/processos-area/avulsos', { empresa_id: e.id, area_id: pasto.id, tipo_atividade_id: tipo.id, data: '2027-06-01', quantidade: 10 }), 201);

  // Bens e funcionário.
  const famMaq = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `MAQ_D${++seq}`, nome: `Máquinas ${seq}`, natureza: 'MAQUINA' } });
  const famImp = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `IMP_D${++seq}`, nome: `Implementos ${seq}`, natureza: 'IMPLEMENTO' } });
  const tTrator = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famMaq.id, codigo: `TRATOR_D${++seq}`, nome: 'Trator' } });
  const tImpl = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famImp.id, codigo: `IMPL_D${++seq}`, nome: 'Implemento' } });
  const bem = (empresaId, nome, natureza, familia, tipoBem, extra = {}) =>
    prisma().bemPatrimonial.create({ data: { cliente_id: c, empresa_id: empresaId, numero: `B-${++seq}`, nome, natureza, familia_id: familia.id, tipo_id: tipoBem.id, ...extra } });
  const trator = await bem(e.id, 'Trator 1', 'MAQUINA', famMaq, tTrator, { medidor_tipo: 'SEM_MEDIDOR' });
  const grade = await bem(e.id, 'Grade', 'IMPLEMENTO', famImp, tImpl);
  const pulverizador = await bem(e.id, 'Pulverizador', 'IMPLEMENTO', famImp, tImpl);
  const implementoOutra = await bem(e2.id, 'Grade fazenda 2', 'IMPLEMENTO', famImp, tImpl);
  const pessoa = (nome, tipos, extra = {}) =>
    prisma().fornecedor.create({ data: { cliente_id: c, empresa_id: e.id, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome, tipos, ...extra } });
  const joao = await pessoa('João', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });
  const loja = await pessoa('Loja', ['fornecedor']);

  // A máquina no serviço (a rota dela é feita em paralelo: aqui, direto no banco).
  const maquinaNoServico = (extra = {}) =>
    prisma().maquinaServico.create({
      data: {
        cliente_id: c, empresa_id: e.id, servico_id: servico.id, area_id: pasto.id, area_nome: pasto.nome,
        tipo_atividade_id: tipo.id, tipo_atividade_nome: servico.tipo_atividade_nome, bem_id: trator.id, implemento_bem_id: grade.id,
        operador_id: joao.id, operador_nome: 'João', usuario_id: adm.usuario.id, usuario_nome: 'Adm', ...extra,
      },
    });
  const ms = await maquinaNoServico();
  /** O corpo mínimo de um registro do tipo pedido. */
  const corpoBase = (tipoRegistro, extra = {}) => ({
    maquina_servico_id: ms.id, tipo: tipoRegistro, data: '2027-06-10', operador_id: joao.id, operador_nome: 'nome da tela', operation_id: op(), ...extra,
  });
  const lancar = (corpoReq) => req('POST', URL_DIARIO, corpoReq);
  return { adm, c, e, e2, req, ok, ureia, diesel, galpao, saldo, servico, trator, grade, pulverizador, implementoOutra, joao, loja, ms, maquinaNoServico, corpoBase, lancar };
};

describe('Diário da máquina — estoque e idempotência', () => {
  test('insumos: a calda baixa o estoque pelo motor; a linha aponta para o serviço; repetir não baixa de novo; outro corpo é conflito', async () => {
    const x = await cenario();
    const corpo = x.corpoBase('insumos', {
      volume_l: '400', local_estoque_id: x.galpao.id, produtos: [{ produto_id: x.ureia.id, quantidade: '30', unidade: 'KG' }],
    });
    const r = await x.ok(x.lancar(corpo), 201);
    assert.deepEqual([r.tipo, r.data, r.servico_id, r.bem_id, r.empresa_id, r.operador_nome, r.volume_l, r.horimetro_final, r.area_feita], [
      'insumos', '2027-06-10', x.servico.id, x.trator.id, x.e.id, 'João', '400.0000', null, null,
    ]);
    assert.equal(r.produtos.length, 1);
    assert.deepEqual(r.produtos[0], {
      produto_id: x.ureia.id, produto_nome: 'Ureia', local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '30.0000', quantidade_estoque: '30.0000', custo: '60.00',
    });
    assert.equal(await x.saldo(x.ureia), 70);
    const linha = await prisma().diarioMaquinaProduto.findFirst({ where: { cliente_id: x.c } });
    assert.equal(linha.servico_id, x.servico.id);
    const mov = await prisma().movimentacaoEstoque.findUnique({ where: { id: linha.movimentacao_estoque_id } });
    assert.deepEqual([mov.tipo_movimentacao, mov.origem_sistema, mov.lancamento_origem_id, mov.data_movimentacao.toISOString().slice(0, 10)], ['Saída', 'processo_area', r.id, '2027-06-10']);
    assert.match(mov.numero_movimentacao, /^\d+$/);

    const rep = await x.ok(x.lancar(corpo), 201);
    assert.equal(rep.id, r.id);
    assert.equal(await prisma().diarioMaquina.count({ where: { cliente_id: x.c } }), 1);
    assert.equal(await prisma().diarioMaquinaProduto.count({ where: { cliente_id: x.c } }), 1);
    assert.equal(await x.saldo(x.ureia), 70);
    const outro = await x.lancar({ ...corpo, volume_l: '500' });
    assert.deepEqual([outro.statusCode, outro.json().code], [409, 'IDEMPOTENCY_CONFLICT']);

    const lista = await x.ok(x.req('GET', `${URL_DIARIO}?empresa_id=${x.e.id}&servico_id=${x.servico.id}`));
    assert.deepEqual(lista.map((d) => d.id), [r.id]);
    assert.equal(lista[0].produtos[0].custo, '60.00');
    const conf = await x.ok(x.req('GET', `/estoque-fisico/reconciliacao?empresa_id=${x.e.id}`));
    assert.deepEqual(conf.achados, []);
  });

  test('abastecimento: uma saída do combustível em litros, com o custo para a atividade; sem os campos, recusa', async () => {
    const x = await cenario();
    const r = await x.ok(x.lancar(x.corpoBase('abastecimento', { litros: '80', produto_id: x.diesel.id, local_estoque_id: x.galpao.id })), 201);
    assert.deepEqual([r.litros, r.leitura], ['80.0000', null]);
    assert.deepEqual(r.produtos.map((p) => [p.produto_nome, p.unidade, p.quantidade, p.custo]), [['Diesel', 'L', '80.0000', '480.00']]);
    assert.equal(await x.saldo(x.diesel), 420);
    // D-PROD-760: um registro só, o do Patrimônio, com a atividade, quem abasteceu, o setor e a área.
    assert.equal(await prisma().diarioMaquina.count({ where: { cliente_id: x.c } }), 0, 'o diário não guarda outra linha');
    const a = await prisma().abastecimentoBem.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: r.id } } });
    assert.deepEqual([a.servico_id, a.maquina_servico_id, a.responsavel_nome, a.setor_nome, a.area_nome, a.tanque_id, a.status], [x.servico.id, x.ms.id, 'João', 'SETOR', 'PASTO 1', null, 'CONFIRMADO']);
    const lista = await x.ok(x.req('GET', `${URL_DIARIO}?empresa_id=${x.e.id}&servico_id=${x.servico.id}`));
    assert.deepEqual(lista, [r], 'a lista do diário mostra o mesmo registro');

    const semLitros = await x.lancar(x.corpoBase('abastecimento', { produto_id: x.diesel.id, local_estoque_id: x.galpao.id }));
    assert.deepEqual([semLitros.statusCode, razao(semLitros)], [422, 'litros_obrigatorio']);
    const semDeposito = await x.lancar(x.corpoBase('abastecimento', { litros: '10', produto_id: x.diesel.id }));
    assert.deepEqual([semDeposito.statusCode, razao(semDeposito)], [422, 'local_estoque_obrigatorio']);
    const falta = await x.lancar(x.corpoBase('abastecimento', { litros: '9000', produto_id: x.diesel.id, local_estoque_id: x.galpao.id }));
    assert.deepEqual([falta.statusCode, falta.json().code], [422, 'ESTOQUE_SALDO_INSUFICIENTE']);
    assert.equal(await prisma().abastecimentoBem.count({ where: { cliente_id: x.c } }), 1);
    assert.equal(await x.saldo(x.diesel), 420);
  });
});

describe('Diário da máquina — tenancy', () => {
  test('outra conta: 404 no POST e no PATCH, e não lê a lista', async () => {
    const x = await cenario();
    const d = await x.ok(x.lancar(x.corpoBase('deslocamento', { hora_inicio: '06:00' })), 201);
    const y = await cenario();
    const invade = await y.lancar({ ...y.corpoBase('dia'), maquina_servico_id: x.ms.id });
    assert.deepEqual([invade.statusCode, razao(invade)], [404, 'maquina_servico_inexistente']);
    const fecha = await y.req('PATCH', `${URL_DIARIO}/${d.id}`, { hora_fim: '07:00' });
    assert.equal(fecha.statusCode, 404, fecha.body);
    assert.equal((await y.req('GET', `${URL_DIARIO}?empresa_id=${x.e.id}`)).statusCode, 404);
    assert.deepEqual(await y.ok(y.req('GET', `${URL_DIARIO}?empresa_id=${y.e.id}`)), []);
    const intacto = await prisma().diarioMaquina.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: d.id } } });
    assert.equal(intacto.hora_fim, null);
    assert.equal(await prisma().diarioMaquina.count({ where: { cliente_id: y.c } }), 0);
    assert.equal((await x.req('GET', URL_DIARIO)).statusCode, 400, 'sem a fazenda recusa');
  });
});

describe('Diário da máquina — regras', () => {
  test('recusas do corpo: horímetro, decimal em número, tipo, campo de outro tipo, data futura e antes do serviço, operador', async () => {
    const x = await cenario();
    const casos = [
      [x.corpoBase('dia', { horimetro_inicial: '200', horimetro_final: '150' }), 422, 'horimetro_final_menor'],
      [x.corpoBase('dia', { horimetro_inicial: 200 }), 400, 'valor_deve_ser_texto'],
      [x.corpoBase('insumos', { local_estoque_id: x.galpao.id, produtos: [{ produto_id: x.ureia.id, quantidade: 5, unidade: 'KG' }] }), 400, 'valor_deve_ser_texto'],
      [x.corpoBase('voo'), 422, 'tipo_invalido'],
      [x.corpoBase('dia', { litros: '10' }), 422, 'campo_fora_do_tipo'],
      [x.corpoBase('parada', { custo: '10' }), 422, 'campo_fora_do_tipo'],
      [x.corpoBase('dia', { data: '2027-06-16' }), 422, 'data_futura'],
      [x.corpoBase('dia', { data: '2027-05-31' }), 422, 'data_antes_do_servico'],
      [x.corpoBase('dia', { operador_id: x.loja.id }), 422, 'operador_nao_funcionario'],
      [x.corpoBase('dia', { hora_inicio: '10:00', hora_fim: '09:00' }), 422, 'hora_fim_antes_inicio'],
      [x.corpoBase('dia', { hora_inicio: '25:00' }), 400, undefined],
      [x.corpoBase('parada'), 422, 'motivo_parada_obrigatorio'],
      [x.corpoBase('deslocamento'), 422, 'hora_inicio_obrigatoria'],
      [x.corpoBase('manutencao', { custo: '10' }), 422, 'manutencao_sem_descricao'],
      [x.corpoBase('manutencao', { descricao: 'troca de óleo', custo: '10.123' }), 422, 'custo_invalido'],
      [x.corpoBase('insumos'), 422, 'insumos_vazio'],
      [x.corpoBase('insumos', { produtos: [{ produto_id: x.ureia.id, quantidade: '5', unidade: 'KG' }] }), 422, 'local_estoque_obrigatorio'],
      [x.corpoBase('insumos', { litros: '20', destino_implemento_id: x.implementoOutra.id }), 422, 'implemento_invalido'],
      // Insumos são só os produtos: horas, horímetro, área e parada vão no registro do dia (D-PROD-610).
      [x.corpoBase('insumos', { volume_l: '400', horimetro_inicial: '100', horimetro_final: '104.5' }), 422, 'campo_do_dia_em_insumos'],
      [x.corpoBase('insumos', { volume_l: '400', area_feita: '12.5' }), 422, 'campo_do_dia_em_insumos'],
      [x.corpoBase('insumos', { volume_l: '400', hora_inicio: '07:00', hora_fim: '11:30' }), 422, 'campo_do_dia_em_insumos'],
      [x.corpoBase('insumos', { volume_l: '400', horas_deslocamento: '1' }), 422, 'campo_do_dia_em_insumos'],
      [x.corpoBase('insumos', { volume_l: '400', parou: true, motivo_parada: 'chuva' }), 422, 'campo_do_dia_em_insumos'],
      [x.corpoBase('insumos', { volume_l: '400', motivo_parada: 'chuva' }), 422, 'campo_do_dia_em_insumos'],
      [x.corpoBase('dia', { empresa_id: x.e.id }), 400, undefined],
      [{ ...x.corpoBase('dia'), operation_id: 'curto' }, 400, undefined],
    ];
    for (const [corpo, status, motivo] of casos) {
      const r = await x.lancar(corpo);
      assert.equal(r.statusCode, status, `${corpo.tipo}: ${r.body}`);
      if (motivo) assert.equal(razao(r), motivo, r.body);
    }
    assert.equal(await prisma().diarioMaquina.count({ where: { cliente_id: x.c } }), 0);
    assert.equal(await x.saldo(x.ureia), 100);
  });

  test('custo da manutenção nas casas da moeda: dinar aceita 3 casas e recusa 4 (D-PROD-679)', async () => {
    const x = await cenario();
    // A troca de moeda pela tela é recusada com estoque já custeado em Real; aqui a empresa já nasce no dinar.
    await prisma().perfilFinanceiroEmpresa.create({ data: { cliente_id: x.c, empresa_id: x.e.id, pais: 'KW', moeda: 'KWD', locale: 'en-US' } });
    const man = await x.ok(x.lancar(x.corpoBase('manutencao', { descricao: 'troca de óleo', custo: '10.125' })), 201);
    assert.equal(man.custo, '10.125');
    const quatro = await x.lancar(x.corpoBase('manutencao', { descricao: 'troca de óleo', custo: '10.1234' }));
    assert.deepEqual([quatro.statusCode, razao(quatro)], [422, 'custo_invalido']);
  });

  test('os tipos simples gravam: dia, parada (parou), manutenção (custo com 2 casas) e a sobra no tipo insumos', async () => {
    const x = await cenario();
    const dia = await x.ok(x.lancar(x.corpoBase('dia', { implemento_bem_id: x.grade.id, observacao: 'dia cheio', parou: true, motivo_parada: 'chuva' })), 201);
    assert.deepEqual([dia.implemento_bem_id, dia.parou, dia.motivo_parada, dia.produtos], [x.grade.id, true, 'chuva', []]);
    const parada = await x.ok(x.lancar(x.corpoBase('parada', { motivo_parada: 'pneu furado' })), 201);
    assert.equal(parada.parou, true);
    const man = await x.ok(x.lancar(x.corpoBase('manutencao', { tipo_manutencao: 'corretiva', descricao: 'troca de mangueira', horas_parada: '2.5', custo: '350.5' })), 201);
    assert.deepEqual([man.custo, man.horas_parada], ['350.50', '2.5000']);
    const sobra = await x.ok(x.lancar(x.corpoBase('insumos', { litros: '35', destino_implemento_id: x.pulverizador.id, motivo: 'sobra do tanque', origem_servico_id: x.servico.id })), 201);
    assert.deepEqual([sobra.litros, sobra.destino_implemento_id, sobra.origem_servico_id, sobra.produtos], ['35.0000', x.pulverizador.id, x.servico.id, []]);
    const lista = await x.ok(x.req('GET', `${URL_DIARIO}?empresa_id=${x.e.id}&maquina_servico_id=${x.ms.id}`));
    assert.equal(lista.length, 4);
  });

  test('máquina fora do serviço e serviço concluído: 422, nada gravado', async () => {
    const x = await cenario();
    const fora = await x.maquinaNoServico({ ativo: false, saiu_em: new Date() });
    const r1 = await x.lancar({ ...x.corpoBase('dia'), maquina_servico_id: fora.id });
    assert.deepEqual([r1.statusCode, razao(r1)], [422, 'maquina_fora_do_servico']);
    await prisma().servicoConcluido.create({
      data: {
        cliente_id: x.c, empresa_id: x.e.id, servico_id: x.servico.id, tipo_atividade_id: x.ms.tipo_atividade_id, tipo_atividade_nome: x.ms.tipo_atividade_nome,
        data: new Date('2027-06-12T00:00:00.000Z'), por_id: x.adm.usuario.id, por_nome: 'Adm',
      },
    });
    const r2 = await x.lancar(x.corpoBase('dia'));
    assert.deepEqual([r2.statusCode, razao(r2)], [422, 'servico_concluido']);
    assert.equal(await prisma().diarioMaquina.count({ where: { cliente_id: x.c } }), 0);
  });

  test('troca de implemento atualiza a máquina do serviço; o mesmo implemento e o de outra fazenda recusam', async () => {
    const x = await cenario();
    const igual = await x.lancar(x.corpoBase('troca_implemento', { implemento_bem_id: x.grade.id }));
    assert.deepEqual([igual.statusCode, razao(igual)], [422, 'implemento_igual']);
    const outra = await x.lancar(x.corpoBase('troca_implemento', { implemento_bem_id: x.implementoOutra.id }));
    assert.deepEqual([outra.statusCode, razao(outra)], [422, 'implemento_invalido']);
    const semImpl = await x.lancar(x.corpoBase('troca_implemento'));
    assert.deepEqual([semImpl.statusCode, razao(semImpl)], [422, 'implemento_obrigatorio']);
    const fora = await x.lancar(x.corpoBase('dia', { motivo_troca_implemento: 'quebrou' }));
    assert.deepEqual([fora.statusCode, razao(fora)], [422, 'campo_fora_do_tipo']);
    const r = await x.ok(x.lancar(x.corpoBase('troca_implemento', { implemento_bem_id: x.pulverizador.id, motivo_troca_implemento: 'vai pulverizar' })), 201);
    assert.deepEqual([r.implemento_bem_id, r.motivo_troca_implemento], [x.pulverizador.id, 'vai pulverizar']);
    const ms = await prisma().maquinaServico.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: x.ms.id } } });
    assert.equal(ms.implemento_bem_id, x.pulverizador.id);
  });

  test('deslocamento: aberto sem a hora de fim; o PATCH fecha e calcula as horas; o resto recusa', async () => {
    const x = await cenario();
    const fechado = await x.ok(x.lancar(x.corpoBase('deslocamento', { hora_inicio: '06:00', hora_fim: '07:30' })), 201);
    assert.equal(fechado.horas_deslocamento, '1.5000');
    const aberto = await x.ok(x.lancar(x.corpoBase('deslocamento', { hora_inicio: '13:15' })), 201);
    assert.deepEqual([aberto.hora_fim, aberto.horas_deslocamento], [null, null]);

    const fecha = await x.ok(x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { hora_fim: '14:00' }));
    assert.deepEqual([fecha.hora_fim, fecha.horas_deslocamento], ['14:00', '0.7500']);
    // Resposta perdida: repetir a mesma chegada responde a que está gravada, sem segundo registro na auditoria.
    const eventos = () => prisma().auditLog.count({ where: { cliente_id: x.c, entidade_id: aberto.id, acao: 'update' } });
    const n = await eventos();
    const mesma = await x.ok(x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { hora_fim: '14:00' }));
    assert.deepEqual([mesma.id, mesma.hora_fim, await eventos()], [aberto.id, '14:00', n]);
    const deNovo = await x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { hora_fim: '15:00' });
    assert.deepEqual([deNovo.statusCode, razao(deNovo)], [422, 'deslocamento_ja_fechado']);
    const dia = await x.ok(x.lancar(x.corpoBase('dia')), 201);
    const outroTipo = await x.req('PATCH', `${URL_DIARIO}/${dia.id}`, { hora_fim: '15:00' });
    assert.deepEqual([outroTipo.statusCode, razao(outroTipo)], [422, 'nao_e_deslocamento']);
    assert.equal((await x.req('PATCH', `${URL_DIARIO}/nao-existe`, { hora_fim: '15:00' })).statusCode, 404);
    assert.equal((await x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { hora_fim: '15:00', hora_inicio: '01:00' })).statusCode, 400);
  });

  test('deslocamento que passa da meia-noite: lança, fecha e corrige com a chegada no dia seguinte', async () => {
    const x = await cenario();
    const inteiro = await x.ok(x.lancar(x.corpoBase('deslocamento', { hora_inicio: '23:00', hora_fim: '01:00' })), 201);
    assert.deepEqual([inteiro.hora_inicio, inteiro.hora_fim, inteiro.horas_deslocamento], ['23:00', '01:00', '2.0000']);
    const aberto = await x.ok(x.lancar(x.corpoBase('deslocamento', { hora_inicio: '22:30' })), 201);
    const fechado = await x.ok(x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { hora_fim: '00:45' }));
    assert.deepEqual([fechado.hora_fim, fechado.horas_deslocamento], ['00:45', '2.2500']);
    const corrigido = await x.ok(x.req('PATCH', `${URL_DIARIO}/${inteiro.id}/corrigir`, { hora_fim: '02:30' }));
    assert.equal(corrigido.horas_deslocamento, '3.5000');
    const dia = await x.lancar(x.corpoBase('dia', { hora_inicio: '23:00', hora_fim: '01:00' }));
    assert.deepEqual([dia.statusCode, razao(dia)], [422, 'hora_fim_antes_inicio']);
  });

  test('registro antigo de funcionário que foi inativado: corrige o resto; trocar por um inativo segue recusado', async () => {
    const x = await cenario();
    const d = await x.ok(x.lancar(x.corpoBase('dia', { area_feita: '5' })), 201);
    await prisma().fornecedor.update({ where: { id: x.joao.id }, data: { ativo: false } });
    // A tela reenvia o mesmo operador junto.
    const corrigido = await x.ok(x.req('PATCH', `${URL_DIARIO}/${d.id}/corrigir`, { observacao: 'conferido', operador_id: x.joao.id }));
    assert.deepEqual([corrigido.observacao, corrigido.operador_id, corrigido.operador_nome], ['conferido', x.joao.id, 'João']);
    const saiu = await prisma().fornecedor.create({
      data: { cliente_id: x.c, empresa_id: x.e.id, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome: 'Pedro', tipos: ['funcionario'], funcionario_tipo: 'MENSALISTA', ativo: false },
    });
    const troca = await x.req('PATCH', `${URL_DIARIO}/${d.id}/corrigir`, { operador_id: saiu.id });
    assert.deepEqual([troca.statusCode, razao(troca)], [422, 'operador_inativo']);
  });
});

describe('Diário da máquina — a data da atividade', () => {
  test('não passa do primeiro registro do diário, do abastecimento nem da conclusão; até eles, muda', async () => {
    const x = await cenario();
    const mudar = (data) => x.req('PATCH', `/processos-area/avulsos/${x.servico.id}`, { data });
    const recusa = async (data, motivo) => {
      const r = await mudar(data);
      assert.deepEqual([r.statusCode, razao(r)], [422, motivo], r.body);
    };
    const abastecimento = await x.ok(x.lancar(x.corpoBase('abastecimento', { data: '2027-06-08', litros: '10', produto_id: x.diesel.id, local_estoque_id: x.galpao.id })), 201);
    await recusa('2027-06-09', 'data_depois_do_abastecimento');
    const d = await x.ok(x.lancar(x.corpoBase('dia', { data: '2027-06-04', area_feita: '5' })), 201);
    await recusa('2027-06-05', 'data_depois_do_diario');
    await x.ok(mudar('2027-06-04'));
    await x.ok(x.req('DELETE', `${URL_DIARIO}/${d.id}`));
    await x.ok(x.req('DELETE', `${URL_DIARIO}/${abastecimento.id}`));
    await x.ok(x.req('POST', '/processos-area/servicos-concluidos', { servico_id: x.servico.id, area_id: x.servico.area_id, tipo_atividade_id: x.servico.tipo_atividade_id, data: '2027-06-10' }), 201);
    await recusa('2027-06-14', 'data_depois_da_conclusao');
    assert.equal((await x.ok(mudar('2027-06-10'))).data, '2027-06-10');
  });
});

/**
 * D-PROD-643 — o medidor segue o cadastro do bem e o histórico da máquina.
 * O caminhão tem odômetro (km), leitura 1000 no cadastro em 01/01/2027 e salto máximo de 500 km no tipo.
 */
const comCaminhao = async (x) => {
  const trator = await prisma().bemPatrimonial.findUnique({ where: { id: x.trator.id } });
  const tipoCaminhao = await prisma().tipoPatrimonial.create({
    data: { cliente_id: x.c, familia_id: trator.familia_id, codigo: `CAM_${++seq}`, nome: 'Caminhão', salto_maximo_medidor: '500' },
  });
  const caminhao = await prisma().bemPatrimonial.create({
    data: {
      cliente_id: x.c, empresa_id: x.e.id, numero: `B-${++seq}`, nome: 'Caminhão 1', natureza: 'VEICULO', familia_id: trator.familia_id, tipo_id: tipoCaminhao.id,
      medidor_tipo: 'ODOMETRO', medidor_unidade: 'km', medidor_leitura_inicial: '1000', medidor_origem: 'CADASTRO_INICIAL', medidor_leitura_atual: '1000', medidor_data_leitura: new Date('2027-01-01T00:00:00.000Z'),
    },
  });
  const ms2 = await x.maquinaNoServico({ bem_id: caminhao.id, implemento_bem_id: null });
  const corpo = (tipoRegistro, extra = {}) => ({ ...x.corpoBase(tipoRegistro, extra), maquina_servico_id: ms2.id });
  return { caminhao, ms2, corpo };
};

describe('Diário da máquina — medidor do cadastro (D-PROD-643)', () => {
  test('deslocamento de bem com medidor abre e fecha pela leitura; sem medidor, pela hora; leitura em bem sem medidor recusa', async () => {
    const x = await cenario();
    const k = await comCaminhao(x);
    const semLeitura = await x.lancar(k.corpo('deslocamento', { hora_inicio: '06:00' }));
    assert.deepEqual([semLeitura.statusCode, razao(semLeitura)], [422, 'leitura_saida_obrigatoria']);
    const aberto = await x.ok(x.lancar(k.corpo('deslocamento', { horimetro_inicial: '1000' })), 201);
    assert.deepEqual([aberto.hora_inicio, aberto.horimetro_inicial, aberto.horimetro_final], [null, '1000.0000', null]);
    const soHora = await x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { hora_fim: '07:00' });
    assert.deepEqual([soHora.statusCode, razao(soHora)], [422, 'leitura_chegada_obrigatoria']);
    const menor = await x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { horimetro_final: '990' });
    assert.deepEqual([menor.statusCode, razao(menor)], [422, 'horimetro_final_menor']);
    // Um abastecimento no meio do deslocamento, no mesmo dia (1020), não impede fechar em 1050 (a série é por dia).
    await x.ok(x.lancar(k.corpo('abastecimento', { litros: '10', produto_id: x.diesel.id, local_estoque_id: x.galpao.id, leitura: '1020' })), 201);
    const fechado = await x.ok(x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { horimetro_final: '1050' }));
    assert.deepEqual([fechado.horimetro_final, fechado.hora_fim], ['1050.0000', null]);
    const mesma = await x.ok(x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { horimetro_final: '1050' }));
    assert.equal(mesma.horimetro_final, '1050.0000');
    const comHora = await x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { horimetro_final: '1050', hora_fim: '09:00' });
    assert.deepEqual([comHora.statusCode, razao(comHora)], [422, 'deslocamento_ja_fechado']);
    const deNovo = await x.req('PATCH', `${URL_DIARIO}/${aberto.id}`, { horimetro_final: '1060' });
    assert.deepEqual([deNovo.statusCode, razao(deNovo)], [422, 'deslocamento_ja_fechado']);

    // O trator não tem medidor: o deslocamento vai pela hora, e leitura nenhuma entra.
    const leituraSemMedidor = await x.lancar(x.corpoBase('dia', { horimetro_final: '10' }));
    assert.deepEqual([leituraSemMedidor.statusCode, razao(leituraSemMedidor)], [422, 'maquina_sem_medidor']);
    const abastecSemMedidor = await x.lancar(x.corpoBase('abastecimento', { litros: '10', produto_id: x.diesel.id, local_estoque_id: x.galpao.id, leitura: '5' }));
    assert.deepEqual([abastecSemMedidor.statusCode, razao(abastecSemMedidor), abastecSemMedidor.json().details?.field ?? abastecSemMedidor.json().field], [422, 'maquina_sem_medidor', 'leitura']);
  });

  test('a leitura não fica abaixo da anterior nem acima da posterior; salto grande pede confirmar; o diário entra na leitura atual', async () => {
    const x = await cenario();
    const k = await comCaminhao(x);
    const abaixoCadastro = await x.lancar(k.corpo('dia', { horimetro_inicial: '900', horimetro_final: '950' }));
    assert.deepEqual([abaixoCadastro.statusCode, razao(abaixoCadastro)], [422, 'leitura_menor_que_anterior']);
    const salto = await x.lancar(k.corpo('dia', { horimetro_inicial: '1000', horimetro_final: '1600' }));
    assert.deepEqual([salto.statusCode, razao(salto)], [422, 'salto_grande']);
    await x.ok(x.lancar(k.corpo('dia', { horimetro_inicial: '1000', horimetro_final: '1600', confirmar_salto: true })), 201);
    // Um dia antes, a leitura não passa da do dia 10 (a inicial 1000 é a posterior).
    const passa = await x.lancar(k.corpo('dia', { data: '2027-06-09', horimetro_inicial: '1000', horimetro_final: '1100' }));
    assert.deepEqual([passa.statusCode, razao(passa)], [422, 'leitura_passa_posterior']);
    // No dia seguinte, a leitura não fica abaixo da final do dia 10.
    const abaixoDiario = await x.lancar(k.corpo('abastecimento', { data: '2027-06-11', litros: '10', produto_id: x.diesel.id, local_estoque_id: x.galpao.id, leitura: '1500' }));
    assert.deepEqual([abaixoDiario.statusCode, razao(abaixoDiario)], [422, 'leitura_menor_que_anterior']);
    await x.ok(x.lancar(k.corpo('abastecimento', { data: '2027-06-11', litros: '10', produto_id: x.diesel.id, local_estoque_id: x.galpao.id, leitura: '1620' })), 201);

    const h = await x.ok(x.req('GET', `/processos-area/maquinas/${k.caminhao.id}/historico?empresa_id=${x.e.id}`));
    assert.deepEqual(h.bem.leitura_atual, { leitura: '1620.0000', data: '2027-06-11', origem: 'ABASTECIMENTO' });
    assert.deepEqual([h.bem.medidor_tipo, h.resumo.unidade, h.resumo.uso], ['ODOMETRO', 'km', '600.0000']);
  });

  test('histórico: a máquina que saiu do serviço continua com o diário; o resumo soma uso, combustível, manutenção e custo por km', async () => {
    const x = await cenario();
    const k = await comCaminhao(x);
    await x.ok(x.lancar(k.corpo('dia', { horimetro_inicial: '1000', horimetro_final: '1400', area_feita: '10' })), 201);
    await x.ok(x.lancar(k.corpo('abastecimento', { litros: '80', produto_id: x.diesel.id, local_estoque_id: x.galpao.id })), 201);
    await x.ok(x.lancar(k.corpo('manutencao', { tipo_manutencao: 'Pneu', descricao: 'Troca de pneu', custo: '120', horas_parada: '2' })), 201);
    await x.ok(x.req('PATCH', `/processos-area/maquinas-servico/${k.ms2.id}`, { ativo: false }));

    const h = await x.ok(x.req('GET', `/processos-area/maquinas/${k.caminhao.id}/historico?empresa_id=${x.e.id}`));
    assert.equal(h.servicos.length, 1);
    assert.deepEqual([h.servicos[0].id, h.servicos[0].ativo, typeof h.servicos[0].saiu_em], [k.ms2.id, false, 'string']);
    assert.deepEqual(h.diario.map((d) => d.tipo).sort(), ['dia', 'manutencao']);
    assert.deepEqual(h.abastecimentos.map((a) => [a.quantidade, a.unidade, a.operador_nome, a.servico_id]), [['80.0000', 'L', 'João', x.servico.id]], 'D-PROD-760: o abastecimento aparece uma vez só');
    assert.deepEqual(
      [h.resumo.uso, h.resumo.combustivel.litros, h.resumo.combustivel.litros_por_unidade, h.resumo.combustivel.custo, h.resumo.manutencao.custo, h.resumo.manutencao.horas_parada, h.resumo.custo, h.resumo.custo_unitario],
      ['400.0000', '80.0000', '0.2000', '480.00', '120.00', '2.0000', '600.00', '1.50']
    );
    // O período tira o que ficou fora dele.
    const fora = await x.ok(x.req('GET', `/processos-area/maquinas/${k.caminhao.id}/historico?empresa_id=${x.e.id}&de=2027-07-01`));
    assert.deepEqual([fora.diario.length, fora.resumo.uso, fora.resumo.custo_unitario], [0, '0.0000', null]);
    // A lista do serviço continua trazendo a máquina que saiu quando pedida.
    const todas = await x.ok(x.req('GET', `/processos-area/maquinas-servico?empresa_id=${x.e.id}&incluir_inativas=true`));
    assert.ok(todas.some((m) => m.id === k.ms2.id && m.ativo === false));

    // Outra conta não vê.
    const y = await cenario();
    assert.equal((await y.req('GET', `/processos-area/maquinas/${k.caminhao.id}/historico?empresa_id=${y.e.id}`)).statusCode, 404);
    assert.equal((await y.req('GET', `/processos-area/maquinas/${k.caminhao.id}/historico?empresa_id=${x.e.id}`)).statusCode, 404);
  });
});

describe('Histórico da máquina — depreciação só dentro do cronograma (D-PROD-644)', () => {
  test('meses fora do cronograma da prévia não entram; a última quota vale no seu mês', async () => {
    const x = await cenario();
    const k = await comCaminhao(x);
    // R$ 1.000, residual 0, 10 meses a partir de 2027-03: quota 100; o cronograma vai de 2027-03 a 2027-12.
    await prisma().bemPatrimonial.update({
      where: { id: k.caminhao.id },
      data: { depreciavel: true, depreciacao_metodo: 'LINEAR', vida_util_meses: 10, residual_modo: 'VALOR', valor_residual: '0', valor_aquisicao: '1000', data_inicio_depreciacao: new Date('2027-03-01T00:00:00.000Z') },
    });
    await x.ok(x.lancar(k.corpo('dia', { horimetro_inicial: '1000', horimetro_final: '1100' })), 201);
    const jan = await x.ok(x.req('GET', `/processos-area/maquinas/${k.caminhao.id}/historico?empresa_id=${x.e.id}&de=2027-01-01&ate=2027-06-30`));
    assert.deepEqual([jan.resumo.depreciacao.meses, jan.resumo.depreciacao.custo], [4, '400.00'], 'de março a junho, não janeiro e fevereiro');
    const tudo = await x.ok(x.req('GET', `/processos-area/maquinas/${k.caminhao.id}/historico?empresa_id=${x.e.id}&de=2027-01-01&ate=2028-06-30`));
    assert.deepEqual([tudo.resumo.depreciacao.meses, tudo.resumo.depreciacao.custo], [10, '1000.00'], 'nunca passa do valor depreciável');
  });
});

describe('Excluir a atividade que tem máquina e diário (D-PROD-700)', () => {
  const excluirAtividade = (x) => x.req('DELETE', `/processos-area/avulsos/${x.servico.id}`);
  const insumos = (x) => x.corpoBase('insumos', { volume_l: '400', local_estoque_id: x.galpao.id, produtos: [{ produto_id: x.ureia.id, quantidade: '30', unidade: 'KG' }] });

  test('com registro no diário: recusa com a frase do que fazer e nada muda; excluído o registro, o saldo volta e a atividade sai', async () => {
    const x = await cenario();
    const d = await x.ok(x.lancar(insumos(x)), 201);
    assert.equal(await x.saldo(x.ureia), 70);

    const r = await excluirAtividade(x);
    assert.deepEqual([r.statusCode, razao(r)], [422, 'servico_com_diario'], r.body);
    assert.match(r.json().message, /tem 1 registro no diário da máquina: exclua primeiro/);
    const intacta = await prisma().apontamentoAtividade.findFirst({ where: { cliente_id: x.c, id: x.servico.id } });
    assert.equal(intacta.excluido_em, null);
    assert.equal((await prisma().maquinaServico.findFirst({ where: { id: x.ms.id } })).ativo, true, 'a máquina continua no serviço');
    assert.equal(await x.saldo(x.ureia), 70);

    // o caminho que a frase indica funciona: a baixa não fica presa
    assert.ok([200, 204].includes((await x.req('DELETE', `${URL_DIARIO}/${d.id}`)).statusCode));
    assert.equal(await x.saldo(x.ureia), 100);
    const ok = await excluirAtividade(x);
    assert.equal(ok.statusCode, 204, ok.body);
    assert.equal(await x.saldo(x.ureia), 100, 'o saldo não volta duas vezes');
    assert.ok((await prisma().apontamentoAtividade.findFirst({ where: { cliente_id: x.c, id: x.servico.id } })).excluido_em);
    const ms = await prisma().maquinaServico.findFirst({ where: { id: x.ms.id } });
    assert.equal(ms.ativo, false);
    assert.ok(ms.saiu_em instanceof Date);
    const [ev] = await prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'ApontamentoAtividade', acao: 'delete', entidade_id: x.servico.id } });
    assert.deepEqual(ev.dados_novos.maquinas_encerradas, [x.ms.id]);
    // e ninguém lança mais nada nela
    const depois = await x.lancar(insumos(x));
    assert.ok([404, 422].includes(depois.statusCode), depois.body);
    assert.equal(await x.saldo(x.ureia), 100);
  });

  test('concluída com diário: a frase diz que não pode ser excluída; concluída sem diário: sai', async () => {
    const x = await cenario();
    const concluir = () =>
      prisma().servicoConcluido.create({
        data: { cliente_id: x.c, empresa_id: x.e.id, servico_id: x.servico.id, tipo_atividade_id: x.servico.tipo_atividade_id, tipo_atividade_nome: 'ADUBAÇÃO', data: new Date('2027-06-14'), por_id: x.adm.usuario.id, por_nome: 'Adm' },
      });
    await x.ok(x.lancar(insumos(x)), 201);
    await concluir();
    const r = await excluirAtividade(x);
    assert.deepEqual([r.statusCode, razao(r)], [422, 'servico_concluido_com_diario'], r.body);
    assert.equal(await x.saldo(x.ureia), 70);

    const y = await cenario();
    await prisma().servicoConcluido.create({
      data: { cliente_id: y.c, empresa_id: y.e.id, servico_id: y.servico.id, tipo_atividade_id: y.servico.tipo_atividade_id, tipo_atividade_nome: 'ADUBAÇÃO', data: new Date('2027-06-14'), por_id: y.adm.usuario.id, por_nome: 'Adm' },
    });
    assert.equal((await excluirAtividade(y)).statusCode, 204);
    assert.equal(await prisma().servicoConcluido.count({ where: { cliente_id: y.c } }), 1, 'a conclusão fica no histórico');
  });

  test('ao mesmo tempo, lançar no diário e excluir a atividade: nunca sobra baixa numa atividade excluída', async () => {
    for (let i = 0; i < 6; i += 1) {
      const x = await cenario();
      const [lancado, excluida] = await Promise.all([x.lancar(insumos(x)), excluirAtividade(x)]);
      const a = await prisma().apontamentoAtividade.findFirst({ where: { cliente_id: x.c, id: x.servico.id } });
      const registros = await prisma().diarioMaquina.count({ where: { cliente_id: x.c, excluido_em: null } });
      assert.ok(!(a.excluido_em && registros > 0), `lançar ${lancado.statusCode}, excluir ${excluida.statusCode}`);
      assert.equal(await x.saldo(x.ureia), registros > 0 ? 70 : 100);
      assert.ok(lancado.statusCode < 500 && excluida.statusCode < 500, `${lancado.body} ${excluida.body}`);
    }
  });

  test('no planejamento: o lançamento sem produto com máquina no serviço sai de forma lógica (antes, a ligação barrava); com diário, recusa', async () => {
    const x = await cenario();
    const modelo = await x.ok(x.req('POST', '/modelos-processo', { nome: 'Trato', vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: x.servico.tipo_atividade_id, dias_apos_anterior: 0 }] }), 201);
    const [p] = await x.ok(x.req('POST', '/processos-area', { modelo_processo_id: modelo.id, area_ids: [x.servico.area_id], data_inicio: '2027-06-01' }), 201);
    const lancado = await x.ok(x.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/apontamentos`, { data: '2027-06-02', quantidade: 5 }), 201);
    const apontamento = lancado.etapas[0].apontamentos[0];
    const ms = await x.maquinaNoServico({ servico_id: apontamento.id });
    const excluir = () => x.req('DELETE', `/processos-area/${p.id}/apontamentos/${apontamento.id}`);

    const d = await x.ok(x.lancar({ ...insumos(x), maquina_servico_id: ms.id }), 201);
    const r = await excluir();
    assert.deepEqual([r.statusCode, razao(r)], [422, 'servico_com_diario'], r.body);
    assert.equal(await x.saldo(x.ureia), 70);
    assert.ok([200, 204].includes((await x.req('DELETE', `${URL_DIARIO}/${d.id}`)).statusCode));

    const depois = await x.ok(excluir());
    assert.equal(depois.etapas[0].apontamentos.length, 0);
    assert.equal(await x.saldo(x.ureia), 100);
    assert.ok((await prisma().apontamentoAtividade.findFirst({ where: { cliente_id: x.c, id: apontamento.id } })).excluido_em, 'a linha fica');
    assert.equal((await prisma().maquinaServico.findFirst({ where: { id: ms.id } })).ativo, false);

    // sem produto nenhum na história dele: também lógico, por causa da máquina
    const outro = (await x.ok(x.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/apontamentos`, { data: '2027-06-03', quantidade: 5 }), 201)).etapas[0].apontamentos[0];
    await x.maquinaNoServico({ servico_id: outro.id });
    await x.ok(x.req('DELETE', `/processos-area/${p.id}/apontamentos/${outro.id}`));
    assert.ok((await prisma().apontamentoAtividade.findFirst({ where: { cliente_id: x.c, id: outro.id } })).excluido_em);
  });
});
