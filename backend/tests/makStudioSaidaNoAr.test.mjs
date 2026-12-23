/** D-PROD-813 — erros achados no caminho da saída de estoque que já está no ar, provados pelas rotas reais contra PostgreSQL. */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma, recusou } from './makStudioApoio.mjs';

let app; let A; let chamar; let criar; let publicar; let produto; let deposito;
const M = (campos, extra = {}) => ({ formato: 1, tipo: 'modulo', nome: `Uso ${randomUUID().slice(0, 6)}`, nome_plural: 'Usos', categoria: 'operacao', titulo: ['c_produto'], fluxo: { confirmacao: true }, campos, ...extra });
const BASE = [{ id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true }, { id: 'c_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito', obrigatorio: true }];
const PESO = { id: 'c_q', tipo: 'peso', unidade: 'kg', rotulo: 'Quanto usou', obrigatorio: true };
const comSaida = (quantidade, liga = {}) => M([...BASE, ...quantidade], { integracoes: [{ id: 'i_s', tipo: 'estoque.saida', liga: { produto: { campo: 'c_produto' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_q' }, ...liga } }] });
const paraTodos = async (doc) => certo(await publicar(A.admin, certo(await publicar(A.admin, await criar(A.admin, { documento: doc }))).definicao, 'todos')).definicao;
const comando = (d, corpo) => chamar(A.admin, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real, empresa_id: A.empresa.id, ambiente: 'real', ...corpo });
const agir = (d, r, acao, o = {}) => comando(d, { registro_id: r.id, versao_registro: r.versao, acao, ...o });
const confirmado = async (d, valores, o = {}) => {
  const r = await comando(d, { registro_id: randomUUID(), acao: 'criar', valores: { c_produto: { id: produto.id }, c_deposito: { id: deposito.id }, ...valores } });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return certo(await agir(d, r.corpo.registro, 'confirmar', o)).registro;
};
const propostas = async () => certo(await chamar(A.admin, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}`)).propostas;
const decidir = (p, como) => chamar(A.admin, 'POST', `/plataforma/propostas/${p.id}/${como}`, { empresa_id: A.empresa.id });
const estados = async (d, r) => certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}?modulo_id=${d.id}&empresa_id=${A.empresa.id}&ambiente=real`)).efeitos.map((e) => e.estado);
const saidas = () => prisma().saidaEstoque.findMany({ where: { cliente_id: A.c }, include: { itens: true }, orderBy: { createdAt: 'desc' } });
const excluirSaida = async (s) => assert.ok((await chamar(A.admin, 'POST', `/estoque/saidas/${s.id}/excluir`, { empresa_id: A.empresa.id, versao: s.versao, motivo: 'engano', operation_id: op() })).status < 300);
const restaurarSaida = async (s) => { const item = certo(await chamar(A.admin, 'GET', '/lixeira?tipo=SaidaEstoque')).itens.find((x) => x.registro_id === s.id); certo(await chamar(A.admin, 'POST', `/lixeira/${item.id}/restaurar`)); };

before(async () => {
  process.env[CHAVE] = '*';
  process.env.MAK_STUDIO_EFEITOS_LIGADOS = 'estoque.saida';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  ({ chamar, criar, publicar } = cenarioDoStudio(app));
  A = await cenarioDoStudio(app).montar();
  produto = await prisma().produto.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, unidade_principal_estoque: 'KG', numero_produto: 'P-1', nome_produto: 'Sal' } });
  await prisma().produtoUnidadeConversao.create({ data: { cliente_id: A.c, produto_id: produto.id, sigla: 'M3', operacao: 'MULTIPLICA', fator: '1000' } });
  deposito = await prisma().localEstoque.create({ data: { cliente_id: A.c, numero_local: '9001', nome: 'Galpão' } });
  const compra = certo(await chamar(A.admin, 'GET', '/estoque/motivos-entrada')).items.find((m) => m.nome === 'Compra').id;
  await chamar(A.admin, 'PUT', '/perfis-financeiros-empresa', { empresa_id: A.empresa.id, pais: 'BR', moeda: 'BRL', locale: 'pt-BR' });
  const e = await chamar(A.admin, 'POST', '/estoque/entradas', { empresa_id: A.empresa.id, operation_id: op(), motivo_id: compra, data_entrada: '2026-01-01', itens: [{ produto_id: produto.id, local_estoque_id: deposito.id, unidade: 'KG', quantidade: '10000', custo_unitario: '3' }] });
  assert.equal(e.status, 201, JSON.stringify(e.corpo));
});
beforeEach(async () => { await prisma().propostaAutomacao.deleteMany({ where: { cliente_id: A.c } }); });
after(async () => { delete process.env[CHAVE]; delete process.env.MAK_STUDIO_EFEITOS_LIGADOS; await limparBanco(); await app.close(); await encerrar(); });

test('quantidade com mais casas do que o Estoque guarda: entra arredondada como o Estoque arredonda, em vez de nunca ser aceita', async () => {
  const d = await paraTodos(comSaida([{ ...PESO, casas: 6 }]));
  await confirmado(d, { c_q: '1.234567' });
  const [p] = await propostas();
  assert.equal(p.corpo.itens[0].quantidade, '1.2346');
  assert.equal(certo(await decidir(p, 'confirmar')).confirmada, true);
  assert.equal(Number((await saidas())[0].itens[0].quantidade), 1.2346);
  // O que some no arredondamento não vira saída de nada.
  const r = await comando(d, { registro_id: randomUUID(), acao: 'criar', valores: { c_produto: { id: produto.id }, c_deposito: { id: deposito.id }, c_q: '0.000001' } });
  recusou(await agir(d, r.corpo.registro, 'confirmar'), 409, 'efeito_sem_quantidade');
});

test('uma conta que mistura medidas (kg × R$) não vira quantidade em KG', async () => {
  const conta = { id: 'c_q', tipo: 'formula', rotulo: 'Peso vezes preço', formula: { op: 'multiplicar', args: [{ campo: 'c_kg' }, { campo: 'c_preco' }] } };
  const d = await criar(A.admin, { documento: comSaida([{ id: 'c_kg', tipo: 'peso', unidade: 'kg', rotulo: 'Peso' }, { id: 'c_preco', tipo: 'monetario', rotulo: 'Preço' }, conta]) });
  const r = await publicar(A.admin, d);
  assert.equal(r.status, 400, 'publicou, e 10 kg a R$ 3 sairiam como 30 KG');
  assert.match(r.corpo.message, /Quantidade/);
});

test('sem campo de data, a saída é do dia em que a pessoa confirmou no aparelho, e não do dia em que subiu', async () => {
  const d = await paraTodos(comSaida([PESO]));
  const quando = new Date(Date.now() - 3 * 86_400_000).toISOString();
  await confirmado(d, { c_q: '2' }, { criado_no_aparelho: quando });
  const [p] = await propostas();
  const fuso = (await prisma().empresa.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id: A.empresa.id } } })).fuso_horario || 'UTC';
  assert.equal(p.corpo.data_saida, new Intl.DateTimeFormat('en-CA', { timeZone: fuso }).format(new Date(quando)));
});

