/**
 * MAK IA P6 (D-PROD-629) — tarefas longas no servidor. PostgreSQL real; nenhuma IA (nem falsa): a tarefa não usa modelo.
 *
 * Prova:
 *   - desligado (sem MAK_IA_JOBS_ENABLED): pedir é recusado com 503 e a passada não faz nada;
 *   - pedido repetido devolve a mesma tarefa; só o dono lista e cancela;
 *   - worker interrompido no meio: retoma do cursor sem somar de novo o que já foi lido;
 *   - dois agendadores ao mesmo tempo: a tarefa é pega uma vez só;
 *   - reserva vencida (processo caiu): outra passada retoma;
 *   - cancelada no meio da passada: quem processava perde a reserva e não grava resultado;
 *   - provedor de IA desligado: a tarefa termina igual; prazo vencido expira; dono inativo falha;
 *   - `/automacoes/rodar` roda as tarefas na mesma passada.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { codificarCursor, decodificarCursor } from '../src/centralEventos/centralEventos.js';
import {
  EVENTOS_POR_PAGINA, LEASE_MS, PAGINAS_POR_PASSADA, chaveDaTarefa, esquecerTabelaDeTarefas, normalizarPedidoDeTarefa, rodarTarefas, somarPagina,
} from '../src/modules/assistente/assistenteTarefas.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const SEGREDO = 's'.repeat(40);
const VARS = ['MAK_IA_JOBS_ENABLED', 'MAK_IA_PROVIDER', 'AUTOMACOES_SEGREDO'];
/** @type {Record<string, string | undefined>} */
const guardadas = {};

before(async () => {
  for (const v of VARS) guardadas[v] = process.env[v];
  process.env.AUTOMACOES_SEGREDO = SEGREDO;
  app = await criarApp();
  await app.ready();
});
after(async () => {
  for (const v of VARS) (guardadas[v] === undefined ? delete process.env[v] : (process.env[v] = guardadas[v]));
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
  esquecerTabelaDeTarefas();
  process.env.MAK_IA_JOBS_ENABLED = 'true';
  delete process.env.MAK_IA_PROVIDER;
});

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  return { adm, c, e, token: corpo.token };
};
const pedido = (x, extra = {}) => ({ empresa_id: x.e.id, tipo: 'resumo_eventos', parametros: { desde: '2027-01-01', ate: '2027-06-15', ...extra } });
const pedir = async (x, extra) => {
  const r = await chamar('POST', '/assistente/tarefas', x.token, pedido(x, extra));
  assert.ok([200, 201].includes(r.statusCode), r.body);
  return r.json().tarefa;
};
const tarefa = (id) => prisma().tarefaAssistente.findFirst({ where: { id } });

/**
 * Leitor de páginas falso: `total` eventos em páginas do tamanho pedido, com cursor de verdade. Conta quantas vezes
 * cada página foi lida e pode falhar ou fazer algo antes de uma página.
 */
const leitorFalso = ({ total, falharNaPagina = -1, antesDaPagina = null }) => {
  const lidas = new Map();
  const ler = async (_contexto, filtro) => {
    const inicio = filtro.depois ? Number(decodificarCursor(filtro.depois).i.replace('ev', '')) || 0 : 0;
    const pagina = Math.floor(inicio / filtro.limite);
    lidas.set(pagina, (lidas.get(pagina) ?? 0) + 1);
    if (antesDaPagina) await antesDaPagina(pagina);
    if (pagina === falharNaPagina) {
      falharNaPagina = -1; // falha uma vez só
      throw new Error('banco caiu');
    }
    const fim = Math.min(total, inicio + filtro.limite);
    const eventos = [];
    for (let k = inicio; k < fim; k += 1) eventos.push({ tipo: k % 2 ? 'estoque.entrada.criada' : 'rebanho.pesagem', modulo: k % 2 ? 'estoque' : 'rebanho', ocorrido_em: '2027-03-01T12:00:00.000Z' });
    return { eventos, proximo: codificarCursor({ t: '2027-03-01T12:00:00.000Z', i: `ev${String(fim).padStart(6, '0')}` }), completo: fim >= total };
  };
  return { ler, lidas };
};

