/**
 * D-PROD-874 — planejamentos em páginas (`GET /processos-area/pagina`) e lotes por nota pelo que mudou
 * (`GET /estoque-lotes-nota/mudancas`), contra PostgreSQL real e HTTP autenticado.
 *
 * PG-01 as páginas na ordem da lista, juntas, são a lista inteira de sempre: as mesmas linhas, completas, na mesma ordem
 * PG-02 na ordem da grade: a área em ordem de gente ("PASTO 2" antes de "PASTO 10"), sem repetir nem pular
 * PG-03 busca e filtros valem para o conjunto inteiro, com os totais certos, em qualquer página
 * PG-04 o atraso é o mesmo da lista inteira
 * PG-05 o resumo da primeira página é da fazenda inteira, com qualquer filtro
 * PG-06 sem "ver custos", nem o valor nem o aviso de que há custo
 * PG-07 a resposta para antes do tamanho máximo e o cursor continua dali
 * PG-08 a linha do cursor mudou de situação ou foi excluída no meio: nada se perde
 * PG-09 outro cliente e outra fazenda nunca aparecem; sem login 401; pedido errado 400
 * PG-10 a lista inteira com mais lançamentos do que cabe numa consulta só
 * LN-01 lotes: as páginas trazem todos, iguais aos da lista, com o esgotado
 * LN-02 depois, só o que mudou; a baixa do estoque aparece
 * LN-03 conferência dos ids; outro cliente nunca aparece; a lista de sempre continua inteira
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, garantirEmpresaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { listarPagina } from '../src/modules/processosArea/processoAreaService.js';
import { PROCESSOS_POR_BLOCO } from '../src/modules/processosArea/processoAreaRepository.js';
import { comRelogioDeTeste } from '../src/modules/rebanhoLedger/rebanhoLedgerTempo.js';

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

const HOJE = '2027-03-01T12:00:00.000Z';
const noDia = (/** @type {string} */ dia) => new Date(`${dia}T00:00:00.000Z`);

