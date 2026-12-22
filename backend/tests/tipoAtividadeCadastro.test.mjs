/**
 * ATIVIDADES-A — Tipo de atividade (cadastro novo, recomeço depois da D-PROD-383) e o "Gera atividade" do Tipo de
 * tarefa, contra PostgreSQL real e HTTP autenticado (`app.inject`).
 *
 * - cria, edita, inativa e exclui (livre); padrões PASTAGEM, HA, nada pedido, sem carência;
 * - nome repetido no mesmo grupo → 409; o mesmo nome em outro grupo passa;
 * - carência "sim" sem dias ou fora de 1..365 → 422 TIPO_ATIVIDADE_INVALIDO; carência "não" grava os dias vazios;
 * - grupo inativo → 422; grupo de outro cliente → 404;
 * - isolamento por cliente (outro tenant não vê, não edita, não exclui);
 * - excluir tipo ligado a um tipo de tarefa → 409 TIPO_ATIVIDADE_DELETE_BLOCKED;
 * - tipo de tarefa salva com e sem "Gera atividade"; tipo de atividade inativo → 422, de outro cliente → 404;
 *   o nome renomeado chega ao tipo de tarefa; o tipo de tarefa sem vínculo segue como antes (a tarefa abre, salva e
 *   conclui);
 * - os exemplos do proprietário (6 tipos + 2 tipos de tarefa) gravam como esperado.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { getPrismaClient } from '../src/database/prismaClient.js';
import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarFazendaDeTeste } from './helpers.mjs';

/** @type {import('fastify').FastifyInstance} */
let app;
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

