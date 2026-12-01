/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — a VOLTA do modelo novo para o modelo por origem
 * (`POST /rebanho/modelo-novo/volta`, pacote WP-E).
 *
 * A migração (WP-C) e os comandos do modelo novo (WP-B) são feitos em paralelo: aqui o estado pós-migração é GRAVADO
 * DIRETO no banco a partir de um estado antigo conhecido (também gravado direto) — posições de grupo, partidas com
 * origem, `RebanhoMigracaoModelo`, `RebanhoPosicaoMigrada`, `RebanhoMigracaoItem`, pesos e tarefas —, como a migração
 * deixaria. A volta tem de devolver o estado antigo byte a byte (partidas, pesos, tarefas, projeção) e os totais por dia.
 * PostgreSQL real, HTTP autenticado, dados sintéticos.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { chaveIdentidade, combinarPesos, reprojetar } from '../src/modules/rebanhoLedger/rebanhoLedgerNucleo.js';
import { chaveDoGrupo, MODELO_PASTO_CATEGORIA } from '../src/modules/rebanhoLedger/rebanhoLedgerGrupo.js';
import { marcadorDaOrigem } from '../src/modules/rebanhoLedger/rebanhoLedgerVolta.js';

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
  process.env.NODE_ENV = NODE_ENV_ORIGINAL;
  await limparBanco(); // não deixa rastreio da migração para os próximos arquivos
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const opId = () => `op-${randomUUID()}`;
const dia = (d) => new Date(`${d}T00:00:00.000Z`);
const BOI = 'Boi 25 a 36 meses';

// ─── Estado ANTIGO (modelo por origem), gravado direto ──────────────────────

let relogio = Date.parse('2026-10-01T10:00:00.000Z');
const proximoRegistro = () => new Date((relogio += 60_000));

