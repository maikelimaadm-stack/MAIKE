/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — a LEITURA `GET /rebanho/posicoes` no modelo novo (WP-D).
 *
 * A fazenda do modelo novo é montada direto no banco (posições de grupo `["pc",…`, eventos e partidas com
 * `origem_id`), sem depender dos comandos do modelo novo. Confere:
 *  - a forma da resposta (`modelo`, itens com os campos de hoje, `lote_entrada_id`/`origem`/`numero_lote` nulos,
 *    `linhagem` vazia, `nome` calculado com o nome atual da área);
 *  - `origens[]` (saldo > 0 por origem, ordem de desempate do proporcional, rótulo, origem NASCIMENTO incluída);
 *  - `data_entrada` = início da ocupação contínua (inclusive 0 → >0 → 0 → >0) e `sistema_produtivo` da maior origem;
 *  - `incluir_vazias`, posições antigas fora da lista, partidas inativas fora da conta;
 *  - etapa 3B-1 (D-PROD-410): a ativação nasce no modelo novo;
 *    (etapa 3B-2) o banco recusa outro modelo; as leituras seguem pelo modelo novo.
 * PostgreSQL real, HTTP autenticado, dados sintéticos.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, ativacaoJaFeita } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFalhaInjetadaLedger } from '../src/modules/rebanhoLedger/rebanhoLedgerService.js';
import { carregarProjetorDaEmpresa } from '../src/modules/rebanhoLedger/pesoProjetado.js';
import { chaveDoGrupo } from '../src/modules/rebanhoLedger/rebanhoLedgerGrupo.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from '../src/modules/rebanhoLedger/rebanhoLedgerTempo.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const NODE_ENV_ORIGINAL = process.env.NODE_ENV;
before(async () => {
  process.env.NODE_ENV = 'test';
  app = await criarApp();
  await app.ready();
});
after(async () => {
  definirFalhaInjetadaLedger(null);
  process.env.NODE_ENV = NODE_ENV_ORIGINAL;
  await limparBanco(); // não deixa rastreio da migração para os próximos arquivos
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparDoLedger();
  await limparBanco();
});
/** As tabelas do ledger têm FK para Cliente/Empresa/Área/Lote: saem antes da limpeza padrão. */
const limparDoLedger = async () => {
  const p = prisma();
  await p.pesoRebanho.deleteMany({});
  await p.lancamentoTarefa.updateMany({ where: { posicao_id: { not: null } }, data: { posicao_id: null } });
  await p.partidaRebanho.deleteMany({});
  await p.eventoRebanho.deleteMany({});
  await p.posicaoRebanho.deleteMany({});
  await p.rebanhoLedgerAtivacao.deleteMany({});
};

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const opId = () => `op-${randomUUID()}`;
const dia = (s) => new Date(`${s}T00:00:00.000Z`);

const base = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n, nome) =>
    p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  return { cliente: adm.cliente, tok, empresa, setor, A: await area(1, 'PASTO A'), B: await area(2, 'PASTO B') };
};

// ─── Fazenda do modelo novo, montada no banco ──────────────────────────────

