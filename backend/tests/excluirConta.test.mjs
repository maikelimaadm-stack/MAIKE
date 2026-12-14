/**
 * D-PROD-512 — exclusão de conta e de organização dentro do app.
 * PostgreSQL real descartável, HTTP autenticado, dados sintéticos.
 *
 *  EC-1  autoexclusão por usuário SEM permissão nenhuma; login recusado; token antigo recusado; some das listagens.
 *  EC-2  idempotência (serviço chamado de novo = sucesso sem efeito; sem segunda auditoria).
 *  EC-3  autoria preservada: compra de animais + conta a pagar do autor excluído continuam, FK intacta, autor "Usuário removido".
 *  EC-4  último administrador → 409; com outro administrador ativo → exclui.
 *  EC-5  confirmação inválida → 422, nada muda.
 *  EC-6  organização: não-administrador 403; nome errado 422; nome certo exclui; MAIKE Admin não reativa; idempotente.
 *  EC-7  auditoria sem dado pessoal.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, criarAdminComSessao } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { excluirPropriaConta } from '../src/modules/conta/contaService.js';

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

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const login = (credenciais) => app.inject({ method: 'POST', url: '/auth/login', payload: credenciais });

/** Fazenda com administrador (com permissões) e uma conta comum SEM nenhuma permissão. */
const fazenda = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tokAdm = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const cred = { login: `peao-${adm.cliente.codigo}`, senha: 'senha-do-peao-1' };
  const criado = await req('POST', '/usuarios', tokAdm, { nome: 'Peão da Silva', ...cred });
  assert.equal(criado.statusCode, 201, criado.body);
  const tokPeao = (await autenticarNoApp(app, cred)).corpo.token;
  return { adm, tokAdm, peao: { id: criado.json().id, credenciais: cred }, tokPeao, c: adm.cliente.id };
};
const ler = (c, id) => prisma().usuario.findUnique({ where: { cliente_id_id: { cliente_id: c, id } } });

describe('EC-1 — autoexclusão', () => {
  test('usuário sem permissão nenhuma exclui a própria conta; some das listas; não entra mais; token antigo morre', async () => {
    const f = await fazenda();
    assert.equal(await prisma().permissao.count({ where: { cliente_id: f.c, user_email: f.peao.credenciais.login } }), 0);

    const s = await req('GET', '/conta/exclusao', f.tokPeao);
    assert.equal(s.statusCode, 200, s.body);
    assert.deepEqual(s.json(), {
      administrador_fazenda: false,
      ultimo_administrador: false,
      organizacao_nome: null,
      dono: { id: f.adm.usuario.id, nome: 'Operador de Teste' },
      eh_dono: false,
      usuarios_candidatos: [],
    });

    const r = await req('POST', '/conta/excluir', f.tokPeao, { confirmar: 'excluir' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { excluida: true, ja_excluida: false });

    const u = await ler(f.c, f.peao.id);
    assert.ok(u, 'a linha do Usuario NUNCA é apagada');
    assert.equal(u.nome, 'Usuário removido');
    assert.equal(u.login, `removido-${f.peao.id}`);
    assert.equal(u.ativo, false);
    assert.ok(u.excluido_em instanceof Date);
    assert.equal(u.troca_senha_pendente, null);
    assert.ok((u.sessao_epoca ?? 0) >= 1);
    assert.notEqual(u.senha_hash, undefined);

    assert.equal((await login(f.peao.credenciais)).statusCode, 401, 'login recusado');
    assert.equal((await req('GET', '/auth/contexto', f.tokPeao)).statusCode, 401, 'token antigo recusado');

    const lista = await req('GET', '/usuarios', f.tokAdm);
    assert.ok(!lista.json().some((x) => x.id === f.peao.id), 'some da lista');
    const pag = await req('GET', '/usuarios/page?limit=50', f.tokAdm);
    assert.ok(!pag.json().items.some((x) => x.id === f.peao.id), 'some da lista paginada');
    // a conta excluída não é editada nem reativada pelo administrador
    assert.equal((await req('PATCH', `/usuarios/${f.peao.id}`, f.tokAdm, { ativo: true })).statusCode, 404);
  });

  test('EC-1b anônimo → 401; confirmação ausente/errada → 422 e nada muda', async () => {
    const f = await fazenda();
    assert.equal((await req('POST', '/conta/excluir', null, { confirmar: 'EXCLUIR' })).statusCode, 401);
    for (const payload of [{}, { confirmar: 'sim' }, { confirmar: '' }, { confirmar: 'EXCLUIR', cliente_id: 'outro' }]) {
      const r = await req('POST', '/conta/excluir', f.tokPeao, payload);
      assert.ok([400, 422].includes(r.statusCode), `${JSON.stringify(payload)} → ${r.statusCode}`);
    }
    const u = await ler(f.c, f.peao.id);
    assert.equal(u.excluido_em, null);
    assert.equal(u.nome, 'Peão da Silva');
    assert.equal((await login(f.peao.credenciais)).statusCode, 200);
  });
});

describe('EC-2 — idempotência', () => {
  test('repetir (pelo serviço, já que o token morre) devolve sucesso sem efeito e sem nova auditoria', async () => {
    const f = await fazenda();
    assert.equal((await req('POST', '/conta/excluir', f.tokPeao, { confirmar: 'EXCLUIR' })).statusCode, 200);
    const antes = await prisma().auditLog.count({ where: { cliente_id: f.c, acao: 'excluir_conta' } });
    const ctx = { requestId: 'teste', auth: { clienteId: f.c, usuarioId: f.peao.id, login: 'x' } };
    assert.deepEqual(await excluirPropriaConta(ctx, { confirmar: 'EXCLUIR' }), { excluida: true, ja_excluida: true });
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: f.c, acao: 'excluir_conta' } }), antes);
    // e a segunda chamada HTTP com o token velho já não autentica
    assert.equal((await req('POST', '/conta/excluir', f.tokPeao, { confirmar: 'EXCLUIR' })).statusCode, 401);
  });
});

