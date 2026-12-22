/**
 * D-PROD-702 — diagnóstico de integridade dos dados (somente leitura). PostgreSQL real; HTTP autenticado.
 *
 *  R. cada regra em SQL: acha só o violado, nada do outro cliente, nada com outra fazenda, nada sem dados, e o mesmo
 *     conjunto paginando de 1 em 1; as listas de tabelas das regras transversais batem com o catálogo do banco.
 *  A. adaptadores (reconciliação do estoque, custo médio e ledger do rebanho): traduzem, isolam e paginam.
 *  M. motor: transação só de leitura, regra com erro ou lenta isolada, tempo da chamada, cursor e conclusão.
 *  H. rota: 403 para usuário comum, 400 para `cliente_id`, filtro desconhecido e cursor de outro cliente ou filtro.
 *
 * O zero achado depois dos lançamentos de verdade está em `diagnosticoIntegridadeCenarios.test.mjs`.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { CASOS, comDados } from './diagnosticoIntegridadeCasos.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { CATALOGO, GRAVIDADES, MODULOS, listarRegras } from '../src/modules/diagnosticoIntegridade/catalogoRegras.js';
import { emLeituraDoDiagnostico, executarDiagnostico } from '../src/modules/diagnosticoIntegridade/diagnosticoIntegridadeService.js';
import {
  LIGACOES_DE_OUTRA_REGRA, LIGACOES_SO_PELO_CLIENTE, REFERENCIAS_EM_TEXTO, REFERENCIAS_HISTORICAS, TABELAS_COM_FAZENDA_DE_RETRATO,
  TABELAS_SEM_FK_DE_FAZENDA,
} from '../src/modules/diagnosticoIntegridade/regras/transversal.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
});
after(async () => {
  await limparBanco();
  await app.close();
  await encerrar();
});

const unidade = (codigo) => CATALOGO.find((u) => u.codigo === codigo);
const contextoDe = (clienteId) => ({ auth: { clienteId, usuarioId: 'teste', papel: 'administrador' }, requestId: 'teste' });
const pedido = (clienteId, extra = {}) => ({ contexto: contextoDe(clienteId), clienteId, empresaId: null, desde: null, limite: 100, prazoMs: Date.now() + 30000, agora: new Date(), ...extra });
const ids = (achados) => achados.map((a) => a.registro_id).sort();

// ─────────────────────────────────────────────────────────────────────────────
describe('R — regras em SQL', () => {
  for (const { codigo, espera, sql } of CASOS) {
    test(`${codigo}: acha só o violado (${espera.length}), por cliente, por fazenda e paginando`, async () => {
      const regra = unidade(codigo);
      assert.ok(regra, `regra ${codigo} fora do catálogo`);
      await comDados(sql, async (tx) => {
        for (const c of ['A', 'B']) {
          const r = await regra.executar(tx, pedido(c));
          assert.deepEqual(ids(r.achados), espera.map((e) => `${c}_${e}`).sort(), JSON.stringify(r.achados, null, 1));
          assert.equal(r.proximo, null);
          for (const a of r.achados) {
            assert.equal(a.codigo, codigo);
            assert.ok(a.motivo && a.entidade && GRAVIDADES.includes(a.gravidade), JSON.stringify(a));
            assert.ok(Object.keys(a.esperado).length && Object.keys(a.encontrado).length, JSON.stringify(a));
            // quantidade e valor saem em texto decimal: nunca Number do JavaScript
            assert.ok([...Object.values(a.esperado), ...Object.values(a.encontrado)].every((v) => typeof v !== 'number'), JSON.stringify(a));
          }
        }
        if (regra.porFazenda) {
          const outra = await regra.executar(tx, pedido('A', { empresaId: 'A_e2' }));
          assert.deepEqual(outra.achados, [], 'a fazenda sem violação não acha nada');
        }
        const paginados = [];
        let desde = null;
        for (let k = 0; k < 50; k += 1) {
          const r = await regra.executar(tx, pedido('A', { limite: 1, desde }));
          assert.ok(r.achados.length <= 1);
          paginados.push(...r.achados);
          desde = r.proximo;
          if (desde === null) break;
        }
        assert.equal(desde, null);
        assert.deepEqual(ids(paginados), espera.map((e) => `A_${e}`).sort());
      });
    });
  }

  test('sem dados da regra, nenhuma acha nada; e toda regra em SQL tem caso', async () => {
    const comCaso = new Set(CASOS.map((c) => c.codigo));
    const emSql = CATALOGO.filter((u) => /^[A-Z]{3}-\d{3}$/.test(u.codigo));
    assert.deepEqual(emSql.filter((u) => !comCaso.has(u.codigo)).map((u) => u.codigo), []);
    await comDados(null, async (tx) => {
      for (const u of emSql) assert.deepEqual((await u.executar(tx, pedido('A'))).achados, [], u.codigo);
    });
  });

  test('gravidade e certeza por motivo: a mais grave do registro vale; referência a grupo antigo é legado', async () => {
    const caso = (codigo) => CASOS.find((c) => c.codigo === codigo).sql;
    await comDados(caso('EST-001'), async (tx) => {
      const { achados } = await unidade('EST-001').executar(tx, pedido('A'));
      assert.deepEqual(Object.fromEntries(achados.map((a) => [a.motivo, a.gravidade])), { quantidade: 'ALTA', deposito: 'MEDIA', documento_de_origem: 'MEDIA', produto: 'ALTA' });
      const q = achados.find((a) => a.motivo === 'quantidade');
      assert.deepEqual([q.esperado.quantidade, q.encontrado.quantidade], ['10.0000', '9.0000']);
    });
    await comDados(caso('TRV-002'), async (tx) => {
      const { achados } = await unidade('TRV-002').executar(tx, pedido('A'));
      const antigo = achados.find((a) => a.registro_id === 'A_doc');
      assert.deepEqual([antigo.motivo, antigo.gravidade, antigo.certeza], ['posicao_antiga', 'INFORMATIVA', 'legado']);
      const cocho = achados.find((a) => a.registro_id === 'A_ps_cocho');
      assert.deepEqual([cocho.motivo, cocho.gravidade, cocho.certeza], ['referencia_orfa', 'MEDIA', 'divergencia']);
    });
  });

  test('as listas das regras transversais são as do catálogo do banco (tabela, FK ou coluna nova quebra aqui)', async () => {
    const semFk = await prisma().$queryRaw`SELECT c.relname::text AS t FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'empresa_id'
       WHERE c.relkind = 'r' AND EXISTS (SELECT 1 FROM pg_attribute b WHERE b.attrelid = c.oid AND b.attname = 'cliente_id')
         AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'f' AND a.attnum = ANY(k.conkey)
           AND NOT EXISTS (SELECT 1 FROM unnest(k.conkey) x(n) JOIN pg_attribute o ON o.attrelid = c.oid AND o.attnum = x.n WHERE NOT o.attnotnull))`;
    assert.deepEqual(semFk.map((x) => x.t).sort(), [...TABELAS_SEM_FK_DE_FAZENDA, ...TABELAS_COM_FAZENDA_DE_RETRATO].sort(), 'TABELAS_SEM_FK_DE_FAZENDA (TRV-001)');

    const soCliente = await prisma().$queryRaw`SELECT c.relname::text AS t, r.relname::text AS alvo,
          (SELECT string_agg(a.attname, '+') FROM unnest(k.conkey) x(n) JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = x.n WHERE a.attname <> 'cliente_id') AS coluna
        FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class r ON r.oid = k.confrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
       WHERE k.contype = 'f' AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'empresa_id')
         AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = r.oid AND a.attname = 'empresa_id')
         AND NOT EXISTS (SELECT 1 FROM unnest(k.conkey) x(n) JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = x.n WHERE a.attname = 'empresa_id')`;
    const doBanco = soCliente.filter((x) => !LIGACOES_DE_OUTRA_REGRA.includes(`${x.t}.${x.coluna}`)).map((x) => `${x.t}.${x.coluna} → ${x.alvo}`).sort();
    assert.deepEqual(doBanco, LIGACOES_SO_PELO_CLIENTE.map(([t, coluna, alvo]) => `${t}.${coluna} → ${alvo}`).sort(), 'LIGACOES_SO_PELO_CLIENTE (TRV-003)');

    const comFk = await prisma().$queryRaw`SELECT DISTINCT c.relname::text AS t, a.attname::text AS coluna FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
        CROSS JOIN LATERAL unnest(k.conkey) x(n) JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = x.n WHERE k.contype = 'f'`;
    const garantidas = new Set(comFk.map((x) => `${x.t}.${x.coluna}`));
    const repetidas = [...REFERENCIAS_EM_TEXTO, ...REFERENCIAS_HISTORICAS].map(([t, coluna]) => `${t}.${coluna}`).filter((x) => garantidas.has(x));
    assert.deepEqual(repetidas, [], 'coluna que ganhou FK sai de REFERENCIAS_EM_TEXTO (TRV-002)');
  });
});

// ─── fazenda com estoque e rebanho de verdade, para os adaptadores ───────────
const HOJE = '2027-06-10';
let seq = 0;
/** Cliente novo com fazenda, depósito, 3 produtos com entrada pela API e 2 entradas de animais. */
const fazenda = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const e = await criarEmpresaNoLedger(p, { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', nome: `Fazenda ${c}`, fuso_horario: 'America/Sao_Paulo' } });
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const ok = async (r, status = 200) => {
    const x = await r;
    assert.equal(x.statusCode, status, x.body);
    return x.json();
  };
  const local = await p.localEstoque.create({ data: { cliente_id: c, numero_local: '1', nome: 'Galpão' } });
  const compra = (await ok(req('GET', '/estoque/motivos-entrada'))).items.find((m) => m.nome === 'Compra').id;
  const produtos = [];
  for (let k = 0; k < 3; k += 1) {
    seq += 1;
    const produto = await p.produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(seq), nome_produto: `Produto ${seq}`, unidade_principal_estoque: 'KG' } });
    await ok(req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: `diag-${c}-${k}`, motivo_id: compra, data_entrada: HOJE,
      itens: [{ produto_id: produto.id, local_estoque_id: local.id, unidade: 'KG', quantidade: String(10 + k), custo_unitario: '2' }],
    }), 201);
    produtos.push(produto);
  }
  const setor = await p.setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: '1', nome: 'Setor' } });
  const pasto = await p.areaPastagem.create({ data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'Setor', numero_area: '1', nome: 'Pasto', tamanho_hectares: 10 } });
  for (const [categoria, sexo, cabecas] of [['Garrote', 'Macho', 10], ['Vaca', 'Fêmea', 20]]) {
    await ok(req('POST', '/lotes', {
      empresa_id: e.id, setor_id: setor.id, area_destino_id: pasto.id, area_atual_id: pasto.id, data_entrada: HOJE, tipo: 'Compra', status: 'Ativo',
      linhas: [{ categoria, sexo, cabecas, peso_medio_kg: 300 }],
    }), 201);
  }
  return { c, e, token, req, ok, produtos };
};
/** Toda a varredura do filtro, seguindo o cursor. */
const varrer = async (clienteId, filtro, opcoes = {}) => {
  const achados = [];
  let cursor;
  let r;
  let chamadas = 0;
  do {
    r = await executarDiagnostico(contextoDe(clienteId), { ...filtro, cursor }, opcoes);
    achados.push(...r.achados);
    cursor = r.cobertura.proximo_cursor;
    chamadas += 1;
    assert.ok(chamadas < 200, 'a varredura tem de terminar');
  } while (cursor);
  return { achados, ultima: r, chamadas };
};

