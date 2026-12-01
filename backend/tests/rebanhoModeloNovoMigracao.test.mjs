/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — a MIGRAÇÃO de uma fazenda para o modelo novo
 * (`POST /rebanho/modelo-novo/simulacao` e `/ativacao`, pacote WP-C).
 *
 * O histórico é feito com os COMANDOS REAIS do modelo antigo (cadastro de entrada, ativação do ledger,
 * transferência, morte, nascimento, pesagem, mudança de categoria, junção e cancelamentos, pelas rotas HTTP). Depois
 * da ativação, a prova é INDEPENDENTE do cálculo da migração: este arquivo relê o banco e confere, em todo dia do
 * histórico, os totais por empresa, pasto, categoria e pasto × categoria e o peso por grupo, contra o retrato tirado
 * antes; eventos e entradas intactos; origens sem negativo; origens esperadas nos casos de junção, nascimento,
 * mudança e transferência ida e volta. PostgreSQL real, HTTP autenticado, dados sintéticos.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { env } from '../src/config/env.js';
import { normal } from '../src/modules/rebanhoLedger/rebanhoLedgerNucleo.js';
import { definirDivergenciaInjetadaMigracao } from '../src/modules/rebanhoLedger/rebanhoLedgerModeloNovo.js';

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
  definirDivergenciaInjetadaMigracao(false);
  env.rebanhoModeloNovoAtivacao = TRAVA_ORIGINAL;
  process.env.NODE_ENV = NODE_ENV_ORIGINAL;
  await limparBanco(); // não deixa rastreio da migração para os próximos arquivos
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  definirDivergenciaInjetadaMigracao(false);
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
const GARROTE = 'Garrote 13 a 24 meses';
const VACA = 'Vaca + 36 meses';

const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const comum = await p.usuario.create({
    data: { cliente_id: adm.cliente.id, nome: 'Comum', login: `comum-${randomUUID().slice(0, 8)}`, senha_hash: (await p.usuario.findUnique({ where: { id: adm.usuario.id } })).senha_hash, papel_tenant: 'usuario' },
  });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const tokComum = (await autenticarNoApp(app, { login: comum.login, senha: adm.credenciais.senha })).corpo.token;
  const empresa = await p.empresa.create({ data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  let n = 0;
  const area = (nome, emp = empresa) => {
    n += 1;
    return p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: emp.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  };
  return { cliente: adm.cliente, tok, tokComum, empresa, setor, area };
};
const entrada = async (c, { nome, qtd, area, categoria = BOI, sexo = 'Macho', peso = 400, data = '2026-10-25', empresa = c.empresa, extra = {} }) => {
  const r = await req('POST', '/lotes', c.tok, {
    empresa_id: empresa.id, nome, quantidade_cabecas: qtd, categoria, sexo, setor_id: c.setor.id, area_entrada_id: area.id, area_atual_id: area.id,
    data_entrada: data, motivo_entrada: 'Compra', status: 'Ativo', ...(peso !== null ? { peso_medio_kg: peso } : {}), ...extra,
  });
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};
const ativarLedger = (c, empresa = c.empresa) => ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: empresa.id, modo: 'entradas' }));
const posicoesAntigas = async (c, empresa = c.empresa) => (await req('GET', `/rebanho/posicoes?empresa_id=${empresa.id}&incluir_vazias=true`, c.tok)).json().itens;
const posDe = async (c, lote, area) => (await posicoesAntigas(c)).find((p) => p.lote_entrada_id === lote.id && p.area_atual_id === area.id);
const baixa = (c, area, dia, linhas, tipo = 'Morte') =>
  req('POST', '/movimentacoes-mapa/comandos/baixa-rebanho', c.tok, { operation_id: opId(), tipo, empresa_id: c.empresa.id, area_id: area.id, data_movimentacao: dia, linhas });
const rebanho = (c, area, dia, tipo, linhas) =>
  req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, { operation_id: opId(), tipo, empresa_id: c.empresa.id, area_id: area.id, data_movimentacao: dia, linhas });
