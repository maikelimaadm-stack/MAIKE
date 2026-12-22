/**
 * A trava da área no manejo (`travarAreas`, `FOR NO KEY UPDATE`), contra PostgreSQL real e transações concorrentes:
 *  - dois manejos na mesma área seguem em fila;
 *  - gravar algo LIGADO à área (medição, tarefa…) não espera o manejo, nem o contrário;
 *  - editar, renumerar ou apagar a área continua esperando o manejo terminar;
 *  - o cadastro da entrada pede a área antes da numeração, como os outros manejos (sem deadlock).
 * Nada depende de tempo de máquina: "esperou" = não terminou enquanto a trava estava presa e terminou depois de solta.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { reservarNumero } from '../src/modules/sequencias/entidadeCodigoService.js';
import { ENTIDADE_DA_SEQUENCIA } from '../src/modules/idGlobal/entidadesLancamento.js';
import { travarAreas } from '../src/modules/rebanhoLedger/rebanhoLedgerNucleo.js';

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

const PRAZOS = { maxWait: 10_000, timeout: 20_000 };
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: 'Fazenda' } });
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: '1', nome: 'Setor' } });
  const area = await prisma().areaPastagem.create({ data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'Setor', numero_area: '1', nome: 'PASTO 1', tamanho_hectares: 10 } });
  const medir = (db = prisma()) =>
    db.medicaoForragem.create({ data: { cliente_id: c, empresa_id: e.id, area_id: area.id, data_medicao: new Date('2027-01-10'), metodo: 'REGUA', altura_media_cm: 20, qtd_leituras: 1 } });
  return { c, e, setor, area, req, medir };
};

/** Abre uma transação, faz `segurar` e a deixa aberta até `soltar()`. */
const transacaoAberta = async (segurar) => {
  let soltar = () => {};
  const solta = new Promise((ok) => { soltar = /** @type {any} */ (ok); });
  let pronta = () => {};
  const presa = new Promise((ok) => { pronta = /** @type {any} */ (ok); });
  const fim = prisma().$transaction(async (tx) => {
    await segurar(tx);
    pronta();
    await solta;
  }, PRAZOS);
  await Promise.race([presa, fim]);
  return { soltar: async () => { soltar(); await fim; } };
};

const manejo = (x) => (tx) => travarAreas(tx, x.c, x.e.id, [x.area.id]);

/** `fazer` só termina depois que a trava é solta. */
const esperaATrava = async (aberta, fazer) => {
  let terminou = false;
  const p = Promise.resolve(fazer()).then((r) => { terminou = true; return r; });
  await pausa(400);
  assert.equal(terminou, false, 'deveria esperar a trava');
  await aberta.soltar();
  return p;
};
/** `fazer` termina com a trava ainda presa. */
const naoEspera = async (aberta, fazer) => {
  try {
    return await Promise.race([fazer(), pausa(5_000).then(() => assert.fail('esperou a trava'))]);
  } finally {
    await aberta.soltar();
  }
};

describe('trava da área no manejo', () => {
  test('dois manejos na mesma área: um de cada vez', async () => {
    const x = await cenario();
    const primeiro = await transacaoAberta(manejo(x));
    const areas = await esperaATrava(primeiro, () => prisma().$transaction(manejo(x), PRAZOS));
    assert.equal(areas.get(x.area.id).nome, 'PASTO 1');
  });

  test('medir o pasto durante o manejo não espera; o manejo durante a medição também não', async () => {
    const x = await cenario();
    await naoEspera(await transacaoAberta(manejo(x)), () => x.medir());
    await naoEspera(await transacaoAberta((tx) => x.medir(tx)), () => prisma().$transaction(manejo(x), PRAZOS));
    assert.equal(await prisma().medicaoForragem.count({ where: { cliente_id: x.c } }), 2);
  });

  test('editar, desativar, renumerar e apagar a área esperam o manejo', async () => {
    const x = await cenario();
    const editada = await esperaATrava(await transacaoAberta(manejo(x)), () => x.req('PATCH', `/areas-pastagem/${x.area.id}`, { nome: 'PASTO NOVO' }));
    assert.equal(editada.statusCode, 200, editada.body);
    const renumerada = await esperaATrava(await transacaoAberta(manejo(x)), () => x.req('POST', '/areas-pastagem/renumerar', { itens: [{ id: x.area.id, numero_area: '77' }] }));
    assert.equal(renumerada.statusCode, 200, renumerada.body);
    const desativada = await esperaATrava(await transacaoAberta(manejo(x)), () => x.req('PATCH', `/areas-pastagem/${x.area.id}`, { ativo: false }));
    assert.equal(desativada.statusCode, 200, desativada.body);
    await esperaATrava(await transacaoAberta(manejo(x)), () => prisma().areaPastagem.delete({ where: { id: x.area.id } }));
    assert.equal(await prisma().areaPastagem.count({ where: { cliente_id: x.c } }), 0);
  });

  test('o manejo espera a renumeração em andamento e quem está apagando a área', async () => {
    const x = await cenario();
    const renumerando = await transacaoAberta((tx) => tx.areaPastagem.update({ where: { id: x.area.id }, data: { numero_area: '9' } }));
    await esperaATrava(renumerando, () => prisma().$transaction(manejo(x), PRAZOS));
    const apagando = await transacaoAberta((tx) => tx.areaPastagem.delete({ where: { id: x.area.id } }));
    const areas = await esperaATrava(apagando, () => prisma().$transaction(manejo(x), PRAZOS));
    assert.equal(areas.size, 0, 'a área apagada não volta para o manejo');
  });

  test('cadastro de entrada durante um manejo: espera a área SEM segurar a numeração da organização (sem deadlock)', async () => {
    const x = await cenario();
    // A primeira entrada cria as linhas das sequências: o que se disputa abaixo é a trava, não a criação delas.
    const entrada = () => x.req('POST', '/lotes', {
      empresa_id: x.e.id, nome: 'E', quantidade_cabecas: 10, categoria: 'Boi 25 a 36 meses', sexo: 'Macho', setor_id: x.setor.id, area_destino_id: x.area.id,
      data_entrada: '2027-05-10', tipo: 'Compra', status: 'Ativo', peso_medio_kg: 400,
    });
    const primeira = await entrada();
    assert.equal(primeira.statusCode, 201, primeira.body);
    /** @type {Promise<any>} */
    let segunda = Promise.resolve();
    await prisma().$transaction(async (tx) => {
      await manejo(x)(tx);
      segunda = entrada();
      await pausa(500);
      // O manejo chega à numeração (auditoria): se a entrada já a segurasse, aqui fechava o ciclo.
      await reservarNumero(tx, { clienteId: x.c, entidade: ENTIDADE_DA_SEQUENCIA });
    }, PRAZOS);
    const r = await segunda;
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(await prisma().posicaoRebanho.aggregate({ where: { cliente_id: x.c }, _sum: { quantidade_cabecas: true } }).then((a) => a._sum.quantidade_cabecas), 20);
  });
});
