/**
 * D-PROD-622 — MAK IA, etapa 6: o resumo da fazenda pronto. Só unidade, sem banco (as ferramentas são falsas).
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { limparResumosGuardados, montarResumoDaFazenda, resumoDaFazenda, TTL_RESUMO_MS } from '../src/modules/assistente/assistenteResumo.js';
import { TIPOS_COM_RESUMO, tipoDoPedido } from '../src/modules/assistente/assistenteService.js';

const respostas = {
  resumo_rebanho: { cabecas: 1200, grupos: 14, peso_medio_kg: 352.4, por_categoria: { GARROTE: 700, BEZERRO: 300, VACA: 200 } },
  listar_pastos: {
    total: 3,
    pastos: [
      { nome: 'PASTO 1', forragem: { situacao: 'Rapado' } },
      { nome: 'PASTO 2', forragem: { situacao: 'Pronto (estimado)' } },
      { nome: 'PASTO <3>', forragem: { situacao: 'Em pastejo' } },
    ],
  },
  consultar_sistema: { items: [{ produto_nome: 'SAL MINERAL', local_nome: 'GALPÃO', saldo: '12', unidade: 'SC', ponto_reposicao: '20', pede_reposicao: true }, { produto_nome: 'URÉIA', pede_reposicao: false }] },
  avisos_recentes: { avisos: [{ titulo: 'Saída de estoque' }] },
};

const falso = (/** @type {Record<string, any>} */ r, /** @type {string[]} */ chamadas = []) => async (/** @type {string} */ nome) => {
  chamadas.push(nome);
  if (r[nome] instanceof Error) throw r[nome];
  return r[nome];
};

describe('resumo da fazenda pronto (D-PROD-622)', () => {
  beforeEach(() => limparResumosGuardados());

  test('junta rebanho, pastos, reposição e avisos num bloco só, sem marcação vinda dos nomes', async () => {
    const texto = await montarResumoDaFazenda(falso(respostas), '2027-06-15');
    assert.match(texto, /^<resumo_da_fazenda data="2027-06-15">\n/);
    assert.match(texto, /Rebanho: 1\.200 cabeças em 14 grupos, peso médio 352,4 kg\. Por categoria: GARROTE 700; BEZERRO 300; VACA 200\./);
    assert.match(texto, /Pastos: 3 ativos \(Rapado 1: PASTO 1; Pronto 1: PASTO 2; Em pastejo 1\)\./);
    assert.match(texto, /Reposição: 1 pedindo: SAL MINERAL em GALPÃO \(saldo 12 SC, ponto 20\)\./);
    assert.match(texto, /Avisos das automações \(mais novos\): Saída de estoque\./);
    assert.doesNotMatch(texto, /<3>/);
  });

  test('consulta recusada (sem permissão) ou lenta fica fora; nada respondido = texto vazio', async () => {
    const semEstoque = await montarResumoDaFazenda(falso({ ...respostas, consultar_sistema: new Error('sem permissão') }), '2027-06-15');
    assert.doesNotMatch(semEstoque, /Reposição/);
    assert.match(semEstoque, /Rebanho/);
    const lenta = await montarResumoDaFazenda(async (n) => (n === 'listar_pastos' ? new Promise((ok) => setTimeout(() => ok(respostas.listar_pastos), 200)) : respostas[n]), '2027-06-15', 50);
    assert.doesNotMatch(lenta, /Pastos/);
    assert.equal(await montarResumoDaFazenda(async () => { throw new Error('x'); }, '2027-06-15'), '');
  });

  test('guarda por pessoa e fazenda por poucos minutos; testes com IA falsa montam sempre', async () => {
    const chamadas = [];
    const ex = falso(respostas, chamadas);
    await resumoDaFazenda({ chave: 'c|u|e', executar: ex, hoje: '2027-06-15', agora: 1000 });
    await resumoDaFazenda({ chave: 'c|u|e', executar: ex, hoje: '2027-06-15', agora: 1000 + TTL_RESUMO_MS - 1 });
    assert.equal(chamadas.length, 4);
    await resumoDaFazenda({ chave: 'c|u|e', executar: ex, hoje: '2027-06-15', agora: 1000 + TTL_RESUMO_MS });
    assert.equal(chamadas.length, 8);
    await resumoDaFazenda({ chave: 'c|outra|e', executar: ex, hoje: '2027-06-15', agora: 1000 + TTL_RESUMO_MS });
    assert.equal(chamadas.length, 12);
    await resumoDaFazenda({ chave: 'c|u|e', executar: ex, hoje: '2027-06-15', agora: 1000 + TTL_RESUMO_MS, guardar: false });
    assert.equal(chamadas.length, 16);
  });

  test('vai no cumprimento e na consulta; não vai no lançamento', () => {
    assert.ok(TIPOS_COM_RESUMO.has(tipoDoPedido({ pergunta: 'bom dia' })));
    assert.ok(TIPOS_COM_RESUMO.has(tipoDoPedido({ pergunta: 'quantas cabeças tem?' })));
    assert.ok(!TIPOS_COM_RESUMO.has(tipoDoPedido({ pergunta: 'transfere 20 bezerros do pasto 1 para o 2' })));
  });
});
