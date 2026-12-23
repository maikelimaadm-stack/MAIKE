/**
 * D-PROD-797 — os relatórios enxergam o que foi criado no MAK Studio dentro dos cadastros e o que um módulo aponta, pelas
 * rotas reais e contra PostgreSQL: o campo criado no produto aparece em Produtos e no movimento do estoque, a venda mostra a
 * cidade do cliente, e quem não vê o de lá não vê a coluna ligada.
 */
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { camposDoProduto } from '../../tests/apoio/definicoesDeTeste.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma } from './makStudioApoio.mjs';

let app; let A; let B; let chamar; let criar; let publicar; let cliente; let venda; let produto; let parceiro; let joana;
const paraTodos = async (documento, t = A) => certo(await publicar(t.admin, certo(await publicar(t.admin, await criar(t.admin, { documento }))).definicao, 'todos')).definicao;
const lancar = async (m, valores, extra = {}) => {
  const r = await chamar(A.admin, 'POST', '/studio/registros', { operation_id: op(), modulo_id: m.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: randomUUID(), acao: 'criar', valores, ...extra });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.corpo));
  return r.corpo.registro;
};
const lista = (fonte, campos, o = {}) => ({ ...relatorioVazio('x'), fonte, colunas: campos.map((campo, i) => ({ id: `c${i}`, campo })), ...o });
const gerar = (doc, token = A.admin, t = A) => chamar(token, 'POST', '/plataforma/relatorios/gerar', { empresa_id: t.empresa.id, documento: doc });
const linhasDe = async (...p) => certo(await gerar(...p)).linhas.map((l) => Object.values(l.valores));
const fontesDe = async (token = A.admin) => certo(await chamar(token, 'GET', '/plataforma/relatorios/montador')).existe.fontes;
const nomes = (f) => Object.fromEntries((f?.campos ?? []).map((c) => [c.id, c.nome]));

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  B = await cena.montar();
  parceiro = await prisma().fornecedor.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_cadastro: '901', nome: 'Agro Forte', tipo_pessoa: 'Jurídica', cidade: 'Sorriso', telefone: '65 9999' } });
  await paraTodos(camposDoProduto());
  await paraTodos({
    formato: 1, tipo: 'extensao', alvo: 'parceiro', nome: 'Campos de Parceiros',
    campos: [
      { id: 'c_regiao', tipo: 'lista', rotulo: 'Região', opcoes: [{ id: 'o_n', rotulo: 'Norte' }, { id: 'o_s', rotulo: 'Sul' }] },
      { id: 'c_visita', tipo: 'data_hora', rotulo: 'Última visita' }, { id: 'c_zap', tipo: 'telefone', rotulo: 'WhatsApp' }, { id: 'c_cpf', tipo: 'texto_curto', rotulo: 'Outro número' },
    ],
  });
  await prisma().empresa.update({ where: { cliente_id_id: { cliente_id: A.c, id: A.empresa.id } }, data: { fuso_horario: 'America/Cuiaba' } });
  await prisma().fornecedor.update({ where: { id: parceiro.id }, data: { extras: { c_regiao: 'o_n', c_visita: '2026-12-20T02:30:00.000Z', c_zap: '65 8888' } } });
  const r = await chamar(A.admin, 'POST', '/produtos', {
    empresa_id: A.empresa.id, nome_produto: 'SAL MINERAL', unidade_principal_estoque: 'KG',
    extras: { c_registro: 'MAPA 1', c_fornecedor: { id: parceiro.id }, c_dose: '1.5', c_custo: '20' }, extras_versao: 1,
  });
  assert.ok(r.status < 300, JSON.stringify(r.corpo));
  produto = r.corpo.id ? r.corpo : r.corpo.produto ?? r.corpo.item;
  cliente = await paraTodos({
    formato: 1, tipo: 'modulo', nome: 'Clientes da madeira', titulo: ['c_nome'],
    campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_cidade', tipo: 'texto_curto', rotulo: 'Cidade' }, { id: 'c_limite', tipo: 'monetario', rotulo: 'Limite' }],
  });
  venda = await paraTodos({
    formato: 1, tipo: 'modulo', nome: 'Vendas da madeira', titulo: ['c_data'],
    campos: [
      { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true }, { id: 'c_cliente', tipo: 'vinculo', alvo: `modulo:${cliente.id}`, rotulo: 'Cliente' },
      { id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto vendido' }, { id: 'c_transporte', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Transportadora' }, { id: 'c_m3', tipo: 'volume', rotulo: 'Volume' },
    ],
  });
  joana = await lancar(cliente, { c_nome: 'Joana', c_cidade: 'Sinop', c_limite: '100' });
  const ze = await lancar(cliente, { c_nome: 'Zé', c_cidade: 'Lucas' });
  await lancar(venda, { c_data: '2026-12-01', c_cliente: { id: joana.id }, c_produto: { id: produto.id }, c_transporte: { id: parceiro.id }, c_m3: '10' });
  await lancar(venda, { c_data: '2026-12-02', c_cliente: { id: joana.id }, c_m3: '5' });
  await lancar(venda, { c_data: '2026-12-03', c_cliente: { id: ze.id }, c_m3: '7' });
  await lancar(venda, { c_data: '2026-12-04', c_m3: '1' });
});
beforeEach(() => { process.env[CHAVE] = '*'; });
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('campos criados nos cadastros', () => {
  test('viram colunas da lista do cadastro, com o nome de quem criou; dado pessoal fica fora', async () => {
    const f = await fontesDe();
    const p = nomes(f['cadastros.produtos']);
    assert.deepEqual([p.x_c_registro, p.x_c_fornecedor_nome, p.x_c_dose, p.x_c_custo, p.x_c_gasto], ['Registro no ministério', 'Fornecedor principal', 'Dose por hectare', 'Custo negociado', 'Gasto por hectare']);
    const pessoas = nomes(f['cadastros.parceiros']);
    assert.deepEqual([pessoas.x_c_regiao_nome, pessoas.x_c_visita_dia, pessoas.x_c_zap, pessoas.x_c_cpf], ['Região', 'Última visita (dia)', undefined, undefined]);
    assert.ok(f['cadastros.produtos'].campos.every((c) => !('caminho' in c) && !('ler' in c) && !('exige' in c)), 'o que é do servidor não vai para a tela');
    assert.deepEqual(await linhasDe(lista('cadastros.produtos', ['nome', 'x_c_registro', 'x_c_fornecedor_nome', 'x_c_dose', 'x_c_gasto'])), [['SAL MINERAL', 'MAPA 1', 'Agro Forte', '1.5000', '30.00']]);
    assert.deepEqual(await linhasDe(lista('cadastros.parceiros', ['nome', 'x_c_regiao_nome', 'x_c_visita_dia'])), [['Agro Forte', 'Norte', '2026-12-19']], 'o dia é o da fazenda');
  });

  test('servem para filtrar, juntar e somar como qualquer outra coluna', async () => {
    const se = (campo, valor, opr = 'igual') => ({ se: { campo, op: opr, valor } });
    assert.equal((await linhasDe(lista('cadastros.produtos', ['nome'], se('x_c_dose', '2', 'menor')))).length, 1);
    assert.equal((await linhasDe(lista('cadastros.produtos', ['nome'], se('x_c_dose', '2', 'maior')))).length, 0);
    const r = certo(await gerar({ ...relatorioVazio('x'), fonte: 'cadastros.parceiros', grupos: [{ campo: 'x_c_regiao_nome' }], colunas: [{ id: 'n', nome: 'Quantos', conta: 'contagem' }] }));
    assert.deepEqual(r.linhas.map((l) => l.valores), [{ x_c_regiao_nome: 'Norte', n: '1' }]);
  });

  test('seguem quem cita o cadastro: o movimento do estoque mostra o campo criado no produto', async () => {
    const local = await prisma().localEstoque.create({ data: { cliente_id: A.c, numero_local: '1', nome: 'Galpão' } });
    const f = await fontesDe();
    assert.equal(nomes(f['estoque.camadas']).produto_id__x_c_registro, 'Produto: Registro no ministério');
    assert.equal(nomes(f['financeiro.titulos']).parceiro_id__x_c_regiao_nome, 'Parceiro: Região');
    assert.ok(!Object.keys(nomes(f['estoque.camadas'])).includes('produto_id__marca'), 'só o que foi criado; o resto do cadastro já está na lista dele');
    assert.deepEqual((await gerar(lista('estoque.camadas', ['produto', 'produto_id__x_c_registro']))).status, 200);
    await paraTodos({ formato: 1, tipo: 'extensao', alvo: 'local_estoque', nome: 'Campos de Depósitos', campos: [{ id: 'c_chave', tipo: 'texto_curto', rotulo: 'Quem tem a chave' }] });
    await prisma().localEstoque.update({ where: { id: local.id }, data: { extras: { c_chave: 'Pedro' } } });
    assert.deepEqual(await linhasDe(lista('cadastros.depositos', ['nome', 'x_c_chave'])), [['Galpão', 'Pedro']]);
    assert.equal(nomes((await fontesDe())['estoque.camadas']).local_id__x_c_chave, 'Depósito: Quem tem a chave');
  });

  test('o campo restrito some para quem não é do grupo, e quem não vê o cadastro não vê a coluna ligada', async () => {
    const soProdutos = await A.pessoa([linha('sup-produtos', ['visualizar'], { modulo_id: 'suporte-mapa' })]);
    const p = nomes((await fontesDe(soProdutos.token))['cadastros.produtos']);
    assert.deepEqual([p.x_c_registro, p.x_c_custo, p.x_c_gasto], ['Registro no ministério', undefined, undefined]);
    assert.equal((await gerar(lista('cadastros.produtos', ['nome', 'x_c_custo']), soProdutos.token)).status, 200, 'a coluna sai do relatório');
    assert.equal((await gerar(lista('cadastros.produtos', ['nome'], { se: { campo: 'x_c_custo', op: 'maior', valor: '1' } }), soProdutos.token)).status, 400, 'filtrar pelo que não vê, não');
    const doOutro = await fontesDe(B.admin);
    assert.ok(!Object.keys(nomes(doOutro['cadastros.produtos'])).some((k) => k.startsWith('x_')), 'outro cliente não ganha nada');
  });
});

