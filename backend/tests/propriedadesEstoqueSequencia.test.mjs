/**
 * D-PROD-704 — sequências SORTEADAS de estoque pela API, contra PostgreSQL real. Cada caso é um cliente novo com um
 * produto comum (custo médio) e um que controla lote e validade, dois depósitos e ~15 passos: entrada (com desconto,
 * acréscimo e frete), saída (com e sem escolha do lote), transferência, ajuste de inventário, desfazer o último
 * lançamento, desfazer um do meio e saída maior que o saldo.
 *
 * A cada passo, contra uma conta feita à parte só com o que foi pedido:
 *  - o saldo de cada depósito (lido pela API, somando os lotes e somando os movimentos) é o esperado e nunca é negativo;
 *  - o pedido recusado não muda nada.
 * No fim: o diagnóstico de integridade sai sem achados (inclui EST-R, a reconciliação, e EST-R-CUSTO, que refaz o custo
 * do zero e compara com o gravado); depois tudo é desfeito, do último ao primeiro, e o saldo volta a zero.
 *
 * Falhou? A mensagem traz a semente e os passos: `SEMENTE=<n> CASOS=1 npm run test:backend -- propriedadesEstoqueSequencia`.
 */
import { before, after } from 'node:test';
import assert from 'node:assert/strict';

import { Dec } from '../src/modules/financeiro/decimalFinanceiro.js';
import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { conferirInvariantes } from './estoqueP1MCenario.mjs';
import { codigo, montarTenant, opId, prisma } from './gestaoP3Cenario.mjs';
import { entrada, limpo, linhaEstoque, motivos, saida, usarApp } from './diagnosticoIntegridadeApoio.mjs';
import { paraAlguns } from './gerador.mjs';

const SEQUENCIAS = 10;
const PASSOS = 15;
const LOTES = Object.freeze({ L1: '2027-05-31', L2: '2027-12-31', L3: '2028-06-30' });

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof usarApp>} */
let A;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  A = usarApp(app);
});
after(async () => {
  await app.close();
  await encerrar();
});

/**
 * @typedef {{ tipo: 'entradas'|'saidas'|'ajustes'|'transferencia', id: string, produto: any, efeitos: Array<[any, any]> }} Lancamento
 * efeitos: [depósito, quantidade com sinal]
 */

const montar = async () => {
  const s = await montarTenant(app);
  const e = s.e1;
  await A.ok(A.req('PATCH', `/produtos/${e.milho.id}`, s.token, { controla_lote: true, controla_validade: true }));
  return {
    s, e, m: await motivos(s), locais: [{ ...s.local, nome: 'depósito 1' }, { ...s.local2, nome: 'depósito 2' }], produtos: [{ ...e.sal, lote: false }, { ...e.milho, lote: true }],
    /** @type {Lancamento[]} */ feitos: [], /** @type {string[]} */ passos: [], saldos: new Map(),
  };
};
const chave = (produto, local) => `${produto.id}|${local.id}`;
const saldoDe = (x, produto, local) => x.saldos.get(chave(produto, local)) ?? new Dec(0);
const aplicar = (x, produto, efeitos, sinal = 1) => {
  for (const [local, q] of efeitos) x.saldos.set(chave(produto, local), saldoDe(x, produto, local).plus(q.times(sinal)));
};

