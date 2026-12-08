/**
 * PR #199 / R2 — guarda de tela/ação nas rotas de escrita que só autenticavam
 * (suplementação, cochos/depósitos, estoque, bebedouros, tarefas, cadastros,
 * anexos, upload, referências e rotas sem tela). PostgreSQL descartável.
 *
 * Auto-validação: o schema do Fastify roda ANTES do preHandler; um 403
 * significa que o corpo era válido e que só a autorização barrou.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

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
  const p = prisma();
  await p.pesoRebanho.deleteMany({});
  await p.lancamentoTarefa.updateMany({ where: { posicao_id: { not: null } }, data: { posicao_id: null } });
  await p.partidaRebanho.deleteMany({});
  await p.eventoRebanho.deleteMany({});
  await p.posicaoRebanho.deleteMany({});
  await p.rebanhoLedgerAtivacao.deleteMany({});
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const opId = () => `op-${randomUUID()}`;
const acoes = (v) => ({ visualizar: v, novo: v, salvar: v, editar: v, excluir: v, importar: v, exportar: v });
const linha = (modulo, tela, a) => ({ modulo_id: modulo, tela_id: tela, ...acoes(false), ...a });

/** Configuração real do proprietário: só ver o Mapa Geral; ações do mapa desligadas. */
const SO_VER_MAPA = {
  modulos_permitidos: ['mapa'],
  permissoes_telas: [linha('mapa', 'pec-mapa-geral', { visualizar: true }), linha('mapa', 'pec-mapa-cadastro', {})],
  mapa_geral_permissoes: { visualizar_lotes: true, lancar_suplementacao: false, movimentar_depositos: false, mover_lotes: false },
};

/** Todas as tabelas do tenant (todo model com cliente_id): prova de "nada gravado". */
const MODELOS = Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === 'cliente_id')).map((m) => m.name[0].toLowerCase() + m.name.slice(1));
const fotografia = async (clienteId) => {
  const p = prisma();
  const out = [];
  for (const m of MODELOS) out.push(`${m}:${await p[m].count({ where: { cliente_id: clienteId } })}`);
  return out.join(',');
};

const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador', semPermissao: true });
  const tokAdm = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const senhaHash = (await p.usuario.findUnique({ where: { id: adm.usuario.id } })).senha_hash;
  const login = `oper-${randomUUID().slice(0, 8)}`;
  await p.usuario.create({ data: { cliente_id: adm.cliente.id, nome: 'Operador', login, senha_hash: senhaHash, papel_tenant: 'usuario' } });
  const tokOp = (await autenticarNoApp(app, { login, senha: adm.credenciais.senha })).corpo.token;
  const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const permitir = (dados) =>
    p.permissao.upsert({
      where: { cliente_id_user_email: { cliente_id: adm.cliente.id, user_email: login } },
      create: { cliente_id: adm.cliente.id, user_email: login, user_nome: 'Operador', ...dados },
      update: dados,
    });
  return { cliente: adm.cliente, tokAdm, tokOp, empresa, permitir };
};

