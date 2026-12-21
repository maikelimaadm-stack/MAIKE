/**
 * D-PROD-691 — o lançamento do bebedouro feito sem internet: idempotência por `operation_id`, PostgreSQL real.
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

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

const adminReal = async () => {
  const c = await criarTenant({ papelTenant: 'administrador' });
  const { corpo } = await autenticarNoApp(app, c.credenciais);
  assert.ok(corpo.token, 'login');
  const empresa = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  return { ...c, token: corpo.token, empresa };
};
const criarBebedouro = (c) => prisma().bebedouro.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, nome: 'BEBEDOURO NORTE', tipo: 'Cocho' } });
const historicos = (c) => prisma().bebedouroHistorico.findMany({ where: { cliente_id: c.cliente.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
const auditorias = (c, acao) => prisma().auditLog.count({ where: { cliente_id: c.cliente.id, entidade: 'BebedouroHistorico', acao } });

/** Corpo que o formulário real (FormularioLancamentoBebedouro) envia. */
const corpoDaTela = (c, bebedouroId, extra = {}) => ({
  empresa_id: c.empresa.id,
  ...(bebedouroId !== undefined ? { bebedouro_id: bebedouroId } : {}),
  bebedouro_nome: 'NOME QUE O CLIENTE MANDOU',
  data_lancamento: '2027-06-15',
  hora_lancamento: '10:00',
  tipo_lancamento: 'Inspeção',
  status: 'Concluído',
  descricao: '',
  ...extra,
});

describe('D-PROD-691 — o lançamento feito sem internet sobe com um código único', () => {
  const enviar = (c, corpo) => req('POST', '/bebedouros-historico', c.token, corpo);

  test('o reenvio com o mesmo código devolve o MESMO lançamento, mesmo com as chaves em outra ordem; o código não entra no documento', async () => {
    const c = await adminReal();
    const b = await criarBebedouro(c);
    const corpo = corpoDaTela(c, b.id);
    const r1 = await enviar(c, { ...corpo, operation_id: 'op-beb-0001' });
    const r2 = await enviar(c, { operation_id: 'op-beb-0001', ...Object.fromEntries(Object.entries(corpo).reverse()) });
    assert.equal(r1.statusCode, 201, r1.body);
    assert.equal(r2.statusCode, 201, r2.body);
    assert.equal(r2.json().id, r1.json().id);
    assert.equal('operation_id' in r1.json(), false);
    assert.equal((await historicos(c)).length, 1);
    assert.equal(await auditorias(c, 'create'), 1);
  });

  test('o mesmo código com outro conteúdo → 409, nada gravado a mais; código fora do formato → 400', async () => {
    const c = await adminReal();
    const b = await criarBebedouro(c);
    await enviar(c, { ...corpoDaTela(c, b.id), operation_id: 'op-beb-0002' });
    const outro = await enviar(c, { ...corpoDaTela(c, b.id, { descricao: 'OUTRA' }), operation_id: 'op-beb-0002' });
    assert.equal(outro.statusCode, 409, outro.body);
    assert.equal((await enviar(c, { ...corpoDaTela(c, b.id), operation_id: 'x' })).statusCode, 400);
    assert.equal((await historicos(c)).length, 1);
  });

  test('excluído no servidor, o reenvio atrasado não traz o lançamento de volta', async () => {
    const c = await adminReal();
    const b = await criarBebedouro(c);
    const corpo = { ...corpoDaTela(c, b.id), operation_id: 'op-beb-0003' };
    const { id } = (await enviar(c, corpo)).json();
    assert.equal((await req('DELETE', `/bebedouros-historico/${id}`, c.token)).statusCode, 204);
    assert.equal((await enviar(c, corpo)).statusCode, 409);
    assert.equal((await historicos(c)).length, 0);
  });

  test('sem código (app antigo): cada envio é um lançamento, como antes; o mesmo código em outra conta não se mistura', async () => {
    const c = await adminReal();
    const b = await criarBebedouro(c);
    await enviar(c, corpoDaTela(c, b.id));
    await enviar(c, corpoDaTela(c, b.id));
    assert.equal((await historicos(c)).length, 2);
    const d = await adminReal();
    const bd = await criarBebedouro(d);
    await enviar(c, { ...corpoDaTela(c, b.id), operation_id: 'op-beb-0004' });
    assert.equal((await enviar(d, { ...corpoDaTela(d, bd.id), operation_id: 'op-beb-0004' })).statusCode, 201);
    assert.equal((await historicos(d)).length, 1);
  });
});