/** Cenário do modelo `pasto_categoria` com três origens (compra, saldo inicial, nascimento) e três grupos. */
const cenarioModeloNovo = async () => {
  const c = await base();
  const p = prisma();
  const cid = c.cliente.id;
  const eid = c.empresa.id;
  // Etapa 3C (D-PROD-413): a fazenda de teste já nasce com a ativação; esta é a ativação própria do cenário.
  await p.rebanhoLedgerAtivacao.deleteMany({ where: { cliente_id: cid, empresa_id: eid } });
  await p.rebanhoLedgerAtivacao.create({
    data: { cliente_id: cid, empresa_id: eid, data_corte: dia('2026-09-01'), modo: 'entradas', modelo: 'pasto_categoria', modelo_ativado_em: new Date() },
  });
  const origem = (numero, campos) => p.entradaAnimais.create({
    data: { cliente_id: cid, empresa_id: eid, numero_entrada: numero, ...campos },
  });
  const L1 = await origem('7', { tipo: 'Compra', fornecedor_nome: 'Fazenda Boa Vista', data_entrada: dia('2026-10-05'), sistema_produtivo: 'Pasto' });
  const L2 = await origem('3', { tipo: 'Saldo inicial', cidade_origem: 'Goiânia', estado_origem: 'GO', data_entrada: dia('2026-09-01'), sistema_produtivo: 'Confinamento' });
  const N = await origem('9', { tipo: 'NASCIMENTO', origem: 'NASCIMENTO', data_entrada: dia('2026-11-10') });

  const grupo = (area, molde, { qtd, peso = null, nome = 'nome gravado antigo' }) => p.posicaoRebanho.create({
    data: {
      cliente_id: cid, empresa_id: eid, area_id: area.id, chave_identidade: chaveDoGrupo(molde), nome,
      categoria: molde.categoria, sexo: molde.sexo ?? null, categoria_manejo_id: null, categoria_manejo_nome: null, quantidade_cabecas: qtd, peso_medio_kg: peso,
      identificador_sigla: molde.identificador_sigla ?? null, identificador_nome: molde.identificador_nome ?? null, identificador_cor: molde.identificador_cor ?? null,
      identificador_desde: molde.identificador_sigla ? dia('2026-10-05') : null,
    },
  });
  // G1 (PASTO A, Boi, AZ): 30 de L1 e 50 de L2 em 05/10, +5 de nascimento em 10/11, −10 de L1 em 20/11 → 20/50/5.
  const G1 = await grupo(c.A, { categoria: 'Boi', sexo: 'Macho', identificador_sigla: 'AZ', identificador_cor: '#0000ff' }, { qtd: 75, peso: 400 });
  // G2 (PASTO B, Vaca): 10 de L1 em 01/10, sai tudo em 10/10, volta 4 de L2 em 01/11 e 6 de L1 em 03/11 → ocupação desde 01/11.
  const G2 = await grupo(c.B, { categoria: 'Vaca', sexo: 'Fêmea' }, { qtd: 10 });
  // G3 (PASTO A, Novilha): entrou e saiu — vazio.
  const G3 = await grupo(c.A, { categoria: 'Novilha', sexo: 'Fêmea' }, { qtd: 0 });
  // Posição ANTIGA (chave por origem) com cabeças: numa fazenda do modelo novo nunca aparece na lista.
  const antiga = await p.posicaoRebanho.create({
    data: { cliente_id: cid, empresa_id: eid, area_id: c.B.id, chave_identidade: JSON.stringify([L1.id, 'BOI', 'MACHO', null]), nome: 'antiga', quantidade_cabecas: 12, categoria: 'Boi' },
  });

  const evento = (tipo, d) => p.eventoRebanho.create({ data: { cliente_id: cid, empresa_id: eid, tipo, data_operacional: dia(d), operation_id: opId(), dados: { modelo: 'pasto_categoria' } } });
  const partida = async (ev, posicao, origemId, delta, ativa = true) => p.partidaRebanho.create({
    data: { cliente_id: cid, empresa_id: eid, evento_id: ev.id, posicao_id: posicao.id, origem_id: origemId, data_operacional: ev.data_operacional, delta, ativa },
  });
  const e1 = await evento('ENTRADA', '2026-10-05');
  await partida(e1, G1, L1.id, 30);
  await partida(e1, G1, L2.id, 50);
  await p.pesoRebanho.create({ data: { cliente_id: cid, empresa_id: eid, evento_id: e1.id, posicao_id: G1.id, data_operacional: e1.data_operacional, peso_medio_kg: 400, medido: true } });
  const e2 = await evento('NASCIMENTO', '2026-11-10');
  await partida(e2, G1, N.id, 5);
  const e3 = await evento('MORTE', '2026-11-20');
  await partida(e3, G1, L1.id, -10);
  // Partida cancelada (inativa): não entra em saldo, origens nem ocupação.
  const e4 = await evento('ENTRADA', '2026-08-01');
  await partida(e4, G1, L1.id, 100, false);

  const f1 = await evento('ENTRADA', '2026-10-01');
  await partida(f1, G2, L1.id, 10);
  const f2 = await evento('TRANSFERENCIA', '2026-10-10');
  await partida(f2, G2, L1.id, -10);
  const f3 = await evento('TRANSFERENCIA', '2026-11-01');
  await partida(f3, G2, L2.id, 4);
  const f4 = await evento('TRANSFERENCIA', '2026-11-03');
  await partida(f4, G2, L1.id, 6);

  const g1 = await evento('ENTRADA', '2026-10-02');
  await partida(g1, G3, L2.id, 5);
  const g2 = await evento('TRANSFERENCIA', '2026-10-03');
  await partida(g2, G3, L2.id, -5);

  return { ...c, L1, L2, N, G1, G2, G3, antiga };
};

