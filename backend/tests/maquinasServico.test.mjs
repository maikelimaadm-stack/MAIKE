/**
 * Máquinas do serviço — as máquinas num serviço em andamento e a conclusão do serviço, contra PostgreSQL real e HTTP
 * autenticado (`app.inject`).
 *
 * - entrar no serviço: a fazenda, o pasto e o tipo vêm do serviço; o nome do operador vem do cadastro; a mesma máquina
 *   ativa duas vezes "entra na que existe" (200, mesmo id), também na corrida;
 * - recusas: pasto ou tipo divergente, operador que não é Funcionário, inativo ou de outra fazenda, implemento ou
 *   máquina de natureza errada, inativa ou de outra fazenda; nada gravado;
 * - trocar implemento e responsável, sair do serviço (`saiu_em`), corpo vazio, `ativo: true`, máquina já fora;
 * - concluir: as máquinas saem; concluir de novo devolve a mesma; data futura ou antes do serviço; `por_id` de outro;
 *   serviço concluído recusa entrar e alterar; listas e filtros;
 * - tenancy: outra conta não vê a fazenda (404), não usa o serviço nem a máquina (404), nada muda.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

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

  const g = await ok(req('POST', '/grupos-atividade', { nome_grupo: 'Trato do pasto' }), 201);
  const tipo = (nome) => ok(req('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA' }), 201);
  const tipoPulverizacao = await tipo('Pulverização');
  const tipoRocada = await tipo('Roçada');

  const famMaq = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `MAQ_${++seq}`, nome: 'Máquinas', natureza: 'MAQUINA' } });
  const famImp = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `IMP_${++seq}`, nome: 'Implementos', natureza: 'IMPLEMENTO' } });
  const tTrator = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famMaq.id, codigo: `TRATOR_${++seq}`, nome: 'Trator' } });
  const tPulv = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famImp.id, codigo: `PULV_${++seq}`, nome: 'Pulverizador' } });
  const bem = (empresaId, nome, natureza, familia, tipoBem, extra = {}) =>
    prisma().bemPatrimonial.create({
      data: {
        cliente_id: c, empresa_id: empresaId, numero: `B-${++seq}`, nome, natureza, familia_id: familia.id, tipo_id: tipoBem.id,
        // A máquina tem o tipo de medidor (aqui, sem medidor: a máquina do serviço não lê horímetro).
        ...(natureza === 'MAQUINA' ? { medidor_tipo: 'SEM_MEDIDOR' } : {}),
        ...extra,
      },
    });
  const trator = await bem(e.id, 'Trator 1', 'MAQUINA', famMaq, tTrator, { codigo_frota: 'T01' });
  const trator2 = await bem(e.id, 'Trator 2', 'MAQUINA', famMaq, tTrator, { codigo_frota: 'T02' });
  const tratorParado = await bem(e.id, 'Trator parado', 'MAQUINA', famMaq, tTrator, { ativo: false });
  const tratorOutra = await bem(e2.id, 'Trator fazenda 2', 'MAQUINA', famMaq, tTrator);
  const pulverizador = await bem(e.id, 'Pulverizador 2000', 'IMPLEMENTO', famImp, tPulv, { capacidade: '2000', capacidade_unidade: 'L' });
  const grade = await bem(e.id, 'Grade', 'IMPLEMENTO', famImp, tPulv);

  const pessoa = (empresaId, nome, tipos, extra = {}) =>
    prisma().fornecedor.create({ data: { cliente_id: c, empresa_id: empresaId, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome, tipos, ...extra } });
  const joao = await pessoa(e.id, 'João', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });
  const ana = await pessoa(e.id, 'Ana', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });
  const loja = await pessoa(e.id, 'Loja', ['fornecedor']);
  const saiu = await pessoa(e.id, 'Saiu', ['funcionario'], { funcionario_tipo: 'MENSALISTA', ativo: false });
  const joaoOutra = await pessoa(e2.id, 'João da 2', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });

  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const area = (nome) =>
    prisma().areaPastagem.create({
      data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome, tamanho_hectares: 60, tipo_cultura: 'Pastagem', ativo: true },
      select: { id: true, nome: true },
    });
  const pasto = await area('PASTO 1');
  const pasto2 = await area('PASTO 2');

  /** O serviço = o 1º lançamento avulso da atividade no pasto. */
  const servico = async (onde = pasto, t = tipoPulverizacao, data = '2027-06-10') =>
    ok(req('POST', '/processos-area/avulsos', { empresa_id: e.id, area_id: onde.id, tipo_atividade_id: t.id, data, quantidade: 10 }), 201);
  const entrar = (s, extra = {}) =>
    req('POST', '/processos-area/maquinas-servico', {
      servico_id: s.id, area_id: s.area_id, tipo_atividade_id: s.tipo_atividade_id, bem_id: trator.id, implemento_bem_id: pulverizador.id, operador_id: joao.id, operador_nome: 'João', ...extra,
    });
  const concluir = (s, extra = {}) =>
    req('POST', '/processos-area/servicos-concluidos', { servico_id: s.id, area_id: s.area_id, tipo_atividade_id: s.tipo_atividade_id, data: '2027-06-14', observacao: 'terminou bem', ...extra });
  const listar = (query = '') => ok(req('GET', `/processos-area/maquinas-servico?empresa_id=${e.id}${query}`));
  return {
    adm, c, e, e2, req, ok, tipoPulverizacao, tipoRocada, trator, trator2, tratorParado, tratorOutra, pulverizador, grade,
    joao, ana, loja, saiu, joaoOutra, pasto, pasto2, servico, entrar, concluir, listar,
  };
};

