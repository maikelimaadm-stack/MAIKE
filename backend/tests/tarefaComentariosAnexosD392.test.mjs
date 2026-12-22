/**
 * D-PROD-392 (Fatia 2) — comentários e anexos (áudio) da tarefa.
 *
 * CA-01 comentário com texto; com áudio; sem nenhum dos dois: 400
 * CA-02 a lista de comentários traz os anexos de cada um
 * CA-03 limites: áudio acima de 180 s ou de 2 MB, mais de 3 anexos no comentário: 400 TAREFA_ANEXO_LIMITE
 * CA-04 até 10 anexos por tarefa (as fotos da tarefa não contam): o 11º dá 400 TAREFA_ANEXO_LIMITE
 * CA-05 comentário e anexo repetidos (mesmo operation_id): um registro só, uma linha no histórico; corpo diferente: 409
 * CA-06 histórico "Comentário" (começo do texto ou "Áudio") e "Anexo" (o nome), com o autor
 * CA-07 excluir anexo: o autor pode ("Anexo removido"); outra pessoa que não gerencia: 403; quem gerencia pode
 * CA-08 a tarefa conta os comentários e os anexos (qtd_comentarios, qtd_anexos)
 * CA-09 /comentarios-tarefa/mudancas e /anexos-tarefa/mudancas trazem o que é novo, só da própria fazenda
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarFazendaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;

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

const prisma = () => getPrismaClient();

const req = (method, url, token, payload) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

const ok = (r, rotulo = '') => assert.ok(r.statusCode >= 200 && r.statusCode < 300, `${rotulo} ${r.statusCode}: ${r.body}`);

/** Fazenda nova com a conta de acesso total (quem gerencia as tarefas). */
const fazenda = async () => {
  const t = await criarTenant();
  const empresaId = await criarFazendaDeTeste(prisma(), t.cliente.id, 'emp-1');
  const { corpo } = await autenticarNoApp(app, t.credenciais);
  assert.ok(corpo.token, 'login');
  return { clienteId: t.cliente.id, empresaId, token: corpo.token, usuario: t.usuario, senha: t.credenciais.senha };
};

/** Pessoa da mesma fazenda SEM permissão nenhuma de tela (só entra). */
const pessoaSemPermissao = async (f, nome) => {
  const login = `p-${randomUUID().slice(0, 8)}`;
  const hash = (await prisma().usuario.findUnique({ where: { id: f.usuario.id } })).senha_hash;
  const u = await prisma().usuario.create({ data: { cliente_id: f.clienteId, nome, login, senha_hash: hash, papel_tenant: 'usuario' } });
  const { corpo } = await autenticarNoApp(app, { login, senha: f.senha });
  assert.ok(corpo.token, 'login da pessoa');
  return { id: u.id, nome, token: corpo.token };
};

const criarTarefa = async (token, extra = {}) => {
  const r = await req('POST', '/lancamentos-tarefa', token, { empresa_id: 'emp-1', titulo: 'CONSERTAR BEBEDOURO', ...extra });
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};

const comentar = (token, tarefaId, corpo) =>
  req('POST', `/lancamentos-tarefa/${tarefaId}/comentarios`, token, { operation_id: randomUUID(), ...corpo });

const anexar = (token, tarefaId, anexo, operationId = randomUUID()) =>
  req('POST', `/lancamentos-tarefa/${tarefaId}/anexos`, token, { operation_id: operationId, anexo });

const audio = (extra = {}) => ({
  tipo: 'audio',
  url: `https://arquivos.exemplo/${randomUUID()}.m4a`,
  nome: 'recado.m4a',
  duracao_segundos: 30,
  tamanho_bytes: 200_000,
  mime: 'audio/mp4',
  ...extra,
});

const historico = (clienteId, tarefaId) =>
  prisma().historicoLancamentoTarefa.findMany({
    where: { cliente_id: clienteId, tarefa_id: tarefaId },
    orderBy: [{ data_evento: 'asc' }, { createdAt: 'asc' }],
  });

