/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — CONCORRÊNCIA entre a troca de modelo e os comandos, e o
 * limite da correção de entrada migrada.
 *
 *  1. Ida: a ativação (migração) segura a `Empresa FOR UPDATE` sem ter feito commit; uma baixa chega nesse meio-tempo
 *     e espera. Depois do commit ela roda INTEIRA no modelo novo (partidas com origem, verificação íntegra) — nunca a
 *     implementação antiga sobre grupos já migrados.
 *  2. Volta: o mesmo no sentido contrário — a baixa que esperou a volta roda inteira no modelo antigo (nenhuma partida
 *     ativa com origem).
 *     A espera é provada no banco (`pg_stat_activity`: a conexão do comando aguarda trava) antes do commit, então a
 *     ordem é determinística: o comando lê o modelo DEPOIS de obter a trava da empresa.
 *  3. Correção de entrada: a entrada trazida pela migração não se corrige no modelo novo (motivo `entrada_migrada`,
 *     a volta restaura a partida como a migração gravou); a entrada lançada depois da ativação se corrige e a volta
 *     segue passando.
 *
 * PostgreSQL real, HTTP autenticado, dados sintéticos.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { env } from '../src/config/env.js';
import { migrarNaTransacao, OPCOES_TRANSACAO_MODELO_NOVO } from '../src/modules/rebanhoLedger/rebanhoLedgerModeloNovo.js';
import { voltarNaTransacao } from '../src/modules/rebanhoLedger/rebanhoLedgerVolta.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const NODE_ENV_ORIGINAL = process.env.NODE_ENV;
const TRAVA_ORIGINAL = env.rebanhoModeloNovoAtivacao;
before(async () => {
  process.env.NODE_ENV = 'test';
  app = await criarApp();
  await app.ready();
});
after(async () => {
  env.rebanhoModeloNovoAtivacao = TRAVA_ORIGINAL;
  process.env.NODE_ENV = NODE_ENV_ORIGINAL;
  await limparBanco(); // não deixa rastreio da migração para os próximos arquivos
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  env.rebanhoModeloNovoAtivacao = true;
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const opId = () => `op-${randomUUID()}`;
const ok = async (r, status = 201) => {
  const x = await r;
  assert.equal(x.statusCode, status, x.body);
  return x.json();
};
const BOI = 'Boi 25 a 36 meses';

/** Empresa no ledger (modo entradas), ainda no modelo antigo, com três pastos. */
const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await p.empresa.create({ data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  let n = 0;
  const area = (nome) => {
    n += 1;
    return p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  };
  const c = { cliente: adm.cliente, usuario: adm.usuario, tok, empresa, setor, A: await area('PASTO A'), B: await area('PASTO B'), C: await area('PASTO C') };
  await ok(req('POST', '/rebanho/ativacao', tok, { operation_id: opId(), empresa_id: empresa.id, modo: 'entradas' }));
  return c;
};
/** Contexto de serviço do administrador (para rodar a migração/volta numa transação deste teste). */
const contexto = (c) => ({ requestId: `teste-${randomUUID()}`, auth: { clienteId: c.cliente.id, usuarioId: c.usuario.id, login: c.usuario.login ?? null } });
const entrada = (c, { qtd, area, data, peso = 300 }) => ok(req('POST', '/lotes', c.tok, {
  empresa_id: c.empresa.id, quantidade_cabecas: qtd, categoria: BOI, sexo: 'Macho', setor_id: c.setor.id, area_entrada_id: area.id, area_atual_id: area.id,
  data_entrada: data, motivo_entrada: 'Compra', status: 'Ativo', peso_medio_kg: peso,
}));
const baixa = (c, area, dia, quantidade) =>
  req('POST', '/movimentacoes-mapa/comandos/baixa-rebanho', c.tok, { operation_id: opId(), tipo: 'Morte', empresa_id: c.empresa.id, area_id: area.id, data_movimentacao: dia, linhas: [{ categoria: BOI, quantidade, causa_morte: 'Doença' }] });
const simular = (c) => ok(req('POST', '/rebanho/modelo-novo/simulacao', c.tok, { empresa_id: c.empresa.id }), 200);
const ativar = (c, assinatura) => ok(req('POST', '/rebanho/modelo-novo/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, assinatura_simulacao: assinatura }));
const voltar = (c) => ok(req('POST', '/rebanho/modelo-novo/volta', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, motivo: 'teste de concorrência' }), 200);
const verificar = async (c, modelo) => {
  const v = await ok(req('GET', `/rebanho/verificacao?empresa_id=${c.empresa.id}`, c.tok), 200);
  assert.equal(v.integro, true, JSON.stringify(v));
  assert.equal(v.modelo, modelo);
  if (modelo) assert.equal(v.partidas_sem_origem, 0);
  return v;
};
const partidas = (c) => prisma().partidaRebanho.findMany({ where: { cliente_id: c.cliente.id, empresa_id: c.empresa.id }, include: { evento: true } });
const total = async (c) => (await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id, empresa_id: c.empresa.id } })).reduce((t, p) => t + p.quantidade_cabecas, 0);

/** Espera (no banco) uma conexão deste banco parada em trava — o comando concorrente chegou e está esperando. */
const esperarComandoTravado = async () => {
  for (let i = 0; i < 200; i += 1) {
    const [r] = /** @type {Array<{n: bigint|number}>} */ (await prisma().$queryRaw`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`);
    if (Number(r.n) > 0) return;
    await new Promise((res) => setTimeout(res, 25));
  }
  assert.fail('o comando concorrente não chegou a esperar a trava da empresa');
};

/**
 * Roda `troca` (migração ou volta) numa transação; com ela gravada e SEM commit, dispara `comando` e só faz commit
 * quando o comando está parado na trava. Devolve a resposta do comando.
 */
const comandoDuranteATroca = async (troca, comando) => {
  let pendente = null;
  await prisma().$transaction(async (tx) => {
    await troca(tx);
    pendente = comando();
    await esperarComandoTravado();
  }, OPCOES_TRANSACAO_MODELO_NOVO);
  return pendente;
};

// ═══ Troca de modelo × comando concorrente ══════════════════════════════════

describe('Modelo novo — comando concorrente com a troca de modelo', () => {
  test('C1: baixa que chega durante a ATIVAÇÃO espera e roda inteira no modelo novo', async () => {
    const c = await cenario();
    await entrada(c, { qtd: 10, area: c.A, data: '2026-10-01' });
    const sim = await simular(c);
    assert.equal(sim.pode_ativar, true, JSON.stringify(sim));

    const r = await comandoDuranteATroca(
      (tx) => migrarNaTransacao(tx, contexto(c), { empresaId: c.empresa.id, modo: 'ativacao', operationKey: opId(), assinaturaSimulacao: sim.assinatura }),
      () => baixa(c, c.A, '2026-11-02', 3),
    );
    assert.equal(r.statusCode, 201, r.body);

    const ativacao = await prisma().rebanhoLedgerAtivacao.findUnique({ where: { cliente_id_empresa_id: { cliente_id: c.cliente.id, empresa_id: c.empresa.id } } });
    assert.equal(ativacao.modelo, 'pasto_categoria');
    const morte = (await partidas(c)).filter((x) => x.evento.tipo === 'MORTE');
    assert.ok(morte.length > 0);
    assert.deepEqual(morte.filter((x) => !x.origem_id).map((x) => x.id), [], 'a baixa gravou no modelo novo (partidas com origem)');
    assert.equal(morte[0].evento.dados?.modelo, 'pasto_categoria', 'o evento é do modelo novo');
    assert.equal(await total(c), 7);
    await verificar(c, 'pasto_categoria');
  });

  test('C2: baixa que chega durante a VOLTA espera e roda inteira no modelo antigo', async () => {
    const c = await cenario();
    await entrada(c, { qtd: 10, area: c.A, data: '2026-10-01' });
    const sim = await simular(c);
    await ativar(c, sim.assinatura);
    await verificar(c, 'pasto_categoria');

    const r = await comandoDuranteATroca(
      (tx) => voltarNaTransacao(tx, contexto(c), { empresaId: c.empresa.id, operationKey: opId(), motivo: 'volta concorrente' }),
      () => baixa(c, c.A, '2026-11-02', 3),
    );
    assert.equal(r.statusCode, 201, r.body);

    const ativacao = await prisma().rebanhoLedgerAtivacao.findUnique({ where: { cliente_id_empresa_id: { cliente_id: c.cliente.id, empresa_id: c.empresa.id } } });
    assert.notEqual(ativacao.modelo, 'pasto_categoria');
    const ativas = (await partidas(c)).filter((x) => x.ativa);
    assert.deepEqual(ativas.filter((x) => x.origem_id).map((x) => x.id), [], 'nenhuma partida ativa com origem depois da volta');
    const morte = ativas.filter((x) => x.evento.tipo === 'MORTE');
    assert.ok(morte.length > 0);
    assert.equal(morte[0].evento.dados?.modelo ?? null, null, 'o evento é do modelo antigo');
    assert.equal(await total(c), 7);
    await verificar(c, undefined);
  });
});

// ═══ Correção de entrada migrada ═══════════════════════════════════════════

describe('Modelo novo — correção de entrada e volta', () => {
  test('C3: entrada migrada não se corrige (entrada_migrada); a lançada depois da ativação se corrige e a volta passa', async () => {
    const c = await cenario();
    const migrada = await entrada(c, { qtd: 10, area: c.A, data: '2026-10-01' });
    const sim = await simular(c);
    await ativar(c, sim.assinatura);

    const elegibilidade = await ok(req('GET', `/lotes/${migrada.id}/elegibilidade-correcao-entrada`, c.tok), 200);
    assert.equal(elegibilidade.elegivel, false);
    assert.equal(elegibilidade.motivo, 'entrada_migrada');
    assert.ok(elegibilidade.detalhes?.migracao_id);
    const atual = (await ok(req('GET', `/lotes/${migrada.id}`, c.tok), 200)).updated_date;
    const recusada = await req('POST', `/lotes/${migrada.id}/correcao-entrada`, c.tok, {
      operation_id: opId(), motivo: 'quantidade errada', estado_esperado: { updated_date: atual }, campos: { quantidade: 12 },
    });
    assert.equal(recusada.statusCode, 409, recusada.body);
    assert.equal(recusada.json().code, 'LOTE_CORRECAO_ENTRADA_BLOQUEADA');
    assert.equal(recusada.json().details?.motivo, 'entrada_migrada');

    // Entrada lançada no modelo novo: corrige quantidade e pasto normalmente.
    const nova = await entrada(c, { qtd: 5, area: c.B, data: '2026-10-05' });
    const elegivel = await ok(req('GET', `/lotes/${nova.id}/elegibilidade-correcao-entrada`, c.tok), 200);
    assert.equal(elegivel.elegivel, true, JSON.stringify(elegivel));
    const atualNova = (await ok(req('GET', `/lotes/${nova.id}`, c.tok), 200)).updated_date;
    await ok(req('POST', `/lotes/${nova.id}/correcao-entrada`, c.tok, {
      operation_id: opId(), motivo: 'pasto errado', estado_esperado: { updated_date: atualNova }, campos: { quantidade: 7, area_entrada_id: c.C.id },
    }), 200);
    assert.equal(await total(c), 17);
    await verificar(c, 'pasto_categoria');

    // A volta confere e passa; a entrada migrada volta como foi lançada e a corrigida fica corrigida.
    await voltar(c);
    assert.equal(await total(c), 17);
    const ativas = (await partidas(c)).filter((x) => x.ativa);
    assert.deepEqual(ativas.filter((x) => x.origem_id).map((x) => x.id), []);
    await verificar(c, undefined);
  });
});