const ID = 'id-inexistente-1';
/** [nome, método, url, corpo] — uma escrita de cada rota antes desprotegida. */
const ESCRITAS = (c) => {
  const E = c.empresa.id;
  return [
    ['suplementação: lote (POST)', 'POST', '/suplementacao-lotes', { empresa_id: E, observacoes: 'x' }],
    ['suplementação: lote (bulk)', 'POST', '/suplementacao-lotes/bulk', { registros: [{ empresa_id: E, observacoes: 'x' }] }],
    ['suplementação: lote (PATCH)', 'PATCH', `/suplementacao-lotes/${ID}`, { observacoes: 'x' }],
    ['suplementação: lote (DELETE)', 'DELETE', `/suplementacao-lotes/${ID}`],
    ['suplementação: evento (POST)', 'POST', '/suplementacao-eventos', { empresa_id: E, observacoes: 'x' }],
    ['suplementação: lançamento com lotes', 'POST', '/suplementacao-eventos/comandos/lancamento-com-lotes', { operation_id: opId(), evento: { empresa_id: E } }],
    ['suplementação: evento (DELETE)', 'DELETE', `/suplementacao-eventos/${ID}`],
    ['estoque: saída de suplementação', 'POST', '/movimentacoes-estoque/comandos/saida-suplementacao', { operation_id: opId(), empresa_id: E, produto_id: 'p', local_origem_id: 'l', quantidade: 5 }],
    ['estoque: transferência entre depósitos', 'POST', '/movimentacoes-estoque/comandos/transferencia-locais', { operation_id: opId(), empresa_id: E, produto_id: 'p', local_origem_id: 'l', local_destino_id: 'm', quantidade: 5 }],
    // D-PROD-268 — cancelar lançamento de cocho e transferência entre depósitos: chave do mapa
    // cancelar_lancamentos_estoque (desligada ao nascer). Os ensaios (GET) têm a mesma guarda.
    ['estoque: cancelar lançamento do cocho', 'POST', `/suplementacao-eventos/${ID}/cancelamento`, { empresa_id: E, operation_id: opId(), motivo: 'motivo ok' }],
    ['estoque: cancelar transferência entre depósitos', 'POST', `/movimentacoes-estoque/${ID}/cancelar-transferencia`, { empresa_id: E, operation_id: opId(), motivo: 'motivo ok' }],
    ['estoque: movimentação (DELETE)', 'DELETE', `/movimentacoes-estoque/${ID}`],
    ['estoque: lote de nota (DELETE)', 'DELETE', `/estoque-lotes-nota/${ID}`],
    ['cocho/depósito (POST)', 'POST', '/pontos-suplementacao', { empresa_id: E, nome: 'COCHO HACK' }],
    ['cocho/depósito (DELETE)', 'DELETE', `/pontos-suplementacao/${ID}`],
    ['bebedouro: histórico (POST)', 'POST', '/bebedouros-historico', { empresa_id: E, observacoes: 'x' }],
    ['bebedouro: histórico (DELETE)', 'DELETE', `/bebedouros-historico/${ID}`],
    ['bebedouro: alerta (POST)', 'POST', '/bebedouros-alertas', { empresa_id: E, observacoes: 'x' }],
    ['bebedouro: sanidade (POST)', 'POST', '/bebedouros-sanidade', { empresa_id: E, observacoes: 'x' }],
    ['tarefa (POST)', 'POST', '/lancamentos-tarefa', { empresa_id: E, titulo: 'HACK', tipo: 'Manejo', tipo_tarefa_id: 'tt-1', data_pedido: '2026-10-27' }],
    ['tarefa (DELETE)', 'DELETE', `/lancamentos-tarefa/${ID}`],
    ['setor (POST)', 'POST', '/setores', { empresa_id: E, nome: 'SETOR HACK', tipo: 'Próprio' }],
    ['categoria de manejo (DELETE)', 'DELETE', `/categorias-manejo/${ID}`],
    ['bebedouro (DELETE)', 'DELETE', `/bebedouros/${ID}`],
    ['produto (POST)', 'POST', '/produtos', { empresa_id: E, nome_produto: 'HACK' }],
    ['marca (POST)', 'POST', '/marcas', { empresa_id: E, nome: 'HACK' }],
    ['local de estoque (POST)', 'POST', '/locais-estoque', { nome: 'HACK' }],
    ['categoria (DELETE)', 'DELETE', `/categorias/${ID}`],
    ['unidade de medida (DELETE)', 'DELETE', `/unidades-medida/${ID}`],
    ['tipo de tarefa (DELETE)', 'DELETE', `/tipos-tarefa/${ID}`],
    // ATIVIDADES-A — Tipos de atividade: escrita guardada pela tela sup-tipos-de-atividade.
    ['tipo de atividade (POST)', 'POST', '/tipos-atividade', { nome: 'HACK', grupo_atividade_id: 'g-1' }],
    ['tipo de atividade (PATCH)', 'PATCH', `/tipos-atividade/${ID}`, { nome: 'HACK' }],
    ['tipo de atividade (DELETE)', 'DELETE', `/tipos-atividade/${ID}`],
    // ATIVIDADES-B — Modelos de processo: escrita guardada pela tela sup-modelos-de-processo.
    ['modelo de processo (POST)', 'POST', '/modelos-processo', { nome: 'HACK', etapas: [{ tipo_atividade_id: 't-1' }] }],
    ['modelo de processo (PATCH)', 'PATCH', `/modelos-processo/${ID}`, { nome: 'HACK' }],
    ['modelo de processo (DELETE)', 'DELETE', `/modelos-processo/${ID}`],
    // ATIVIDADES-C — Processo na área (cancelar usa o editar da tela).
    ['processo na área (POST)', 'POST', '/processos-area', { modelo_processo_id: 'm-1', area_ids: ['a-1'], data_inicio: '2027-01-05' }],
    ['processo na área (PATCH)', 'PATCH', `/processos-area/${ID}`, { observacao: 'HACK' }],
    ['processo na área (cancelar)', 'POST', `/processos-area/${ID}/cancelar`, { motivo: 'HACK' }],
    ['processo na área (DELETE)', 'DELETE', `/processos-area/${ID}`],
    ['apontamento (POST)', 'POST', `/processos-area/${ID}/etapas/${ID}/apontamentos`, { data: '2027-01-06', quantidade: 1 }],
    ['apontamento (PATCH)', 'PATCH', `/processos-area/${ID}/apontamentos/${ID}`, { quantidade: 2 }],
    ['apontamento (DELETE)', 'DELETE', `/processos-area/${ID}/apontamentos/${ID}`],
    ['etapa (pular)', 'POST', `/processos-area/${ID}/etapas/${ID}/pular`, { motivo: 'HACK' }],
    ['etapa (desfazer pulo)', 'POST', `/processos-area/${ID}/etapas/${ID}/desfazer-pulo`, {}],
    ['etapa (reabrir)', 'POST', `/processos-area/${ID}/etapas/${ID}/reabrir`, {}],
    ['etapa (produtos previstos)', 'PUT', `/processos-area/${ID}/etapas/${ID}/produtos`, { produtos: [{ produto_id: 'p-1', dose_por_ha: '2' }] }],
    // D-PROD-188 — Estações da fazenda: escrita guardada pela tela pec-estacoes.
    ['estação (POST)', 'POST', '/estacoes', { empresa_id: E, nome: 'HACK', tipo: 'SECA', data_inicio: '2026-06-01', data_fim: '2026-09-30' }],
    ['estação (PATCH)', 'PATCH', `/estacoes/${ID}`, { empresa_id: E, nome: 'HACK' }],
    ['estação (DELETE)', 'DELETE', `/estacoes/${ID}?empresa_id=${E}`],
    // D-PROD-215 — Culturas: escrita (e o comando da lista de referência) guardada pela tela pec-culturas.
    ['cultura (POST)', 'POST', '/culturas', { empresa_id: E, nome: 'HACK', tipo: 'PASTAGEM' }],
    ['cultura — lista de referência (POST)', 'POST', '/culturas/comandos/lista-referencia', { empresa_id: E }],
    ['cultura (PATCH)', 'PATCH', `/culturas/${ID}`, { empresa_id: E, nome: 'HACK' }],
    ['cultura (DELETE)', 'DELETE', `/culturas/${ID}?empresa_id=${E}`],
    // D-PROD-189 — Curvas de Ganho de Peso: escrita guardada pela tela pec-curvas-ganho (12 GMD mensais, D-PROD-194).
    ['curva de ganho (POST)', 'POST', '/curvas-ganho', { empresa_id: E, nome: 'HACK', ...Object.fromEntries(['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'].map((m) => [`gmd_${m}`, 0.5])) }],
    ['curva de ganho (PATCH)', 'PATCH', `/curvas-ganho/${ID}`, { empresa_id: E, nome: 'HACK' }],
    ['curva de ganho (DELETE)', 'DELETE', `/curvas-ganho/${ID}?empresa_id=${E}`],
    // D-PROD-203 — Formulações de suplemento: escrita guardada pela tela pec-formulacoes.
    ['formulação (POST)', 'POST', '/formulacoes', { empresa_id: E, nome: 'HACK', tipo: 'PRONTO', produto_id: 'p-1', percentual_pv_padrao: 0.1 }],
    ['formulação (PATCH)', 'PATCH', `/formulacoes/${ID}`, { empresa_id: E, nome: 'HACK' }],
    ['formulação (DELETE)', 'DELETE', `/formulacoes/${ID}?empresa_id=${E}`],
    // D-PROD-205 — Leitura de cocho: escrita guardada pela chave do mapa lancar_suplementacao.
    ['leitura de cocho (POST)', 'POST', '/leituras-cocho', { empresa_id: E, ponto_suplementacao_id: 'ps-1', data_leitura: '2026-10-27', escore: 'VAZIO' }],
    ['leitura de cocho (DELETE)', 'DELETE', `/leituras-cocho/${ID}`],
    // D-PROD-219 — Medição de Forragem: escrita guardada pela chave do mapa medir_forragem.
    ['medição de forragem (POST)', 'POST', '/medicoes-forragem', { empresa_id: E, area_id: 'ar-1', data_medicao: '2026-10-27', metodo: 'OLHO', situacao: 'PRONTO' }],
    ['medição de forragem (DELETE)', 'DELETE', `/medicoes-forragem/${ID}`],
    ['grupo de atividade (DELETE)', 'DELETE', `/grupos-atividade/${ID}`],
    ['fornecedor (DELETE)', 'DELETE', `/fornecedores/${ID}`],
    ['medicamento (POST)', 'POST', '/aplicacoes-medicamento', { empresa_id: E, observacoes: 'x' }],
    ['evento sanitário (POST)', 'POST', '/eventos-sanitarios', { empresa_id: E, observacoes: 'x' }],
    ['manejo técnico (POST)', 'POST', '/manejos-tecnico-rebanho', { empresa_id: E, observacoes: 'x' }],
    ['movimentação pecuária (POST)', 'POST', '/movimentacoes-pecuaria', { empresa_id: E, observacoes: 'x' }],
    ['anexo (DELETE)', 'DELETE', `/registros-anexo/${ID}`],
    ['empresa (PATCH)', 'PATCH', `/empresas/${c.empresa.id}`, { nome: 'FAZENDA HACK' }],
    ['empresa (DELETE)', 'DELETE', `/empresas/${c.empresa.id}`],
  ];
};

