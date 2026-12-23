/**
 * D-PROD-268 — frente DEPÓSITO: cancelamento (estorno exato) da transferência entre depósitos pelas rotas
 *   POST /movimentacoes-estoque/:id/cancelar-transferencia
 *   GET  /movimentacoes-estoque/:id/elegibilidade-cancelamento-transferencia?empresa_id=…
 * Contra PostgreSQL real e HTTP autenticado. Montagem pelas rotas de sempre (entrada documentada,
 * transferência, baixa do cocho). Depois de cada cancelamento, a reconciliação (I1–I5) fica limpa.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import {
  cancelarTransferencia as cancelarNoServico,
  TIPO_OPERACAO_CANCELAR_TRANSFERENCIA,
  ACAO_AUDITORIA_CANCELAR_TRANSFERENCIA,
} from '../src/modules/movimentacoesEstoque/transferenciaEstornoService.js';
import { TIPO_ESTORNO_TRANSFERENCIA_ENVIADA, TIPO_ESTORNO_TRANSFERENCIA_RECEBIDA } from '../src/modules/estoqueFisico/estoqueFisicoMotor.js';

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

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const qs = (obj) => '?' + new URLSearchParams(obj).toString();
const hoje = () => new Date().toISOString().slice(0, 10);
const opId = () => `canc-${randomUUID()}`;

const acoes = (v) => ({ visualizar: v, novo: v, salvar: v, editar: v, excluir: v, importar: v, exportar: v });
const doMapa = (mapa) => ({ modulos_permitidos: ['mapa'], permissoes_telas: [{ modulo_id: 'mapa', tela_id: 'pec-mapa-geral', ...acoes(false), visualizar: true }], mapa_geral_permissoes: mapa });

let seq = 0;
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
  const p = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: 'Sal mineral', unidade_principal_estoque: 'KG' } });
  const outro = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: 'Ureia', unidade_principal_estoque: 'KG' } });
  const local = (nome) => prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome } });
  const galpao = await local('Galpão');
  const barracao = await local('Barracão');
  const retiro = await local('Retiro');
  const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const compra = (await chamar('GET', '/estoque/motivos-entrada', token)).json().items.find((m) => m.nome === 'Compra').id;
  return { adm, c, e, e2, p, outro, galpao, barracao, retiro, token, compra };
};

/** Conta comum (papel `usuario`) com a linha de Permissão dada. */
const conta = async (x, permissao) => {
  const hash = (await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } })).senha_hash;
  const login = `op-${randomUUID().slice(0, 8)}`;
  const u = await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Operador', login, senha_hash: hash, papel_tenant: 'usuario' } });
  if (permissao) await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Operador', ...permissao } });
  const { corpo } = await autenticarNoApp(app, { login, senha: x.adm.credenciais.senha });
  assert.ok(corpo.token);
  return { token: corpo.token, login, usuarioId: u.id };
};

const entrar = async (x, kg, custo, deposito = x.galpao, produto = x.p) => {
  const r = await chamar('POST', '/estoque/entradas', x.token, {
    empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, motivo_id: x.compra, data_entrada: hoje(),
    itens: [{ produto_id: produto.id, local_estoque_id: deposito.id, unidade: 'KG', quantidade: kg, custo_unitario: custo }],
  });
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};
const transferir = async (x, kg, origem = x.galpao, destino = x.barracao, produto = x.p) => {
  const r = await chamar('POST', '/movimentacoes-estoque/comandos/transferencia-locais', x.token, {
    operation_id: `tr-${randomUUID()}`, empresa_id: x.e.id, produto_id: produto.id, local_origem_id: origem.id, local_destino_id: destino.id, quantidade: kg,
  });
  assert.equal(r.statusCode, 201, r.body);
  return { s: r.json().movimentacao_saida, r: r.json().movimentacao_entrada };
};
const suplementar = async (x, kg, deposito) => {
  const r = await chamar('POST', '/movimentacoes-estoque/comandos/saida-suplementacao', x.token, {
    operation_id: `sup-${randomUUID()}`, empresa_id: x.e.id, produto_id: x.p.id, local_origem_id: deposito.id, quantidade: kg, ponto_suplementacao_id: 'ponto-1',
  });
  assert.equal(r.statusCode, 201, r.body);
  return r.json().movimentacao;
};

const cancelar = (x, id, { token = x.token, operation_id = opId(), motivo = 'transferida para o depósito errado', empresa_id = x.e.id, ...extra } = {}) =>
  chamar('POST', `/movimentacoes-estoque/${id}/cancelar-transferencia`, token, { empresa_id, motivo, operation_id, ...extra });