describe('Máquinas do serviço — entrar, listar e "entra na que existe"', () => {
  test('entrar grava o pasto, o tipo e a fazenda do serviço e o nome do cadastro; a segunda entrada devolve a mesma', async () => {
    const x = await cenario();
    const s = await x.servico();
    const r = await x.entrar(s, { operador_nome: 'Nome que a tela mostrou' });
    assert.equal(r.statusCode, 201, r.body);
    const m = r.json();
    assert.deepEqual(
      [m.empresa_id, m.servico_id, m.area_id, m.area_nome, m.tipo_atividade_id, m.tipo_atividade_nome, m.bem_id, m.bem_nome, m.bem_codigo_frota],
      [x.e.id, s.id, x.pasto.id, 'PASTO 1', x.tipoPulverizacao.id, s.tipo_atividade_nome, x.trator.id, 'Trator 1', 'T01']
    );
    assert.deepEqual(
      [m.implemento_bem_id, m.implemento_nome, m.capacidade_tanque_l, m.operador_id, m.operador_nome, m.ativo, m.saiu_em],
      [x.pulverizador.id, 'Pulverizador 2000', '2000.0000', x.joao.id, 'João', true, null]
    );
    assert.match(m.criado_em, /^\d{4}-\d{2}-\d{2}T/);

    // Outra pessoa põe a mesma máquina: entra na que existe, sem mudar nada (o responsável continua João).
    const de_novo = await x.entrar(s, { operador_id: x.ana.id, implemento_bem_id: x.grade.id });
    assert.equal(de_novo.statusCode, 200, de_novo.body);
    assert.deepEqual([de_novo.json().id, de_novo.json().operador_nome, de_novo.json().implemento_bem_id], [m.id, 'João', x.pulverizador.id]);
    assert.equal(await prisma().maquinaServico.count({ where: { cliente_id: x.c } }), 1);

    // Outra máquina no mesmo serviço, sem implemento: capacidade nula.
    const t2 = await x.ok(x.entrar(s, { bem_id: x.trator2.id, implemento_bem_id: null, operador_id: x.ana.id }), 201);
    assert.deepEqual([t2.implemento_bem_id, t2.implemento_nome, t2.capacidade_tanque_l, t2.operador_nome], [null, null, null, 'Ana']);

    // Lista: por fazenda, filtra por serviço.
    assert.deepEqual((await x.listar()).map((i) => i.bem_nome), ['Trator 1', 'Trator 2']);
    const outro = await x.servico(x.pasto2, x.tipoRocada);
    assert.deepEqual(await x.listar(`&servico_id=${outro.id}`), []);
    assert.deepEqual((await x.listar(`&servico_id=${s.id}`)).length, 2);
    assert.deepEqual(await x.ok(x.req('GET', `/processos-area/maquinas-servico?empresa_id=${x.e2.id}`)), [], 'outra fazenda: nada');
    assert.equal((await x.req('GET', '/processos-area/maquinas-servico')).statusCode, 400, 'sem a fazenda recusa');

    // A auditoria da entrada.
    const ev = await prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'MaquinaServico', acao: 'create' } });
    assert.equal(ev.length, 2);
  });

  test('corrida: duas entradas da mesma máquina ao mesmo tempo dão uma linha só (201 + 200, mesmo id)', async () => {
    const x = await cenario();
    const s = await x.servico();
    const [a, b] = await Promise.all([x.entrar(s), x.entrar(s, { operador_id: x.ana.id })]);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 201], `${a.body} ${b.body}`);
    assert.equal(a.json().id, b.json().id);
    assert.equal(await prisma().maquinaServico.count({ where: { cliente_id: x.c, ativo: true } }), 1);
  });

  test('recusas na entrada: divergência, operador, máquina e implemento (nada gravado)', async () => {
    const x = await cenario();
    const s = await x.servico();
    const casos = [
      [{ area_id: x.pasto2.id }, 'servico_divergente', 'area_id'],
      [{ area_id: null }, 'servico_divergente', 'area_id'],
      [{ tipo_atividade_id: x.tipoRocada.id }, 'servico_divergente', 'tipo_atividade_id'],
      [{ operador_id: x.loja.id }, 'operador_nao_funcionario', 'operador_id'],
      [{ operador_id: x.saiu.id }, 'operador_inativo', 'operador_id'],
      [{ operador_id: x.joaoOutra.id }, 'operador_inexistente', 'operador_id'],
      [{ implemento_bem_id: x.trator2.id }, 'implemento_invalido', 'implemento_bem_id'],
      [{ bem_id: x.grade.id }, 'maquina_invalida', 'bem_id'],
      [{ bem_id: x.tratorOutra.id }, 'maquina_invalida', 'bem_id'],
      [{ bem_id: x.tratorParado.id }, 'maquina_inativa', 'bem_id'],
    ];
    for (const [extra, esperado, field] of casos) {
      const r = await x.entrar(s, extra);
      assert.deepEqual([r.statusCode, razao(r), campo(r)], [422, esperado, field], r.body);
    }
    const semServico = await x.entrar({ ...s, id: 'nao-existe' });
    assert.deepEqual([semServico.statusCode, razao(semServico)], [404, 'servico_inexistente']);
    const tenant = await x.entrar(s, { cliente_id: 'outro' });
    assert.equal(tenant.statusCode, 400, 'cliente_id no corpo recusa');
    const empresa = await x.entrar(s, { empresa_id: x.e2.id });
    assert.equal(empresa.statusCode, 400, 'a fazenda não vem no corpo');
    assert.equal(await prisma().maquinaServico.count({ where: { cliente_id: x.c } }), 0, 'nada foi gravado');
  });

  test('o lançamento excluído não é serviço', async () => {
    const x = await cenario();
    const s = await x.servico();
    assert.equal((await x.req('DELETE', `/processos-area/avulsos/${s.id}`)).statusCode, 204);
    const r = await x.entrar(s);
    assert.deepEqual([r.statusCode, razao(r)], [404, 'servico_inexistente']);
  });
});

