/**
 * D-PROD-806 — a planilha que muda o que já existe, pelas rotas reais e contra PostgreSQL: só muda o que ela traz, pela rota de
 * editar da tela e com a permissão dela, no cadastro que a pessoa viu na conferência. Dados inventados.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { camposDoProduto } from '../../tests/apoio/definicoesDeTeste.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma } from './makStudioApoio.mjs';

let app; let A; let chamar; let criar; let publicar; let tipo;
const base = '/plataforma/importacoes';
const nome = (p) => `${p} ${randomUUID().slice(0, 6)}`.toUpperCase();
const paraTodos = async (documento) => { let d = await criar(A.admin, { documento }); d = certo(await publicar(A.admin, d)).definicao; return certo(await publicar(A.admin, d, 'todos')).definicao; };
const enviar = async (destino, linhas, token = A.admin) => { const r = await chamar(token, 'POST', base, { empresa_id: A.empresa.id, operation_id: op(), destino, nome: 'lista.csv', conteudo: Buffer.from(linhas.join('\n')).toString('base64') }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo; };
const ligar = async ({ importacao, sugestao }, mapa = {}, token = A.admin) => certo(await chamar(token, 'PUT', `${base}/${importacao.id}/correspondencia`, {
  empresa_id: A.empresa.id, aba: sugestao.aba, cabecalho: sugestao.cabecalho, colunas: sugestao.colunas.filter((c) => c.sugestao.campo).map((c) => ({ coluna: c.coluna, campo: c.sugestao.campo })), atualizar: true, ...mapa,
}));
const conferir = async (destino, linhas, mapa) => {
  const e = await enviar(destino, linhas);
  const c = await ligar(e, mapa);
  assert.ok(c.ok, JSON.stringify(c.problemas));
  const { importacao: { id } } = e;
  const { importacao } = certo(await chamar(A.admin, 'POST', `${base}/${id}/simular`, { empresa_id: A.empresa.id }));
  return { id, importacao, linhas: certo(await chamar(A.admin, 'GET', `${base}/${id}/linhas?empresa_id=${A.empresa.id}`)).linhas };
};
const gravar = async ({ id, importacao }) => certo(await chamar(A.admin, 'POST', `${base}/${id}/gravar`, { empresa_id: A.empresa.id, simulacao: importacao.simulacao.digest, confirmo: true }));
const resumo = (l) => l.map((x) => [x.numero, x.situacao, [...x.motivos, ...x.avisos][0]?.codigo ?? null]);
const produto = (dados) => prisma().produto.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_produto: randomUUID().slice(0, 12), unidade_medida: 'KG', ...dados } });

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  const familia = await prisma().familiaPatrimonial.create({ data: { cliente_id: A.c, codigo: 'VEIC', nome: 'Veículos', natureza: 'VEICULO' } });
  tipo = await prisma().tipoPatrimonial.create({ data: { cliente_id: A.c, familia_id: familia.id, codigo: 'CAMINHAO', nome: 'Caminhão' } });
  await prisma().categoria.create({ data: { cliente_id: A.c, numero_categoria: '1', nome: 'Nutrição' } });
});
beforeEach(async () => { await prisma().importacaoLinha.deleteMany(); await prisma().importacao.deleteMany(); });
after(async () => { delete process.env[CHAVE]; await limparBanco(); await app.close(); await encerrar(); });

describe('produtos', () => {
  test('muda só o que a planilha traz; o novo entra se tiver tudo; o que falta diz o que falta', async () => {
    const [sal, racao] = [nome('SAL'), nome('RAÇÃO')];
    const antes = await produto({ nome_produto: sal, observacoes: 'no barracão', codigo_barras: `789${Date.now()}` });
    await produto({ nome_produto: racao });
    const novo = nome('NOVO');
    const r = await conferir('produtos', ['Produto;Categoria;Mínimo', `${sal.toLowerCase()};Nutrição;40`, `${racao};;`, `${novo};Nutrição;5`, `${sal};;10`]);
    assert.deepEqual(resumo(r.linhas), [[2, 'PRONTA', 'ATUALIZA'], [3, 'PRONTA', 'ATUALIZA'], [4, 'ERRO', 'VAZIO'], [5, 'DUPLICADA', 'REPETIDA_NO_ARQUIVO']]);
    assert.match(r.linhas[2].motivos[0].mensagem, /é novo.*Unidade de medida/);
    assert.equal(r.linhas[0].muda, antes.id);
    assert.deepEqual([r.importacao.simulacao.atualizam, r.importacao.simulacao.ensaio.recusadas], [2, 0]);
    const g = await gravar(r);
    assert.deepEqual([g.gravadas, g.recusadas, g.terminou, g.importacao.relatorio.atualizadas], [2, 0, true, 2]);
    const depois = await prisma().produto.findUnique({ where: { id: antes.id } });
    assert.deepEqual([depois.nome_produto, depois.categoria, Number(depois.estoque_minimo), depois.observacoes, depois.codigo_barras], [sal, 'Nutrição', 40, 'no barracão', antes.codigo_barras]);
    assert.equal(await prisma().produto.count({ where: { cliente_id: A.c, nome_produto: { in: [sal, racao, novo] } } }), 2);
  });

  test('pelo código de barras dá para trocar o nome; código de um e nome de outro fica de fora', async () => {
    const [velho, outro, novo] = [nome('VELHO'), nome('OUTRO'), nome('CERTO')];
    const codigo = String(7890000000000 + Math.floor(Math.random() * 1e6));
    const p = await produto({ nome_produto: velho, codigo_barras: codigo });
    await produto({ nome_produto: outro });
    const r = await conferir('produtos', ['Produto;EAN;Unidade', `${novo};${codigo};KG`]);
    await gravar(r);
    assert.equal((await prisma().produto.findUnique({ where: { id: p.id } })).nome_produto, novo);
    const x = await conferir('produtos', ['Produto;EAN;Unidade', `${outro};${codigo};KG`]);
    assert.deepEqual(resumo(x.linhas), [[2, 'DUPLICADA', 'VARIOS_CADASTROS']]);
  });

  test('sem marcar, continua ficando de fora; sem a coluna que diz qual é, não confere', async () => {
    const sal = nome('SAL');
    await produto({ nome_produto: sal });
    const r = await conferir('produtos', ['Produto;Unidade', `${sal};KG`], { atualizar: false });
    assert.deepEqual(resumo(r.linhas), [[2, 'DUPLICADA', 'JA_CADASTRADA']]);
    const c = await ligar(await enviar('produtos', ['Categoria;Mínimo', 'Nutrição;4']));
    assert.deepEqual([c.ok, c.problemas[0].codigo, c.problemas[0].mensagem], [false, 'CAMPO_OBRIGATORIO', 'para achar os que já existem, falta dizer qual coluna é "Nome do produto" ou "Código de barras"']);
  });

  test('o cadastro trocou de nome depois da conferência: a linha é recusada, e nada muda', async () => {
    const [a, b] = [nome('AZUL'), nome('BRANCO')];
    const p = await produto({ nome_produto: a, observacoes: 'antes' });
    await produto({ nome_produto: b });
    const r = await conferir('produtos', ['Produto;Observações', `${a};depois`, `${b};mudou`]);
    await prisma().produto.update({ where: { id: p.id }, data: { nome_produto: nome('OUTRO NOME') } });
    const g = await gravar(r);
    assert.deepEqual([g.gravadas, g.recusadas], [1, 1]);
    assert.equal((await prisma().produto.findUnique({ where: { id: p.id } })).observacoes, 'antes');
  });

  test('os campos criados que a planilha não traz ficam como estavam', async () => {
    await paraTodos(camposDoProduto());
    const sal = nome('SAL');
    const criado = await chamar(A.admin, 'POST', '/produtos', { id: randomUUID(), empresa_id: A.empresa.id, nome_produto: sal, unidade_medida: 'KG', extras: { c_registro: 'MA-1', c_dose: '2.5' }, extras_versao: 1 });
    assert.ok(criado.status < 300, JSON.stringify(criado.corpo));
    const r = await conferir('produtos', ['Produto;Dose por hectare', `${sal};3,75`]);
    assert.deepEqual([r.linhas[0].situacao, r.importacao.simulacao.ensaio.recusadas], ['PRONTA', 0], JSON.stringify(r.linhas));
    await gravar(r);
    const { extras } = await prisma().produto.findFirst({ where: { cliente_id: A.c, nome_produto: sal }, select: { extras: true } });
    assert.deepEqual([extras.c_registro, extras.c_dose], ['MA-1', '3.75']);
  });
});

describe('os outros cadastros', () => {
  test('parceiros: acha pelo CPF, soma o papel e guarda o resto', async () => {
    const ze = nome('JOSÉ');
    const p = await prisma().fornecedor.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_cadastro: randomUUID().slice(0, 10), nome: ze, tipo_pessoa: 'Física', cpf: '52998224725', tipos: ['fornecedor'], cidade: 'Sinop' } });
    const r = await conferir('parceiros', ['Nome;CPF;Papel;Telefone', `${ze};529.982.247-25;Cliente;(66) 99999-0000`]);
    assert.deepEqual([r.linhas[0].situacao, r.importacao.simulacao.ensaio.recusadas], ['PRONTA', 0], JSON.stringify(r.linhas));
    await gravar(r);
    const d = await prisma().fornecedor.findUnique({ where: { id: p.id } });
    assert.deepEqual([d.tipos, d.cidade, d.tipo_pessoa], [['fornecedor', 'cliente'], 'Sinop', 'Física']);
    assert.ok(d.telefone);
  });

  test('máquinas: acha pela placa, e o medidor e a compra não mudam por cima', async () => {
    const frota = nome('C').replace(' ', '-');
    const b = await prisma().bemPatrimonial.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero: randomUUID().slice(0, 8), nome: nome('CAMINHÃO'), natureza: 'VEICULO', familia_id: tipo.familia_id, tipo_id: tipo.id, codigo_frota: frota, placa: 'ABC1D23', medidor_tipo: 'SEM_MEDIDOR', valor_aquisicao: '1000' } });
    const r = await conferir('maquinas', ['Máquina;Placa;Ano;Valor de compra;Horímetro', `${b.nome};ABC-1D23;2019;R$ 5,00;10`]);
    assert.deepEqual([r.linhas[0].situacao, r.importacao.simulacao.ensaio.recusadas], ['PRONTA', 0], JSON.stringify(r.linhas));
    assert.ok(r.linhas[0].avisos.some((a) => /medidor não muda/.test(a.mensagem)) && r.linhas[0].avisos.some((a) => /compra não muda/.test(a.mensagem)));
    await gravar(r);
    const d = await prisma().bemPatrimonial.findUnique({ where: { id: b.id } });
    assert.deepEqual([d.ano_fabricacao, Number(d.valor_aquisicao), d.codigo_frota, d.versao], [2019, 1000, frota, b.versao + 1]);
  });

  test('setores e depósitos: acha pelo nome, e o tipo que a planilha não traz não vira o padrão', async () => {
    const [st, dp] = [nome('SETOR'), nome('DEPÓSITO')];
    const setor = await prisma().setor.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_setor: randomUUID().slice(0, 8), nome: st, tipo: 'Arrendado' } });
    const deposito = await prisma().localEstoque.create({ data: { cliente_id: A.c, numero_local: randomUUID().slice(0, 8), nome: dp, descricao: 'fica' } });
    const a = await conferir('setores', ['Setor;Cidade', `${st.toLowerCase()};Sorriso`]);
    const b = await conferir('depositos', ['Depósito;Capacidade', `${dp};20 t`]);
    assert.deepEqual([a, b].map((r) => [r.linhas[0].situacao, r.importacao.simulacao.ensaio.recusadas]), [['PRONTA', 0], ['PRONTA', 0]], JSON.stringify([a.linhas, b.linhas]));
    await gravar(a); await gravar(b);
    const [s, d] = [await prisma().setor.findUnique({ where: { id: setor.id } }), await prisma().localEstoque.findUnique({ where: { id: deposito.id } })];
    assert.deepEqual([s.nome, s.tipo, s.cidade, d.capacidade, d.descricao], [st, 'Arrendado', 'Sorriso', '20 t', 'fica']);
  });
});

describe('módulo criado', () => {
  test('acha pelo nome do registro, muda só a coluna, e o novo entra junto', async () => {
    const m = await paraTodos({
      formato: 1, tipo: 'modulo', nome: 'Talhão de teca', nome_plural: 'Talhões de teca', categoria: 'operacao', icone: 'patrimonio', titulo: ['c_nome'], grupos_acesso: [],
      campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_arvores', tipo: 'inteiro', rotulo: 'Árvores', obrigatorio: true }, { id: 'c_nota', tipo: 'texto_curto', rotulo: 'Nota' }, { id: 'c_dobro', tipo: 'formula', rotulo: 'Dobro', formula: { op: 'multiplicar', args: [{ campo: 'c_arvores' }, { valor: '2' }] } }],
    });
    const id = randomUUID();
    assert.equal((await chamar(A.admin, 'POST', '/studio/registros', { operation_id: op(), modulo_id: m.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: id, acao: 'criar', valores: { c_nome: 'Talhão Norte', c_arvores: 100, c_nota: 'plantado' } })).status, 201);
    const destino = `m_${m.id}`;
    const r = await conferir(destino, ['Nome;Árvores', 'talhao norte;250', 'Talhão Sul;80']);
    assert.deepEqual(r.linhas.map((l) => [l.situacao, l.muda ?? null]), [['PRONTA', id], ['PRONTA', null]], JSON.stringify(r.linhas));
    assert.equal(r.importacao.simulacao.ensaio.recusadas, 0);
    const g = await gravar(r);
    assert.deepEqual([g.gravadas, g.importacao.relatorio.atualizadas], [2, 1]);
    const guardados = await prisma().registroStudio.findMany({ where: { definicao_id: m.id }, orderBy: { numero: 'asc' } });
    assert.deepEqual(guardados.map((x) => [x.valores.c_nome, Number(x.valores.c_arvores), x.valores.c_nota ?? null, Number(x.valores.c_dobro), x.versao]), [['Talhão Norte', 250, 'plantado', 500, 2], ['Talhão Sul', 80, null, 160, 1]]);
    const destinos = certo(await chamar(A.admin, 'GET', `${base}/destinos?empresa_id=${A.empresa.id}`)).destinos;
    assert.deepEqual(destinos.find((d) => d.id === destino).muda, { identifica: ['c_nome'] });
    assert.deepEqual(destinos.find((d) => d.id === 'produtos').muda, { identifica: ['nome_produto', 'codigo_barras'] });
  });
});