/** O saldo do produto em cada depósito, por três caminhos, é o da conta à parte. */
const conferir = async (x, produto, passo) => {
  for (const local of x.locais) {
    const esperado = saldoDe(x, produto, local).toFixed(4);
    const onde = { cliente_id: x.s.c, produto_id: produto.id };
    const [tela, lotes, entrou, saiu] = await Promise.all([
      A.ok(A.req('GET', `/estoque/ajustes/saldo?empresa_id=${x.e.id}&produto_id=${produto.id}&local_estoque_id=${local.id}`, x.s.token)),
      prisma().estoqueLoteNota.aggregate({ _sum: { quantidade_disponivel: true }, where: { ...onde, local_estoque_id: local.id } }),
      prisma().movimentacaoEstoque.aggregate({ _sum: { quantidade: true }, where: { ...onde, tipo_movimentacao: 'Entrada', local_estoque_destino: local.id } }),
      prisma().movimentacaoEstoque.aggregate({ _sum: { quantidade: true }, where: { ...onde, tipo_movimentacao: 'Saída', local_estoque_origem: local.id } }),
    ]);
    const movimentos = new Dec(entrou._sum.quantidade ?? 0).minus(saiu._sum.quantidade ?? 0);
    assert.deepEqual(
      { tela: new Dec(tela.saldo).toFixed(4), lotes: new Dec(lotes._sum.quantidade_disponivel ?? 0).toFixed(4), movimentos: movimentos.toFixed(4) },
      { tela: esperado, lotes: esperado, movimentos: esperado }, `${passo}: saldo de ${produto.nome_produto} em ${local.nome}`,
    );
  }
  await conferirInvariantes(x.s, passo);
};

/** Lançamento aceito: entra na conta e na pilha. */
const anotar = (x, tipo, id, produto, efeitos) => {
  aplicar(x, produto, efeitos);
  x.feitos.push({ tipo, id, produto, efeitos });
};

const desfazer = async (x, l) => {
  if (l.tipo === 'transferencia') {
    return A.req('POST', `/movimentacoes-estoque/${l.id}/cancelar-transferencia`, x.s.token, { empresa_id: x.e.id, motivo: 'sorteio', operation_id: opId() });
  }
  const atual = await A.ok(A.req('GET', `/estoque/${l.tipo}/${l.id}?empresa_id=${x.e.id}`, x.s.token));
  return A.req('POST', `/estoque/${l.tipo}/${l.id}/excluir`, x.s.token, { empresa_id: x.e.id, versao: atual.versao, motivo: 'sorteio', operation_id: opId() });
};
const tirar = (x, l) => {
  aplicar(x, l.produto, l.efeitos, -1);
  x.feitos.splice(x.feitos.indexOf(l), 1);
};

/** Cada passo leva o seu número: dois iguais por sorteio não são o mesmo lançamento em dobro (TRV-007). */
const nota = (x) => ({ observacao: `passo ${x.passos.length}` });
const quantidade = (g, max) => g.decimal(max, g.int(0, 4)).plus('0.0001');
/** Parte de um saldo: às vezes ele todo. */
const parteDe = (g, saldo) => (g.chance(0.2) ? saldo : Dec.max(saldo.times(g.int(1, 99)).dividedBy(100).toDecimalPlaces(4, Dec.ROUND_DOWN), '0.0001'));
const dia = (g) => `2027-06-${String(g.int(1, 15)).padStart(2, '0')}`;
const ajuste = (g, tipoValorMaximo) => (g.chance(0.5) ? { tipo: 'PERCENTUAL', percentual: g.decimal(60, 6).toFixed() } : { tipo: 'VALOR', valor: g.decimal(tipoValorMaximo, 2).toFixed() });
const comSaldo = (x) => x.produtos.flatMap((p) => x.locais.map((l) => [p, l])).filter(([p, l]) => saldoDe(x, p, l).gt(0));

