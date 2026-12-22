/**
 * Rebanho por pasto × categoria, etapa 2 — PAGAMENTO da compra de animais (conta a pagar opcional).
 * PostgreSQL real descartável, HTTP autenticado, dados sintéticos.
 *
 *  CF-1. Empresa no financeiro: à vista → conta a pagar CONFIRMADA pela Central, total = custo, 1 título no dia da
 *        entrada, ligada à entrada (`operacao_financeira_id`), descrição = rótulo da entrada.
 *  CF-2. A prazo: vencimentos gravados como títulos; soma ≠ custo → 422 e nada gravado; centavo absorvido.
 *  CF-3. Sem fornecedor → recusado (nada gravado); sem natureza → recusado.
 *  CF-4. Empresa sem financeiro → a entrada guarda o custo e não gera conta.
 *  CF-5. Repetir a criação (mesmo id do aparelho) → uma conta só.
 *  CF-6. Excluir a entrada com conta ativa → 409 ENTRADA_COM_CONTA_A_PAGAR; depois de cancelar a conta, exclui.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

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
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

const cenario = async ({ financeiro = true } = {}) => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: c, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const base = { cliente_id: c, empresa_id: empresa.id };
  const setor = await p.setor.create({ data: { ...base, numero_setor: '1', nome: 'Setor 1' } });
  const A = await p.areaPastagem.create({ data: { ...base, setor_id: setor.id, setor_nome: setor.nome, numero_area: '4', nome: 'PASTO 4', tamanho_hectares: 10 } });
  const forn = await p.fornecedor.create({ data: { ...base, numero_cadastro: '101', tipo_pessoa: 'Jurídica', nome: 'FAZ. BOA VISTA', tipos: ['fornecedor'] } });
  const nat = await p.naturezaFinanceira.create({ data: { ...base, numero: '11', tipo: 'DESPESA', nome: 'COMPRA DE ANIMAIS' } });
  const cc = await p.centroCusto.create({ data: { ...base, numero: '11', nome: 'REBANHO' } });
  if (financeiro) {
    const r = await req('PUT', '/perfis-financeiros-empresa', tok, { empresa_id: empresa.id, pais: 'BR', moeda: 'BRL', locale: 'pt-BR' });
    assert.equal(r.statusCode, 200, r.body);
  }
  return { c, tok, empresa, setor, A, forn, nat, cc };
};

/** Compra de 40 cabeças a R$ 3.000 por cabeça + R$ 2.000 de frete = custo R$ 122.000. */
const compra = (x, extra = {}) => ({
  empresa_id: x.empresa.id, setor_id: x.setor.id, area_destino_id: x.A.id, area_atual_id: x.A.id,
  data_entrada: '2027-06-10', tipo: 'Compra', status: 'Ativo',
  fornecedor_id: x.forn.id, fornecedor_nome: 'Faz. Boa Vista',
  linhas: [{ categoria: 'Garrote', sexo: 'Macho', cabecas: 40, peso_medio_kg: 300 }],
  preco_forma: 'por_cabeca', preco_valor: 3000, valor_frete: 2000,
  ...extra,
});

const contas = async (c) => prisma().operacaoFinanceira.findMany({ where: { cliente_id: c }, include: { titulos: { orderBy: { numero_parcela: 'asc' } }, rateios: true } });
const lotes = async (c) => prisma().entradaAnimais.findMany({ where: { cliente_id: c } });

describe('CF-1 — empresa no financeiro, à vista', () => {
  test('conta a pagar confirmada pela Central, total = custo, 1 título no dia da entrada, ligada à entrada', async () => {
    const x = await cenario();
    const r = await req('POST', '/lotes', x.tok, compra(x, { pagamento: { forma: 'a_vista', natureza_id: x.nat.id, centro_custo_id: x.cc.id } }));
    assert.equal(r.statusCode, 201, r.body);
    const e = r.json();
    assert.equal(e.contas.custo_total, 122000);
    assert.ok(e.operacao_financeira_id);
    const [op] = await contas(x.c);
    assert.equal(op.id, e.operacao_financeira_id);
    assert.equal(op.status, 'CONFIRMADO');
    assert.equal(op.direcao, 'PAGAR');
    assert.equal(op.conteudo, 'SEM_PRODUTOS');
    assert.equal(op.condicao, 'AVISTA');
    assert.equal(op.parceiro_id, x.forn.id);
    assert.equal(op.descricao, e.rotulo);
    assert.equal(op.descricao, 'Compra · Faz. Boa Vista · 10/06/2027');
    assert.equal(Number(op.valor_total), 122000);
    assert.equal(op.titulos.length, 1);
    assert.equal(op.titulos[0].vencimento.toISOString().slice(0, 10), '2027-06-10');
    assert.equal(Number(op.titulos[0].valor), 122000);
    assert.equal(op.titulos[0].status, 'ABERTO');
    assert.deepEqual(op.rateios.map((l) => [l.natureza_id, l.centro_custo_id, Number(l.valor)]), [[x.nat.id, x.cc.id, 122000]]);
    // a auditoria da Central foi gravada pelos núcleos (criar + confirmar)
    const audit = await prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'OperacaoFinanceira', entidade_id: op.id }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(audit.map((a) => a.acao), ['operacao_financeira.criar', 'operacao_financeira.confirmar']);
    // a entrada lida de novo traz o vínculo
    assert.equal((await req('GET', `/lotes/${e.id}`, x.tok)).json().operacao_financeira_id, op.id);
  });
});