const tenant = async () => {
  const { credenciais, cliente } = await criarTenant();
  const { corpo } = await autenticarNoApp(app, credenciais);
  const token = corpo.token;
  /** @param {string} method @param {string} url @param {unknown} [payload] */
  const req = (method, url, payload) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  /** @param {string} nome */
  const grupo = async (nome) => {
    const r = await req('POST', '/grupos-atividade', { nome_grupo: nome });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  return { req, grupo, clienteId: cliente.id };
};

describe('ATIVIDADES-A — Tipo de atividade', () => {
  test('GET sem token → 401', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/tipos-atividade' })).statusCode, 401);
  });

  test('cria com os padrões, edita, inativa e exclui livre', async () => {
    const t = await tenant();
    const g = await t.grupo('Manutenção');
    const c = await t.req('POST', '/tipos-atividade', { nome: 'roçada', grupo_atividade_id: g.id });
    assert.equal(c.statusCode, 201, c.body);
    const tipo = c.json();
    assert.deepEqual(
      [tipo.nome, tipo.grupo_atividade_nome, tipo.vale_para, tipo.medido_em, tipo.pede_produto, tipo.pede_maquina, tipo.pede_mao_de_obra, tipo.tem_carencia, tipo.dias_carencia, tipo.descricao, tipo.ativo],
      ['ROÇADA', 'MANUTENÇÃO', 'PASTAGEM', 'HA', false, false, false, false, null, null, true],
    );
    const e = await t.req('PATCH', `/tipos-atividade/${tipo.id}`, { pede_maquina: true, pede_mao_de_obra: true, medido_em: 'HORA', descricao: 'com trator' });
    assert.equal(e.statusCode, 200, e.body);
    assert.deepEqual([e.json().pede_maquina, e.json().pede_mao_de_obra, e.json().medido_em, e.json().descricao], [true, true, 'HORA', 'COM TRATOR']);
    const i = await t.req('PATCH', `/tipos-atividade/${tipo.id}`, { ativo: false });
    assert.equal(i.json().ativo, false);
    const lista = await t.req('GET', '/tipos-atividade');
    assert.equal(lista.json().length, 1);
    assert.equal((await t.req('DELETE', `/tipos-atividade/${tipo.id}`)).statusCode, 204);
    assert.equal((await t.req('GET', '/tipos-atividade')).json().length, 0);
    assert.equal((await t.req('DELETE', `/tipos-atividade/${tipo.id}`)).json().code, 'TIPO_ATIVIDADE_NOT_FOUND');
  });

  test('nome repetido no mesmo grupo → 409 (também ao renomear); em outro grupo passa', async () => {
    const t = await tenant();
    const g1 = await t.grupo('Aplicação');
    const g2 = await t.grupo('Correção');
    assert.equal((await t.req('POST', '/tipos-atividade', { nome: 'Calagem', grupo_atividade_id: g1.id })).statusCode, 201);
    const dup = await t.req('POST', '/tipos-atividade', { nome: ' calagem ', grupo_atividade_id: g1.id });
    assert.equal(dup.statusCode, 409, dup.body);
    assert.equal(dup.json().code, 'TIPO_ATIVIDADE_NAME_CONFLICT');
    const outro = await t.req('POST', '/tipos-atividade', { nome: 'Calagem', grupo_atividade_id: g2.id });
    assert.equal(outro.statusCode, 201, outro.body);
    const b = await t.req('POST', '/tipos-atividade', { nome: 'Gessagem', grupo_atividade_id: g1.id });
    const ren = await t.req('PATCH', `/tipos-atividade/${b.json().id}`, { nome: 'calagem' });
    assert.equal(ren.json().code, 'TIPO_ATIVIDADE_NAME_CONFLICT');
    const mudaGrupo = await t.req('PATCH', `/tipos-atividade/${outro.json().id}`, { grupo_atividade_id: g1.id });
    assert.equal(mudaGrupo.json().code, 'TIPO_ATIVIDADE_NAME_CONFLICT');
  });

  test('carência: "sim" sem dias ou fora de 1..365 recusa (422); "não" grava os dias vazios', async () => {
    const t = await tenant();
    const g = await t.grupo('Aplicação');
    const base = { nome: 'Herbicida em área', grupo_atividade_id: g.id };
    for (const [extra, reason] of [
      [{ tem_carencia: true }, 'obrigatorio'],
      [{ tem_carencia: true, dias_carencia: null }, 'obrigatorio'],
      [{ tem_carencia: true, dias_carencia: 0 }, 'fora_da_faixa'],
      [{ tem_carencia: true, dias_carencia: 366 }, 'fora_da_faixa'],
    ]) {
      const r = await t.req('POST', '/tipos-atividade', { ...base, ...extra });
      assert.equal(r.statusCode, 422, `${JSON.stringify(extra)}: ${r.body}`);
      assert.deepEqual([r.json().code, r.json().field, r.json().reason], ['TIPO_ATIVIDADE_INVALIDO', 'dias_carencia', reason]);
    }
    assert.equal((await t.req('POST', '/tipos-atividade', { ...base, tem_carencia: true, dias_carencia: 1.5 })).statusCode, 400);
    assert.equal((await t.req('GET', '/tipos-atividade')).json().length, 0, 'nada foi gravado');

    const sem = await t.req('POST', '/tipos-atividade', { ...base, tem_carencia: false, dias_carencia: 30 });
    assert.equal(sem.statusCode, 201, sem.body);
    assert.deepEqual([sem.json().tem_carencia, sem.json().dias_carencia], [false, null]);
    const id = sem.json().id;
    const liga = await t.req('PATCH', `/tipos-atividade/${id}`, { tem_carencia: true, dias_carencia: 30 });
    assert.deepEqual([liga.json().tem_carencia, liga.json().dias_carencia], [true, 30]);
    const soDias = await t.req('PATCH', `/tipos-atividade/${id}`, { dias_carencia: 400 });
    assert.equal(soDias.json().reason, 'fora_da_faixa');
    const desliga = await t.req('PATCH', `/tipos-atividade/${id}`, { tem_carencia: false });
    assert.deepEqual([desliga.json().tem_carencia, desliga.json().dias_carencia], [false, null], 'carência "não" zera os dias');
    const semDias = await t.req('PATCH', `/tipos-atividade/${id}`, { tem_carencia: true });
    assert.equal(semDias.json().reason, 'obrigatorio');
  });

  test('domínios fora da lista → 400; campo do lançamento (máquina, produto, dose) não existe no cadastro → 400', async () => {
    const t = await tenant();
    const g = await t.grupo('Preparo de solo');
    for (const extra of [{ vale_para: 'POMAR' }, { medido_em: 'KG' }, { maquina_id: 'x' }, { produto_id: 'x' }, { dose: '2' }]) {
      const r = await t.req('POST', '/tipos-atividade', { nome: 'Gradagem', grupo_atividade_id: g.id, ...extra });
      assert.equal(r.statusCode, 400, `${JSON.stringify(extra)}: ${r.body}`);
    }
  });

  test('grupo inativo → 422; grupo inexistente → 404', async () => {
    const t = await tenant();
    const g = await t.grupo('Antigo');
    await t.req('PATCH', `/grupos-atividade/${g.id}`, { ativo: false });
    const r = await t.req('POST', '/tipos-atividade', { nome: 'X', grupo_atividade_id: g.id });
    assert.equal(r.statusCode, 422, r.body);
    assert.deepEqual([r.json().code, r.json().field, r.json().reason], ['TIPO_ATIVIDADE_INVALIDO', 'grupo_atividade_id', 'inativo']);
    assert.equal((await t.req('POST', '/tipos-atividade', { nome: 'X', grupo_atividade_id: 'nao-existe' })).json().code, 'GRUPO_ATIVIDADE_NOT_FOUND');
  });

  test('isolamento por cliente: outro tenant não vê, não usa o grupo, não edita, não exclui', async () => {
    const a = await tenant();
    const b = await tenant();
    const ga = await a.grupo('Manutenção');
    const tipo = (await a.req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: ga.id })).json();
    assert.equal((await b.req('GET', '/tipos-atividade')).json().length, 0);
    assert.equal((await b.req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: ga.id })).json().code, 'GRUPO_ATIVIDADE_NOT_FOUND');
    assert.equal((await b.req('PATCH', `/tipos-atividade/${tipo.id}`, { ativo: false })).json().code, 'TIPO_ATIVIDADE_NOT_FOUND');
    assert.equal((await b.req('DELETE', `/tipos-atividade/${tipo.id}`)).json().code, 'TIPO_ATIVIDADE_NOT_FOUND');
    assert.equal((await a.req('GET', '/tipos-atividade')).json()[0].ativo, true);
  });

  test('renomear o grupo leva o nome novo ao tipo de atividade; excluir grupo com tipo de atividade → 409', async () => {
    const t = await tenant();
    const g = await t.grupo('Manutencao');
    await t.req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: g.id });
    await t.req('PATCH', `/grupos-atividade/${g.id}`, { nome_grupo: 'Manutenção' });
    assert.equal((await t.req('GET', '/tipos-atividade')).json()[0].grupo_atividade_nome, 'MANUTENÇÃO');
    const del = await t.req('DELETE', `/grupos-atividade/${g.id}`);
    assert.equal(del.statusCode, 409, del.body);
    assert.equal(del.json().code, 'GRUPO_ATIVIDADE_DELETE_BLOCKED');
  });
});