const daLista = async (token, id) => {
  const r = await req('GET', '/lancamentos-tarefa', token);
  assert.equal(r.statusCode, 200, r.body);
  return r.json().find((x) => x.id === id);
};

describe('D-PROD-392 — comentários', () => {
  test('CA-01 comentário com texto; com áudio; sem nenhum dos dois: 400', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);

    const texto = await comentar(f.token, t.id, { texto: 'Boia trocada, falta testar' });
    ok(texto, 'comentário com texto');
    assert.equal(texto.json().texto, 'Boia trocada, falta testar');
    assert.equal(texto.json().tarefa_id, t.id);
    assert.equal(texto.json().autor_id, f.usuario.id);
    assert.equal(texto.json().autor_nome, 'Operador de Teste');
    assert.deepEqual(texto.json().anexos ?? [], []);

    const a = audio();
    const comAudio = await comentar(f.token, t.id, { anexos: [a] });
    ok(comAudio, 'comentário só com áudio');
    assert.equal(comAudio.json().anexos.length, 1);
    assert.equal(comAudio.json().anexos[0].tipo, 'audio');
    assert.equal(comAudio.json().anexos[0].url, a.url);
    assert.equal(comAudio.json().anexos[0].duracao_segundos, 30);

    const vazio = await comentar(f.token, t.id, {});
    assert.equal(vazio.statusCode, 400, vazio.body);
    const soEspaco = await comentar(f.token, t.id, { texto: '   ' });
    assert.equal(soEspaco.statusCode, 400, soEspaco.body);
    const listaVazia = await comentar(f.token, t.id, { anexos: [] });
    assert.equal(listaVazia.statusCode, 400, listaVazia.body);

    assert.equal(await prisma().comentarioTarefa.count({ where: { cliente_id: f.clienteId, tarefa_id: t.id } }), 2);
  });

  test('CA-02 a lista de comentários traz os anexos de cada um', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    const idDoAparelho = randomUUID();
    ok(await comentar(f.token, t.id, { id: idDoAparelho, texto: 'Primeiro' }));
    ok(await comentar(f.token, t.id, { texto: 'Com dois áudios', anexos: [audio({ nome: 'a1.m4a' }), audio({ nome: 'a2.m4a' })] }));

    const r = await req('GET', `/lancamentos-tarefa/${t.id}/comentarios`, f.token);
    assert.equal(r.statusCode, 200, r.body);
    const lista = r.json();
    assert.equal(lista.length, 2);
    const primeiro = lista.find((c) => c.texto === 'Primeiro');
    assert.equal(primeiro.id, idDoAparelho, 'aceita o id gerado no aparelho');
    assert.deepEqual(primeiro.anexos, []);
    const segundo = lista.find((c) => c.texto === 'Com dois áudios');
    assert.deepEqual(segundo.anexos.map((x) => x.nome).sort(), ['a1.m4a', 'a2.m4a']);
  });
});