const cenarioAntigo = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const clienteId = adm.cliente.id;
  const comum = await p.usuario.create({
    data: { cliente_id: clienteId, nome: 'Comum', login: `comum-${randomUUID().slice(0, 8)}`, senha_hash: (await p.usuario.findUnique({ where: { id: adm.usuario.id } })).senha_hash, papel_tenant: 'usuario' },
  });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const tokComum = (await autenticarNoApp(app, { login: comum.login, senha: adm.credenciais.senha })).corpo.token;
  const empresa = await p.empresa.create({ data: { cliente_id: clienteId, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const empresaId = empresa.id;
  const setor = await p.setor.create({ data: { cliente_id: clienteId, empresa_id: empresaId, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n, nome) => p.areaPastagem.create({ data: { cliente_id: clienteId, empresa_id: empresaId, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  const A = await area(1, 'PASTO A');
  const B = await area(2, 'PASTO B');
  const lote = (numero, nome, qtd, sigla) => p.lote.create({
    data: {
      cliente_id: clienteId, empresa_id: empresaId, numero_lote: numero, nome, quantidade_cabecas: qtd, quantidade_entrada: qtd, categoria: BOI, sexo: 'Macho',
      setor_id: setor.id, area_entrada_id: A.id, area_atual_id: A.id, data_entrada: dia('2026-10-01'), motivo_entrada: 'Compra', identificador_sigla: sigla,
    },
  });
  const L1 = await lote('001', 'LOTE 001', 100, null);
  const L2 = await lote('002', 'LOTE 002', 50, 'VD');
  await p.rebanhoLedgerAtivacao.create({ data: { cliente_id: clienteId, empresa_id: empresaId, data_corte: dia('2026-10-01'), modo: 'entradas', ativado_por_usuario_id: adm.usuario.id } });

  const posicaoAntiga = (areaId, l) => p.posicaoRebanho.create({
    data: {
      cliente_id: clienteId, empresa_id: empresaId, area_id: areaId, lote_entrada_id: l.id,
      chave_identidade: chaveIdentidade({ origem: l.id, categoria: BOI, sexo: 'Macho', categoria_manejo_id: null }),
      linhagem: [{ lote_id: l.id, nome: l.nome, numero_lote: l.numero_lote, classe: 'entrada' }], nome: l.nome, numero_lote: l.numero_lote,
      categoria: BOI, sexo: 'Macho', identificador_sigla: l.identificador_sigla,
    },
  });
  const O1 = await posicaoAntiga(A.id, L1);
  const O2 = await posicaoAntiga(A.id, L2);
  const O3 = await posicaoAntiga(B.id, L1);
  const evento = (tipo, d, extra = {}) => p.eventoRebanho.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, tipo, data_operacional: dia(d), registrado_em: proximoRegistro(), operation_id: opId(), dados: {}, ...extra },
  });
  const partida = (ev, posicaoId, delta, extra = {}) => p.partidaRebanho.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, evento_id: ev.id, posicao_id: posicaoId, data_operacional: ev.data_operacional, delta, ...extra },
  });
  const peso = (ev, posicaoId, kg, extra = {}) => p.pesoRebanho.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, evento_id: ev.id, posicao_id: posicaoId, data_operacional: ev.data_operacional, peso_medio_kg: kg, ...extra },
  });

  const E1 = await evento('ENTRADA', '2026-10-01');
  const P1 = await partida(E1, O1.id, 100);
  const P2 = await partida(E1, O2.id, 50);
  const W1 = await peso(E1, O1.id, 400);
  const W2 = await peso(E1, O2.id, 300);
  const E2 = await evento('TRANSFERENCIA', '2026-10-10');
  const P3 = await partida(E2, O1.id, -30);
  const P4 = await partida(E2, O3.id, 30);
  const W3 = await peso(E2, O3.id, 400);
  // Morte cancelada: partida inativa (a volta preserva o `ativa`).
  const E5 = await evento('MORTE', '2026-10-12', { situacao: 'cancelado', cancelado_em: new Date('2026-10-13T00:00:00.000Z'), motivo_cancelamento: 'teste' });
  const P5 = await partida(E5, O2.id, -5, { ativa: false });

  const g = await p.grupoAtividade.create({ data: { cliente_id: clienteId, nome_grupo: 'G' } });
  const tt = await p.tipoTarefa.create({ data: { cliente_id: clienteId, nome_tipo: 'T', grupo_atividade_id: g.id, grupo_atividade_nome: 'G' } });
  const tarefa = (posicaoId) => p.lancamentoTarefa.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, titulo: 'Vacinar', tipo: 'Manejo', tipo_tarefa_id: tt.id, tipo_tarefa_nome: 'T', posicao_id: posicaoId },
  });
  const T1 = await tarefa(O1.id);
  await reprojetar(p, clienteId, [O1.id, O2.id, O3.id]);
  return { clienteId, empresaId, tok, tokComum, usuarioId: adm.usuario.id, A, B, L1, L2, O1, O2, O3, E1, E2, E5, P1, P2, P3, P4, P5, W1, W2, W3, T1, tarefa, evento, partida, peso };
};

// ─── Estado PÓS-MIGRAÇÃO (o que o WP-C gravaria), gravado direto ───────────

const grupo = async (c, area) => prisma().posicaoRebanho.create({
  data: {
    cliente_id: c.clienteId, empresa_id: c.empresaId, area_id: area.id, chave_identidade: chaveDoGrupo({ categoria: BOI, sexo: 'Macho', categoria_manejo_id: null }),
    lote_entrada_id: null, linhagem: [], nome: `${area.nome} · ${BOI}`, numero_lote: null, categoria: BOI, sexo: 'Macho',
  },
});