const juntar = (c, area, dia, principal, origens) =>
  req('POST', '/movimentacoes-mapa/comandos/juncao-lotes', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_id: area.id, lote_principal_id: principal.id, lote_origem_ids: origens.map((o) => o.id), data_movimentacao: dia });
const transferir = (c, itens, destino, dia) =>
  req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_destino_id: destino.id, data_movimentacao: dia, itens });
const cancelar = (c, movId) => req('POST', `/movimentacoes-mapa/${movId}/cancelamento`, c.tok, { operation_id: opId(), motivo: 'teste da migração' });
const simular = (c, token = c.tok, empresa = c.empresa) => req('POST', '/rebanho/modelo-novo/simulacao', token, { empresa_id: empresa.id });
const ativar = (c, assinatura, { token = c.tok, operation_id = opId(), empresa = c.empresa } = {}) =>
  req('POST', '/rebanho/modelo-novo/ativacao', token, { operation_id, empresa_id: empresa.id, assinatura_simulacao: assinatura });

// ─── Retrato independente do banco (antes × depois) ──────────────────────

const dia = (d) => d.toISOString().slice(0, 10);
const num = (v) => (v === null || v === undefined ? null : Number(v));
const retrato = async (c, empresa = c.empresa) => {
  const p = prisma();
  const w = { cliente_id: c.cliente.id, empresa_id: empresa.id };
  const [posicoes, partidas, pesos, eventos] = await Promise.all([
    p.posicaoRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
    p.partidaRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
    p.pesoRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
    p.eventoRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
  ]);
  return { posicoes, partidas, pesos, eventos };
};
const grupoDe = (p) => [p.area_id, normal(p.categoria), normal(p.sexo), p.categoria_manejo_id ?? '', (p.identificador_sigla ?? '').trim().toUpperCase() || (p.identificador_nome ?? '').trim().toUpperCase()].join('|');
const catDe = (p) => [normal(p.categoria), normal(p.sexo), p.categoria_manejo_id ?? ''].join('|');

