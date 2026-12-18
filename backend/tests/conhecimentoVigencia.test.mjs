/**
 * MAK IA P4 (D-PROD-627) — vigência dos POPs, notas e manuais. PostgreSQL real.
 *
 * Prova: rascunho, revogado, ainda não vigente e vencido não aparecem para quem lê nem para o chat (busca e leitura
 * por id); publicar grava quem aprovou; publicar o substituto revoga o antigo na mesma transação, auditado; a troca de
 * empresa e outro tenant não veem; a busca léxica com QUALQUER palavra acha mais perguntas naturais do que a de TODAS,
 * e a fonte certa aparece entre as 5 primeiras.
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { buscarDocumentos, modoDaBusca, normalizarDocumento, vigenteAgora } from '../src/modules/conhecimento/conhecimentoService.js';
import { criarExecutorCatalogo } from '../src/modules/assistente/assistenteCatalogo.js';

const BASE = JSON.parse(readFileSync(new URL('./fixtures/mak-ia-pops-busca.json', import.meta.url), 'utf8'));
const AGORA = new Date(process.env.MAIKE_TESTE_AGORA ?? '2027-06-15T15:00:00.000Z');
const dia = (n) => new Date(AGORA.getTime() + n * 86_400_000).toISOString();

describe('MAK IA P4 — vigência (sem banco)', () => {
  test('vigente agora: ativo, publicado e dentro da validade', () => {
    const base = { ativo: true, situacao: 'publicado', vigente_de: null, vigente_ate: null };
    assert.equal(vigenteAgora(base, AGORA), true);
    assert.equal(vigenteAgora({ ...base, situacao: null }, AGORA), true, 'linha antiga, sem situação, vale como publicada');
    assert.equal(vigenteAgora({ ...base, situacao: 'rascunho' }, AGORA), false);
    assert.equal(vigenteAgora({ ...base, situacao: 'revogado' }, AGORA), false);
    assert.equal(vigenteAgora({ ...base, ativo: false }, AGORA), false);
    assert.equal(vigenteAgora({ ...base, vigente_de: new Date(dia(1)) }, AGORA), false);
    assert.equal(vigenteAgora({ ...base, vigente_ate: new Date(dia(-1)) }, AGORA), false);
    assert.equal(vigenteAgora({ ...base, vigente_de: new Date(dia(-1)), vigente_ate: new Date(dia(1)) }, AGORA), true);
  });

  test('situação e validade são conferidas', () => {
    const doc = { tipo: 'pop', titulo: 't', texto: 'x' };
    for (const ruim of [{ situacao: 'arquivado' }, { vigente_de: 'ontem' }, { vigente_de: dia(2), vigente_ate: dia(1) }]) {
      assert.throws(() => normalizarDocumento({ ...doc, ...ruim }), (e) => e.code === 'REQUEST_VALIDATION_FAILED', JSON.stringify(ruim));
    }
    assert.equal(normalizarDocumento(doc).situacao, 'publicado', 'sem situação = publicado (como hoje)');
    assert.equal(modoDaBusca({}), 'ou');
    assert.equal(modoDaBusca({ MAK_IA_BUSCA_LEXICA: 'e' }), 'e');
  });
});

describe('MAK IA P4 — vigência (PostgreSQL)', () => {
  /** @type {import('fastify').FastifyInstance} */
  let app;
  const prisma = () => getPrismaClient();
  const guardado = process.env.MAK_IA_BUSCA_LEXICA;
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
  afterEach(() => {
    if (guardado === undefined) delete process.env.MAK_IA_BUSCA_LEXICA;
    else process.env.MAK_IA_BUSCA_LEXICA = guardado;
  });

  const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });

  const cenario = async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const c = adm.cliente.id;
    const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Cuiaba', nome: `Fazenda ${c}` } });
    const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Cuiaba', nome: `Fazenda 2 ${c}` } });
    const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
    const hash = (await prisma().usuario.findUnique({ where: { id: adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    const op = await prisma().usuario.create({ data: { cliente_id: c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    await prisma().permissao.create({ data: { cliente_id: c, user_email: login, user_nome: 'Op', modulos_permitidos: ['suporte-mapa', 'mak-ia'], permissoes_telas: [{ tela_id: 'mak-ia-chat', visualizar: true }] } });
    const tokenOp = (await autenticarNoApp(app, { login, senha: adm.credenciais.senha })).corpo.token;
    const criar = async (corpo) => {
      const r = await chamar('POST', '/conhecimento', token, corpo);
      assert.equal(r.statusCode, 201, r.body);
      return r.json();
    };
    const idsOp = async (empresaId, busca = '') =>
      (await chamar('GET', `/conhecimento?empresa_id=${empresaId}${busca ? `&busca=${encodeURIComponent(busca)}` : ''}`, tokenOp)).json().items.map((i) => i.id);
    return { adm, c, e, e2, token, op, tokenOp, criar, idsOp };
  };

  /** O executor do chat como o assistente usa (mesmo contexto da sessão da pessoa). */
  const chatDe = async (x, empresaId, quem = 'op') => {
    const usuario = quem === 'op' ? x.op : x.adm.usuario;
    const contexto = { requestId: `p4-${quem}`, auth: { clienteId: x.c, usuarioId: usuario.id, login: usuario.login ?? x.adm.credenciais.login } };
    return criarExecutorCatalogo(contexto, empresaId, null);
  };

  test('rascunho, revogado, futuro e vencido não aparecem na lista, na busca nem na leitura; publicado aparece', async () => {
    const x = await cenario();
    const texto = 'Vacinar as bezerras contra brucelose entre 3 e 8 meses.';
    const valido = await x.criar({ tipo: 'pop', titulo: 'Brucelose válido', texto });
    const rascunho = await x.criar({ tipo: 'pop', titulo: 'Brucelose rascunho', texto, situacao: 'rascunho' });
    const revogado = await x.criar({ tipo: 'pop', titulo: 'Brucelose revogado', texto, situacao: 'revogado' });
    const futuro = await x.criar({ tipo: 'pop', titulo: 'Brucelose futuro', texto, vigente_de: dia(10) });
    const vencido = await x.criar({ tipo: 'pop', titulo: 'Brucelose vencido', texto, vigente_de: dia(-30), vigente_ate: dia(-1) });
    assert.equal(valido.aprovado_por, x.adm.usuario.id, 'publicar grava quem aprovou');
    assert.equal(rascunho.aprovado_por, null);
    assert.ok(revogado.revogado_em);

    assert.deepEqual(await x.idsOp(x.e.id), [valido.id]);
    assert.deepEqual(await x.idsOp(x.e.id, 'brucelose bezerras'), [valido.id]);
    for (const d of [rascunho, revogado, futuro, vencido]) {
      assert.equal((await chamar('GET', `/conhecimento/${d.id}?empresa_id=${x.e.id}`, x.tokenOp)).json().code, 'CONHECIMENTO_NOT_FOUND', d.titulo);
    }
    // O administrador vê todos na gestão (lista com inativos e leitura por id).
    const gestao = (await chamar('GET', `/conhecimento?empresa_id=${x.e.id}&inativos=true`, x.token)).json().items.map((i) => i.id);
    assert.equal(gestao.length, 5);
    assert.equal((await chamar('GET', `/conhecimento/${rascunho.id}?empresa_id=${x.e.id}`, x.token)).statusCode, 200);

    // O chat, mesmo de administrador, só lê o vigente (busca e por id).
    for (const quem of ['op', 'adm']) {
      const chat = await chatDe(x, x.e.id, quem);
      const r = await chat.executar('buscar_conhecimento', { busca: 'brucelose' });
      assert.deepEqual(r.documentos.map((d) => d.id), [valido.id], quem);
      assert.equal(r.documentos[0].versao, 1, 'a fonte vem com a versão');
      const porId = await chat.executar('buscar_conhecimento', { id: revogado.id }).catch((e) => e);
      assert.equal(porId.code, 'CONHECIMENTO_NOT_FOUND', `${quem} não lê o revogado pelo id`);
    }
  });

  test('publicar o substituto revoga o antigo na mesma transação; o antigo some da busca e da leitura; tudo auditado', async () => {
    const x = await cenario();
    const antigo = await x.criar({ tipo: 'pop', titulo: 'Aftosa 2026', texto: 'Vacinar todo o rebanho em maio. Dose de 5 ml.' });
    const novo = await x.criar({ tipo: 'pop', titulo: 'Aftosa 2027', texto: 'Vacinar todo o rebanho em maio. Dose de 2 ml.', situacao: 'rascunho', substitui_id: antigo.id });
    // Rascunho não revoga nada ainda.
    assert.deepEqual((await x.idsOp(x.e.id, 'aftosa')).sort(), [antigo.id]);
    const pub = await chamar('PATCH', `/conhecimento/${novo.id}`, x.token, { situacao: 'publicado' });
    assert.equal(pub.statusCode, 200, pub.body);
    assert.equal(pub.json().aprovado_por, x.adm.usuario.id);
    assert.deepEqual(await x.idsOp(x.e.id, 'aftosa'), [novo.id]);
    assert.equal((await chamar('GET', `/conhecimento/${antigo.id}?empresa_id=${x.e.id}`, x.tokenOp)).json().code, 'CONHECIMENTO_NOT_FOUND');
    const velho = await prisma().documentoConhecimento.findUnique({ where: { id: antigo.id } });
    assert.equal(velho.situacao, 'revogado');
    assert.ok(velho.revogado_em);
    assert.match(velho.texto, /5 ml/, 'o texto revogado continua guardado');
    const acoes = (await prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'DocumentoConhecimento' }, orderBy: { createdAt: 'asc' } })).map((l) => `${l.acao}:${l.entidade_id === antigo.id ? 'antigo' : 'novo'}`);
    assert.deepEqual(acoes, ['conhecimento.criar:antigo', 'conhecimento.criar:novo', 'conhecimento.revogar:antigo', 'conhecimento.editar:novo']);

    // Substituto que não existe (ou de outro tenant) é recusado, sem gravar nada.
    const outro = await criarTenant({ papelTenant: 'administrador' });
    const docOutro = await prisma().documentoConhecimento.create({ data: { cliente_id: outro.cliente.id, tipo: 'pop', titulo: 'x', texto: 'y', criado_por: 'a', atualizado_por: 'a' } });
    const r = await chamar('POST', '/conhecimento', x.token, { tipo: 'pop', titulo: 'z', texto: 'w', substitui_id: docOutro.id });
    assert.equal(r.statusCode, 400, r.body);
    const intacto = await prisma().documentoConhecimento.findUnique({ where: { id: docOutro.id } });
    assert.deepEqual([intacto.situacao, intacto.versao], [null, 1], 'o de outro tenant não foi tocado');
  });

  test('troca de empresa e outro tenant: o documento de uma empresa não aparece na outra nem no outro tenant', async () => {
    const x = await cenario();
    const daE2 = await x.criar({ empresa_id: x.e2.id, tipo: 'pop', titulo: 'Cocho da E2', texto: 'Repor sal mineral no cocho duas vezes por semana.' });
    assert.deepEqual(await x.idsOp(x.e.id, 'sal mineral cocho'), []);
    assert.deepEqual(await x.idsOp(x.e2.id, 'sal mineral cocho'), [daE2.id]);
    const chatE1 = await chatDe(x, x.e.id);
    assert.deepEqual((await chatE1.executar('buscar_conhecimento', { busca: 'sal mineral' })).documentos, []);
    const outro = await criarTenant({ papelTenant: 'administrador' });
    const eOutro = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: outro.cliente.id, numero_empresa: 1, apelido: 'O', fuso_horario: 'America/Cuiaba', nome: `Outra ${outro.cliente.id}` } });
    assert.deepEqual(await buscarDocumentos(prisma(), outro.cliente.id, eOutro.id, 'sal mineral cocho', 5), []);
  });

  test('busca com perguntas inéditas: a fonte certa entre as 5 primeiras; QUALQUER palavra acha mais que TODAS', async () => {
    const x = await cenario();
    /** @type {Record<string, string>} */
    const idDe = {};
    for (const d of BASE.documentos) idDe[d.chave] = (await x.criar({ tipo: d.tipo, titulo: d.titulo, texto: d.texto })).id;
    // Um revogado com as mesmas palavras não pode aparecer em nenhuma resposta.
    const revogado = await x.criar({ tipo: 'pop', titulo: 'Vacinação antiga (revogada)', texto: 'Vacina brucelose aftosa dose bezerras campanha.', situacao: 'revogado' });

    const medir = async (modo) => {
      process.env.MAK_IA_BUSCA_LEXICA = modo;
      let top1 = 0;
      let top5 = 0;
      for (const p of BASE.perguntas) {
        const ids = (await buscarDocumentos(prisma(), x.c, x.e.id, p.pergunta, 5)).map((d) => d.id);
        assert.ok(!ids.includes(revogado.id), `revogado apareceu em "${p.pergunta}"`);
        if (ids[0] === idDe[p.esperado]) top1 += 1;
        if (ids.includes(idDe[p.esperado])) top5 += 1;
      }
      return { top1, top5, n: BASE.perguntas.length };
    };
    const todas = await medir('e');
    const qualquer = await medir('ou');
    process.stdout.write(`busca léxica TODAS as palavras: ${JSON.stringify(todas)} | QUALQUER palavra: ${JSON.stringify(qualquer)}\n`);
    assert.ok(qualquer.top5 > todas.top5, 'QUALQUER palavra acha mais');
    assert.ok(qualquer.top5 >= 27, `fonte certa entre as 5 primeiras em pelo menos 90%: ${qualquer.top5}/30`);
  });
});
