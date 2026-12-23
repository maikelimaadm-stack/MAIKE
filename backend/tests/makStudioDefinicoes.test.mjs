/**
 * D-PROD-740 — as definições do MAK Studio pelas rotas reais, contra PostgreSQL: rascunho, versões, publicação, recibo,
 * edição ao mesmo tempo, permissão, isolamento entre clientes, histórico, e o desligado de fábrica.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { guardarPecas, iguais, pecasDaCopia, textoEstavel } from '../../compartilhado/makStudio/index.js';
import { MODULOS_DECLARADOS, catalogoPermitido, montarCatalogo, operacaoPermitida } from '../src/catalogoSistema/catalogoSistema.js';
import { MODULO_STUDIO } from '../src/catalogoSistema/modulos/studio.js';
import { studioLigado, studioLigadoPara } from '../src/plataforma/porta/studioLigado.js';
import { checklist, saidaDeMadeira } from '../../tests/apoio/definicoesDeTeste.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';

let app; let A; let B; let chamar; let criar; let publicar;

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  B = await cena.montar();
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

  test('o menu só sabe do Studio quando o servidor o liberou para a pessoa', async () => {
    const contexto = async (t) => (await chamar(t, 'GET', '/auth/contexto')).corpo ?? (await chamar(t, 'GET', '/auth/contexto')).body;
    process.env[CHAVE] = A.usuario.id;
    assert.equal((await contexto(A.admin)).mak_studio, true);
    assert.equal('mak_studio' in (await contexto(B.admin)), false);
    delete process.env[CHAVE];
    assert.equal('mak_studio' in (await contexto(A.admin)), false);
  });

  test('o catálogo do assistente só tem o Studio com ele ligado, e a declaração é válida', () => {
    assert.equal(MODULOS_DECLARADOS.some((m) => m.id === 'studio'), false, 'os testes rodam com ele desligado');
    const catalogo = montarCatalogo([...MODULOS_DECLARADOS, MODULO_STUDIO]);
    const quem = (acoes) => ({ usuarioId: 'u1', ativo: true, adminReal: false, registro: { modulos_permitidos: ['mak-studio'], permissoes_telas: [linha('mak-studio', acoes)] } });
    const pode = (acoes, de = 'studio.definicao.') => catalogo.operacoes.filter((o) => o.id.startsWith(de) && operacaoPermitida(quem(acoes), o)).map((o) => o.id.split('.').pop());
    const antes = process.env[CHAVE];
    process.env[CHAVE] = 'u1';
    assert.deepEqual(pode(['visualizar']), ['listar', 'abrir']);
    assert.deepEqual(pode(['visualizar', 'configurar']), ['listar', 'abrir', 'criar', 'alterar']);
    assert.deepEqual(pode(['visualizar', 'publicar']), ['listar', 'abrir', 'publicar']);
    // Lançar num módulo criado: aqui basta ter o Studio; quem pode o quê é a linha do módulo, conferida no serviço dos registros.
    assert.deepEqual([pode(['visualizar'], 'studio.registro.').length, pode([], 'studio.registro.').length], [8, 0]);
    // Ligado para uma pessoa: o administrador de outra conta não vê nem o nome do Studio no chat.
    const ve = (usuarioId) => catalogoPermitido({ usuarioId, ativo: true, adminReal: true, registro: null }, catalogo).some((m) => m.id === 'studio');
    assert.deepEqual([ve('u1'), ve('u2'), ve(undefined)], [true, false, false]);
    if (antes === undefined) delete process.env[CHAVE]; else process.env[CHAVE] = antes;
  });
});

describe('definições', () => {
  test('copiar um módulo com o aplicativo dele e desfazer uma mudança, no banco (D-PROD-811)', async () => {
    const servico = { criar: async (p) => { const r = await chamar(A.admin, 'POST', '/studio/definicoes', p); assert.ok([200, 201].includes(r.status), JSON.stringify(r.corpo)); return r.corpo; }, alterar: async ({ id, ...p }) => certo(await chamar(A.admin, 'PATCH', `/studio/definicoes/${id}`, p)) };
    const curral = { formato: 1, tipo: 'modulo', nome: 'Curral', categoria: 'operacao', campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, { id: 'c_pai', tipo: 'vinculo', alvo: 'modulo:modelo:modulo', rotulo: 'Curral de origem' }] };
    const [m] = await guardarPecas(servico, { operation_id: op(), empresa_id: A.empresa.id, pecas: [{ chave: 'modulo', documento: curral }] });
    assert.equal(m.definicao.rascunho.campos[1].alvo, `modulo:${m.definicao.id}`);
    const [c] = await guardarPecas(servico, { operation_id: op(), empresa_id: A.empresa.id, pecas: pecasDaCopia([{ chave: 'modulo', id: m.definicao.id, documento: m.definicao.rascunho }], 'Curral novo') });
    assert.notEqual(c.definicao.id, m.definicao.id);
    assert.deepEqual([c.definicao.nome, c.definicao.situacao, c.definicao.versao_teste, c.definicao.rascunho.campos[1].alvo, c.problemas], ['Curral novo', 'rascunho', null, `modulo:${c.definicao.id}`, []]);
    assert.equal(certo(await chamar(A.admin, 'GET', '/studio/definicoes')).definicoes.find((d) => d.id === c.definicao.id).categoria, 'operacao');

    const caminho = `/studio/definicoes/${c.definicao.id}`;
    const mudado = certo(await chamar(A.admin, 'PATCH', caminho, { operation_id: op(), versao: c.definicao.versao, alteracoes: [{ op: 'alterar_campo', campo: 'c_nome', dados: { rotulo: 'Outro' } }] })).definicao;
    const volta = { operation_id: op(), versao: mudado.versao, documento: c.definicao.rascunho };
    const desfeito = certo(await chamar(A.admin, 'PUT', `${caminho}/rascunho`, volta)).definicao;
    assert.ok(iguais(desfeito.rascunho, c.definicao.rascunho), 'o banco reordena as chaves, e o documento é o mesmo');
    recusou(await chamar(A.admin, 'PUT', `${caminho}/rascunho`, { ...volta, operation_id: op() }), 409, 'definicao_desatualizada');
  });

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
    const base = { cliente_id: A.c, empresa_id: A.empresa.id, definicao_id: d.id, versao_criacao: 2, versao_atual: 2, versao_indice: 2, valores: {}, titulo: 'x', busca: 'x', criado_por: A.usuario.id, criado_em: new Date(), alterado_por: A.usuario.id, alterado_em: new Date() };
    await prisma().registroStudio.createMany({ data: [{ ...base, numero: 1, ambiente: 'real' }, { ...base, numero: 2, ambiente: 'real' }, { ...base, numero: 3, ambiente: 'real', excluido_em: new Date() }, { ...base, numero: 1, ambiente: 'teste' }] });
    const naLista = certo(await chamar(A.admin, 'GET', '/studio/definicoes')).definicoes.find((x) => x.id === d.id);
    assert.deepEqual([naLista.registros, naLista.sem_internet, naLista.modulos, 'rascunho' in naLista, Number.isNaN(Date.parse(naLista.alterado_em))], [2, true, [], false, false]);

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
