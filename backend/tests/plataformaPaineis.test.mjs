/** D-PROD-857 — os painéis montados pela pessoa, contra PostgreSQL real e pelas rotas reais: guardar só para si, publicar para todos, quem vê e o isolamento. */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { aplicarNoPainel, compararPaineis, conferirPainel, painelVazio } from '../../compartilhado/plataforma/paineis/index.js';
import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { montarAbastecimento, prisma } from './patrimonioP1AbastecimentoCenario.mjs';

const recibo = () => `op-${randomUUID()}`;
const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;
let app; let s; let outro;
const chamar = async (method, url, payload, token = s.token) => { const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) }); return { status: r.statusCode, corpo: r.body ? r.json() : null }; };
const ok = async (p, status = 200) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
const definir = (metodo, url, corpo, status = 200) => ok(chamar(metodo, url, { operation_id: recibo(), ...corpo }), status);
const listar = (token = s.token, empresa = s.e1.id) => ok(chamar('GET', `/plataforma/paineis?empresa_id=${empresa}`, null, token));
const montar = (doc, ...alteracoes) => { const r = aplicarNoPainel(doc, alteracoes); assert.ok(r.ok, JSON.stringify(r)); return r.definicao; };
const VALOR = { op: 'incluir_parte', parte: { tipo: 'indicador', indicador: 'estoque.valor' } };
const pessoaCom = (telas) => s.conta({ modulos_permitidos: ['gestao-rural', 'suporte-mapa', ...('mak-studio' in telas ? ['mak-studio'] : [])], permissoes_telas: Object.entries(telas).map(([tela_id, acoes]) => ({ tela_id, ...Object.fromEntries(acoes.map((a) => [a, true])) })) });
const publicarTudo = async (documento) => {
  let { definicao: d } = await definir('POST', '/studio/definicoes', { documento }, 201);
  for (const para of ['teste', 'todos']) ({ definicao: d } = await definir('POST', `/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para }));
  return d;
};

describe('o documento', () => {
  const existe = { indicadores: { 'estoque.valor': { nome: 'Valor do estoque' } }, relatorios: { r1: { nome: 'Gastos' } } };
  const RELATORIO = { op: 'incluir_parte', parte: { tipo: 'relatorio', relatorio: 'r1' } };
  test('incluir, mudar, mover e tirar; a mesma coisa não entra duas vezes', () => {
    const doc = montar(painelVazio('Minha fazenda'), VALOR, RELATORIO, { op: 'incluir_parte', parte: { tipo: 'titulo', texto: 'Dinheiro' } }, { op: 'mover_parte', id: 'parte_3', para: 0 }, { op: 'mudar_parte', id: 'parte_2', parte: { largura: 'inteira', id: 'outra', tipo: 'titulo' } });
    assert.deepEqual(doc.partes, [{ id: 'parte_3', tipo: 'titulo', texto: 'Dinheiro' }, { id: 'parte_1', tipo: 'indicador', indicador: 'estoque.valor' }, { id: 'parte_2', tipo: 'relatorio', mostra: 'grafico', largura: 'inteira', relatorio: 'r1' }]);
    assert.deepEqual(conferirPainel(doc, { existe }).problemas, []);
    assert.equal(aplicarNoPainel(doc, [RELATORIO]).ok, false);
    assert.equal(aplicarNoPainel(doc, [{ op: 'incluir_parte', parte: { ...RELATORIO.parte, mostra: 'tabela' } }]).ok, true, 'o gráfico e a tabela do mesmo relatório podem ficar juntos');
    assert.deepEqual(montar(doc, { op: 'tirar_parte', id: 'parte_1' }).partes.map((p) => p.id), ['parte_3', 'parte_2']);
    assert.equal(aplicarNoPainel(doc, [{ op: 'mover_parte', id: 'parte_1', para: 3 }]).ok, false);
    assert.deepEqual(compararPaineis(doc, montar(doc, { op: 'definir_periodo', periodo: { tipo: 'mes_ate_hoje' } })).map((m) => m.mensagem), ['muda o período']);
  });
  test('o que impede: vazio, forma errada, o que saiu de uso e o que é só da pessoa num painel de todos', () => {
    const codigos = (doc, o) => conferirPainel(doc, { existe, ...o }).problemas.map((p) => p.codigo);
    assert.deepEqual(codigos(painelVazio('')), ['falta', 'falta']);
    assert.deepEqual(codigos({ ...painelVazio('x'), outra: 1, partes: [{ id: 'a', tipo: 'nada' }, VALOR.parte] }), ['formato', 'formato', 'formato']);
    assert.deepEqual(conferirPainel({ ...painelVazio('x'), outra: 1, partes: [{ id: 'a', tipo: 'nada' }, { id: 'b', ...VALOR.parte }] }, { existe, daTela: true }).problemas, [], 'o aplicativo antigo tolera o que ainda não conhece');
    const com = (parte) => montar(painelVazio('x'), { op: 'incluir_parte', parte });
    assert.deepEqual(codigos(com({ tipo: 'indicador', indicador: 'constructor' })), ['indicador_desconhecido']);
    assert.deepEqual(codigos(com({ tipo: 'relatorio', relatorio: 'saiu' })), ['relatorio_desconhecido']);
    assert.deepEqual([codigos(com({ tipo: 'relatorio', salvo: 'meu' })), codigos(com({ tipo: 'relatorio', salvo: 'meu' }), { paraTodos: true })], [[], ['so_da_pessoa']]);
    assert.deepEqual(codigos({ ...com(VALOR.parte), periodo: { tipo: 'mes_atual', campo: 'emissao' } }), ['formato']);
    assert.deepEqual(codigos({ ...com(VALOR.parte), periodo: { tipo: 'mes_atual', lixo: 1 } }), ['formato']);
    assert.deepEqual([false, true].map((paraTodos) => codigos(com({ tipo: 'indicador', indicador: 'proprio.s_1' }), { existe: { ...existe, indicadores: { 'proprio.s_1': { nome: 'Meu' } } }, paraTodos })), [[], ['so_da_pessoa']]);
    assert.deepEqual(codigos({ ...com(VALOR.parte), partes: Array.from({ length: 17 }, (_, i) => ({ id: `p${i}`, tipo: 'titulo', texto: 'a' })) }), ['formato']);
  });
});

describe('no banco', () => {
  before(async () => {
    app = await criarApp();
    await app.ready();
    await limparBanco();
    s = await montarAbastecimento(app);
    outro = await montarAbastecimento(app);
    process.env.MAK_STUDIO_LIGADO_PARA = '*';
  });
  after(async () => {
    if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
    await limparBanco();
    await app.close();
    await encerrar();
  });

  test('só para ela: guarda, muda, abre e exclui; nem outra pessoa nem os relatórios enxergam', async () => {
    const doc = montar(painelVazio(' Hoje '), VALOR);
    const criado = await ok(chamar('POST', '/plataforma/paineis/meus', { documento: doc }), 201);
    assert.deepEqual([criado.nome, criado.documento.partes.length], ['Hoje', 1]);
    assert.equal((await chamar('POST', '/plataforma/paineis/meus', { documento: doc })).status, 409, 'o nome já é de outro dela');
    assert.deepEqual((await listar()).meus.map((p) => p.id), [criado.id]);
    assert.deepEqual((await ok(chamar('GET', `/plataforma/relatorios?empresa_id=${s.e1.id}`))).meus, []);
    assert.equal((await chamar('GET', `/plataforma/relatorios/meus/${criado.id}`)).status, 404);
    const relatorio = await ok(chamar('POST', '/plataforma/relatorios/meus', { documento: { ...relatorioVazio('Estoque'), fonte: 'estoque.camadas', colunas: [{ id: 'q', campo: 'quantidade' }] } }), 201);
    for (const [metodo, corpo] of [['GET'], ['PUT', { documento: doc }], ['DELETE']]) assert.equal((await chamar(metodo, `/plataforma/paineis/meus/${relatorio.id}`, corpo)).status, 404, metodo);
    assert.deepEqual([(await listar(outro.token, outro.e1.id)).meus, (await chamar('GET', `/plataforma/paineis/meus/${criado.id}`, null, outro.token)).status], [[], 404]);
    const mudado = await ok(chamar('PUT', `/plataforma/paineis/meus/${criado.id}`, { documento: montar(criado.documento, { op: 'incluir_parte', parte: { tipo: 'relatorio', salvo: relatorio.id } }) }));
    assert.equal(mudado.documento.partes[1].salvo, relatorio.id);
    assert.equal((await chamar('POST', '/plataforma/paineis/meus', { documento: { ...doc, nome: 'x', partes: 'nada' } })).status, 400);
    await ok(chamar('DELETE', `/plataforma/paineis/meus/${criado.id}`), 204);
    assert.deepEqual((await listar()).meus, []);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: s.c, entidade: 'PainelSalvo' } }), 3);
  });

  test('para todos: publica como as outras definições, todos da fazenda abrem, e só quem monta vê o rascunho', async () => {
    const relatorio = await publicarTudo({ ...relatorioVazio('Estoque de todos'), fonte: 'estoque.camadas', grupos: [{ campo: 'produto' }, { campo: 'unidade' }], colunas: [{ id: 'saldo', conta: 'soma', campo: 'quantidade' }] });
    const doc = montar(painelVazio('Da fazenda'), VALOR, { op: 'incluir_parte', parte: { tipo: 'relatorio', relatorio: relatorio.id, mostra: 'tabela' } });
    const { definicao: rascunho } = await definir('POST', '/studio/definicoes', { documento: { ...doc, nome: 'Com o que não é de todos', partes: [{ id: 'a', tipo: 'relatorio', salvo: 'meu', mostra: 'grafico', largura: 'meia' }] } }, 201);
    const recusa = await chamar('POST', `/studio/definicoes/${rascunho.id}/publicar`, { operation_id: recibo(), versao: rascunho.versao, para: 'teste' });
    assert.equal(recusa.status, 400);
    assert.match(JSON.stringify(recusa.corpo), /só você abre/);
    const painel = await publicarTudo(doc);
    const { token } = await pessoaCom({ 'sup-estoque': ['visualizar'] });
    const dela = await listar(token);
    assert.deepEqual([dela.publicados.map((p) => [p.id, p.ambiente, p.documento.partes.length]), dela.montados, dela.pode], [[[painel.id, 'real', 2]], [], { ver: false, montar: false, publicar: false }]);
    assert.deepEqual((await listar()).montados.map((p) => p.nome).sort(), ['Com o que não é de todos', 'Da fazenda']);
    const semVer = await pessoaCom({ tarefas: ['visualizar'] });
    assert.deepEqual((await listar(semVer.token)).publicados, [], 'quem não abre nenhuma parte não vê nem o nome');
    assert.deepEqual([(await listar(outro.token, outro.e1.id)).publicados, (await chamar('GET', `/plataforma/paineis?empresa_id=${s.e1.id}`, null, outro.token)).status === 200], [[], false]);
    const { definicao: fora } = await definir('PUT', `/studio/definicoes/${painel.id}/situacao`, { versao: painel.versao, situacao: 'arquivado' });
    assert.deepEqual([(await listar(token)).publicados, (await ok(chamar('GET', `/plataforma/paineis/arquivados?empresa_id=${s.e1.id}`))).arquivados.map((p) => p.id)], [[], [fora.id]]);
  });

  test('com o módulo desligado para a pessoa, nada responde', async () => {
    process.env.MAK_STUDIO_LIGADO_PARA = '';
    try { assert.equal((await chamar('GET', `/plataforma/paineis?empresa_id=${s.e1.id}`)).status, 403); } finally { process.env.MAK_STUDIO_LIGADO_PARA = '*'; }
  });
});