describe('Máquinas do serviço — trocar e sair', () => {
  test('troca o implemento e o responsável; sai do serviço; volta com uma entrada nova', async () => {
    const x = await cenario();
    const s = await x.servico();
    const m = await x.ok(x.entrar(s), 201);
    const patch = (corpo) => x.req('PATCH', `/processos-area/maquinas-servico/${m.id}`, corpo);

    const semImp = await x.ok(patch({ implemento_bem_id: null }));
    assert.deepEqual([semImp.implemento_bem_id, semImp.capacidade_tanque_l, semImp.ativo], [null, null, true]);
    const outroImp = await x.ok(patch({ implemento_bem_id: x.grade.id, operador_id: x.ana.id, operador_nome: 'qualquer' }));
    assert.deepEqual([outroImp.implemento_nome, outroImp.operador_id, outroImp.operador_nome], ['Grade', x.ana.id, 'Ana']);

    const recusas = [
      [{}, 'corpo_vazio'],
      [{ operador_nome: 'só o nome' }, 'corpo_vazio'],
      [{ ativo: true }, 'reativar_pelo_post'],
      [{ implemento_bem_id: x.trator2.id }, 'implemento_invalido'],
      [{ operador_id: x.loja.id }, 'operador_nao_funcionario'],
    ];
    for (const [corpo, esperado] of recusas) {
      const r = await patch(corpo);
      assert.deepEqual([r.statusCode, razao(r)], [422, esperado], r.body);
    }
    assert.equal((await patch({ empresa_id: x.e2.id })).statusCode, 400, 'a fazenda não vem no corpo');

    const fora = await x.ok(patch({ ativo: false }));
    assert.deepEqual([fora.ativo, fora.saiu_em], [false, '2027-06-15T15:00:00.000Z']);
    const de_novo = await patch({ operador_id: x.joao.id });
    assert.deepEqual([de_novo.statusCode, razao(de_novo)], [422, 'maquina_fora_do_servico']);
    const sair = await patch({ ativo: false });
    assert.deepEqual([sair.statusCode, razao(sair)], [422, 'maquina_fora_do_servico']);

    // A lista: por padrão só as ativas; com incluir_inativas, todas.
    assert.deepEqual(await x.listar(), []);
    assert.deepEqual((await x.listar('&incluir_inativas=true')).map((i) => [i.id, i.ativo]), [[m.id, false]]);

    // Volta ao serviço: uma linha nova (a antiga fica como histórico).
    const volta = await x.ok(x.entrar(s), 201);
    assert.notEqual(volta.id, m.id);
    assert.equal((await x.listar('&incluir_inativas=true')).length, 2);
    assert.equal((await x.req('PATCH', '/processos-area/maquinas-servico/nao-existe', { ativo: false })).statusCode, 404);
  });
});

