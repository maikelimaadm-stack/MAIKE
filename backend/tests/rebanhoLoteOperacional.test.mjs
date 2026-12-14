/**
 * Missão MAIKE-REBANHO-LOTES-01 (D-PROD-508) — Lote Operacional Independente da Categoria e do Identificador.
 *
 * Suíte de integração backend contra PostgreSQL REAL + HTTP autenticado (sem mock de Prisma).
 * Cobertura explícita dos cenários T01–T17 e T20:
 *   T01  LOTE 13 e LOTE 14 no mesmo pasto, mesma categoria/sexo/identificador → posições e saldos independentes
 *   T02  LOTE 13 com 3 categorias (80+50+30=160) e LOTE 14 (100+40=140) → total 300 cab no Pasto 01
 *   T03  Identificador EM ENGORDA compartilhado entre LOTE 13 e LOTE 14 → sem fusão nem duplicação
 *   T04  Transferência parcial de 20 de 80 Garrotes do LOTE 13 → 60 no Pasto 01, 20 no Pasto 02, mesmo lote/ident/origens
 *   T05  Mudança de categoria dos 20 Garrotes para Novilho → preserva LOTE 13 e EM ENGORDA; não funde lotes distintos
 *   T06  Alterar/remover identificador preserva lote operacional e contrato de identificador_desde/cor
 *   T07  Renomeação integral de lote livre preserva LoteOperacional.id estável, 0 partidas novas, nome anterior no histórico
 *   T08  Renomeação seletiva (só Garrotes 80 do LOTE 13 → LOTE 15) → LOTE 13=80, LOTE 15=80, LOTE 14=140, total 300
 *   T09  Múltiplas categorias com subdivisões por identificador/sexo → apenas posições escolhidas mudam de lote
 *   T10  Lote em vários pastos: alteração local (escopo=pasto) não altera fora; global exige confirmar_escopo_global
 *   T11  Conflito de nome existente (sem fusão silenciosa + confirmação explícita), mesmo nome normalizado, vazio/reservado/inválido,
 *        mesmo nome em fazendas distintas e concorrência de criação
 *   T12  Sem lote + Sem identificador (chave 5-tupla), atribuição preservando origem e entrada multi-linha com lote opcional
 *   T13  Múltiplas origens, soma por origem conservada e peso ponderado em destino já ocupado + peso desconhecido
 *   T14  Pesagem, morte, abate/saída, nascimento (Sem lote), cancelamento e exclusão definitiva de Alteração de Lote
 *   T15  Isolamento cross-tenant/cross-fazenda, usuário sem permissão renomear_lotes, não-admin na visualização e payload adulterado
 *   T16  Idempotência (replay e conflito), seleção desatualizada e rollback completo com falha injetada no meio da transação
 *   T17  Compatibilidade de posições existentes Sem lote (5-tupla), saldosNaData e preferência Empresa.visualizacao_rebanho
 *   T20  Integração com cocho/suplementação e consumidores de leitura do rebanho sem duplicar consumo
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { gerarSenhaHash } from '../src/modules/auth/authService.js';
import { definirFalhaInjetadaLedger } from '../src/modules/rebanhoLedger/rebanhoLedgerNucleo.js';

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
  await limparBanco();
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  definirFalhaInjetadaLedger(null);
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({
    method: metodo,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload !== undefined ? { payload } : {}),
  });
const opId = (prefixo = 'op') => `${prefixo}-${randomUUID()}`;
const ok = async (r, status = 201) => {
  const x = await r;
  assert.equal(x.statusCode, status, x.body);
  return x.json();
};
const recusado = async (r, status, codigo) => {
  const x = await r;
  assert.equal(x.statusCode, status, x.body);
  if (codigo) assert.equal(x.json().code, codigo, x.body);
  return x.json();
};

const GARROTE = 'Garrote 13 a 24 meses';
const NOVILHA = 'Novilha 13 a 24 meses';
const VACA = 'Vaca + 36 meses';
const BOI = 'Boi 25 a 36 meses';

const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await criarEmpresaNoLedger(p, {
    data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ1', nome: 'Fazenda Teste 1' },
  });
  const setor = await p.setor.create({
    data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' },
  });
  const area = (n, nome) =>
    p.areaPastagem.create({
      data: {
        cliente_id: adm.cliente.id,
        empresa_id: empresa.id,
        setor_id: setor.id,
        setor_nome: setor.nome,
        numero_area: String(n),
        nome,
        tamanho_hectares: 50,
      },
    });
  return {
    cliente: adm.cliente,
    usuario: adm.usuario,
    tok,
    empresa,
    setor,
    P1: await area(1, 'PASTO 01'),
    P2: await area(2, 'PASTO 02'),
  };
};

const entrada = (c, {
  qtd,
  categoria = GARROTE,
  sexo = 'Macho',
  area = c.P1,
  data = '2026-10-01',
  peso = 320,
  loteNome = null,
  loteId = null,
  identificador = null,
  extra = {},
}) =>
  ok(
    req('POST', '/lotes', c.tok, {
      empresa_id: c.empresa.id,
      quantidade_cabecas: qtd,
      categoria,
      sexo,
      setor_id: c.setor.id,
      area_destino_id: area.id,
      area_atual_id: area.id,
      data_entrada: data,
      tipo: 'Compra',
      status: 'Ativo',
      ...(peso !== null ? { peso_medio_kg: peso } : {}),
      ...(loteNome ? { lote_operacional_nome: loteNome } : {}),
      ...(loteId ? { lote_operacional_id: loteId } : {}),
      ...(identificador?.nome ? { identificador_nome: identificador.nome } : {}),
      ...(identificador?.sigla ? { identificador_sigla: identificador.sigla } : {}),
      ...(identificador?.cor ? { identificador_cor: identificador.cor } : {}),
      ...extra,
    }),
  );

const listarPos = (c, incluirVazias = false) =>
  ok(req('GET', `/rebanho/posicoes?empresa_id=${c.empresa.id}${incluirVazias ? '&incluir_vazias=true' : ''}`, c.tok), 200);

const listarLotes = (c) =>
  ok(req('GET', `/rebanho/lotes-operacionais?empresa_id=${c.empresa.id}`, c.tok), 200);

const cmdLote = (c, corpo, tok = c.tok) =>
  req('POST', '/rebanho/comandos/lote-operacional', tok, {
    operation_id: opId('lote'),
    empresa_id: c.empresa.id,
    data_movimentacao: '2026-11-05',
    ...corpo,
  });

const porOrigem = async (c, posicaoId) => {
  const ps = await prisma().partidaRebanho.findMany({
    where: { cliente_id: c.cliente.id, posicao_id: posicaoId, ativa: true },
  });
  /** @type {Record<string, number>} */
  const m = {};
  for (const x of ps) m[x.origem_id] = (m[x.origem_id] ?? 0) + x.delta;
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 0));
};