describe('CF-2 — a prazo', () => {
  test('vencimentos viram títulos; o centavo de diferença vai para o último', async () => {
    const x = await cenario();
    const r = await req('POST', '/lotes', x.tok, compra(x, {
      pagamento: { forma: 'a_prazo', natureza_id: x.nat.id, vencimentos: [{ data: '2027-07-10', valor: 61000 }, { data: '2027-08-10', valor: 60999.99 }] },
    }));
    assert.equal(r.statusCode, 201, r.body);
    const [op] = await contas(x.c);
    assert.equal(op.condicao, 'PARCELADO');
    assert.equal(Number(op.valor_total), 122000);
    assert.deepEqual(op.titulos.map((t) => [t.vencimento.toISOString().slice(0, 10), Number(t.valor)]), [['2027-07-10', 61000], ['2027-08-10', 61000]]);
  });

  test('um vencimento só → PRAZO', async () => {
    const x = await cenario();
    const r = await req('POST', '/lotes', x.tok, compra(x, { pagamento: { forma: 'a_prazo', natureza_id: x.nat.id, vencimentos: [{ data: '2027-07-10', valor: 122000 }] } }));
    assert.equal(r.statusCode, 201, r.body);
    const [op] = await contas(x.c);
    assert.equal(op.condicao, 'PRAZO');
  });

  test('soma diferente do custo → 422 e nada gravado', async () => {
    const x = await cenario();
    const r = await req('POST', '/lotes', x.tok, compra(x, {
      pagamento: { forma: 'a_prazo', natureza_id: x.nat.id, vencimentos: [{ data: '2027-07-10', valor: 60000 }, { data: '2027-08-10', valor: 60000 }] },
    }));
    assert.equal(r.statusCode, 422, r.body);
    assert.equal(r.json().code, 'ENTRADA_PAGAMENTO_SOMA_DIFERENTE');
    assert.equal(r.json().details.esperado, '122000');
    assert.equal((await lotes(x.c)).length, 0);
    assert.equal((await contas(x.c)).length, 0);
  });

  test('vencimento anterior à entrada → recusado pela Central (422) e nada gravado', async () => {
    const x = await cenario();
    const r = await req('POST', '/lotes', x.tok, compra(x, { pagamento: { forma: 'a_prazo', natureza_id: x.nat.id, vencimentos: [{ data: '2027-06-01', valor: 122000 }] } }));
    assert.equal(r.statusCode, 422, r.body);
    assert.equal(r.json().code, 'OPERACAO_PARCELAS_INVALIDAS');
    assert.equal((await lotes(x.c)).length, 0);
    assert.equal((await contas(x.c)).length, 0);
  });
});

describe('CF-3 — recusas', () => {
  test('sem fornecedor cadastrado → ENTRADA_PAGAMENTO_SEM_FORNECEDOR, nada gravado', async () => {
    const x = await cenario();
    const r = await req('POST', '/lotes', x.tok, compra(x, { fornecedor_id: null, pagamento: { forma: 'a_vista', natureza_id: x.nat.id } }));
    assert.equal(r.statusCode, 422, r.body);
    assert.equal(r.json().code, 'ENTRADA_PAGAMENTO_SEM_FORNECEDOR');
    assert.equal((await lotes(x.c)).length, 0);
    assert.equal((await contas(x.c)).length, 0);
  });

  test('sem natureza → ENTRADA_PAGAMENTO_INVALIDO natureza_obrigatoria; sem preço → sem_custo; tipo ≠ Compra → so_compra', async () => {
    const x = await cenario();
    const semNat = await req('POST', '/lotes', x.tok, compra(x, { pagamento: { forma: 'a_vista' } }));
    assert.equal(semNat.statusCode, 422, semNat.body);
    assert.equal(semNat.json().code, 'ENTRADA_PAGAMENTO_INVALIDO');
    assert.equal(semNat.json().reason, 'natureza_obrigatoria');
    const semPreco = await req('POST', '/lotes', x.tok, compra(x, { preco_forma: null, preco_valor: null, valor_frete: null, pagamento: { forma: 'a_vista', natureza_id: x.nat.id } }));
    assert.equal(semPreco.statusCode, 422, semPreco.body);
    assert.equal(semPreco.json().reason, 'sem_custo');
    const ajuste = await req('POST', '/lotes', x.tok, compra(x, { tipo: 'Ajuste', pagamento: { forma: 'a_vista', natureza_id: x.nat.id } }));
    assert.equal(ajuste.statusCode, 422, ajuste.body);
    assert.equal(ajuste.json().reason, 'so_compra');
    assert.equal((await lotes(x.c)).length, 0);
    assert.equal((await contas(x.c)).length, 0);
  });
});

