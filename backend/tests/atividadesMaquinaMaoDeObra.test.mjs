/**
 * ATIVIDADES-E2 — máquina e mão de obra no apontamento do processo, contra PostgreSQL real e HTTP autenticado.
 *
 * - máquina: só a leitura final; a inicial vem da série do bem (cadastro até a data, outras máquinas); sem leitura até
 *   a data, a inicial é digitada; a final não passa da leitura posterior; salto acima do teto pede confirmação;
 * - a final entra na série do bem (leitura operacional do cadastro do bem);
 * - mão de obra: papel Funcionário, ativo, da fazenda; horas ou diárias (até 31);
 * - editar: sem a chave não muda; data com máquina recusa; trocar marca as antigas como excluídas; "só o último";
 * - excluir com linha é lógico; bem e parceiro usados não saem do cadastro; só em lançamento excluído, o bem sai (D-PROD-772).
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
const campo = (r) => r.json().field ?? r.json().details?.field;
const op = () => `op-${randomUUID()}`;
let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });

  const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Preparo de solo' });
  assert.equal(g.statusCode, 201, g.body);
  const tipo = async (nome, flags) => {
    const r = await req('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.json().id, vale_para: 'AMBOS', medido_em: 'HA', ...flags });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const tipoGradagem = await tipo('Gradagem', { pede_maquina: true, pede_mao_de_obra: true });
  const tipoRocada = await tipo('Roçada', {});

  const famMaq = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: 'MAQ_E2', nome: 'Máquinas E2', natureza: 'MAQUINA' } });
  const famVei = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: 'VEI_E2', nome: 'Veículos E2', natureza: 'VEICULO' } });
  const famImp = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: 'IMP_E2', nome: 'Implementos E2', natureza: 'IMPLEMENTO' } });
  const tTrator = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famMaq.id, codigo: 'TRATOR_E2', nome: 'Trator', salto_maximo_medidor: '50' } });
  const tCarro = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famVei.id, codigo: 'CARRO_E2', nome: 'Caminhonete' } });
  const tGrade = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famImp.id, codigo: 'GRADE_E2', nome: 'Grade' } });
  const bem = (empresaId, nome, natureza, familia, tipo, medidor = null, extra = {}) =>
    prisma().bemPatrimonial.create({
      data: {
        cliente_id: c, empresa_id: empresaId, numero: `B-${++seq}`, nome, natureza, familia_id: familia.id, tipo_id: tipo.id,
        ...(medidor
          ? {
              medidor_tipo: medidor.tipo, medidor_unidade: medidor.unidade, medidor_leitura_inicial: '0', medidor_leitura_atual: medidor.leitura,
              medidor_data_leitura: new Date(`${medidor.data}T00:00:00Z`), medidor_origem: 'CADASTRO_INICIAL',
            }
          : {}),
        ...extra,
      },
    });
  const horas = (leitura, data) => ({ tipo: 'HORIMETRO', unidade: 'h', leitura, data });
  const trator = await bem(e.id, 'Trator 1', 'MAQUINA', famMaq, tTrator, horas('1000', '2027-01-01'), { custo_uso_unitario: '150' });
  const tratorNovo = await bem(e.id, 'Trator novo', 'MAQUINA', famMaq, tTrator, horas('500', '2027-06-01'));
  const semMedidor = await bem(e.id, 'Gerador', 'MAQUINA', famMaq, tTrator, null, { medidor_tipo: 'SEM_MEDIDOR' });
  const carro = await bem(e.id, 'Caminhonete', 'VEICULO', famVei, tCarro, { tipo: 'ODOMETRO', unidade: 'km', leitura: '20000', data: '2027-01-01' });
  const grade = await bem(e.id, 'Grade aradora', 'IMPLEMENTO', famImp, tGrade);
  const tratorOutra = await bem(e2.id, 'Trator fazenda 2', 'MAQUINA', famMaq, tTrator, horas('10', '2027-01-01'));

  const pessoa = (empresaId, nome, tipos, extra = {}) =>
    prisma().fornecedor.create({ data: { cliente_id: c, empresa_id: empresaId, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome, tipos, ...extra } });
  const joao = await pessoa(e.id, 'João', ['funcionario'], { funcionario_tipo: 'DIARISTA', funcionario_custo_hora: '25.5', funcionario_custo_diaria: '180' });
  const ana = await pessoa(e.id, 'Ana', ['funcionario'], { funcionario_tipo: 'MENSALISTA', funcionario_custo_hora: '30' });
  const loja = await pessoa(e.id, 'Loja', ['fornecedor']);
  const saiu = await pessoa(e.id, 'Saiu', ['funcionario'], { funcionario_tipo: 'MENSALISTA', ativo: false });

  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const area = (nome) =>
    prisma().areaPastagem.create({
      data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome, tamanho_hectares: 60, tipo_cultura: 'Pastagem', ativo: true },
      select: { id: true },
    });
  /** Modelo Gradagem → Roçada numa área nova, a partir de 05/01/2027. */
  const processo = async () => {
    const m = await req('POST', '/modelos-processo', {
      nome: `Reforma ${++seq}`, vale_para: 'PASTAGEM',
      etapas: [{ tipo_atividade_id: tipoGradagem.id }, { tipo_atividade_id: tipoRocada.id, dias_apos_anterior: 5 }],
    });
    assert.equal(m.statusCode, 201, m.body);
    const a = await area(`Pasto ${seq}`);
    const p = await req('POST', '/processos-area', { modelo_processo_id: m.json().id, area_ids: [a.id], data_inicio: '2027-01-05' });
    assert.equal(p.statusCode, 201, p.body);
    return p.json()[0];
  };
  const lancar = (p, corpo, ordem = 1) => req('POST', `/processos-area/${p.id}/etapas/${p.etapas[ordem - 1].id}/apontamentos`, corpo);
  const operacional = async (b) => (await req('GET', `/bens-patrimoniais/${b.id}?empresa_id=${b.empresa_id}`)).json().medidor_operacional;
  return { c, e, e2, req, trator, tratorNovo, semMedidor, carro, grade, tratorOutra, joao, ana, loja, saiu, processo, lancar, operacional };
};

