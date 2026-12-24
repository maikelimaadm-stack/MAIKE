/** D-PROD-847 — importar o estoque inicial: as linhas do mesmo produto entram juntas, pela entrada de estoque de verdade. */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { construirApp } from '../src/app.js';
import { DESTINOS_PREPARADOS } from '../src/plataforma/importador/destinosPreparados.js';
import { ABERTAS_POR_CADASTRO, DIAS_ABERTA, criarImportador } from '../src/plataforma/importador/importador.js';
import { RESERVA_DA_COTA, SIMULACAO_VALE_MS, criarGravacao } from '../src/plataforma/importador/gravar.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';
import { montarTenant, prisma } from './gestaoP3Cenario.mjs';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { comPapelNaoDono } from './papelNaoDono.mjs';
import { montarXlsx } from './planilhasDeTeste.mjs';

let app;
let s;
let outro;
const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;
const base = '/plataforma/importacoes';

const chamar = async (method, url, payload, token = s.token) => {
  const r = await app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, corpo: r.body ? r.json() : null };
};
const ok = async (p, status = 200) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
/** @param {Promise<any>} p @param {number} status @param {string} [motivo] */
const recusado = async (p, status, motivo) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.corpo)); if (motivo) assert.equal(r.corpo.details?.motivo, motivo, JSON.stringify(r.corpo)); return r.corpo; };
const corpoDoEnvio = (conteudo, { destino = 'produtos', nome = 'lista.csv', empresa = s.e1.id, ...extra } = {}) => ({ empresa_id: empresa, operation_id: `op-${randomUUID()}`, destino, nome, conteudo: Buffer.from(conteudo).toString('base64'), ...extra });
const enviar = (conteudo, o = {}, token = s.token) => ok(chamar('POST', base, corpoDoEnvio(conteudo, o), token), 201);
/** O que a tela faz: aceita a sugestão, com os acertos dados. */
const aceitar = (sugestao, { extra = [], ...o } = {}) => ({
  aba: sugestao.aba, cabecalho: sugestao.cabecalho,
  colunas: [...sugestao.colunas.filter((c) => c.sugestao.campo && !extra.some((e) => e.coluna === c.coluna)).map((c) => ({ coluna: c.coluna, campo: c.sugestao.campo })), ...extra], ...o,
});
const corresponder = (id, mapa, { empresa = s.e1.id, token = s.token } = {}) => chamar('PUT', `${base}/${id}/correspondencia`, { empresa_id: empresa, ...mapa }, token);
const simular = (id, { empresa = s.e1.id, token = s.token } = {}) => chamar('POST', `${base}/${id}/simular`, { empresa_id: empresa }, token);
const gravar = (id, simulacao, { empresa = s.e1.id, token = s.token, limite } = {}) => chamar('POST', `${base}/${id}/gravar`, { empresa_id: empresa, simulacao, confirmo: true, ...(limite ? { limite } : {}) }, token);
const linhas = async (id, q = '') => (await ok(chamar('GET', `${base}/${id}/linhas?empresa_id=${s.e1.id}${q}`))).linhas;
/** Do arquivo à simulação. */
const ateSimular = async (conteudo, o = {}, mapa = {}) => {
  const { importacao, sugestao } = await enviar(conteudo, o);
  const c = await ok(corresponder(importacao.id, aceitar(sugestao, mapa)));
  assert.ok(c.ok, JSON.stringify(c.problemas));
  const { importacao: i } = await ok(simular(importacao.id));
  return { id: importacao.id, digest: i.simulacao.digest, importacao: i, sugestao };
};
const produtosCom = (nome) => prisma().produto.findMany({ where: { cliente_id: s.c, nome_produto: nome } });
const nomeNovo = (p) => `${p} ${randomUUID().slice(0, 8)}`.toUpperCase();
const pessoaDeProdutos = (acoes = {}) => s.conta({ modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ tela_id: 'sup-produtos', visualizar: true, novo: true, salvar: true, ...acoes }] });

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  s = await montarTenant(app);
  outro = await montarTenant(app);
  // O cenário numera os cadastros à mão; longe da sequência, que aqui anda de verdade.
  await prisma().$executeRaw`UPDATE "Produto" SET numero_produto = 'T' || numero_produto`;
  await prisma().$executeRaw`UPDATE "Fornecedor" SET numero_cadastro = 'T' || numero_cadastro`;
  await prisma().unidadeMedida.create({ data: { cliente_id: s.c, numero_unidade: '1', sigla: 'SC', descricao: 'SACA' } });
  await prisma().categoria.create({ data: { cliente_id: s.c, numero_categoria: '1', nome: 'Nutrição' } });
  await prisma().marca.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_marca: '1', nome: 'MARCA TESTE' } });
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
});
after(async () => {
  if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
  await limparBanco();
  await app.close();
  await encerrar();
});
beforeEach(async () => { await prisma().importacaoLinha.deleteMany(); await prisma().importacao.deleteMany(); await prisma().modeloDeImportacao.deleteMany(); });