const listar = async (c, extra = '') => {
  const r = await req('GET', `/rebanho/posicoes?empresa_id=${c.empresa.id}${extra}`, c.tok);
  assert.equal(r.statusCode, 200, r.body);
  return r.json();
};

/** Os campos de hoje (`comoPosicaoPublica` + `projecao_peso`) — o item do modelo novo tem todos eles. */
const CAMPOS_DE_HOJE = [
  'id', 'posicao_id', '__posicao', 'empresa_id', 'lote_entrada_id', 'origem', 'linhagem', 'nome', 'numero_lote', 'quantidade_cabecas',
  'area_atual_id', 'area_atual_nome', 'categoria', 'categoria_manejo_id', 'categoria_manejo_nome', 'sexo', 'peso_medio_kg', 'status',
  'identificador_nome', 'identificador_sigla', 'identificador_cor', 'sistema_produtivo', 'data_entrada', 'updated_date', 'created_date', 'projecao_peso',
];

describe('etapa 3A — GET /rebanho/posicoes no modelo pasto × categoria', () => {
  test('LN1: forma da resposta, nome calculado, origens[], data_entrada, sistema_produtivo e ordem', async () => {
    const c = await cenarioModeloNovo();
    const r = await listar(c);
    assert.deepEqual([r.ativo, r.modo, r.data_corte, r.modelo], [true, 'entradas', '2026-09-01', 'pasto_categoria']);
    assert.deepEqual(r.itens.map((i) => i.id).sort(), [c.G1.id, c.G2.id].sort(), 'só grupos com cabeças; posição antiga e grupo vazio fora');

    // Ordem: área → categoria → identificador.
    const ordemAreas = [c.A.id, c.B.id].sort();
    assert.deepEqual(r.itens.map((i) => i.area_atual_id), ordemAreas);

    const g1 = r.itens.find((i) => i.id === c.G1.id);
    for (const campo of CAMPOS_DE_HOJE) assert.ok(Object.hasOwn(g1, campo), `campo de hoje presente: ${campo}`);
    assert.deepEqual(
      [g1.posicao_id, g1.__posicao, g1.empresa_id, g1.lote_entrada_id, g1.origem, g1.linhagem, g1.numero_lote],
      [c.G1.id, true, c.empresa.id, null, null, [], null],
    );
    assert.deepEqual(
      [g1.nome, g1.quantidade_cabecas, g1.area_atual_nome, g1.categoria, g1.sexo, g1.peso_medio_kg, g1.status, g1.identificador_sigla, g1.identificador_cor, g1.identificador_desde],
      ['PASTO A · Boi · AZ', 75, 'PASTO A', 'Boi', 'Macho', 400, 'Ativo', 'AZ', '#0000ff', '2026-10-05'],
    );
    assert.equal(g1.data_entrada, '2026-10-05', 'ocupação contínua desde a primeira entrada (a partida inativa de 01/08 não conta)');
    assert.equal(g1.sistema_produtivo, 'Confinamento', 'da origem com mais cabeças (L2, 50)');
    assert.deepEqual(g1.origens, [
      { origem_id: c.L2.id, cabecas: 50, numero_entrada: '3', tipo: 'Saldo inicial', data_entrada: '2026-09-01', rotulo: 'Saldo inicial · Goiânia/GO · 01/09/2026' },
      { origem_id: c.L1.id, cabecas: 20, numero_entrada: '7', tipo: 'Compra', data_entrada: '2026-10-05', rotulo: 'Compra · Fazenda Boa Vista · 05/10/2026' },
      { origem_id: c.N.id, cabecas: 5, numero_entrada: '9', tipo: 'NASCIMENTO', data_entrada: '2026-11-10', rotulo: 'Nascimento · Nº 9 · 10/11/2026' },
    ]);
    assert.equal(g1.origens.reduce((t, o) => t + o.cabecas, 0), g1.quantidade_cabecas, 'origens fecham com a quantidade');

    // projecao_peso: o MESMO projetor de hoje.
    const empresa = await prisma().empresa.findFirst({ where: { id: c.empresa.id } });
    const hoje = diaNoFuso(agoraDoServidor(), normalizarFusoIana(empresa.fuso_horario));
    const projetor = await carregarProjetorDaEmpresa(prisma(), c.cliente.id, c.empresa.id);
    assert.deepEqual(g1.projecao_peso, JSON.parse(JSON.stringify(projetor.resumo(c.G1.id, hoje))));

    const g2 = r.itens.find((i) => i.id === c.G2.id);
    assert.equal(g2.nome, 'PASTO B · Vaca', 'sem identificador');
    assert.equal(g2.data_entrada, '2026-11-01', '0 → >0 → 0 → >0: vale a última virada de 0 para > 0');
    assert.equal(g2.sistema_produtivo, 'Pasto', 'L1 tem 6 de 10');
    assert.deepEqual(g2.origens.map((o) => [o.origem_id, o.cabecas]), [[c.L2.id, 4], [c.L1.id, 6]], 'ordem de desempate (entrada mais antiga primeiro), não por cabeças');
    assert.equal(g2.identificador_sigla, null);
    // Etapa 4: cada item leva a marca do modelo (o app perde a do topo) e `identificador_desde` (ou null).
    assert.ok(r.itens.every((i) => i.modelo === 'pasto_categoria'), 'modelo em cada item');
    assert.equal(g2.identificador_desde, null);
  });

  test('LN2: nome acompanha o nome ATUAL da área; incluir_vazias traz o grupo vazio (sem origens, sem data de entrada), nunca a posição antiga', async () => {
    const c = await cenarioModeloNovo();
    await prisma().areaPastagem.update({ where: { id: c.A.id }, data: { nome: 'PASTO NOVO' } });
    const r = await listar(c, '&incluir_vazias=true');
    assert.deepEqual(r.itens.map((i) => i.id).sort(), [c.G1.id, c.G2.id, c.G3.id].sort());
    assert.ok(!r.itens.some((i) => i.id === c.antiga.id));
    const g1 = r.itens.find((i) => i.id === c.G1.id);
    assert.equal(g1.nome, 'PASTO NOVO · Boi · AZ');
    const g3 = r.itens.find((i) => i.id === c.G3.id);
    assert.deepEqual([g3.quantidade_cabecas, g3.status, g3.origens, g3.data_entrada, g3.sistema_produtivo, g3.nome], [0, 'Inativo', [], null, null, 'PASTO NOVO · Novilha']);
    // Na área A: Boi antes de Novilha (categoria).
    const naA = r.itens.filter((i) => i.area_atual_id === c.A.id).map((i) => i.categoria);
    assert.deepEqual(naA, ['Boi', 'Novilha']);
  });

  test('LN3: na mesma área e categoria, a ordem segue o identificador; mesmo dia com saída e volta não quebra a ocupação', async () => {
    const c = await cenarioModeloNovo();
    const p = prisma();
    const cid = c.cliente.id;
    const eid = c.empresa.id;
    const mk = (sigla, qtd) => p.posicaoRebanho.create({
      data: { cliente_id: cid, empresa_id: eid, area_id: c.B.id, chave_identidade: chaveDoGrupo({ categoria: 'Vaca', sexo: 'Fêmea', identificador_sigla: sigla }), nome: 'x', categoria: 'Vaca', sexo: 'Fêmea', quantidade_cabecas: qtd, identificador_sigla: sigla },
    });
    const Z = await mk('ZZ', 3);
    const M = await mk('MM', 2);
    const ev = async (d, posicao, delta) => {
      const e = await p.eventoRebanho.create({ data: { cliente_id: cid, empresa_id: eid, tipo: 'TRANSFERENCIA', data_operacional: dia(d), operation_id: opId() } });
      await p.partidaRebanho.create({ data: { cliente_id: cid, empresa_id: eid, evento_id: e.id, posicao_id: posicao.id, origem_id: c.L1.id, data_operacional: e.data_operacional, delta } });
    };
    await ev('2026-10-20', Z, 3);
    // Saem 3 e voltam 3 no MESMO dia (fim do dia nunca zera): a ocupação continua desde 20/10.
    await ev('2026-10-25', Z, -3);
    await ev('2026-10-25', Z, 3);
    await ev('2026-10-21', M, 2);
    const r = await listar(c);
    const naB = r.itens.filter((i) => i.area_atual_id === c.B.id);
    assert.deepEqual(naB.map((i) => i.identificador_sigla), ['MM', 'ZZ', null], 'mesma categoria: MM, ZZ e, por último, o grupo sem identificador');
    assert.equal(naB.find((i) => i.id === Z.id).data_entrada, '2026-10-20');
    assert.equal(naB.find((i) => i.id === M.id).data_entrada, '2026-10-21');
  });
});