describe('D-PROD-392 — limites de anexo', () => {
  test('CA-03 áudio acima de 180 s ou de 2 MB, mais de 3 anexos no comentário: 400 TAREFA_ANEXO_LIMITE', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);

    const longo = await comentar(f.token, t.id, { anexos: [audio({ duracao_segundos: 181 })] });
    assert.equal(longo.statusCode, 400, longo.body);
    assert.equal(longo.json().code, 'TAREFA_ANEXO_LIMITE');
    const pesado = await comentar(f.token, t.id, { anexos: [audio({ tamanho_bytes: 3_000_000 })] });
    assert.equal(pesado.statusCode, 400, pesado.body);
    assert.equal(pesado.json().code, 'TAREFA_ANEXO_LIMITE');
    const quatro = await comentar(f.token, t.id, { texto: 'Muitos', anexos: [audio(), audio(), audio(), audio()] });
    assert.equal(quatro.statusCode, 400, quatro.body);
    assert.equal(quatro.json().code, 'TAREFA_ANEXO_LIMITE');
    const longoSolto = await anexar(f.token, t.id, audio({ duracao_segundos: 200 }));
    assert.equal(longoSolto.statusCode, 400, longoSolto.body);
    assert.equal(longoSolto.json().code, 'TAREFA_ANEXO_LIMITE');
    const pesadoSolto = await anexar(f.token, t.id, audio({ tamanho_bytes: 3_000_000 }));
    assert.equal(pesadoSolto.statusCode, 400, pesadoSolto.body);
    assert.equal(pesadoSolto.json().code, 'TAREFA_ANEXO_LIMITE');

    assert.equal(await prisma().comentarioTarefa.count({ where: { cliente_id: f.clienteId } }), 0, 'nada gravado');
    assert.equal(await prisma().anexoTarefa.count({ where: { cliente_id: f.clienteId } }), 0, 'nada gravado');

    ok(await comentar(f.token, t.id, { anexos: [audio({ duracao_segundos: 180 })] }), '180 s pode');
    ok(await comentar(f.token, t.id, { anexos: [audio(), audio(), audio()] }), 'três no comentário pode');
  });

  test('CA-04 até 10 anexos por tarefa (as fotos da tarefa não contam); o 11º: 400 TAREFA_ANEXO_LIMITE', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token, { fotos: ['https://f/1.jpg', 'https://f/2.jpg', 'https://f/3.jpg'] });
    ok(await comentar(f.token, t.id, { anexos: [audio(), audio(), audio()] }));
    ok(await comentar(f.token, t.id, { anexos: [audio(), audio(), audio()] }));
    ok(await comentar(f.token, t.id, { anexos: [audio(), audio(), audio()] }));
    ok(await anexar(f.token, t.id, audio()), 'o décimo');

    const onze = await anexar(f.token, t.id, audio());
    assert.equal(onze.statusCode, 400, onze.body);
    assert.equal(onze.json().code, 'TAREFA_ANEXO_LIMITE');
    const noComentario = await comentar(f.token, t.id, { texto: 'mais um', anexos: [audio()] });
    assert.equal(noComentario.statusCode, 400, noComentario.body);
    assert.equal(noComentario.json().code, 'TAREFA_ANEXO_LIMITE');
    assert.equal(await prisma().anexoTarefa.count({ where: { cliente_id: f.clienteId, tarefa_id: t.id } }), 10);

    // Outra tarefa tem o seu próprio limite.
    const outra = await criarTarefa(f.token, { titulo: 'OUTRA' });
    ok(await anexar(f.token, outra.id, audio()), 'a outra tarefa ainda aceita');
  });
});

