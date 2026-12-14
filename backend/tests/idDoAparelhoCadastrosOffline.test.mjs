/**
 * Id gerado no aparelho (D-PROD-308) nos cadastros que o app cria sem internet: marca, produto, unidade de medida,
 * categoria, local de estoque, bebedouro, grupo de atividade, tipo de tarefa e a linha à mão do histórico da tarefa.
 * Com o sinal fraco, a resposta da criação se perdia e o app mandava de novo: o servidor gravava em dobro (ou, nos
 * cadastros de nome único, respondia conflito de nome com o próprio registro).
 *
 * IC-01 a mesma criação repetida devolve o MESMO registro (uma linha só; sem conflito de nome com ela mesma)
 * IC-02 o mesmo id em outra conta → 409 ID_DO_APARELHO_EM_USO (nada vaza)
 * IC-03 criado e depois excluído (apagado de vez) → 409 ID_DO_APARELHO_EXCLUIDO, não recria
 * IC-04 sem id, o servidor gera como antes; id que não é UUID: 400 nos corpos fechados, ignorado no bebedouro
 * IC-05 duas criações simultâneas com o mesmo id, como em produção (papel que não é dono, P2002 sem alvo): uma só
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { comPapelNaoDono } from './papelNaoDono.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => /** @type {any} */ (getPrismaClient());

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

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: { authorization: `Bearer ${token}` }, ...(payload !== undefined ? { payload } : {}) });

/** Administrador com uma fazenda, um grupo de atividade, um tipo de tarefa e uma tarefa. */
const conta = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const empresa = await criarEmpresaNoLedger(prisma(), {
    data: { cliente_id: adm.cliente.id, numero_empresa: 1, apelido: 'FAZ', nome: `Fazenda ${adm.cliente.id}`, fuso_horario: 'America/Sao_Paulo' },
  });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  const token = corpo.token;
  const grupo = await req('POST', '/grupos-atividade', token, { nome_grupo: 'GRUPO BASE', ativo: true });
  assert.equal(grupo.statusCode, 201, grupo.body);
  const tipo = await req('POST', '/tipos-tarefa', token, { nome_tipo: 'TIPO BASE', grupo_atividade_id: grupo.json().id, ativo: true });
  assert.equal(tipo.statusCode, 201, tipo.body);
  const tarefa = await req('POST', '/lancamentos-tarefa', token, {
    empresa_id: empresa.id, titulo: 'Arrumar cerca', tipo: 'Manejo', tipo_tarefa_id: tipo.json().id, data_pedido: '2027-06-15',
  });
  assert.equal(tarefa.statusCode, 201, tarefa.body);
  return { clienteId: adm.cliente.id, token, empresa, grupoId: grupo.json().id, tarefaId: tarefa.json().id };
};

/**
 * Os cadastros, com o corpo da criação de cada conta.
 * @type {Array<{url: string, modelo: string, corpo: (c: any) => Record<string, unknown>}>}
 */
const CASOS = [
  { url: '/marcas', modelo: 'marca', corpo: (c) => ({ empresa_id: c.empresa.id, nome: 'MARCA DO CAMPO' }) },
  { url: '/produtos', modelo: 'produto', corpo: (c) => ({ empresa_id: c.empresa.id, nome_produto: 'MILHO DO CAMPO' }) },
  { url: '/unidades-medida', modelo: 'unidadeMedida', corpo: () => ({ sigla: 'SCC', descricao: 'SACO DO CAMPO' }) },
  { url: '/categorias', modelo: 'categoria', corpo: () => ({ nome: 'RAÇÃO DO CAMPO' }) },
  { url: '/locais-estoque', modelo: 'localEstoque', corpo: () => ({ nome: 'GALPÃO DO CAMPO' }) },
  { url: '/bebedouros', modelo: 'bebedouro', corpo: (c) => ({ empresa_id: c.empresa.id, nome: 'BEBEDOURO DO CAMPO', tipo: 'Cocho' }) },
  { url: '/grupos-atividade', modelo: 'grupoAtividade', corpo: () => ({ nome_grupo: 'GRUPO DO CAMPO', ativo: true }) },
  { url: '/tipos-tarefa', modelo: 'tipoTarefa', corpo: (c) => ({ nome_tipo: 'TIPO DO CAMPO', grupo_atividade_id: c.grupoId, ativo: true }) },
  {
    url: '/historicos-lancamento-tarefa',
    modelo: 'historicoLancamentoTarefa',
    corpo: (c) => ({ empresa_id: c.empresa.id, tarefa_id: c.tarefaId, evento: 'Edição', data_evento: '2027-06-15', descricao: 'cerca arrumada' }),
  },
];

const linhas = (modelo, clienteId) => prisma()[modelo].count({ where: { cliente_id: clienteId } });