/** Cada teste com os seus produtos e depósitos. */
const cenario = async (extras = {}) => {
  const q = randomUUID().slice(0, 6).toUpperCase();
  const deposito = async (nome) => prisma().localEstoque.create({ data: { cliente_id: s.c, numero_local: randomUUID().slice(0, 12), nome: `${nome} ${q}`, ativo: true } });
  const produto = async (nome, dados = {}) => prisma().produto.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_produto: randomUUID().slice(0, 12), nome_produto: `${nome} ${q}`, unidade_medida: 'KG', unidade_principal_estoque: 'KG', ativo: true, ...dados } });
  return { q, galpao: await deposito('GALPAO'), sala: await deposito('SALA'), sal: await produto('SAL'), oleo: await produto('OLEO', { unidade_medida: 'L', unidade_principal_estoque: 'L' }), vacina: await produto('VACINA', { controla_lote: true, controla_validade: true }), ...extras };
};
const destino = { destino: 'estoque_inicial' };
const entradasDe = (produtoId) => prisma().entradaEstoque.findMany({ where: { cliente_id: s.c, itens: { some: { produto_id: produtoId } } }, include: { itens: { orderBy: { ordem: 'asc' } } } });
const resumo = async (id) => (await linhas(id)).map((l) => [l.numero, l.situacao, l.motivos[0]?.codigo ?? null]);

