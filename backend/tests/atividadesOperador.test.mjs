/**
 * Máquinas do serviço — o operador do lançamento da atividade e os dados de cada máquina (operador, serviço e área
 * feita), contra PostgreSQL real e HTTP autenticado.
 *
 * - avulso, etapa do planejamento e vários pastos: o operador (Funcionário ativo da fazenda) e, em cada máquina, o
 *   operador, o serviço (tipo de atividade do tenant, ativo) e a área feita (texto decimal ≥ 0); o nome gravado é o do
 *   cadastro;
 * - recusas: operador que não é funcionário, inativo ou de outra fazenda; serviço de outro tenant ou inativo; área
 *   negativa ou número; nome sem o id;
 * - quem não manda continua igual; edição; opções dos implementos com a capacidade do tanque;
 * - banco sem a migration (simulado): sem campo novo, tudo igual e a resposta sem as chaves novas; com campo novo, 422
 *   `operador_indisponivel`.
 */
import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { esquecerMaquinasServicoNoBanco, fixarMaquinasServicoNoBancoParaTeste } from '../src/modules/processosArea/maquinasServicoBanco.js';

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
  esquecerMaquinasServicoNoBanco();
  await limparBanco();
});
afterEach(() => {
  esquecerMaquinasServicoNoBanco();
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
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${corpo.token}` }, ...(payload === undefined ? {} : { payload }) });

  const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Preparo de solo' });
  assert.equal(g.statusCode, 201, g.body);
  const tipo = async (nome, flags = {}) => {
    const r = await req('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.json().id, vale_para: 'AMBOS', medido_em: 'HA', ...flags });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  const tipoGradagem = await tipo('Gradagem', { pede_maquina: true, pede_mao_de_obra: true });
  const tipoPulverizacao = await tipo('Pulverização', { pede_maquina: true });
  const tipoParado = await tipo('Parado');
  await prisma().tipoAtividade.update({ where: { id: tipoParado.id }, data: { ativo: false } });

  const famMaq = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: 'MAQ_OP', nome: 'Máquinas', natureza: 'MAQUINA' } });
  const famImp = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: 'IMP_OP', nome: 'Implementos', natureza: 'IMPLEMENTO' } });
  const tTrator = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famMaq.id, codigo: 'TRATOR_OP', nome: 'Trator' } });
  const tPulv = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famImp.id, codigo: 'PULV_OP', nome: 'Pulverizador' } });
  const bem = (nome, natureza, familia, tipoBem, extra = {}) =>
    prisma().bemPatrimonial.create({ data: { cliente_id: c, empresa_id: e.id, numero: `B-${++seq}`, nome, natureza, familia_id: familia.id, tipo_id: tipoBem.id, ...extra } });
  const horimetro = (leitura) => ({
    medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: '0', medidor_leitura_atual: leitura,
    medidor_data_leitura: new Date('2027-01-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL',
  });
  const trator = await bem('Trator 1', 'MAQUINA', famMaq, tTrator, horimetro('1000'));
  const trator2 = await bem('Trator 2', 'MAQUINA', famMaq, tTrator, horimetro('300'));
  const pulverizador = await bem('Pulverizador', 'IMPLEMENTO', famImp, tPulv, { usa_produto: true, capacidade: '2000', capacidade_unidade: 'L' });
  const grade = await bem('Grade', 'IMPLEMENTO', famImp, tPulv);

  const pessoa = (empresaId, nome, tipos, extra = {}) =>
    prisma().fornecedor.create({ data: { cliente_id: c, empresa_id: empresaId, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome, tipos, ...extra } });
  const joao = await pessoa(e.id, 'João Operador', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });
  const ana = await pessoa(e.id, 'Ana Tratorista', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });
  const loja = await pessoa(e.id, 'Loja', ['fornecedor']);
  const saiu = await pessoa(e.id, 'Saiu', ['funcionario'], { funcionario_tipo: 'MENSALISTA', ativo: false });
  const deOutra = await pessoa(e2.id, 'Maria da Fazenda 2', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });

  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const area = (nome, tamanho = 60) =>
    prisma().areaPastagem.create({
      data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome, tamanho_hectares: tamanho, tipo_cultura: 'Pastagem', ativo: true },
      select: { id: true, nome: true },
    });
  const pasto = await area('PASTO 1');
  const avulso = (extra = {}) =>
    req('POST', '/processos-area/avulsos', { empresa_id: e.id, area_id: pasto.id, tipo_atividade_id: tipoGradagem.id, data: '2027-06-10', quantidade: 20, ...extra });
  /** Modelo Gradagem numa área nova, a partir de 05/01/2027. */
  const processo = async () => {
    const m = await req('POST', '/modelos-processo', { nome: `Reforma ${++seq}`, vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: tipoGradagem.id }] });
    assert.equal(m.statusCode, 201, m.body);
    const a = await area(`Pasto ${seq}`);
    const p = await req('POST', '/processos-area', { modelo_processo_id: m.json().id, area_ids: [a.id], data_inicio: '2027-01-05' });
    assert.equal(p.statusCode, 201, p.body);
    return p.json()[0];
  };
  const lancarEtapa = (p, corpoEtapa) => req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/apontamentos`, corpoEtapa);
  return { c, e, e2, req, tipoGradagem, tipoPulverizacao, tipoParado, trator, trator2, pulverizador, grade, joao, ana, loja, saiu, deOutra, area, pasto, avulso, processo, lancarEtapa };
};