describe('D-PROD-392 — repetição e histórico', () => {
  test('CA-05 comentário e anexo repetidos: um registro só, uma linha no histórico; corpo diferente: 409', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    const corpo = { operation_id: randomUUID(), texto: 'Chegou o material' };
    const c1 = await req('POST', `/lancamentos-tarefa/${t.id}/comentarios`, f.token, corpo);
    ok(c1);
    const c2 = await req('POST', `/lancamentos-tarefa/${t.id}/comentarios`, f.token, corpo);
    ok(c2);
    assert.equal(c2.json().id, c1.json().id, 'a repetição devolve o mesmo comentário');
    assert.deepEqual(c2.json(), c1.json());
    const c3 = await req('POST', `/lancamentos-tarefa/${t.id}/comentarios`, f.token, { ...corpo, texto: 'Outro texto' });
    assert.equal(c3.statusCode, 409, c3.body);
    assert.equal(c3.json().code, 'IDEMPOTENCY_CONFLICT');

    const op = randomUUID();
    const a = audio({ nome: 'recado-do-joao.m4a' });
    const a1 = await anexar(f.token, t.id, a, op);
    ok(a1);
    const a2 = await anexar(f.token, t.id, a, op);
    ok(a2);
    assert.deepEqual(a2.json(), a1.json());
    const a3 = await anexar(f.token, t.id, { ...a, nome: 'outro.m4a' }, op);
    assert.equal(a3.statusCode, 409, a3.body);
    assert.equal(a3.json().code, 'IDEMPOTENCY_CONFLICT');

    assert.equal(await prisma().comentarioTarefa.count({ where: { cliente_id: f.clienteId, tarefa_id: t.id } }), 1);
    assert.equal(await prisma().anexoTarefa.count({ where: { cliente_id: f.clienteId, tarefa_id: t.id } }), 1);
    const h = await historico(f.clienteId, t.id);
    assert.equal(h.filter((x) => x.evento === 'Comentário').length, 1);
    assert.equal(h.filter((x) => x.evento === 'Anexo').length, 1);
  });

  test('CA-06 histórico "Comentário" (começo do texto ou "Áudio") e "Anexo" (o nome), com o autor', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    ok(await comentar(f.token, t.id, { texto: 'Troquei a boia do bebedouro do piquete 3' }));
    ok(await comentar(f.token, t.id, { anexos: [audio()] }));
    ok(await anexar(f.token, t.id, audio({ nome: 'barulho-da-bomba.m4a' })));

    const h = await historico(f.clienteId, t.id);
    const comentarios = h.filter((x) => x.evento === 'Comentário');
    assert.equal(comentarios.length, 2);
    assert.ok(
      comentarios.some((x) => String(x.descricao).length > 0 && 'Troquei a boia do bebedouro do piquete 3'.startsWith(String(x.descricao).replace(/(…|\.\.\.)$/, ''))),
      `descrição = começo do texto: ${comentarios.map((x) => x.descricao)}`
    );
    assert.ok(comentarios.some((x) => x.descricao === 'Áudio'), `comentário só com áudio: "Áudio" (${comentarios.map((x) => x.descricao)})`);
    const anexo = h.find((x) => x.evento === 'Anexo');
    assert.equal(anexo?.descricao, 'barulho-da-bomba.m4a');
    for (const x of [...comentarios, anexo]) {
      assert.equal(x.autor_id, f.usuario.id, `autor_id em ${x.evento}`);
      assert.equal(x.autor_nome, 'Operador de Teste', `autor_nome em ${x.evento}`);
    }
  });
});

