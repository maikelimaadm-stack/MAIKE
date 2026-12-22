/**
 * D-PROD-770 — a regra única dos vínculos contra o catálogo do PostgreSQL real.
 *
 *  VR1 toda chave estrangeira que aponta para um cadastro da regra está coberta por uma fonte ou sai junto com ele: tabela
 *      nova que esqueça a regra reprova aqui, antes de virar recusa sem explicação para a pessoa.
 *  VR2 nenhuma fonte cita coluna que não existe ou que não é chave para aquele cadastro.
 *  VR3 todo filtro e toda leitura da regra são aceitos pelo banco.
 */
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';

import { Prisma } from '@prisma/client';

import { encerrar } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { DOCUMENTOS } from '../src/modules/vinculos/vinculosDocumentos.js';
import { contarFontes } from '../src/modules/vinculos/vinculosRegra.js';
import { TIPOS_COM_VINCULOS } from '../src/modules/vinculos/vinculosTipos.js';

after(encerrar);

const tabelaDe = (modelo) => {
  const m = Prisma.dmmf.datamodel.models.find((x) => x.name.toLowerCase() === modelo.toLowerCase());
  assert.ok(m, `modelo ${modelo}`);
  return m.dbName ?? m.name;
};
/** Toda coluna que guarda o id de uma linha da tabela: `Tabela.coluna`, uma por chave (a última coluna que não é de escopo). */
const chavesPara = async (tabela) => {
  const linhas = await getPrismaClient().$queryRaw`
    SELECT c.conrelid::regclass::text AS filha, a.attname::text AS coluna FROM pg_constraint c
      CROSS JOIN LATERAL unnest(c.conkey, c.confkey) k(f, p)
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.f
      JOIN pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = k.p AND b.attname = 'id'
     WHERE c.contype = 'f' AND c.confrelid = ${`"${tabela}"`}::regclass`;
  return [...new Set(linhas.map((l) => `${l.filha.replaceAll('"', '')}.${l.coluna}`))].sort();
};

describe('vínculos — a regra cobre o banco', () => {
  for (const [entidade, tipo] of Object.entries(TIPOS_COM_VINCULOS)) {
    test(`VR1/VR2 ${entidade}: as chaves do banco e a regra são a mesma lista`, async () => {
      // As linhas próprias do cadastro (o banco apaga junto) não são vínculo.
      const cascata = (await getPrismaClient().$queryRaw`
        SELECT c.conrelid::regclass::text AS filha FROM pg_constraint c WHERE c.contype = 'f' AND c.confdeltype = 'c' AND c.confrelid = ${`"${tabelaDe(tipo.modelo)}"`}::regclass`)
        .map((l) => l.filha.replaceAll('"', ''));
      const daRegra = [...new Set([...tipo.fontes.flatMap((f) => f.fks ?? []), ...(tipo.saemJunto ?? [])])].sort();
      const doBanco = await chavesPara(tabelaDe(tipo.modelo));
      const semDono = doBanco.filter((c) => !daRegra.includes(c) && !cascata.includes(c.split('.')[0]));
      assert.deepEqual(semDono, [], 'chave do banco sem fonte em vinculosTipos.js');
      assert.deepEqual(daRegra.filter((c) => !doBanco.includes(c)), [], 'a regra cita uma chave que não existe');
    });
  }

  test('VR3 cada filtro e cada leitura rodam no banco, com e sem página', async () => {
    const db = getPrismaClient();
    const registro = {
      id: 'nada', empresa_id: 'nada', nome: "D'É_100%\\", sigla: 'K_', nome_produto: 'X', local_estoque_id: 'nada', categoria_ponto: 'DEPOSITO',
    };
    for (const entidade of Object.keys(TIPOS_COM_VINCULOS)) assert.deepEqual(await contarFontes(db, 'nada', entidade, registro), [], entidade);
    for (const [doc, d] of Object.entries(DOCUMENTOS)) {
      assert.deepEqual(await db[d.modelo].findMany({ where: { cliente_id: 'nada' }, select: { ...d.campos, id: true, createdAt: true } }), [], doc);
      assert.equal(typeof d.item({ dados: {} }), 'object', doc);
    }
  });

  test('VR4 grupos do mesmo cadastro têm nomes diferentes, e todo tipo de registro existe', () => {
    for (const [entidade, tipo] of Object.entries(TIPOS_COM_VINCULOS)) {
      const chaves = tipo.fontes.map((f) => f.chave);
      assert.equal(new Set(chaves).size, chaves.length, entidade);
      for (const f of tipo.fontes) assert.ok(DOCUMENTOS[f.doc], `${entidade}: ${f.doc}`);
    }
  });
});