/** A máquina com os 5 campos novos. */
const maquinaCompleta = (x, extra = {}) => ({
  bem_id: x.trator.id,
  implemento_bem_id: x.pulverizador.id,
  leitura_final: '1008',
  operador_id: x.ana.id,
  operador_nome: 'Nome que a tela mostrou',
  servico_tipo_id: x.tipoPulverizacao.id,
  servico_nome: 'Outro nome',
  area_feita: '12.5',
  ...extra,
});
const camposDaMaquina = (m) => [m.operador_id, m.operador_nome, m.servico_tipo_id, m.servico_nome, m.area_feita];

describe('Máquinas do serviço — operador no lançamento da atividade', () => {
  test('avulso com operador e máquina com os 5 campos: grava e devolve o nome do cadastro; a lista também traz', async () => {
    const x = await cenario();
    const r = await x.avulso({ operation_id: op(), operador_id: x.joao.id, operador_nome: 'Outro nome qualquer', maquinas: [maquinaCompleta(x)] });
    assert.equal(r.statusCode, 201, r.body);
    const a = r.json();
    assert.deepEqual([a.operador_id, a.operador_nome], [x.joao.id, 'João Operador'], 'o nome do cadastro, não o do corpo');
    assert.deepEqual(camposDaMaquina(a.maquinas[0]), [x.ana.id, 'Ana Tratorista', x.tipoPulverizacao.id, x.tipoPulverizacao.nome, '12.5000']);
    assert.deepEqual([a.maquinas[0].leitura_inicial, a.maquinas[0].leitura_final, a.maquinas[0].uso], [1000, 1008, 8], 'as leituras seguem iguais');

    const gravado = await prisma().apontamentoAtividade.findFirst({ where: { cliente_id: x.c, id: a.id }, select: { operador_id: true, operador_nome: true } });
    assert.deepEqual(gravado, { operador_id: x.joao.id, operador_nome: 'João Operador' });
    const linha = await prisma().apontamentoAtividadeMaquina.findFirst({ where: { cliente_id: x.c, apontamento_atividade_id: a.id } });
    assert.deepEqual([linha.operador_nome, linha.servico_nome, String(linha.area_feita)], ['Ana Tratorista', x.tipoPulverizacao.nome, '12.5']);

    const lista = await x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}`);
    assert.equal(lista.statusCode, 200, lista.body);
    assert.deepEqual([lista.json()[0].operador_nome, ...camposDaMaquina(lista.json()[0].maquinas[0])], ['João Operador', x.ana.id, 'Ana Tratorista', x.tipoPulverizacao.id, x.tipoPulverizacao.nome, '12.5000']);

    // Só uma parte dos campos: os outros ficam nulos.
    const parcial = await x.avulso({ data: '2027-06-11', operation_id: op(), maquinas: [{ bem_id: x.trator2.id, leitura_final: '310', area_feita: '0' }] });
    assert.equal(parcial.statusCode, 201, parcial.body);
    assert.deepEqual([parcial.json().operador_id, ...camposDaMaquina(parcial.json().maquinas[0])], [null, null, null, null, null, '0.0000']);
  });

  test('etapa do planejamento com operador; editar troca e tira o operador; o processo traz os campos', async () => {
    const x = await cenario();
    const p = await x.processo();
    const r = await x.lancarEtapa(p, { data: '2027-01-10', quantidade: 10, operation_id: op(), operador_id: x.joao.id, maquinas: [maquinaCompleta(x, { implemento_bem_id: x.grade.id })] });
    assert.equal(r.statusCode, 201, r.body);
    const ap = r.json().etapas[0].apontamentos[0];
    assert.deepEqual([ap.operador_id, ap.operador_nome], [x.joao.id, 'João Operador']);
    assert.deepEqual(camposDaMaquina(ap.maquinas[0]), [x.ana.id, 'Ana Tratorista', x.tipoPulverizacao.id, x.tipoPulverizacao.nome, '12.5000']);

    const troca = await x.req('PATCH', `/processos-area/${p.id}/apontamentos/${ap.id}`, { operador_id: x.ana.id, operador_nome: 'qualquer' });
    assert.equal(troca.statusCode, 200, troca.body);
    const depois = troca.json().etapas[0].apontamentos[0];
    assert.deepEqual([depois.operador_id, depois.operador_nome], [x.ana.id, 'Ana Tratorista']);
    assert.deepEqual(camposDaMaquina(depois.maquinas[0]).slice(0, 2), [x.ana.id, 'Ana Tratorista'], 'sem `maquinas` no corpo, as máquinas ficam');

    const tira = await x.req('PATCH', `/processos-area/${p.id}/apontamentos/${ap.id}`, { operador_id: null });
    assert.equal(tira.statusCode, 200, tira.body);
    assert.deepEqual([tira.json().etapas[0].apontamentos[0].operador_id, tira.json().etapas[0].apontamentos[0].operador_nome], [null, null]);

    // Trocar a lista das máquinas com outros dados.
    const maq = await x.req('PATCH', `/processos-area/${p.id}/apontamentos/${ap.id}`, {
      operation_id: op(),
      maquinas: [{ bem_id: x.trator.id, leitura_final: '1009', operador_id: x.joao.id, area_feita: '3' }],
    });
    assert.equal(maq.statusCode, 200, maq.body);
    assert.deepEqual(camposDaMaquina(maq.json().etapas[0].apontamentos[0].maquinas[0]), [x.joao.id, 'João Operador', null, null, '3.0000']);

    const lista = await x.req('GET', `/processos-area?empresa_id=${x.e.id}`);
    assert.equal(lista.json()[0].etapas[0].apontamentos[0].maquinas[0].operador_nome, 'João Operador');
  });

  test('recusas: operador não funcionário, inativo e de outra fazenda; serviço de outro tenant e inativo; área inválida; nome sem id', async () => {
    const x = await cenario();
    const outro = await criarTenant({ papelTenant: 'administrador' });
    const { corpo } = await autenticarNoApp(app, outro.credenciais);
    const reqOutro = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${corpo.token}` }, payload });
    const g = await reqOutro('POST', '/grupos-atividade', { nome_grupo: 'Grupo de outro' });
    const tipoDeOutro = (await reqOutro('POST', '/tipos-atividade', { nome: 'Tipo de outro', grupo_atividade_id: g.json().id, vale_para: 'AMBOS', medido_em: 'HA' })).json();
    assert.ok(tipoDeOutro.id);

    const casos = [
      [{ operador_id: x.loja.id }, 'operador_nao_funcionario', 'operador_id'],
      [{ operador_id: x.saiu.id }, 'operador_inativo', 'operador_id'],
      [{ operador_id: x.deOutra.id }, 'operador_inexistente', 'operador_id'],
      [{ operador_nome: 'Só o nome' }, 'operador_id_obrigatorio', 'operador_id'],
      [{ maquinas: [maquinaCompleta(x, { operador_id: x.loja.id })] }, 'operador_nao_funcionario', 'maquinas[0].operador_id'],
      [{ maquinas: [maquinaCompleta(x, { operador_id: x.deOutra.id })] }, 'operador_inexistente', 'maquinas[0].operador_id'],
      [{ maquinas: [maquinaCompleta(x, { servico_tipo_id: tipoDeOutro.id })] }, 'servico_tipo_inexistente', 'maquinas[0].servico_tipo_id'],
      [{ maquinas: [maquinaCompleta(x, { servico_tipo_id: x.tipoParado.id })] }, 'servico_tipo_inativo', 'maquinas[0].servico_tipo_id'],
      [{ maquinas: [maquinaCompleta(x, { servico_tipo_id: null })] }, 'servico_tipo_id_obrigatorio', 'maquinas[0].servico_tipo_id'],
      [{ maquinas: [maquinaCompleta(x, { area_feita: '-1' })] }, 'area_feita_invalida', 'maquinas[0].area_feita'],
      [{ maquinas: [maquinaCompleta(x, { area_feita: '1,5' })] }, 'area_feita_invalida', 'maquinas[0].area_feita'],
    ];
    for (const [extra, esperado, onde] of casos) {
      const r = await x.avulso({ operation_id: op(), ...extra });
      assert.deepEqual([r.statusCode, razao(r), campo(r)], [422, esperado, onde], r.body);
    }
    const numero = await x.avulso({ operation_id: op(), maquinas: [maquinaCompleta(x, { area_feita: 12.5 })] });
    assert.deepEqual([numero.statusCode, razao(numero), campo(numero)], [400, 'valor_deve_ser_texto', 'area_feita'], numero.body);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0, 'nada foi gravado');

    // Na etapa, as mesmas regras.
    const p = await x.processo();
    const etapa = await x.lancarEtapa(p, { data: '2027-01-10', quantidade: 1, operador_id: x.saiu.id });
    assert.deepEqual([etapa.statusCode, razao(etapa)], [422, 'operador_inativo']);
  });

  test('quem não manda continua igual: nada gravado nas colunas novas; a resposta traz os campos nulos', async () => {
    const x = await cenario();
    const r = await x.avulso({ operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1005' }] });
    assert.equal(r.statusCode, 201, r.body);
    assert.deepEqual([r.json().operador_id, r.json().operador_nome, ...camposDaMaquina(r.json().maquinas[0])], [null, null, null, null, null, null, null]);
    const linha = await prisma().apontamentoAtividadeMaquina.findFirst({ where: { cliente_id: x.c } });
    assert.deepEqual([linha.operador_id, linha.servico_tipo_id, linha.area_feita], [null, null, null]);
    const p = await x.processo();
    const etapa = await x.lancarEtapa(p, { data: '2027-01-10', quantidade: 1 });
    assert.equal(etapa.statusCode, 201, etapa.body);
    assert.equal(etapa.json().etapas[0].apontamentos[0].operador_id, null);
  });

  test('editar o avulso: o operador e as máquinas com os campos novos', async () => {
    const x = await cenario();
    const r = await x.avulso({ operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1005' }] });
    assert.equal(r.statusCode, 201, r.body);
    const id = r.json().id;
    const e1 = await x.req('PATCH', `/processos-area/avulsos/${id}`, { operador_id: x.joao.id });
    assert.equal(e1.statusCode, 200, e1.body);
    assert.deepEqual([e1.json().operador_id, e1.json().operador_nome, e1.json().maquinas[0].operador_id], [x.joao.id, 'João Operador', null]);
    const e2 = await x.req('PATCH', `/processos-area/avulsos/${id}`, { operation_id: op(), maquinas: [maquinaCompleta(x, { leitura_final: '1006', area_feita: '7.25' })] });
    assert.equal(e2.statusCode, 200, e2.body);
    assert.equal(e2.json().operador_nome, 'João Operador', 'sem operador no corpo, o gravado fica');
    assert.deepEqual(camposDaMaquina(e2.json().maquinas[0]), [x.ana.id, 'Ana Tratorista', x.tipoPulverizacao.id, x.tipoPulverizacao.nome, '7.2500']);
    const recusa = await x.req('PATCH', `/processos-area/avulsos/${id}`, { operador_id: x.loja.id });
    assert.deepEqual([recusa.statusCode, razao(recusa)], [422, 'operador_nao_funcionario']);
    const e3 = await x.req('PATCH', `/processos-area/avulsos/${id}`, { operador_id: null });
    assert.deepEqual([e3.statusCode, e3.json().operador_id, e3.json().operador_nome], [200, null, null]);
  });

  test('vários pastos: o operador em todos e a área feita repartida pelo tamanho de cada pasto', async () => {
    const x = await cenario();
    const p2 = await x.area('PASTO 2', 40);
    const r = await x.req('POST', '/processos-area/avulsos/lote', {
      empresa_id: x.e.id, area_ids: [x.pasto.id, p2.id], tipo_atividade_id: x.tipoGradagem.id, data: '2027-06-10', quantidade: 50,
      operation_id: op(), operador_id: x.joao.id,
      maquinas: [maquinaCompleta(x, { leitura_final: '1010', area_feita: '50' }), { bem_id: x.trator2.id, leitura_final: '310' }],
    });
    assert.equal(r.statusCode, 201, r.body);
    const [a1, a2] = r.json().apontamentos;
    assert.deepEqual([a1.operador_nome, a2.operador_nome], ['João Operador', 'João Operador']);
    assert.deepEqual(camposDaMaquina(a1.maquinas[0]), [x.ana.id, 'Ana Tratorista', x.tipoPulverizacao.id, x.tipoPulverizacao.nome, '30.0000']);
    assert.deepEqual(camposDaMaquina(a2.maquinas[0]), [x.ana.id, 'Ana Tratorista', x.tipoPulverizacao.id, x.tipoPulverizacao.nome, '20.0000']);
    assert.deepEqual(camposDaMaquina(a1.maquinas[1]), [null, null, null, null, null], 'a máquina sem campos novos fica com nulos');
    assert.deepEqual([a1.maquinas[0].uso, a2.maquinas[0].uso], [6, 4], 'as horas seguem repartidas como antes');

    // Acima da soma dos pastos, a área é repartida na proporção, sem teto.
    const acima = await x.req('POST', '/processos-area/avulsos/lote', {
      empresa_id: x.e.id, area_ids: [x.pasto.id, p2.id], tipo_atividade_id: x.tipoGradagem.id, data: '2027-06-11',
      operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1020', area_feita: '200' }],
    });
    assert.equal(acima.statusCode, 201, acima.body);
    assert.deepEqual(acima.json().apontamentos.map((a) => a.maquinas[0].area_feita), ['120.0000', '80.0000']);
  });

  test('opções: implementos e máquinas com a capacidade do tanque em litros', async () => {
    const x = await cenario();
    const imp = await x.req('GET', `/processos-area/opcoes/implementos?empresa_id=${x.e.id}`);
    assert.equal(imp.statusCode, 200, imp.body);
    const porNome = Object.fromEntries(imp.json().itens.map((i) => [i.nome, i.capacidade_tanque_l]));
    assert.deepEqual(porNome, { Grade: null, Pulverizador: '2000.0000' });
    const maq = await x.req('GET', `/processos-area/opcoes/maquinas?empresa_id=${x.e.id}`);
    assert.equal(maq.statusCode, 200, maq.body);
    assert.deepEqual(maq.json().itens.map((i) => i.capacidade_tanque_l), [null, null]);
  });

  test('banco sem a migration (simulado): sem campo novo passa igual; com campo novo, 422 operador_indisponivel', async () => {
    const x = await cenario();
    fixarMaquinasServicoNoBancoParaTeste(false);
    const r = await x.avulso({ operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1005' }] });
    assert.equal(r.statusCode, 201, r.body);
    assert.equal('operador_id' in r.json(), false, 'a resposta fica como antes');
    assert.equal('area_feita' in r.json().maquinas[0], false);
    const lista = await x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}`);
    assert.equal('operador_id' in lista.json()[0], false);

    const casos = [
      { operador_id: x.joao.id },
      { operador_nome: 'Só o nome' },
      { maquinas: [{ bem_id: x.trator2.id, leitura_final: '305', area_feita: '1' }] },
      { maquinas: [{ bem_id: x.trator2.id, leitura_final: '305', servico_tipo_id: x.tipoPulverizacao.id }] },
    ];
    for (const extra of casos) {
      const n = await x.avulso({ data: '2027-06-11', operation_id: op(), ...extra });
      assert.deepEqual([n.statusCode, razao(n)], [422, 'operador_indisponivel'], n.body);
    }
    // Nulos não contam como campo novo.
    const nulos = await x.avulso({ data: '2027-06-11', operation_id: op(), operador_id: null, maquinas: [{ bem_id: x.trator2.id, leitura_final: '305', area_feita: null }] });
    assert.equal(nulos.statusCode, 201, nulos.body);

    const p = await x.processo();
    const etapa = await x.lancarEtapa(p, { data: '2027-01-10', quantidade: 1 });
    assert.equal(etapa.statusCode, 201, etapa.body);
    assert.equal('operador_id' in etapa.json().etapas[0].apontamentos[0], false);
    const comOperador = await x.lancarEtapa(p, { data: '2027-01-11', quantidade: 1, operador_id: x.joao.id });
    assert.deepEqual([comOperador.statusCode, razao(comOperador)], [422, 'operador_indisponivel']);
    const edita = await x.req('PATCH', `/processos-area/avulsos/${r.json().id}`, { operador_id: x.joao.id });
    assert.deepEqual([edita.statusCode, razao(edita)], [422, 'operador_indisponivel']);
    const editaNulo = await x.req('PATCH', `/processos-area/avulsos/${r.json().id}`, { operador_id: null });
    assert.equal(editaNulo.statusCode, 200, editaNulo.body);
  });
});