/** Totais no fim do dia `d` por empresa, pasto, categoria e pasto × categoria. */
const totaisNoDia = (r, d) => {
  const pos = new Map(r.posicoes.map((p) => [p.id, p]));
  const t = { empresa: 0, area: {}, categoria: {}, area_categoria: {} };
  const s = (o, k, v) => {
    o[k] = (o[k] ?? 0) + v;
    if (!o[k]) delete o[k];
  };
  for (const x of r.partidas) {
    if (!x.ativa || dia(x.data_operacional) > d) continue;
    const p = pos.get(x.posicao_id);
    t.empresa += x.delta;
    s(t.area, p.area_id, x.delta);
    s(t.categoria, catDe(p), x.delta);
    s(t.area_categoria, `${p.area_id}|${catDe(p)}`, x.delta);
  }
  return t;
};
/** Peso do grupo no fim do dia `d`: média ponderada (saldo × último peso ativo) das posições do grupo com saldo. */
const pesoDoGrupo = (r, chave, d) => {
  const ev = new Map(r.eventos.map((e) => [e.id, e]));
  const pares = [];
  for (const p of r.posicoes.filter((x) => grupoDe(x) === chave)) {
    const saldo = r.partidas.filter((x) => x.ativa && x.posicao_id === p.id && dia(x.data_operacional) <= d).reduce((t, x) => t + x.delta, 0);
    if (saldo <= 0) continue;
    const obs = r.pesos.filter((w) => w.ativa && w.posicao_id === p.id && dia(w.data_operacional) <= d)
      .sort((a, b) => dia(a.data_operacional).localeCompare(dia(b.data_operacional)) || ev.get(a.evento_id).registrado_em - ev.get(b.evento_id).registrado_em || a.evento_id.localeCompare(b.evento_id) || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    pares.push([saldo, obs.length ? num(obs[obs.length - 1].peso_medio_kg) : null]);
  }
  const total = pares.reduce((t, [q]) => t + q, 0);
  if (!total) return { total, peso: null };
  if (pares.some(([, w]) => w === null)) return { total, peso: null };
  return { total, peso: Number((pares.reduce((t, [q, w]) => t + q * w, 0) / total).toFixed(4)) };
};
const diasDe = (...rs) => [...new Set(rs.flatMap((r) => [...r.partidas.map((x) => dia(x.data_operacional)), ...r.pesos.map((w) => dia(w.data_operacional))]))].sort();

/** A GARANTIA: em todo dia, totais iguais por todos os cortes e peso igual por grupo (tolerância 0,0001). */
const exigirMesmoRebanho = (antes, depois) => {
  const dias = diasDe(antes, depois);
  assert.ok(dias.length > 0);
  const grupos = [...new Set(antes.posicoes.map(grupoDe))];
  for (const d of dias) {
    assert.deepEqual(totaisNoDia(depois, d), totaisNoDia(antes, d), `totais do dia ${d}`);
    for (const g of grupos) {
      const a = pesoDoGrupo(antes, g, d);
      if (a.total <= 0) continue;
      const b = pesoDoGrupo(depois, g, d);
      assert.equal(b.total, a.total, `cabeças do grupo ${g} no dia ${d}`);
      if (a.peso === null || b.peso === null) assert.equal(b.peso, a.peso, `peso do grupo ${g} no dia ${d}`);
      else assert.ok(Math.abs(a.peso - b.peso) <= 0.0001, `peso do grupo ${g} no dia ${d}: ${a.peso} × ${b.peso}`);
    }
  }
};
const eventosFixos = (r) => r.eventos.map((e) => [e.id, e.tipo, e.situacao, dia(e.data_operacional), e.updatedAt.toISOString(), JSON.stringify(e.dados)]);
const lotesFixos = async (c) => (await prisma().lote.findMany({ where: { cliente_id: c.cliente.id, nascimento_evento_id: null }, orderBy: { id: 'asc' } })).map((l) => JSON.stringify(l));
/** Saldo por origem no fim do histórico, por pasto (só partidas ativas). */
const origensPorArea = (r, areaId) => {
  const pos = new Map(r.posicoes.map((p) => [p.id, p]));
  const m = {};
  for (const x of r.partidas) {
    if (!x.ativa || pos.get(x.posicao_id).area_id !== areaId) continue;
    m[x.origem_id] = (m[x.origem_id] ?? 0) + x.delta;
    if (!m[x.origem_id]) delete m[x.origem_id];
  }
  return m;
};
/** Nenhuma origem negativa no fim de dia nenhum, por (posição, origem). */
const exigirOrigensSemNegativo = (r) => {
  const porDia = new Map();
  for (const x of r.partidas) {
    if (!x.ativa) continue;
    assert.ok(x.origem_id, `partida ${x.id} sem origem`);
    const k = `${x.posicao_id}|${x.origem_id}`;
    if (!porDia.has(k)) porDia.set(k, new Map());
    const d = dia(x.data_operacional);
    porDia.get(k).set(d, (porDia.get(k).get(d) ?? 0) + x.delta);
  }
  for (const [k, dias] of porDia) {
    let s = 0;
    for (const d of [...dias.keys()].sort()) {
      s += dias.get(d);
      assert.ok(s >= 0, `origem negativa ${k} em ${d}: ${s}`);
    }
  }
};
const contagemGeral = async (c) => {
  const p = prisma();
  const w = { cliente_id: c.cliente.id };
  return {
    posicoes: (await p.posicaoRebanho.findMany({ where: w, orderBy: { id: 'asc' } })).map((x) => JSON.stringify(x)),
    partidas: (await p.partidaRebanho.findMany({ where: w, orderBy: { id: 'asc' } })).map((x) => JSON.stringify(x)),
    pesos: (await p.pesoRebanho.findMany({ where: w, orderBy: { id: 'asc' } })).map((x) => JSON.stringify(x)),
    eventos: (await p.eventoRebanho.findMany({ where: w, orderBy: { id: 'asc' } })).map((x) => JSON.stringify(x)),
    lotes: (await p.lote.findMany({ where: w, orderBy: { id: 'asc' } })).map((x) => JSON.stringify(x)),
    ativacoes: (await p.rebanhoLedgerAtivacao.findMany({ where: w, orderBy: { id: 'asc' } })).map((x) => JSON.stringify(x)),
    tarefas: (await p.lancamentoTarefa.findMany({ where: w, orderBy: { id: 'asc' } })).map((x) => JSON.stringify(x)),
    migracoes: await p.rebanhoMigracaoModelo.count({ where: w }),
    migradas: await p.rebanhoPosicaoMigrada.count({ where: w }),
    itens: await p.rebanhoMigracaoItem.count({ where: w }),
    audits: await p.auditLog.count({ where: w }),
    ops: await p.operacaoIdempotente.count({ where: w }),
  };
};

/**
 * O histórico real (comandos do modelo antigo), com os casos da GARANTIA:
 *  - A: 10@200 + 10@400 (dois grupos-origem no mesmo grupo), morte de 5 da primeira → 333,3333 (f);
 *  - B: junção já feita entre as entradas L3 e L4, depois morte e transferência para C (a);
 *  - D: peso conhecido + desconhecido no mesmo grupo → desconhecido (f);
 *  - E: mesma sigla em duas entradas = um grupo; identificador pelo nome sem sigla (g);
 *  - F/G: nascimento (+ filhotes transferidos) e nascimento cancelado (b);
 *  - H: mudança de categoria (c);  I/J: transferência ida e volta (d);
 *  - K/L: cancelados de todos os tipos (e).
 */
const historia = async (c) => {
  const ar = {};
  for (const nome of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']) ar[nome] = await c.area(`PASTO ${nome}`);
  const l = {};
  l.L1 = await entrada(c, { nome: 'L1', qtd: 10, area: ar.A, peso: 200 });
  l.L2 = await entrada(c, { nome: 'L2', qtd: 10, area: ar.A, peso: 400 });
  l.L3 = await entrada(c, { nome: 'L3', qtd: 10, area: ar.B, peso: 300 });
  l.L4 = await entrada(c, { nome: 'L4', qtd: 10, area: ar.B, peso: 330 });
  l.L5 = await entrada(c, { nome: 'L5', qtd: 10, area: ar.D, peso: 300 });
  l.L6 = await entrada(c, { nome: 'L6', qtd: 5, area: ar.D, peso: null });
  l.L7 = await entrada(c, { nome: 'L7', qtd: 3, area: ar.E, extra: { identificador_sigla: 'X1' } });
  l.L8 = await entrada(c, { nome: 'L8', qtd: 4, area: ar.E, extra: { identificador_sigla: 'x1' } });
  l.L9 = await entrada(c, { nome: 'L9', qtd: 2, area: ar.E, extra: { identificador_nome: 'Rebanho N' } });
  l.L10 = await entrada(c, { nome: 'L10', qtd: 1, area: ar.E });
  l.L11 = await entrada(c, { nome: 'L11', qtd: 20, area: ar.F, categoria: VACA, sexo: 'Fêmea', peso: 450 });
  l.L12 = await entrada(c, { nome: 'L12', qtd: 20, area: ar.H, categoria: GARROTE, peso: 300 });
  l.L13 = await entrada(c, { nome: 'L13', qtd: 10, area: ar.I, peso: 350 });
  l.L14 = await entrada(c, { nome: 'L14', qtd: 30, area: ar.K, categoria: GARROTE, peso: 280 });
  l.L15 = await entrada(c, { nome: 'L15', qtd: 10, area: ar.K, categoria: GARROTE, peso: 290 });
  await ativarLedger(c);

  // (f) A: morte de 5 da primeira entrada (a política da baixa tira da posição de menor número).
  await ok(baixa(c, ar.A, '2026-11-03', [{ categoria: BOI, quantidade: 5, causa_morte: 'Doença' }]));
  // (a) B: junção L4 → L3, depois morte e transferência.
  await ok(juntar(c, ar.B, '2026-11-02', await posDe(c, l.L3, ar.B), [await posDe(c, l.L4, ar.B)]));
  await ok(baixa(c, ar.B, '2026-11-03', [{ categoria: BOI, quantidade: 5, causa_morte: 'Doença' }]));
  await ok(transferir(c, [{ posicao_id: (await posDe(c, l.L3, ar.B)).id, quantidade: 4 }], ar.C, '2026-11-04'));
  // (b) F/G: nascimento, filhotes transferidos; um nascimento cancelado.
  const nasc = await ok(rebanho(c, ar.F, '2026-11-02', 'Nascimento', [{ sexo: 'Macho', categoria_mae: VACA, quantidade: 8, peso_medio_kg: 35 }, { sexo: 'Fêmea', categoria_mae: VACA, quantidade: 3, peso_medio_kg: 32 }]));
  const bezerros = (await posicoesAntigas(c)).find((p) => p.area_atual_id === ar.F.id && p.origem === 'nascimento' && p.sexo === 'Macho');
  await ok(transferir(c, [{ posicao_id: bezerros.id, quantidade: 5 }], ar.G, '2026-11-04'));
  const nascCancelado = await ok(rebanho(c, ar.F, '2026-11-05', 'Nascimento', [{ sexo: 'Macho', categoria_mae: VACA, quantidade: 2 }]));
  await ok(cancelar(c, nascCancelado.movimentacao.id), 200);
  // (c) H: mudança de categoria.
  await ok(rebanho(c, ar.H, '2026-11-02', 'Mudança de Categoria', [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 8 }]));
  // (d) I/J: transferência ida e volta.
  await ok(transferir(c, [{ posicao_id: (await posDe(c, l.L13, ar.I)).id, quantidade: 6 }], ar.J, '2026-11-02'));
  await ok(transferir(c, [{ posicao_id: (await posDe(c, l.L13, ar.J)).id, quantidade: 6 }], ar.I, '2026-11-03'));
  await ok(rebanho(c, ar.I, '2026-11-05', 'Pesagem', [{ lote_id: (await posDe(c, l.L13, ar.I)).id, peso_medio_kg: 380 }]));
  // (e) K/L: cada tipo lançado e cancelado (o mais recente primeiro).
  const pk = await posDe(c, l.L14, ar.K);
  for (const fazer of [
    () => transferir(c, [{ posicao_id: pk.id, quantidade: 5 }], ar.L, '2026-11-06'),
    () => baixa(c, ar.K, '2026-11-06', [{ categoria: GARROTE, quantidade: 2, causa_morte: 'Doença' }]),
    () => baixa(c, ar.K, '2026-11-06', [{ categoria: GARROTE, quantidade: 1 }], 'Abate'),
    () => rebanho(c, ar.K, '2026-11-06', 'Pesagem', [{ lote_id: pk.id, peso_medio_kg: 310 }]),
    () => rebanho(c, ar.K, '2026-11-06', 'Mudança de Categoria', [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 4 }]),
    async () => juntar(c, ar.K, '2026-11-06', pk, [await posDe(c, l.L15, ar.K)]),
  ]) {
    const r = await ok(fazer());
    await ok(cancelar(c, r.movimentacao.id), 200);
  }
  return { ar, l, nasc };
};