describe('id do aparelho nos cadastros criados sem internet', () => {
  test('IC-01 a mesma criação repetida devolve o mesmo registro', async () => {
    const c = await conta();
    for (const { url, modelo, corpo } of CASOS) {
      const id = randomUUID();
      const antes = await linhas(modelo, c.clienteId);
      const r1 = await req('POST', url, c.token, { ...corpo(c), id });
      assert.equal(r1.statusCode, 201, `${url}: ${r1.body}`);
      assert.equal(r1.json().id, id, `${url}: grava com o id do aparelho`);
      const r2 = await req('POST', url, c.token, { ...corpo(c), id });
      assert.ok([200, 201].includes(r2.statusCode), `${url} repetida (sem conflito de nome com ela mesma): ${r2.body}`);
      assert.equal(r2.json().id, id, url);
      assert.deepEqual(r2.json(), r1.json(), `${url}: devolve o mesmo registro`);
      assert.equal(await linhas(modelo, c.clienteId), antes + 1, `${url}: uma linha só`);
    }
  });

  test('IC-02 o mesmo id em outra conta → 409 ID_DO_APARELHO_EM_USO', async () => {
    const a = await conta();
    const b = await conta();
    for (const { url, modelo, corpo } of CASOS) {
      const id = randomUUID();
      const r1 = await req('POST', url, a.token, { ...corpo(a), id });
      assert.equal(r1.statusCode, 201, `${url}: ${r1.body}`);
      const antesB = await linhas(modelo, b.clienteId);
      const r2 = await req('POST', url, b.token, { ...corpo(b), id });
      assert.equal(r2.statusCode, 409, `${url}: ${r2.body}`);
      assert.equal(r2.json().code, 'ID_DO_APARELHO_EM_USO', url);
      assert.doesNotMatch(r2.body, new RegExp(a.empresa.id), `${url}: nada da outra conta vaza`);
      assert.equal(await linhas(modelo, b.clienteId), antesB, `${url}: nada gravado na outra conta`);
    }
  });

  test('IC-03 criado e depois excluído → não recria', async () => {
    const c = await conta();
    for (const { url, modelo, corpo } of CASOS) {
      const id = randomUUID();
      assert.equal((await req('POST', url, c.token, { ...corpo(c), id })).statusCode, 201, url);
      const ex = await req('DELETE', `${url}/${id}`, c.token);
      assert.ok(ex.statusCode < 300, `${url} exclusão: ${ex.body}`);
      const antes = await linhas(modelo, c.clienteId);
      const de_novo = await req('POST', url, c.token, { ...corpo(c), id });
      assert.equal(de_novo.statusCode, 409, `${url}: ${de_novo.body}`);
      assert.equal(de_novo.json().code, 'ID_DO_APARELHO_EXCLUIDO', url);
      assert.equal(await linhas(modelo, c.clienteId), antes, `${url}: não recria`);
    }
  });

  test('IC-04 sem id, o servidor gera; id que não é UUID: 400 nos corpos fechados, ignorado no bebedouro', async () => {
    const c = await conta();
    for (const { url, corpo } of CASOS) {
      const r = await req('POST', url, c.token, corpo(c));
      assert.equal(r.statusCode, 201, `${url}: ${r.body}`);
      assert.ok(r.json().id, url);
      // apaga para o nome único não atrapalhar a próxima volta
      assert.ok((await req('DELETE', `${url}/${r.json().id}`, c.token)).statusCode < 300, url);
      const naoUuid = await req('POST', url, c.token, { ...corpo(c), id: 'offline_Cadastro_1_abc' });
      if (url === '/bebedouros') {
        assert.equal(naoUuid.statusCode, 201, naoUuid.body);
        assert.notEqual(naoUuid.json().id, 'offline_Cadastro_1_abc');
      } else {
        assert.equal(naoUuid.statusCode, 400, `${url}: ${naoUuid.body}`);
      }
    }
  });

  test('IC-05 duas criações simultâneas com o mesmo id, como em produção: um registro só', async () => {
    const c = await conta();
    await comPapelNaoDono(async () => {
      for (const { url, modelo, corpo } of CASOS.filter((k) => ['/marcas', '/produtos', '/unidades-medida', '/grupos-atividade'].includes(k.url))) {
        const id = randomUUID();
        const antes = await linhas(modelo, c.clienteId);
        const [r1, r2] = await Promise.all([req('POST', url, c.token, { ...corpo(c), id }), req('POST', url, c.token, { ...corpo(c), id })]);
        assert.ok([200, 201].includes(r1.statusCode), `${url}: ${r1.body}`);
        assert.ok([200, 201].includes(r2.statusCode), `${url}: ${r2.body}`);
        assert.equal(r1.json().id, id, url);
        assert.equal(r2.json().id, id, url);
        assert.equal(await linhas(modelo, c.clienteId), antes + 1, `${url}: uma linha só`);
      }
    });
  });
});