const migrar = async (c) => {
  const p = prisma();
  const { clienteId, empresaId } = c;
  const GA = await grupo(c, c.A);
  const GB = await grupo(c, c.B);
  const M = await p.rebanhoMigracaoModelo.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, operation_id: opId(), assinatura: 'a'.repeat(64), ativada_em: new Date('2027-06-01T12:00:00.000Z'), ativada_por_usuario_id: c.usuarioId, relatorio: { totais: {} } },
  });
  const base = { cliente_id: clienteId, empresa_id: empresaId, migracao_id: M.id };
  await p.rebanhoPosicaoMigrada.createMany({
    data: [
      { ...base, posicao_antiga_id: c.O1.id, posicao_nova_id: GA.id, origem_antiga: c.L1.id, origem_id: c.L1.id },
      { ...base, posicao_antiga_id: c.O2.id, posicao_nova_id: GA.id, origem_antiga: c.L2.id, origem_id: c.L2.id },
      { ...base, posicao_antiga_id: c.O3.id, posicao_nova_id: GB.id, origem_antiga: c.L1.id, origem_id: c.L1.id },
    ],
  });
  const reapontar = async (x, posicaoNova, origemId, delta = x.delta) => {
    await p.partidaRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: x.id } }, data: { posicao_id: posicaoNova, origem_id: origemId, delta } });
    await p.rebanhoMigracaoItem.create({ data: { ...base, tipo: 'partida_reapontada', registro_id: x.id, posicao_antiga_id: x.posicao_id, delta_original: x.delta, ativa_original: x.ativa } });
  };
  await reapontar(c.P1, GA.id, c.L1.id);
  // A partida de 50 é dividida em duas partes (30 + 20), como numa posição antiga de várias origens.
  await reapontar(c.P2, GA.id, c.L2.id, 30);
  const parte = await p.partidaRebanho.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, evento_id: c.E1.id, posicao_id: GA.id, data_operacional: c.E1.data_operacional, delta: 20, origem_id: c.L2.id },
  });
  await p.rebanhoMigracaoItem.create({ data: { ...base, tipo: 'partida_dividida', registro_id: parte.id, registro_original_id: c.P2.id, posicao_antiga_id: c.O2.id } });
  await reapontar(c.P3, GA.id, c.L1.id);
  await reapontar(c.P4, GB.id, c.L1.id);
  await reapontar(c.P5, GA.id, c.L2.id);
  for (const w of [c.W1, c.W2, c.W3]) {
    await p.pesoRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: w.id } }, data: { ativa: false } });
    await p.rebanhoMigracaoItem.create({ data: { ...base, tipo: 'peso_desativado', registro_id: w.id, posicao_antiga_id: w.posicao_id, ativa_original: true } });
  }
  const pesoGA1 = combinarPesos([[100, 400], [50, 300]]);
  const pesoGA2 = combinarPesos([[70, 400], [50, 300]]);
  for (const [ev, pos, kg] of [[c.E1, GA.id, pesoGA1], [c.E2, GA.id, pesoGA2], [c.E2, GB.id, 400]]) {
    const w = await c.peso(ev, pos, kg);
    await p.rebanhoMigracaoItem.create({ data: { ...base, tipo: 'peso_criado', registro_id: w.id } });
  }
  await p.lancamentoTarefa.update({ where: { cliente_id_id: { cliente_id: clienteId, id: c.T1.id } }, data: { posicao_id: GA.id } });
  await p.rebanhoMigracaoItem.create({ data: { ...base, tipo: 'tarefa_reapontada', registro_id: c.T1.id, posicao_antiga_id: c.O1.id } });
  await p.rebanhoLedgerAtivacao.update({
    where: { cliente_id_empresa_id: { cliente_id: clienteId, empresa_id: empresaId } },
    data: { modelo: MODELO_PASTO_CATEGORIA, modelo_ativado_em: M.ativada_em, modelo_ativado_por_usuario_id: c.usuarioId },
  });
  await reprojetar(p, clienteId, [c.O1.id, c.O2.id, c.O3.id, GA.id, GB.id]);
  return { GA, GB, M, parte, pesoGA2 };
};

// ─── Leituras ──────────────────────────────────────────────────────────────

