/**
 * D-PROD-775 — um registro do MAK Studio confirmado deixa uma saída de estoque pronta, e só a confirmação de uma pessoa a
 * grava, pela rota real e contra PostgreSQL. Com a chave vazia, tudo continua simulado.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';

const CHAVE_EFEITOS = 'MAK_STUDIO_EFEITOS_LIGADOS';
let app; let A; let chamar; let criar; let publicar; let modulo; let produto; let deposito;

const documento = (liga = {}, extra = {}) => ({
  formato: 1, tipo: 'modulo', nome: 'Uso de insumo', nome_plural: 'Usos de insumo', categoria: 'operacao', titulo: ['c_obs'], grupos_acesso: [{ id: 'g_qtd', nome: 'Quantidades' }],
  campos: [
    { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true },
    { id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true },
    { id: 'c_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito', obrigatorio: true },
    { id: 'c_peso', tipo: 'peso', unidade: 'kg', rotulo: 'Quanto usou', obrigatorio: true, grupo_acesso: 'g_qtd' },
    { id: 'c_obs', tipo: 'texto_curto', rotulo: 'Onde' },
  ],
  fluxo: { confirmacao: true },
  integracoes: [{ id: 'i_saida', tipo: 'estoque.saida', liga: { produto: { campo: 'c_produto' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_peso' }, data: { campo: 'c_data' }, ...liga } }],
  ...extra,
});
const paraTodos = async (doc) => certo(await publicar(A.admin, certo(await publicar(A.admin, await criar(A.admin, { documento: doc }))).definicao, 'todos')).definicao;
const comando = (token, corpo) => chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: modulo.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', ...corpo });
const lancar = async (peso = '10', o = {}) => {
  const r = await comando(A.admin, { registro_id: randomUUID(), acao: 'criar', valores: { c_data: '2026-12-20', c_produto: { id: produto.id }, c_deposito: { id: deposito.id }, c_peso: peso }, ...o });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo.registro;
};
const agir = (registro, acao, o = {}, token = A.admin) => comando(token, { registro_id: registro.id, versao_registro: registro.versao, acao, ...o });
const confirmado = async (peso, o = {}) => { const r = await agir(await lancar(peso, o), 'confirmar', o); assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo.registro; };
const propostas = async (token = A.admin, de = '') => certo(await chamar(token, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}${de}`)).propostas;
const decidir = (p, como, token = A.admin) => chamar(token, 'POST', `/plataforma/propostas/${p.id}/${como}`, { empresa_id: A.empresa.id });
const estado = async (r) => certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}?modulo_id=${modulo.id}&empresa_id=${A.empresa.id}&ambiente=real`)).efeitos.map((e) => [e.modo, e.estado]);
const saidas = () => prisma().saidaEstoque.findMany({ where: { cliente_id: A.c }, include: { itens: true, motivo: true }, orderBy: { createdAt: 'asc' } });
const saldo = async () => Number((await prisma().produto.findUnique({ where: { id: produto.id }, select: { estoque_atual: true } })).estoque_atual);

before(async () => {
  process.env[CHAVE] = '*';
  process.env[CHAVE_EFEITOS] = 'estoque.saida';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  ({ chamar, criar, publicar } = cenarioDoStudio(app));
  A = await cenarioDoStudio(app).montar();
  const base = { cliente_id: A.c };
  produto = await prisma().produto.create({ data: { ...base, empresa_id: A.empresa.id, numero_produto: 'P-1', nome_produto: 'Sal mineral', unidade_principal_estoque: 'KG' } });
  deposito = await prisma().localEstoque.create({ data: { ...base, numero_local: '9001', nome: 'Galpão' } });
  const compra = certo(await chamar(A.admin, 'GET', '/estoque/motivos-entrada')).items.find((m) => m.nome === 'Compra').id;
  await chamar(A.admin, 'PUT', '/perfis-financeiros-empresa', { empresa_id: A.empresa.id, pais: 'BR', moeda: 'BRL', locale: 'pt-BR' });
  const entrada = await chamar(A.admin, 'POST', '/estoque/entradas', { empresa_id: A.empresa.id, operation_id: op(), motivo_id: compra, data_entrada: '2026-12-01', itens: [{ produto_id: produto.id, local_estoque_id: deposito.id, unidade: 'KG', quantidade: '100', custo_unitario: '3' }] });
  assert.equal(entrada.status, 201, JSON.stringify(entrada.corpo));
  modulo = await paraTodos(documento());
});
beforeEach(async () => { process.env[CHAVE_EFEITOS] = 'estoque.saida'; await prisma().propostaAutomacao.deleteMany({ where: { cliente_id: A.c } }); });
after(async () => {
  delete process.env[CHAVE];
  delete process.env[CHAVE_EFEITOS];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('com o destino ligado', () => {
  test('confirmar o registro não mexe no estoque; confirmar o lançamento pronto grava uma saída só, pela rota do Estoque', async () => {
    const antes = await saldo();
    const r = await confirmado('10');
    assert.deepEqual([await saldo(), (await saidas()).length, await estado(r)], [antes, 0, [['proposta', 'proposto']]]);
    const [p, ...mais] = await propostas();
    assert.deepEqual(certo(await chamar(A.admin, 'GET', `/studio/definicoes/${modulo.id}`)).efeitos_ligados, ['estoque.saida']);
    assert.deepEqual([mais, p.titulo, p.operacao, p.automacao_id, p.corpo.itens[0].quantidade, p.corpo.itens[0].unidade, p.corpo.data_saida], [[], `Uso de insumo nº ${r.numero}`, 'estoque.saida.confirmar', null, '10', 'KG', '2026-12-20']);
    assert.ok(p.linhas.some((l) => /Sal mineral/.test(JSON.stringify(l))), 'quem confere lê o nome do produto');
    const [um, dois] = await Promise.all([decidir(p, 'confirmar'), decidir(p, 'confirmar')]);
    assert.deepEqual([um.status, dois.status].sort(), [200, 409], 'dois toques gravam uma vez');
    const [s, ...outras] = await saidas();
    assert.deepEqual([outras, s.motivo.nome, s.observacao, Number(s.itens[0].quantidade), await saldo(), await estado(r)], [[], 'Consumo interno', p.titulo, 10, antes - 10, [['proposta', 'lancado']]]);

    // Com a saída no Estoque, cancelar aqui é recusado; excluída lá, passa.
    const vivo = (await agir(r, 'cancelar', { motivo: 'engano' }));
    recusou(vivo, 409, 'efeito_lancado');
    assert.match(vivo.corpo.message, new RegExp(s.numero));
    const fora = await chamar(A.admin, 'POST', `/estoque/saidas/${s.id}/excluir`, { empresa_id: A.empresa.id, versao: s.versao, motivo: 'engano', operation_id: op() });
    assert.ok(fora.status < 300, JSON.stringify(fora.corpo));
    assert.equal((await agir(r, 'cancelar', { motivo: 'engano' })).corpo.registro.situacao, 'cancelado');
    assert.deepEqual([await saldo(), await estado(r)], [antes, [['proposta', 'desfeito']]]);
  });

  test('cancelar o registro tira o lançamento da lista; recusar não grava nada', async () => {
    const r = await confirmado('5');
    const [p] = await propostas();
    assert.equal((await agir(r, 'cancelar', { motivo: 'engano' })).status, 200);
    assert.deepEqual([await propostas(), await estado(r)], [[], [['proposta', 'desfeito']]]);
    assert.equal((await decidir(p, 'confirmar')).status, 409);
    const outro = await confirmado('6');
    const [q] = await propostas();
    certo(await decidir(q, 'recusar'));
    assert.deepEqual([await estado(outro), await propostas()], [[['proposta', 'recusado']], []]);
  });

  test('o estoque não tem: a rota recusa, o motivo volta e o lançamento continua esperando', async () => {
    const quantas = (await saidas()).length;
    await confirmado('9999');
    const [p] = await propostas();
    const r = certo(await decidir(p, 'confirmar'));
    assert.deepEqual([r.confirmada, typeof r.motivo, (await propostas()).length, (await saidas()).length], [false, 'string', 1, quantas]);
  });

  test('só decide quem dá saída no Estoque e vê os campos do registro', async () => {
    await confirmado('1');
    const [p] = await propostas();
    const estoque = { modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, saida: true };
    const semEstoque = await A.pessoa([linha(`studio:${modulo.id}`, ['visualizar'], { grupos: { g_qtd: 'ver' } })]);
    const semModulo = await A.pessoa([estoque]);
    const comTudo = await A.pessoa([estoque, linha(`studio:${modulo.id}`, ['visualizar'], { grupos: { g_qtd: 'ver' } })]);
    assert.deepEqual((await propostas(comTudo.token)).map((x) => x.id), [p.id]);
    for (const x of [semEstoque, semModulo]) {
      assert.deepEqual(await propostas(x.token), []);
      assert.equal((await decidir(p, 'confirmar', x.token)).status, 404);
    }
  });

  test('quem não vê o campo da condição não vê a proposta, que diria que ela valeu', async () => {
    const guardado = modulo;
    const doc = documento({}, { nome: 'Uso com condição', nome_plural: 'Usos com condição', grupos_acesso: [{ id: 'g_qtd', nome: 'Quantidades' }, { id: 'g_sigilo', nome: 'Sigilo' }] });
    doc.campos.push({ id: 'c_sigilo', tipo: 'sim_nao', rotulo: 'Sob investigação', grupo_acesso: 'g_sigilo' });
    doc.integracoes[0].quando = { campo: 'c_sigilo', op: 'igual', valor: true };
    modulo = await paraTodos(doc);
    const r = certo(await comando(A.admin, { registro_id: randomUUID(), acao: 'criar', valores: { c_data: '2026-12-20', c_produto: { id: produto.id }, c_deposito: { id: deposito.id }, c_peso: '1', c_sigilo: true } }).then((x) => ({ ...x, status: x.status === 201 ? 200 : x.status }))).registro;
    assert.equal((await agir(r, 'confirmar')).status, 200);
    const estoque = { modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, saida: true };
    const pessoa = (grupos) => A.pessoa([estoque, linha(`studio:${modulo.id}`, ['visualizar'], { grupos })]);
    assert.deepEqual(await propostas((await pessoa({ g_qtd: 'ver' })).token), []);
    assert.equal((await propostas((await pessoa({ g_qtd: 'ver', g_sigilo: 'ver' })).token)).length, 1);
    modulo = guardado;
  });

  test('com muitos esperando, os de um registro ou módulo não somem atrás dos outros', async () => {
    const antigo = await confirmado('1');
    const molde = await prisma().propostaAutomacao.findFirst({ where: { origem: antigo.id }, omit: { id: true, createdAt: true, updatedAt: true } });
    await prisma().propostaAutomacao.createMany({ data: Array.from({ length: 60 }, (_, i) => ({ ...molde, chave: `outra-${i}`, origem: `outro-${i}`, fonte: 'studio.outro', campos: [], createdAt: new Date(Date.now() + 1000 + i) })) });
    assert.deepEqual((await propostas(A.admin, `&registro_id=${antigo.id}`)).map((p) => p.titulo), [`Uso de insumo nº ${antigo.numero}`]);
    assert.equal((await propostas(A.admin, `&modulo_id=${modulo.id}`)).length, 1);
  });

  test('registro de teste é sempre simulado', async () => {
    const r = await agir(await lancar('3', { ambiente: 'teste' }), 'confirmar', { ambiente: 'teste' });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    assert.deepEqual(await propostas(), []);
  });

  test('motivo que o Estoque não tem: o registro não confirma e diz o que falta', async () => {
    const guardado = modulo;
    modulo = await paraTodos(documento({ motivo: { fixo: 'Aplicação no pasto' } }, { nome: 'Outro uso', nome_plural: 'Outros usos' }));
    const r = await lancar('1');
    recusou(await agir(r, 'confirmar'), 409, 'efeito_sem_motivo');
    certo({ status: (await chamar(A.admin, 'POST', '/estoque/motivos-saida', { nome: 'Aplicação no pasto' })).status === 201 ? 200 : 0, corpo: {} });
    assert.equal((await agir(r, 'confirmar')).status, 200);
    modulo = guardado;
  });
});

describe('desligado, como nasce', () => {
  test('o registro confirma, o efeito fica simulado, e um módulo assim não publica para todos', async () => {
    delete process.env[CHAVE_EFEITOS];
    const r = await confirmado('2');
    assert.deepEqual([await estado(r), await propostas()], [[['simulado', 'simulado']], []]);
    const d = certo(await publicar(A.admin, await criar(A.admin, { documento: documento({}, { nome: 'Terceiro uso', nome_plural: 'Terceiros usos' }) }))).definicao;
    recusou(await publicar(A.admin, d, 'todos'), 400, 'integracao_so_simulada');
  });
  test('ligar um destino que não sabe fazer continua simulado', async () => {
    process.env[CHAVE_EFEITOS] = 'financeiro.receita';
    assert.deepEqual(await estado(await confirmado('2')), [['simulado', 'simulado']]);
  });
});