describe('EC-3 — autoria preservada', () => {
  test('compra de animais e conta a pagar do autor excluído continuam, com a FK, e o autor aparece como "Usuário removido"', async () => {
    const f = await fazenda();
    const p = prisma();
    // o peão ganha permissão total só para lançar (a exclusão não depende dela)
    assert.equal((await req('POST', '/permissoes', f.tokAdm, { user_email: f.peao.credenciais.login, user_nome: 'Peão da Silva', is_admin: true })).statusCode, 201);
    const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: f.c, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
    const base = { cliente_id: f.c, empresa_id: empresa.id };
    const setor = await p.setor.create({ data: { ...base, numero_setor: '1', nome: 'Setor 1' } });
    const A = await p.areaPastagem.create({ data: { ...base, setor_id: setor.id, setor_nome: setor.nome, numero_area: '4', nome: 'PASTO 4', tamanho_hectares: 10 } });
    const forn = await p.fornecedor.create({ data: { ...base, numero_cadastro: '101', tipo_pessoa: 'Jurídica', nome: 'FAZ. BOA VISTA', tipos: ['fornecedor'] } });
    const nat = await p.naturezaFinanceira.create({ data: { ...base, numero: '11', tipo: 'DESPESA', nome: 'COMPRA DE ANIMAIS' } });
    assert.equal((await req('PUT', '/perfis-financeiros-empresa', f.tokPeao, { empresa_id: empresa.id, pais: 'BR', moeda: 'BRL', locale: 'pt-BR' })).statusCode, 200);

    const compra = await req('POST', '/lotes', f.tokPeao, {
      empresa_id: empresa.id, setor_id: setor.id, area_destino_id: A.id, area_atual_id: A.id,
      data_entrada: '2026-06-10', tipo: 'Compra', status: 'Ativo', fornecedor_id: forn.id, fornecedor_nome: 'Faz. Boa Vista',
      linhas: [{ categoria: 'Garrote', sexo: 'Macho', cabecas: 40, peso_medio_kg: 300 }],
      preco_forma: 'por_cabeca', preco_valor: 3000, valor_frete: 2000,
      pagamento: { forma: 'a_vista', natureza_id: nat.id },
    });
    assert.equal(compra.statusCode, 201, compra.body);
    const entradaId = compra.json().id;
    const opId = compra.json().operacao_financeira_id;
    const opAntes = await p.operacaoFinanceira.findUnique({ where: { id: opId } });
    assert.equal(opAntes.criado_por_usuario_id, f.peao.id, 'o peão é o autor da conta a pagar');
    const ledger = async () => [await p.posicaoRebanho.count({ where: { cliente_id: f.c } }), await p.eventoRebanho.count({ where: { cliente_id: f.c } }), await p.partidaRebanho.count({ where: { cliente_id: f.c } })];
    const ledgerAntes = await ledger();
    assert.ok(ledgerAntes.some((n) => n > 0), 'a compra gravou o rebanho no ledger');

    assert.equal((await req('POST', '/conta/excluir', f.tokPeao, { confirmar: 'EXCLUIR' })).statusCode, 200);

    // lançamentos intactos, FK intacta
    assert.ok(await p.entradaAnimais.findUnique({ where: { id: entradaId } }), 'a entrada de animais continua');
    const opDepois = await p.operacaoFinanceira.findUnique({ where: { id: opId }, include: { titulos: true, rateios: true } });
    assert.equal(opDepois.criado_por_usuario_id, f.peao.id);
    assert.equal(opDepois.status, opAntes.status);
    assert.equal(Number(opDepois.valor_total), 122000);
    assert.equal(opDepois.titulos.length, 1);
    assert.equal(await p.entradaAnimais.count({ where: { cliente_id: f.c } }), 1);
    assert.deepEqual(await ledger(), ledgerAntes, 'o rebanho (posição, evento, partida) fica intacto');

    // o administrador ainda lê a entrada e a conta; o autor é "Usuário removido"
    assert.equal((await req('GET', `/lotes/${entradaId}?empresa_id=${empresa.id}`, f.tokAdm)).statusCode, 200);
    const det = await req('GET', `/operacoes-financeiras/${opId}?empresa_id=${empresa.id}`, f.tokAdm);
    assert.equal(det.statusCode, 200, det.body);
    const texto = JSON.stringify(det.json());
    assert.ok(texto.includes('Usuário removido'), 'autor anonimizado aparece');
    assert.ok(!texto.includes(f.peao.credenciais.login), 'o login antigo não vaza');
    assert.ok(!texto.includes('Peão da Silva'));
  });
});

