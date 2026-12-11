/**
 * Sincronização C (PR3) — `versao_esperada` no PATCH dos documentos JSON e no do Fornecedor, e o recibo da leitura de
 * cocho marcado como EXCLUIDO na exclusão. Avaliação PURA (sem banco): a conferência com um `tx` de mentira e o
 * registro da regra em cada serviço. A conferência em si (`exigirVersaoEsperada`) é a mesma das entidades com colunas,
 * já provada com PostgreSQL real em `versaoDoRegistro*.test.mjs`.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { Prisma } from '@prisma/client';

import { conferirVersaoDoDocumento, travarDocumento } from '../src/shared/jsonDocument/versaoDoDocumento.js';
import { AppError } from '../src/shared/errors/AppError.js';

const ATUALIZADO_EM = new Date('2026-12-10T12:00:00.000Z');

/** `tx` que só responde a auditoria (quem alterou) e guarda o SQL cru pedido. */
const txDeMentira = () => {
  const sql = [];
  return {
    sql,
    $queryRaw: async (partes, ...valores) => {
      const consulta = Prisma.sql(partes, ...valores);
      sql.push({ texto: consulta.sql, valores: consulta.values });
      return [];
    },
    auditLog: { findFirst: async () => ({ usuario_id: 'u-web', createdAt: ATUALIZADO_EM }) },
    usuario: { findFirst: async () => ({ nome: 'Pessoa do escritório', login: 'escritorio' }) },
  };
};

const existente = {
  id: 'doc-1',
  empresa_id: 'emp-1',
  dados: { observacao: 'feita no site', dose_ml: 10 },
  updatedAt: ATUALIZADO_EM,
};

describe('conferirVersaoDoDocumento', () => {
  test('sem versao_esperada: grava como antes e devolve o corpo intacto', async () => {
    const resto = await conferirVersaoDoDocumento(txDeMentira(), {
      clienteId: 'cli-1', entidade: 'EventoSanitario', existente, entrada: { observacao: 'nova' }, rotulo: 'o evento sanitário',
    });
    assert.deepEqual(resto, { observacao: 'nova' });
  });

  test('versão igual à do documento: passa e a versao_esperada sai do corpo (nunca entra no JSON)', async () => {
    const resto = await conferirVersaoDoDocumento(txDeMentira(), {
      clienteId: 'cli-1', entidade: 'EventoSanitario', existente,
      entrada: { observacao: 'nova', versao_esperada: ATUALIZADO_EM.toISOString() }, rotulo: 'o evento sanitário',
    });
    assert.deepEqual(resto, { observacao: 'nova' });
  });

  test('versão velha (outra edição depois): 409 REGISTRO_VERSAO_CONFLITO com quem alterou', async () => {
    await assert.rejects(
      conferirVersaoDoDocumento(txDeMentira(), {
        clienteId: 'cli-1', entidade: 'AplicacaoMedicamento', existente,
        entrada: { observacao: 'feita sem internet', versao_esperada: '2026-12-09T08:00:00.000Z' }, rotulo: 'o registro da aplicação de medicamento',
      }),
      (erro) => {
        assert.ok(erro instanceof AppError);
        assert.equal(erro.code, 'REGISTRO_VERSAO_CONFLITO');
        assert.equal(erro.details.entidade, 'AplicacaoMedicamento');
        assert.equal(erro.details.id, 'doc-1');
        assert.equal(erro.details.versao_atual, ATUALIZADO_EM.toISOString());
        assert.equal(erro.details.alterado_por_nome, 'Pessoa do escritório');
        assert.match(erro.message, /nada foi gravado/);
        return true;
      }
    );
  });

  test('repetição da MESMA edição (resposta perdida) com a versão velha não é conflito: o documento já está assim', async () => {
    const resto = await conferirVersaoDoDocumento(txDeMentira(), {
      clienteId: 'cli-1', entidade: 'ManejoTecnicoRebanho', existente,
      entrada: { observacao: 'feita no site', dose_ml: 10, empresa_id: 'emp-1', id: 'doc-1', updated_date: 'x', versao_esperada: '2026-12-09T08:00:00.000Z' },
      rotulo: 'o manejo técnico',
    });
    assert.equal(resto.observacao, 'feita no site');
    assert.equal('versao_esperada' in resto, false);
  });

  test('versao_esperada em formato inválido: 400', async () => {
    await assert.rejects(
      conferirVersaoDoDocumento(txDeMentira(), {
        clienteId: 'cli-1', entidade: 'SuplementacaoLote', existente, entrada: { dias_periodo: 3, versao_esperada: 'ontem' }, rotulo: 'o lote do período',
      }),
      (erro) => erro instanceof AppError && erro.code === 'REQUEST_VALIDATION_FAILED'
    );
  });
});

