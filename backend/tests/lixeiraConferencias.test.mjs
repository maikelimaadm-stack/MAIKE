/** Restaurar da lixeira segue as mesmas regras de criar: sem duas estações no mesmo período nem dois bebedouros no mesmo ponto; a recusa diz o motivo, e a busca é por texto. */
import { test, before, after, beforeEach } from 'node:test';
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
beforeEach(limparBanco);

const req = (metodo, url, token, payload) => app.inject({ method: metodo, url, headers: { authorization: `Bearer ${token}` }, ...(payload !== undefined ? { payload } : {}) });
const ok = async (p, s = 200) => {
  const r = await p;
  assert.equal(r.statusCode, s, r.body);
  return r.body ? r.json() : null;
};
const conta = async () => {
  const c = await criarTenant({ papelTenant: 'administrador' });
  const token = (await autenticarNoApp(app, c.credenciais)).corpo.token;
  const empresa = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  return { ...c, token, e: empresa.id };
};
const itens = async (c, busca = '') => (await ok(req('GET', `/lixeira${busca}`, c.token))).itens;

test('estação: não volta por cima do período de outra ativa, diz qual é, e volta quando o período fica livre', async () => {
  const c = await conta();
  const seca = await ok(req('POST', '/estacoes', c.token, { empresa_id: c.e, nome: 'SECA', tipo: 'SECA', data_inicio: '2027-05-01', data_fim: '2027-09-30' }), 201);
  await ok(req('DELETE', `/estacoes/${seca.id}?empresa_id=${c.e}`, c.token), 204);
  const aguas = await ok(req('POST', '/estacoes', c.token, { empresa_id: c.e, nome: 'ÁGUAS', tipo: 'AGUAS', data_inicio: '2027-09-30', data_fim: '2027-12-31' }), 201);
  const [item] = await itens(c);
  const r = await req('POST', `/lixeira/${item.id}/restaurar`, c.token);
  assert.equal(r.statusCode, 409, r.body);
  assert.match(r.json().message, /ÁGUAS/);
  await ok(req('PATCH', `/estacoes/${aguas.id}`, c.token, { empresa_id: c.e, data_inicio: '2027-10-01' }));
  await ok(req('POST', `/lixeira/${item.id}/restaurar`, c.token));
  assert.equal((await ok(req('GET', `/estacoes?empresa_id=${c.e}`, c.token))).length, 2);
});

test('estação inativa volta mesmo com outra no período, como no cadastro', async () => {
  const c = await conta();
  const seca = await ok(req('POST', '/estacoes', c.token, { empresa_id: c.e, nome: 'SECA', tipo: 'SECA', data_inicio: '2027-05-01', data_fim: '2027-09-30', ativo: false }), 201);
  await ok(req('DELETE', `/estacoes/${seca.id}?empresa_id=${c.e}`, c.token), 204);
  await ok(req('POST', '/estacoes', c.token, { empresa_id: c.e, nome: 'ÁGUAS', tipo: 'AGUAS', data_inicio: '2027-06-01', data_fim: '2027-12-31' }), 201);
  await ok(req('POST', `/lixeira/${(await itens(c))[0].id}/restaurar`, c.token));
});

test('bebedouro: não volta para um ponto que já tem outro ativo; com o ponto livre, volta', async () => {
  const c = await conta();
  const ponto = await ok(req('POST', '/pontos-referencia', c.token, { empresa_id: c.e, nome: 'P1', tipo: 'Bebedouro', coordenadas: { lat: -15, lng: -50 } }), 201);
  const novo = (nome) => ok(req('POST', '/bebedouros', c.token, { empresa_id: c.e, nome, tipo: 'Cocho', ponto_referencia_id: ponto.id }), 201);
  const antigo = await novo('ANTIGO');
  await ok(req('DELETE', `/bebedouros/${antigo.id}`, c.token), 204);
  const outro = await novo('NOVO');
  const [item] = await itens(c);
  const r = await req('POST', `/lixeira/${item.id}/restaurar`, c.token);
  assert.equal(r.statusCode, 409, r.body);
  assert.match(r.json().message, /NOVO/);
  await ok(req('PATCH', `/bebedouros/${outro.id}`, c.token, { ativo: false }));
  await ok(req('POST', `/lixeira/${item.id}/restaurar`, c.token));
  assert.equal(await prisma().bebedouro.count({ where: { ponto_referencia_id: ponto.id, ativo: true } }), 1);
});

test('planejamento: não volta para um pasto que já tem outro aberto, e o motivo é esse; concluído o outro, volta', async () => {
  const c = await conta();
  const setor = await prisma().setor.create({ data: { cliente_id: c.cliente.id, empresa_id: c.e, numero_setor: '1', nome: 'SETOR' } });
  const pasto = await prisma().areaPastagem.create({ data: { cliente_id: c.cliente.id, empresa_id: c.e, numero_area: '1', setor_id: setor.id, setor_nome: 'SETOR', nome: 'PASTO 1', tamanho_hectares: 20, tipo_cultura: 'Pastagem', ativo: true } });
  const grupo = await ok(req('POST', '/grupos-atividade', c.token, { nome_grupo: 'Trato' }), 201);
  const tipo = await ok(req('POST', '/tipos-atividade', c.token, { nome: 'ROÇADA', grupo_atividade_id: grupo.id, medido_em: 'HA', vale_para: 'PASTAGEM' }), 201);
  const modelo = await ok(req('POST', '/modelos-processo', c.token, { nome: 'Reforma', vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: tipo.id, dias_apos_anterior: 0 }] }), 201);
  const planejar = async () => (await ok(req('POST', '/processos-area', c.token, { modelo_processo_id: modelo.id, area_ids: [pasto.id], data_inicio: '2027-06-01' }), 201))[0];
  const antigo = await planejar();
  await ok(req('DELETE', `/processos-area/${antigo.id}`, c.token), 204);
  const outro = await planejar();
  const [item] = await itens(c);
  const r = await req('POST', `/lixeira/${item.id}/restaurar`, c.token);
  assert.deepEqual([r.statusCode, r.json().code], [409, 'LIXEIRA_SEM_VOLTA'], r.body);
  assert.match(r.json().message, /PASTO 1.*planejamento aberto/);
  await prisma().processoArea.update({ where: { id: outro.id }, data: { situacao: 'CONCLUIDO' } });
  await ok(req('POST', `/lixeira/${item.id}/restaurar`, c.token));
});

test('busca: % e _ são texto, não curinga', async () => {
  const c = await conta();
  for (const nome of ['SAL 100%', 'SAL BRANCO']) {
    const m = await ok(req('POST', '/marcas', c.token, { empresa_id: c.e, nome }), 201);
    await ok(req('DELETE', `/marcas/${m.id}`, c.token), 204);
  }
  const nomes = async (busca) => (await itens(c, `?busca=${encodeURIComponent(busca)}`)).map((i) => i.nome);
  assert.deepEqual(await nomes('%'), ['SAL 100%']);
  assert.deepEqual(await nomes('_'), []);
  assert.equal((await nomes('sal')).length, 2);
});