const estado = async (c) => {
  const p = prisma();
  const where = { cliente_id: c.clienteId, empresa_id: c.empresaId };
  const num = (v) => (v === null ? null : Number(v));
  return {
    partidas: (await p.partidaRebanho.findMany({ where, orderBy: { id: 'asc' } }))
      .map((x) => [x.id, x.evento_id, x.posicao_id, x.data_operacional.toISOString(), x.delta, x.ativa, x.origem_id]),
    pesos: (await p.pesoRebanho.findMany({ where, orderBy: { id: 'asc' } }))
      .map((w) => [w.id, w.evento_id, w.posicao_id, w.data_operacional.toISOString(), num(w.peso_medio_kg), w.medido, w.ativa]),
    tarefas: (await p.lancamentoTarefa.findMany({ where, orderBy: { id: 'asc' } })).map((t) => [t.id, t.posicao_id]),
    posicoes: (await p.posicaoRebanho.findMany({ where, orderBy: { id: 'asc' } })).map((x) => [x.id, x.quantidade_cabecas, num(x.peso_medio_kg)]),
    eventos: (await p.eventoRebanho.findMany({ where, orderBy: { id: 'asc' } })).map((e) => [e.id, e.tipo, e.situacao, e.data_operacional.toISOString(), JSON.stringify(e.dados)]),
  };
};
/** Só as posições do estado antigo (os grupos ficam, vazios, depois da volta). */
const semGrupos = (s, grupos) => ({ ...s, posicoes: s.posicoes.filter(([id]) => !grupos.includes(id)) });

/** Σ cabeças ativas no fim de cada dia por pasto (lido do banco). */
const totaisPorDia = async (c, dias) => {
  const r = {};
  for (const d of dias) {
    const linhas = await prisma().$queryRaw`
      SELECT p.area_id, COALESCE(SUM(x.delta), 0)::int AS s
        FROM "PartidaRebanho" x JOIN "PosicaoRebanho" p ON p.cliente_id = x.cliente_id AND p.id = x.posicao_id
       WHERE x.cliente_id = ${c.clienteId} AND x.empresa_id = ${c.empresaId} AND x.ativa AND x.data_operacional <= ${dia(d)}::date
       GROUP BY p.area_id ORDER BY p.area_id`;
    r[d] = Object.fromEntries(linhas.map((l) => [l.area_id, l.s]));
  }
  return r;
};

const voltar = (c, token = c.tok, operation_id = opId(), motivo = 'conferência do proprietário') =>
  req('POST', '/rebanho/modelo-novo/volta', token, { operation_id, empresa_id: c.empresaId, motivo });

// ─── Testes ────────────────────────────────────────────────────────────────

describe('marcadorDaOrigem (puro)', () => {
  test('nascimento do modelo novo, nascimento legado, derivado legado e entrada', () => {
    assert.equal(marcadorDaOrigem({ id: 'n1', origem: null, nascimento_evento_id: 'ev-1' }), 'nascimento');
    assert.equal(marcadorDaOrigem({ id: 'l1', origem: 'Nascimento' }), 'nascimento-legado:l1');
    assert.equal(marcadorDaOrigem({ id: 'l2', origem: 'MOVIMENTAÇÃO' }), 'legado:l2');
    assert.equal(marcadorDaOrigem({ id: 'l3', origem: 'Mudança de Categoria' }), 'legado:l3');
    assert.equal(marcadorDaOrigem({ id: 'l4', origem: 'Compra' }), 'l4');
    assert.equal(marcadorDaOrigem({ id: 'l5' }), 'l5');
  });
});