describe('estoque inicial pela planilha (D-PROD-847)', () => {
  test('as linhas do mesmo produto entram numa entrada só, com custo escrito ou tirado do total; zero não lança', async () => {
    const x = await cenario();
    const texto = `Material;Local;Saldo;Un;Custo médio;Valor em estoque;Lote;Validade;Categoria
SAL ${x.q};GALPAO ${x.q};1.000,5;KG;2,50;;;;Nutrição
sal ${x.q};sala ${x.q};200;;;501,00;;;
OLEO ${x.q};SALA ${x.q};20;L;0;;;;
VACINA ${x.q};SALA ${x.q};10;KG;3;;L-01;31/12/2030;
OLEO ${x.q};GALPAO ${x.q};0;L;8;;;;
Total;;1.230,5;;;;;;`;
    const { id, digest, importacao } = await ateSimular(texto, destino);
    assert.deepEqual(await resumo(id), [[2, 'PRONTA', null], [3, 'PRONTA', null], [4, 'PRONTA', null], [5, 'PRONTA', null], [6, 'PULADA', 'NADA_A_LANCAR'], [7, 'PULADA', 'LINHA_DE_TOTAL']], JSON.stringify(await linhas(id)));
    assert.equal(importacao.simulacao.ensaio.recusadas, 0, JSON.stringify(await linhas(id)));
    assert.equal((await entradasDe(x.sal.id)).length, 0, 'conferir não lança');
    const g = await ok(gravar(id, digest));
    assert.deepEqual([g.gravadas, g.recusadas, g.terminou], [4, 0, true], JSON.stringify(g));
    const [sal, ...outras] = await entradasDe(x.sal.id);
    assert.equal(outras.length, 0);
    assert.deepEqual([sal.motivo, sal.status, sal.itens.map((i) => [i.local_estoque_id, String(i.quantidade), String(i.custo_unitario)])], ['SALDO_IMPLANTACAO', 'CONFIRMADA', [[x.galpao.id, '1000.5', '2.5'], [x.sala.id, '200', '2.505']]]);
    assert.equal(String((await prisma().produto.findUnique({ where: { id: x.sal.id } })).estoque_atual), '1200.5');
    const [vacina] = await entradasDe(x.vacina.id);
    assert.deepEqual([vacina.itens[0].lote_fabricante, vacina.itens[0].data_validade.toISOString().slice(0, 10)], ['L-01', '2030-12-31']);
    assert.equal((await entradasDe(x.oleo.id))[0].itens[0].custo_zero, true);
    const gravadas = await linhas(id, '&situacao=GRAVADA');
    assert.deepEqual(gravadas.slice(0, 2).map((l) => l.registro_id), [sal.id, sal.id], 'as duas linhas apontam para a mesma entrada');

    // De novo: quem já tem estoque não recebe saldo inicial outra vez.
    const { id: outra } = await ateSimular(`Produto;Depósito;Quantidade;Custo\nSAL ${x.q};SALA ${x.q};5;1`, destino);
    const [l] = await linhas(outra);
    assert.deepEqual([l.situacao, l.motivos[0].mensagem], ['DUPLICADA', 'este produto já tem estoque lançado; corrija pela entrada ou pela contagem']);
  });

  test('uma linha errada segura as outras do mesmo produto, e só elas', async () => {
    const x = await cenario();
    const { id, digest } = await ateSimular(`Produto;Depósito;Quantidade;Unidade;Custo unitário;Lote;Data
SAL ${x.q};GALPAO ${x.q};10;KG;1;;
SAL ${x.q};NAO EXISTE;5;KG;1;;
OLEO ${x.q};SALA ${x.q};3;L;7;;
OLEO ${x.q};SALA ${x.q};3;L;7;;
VACINA ${x.q};SALA ${x.q};3;KG;7;;`, destino);
    assert.deepEqual(await resumo(id), [[2, 'ERRO', 'GRUPO_COM_ERRO'], [3, 'ERRO', 'NAO_CADASTRADO'], [4, 'PRONTA', null], [5, 'DUPLICADA', 'REPETIDA_NO_ARQUIVO'], [6, 'ERRO', 'NAO_ACEITO']]);
    assert.equal((await linhas(id))[0].motivos[0].mensagem, 'a linha 3, do mesmo produto, tem erro, e elas entram juntas');
    const g = await ok(gravar(id, digest));
    assert.deepEqual([g.gravadas, g.terminou], [1, true]);
    assert.equal((await entradasDe(x.sal.id)).length, 0);
  });

  test('o grupo nunca se parte entre duas chamadas, e a queda antes de marcar não lança duas vezes', async () => {
    const x = await cenario();
    const texto = `Produto;Depósito;Quantidade;Custo\nOLEO ${x.q};GALPAO ${x.q};1;1\nSAL ${x.q};GALPAO ${x.q};1;1\nOLEO ${x.q};SALA ${x.q};2;1\nSAL ${x.q};SALA ${x.q};2;1`;
    const { id, digest } = await ateSimular(texto, destino);
    const um = await ok(gravar(id, digest, { limite: 1 }));
    assert.deepEqual([um.gravadas, um.terminou], [2, false], 'as duas do óleo');
    // O servidor caiu entre lançar e marcar: a entrada existe, e as linhas continuam prontas.
    const doOleo = await prisma().importacaoLinha.findMany({ where: { importacao_id: id, situacao: 'GRAVADA' } });
    await prisma().importacaoLinha.updateMany({ where: { id: { in: doOleo.map((l) => l.id) } }, data: { situacao: 'PRONTA', registro_id: null, gravada_em: null } });
    const dois = await ok(gravar(id, digest));
    assert.deepEqual([dois.gravadas + dois.repetidas, dois.terminou], [4, true], JSON.stringify(dois));
    assert.equal((await entradasDe(x.oleo.id)).length, 1);
    assert.equal(String((await prisma().produto.findUnique({ where: { id: x.oleo.id } })).estoque_atual), '3');
  });

  test('quem não lança entrada de estoque não vê este destino', async () => {
    const p = await pessoaDeProdutos();
    const { destinos } = await ok(chamar('GET', `${base}/destinos?empresa_id=${s.e1.id}`, null, p.token ?? p));
    assert.ok(!destinos.some((d) => d.id === 'estoque_inicial'));
  });
});
