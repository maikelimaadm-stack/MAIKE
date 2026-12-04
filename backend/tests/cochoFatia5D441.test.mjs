/**
 * D-PROD-441 — cocho, fatia 5: a LEITURA de cocho como AJUSTE no servidor. PostgreSQL real + HTTP autenticado.
 *
 * Relógio de teste: MAIKE_TESTE_AGORA = 2027-06-15T15:00:00Z (12:00 em São Paulo) — o runner o define; rodando este
 * arquivo sozinho, o próprio arquivo fixa o mesmo instante.
 *
 * Montagem (os helpers de cochoFatia4D440): um grupo (200 cab, 62,8 kg/dia, fator 1) no pasto A, do cocho; o
 * abastecimento do dia 0 põe 462 kg (sobra 0) → base 462. No dia 3 o esperado é 273,6 (tolerância 69,3 = 15%).
 *
 * T5-01  leitura de 150 no dia 3 (desvio −26,753) SEM motivo → 400 `motivo_desvio`/`required`, nada gravado; com motivo
 *        da lista errada (PASTO_BOM) → 400 `enum`, nada gravado; com PASTO_FRACO → 201, o `saldo_ponto` do evento vira
 *        { dia 3, 150 } e o nível no dia 5 = 150 − 62,8 × 2 = 24,4 (L2)
 * T5-02  "mais sal": 400 no dia 3 (desvio +27,359) com motivo do menos (PASTO_FRACO) → 400 `enum`; com GADO_SAIU → 201
 * T5-03  leitura DENTRO (250, desvio −5,108), sem motivo e SEM `acesso` → 201, sem acesso na resposta nem no banco
 *        (fatia 5b: a coluna saiu); o `saldo_ponto` NÃO muda (continua a base) e o nível segue a conta
 *        (dia 5 = 462 − 62,8 × 5 = 148); a borda (desvio 15) também é dentro
 * T5-04  leitura antiga (escore/acesso/estrutura, sem kg) → 201, gravada como veio menos o acesso (fatia 5b: aceito e
 *        ignorado); o nível não muda
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, posicaoDaEntrada } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { saldoDoNivel } from '../src/modules/suplementacaoEventos/saldoDoCocho.js';

process.env.MAIKE_TESTE_AGORA ??= '2027-06-15T15:00:00.000Z';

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

const COMANDO = '/suplementacao-eventos/comandos/lancamento-com-lotes';
const chamar = (method, url, token, payload) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const op = (p = 'op') => `${p}-${randomUUID()}`;
const ok = (r, status = 201) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
const motivo = (r) => r.json().reason ?? r.json().details?.reason ?? null;
const campo = (r) => r.json().field ?? r.json().details?.field ?? null;

const BOI = 'Boi 25 a 36 meses';
/** Os dias da missão (dia 0 = o abastecimento). */
const D = { 0: '2027-06-01', 3: '2027-06-04', 5: '2027-06-06' };
const BASE = 462;
const BASE_PONTO = { dia: D[0], kg: BASE, origem: 'abastecimento' };

let seq = 0;
/** Tenant administrador, fazenda (São Paulo, no ledger), o pasto A (do cocho) e um cocho. */
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  seq += 1;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: 'ST-1', nome: 'SETOR' } });
  const A = await prisma().areaPastagem.create({
    data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: 'PT-A', nome: 'PASTO A', tamanho_hectares: 10 },
  });
  const cocho = await prisma().pontoSuplementacao.create({
    data: { cliente_id: c, empresa_id: e.id, numero_ponto: `F5-${seq}-${randomUUID().slice(0, 6)}`, nome_ponto: `COCHO ${seq}`, categoria_ponto: 'COCHO' },
  });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { adm, c, e, setor, A, ponto: cocho.id, token: corpo.token };
};

/** Entrada de gado pelo cadastro (cria a partida na linha do tempo); devolve a posição (pasto × categoria). */
const entrada = async (x, { area, cabecas, categoria = BOI, peso = 330, nome = 'LOTE' }) => {
  const r = await chamar('POST', '/lotes', x.token, {
    empresa_id: x.e.id, nome, quantidade_cabecas: cabecas, categoria, sexo: 'Macho', setor_id: x.setor.id, area_destino_id: area.id, area_atual_id: area.id,
    data_entrada: '2027-05-01', tipo: 'Compra', status: 'Ativo', peso_medio_kg: peso,
  });
  assert.equal(r.statusCode, 201, r.body);
  const lote = r.json();
  const posicao = await posicaoDaEntrada(x.c, lote.id, area.id);
  assert.ok(posicao, 'posição da entrada');
  return { lote, posicao };
};