describe('migração para o modelo pasto × categoria — banco real', () => {
  test('histórico real (a–g): simulação → ativação; todo dia igual por empresa, pasto, categoria, pasto × categoria e peso; origens reconstruídas; eventos e entradas intactos; replay', async () => {
    const c = await cenario();
    const { ar, l, nasc } = await historia(c);
    const antes = await retrato(c);
    const lotesAntes = await lotesFixos(c);

    const sim = await ok(simular(c), 200);
    assert.deepEqual(sim.diferencas, [], JSON.stringify(sim.diferencas));
    assert.equal(sim.pode_ativar, true);
    assert.match(sim.assinatura, /^[0-9a-f]{64}$/);
    assert.ok(sim.totais.antes.length > 0);
    assert.deepEqual(sim.totais.antes, sim.totais.depois);

    const corpo = { operation_id: opId(), assinatura: sim.assinatura };
    const at = await ok(ativar(c, corpo.assinatura, { operation_id: corpo.operation_id }));
    assert.equal(at.modelo, 'pasto_categoria');
    assert.ok(at.migracao_id);
    assert.equal(at.replay, false);
    assert.equal(at.conferencia.diferencas, 0);
    const depois = await retrato(c);

    exigirMesmoRebanho(antes, depois);
    exigirOrigensSemNegativo(depois);
    assert.deepEqual(eventosFixos(depois), eventosFixos(antes), 'nenhum evento muda');
    assert.deepEqual(await lotesFixos(c), lotesAntes, 'entradas intactas');
    const ativacao = await prisma().rebanhoLedgerAtivacao.findFirst({ where: { cliente_id: c.cliente.id, empresa_id: c.empresa.id } });
    assert.equal(ativacao.modelo, 'pasto_categoria');

    // Só grupos com partidas; posições antigas zeradas e rastreadas.
    const grupoIds = new Set(depois.posicoes.filter((p) => p.chave_identidade.startsWith('["pc",')).map((p) => p.id));
    assert.ok(depois.partidas.every((x) => grupoIds.has(x.posicao_id)));
    assert.equal(await prisma().rebanhoPosicaoMigrada.count({ where: { cliente_id: c.cliente.id } }), antes.posicoes.length);

    // (a) junção: B fica com 5 de L3 e 6 de L4; C recebe 2 + 2 (proporcional, resto para a entrada mais antiga).
    assert.deepEqual(origensPorArea(depois, ar.B.id), { [l.L3.id]: 5, [l.L4.id]: 6 });
    assert.deepEqual(origensPorArea(depois, ar.C.id), { [l.L3.id]: 2, [l.L4.id]: 2 });
    // (f) A: 300 no dia da entrada, 333,3333 depois da morte de 5 da primeira; D: desconhecido contamina.
    const grupoA = depois.posicoes.find((p) => grupoIds.has(p.id) && p.area_id === ar.A.id);
    assert.deepEqual([num(grupoA.peso_medio_kg), grupoA.quantidade_cabecas], [333.3333, 15]);
    assert.equal(pesoDoGrupo(depois, grupoDe(grupoA), '2026-11-02').peso, 300);
    assert.equal(pesoDoGrupo(depois, grupoDe(grupoA), '2026-11-03').peso, 333.3333);
    assert.deepEqual(origensPorArea(depois, ar.A.id), { [l.L1.id]: 5, [l.L2.id]: 10 });
    const grupoD = depois.posicoes.find((p) => grupoIds.has(p.id) && p.area_id === ar.D.id);
    assert.deepEqual([grupoD.quantidade_cabecas, grupoD.peso_medio_kg], [15, null]);
    // (g) E: X1 junta L7 + L8; "REBANHO N" pelo nome; L10 sem identificador.
    const gruposE = depois.posicoes.filter((p) => grupoIds.has(p.id) && p.area_id === ar.E.id).map((p) => [JSON.parse(p.chave_identidade)[4], p.quantidade_cabecas]).sort();
    assert.deepEqual(gruposE, [['REBANHO N', 2], ['X1', 7], [null, 1]].sort());
    // (b) nascimento: uma origem NASCIMENTO por evento (o cancelado também), escondida; filhotes em G com a origem.
    const origensNasc = await prisma().lote.findMany({ where: { cliente_id: c.cliente.id, motivo_entrada: 'NASCIMENTO' } });
    // Uma origem por (evento, posição dos filhotes): machos e fêmeas do mesmo parto são duas origens.
    assert.equal(origensNasc.filter((o) => o.nascimento_evento_id === nasc.evento.id).length, 2);
    assert.deepEqual(origensNasc.filter((o) => o.nascimento_evento_id === nasc.evento.id).map((o) => [o.sexo, o.quantidade_entrada]).sort(), [['Fêmea', 3], ['Macho', 8]]);
    assert.equal(new Set(origensNasc.map((o) => o.nascimento_evento_id)).size, 2, 'o nascimento cancelado também tem origem');
    const deG = origensPorArea(depois, ar.G.id);
    assert.deepEqual(Object.values(deG), [5]);
    assert.equal(origensNasc.find((o) => o.id === Object.keys(deG)[0]).nascimento_evento_id, nasc.evento.id);
    const lista = (await req('GET', `/lotes?empresa_id=${c.empresa.id}`, c.tok)).json();
    const itens = Array.isArray(lista) ? lista : lista.items ?? lista.itens ?? [];
    assert.ok(!itens.some((x) => x.motivo_entrada === 'NASCIMENTO'), 'a origem NASCIMENTO não aparece em Entrada de animais');
    // (c) mudança: o grupo BOI de H tem 8 cabeças da entrada L12.
    const boiH = depois.posicoes.find((p) => grupoIds.has(p.id) && p.area_id === ar.H.id && p.categoria === BOI);
    const origensBoiH = [...new Set(depois.partidas.filter((x) => x.ativa && x.posicao_id === boiH.id).map((x) => x.origem_id))];
    assert.deepEqual([boiH.quantidade_cabecas, origensBoiH], [8, [l.L12.id]]);
    assert.deepEqual(origensPorArea(depois, ar.H.id), { [l.L12.id]: 20 });
    // (d) ida e volta: tudo de volta em I, com a pesagem.
    assert.deepEqual([origensPorArea(depois, ar.I.id), origensPorArea(depois, ar.J.id)], [{ [l.L13.id]: 10 }, {}]);
    // (e) cancelados: partidas inativas reapontadas com origem; nada ativo em L.
    assert.deepEqual(origensPorArea(depois, ar.L.id), {});
    assert.ok(depois.partidas.filter((x) => !x.ativa).every((x) => x.origem_id && grupoIds.has(x.posicao_id)));

    // (k) replay idempotente: mesma resposta, nada gravado.
    const fixo = await contagemGeral(c);
    const replay = await ok(ativar(c, corpo.assinatura, { operation_id: corpo.operation_id }));
    assert.equal(replay.replay, true);
    assert.equal(replay.migracao_id, at.migracao_id);
    assert.deepEqual(await contagemGeral(c), fixo);
    // Simular de novo numa fazenda já migrada → 409.
    const de = await simular(c);
    assert.deepEqual([de.statusCode, de.json().code], [409, 'REBANHO_MODELO_NOVO_JA_ATIVO']);
    const sit = await ok(req('GET', `/rebanho/modelo-novo/situacao?empresa_id=${c.empresa.id}`, c.tok), 200);
    assert.deepEqual([sit.modelo, sit.migracoes.length, sit.migracoes[0].id], ['pasto_categoria', 1, at.migracao_id]);
  });

  test('(h) simulação não grava nada; (n) outra fazenda não ativada fica idêntica', async () => {
    const c = await cenario();
    await historia(c);
    const outra = await prisma().empresa.create({ data: { cliente_id: c.cliente.id, numero_empresa: 2, fuso_horario: 'America/Sao_Paulo', apelido: 'OUT', nome: 'Outra' } });
    const ao = await c.area('OUTRA A', outra);
    const lo = await entrada(c, { nome: 'O1', qtd: 12, area: ao, empresa: outra });
    await ativarLedger(c, outra);
    const ao2 = await c.area('OUTRA B', outra);
    const po = (await posicoesAntigas(c, outra)).find((p) => p.lote_entrada_id === lo.id);
    await ok(req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id: opId(), empresa_id: outra.id, area_destino_id: ao2.id, data_movimentacao: '2026-11-02', itens: [{ posicao_id: po.id, quantidade: 3 }] }));

    const antes = await contagemGeral(c);
    const sim = await ok(simular(c), 200);
    assert.equal(sim.pode_ativar, true, JSON.stringify(sim.diferencas));
    assert.deepEqual(await contagemGeral(c), antes, 'a simulação desfaz tudo');
    // D-PROD-404: a tela do administrador mostra as cabeças por origem; a soma bate com o total da fazenda no último dia.
    assert.ok(Array.isArray(sim.por_origem) && sim.por_origem.length > 0, JSON.stringify(sim.por_origem));
    const ultimoDia = sim.totais.depois[sim.totais.depois.length - 1];
    assert.equal(sim.por_origem.reduce((t, o) => t + o.cabecas, 0), ultimoDia.empresa);
    for (const o of sim.por_origem) {
      assert.equal(typeof o.origem_id, 'string', 'toda cabeça tem origem depois da migração');
      assert.ok(o.nascimento || typeof o.rotulo === 'string', JSON.stringify(o));
      assert.ok(o.cabecas > 0);
    }

    const outraAntes = await retrato(c, outra);
    const lotesOutra = JSON.stringify(await prisma().lote.findMany({ where: { cliente_id: c.cliente.id, empresa_id: outra.id }, orderBy: { id: 'asc' } }));
    await ok(ativar(c, sim.assinatura));
    assert.deepEqual(await retrato(c, outra), outraAntes, 'a fazenda não ativada fica byte a byte igual');
    assert.equal(JSON.stringify(await prisma().lote.findMany({ where: { cliente_id: c.cliente.id, empresa_id: outra.id }, orderBy: { id: 'asc' } })), lotesOutra);
    assert.equal((await prisma().rebanhoLedgerAtivacao.findFirst({ where: { cliente_id: c.cliente.id, empresa_id: outra.id } })).modelo, null);
  });

  test('(i) assinatura desatualizada → 409; (j) divergência forçada → 409 com relatório e nada gravado; (l) não admin → 403; (m) trava desligada → 409', async () => {
    const c = await cenario();
    const a = await c.area('PASTO A');
    const lote = await entrada(c, { nome: 'L1', qtd: 10, area: a });
    await ativarLedger(c);
    const sim = await ok(simular(c), 200);

    // (l) não admin.
    for (const r of [await simular(c, c.tokComum), await ativar(c, sim.assinatura, { token: c.tokComum })]) assert.equal(r.statusCode, 403, r.body);

    // (m) trava desligada: nada gravado; a simulação continua liberada.
    env.rebanhoModeloNovoAtivacao = false;
    let antes = await contagemGeral(c);
    let r = await ativar(c, sim.assinatura);
    assert.deepEqual([r.statusCode, r.json().code], [409, 'REBANHO_MODELO_NOVO_DESLIGADO']);
    assert.deepEqual(await contagemGeral(c), antes);
    await ok(simular(c), 200);
    env.rebanhoModeloNovoAtivacao = true;

    // (j) divergência forçada: 409 com o relatório; nada gravado.
    definirDivergenciaInjetadaMigracao(true);
    antes = await contagemGeral(c);
    r = await ativar(c, sim.assinatura);
    assert.deepEqual([r.statusCode, r.json().code], [409, 'REBANHO_MIGRACAO_DIVERGENTE'], r.body);
    assert.ok(r.json().details.diferencas.some((d) => d.tipo === 'DIVERGENCIA_INJETADA'));
    assert.ok(r.json().details.diferencas.length <= 200);
    assert.deepEqual(await contagemGeral(c), antes, 'nada gravado');
    definirDivergenciaInjetadaMigracao(false);

    // (i) o rebanho muda depois da simulação → assinatura desatualizada.
    await ok(rebanho(c, a, '2026-11-05', 'Pesagem', [{ lote_id: (await posDe(c, lote, a)).id, peso_medio_kg: 410 }]));
    antes = await contagemGeral(c);
    r = await ativar(c, sim.assinatura);
    assert.deepEqual([r.statusCode, r.json().code], [409, 'REBANHO_MODELO_NOVO_SIMULACAO_DESATUALIZADA']);
    assert.deepEqual(await contagemGeral(c), antes);
    const nova = await ok(simular(c), 200);
    assert.notEqual(nova.assinatura, sim.assinatura);
    await ok(ativar(c, nova.assinatura));
  });
});