describe('ATIVIDADES-A — "Gera atividade" no Tipo de tarefa', () => {
  test('salva com e sem; renomear o tipo de atividade chega ao tipo de tarefa; null tira o vínculo', async () => {
    const t = await tenant();
    const g = await t.grupo('Manutenção');
    const rocada = (await t.req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: g.id, pede_maquina: true, pede_mao_de_obra: true })).json();
    const com = await t.req('POST', '/tipos-tarefa', { nome_tipo: 'Roçar pasto', grupo_atividade_id: g.id, tipo_atividade_id: rocada.id });
    assert.equal(com.statusCode, 201, com.body);
    assert.deepEqual([com.json().tipo_atividade_id, com.json().tipo_atividade_nome], [rocada.id, 'ROÇADA']);
    const sem = await t.req('POST', '/tipos-tarefa', { nome_tipo: 'Conferir cerca', grupo_atividade_id: g.id });
    assert.equal(sem.statusCode, 201, sem.body);
    assert.deepEqual([sem.json().tipo_atividade_id, sem.json().tipo_atividade_nome], [null, null]);

    await t.req('PATCH', `/tipos-atividade/${rocada.id}`, { nome: 'Roçada mecânica' });
    const lido = (await t.req('GET', '/tipos-tarefa')).json().find((x) => x.id === com.json().id);
    assert.equal(lido.tipo_atividade_nome, 'ROÇADA MECÂNICA');

    const tira = await t.req('PATCH', `/tipos-tarefa/${com.json().id}`, { tipo_atividade_id: null });
    assert.deepEqual([tira.json().tipo_atividade_id, tira.json().tipo_atividade_nome], [null, null]);
  });

  test('tipo de atividade inativo → 422; de outro cliente ou inexistente → 404; nada gravado', async () => {
    const a = await tenant();
    const b = await tenant();
    const ga = await a.grupo('Manutenção');
    const gb = await b.grupo('Manutenção');
    const inativo = (await a.req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: ga.id, ativo: false })).json();
    const r = await a.req('POST', '/tipos-tarefa', { nome_tipo: 'Roçar', grupo_atividade_id: ga.id, tipo_atividade_id: inativo.id });
    assert.equal(r.statusCode, 422, r.body);
    assert.deepEqual([r.json().code, r.json().field, r.json().reason], ['TIPO_ATIVIDADE_INVALIDO', 'tipo_atividade_id', 'inativo']);
    const deB = (await b.req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: gb.id })).json();
    const r2 = await a.req('POST', '/tipos-tarefa', { nome_tipo: 'Roçar', grupo_atividade_id: ga.id, tipo_atividade_id: deB.id });
    assert.equal(r2.statusCode, 404, r2.body);
    assert.equal(r2.json().code, 'TIPO_ATIVIDADE_NOT_FOUND');
    assert.equal((await a.req('GET', '/tipos-tarefa')).json().length, 0, 'nada foi gravado');
  });

  test('o tipo de tarefa que já gerava um tipo depois inativado continua salvando o resto', async () => {
    const t = await tenant();
    const g = await t.grupo('Manutenção');
    const rocada = (await t.req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: g.id })).json();
    const tt = (await t.req('POST', '/tipos-tarefa', { nome_tipo: 'Roçar pasto', grupo_atividade_id: g.id, tipo_atividade_id: rocada.id })).json();
    await t.req('PATCH', `/tipos-atividade/${rocada.id}`, { ativo: false });
    const e = await t.req('PATCH', `/tipos-tarefa/${tt.id}`, { descricao: 'com roçadeira', tipo_atividade_id: rocada.id });
    assert.equal(e.statusCode, 200, e.body);
    assert.equal(e.json().tipo_atividade_id, rocada.id);
  });

  test('excluir tipo de atividade ligado a um tipo de tarefa → 409 DELETE_BLOCKED; desligado, exclui', async () => {
    const t = await tenant();
    const g = await t.grupo('Manutenção');
    const rocada = (await t.req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: g.id })).json();
    const tt = (await t.req('POST', '/tipos-tarefa', { nome_tipo: 'Roçar pasto', grupo_atividade_id: g.id, tipo_atividade_id: rocada.id })).json();
    const del = await t.req('DELETE', `/tipos-atividade/${rocada.id}`);
    assert.equal(del.statusCode, 409, del.body);
    assert.equal(del.json().code, 'TIPO_ATIVIDADE_DELETE_BLOCKED');
    assert.match(del.json().message, /inative/);
    await t.req('PATCH', `/tipos-tarefa/${tt.id}`, { tipo_atividade_id: null });
    assert.equal((await t.req('DELETE', `/tipos-atividade/${rocada.id}`)).statusCode, 204);
  });

  test('as tarefas abrem, salvam e concluem como antes (com o tipo que gera e com o que não gera)', async () => {
    const t = await tenant();
    await criarFazendaDeTeste(getPrismaClient(), t.clienteId, 'emp-1');
    const g = await t.grupo('Manutenção');
    const rocada = (await t.req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: g.id })).json();
    const gera = (await t.req('POST', '/tipos-tarefa', { nome_tipo: 'Roçar pasto', grupo_atividade_id: g.id, tipo_atividade_id: rocada.id })).json();
    const naoGera = (await t.req('POST', '/tipos-tarefa', { nome_tipo: 'Conferir cerca', grupo_atividade_id: g.id })).json();
    for (const tipo of [gera, naoGera]) {
      const nova = await t.req('POST', '/lancamentos-tarefa', { empresa_id: 'emp-1', titulo: `TAREFA ${tipo.nome_tipo}`, tipo_tarefa_id: tipo.id });
      assert.equal(nova.statusCode, 201, nova.body);
      const id = nova.json().id;
      assert.equal(nova.json().tipo_tarefa_nome, tipo.nome_tipo);
      const salva = await t.req('PATCH', `/lancamentos-tarefa/${id}`, { titulo: `TAREFA ${tipo.nome_tipo} DO RETIRO` });
      assert.equal(salva.statusCode, 200, salva.body);
      for (const acao of ['iniciar', 'concluir']) {
        const r = await t.req('POST', `/lancamentos-tarefa/${id}/acoes`, { operation_id: randomUUID(), acao, ...(acao === 'concluir' ? { observacao: 'FEITO' } : {}) });
        assert.equal(r.statusCode, 200, `${acao}: ${r.body}`);
      }
      const lida = (await t.req('GET', '/lancamentos-tarefa')).json().find((x) => x.id === id);
      assert.equal(lida.status, 'Concluída');
    }
  });
});