describe('regras puras (D-PROD-629)', () => {
  test('pedido: tipo, período e tipos de evento conferidos; chave estável', () => {
    assert.deepEqual(normalizarPedidoDeTarefa({ tipo: 'resumo_eventos', parametros: { desde: '2027-01-01', ate: '2027-01-31' } }).parametros, { desde: '2027-01-01', ate: '2027-01-31', tipos: [] });
    assert.throws(() => normalizarPedidoDeTarefa({ tipo: 'apagar_tudo', parametros: {} }), /tipo de tarefa desconhecido/);
    assert.throws(() => normalizarPedidoDeTarefa({ tipo: 'resumo_eventos', parametros: { desde: '2027-02-01', ate: '2027-01-01' } }), /depois do começo/);
    assert.throws(() => normalizarPedidoDeTarefa({ tipo: 'resumo_eventos', parametros: { desde: '2025-01-01', ate: '2027-01-01' } }), /no máximo/);
    assert.throws(() => normalizarPedidoDeTarefa({ tipo: 'resumo_eventos', parametros: { desde: '2027-01-01', ate: '2027-01-02', tipos: ['inventado'] } }), /desconhecido/);
    const a = chaveDaTarefa('u', 'e', 'resumo_eventos', { desde: '2027-01-01', ate: '2027-01-31', tipos: [] });
    assert.equal(a, chaveDaTarefa('u', 'e', 'resumo_eventos', { desde: '2027-01-01', ate: '2027-01-31', tipos: [] }));
    assert.notEqual(a, chaveDaTarefa('u2', 'e', 'resumo_eventos', { desde: '2027-01-01', ate: '2027-01-31', tipos: [] }));
  });
  test('soma por página: conta por tipo e módulo; evento depois do fim fica de fora', () => {
    const { parcial, passou } = somarPagina({ lidos: 1, por_tipo: { a: 1 }, por_modulo: { m: 1 } }, [
      { tipo: 'a', modulo: 'm', ocorrido_em: '2027-01-01T00:00:00.000Z' },
      { tipo: 'b', modulo: 'm', ocorrido_em: '2027-02-01T00:00:00.000Z' },
    ], '2027-01-15T00:00:00.000Z');
    assert.deepEqual(parcial, { lidos: 2, por_tipo: { a: 2 }, por_modulo: { m: 2 } });
    assert.equal(passou, true);
  });
});

