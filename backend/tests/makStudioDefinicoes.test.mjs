/**
 * D-PROD-740 — as definições do MAK Studio pelas rotas reais, contra PostgreSQL: rascunho, versões, publicação, recibo,
 * edição ao mesmo tempo, permissão, isolamento entre clientes, histórico, e o desligado de fábrica.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';

import { textoEstavel } from '../../compartilhado/makStudio/index.js';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { MODULOS_DECLARADOS, montarCatalogo, operacaoPermitida } from '../src/catalogoSistema/catalogoSistema.js';
import { MODULO_STUDIO } from '../src/catalogoSistema/modulos/studio.js';
import { studioLigado, studioLigadoPara } from '../src/plataforma/porta/studioLigado.js';
import { checklist, saidaDeMadeira } from '../../tests/apoio/definicoesDeTeste.js';
import { autenticarNoApp, criarApp, criarTenant, encerrar, garantirEmpresaDeTeste, limparBanco } from './helpers.mjs';

const prisma = () => getPrismaClient();
const CHAVE = 'MAK_STUDIO_LIGADO_PARA';
let app; let A; let B;

/** Cliente com administrador, uma fazenda e quem mais o teste pedir. */
const montar = async () => {
  const t = await criarTenant({ papelTenant: 'administrador' });
  const c = t.cliente.id;
  const empresa = { id: `emp-${randomUUID().slice(0, 8)}` };
  await garantirEmpresaDeTeste(prisma(), c, empresa.id);
  const entrar = async (login, senha) => {
    const { corpo } = await autenticarNoApp(app, { login, senha });
    assert.ok(corpo.token, JSON.stringify(corpo));
    return corpo.token;
  };
  const admin = await entrar(t.usuario.login, t.credenciais.senha);
  const { senha_hash } = await prisma().usuario.findUnique({ where: { id: t.usuario.id } });
  /** Pessoa comum com as linhas de permissão pedidas, gravadas pela rota que a tela Permissões usa. */
  const pessoa = async (linhas) => {
    const login = `p-${randomUUID().slice(0, 8)}`;
    const u = await prisma().usuario.create({ data: { cliente_id: c, nome: login, login, senha_hash } });
    const r = await app.inject({ method: 'POST', url: '/permissoes', headers: { authorization: `Bearer ${admin}` }, payload: { user_email: login, user_nome: login, modulos_permitidos: ['mak-studio'], permissoes_telas: linhas } });
    assert.ok(r.statusCode < 300, r.body);
    return { u, token: await entrar(login, t.credenciais.senha) };
  };
  return { c, empresa, admin, usuario: t.usuario, pessoa };
};
const linha = (tela, acoes, extra = {}) => ({ modulo_id: 'mak-studio', tela_id: tela, ...Object.fromEntries(acoes.map((a) => [a, true])), ...extra });
const chamar = async (token, method, url, payload) => {
  const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, corpo: r.json() };
};
const op = () => `op-${randomUUID()}`;
const criar = async (token, corpo) => {
  const r = await chamar(token, 'POST', '/studio/definicoes', { operation_id: op(), ...corpo });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo.definicao;
};
const publicar = (token, d, para = 'teste', extra = {}) => chamar(token, 'POST', `/studio/definicoes/${d.id}/publicar`, { operation_id: op(), versao: d.versao, para, ...extra });
const certo = (r) => { assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo; };
const recusou = (r, status, motivo) => assert.deepEqual([r.status, r.corpo.details?.motivo], [status, motivo], JSON.stringify(r.corpo));

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  A = await montar();
  B = await montar();
});
beforeEach(() => { process.env[CHAVE] = '*'; });
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('a chave do servidor', () => {
  test('sem a chave, ninguém entra, nem o administrador; com ela, só quem está na lista', async () => {
    delete process.env[CHAVE];
    recusou(await chamar(A.admin, 'GET', '/studio/definicoes'), 403, 'studio_desligado');
    recusou(await chamar(A.admin, 'GET', `/studio/disponiveis?empresa_id=${A.empresa.id}`), 403, 'studio_desligado');
    recusou(await chamar(A.admin, 'POST', '/studio/definicoes', { operation_id: op(), documento: checklist() }), 403, 'studio_desligado');
    process.env[CHAVE] = `outra, ${A.usuario.id}`;
    certo(await chamar(A.admin, 'GET', '/studio/definicoes'));
    recusou(await chamar(B.admin, 'GET', '/studio/definicoes'), 403, 'studio_desligado');
    assert.deepEqual([studioLigado({}), studioLigado({ [CHAVE]: ' , ' }), studioLigadoPara('u', { [CHAVE]: 'u2' })], [false, false, false]);
  });

  test('o catálogo do assistente só tem o Studio com ele ligado, e a declaração é válida', () => {
    assert.equal(MODULOS_DECLARADOS.some((m) => m.id === 'studio'), false, 'os testes rodam com ele desligado');
    const catalogo = montarCatalogo([...MODULOS_DECLARADOS, MODULO_STUDIO]);
    const quem = (acoes) => ({ ativo: true, adminReal: false, registro: { modulos_permitidos: ['mak-studio'], permissoes_telas: [linha('mak-studio', acoes)] } });
    const pode = (acoes) => catalogo.operacoes.filter((o) => o.modulo === 'studio' && operacaoPermitida(quem(acoes), o)).map((o) => o.id.split('.').pop());
    assert.deepEqual(pode(['visualizar']), ['listar', 'abrir']);
    assert.deepEqual(pode(['visualizar', 'configurar']), ['listar', 'abrir', 'criar', 'alterar']);
    assert.deepEqual(pode(['visualizar', 'publicar']), ['listar', 'abrir', 'publicar']);
  });
});