describe('módulo que aponta para outro', () => {
  const F = () => `studio.${venda.id}`;
  test('a venda mostra o que está no cliente, no produto e na transportadora', async () => {
    const f = (await fontesDe())[F()];
    const n = nomes(f);
    assert.deepEqual([n.c_cliente__c_cidade, n.c_cliente__c_limite, n.c_produto__marca, n.c_produto__x_c_registro, n.c_transporte__cidade, n.c_transporte__x_c_regiao_nome], ['Cliente: Cidade', 'Cliente: Limite', 'Produto vendido: Marca', 'Produto vendido: Registro no ministério', 'Transportadora: Cidade', 'Transportadora: Região']);
    assert.equal(f.campos.find((c) => c.id === 'c_cliente__c_limite').ligado, true);
    assert.ok(!f.datas.some((d) => d.includes('__')), 'o período é pela data da venda, não pela do cliente');
    assert.deepEqual(await linhasDe(lista(F(), ['c_m3', 'c_cliente__c_cidade', 'c_produto__x_c_registro', 'c_transporte__cidade', 'c_transporte__x_c_regiao_nome'], { ordenar: [{ coluna: 'c0', sentido: 'decresce' }] })), [
      ['10.0000', 'Sinop', 'MAPA 1', 'Sorriso', 'Norte'], ['7.0000', 'Lucas', null, null, null], ['5.0000', 'Sinop', null, null, null], ['1.0000', null, null, null, null],
    ]);
  });

  test('junta e filtra pelo que está do outro lado', async () => {
    const r = certo(await gerar({ ...relatorioVazio('x'), fonte: F(), se: { campo: 'c_cliente__c_cidade', op: 'nao_vazio' }, grupos: [{ campo: 'c_cliente__c_cidade' }], colunas: [{ id: 'm3', nome: 'Volume', conta: 'soma', campo: 'c_m3' }], ordenar: [{ coluna: 'm3', sentido: 'decresce' }] }));
    assert.deepEqual(r.linhas.map((l) => [l.valores.c_cliente__c_cidade, l.valores.m3]), [['Sinop', '15.0000'], ['Lucas', '7.0000']]);
  });

  test('cliente cancelado continua com o nome e a cidade nas vendas dele', async () => {
    const atual = await prisma().registroStudio.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id: joana.id } } });
    await prisma().registroStudio.update({ where: { cliente_id_id: { cliente_id: A.c, id: joana.id } }, data: { situacao: 'cancelado' } });
    assert.equal((await linhasDe(lista(F(), ['c_cliente__c_cidade']))).filter(([c]) => c === 'Sinop').length, 2);
    assert.equal((await linhasDe(lista(`studio.${cliente.id}`, ['c_nome']))).length, 1, 'na lista de clientes, o cancelado não entra');
    await prisma().registroStudio.update({ where: { cliente_id_id: { cliente_id: A.c, id: joana.id } }, data: { situacao: atual.situacao } });
  });

  test('quem vê a venda e não vê o cliente fica sem as colunas dele; exportar pede exportar nos dois', async () => {
    const so = await A.pessoa([linha(`studio:${venda.id}`, ['visualizar', 'exportar'])]);
    const n = nomes((await fontesDe(so.token))[F()]);
    assert.deepEqual([n.c_cliente_nome, n.c_cliente__c_cidade, n.c_produto__marca], ['Cliente', undefined, undefined]);
    const ambos = await A.pessoa([linha(`studio:${venda.id}`, ['visualizar', 'exportar']), linha(`studio:${cliente.id}`, ['visualizar'])]);
    const exportar = async (campos) => (await app.inject({ method: 'POST', url: '/plataforma/relatorios/exportar', headers: { authorization: `Bearer ${ambos.token}` }, payload: { empresa_id: A.empresa.id, documento: lista(F(), campos), formato: 'csv' } })).statusCode;
    assert.deepEqual([await exportar(['c_m3']), await exportar(['c_m3', 'c_cliente__c_cidade'])], [200, 403]);
  });
});
