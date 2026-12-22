/**
 * Rebanho por pasto × categoria, etapa 2 — ENTRADA DE ANIMAIS com várias categorias e a COMPRA melhorada.
 * PostgreSQL real descartável, HTTP autenticado, dados sintéticos.
 *
 *  EA-1. Sem nome de lote: a entrada ganha o rótulo automático; o número continua.
 *  EA-2. Várias categorias: uma linha por categoria; no rebanho, um grupo por categoria no pasto, no MESMO evento.
 *  EA-3. Compra: preço por @ / por cabeça / por kg / total → total, por cabeça; quebra de peso; despesas; custo.
 *  EA-4. Garantia: entrada no formato antigo (nome + uma categoria) continua aceita; a categoria vira UMA linha gravada
 *        (etapa 3B-2, D-PROD-411) e o nome é ignorado (etapa 3C, D-PROD-413).
 *  EA-5. Recusas: sem linha, categoria repetida, forma inválida, preço por @ sem peso; fazenda sem a ativação do ledger.
 *  EA-6. Edição da compra recalcula o total; a correção de entrada recusa a entrada com várias categorias.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarCurvaGanhoDeTeste, criarEmpresaNoLedger, ativacaoJaFeita } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { contasDaCompra, rotuloDaEntrada } from '../src/modules/lotes/compraDaEntrada.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  const p = prisma();
  await p.pesoRebanho.deleteMany({});
  await p.lancamentoTarefa.updateMany({ where: { posicao_id: { not: null } }, data: { posicao_id: null } });
  await p.partidaRebanho.deleteMany({});
  await p.eventoRebanho.deleteMany({});
  await p.posicaoRebanho.deleteMany({});
  await p.rebanhoLedgerAtivacao.deleteMany({});
  await p.entradaAnimaisLinha.deleteMany({});
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const opId = () => `op-${randomUUID()}`;

const cenario = async ({ ativar = true } = {}) => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const A = await p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: '4', nome: 'PASTO 4', tamanho_hectares: 10 } });
  const curva = await criarCurvaGanhoDeTeste(p, { clienteId: adm.cliente.id, empresaId: empresa.id });
  const cm = await p.categoriaManejo.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, nome: 'RECRIA', curva_ganho_id: curva.id } });
  // Etapa 3C (D-PROD-413): a fazenda nasce no ledger; `ativar: false` simula a fazenda sem a ativação (só no teste).
  if (ativar) {
    const r = await ativacaoJaFeita({ operation_id: opId(), empresa_id: empresa.id });
    assert.equal(r.statusCode, 201, r.body);
  } else {
    await p.rebanhoLedgerAtivacao.deleteMany({ where: { cliente_id: adm.cliente.id, empresa_id: empresa.id } });
  }
  return { cliente: adm.cliente, tok, empresa, setor, A, cm };
};

const base = (c, extra = {}) => ({
  empresa_id: c.empresa.id, setor_id: c.setor.id, area_destino_id: c.A.id, area_atual_id: c.A.id,
  data_entrada: '2026-10-10', tipo: 'Compra', status: 'Ativo', ...extra,
});

describe('EA-1/EA-2 — várias categorias, sem nome de lote', () => {
  test('o rótulo automático; uma linha por categoria; um grupo por categoria no pasto, no mesmo evento', async () => {
    const c = await cenario();
    const r = await req('POST', '/lotes', c.tok, base(c, {
      fornecedor_nome: 'Faz. Boa Vista',
      linhas: [
        { categoria: 'Garrote', sexo: 'Macho', categoria_manejo_id: c.cm.id, categoria_manejo_nome: 'RECRIA', cabecas: 40, peso_medio_kg: 300 },
        { categoria: 'Novilha', sexo: 'Fêmea', cabecas: 10, peso_medio_kg: 280 },
      ],
    }));
    assert.equal(r.statusCode, 201, r.body);
    const e = r.json();
    assert.equal(e.rotulo, 'Compra · Faz. Boa Vista · 10/10/2026');
    assert.equal(e.nome, undefined, 'etapa 3C: sem nome gravado (vale o rótulo)');
    assert.ok(e.numero_entrada);
    assert.equal(e.quantidade_entrada, 50);
    assert.equal(e.linhas.length, 2);
    assert.deepEqual(e.linhas.map((l) => [l.categoria, l.cabecas, l.peso_medio_kg]), [['Garrote', 40, 300], ['Novilha', 10, 280]]);
    // peso de entrada ponderado: (40×300 + 10×280) / 50 = 296 (etapa 3C: o cabeçalho não tem mais peso "atual")
    assert.equal(e.peso_entrada_kg, 296);
    assert.equal(e.peso_medio_kg, undefined);

    const p = prisma();
    const posicoes = await p.posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id, area_id: c.A.id }, orderBy: { categoria: 'asc' } });
    // Etapa 3B-1 (D-PROD-410): o grupo não guarda a entrada; ela vive em cada partida (origem_id). Etapa 3B-2 (D-PROD-411):
    // a coluna `lote_entrada_id` saiu da posição.
    assert.deepEqual(posicoes.map((x) => [x.categoria, x.quantidade_cabecas, 'lote_entrada_id' in x]), [['Garrote', 40, false], ['Novilha', 10, false]]);
    const eventos = await p.eventoRebanho.findMany({ where: { cliente_id: c.cliente.id, tipo: 'ENTRADA' } });
    assert.equal(eventos.length, 1);
    const partidas = await p.partidaRebanho.findMany({ where: { cliente_id: c.cliente.id, evento_id: eventos[0].id } });
    assert.equal(partidas.length, 2);
    assert.ok(partidas.every((x) => x.origem_id === e.id), 'as duas partidas têm a origem = a entrada');
    assert.equal(partidas.reduce((t, x) => t + x.delta, 0), 50);
    const pesos = await p.pesoRebanho.findMany({ where: { cliente_id: c.cliente.id, evento_id: eventos[0].id } });
    assert.deepEqual(pesos.map((x) => Number(x.peso_medio_kg)).sort(), [280, 300]);

    // lida de novo (GET) com as linhas
    const g = (await req('GET', `/lotes/${e.id}`, c.tok)).json();
    assert.equal(g.linhas.length, 2);
  });
});

describe('EA-3 — a compra', () => {
  test('preço por @ com pesos de origem e chegada: total, por cabeça, quebra, despesas e custo', async () => {
    const c = await cenario();
    const r = await req('POST', '/lotes', c.tok, base(c, {
      linhas: [{ categoria: 'Garrote', cabecas: 40, peso_medio_kg: 297, peso_origem_medio_kg: 300 }],
      preco_forma: 'por_arroba', preco_valor: 300, valor_frete: 2000, valor_comissao: 1000, valor_outras_despesas: 500,
    }));
    assert.equal(r.statusCode, 201, r.body);
    const e = r.json();
    // origem 40 × 300 = 12.000 kg → 400 @ → R$ 120.000; chegada 11.880 kg → quebra 120 kg (1%)
    assert.equal(e.valor_total_compra, 120000);
    assert.equal(e.valor_por_cabeca, 3000);
    assert.equal(e.contas.quebra_kg, 120);
    assert.equal(e.contas.quebra_percentual, 1);
    assert.equal(e.contas.despesas, 3500);
    assert.equal(e.contas.custo_total, 123500);
    assert.equal(e.contas.custo_por_cabeca, 3087.5);
    assert.equal(e.contas.custo_por_arroba, 308.75);
  });

  test('as contas puras: por cabeça, por kg, total e divisor configurável', () => {
    const linhas = [{ cabecas: 10, peso_medio_kg: 300 }];
    assert.equal(contasDaCompra({ linhas, preco_forma: 'por_cabeca', preco_valor: 2500 }).preco_total, 25000);
    assert.equal(contasDaCompra({ linhas, preco_forma: 'por_kg', preco_valor: 10 }).preco_total, 30000);
    assert.equal(contasDaCompra({ linhas, preco_forma: 'total', preco_valor: 33333 }).preco_por_cabeca, 3333.3);
    assert.equal(contasDaCompra({ linhas, preco_forma: 'por_arroba', preco_valor: 300, divisor_arroba: 15 }).preco_total, 60000);
    assert.equal(contasDaCompra({ linhas, preco_forma: 'por_arroba', preco_valor: 300 }).arrobas, 100);
    assert.equal(rotuloDaEntrada({ tipo: 'Saldo inicial', numero_entrada: '12', data_entrada: '2026-08-10' }), 'Saldo inicial · Nº 12 · 10/08/2026');
    assert.equal(rotuloDaEntrada({ tipo: 'Compra', cidade_origem: 'Goiânia', estado_origem: 'GO', data_entrada: '2026-08-10' }), 'Compra · Goiânia/GO · 10/08/2026');
  });
});

describe('EA-4 — garantia: o formato antigo continua igual', () => {
  test('nome + uma categoria nas colunas: aceito; a categoria vira UMA linha gravada (etapa 3B-2) e o nome é ignorado (etapa 3C)', async () => {
    const c = await cenario();
    const r = await req('POST', '/lotes', c.tok, base(c, { nome: 'LOTE 001', quantidade_cabecas: 100, categoria: 'Boi', sexo: 'Macho', peso_medio_kg: 450 }));
    assert.equal(r.statusCode, 201, r.body);
    const e = r.json();
    assert.equal(e.nome, undefined, 'etapa 3C (D-PROD-413): o nome do corpo antigo é ignorado');
    assert.match(e.rotulo, /^Compra · Nº \d+ · 10\/10\/2026$/);
    assert.equal(await prisma().entradaAnimaisLinha.count({ where: { entrada_id: e.id } }), 1);
    assert.equal(e.quantidade_entrada, 100, 'a resposta mantém o campo, calculado da linha');
    assert.deepEqual(e.linhas.map((l) => [l.categoria, l.cabecas, l.peso_medio_kg]), [['Boi', 100, 450]]);
    const pos = await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id } });
    assert.deepEqual(pos.map((x) => [x.categoria, x.quantidade_cabecas, Number(x.peso_medio_kg)]), [['Boi', 100, 450]]);
  });
});

describe('EA-5 — recusas', () => {
  test('sem cabeças, categoria repetida, forma inválida, preço por @ sem peso', async () => {
    const c = await cenario();
    const semNada = await req('POST', '/lotes', c.tok, base(c));
    assert.equal(semNada.statusCode, 422, semNada.body);
    assert.equal(semNada.json().code, 'ENTRADA_SEM_LINHAS');
    const repetida = await req('POST', '/lotes', c.tok, base(c, { linhas: [{ categoria: 'Boi', cabecas: 1 }, { categoria: 'boi', cabecas: 2 }] }));
    assert.equal(repetida.statusCode, 422);
    assert.equal(repetida.json().code, 'ENTRADA_LINHA_REPETIDA');
    const forma = await req('POST', '/lotes', c.tok, base(c, { linhas: [{ categoria: 'Boi', cabecas: 1 }], preco_forma: 'por_saco', preco_valor: 1 }));
    assert.equal(forma.statusCode, 400);
    const semPeso = await req('POST', '/lotes', c.tok, base(c, { linhas: [{ categoria: 'Boi', cabecas: 1 }], preco_forma: 'por_arroba', preco_valor: 300 }));
    assert.equal(semPeso.statusCode, 422);
    assert.equal(semPeso.json().code, 'ENTRADA_PRECO_SEM_PESO');
    assert.equal(await prisma().entradaAnimais.count({ where: { cliente_id: c.cliente.id } }), 0);
  });

  test('etapa 3C (D-PROD-413): fazenda sem a ativação do ledger recusa qualquer entrada (uma ou várias categorias): 409, nada gravado', async () => {
    const c = await cenario({ ativar: false });
    for (const linhas of [[{ categoria: 'Boi', cabecas: 1 }], [{ categoria: 'Boi', cabecas: 1 }, { categoria: 'Vaca', cabecas: 1 }]]) {
      const r = await req('POST', '/lotes', c.tok, base(c, { linhas }));
      assert.equal(r.statusCode, 409, r.body);
      assert.equal(r.json().code, 'REBANHO_LEDGER_INATIVO');
    }
    assert.equal(await prisma().entradaAnimais.count({ where: { cliente_id: c.cliente.id } }), 0);
  });
});

describe('EA-6 — edição da compra e correção de entrada', () => {
  test('mudar o preço recalcula o total; a entrada com várias categorias não passa pela correção', async () => {
    const c = await cenario();
    const e = (await req('POST', '/lotes', c.tok, base(c, {
      linhas: [{ categoria: 'Garrote', cabecas: 10, peso_medio_kg: 300 }, { categoria: 'Novilha', cabecas: 10, peso_medio_kg: 300 }],
      preco_forma: 'por_cabeca', preco_valor: 2000,
    }))).json();
    assert.equal(e.valor_total_compra, 40000);
    const r = await req('PATCH', `/lotes/${e.id}`, c.tok, { preco_valor: 2500, versao_esperada: e.updated_date });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().valor_total_compra, 50000);
    assert.equal(r.json().valor_por_cabeca, 2500);
    const eleg = (await req('GET', `/lotes/${e.id}/elegibilidade-correcao-entrada`, c.tok)).json();
    assert.equal(eleg.elegivel, false);
    assert.equal(eleg.motivo, 'entrada_varias_categorias');
  });
});

describe('EA-7 — correção de entrada leva a compra junto', () => {
  test('mudar cabeças e o preço no mesmo comando grava os dois e recalcula o total', async () => {
    const c = await cenario();
    const e = (await req('POST', '/lotes', c.tok, base(c, {
      linhas: [{ categoria: 'Garrote', cabecas: 10, peso_medio_kg: 300 }],
      preco_forma: 'por_cabeca', preco_valor: 2000,
    }))).json();
    assert.equal(e.valor_total_compra, 20000);
    const r = await req('POST', `/lotes/${e.id}/correcao-entrada`, c.tok, {
      operation_id: opId(), motivo: 'contagem errada', estado_esperado: { updated_date: e.updated_date },
      campos: { quantidade: 12, preco_valor: 2100, valor_comissao: 300 },
    });
    assert.equal(r.statusCode, 200, r.body);
    const l = await prisma().entradaAnimais.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: e.id } }, include: { linhas: true } });
    assert.equal(l.linhas.reduce((t, x) => t + x.cabecas, 0), 12);
    assert.equal(Number(l.preco_valor), 2100);
    assert.equal(Number(l.valor_comissao), 300);
    assert.equal(Number(l.valor_total_compra), 25200);
    assert.equal(Number(l.valor_por_cabeca), 2100);
  });
});

describe('EA-8 — correção de entrada com a linha guardada', () => {
  test('a linha guardada recebe as cabeças/peso corrigidos e mantém o peso na origem; preço por kg usa a origem', async () => {
    const c = await cenario();
    const e = (await req('POST', '/lotes', c.tok, base(c, {
      linhas: [{ categoria: 'Garrote', cabecas: 10, peso_medio_kg: 290, peso_origem_medio_kg: 300 }],
      preco_forma: 'por_kg', preco_valor: 10,
    }))).json();
    assert.equal(e.valor_total_compra, 30000);
    // só a observação muda: o total continua pela origem
    const r1 = await req('POST', `/lotes/${e.id}/correcao-entrada`, c.tok, {
      operation_id: opId(), motivo: 'anotação', estado_esperado: { updated_date: e.updated_date }, campos: { observacoes: 'ok' },
    });
    assert.equal(r1.statusCode, 200, r1.body);
    let l = await prisma().entradaAnimais.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: e.id } }, include: { linhas: true } });
    assert.equal(Number(l.valor_total_compra), 30000);
    // corrige as cabeças: a linha acompanha, o peso na origem fica
    const r2 = await req('POST', `/lotes/${e.id}/correcao-entrada`, c.tok, {
      operation_id: opId(), motivo: 'contagem', estado_esperado: { updated_date: l.updatedAt.toISOString() }, campos: { quantidade: 12 },
    });
    assert.equal(r2.statusCode, 200, r2.body);
    l = await prisma().entradaAnimais.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: e.id } }, include: { linhas: true } });
    assert.equal(l.linhas.length, 1);
    assert.equal(l.linhas[0].cabecas, 12);
    assert.equal(Number(l.linhas[0].peso_origem_medio_kg), 300);
    assert.equal(Number(l.valor_total_compra), 36000);
  });
});

describe('EA-9 — conta exata da compra (D-PROD-679)', () => {
  test('o meio arredonda para cima (1,005 → 1,01); editar sem mudar a compra não regrava o total de uma entrada antiga', async () => {
    const c = await cenario();
    const e = (await req('POST', '/lotes', c.tok, base(c, { linhas: [{ categoria: 'Garrote', cabecas: 1, peso_medio_kg: 300 }], preco_forma: 'total', preco_valor: '1.005' }))).json();
    assert.equal(e.valor_total_compra, 1.01, 'em Number dava 1,00');
    // a entrada antiga gravou o total da conta em ponto flutuante (1,00)
    await prisma().entradaAnimais.update({ where: { id: e.id }, data: { valor_total_compra: '1.00' } });
    const antigo = (await req('GET', `/lotes/${e.id}`, c.tok)).json();
    // a tela manda a compra de volta igual, junto com outra mudança: o total gravado fica
    const r = await req('PATCH', `/lotes/${e.id}`, c.tok, { preco_forma: 'total', preco_valor: '1.005', observacoes: 'só a nota', versao_esperada: antigo.updated_date });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().valor_total_compra, 1);
    // mudar o preço de fato recalcula, já na conta exata
    const r2 = await req('PATCH', `/lotes/${e.id}`, c.tok, { preco_valor: '1.015', versao_esperada: r.json().updated_date });
    assert.equal(r2.statusCode, 200, r2.body);
    assert.equal(r2.json().valor_total_compra, 1.02, 'em Number dava 1,01');
  });

  test('as contas puras: 2,5 × 0,41 = 1,03 (meio para cima) e frações de arroba sem erro de soma', () => {
    assert.equal(contasDaCompra({ cabecas: '2.5', preco_forma: 'por_cabeca', preco_valor: '0.41' }).preco_total, 1.03);
    const k = contasDaCompra({ linhas: [{ cabecas: 3, peso_medio_kg: '0.1' }, { cabecas: 3, peso_medio_kg: '0.2' }], preco_forma: 'por_kg', preco_valor: '10' });
    assert.equal(k.peso_chegada_total_kg, 0.9);
    assert.equal(k.preco_total, 9);
  });
});