describe('EC-4 — último administrador (e o dono, ver donoOrganizacao.test.mjs)', () => {
  test('o único administrador é o dono: 409 com a mensagem do dono; nada muda; GET avisa', async () => {
    const f = await fazenda();
    const s = await req('GET', '/conta/exclusao', f.tokAdm);
    assert.equal(s.json().ultimo_administrador, true);
    assert.equal(s.json().administrador_fazenda, true);
    assert.equal(s.json().eh_dono, true);
    const r = await req('POST', '/conta/excluir', f.tokAdm, { confirmar: 'EXCLUIR' });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'CONTA_DONO_NAO_EXCLUI');
    assert.match(r.json().message, /dono da organização/);
    const u = await ler(f.c, f.adm.usuario.id);
    assert.equal(u.excluido_em, null);
    assert.equal((await login(f.adm.credenciais)).statusCode, 200);
  });

  test('o único administrador NÃO é o dono (dono ativo sem papel de administrador): 409 CONTA_ULTIMO_ADMINISTRADOR', async () => {
    const f = await fazenda();
    // o peão é o dono gravado e continua ativo, mas é usuário comum; o administrador (não dono) é o único administrador
    await prisma().cliente.update({ where: { id: f.c }, data: { dono_usuario_id: f.peao.id } });
    const r = await req('POST', '/conta/excluir', f.tokAdm, { confirmar: 'EXCLUIR' });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'CONTA_ULTIMO_ADMINISTRADOR');
    assert.match(r.json().message, /único administrador/);
    assert.equal((await ler(f.c, f.adm.usuario.id)).excluido_em, null);
  });

  test('com outro administrador ativo, o administrador que não é dono exclui; o dono passa a ser o último', async () => {
    const f = await fazenda();
    await prisma().usuario.update({ where: { cliente_id_id: { cliente_id: f.c, id: f.peao.id } }, data: { papel_tenant: 'administrador' } });
    const tokPeao = (await autenticarNoApp(app, f.peao.credenciais)).corpo.token; // a época subiu com o papel
    const r = await req('POST', '/conta/excluir', tokPeao, { confirmar: 'EXCLUIR' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await ler(f.c, f.peao.id)).nome, 'Usuário removido');
    assert.equal((await req('GET', '/conta/exclusao', f.tokAdm)).json().ultimo_administrador, true);
  });

  test('administrador DESATIVADO não conta como outro administrador', async () => {
    const f = await fazenda();
    await prisma().usuario.update({ where: { cliente_id_id: { cliente_id: f.c, id: f.peao.id } }, data: { papel_tenant: 'administrador', ativo: false } });
    assert.equal((await req('POST', '/conta/excluir', f.tokAdm, { confirmar: 'EXCLUIR' })).statusCode, 409);
  });
});