describe('travarDocumento', () => {
  test('trava a linha do tenant (cliente_id primeiro) com FOR NO KEY UPDATE', async () => {
    const tx = txDeMentira();
    await travarDocumento(tx, 'EventoSanitario', 'cli-1', 'doc-1');
    assert.equal(tx.sql.length, 1);
    assert.match(tx.sql[0].texto, /FROM "EventoSanitario" WHERE cliente_id = \? AND id = \? FOR NO KEY UPDATE/);
    assert.deepEqual(tx.sql[0].valores, ['cli-1', 'doc-1']);
  });

  test('tabela fora da lista fechada: recusa sem tocar no banco', async () => {
    const tx = txDeMentira();
    await assert.rejects(travarDocumento(tx, 'Usuario"; DROP TABLE x; --', 'cli-1', 'doc-1'), /fora da lista/);
    assert.equal(tx.sql.length, 0);
  });
});

const fonte = (caminho) => readFileSync(new URL(`../src/modules/${caminho}`, import.meta.url), 'utf8');
const corpoDe = (texto, inicio) => {
  const i = texto.indexOf(inicio);
  assert.ok(i >= 0, `não achei ${inicio}`);
  return texto.slice(i, texto.indexOf('\n};', i));
};

describe('os PATCH conferem a versão', () => {
  for (const [arquivo, tabela] of [
    ['aplicacoesMedicamento/aplicacaoMedicamentoService.js', 'AplicacaoMedicamento'],
    ['eventosSanitarios/eventoSanitarioService.js', 'EventoSanitario'],
    ['manejosTecnicoRebanho/manejoTecnicoRebanhoService.js', 'ManejoTecnicoRebanho'],
  ]) {
    test(`${tabela}: trava a linha, confere e monta o documento SEM a versao_esperada`, () => {
      const corpo = corpoDe(fonte(arquivo), 'export const atualizar');
      const trava = corpo.indexOf('travarDocumento(tx, ENTIDADE');
      const leitura = corpo.indexOf('buscarRegistro(');
      const conferencia = corpo.indexOf('conferirVersaoDoDocumento(tx');
      const montagem = corpo.indexOf('montarDocumento(');
      assert.ok(trava >= 0 && trava < leitura && leitura < conferencia && conferencia < montagem);
      assert.match(corpo, /\.\.\.documentoComoPublico\(existente\), \.\.\.pedido \}/);
    });
  }

  test('SuplementacaoLote: confere com a linha já travada e a lista fechada recebe o corpo sem a versão', () => {
    const corpo = corpoDe(fonte('suplementacaoLotes/suplementacaoLoteService.js'), 'export const atualizar');
    assert.ok(corpo.indexOf("lerParaAtualizar(tx, 'SuplementacaoLote'") < corpo.indexOf('conferirVersaoDoDocumento(tx'));
    assert.match(corpo, /exigirCamposDoPatchDoLote\(existente, pedido\)/);
    assert.match(corpo, /gravarPatchDoLote\(tx, contexto, cli, existente, pedido\)/);
  });

  test('Fornecedor: tira a versão antes da lista de colunas e confere depois do FOR UPDATE', () => {
    const corpo = corpoDe(fonte('fornecedores/fornecedorService.js'), 'export const atualizar');
    assert.ok(corpo.indexOf('FOR UPDATE') < corpo.indexOf('separarVersaoEsperada(entrada)'));
    assert.match(corpo, /exigirSomenteColunasGravaveis\('Fornecedor', resto\)/);
    assert.match(corpo, /exigirVersaoEsperada\(tx, \{ clienteId: auth\.clienteId, entidade: 'Fornecedor'/);
  });
});

describe('leitura de cocho: exclusão marca o recibo da criação', () => {
  test('na mesma transação, o recibo committed desta leitura vira EXCLUIDO (o reenvio leva 409, não a leitura apagada)', () => {
    const corpo = corpoDe(fonte('leiturasCocho/leituraCochoService.js'), 'export const excluir');
    const apaga = corpo.indexOf('excluirLeituraPorId(tx');
    const recibo = corpo.indexOf('tx.operacaoIdempotente.updateMany');
    assert.ok(apaga >= 0 && recibo > apaga);
    assert.match(
      corpo,
      /where: \{ cliente_id: auth\.clienteId, tipo_operacao: TIPO_OPERACAO_CRIAR, status: 'committed', response_json: \{ path: \['id'\], equals: id \} \}/
    );
    assert.match(corpo, /data: \{ status: STATUS_EXCLUIDO \}/);
  });
});