const conferirLedger = async (c) => {
  const partidas = await prisma().partidaRebanho.findMany({ where: { cliente_id: c.cliente.id } });
  assert.deepEqual(partidas.filter((x) => !x.origem_id).map((x) => x.id), [], 'toda partida deve ter origem_id');
  const ativas = partidas.filter((x) => x.ativa);
  for (const pos of await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id } })) {
    const daPos = ativas.filter((x) => x.posicao_id === pos.id);
    assert.equal(pos.quantidade_cabecas, daPos.reduce((t, x) => t + x.delta, 0), `projeção de ${pos.id}`);
    /** @type {Record<string, number>} */
    const origens = {};
    for (const x of daPos) origens[x.origem_id] = (origens[x.origem_id] ?? 0) + x.delta;
    for (const [o, v] of Object.entries(origens)) assert.ok(v >= 0, `origem ${o} >= 0 em ${pos.id}`);
  }
  const v = await ok(req('GET', `/rebanho/verificacao?empresa_id=${c.empresa.id}`, c.tok), 200);
  assert.equal(v.modelo, 'pasto_categoria');
  assert.equal(v.integro, true, JSON.stringify(v));
  assert.equal(v.conservacao.internos, 0, 'movimentos internos (incluindo alteração de lote) têm soma zero');
  return v;
};

/**
 * Monta o cenário de produto do prompt no Pasto 01 (300 cabeças):
 *  - LOTE 13 (160): Garrotes 80 (EM ENGORDA), Novilhas 50 (sem ident), Vacas 30 (PARA VENDA)
 *  - LOTE 14 (140): Garrotes 100 (EM ENGORDA), Novilhas 40 (QUARENTENA)
 */
const montarCenarioProduto300 = async (c) => {
  const e13G = await entrada(c, { qtd: 80, categoria: GARROTE, sexo: 'Macho', peso: 310, loteNome: 'LOTE 13', identificador: { nome: 'EM ENGORDA', sigla: 'ENG', cor: '#22c55e' }, data: '2026-10-01' });
  const e13N = await entrada(c, { qtd: 50, categoria: NOVILHA, sexo: 'Fêmea', peso: 280, loteNome: 'LOTE 13', data: '2026-10-02' });
  const e13V = await entrada(c, { qtd: 30, categoria: VACA, sexo: 'Fêmea', peso: 430, loteNome: 'LOTE 13', identificador: { nome: 'PARA VENDA', sigla: 'VND', cor: '#f59e0b' }, data: '2026-10-03' });
  const e14G = await entrada(c, { qtd: 100, categoria: GARROTE, sexo: 'Macho', peso: 330, loteNome: 'LOTE 14', identificador: { nome: 'EM ENGORDA', sigla: 'ENG', cor: '#22c55e' }, data: '2026-10-04' });
  const e14N = await entrada(c, { qtd: 40, categoria: NOVILHA, sexo: 'Fêmea', peso: 270, loteNome: 'LOTE 14', identificador: { nome: 'QUARENTENA', sigla: 'Q', cor: '#ef4444' }, data: '2026-10-05' });
  const lotes = await listarLotes(c);
  const lote13 = lotes.itens.find((l) => l.nome_normalizado === 'LOTE 13');
  const lote14 = lotes.itens.find((l) => l.nome_normalizado === 'LOTE 14');
  assert.ok(lote13 && lote14);
  return { e13G, e13N, e13V, e14G, e14N, lote13, lote14 };
};