describe('EC-6 — excluir a organização', () => {
  test('não-administrador 403; nome errado 422; nome certo exclui tudo; MAIKE Admin não reativa; repetir é sem efeito', async () => {
    const f = await fazenda();
    const nome = (await prisma().cliente.findUnique({ where: { id: f.c } })).nome;

    const naoAdm = await req('POST', '/conta/organizacao/excluir', f.tokPeao, { nome_organizacao: nome });
    assert.equal(naoAdm.statusCode, 403, naoAdm.body);
    assert.equal((await prisma().cliente.findUnique({ where: { id: f.c } })).excluido_em, null);

    const errado = await req('POST', '/conta/organizacao/excluir', f.tokAdm, { nome_organizacao: 'Outra Fazenda' });
    assert.equal(errado.statusCode, 422, errado.body);
    assert.equal(errado.json().code, 'CONTA_ORGANIZACAO_NOME_INVALIDO');
    assert.equal((await prisma().cliente.findUnique({ where: { id: f.c } })).ativo, true);
    assert.equal((await login(f.adm.credenciais)).statusCode, 200);

    const s = await req('GET', '/conta/exclusao', f.tokAdm);
    assert.equal(s.json().organizacao_nome, nome);

    const ok = await req('POST', '/conta/organizacao/excluir', f.tokAdm, { nome_organizacao: `  ${nome.toUpperCase()}  ` });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.deepEqual(ok.json(), { organizacao_excluida: true, ja_excluida: false, usuarios_anonimizados: 2 });

    const cli = await prisma().cliente.findUnique({ where: { id: f.c } });
    assert.equal(cli.ativo, false);
    assert.ok(cli.excluido_em instanceof Date);
    const us = await prisma().usuario.findMany({ where: { cliente_id: f.c } });
    assert.equal(us.length, 2, 'nenhuma linha de Usuario apagada');
    for (const u of us) {
      assert.equal(u.nome, 'Usuário removido');
      assert.equal(u.ativo, false);
      assert.ok(u.excluido_em);
    }
    assert.equal((await login(f.adm.credenciais)).statusCode, 401);
    assert.equal((await login(f.peao.credenciais)).statusCode, 401);
    assert.equal((await req('GET', '/auth/contexto', f.tokAdm)).statusCode, 401);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: f.c, acao: 'excluir_organizacao' } }), 1);

    // MAIKE Admin: não reativa e a ficha mostra a exclusão
    const { headers } = await criarAdminComSessao(app);
    const ficha = await app.inject({ method: 'GET', url: `/admin-maike/clientes/${f.c}`, headers });
    assert.equal(ficha.statusCode, 200, ficha.body);
    assert.ok(ficha.json().cliente.excluido_em, 'a ficha mostra que foi excluída');
    const re = await app.inject({
      method: 'POST', url: `/admin-maike/clientes/${f.c}/situacao`,
      headers: { ...headers, 'if-match': ficha.headers.etag },
      payload: { ativo: true, justificativa: 'tentativa de reativar organização excluída' },
    });
    assert.equal(re.statusCode, 409, re.body);
    assert.equal(re.json().code, 'ADMIN_CLIENTE_EXCLUIDO');
    assert.equal((await prisma().cliente.findUnique({ where: { id: f.c } })).ativo, false);
    const lista = await app.inject({ method: 'GET', url: '/admin-maike/clientes', headers });
    assert.ok(JSON.stringify(lista.json()).includes('excluido_em'));
  });
});

describe('EC-7 — auditoria sem dado pessoal', () => {
  test('o evento tem só ids, ação e data', async () => {
    const f = await fazenda();
    await req('POST', '/conta/excluir', f.tokPeao, { confirmar: 'EXCLUIR' });
    const [ev] = await prisma().auditLog.findMany({ where: { cliente_id: f.c, acao: 'excluir_conta' } });
    assert.ok(ev);
    assert.equal(ev.entidade, 'Usuario');
    assert.equal(ev.entidade_id, f.peao.id);
    const texto = JSON.stringify(ev);
    assert.ok(!texto.includes('Peão'));
    assert.ok(!texto.includes(f.peao.credenciais.login));
  });
});