describe('Serviço concluído', () => {
  test('concluir tira as máquinas do serviço; concluir de novo devolve a mesma; o serviço concluído recusa entrar e alterar', async () => {
    const x = await cenario();
    const s = await x.servico();
    const m1 = await x.ok(x.entrar(s), 201);
    await x.ok(x.entrar(s, { bem_id: x.trator2.id, implemento_bem_id: null }), 201);
    const r = await x.concluir(s, { por_id: x.adm.usuario.id, por_nome: 'O nome da tela' });
    assert.equal(r.statusCode, 201, r.body);
    const k = r.json();
    assert.deepEqual(
      [k.empresa_id, k.servico_id, k.area_id, k.area_nome, k.tipo_atividade_id, k.data, k.por_id, k.por_nome, k.observacao, k.maquinas_encerradas],
      [x.e.id, s.id, x.pasto.id, 'PASTO 1', x.tipoPulverizacao.id, '2027-06-14', x.adm.usuario.id, 'Operador de Teste', 'TERMINOU BEM', 2]
    );
    assert.deepEqual(await x.listar(), [], 'as máquinas saíram');
    const todas = await x.listar('&incluir_inativas=true');
    assert.deepEqual(todas.map((i) => [i.ativo, i.saiu_em]), [[false, '2027-06-15T15:00:00.000Z'], [false, '2027-06-15T15:00:00.000Z']]);

    // De novo: a mesma conclusão, nada muda (mesmo com outra data).
    const de_novo = await x.concluir(s, { data: '2027-06-13', observacao: null });
    assert.equal(de_novo.statusCode, 200, de_novo.body);
    assert.deepEqual([de_novo.json().id, de_novo.json().data, de_novo.json().maquinas_encerradas], [k.id, '2027-06-14', 0]);
    assert.equal(await prisma().servicoConcluido.count({ where: { cliente_id: x.c } }), 1);

    // Concluído: não entra máquina nem muda a que existe.
    const entra = await x.entrar(s);
    assert.deepEqual([entra.statusCode, razao(entra)], [422, 'servico_concluido']);
    const altera = await x.req('PATCH', `/processos-area/maquinas-servico/${m1.id}`, { operador_id: x.ana.id });
    assert.deepEqual([altera.statusCode, razao(altera)], [422, 'servico_concluido']);

    // A lista das conclusões e os filtros.
    const lista = (q = '') => x.ok(x.req('GET', `/processos-area/servicos-concluidos?empresa_id=${x.e.id}${q}`));
    assert.deepEqual((await lista()).map((i) => i.id), [k.id]);
    assert.deepEqual((await lista(`&servico_id=${s.id}`)).map((i) => i.id), [k.id]);
    assert.deepEqual((await lista(`&area_id=${x.pasto.id}`)).map((i) => i.id), [k.id]);
    assert.deepEqual(await lista(`&area_id=${x.pasto2.id}`), []);
    assert.deepEqual(await x.ok(x.req('GET', `/processos-area/servicos-concluidos?empresa_id=${x.e2.id}`)), []);
    assert.equal((await x.req('GET', '/processos-area/servicos-concluidos')).statusCode, 400);
  });

  test('recusas na conclusão: data futura, antes do serviço, divergência e por_id de outro (nada gravado)', async () => {
    const x = await cenario();
    const s = await x.servico();
    await x.ok(x.entrar(s), 201);
    const casos = [
      [{ data: '2027-06-16' }, 'data_futura', 'data'],
      [{ data: '2027-06-09' }, 'data_antes_servico', 'data'],
      [{ area_id: x.pasto2.id }, 'servico_divergente', 'area_id'],
      [{ tipo_atividade_id: x.tipoRocada.id }, 'servico_divergente', 'tipo_atividade_id'],
      [{ por_id: 'outra-pessoa' }, 'por_divergente', 'por_id'],
    ];
    for (const [extra, esperado, field] of casos) {
      const r = await x.concluir(s, extra);
      assert.deepEqual([r.statusCode, razao(r), campo(r)], [422, esperado, field], r.body);
    }
    assert.equal((await x.concluir(s, { data: '2027-02-30' })).statusCode, 400, 'dia inexistente');
    assert.equal((await x.concluir({ ...s, id: 'nao-existe' })).statusCode, 404);
    assert.equal(await prisma().servicoConcluido.count({ where: { cliente_id: x.c } }), 0, 'nada foi gravado');
    assert.equal((await x.listar()).length, 1, 'a máquina continua no serviço');

    // Hoje e o próprio dia do serviço valem.
    const hoje = await x.concluir(s, { data: '2027-06-15' });
    assert.equal(hoje.statusCode, 201, hoje.body);
    const outro = await x.servico(x.pasto2, x.tipoRocada);
    const noDia = await x.concluir(outro, { data: '2027-06-10' });
    assert.deepEqual([noDia.statusCode, noDia.json().maquinas_encerradas], [201, 0]);
  });

  test('corrida: duas conclusões ao mesmo tempo dão uma só', async () => {
    const x = await cenario();
    const s = await x.servico();
    await x.ok(x.entrar(s), 201);
    const [a, b] = await Promise.all([x.concluir(s), x.concluir(s)]);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 201], `${a.body} ${b.body}`);
    assert.equal(a.json().id, b.json().id);
    assert.deepEqual([a.json().maquinas_encerradas + b.json().maquinas_encerradas], [1]);
    assert.equal(await prisma().servicoConcluido.count({ where: { cliente_id: x.c } }), 1);
  });
});

