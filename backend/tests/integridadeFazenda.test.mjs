/**
 * D-PROD-702 — a fazenda do corpo e as ligações dentro dela, contra PostgreSQL real e HTTP autenticado.
 *
 * - criar com uma fazenda que não é do cliente (inventada ou de outro cliente) → 404 EMPRESA_NOT_FOUND, nada gravado,
 *   em todo cadastro e documento que levava `empresa_id` do corpo direto para o banco;
 * - trocar a fazenda na edição por uma dessas → 404; reenviar a gravada, mesmo que ela não exista mais, segue aceito;
 * - setor, pasto e grupo de outra fazenda do mesmo cliente → 400 com o motivo; o que já estava ligado segue aceito;
 * - setor e pastos do cocho e do bebedouro, e o cocho da tarefa: inexistente, de outro cliente ou de outra fazenda → 400;
 * - a fazenda antiga gravada com o id do cliente não prende a ligação;
 * - repetir a mesma atividade sem produto, máquina nem mão de obra devolve a mesma (o `operation_id` vale sempre).
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, garantirEmpresaDeTeste, criarCurvaGanhoDeTeste } from './helpers.mjs';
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
beforeEach(limparBanco);

const prisma = () => getPrismaClient();

/** Administrador com duas fazendas de verdade (A e B). */
const conta = async () => {
  const { cliente, credenciais } = await criarTenant({ papelTenant: 'administrador' });
  const { corpo } = await autenticarNoApp(app, credenciais);
  const [a, b] = [`faz-a-${cliente.id}`, `faz-b-${cliente.id}`];
  await garantirEmpresaDeTeste(prisma(), cliente.id, a);
  await garantirEmpresaDeTeste(prisma(), cliente.id, b);
  /** @param {string} method @param {string} url @param {unknown} [payload] */
  const req = (method, url, payload) =>
    app.inject({ method: /** @type {any} */ (method), url, headers: { authorization: `Bearer ${corpo.token}` }, ...(payload === undefined ? {} : { payload: /** @type {any} */ (payload) }) });
  const setor = async (empresaId, nome) =>
    prisma().setor.create({ data: { cliente_id: cliente.id, empresa_id: empresaId, numero_setor: `T-${randomUUID().slice(0, 8)}`, nome } });
  const pasto = async (empresaId, setorId, nome) =>
    prisma().areaPastagem.create({ data: { cliente_id: cliente.id, empresa_id: empresaId, setor_id: setorId, setor_nome: 'SETOR', numero_area: `P-${randomUUID().slice(0, 8)}`, nome, tamanho_hectares: 10 } });
  return { clienteId: cliente.id, a, b, req, setor, pasto };
};

/** @param {import('light-my-request').Response} r @param {string} oque */
const recusadaPelaFazenda = (r, oque) => {
  assert.equal(r.statusCode, 404, `${oque}: ${r.body}`);
  assert.equal(r.json().code, 'EMPRESA_NOT_FOUND', oque);
};
/** @param {import('light-my-request').Response} r @param {string} motivo */
const recusadaPelaLigacao = (r, motivo) => {
  assert.equal(r.statusCode, 400, r.body);
  assert.equal(r.json().code, 'REQUEST_VALIDATION_FAILED');
  assert.equal(r.json().reason, motivo);
};