const elegibilidade = (x, id, { token = x.token, empresa_id = x.e.id } = {}) =>
  chamar('GET', `/movimentacoes-estoque/${id}/elegibilidade-cancelamento-transferencia${qs({ empresa_id })}`, token);

const mov = (id) => prisma().movimentacaoEstoque.findUnique({ where: { id } });
const estoqueAtual = async (x) => (await prisma().produto.findUnique({ where: { id: x.p.id } })).estoque_atual.toString();
const camadas = async (x, deposito) =>
  (await prisma().estoqueLoteNota.findMany({ where: { cliente_id: x.c, produto_id: x.p.id, local_estoque_id: deposito.id }, orderBy: { createdAt: 'asc' } }))
    .map((l) => [l.id, l.quantidade_disponivel.toString(), l.status]);
/** Tudo que uma recusa não pode ter mudado (inclusive recibo e auditoria). */
const retrato = async (x) => ({
  movimentos: await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' }, select: { id: true, status: true, movimento_filho_id: true, numero_movimentacao: true } }),
  lotes: await prisma().estoqueLoteNota.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' }, select: { id: true, status: true, quantidade_disponivel: true, custo_unitario: true } }),
  produtos: await prisma().produto.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' }, select: { id: true, estoque_atual: true } }),
  auditoria: await prisma().auditLog.count({ where: { cliente_id: x.c } }),
  recibos: await prisma().operacaoIdempotente.count({ where: { cliente_id: x.c } }),
});
const reconciliacaoLimpa = async (x) => {
  const rec = await chamar('GET', `/estoque-fisico/reconciliacao${qs({ empresa_id: x.e.id })}`, x.token);
  assert.equal(rec.statusCode, 200, rec.body);
  assert.deepEqual(rec.json().achados, [], rec.body.slice(0, 1500));
};
const erro = (r, status, code, reason) => {
  assert.equal(r.statusCode, status, r.body);
  const j = r.json();
  assert.equal(j.code, code, r.body);
  if (reason !== undefined) assert.equal(j.reason ?? j.details?.reason, reason, r.body);
  return j;
};