// ─── Etapa 3B-1 (D-PROD-410): um modelo só ─────────────────────────────────

describe('etapa 3B-1 — a leitura só segue o modelo pasto × categoria', () => {
  test('LN4: ativação pela API nasce no modelo novo; o banco recusa outro modelo (etapa 3B-2) e as leituras seguem', async () => {
    const c = await base();
    const r = await ativacaoJaFeita({ operation_id: opId(), empresa_id: c.empresa.id, data_corte: '2026-10-01' });
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().modelo, 'pasto_categoria');
    const ativ = await prisma().rebanhoLedgerAtivacao.findFirst({ where: { cliente_id: c.cliente.id, empresa_id: c.empresa.id } });
    assert.equal(ativ.modelo, 'pasto_categoria');
    const x = await req('POST', '/lotes', c.tok, {
      empresa_id: c.empresa.id, nome: 'LOTE 001', quantidade_cabecas: 100, categoria: 'Boi 25 a 36 meses', sexo: 'Macho', setor_id: c.setor.id, area_destino_id: c.A.id, area_atual_id: c.A.id,
      data_entrada: '2026-10-25', tipo: 'Compra', status: 'Ativo', peso_medio_kg: 400, sistema_produtivo: 'Pasto',
    });
    assert.equal(x.statusCode, 201, x.body);
    const lista = await listar(c);
    assert.equal(lista.modelo, 'pasto_categoria');
    assert.equal(lista.itens.length, 1);
    assert.deepEqual(lista.itens[0].origens.map((o) => [o.origem_id, o.cabecas]), [[x.json().id, 100]]);

    // Etapa 3B-2 (D-PROD-411): uma ativação fora do modelo novo não existe mais — o banco recusa (NOT NULL e CHECK).
    await assert.rejects(prisma().rebanhoLedgerAtivacao.updateMany({ where: { cliente_id: c.cliente.id, empresa_id: c.empresa.id }, data: { modelo: 'por_origem' } }), /RebanhoLedgerAtivacao_modelo_valido/);
    for (const url of [`/rebanho/posicoes?empresa_id=${c.empresa.id}`, `/rebanho/verificacao?empresa_id=${c.empresa.id}`, `/rebanho/saldos?empresa_id=${c.empresa.id}&data=2026-11-01`]) {
      const v = await req('GET', url, c.tok);
      assert.equal(v.statusCode, 200, `${url}: ${v.body}`);
    }
  });
});