describe('CF-4 — empresa sem financeiro', () => {
  test('a entrada guarda o custo e não gera conta a pagar', async () => {
    const x = await cenario({ financeiro: false });
    const r = await req('POST', '/lotes', x.tok, compra(x, { fornecedor_id: null, pagamento: { forma: 'a_vista' } }));
    assert.equal(r.statusCode, 201, r.body);
    const e = r.json();
    assert.equal(e.operacao_financeira_id, null);
    assert.equal(e.valor_total_compra, 120000);
    assert.equal(e.contas.custo_total, 122000);
    assert.equal((await contas(x.c)).length, 0);
  });
});

describe('CF-5 — idempotência', () => {
  test('repetir a criação com o mesmo id do aparelho → um lote e uma conta a pagar', async () => {
    const x = await cenario();
    const id = randomUUID();
    const corpo = compra(x, { id, pagamento: { forma: 'a_vista', natureza_id: x.nat.id } });
    const r1 = await req('POST', '/lotes', x.tok, corpo);
    assert.equal(r1.statusCode, 201, r1.body);
    const r2 = await req('POST', '/lotes', x.tok, corpo);
    assert.equal(r2.statusCode, 201, r2.body);
    assert.equal(r2.json().id, id);
    assert.equal(r2.json().operacao_financeira_id, r1.json().operacao_financeira_id);
    assert.equal((await lotes(x.c)).length, 1);
    assert.equal((await contas(x.c)).length, 1);
  });
});

describe('CF-6 — exclusão da entrada com conta a pagar', () => {
  test('recusada enquanto a conta vale; depois de cancelada na Central, exclui', async () => {
    const x = await cenario();
    const e = (await req('POST', '/lotes', x.tok, compra(x, { pagamento: { forma: 'a_vista', natureza_id: x.nat.id } }))).json();
    const eleg = (await req('GET', `/lotes/${e.id}/elegibilidade-exclusao`, x.tok)).json();
    assert.equal(eleg.tipo, 'bloqueado');
    assert.equal(eleg.motivo, 'conta_a_pagar_vinculada');
    const d = await req('DELETE', `/lotes/${e.id}`, x.tok);
    assert.equal(d.statusCode, 409, d.body);
    assert.equal(d.json().code, 'ENTRADA_COM_CONTA_A_PAGAR');
    assert.equal(d.json().details.operacao_financeira_id, e.operacao_financeira_id);
    assert.equal((await lotes(x.c)).length, 1);

    const cancelar = await req('POST', `/operacoes-financeiras/${e.operacao_financeira_id}/cancelar`, x.tok, {
      empresa_id: x.empresa.id, operation_id: `op-${randomUUID()}`, motivo: 'compra desfeita',
    });
    assert.equal(cancelar.statusCode, 200, cancelar.body);
    const d2 = await req('DELETE', `/lotes/${e.id}`, x.tok);
    assert.equal(d2.statusCode, 204, d2.body);
  });
});