describe('D-PROD-268 depósito — POST cancelar-transferencia', () => {
  test('caminho feliz pela Saída: ensaio elegível, estorno exato, números n/n+1, 3 AuditLog, recibo; replay, conflito e nova chave', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    await entrar(x, '100', '4');
    const origemAntes = await camadas(x, x.galpao);
    const { s, r } = await transferir(x, 130);
    assert.equal(await estoqueAtual(x), '200');

    const g = elegibilidade(x, s.id);
    const ge = (await g).json();
    assert.equal((await g).statusCode, 200, (await g).body);
    assert.deepEqual([ge.elegivel, ge.pode_cancelar, ge.requer_permissao, ge.codigo], [true, true, 'cancelar_lancamentos_estoque', null], JSON.stringify(ge));
    assert.deepEqual([ge.efeitos.quantidade, ge.efeitos.origem.nome, ge.efeitos.destino.nome, ge.efeitos.numero_saida], ['130.0000', 'Galpão', 'Barracão', s.numero_movimentacao]);
    const depoisDoEnsaio = await retrato(x);

    const chave = opId();
    const res = await cancelar(x, s.id, { operation_id: chave });
    assert.equal(res.statusCode, 200, res.body);
    const b = res.json();
    assert.deepEqual([b.committed, b.replay, b.operation_id], [true, false, chave]);
    assert.deepEqual([b.movimentacao_saida.id, b.movimentacao_saida.status, b.movimentacao_saida.movimento_filho_id], [s.id, 'Estornada', r.id]);
    assert.deepEqual([b.movimentacao_entrada.id, b.movimentacao_entrada.status, b.movimentacao_entrada.movimento_filho_id], [r.id, 'Estornada', b.estorno_destino.id]);
    assert.deepEqual(
      [b.estorno_destino.tipo_movimentacao, b.estorno_destino.tipo_detalhado, b.estorno_destino.movimento_pai_id, b.estorno_destino.local_estoque_origem, b.estorno_destino.local_estoque_destino],
      ['Saída', TIPO_ESTORNO_TRANSFERENCIA_RECEBIDA, r.id, x.barracao.id, null],
    );
    assert.deepEqual(
      [b.estorno_origem.tipo_movimentacao, b.estorno_origem.tipo_detalhado, b.estorno_origem.movimento_pai_id, b.estorno_origem.local_estoque_destino, b.estorno_origem.local_estoque_origem],
      ['Entrada', TIPO_ESTORNO_TRANSFERENCIA_ENVIADA, s.id, x.galpao.id, null],
    );
    assert.equal(Number(b.estorno_origem.numero_movimentacao), Number(b.estorno_destino.numero_movimentacao) + 1);
    assert.match(b.estorno_destino.numero_movimentacao, /^[0-9]+$/);
    assert.equal(b.estorno_destino.valor_total, s.valor_total);
    assert.match(b.estorno_destino.motivo_movimentacao, new RegExp(`^Cancelamento da transferência ${s.numero_movimentacao}: transferida para o depósito errado$`));
    assert.equal(b.devolvido.length, 2);
    assert.equal('cliente_id' in b.estorno_destino, false);
    // estoque físico
    assert.deepEqual(await camadas(x, x.galpao), origemAntes);
    assert.ok((await camadas(x, x.barracao)).every(([, disp, status]) => disp === '0' && status === 'Estornado'));
    assert.equal(await estoqueAtual(x), '200');
    // auditoria e recibo
    const audit = await prisma().auditLog.findMany({ where: { cliente_id: x.c, OR: [{ entidade_id: { in: [b.estorno_destino.id, b.estorno_origem.id] } }, { acao: ACAO_AUDITORIA_CANCELAR_TRANSFERENCIA }] } });
    assert.equal(audit.length, 3);
    const evento = audit.find((a) => a.acao === ACAO_AUDITORIA_CANCELAR_TRANSFERENCIA);
    assert.deepEqual([evento.entidade, evento.entidade_id, evento.usuario_id, evento.dados_novos.motivo_informado], ['MovimentacaoEstoque', s.id, x.adm.usuario.id, true]);
    const recibo = await prisma().operacaoIdempotente.findFirst({ where: { cliente_id: x.c, operation_key: chave } });
    assert.deepEqual([recibo.tipo_operacao, recibo.status], [TIPO_OPERACAO_CANCELAR_TRANSFERENCIA, 'committed']);
    assert.equal(depoisDoEnsaio.recibos + 1, (await retrato(x)).recibos, 'o ensaio não gravou recibo');
    await reconciliacaoLimpa(x);

    // replay: mesma chave e mesmo corpo → mesmo corpo, sem efeito novo
    const antesReplay = await retrato(x);
    const rep = await cancelar(x, s.id, { operation_id: chave });
    assert.equal(rep.statusCode, 200, rep.body);
    assert.deepEqual(rep.json(), { ...b, replay: true });
    assert.deepEqual(await retrato(x), antesReplay);
    // mesma chave com outro motivo → conflito
    erro(await cancelar(x, s.id, { operation_id: chave, motivo: 'outro motivo qualquer' }), 409, 'IDEMPOTENCY_CONFLICT');
    // chave nova depois de cancelada → já estornada (pelas duas pernas)
    erro(await cancelar(x, s.id), 409, 'TRANSFERENCIA_CANCELAMENTO_BLOQUEADO', 'original_ja_estornado');
    erro(await cancelar(x, r.id), 409, 'TRANSFERENCIA_CANCELAMENTO_BLOQUEADO', 'original_ja_estornado');
    const g2 = (await elegibilidade(x, s.id)).json();
    assert.deepEqual([g2.elegivel, g2.codigo, g2.detalhes.reason], [false, 'TRANSFERENCIA_CANCELAMENTO_BLOQUEADO', 'original_ja_estornado']);
    assert.deepEqual(await retrato(x), antesReplay);
  });

  test('pela Entrada (R), custo exato: destino volta a 10 kg a 1,00; DELETE continua recusado', async () => {
    const x = await cenario();
    await entrar(x, '10', '10');
    await entrar(x, '10', '1', x.barracao);
    const destinoAntes = await camadas(x, x.barracao);
    const { s, r } = await transferir(x, 10);
    const res = await cancelar(x, r.id);
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().movimentacao_saida.id, s.id);
    const disp = (await prisma().estoqueLoteNota.findMany({ where: { cliente_id: x.c, local_estoque_id: x.barracao.id, status: 'Disponivel' } }));
    assert.deepEqual(disp.map((l) => [l.quantidade_disponivel.toString(), l.custo_unitario.toString()]), [['10', '1']]);
    assert.deepEqual((await camadas(x, x.barracao)).slice(0, 1), destinoAntes);
    assert.equal((await mov(res.json().estorno_destino.id)).custo_medio_depois.toString(), '1');
    erro(await chamar('DELETE', `/movimentacoes-estoque/${s.id}`, x.token), 409, 'MOVIMENTO_CANCELAMENTO_OBRIGATORIO');
    await reconciliacaoLimpa(x);
  });

  test('D-PROD-314: com movimento depois nos depósitos (origem OU destino) → 409 registro posterior (ensaio e POST, nada muda), antes do saldo negativo; exclui o mais recente primeiro (pares já excluídos saem da simulação junto); outro produto não conta; cadeia A→B→C sai do último ao primeiro', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    const t1 = await transferir(x, 30);
    await entrar(x, '5', '9', x.galpao, x.outro);
    const sup = await suplementar(x, 5, x.barracao);
    const ret = await retrato(x);
    // D-PROD-314: o saldo negativo (sem t1 o Barracão ficaria em −5) agora é precedido pela recusa do registro
    // posterior: a baixa do cocho no DESTINO é o mais recente que ainda vale (a entrada do outro produto não conta).
    const g = (await elegibilidade(x, t1.s.id)).json();
    assert.deepEqual([g.elegivel, g.codigo, g.detalhes.reason, g.detalhes.local_estoque_id, g.detalhes.posterior_id], [false, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR', 'registro_posterior', x.barracao.id, sup.id], JSON.stringify(g));
    assert.equal(g.efeitos.quantidade, '30.0000');
    const j = erro(await cancelar(x, t1.s.id), 409, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR', 'registro_posterior');
    assert.deepEqual([j.details.posterior_id, j.details.posterior_numero, j.details.local_estoque_id], [sup.id, sup.numero_movimentacao, x.barracao.id]);
    assert.deepEqual(await retrato(x), ret);

    // entrada na ORIGEM depois: 409 apontando a entrada, nada muda; excluída a entrada (a mais recente), o cancelamento
    // sai normalmente (o Galpão volta a 71 kg; o Barracão fica com 25)
    const t2 = await transferir(x, 20);
    const ent = await entrar(x, '1', '3');
    const ret2 = await retrato(x);
    const j2 = erro(await cancelar(x, t2.r.id), 409, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR', 'registro_posterior');
    assert.deepEqual([j2.details.posterior_id, j2.details.local_estoque_id], [ent.itens[0].movimentacao_estoque_id, x.galpao.id]);
    assert.deepEqual(await retrato(x), ret2);
    const ex = await chamar('POST', `/estoque/entradas/${ent.id}/excluir`, x.token, { empresa_id: x.e.id, versao: ent.versao, motivo: 'lançada errada', operation_id: opId() });
    assert.equal(ex.statusCode, 200, ex.body);
    const r2 = await cancelar(x, t2.r.id);
    assert.equal(r2.statusCode, 200, r2.body);
    // depois só havia o par já excluído da entrada: ele sai da simulação junto (marcado `exclusao_recalculo:`) e
    // nenhum movimento que ainda vale é regravado
    assert.deepEqual([r2.json().recalculo.movimentos, r2.json().recalculo.dependentes], [0, 0], JSON.stringify(r2.json().recalculo));
    const parEntrada = await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: x.c, OR: [{ id: ent.itens[0].movimentacao_estoque_id }, { movimento_pai_id: ent.itens[0].movimentacao_estoque_id }] } });
    assert.equal(parEntrada.length, 2);
    assert.ok(parEntrada.every((m) => String(m.movimentacao_grupo_id ?? '').startsWith('exclusao_recalculo:')), JSON.stringify(parEntrada.map((m) => m.movimentacao_grupo_id)));
    assert.equal(await estoqueAtual(x), '95');
    await reconciliacaoLimpa(x);

    // outro produto nos mesmos locais não conta: estorno exato
    const y = await cenario();
    await entrar(y, '50', '2');
    await entrar(y, '50', '2', y.galpao, y.outro);
    const ty = await transferir(y, 10);
    await transferir(y, 5, y.galpao, y.barracao, y.outro);
    const ry = await cancelar(y, ty.s.id);
    assert.deepEqual([ry.statusCode, ry.json().recalculo], [200, null]);
    await reconciliacaoLimpa(y);

    // cadeia A→B→C: o B→C é posterior ao A→B no Barracão → 409 apontando a perna mais recente do B→C (a recebida,
    // que também cita o Barracão como origem), nada muda; o último elo é estorno exato. Depois dele o par B→C já
    // excluído sai da simulação junto com o A→B: o primeiro sai também, e os três depósitos voltam ao de antes.
    const z = await cenario();
    await entrar(z, '50', '2');
    const ab = await transferir(z, 20, z.galpao, z.barracao);
    const bc = await transferir(z, 10, z.barracao, z.retiro);
    const retz = await retrato(z);
    const jz = erro(await cancelar(z, ab.s.id), 409, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR', 'registro_posterior');
    assert.deepEqual([jz.details.posterior_id, jz.details.posterior_numero, jz.details.local_estoque_id], [bc.r.id, bc.r.numero_movimentacao, z.barracao.id], JSON.stringify(jz.details));
    assert.deepEqual(await retrato(z), retz);
    const rbc = await cancelar(z, bc.s.id);
    assert.equal(rbc.statusCode, 200, rbc.body);
    assert.equal(rbc.json().recalculo, null, 'o último elo é estorno exato');
    const rab = await cancelar(z, ab.s.id);
    assert.equal(rab.statusCode, 200, rab.body);
    // o par B→C (já excluído) sai da simulação junto com o A→B, marcado `exclusao_recalculo:`; nada que vale é regravado
    assert.deepEqual([rab.json().recalculo.movimentos, rab.json().recalculo.dependentes], [0, 0], JSON.stringify(rab.json().recalculo));
    const parBc = await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: z.c, OR: [{ id: { in: [bc.s.id, bc.r.id] } }, { movimento_pai_id: { in: [bc.s.id, bc.r.id] } }] } });
    assert.ok(parBc.length >= 4 && parBc.every((m) => String(m.movimentacao_grupo_id ?? '').startsWith('exclusao_recalculo:')), JSON.stringify(parBc.map((m) => [m.tipo_detalhado, m.movimentacao_grupo_id])));
    const disponivel = async (deposito) => (await prisma().estoqueLoteNota.findMany({ where: { cliente_id: z.c, produto_id: z.p.id, local_estoque_id: deposito.id, status: 'Disponivel' } }))
      .reduce((t, l) => t + Number(l.quantidade_disponivel), 0);
    assert.deepEqual([await disponivel(z.galpao), await disponivel(z.barracao), await disponivel(z.retiro)], [50, 0, 0]);
    assert.equal(await estoqueAtual(z), '50');
    assert.deepEqual([(await mov(ab.s.id)).status, (await mov(ab.r.id)).status, (await mov(bc.s.id)).status, (await mov(bc.r.id)).status], ['Estornada', 'Estornada', 'Estornada', 'Estornada']);
    await reconciliacaoLimpa(z);
  });

  test('locais: origem inativa → 422 local_inativo (nada muda); destino inativo aceito', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    const t = await transferir(x, 30);
    await prisma().localEstoque.update({ where: { id: x.galpao.id }, data: { ativo: false } });
    const ret = await retrato(x);
    erro(await cancelar(x, t.s.id), 422, 'ESTOQUE_LOCAL_INVALIDO', 'local_inativo');
    const g = (await elegibilidade(x, t.s.id)).json();
    assert.deepEqual([g.elegivel, g.codigo, g.detalhes.reason, g.detalhes.field], [false, 'ESTOQUE_LOCAL_INVALIDO', 'local_inativo', 'local_origem_id']);
    assert.deepEqual(await retrato(x), ret);
    await prisma().localEstoque.update({ where: { id: x.galpao.id }, data: { ativo: true } });
    await prisma().localEstoque.update({ where: { id: x.barracao.id }, data: { ativo: false } });
    assert.equal((await cancelar(x, t.s.id)).statusCode, 200);
    await reconciliacaoLimpa(x);
  });

  test('identidade, tenancy e contrato: 404 iguais, empresa de outro tenant, nao_e_transferencia, campos extras e motivo vazio → 400', async () => {
    const x = await cenario();
    const outro = await cenario();
    await entrar(x, '100', '2');
    const t = await transferir(x, 30);
    const sup = await suplementar(x, 5, x.galpao);
    const ret = await retrato(x);
    const inexistente = erro(await cancelar(x, 'id-que-nao-existe'), 404, 'MOVIMENTACAO_ESTOQUE_NOT_FOUND');
    // o id de outro tenant: mesmo corpo do inexistente (sem request_id)
    await entrar(outro, '10', '2');
    const tOutro = await transferir(outro, 5);
    const deOutroTenant = erro(await cancelar(x, tOutro.s.id), 404, 'MOVIMENTACAO_ESTOQUE_NOT_FOUND');
    const semId = (j) => ({ code: j.code, message: j.message, details: j.details ?? null });
    assert.deepEqual(semId(deOutroTenant), semId(inexistente));
    erro(await elegibilidade(x, tOutro.s.id), 404, 'MOVIMENTACAO_ESTOQUE_NOT_FOUND');
    // empresa do mesmo tenant, mas não a do movimento → 404 do movimento; empresa de outro tenant → 404 da empresa
    erro(await cancelar(x, t.s.id, { empresa_id: x.e2.id }), 404, 'MOVIMENTACAO_ESTOQUE_NOT_FOUND');
    erro(await cancelar(x, t.s.id, { empresa_id: outro.e.id }), 404, 'EMPRESA_NOT_FOUND');
    erro(await elegibilidade(x, t.s.id, { empresa_id: outro.e.id }), 404, 'EMPRESA_NOT_FOUND');
    // não é transferência
    erro(await cancelar(x, sup.id), 409, 'TRANSFERENCIA_CANCELAMENTO_BLOQUEADO', 'nao_e_transferencia');
    // contrato: nada de tenant, quantidade ou local no corpo; motivo vazio/curto; sem chave
    for (const extra of [{ cliente_id: outro.c }, { quantidade: 1 }, { local_origem_id: x.retiro.id }, { valor_total: 0 }]) {
      assert.equal((await cancelar(x, t.s.id, extra)).statusCode, 400);
    }
    for (const motivo of ['', '   ', ' a ', 'x'.repeat(501)]) assert.equal((await cancelar(x, t.s.id, { motivo })).statusCode, 400, `motivo ${JSON.stringify(motivo)}`);
    assert.equal((await chamar('POST', `/movimentacoes-estoque/${t.s.id}/cancelar-transferencia`, x.token, { empresa_id: x.e.id, motivo: 'motivo ok' })).statusCode, 400);
    assert.equal((await chamar('GET', `/movimentacoes-estoque/${t.s.id}/elegibilidade-cancelamento-transferencia`, x.token)).statusCode, 400);
    assert.equal((await cancelar(x, t.s.id, { token: null })).statusCode, 401);
    assert.deepEqual(await retrato(x), ret);
    // D-PROD-314: a baixa do cocho na ORIGEM depois da transferência vincula — 409 registro posterior apontando a
    // baixa, nada muda (o caminho "exclui o mais recente primeiro" está no teste da D-PROD-314 acima)
    const jc = erro(await cancelar(x, t.s.id), 409, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR', 'registro_posterior');
    assert.deepEqual([jc.details.posterior_id, jc.details.local_estoque_id], [sup.id, x.galpao.id]);
    assert.deepEqual(await retrato(x), ret);
    assert.equal(String((await mov(sup.id)).valor_total), '10');
  });

  test('legado sem fatias recusa (fatias_ausentes), nada muda', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    const t = await transferir(x, 30);
    await prisma().movimentacaoEstoque.update({ where: { id: t.s.id }, data: { lotes_consumidos: null } });
    const ret = await retrato(x);
    erro(await cancelar(x, t.s.id), 409, 'TRANSFERENCIA_CANCELAMENTO_BLOQUEADO', 'fatias_ausentes');
    const g = (await elegibilidade(x, t.r.id)).json();
    assert.deepEqual([g.elegivel, g.detalhes.reason], [false, 'fatias_ausentes']);
    assert.deepEqual(await retrato(x), ret);
  });

  test('permissão: operador sem a chave ou só com movimentar_depositos → 403 (POST e GET, nada muda); chave true e is_admin → 200; revogada no meio → 403 sem recibo', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    const t1 = await transferir(x, 10);
    const semChave = await conta(x, doMapa({ movimentar_depositos: true, lancar_suplementacao: true }));
    const naoBooleana = await conta(x, doMapa({ cancelar_lancamentos_estoque: 'true' }));
    const semLinha = await conta(x, null);
    const ret = await retrato(x);
    for (const { token } of [semChave, naoBooleana, semLinha]) {
      erro(await cancelar(x, t1.s.id, { token }), 403, 'ACAO_NAO_PERMITIDA');
      erro(await elegibilidade(x, t1.s.id, { token }), 403, 'ACAO_NAO_PERMITIDA');
    }
    assert.deepEqual(await retrato(x), ret);

    const com = await conta(x, doMapa({ cancelar_lancamentos_estoque: true }));
    const g = (await elegibilidade(x, t1.s.id, { token: com.token })).json();
    assert.deepEqual([g.elegivel, g.pode_cancelar], [true, true]);
    const ok = await cancelar(x, t1.s.id, { token: com.token });
    assert.equal(ok.statusCode, 200, ok.body);
    const evento = await prisma().auditLog.findFirst({ where: { cliente_id: x.c, acao: ACAO_AUDITORIA_CANCELAR_TRANSFERENCIA, entidade_id: t1.s.id } });
    assert.equal(evento.usuario_id, com.usuarioId, 'ator do auth_context');

    const t2 = await transferir(x, 10);
    const isAdmin = await conta(x, { is_admin: true });
    assert.equal((await cancelar(x, t2.s.id, { token: isAdmin.token })).statusCode, 200);

    // revogada entre a tela e a transação: o serviço relê do banco e nega antes do recibo
    const t3 = await transferir(x, 10);
    await prisma().permissao.updateMany({ where: { cliente_id: x.c, user_email: com.login }, data: { mapa_geral_permissoes: { cancelar_lancamentos_estoque: false } } });
    const antes = await retrato(x);
    await assert.rejects(
      cancelarNoServico({ requestId: 'svc-1', auth: { clienteId: x.c, usuarioId: com.usuarioId, login: com.login } }, t3.s.id, { empresa_id: x.e.id, motivo: 'lançado errado', operation_id: opId() }),
      (e) => e?.code === 'ACAO_NAO_PERMITIDA',
    );
    assert.deepEqual(await retrato(x), antes);
    await reconciliacaoLimpa(x);
  });

  test('concorrência: dois cancelamentos com chaves diferentes → um 200 e um 409, uma devolução só', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    const origemAntes = await camadas(x, x.galpao);
    const t = await transferir(x, 40);
    const [a, b] = await Promise.all([cancelar(x, t.s.id), cancelar(x, t.r.id)]);
    const status = [a.statusCode, b.statusCode].sort();
    assert.deepEqual(status, [200, 409], `${a.body} | ${b.body}`);
    const perdedor = a.statusCode === 409 ? a : b;
    assert.ok(['TRANSFERENCIA_CANCELAMENTO_BLOQUEADO', 'CONCURRENCY_CONFLICT'].includes(perdedor.json().code), perdedor.body);
    assert.deepEqual(await camadas(x, x.galpao), origemAntes);
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c, tipo_detalhado: TIPO_ESTORNO_TRANSFERENCIA_ENVIADA } }), 1);
    await reconciliacaoLimpa(x);
  });
});