describe('GET /rebanho/saldos com várias datas', () => {
  const totais = (c, datas, extra = '') => req('GET', `/rebanho/saldos?empresa_id=${c.empresa.id}&datas=${datas}${extra}`, c.tok);

  test('o total de cada dia, na ordem pedida, igual ao de um dia por vez (fazenda e área)', async () => {
    const c = await cenarioModeloNovo();
    const datas = ['2026-11-20', '2026-08-31', '2026-10-05', '2026-10-01', '2026-10-10', '2026-11-19', '2026-11-03', '2027-02-28'];
    for (const area of ['', `&area_id=${c.A.id}`, `&area_id=${c.B.id}`]) {
      const r = await totais(c, datas.join(','), area);
      assert.equal(r.statusCode, 200, r.body);
      const esperado = [];
      for (const data of datas) {
        const um = await req('GET', `/rebanho/saldos?empresa_id=${c.empresa.id}&data=${data}${area}`, c.tok);
        assert.equal(um.statusCode, 200, um.body);
        esperado.push({ data, total: um.json().total });
      }
      assert.deepEqual(r.json(), { totais: esperado });
    }
    const doAno = (await totais(c, '2026-08-31,2026-11-20')).json().totais;
    assert.equal(doAno[0].total, 0, 'antes de tudo');
    assert.ok(doAno[1].total > 0);
  });

  test('entrada errada: 400 e nada é consultado; `data` continua obrigatória quando não há `datas`', async () => {
    const c = await cenarioModeloNovo();
    const url = `/rebanho/saldos?empresa_id=${c.empresa.id}`;
    const trintaEDois = Array.from({ length: 32 }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)).join(',');
    for (const fim of ['', '&datas=', '&datas=2026-02-30', '&datas=2026-11-20,', '&datas=20/11/2026', '&datas=2026-11-20,2026-11-20', `&datas=${trintaEDois}`,
      '&data=2026-11-20&datas=2026-11-20', '&datas=2026-11-20&datas=2026-11-21', '&datas=2026-11-20&cliente_id=x', '&datas=2026-11-20;2026-11-21']) {
      const r = await req('GET', url + fim, c.tok);
      assert.equal(r.statusCode, 400, `${fim}: ${r.body}`);
      assert.equal(r.json().code, 'REQUEST_VALIDATION_FAILED');
    }
    const trintaEUm = trintaEDois.split(',').slice(0, 31).join(',');
    assert.equal((await req('GET', `${url}&datas=${trintaEUm}`, c.tok)).json().totais.length, 31);
  });

  test('outra organização e quem não entrou não leem', async () => {
    const c = await cenarioModeloNovo();
    const outra = await base();
    const url = `/rebanho/saldos?empresa_id=${c.empresa.id}`;
    const [porDatas, porData] = await Promise.all([req('GET', `${url}&datas=2026-11-20`, outra.tok), req('GET', `${url}&data=2026-11-20`, outra.tok)]);
    assert.ok(porDatas.statusCode >= 400, porDatas.body);
    assert.deepEqual([porDatas.statusCode, porDatas.json().code], [porData.statusCode, porData.json().code], 'a mesma recusa');
    assert.equal((await req('GET', `${url}&datas=2026-11-20`, null)).statusCode, 401);
  });
});