describe('Máquinas do serviço — tenancy e permissão', () => {
  test('outra conta não vê a fazenda, não usa o serviço nem a máquina, e nada muda', async () => {
    const x = await cenario();
    const s = await x.servico();
    const m = await x.ok(x.entrar(s), 201);
    const y = await cenario();

    const verMaquinas = await y.req('GET', `/processos-area/maquinas-servico?empresa_id=${x.e.id}`);
    assert.deepEqual([verMaquinas.statusCode, verMaquinas.json().code], [404, 'EMPRESA_NOT_FOUND']);
    const verConcluidos = await y.req('GET', `/processos-area/servicos-concluidos?empresa_id=${x.e.id}`);
    assert.deepEqual([verConcluidos.statusCode, verConcluidos.json().code], [404, 'EMPRESA_NOT_FOUND']);

    // O serviço de x com a máquina e o operador de y: o serviço não existe para y.
    const invade = await y.entrar(s);
    assert.deepEqual([invade.statusCode, razao(invade)], [404, 'servico_inexistente']);
    const alheio = await y.req('PATCH', `/processos-area/maquinas-servico/${m.id}`, { ativo: false });
    assert.equal(alheio.statusCode, 404);
    const conclui = await y.concluir(s);
    assert.equal(conclui.statusCode, 404);
    // A máquina de x num serviço de y: não é desta conta.
    const sy = await y.servico();
    const maquinaAlheia = await y.entrar(sy, { bem_id: x.trator.id });
    assert.deepEqual([maquinaAlheia.statusCode, razao(maquinaAlheia)], [422, 'maquina_invalida']);

    assert.equal(await prisma().maquinaServico.count({ where: { cliente_id: y.c } }), 0);
    assert.equal(await prisma().servicoConcluido.count({ where: { cliente_id: y.c } }), 0);
    const intacta = await prisma().maquinaServico.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: m.id } } });
    assert.deepEqual([intacta.ativo, intacta.saiu_em], [true, null]);
    assert.equal(await prisma().servicoConcluido.count({ where: { cliente_id: x.c } }), 0);
  });

  test('sem permissão na tela Lançar atividade: 403', async () => {
    const x = await cenario();
    const s = await x.servico();
    const sem = await criarTenant({ semPermissao: true });
    const { corpo } = await autenticarNoApp(app, sem.credenciais);
    const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${corpo.token}` }, ...(payload === undefined ? {} : { payload }) });
    assert.equal((await req('GET', `/processos-area/maquinas-servico?empresa_id=${x.e.id}`)).statusCode, 403);
    assert.equal((await req('POST', '/processos-area/maquinas-servico', { servico_id: s.id, area_id: s.area_id, tipo_atividade_id: s.tipo_atividade_id, bem_id: x.trator.id, operador_id: x.joao.id })).statusCode, 403);
    assert.equal((await req('PATCH', '/processos-area/maquinas-servico/qualquer', { ativo: false })).statusCode, 403);
    assert.equal((await req('GET', `/processos-area/servicos-concluidos?empresa_id=${x.e.id}`)).statusCode, 403);
    assert.equal((await req('POST', '/processos-area/servicos-concluidos', { servico_id: s.id, area_id: s.area_id, tipo_atividade_id: s.tipo_atividade_id, data: '2027-06-14' })).statusCode, 403);
  });
});