test('m³ no campo e M3 no produto são a mesma unidade', async () => {
  const d = await paraTodos(comSaida([{ id: 'c_q', tipo: 'volume', unidade: 'm³', rotulo: 'Volume', obrigatorio: true }]));
  await confirmado(d, { c_q: '1.5' });
  const [p] = await propostas();
  assert.equal(certo(await decidir(p, 'confirmar')).confirmada, true);
  assert.equal(Number((await saidas())[0].itens[0].quantidade_estoque), 1500);
});

test('registro cancelado cuja saída volta da lixeira: o registro diz que ela vale, e não que foi desfeita', async () => {
  const d = await paraTodos(comSaida([PESO]));
  const r = await confirmado(d, { c_q: '7' });
  certo(await decidir((await propostas())[0], 'confirmar'));
  const [s] = await saidas();
  await excluirSaida(s);
  certo(await agir(d, r, 'cancelar', { motivo: 'engano' }));
  assert.deepEqual(await estados(d, r), ['desfeito']);
  await restaurarSaida(s);
  assert.deepEqual(await estados(d, r), ['lancado']);
});

test('lançamento pronto que já venceu não é dito como esperando, e o de data futura não vence antes do dia dele', async () => {
  const d = await paraTodos(comSaida([PESO, { id: 'c_dia', tipo: 'data', rotulo: 'Dia' }], { data: { campo: 'c_dia' } }));
  const r = await confirmado(d, { c_q: '1' });
  await prisma().propostaAutomacao.updateMany({ where: { cliente_id: A.c, origem: r.id }, data: { vence_em: new Date(Date.now() - 1000) } });
  assert.deepEqual([await estados(d, r), await propostas()], [['vencido'], []]);
  const longe = new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10);
  await confirmado(d, { c_q: '1', c_dia: longe });
  assert.ok((await propostas())[0].vence_em > longe);
});

test('confirmação que ficou pela metade: cancelar o registro diz o que fazer', async () => {
  const d = await paraTodos(comSaida([PESO]));
  const r = await confirmado(d, { c_q: '1' });
  await prisma().propostaAutomacao.updateMany({ where: { cliente_id: A.c, origem: r.id }, data: { situacao: 'CONFIRMANDO', decidida_em: new Date(Date.now() - 10 * 60_000) } });
  const x = await agir(d, r, 'cancelar', { motivo: 'engano' });
  recusou(x, 409, 'efeito_lancado');
  assert.match(x.corpo.message, /confirme de novo/);
  // E confirmando de novo, com o mesmo recibo, sai uma saída só.
  const antes = (await saidas()).length;
  assert.equal(certo(await decidir((await propostas())[0], 'confirmar')).confirmada, true);
  assert.equal((await saidas()).length, antes + 1);
});

test('cancelar o registro no mesmo instante em que alguém confirma: nunca sobra saída de registro cancelado', async () => {
  const d = await paraTodos(comSaida([PESO]));
  for (let i = 0; i < 6; i += 1) {
    const antes = (await saidas()).length;
    const r = await confirmado(d, { c_q: '1' });
    const [p] = (await propostas()).filter((x) => x.titulo.endsWith(`nº ${r.numero}`));
    const [, c] = await Promise.all([decidir(p, 'confirmar'), agir(d, r, 'cancelar', { motivo: 'engano' })]);
    const saiu = (await saidas()).length - antes;
    assert.ok(c.status === 200 ? saiu === 0 : saiu === 1, `cancelou ${c.status}, saiu ${saiu}`);
  }
});