describe('ATIVIDADES-E2 — máquina no lançamento', () => {
  test('a inicial vem sozinha; a final entra na série; o próximo lançamento parte dela', async () => {
    const x = await cenario();
    const p = await x.processo();
    const r = await x.lancar(p, {
      data: '2027-01-10', quantidade: 10, operation_id: op(),
      maquinas: [{ bem_id: x.trator.id, implemento_bem_id: x.grade.id, leitura_final: '1008.5' }],
    });
    assert.equal(r.statusCode, 201, r.body);
    const m = r.json().etapas[0].apontamentos[0].maquinas;
    assert.deepEqual(
      m.map((l) => [l.bem_nome, l.implemento_nome, l.medidor_tipo, l.medidor_unidade, l.leitura_inicial, l.leitura_final, l.uso]),
      [['Trator 1', 'Grade aradora', 'HORIMETRO', 'h', 1000, 1008.5, 8.5]]
    );
    assert.equal(r.json().etapas[0].pede_maquina, true);
    assert.equal(r.json().etapas[1].pede_maquina, false);
    const gravada = await prisma().apontamentoAtividadeMaquina.findFirst({ where: { cliente_id: x.c } });
    assert.equal(String(gravada.custo_unitario), '150', 'o custo do dia fica gravado');

    // A série do bem: a leitura operacional mostrada no cadastro.
    assert.deepEqual(await x.operacional(x.trator).then((o) => [o.leitura, o.data]), ['1008.5000', '2027-01-10']);

    // A lista da tela: a próxima inicial na data.
    const l = await x.req('GET', `/processos-area/opcoes/maquinas/${x.trator.id}/leitura?data=2027-01-12`);
    assert.equal(l.statusCode, 200, l.body);
    assert.deepEqual([l.json().leitura_inicial.leitura, l.json().leitura_inicial.origem, l.json().salto_maximo], ['1008.5000', 'APONTAMENTO', '50.0000']);

    // Segundo lançamento parte da final do primeiro; D-PROD-560: a inicial digitada abaixo da última leitura é recusada.
    const outro = await x.processo();
    const dig = await x.lancar(outro, { data: '2027-01-12', quantidade: 5, operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1010', leitura_inicial: '1008' }] });
    assert.deepEqual([dig.statusCode, razao(dig), campo(dig), dig.json().details.leitura_anterior, dig.json().details.data_anterior], [422, 'leitura_inicial_menor_que_anterior', 'maquinas', '1008.5000', '2027-01-10']);
    const ok = await x.lancar(outro, { data: '2027-01-12', quantidade: 5, operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1012' }] });
    assert.equal(ok.statusCode, 201, ok.body);
    assert.equal(ok.json().etapas[0].apontamentos[0].maquinas[0].leitura_inicial, 1008.5);

    // Um lançamento entre os dois: a final não passa da inicial do que vem depois (1008.5 em 12/01).
    const meio = await x.processo();
    const passa = await x.lancar(meio, { data: '2027-01-11', quantidade: 5, operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1009' }] });
    assert.deepEqual([passa.statusCode, razao(passa), passa.json().details.leitura_posterior], [422, 'leitura_passa_posterior', '1008.5000']);
  });

  test('recusas: tipo que não pede, repetida, outra fazenda, natureza, sem medidor, implemento, final ≤ inicial, salto', async () => {
    const x = await cenario();
    const p = await x.processo();
    const tenta = (maquinas, ordem = 1) => x.lancar(p, { data: '2027-01-10', quantidade: 1, operation_id: op(), maquinas }, ordem);
    const casos = [
      [[{ bem_id: x.trator.id, leitura_final: '1001' }], 'maquina_nao_pedida', 2],
      [[{ bem_id: x.trator.id, leitura_final: '1001' }, { bem_id: x.trator.id, leitura_final: '1002' }], 'maquina_repetida'],
      [[{ bem_id: x.tratorOutra.id, leitura_final: '20' }], 'maquina_inexistente'],
      [[{ bem_id: x.grade.id, leitura_final: '1' }], 'maquina_natureza'],
      [[{ bem_id: x.semMedidor.id, leitura_final: '1' }], 'maquina_sem_medidor'],
      [[{ bem_id: x.trator.id, implemento_bem_id: x.carro.id, leitura_final: '1001' }], 'implemento_invalido'],
      [[{ bem_id: x.trator.id, leitura_final: '1000' }], 'leitura_final_invalida'],
      [[{ bem_id: x.trator.id, leitura_final: '1060' }], 'salto_grande'],
    ];
    for (const [maquinas, esperado, ordem] of casos) {
      const r = await tenta(maquinas, ordem);
      assert.deepEqual([r.statusCode, razao(r)], [422, esperado], r.body);
    }
    const numero = await x.lancar(p, { data: '2027-01-10', quantidade: 1, operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: 1001 }] });
    assert.equal(numero.statusCode, 400, numero.body);
    const semOp = await x.lancar(p, { data: '2027-01-10', quantidade: 1, maquinas: [{ bem_id: x.trator.id, leitura_final: '1001' }] });
    assert.deepEqual([semOp.statusCode, razao(semOp)], [422, 'operation_id_obrigatorio']);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0, 'nada foi gravado');

    // Salto confirmado passa; veículo (hodômetro) também é máquina.
    const conf = await tenta([{ bem_id: x.trator.id, leitura_final: '1060', confirmar_salto: true }, { bem_id: x.carro.id, leitura_final: '20150' }]);
    assert.equal(conf.statusCode, 201, conf.body);
    assert.deepEqual(conf.json().etapas[0].apontamentos[0].maquinas.map((l) => [l.uso, l.medidor_unidade]), [[60, 'h'], [150, 'km']]);
  });

  test('sem leitura até a data, a inicial é digitada; a final não passa da leitura do cadastro posterior', async () => {
    const x = await cenario();
    const p = await x.processo();
    const sem = await x.lancar(p, { data: '2027-02-01', quantidade: 1, operation_id: op(), maquinas: [{ bem_id: x.tratorNovo.id, leitura_final: '450' }] });
    assert.deepEqual([sem.statusCode, razao(sem)], [422, 'leitura_inicial_obrigatoria']);
    const l = await x.req('GET', `/processos-area/opcoes/maquinas/${x.tratorNovo.id}/leitura?data=2027-02-01`);
    assert.deepEqual([l.json().leitura_inicial, l.json().leitura_posterior.leitura, l.json().leitura_posterior.origem], [null, '500.0000', 'CADASTRO']);
    const passa = await x.lancar(p, { data: '2027-02-01', quantidade: 1, operation_id: op(), maquinas: [{ bem_id: x.tratorNovo.id, leitura_inicial: '400', leitura_final: '501' }] });
    assert.deepEqual([passa.statusCode, razao(passa)], [422, 'leitura_passa_posterior']);
    const ok = await x.lancar(p, { data: '2027-02-01', quantidade: 1, operation_id: op(), maquinas: [{ bem_id: x.tratorNovo.id, leitura_inicial: '400', leitura_final: '420' }] });
    assert.equal(ok.statusCode, 201, ok.body);
    assert.deepEqual(ok.json().etapas[0].apontamentos[0].maquinas.map((m) => [m.leitura_inicial, m.leitura_final]), [[400, 420]]);
  });
});

describe('D-PROD-560 — a hora da máquina não é obrigatória; a inicial pode ser digitada', () => {
  test('a inicial digitada acima da última leitura vale; abaixo dela é recusada', async () => {
    const x = await cenario();
    const p = await x.processo();
    const abaixo = await x.lancar(p, { data: '2027-01-10', quantidade: 1, operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_inicial: '999.9', leitura_final: '1010' }] });
    assert.deepEqual([abaixo.statusCode, razao(abaixo), abaixo.json().details.leitura_anterior, abaixo.json().details.data_anterior], [422, 'leitura_inicial_menor_que_anterior', '1000.0000', '2027-01-01']);
    const igual = await x.lancar(p, { data: '2027-01-10', quantidade: 1, operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_inicial: '1000', leitura_final: '1002' }] });
    assert.equal(igual.statusCode, 201, igual.body);
    const outro = await x.processo();
    const acima = await x.lancar(outro, { data: '2027-01-11', quantidade: 1, operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_inicial: '1005', leitura_final: '1010' }] });
    assert.equal(acima.statusCode, 201, acima.body);
    const m = acima.json().etapas[0].apontamentos[0].maquinas[0];
    assert.deepEqual([m.leitura_inicial, m.leitura_final, m.uso, m.custo, m.sem_horas], [1005, 1010, 5, 750, false]);
  });

  test('sem a final: a máquina vai sem horas, fica fora da série do medidor e custa 0', async () => {
    const x = await cenario();
    const p = await x.processo();
    // A inicial que vier sem a final é ignorada.
    const r = await x.lancar(p, { data: '2027-01-10', quantidade: 1, operation_id: op(), maquinas: [{ bem_id: x.trator.id, implemento_bem_id: x.grade.id, leitura_inicial: '5000' }] });
    assert.equal(r.statusCode, 201, r.body);
    const ap = r.json().etapas[0].apontamentos[0];
    assert.deepEqual(ap.maquinas.map((l) => [l.bem_nome, l.implemento_nome, l.leitura_inicial, l.leitura_final, l.uso, l.sem_horas, l.custo]), [['Trator 1', 'Grade aradora', null, null, null, true, 0]]);
    assert.deepEqual([ap.custo.maquinas, ap.custo.linhas_sem_custo], [0, 0]);
    const gravada = await prisma().apontamentoAtividadeMaquina.findFirst({ where: { cliente_id: x.c } });
    assert.deepEqual([gravada.leitura_inicial, gravada.leitura_final, gravada.uso, String(gravada.custo_unitario)], [null, null, null, '150']);

    // Fora da série: a leitura da tela e a operacional do bem continuam no cadastro.
    const l = await x.req('GET', `/processos-area/opcoes/maquinas/${x.trator.id}/leitura?data=2027-01-12`);
    assert.deepEqual([l.json().leitura_inicial.leitura, l.json().leitura_inicial.origem, l.json().leitura_posterior], ['1000.0000', 'CADASTRO', null]);
    assert.equal(await x.operacional(x.trator), null);
    // Um lançamento ANTES dela, com horas, não esbarra nela como "posterior".
    const antes = await x.processo();
    const comHoras = await x.lancar(antes, { data: '2027-01-08', quantidade: 1, operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1004' }] });
    assert.equal(comHoras.statusCode, 201, comHoras.body);
    assert.equal(comHoras.json().etapas[0].apontamentos[0].maquinas[0].leitura_inicial, 1000);

    // "Só o último": a linha sem horas troca e sai mesmo com leitura maior depois.
    const editar = (corpo) => x.req('PATCH', `/processos-area/${p.id}/apontamentos/${ap.id}`, corpo);
    const troca = await editar({ operation_id: op(), maquinas: [{ bem_id: x.trator.id }] });
    assert.equal(troca.statusCode, 200, troca.body);
    const del = await x.req('DELETE', `/processos-area/${p.id}/apontamentos/${ap.id}`);
    assert.equal(del.statusCode, 200, del.body);
  });
});