describe('R2-ROT — escrita direta com a configuração real (só ver o mapa) → 403, nada gravado', () => {
  test('todas as rotas antes desprotegidas', async () => {
    const c = await cenario();
    await c.permitir(SO_VER_MAPA);
    const passaram = [];
    for (const [nome, metodo, url, corpo] of ESCRITAS(c)) {
      const antes = await fotografia(c.cliente.id);
      const r = await req(metodo, url, c.tokOp, corpo);
      if (r.statusCode !== 403) passaram.push(`${nome}: ${r.statusCode} ${r.body.slice(0, 120)}`);
      else assert.ok(['ACAO_NAO_PERMITIDA', 'TENANT_ADMIN_REQUIRED'].includes(r.json().code), `${nome}: ${r.body}`);
      assert.equal(await fotografia(c.cliente.id), antes, `${nome}: nada gravado`);
    }
    assert.deepEqual(passaram, [], 'nenhuma escrita sem permissão passa');
  });

  test('operador SEM linha também é barrado', async () => {
    const c = await cenario();
    for (const [nome, metodo, url, corpo] of ESCRITAS(c)) {
      const r = await req(metodo, url, c.tokOp, corpo);
      assert.equal(r.statusCode, 403, `${nome}: ${r.body}`);
    }
  });

  test('administrador real: nenhuma rota responde 403 (pode haver recusa de negócio/404)', async () => {
    const c = await cenario();
    for (const [nome, metodo, url, corpo] of ESCRITAS(c).filter(([n]) => !n.startsWith('empresa'))) {
      const r = await req(metodo, url, c.tokAdm, corpo);
      assert.notEqual(r.statusCode, 403, `${nome}: ${r.body}`);
    }
  });
});

