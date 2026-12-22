/**
 * D-PROD-703 — de onde veio cada ação: as 4 colunas novas da AuditLog, pelas rotas reais (PostgreSQL real + HTTP).
 *
 *  RT1. pelo app: fazenda, origem `app`, operação e aparelho; o que não dá para saber fica nulo;
 *  RT2. a origem nunca vem da requisição (cabeçalho, corpo ou consulta);
 *  RT3. pelo MAK IA: o cartão confirmado e o lançamento dele saem com origem `ia` e a mesma operação; uma requisição de
 *       fora, ao mesmo tempo, continua `app`;
 *  RT4. evento de sistema, automação e administração; origem desconhecida e rótulo que não cabe viram nulo;
 *  RT5. isolamento: a trilha de um cliente só cita a fazenda dele;
 *  RT6. a trilha não prende a exclusão da fazenda vazia, e fica.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { assinarVale } from '../src/modules/assistente/assistenteLancamentos.js';
import { metadadosDaTrilha } from '../src/modules/auditoria/metadadosDaTrilha.js';
import { registrarEvento, registrarEventoDeSistema } from '../src/modules/auditoria/auditService.js';
import { ORIGENS, comOrigem } from '../src/shared/request/origemDaRequisicao.js';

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
beforeEach(limparBanco);

let seq = 0;
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const ureia = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 100), nome_produto: 'Ureia', unidade_principal_estoque: 'KG' } });
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 100), nome: 'Galpão' } });
  const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const req = (method, url, payload, headers = {}) => app.inject({ method, url, headers: { authorization: `Bearer ${token}`, ...headers }, ...(payload === undefined ? {} : { payload }) });
  const motivo = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Saldo de implantação').id;
  const entrada = (operation_id) => ({
    empresa_id: e.id, operation_id, motivo_id: motivo, data_entrada: '2027-06-15',
    itens: [{ produto_id: ureia.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: '40', custo_unitario: '3.5' }],
  });
  return { adm, c, e, token, req, entrada };
};
const op = () => `op-${randomUUID()}`;
/** A trilha do cliente, da mais antiga à mais nova. */
const trilha = (c, where = {}) =>
  prisma().auditLog.findMany({ where: { cliente_id: c, ...where }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
const colunas = (l) => [l.empresa_id, l.origem, l.operacao_id, l.aparelho_id];

describe('D-PROD-703 — a trilha diz de onde veio a ação', () => {
  test('RT1 pelo app: fazenda, origem, operação e aparelho; o que não dá para saber fica nulo', async () => {
    const x = await cenario();
    const aparelho = randomUUID();
    const operacao = op();
    const r = await x.req('POST', '/estoque/entradas', x.entrada(operacao), { 'x-maike-aparelho': aparelho });
    assert.equal(r.statusCode, 201, r.body);
    const [linha] = await trilha(x.c, { entidade: 'EntradaEstoque' });
    assert.deepEqual(colunas(linha), [x.e.id, 'app', operacao, aparelho]);

    // Cadastro sem operation_id e sem aparelho; a exclusão ainda diz de qual fazenda era.
    const marca = await x.req('POST', '/marcas', { nome: 'MARCA 1', empresa_id: x.e.id });
    assert.equal(marca.statusCode, 201, marca.body);
    assert.ok([200, 204].includes((await x.req('DELETE', `/marcas/${marca.json().id}`)).statusCode));
    const linhas = await trilha(x.c, { entidade: 'Marca' });
    assert.deepEqual(linhas.map((l) => [l.acao, ...colunas(l)]), [
      ['create', x.e.id, 'app', null, null],
      ['delete', x.e.id, 'app', null, null],
    ]);
    // A própria fazenda.
    const fuso = await x.req('PATCH', `/empresas/${x.e.id}`, { apelido: 'E1 NOVA' });
    assert.equal(fuso.statusCode, 200, fuso.body);
    const [empresa] = await trilha(x.c, { entidade: 'Empresa', acao: 'update' });
    assert.deepEqual(colunas(empresa), [x.e.id, 'app', null, null]);
  });

  test('RT2 a origem nunca vem da requisição: cabeçalho, corpo e consulta não mudam nada', async () => {
    const x = await cenario();
    const falsos = { origem: 'ia', 'x-origem': 'ia', 'x-maike-origem': 'administracao', 'x-mak-ia-ensaio': 'ia' };
    const r = await x.req('POST', '/estoque/entradas?origem=ia', x.entrada(op()), falsos);
    if (r.statusCode !== 201) assert.equal((await x.req('POST', '/estoque/entradas', x.entrada(op()), falsos)).statusCode, 201);
    const noCorpo = await x.req('POST', '/marcas', { nome: 'MARCA 2', empresa_id: x.e.id, origem: 'ia' }, falsos);
    assert.ok([201, 400, 422].includes(noCorpo.statusCode), noCorpo.body);
    const linhas = await trilha(x.c);
    assert.ok(linhas.length >= 1);
    assert.deepEqual([...new Set(linhas.map((l) => l.origem))], ['app']);
  });

  test('RT3 pelo MAK IA: o cartão e o lançamento saem com `ia` e a mesma operação; de fora, ao mesmo tempo, continua `app`', async () => {
    const x = await cenario();
    const aparelho = randomUUID();
    const operacao = op();
    const vale = assinarVale({ c: x.c, u: x.adm.usuario.id, e: x.e.id, op: 'estoque.entrada.confirmar', url: '/estoque/entradas', corpo: x.entrada(operacao), exp: Date.now() + 60_000 });
    const [conf, fora] = await Promise.all([
      x.req('POST', '/assistente/lancamentos/confirmar', { vale }, { 'x-maike-aparelho': aparelho }),
      x.req('POST', '/marcas', { nome: 'MARCA 3', empresa_id: x.e.id }),
    ]);
    assert.equal(conf.statusCode, 200, conf.body);
    assert.equal(fora.statusCode, 201, fora.body);
    const [entrada] = await trilha(x.c, { entidade: 'EntradaEstoque' });
    assert.deepEqual(colunas(entrada), [x.e.id, 'ia', operacao, aparelho]);
    const cartao = await trilha(x.c, { entidade: 'AssistenteCartao' });
    assert.ok(cartao.length >= 2, 'confirmar e resultado');
    for (const l of cartao) assert.deepEqual([l.origem, l.operacao_id], ['ia', operacao]);
    const [marca] = await trilha(x.c, { entidade: 'Marca' });
    assert.equal(marca.origem, 'app');
  });

  test('RT4 sistema, automação e administração; origem desconhecida e rótulo que não cabe viram nulo, sem derrubar a operação', async () => {
    const x = await cenario();
    const auth = { clienteId: x.c, usuarioId: x.adm.usuario.id, login: 'x' };
    const evento = (acao, extra = {}) => ({ acao, entidade: 'Teste', entidadeId: '1', ...extra });
    await registrarEventoDeSistema({ requestId: 'r1' }, x.c, evento('sistema'));
    await registrarEventoDeSistema({ requestId: 'r2', origem: ORIGENS.ADMINISTRACAO }, x.c, evento('administracao'));
    await registrarEvento({ requestId: 'r3', origem: ORIGENS.AUTOMACAO, auth }, evento('automacao'));
    await registrarEvento({ requestId: 'r4', auth }, evento('sem_origem', { dadosNovos: { empresa_id: 'e'.repeat(65) } }));
    await registrarEvento({ requestId: 'r5', origem: 'inventada', operacaoId: 'o'.repeat(129), auth }, evento('invalida'));
    const linhas = await trilha(x.c, { entidade: 'Teste' });
    assert.deepEqual(Object.fromEntries(linhas.map((l) => [l.acao, colunas(l)])), {
      sistema: [null, 'sistema', null, null],
      administracao: [null, 'administracao', null, null],
      automacao: [null, 'automacao', null, null],
      sem_origem: [null, null, null, null],
      invalida: [null, null, null, null],
    });
    // A marca vale só dentro da cadeia dela.
    await comOrigem(ORIGENS.AUTOMACAO, () => x.req('POST', '/marcas', { nome: 'DENTRO', empresa_id: x.e.id }));
    await x.req('POST', '/marcas', { nome: 'FORA', empresa_id: x.e.id });
    assert.deepEqual((await trilha(x.c, { entidade: 'Marca' })).map((l) => l.origem), ['automacao', 'app']);
  });

  test('RT5 isolamento: a trilha de um cliente só cita a fazenda dele', async () => {
    const [a, b] = [await cenario(), await cenario()];
    // As duas ao mesmo tempo: a fazenda conferida é de cada requisição, não do servidor.
    const juntas = await Promise.all([a, b].map((x) => x.req('POST', '/estoque/entradas', x.entrada(op()))));
    assert.deepEqual(juntas.map((r) => r.statusCode), [201, 201]);
    // Fazenda de outro cliente no corpo: recusada, e nada entra na trilha.
    const antes = await prisma().auditLog.count();
    const invasor = await a.req('POST', '/estoque/entradas', { ...a.entrada(op()), empresa_id: b.e.id });
    assert.ok(invasor.statusCode >= 400, invasor.body);
    assert.equal(await prisma().auditLog.count(), antes);
    for (const x of [a, b]) assert.equal(await prisma().auditLog.count({ where: { cliente_id: x.c, entidade: 'EntradaEstoque', empresa_id: x.e.id } }), 1);
    for (const x of [a, b]) assert.deepEqual([...new Set((await trilha(x.c, { empresa_id: { not: null } })).map((l) => l.empresa_id))], [x.e.id]);
  });

  test('RT6 a trilha não conta como registro da fazenda: a fazenda vazia continua podendo ser excluída, e a trilha dela fica', async () => {
    const x = await cenario();
    const nova = await x.req('POST', '/empresas', { nome: `Vazia ${x.c}`, apelido: 'VAZIA', tipo_pessoa: 'Jurídica' });
    assert.equal(nova.statusCode, 201, nova.body);
    const id = nova.json().id;
    const r = await x.req('DELETE', `/empresas/${id}`);
    assert.equal(r.statusCode, 204, r.body);
    assert.deepEqual((await trilha(x.c, { empresa_id: id, entidade: 'Empresa' })).map((l) => l.acao), ['create', 'delete']);
  });

  test('a fazenda vem do retrato gravado: o novo, senão o anterior; a Empresa é ela mesma; lista e texto não têm fazenda', () => {
    const de = (evento, contexto = {}) => metadadosDaTrilha(contexto, { entidade: 'Lote', ...evento }).empresa_id;
    assert.equal(de({ dadosAnteriores: { empresa_id: 'a' }, dadosNovos: { empresa_id: 'b' } }), 'b');
    assert.equal(de({ dadosAnteriores: { empresa_id: 'a' }, dadosNovos: { nome: 'x' } }), 'a');
    assert.equal(de({ entidade: 'Empresa', entidadeId: 'e1', dadosNovos: { empresa_id: 'outra' } }), 'e1');
    for (const dadosNovos of [undefined, null, 'texto', ['a'], { empresa_id: 7 }, { empresa_id: '' }]) assert.equal(de({ dadosNovos }), null);
    assert.equal(metadadosDaTrilha(undefined, { entidade: 'X', dadosNovos: { operation_id: 'op1' } }).operacao_id, 'op1');
    assert.equal(metadadosDaTrilha({ operacaoId: 'op2' }, { entidade: 'X', dadosNovos: { operation_id: 'op1' } }).operacao_id, 'op2', 'a do comando vale mais');
  });
});