describe('ATIVIDADES-E2 — mão de obra no lançamento', () => {
  test('funcionário da fazenda em horas ou diárias; recusas; custo do dia gravado', async () => {
    const x = await cenario();
    const p = await x.processo();
    const tenta = (mao_de_obra, ordem = 1) => x.lancar(p, { data: '2027-01-10', quantidade: 1, operation_id: op(), mao_de_obra }, ordem);
    const casos = [
      [[{ parceiro_id: x.joao.id, unidade: 'HORA', quantidade: '8' }], 'mao_de_obra_nao_pedida', 2],
      [[{ parceiro_id: x.joao.id, unidade: 'HORA', quantidade: '8' }, { parceiro_id: x.joao.id, unidade: 'DIARIA', quantidade: '1' }], 'pessoa_repetida'],
      [[{ parceiro_id: 'nao-existe', unidade: 'HORA', quantidade: '8' }], 'pessoa_inexistente'],
      [[{ parceiro_id: x.saiu.id, unidade: 'HORA', quantidade: '8' }], 'pessoa_inativa'],
      [[{ parceiro_id: x.loja.id, unidade: 'HORA', quantidade: '8' }], 'pessoa_nao_funcionario'],
      [[{ parceiro_id: x.joao.id, unidade: 'HORA', quantidade: '0' }], 'mao_de_obra_quantidade_invalida'],
      [[{ parceiro_id: x.joao.id, unidade: 'DIARIA', quantidade: '32' }], 'mao_de_obra_quantidade_invalida'],
    ];
    for (const [linhas, esperado, ordem] of casos) {
      const r = await tenta(linhas, ordem);
      assert.deepEqual([r.statusCode, razao(r), campo(r)], [422, esperado, 'mao_de_obra'], r.body);
    }
    const ok = await tenta([{ parceiro_id: x.joao.id, unidade: 'DIARIA', quantidade: '1' }, { parceiro_id: x.ana.id, unidade: 'HORA', quantidade: '6.5' }]);
    assert.equal(ok.statusCode, 201, ok.body);
    assert.deepEqual(ok.json().etapas[0].apontamentos[0].mao_de_obra.map((l) => [l.parceiro_nome, l.unidade, l.quantidade]), [['João', 'DIARIA', 1], ['Ana', 'HORA', 6.5]]);
    const custos = await prisma().apontamentoAtividadeMaoObra.findMany({ where: { cliente_id: x.c }, orderBy: { ordem: 'asc' } });
    assert.deepEqual(custos.map((l) => String(l.custo_unitario)), ['180', '30']);

    const f = await x.req('GET', `/processos-area/opcoes/funcionarios?empresa_id=${x.e.id}`);
    assert.equal(f.statusCode, 200, f.body);
    assert.deepEqual(f.json().itens.map((i) => [i.nome, i.funcionario_tipo]), [['Ana', 'MENSALISTA'], ['João', 'DIARISTA']]);
    const m = await x.req('GET', `/processos-area/opcoes/maquinas?empresa_id=${x.e.id}`);
    assert.deepEqual(m.json().itens.map((i) => i.nome), ['Caminhonete', 'Gerador', 'Trator 1', 'Trator novo']);
    const i = await x.req('GET', `/processos-area/opcoes/implementos?empresa_id=${x.e.id}`);
    assert.deepEqual(i.json().itens.map((b) => b.nome), ['Grade aradora']);
  });
});