/** Os passos possíveis; cada um devolve o produto mexido. */
const PASSO = {
  entrada: async (g, x) => {
    const produto = g.um(x.produtos);
    const lote = g.um(Object.keys(LOTES));
    const efeitos = (g.chance(0.3) ? x.locais : [g.um(x.locais)]).map((local) => /** @type {[any, any]} */ ([local, quantidade(g, 500)]));
    const itens = efeitos.map(([local, q]) => {
      const custo = g.decimal(40, g.int(0, 8)).plus('0.5');
      const tetoDoDesconto = Math.floor(q.times(custo).toNumber() / 2);
      return linhaEstoque(produto, local, 'KG', q.toFixed(), {
        custo_unitario: custo.toFixed(), ...(produto.lote ? { lote_fabricante: lote, data_validade: LOTES[lote] } : {}),
        ...(tetoDoDesconto > 0 && g.chance(0.3) ? { desconto: ajuste(g, tetoDoDesconto) } : {}), ...(g.chance(0.3) ? { acrescimo: ajuste(g, 90) } : {}),
      });
    });
    const despesas = g.chance(0.4) ? [{ tipo: 'FRETE', valor: g.decimal(300, 2).plus('0.01').toFixed(), criterio: g.um(['VALOR', 'QUANTIDADE']) }] : [];
    x.passos.push(`entrada ${produto.nome_produto} ${itens.map((i, n) => `${efeitos[n][0].nome} ${i.quantidade} a ${i.custo_unitario} ${i.lote_fabricante ?? ''} desconto ${JSON.stringify(i.desconto ?? 0)} acréscimo ${JSON.stringify(i.acrescimo ?? 0)}`).join('; ')} frete ${despesas[0]?.valor ?? 0}`);
    const d = await entrada(x.s, x.m, x.e, itens, { data_entrada: dia(g), despesas, ...nota(x) });
    anotar(x, 'entradas', d.id, produto, efeitos);
    return produto;
  },
  saida: async (g, x) => {
    const [produto, local] = g.um(comSaldo(x));
    const q = parteDe(g, saldoDe(x, produto, local));
    let lotes;
    if (produto.lote && g.chance(0.5)) {
      // Escolha manual, do lote que vence por último para o primeiro (o contrário do automático).
      const r = await A.ok(A.req('GET', `/estoque/lotes-disponiveis?empresa_id=${x.e.id}&produto_id=${produto.id}&local_estoque_id=${local.id}`, x.s.token));
      let falta = q;
      lotes = [];
      for (const l of [...r.lotes].reverse()) {
        const parte = Dec.min(falta, l.quantidade_disponivel);
        if (parte.gt(0)) lotes.push({ estoque_lote_nota_id: l.id, quantidade: parte.toFixed() });
        falta = falta.minus(parte);
      }
      assert.equal(falta.toFixed(4), '0.0000', 'os lotes disponíveis cobrem o saldo');
    }
    x.passos.push(`saída ${produto.nome_produto} ${local.nome} ${q}${lotes ? ` (${lotes.length} lote(s) escolhido(s))` : ''}`);
    const d = await saida(x.s, x.m, x.e, [linhaEstoque(produto, local, 'KG', q.toFixed(), lotes ? { lotes } : {})], { data_saida: dia(g), ...nota(x) });
    anotar(x, 'saidas', d.id, produto, [[local, q.negated()]]);
    return produto;
  },
  transferencia: async (g, x) => {
    const [produto, de] = g.um(comSaldo(x));
    const para = x.locais.find((l) => l !== de);
    const q = parteDe(g, saldoDe(x, produto, de));
    x.passos.push(`transferência ${produto.nome_produto} ${de.nome} → ${para.nome} ${q}`);
    const r = await A.ok(A.req('POST', '/movimentacoes-estoque/comandos/transferencia-locais', x.s.token, {
      operation_id: opId(), empresa_id: x.e.id, produto_id: produto.id, local_origem_id: de.id, local_destino_id: para.id, quantidade: q.toNumber(), observacoes: nota(x).observacao,
    }), 201);
    anotar(x, 'transferencia', r.movimentacao_saida.id, produto, [[de, q.negated()], [para, q]]);
    return produto;
  },
  ajuste: async (g, x) => {
    const [produto, local] = g.um(comSaldo(x));
    const saldo = saldoDe(x, produto, local);
    const contada = g.chance(0.5) ? saldo.minus(parteDe(g, saldo)) : saldo.plus(quantidade(g, 50));
    const linha = { ...linhaEstoque(produto, local, 'KG'), quantidade_contada: contada.toFixed() };
    delete linha.quantidade;
    if (produto.lote && contada.gt(saldo)) {
      // O lote que já está no depósito entra pelo custo dele; o novo precisa do custo.
      const lote = g.um(Object.keys(LOTES));
      const jaTem = await prisma().estoqueLoteNota.count({ where: { cliente_id: x.s.c, produto_id: produto.id, local_estoque_id: local.id, lote_fabricante: lote, status: { not: 'Estornado' } } });
      Object.assign(linha, { lote_fabricante: lote, data_validade: LOTES[lote], ...(jaTem ? {} : { custo_unitario: '7.25' }) });
    }
    x.passos.push(`ajuste ${produto.nome_produto} ${local.nome} ${saldo} → ${contada} ${linha.lote_fabricante ?? ''}`);
    const d = await A.ok(A.req('POST', '/estoque/ajustes', x.s.token, { empresa_id: x.e.id, operation_id: opId(), itens: [linha], ...nota(x) }), 201);
    anotar(x, 'ajustes', d.id, produto, [[local, contada.minus(saldo)]]);
    return produto;
  },
  desfazerUltimo: async (g, x) => {
    const l = x.feitos[x.feitos.length - 1];
    x.passos.push(`desfaz o último (${l.tipo} ${l.produto.nome_produto})`);
    await A.ok(desfazer(x, l));
    tirar(x, l);
    return l.produto;
  },
  desfazerDoMeio: async (g, x) => {
    const n = g.int(0, x.feitos.length - 1);
    const l = x.feitos[n];
    // Só sai o que não tem outro lançamento em vigor do mesmo produto, depois dele, num dos depósitos dele (D-PROD-314).
    const temPosterior = x.feitos.slice(n + 1).some((d) => d.produto === l.produto && d.efeitos.some(([a]) => l.efeitos.some(([b]) => a === b)));
    x.passos.push(`desfaz o ${n + 1}º de ${x.feitos.length} (${l.tipo} ${l.produto.nome_produto}), ${temPosterior ? 'com' : 'sem'} lançamento depois`);
    const r = await desfazer(x, l);
    if (temPosterior) {
      // Com uma contagem de inventário depois, a recusa é a dela (D-PROD-273).
      assert.equal(r.statusCode, 409, r.body);
      assert.ok(['ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR', 'ESTOQUE_EXCLUSAO_RECALCULO_INVIAVEL'].includes(codigo(r)), r.body);
    } else {
      assert.equal(r.statusCode, 200, r.body);
      tirar(x, l);
    }
    return l.produto;
  },
  saidaDemais: async (g, x) => {
    const [produto, local] = g.um(comSaldo(x));
    const q = saldoDe(x, produto, local).plus(quantidade(g, 5));
    x.passos.push(`saída maior que o saldo ${produto.nome_produto} ${local.nome} ${q}`);
    const r = await A.req('POST', '/estoque/saidas', x.s.token, { empresa_id: x.e.id, operation_id: opId(), motivo_id: x.m.perda, data_saida: dia(g), itens: [linhaEstoque(produto, local, 'KG', q.toFixed())] });
    assert.ok([409, 422].includes(r.statusCode), r.body);
    return produto;
  },
};