describe('ATIVIDADES-A — os exemplos do proprietário', () => {
  test('6 tipos de atividade e 2 tipos de tarefa gravam como esperado', async () => {
    const t = await tenant();
    const grupos = {};
    for (const n of ['Preparo de solo', 'Correção', 'Aplicação', 'Manutenção', 'Benfeitoria']) grupos[n] = (await t.grupo(n)).id;
    const exemplos = [
      ['Gradagem pesada', 'Preparo de solo', 'AMBOS', 'HA', [false, true, true], null],
      ['Calagem', 'Correção', 'AMBOS', 'HA', [true, true, true], null],
      ['Herbicida em área', 'Aplicação', 'AMBOS', 'HA', [true, true, true], 30],
      ['Roçada', 'Manutenção', 'PASTAGEM', 'HA', [false, true, true], null],
      ['Construção de cerca', 'Benfeitoria', 'PASTAGEM', 'METRO', [true, false, true], null],
      ['Vedação do pasto', 'Manutenção', 'PASTAGEM', 'HA', [false, false, false], 60],
    ];
    const criados = {};
    for (const [nome, grupo, vale, medido, [prod, maq, mo], dias] of exemplos) {
      const r = await t.req('POST', '/tipos-atividade', {
        nome, grupo_atividade_id: grupos[grupo], vale_para: vale, medido_em: medido,
        pede_produto: prod, pede_maquina: maq, pede_mao_de_obra: mo, tem_carencia: dias !== null, dias_carencia: dias,
      });
      assert.equal(r.statusCode, 201, `${nome}: ${r.body}`);
      criados[nome] = r.json();
    }
    const obtido = (await t.req('GET', '/tipos-atividade')).json()
      .map((x) => [x.nome, x.grupo_atividade_nome, x.vale_para, x.medido_em, [x.pede_produto, x.pede_maquina, x.pede_mao_de_obra], x.dias_carencia])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const esperado = exemplos.map(([n, g, v, m, p, d]) => [n.toUpperCase(), g.toUpperCase(), v, m, p, d]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    assert.deepEqual(obtido, esperado);

    const rocar = await t.req('POST', '/tipos-tarefa', { nome_tipo: 'Roçar pasto', grupo_atividade_id: grupos['Manutenção'], tipo_atividade_id: criados['Roçada'].id });
    const conferir = await t.req('POST', '/tipos-tarefa', { nome_tipo: 'Conferir cerca', grupo_atividade_id: grupos['Benfeitoria'] });
    assert.deepEqual([rocar.json().nome_tipo, rocar.json().tipo_atividade_nome], ['ROÇAR PASTO', 'ROÇADA']);
    assert.deepEqual([conferir.json().nome_tipo, conferir.json().tipo_atividade_id], ['CONFERIR CERCA', null]);
  });
});