describe('POST /rebanho/modelo-novo/volta', () => {
  test('ida e volta sem fatos novos: o estado antigo volta byte a byte; replay idempotente; segunda volta → 409', async () => {
    const c = await cenarioAntigo();
    const s0 = await estado(c);
    const dias = ['2026-10-01', '2026-10-10', '2026-10-12', '2027-06-15'];
    const t0 = await totaisPorDia(c, dias);
    const m = await migrar(c);
    // Sanidade do estado migrado: as cabeças estão nos grupos, com origem.
    const migrado = await estado(c);
    assert.ok(migrado.partidas.every(([, , pos, , , , origem]) => [m.GA.id, m.GB.id].includes(pos) && origem));

    const operation_id = opId();
    const r = await voltar(c, c.tok, operation_id);
    assert.equal(r.statusCode, 200, r.body);
    const corpo = r.json();
    assert.equal(corpo.modelo, 'por_origem');
    assert.equal(corpo.migracao_id, m.M.id);
    assert.equal(corpo.replay, false);
    assert.deepEqual(
      { ...corpo.resumo, posicoes_reprojetadas: undefined },
      {
        partidas_restauradas: 5, partidas_restauradas_ausentes: 0, partes_apagadas: 1, partidas_posteriores_movidas: 0, posicoes_antigas_criadas: 0,
        pesos_apagados: 3, pesos_reativados: 3, pesos_movidos: 0, pesos_copiados: 0, pesos_ajustados: 0, tarefas_restauradas: 1, tarefas_reapontadas: 0,
        posicoes_reprojetadas: undefined,
      },
    );
    assert.deepEqual(corpo.conferencia.diferencas, []);

    const s1 = await estado(c);
    assert.deepEqual(semGrupos(s1, [m.GA.id, m.GB.id]), s0, 'partidas, pesos, tarefas, posições e eventos voltam exatamente');
    assert.deepEqual(s1.posicoes.filter(([id]) => [m.GA.id, m.GB.id].includes(id)).map(([, q]) => q), [0, 0]);
    assert.deepEqual(await totaisPorDia(c, dias), t0);

    const ativacao = await prisma().rebanhoLedgerAtivacao.findFirst({ where: { cliente_id: c.clienteId, empresa_id: c.empresaId } });
    assert.equal(ativacao.modelo, 'por_origem');
    const mig = await prisma().rebanhoMigracaoModelo.findFirst({ where: { id: m.M.id } });
    assert.ok(mig.desfeita_em);
    assert.equal(mig.desfeita_por_usuario_id, c.usuarioId);
    assert.equal(mig.volta_operation_id, operation_id);
    assert.equal(mig.relatorio.volta.motivo, 'conferência do proprietário');
    assert.deepEqual(mig.relatorio.totais, {}, 'o relatório da ativação fica');
    const situacao = (await req('GET', `/rebanho/modelo-novo/situacao?empresa_id=${c.empresaId}`, c.tok)).json();
    assert.equal(situacao.modelo, 'por_origem');
    assert.ok(situacao.migracoes[0].desfeita_em);

    // Replay: mesma chave → mesma resposta, nada muda.
    const replay = await voltar(c, c.tok, operation_id);
    assert.equal(replay.statusCode, 200, replay.body);
    assert.equal(replay.json().replay, true);
    assert.deepEqual({ ...replay.json(), replay: false }, corpo);
    assert.deepEqual(await estado(c), s1);

    // Chave nova: não há mais o que desfazer.
    const outra = await voltar(c);
    assert.equal(outra.statusCode, 409, outra.body);
    assert.equal(outra.json().code, 'REBANHO_MODELO_NOVO_INATIVO');
    assert.deepEqual(await estado(c), s1);
  });

  test('fatos depois da ativação: partida vai para a posição antiga certa; sem mapeamento cria posição antiga; pesos movidos e ajustados; tarefa nova', async () => {
    const c = await cenarioAntigo();
    const m = await migrar(c);
    const p = prisma();
    const novo = { dados: { modelo: MODELO_PASTO_CATEGORIA } };
    // Transferência no modelo novo: 10 cabeças da origem L2 saem de GA para GB (GB não tem L2 no mapeamento).
    const E3 = await c.evento('TRANSFERENCIA', '2027-06-05', novo);
    const X1 = await c.partida(E3, m.GA.id, -10, { origem_id: c.L2.id });
    const X2 = await c.partida(E3, m.GB.id, 10, { origem_id: c.L2.id });
    const pesoGB = combinarPesos([[30, 400], [10, m.pesoGA2]]);
    const WB = await c.peso(E3, m.GB.id, pesoGB);
    // Pesagem no modelo novo, no grupo GA.
    const E4 = await c.evento('PESAGEM', '2027-06-06', novo);
    const WA = await c.peso(E4, m.GA.id, 380, { medido: true });
    // Tarefa criada no modelo novo, no grupo GB.
    const T2 = await c.tarefa(m.GB.id);
    await reprojetar(p, c.clienteId, [m.GA.id, m.GB.id]);
    const dias = ['2026-10-01', '2026-10-10', '2027-06-05', '2027-06-06'];
    const t0 = await totaisPorDia(c, dias);

    const r = await voltar(c);
    assert.equal(r.statusCode, 200, r.body);
    const { resumo, conferencia } = r.json();
    assert.equal(resumo.partidas_posteriores_movidas, 2);
    assert.equal(resumo.posicoes_antigas_criadas, 1);
    assert.equal(resumo.pesos_movidos, 2);
    assert.equal(resumo.pesos_copiados, 2);
    assert.equal(resumo.pesos_ajustados, 2, 'GA: a saída só de L2 muda a média antiga; o peso do grupo prevalece no dia');
    assert.equal(resumo.tarefas_reapontadas, 1);
    assert.deepEqual(conferencia.diferencas, []);
    assert.equal(conferencia.avisos.find((a) => a.tipo === 'posicao_antiga_criada')?.origem_id, c.L2.id);

    // A saída de GA (origem L2) volta para O2; a chegada em GB (L2, sem mapeamento) cria a posição antiga (B, L2).
    const partida = (id) => p.partidaRebanho.findFirst({ where: { id } });
    assert.equal((await partida(X1.id)).posicao_id, c.O2.id);
    const nova = await p.posicaoRebanho.findFirst({ where: { id: (await partida(X2.id)).posicao_id } });
    assert.equal(nova.area_id, c.B.id);
    assert.equal(nova.chave_identidade, chaveIdentidade({ origem: c.L2.id, categoria: BOI, sexo: 'Macho', categoria_manejo_id: null }));
    assert.equal(nova.lote_entrada_id, c.L2.id);
    assert.equal(nova.identificador_sigla, 'VD', 'limite documentado: o identificador vira o da entrada');
    assert.equal(nova.quantidade_cabecas, 10);
    assert.ok((await p.partidaRebanho.findMany({ where: { empresa_id: c.empresaId } })).every((x) => x.origem_id === null));

    // Pesos: o de GB vai para O3 (mais cabeças) com cópia na posição nova; a pesagem de GA vai para O1 com cópia em O2.
    const pesosDe = async (eventoId) => (await p.pesoRebanho.findMany({ where: { evento_id: eventoId, ativa: true }, orderBy: { id: 'asc' } })).map((w) => [w.posicao_id, Number(w.peso_medio_kg)]);
    assert.equal((await p.pesoRebanho.findFirst({ where: { id: WB.id } })).posicao_id, c.O3.id);
    assert.equal((await p.pesoRebanho.findFirst({ where: { id: WA.id } })).posicao_id, c.O1.id);
    const deE4 = await pesosDe(E4.id);
    assert.deepEqual(deE4.map(([pos]) => pos).sort(), [c.O1.id, c.O2.id].sort());
    assert.ok(deE4.every(([, kg]) => kg === 380));
    // E3 tem: o peso de GB (O3 + cópia na nova) e o ajuste de GA (O1 e O2 com o peso do grupo).
    const deE3 = await pesosDe(E3.id);
    assert.deepEqual(deE3.map(([pos]) => pos).sort(), [c.O1.id, c.O2.id, c.O3.id, nova.id].sort());
    for (const [pos, kg] of deE3) assert.equal(kg, [c.O1.id, c.O2.id].includes(pos) ? m.pesoGA2 : pesoGB);

    // Projeção e tarefas.
    const posicao = (id) => p.posicaoRebanho.findFirst({ where: { id } });
    assert.equal((await posicao(c.O1.id)).quantidade_cabecas, 70);
    assert.equal(Number((await posicao(c.O1.id)).peso_medio_kg), 380);
    assert.equal((await posicao(c.O2.id)).quantidade_cabecas, 40);
    assert.equal((await posicao(c.O3.id)).quantidade_cabecas, 30);
    assert.equal((await p.lancamentoTarefa.findFirst({ where: { id: T2.id } })).posicao_id, c.O3.id, 'a posição antiga de GB com mais cabeças');
    assert.equal((await p.lancamentoTarefa.findFirst({ where: { id: c.T1.id } })).posicao_id, c.O1.id);
    assert.deepEqual(await totaisPorDia(c, dias), t0);
  });

  test('partida restaurada que não existe mais é pulada', async () => {
    const c = await cenarioAntigo();
    const m = await migrar(c);
    // A partida cancelada (inativa) foi apagada depois da ativação (como a exclusão definitiva faria).
    await prisma().partidaRebanho.delete({ where: { cliente_id_id: { cliente_id: c.clienteId, id: c.P5.id } } });
    const r = await voltar(c);
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().resumo.partidas_restauradas, 4);
    assert.equal(r.json().resumo.partidas_restauradas_ausentes, 1);
    assert.equal((await prisma().posicaoRebanho.findFirst({ where: { id: c.O2.id } })).quantidade_cabecas, 50);
    assert.equal((await prisma().partidaRebanho.count({ where: { posicao_id: { in: [m.GA.id, m.GB.id] } } })), 0);
  });

  test('não admin → 403 e nada muda', async () => {
    const c = await cenarioAntigo();
    await migrar(c);
    const antes = await estado(c);
    const r = await voltar(c, c.tokComum);
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(r.json().code, 'TENANT_ADMIN_REQUIRED');
    assert.deepEqual(await estado(c), antes);
  });

  test('fazenda que não usa o modelo novo → 409 REBANHO_MODELO_NOVO_INATIVO', async () => {
    const c = await cenarioAntigo();
    const antes = await estado(c);
    const r = await voltar(c);
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'REBANHO_MODELO_NOVO_INATIVO');
    assert.deepEqual(await estado(c), antes);
  });

  test('divergência (partida do modelo novo sem origem) → 409 REBANHO_VOLTA_DIVERGENTE e a transação inteira volta', async () => {
    const c = await cenarioAntigo();
    const m = await migrar(c);
    const E3 = await c.evento('TRANSFERENCIA', '2027-06-05', { dados: { modelo: MODELO_PASTO_CATEGORIA } });
    await c.partida(E3, m.GA.id, -1);
    await c.partida(E3, m.GB.id, 1, { origem_id: c.L1.id });
    await reprojetar(prisma(), c.clienteId, [m.GA.id, m.GB.id]);
    const antes = await estado(c);
    const r = await voltar(c);
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'REBANHO_VOLTA_DIVERGENTE');
    assert.equal(r.json().details.diferencas[0].tipo, 'partida_sem_origem');
    assert.deepEqual(await estado(c), antes);
    const ativacao = await prisma().rebanhoLedgerAtivacao.findFirst({ where: { cliente_id: c.clienteId, empresa_id: c.empresaId } });
    assert.equal(ativacao.modelo, MODELO_PASTO_CATEGORIA);
    assert.equal((await prisma().rebanhoMigracaoModelo.findFirst({ where: { id: m.M.id } })).desfeita_em, null);
  });

  test('conferência por dia: rastreio que devolve a partida para outro pasto → 409 REBANHO_VOLTA_DIVERGENTE', async () => {
    const c = await cenarioAntigo();
    const m = await migrar(c);
    // Rastreio corrompido: a chegada em B (P4) "voltaria" para O1, no pasto A.
    await prisma().rebanhoMigracaoItem.updateMany({ where: { migracao_id: m.M.id, tipo: 'partida_reapontada', registro_id: c.P4.id }, data: { posicao_antiga_id: c.O1.id } });
    const antes = await estado(c);
    const r = await voltar(c);
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'REBANHO_VOLTA_DIVERGENTE');
    const tipos = new Set(r.json().details.diferencas.map((d) => d.tipo));
    assert.ok(tipos.has('total_do_dia') && tipos.has('partidas_do_evento'), r.body);
    assert.deepEqual(await estado(c), antes);
  });

  // O líder habilita depois da integração (WP-B comandos + WP-C migração): ativação real → comandos do modelo novo →
  // volta → nova ativação, conferindo os totais por dia e o estado antigo a cada passo.
  test.todo('ida e volta completa: ativação → comandos do modelo novo → volta → reativação');
});