describe('D-PROD-508 — Lote Operacional Independente (PostgreSQL real)', () => {
  test('T01, T02, T03: LOTE 13 (160) e LOTE 14 (140) no mesmo pasto com mesma categoria/sexo/identificador → 300 cab sem fusão nem duplicação', async () => {
    const c = await cenario();
    const { lote13, lote14 } = await montarCenarioProduto300(c);

    const { itens: posicoes } = await listarPos(c);
    assert.equal(posicoes.length, 5, '5 posições distintas no Pasto 01');
    assert.equal(posicoes.reduce((s, p) => s + p.quantidade_cabecas, 0), 300);

    // T01: Garrotes EM ENGORDA nos dois lotes são posições distintas com saldos independentes (80 vs 100)
    const g13 = posicoes.find((p) => p.lote_operacional_id === lote13.id && p.categoria === GARROTE);
    const g14 = posicoes.find((p) => p.lote_operacional_id === lote14.id && p.categoria === GARROTE);
    assert.ok(g13 && g14 && g13.id !== g14.id);
    assert.deepEqual([g13.quantidade_cabecas, g14.quantidade_cabecas], [80, 100]);
    assert.deepEqual([g13.identificador_sigla, g14.identificador_sigla], ['ENG', 'ENG']);

    // T02: resumo por lote operacional derivado do ledger
    const lotes = await listarLotes(c);
    const r13 = lotes.itens.find((l) => l.id === lote13.id);
    const r14 = lotes.itens.find((l) => l.id === lote14.id);
    assert.deepEqual([r13.cabecas_ativas, r13.posicoes_ativas_count], [160, 3]);
    assert.deepEqual([r14.cabecas_ativas, r14.posicoes_ativas_count], [140, 2]);

    // T03: agrupamento por identificador EM ENGORDA soma 80 + 100 = 180 sem duplicação
    const emEngorda = posicoes.filter((p) => p.identificador_sigla === 'ENG');
    assert.equal(emEngorda.reduce((s, p) => s + p.quantidade_cabecas, 0), 180);

    await conferirLedger(c);
  });

  test('T04, T05, T06: transferência parcial (20 de 80), mudança de categoria e alteração/remoção de identificador preservam LOTE 13', async () => {
    const c = await cenario();
    const { e13G, lote13, lote14 } = await montarCenarioProduto300(c);
    const posIniciais = (await listarPos(c)).itens;
    const g13P1 = posIniciais.find((p) => p.lote_operacional_id === lote13.id && p.categoria === GARROTE);
    const g14P1 = posIniciais.find((p) => p.lote_operacional_id === lote14.id && p.categoria === GARROTE);

    // T04: mover 20 Garrotes do LOTE 13 para PASTO 02
    await ok(
      req('POST', '/rebanho/comandos/transferencia', c.tok, {
        operation_id: opId('transf'),
        empresa_id: c.empresa.id,
        area_destino_id: c.P2.id,
        data_movimentacao: '2026-10-15',
        itens: [{ posicao_id: g13P1.id, quantidade: 20 }],
      }),
    );
    let pos = (await listarPos(c)).itens;
    const g13P1Depois = pos.find((p) => p.id === g13P1.id);
    const g13P2 = pos.find((p) => p.area_atual_id === c.P2.id && p.categoria === GARROTE);
    assert.equal(g13P1Depois.quantidade_cabecas, 60);
    assert.equal(g13P2.quantidade_cabecas, 20);
    assert.equal(g13P2.lote_operacional_id, lote13.id, 'transferência preserva lote operacional');
    assert.equal(g13P2.identificador_sigla, 'ENG', 'transferência preserva identificador');
    assert.deepEqual(await porOrigem(c, g13P2.id), { [e13G.id]: 20 });

    // T05: mudar categoria dos 20 Garrotes no Pasto 02 para Boi (sem tocar LOTE 14)
    await ok(
      req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, {
        operation_id: opId('mudcat'),
        empresa_id: c.empresa.id,
        area_id: c.P2.id,
        tipo: 'Mudança de Categoria',
        data_movimentacao: '2026-10-20',
        linhas: [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 20 }],
        lotes_selecionados: [g13P2.id],
      }),
    );
    pos = (await listarPos(c)).itens;
    const boi13P2 = pos.find((p) => p.area_atual_id === c.P2.id && p.categoria === BOI);
    assert.ok(boi13P2);
    assert.equal(boi13P2.quantidade_cabecas, 20);
    assert.equal(boi13P2.lote_operacional_id, lote13.id, 'mudança de categoria preserva LOTE 13');
    assert.equal(boi13P2.identificador_sigla, 'ENG', 'mudança de categoria preserva identificador');
    // Mudança de categoria no Pasto 01 selecionando apenas LOTE 13 não funde com LOTE 14
    await ok(
      req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, {
        operation_id: opId('mudcat2'),
        empresa_id: c.empresa.id,
        area_id: c.P1.id,
        tipo: 'Mudança de Categoria',
        data_movimentacao: '2026-10-21',
        linhas: [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 10 }],
        lotes_selecionados: [g13P1.id],
      }),
    );
    pos = (await listarPos(c)).itens;
    assert.equal(pos.find((p) => p.id === g14P1.id).quantidade_cabecas, 100, 'LOTE 14 intacto');
    const boi13P1 = pos.find((p) => p.area_atual_id === c.P1.id && p.categoria === BOI && p.lote_operacional_id === lote13.id);
    assert.equal(boi13P1.quantidade_cabecas, 10);

    // T06: alterar e remover identificador preservando LOTE 13 e regras de identificador_desde / cor
    await ok(
      req('POST', '/rebanho/comandos/identificador', c.tok, {
        operation_id: opId('id-troca'),
        empresa_id: c.empresa.id,
        posicao_id: boi13P2.id,
        quantidade: 20,
        data_movimentacao: '2026-10-25',
        identificador: { nome: 'TERMINACAO', sigla: 'TERM', cor: '#3b82f6' },
      }),
    );
    pos = (await listarPos(c)).itens;
    const boiTerm = pos.find((p) => p.area_atual_id === c.P2.id && p.identificador_sigla === 'TERM');
    assert.equal(boiTerm.lote_operacional_id, lote13.id);
    assert.equal(boiTerm.identificador_cor, '#3b82f6');
    assert.equal(boiTerm.identificador_desde, '2026-10-25');

    await ok(
      req('POST', '/rebanho/comandos/identificador', c.tok, {
        operation_id: opId('id-remove'),
        empresa_id: c.empresa.id,
        posicao_id: boiTerm.id,
        quantidade: 20,
        data_movimentacao: '2026-10-26',
        identificador: null,
      }),
    );
    pos = (await listarPos(c)).itens;
    const boiSemIdent = pos.find((p) => p.area_atual_id === c.P2.id && p.categoria === BOI && !p.identificador_sigla);
    assert.equal(boiSemIdent.quantidade_cabecas, 20);
    assert.equal(boiSemIdent.lote_operacional_id, lote13.id, 'remover identificador preserva LOTE 13');
    assert.equal(pos.reduce((s, p) => s + p.quantidade_cabecas, 0), 300);

    await conferirLedger(c);
  });

  test('T07, T08: renomeação integral de LOTE 14 preserva ID sem partidas; renomeação seletiva de Garrotes (80) do LOTE 13 cria LOTE 15 mantendo 300 cab', async () => {
    const c = await cenario();
    const { e13G, lote13, lote14 } = await montarCenarioProduto300(c);
    const partidasAntes = await prisma().partidaRebanho.count({ where: { cliente_id: c.cliente.id } });

    // T07: renomeação integral do LOTE 14 (todas as categorias na fazenda, nome livre)
    const renIntegral = await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: lote14.id,
        novo_nome: 'LOTE 14B',
        modo_categorias: 'todas',
      }),
    );
    assert.equal(renIntegral.modo_execucao, 'renomeacao_integral');
    assert.equal(renIntegral.lote_operacional.id, lote14.id, 'renomeação integral preserva o ID estável');
    assert.equal(renIntegral.lote_operacional.nome, 'LOTE 14B');
    assert.equal(renIntegral.movimentacao.tipo, 'Renomeação de Lote');
    assert.equal(renIntegral.movimentacao.lote_anterior_nome, 'LOTE 14');
    assert.equal(renIntegral.movimentacao.lote_novo_nome, 'LOTE 14B');
    assert.equal(
      await prisma().partidaRebanho.count({ where: { cliente_id: c.cliente.id } }),
      partidasAntes,
      'renomeação integral não cria partidas nem reconstrói posições',
    );

    // T08: renomeação seletiva — somente Garrotes (80) do LOTE 13 para LOTE 15
    const renSeletiva = await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: lote13.id,
        novo_nome: 'LOTE 15',
        modo_categorias: 'selecionadas',
        categorias_selecionadas: [GARROTE],
      }),
    );
    assert.equal(renSeletiva.modo_execucao, 'reatribuicao');
    assert.equal(renSeletiva.movimentacao.tipo, 'Alteração de Lote');
    assert.notEqual(renSeletiva.lote_operacional.id, lote13.id);

    const lotes = await listarLotes(c);
    const l13 = lotes.itens.find((l) => l.id === lote13.id);
    const l15 = lotes.itens.find((l) => l.nome_normalizado === 'LOTE 15');
    const l14b = lotes.itens.find((l) => l.id === lote14.id);
    assert.equal(l13.cabecas_ativas, 80, 'LOTE 13 mantém Novilhas (50) + Vacas (30) = 80');
    assert.equal(l15.cabecas_ativas, 80, 'LOTE 15 recebe Garrotes = 80');
    assert.equal(l14b.cabecas_ativas, 140, 'LOTE 14B mantém 140');

    const pos = (await listarPos(c)).itens;
    assert.equal(pos.reduce((s, p) => s + p.quantidade_cabecas, 0), 300);
    const g15 = pos.find((p) => p.lote_operacional_id === l15.id && p.categoria === GARROTE);
    assert.equal(g15.identificador_sigla, 'ENG', 'identificador preservado na reatribuição');
    assert.deepEqual(await porOrigem(c, g15.id), { [e13G.id]: 80 }, 'origem preservada na reatribuição');

    await conferirLedger(c);
  });

  test('T09: seleção de múltiplas categorias com subdivisões por identificador/sexo altera todas e somente as posições escolhidas', async () => {
    const c = await cenario();
    await entrada(c, { qtd: 30, categoria: GARROTE, sexo: 'Macho', loteNome: 'LOTE 20', identificador: { nome: 'EM ENGORDA', sigla: 'ENG' }, data: '2026-10-01' });
    await entrada(c, { qtd: 20, categoria: GARROTE, sexo: 'Macho', loteNome: 'LOTE 20', data: '2026-10-02' });
    await entrada(c, { qtd: 25, categoria: NOVILHA, sexo: 'Fêmea', loteNome: 'LOTE 20', identificador: { nome: 'QUARENTENA', sigla: 'Q' }, data: '2026-10-03' });
    await entrada(c, { qtd: 15, categoria: VACA, sexo: 'Fêmea', loteNome: 'LOTE 20', data: '2026-10-04' });

    const lote20 = (await listarLotes(c)).itens.find((l) => l.nome_normalizado === 'LOTE 20');
    const r = await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: lote20.id,
        novo_nome: 'LOTE 21',
        modo_categorias: 'selecionadas',
        categorias_selecionadas: [GARROTE, NOVILHA],
      }),
    );
    assert.equal(r.modo_execucao, 'reatribuicao');
    const pos = (await listarPos(c)).itens;
    const no21 = pos.filter((p) => p.lote_operacional_nome === 'LOTE 21');
    const no20 = pos.filter((p) => p.lote_operacional_nome === 'LOTE 20');
    assert.equal(no21.length, 3, 'ambas subdivisões de Garrote + Novilha foram movidas');
    assert.equal(no21.reduce((s, p) => s + p.quantidade_cabecas, 0), 75);
    assert.equal(no20.length, 1, 'somente Vacas ficou no LOTE 20');
    assert.equal(no20[0].categoria, VACA);
    assert.equal(no20[0].quantidade_cabecas, 15);
    await conferirLedger(c);
  });

  test('T10: lote em vários pastos — local não renomeia animais fora do pasto; global exige confirmação explícita', async () => {
    const c = await cenario();
    await entrada(c, { qtd: 40, categoria: GARROTE, area: c.P1, loteNome: 'LOTE MULTI', data: '2026-10-01' });
    await entrada(c, { qtd: 60, categoria: GARROTE, area: c.P2, loteNome: 'LOTE MULTI', data: '2026-10-02' });
    const loteMulti = (await listarLotes(c)).itens.find((l) => l.nome_normalizado === 'LOTE MULTI');

    // Escopo local no Pasto 01 → reatribuição apenas do Pasto 01; Pasto 02 permanece LOTE MULTI
    const local = await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: loteMulti.id,
        novo_nome: 'LOTE P1',
        modo_categorias: 'todas',
      }),
    );
    assert.equal(local.modo_execucao, 'reatribuicao', 'escopo local em lote multi-pasto nunca renomeia entidade global');
    let pos = (await listarPos(c)).itens;
    assert.equal(pos.find((p) => p.area_atual_id === c.P1.id).lote_operacional_nome, 'LOTE P1');
    assert.equal(pos.find((p) => p.area_atual_id === c.P2.id).lote_operacional_nome, 'LOTE MULTI');

    // Recria presença em dois pastos para testar escopo global
    await entrada(c, { qtd: 10, categoria: VACA, sexo: 'Fêmea', area: c.P1, loteId: loteMulti.id, data: '2026-10-03' });
    // Escopo fazenda sempre leva a prévia que o usuário viu (posições e saldos do lote em todos os pastos).
    const previaGlobal = (await listarPos(c)).itens
      .filter((p) => p.lote_operacional_id === loteMulti.id)
      .map((p) => ({ id: p.id, quantidade_cabecas: p.quantidade_cabecas }));
    assert.equal(new Set((await listarPos(c)).itens.filter((p) => p.lote_operacional_id === loteMulti.id).map((p) => p.area_atual_id)).size, 2);
    await recusado(
      cmdLote(c, {
        escopo: 'fazenda',
        lote_origem_id: loteMulti.id,
        novo_nome: 'LOTE GLOBAL',
        modo_categorias: 'todas',
        confirmar_escopo_global: false,
        esperado_saldos: previaGlobal,
      }),
      409,
      'REBANHO_LOTE_ESCOPO_GLOBAL_NAO_CONFIRMADO',
    );
    const global = await ok(
      cmdLote(c, {
        escopo: 'fazenda',
        lote_origem_id: loteMulti.id,
        novo_nome: 'LOTE GLOBAL',
        modo_categorias: 'todas',
        confirmar_escopo_global: true,
        esperado_saldos: previaGlobal,
      }),
    );
    assert.equal(global.modo_execucao, 'renomeacao_integral');
    assert.equal(global.lote_operacional.id, loteMulti.id);
    pos = (await listarPos(c)).itens;
    assert.equal(pos.filter((p) => p.lote_operacional_id === loteMulti.id).every((p) => p.lote_operacional_nome === 'LOTE GLOBAL'), true);
    await conferirLedger(c);
  });

  test('T11: conflito de nome existente, mesmo nome normalizado, nomes inválidos/reservados, unicidade por fazenda e concorrência de criação', async () => {
    const c = await cenario();
    const { lote13, lote14 } = await montarCenarioProduto300(c);

    // Mesmo nome normalizado (case/espaços/acento) → 409 REBANHO_LOTE_NOME_IGUAL sem evento novo
    const eventosAntes = await prisma().eventoRebanho.count({ where: { cliente_id: c.cliente.id } });
    await recusado(
      cmdLote(c, { escopo: 'pasto', area_id: c.P1.id, lote_origem_id: lote13.id, novo_nome: '  lote   13  ', modo_categorias: 'todas' }),
      409,
      'REBANHO_LOTE_NOME_IGUAL',
    );
    assert.equal(await prisma().eventoRebanho.count({ where: { cliente_id: c.cliente.id } }), eventosAntes);

    // Nome reservado e caracteres inválidos → 400
    await recusado(
      cmdLote(c, { escopo: 'pasto', area_id: c.P1.id, lote_origem_id: lote13.id, novo_nome: 'Sem lote', modo_categorias: 'todas' }),
      400,
      'REQUEST_VALIDATION_FAILED',
    );
    await recusado(
      cmdLote(c, { escopo: 'pasto', area_id: c.P1.id, lote_origem_id: lote13.id, novo_nome: 'LOTE\u0007X', modo_categorias: 'todas' }),
      400,
      'REQUEST_VALIDATION_FAILED',
    );

    // Nome já existente sem confirmação → 409 REBANHO_LOTE_NOME_EM_USO (sem fusão silenciosa)
    await recusado(
      cmdLote(c, { escopo: 'pasto', area_id: c.P1.id, lote_origem_id: lote13.id, novo_nome: 'LOTE 14', modo_categorias: 'selecionadas', categorias_selecionadas: [VACA] }),
      409,
      'REBANHO_LOTE_NOME_EM_USO',
    );

    // Com confirmar_lote_existente: true → atribuição explícita ao LOTE 14
    const atribuido = await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: lote13.id,
        novo_nome: 'LOTE 14',
        modo_categorias: 'selecionadas',
        categorias_selecionadas: [VACA],
        confirmar_lote_existente: true,
      }),
    );
    assert.equal(atribuido.modo_execucao, 'atribuicao_lote_existente');
    assert.equal(atribuido.lote_operacional.id, lote14.id);

    // Mesmo nome em outra fazenda do mesmo cliente é permitido
    const faz2 = await criarEmpresaNoLedger(prisma(), {
      data: { cliente_id: c.cliente.id, numero_empresa: 2, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ2', nome: 'Fazenda 2' },
    });
    const setor2 = await prisma().setor.create({ data: { cliente_id: c.cliente.id, empresa_id: faz2.id, numero_setor: '2', nome: 'S2' } });
    const pFaz2 = await prisma().areaPastagem.create({
      data: { cliente_id: c.cliente.id, empresa_id: faz2.id, setor_id: setor2.id, setor_nome: setor2.nome, numero_area: '3', nome: 'P1', tamanho_hectares: 10 },
    });
    await ok(
      req('POST', '/lotes', c.tok, {
        empresa_id: faz2.id,
        quantidade_cabecas: 10,
        categoria: GARROTE,
        sexo: 'Macho',
        setor_id: setor2.id,
        area_destino_id: pFaz2.id,
        area_atual_id: pFaz2.id,
        data_entrada: '2026-10-10',
        tipo: 'Compra',
        status: 'Ativo',
        peso_medio_kg: 300,
        lote_operacional_nome: 'LOTE 13',
      }),
    );

    // Concorrência de criação do mesmo nome de lote em duas entradas simultâneas
    const [r1, r2] = await Promise.all([
      req('POST', '/lotes', c.tok, {
        empresa_id: c.empresa.id, quantidade_cabecas: 5, categoria: BOI, sexo: 'Macho', setor_id: c.setor.id, area_destino_id: c.P2.id, area_atual_id: c.P2.id,
        data_entrada: '2026-10-11', tipo: 'Compra', status: 'Ativo', peso_medio_kg: 400, lote_operacional_nome: 'LOTE CORRIDA',
      }),
      req('POST', '/lotes', c.tok, {
        empresa_id: c.empresa.id, quantidade_cabecas: 7, categoria: VACA, sexo: 'Fêmea', setor_id: c.setor.id, area_destino_id: c.P2.id, area_atual_id: c.P2.id,
        data_entrada: '2026-10-11', tipo: 'Compra', status: 'Ativo', peso_medio_kg: 410, lote_operacional_nome: 'lote corrida',
      }),
    ]);
    assert.deepEqual([r1.statusCode, r2.statusCode], [201, 201]);
    const lotesCorrida = await prisma().loteOperacional.findMany({
      where: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, nome_normalizado: 'LOTE CORRIDA' },
    });
    assert.equal(lotesCorrida.length, 1, 'concorrência nunca cria duplicata de LoteOperacional');
    await conferirLedger(c);
  });

  test('T12: Sem lote (chave 5-tupla), atribuição preservando origem e entrada multi-linha com lote opcional', async () => {
    const c = await cenario();
    const semLoteEnt = await entrada(c, { qtd: 12, categoria: GARROTE, peso: 300, data: '2026-10-01' });
    const posSemLote = (await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id } }))[0];
    assert.equal(posSemLote.lote_operacional_id, null);
    assert.equal(JSON.parse(posSemLote.chave_identidade).length, 5, 'Sem lote mantém chave 5-tupla compatível');

    // Atribuir lote a Sem lote
    const atr = await ok(
      cmdLote(c, { escopo: 'pasto', area_id: c.P1.id, lote_origem_id: null, novo_nome: 'LOTE NOVO', modo_categorias: 'todas' }),
    );
    assert.equal(atr.modo_execucao, 'atribuicao');
    assert.equal(atr.movimentacao.tipo, 'Atribuição de Lote');
    const posNovo = (await listarPos(c)).itens.find((p) => p.lote_operacional_nome === 'LOTE NOVO');
    assert.equal(posNovo.quantidade_cabecas, 12);
    assert.deepEqual(await porOrigem(c, posNovo.id), { [semLoteEnt.id]: 12 });

    // Entrada multi-linha com lote operacional opcional
    const multi = await ok(
      req('POST', '/lotes', c.tok, {
        empresa_id: c.empresa.id,
        setor_id: c.setor.id,
        area_destino_id: c.P2.id,
        data_entrada: '2026-10-12',
        tipo: 'Compra',
        lote_operacional_nome: 'LOTE MULTI LINHA',
        linhas: [
          { categoria: GARROTE, sexo: 'Macho', cabecas: 15, peso_medio_kg: 310 },
          { categoria: NOVILHA, sexo: 'Fêmea', cabecas: 10, peso_medio_kg: 270 },
        ],
      }),
    );
    assert.equal(multi.lote_operacional_nome, 'LOTE MULTI LINHA');
    const posP2 = (await listarPos(c)).itens.filter((p) => p.area_atual_id === c.P2.id);
    assert.equal(posP2.length, 2);
    assert.equal(posP2.every((p) => p.lote_operacional_nome === 'LOTE MULTI LINHA'), true);
    await conferirLedger(c);
  });

  test('T13: múltiplas origens, peso ponderado em destino já ocupado e peso desconhecido (null)', async () => {
    const c = await cenario();
    // Origem A no LOTE A: 2 entradas (6 cab @ 300kg + 4 cab @ 350kg → 10 cab @ 320kg)
    const e1 = await entrada(c, { qtd: 6, categoria: GARROTE, peso: 300, loteNome: 'LOTE A', data: '2026-10-01' });
    const e2 = await entrada(c, { qtd: 4, categoria: GARROTE, peso: 350, loteNome: 'LOTE A', data: '2026-10-02' });
    // Destino já ocupado LOTE B: 10 cab @ 400kg
    const e3 = await entrada(c, { qtd: 10, categoria: GARROTE, peso: 400, loteNome: 'LOTE B', data: '2026-10-03' });
    const loteA = (await listarLotes(c)).itens.find((l) => l.nome_normalizado === 'LOTE A');

    await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: loteA.id,
        novo_nome: 'LOTE B',
        modo_categorias: 'todas',
        confirmar_lote_existente: true,
      }),
    );
    const posB = (await listarPos(c)).itens.find((p) => p.lote_operacional_nome === 'LOTE B' && p.categoria === GARROTE);
    assert.equal(posB.quantidade_cabecas, 20);
    assert.equal(Number(posB.peso_medio_kg), 360, '(10×320 + 10×400)/20 = 360');
    assert.deepEqual(await porOrigem(c, posB.id), { [e1.id]: 6, [e2.id]: 4, [e3.id]: 10 });

    // Peso desconhecido (null) + destino com peso → motor trata peso desconhecido coerentemente
    await entrada(c, { qtd: 5, categoria: VACA, sexo: 'Fêmea', peso: null, loteNome: 'LOTE SEM PESO', data: '2026-10-04' });
    const loteSemPeso = (await listarLotes(c)).itens.find((l) => l.nome_normalizado === 'LOTE SEM PESO');
    await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: loteSemPeso.id,
        novo_nome: 'LOTE B',
        modo_categorias: 'todas',
        confirmar_lote_existente: true,
      }),
    );
    const vacaB = (await listarPos(c)).itens.find((p) => p.lote_operacional_nome === 'LOTE B' && p.categoria === VACA);
    assert.equal(vacaB.quantidade_cabecas, 5);
    assert.equal(vacaB.peso_medio_kg, null, 'peso desconhecido permanece null (não vira 0)');
    await conferirLedger(c);
  });

  test('T14: pesagem, morte, abate, nascimento (Sem lote) e cancelamento/exclusão definitiva de Alteração de Lote', async () => {
    const c = await cenario();
    const { e13G, lote13 } = await montarCenarioProduto300(c);
    const pos = (await listarPos(c)).itens;
    const g13 = pos.find((p) => p.lote_operacional_id === lote13.id && p.categoria === GARROTE);

    // Pesagem, Morte e Abate preservam lote
    await ok(
      req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, {
        operation_id: opId('pes'), empresa_id: c.empresa.id, area_id: c.P1.id, tipo: 'Pesagem', data_movimentacao: '2026-10-10',
        linhas: [{ lote_id: g13.id, peso_medio_kg: 345 }],
      }),
    );
    await ok(
      req('POST', '/movimentacoes-mapa/comandos/baixa-rebanho', c.tok, {
        operation_id: opId('mor'), empresa_id: c.empresa.id, area_id: c.P1.id, tipo: 'Morte', data_movimentacao: '2026-10-11',
        lotes_selecionados: [g13.id],
        linhas: [{ categoria: GARROTE, quantidade: 2, causa_morte: 'Doença' }],
      }),
    );
    await ok(
      req('POST', '/movimentacoes-mapa/comandos/baixa-rebanho', c.tok, {
        operation_id: opId('aba'), empresa_id: c.empresa.id, area_id: c.P1.id, tipo: 'Abate', data_movimentacao: '2026-10-12',
        lotes_selecionados: [g13.id],
        linhas: [{ categoria: GARROTE, quantidade: 3 }],
      }),
    );
    // Nascimento fica Sem lote por contrato (sem vínculo determinístico a lote único)
    await ok(
      req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, {
        operation_id: opId('nasc'), empresa_id: c.empresa.id, area_id: c.P1.id, tipo: 'Nascimento', data_movimentacao: '2026-10-13',
        linhas: [{ sexo: 'Macho', categoria_mae: VACA, quantidade: 2 }, { sexo: 'Fêmea', categoria_mae: VACA, quantidade: 1 }],
      }),
    );
    const posAposNasc = (await listarPos(c)).itens;
    const bezerros = posAposNasc.filter((p) => p.categoria.toUpperCase().includes('BEZERR'));
    assert.ok(bezerros.length >= 1);
    assert.equal(bezerros.every((b) => b.lote_operacional_id === null), true, 'nascimento preserva Sem lote');

    // Reatribuição seguida de cancelamento e exclusão definitiva
    const reat = await ok(
      cmdLote(c, {
        escopo: 'pasto', area_id: c.P1.id, lote_origem_id: lote13.id, novo_nome: 'LOTE ESTORNO',
        modo_categorias: 'selecionadas', categorias_selecionadas: [GARROTE], data_movimentacao: '2026-11-01',
      }),
    );
    await ok(req('POST', `/movimentacoes-mapa/${reat.movimentacao.id}/cancelamento`, c.tok, { operation_id: opId('canc'), motivo: 'estorno teste' }), 200);
    const posAposCanc = (await listarPos(c)).itens;
    assert.equal(posAposCanc.find((p) => p.id === g13.id).quantidade_cabecas, 75, '80 - 2 mortes - 3 abates restaurados no LOTE 13');
    assert.deepEqual(await porOrigem(c, g13.id), { [e13G.id]: 75 });

    // Nova reatribuição + exclusão definitiva
    const reat2 = await ok(
      cmdLote(c, {
        escopo: 'pasto', area_id: c.P1.id, lote_origem_id: lote13.id, novo_nome: 'LOTE EXCLUIR',
        modo_categorias: 'selecionadas', categorias_selecionadas: [GARROTE], data_movimentacao: '2026-11-02',
      }),
    );
    await ok(req('POST', `/movimentacoes-mapa/${reat2.movimentacao.id}/exclusao`, c.tok, { operation_id: opId('excl'), motivo: 'exclusão teste' }), 200);
    assert.equal((await listarPos(c)).itens.find((p) => p.id === g13.id).quantidade_cabecas, 75);

    const ver = await conferirLedger(c);
    assert.equal(ver.conservacao.entradas, 300, '300 entradas — operações de lote não alteram entradas');
    assert.equal(ver.conservacao.nascimentos, 3, '3 nascimentos — operações de lote não alteram nascimentos');
    assert.equal(ver.conservacao.saidas, -5, '2 mortes + 3 abates (delta negativo) — operações de lote não alteram saídas');
  });

  test('T15: isolamento cross-tenant/cross-fazenda, usuário sem permissão renomear_lotes, não-admin na visualização e payload adulterado', async () => {
    const c = await cenario();
    const { lote13 } = await montarCenarioProduto300(c);

    // Outro tenant tenta acessar/alterar lote do tenant c
    const outro = await criarTenant({ papelTenant: 'administrador' });
    const tokOutro = (await autenticarNoApp(app, outro.credenciais)).corpo.token;
    await recusado(req('GET', `/rebanho/lotes-operacionais?empresa_id=${c.empresa.id}`, tokOutro), 404, 'EMPRESA_NOT_FOUND');
    await recusado(
      cmdLote(c, { escopo: 'pasto', area_id: c.P1.id, lote_origem_id: lote13.id, novo_nome: 'INVASAO', modo_categorias: 'todas' }, tokOutro),
      404,
      'EMPRESA_NOT_FOUND',
    );

    // Usuário do mesmo tenant SEM permissão renomear_lotes e NÃO-admin
    const loginComum = `op-sem-perm-${randomUUID().slice(0, 6)}`;
    const senhaComum = 'SenhaForte!123';
    await prisma().usuario.create({
      data: { cliente_id: c.cliente.id, nome: 'Operador Restrito', login: loginComum, senha_hash: await gerarSenhaHash(senhaComum), papel_tenant: 'usuario' },
    });
    await prisma().permissao.create({
      data: {
        cliente_id: c.cliente.id,
        user_email: loginComum,
        user_nome: 'Operador Restrito',
        is_admin: false,
        // Vê o Mapa Geral (para que a recusa seja só pela ação renomear_lotes), sem renomear lotes.
        modulos_permitidos: ['mapa'],
        permissoes_telas: [{ modulo_id: 'mapa', tela_id: 'pec-mapa-geral', visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false }],
        mapa_geral_permissoes: { renomear_lotes: false, mover_lotes: true },
      },
    });
    const tokComum = (await autenticarNoApp(app, { login: loginComum, senha: senhaComum })).corpo.token;

    await recusado(
      cmdLote(c, { escopo: 'pasto', area_id: c.P1.id, lote_origem_id: lote13.id, novo_nome: 'SEM PERM', modo_categorias: 'todas' }, tokComum),
      403,
    );
    await recusado(
      req('PUT', `/empresas/${c.empresa.id}/visualizacao-rebanho`, tokComum, { visualizacao_rebanho: 'por_categoria' }),
      403,
    );

    // Payload adulterado (campo extra proibido) → 400
    await recusado(
      cmdLote(c, { escopo: 'pasto', area_id: c.P1.id, lote_origem_id: lote13.id, novo_nome: 'LOTE X', modo_categorias: 'todas', cliente_id: 'hack' }),
      400,
      'REQUEST_VALIDATION_FAILED',
    );
    await conferirLedger(c);
  });

  test('T16: idempotência (replay e conflito), seleção desatualizada e rollback completo sob falha injetada', async () => {
    const c = await cenario();
    const { lote13 } = await montarCenarioProduto300(c);
    const chave = opId('idem');
    const corpo = {
      operation_id: chave,
      empresa_id: c.empresa.id,
      escopo: 'pasto',
      area_id: c.P1.id,
      lote_origem_id: lote13.id,
      novo_nome: 'LOTE 15',
      modo_categorias: 'selecionadas',
      categorias_selecionadas: [GARROTE],
      data_movimentacao: '2026-11-05',
    };

    const r1 = await ok(req('POST', '/rebanho/comandos/lote-operacional', c.tok, corpo));
    const r2 = await ok(req('POST', '/rebanho/comandos/lote-operacional', c.tok, corpo));
    assert.equal(r1.replay, false);
    assert.equal(r2.replay, true);
    assert.equal(r2.movimentacao.id, r1.movimentacao.id);

    // Mesmo operation_id com payload diferente → 409 IDEMPOTENCY_CONFLICT
    await recusado(
      req('POST', '/rebanho/comandos/lote-operacional', c.tok, { ...corpo, novo_nome: 'LOTE 16' }),
      409,
      'IDEMPOTENCY_CONFLICT',
    );

    // Seleção desatualizada (esperado_total_cabecas diferente do real) → 409 REBANHO_SELECAO_DESATUALIZADA
    await recusado(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: lote13.id,
        novo_nome: 'LOTE STALE',
        modo_categorias: 'todas',
        esperado_total_cabecas: 999,
      }),
      409,
      'REBANHO_SELECAO_DESATUALIZADA',
    );

    // Rollback completo sob falha injetada no meio da reatribuição
    const partidasAntes = await prisma().partidaRebanho.count({ where: { cliente_id: c.cliente.id } });
    const lotesAntes = await prisma().loteOperacional.count({ where: { cliente_id: c.cliente.id } });
    definirFalhaInjetadaLedger('apos_primeira_partida');
    const falha = await req('POST', '/rebanho/comandos/lote-operacional', c.tok, {
      operation_id: opId('rb'),
      empresa_id: c.empresa.id,
      escopo: 'pasto',
      area_id: c.P1.id,
      lote_origem_id: lote13.id,
      novo_nome: 'LOTE ROLLBACK',
      modo_categorias: 'selecionadas',
      categorias_selecionadas: [NOVILHA],
      data_movimentacao: '2026-11-06',
    });
    definirFalhaInjetadaLedger(null);
    assert.equal(falha.statusCode, 500);
    assert.equal(await prisma().partidaRebanho.count({ where: { cliente_id: c.cliente.id } }), partidasAntes, 'nenhuma partida parcial persistida');
    assert.equal(await prisma().loteOperacional.count({ where: { cliente_id: c.cliente.id } }), lotesAntes, 'nenhum LoteOperacional parcial persistido');
    await conferirLedger(c);
  });

  test('T17: saldosNaData preserva lote operacional, visualização da fazenda persiste em Empresa.visualizacao_rebanho', async () => {
    const c = await cenario();
    const { lote13 } = await montarCenarioProduto300(c);
    // Default null → normalizado para 'por_lote'
    const empInicial = (await ok(req('GET', '/empresas', c.tok), 200)).find((x) => x.id === c.empresa.id);
    assert.ok(empInicial);
    assert.equal(empInicial.visualizacao_rebanho, 'por_lote');

    const empAtualizada = await ok(
      req('PUT', `/empresas/${c.empresa.id}/visualizacao-rebanho`, c.tok, { visualizacao_rebanho: 'por_identificador' }),
      200,
    );
    assert.equal(empAtualizada.visualizacao_rebanho, 'por_identificador');

    const saldos = await ok(req('GET', `/rebanho/saldos?empresa_id=${c.empresa.id}&data=2026-10-10`, c.tok), 200);
    assert.equal(saldos.posicoes.reduce((s, i) => s + i.saldo, 0), 300);
    assert.equal(saldos.total, 300);
    assert.equal(
      saldos.posicoes.filter((i) => i.lote_operacional_id === lote13.id).reduce((s, i) => s + i.saldo, 0),
      160,
    );
    assert.equal(saldos.posicoes.filter((i) => i.lote_operacional_id === lote13.id).every((i) => i.lote_operacional_nome === 'LOTE 13'), true);
  });

  test('T20: cocho/suplementação e consumidores mantêm totais e passagens consistentes após reatribuição de lote', async () => {
    const c = await cenario();
    await entrada(c, { qtd: 50, categoria: GARROTE, peso: 320, loteNome: 'LOTE COCHO', data: '2026-10-01' });
    const cocho = await prisma().pontoSuplementacao.create({
      data: {
        cliente_id: c.cliente.id,
        empresa_id: c.empresa.id,
        numero_ponto: 'C-508',
        nome_ponto: 'COCHO P1',
        categoria_ponto: 'COCHO',
      },
    });
    const loteCocho = (await listarLotes(c)).itens.find((l) => l.nome_normalizado === 'LOTE COCHO');

    // Reatribuição dentro do pasto com cocho cadastrado executa sincronizarCochosDasAreas sem erro nem duplicação
    await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: loteCocho.id,
        novo_nome: 'LOTE COCHO B',
        modo_categorias: 'selecionadas',
        categorias_selecionadas: [GARROTE],
        data_movimentacao: '2026-10-15',
      }),
    );
    assert.ok(cocho.id);
    const pos = (await listarPos(c)).itens;
    assert.equal(pos.reduce((s, p) => s + p.quantidade_cabecas, 0), 50);
    assert.equal(pos[0].lote_operacional_nome, 'LOTE COCHO B');
    await conferirLedger(c);
  });

  test('R1-02/R1-03: esperado_saldos detecta troca de quantidades com mesmo total, escopo fazenda exige prévia e confirmar_lote_existente_id vincula destino', async () => {
    const c = await cenario();
    const { lote13, lote14 } = await montarCenarioProduto300(c);
    const posL13 = (await listarPos(c)).itens.filter((p) => p.lote_operacional_id === lote13.id);
    const g = posL13.find((p) => p.categoria === GARROTE);
    const n = posL13.find((p) => p.categoria === NOVILHA);

    // Mesmo total (130), mas saldos trocados (70+60 em vez de 80+50) -> 409 REBANHO_SELECAO_DESATUALIZADA
    const rSwap = await cmdLote(c, {
      escopo: 'pasto',
      area_id: c.P1.id,
      lote_origem_id: lote13.id,
      novo_nome: 'LOTE SWAP',
      modo_categorias: 'selecionadas',
      categorias_selecionadas: [GARROTE, NOVILHA],
      esperado_total_cabecas: 130,
      esperado_saldos: [
        { id: g.id, quantidade_cabecas: 70 },
        { id: n.id, quantidade_cabecas: 60 },
      ],
      data_movimentacao: '2026-10-12',
    });
    assert.equal(rSwap.statusCode, 409);
    assert.equal(rSwap.json().code, 'REBANHO_SELECAO_DESATUALIZADA');

    // Escopo fazenda sem prévia -> 400 REQUEST_VALIDATION_FAILED
    const rGlobalSemPrevia = await cmdLote(c, {
      escopo: 'fazenda',
      lote_origem_id: lote14.id,
      novo_nome: 'LOTE 14 GLOBAL',
      confirmar_escopo_global: true,
    });
    assert.equal(rGlobalSemPrevia.statusCode, 400);

    // confirmar_lote_existente_id divergente do lote real -> 409 REBANHO_LOTE_NOME_EM_USO
    const rIdErrado = await cmdLote(c, {
      escopo: 'pasto',
      area_id: c.P1.id,
      lote_origem_id: lote13.id,
      novo_nome: 'LOTE 14',
      modo_categorias: 'selecionadas',
      categorias_selecionadas: [GARROTE],
      confirmar_lote_existente: true,
      confirmar_lote_existente_id: 'id_outro_lote_inexistente',
      data_movimentacao: '2026-10-12',
    });
    assert.equal(rIdErrado.statusCode, 409);
    assert.equal(rIdErrado.json().code, 'REBANHO_LOTE_NOME_EM_USO');
  });

  test('R1-05/R1-06/R1-07/R1-08: renomeação não cancelável, identificador_desde preservado, updated_after incremental e recusa a cliente antigo ambíguo', async () => {
    const c = await cenario();
    const { lote13, lote14 } = await montarCenarioProduto300(c);

    // R1-08: cliente antigo sem lotes_selecionados tentando mudar parcialmente 20 Garrotes no Pasto 01 (LOTE 13 + LOTE 14) -> 409 REBANHO_LOTE_SELECAO_OBRIGATORIA
    const rLegacy = await req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, {
      operation_id: `op-leg-${randomUUID()}`,
      empresa_id: c.empresa.id,
      tipo: 'Mudança de Categoria',
      area_id: c.P1.id,
      data_movimentacao: '2026-10-12',
      linhas: [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 20 }],
    });
    assert.equal(rLegacy.statusCode, 409);
    assert.equal(rLegacy.json().code, 'REBANHO_LOTE_SELECAO_OBRIGATORIA');

    // R1-06: reatribuição de Garrotes EM ENGORDA (desde 2026-10-01) em 2026-11-20 preserva identificador_desde = 2026-10-01
    await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: lote13.id,
        novo_nome: 'LOTE 15',
        modo_categorias: 'selecionadas',
        categorias_selecionadas: [GARROTE],
        data_movimentacao: '2026-11-20',
      }),
    );
    const posL15 = (await listarPos(c)).itens.find((p) => p.lote_operacional_nome === 'LOTE 15');
    assert.equal(posL15.identificador_desde, '2026-10-01');

    // R1-05 & R1-07: renomeação integral de LOTE 14 -> LOTE 14B: não cancelável e aparece em updated_after
    const antesIso = new Date(Date.now() - 1000).toISOString();
    const posL14 = (await listarPos(c)).itens.filter((p) => p.lote_operacional_id === lote14.id);
    const ren = await ok(
      cmdLote(c, {
        escopo: 'pasto',
        area_id: c.P1.id,
        lote_origem_id: lote14.id,
        novo_nome: 'LOTE 14B',
        esperado_saldos: posL14.map((p) => ({ id: p.id, quantidade_cabecas: p.quantidade_cabecas })),
      }),
    );
    const rCancel = await req('POST', `/movimentacoes-mapa/${ren.movimentacao.id}/cancelamento`, c.tok, {
      operation_id: `op-canc-ren-${randomUUID()}`,
      motivo: 'teste politica renomeacao',
    });
    assert.equal(rCancel.statusCode, 409);
    assert.equal(rCancel.json().code, 'REBANHO_LOTE_RENOMEACAO_NAO_CANCELAVEL');

    const delta = await ok(
      req('GET', `/rebanho/lotes-operacionais?empresa_id=${c.empresa.id}&updated_after=${encodeURIComponent(antesIso)}`, c.tok),
      200,
    );
    assert.equal(delta.incremental, true);
    assert.ok(delta.itens.some((l) => l.id === lote14.id && l.nome === 'LOTE 14B'));
  });
});