/** Uma fazenda com `n` planejamentos de vários tipos (abertos com e sem atraso, concluídos, cancelados). */
const fazenda = async (n, { lancamentos = 1 } = {}) => {
  const conta = await criarTenant();
  const { corpo } = await autenticarNoApp(app, conta.credenciais);
  const c = conta.cliente.id;
  const empresa = `emp-${randomUUID().slice(0, 12)}`;
  await garantirEmpresaDeTeste(prisma(), c, empresa);
  const chamar = (/** @type {string} */ token) => (/** @type {string} */ method, /** @type {string} */ url, /** @type {any} */ payload) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const req = chamar(corpo.token);
  const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Solo' });
  const tipo = (await req('POST', '/tipos-atividade', { nome: 'Roçada', grupo_atividade_id: g.json().id, vale_para: 'AMBOS' })).json();
  const modelos = [];
  for (const nome of ['REFORMA', 'ADUBAÇÃO']) modelos.push((await req('POST', '/modelos-processo', { nome, vale_para: 'AMBOS', etapas: [{ tipo_atividade_id: tipo.id }] })).json());
  const setores = [];
  for (const nome of ['RETIRO', 'SEDE']) setores.push(await prisma().setor.create({ data: { cliente_id: c, empresa_id: empresa, numero_setor: `ST-${randomUUID().slice(0, 8)}`, nome } }));
  for (let i = 1; i <= n; i += 1) {
    const setor = setores[i % 2];
    const modelo = modelos[i % 3 === 0 ? 1 : 0];
    const situacao = i % 5 === 0 ? 'CANCELADO' : i % 2 === 0 ? 'CONCLUIDO' : 'ABERTO';
    const area = await prisma().areaPastagem.create({
      data: { cliente_id: c, empresa_id: empresa, setor_id: setor.id, setor_nome: setor.nome, numero_area: `PT-${randomUUID().slice(0, 8)}`, nome: `PASTO ${i}`, tamanho_hectares: 20, tipo_cultura: 'Pastagem', ativo: true },
    });
    await prisma().processoArea.create({
      data: {
        cliente_id: c, empresa_id: empresa, area_id: area.id, area_nome: area.nome, modelo_processo_id: modelo.id, modelo_processo_nome: modelo.nome,
        // Várias áreas começam no mesmo dia (o desempate da ordem); parte começa depois de hoje (sem atraso).
        data_inicio: noDia(`2027-0${1 + (i % 4)}-15`), area_trabalhada_ha: 10, situacao, observacao: i % 7 === 0 ? 'Chuva Forte' : null,
        ...(situacao === 'CANCELADO' ? { motivo_cancelamento: 'CHUVA' } : {}),
        etapas: {
          create: [{
            cliente: { connect: { id: c } }, tipoAtividade: { connect: { cliente_id_id: { cliente_id: c, id: tipo.id } } }, tipo_atividade_nome: 'Roçada', ordem: 1, dias_apos_anterior: 0,
            situacao: situacao === 'CONCLUIDO' ? 'FEITA' : 'PENDENTE', ...(situacao === 'CONCLUIDO' ? { data_conclusao: noDia('2027-02-01') } : {}),
          }],
        },
      },
      select: { id: true },
    });
  }
  const etapas = await prisma().processoAreaEtapa.findMany({ where: { cliente_id: c }, select: { id: true } });
  await prisma().apontamentoAtividade.createMany({
    data: etapas.flatMap((e) => Array.from({ length: lancamentos }, (_, k) => ({
      cliente_id: c, empresa_id: empresa, processo_area_etapa_id: e.id, data: noDia('2027-02-01'), quantidade: k + 1, medido_em: 'HA', concluiu_etapa: false, usuario_id: conta.usuario.id, usuario_nome: 'Op',
    }))),
  });
  const pagina = async (/** @type {Record<string, any>} */ filtros = {}) => {
    const r = await req('GET', `/processos-area/pagina?${new URLSearchParams({ empresa_id: empresa, ...filtros })}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  /** Todas as páginas, com o tamanho pedido. */
  const todas = async (/** @type {Record<string, any>} */ filtros = {}) => {
    /** @type {any[]} */
    const paginas = [];
    let cursor = null;
    do {
      const p = await pagina({ ...filtros, ...(cursor ? { cursor } : {}) });
      paginas.push(p);
      cursor = p.next_cursor;
      assert.equal(p.has_more, cursor !== null);
    } while (cursor);
    return { paginas, itens: paginas.flatMap((p) => p.items) };
  };
  const inteira = async () => {
    const r = await req('GET', `/processos-area?empresa_id=${empresa}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  return { ...conta, c, empresa, req, chamar, pagina, todas, inteira, modelos, setores };
};

const ids = (/** @type {any[]} */ l) => l.map((p) => p.id);
const emHoje = (/** @type {() => Promise<void>} */ fn) => comRelogioDeTeste(HOJE, fn);

describe('D-PROD-874 — planejamentos em páginas', () => {
  test('PG-01 as páginas juntas são a lista inteira, completas e na mesma ordem', () => emHoje(async () => {
    const f = await fazenda(23, { lancamentos: 2 });
    const lista = await f.inteira();
    assert.equal(lista.length, 23);
    const { paginas, itens } = await f.todas({ ordem: 'lista', limit: 5 });
    assert.deepEqual(paginas.map((p) => p.items.length), [5, 5, 5, 5, 3]);
    assert.deepEqual(itens, lista);
    assert.deepEqual(itens[0].etapas[0].apontamentos.map((a) => a.quantidade), [1, 2]);
  }));

  test('PG-02 na ordem da grade: PASTO 2 antes de PASTO 10, sem repetir nem pular', () => emHoje(async () => {
    const f = await fazenda(12);
    const { itens, paginas } = await f.todas({ limit: 5 });
    assert.deepEqual(itens.map((p) => p.area_nome), Array.from({ length: 12 }, (_, i) => `PASTO ${i + 1}`));
    assert.ok(paginas.every((p) => p.total === 12));
  }));

  test('PG-03 busca e filtros valem para o conjunto inteiro, com os totais certos', () => emHoje(async () => {
    const f = await fazenda(30);
    const lista = await f.inteira();
    const texto = (p) => [p.area_nome, p.setor_nome, p.modelo_processo_nome, p.observacao].filter(Boolean).join(' ').toLowerCase();
    const casos = [
      {}, { situacao: 'ABERTO' }, { situacao: 'CANCELADO' }, { modelo: f.modelos[1].id }, { setor: f.setores[0].id },
      { situacao: 'CONCLUIDO', setor: f.setores[1].id, modelo: f.modelos[0].id },
      { q: 'chuva' }, { q: '  PASTO 2 ' }, { q: 'sede reforma' }, { situacao: 'ABERTO', q: 'adubação' }, { q: 'não existe' },
    ];
    for (const caso of casos) {
      const nosFiltros = lista.filter((p) => (!caso.situacao || p.situacao === caso.situacao) && (!caso.modelo || p.modelo_processo_id === caso.modelo) && (!caso.setor || p.setor_id === caso.setor));
      const esperadas = nosFiltros.filter((p) => !caso.q || texto(p).includes(caso.q.trim().toLowerCase()));
      const { itens, paginas } = await f.todas({ ...caso, limit: 4 });
      assert.deepEqual(ids(itens).sort(), ids(esperadas).sort(), JSON.stringify(caso));
      for (const p of paginas) assert.deepEqual([p.total, p.total_sem_busca], [esperadas.length, nosFiltros.length], JSON.stringify(caso));
    }
  }));

  test('PG-04 o atraso é o mesmo da lista inteira', () => emHoje(async () => {
    const f = await fazenda(20);
    const atrasadas = (await f.inteira()).filter((p) => p.atraso_dias > 0);
    assert.ok(atrasadas.length > 0 && atrasadas.length < 20);
    assert.ok(atrasadas.every((p) => p.situacao === 'ABERTO'));
    const { itens } = await f.todas({ atraso: 'ATRASADOS', limit: 3 });
    assert.deepEqual(ids(itens).sort(), ids(atrasadas).sort());
    assert.ok(itens.every((p) => p.atraso_dias > 0));
    assert.equal((await f.pagina({ atraso: 'ATRASADOS', situacao: 'CONCLUIDO' })).total, 0);
  }));

  test('PG-05 o resumo é da fazenda inteira e só vem na primeira página', () => emHoje(async () => {
    const f = await fazenda(12);
    const lista = await f.inteira();
    const p1 = await f.pagina({ situacao: 'CANCELADO', limit: 1 });
    assert.deepEqual(p1.resumo.modelos.map((m) => m.nome).sort(), ['ADUBAÇÃO', 'REFORMA']);
    assert.deepEqual(p1.resumo.setores.map((s) => s.id).sort(), f.setores.map((s) => s.id).sort());
    assert.deepEqual([...p1.resumo.areas_com_aberto].sort(), lista.filter((p) => p.situacao === 'ABERTO').map((p) => p.area_id).sort());
    assert.equal(p1.resumo.custo, true);
    assert.equal('resumo' in (await f.pagina({ situacao: 'CANCELADO', limit: 1, cursor: p1.next_cursor })), false);
  }));

  test('PG-06 sem "ver custos", nem o valor nem o aviso de que há custo', () => emHoje(async () => {
    const f = await fazenda(2);
    const hash = (await prisma().usuario.findUnique({ where: { id: f.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: f.c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    await prisma().permissao.create({ data: { cliente_id: f.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-processos', visualizar: true }] } });
    const { corpo } = await autenticarNoApp(app, { login, senha: f.credenciais.senha });
    const r = await f.chamar(corpo.token)('GET', `/processos-area/pagina?empresa_id=${f.empresa}`);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().items.length, 2);
    assert.equal(/"custo"|"valor_total"|"custo_unitario"/.test(r.body), false);
    assert.equal(/"custo"/.test(JSON.stringify(await f.pagina())), true);
  }));

  test('PG-07 a resposta para antes do tamanho máximo e o cursor continua dali', () => emHoje(async () => {
    const f = await fazenda(9);
    const contexto = { auth: { clienteId: f.c, usuarioId: f.usuario.id, sessaoId: 's', papelTenant: 'administrador' } };
    const umaLinha = Buffer.byteLength(JSON.stringify((await f.pagina({ limit: 1 })).items[0]));
    /** @type {any[]} */
    const vistos = [];
    let cursor;
    do {
      const p = await listarPagina(/** @type {any} */ (contexto), { empresa_id: f.empresa, limit: 9, cursor }, { bytes: Math.floor(umaLinha * 2.5) });
      assert.ok(p.items.length >= 1 && p.items.length <= 3, String(p.items.length));
      assert.equal(p.total, 9);
      vistos.push(...p.items);
      cursor = p.next_cursor ?? undefined;
    } while (cursor);
    assert.equal(new Set(ids(vistos)).size, 9);
    // Uma linha maior que o limite ainda sai, sozinha.
    assert.equal((await listarPagina(/** @type {any} */ (contexto), { empresa_id: f.empresa }, { bytes: 1 })).items.length, 1);
  }));

  test('PG-08 a linha do cursor saiu do filtro ou foi excluída no meio: nada se perde', () => emHoje(async () => {
    const f = await fazenda(20);
    const abertas = (await f.todas({ situacao: 'ABERTO' })).itens;
    const p1 = await f.pagina({ situacao: 'ABERTO', limit: 3 });
    const ultima = p1.items[2];
    await prisma().processoArea.update({ where: { id: ultima.id }, data: { situacao: 'CANCELADO' } });
    const p2 = await f.pagina({ situacao: 'ABERTO', limit: 100, cursor: p1.next_cursor });
    assert.deepEqual(ids(p2.items), ids(abertas.slice(3)));
    await prisma().apontamentoAtividade.deleteMany({ where: { cliente_id: f.c } });
    await prisma().processoArea.delete({ where: { id: ultima.id } });
    assert.deepEqual(ids((await f.pagina({ situacao: 'ABERTO', limit: 100, cursor: p1.next_cursor })).items), ids(abertas.slice(3)));
    const lista = await f.inteira();
    const l1 = await f.pagina({ ordem: 'lista', limit: 5 });
    await prisma().processoArea.delete({ where: { id: l1.items[4].id } });
    assert.deepEqual(ids((await f.pagina({ ordem: 'lista', limit: 100, cursor: l1.next_cursor })).items), ids(lista.slice(5)));
  }));

  test('PG-09 outro cliente e outra fazenda nunca aparecem; pedido errado é recusado', () => emHoje(async () => {
    const a = await fazenda(3);
    const b = await fazenda(2);
    const r = await a.req('GET', `/processos-area/pagina?empresa_id=${b.empresa}`);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual([r.json().items, r.json().total, r.json().resumo.areas_com_aberto], [[], 0, []]);
    assert.equal((await a.pagina()).total, 3);
    assert.equal((await app.inject({ method: 'GET', url: `/processos-area/pagina?empresa_id=${a.empresa}` })).statusCode, 401);
    for (const errado of ['', `?empresa_id=${a.empresa}&situacao=X`, `?empresa_id=${a.empresa}&limit=0`, `?empresa_id=${a.empresa}&limit=501`, `?empresa_id=${a.empresa}&cursor=lixo`, `?empresa_id=${a.empresa}&outro=1`]) {
      assert.equal((await a.req('GET', `/processos-area/pagina${errado}`)).statusCode, 400, errado);
    }
  }));

  test('PG-10 a lista inteira passa de um bloco sem perder lançamento', () => emHoje(async () => {
    const n = PROCESSOS_POR_BLOCO + 5;
    const f = await fazenda(n, { lancamentos: 3 });
    const lista = await f.inteira();
    assert.equal(lista.length, n);
    assert.ok(lista.every((p) => p.etapas[0].apontamentos.length === 3 && p.etapas[0].feito_total === 6));
    assert.deepEqual(lista.map((p) => p.data_inicio), lista.map((p) => p.data_inicio).sort().reverse());
  }));
});

describe('D-PROD-874 — lotes por nota pelo que mudou', () => {
  const deposito = async () => {
    const conta = await criarTenant();
    const { corpo } = await autenticarNoApp(app, conta.credenciais);
    const req = (/** @type {string} */ method, /** @type {string} */ url, /** @type {any} */ payload) =>
      app.inject({ method, url, headers: { authorization: `Bearer ${corpo.token}` }, ...(payload === undefined ? {} : { payload }) });
    const empresa = `emp-${randomUUID().slice(0, 12)}`;
    await garantirEmpresaDeTeste(prisma(), conta.cliente.id, empresa);
    const local = (await req('POST', '/locais-estoque', { nome: 'DEPOSITO A', ativo: true })).json();
    const produto = (await req('POST', '/produtos', { empresa_id: empresa, nome_produto: 'SAL MINERAL', unidade_principal_estoque: 'KG', ativo: true })).json();
    const lote = (/** @type {any} */ extra = {}) =>
      prisma().estoqueLoteNota.create({
        data: {
          cliente_id: conta.cliente.id, empresa_id: empresa, produto_id: produto.id, produto_nome: 'SAL MINERAL', local_estoque_id: local.id, local_estoque_nome: 'DEPOSITO A',
          numero_documento: 'NF-1', data_documento: noDia('2027-01-15'), custo_unitario: '2.5', quantidade_entrada: '100', quantidade_disponivel: '100', status: 'Disponivel', ...extra,
        },
      });
    return { ...conta, req, empresa, local, produto, lote };
  };
  const envelhecer = (/** @type {string} */ cliente) => prisma().$executeRaw`UPDATE "EstoqueLoteNota" SET "updatedAt" = now() - interval '1 hour' WHERE cliente_id = ${cliente}`;
  const mudancas = async (/** @type {any} */ d, busca = '') => {
    const r = await d.req('GET', `/estoque-lotes-nota/mudancas${busca}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };

  test('LN-01 as páginas trazem todos os lotes, iguais aos da lista, com o esgotado', async () => {
    const d = await deposito();
    for (let i = 0; i < 4; i += 1) await d.lote({ numero_documento: `NF-${i}` });
    await d.lote({ quantidade_disponivel: '0', status: 'Esgotado' });
    const lista = (await d.req('GET', '/estoque-lotes-nota')).json();
    assert.equal(lista.length, 5);
    const p1 = await mudancas(d, '?limite=2');
    const p2 = await mudancas(d, `?limite=2&cursor=${p1.proximo}`);
    const p3 = await mudancas(d, `?limite=2&cursor=${p2.proximo}`);
    assert.equal(p3.proximo, null);
    const porId = (/** @type {any[]} */ l) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
    assert.deepEqual(porId([...p1.itens, ...p2.itens, ...p3.itens]), porId(lista));
  });

  test('LN-02 depois, só o que mudou; a baixa do estoque aparece', async () => {
    const d = await deposito();
    const a = await d.lote({ data_documento: noDia('2027-01-01') });
    await d.lote({ data_documento: noDia('2027-02-01') });
    await prisma().produto.update({ where: { cliente_id_id: { cliente_id: d.cliente.id, id: d.produto.id } }, data: { estoque_atual: '200' } });
    await envelhecer(d.cliente.id);
    const { agora } = await mudancas(d);
    assert.deepEqual((await mudancas(d, `?desde=${encodeURIComponent(agora)}`)).itens, []);
    const saida = await d.req('POST', '/movimentacoes-estoque/comandos/saida-suplementacao', { operation_id: randomUUID(), empresa_id: d.empresa, produto_id: d.produto.id, local_origem_id: d.local.id, quantidade: 100 });
    assert.equal(saida.statusCode, 201, saida.body);
    const { itens, excluidos } = await mudancas(d, `?desde=${encodeURIComponent(agora)}`);
    assert.deepEqual(ids(itens), [a.id], 'saiu do lote mais antigo, e só ele volta');
    assert.equal(Number(itens[0].quantidade_disponivel), 0);
    assert.deepEqual(excluidos, [], 'o esgotado continua na lista');
  });

  test('LN-03 conferência dos ids; outro cliente nunca aparece; a lista de sempre continua inteira', async () => {
    const d = await deposito();
    const outro = await deposito();
    const meu = await d.lote();
    const dele = await outro.lote();
    assert.deepEqual(ids((await mudancas(d)).itens), [meu.id]);
    const r = await d.req('POST', '/estoque-lotes-nota/mudancas/conferir', { ids: [meu.id, dele.id, 'sumiu'] });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json().ausentes.sort(), [dele.id, 'sumiu'].sort());
    assert.deepEqual(ids((await d.req('GET', '/estoque-lotes-nota')).json()), [meu.id]);
    assert.equal((await d.req('GET', `/estoque-lotes-nota/${meu.id}`)).json().id, meu.id);
    assert.equal((await app.inject({ method: 'GET', url: '/estoque-lotes-nota/mudancas' })).statusCode, 401);
  });
});