describe('A — adaptadores', () => {
  test('sem nada estragado: zero achados; estragando por fora, cada um acha o seu, só no cliente dele e paginando de 1 em 1', async () => {
    const [x, y] = [await fazenda(), await fazenda()];
    for (const codigo of ['EST-R', 'EST-R-CUSTO', 'PEC-R']) {
      const r = await executarDiagnostico(contextoDe(x.c), { codigo });
      assert.deepEqual([r.resumo.situacao, r.achados], ['SEM_ACHADOS', []], codigo);
    }
    const p = prisma();
    // o saldo gravado de dois produtos, o custo da camada de dois e as cabeças dos dois grupos, por fora do sistema
    for (const produto of x.produtos.slice(0, 2)) {
      await p.produto.update({ where: { id: produto.id }, data: { estoque_atual: '999' } });
      await p.estoqueLoteNota.updateMany({ where: { cliente_id: x.c, produto_id: produto.id }, data: { custo_unitario: '7' } });
    }
    await p.posicaoRebanho.updateMany({ where: { cliente_id: x.c }, data: { quantidade_cabecas: 77 } });
    const espera = {
      'EST-R': { 'EST-R-CACHE_DIVERGE': 2 }, 'EST-R-CUSTO': { 'EST-R-CUSTO': 2 }, 'PEC-R': { 'PEC-R-PROJECAO': 2 },
    };
    for (const [codigo, quantos] of Object.entries(espera)) {
      const inteiro = await executarDiagnostico(contextoDe(x.c), { codigo });
      const contagem = {};
      for (const a of inteiro.achados) contagem[a.codigo] = (contagem[a.codigo] ?? 0) + 1;
      assert.deepEqual(contagem, quantos, JSON.stringify(inteiro.achados));
      assert.equal(inteiro.resumo.situacao, 'COM_ACHADOS');
      const paginado = await varrer(x.c, { codigo, limite: 1 });
      assert.deepEqual(ids(paginado.achados), ids(inteiro.achados), `${codigo} paginado`);
      assert.ok(paginado.chamadas > 1);
      assert.deepEqual((await executarDiagnostico(contextoDe(y.c), { codigo })).achados, [], `${codigo}: nada do outro cliente`);
    }
    const projecao = (await executarDiagnostico(contextoDe(x.c), { codigo: 'PEC-R' })).achados.find((a) => a.esperado.cabecas === '10');
    assert.deepEqual([projecao.gravidade, projecao.encontrado, projecao.propriedade_id, projecao.modulo], ['CRITICA', { cabecas: '77' }, x.e.id, 'pecuaria']);
    // o diagnóstico viu tudo e não mexeu em nada
    assert.equal((await p.produto.findUnique({ where: { id: x.produtos[0].id } })).estoque_atual.toFixed(0), '999');
  });

  test('fazenda com muitos achados no rebanho: a continuação retoma no meio dela', async () => {
    const x = await fazenda();
    await prisma().posicaoRebanho.updateMany({ where: { cliente_id: x.c }, data: { quantidade_cabecas: 5, peso_medio_kg: '1' } });
    const inteiro = await executarDiagnostico(contextoDe(x.c), { codigo: 'PEC-R' });
    assert.equal(inteiro.achados.length, 4, JSON.stringify(inteiro.achados)); // 2 de cabeças e 2 de peso
    const { achados, chamadas } = await varrer(x.c, { codigo: 'PEC-R', limite: 3 });
    assert.equal(chamadas, 2);
    assert.deepEqual(achados.map((a) => `${a.codigo}:${a.registro_id}`), inteiro.achados.map((a) => `${a.codigo}:${a.registro_id}`));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
/** Unidade de mentira, para provar o motor sem depender de dados. */
const falsa = (codigo, executar) => Object.freeze({
  codigo, versao: 1, modulo: 'estoque', gravidade: 'ALTA', certeza: 'divergencia', regra: codigo, recomendacao: 'nenhuma', porFazenda: true, codigosDosAchados: codigo, executar,
});
const achadoFalso = (codigo, n) => ({ codigo, empresa_id: null, entidade: 'X', registro_id: `${codigo}-${n}`, motivo: 'm', gravidade: 'ALTA', certeza: 'divergencia', esperado: { a: '1' }, encontrado: { a: '2' } });
/** Acha `total` registros, respeitando limite e posição. */
const comTotal = (codigo, total) => falsa(codigo, async (_tx, p) => {
  const inicio = p.desde === null ? 0 : Number(p.desde);
  const n = Math.min(p.limite, total - inicio);
  return { achados: Array.from({ length: n }, (_, k) => achadoFalso(codigo, inicio + k)), proximo: inicio + n < total ? String(inicio + n) : null };
});

describe('M — motor', () => {
  test('a transação é só de leitura: o banco recusa qualquer escrita, mesmo de dentro de uma regra', async () => {
    const { cliente } = await criarTenant();
    const escrever = (tx) => tx.marca.create({ data: { cliente_id: cliente.id, empresa_id: 'x', nome: 'NAO', numero_marca: '1' } });
    await assert.rejects(emLeituraDoDiagnostico(escrever), /read-only transaction|25006/);
    await assert.rejects(emLeituraDoDiagnostico((tx) => tx.$executeRaw`UPDATE "Cliente" SET nome = 'NAO' WHERE id = ${cliente.id}`), /read-only transaction|25006/);
    const r = await executarDiagnostico(contextoDe(cliente.id), {}, { catalogo: [falsa('GRAVA', async (tx) => { await escrever(tx); return { achados: [], proximo: null }; })] });
    assert.deepEqual(r.cobertura.com_erro, [{ codigo: 'GRAVA', motivo: 'falha_na_regra' }]);
    assert.equal(await prisma().marca.count({ where: { cliente_id: cliente.id } }), 0);
  });

  test('regra com erro ou lenta não derruba as outras e nunca vira "sem achados"', async () => {
    const { cliente } = await criarTenant();
    const falhas = [];
    const r = await executarDiagnostico(contextoDe(cliente.id), {}, {
      orcamento: { instrucaoMs: 200 },
      aoFalhar: (f) => falhas.push(f.codigo),
      catalogo: [
        falsa('SQL-RUIM', (tx) => tx.$queryRaw`SELECT * FROM "TabelaQueNaoExiste"`),
        falsa('LENTA', (tx) => tx.$queryRaw`SELECT pg_sleep(5)::text`),
        falsa('DEFEITO', async () => { throw new TypeError('defeito'); }),
        comTotal('BOA', 2),
        comTotal('LIMPA', 0),
      ],
    });
    assert.deepEqual(r.cobertura.com_erro, [{ codigo: 'SQL-RUIM', motivo: 'falha_na_regra' }, { codigo: 'LENTA', motivo: 'tempo_esgotado' }, { codigo: 'DEFEITO', motivo: 'falha_na_regra' }]);
    assert.deepEqual(falhas, ['SQL-RUIM', 'LENTA', 'DEFEITO']);
    assert.deepEqual(ids(r.achados), ['BOA-0', 'BOA-1']);
    assert.deepEqual([r.resumo.situacao, r.cobertura.completa, r.cobertura.proximo_cursor], ['INCONCLUSIVO', false, null]);
  });

  test('limite por regra: o que sobra continua no cursor, sem perder nem repetir; o erro de uma chamada não some na seguinte', async () => {
    const { cliente } = await criarTenant();
    const catalogo = [comTotal('A', 5), falsa('RUIM', async () => { throw new Error('x'); }), comTotal('B', 1), comTotal('C', 3)];
    const primeira = await executarDiagnostico(contextoDe(cliente.id), { limite: 2 }, { catalogo });
    assert.deepEqual(ids(primeira.achados), ['A-0', 'A-1', 'B-0', 'C-0', 'C-1']);
    assert.deepEqual([primeira.resumo.situacao, primeira.cobertura.regras_com_mais_achados, primeira.cobertura.regras_pendentes], ['INCOMPLETO', ['A', 'C'], []]);
    const { achados, ultima, chamadas } = await varrer(cliente.id, { limite: 2 }, { catalogo });
    assert.equal(chamadas, 3);
    assert.deepEqual(ids(achados), ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'B-0', 'C-0', 'C-1', 'C-2']);
    assert.deepEqual([ultima.resumo.situacao, ultima.cobertura.com_erro, ultima.cobertura.varredura.regras_com_erro, ultima.cobertura.varredura.achados], ['INCONCLUSIVO', [], ['RUIM'], 9]);
  });

  test('muitas regras com sobra: o cursor não cresce sem fim e tudo sai uma vez só', async () => {
    const { cliente } = await criarTenant();
    const catalogo = Array.from({ length: 25 }, (_, k) => comTotal(`R${k}`, 3));
    const { achados } = await varrer(cliente.id, { limite: 1 }, { catalogo });
    assert.equal(achados.length, 75);
    assert.equal(new Set(ids(achados)).size, 75);
  });

  test('tempo da chamada: a primeira regra sempre roda e o resto fica para o cursor', async () => {
    const { cliente } = await criarTenant();
    const catalogo = [comTotal('A', 1), comTotal('B', 1), comTotal('C', 1)];
    const r = await executarDiagnostico(contextoDe(cliente.id), {}, { catalogo, orcamento: { tempoMs: 0 } });
    assert.deepEqual([r.cobertura.regras_executadas, r.cobertura.regras_pendentes, r.cobertura.interrompida_por, r.resumo.situacao], [['A'], ['B', 'C'], 'tempo', 'INCOMPLETO']);
    const tudo = await varrer(cliente.id, {}, { catalogo, orcamento: { tempoMs: 0 } });
    assert.deepEqual([ids(tudo.achados), tudo.chamadas, tudo.ultima.resumo.situacao, tudo.ultima.cobertura.completa], [['A-0', 'B-0', 'C-0'], 3, 'COM_ACHADOS', true]);
  });

  test('o catálogo inteiro, uma regra por chamada, termina igual a uma chamada só', async () => {
    const x = await fazenda();
    await prisma().produto.update({ where: { id: x.produtos[0].id }, data: { estoque_atual: '999' } });
    const um = await varrer(x.c, {});
    const aos = await varrer(x.c, {}, { orcamento: { tempoMs: 0 } });
    assert.ok(aos.chamadas >= CATALOGO.length);
    assert.deepEqual(aos.achados.map((a) => a.codigo), um.achados.map((a) => a.codigo));
    assert.deepEqual(um.achados.map((a) => a.codigo), ['EST-R-CACHE_DIVERGE']);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('H — rota', () => {
  const URL = '/diagnostico/integridade';
  test('só o administrador real: usuário comum (mesmo com acesso a todas as telas) → 403; sem sessão → 401', async () => {
    const comum = await criarTenant();
    const token = (await autenticarNoApp(app, comum.credenciais)).corpo.token;
    for (const url of [URL, `${URL}/regras`]) {
      const r = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
      assert.deepEqual([r.statusCode, r.json().code], [403, 'TENANT_ADMIN_REQUIRED'], r.body);
      assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
      assert.equal((await app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${token}` }, payload: {} })).statusCode, 404);
    }
  });

  test('querystring fechada: cliente_id, chave extra, módulo, regra e limite fora da lista → 400', async () => {
    const x = await fazenda();
    for (const q of [`cliente_id=${x.c}`, 'corrigir=true', 'modulo=tudo', 'codigo=EST-999', 'limite=0', 'limite=501', 'cursor=', 'cursor=a.b', 'modulo=financeiro&codigo=EST-001']) {
      const r = await x.req('GET', `${URL}?${q}`);
      assert.deepEqual([r.statusCode, r.json().code], [400, 'REQUEST_VALIDATION_FAILED'], `${q}: ${r.body}`);
    }
    assert.equal((await x.req('GET', `${URL}/regras?cliente_id=${x.c}`)).statusCode, 400);
  });

  test('a resposta: cliente da sessão, escopo, achado completo e nenhuma gravação', async () => {
    const [x, y] = [await fazenda(), await fazenda()];
    await prisma().produto.update({ where: { id: x.produtos[0].id }, data: { estoque_atual: '999' } });
    const auditoria = await prisma().auditLog.count();
    const r = await x.ok(x.req('GET', `${URL}?modulo=estoque`));
    assert.deepEqual([r.cliente_id, r.escopo], [x.c, { empresa_id: null, modulo: 'estoque', codigo: null, limite: 100 }]);
    assert.equal(r.achados.length, 1);
    const [a] = r.achados;
    assert.deepEqual(Object.keys(a).sort(), ['certeza', 'codigo', 'encontrado', 'entidade', 'esperado', 'gravidade', 'modulo', 'motivo', 'propriedade_id', 'recomendacao', 'registro_id', 'regra', 'verificado_em', 'versao']);
    assert.deepEqual([a.codigo, a.versao, a.gravidade, a.propriedade_id, a.registro_id, a.esperado, a.encontrado.quantidade], ['EST-R-CACHE_DIVERGE', 1, 'CRITICA', x.e.id, x.produtos[0].id, { quantidade: '10.0000' }, '999.0000']);
    assert.ok(Math.abs(Date.parse(a.verificado_em) - Date.now()) < 60000);
    assert.deepEqual([r.resumo.por_gravidade.CRITICA, r.resumo.situacao, r.cobertura.completa], [1, 'COM_ACHADOS', true]);
    assert.deepEqual((await y.ok(y.req('GET', URL))).achados, [], 'o outro cliente não vê nada');
    assert.equal(await prisma().auditLog.count(), auditoria, 'o diagnóstico não grava nem auditoria');
  });

  test('fazenda: de outro cliente → 404; com fazenda, as regras sem fazenda são declaradas e não rodam', async () => {
    const [x, y] = [await fazenda(), await fazenda()];
    const alheia = await x.req('GET', `${URL}?empresa_id=${y.e.id}`);
    assert.deepEqual([alheia.statusCode, alheia.json().code], [404, 'EMPRESA_NOT_FOUND'], alheia.body);
    const r = await x.ok(x.req('GET', `${URL}?empresa_id=${x.e.id}`));
    assert.deepEqual(r.cobertura.regras_sem_fazenda, ['TRV-004', 'TRV-005', 'TRV-006', 'TRV-007']);
    assert.ok(!r.cobertura.regras_executadas.includes('TRV-004'));
    assert.deepEqual([r.resumo.situacao, r.achados], ['SEM_ACHADOS', []]);
  });

  test('cursor: continua; de outro cliente, de outro filtro ou limite, adulterado ou vencido → o mesmo 400', async () => {
    const [x, y] = [await fazenda(), await fazenda()];
    for (const z of [x, y]) await prisma().produto.updateMany({ where: { cliente_id: z.c }, data: { estoque_atual: '999' } });
    const q = 'codigo=EST-R&limite=1';
    const um = await x.ok(x.req('GET', `${URL}?${q}`));
    assert.equal(um.resumo.situacao, 'INCOMPLETO');
    const cursor = um.cobertura.proximo_cursor;
    const dois = await x.ok(x.req('GET', `${URL}?${q}&cursor=${cursor}`));
    assert.notEqual(dois.achados[0].registro_id, um.achados[0].registro_id);
    assert.equal(dois.cobertura.varredura.chamadas, 2);
    const recusas = [
      [y, `${q}&cursor=${cursor}`], [x, `codigo=EST-R&limite=2&cursor=${cursor}`], [x, `codigo=EST-R-CUSTO&limite=1&cursor=${cursor}`],
      [x, `${q}&empresa_id=${x.e.id}&cursor=${cursor}`], [x, `${q}&cursor=${cursor.slice(0, -2)}AA`], [x, `${q}&cursor=abc`],
    ];
    const corpos = new Set();
    for (const [z, query] of recusas) {
      const r = await z.req('GET', `${URL}?${query}`);
      assert.equal(r.statusCode, 400, `${query}: ${r.body}`);
      const { code, message, details } = r.json();
      corpos.add(JSON.stringify([code, message, details]));
    }
    assert.equal(corpos.size, 1, [...corpos].join('\n'));
    const { comRelogioDeTeste, agoraDoServidor } = await import('../src/modules/rebanhoLedger/rebanhoLedgerTempo.js');
    const amanha = new Date(agoraDoServidor().getTime() + 25 * 60 * 60 * 1000);
    await assert.rejects(comRelogioDeTeste(amanha, () => executarDiagnostico(contextoDe(x.c), { codigo: 'EST-R', limite: 1, cursor })), { code: 'REQUEST_VALIDATION_FAILED' });
  });

  test('/regras: a lista do catálogo, com códigos únicos, módulo e gravidade conhecidos e texto para a pessoa', async () => {
    const x = await fazenda();
    const { regras } = await x.ok(x.req('GET', `${URL}/regras`));
    assert.deepEqual(regras, JSON.parse(JSON.stringify(listarRegras())));
    assert.equal(new Set(regras.map((r) => r.codigo)).size, regras.length);
    for (const r of regras) {
      assert.ok(MODULOS.includes(r.modulo) && GRAVIDADES.includes(r.gravidade) && r.regra && r.recomendacao && r.versao >= 1, JSON.stringify(r));
    }
  });
});

test('a consulta de cada regra leva o cliente como parâmetro, nunca no texto', async () => {
  const { REGRAS_ESTOQUE } = await import('../src/modules/diagnosticoIntegridade/regras/estoque.js');
  const { REGRAS_FINANCEIRO } = await import('../src/modules/diagnosticoIntegridade/regras/financeiro.js');
  const { REGRAS_PECUARIA } = await import('../src/modules/rebanhoLedger/rebanhoLedgerRegrasDiagnostico.js');
  const { REGRAS_MAQUINAS } = await import('../src/modules/diagnosticoIntegridade/regras/maquinas.js');
  const { REGRAS_ATIVIDADES } = await import('../src/modules/diagnosticoIntegridade/regras/atividades.js');
  const { REGRAS_TRANSVERSAL } = await import('../src/modules/diagnosticoIntegridade/regras/transversal.js');
  const cliente = `x'; DROP TABLE "Cliente"; --`;
  for (const r of [REGRAS_ESTOQUE, REGRAS_FINANCEIRO, REGRAS_PECUARIA, REGRAS_MAQUINAS, REGRAS_ATIVIDADES, REGRAS_TRANSVERSAL].flat()) {
    const sql = r.consulta(cliente);
    assert.ok(!sql.text.includes(cliente) && sql.values.includes(cliente), r.codigo);
  }
});