/** Lançamento do cocho no pasto A. */
const lancar = (x, { data, kg, grupos, evento = {}, chave = op('lanc') }) => chamar('POST', COMANDO, x.token, {
  operation_id: chave,
  evento: {
    empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, ponto_nome: 'Cocho 1', area_id: x.A.id, area_ids: [x.A.id], data_lancamento: data,
    produto: 'Proteinado', quantidade_total_kg: kg, dias_periodo: null, consumo_diario_grupo_kg: null,
    total_cabecas_afetadas: grupos.reduce((t, g) => t + g.cabecas, 0),
    base_consumo: 'G_CAB_DIA', consumo_esperado_g_cab_dia: 314, ...evento,
  },
  lotes: grupos.map((g) => ({
    empresa_id: x.e.id, posicao_id: g.posicao.id, lote_id: null, lote_nome: g.posicao.nome, data_lancamento: data,
    percentual_consumo_lote: 1 / grupos.length, fator_consumo: 1, cabecas_na_area: g.cabecas, consumo_esperado_pv_lote_kg: g.esperadoKgDia,
    dias_periodo: null, dias_ativos_periodo: null, animal_dias_periodo: null, consumo_unitario_dia: null, consumo_por_cabeca_dia_kg: null,
    consumo_total_lote_periodo_kg: null,
  })),
});

const eventoDb = async (id) => (await prisma().suplementacaoEvento.findUnique({ where: { id } })).dados;
const leiturasDb = (x) => prisma().leituraCocho.findMany({ where: { cliente_id: x.c }, orderBy: { createdAt: 'asc' } });
const proximo = (v, esperado, msg, tol = 1e-4) => assert.ok(Math.abs(Number(v) - esperado) <= tol, `${msg ?? ''} ${v} ≉ ${esperado}`);

/** O ciclo da missão: 200 cab × 0,314 = 62,8 kg/dia (fator 1) no pasto A; 462 kg no dia 0 (sobra 0) → base 462. */
const montarCiclo = async (x) => {
  const a = await entrada(x, { area: x.A, cabecas: 200, nome: 'BOIS' });
  const l = ok(await lancar(x, { data: D[0], kg: BASE, evento: { sobra_kg: 0 }, grupos: [{ posicao: a.posicao, cabecas: 200, esperadoKgDia: 62.8 }] }));
  const ev = await eventoDb(l.evento.id);
  assert.deepEqual(ev.ritmo_trechos, [{ de: D[0], ritmo_kg_dia: 62.8 }], 'um grupo: ritmo 62,8 desde o abastecimento');
  assert.deepEqual(ev.saldo_ponto, BASE_PONTO, 'o ponto do nível é a base');
  return { posA: a.posicao, evento: l.evento };
};

/** A leitura que o app novo manda (escore e estrutura calculados; SEM `acesso`). */
const ler = (x, { dia = D[3], kg, esperado = 273.6, desvio, motivoDesvio, escore = 'ADEQUADO', cochoPrecisa = 'NADA', chave = op('leit'), extra = {} }) =>
  chamar('POST', '/leituras-cocho', x.token, {
    operation_id: chave, empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, data_leitura: dia, escore, estrutura: 'BOA',
    sobra_estimada_kg: kg, sobra_esperada_kg: esperado, desvio_percentual: desvio, cocho_precisa: cochoPrecisa,
    ...(motivoDesvio !== undefined ? { motivo_desvio: motivoDesvio } : {}), ...extra,
  });