describe('definições', () => {
  test('do rascunho à versão para todos: guarda, altera, publica, compara e volta', async () => {
    let d = await criar(A.admin, { documento: checklist(), empresa_id: A.empresa.id });
    assert.deepEqual([d.situacao, d.versao, d.tipo], ['rascunho', 1, 'modulo']);
    d = certo(await publicar(A.admin, d)).definicao;
    assert.deepEqual([d.situacao, d.versao_teste, d.versao_real], ['publicado', 1, null]);

    const mudou = certo(await chamar(A.admin, 'PATCH', `/studio/definicoes/${d.id}`, { operation_id: op(), versao: d.versao, alteracoes: [{ op: 'adicionar_campo', campo: { id: 'c_turno', tipo: 'texto_curto', rotulo: 'Turno' } }] }));
    assert.deepEqual(mudou.mudancas.map((m) => [m.codigo, m.campo]), [['novo', 'c_turno']]);
    const aberta = certo(await chamar(A.admin, 'GET', `/studio/definicoes/${d.id}`));
    assert.deepEqual([aberta.publicacao.ok, aberta.publicacao.mudancas.length, aberta.versoes.map((v) => v.numero)], [true, 1, [1]], 'o banco reordena as chaves e nada mais parece ter mudado');

    d = certo(await publicar(A.admin, mudou.definicao)).definicao;
    d = certo(await publicar(A.admin, d, 'todos')).definicao;
    assert.deepEqual([d.versao_teste, d.versao_real], [2, 2]);
    assert.deepEqual(certo(await chamar(A.admin, 'GET', `/studio/definicoes/${d.id}/comparar?de=1&ate=2`)).mudancas.map((m) => m.codigo), ['novo']);
    recusou(await publicar(A.admin, d), 400, 'sem_mudanca');

    const voltou = certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${d.id}/rascunho`, { operation_id: op(), versao: d.versao, da_versao: 1 }));
    assert.equal(voltou.definicao.rascunho.campos.find((c) => c.id === 'c_turno').aposentado, true);
    assert.equal(certo(await publicar(A.admin, voltou.definicao)).numero, 3);

    const versoes = await prisma().definicaoVersao.findMany({ where: { definicao_id: d.id }, orderBy: { numero: 'asc' } });
    assert.equal(versoes.length, 3);
    for (const v of versoes) assert.equal(v.sha256, createHash('sha256').update(textoEstavel(v.documento)).digest('hex'));
    const trilha = await prisma().auditLog.findMany({ where: { cliente_id: A.c, entidade: 'Definicao', entidade_id: d.id }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(trilha.map((l) => l.acao), ['criar', 'publicar', 'alterar', 'publicar', 'publicar', 'trocar_rascunho', 'publicar'].map((x) => `definicao.${x}`));
    assert.ok(trilha.every((l) => l.usuario_id === A.usuario.id));
  });

  test('nasce em partes: tipo e nome com alterações, e simular não guarda', async () => {
    const alteracoes = [{ op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'Motorista' } }];
    const antes = await prisma().definicao.count();
    assert.equal(certo(await chamar(A.admin, 'POST', '/studio/definicoes/simular', { tipo: 'modulo', nome: 'Visitas', alteracoes })).documento.campos[0].id, 'c_motorista');
    assert.equal(await prisma().definicao.count(), antes);
    const d = await criar(A.admin, { tipo: 'modulo', nome: 'Visitas', alteracoes });
    assert.deepEqual([d.nome, d.rascunho.campos[0].id], ['Visitas', 'c_motorista']);
    assert.equal(certo(await chamar(A.admin, 'POST', '/studio/definicoes/simular', { id: d.id, alteracoes: [{ op: 'remover_campo', campo: 'c_motorista' }] })).mudancas[0].codigo, 'removido');
  });

  test('repetir o envio devolve o que já foi feito; o mesmo código com outro conteúdo é recusado; o recibo não leva o documento', async () => {
    const pedido = { operation_id: op(), documento: saidaDeMadeira() };
    const um = await chamar(A.admin, 'POST', '/studio/definicoes', pedido);
    const dois = await chamar(A.admin, 'POST', '/studio/definicoes', pedido);
    assert.deepEqual([um.status, dois.status, dois.corpo.repetido, dois.corpo.definicao.id], [201, 200, true, um.corpo.definicao.id]);
    const outro = await chamar(A.admin, 'POST', '/studio/definicoes', { ...pedido, documento: checklist() });
    assert.deepEqual([outro.status, outro.corpo.code], [409, 'IDEMPOTENCY_CONFLICT']);
    const recibo = await prisma().operacaoIdempotente.findFirst({ where: { cliente_id: A.c, operation_key: pedido.operation_id } });
    assert.equal(recibo.tipo_operacao, 'studio.definicao.criar');
    assert.equal(JSON.stringify(recibo).includes('campos'), false);
  });

  test('duas pessoas ao mesmo tempo: uma grava, a outra recebe conflito; publicar junto cria uma versão só', async () => {
    let d = await criar(A.admin, { documento: checklist() });
    const alterar = (rotulo) => chamar(A.admin, 'PATCH', `/studio/definicoes/${d.id}`, { operation_id: op(), versao: 1, alteracoes: [{ op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo } }] });
    const r = await Promise.all(['Um', 'Dois', 'Três'].map(alterar));
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 409, 409]);
    recusou(r.find((x) => x.status === 409), 409, 'definicao_desatualizada');
    d = r.find((x) => x.status === 200).corpo.definicao;
    const p = await Promise.all([1, 2, 3].map(() => publicar(A.admin, d)));
    assert.deepEqual(p.map((x) => x.status).sort(), [200, 409, 409]);
    assert.equal(await prisma().definicaoVersao.count({ where: { definicao_id: d.id } }), 1);
  });

  test('recusa clara: documento torto, alteração fora da lista, caractere que o banco não guarda, integração simulada', async () => {
    const post = (corpo) => chamar(A.admin, 'POST', '/studio/definicoes', { operation_id: op(), ...corpo });
    const torto = await post({ documento: { ...checklist(), script: 'x' } });
    recusou(torto, 400, 'definicao_invalida');
    assert.equal(torto.corpo.details.problemas[0].codigo, 'chave_desconhecida');
    recusou(await post({ tipo: 'modulo', nome: 'X', alteracoes: [{ op: 'rodar_sql', sql: 'drop table x' }] }), 400, 'alteracao_recusada');
    recusou(await post({ documento: { ...checklist(), nome: 'a\u0000b' } }), 400, 'definicao_invalida');
    recusou(await post({ documento: { ...checklist(), nome: 'a\ud800b' } }), 400, 'definicao_invalida');
    recusou(await post({ tipo: 'inventado', nome: 'X' }), 400, 'definicao_invalida');
    assert.equal((await post({ documento: checklist(), cliente_id: B.c })).status, 400, 'cliente não vem no corpo');
    const d = await criar(A.admin, { documento: saidaDeMadeira() });
    recusou(await publicar(A.admin, d, 'todos'), 400, 'sem_teste');
    recusou(await publicar(A.admin, certo(await publicar(A.admin, d)).definicao, 'todos'), 400, 'integracao_so_simulada');
  });
});

describe('quem pode o quê', () => {
  test('cada ação do construtor pede a sua permissão', async () => {
    const d = await criar(A.admin, { documento: checklist() });
    const soVe = await A.pessoa([linha('mak-studio', ['visualizar'])]);
    const monta = await A.pessoa([linha('mak-studio', ['visualizar', 'configurar'])]);
    const nada = await A.pessoa([]);
    assert.equal((await chamar(nada.token, 'GET', '/studio/definicoes')).status, 403);
    certo(await chamar(soVe.token, 'GET', `/studio/definicoes/${d.id}`));
    assert.equal((await chamar(soVe.token, 'POST', '/studio/definicoes', { operation_id: op(), documento: checklist() })).status, 403);
    const dela = await criar(monta.token, { documento: checklist() });
    assert.equal((await publicar(monta.token, dela)).status, 403);
    assert.equal((await chamar(monta.token, 'PUT', `/studio/definicoes/${dela.id}/acesso`, { operation_id: op(), versao: 1, empresas: null, testadores: [] })).status, 403);
  });

  test('outro cliente não lê, não muda e não descobre', async () => {
    const d = await criar(A.admin, { documento: checklist() });
    const base = `/studio/definicoes/${d.id}`;
    recusou(await chamar(B.admin, 'GET', base), 404, 'nao_encontrado');
    recusou(await chamar(B.admin, 'PATCH', base, { operation_id: op(), versao: 1, alteracoes: [{ op: 'remover_campo', campo: 'c_maquina' }] }), 404, 'nao_encontrado');
    recusou(await publicar(B.admin, d), 404, 'nao_encontrado');
    recusou(await chamar(B.admin, 'POST', '/studio/definicoes/simular', { id: d.id }), 404, 'nao_encontrado');
    assert.deepEqual(certo(await chamar(B.admin, 'GET', '/studio/definicoes')).definicoes, []);
    recusou(await chamar(A.admin, 'POST', '/studio/definicoes', { operation_id: op(), documento: checklist(), empresa_id: B.empresa.id }), 404, 'nao_encontrado');
    const acesso = (corpo) => chamar(A.admin, 'PUT', `${base}/acesso`, { operation_id: op(), versao: 1, empresas: null, testadores: [], ...corpo });
    recusou(await acesso({ empresas: [B.empresa.id] }), 404, 'nao_encontrado');
    recusou(await acesso({ testadores: [B.usuario.id] }), 404, 'nao_encontrado');
    assert.equal((await prisma().definicao.findUnique({ where: { id: d.id } })).versao, 1);
  });

  test('o aparelho baixa só o que a pessoa recebeu, sem os campos que ela não vê; a permissão guarda os grupos', async () => {
    let d = certo(await publicar(A.admin, await criar(A.admin, { documento: saidaDeMadeira() }))).definicao;
    const ve = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'novo'], { grupos: { g_valores: 'ver' } })]);
    const naoVe = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'novo'])]);
    const semLinha = await A.pessoa([]);
    const baixar = async (p) => certo(await chamar(p.token, 'GET', `/studio/disponiveis?empresa_id=${A.empresa.id}&ambiente=teste`)).definicoes.filter((x) => x.id === d.id);
    assert.deepEqual(await baixar(ve), [], 'ainda não é testador');
    d = certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${d.id}/acesso`, { operation_id: op(), versao: d.versao, empresas: [A.empresa.id], testadores: [ve.u.id, naoVe.u.id, semLinha.u.id] })).definicao;
    const total = async (p) => (await baixar(p))[0].documento.campos.find((c) => c.id === 'c_total');
    assert.equal((await total(ve)).formula.op, 'multiplicar');
    assert.deepEqual(await total(naoVe), { id: 'c_total', tipo: 'formula', rotulo: 'Valor total', grupo_acesso: 'g_valores', oculto: true });
    assert.deepEqual((await baixar(ve))[0].acoes, ['visualizar', 'novo']);
    assert.deepEqual(await baixar(semLinha), []);
    certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${d.id}/situacao`, { operation_id: op(), versao: d.versao, situacao: 'desativado' }));
    assert.deepEqual(await baixar(ve), []);
  });
});

test('o banco recusa o que o serviço não deixaria passar', async () => {
  const d = await criar(A.admin, { documento: checklist() });
  const falha = (p) => assert.rejects(p);
  await falha(prisma().definicao.update({ where: { id: d.id }, data: { situacao: 'publicado' } }));
  await falha(prisma().definicao.update({ where: { id: d.id }, data: { rascunho: [] } }));
  await falha(prisma().definicaoVersao.create({ data: { cliente_id: B.c, definicao_id: d.id, numero: 1, documento: {}, sha256: 'x', criado_por: 'x' } }));
  const [rls] = await prisma().$queryRaw`SELECT bool_and(relrowsecurity) AS ligado FROM pg_class WHERE relname IN ('Definicao', 'DefinicaoVersao')`;
  assert.equal(rls.ligado, true);
});