describe('ATIVIDADES-E2 — editar e excluir', () => {
  test('sem a chave não muda; data com máquina recusa; trocar marca as antigas; só o último; excluir é lógico', async () => {
    const x = await cenario();
    const p = await x.processo();
    const r = await x.lancar(p, {
      data: '2027-01-10', quantidade: 10, operation_id: op(),
      maquinas: [{ bem_id: x.trator.id, leitura_final: '1008' }],
      mao_de_obra: [{ parceiro_id: x.joao.id, unidade: 'HORA', quantidade: '8' }],
    });
    assert.equal(r.statusCode, 201, r.body);
    const ap = r.json().etapas[0].apontamentos[0];
    const editar = (corpo) => x.req('PATCH', `/processos-area/${p.id}/apontamentos/${ap.id}`, corpo);

    const obs = await editar({ observacao: 'chuva' });
    assert.equal(obs.statusCode, 200, obs.body);
    assert.equal(obs.json().etapas[0].apontamentos[0].maquinas.length, 1, 'sem a chave as máquinas ficam');
    const data = await editar({ data: '2027-01-11' });
    assert.deepEqual([data.statusCode, razao(data)], [422, 'data_com_maquina']);

    // A leitura da tela ao editar ignora as máquinas do próprio lançamento.
    const lEd = await x.req('GET', `/processos-area/opcoes/maquinas/${x.trator.id}/leitura?data=2027-01-10&apontamento_id=${ap.id}`);
    assert.equal(lEd.json().leitura_inicial.leitura, '1000.0000');
    // Trocar: a inicial é calculada sem a linha antiga (volta a 1000 do cadastro).
    const troca = await editar({ operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1006' }], mao_de_obra: [{ parceiro_id: x.ana.id, unidade: 'HORA', quantidade: '4' }] });
    assert.equal(troca.statusCode, 200, troca.body);
    const depois = troca.json().etapas[0].apontamentos[0];
    assert.deepEqual(depois.maquinas.map((m) => [m.leitura_inicial, m.leitura_final]), [[1000, 1006]]);
    assert.deepEqual(depois.mao_de_obra.map((m) => m.parceiro_nome), ['Ana']);
    assert.equal(await prisma().apontamentoAtividadeMaquina.count({ where: { cliente_id: x.c, NOT: { excluido_em: null } } }), 1, 'a antiga fica, marcada');
    assert.equal(await prisma().apontamentoAtividadeMaoObra.count({ where: { cliente_id: x.c, NOT: { excluido_em: null } } }), 1);

    // Outro lançamento depois, no mesmo trator: este não troca mais as máquinas nem sai.
    const outro = await x.processo();
    const l2 = await x.lancar(outro, { data: '2027-01-15', quantidade: 5, operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1020' }] });
    assert.equal(l2.statusCode, 201, l2.body);
    const bloqueada = await editar({ operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1007' }] });
    assert.deepEqual([bloqueada.statusCode, bloqueada.json().code], [409, 'APONTAMENTO_MAQUINA_LEITURA_POSTERIOR']);
    const del = await x.req('DELETE', `/processos-area/${p.id}/apontamentos/${ap.id}`);
    assert.deepEqual([del.statusCode, del.json().code], [409, 'APONTAMENTO_MAQUINA_LEITURA_POSTERIOR']);

    // Bem usado em lançamento que vale não sai do cadastro.
    const excluirBem = () => x.req('DELETE', `/bens-patrimoniais/${x.trator.id}?empresa_id=${x.e.id}&versao=1`);
    const preso = await excluirBem();
    assert.deepEqual([preso.statusCode, preso.json().code], [409, 'BEM_PATRIMONIAL_EM_USO']);

    // O último sai (lógico); depois o primeiro também.
    const ap2 = l2.json().etapas[0].apontamentos[0];
    const del2 = await x.req('DELETE', `/processos-area/${outro.id}/apontamentos/${ap2.id}`);
    assert.equal(del2.statusCode, 200, del2.body);
    assert.equal(del2.json().etapas[0].apontamentos.length, 0);
    const del1 = await x.req('DELETE', `/processos-area/${p.id}/apontamentos/${ap.id}`);
    assert.equal(del1.statusCode, 200, del1.body);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c, excluido_em: null } }), 0);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 2, 'exclusão lógica: os apontamentos ficam');
    assert.equal(await prisma().apontamentoAtividadeMaquina.count({ where: { cliente_id: x.c, excluido_em: null } }), 0);
    assert.equal(await prisma().apontamentoAtividadeMaoObra.count({ where: { cliente_id: x.c, excluido_em: null } }), 0);
    // A série do bem volta ao cadastro.
    assert.equal(await x.operacional(x.trator), null);

    // Só com lançamentos excluídos, o bem sai (D-PROD-772); a pessoa segue só inativando.
    const bemDel = await excluirBem();
    assert.equal(bemDel.statusCode, 204, bemDel.body);
    const pesDel = await x.req('DELETE', `/fornecedores/${x.joao.id}`);
    assert.deepEqual([pesDel.statusCode, pesDel.json().code, pesDel.json().details.processos], [409, 'PARCEIRO_EM_USO', 1]);
  });
});