describe('D-PROD-441 — a leitura como ajuste no servidor', () => {
  test('T5-01 150 no dia 3 (−26,753): sem motivo → 400 required; PASTO_BOM → 400 enum; PASTO_FRACO → 201, ponto {dia 3, 150}, nível dia 5 = 24,4', async () => {
    const x = await cenario();
    const m = await montarCiclo(x);

    const semMotivo = await ler(x, { kg: 150, desvio: -26.753 });
    assert.equal(semMotivo.statusCode, 400, semMotivo.body);
    assert.deepEqual([campo(semMotivo), motivo(semMotivo)], ['motivo_desvio', 'required']);
    assert.equal((await leiturasDb(x)).length, 0, 'sem motivo: nada gravado');
    assert.deepEqual((await eventoDb(m.evento.id)).saldo_ponto, BASE_PONTO, 'sem motivo: o ponto não muda');

    const ladoErrado = await ler(x, { kg: 150, desvio: -26.753, motivoDesvio: 'PASTO_BOM' });
    assert.equal(ladoErrado.statusCode, 400, ladoErrado.body);
    assert.deepEqual([campo(ladoErrado), motivo(ladoErrado)], ['motivo_desvio', 'enum']);
    assert.equal((await leiturasDb(x)).length, 0, 'motivo do outro lado: nada gravado');
    assert.deepEqual((await eventoDb(m.evento.id)).saldo_ponto, BASE_PONTO, 'motivo do outro lado: o ponto não muda');

    const leitura = ok(await ler(x, { kg: 150, desvio: -26.753, motivoDesvio: 'PASTO_FRACO' }));
    assert.equal(leitura.sobra_estimada_kg, 150);
    assert.equal(leitura.sobra_esperada_kg, 273.6);
    assert.equal(leitura.desvio_percentual, -26.753);
    assert.equal(leitura.motivo_desvio, 'PASTO_FRACO');
    assert.equal(leitura.cocho_precisa, 'NADA');
    assert.equal(leitura.escore, 'ADEQUADO');
    assert.equal(Object.hasOwn(leitura, 'acesso'), false, 'fatia 5b: a leitura não tem mais acesso');
    const gravadas = await leiturasDb(x);
    assert.equal(gravadas.length, 1);
    assert.equal(Number(gravadas[0].desvio_percentual), -26.753);

    const ev = await eventoDb(m.evento.id);
    assert.equal(ev.saldo_ponto?.dia, D[3], 'a leitura fora vira o ponto medido (dia 3)');
    proximo(ev.saldo_ponto?.kg, 150, 'ponto medido');
    assert.equal(ev.saldo_ponto?.origem, 'leitura');
    assert.equal(ev.dias_periodo ?? null, null, 'a leitura NÃO fecha o ciclo');
    const nivel = saldoDoNivel({ evento: ev, hoje: D[5] });
    assert.ok(nivel, 'nível pelas passagens');
    assert.equal(nivel.saldoKg, 24.4, 'L2: 150 − 62,8 × 2');
    assert.equal(nivel.ritmoKgDia, 62.8);
  });

  test('T5-02 "mais sal" 400 no dia 3 (+27,359): motivo do menos → 400 enum; GADO_SAIU → 201 e vira ponto', async () => {
    const x = await cenario();
    const m = await montarCiclo(x);
    const errado = await ler(x, { kg: 400, desvio: 27.359, motivoDesvio: 'PASTO_FRACO', escore: 'CHEIO' });
    assert.equal(errado.statusCode, 400, errado.body);
    assert.deepEqual([campo(errado), motivo(errado)], ['motivo_desvio', 'enum']);
    assert.equal((await leiturasDb(x)).length, 0);
    const certo = ok(await ler(x, { kg: 400, desvio: 27.359, motivoDesvio: 'GADO_SAIU', escore: 'CHEIO' }));
    assert.deepEqual([certo.motivo_desvio, certo.escore, certo.desvio_percentual], ['GADO_SAIU', 'CHEIO', 27.359]);
    const ev = await eventoDb(m.evento.id);
    assert.equal(ev.saldo_ponto?.dia, D[3]);
    proximo(ev.saldo_ponto?.kg, 400, 'ponto medido');
  });

  test('T5-03 DENTRO (250, −5,108) sem motivo e sem acesso → 201 sem acesso (fatia 5b); o ponto continua a base; a borda (15) é dentro', async () => {
    const x = await cenario();
    const m = await montarCiclo(x);
    const leitura = ok(await ler(x, { kg: 250, desvio: -5.108 }));
    assert.deepEqual([leitura.motivo_desvio, leitura.desvio_percentual], [null, -5.108]);
    assert.equal(Object.hasOwn(leitura, 'acesso'), false, 'fatia 5b: sem acesso na resposta');
    const [gravada] = await leiturasDb(x);
    assert.equal(Object.hasOwn(gravada, 'acesso'), false, 'fatia 5b: sem acesso no banco');
    let ev = await eventoDb(m.evento.id);
    assert.deepEqual(ev.saldo_ponto, BASE_PONTO, 'dentro: o ponto NÃO muda (continua a base)');
    assert.equal(saldoDoNivel({ evento: ev, hoje: D[5] })?.saldoKg, 148, 'o nível segue a conta: 462 − 62,8 × 5');

    // A borda: |desvio| = 15 não é fora (o valor gravado decide).
    ok(await ler(x, { kg: 342.9, desvio: 15 }));
    ev = await eventoDb(m.evento.id);
    assert.deepEqual(ev.saldo_ponto, BASE_PONTO, 'na borda: o ponto NÃO muda');
    assert.equal((await leiturasDb(x)).length, 2);
  });

  test('T5-04 leitura antiga (escore/acesso/estrutura, sem kg) → 201 como veio, com o acesso aceito e ignorado (fatia 5b); o nível não muda', async () => {
    const x = await cenario();
    const m = await montarCiclo(x);
    const r = await chamar('POST', '/leituras-cocho', x.token, {
      empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, data_leitura: D[3], escore: 'VAZIO', acesso: 'RUIM', estrutura: 'QUEBRADA', observacoes: 'app antigo',
    });
    const leitura = ok(r);
    assert.deepEqual(
      [leitura.escore, leitura.estrutura, leitura.sobra_estimada_kg, leitura.desvio_percentual, leitura.motivo_desvio],
      ['VAZIO', 'QUEBRADA', null, null, null],
    );
    assert.equal(Object.hasOwn(leitura, 'acesso'), false, 'fatia 5b: o acesso do app antigo é ignorado e não volta');
    const [gravada] = await leiturasDb(x);
    assert.deepEqual([gravada.escore, gravada.estrutura], ['VAZIO', 'QUEBRADA']);
    assert.equal(Object.hasOwn(gravada, 'acesso'), false, 'fatia 5b: nada de acesso no banco');
    assert.deepEqual((await eventoDb(m.evento.id)).saldo_ponto, BASE_PONTO, 'sem kg: o ponto não muda');
  });
});
