/** D-PROD-776 — erros achados na revisão do MAK Studio: unidade da saída no Estoque, saída restaurada e conta que não dá número. */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma, recusou } from './makStudioApoio.mjs';

let app; let A; let chamar; let criar; let publicar; let produto; let deposito;
const M = (campos, extra = {}) => ({ formato: 1, tipo: 'modulo', nome: `M ${randomUUID().slice(0, 6)}`, titulo: [], campos, ...extra });
const emTeste = async (doc) => certo(await publicar(A.admin, await criar(A.admin, { documento: doc }))).definicao;
const paraTodos = async (doc) => certo(await publicar(A.admin, await emTeste(doc), 'todos')).definicao;
const cmd = (d, o, token = A.admin) => chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real, empresa_id: A.empresa.id, ambiente: 'real', ...o });
const tentar = (d, valores, o = {}, token) => cmd(d, { registro_id: randomUUID(), acao: 'criar', valores, ...o }, token);
const novo = async (d, valores) => { const r = await tentar(d, valores); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo.registro; };
const agir = (d, r, acao, o = {}) => cmd(d, { registro_id: r.id, versao_registro: r.versao, acao, ...o });
const propostas = async () => certo(await chamar(A.admin, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}`)).propostas;
const decidir = (p, como) => chamar(A.admin, 'POST', `/plataforma/propostas/${p.id}/${como}`, { empresa_id: A.empresa.id });
/** Módulo que deixa uma saída pronta; `quantidade` é o campo c_q (e o que ele precisar). */
const comSaida = (quantidade, extra = [], liga = {}, x = {}) => M([
  { id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true }, { id: 'c_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito', obrigatorio: true }, ...quantidade, ...extra,
], { fluxo: { confirmacao: true }, integracoes: [{ id: 'i_s', tipo: 'estoque.saida', liga: { produto: { campo: 'c_produto' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_q' }, ...liga } }], ...x });
const PESO = { id: 'c_q', tipo: 'peso', rotulo: 'Peso' };
const base = () => ({ c_produto: { id: produto.id }, c_deposito: { id: deposito.id } });
const confirmado = async (d, v) => certo(await agir(d, await novo(d, { ...base(), ...v }), 'confirmar')).registro;

before(async () => {
  process.env[CHAVE] = '*';
  process.env.MAK_STUDIO_EFEITOS_LIGADOS = 'estoque.saida';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  ({ chamar, criar, publicar } = cenarioDoStudio(app));
  A = await cenarioDoStudio(app).montar();
  produto = await prisma().produto.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, unidade_principal_estoque: 'KG', numero_produto: 'P-1', nome_produto: 'Sal' } });
  deposito = await prisma().localEstoque.create({ data: { cliente_id: A.c, numero_local: '9001', nome: 'Galpão' } });
  const compra = certo(await chamar(A.admin, 'GET', '/estoque/motivos-entrada')).items.find((m) => m.nome === 'Compra').id;
  await chamar(A.admin, 'PUT', '/perfis-financeiros-empresa', { empresa_id: A.empresa.id, pais: 'BR', moeda: 'BRL', locale: 'pt-BR' });
  const e = await chamar(A.admin, 'POST', '/estoque/entradas', { empresa_id: A.empresa.id, operation_id: op(), motivo_id: compra, data_entrada: '2026-12-01', itens: [{ produto_id: produto.id, local_estoque_id: deposito.id, unidade: 'KG', quantidade: '10000', custo_unitario: '3' }] });
  assert.equal(e.status, 201, JSON.stringify(e.corpo));
});
beforeEach(async () => { await prisma().propostaAutomacao.deleteMany({ where: { cliente_id: A.c } }); });
after(async () => { delete process.env[CHAVE]; delete process.env.MAK_STUDIO_EFEITOS_LIGADOS; await limparBanco(); await app.close(); await encerrar(); });

const itensEmToneladas = { id: 'c_i', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'c_p', tipo: 'peso', unidade: 't', rotulo: 'Peso' }] };
const total = (extra = {}) => ({ id: 'c_q', tipo: 'totalizador', rotulo: 'Total', total: { itens: 'c_i', campo: 'c_p', operacao: 'soma' }, ...extra });
const CINCO_T = { c_i: [{ linha_id: 'a', valores: { c_p: '5' } }] };

test('total de itens em toneladas não vira a mesma quantidade em KG no Estoque', async () => {
  const d = await paraTodos(comSaida([itensEmToneladas, total()]));
  await confirmado(d, CINCO_T);
  const [p] = await propostas();
  assert.deepEqual([p.corpo.itens[0].quantidade, p.corpo.itens[0].unidade], ['5', 'T']);
});
test('total ou conta declarado em kg, feito de toneladas: só publica com a conversão escrita na conta', async () => {
  const publica = async (doc) => (await publicar(A.admin, await criar(A.admin, { documento: doc }))).status;
  assert.equal(await publica(M([itensEmToneladas, total({ grandeza: 'massa', unidade: 'kg' })])), 400, 'grava "5 kg" para 5 toneladas');
  assert.equal(await publica(M([{ id: 'c_a', tipo: 'peso', unidade: 't', rotulo: 'A' }, { id: 'c_f', tipo: 'formula', rotulo: 'F', grandeza: 'massa', unidade: 'kg', formula: { op: 'multiplicar', args: [{ campo: 'c_a' }, { valor: '2' }] } }])), 400);
  assert.equal(await publica(M([{ id: 'c_a', tipo: 'peso', unidade: 't', rotulo: 'A' }, { id: 'c_f', tipo: 'formula', rotulo: 'F', grandeza: 'massa', unidade: 'kg', formula: { op: 'multiplicar', args: [{ campo: 'c_a' }, { valor: '1000' }] } }])), 200);
  // O texto comparado numa condição não é fator nem quebra a conferência.
  const se = (fator) => M([{ id: 'c_t', tipo: 'texto_curto', rotulo: 'Tipo' }, { id: 'c_a', tipo: 'peso', unidade: 't', rotulo: 'A' }, { id: 'c_f', tipo: 'formula', rotulo: 'F', grandeza: 'massa', unidade: 'kg', formula: { op: 'se', condicao: { campo: 'c_t', op: 'igual', valor: 'carga' }, args: [{ op: 'multiplicar', args: [{ campo: 'c_a' }, { valor: fator }] }, { valor: '0' }] } }]);
  assert.deepEqual([await publica(se('1000')), await publica(se('2'))], [200, 400]);
});
test('saída excluída no Estoque e restaurada pela lixeira: cancelar o registro ainda é recusado', async () => {
  const d = await paraTodos(comSaida([PESO]));
  const r = await confirmado(d, { c_q: '7' });
  certo(await decidir((await propostas())[0], 'confirmar'));
  const s = await prisma().saidaEstoque.findFirst({ where: { cliente_id: A.c, status: 'CONFIRMADA' } });
  assert.ok((await chamar(A.admin, 'POST', `/estoque/saidas/${s.id}/excluir`, { empresa_id: A.empresa.id, versao: s.versao, motivo: 'engano', operation_id: op() })).status < 300);
  const item = certo(await chamar(A.admin, 'GET', '/lixeira?tipo=SaidaEstoque')).itens.find((x) => x.registro_id === s.id);
  certo(await chamar(A.admin, 'POST', `/lixeira/${item.id}/restaurar`));
  assert.equal(await prisma().saidaEstoque.count({ where: { cliente_id: A.c, status: 'CONFIRMADA' } }), 1, 'a saída voltou a valer');
  recusou(await agir(d, r, 'cancelar', { motivo: 'engano' }), 409, 'efeito_lancado');
});
test('conta que resulta em data ou texto não publica', async () => {
  const d = await criar(A.admin, { documento: M([{ id: 'c_d', tipo: 'data', rotulo: 'Dia' }, { id: 'c_f', tipo: 'formula', rotulo: 'Conta', formula: { campo: 'c_d' } }]) });
  const r = await publicar(A.admin, d);
  assert.equal(r.status, 400);
  assert.match(r.corpo.message, /não dá um número/);
});