describe('D-PROD-392 — excluir anexo e contagens', () => {
  test('CA-07 o autor exclui o anexo; outra pessoa que não gerencia: 403; quem gerencia pode', async () => {
    const f = await fazenda();
    const joao = await pessoaSemPermissao(f, 'JOÃO');
    const maria = await pessoaSemPermissao(f, 'MARIA');
    const t = await criarTarefa(f.token, { responsaveis_ids: [joao.id, maria.id] });

    const doJoao = await anexar(joao.token, t.id, audio({ nome: 'do-joao.m4a' }));
    ok(doJoao, 'o responsável anexa');
    const outroDoJoao = await anexar(joao.token, t.id, audio({ nome: 'outro-do-joao.m4a' }));
    ok(outroDoJoao);

    const pelaMaria = await req('DELETE', `/lancamentos-tarefa/${t.id}/anexos/${doJoao.json().id}`, maria.token);
    assert.equal(pelaMaria.statusCode, 403, pelaMaria.body);
    assert.equal(await prisma().anexoTarefa.count({ where: { cliente_id: f.clienteId, id: doJoao.json().id } }), 1, 'continua lá');

    const peloJoao = await req('DELETE', `/lancamentos-tarefa/${t.id}/anexos/${doJoao.json().id}`, joao.token);
    ok(peloJoao, 'o autor exclui');
    assert.equal(await prisma().anexoTarefa.count({ where: { cliente_id: f.clienteId, id: doJoao.json().id } }), 0);

    const peloGestor = await req('DELETE', `/lancamentos-tarefa/${t.id}/anexos/${outroDoJoao.json().id}`, f.token);
    ok(peloGestor, 'quem gerencia exclui o anexo de outro');

    const removidos = (await historico(f.clienteId, t.id)).filter((x) => x.evento === 'Anexo removido');
    assert.equal(removidos.length, 2);
    assert.equal(removidos[0].autor_id, joao.id);
    assert.equal(removidos[1].autor_id, f.usuario.id);

    const deNovo = await req('DELETE', `/lancamentos-tarefa/${t.id}/anexos/${doJoao.json().id}`, joao.token);
    assert.ok([200, 204, 404].includes(deNovo.statusCode), `excluir de novo: ${deNovo.statusCode}`);
  });

  test('CA-08 a tarefa conta os comentários e os anexos', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    assert.equal(t.qtd_comentarios, 0);
    assert.equal(t.qtd_anexos, 0);
    ok(await comentar(f.token, t.id, { texto: 'Só texto' }));
    ok(await comentar(f.token, t.id, { anexos: [audio()] }));
    const solto = await anexar(f.token, t.id, audio());
    ok(solto);

    const naLista = await daLista(f.token, t.id);
    assert.equal(naLista.qtd_comentarios, 2);
    assert.equal(naLista.qtd_anexos, 2);

    ok(await req('DELETE', `/lancamentos-tarefa/${t.id}/anexos/${solto.json().id}`, f.token));
    assert.equal((await daLista(f.token, t.id)).qtd_anexos, 1);

    const outra = await criarTarefa(f.token, { titulo: 'SEM NADA' });
    const outraNaLista = await daLista(f.token, outra.id);
    assert.equal(outraNaLista.qtd_comentarios, 0);
    assert.equal(outraNaLista.qtd_anexos, 0);
  });

  test('CA-09 /mudancas de comentários e anexos trazem o que é novo, só da própria fazenda', async () => {
    const f = await fazenda();
    const outra = await fazenda();
    const t = await criarTarefa(f.token);
    const tOutra = await criarTarefa(outra.token, { empresa_id: outra.empresaId });
    const desde = new Date(Date.now() - 1000).toISOString();

    const c = await comentar(f.token, t.id, { texto: 'Novo comentário', anexos: [audio({ nome: 'no-comentario.m4a' })] });
    ok(c);
    const a = await anexar(f.token, t.id, audio({ nome: 'solto.m4a' }));
    ok(a);
    ok(await comentar(outra.token, tOutra.id, { texto: 'Da outra fazenda' }));
    ok(await anexar(outra.token, tOutra.id, audio({ nome: 'da-outra.m4a' })));

    const mc = await req('GET', `/comentarios-tarefa/mudancas?desde=${encodeURIComponent(desde)}`, f.token);
    assert.equal(mc.statusCode, 200, mc.body);
    assert.deepEqual(mc.json().itens.map((x) => x.id), [c.json().id]);
    assert.equal(mc.json().itens[0].texto, 'Novo comentário');

    const ma = await req('GET', `/anexos-tarefa/mudancas?desde=${encodeURIComponent(desde)}`, f.token);
    assert.equal(ma.statusCode, 200, ma.body);
    assert.deepEqual(ma.json().itens.map((x) => x.nome).sort(), ['no-comentario.m4a', 'solto.m4a']);
    assert.ok(ma.json().itens.every((x) => x.tarefa_id === t.id));

    const tudo = await req('GET', '/comentarios-tarefa/mudancas', f.token);
    assert.equal(tudo.statusCode, 200, tudo.body);
    assert.equal(tudo.json().itens.length, 1, 'sem "desde": tudo da fazenda');

    const semToken = await req('GET', '/anexos-tarefa/mudancas');
    assert.equal(semToken.statusCode, 401);
  });
});