describe('tarefas longas (D-PROD-629)', () => {
  test('desligado: pedir é recusado e a passada não faz nada', async () => {
    const x = await cenario();
    delete process.env.MAK_IA_JOBS_ENABLED;
    const r = await chamar('POST', '/assistente/tarefas', x.token, pedido(x));
    assert.equal(r.statusCode, 503, r.body);
    assert.equal(r.json().code ?? r.json().error?.code ?? 'ASSISTENTE_TAREFAS_DESLIGADAS', 'ASSISTENTE_TAREFAS_DESLIGADAS');
    assert.deepEqual(await rodarTarefas(), { ligadas: false, pegas: 0, desfechos: {} });
  });

  test('pedido repetido devolve a mesma tarefa; só o dono lista e cancela; termina com o resultado real', async () => {
    const x = await cenario();
    const r1 = await chamar('POST', '/assistente/tarefas', x.token, pedido(x));
    assert.equal(r1.statusCode, 201, r1.body);
    const r2 = await chamar('POST', '/assistente/tarefas', x.token, pedido(x));
    assert.equal(r2.statusCode, 200);
    assert.equal(r2.json().repetida, true);
    assert.equal(r2.json().tarefa.id, r1.json().tarefa.id);
    assert.equal(await prisma().tarefaAssistente.count(), 1);

    // Outra pessoa do tenant não vê nem cancela.
    const hash = (await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'administrador' } });
    const { corpo: outro } = await autenticarNoApp(app, { login, senha: x.adm.credenciais.senha });
    assert.deepEqual((await chamar('GET', `/assistente/tarefas?empresa_id=${x.e.id}`, outro.token)).json().items, []);
    assert.equal((await chamar('POST', `/assistente/tarefas/${r1.json().tarefa.id}/cancelar`, outro.token)).statusCode, 404);

    // Pela central de eventos de verdade (sem eventos no período): termina com zero.
    const passada = await rodarTarefas();
    assert.equal(passada.pegas, 1);
    assert.equal(passada.desfechos.concluida, 1, JSON.stringify(passada));
    const lista = (await chamar('GET', `/assistente/tarefas?empresa_id=${x.e.id}`, x.token)).json().items;
    assert.equal(lista[0].estado, 'concluida');
    assert.equal(lista[0].resultado.lidos, 0);
    assert.deepEqual(lista[0].resultado.periodo, { desde: '2027-01-01', ate: '2027-06-15' });
    assert.equal((await rodarTarefas()).pegas, 0, 'concluída não volta');
  });

  test('worker interrompido no meio: retoma do cursor e não soma duas vezes', async () => {
    const x = await cenario();
    const t = await pedir(x);
    const total = EVENTOS_POR_PAGINA * 3 + 17;
    const leitor = leitorFalso({ total, falharNaPagina: 2 });
    const p1 = await rodarTarefas({ lerPagina: leitor.ler });
    assert.equal(p1.desfechos.tentar_de_novo, 1, JSON.stringify(p1));
    const meio = await tarefa(t.id);
    assert.equal(meio.resultado.lidos, EVENTOS_POR_PAGINA * 2, 'páginas 0 e 1 guardadas antes de cair');
    const p2 = await rodarTarefas({ lerPagina: leitor.ler });
    assert.equal(p2.desfechos.concluida, 1, JSON.stringify(p2));
    const fim = await tarefa(t.id);
    assert.equal(fim.estado, 'concluida');
    assert.equal(fim.resultado.lidos, total, 'cada evento contado uma vez');
    assert.equal(leitor.lidas.get(0), 1, 'a página 0 não foi lida de novo');
    assert.equal(leitor.lidas.get(1), 1);
    assert.equal(fim.tentativas, 2);
  });

  test('relatório maior que uma passada continua na próxima', async () => {
    const x = await cenario();
    const t = await pedir(x);
    const total = EVENTOS_POR_PAGINA * (PAGINAS_POR_PASSADA + 2);
    const leitor = leitorFalso({ total });
    assert.equal((await rodarTarefas({ lerPagina: leitor.ler })).desfechos.continua, 1);
    assert.equal((await tarefa(t.id)).estado, 'pendente');
    assert.equal((await rodarTarefas({ lerPagina: leitor.ler })).desfechos.concluida, 1);
    assert.equal((await tarefa(t.id)).resultado.lidos, total);
  });

  test('dois agendadores ao mesmo tempo: a tarefa é pega uma vez só', async () => {
    const x = await cenario();
    const t = await pedir(x);
    const leitor = leitorFalso({ total: 30 });
    const [a, b] = await Promise.all([rodarTarefas({ lerPagina: leitor.ler }), rodarTarefas({ lerPagina: leitor.ler })]);
    assert.equal(a.pegas + b.pegas, 1, JSON.stringify([a, b]));
    assert.equal((await tarefa(t.id)).resultado.lidos, 30);
    assert.equal(leitor.lidas.get(0), 1);
  });

  test('reserva vencida (o processo caiu): outra passada retoma; reserva válida não', async () => {
    const x = await cenario();
    const t = await pedir(x);
    const agora = new Date();
    await prisma().tarefaAssistente.update({ where: { id: t.id }, data: { estado: 'executando', lease_ate: new Date(agora.getTime() + LEASE_MS) } });
    assert.equal((await rodarTarefas({ lerPagina: leitorFalso({ total: 5 }).ler })).pegas, 0, 'outro ainda processa');
    await prisma().tarefaAssistente.update({ where: { id: t.id }, data: { lease_ate: new Date(agora.getTime() - 1000) } });
    assert.equal((await rodarTarefas({ lerPagina: leitorFalso({ total: 5 }).ler })).desfechos.concluida, 1);
  });

  test('cancelada no meio da passada: perde a reserva e não grava resultado', async () => {
    const x = await cenario();
    const t = await pedir(x);
    const leitor = leitorFalso({
      total: EVENTOS_POR_PAGINA * 3,
      antesDaPagina: async (pagina) => {
        if (pagina === 1) assert.equal((await chamar('POST', `/assistente/tarefas/${t.id}/cancelar`, x.token)).json().cancelada, true);
      },
    });
    const p = await rodarTarefas({ lerPagina: leitor.ler });
    assert.equal(p.desfechos.perdeu_reserva, 1, JSON.stringify(p));
    const depois = await tarefa(t.id);
    assert.equal(depois.estado, 'cancelada');
    assert.equal(depois.concluida_em, null);
    assert.equal((await rodarTarefas({ lerPagina: leitor.ler })).pegas, 0, 'cancelada não volta');
    // Pedir de novo recomeça do zero.
    const novo = await pedir(x);
    assert.equal(novo.id, t.id);
    assert.equal(novo.estado, 'pendente');
    assert.equal((await tarefa(t.id)).cursor, null);
  });

  test('provedor de IA desligado não muda nada; prazo vencido expira; dono inativo falha', async () => {
    const x = await cenario();
    process.env.MAK_IA_PROVIDER = 'desligado';
    const t1 = await pedir(x);
    assert.equal((await rodarTarefas({ lerPagina: leitorFalso({ total: 3 }).ler })).desfechos.concluida, 1);
    assert.equal((await tarefa(t1.id)).estado, 'concluida');

    const t2 = await pedir(x, { ate: '2027-06-14' });
    await prisma().tarefaAssistente.update({ where: { id: t2.id }, data: { prazo_em: new Date(Date.now() - 1000) } });
    assert.equal((await rodarTarefas()).desfechos.expirada, 1);

    const t3 = await pedir(x, { ate: '2027-06-13' });
    await prisma().usuario.update({ where: { id: x.adm.usuario.id }, data: { ativo: false } });
    assert.equal((await rodarTarefas()).desfechos.falhou, 1);
    assert.match((await tarefa(t3.id)).erro, /não tem mais acesso/);
  });

  test('/automacoes/rodar roda as tarefas na mesma passada', async () => {
    const x = await cenario();
    const t = await pedir(x);
    const r = await app.inject({ method: 'POST', url: '/automacoes/rodar', headers: { authorization: `Bearer ${SEGREDO}` } });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().tarefas?.pegas, 1, r.body);
    assert.equal((await tarefa(t.id)).estado, 'concluida');
  });
});