describe('R2-ROT — concessão explícita libera exatamente a ação da interface', () => {
  test('lançar suplementação libera o lançamento e a saída de estoque; não libera a transferência entre depósitos', async () => {
    const c = await cenario();
    await c.permitir({ ...SO_VER_MAPA, mapa_geral_permissoes: { lancar_suplementacao: true } });
    const [, , urlL, corpoL] = ESCRITAS(c).find(([n]) => n === 'suplementação: lançamento com lotes');
    assert.notEqual((await req('POST', urlL, c.tokOp, corpoL)).statusCode, 403);
    const [, , urlS, corpoS] = ESCRITAS(c).find(([n]) => n === 'estoque: saída de suplementação');
    assert.notEqual((await req('POST', urlS, c.tokOp, corpoS)).statusCode, 403);
    const [, , urlT, corpoT] = ESCRITAS(c).find(([n]) => n === 'estoque: transferência entre depósitos');
    assert.equal((await req('POST', urlT, c.tokOp, corpoT)).statusCode, 403);
  });

  test('D-PROD-268 — cancelar lançamento de cocho e transferência: lançar/movimentar não liberam; só a chave cancelar_lancamentos_estoque libera (POST e o ensaio GET)', async () => {
    const c = await cenario();
    const E = c.empresa.id;
    const cancelamentos = ESCRITAS(c).filter(([n]) => n.startsWith('estoque: cancelar'));
    assert.equal(cancelamentos.length, 2);
    const ensaios = [`/suplementacao-eventos/${ID}/elegibilidade-cancelamento?empresa_id=${E}`, `/movimentacoes-estoque/${ID}/elegibilidade-cancelamento-transferencia?empresa_id=${E}`];
    await c.permitir({ ...SO_VER_MAPA, mapa_geral_permissoes: { lancar_suplementacao: true, movimentar_depositos: true } });
    for (const [nome, metodo, url, corpo] of cancelamentos) assert.equal((await req(metodo, url, c.tokOp, corpo)).statusCode, 403, nome);
    for (const url of ensaios) assert.equal((await req('GET', url, c.tokOp)).statusCode, 403, url);
    await c.permitir({ ...SO_VER_MAPA, mapa_geral_permissoes: { cancelar_lancamentos_estoque: true } });
    for (const [nome, metodo, url, corpo] of cancelamentos) assert.notEqual((await req(metodo, url, c.tokOp, corpo)).statusCode, 403, nome);
    for (const url of ensaios) assert.notEqual((await req('GET', url, c.tokOp)).statusCode, 403, url);
  });

  test('setor rápido pelo Cadastro de Lotes ("novo" em pec-lotes) cria; sem nenhuma tela, não', async () => {
    const c = await cenario();
    await c.permitir({ modulos_permitidos: ['manejo'], permissoes_telas: [linha('manejo', 'pec-lotes', { visualizar: true, novo: true })] });
    const r = await req('POST', '/setores', c.tokOp, { empresa_id: c.empresa.id, nome: 'SETOR RÁPIDO', tipo: 'Próprio' });
    assert.equal(r.statusCode, 201, r.body);
    assert.equal((await req('POST', '/produtos', c.tokOp, { empresa_id: c.empresa.id, nome_produto: 'X' })).statusCode, 403);
  });

  test('cocho pelo Mapa Cadastro ("salvar") passa; tarefa só com acesso total', async () => {
    const c = await cenario();
    await c.permitir({ modulos_permitidos: ['mapa'], permissoes_telas: [linha('mapa', 'pec-mapa-cadastro', { visualizar: true, salvar: true })] });
    assert.notEqual((await req('POST', '/pontos-suplementacao', c.tokOp, { empresa_id: c.empresa.id, nome: 'COCHO' })).statusCode, 403);
    const tarefa = { empresa_id: c.empresa.id, titulo: 'T', tipo: 'Manejo', tipo_tarefa_id: 'tt-1', data_pedido: '2026-10-27' };
    assert.equal((await req('POST', '/lancamentos-tarefa', c.tokOp, tarefa)).statusCode, 403);
    await c.permitir({ is_admin: true });
    assert.notEqual((await req('POST', '/lancamentos-tarefa', c.tokOp, tarefa)).statusCode, 403);
  });

  test('D-PROD-383 — as rotas das atividades, dos serviços e da reforma (e as opções do tipo de atividade antigo) não existem mais: 404 até para o administrador real', async () => {
    const c = await cenario();
    const E = c.empresa.id;
    for (const [metodo, url] of [
      ['GET', `/atividades?empresa_id=${E}`], ['POST', '/atividades'], ['PATCH', `/atividades/${ID}`],
      ['GET', `/atividades/${ID}/apontamentos?empresa_id=${E}`], ['POST', `/atividades/${ID}/apontamentos`],
      ['GET', `/atividades-opcoes/bens?empresa_id=${E}`],
      // ATIVIDADES-A: /tipos-atividade voltou com o cadastro novo; a rota de opções do antigo continua sem existir.
      ['GET', `/tipos-atividade/opcoes/centros-custo?empresa_id=${E}`],
      ['GET', `/servicos?empresa_id=${E}`], ['POST', '/servicos'], ['PATCH', `/servicos/${ID}`],
      ['GET', `/planejamentos?empresa_id=${E}`], ['POST', '/planejamentos'],
      ['GET', `/apontamentos-atividade?empresa_id=${E}`],
    ]) {
      assert.equal((await req(metodo, url, c.tokAdm, metodo === 'GET' || metodo === 'DELETE' ? undefined : { empresa_id: E })).statusCode, 404, `${metodo} ${url}`);
    }
  });

  test('D-PROD-195 — opções de curva da Categoria de Manejo: quem cria OU edita categoria (inclui o cadastro rápido do Cadastro de Lotes); a tela de curvas sozinha não lê', async () => {
    const c = await cenario();
    const url = `/categorias-manejo-opcoes/curvas-ganho?empresa_id=${c.empresa.id}`;
    const todas = Object.fromEntries(['visualizar', 'novo', 'salvar', 'editar', 'excluir', 'importar', 'exportar'].map((a) => [a, true]));
    /** true = passou da guarda; 403 sempre ACAO_NAO_PERMITIDA e nada gravado. */
    const passa = async () => {
      const antes = await fotografia(c.cliente.id);
      const r = await req('GET', url, c.tokOp);
      if (r.statusCode === 403) assert.equal(r.json().code, 'ACAO_NAO_PERMITIDA', r.body);
      else assert.equal(r.statusCode, 200, r.body);
      assert.equal(await fotografia(c.cliente.id), antes, 'nada gravado');
      return r.statusCode !== 403;
    };
    assert.equal(await passa(), false, 'sem linha');
    await c.permitir(SO_VER_MAPA);
    assert.equal(await passa(), false, 'só ver o mapa');
    const casos = [
      [linha('manejo', 'pec-curvas-ganho', todas), false],
      [linha('manejo', 'pec-categorias-manejo', { visualizar: true, excluir: true }), false],
      [linha('manejo', 'pec-categorias-manejo', { visualizar: true, novo: true }), true],
      [linha('manejo', 'pec-categorias-manejo', { visualizar: true, salvar: true }), true],
      [linha('manejo', 'pec-categorias-manejo', { visualizar: true, editar: true }), true],
      [linha('manejo', 'pec-lotes', { visualizar: true }), false],
      [linha('manejo', 'pec-lotes', { visualizar: true, novo: true }), true],
      [linha('manejo', 'pec-lotes', { visualizar: true, salvar: true }), true],
    ];
    for (const [l, esperado] of casos) {
      await c.permitir({ modulos_permitidos: ['manejo'], permissoes_telas: [l] });
      assert.equal(await passa(), esperado, `${l.tela_id} ${JSON.stringify(l)}`);
    }
    await c.permitir({ is_admin: true, permissoes_telas: [] });
    assert.equal(await passa(), true, 'is_admin');
    assert.equal((await req('GET', url, c.tokAdm)).statusCode, 200, 'administrador real');
  });

  test('D-PROD-203 — opções de formulação do lançamento de suplementação: a chave do mapa lancar_suplementacao OU ver a tela pec-formulacoes; o cadastro (lista completa) só pela tela', async () => {
    const c = await cenario();
    const opcoes = `/formulacoes/opcoes-lancamento?empresa_id=${c.empresa.id}`;
    const cadastro = `/formulacoes?empresa_id=${c.empresa.id}`;
    const status = async (url) => {
      const r = await req('GET', url, c.tokOp);
      if (r.statusCode === 403) assert.equal(r.json().code, 'ACAO_NAO_PERMITIDA', r.body);
      else assert.equal(r.statusCode, 200, r.body);
      return r.statusCode;
    };
    assert.deepEqual([await status(opcoes), await status(cadastro)], [403, 403], 'sem linha');
    await c.permitir(SO_VER_MAPA);
    assert.deepEqual([await status(opcoes), await status(cadastro)], [403, 403], 'só ver o mapa');
    await c.permitir({ ...SO_VER_MAPA, mapa_geral_permissoes: { lancar_suplementacao: true } });
    assert.deepEqual([await status(opcoes), await status(cadastro)], [200, 403], 'quem lança suplementação lê só as opções');
    await c.permitir({ modulos_permitidos: ['manejo'], permissoes_telas: [linha('manejo', 'pec-curvas-ganho', acoes(true))] });
    assert.deepEqual([await status(opcoes), await status(cadastro)], [403, 403], 'outra tela do manejo não serve');
    await c.permitir({ modulos_permitidos: ['manejo'], permissoes_telas: [linha('manejo', 'pec-formulacoes', { visualizar: true })] });
    assert.deepEqual([await status(opcoes), await status(cadastro)], [200, 200], 'ver a tela de formulações');
    assert.equal((await req('GET', opcoes, c.tokAdm)).statusCode, 200, 'administrador real');
  });

  test('sem tela no produto (medicamento, sanitário…): nem a concessão is_admin grava — só o administrador real', async () => {
    const c = await cenario();
    await c.permitir({ is_admin: true });
    const r = await req('POST', '/aplicacoes-medicamento', c.tokOp, { empresa_id: c.empresa.id, observacoes: 'x' });
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(r.json().code, 'TENANT_ADMIN_REQUIRED');
  });
});