const sortearPasso = (g, x) => {
  if (!comSaldo(x).length || g.chance(0.25)) return 'entrada';
  return g.um(['saida', 'saida', 'transferencia', 'transferencia', 'ajuste', 'ajuste', 'desfazerUltimo', 'desfazerDoMeio', 'saidaDemais'].filter((p) => !p.startsWith('desfazer') || x.feitos.length));
};

paraAlguns('sequência sorteada: saldo = conta à parte a cada passo; custo refeito = gravado no fim; desfazer tudo zera', SEQUENCIAS, async (g) => {
  const x = await montar();
  try {
    for (let n = 1; n <= PASSOS; n += 1) {
      const produto = await PASSO[sortearPasso(g, x)](g, x);
      await conferir(x, produto, `passo ${n}`);
    }
    await limpo(x.s, 'no fim da sequência');
    while (x.feitos.length) await PASSO.desfazerUltimo(g, x);
    for (const produto of x.produtos) await conferir(x, produto, 'tudo desfeito');
    for (const [k, saldo] of x.saldos) assert.equal(saldo.toFixed(4), '0.0000', k);
    await limpo(x.s, 'tudo desfeito');
  } catch (erro) {
    erro.message += `\nPassos:\n${x.passos.map((p, i) => `  ${i + 1}. ${p}`).join('\n')}`;
    throw erro;
  }
});