describe('D-PROD-421 — transferência de vários produtos (um documento)', () => {
  const VARIOS = '/movimentacoes-estoque/comandos/transferencia-locais-varios';
  const transferirVarios = (x, itens, extra = {}) => chamar('POST', VARIOS, x.token, {
    operation_id: `trv-${randomUUID()}`, empresa_id: x.e.id, local_origem_id: x.galpao.id, local_destino_id: x.barracao.id, itens, ...extra,
  });

  test('transfere os produtos numa transação; as pernas levam o grupo; a lista por documento mostra um documento só; reconciliação limpa', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    await entrar(x, '50', '3', x.galpao, x.outro);
    const op = `trv-${randomUUID()}`;
    const itens = [{ produto_id: x.p.id, quantidade: 40 }, { produto_id: x.outro.id, quantidade: 10 }];
    const r = await transferirVarios(x, itens, { operation_id: op });
    assert.equal(r.statusCode, 201, r.body);
    const corpo = r.json();
    assert.match(corpo.grupo_id, /^trg_/);
    assert.equal(corpo.itens.length, 2);
    const pernas = await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: x.c, lancamento_origem_id: corpo.grupo_id } });
    assert.equal(pernas.length, 4);
    assert.ok(pernas.every((m) => m.origem_sistema === 'deposito' && m.status === 'Ativa'));
    const docs = (await chamar('GET', `/estoque/documentos${qs({ empresa_id: x.e.id })}`, x.token)).json();
    const trf = docs.items.find((d) => d.tipo_documento === 'transferencia');
    assert.equal(trf.transferencia_grupo_id, corpo.grupo_id);
    assert.equal(trf.itens_quantidade, 2);
    assert.deepEqual(trf.itens.map((i) => i.produto_nome).sort(), ['Sal mineral', 'Ureia']);
    assert.equal(docs.items.filter((d) => d.tipo_documento === 'transferencia').length, 1);
    await reconciliacaoLimpa(x);
    // Reenvio com a mesma chave e o mesmo corpo: replay, sem nada novo.
    const mesmo = await transferirVarios(x, itens, { operation_id: op });
    assert.equal(mesmo.statusCode, 200, mesmo.body);
    assert.equal(mesmo.json().replay, true);
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c, lancamento_origem_id: corpo.grupo_id } }), 4);
  });

  test('data depois de hoje na fazenda → 400 data_futura nas duas transferências, nada gravado; hoje passa', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    const antes = await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } });
    const um = (data) => chamar('POST', '/movimentacoes-estoque/comandos/transferencia-locais', x.token, {
      operation_id: `tr1-${randomUUID()}`, empresa_id: x.e.id, produto_id: x.p.id, local_origem_id: x.galpao.id, local_destino_id: x.barracao.id, quantidade: 5, data_movimentacao: data,
    });
    const varios = (data) => transferirVarios(x, [{ produto_id: x.p.id, quantidade: 5 }], { data_movimentacao: data });
    for (const r of [await um('2027-06-16'), await varios('2031-01-01')]) {
      assert.deepEqual([r.statusCode, r.json().details?.reason ?? r.json().reason], [400, 'data_futura'], r.body);
    }
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } }), antes);
    for (const r of [await um('2027-06-15'), await varios('2027-06-15')]) assert.equal(r.statusCode, 201, r.body);
  });

  test('tudo ou nada: um produto sem saldo recusa a transferência inteira; produto repetido (D-PROD-574) passa linha a linha e a soma acima do saldo volta inteira', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    const antes = await retrato(x);
    const r = await transferirVarios(x, [{ produto_id: x.p.id, quantidade: 40 }, { produto_id: x.outro.id, quantidade: 10 }]);
    assert.equal(r.statusCode >= 400 && r.statusCode < 500, true, r.body);
    const depois = await retrato(x);
    assert.deepEqual(depois.movimentos, antes.movimentos);
    assert.deepEqual(depois.lotes, antes.lotes);
    const demais = await transferirVarios(x, [{ produto_id: x.p.id, quantidade: 60 }, { produto_id: x.p.id, quantidade: 60 }]);
    assert.equal(demais.statusCode >= 400 && demais.statusCode < 500, true, demais.body);
    assert.deepEqual((await retrato(x)).movimentos, antes.movimentos);
    const rep = await transferirVarios(x, [{ produto_id: x.p.id, quantidade: 1 }, { produto_id: x.p.id, quantidade: 2 }]);
    assert.equal(rep.statusCode, 201, rep.body);
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c, lancamento_origem_id: rep.json().grupo_id } }), 4, 'um par de movimentos por linha');
    const desfaz = await chamar('POST', `/movimentacoes-estoque/transferencias/${rep.json().grupo_id}/cancelar`, x.token, { empresa_id: x.e.id, motivo: 'lançada errada', operation_id: opId() });
    assert.equal(desfaz.statusCode, 200, desfaz.body);
    assert.equal(desfaz.json().pares.length, 2);
    await reconciliacaoLimpa(x);
  });

  test('excluir o grupo estorna todos os pares numa operação; reconciliação limpa; segunda vez é 404', async () => {
    const x = await cenario();
    await entrar(x, '100', '2');
    await entrar(x, '50', '3', x.galpao, x.outro);
    const { grupo_id: grupo } = (await transferirVarios(x, [{ produto_id: x.p.id, quantidade: 40 }, { produto_id: x.outro.id, quantidade: 10 }])).json();
    const r = await chamar('POST', `/movimentacoes-estoque/transferencias/${grupo}/cancelar`, x.token, { empresa_id: x.e.id, motivo: 'lançada errada', operation_id: opId() });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().pares.length, 2);
    const pernas = await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: x.c, lancamento_origem_id: grupo } });
    assert.ok(pernas.every((m) => m.status === 'Estornada'));
    await reconciliacaoLimpa(x);
    const docs = (await chamar('GET', `/estoque/documentos${qs({ empresa_id: x.e.id })}`, x.token)).json();
    assert.equal(docs.items.filter((d) => d.tipo_documento === 'transferencia').length, 0);
    const de_novo = await chamar('POST', `/movimentacoes-estoque/transferencias/${grupo}/cancelar`, x.token, { empresa_id: x.e.id, motivo: 'lançada errada', operation_id: opId() });
    assert.equal(de_novo.statusCode, 404, de_novo.body);
  });
});