describe('CF-6b — conta a pagar retificada na Central (D-PROD-702, INT-08)', () => {
  test('a retificação que cria conta nova leva o vínculo da entrada: ela continua travada enquanto a conta nova vale', async () => {
    const x = await cenario();
    const e = (await req('POST', '/lotes', x.tok, compra(x, { pagamento: { forma: 'a_vista', natureza_id: x.nat.id } }))).json();
    const antiga = e.operacao_financeira_id;
    const [op] = await contas(x.c);
    // A nota do vendedor também trazia sal: com produto, o documento passa a mexer no estoque e a Central cria outro.
    const p = prisma();
    const sal = await p.produto.create({ data: { cliente_id: x.c, empresa_id: x.empresa.id, numero_produto: '900', nome_produto: 'Sal mineral', unidade_principal_estoque: 'KG' } });
    const galpao = await p.localEstoque.create({ data: { cliente_id: x.c, numero_local: '900', nome: 'Galpão' } });
    const r = await req('POST', `/operacoes-financeiras/${antiga}/retificar`, x.tok, {
      empresa_id: x.empresa.id, versao: op.versao, operation_id: `op-${randomUUID()}`, motivo: 'a nota trazia sal',
      direcao: 'PAGAR', conteudo: 'COM_PRODUTOS', parceiro_id: x.forn.id, data_emissao: '2027-06-10', data_operacional: '2027-06-10',
      condicao: 'AVISTA', descricao: op.descricao, efeito_fisico_confirmado: true,
      itens: [
        { tipo_item: 'SERVICO', unidade: 'UN', quantidade: '1', valor_unitario: '122000.00', descricao: 'Animais e frete' },
        { tipo_item: 'MERCADORIA', produto_id: sal.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: '100', valor_unitario: '2.00' },
      ],
      rateio_modo: 'VALOR', rateio_escopo: 'GERAL', rateios: [{ natureza_id: x.nat.id, valor: '122200.00' }],
      parcelas: [{ vencimento: '2027-06-10', valor: '122200.00' }],
    });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().retificacao.modo, 'SUBSTITUICAO');
    const nova = r.json().id;
    assert.notEqual(nova, antiga);

    const lida = (await req('GET', `/lotes/${e.id}`, x.tok)).json();
    assert.equal(lida.operacao_financeira_id, nova, 'a entrada aponta para a conta que vale');
    const d = await req('DELETE', `/lotes/${e.id}`, x.tok);
    assert.equal(d.statusCode, 409, d.body);
    assert.equal(d.json().code, 'ENTRADA_COM_CONTA_A_PAGAR');
    assert.equal(d.json().details.operacao_financeira_id, nova);
    const v = await req('PATCH', `/lotes/${e.id}`, x.tok, { preco_valor: 2500, versao_esperada: lida.updated_date });
    assert.equal(v.statusCode, 409, v.body);
    assert.equal(v.json().code, 'ENTRADA_COM_CONTA_A_PAGAR');

    // Cancelada a conta nova, a entrada fica livre como sempre.
    const c = await req('POST', `/operacoes-financeiras/${nova}/cancelar`, x.tok, { empresa_id: x.empresa.id, operation_id: `op-${randomUUID()}`, motivo: 'compra desfeita' });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await req('DELETE', `/lotes/${e.id}`, x.tok)).statusCode, 204);
  });
});

describe('CF-7 — edição da entrada com conta a pagar', () => {
  test('reenviar a compra igual passa; mudar valor/fornecedor/data → 409 até cancelar a conta na Central', async () => {
    const x = await cenario();
    const e = (await req('POST', '/lotes', x.tok, compra(x, { pagamento: { forma: 'a_vista', natureza_id: x.nat.id } }))).json();
    // o app reenvia a compra inteira em toda edição: valores iguais não travam
    const igual = await req('PATCH', `/lotes/${e.id}`, x.tok, {
      preco_forma: 'por_cabeca', preco_valor: 3000, valor_frete: 2000, fornecedor_id: x.forn.id, data_entrada: '2027-06-10',
      observacoes: 'chegou bem', versao_esperada: e.updated_date,
    });
    assert.equal(igual.statusCode, 200, igual.body);
    const atual = igual.json();
    for (const mudanca of [{ preco_valor: 2500 }, { valor_frete: 0 }]) {
      const r = await req('PATCH', `/lotes/${e.id}`, x.tok, { ...mudanca, versao_esperada: atual.updated_date });
      assert.equal(r.statusCode, 409, `${JSON.stringify(mudanca)} ${r.body}`);
      assert.equal(r.json().code, 'ENTRADA_COM_CONTA_A_PAGAR');
    }
    // Etapa 3C (D-PROD-413): toda fazenda está no ledger — a data da entrada é a do evento ENTRADA e só muda pela
    // correção da entrada (antes da conta a pagar, o PATCH já a recusa).
    const data = await req('PATCH', `/lotes/${e.id}`, x.tok, { data_entrada: '2027-06-11', versao_esperada: atual.updated_date });
    assert.equal(data.statusCode, 409, data.body);
    assert.equal(data.json().code, 'REBANHO_LEDGER_SALDO_SOMENTE_POR_EVENTO');
    assert.equal(Number((await lotes(x.c))[0].valor_total_compra), 120000);

    const cancelar = await req('POST', `/operacoes-financeiras/${e.operacao_financeira_id}/cancelar`, x.tok, {
      empresa_id: x.empresa.id, operation_id: `op-${randomUUID()}`, motivo: 'preço renegociado',
    });
    assert.equal(cancelar.statusCode, 200, cancelar.body);
    const depois = await req('PATCH', `/lotes/${e.id}`, x.tok, { preco_valor: 2500, versao_esperada: atual.updated_date });
    assert.equal(depois.statusCode, 200, depois.body);
    assert.equal(Number(depois.json().valor_total_compra), 100000);
  });
});
