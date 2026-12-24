/**
 * D-PROD-806 — a planilha que muda o que já existe, pelas rotas reais e contra PostgreSQL: só muda o que ela traz, pela rota de
 * editar da tela e com a permissão dela, no cadastro que a pessoa viu na conferência. Dados inventados.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { camposDoProduto } from '../../tests/apoio/definicoesDeTeste.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma } from './makStudioApoio.mjs';

let app; let A; let chamar; let criar; let publicar; let tipo;
const base = '/plataforma/importacoes';
const nome = (p) => `${p} ${randomUUID().slice(0, 6)}`.toUpperCase();
const paraTodos = async (documento) => { let d = await criar(A.admin, { documento }); d = certo(await publicar(A.admin, d)).definicao; return certo(await publicar(A.admin, d, 'todos')).definicao; };
const enviar = async (destino, linhas, token = A.admin) => { const r = await chamar(token, 'POST', base, { empresa_id: A.empresa.id, operation_id: op(), destino, nome: 'lista.csv', conteudo: Buffer.from(linhas.join('\n')).toString('base64') }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo; };
const ligar = async ({ importacao, sugestao }, mapa = {}, token = A.admin) => certo(await chamar(token, 'PUT', `${base}/${importacao.id}/correspondencia`, {
  empresa_id: A.empresa.id, aba: sugestao.aba, cabecalho: sugestao.cabecalho, colunas: sugestao.colunas.filter((c) => c.sugestao.campo).map((c) => ({ coluna: c.coluna, campo: c.sugestao.campo })), atualizar: true, ...mapa,
}));
const conferir = async (destino, linhas, mapa, token = A.admin) => {
  const e = await enviar(destino, linhas, token);
  const c = await ligar(e, mapa, token);
  assert.ok(c.ok, JSON.stringify(c.problemas));
  const { importacao: { id } } = e;
  const { importacao } = certo(await chamar(token, 'POST', `${base}/${id}/simular`, { empresa_id: A.empresa.id }));
  return { id, importacao, linhas: certo(await chamar(token, 'GET', `${base}/${id}/linhas?empresa_id=${A.empresa.id}`)).linhas };
};
const pedirGravar = ({ id, importacao }, token = A.admin) => chamar(token, 'POST', `${base}/${id}/gravar`, { empresa_id: A.empresa.id, simulacao: importacao.simulacao.digest, confirmo: true });
const gravar = async (r, token) => certo(await pedirGravar(r, token));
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

  test('o valor para todas as linhas é só de quem nasce, e não serve para achar quem já existe', async () => {
    const [sal, novo] = [nome('SAL'), nome('NOVO')];
    await prisma().categoria.create({ data: { cliente_id: A.c, numero_categoria: '2', nome: 'Geral' } });
    const p = await produto({ nome_produto: sal, categoria: 'Nutrição' });
    const r = await conferir('produtos', ['Produto;Categoria;Observações', `${sal};;mudou`, `${novo};;nasceu`], { padroes: { categoria: 'Geral', unidade_medida: 'KG' } });
    assert.deepEqual(resumo(r.linhas).map((l) => l[1]), ['PRONTA', 'PRONTA'], JSON.stringify(r.linhas));
    await gravar(r);
    const depois = await prisma().produto.findUnique({ where: { id: p.id } });
    assert.deepEqual([depois.categoria, depois.observacoes], ['Nutrição', 'mudou']);
    assert.equal((await prisma().produto.findFirst({ where: { cliente_id: A.c, nome_produto: novo } })).categoria, 'Geral');
    const c = await ligar(await enviar('produtos', ['Categoria', 'Nutrição']), { padroes: { nome_produto: sal } });
    assert.deepEqual([c.ok, c.problemas[0].codigo], [false, 'CAMPO_OBRIGATORIO']);
  });

  test('quem só cria não grava a planilha que muda: nada vira cadastro novo', async () => {
    const velho = nome('VELHO');
    const codigo = String(7900000000000 + Math.floor(Math.random() * 1e6));
    await produto({ nome_produto: velho, codigo_barras: codigo });
    const r = await conferir('produtos', ['Produto;EAN;Unidade', `${nome('CERTO')};${codigo};KG`]);
    const soCria = await A.pessoa([{ modulo_id: 'suporte-mapa', tela_id: 'sup-produtos', visualizar: true, novo: true }]);
    const g = await pedirGravar(r, soCria.token);
    assert.equal(g.status, 403);
    assert.match(g.corpo.message, /você não pode editá-los/);
    assert.equal(await prisma().produto.count({ where: { cliente_id: A.c, codigo_barras: codigo } }), 1);
    assert.equal((await gravar(r)).gravadas, 1);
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
    // Corrigido na tela depois da conferência: a planilha não passa por cima.
    const y = await conferir('produtos', ['Produto;Dose por hectare', `${sal};9`]);
    const naTela = await chamar(A.admin, 'PATCH', `/produtos/${criado.corpo.id}`, { empresa_id: A.empresa.id, extras: { c_registro: 'MA-1', c_dose: '4' }, extras_versao: 1 });
    assert.equal(naTela.status, 200, JSON.stringify(naTela.corpo));
    assert.equal((await gravar(y)).recusadas, 1);
    assert.equal(Number((await prisma().produto.findFirst({ where: { cliente_id: A.c, nome_produto: sal }, select: { extras: true } })).extras.c_dose), 4);
    // O campo que só vale às vezes: a conferência diz o que a mudança faz com ele.
    const x = await conferir('produtos', ['Produto;Cuidado no uso', `${sal};luvas`]);
    assert.ok(x.linhas[0].avisos.some((a) => /Cuidado no uso: não vale para este registro/.test(a.mensagem)), JSON.stringify(x.linhas));
  });

  test('campo que a pessoa não vê não impede a mudança dela, e continua guardado', async () => {
    const sal = nome('SAL');
    const criado = await chamar(A.admin, 'POST', '/produtos', { id: randomUUID(), empresa_id: A.empresa.id, nome_produto: sal, unidade_medida: 'KG', extras: { c_registro: 'MA-1', c_dose: '2', c_custo: '10' }, extras_versao: 1 });
    assert.ok(criado.status < 300, JSON.stringify(criado.corpo));
    const p = await A.pessoa([{ modulo_id: 'suporte-mapa', tela_id: 'sup-produtos', visualizar: true, novo: true, editar: true, salvar: true }]);
    const r = await conferir('produtos', ['Produto;Dose por hectare', `${sal};3`], {}, p.token);
    assert.deepEqual([r.linhas[0].situacao, r.importacao.simulacao.ensaio.recusadas], ['PRONTA', 0], JSON.stringify(r.linhas));
    assert.equal((await gravar(r, p.token)).gravadas, 1);
    const { extras } = await prisma().produto.findFirst({ where: { cliente_id: A.c, nome_produto: sal }, select: { extras: true } });
    assert.deepEqual([Number(extras.c_dose), Number(extras.c_custo)], [3, 10]);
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

  test('parceiro antigo sem papel vale como fornecedor, e continua sendo', async () => {
    const ze = nome('ANTIGO');
    const p = await prisma().fornecedor.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_cadastro: randomUUID().slice(0, 10), nome: ze, tipo_pessoa: 'Física', tipos: [] } });
    await gravar(await conferir('parceiros', ['Nome;Papel', `${ze};Cliente`]));
    assert.deepEqual((await prisma().fornecedor.findUnique({ where: { id: p.id } })).tipos, ['fornecedor', 'cliente']);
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

  test('campo escondido, campo que só vale às vezes, registro confirmado e linha que não muda nada', async () => {
    const m = await paraTodos({
      formato: 1, tipo: 'modulo', nome: 'Quadra', nome_plural: 'Quadras', categoria: 'operacao', icone: 'patrimonio', titulo: ['c_nome'], grupos_acesso: [{ id: 'g_custo', nome: 'Custos' }], fluxo: { confirmacao: true },
      campos: [
        { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_irrigado', tipo: 'sim_nao', rotulo: 'Irrigado' },
        { id: 'c_vazao', tipo: 'inteiro', rotulo: 'Vazão', visivel_se: { campo: 'c_irrigado', op: 'igual', valor: true } }, { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo secreto', grupo_acesso: 'g_custo' },
      ],
    });
    const registro = async (valores) => { const id = randomUUID(); const r = await chamar(A.admin, 'POST', '/studio/registros', { operation_id: op(), modulo_id: m.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: id, acao: 'criar', valores }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return id; };
    const [um, dois, tres, quatro] = [await registro({ c_nome: 'Um', c_irrigado: true, c_vazao: 30, c_custo: '99' }), await registro({ c_nome: 'Dois', c_irrigado: false }), await registro({ c_nome: 'Três' }), await registro({ c_nome: 'Quatro', c_irrigado: false })];
    await prisma().registroStudio.update({ where: { cliente_id_id: { cliente_id: A.c, id: tres } }, data: { situacao: 'confirmado' } });
    const p = await A.pessoa([linha(`studio:${m.id}`, ['visualizar', 'novo', 'importar', 'editar'])]);
    const r = await conferir(`m_${m.id}`, ['Nome;Irrigado;Vazão', 'Um;Não;', 'Dois;;40', 'Três;Sim;', 'Quatro;Não;'], {}, p.token);
    assert.deepEqual(r.linhas.map((l) => l.situacao), ['PRONTA', 'PRONTA', 'ERRO', 'PRONTA'], JSON.stringify(r.linhas));
    const ditos = r.linhas.map((l) => [...l.motivos, ...l.avisos].map((a) => a.mensagem).join(' | '));
    assert.match(ditos[0], /Vazão: deixa de valer com esta mudança/);
    assert.match(ditos[1], /Vazão: não vale para este registro/);
    assert.match(ditos[2], /já foi confirmado e não muda mais/);
    assert.doesNotMatch(ditos.join(), /Custo secreto/);
    assert.equal(r.importacao.simulacao.ensaio.recusadas, 0);
    const g = await gravar(r, p.token);
    assert.deepEqual([g.gravadas, g.recusadas, g.importacao.relatorio.atualizadas, g.importacao.relatorio.iguais], [3, 0, 3, 1], JSON.stringify(g));
    const de = async (id) => (await prisma().registroStudio.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id } } }));
    const primeiro = await de(um);
    assert.deepEqual([primeiro.valores.c_irrigado, primeiro.valores.c_vazao ?? null, Number(primeiro.valores.c_custo)], [false, null, 99]);
    assert.deepEqual([(await de(dois)).valores.c_vazao ?? null, (await de(quatro)).versao], [null, 1]);
  });

  test('o servidor caiu depois de mudar e antes de marcar a linha: repetir reconhece, e não recusa', async () => {
    const m = await paraTodos({ formato: 1, tipo: 'modulo', nome: 'Rampa', nome_plural: 'Rampas', categoria: 'operacao', icone: 'patrimonio', titulo: ['c_nome'], grupos_acesso: [], campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_nota', tipo: 'texto_curto', rotulo: 'Nota' }] });
    const id = randomUUID();
    assert.equal((await chamar(A.admin, 'POST', '/studio/registros', { operation_id: op(), modulo_id: m.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: id, acao: 'criar', valores: { c_nome: 'Rampa 1' } })).status, 201);
    const r = await conferir(`m_${m.id}`, ['Nome;Nota', 'Rampa 1;nova']);
    const l = await prisma().importacaoLinha.findFirst({ where: { importacao_id: r.id, situacao: 'PRONTA' } });
    await gravar(r);
    await prisma().importacao.updateMany({ where: { id: r.id }, data: { situacao: 'GRAVANDO', concluida_em: null } });
    await prisma().importacaoLinha.updateMany({ where: { id: l.id }, data: { situacao: 'PRONTA', registro_id: null, gravada_em: null, tentativas: 0, corpo: l.corpo } });
    const g = await gravar(r);
    assert.deepEqual([g.gravadas, g.recusadas, g.terminou], [1, 0, true], JSON.stringify(g));
    assert.equal((await prisma().registroStudio.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id } } })).versao, 2);
  });
});

describe('o que a pessoa corrigiu depois da conferência não se perde (D-PROD-845)', () => {
  test('no cadastro do sistema e no módulo criado, a linha é recusada com o motivo, e as outras entram', async () => {
    const [a, b] = [nome('ARADO'), nome('BOMBA')];
    const p = await produto({ nome_produto: a, observacoes: 'antes' });
    const outro = await produto({ nome_produto: b, observacoes: 'antes' });
    const r = await conferir('produtos', ['Produto;Observações', `${a};da planilha`, `${b};da planilha`]);
    const naTela = await chamar(A.admin, 'PATCH', `/produtos/${p.id}`, { empresa_id: A.empresa.id, observacoes: 'corrigido na tela' });
    assert.equal(naTela.status, 200, JSON.stringify(naTela.corpo));
    // Um lançamento de estoque, ou outro campo mudado na tela, não é correção do que a planilha traz.
    await prisma().produto.update({ where: { id: outro.id }, data: { estoque_atual: '5' } });
    assert.equal((await chamar(A.admin, 'PATCH', `/produtos/${outro.id}`, { empresa_id: A.empresa.id, estoque_minimo: '3' })).status, 200);
    const g = await gravar(r);
    assert.deepEqual([g.gravadas, g.recusadas], [1, 1], JSON.stringify(g));
    assert.match(g.importacao.relatorio.motivos[0].codigo, /CADASTRO_RECUSOU/);
    assert.equal((await prisma().produto.findUnique({ where: { id: p.id } })).observacoes, 'corrigido na tela');

    const m = await paraTodos({ formato: 1, tipo: 'modulo', nome: 'Viveiro', nome_plural: 'Viveiros', categoria: 'operacao', icone: 'patrimonio', titulo: ['c_nome', 'c_bloco', 'c_n'], grupos_acesso: [], campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_bloco', tipo: 'texto_curto', rotulo: 'Bloco' }, { id: 'c_n', tipo: 'numero_automatico', rotulo: 'Número' }, { id: 'c_nota', tipo: 'texto_curto', rotulo: 'Nota' }] });
    const criarRegistro = async (valores) => { const id = randomUUID(); assert.equal((await chamar(A.admin, 'POST', '/studio/registros', { operation_id: op(), modulo_id: m.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: id, acao: 'criar', valores })).status, 201); return id; };
    const [um, dois] = [await criarRegistro({ c_nome: 'Mudas', c_bloco: 'A' }), await criarRegistro({ c_nome: 'Mudas', c_bloco: 'B' })];
    // O nome é de dois campos, e o número do sistema não vem na planilha: com os dois, cada linha acha o seu.
    const x = await conferir(`m_${m.id}`, ['Nome;Bloco;Nota', 'Mudas;A;x', 'mudas;b;y']);
    assert.deepEqual(x.linhas.map((l) => l.muda), [um, dois], JSON.stringify(x.linhas));
    const guardado = await prisma().registroStudio.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id: um } } });
    await prisma().registroStudio.update({ where: { cliente_id_id: { cliente_id: A.c, id: um } }, data: { valores: { ...guardado.valores, c_nota: 'da tela' } } });
    const h = await gravar(x);
    assert.deepEqual([h.gravadas, h.recusadas], [1, 1], JSON.stringify(h));
    assert.equal((await prisma().registroStudio.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id: um } } })).valores.c_nota, 'da tela');
    // Faltando uma das colunas do nome, a planilha não sabe de quem fala.
    const c = await ligar(await enviar(`m_${m.id}`, ['Nome;Nota', 'Mudas;x']));
    assert.deepEqual([c.ok, c.problemas.map((q) => q.campo)], [false, ['c_bloco']]);
  });
  test('ninguém achado: a conferência avisa que todas entram como novas', async () => {
    const r = await conferir('produtos', ['Produto;Unidade', `${nome('NOVO')};KG`]);
    assert.ok(r.importacao.simulacao.avisos.some((a) => /nenhuma linha foi achada no que já existe/.test(a)), JSON.stringify(r.importacao.simulacao.avisos));
  });
});
