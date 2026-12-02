/**
 * MovimentacaoMapa — nome de área (PostgreSQL real).
 *
 * Caso real (30/10/2026, só leitura): a área TET foi criada 43 s antes da
 * transferência; o cliente montou o documento com um cache de áreas que ainda
 * não a tinha e gravou `area_destino_nome: ""` com `area_destino_id` correto.
 * O POST genérico passou a resolver o nome pelo id.
 *
 * Sobras 3C/5 (D-PROD-416): o POST genérico não grava mais fato material em
 * fazenda nenhuma (com a ativação: só por comando; sem: inativo). O documento
 * com área não entra mais por ele, e a resolução do nome saiu junto — os
 * comandos do rebanho leem o nome da área no banco. Este arquivo prova que o
 * caminho antigo não grava nada e que o PATCH continua fechado.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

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

const auth = (token) => ({ authorization: `Bearer ${token}` });

/** Tenant autenticado com uma empresa, um setor e as áreas pedidas. */
const cenario = async (nomesAreas = ['TESTE', 'TET']) => {
  const prisma = getPrismaClient();
  const { cliente, credenciais } = await criarTenant();
  const { corpo } = await autenticarNoApp(app, credenciais);
  // Sobras 3C/5 (D-PROD-416): fazenda com a ativação, como toda fazenda real.
  const empresa = await criarEmpresaNoLedger(prisma, { data: { cliente_id: cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await prisma.setor.create({ data: { cliente_id: cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const areas = [];
  for (const [i, nome] of nomesAreas.entries()) {
    areas.push(
      await prisma.areaPastagem.create({
        data: { cliente_id: cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(i + 1), nome, tamanho_hectares: 10 },
      })
    );
  }
  return { token: corpo.token, cliente, empresa, setor, areas };
};

const transferencia = (empresaId, origem, destino, extra = {}) => ({
  empresa_id: empresaId,
  tipo: 'Transferência de Área',
  lote: 'TESTE',
  lote_id: 'lote-1',
  quantidade_animais: 50,
  area_origem_id: origem.id,
  area_origem_nome: origem.nome,
  area_destino_id: destino.id,
  area_destino_nome: '',
  ...extra,
});

const contar = async (clienteId) => ({
  movs: await getPrismaClient().movimentacaoMapa.count({ where: { cliente_id: clienteId } }),
  audits: await getPrismaClient().auditLog.count({ where: { cliente_id: clienteId } }),
});

describe('MovimentacaoMapa — documento com área pelo POST genérico', () => {
  test('transferência com nome vazio, nome velho, id de outra empresa, inexistente ou de outro tenant → 409, nada gravado', async () => {
    const a = await cenario(['DO A']);
    const { token, cliente, empresa, areas } = await cenario();
    const [teste, tet] = areas;
    const prisma = getPrismaClient();
    const outraEmpresa = await criarEmpresaNoLedger(prisma, { data: { cliente_id: cliente.id, numero_empresa: 2, fuso_horario: 'America/Sao_Paulo', apelido: 'OUT', nome: 'Outra' } });
    const setorOutra = await prisma.setor.create({ data: { cliente_id: cliente.id, empresa_id: outraEmpresa.id, numero_setor: '9', nome: 'S9' } });
    const areaOutra = await prisma.areaPastagem.create({
      data: { cliente_id: cliente.id, empresa_id: outraEmpresa.id, setor_id: setorOutra.id, setor_nome: 'S9', numero_area: '9', nome: 'DE OUTRA EMPRESA', tamanho_hectares: 1 },
    });
    for (const payload of [
      transferencia(empresa.id, teste, tet),
      transferencia(empresa.id, teste, tet, { area_destino_nome: 'NOME VELHO DO CACHE' }),
      transferencia(empresa.id, teste, areaOutra),
      transferencia(empresa.id, teste, { id: 'area-que-nao-existe', nome: '' }),
      transferencia(empresa.id, teste, a.areas[0]),
    ]) {
      const antes = await contar(cliente.id);
      const r = await app.inject({ method: 'POST', url: '/movimentacoes-mapa', headers: auth(token), payload });
      assert.equal(r.statusCode, 409, r.body);
      assert.equal(r.json().code, 'REBANHO_LEDGER_SOMENTE_POR_COMANDO');
      assert.deepEqual(await contar(cliente.id), antes, 'nada pode ser gravado');
    }
  });

  test('PATCH é recusado (R2A): movimento não se reescreve, nada muda', async () => {
    const { token, cliente, empresa, areas } = await cenario();
    const [teste, tet] = areas;
    // O documento antigo vem do banco (o POST genérico não grava mais fato material).
    const criado = await getPrismaClient().movimentacaoMapa.create({
      data: { cliente_id: cliente.id, empresa_id: empresa.id, dados: { tipo: 'Pesagem', lote: 'TESTE', peso_medio: 300 } },
    });
    // R2A (D-PROD-99): movimento do mapa não se reescreve por PATCH; nada muda.
    const patch = await app.inject({
      method: 'PATCH',
      url: `/movimentacoes-mapa/${criado.id}`,
      headers: auth(token),
      payload: { empresa_id: empresa.id, area_origem_id: teste.id, area_destino_id: tet.id, area_destino_nome: '' },
    });
    assert.equal(patch.statusCode, 409);
    assert.equal(patch.json().code, 'MOVIMENTO_CANCELAMENTO_OBRIGATORIO');
    const gravado = await getPrismaClient().movimentacaoMapa.findFirst({ where: { id: criado.id } });
    assert.equal(/** @type {any} */ (gravado.dados).area_origem_id, undefined);
  });
});