describe('D-PROD-702 — a fazenda do corpo é uma fazenda do cliente', () => {
  test('INT-04: cadastros com fazenda inventada ou de outro cliente são recusados, nada gravado', async () => {
    const c = await conta();
    const outro = await conta();
    const setorA = await c.setor(c.a, 'SETOR A');
    /** [rota, corpo sem a fazenda, model] */
    const casos = [
      ['/setores', { nome: 'SETOR X', tipo: 'Próprio' }, 'setor'],
      ['/areas-pastagem', { nome: 'PASTO X', setor_id: setorA.id, tamanho_hectares: 5 }, 'areaPastagem'],
      ['/marcas', { nome: 'MARCA X' }, 'marca'],
      ['/produtos', { nome_produto: 'PRODUTO X' }, 'produto'],
      ['/bebedouros', { nome: 'BEBEDOURO X', tipo: 'Concreto' }, 'bebedouro'],
      ['/pontos-suplementacao', { nome_ponto: 'COCHO X', categoria_ponto: 'COCHO' }, 'pontoSuplementacao'],
      ['/pontos-suplementacao', { nome_ponto: 'DEPOSITO X', categoria_ponto: 'DEPOSITO', local_estoque: { nome: 'DEPOSITO X' } }, 'localEstoque'],
      ['/pontos-referencia', { nome: 'PONTO X', tipo: 'Porteira' }, 'pontoReferencia'],
      ['/linhas-geograficas', { nome: 'LINHA X', tipo: 'Cerca' }, 'linhaGeografica'],
      ['/configuracao-icones', { categoria: 'ICONE X', tipo_entidade: 'Ponto' }, 'configuracaoIcone'],
      ['/lancamentos-tarefa', { titulo: 'TAREFA X' }, 'lancamentoTarefa'],
    ];
    for (const [rota, corpo, model] of casos) {
      const antes = await prisma()[model].count({ where: { cliente_id: c.clienteId } });
      recusadaPelaFazenda(await c.req('POST', rota, { ...corpo, empresa_id: 'fazenda-inventada' }), `${rota} inventada`);
      recusadaPelaFazenda(await c.req('POST', rota, { ...corpo, empresa_id: outro.a }), `${rota} de outro cliente`);
      assert.equal(await prisma()[model].count({ where: { cliente_id: c.clienteId } }), antes, `${rota}: nada gravado`);
      const ok = await c.req('POST', rota, { ...corpo, empresa_id: c.a });
      assert.equal(ok.statusCode, 201, `${rota}: ${ok.body}`);
      assert.equal(await prisma()[model].count({ where: { cliente_id: c.clienteId } }), antes + 1, `${rota}: gravado na fazenda do cliente`);
    }
  });

  test('INT-04: cliente ainda sem fazenda grava com o próprio id, como o app faz; depois da primeira fazenda, não mais', async () => {
    const { cliente, credenciais } = await criarTenant({ papelTenant: 'administrador' });
    const { corpo } = await autenticarNoApp(app, credenciais);
    const post = (url, payload) => app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${corpo.token}` }, payload });
    const outro = await criarTenant({ papelTenant: 'administrador' });
    assert.equal(await prisma().empresa.count({ where: { cliente_id: cliente.id } }), 0);
    recusadaPelaFazenda(await post('/setores', { nome: 'SETOR X', tipo: 'Próprio', empresa_id: outro.cliente.id }), 'id de outro cliente');
    const setor = await post('/setores', { nome: 'SETOR X', tipo: 'Próprio', empresa_id: cliente.id });
    assert.equal(setor.statusCode, 201, setor.body);
    const evento = await post('/eventos-sanitarios', { data_evento: '2027-06-10', empresa_id: cliente.id });
    assert.equal(evento.statusCode, 201, evento.body);
    await garantirEmpresaDeTeste(prisma(), cliente.id, `faz-${cliente.id}`);
    recusadaPelaFazenda(await post('/setores', { nome: 'SETOR Y', tipo: 'Próprio', empresa_id: cliente.id }), 'já há fazenda');
  });

  test('INT-04: documentos com fazenda que não é do cliente são recusados na criação, em lote e na edição', async () => {
    const c = await conta();
    const bebedouro = await prisma().bebedouro.create({ data: { cliente_id: c.clienteId, empresa_id: c.a, nome: 'BEBEDOURO', tipo: 'Concreto' } });
    /** [rota, model, corpo] */
    const casos = [
      ['/aplicacoes-medicamento', 'aplicacaoMedicamento', { data_aplicacao: '2027-06-10' }],
      ['/eventos-sanitarios', 'eventoSanitario', { data_evento: '2027-06-10' }],
      ['/manejos-tecnico-rebanho', 'manejoTecnicoRebanho', { data_evento: '2027-06-10' }],
      ['/bebedouros-historico', 'bebedouroHistorico', { bebedouro_id: bebedouro.id, data: '2027-06-10' }],
      ['/bebedouros-sanidade', 'bebedouroSanidade', { bebedouro_id: bebedouro.id }],
      ['/bebedouros-alertas', 'bebedouroAlerta', { bebedouro_id: bebedouro.id }],
    ];
    for (const [rota, model, corpo] of casos) {
      recusadaPelaFazenda(await c.req('POST', rota, { ...corpo, empresa_id: 'fazenda-inventada' }), rota);
      assert.equal(await prisma()[model].count({ where: { cliente_id: c.clienteId } }), 0, `${rota}: nada gravado`);

      const ok = await c.req('POST', rota, { ...corpo, empresa_id: c.a });
      assert.equal(ok.statusCode, 201, `${rota}: ${ok.body}`);
      const id = ok.json().id;
      recusadaPelaFazenda(await c.req('PATCH', `${rota}/${id}`, { empresa_id: 'fazenda-inventada' }), `${rota} edição`);
      assert.equal((await prisma()[model].findUnique({ where: { id } })).empresa_id, c.a, `${rota}: segue na fazenda`);
      // O registro antigo, com uma fazenda que não existe mais, continua editável.
      await prisma()[model].update({ where: { id }, data: { empresa_id: 'fazenda-antiga' } });
      const antiga = await c.req('PATCH', `${rota}/${id}`, { observacoes: 'NOVA' });
      assert.equal(antiga.statusCode, 200, `${rota} antiga: ${antiga.body}`);
      assert.equal(antiga.json().observacoes, 'NOVA');
    }
    // O rateio do cocho, que grava muitos de uma vez: um só com a fazenda errada recusa o pedido inteiro.
    const bulk = await c.req('POST', '/suplementacao-lotes/bulk', { registros: [{ empresa_id: c.a, quantidade: 1 }, { empresa_id: 'fazenda-inventada', quantidade: 1 }] });
    recusadaPelaFazenda(bulk, '/suplementacao-lotes/bulk');
    assert.equal(await prisma().suplementacaoLote.count({ where: { cliente_id: c.clienteId } }), 0);
  });

  test('INT-04: na edição de cadastro só a troca da fazenda é conferida', async () => {
    const c = await conta();
    const curva = await criarCurvaGanhoDeTeste(prisma(), { clienteId: c.clienteId, empresaId: c.a, nome: 'CURVA' });
    const { id: categoriaId } = await prisma().categoriaManejo.create({ data: { cliente_id: c.clienteId, empresa_id: c.a, nome: 'GARROTE', curva_ganho_id: curva.id }, select: { id: true } });
    const bebedouro = await prisma().bebedouro.create({ data: { cliente_id: c.clienteId, empresa_id: c.a, nome: 'BEBEDOURO', tipo: 'Concreto' } });
    const cocho = await prisma().pontoSuplementacao.create({ data: { cliente_id: c.clienteId, empresa_id: c.a, nome_ponto: 'COCHO', numero_ponto: '1' } });
    const produto = await prisma().produto.create({ data: { cliente_id: c.clienteId, empresa_id: c.a, nome_produto: 'SAL', numero_produto: '1', codigo_interno: '1' } });
    for (const [rota, model, id] of [
      ['/bebedouros', 'bebedouro', bebedouro.id],
      ['/pontos-suplementacao', 'pontoSuplementacao', cocho.id],
      ['/produtos', 'produto', produto.id],
    ]) {
      recusadaPelaFazenda(await c.req('PATCH', `${rota}/${id}`, { empresa_id: 'fazenda-inventada' }), rota);
      await prisma()[model].update({ where: { id }, data: { empresa_id: 'fazenda-antiga' } });
      const mesma = await c.req('PATCH', `${rota}/${id}`, { empresa_id: 'fazenda-antiga', observacoes: 'NOVA' });
      assert.equal(mesma.statusCode, 200, `${rota}: ${mesma.body}`);
    }
    // A categoria já era conferida pela curva de ganho, que é da fazenda.
    assert.equal((await c.req('PATCH', `/categorias-manejo/${categoriaId}`, { empresa_id: 'fazenda-inventada' })).statusCode, 400);
  });
});

describe('D-PROD-702 — setor, pasto e grupo são da mesma fazenda', () => {
  test('INT-05: o pasto não recebe setor de outra fazenda; o setor já ligado segue aceito', async () => {
    const c = await conta();
    const [setorA, setorB] = [await c.setor(c.a, 'SETOR A'), await c.setor(c.b, 'SETOR B')];
    const corpo = { empresa_id: c.a, nome: 'PASTO 1', tamanho_hectares: 10 };
    recusadaPelaLigacao(await c.req('POST', '/areas-pastagem', { ...corpo, setor_id: setorB.id }), 'setor_de_outra_fazenda');
    const area = await c.req('POST', '/areas-pastagem', { ...corpo, setor_id: setorA.id });
    assert.equal(area.statusCode, 201, area.body);
    recusadaPelaLigacao(await c.req('PATCH', `/areas-pastagem/${area.json().id}`, { setor_id: setorB.id }), 'setor_de_outra_fazenda');

    const antigo = await c.pasto(c.a, setorB.id, 'PASTO ANTIGO');
    const edicao = await c.req('PATCH', `/areas-pastagem/${antigo.id}`, { setor_id: setorB.id, nome: 'PASTO ANTIGO 2' });
    assert.equal(edicao.statusCode, 200, edicao.body);

    // Setor gravado antes de existir o cadastro de fazendas (a fazenda era o próprio cliente).
    const semFazenda = await c.setor(c.clienteId, 'SETOR SEM FAZENDA');
    const comEle = await c.req('PATCH', `/areas-pastagem/${area.json().id}`, { setor_id: semFazenda.id });
    assert.equal(comEle.statusCode, 200, comEle.body);
  });

  test('INT-05: a tarefa não cita pasto nem grupo de outra fazenda; o que ela já cita segue aceito', async () => {
    const c = await conta();
    const [setorA, setorB] = [await c.setor(c.a, 'SETOR A'), await c.setor(c.b, 'SETOR B')];
    const [pastoA, pastoB] = [await c.pasto(c.a, setorA.id, 'PASTO A'), await c.pasto(c.b, setorB.id, 'PASTO B')];
    const entrada = (empresaId, setorId, areaId) => ({
      empresa_id: empresaId, tipo: 'Compra', setor_id: setorId, area_destino_id: areaId, data_entrada: '2027-06-01',
      linhas: [{ categoria: 'Garrote', sexo: 'Macho', cabecas: 10, peso_medio_kg: 200 }],
    });
    recusadaPelaLigacao(await c.req('POST', '/lotes', entrada(c.a, setorB.id, pastoA.id)), 'setor_de_outra_fazenda');
    assert.equal(await prisma().entradaAnimais.count({ where: { cliente_id: c.clienteId } }), 0);
    assert.ok((await c.req('POST', '/lotes', entrada(c.a, setorA.id, pastoB.id))).statusCode >= 400, 'pasto de outra fazenda na entrada');
    const loteA = await c.req('POST', '/lotes', entrada(c.a, setorA.id, pastoA.id));
    assert.equal(loteA.statusCode, 201, loteA.body);
    const loteB = await c.req('POST', '/lotes', entrada(c.b, setorB.id, pastoB.id));
    assert.equal(loteB.statusCode, 201, loteB.body);
    recusadaPelaLigacao(await c.req('PATCH', `/lotes/${loteA.json().id}`, { setor_id: setorB.id }), 'setor_de_outra_fazenda');
    const mesmoSetor = await c.req('PATCH', `/lotes/${loteA.json().id}`, { setor_id: setorA.id, observacoes: 'NOVA' });
    assert.equal(mesmoSetor.statusCode, 200, mesmoSetor.body);

    const grupo = async (areaId) => (await prisma().posicaoRebanho.findFirst({ where: { cliente_id: c.clienteId, area_id: areaId } })).id;
    const [grupoA, grupoB] = [await grupo(pastoA.id), await grupo(pastoB.id)];
    recusadaPelaLigacao(await c.req('POST', '/lancamentos-tarefa', { empresa_id: c.a, titulo: 'T', area_id: pastoB.id }), 'area_de_outra_fazenda');
    recusadaPelaLigacao(await c.req('POST', '/lancamentos-tarefa', { empresa_id: c.a, titulo: 'T', posicao_id: grupoB }), 'grupo_de_outra_fazenda');
    const tarefa = await c.req('POST', '/lancamentos-tarefa', { empresa_id: c.a, titulo: 'T', area_id: pastoA.id, posicao_id: grupoA });
    assert.equal(tarefa.statusCode, 201, tarefa.body);
    const id = tarefa.json().id;
    recusadaPelaLigacao(await c.req('PATCH', `/lancamentos-tarefa/${id}`, { area_id: pastoB.id }), 'area_de_outra_fazenda');
    recusadaPelaLigacao(await c.req('PATCH', `/lancamentos-tarefa/${id}`, { posicao_id: grupoB }), 'grupo_de_outra_fazenda');

    await prisma().lancamentoTarefa.update({ where: { id }, data: { area_id: pastoB.id, posicao_id: grupoB } });
    const antiga = await c.req('PATCH', `/lancamentos-tarefa/${id}`, { area_id: pastoB.id, posicao_id: grupoB, titulo: 'T2' });
    assert.equal(antiga.statusCode, 200, antiga.body);
  });
});

describe('D-PROD-702 — setor e pastos do cocho e do bebedouro, e o cocho da tarefa, são da mesma fazenda', () => {
  /** [rota, model, corpo sem ligação, campo do pasto principal] */
  const CADASTROS = /** @type {const} */ ([
    ['/pontos-suplementacao', 'pontoSuplementacao', { nome_ponto: 'COCHO X', categoria_ponto: 'COCHO' }, 'area_vinculada_id'],
    ['/bebedouros', 'bebedouro', { nome: 'BEBEDOURO X', tipo: 'Concreto' }, 'pasto_id'],
  ]);

  for (const [rota, model, base, campoPasto] of CADASTROS) {
    test(`${rota}: setor ou pasto inexistente, de outro cliente ou de outra fazenda é recusado, nada gravado`, async () => {
      const c = await conta();
      const outro = await conta();
      const [setorA, setorB, setorDeFora] = [await c.setor(c.a, 'SETOR A'), await c.setor(c.b, 'SETOR B'), await outro.setor(outro.a, 'SETOR')];
      const [pastoA, pastoA2, pastoB, pastoDeFora] = [await c.pasto(c.a, setorA.id, 'PASTO A'), await c.pasto(c.a, setorA.id, 'PASTO A2'), await c.pasto(c.b, setorB.id, 'PASTO B'), await outro.pasto(outro.a, setorDeFora.id, 'PASTO')];
      const corpo = { ...base, empresa_id: c.a };
      /** [ligação, campo, motivo] */
      const errados = [
        [{ setor_id: 'nao-existe' }, 'setor_id', 'setor_inexistente'],
        [{ setor_id: setorDeFora.id }, 'setor_id', 'setor_inexistente'],
        [{ setor_id: setorB.id }, 'setor_id', 'setor_de_outra_fazenda'],
        [{ setor_id: { set: setorB.id } }, 'setor_id', 'type'],
        [{ [campoPasto]: 'nao-existe' }, campoPasto, 'area_inexistente'],
        [{ [campoPasto]: pastoDeFora.id }, campoPasto, 'area_inexistente'],
        [{ [campoPasto]: pastoB.id }, campoPasto, 'area_de_outra_fazenda'],
        [{ area_vinculada_ids: [pastoA.id, 'nao-existe'] }, 'area_vinculada_ids', 'area_inexistente'],
        [{ area_vinculada_ids: [pastoA.id, pastoDeFora.id] }, 'area_vinculada_ids', 'area_inexistente'],
        [{ area_vinculada_ids: [pastoA.id, pastoB.id] }, 'area_vinculada_ids', 'area_de_outra_fazenda'],
        [{ area_vinculada_ids: { set: [pastoB.id] } }, 'area_vinculada_ids', 'type'],
      ];
      for (const [ligacao, campo, motivo] of errados) {
        const r = await c.req('POST', rota, { ...corpo, .../** @type {object} */ (ligacao) });
        recusadaPelaLigacao(r, /** @type {string} */ (motivo));
        assert.equal(r.json().field, campo);
      }
      assert.equal(await prisma()[model].count({ where: { cliente_id: c.clienteId } }), 0, 'nada gravado');

      // Vazio, nulo e lista vazia (o depósito, o ponto sem setor) seguem aceitos.
      const vazio = await c.req('POST', rota, { ...corpo, setor_id: null, [campoPasto]: null, area_vinculada_ids: [] });
      assert.equal(vazio.statusCode, 201, vazio.body);
      const certo = await c.req('POST', rota, { ...corpo, setor_id: setorA.id, [campoPasto]: pastoA.id, area_vinculada_ids: [pastoA.id, pastoA2.id] });
      assert.equal(certo.statusCode, 201, certo.body);
      const id = certo.json().id;
      for (const [ligacao, , motivo] of errados) recusadaPelaLigacao(await c.req('PATCH', `${rota}/${id}`, ligacao), /** @type {string} */ (motivo));
      const atual = await prisma()[model].findUnique({ where: { id } });
      assert.deepEqual([atual.setor_id, atual[campoPasto], atual.area_vinculada_ids], [setorA.id, pastoA.id, [pastoA.id, pastoA2.id]], 'a edição recusada não gravou nada');
      const troca = await c.req('PATCH', `${rota}/${id}`, { [campoPasto]: pastoA2.id, area_vinculada_ids: [pastoA2.id] });
      assert.equal(troca.statusCode, 200, troca.body);
    });

    test(`${rota}: a ligação já gravada que o app reenvia segue aceita; a nova é conferida`, async () => {
      const c = await conta();
      const [setorA, setorB] = [await c.setor(c.a, 'SETOR A'), await c.setor(c.b, 'SETOR B')];
      const [pastoA, pastoB, outroPastoB] = [await c.pasto(c.a, setorA.id, 'PASTO A'), await c.pasto(c.b, setorB.id, 'PASTO B'), await c.pasto(c.b, setorB.id, 'PASTO B2')];
      const criado = await c.req('POST', rota, { ...base, empresa_id: c.a });
      assert.equal(criado.statusCode, 201, criado.body);
      const id = criado.json().id;
      const antigas = { setor_id: setorB.id, [campoPasto]: pastoB.id, area_vinculada_ids: [pastoB.id, 'pasto-apagado'] };
      await prisma()[model].update({ where: { id }, data: antigas });
      const reenviada = await c.req('PATCH', `${rota}/${id}`, { ...antigas, observacoes: 'NOVA' });
      assert.equal(reenviada.statusCode, 200, reenviada.body);
      const comMais = await c.req('PATCH', `${rota}/${id}`, { area_vinculada_ids: [...antigas.area_vinculada_ids, pastoA.id] });
      assert.equal(comMais.statusCode, 200, comMais.body);
      recusadaPelaLigacao(await c.req('PATCH', `${rota}/${id}`, { area_vinculada_ids: [pastoB.id, outroPastoB.id] }), 'area_de_outra_fazenda');

      // Sem fazenda de verdade de um dos lados (a fazenda antiga era o próprio cliente), a ligação segue aceita.
      const setorSemFazenda = await c.setor(c.clienteId, 'SETOR SEM FAZENDA');
      const pastoSemFazenda = await c.pasto(c.clienteId, setorSemFazenda.id, 'PASTO SEM FAZENDA');
      const semFazenda = await c.req('PATCH', `${rota}/${id}`, { setor_id: setorSemFazenda.id, area_vinculada_ids: [pastoSemFazenda.id] });
      assert.equal(semFazenda.statusCode, 200, semFazenda.body);
      await prisma()[model].update({ where: { id }, data: { empresa_id: c.clienteId } });
      const registroAntigo = await c.req('PATCH', `${rota}/${id}`, { empresa_id: c.clienteId, setor_id: setorB.id, [campoPasto]: outroPastoB.id });
      assert.equal(registroAntigo.statusCode, 200, registroAntigo.body);
    });
  }

  test('o cocho novo do aparelho cita o pasto criado antes, com o id do aparelho', async () => {
    const c = await conta();
    const setorA = await c.setor(c.a, 'SETOR A');
    const [idPasto, idCocho] = [randomUUID(), randomUUID()];
    const pasto = await c.req('POST', '/areas-pastagem', { id: idPasto, empresa_id: c.a, nome: 'PASTO NOVO', setor_id: setorA.id, tamanho_hectares: 5 });
    assert.equal(pasto.statusCode, 201, pasto.body);
    const cocho = () => c.req('POST', '/pontos-suplementacao', { id: idCocho, empresa_id: c.a, nome_ponto: 'COCHO', categoria_ponto: 'COCHO', setor_id: setorA.id, area_vinculada_id: idPasto, area_vinculada_ids: [idPasto] });
    const [um, dois] = [await cocho(), await cocho()];
    assert.ok(um.statusCode < 300 && dois.statusCode < 300, `${um.body} ${dois.body}`);
    assert.equal(dois.json().id, idCocho);
    assert.deepEqual((await prisma().pontoSuplementacao.findUnique({ where: { id: idCocho } })).area_vinculada_ids, [idPasto]);
  });

  test('E-10: o cocho só cita depósito desta fazenda, e o depósito só cita local deste cliente; o que já está gravado segue aceito', async () => {
    const c = await conta();
    const outro = await conta();
    const rota = '/pontos-suplementacao';
    const deposito = async (dono, empresaId, nome) => {
      const r = await dono.req('POST', rota, { empresa_id: empresaId, nome_ponto: nome, categoria_ponto: 'DEPOSITO', local_estoque: { nome } });
      assert.equal(r.statusCode, 201, r.body);
      return r.json();
    };
    const [depA, depB, alheio] = [await deposito(c, c.a, 'DEP A'), await deposito(c, c.b, 'DEP B'), await deposito(outro, outro.a, 'DEP ALHEIO')];
    const cocho = { empresa_id: c.a, nome_ponto: 'COCHO', categoria_ponto: 'COCHO' };
    const criado = (await c.req('POST', rota, { ...cocho, deposito_origem_id: depA.id })).json();
    assert.equal(criado.deposito_origem_id, depA.id);
    const antes = await prisma().pontoSuplementacao.count({ where: { cliente_id: c.clienteId } });
    for (const [id, motivo] of [[depB.id, 'deposito_de_outra_fazenda'], [alheio.id, 'deposito_inexistente'], [criado.id, 'deposito_inexistente']]) {
      recusadaPelaLigacao(await c.req('POST', rota, { ...cocho, deposito_origem_id: id }), motivo);
      recusadaPelaLigacao(await c.req('PATCH', `${rota}/${criado.id}`, { deposito_origem_id: id }), motivo);
    }
    const novoDep = { empresa_id: c.a, nome_ponto: 'DEP C', categoria_ponto: 'DEPOSITO', local_estoque_id: alheio.local_estoque_id };
    recusadaPelaLigacao(await c.req('POST', rota, novoDep), 'local_inexistente');
    recusadaPelaLigacao(await c.req('PATCH', `${rota}/${depA.id}`, { local_estoque_id: alheio.local_estoque_id }), 'local_inexistente');
    assert.equal(await prisma().pontoSuplementacao.count({ where: { cliente_id: c.clienteId } }), antes, 'nada gravado');
    // Vínculo antigo quebrado: o app reenvia o cadastro inteiro e a edição não pode travar.
    await prisma().pontoSuplementacao.update({ where: { id: criado.id }, data: { deposito_origem_id: 'sumiu' } });
    const edicao = await c.req('PATCH', `${rota}/${criado.id}`, { ...cocho, nome_ponto: 'COCHO 2', deposito_origem_id: 'sumiu' });
    assert.equal(edicao.statusCode, 200, edicao.body);
    assert.equal((await c.req('PATCH', `${rota}/${criado.id}`, { deposito_origem_id: null })).statusCode, 200);
  });

  test('E-10: o bebedouro só cita ponto do mapa desta fazenda', async () => {
    const c = await conta();
    const outro = await conta();
    const ponto = async (dono, empresaId) => (await dono.req('POST', '/pontos-referencia', { empresa_id: empresaId, nome: 'PONTO', tipo: 'Bebedouro' })).json().id;
    const [aqui, ali, alheio] = [await ponto(c, c.a), await ponto(c, c.b), await ponto(outro, outro.a)];
    const corpo = { empresa_id: c.a, nome: 'BEB', tipo: 'Concreto' };
    const criado = await c.req('POST', '/bebedouros', { ...corpo, ponto_referencia_id: aqui });
    assert.equal(criado.statusCode, 201, criado.body);
    for (const [id, motivo] of [[ali, 'ponto_de_outra_fazenda'], [alheio, 'ponto_inexistente']]) {
      recusadaPelaLigacao(await c.req('POST', '/bebedouros', { ...corpo, ponto_referencia_id: id }), motivo);
      recusadaPelaLigacao(await c.req('PATCH', `/bebedouros/${criado.json().id}`, { ponto_referencia_id: id }), motivo);
    }
  });

  test('a tarefa não cita cocho inexistente, de outro cliente nem de outra fazenda; o que ela já cita segue aceito', async () => {
    const c = await conta();
    const outro = await conta();
    const cocho = (quem, empresaId, nome) => prisma().pontoSuplementacao.create({ data: { cliente_id: quem.clienteId, empresa_id: empresaId, nome_ponto: nome, numero_ponto: randomUUID().slice(0, 8), categoria_ponto: 'COCHO' } });
    const [cochoA, cochoB, deFora] = [await cocho(c, c.a, 'COCHO A'), await cocho(c, c.b, 'COCHO B'), await cocho(outro, outro.a, 'COCHO')];
    const corpo = { empresa_id: c.a, titulo: 'T' };
    const errados = [['nao-existe', 'ponto_inexistente'], [deFora.id, 'ponto_inexistente'], [cochoB.id, 'ponto_de_outra_fazenda']];
    for (const [ponto, motivo] of errados) recusadaPelaLigacao(await c.req('POST', '/lancamentos-tarefa', { ...corpo, ponto_suplementacao_id: ponto }), motivo);
    assert.equal(await prisma().lancamentoTarefa.count({ where: { cliente_id: c.clienteId } }), 0, 'nada gravado');
    assert.equal((await c.req('POST', '/lancamentos-tarefa', { ...corpo, ponto_suplementacao_id: '' })).statusCode, 201, 'vazio segue aceito');
    const tarefa = await c.req('POST', '/lancamentos-tarefa', { ...corpo, ponto_suplementacao_id: cochoA.id });
    assert.equal(tarefa.statusCode, 201, tarefa.body);
    const id = tarefa.json().id;
    for (const [ponto, motivo] of errados) recusadaPelaLigacao(await c.req('PATCH', `/lancamentos-tarefa/${id}`, { ponto_suplementacao_id: ponto }), motivo);
    for (const antigo of [cochoB.id, 'cocho-apagado']) {
      await prisma().lancamentoTarefa.update({ where: { id }, data: { ponto_suplementacao_id: antigo } });
      const r = await c.req('PATCH', `/lancamentos-tarefa/${id}`, { ponto_suplementacao_id: antigo, titulo: `T ${antigo.length}` });
      assert.equal(r.statusCode, 200, r.body);
    }
  });
});

describe('D-PROD-702 — repetir a atividade sem produto, máquina nem mão de obra', () => {
  test('INT-03: o mesmo operation_id devolve a mesma atividade, avulsa e do planejamento; sem ele, o app antigo segue gravando', async () => {
    const c = await conta();
    const setorA = await c.setor(c.a, 'SETOR A');
    const pasto = await c.pasto(c.a, setorA.id, 'PASTO A');
    const grupo = await c.req('POST', '/grupos-atividade', { nome_grupo: 'SOLO' });
    const tipo = await c.req('POST', '/tipos-atividade', { nome: 'ROÇADA', grupo_atividade_id: grupo.json().id, vale_para: 'AMBOS', medido_em: 'HA' });
    assert.equal(tipo.statusCode, 201, tipo.body);
    const total = () => prisma().apontamentoAtividade.count({ where: { cliente_id: c.clienteId } });

    const avulsa = { empresa_id: c.a, area_id: pasto.id, tipo_atividade_id: tipo.json().id, data: '2027-06-10', quantidade: 4 };
    const codigo = randomUUID();
    const [um, dois] = [await c.req('POST', '/processos-area/avulsos', { ...avulsa, operation_id: codigo }), await c.req('POST', '/processos-area/avulsos', { ...avulsa, operation_id: codigo })];
    assert.equal(um.statusCode < 300 && dois.statusCode < 300, true, `${um.body} ${dois.body}`);
    assert.equal(dois.json().id, um.json().id);
    assert.equal(await total(), 1);

    const modelo = await c.req('POST', '/modelos-processo', { nome: 'MODELO', vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: tipo.json().id, dias_apos_anterior: 0 }] });
    assert.equal(modelo.statusCode, 201, modelo.body);
    const processo = await c.req('POST', '/processos-area', { modelo_processo_id: modelo.json().id, area_ids: [pasto.id], data_inicio: '2027-06-01' });
    assert.equal(processo.statusCode, 201, processo.body);
    const p = await prisma().processoArea.findFirst({ where: { cliente_id: c.clienteId }, include: { etapas: true } });
    const rota = `/processos-area/${p.id}/etapas/${p.etapas[0].id}/apontamentos`;
    const etapa = { data: '2027-06-10', quantidade: 3, operation_id: randomUUID() };
    for (let i = 0; i < 2; i += 1) {
      const r = await c.req('POST', rota, etapa);
      assert.ok(r.statusCode < 300, r.body);
    }
    assert.equal(await total(), 2);

    const antigo = await c.req('POST', '/processos-area/avulsos', avulsa);
    assert.ok(antigo.statusCode < 300, antigo.body);
    assert.equal(await total(), 3);
  });
});
