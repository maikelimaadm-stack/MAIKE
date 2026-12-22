/** D-PROD-753 — a parte `conversa` dos módulos de verdade, conferida contra o schema das rotas de verdade. Só leitura. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { Prisma } from '@prisma/client';

import { criarApp, encerrar } from './helpers.mjs';
import { descobrir, problemasDaConversa, resumoParaIA, semContrato } from '../../compartilhado/interacoes/index.js';
import { CATALOGO, montarCatalogo, operacaoPermitida } from '../src/catalogoSistema/catalogoSistema.js';
import { formatoDaRota } from '../src/modules/assistente/assistenteEnsaio.js';
import { OPERACOES_LANCAVEIS } from '../src/modules/assistente/assistenteLancamentos.js';

let app;
before(async () => { app = await criarApp(); await app.ready(); });
after(async () => { await app.close(); await encerrar(); });
const schemaDe = (op) => formatoDaRota(op.rota.metodo, op.rota.url)?.body ?? null;

/** Operações que gravam e, por decisão, ainda não se fazem pela conversa. Tirar daqui = declarar o contrato no módulo. */
const FORA_DE_PROPOSITO = [];

test('todo módulo declara a conversa, sem problema diante das rotas reais', () => {
  assert.deepEqual(CATALOGO.modulos.filter((m) => !m.conversa).map((m) => m.id), []);
  assert.deepEqual(CATALOGO.modulos.flatMap((m) => problemasDaConversa(m, schemaDe)), []);
});

test('operação que grava sem contrato aparece aqui pelo nome', () => {
  assert.deepEqual(semContrato(CATALOGO.modulos), FORA_DE_PROPOSITO);
  for (const id of semContrato(CATALOGO.modulos)) assert.ok(!OPERACOES_LANCAVEIS.includes(id), id);
});

test('as capacidades saem do catálogo: quem não pode, não vê; quem pode, vê os campos da rota', () => {
  const ninguem = descobrir({ modulos: CATALOGO.modulos, schemaDe, permitida: (op) => operacaoPermitida(null, op) });
  assert.deepEqual(ninguem, []);
  const todas = descobrir({ modulos: CATALOGO.modulos, schemaDe, permitida: () => true });
  const entrada = todas.find((c) => c.operacao === 'estoque.entrada.confirmar');
  assert.equal(entrada.pronta, true);
  assert.ok(entrada.campos.find((c) => c.id === 'itens').campos.some((c) => c.id === 'lote_fabricante'));
  assert.ok(!entrada.campos.some((c) => ['empresa_id', 'operation_id'].includes(c.id)));
  // Tipo sai do pattern da rota, sem declarar: dinheiro, data, cadastro e o grupo "valor OU percentual".
  const tipos = Object.fromEntries(entrada.campos.map((c) => [c.id, c.tipo]));
  assert.deepEqual([tipos.data_entrada, tipos.fornecedor_id, tipos.itens, tipos.desconto_geral, tipos.observacao], ['data', 'registro', 'tabela', 'grupo', 'texto']);
  assert.deepEqual(entrada.campos.find((c) => c.id === 'itens').campos.filter((c) => ['quantidade', 'custo_unitario'].includes(c.id)).map((c) => c.tipo), ['decimal', 'decimal']);
  assert.deepEqual(entrada.campos.find((c) => c.id === 'desconto_geral').campos.map((c) => [c.id, c.opcoes ?? null]), [['tipo', ['VALOR', 'PERCENTUAL']], ['valor', null], ['percentual', null]]);
  assert.deepEqual(entrada.documentos.map((d) => d.tipo), ['nota_fiscal']);
  assert.match(resumoParaIA(todas), /Abastecimento \(pede confirmação\)/);
});

test('leitor de cadastro declarado por módulo: forma conferida', () => {
  const base = structuredClone(CATALOGO.modulos.find((m) => m.id === 'abastecimento'));
  const com = (leitor) => { const m = structuredClone(base); m.cadastros[0].leitor = leitor; return () => montarCatalogo([m]); };
  assert.doesNotThrow(com({ campo: 'pivo_id', modelo: 'pivo', nome: 'nome', por_empresa: true }));
  for (const ruim of [{}, { campo: 'pivo', modelo: 'pivo', nome: 'nome', por_empresa: true }, { campo: 'pivo_id', modelo: '$queryRaw', nome: 'nome', por_empresa: true }, { campo: 'pivo_id', modelo: 'pivo', nome: 'nome' }]) assert.throws(com(ruim), /leitor inválido/);
});

test('o que se procura pelo papel existe no banco, e a reserva de um documento aponta uma operação de verdade', () => {
  const modelos = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name[0].toLowerCase() + m.name.slice(1), new Set(m.fields.map((f) => f.name))]));
  const leitores = [...CATALOGO.cadastros, ...CATALOGO.modulos.flatMap((m) => m.conversa?.procuras ?? [])].filter((c) => c.leitor).map((c) => c.leitor);
  assert.ok(leitores.length >= 2);
  for (const l of leitores) for (const c of [l.nome, ...(l.outros_nomes ?? []), ...(l.codigos ?? []), ...(l.ativo ? [l.ativo] : []), ...(l.por_empresa ? ['empresa_id'] : [])]) assert.ok(modelos.get(l.modelo)?.has(c), `${l.modelo}.${c}`);
  const operacoes = new Set(CATALOGO.operacoes.map((o) => o.id));
  for (const m of CATALOGO.modulos) for (const d of Object.values(m.conversa?.operacoes ?? {})) for (const doc of d.documentos ?? []) if (doc.reserva_de) assert.ok(operacoes.has(doc.reserva_de), doc.reserva_de);
});
