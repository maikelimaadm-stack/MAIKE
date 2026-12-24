/**
 * D-PROD-813 — o que um registro do MAK Studio deixa pronto noutro módulo: saída com lista de itens, manutenção de máquina, receita e
 * despesa. Tudo pelas rotas reais contra PostgreSQL; desligado, nada chega ao destino por nenhum caminho.
 */
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { MAX_ITENS } from '../src/modules/estoqueSaidas/saidaEstoqueRegras.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';

const TODOS = 'estoque.saida,manutencao.tarefa,financeiro.receita,financeiro.despesa';
const HOJE = new Date(Date.now() - 6 * 3_600_000).toISOString().slice(0, 10);
const dia = (n) => new Date(Date.parse(HOJE) + n * 86_400_000).toISOString().slice(0, 10);
let app; let A; let chamar; let criar; let publicar; let sal; let vacina; let racao; let galpao; let barracao; let trator; let forn; let cliente; let desp; let rec;

const M = (campos, integracoes, extra = {}) => ({ formato: 1, tipo: 'modulo', nome: `Uso ${randomUUID().slice(0, 6)}`, nome_plural: 'Usos', categoria: 'operacao', fluxo: { confirmacao: true }, campos, integracoes, ...extra });
const paraTodos = async (doc) => certo(await publicar(A.admin, certo(await publicar(A.admin, await criar(A.admin, { documento: doc }))).definicao, 'todos')).definicao;
const comando = (d, corpo, token = A.admin) => chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real ?? d.versao_teste, empresa_id: A.empresa.id, ambiente: 'real', ...corpo });
const novo = async (d, valores, o = {}) => { const r = await comando(d, { registro_id: randomUUID(), acao: 'criar', valores, ...o }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo.registro; };
const agir = (d, r, acao, o = {}, token) => comando(d, { registro_id: r.id, versao_registro: r.versao, acao, ...o }, token);
const confirmado = async (d, valores, o = {}) => certo(await agir(d, await novo(d, valores, o), 'confirmar', o)).registro;
const propostas = async (token = A.admin, de = '') => certo(await chamar(token, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}${de}`)).propostas;
const decidir = (p, como, token = A.admin) => chamar(token, 'POST', `/plataforma/propostas/${p.id}/${como}`, { empresa_id: A.empresa.id });
const lancar = async () => { const [p] = await propostas(); const r = certo(await decidir(p, 'confirmar')); assert.equal(r.confirmada, true, JSON.stringify(r)); return r.registro; };
const efeitos = async (d, r) => certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}?modulo_id=${d.id}&empresa_id=${A.empresa.id}&ambiente=real`)).efeitos;
const estados = async (d, r) => (await efeitos(d, r)).map((e) => e.estado);
const saldo = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id }, select: { estoque_atual: true } })).estoque_atual);
const itens = (...linhas) => linhas.map(([p, q, extra = {}]) => ({ linha_id: `l${randomUUID().slice(0, 8)}`, valores: { ...(p ? { i_produto: { id: p.id } } : {}), ...(q === undefined ? {} : { i_quantidade: q }), ...extra } }));
const restaurar = async (tipo, id) => { const x = certo(await chamar(A.admin, 'GET', `/lixeira?tipo=${tipo}`)).itens.find((i) => i.registro_id === id); assert.ok(x, `${tipo} na lixeira`); certo(await chamar(A.admin, 'POST', `/lixeira/${x.id}/restaurar`)); };
const excluir = async (url) => { const r = await app.inject({ method: 'DELETE', url, headers: { authorization: `Bearer ${A.admin}` } }); assert.ok(r.statusCode < 300, r.body); };
const quantos = async () => ({ saidas: await prisma().saidaEstoque.count({ where: { cliente_id: A.c } }), manutencoes: await prisma().manutencaoBem.count({ where: { cliente_id: A.c } }), financeiro: await prisma().operacaoFinanceira.count({ where: { cliente_id: A.c } }), titulos: await prisma().tituloFinanceiro.count({ where: { cliente_id: A.c, NOT: { status: 'PREVISTO' } } }), propostas: await prisma().propostaAutomacao.count({ where: { cliente_id: A.c } }) });

const ITENS = { id: 'c_itens', tipo: 'subtabela', rotulo: 'Insumos', campos: [
  { id: 'i_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true }, { id: 'i_quantidade', tipo: 'quantidade', rotulo: 'Quantidade', casas: 4 },
  { id: 'i_unidade', tipo: 'lista', rotulo: 'Unidade', opcoes: [{ id: 'o_kg', rotulo: 'kg' }, { id: 'o_sc', rotulo: 'Saca' }, { id: 'o_t', rotulo: 'Tonelada' }, { id: 'o_balde', rotulo: 'Balde grande' }] },
  { id: 'i_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito do item' }] };
const doItem = (campo) => ({ itens: 'c_itens', campo });
const SAIDA = { id: 'i_s', tipo: 'estoque.saida', liga: { produto: doItem('i_produto'), quantidade: doItem('i_quantidade'), unidade: doItem('i_unidade'), deposito: { campo: 'c_deposito' }, data: { campo: 'c_data' } } };
const DATA = { id: 'c_data', tipo: 'data', rotulo: 'Data' };
const DEPOSITO = { id: 'c_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito' };
const docSaida = (liga = {}, extra = {}) => M([DATA, DEPOSITO, ITENS], [{ ...SAIDA, liga: { ...SAIDA.liga, ...liga } }], extra);
const docManutencao = (extra = {}) => M([
  DATA, { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina', obrigatorio: true }, { id: 'c_oque', tipo: 'texto_longo', rotulo: 'O que fazer', obrigatorio: true }, { id: 'c_quem', tipo: 'vinculo', alvo: 'usuario', rotulo: 'Responsável' },
], [{ id: 'i_m', tipo: 'manutencao.tarefa', liga: { maquina: { campo: 'c_maquina' }, descricao: { campo: 'c_oque' }, data: { campo: 'c_data' }, responsavel: { campo: 'c_quem' }, tipo: { fixo: 'Preventiva' } } }], extra);
const docFinanceiro = (tipo, extra = {}, liga = {}) => M([
  DATA, { id: 'c_vence', tipo: 'data', rotulo: 'Vencimento' }, { id: 'c_valor', tipo: 'monetario', rotulo: 'Valor', obrigatorio: true, grupo_acesso: 'g_valor' }, { id: 'c_parceiro', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Parceiro' },
  { id: 'c_natureza', tipo: 'vinculo', alvo: 'categoria_financeira', rotulo: 'Categoria' }, { id: 'c_obs', tipo: 'texto_curto', rotulo: 'O que é' },
], [{ id: 'i_f', tipo, liga: { valor: { campo: 'c_valor' }, data: { campo: 'c_data' }, vencimento: { campo: 'c_vence' }, parceiro: { campo: 'c_parceiro' }, natureza: { campo: 'c_natureza' }, descricao: { campo: 'c_obs' }, ...liga } }], { grupos_acesso: [{ id: 'g_valor', nome: 'Valores' }], ...extra });
const venda = (o = {}) => ({ c_data: HOJE, c_vence: dia(30), c_valor: '1500.50', c_parceiro: { id: cliente.id }, c_natureza: { id: rec.id }, c_obs: 'Venda de esterco', ...o });

before(async () => {
  process.env[CHAVE] = '*';
  // O Estoque, a manutenção e o Financeiro no mesmo dia do Studio, que usa o relógio de verdade.
  process.env.MAIKE_TESTE_AGORA = new Date().toISOString();
  app = await criarApp();
  await app.ready();
  await limparBanco();
  ({ chamar, criar, publicar } = cenarioDoStudio(app));
  A = await cenarioDoStudio(app).montar();
  const base = { cliente_id: A.c, empresa_id: A.empresa.id };
  const p = prisma();
  sal = await p.produto.create({ data: { ...base, numero_produto: 'P-1', nome_produto: 'Sal mineral', unidade_principal_estoque: 'KG' } });
  await p.produtoUnidadeConversao.create({ data: { cliente_id: A.c, produto_id: sal.id, sigla: 'SC', operacao: 'MULTIPLICA', fator: '25' } });
  await p.unidadeMedida.create({ data: { cliente_id: A.c, numero_unidade: '901', sigla: 'SC', descricao: 'Saca' } });
  racao = await p.produto.create({ data: { ...base, numero_produto: 'P-2', nome_produto: 'Ração', unidade_principal_estoque: 'KG' } });
  vacina = await p.produto.create({ data: { ...base, numero_produto: 'P-3', nome_produto: 'Vacina', unidade_principal_estoque: 'UN', controla_lote: true, controla_validade: true } });
  galpao = await p.localEstoque.create({ data: { cliente_id: A.c, numero_local: '9001', nome: 'Galpão' } });
  barracao = await p.localEstoque.create({ data: { cliente_id: A.c, numero_local: '9002', nome: 'Barracão' } });
  const familia = await p.familiaPatrimonial.create({ data: { cliente_id: A.c, codigo: 'MAQ_D813', nome: 'Máquinas', natureza: 'MAQUINA' } });
  const tipoBem = await p.tipoPatrimonial.create({ data: { cliente_id: A.c, familia_id: familia.id, codigo: 'TRATOR_D813', nome: 'Trator' } });
  trator = await p.bemPatrimonial.create({ data: { ...base, numero: 'B-1', nome: 'Trator 1', natureza: 'MAQUINA', familia_id: familia.id, tipo_id: tipoBem.id, medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: 10, medidor_leitura_atual: 10, medidor_data_leitura: new Date('2026-01-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL' } });
  forn = await p.fornecedor.create({ data: { ...base, numero_cadastro: '101', tipo_pessoa: 'Jurídica', nome: 'Agro Insumos', tipos: ['fornecedor'] } });
  cliente = await p.fornecedor.create({ data: { ...base, numero_cadastro: '102', tipo_pessoa: 'Jurídica', nome: 'Frigorífico', tipos: ['cliente'] } });
  desp = await p.naturezaFinanceira.create({ data: { ...base, numero: '11', tipo: 'DESPESA', nome: 'Insumos' } });
  rec = await p.naturezaFinanceira.create({ data: { ...base, numero: '12', tipo: 'RECEITA', nome: 'Vendas' } });
  certo(await chamar(A.admin, 'PUT', '/perfis-financeiros-empresa', { empresa_id: A.empresa.id, pais: 'BR', moeda: 'BRL', locale: 'pt-BR' }));
  const compra = certo(await chamar(A.admin, 'GET', '/estoque/motivos-entrada')).items.find((m) => m.nome === 'Compra').id;
  const entra = (produto, local, quantidade, extra = {}) => ({ produto_id: produto.id, local_estoque_id: local.id, unidade: produto.unidade_principal_estoque, quantidade, custo_unitario: '3', ...extra });
  for (const x of [[entra(sal, galpao, '1000'), entra(racao, barracao, '500'), entra(racao, galpao, '500')], [entra(vacina, galpao, '5', { lote_fabricante: 'NOVO', data_validade: dia(300) })], [entra(vacina, galpao, '5', { lote_fabricante: 'VELHO', data_validade: dia(30) })]]) {
    const e = await chamar(A.admin, 'POST', '/estoque/entradas', { empresa_id: A.empresa.id, operation_id: op(), motivo_id: compra, data_entrada: dia(-5), itens: x });
    assert.equal(e.status, 201, JSON.stringify(e.corpo));
  }
});
beforeEach(async () => { process.env.MAK_STUDIO_EFEITOS_LIGADOS = TODOS; await prisma().propostaAutomacao.deleteMany({ where: { cliente_id: A.c } }); });
after(async () => { delete process.env[CHAVE]; delete process.env.MAK_STUDIO_EFEITOS_LIGADOS; await limparBanco(); await app.close(); await encerrar(); });

describe('saída com lista de itens', () => {
  test('cada item vira uma linha de uma saída só, com a unidade do item convertida e o lote mais perto de vencer primeiro', async () => {
    const d = await paraTodos(docSaida());
    const antes = [await saldo(sal), await saldo(vacina)];
    const r = await confirmado(d, { c_data: dia(-1), c_deposito: { id: galpao.id }, c_itens: itens([sal, '2', { i_unidade: 'o_sc' }], [vacina, '7'], [sal, '10', { i_unidade: 'o_kg' }]) });
    const [p, ...mais] = await propostas();
    assert.deepEqual([mais, p.corpo.data_saida, p.corpo.itens.map((i) => [i.quantidade, i.unidade])], [[], dia(-1), [['2', 'SC'], ['7', 'UN'], ['10', 'KG']]]);
    assert.ok(/Vacina/.test(JSON.stringify(p.linhas)) && /Sal mineral/.test(JSON.stringify(p.linhas)), 'quem confere lê os dois produtos');
    assert.deepEqual([await saldo(sal), await saldo(vacina)], antes, 'nada muda até alguém confirmar');
    const [um, dois] = await Promise.all([decidir(p, 'confirmar'), decidir(p, 'confirmar')]);
    assert.deepEqual([um.status, dois.status].sort(), [200, 409]);
    assert.deepEqual([await saldo(sal), await saldo(vacina)], [antes[0] - 60, antes[1] - 7]);
    const s = await prisma().saidaEstoque.findFirst({ where: { cliente_id: A.c }, orderBy: { createdAt: 'desc' }, include: { itens: { orderBy: { ordem: 'asc' } } } });
    assert.deepEqual(s.itens.map((i) => Number(i.quantidade_estoque)), [50, 7, 10]);
    const camadas = await prisma().estoqueLoteNota.findMany({ where: { cliente_id: A.c, produto_id: vacina.id }, select: { lote_fabricante: true, quantidade_disponivel: true } });
    assert.deepEqual(Object.fromEntries(camadas.map((c) => [c.lote_fabricante, Number(c.quantidade_disponivel)])), { NOVO: 3, VELHO: 0 });
    recusou(await agir(d, r, 'cancelar', { motivo: 'engano' }), 409, 'efeito_lancado');
    assert.ok((await chamar(A.admin, 'POST', `/estoque/saidas/${s.id}/excluir`, { empresa_id: A.empresa.id, versao: s.versao, motivo: 'engano', operation_id: op() })).status < 300);
    assert.deepEqual([await estados(d, r), await saldo(sal)], [['desfeito'], antes[0]]);
    await restaurar('SaidaEstoque', s.id);
    assert.deepEqual([await estados(d, r), await saldo(sal)], [['lancado'], antes[0] - 60]);
    recusou(await agir(d, r, 'cancelar', { motivo: 'engano' }), 409, 'efeito_lancado');
  });

  test('o depósito pode sair do item; falta num deles diz qual', async () => {
    const d = await paraTodos(docSaida({ deposito: doItem('i_deposito') }));
    const r = await novo(d, { c_itens: itens([racao, '1', { i_deposito: { id: galpao.id } }], [racao, '2']) });
    const x = await agir(d, r, 'confirmar');
    recusou(x, 400, 'integracao_incompleta');
    assert.match(x.corpo.message, /Depósito no item 2 de "Insumos"/);
    const y = await agir(d, r, 'confirmar', { valores: { c_itens: itens([racao, '1', { i_deposito: { id: galpao.id } }], [racao, '2', { i_deposito: { id: barracao.id } }]) } });
    assert.equal(y.status, 200, JSON.stringify(y.corpo));
    assert.deepEqual((await propostas())[0].corpo.itens.map((i) => i.local_estoque_id), [galpao.id, barracao.id]);
    await lancar();
  });

  test('tudo ou nada: um item que o Estoque recusa não deixa nenhum entrar, e a recusa diz qual é', async () => {
    const d = await paraTodos(docSaida());
    const antes = [await saldo(sal), await saldo(racao), (await quantos()).saidas];
    await confirmado(d, { c_deposito: { id: galpao.id }, c_itens: itens([sal, '1'], [racao, '99999']) });
    const [p] = await propostas();
    const r = certo(await decidir(p, 'confirmar'));
    assert.equal(r.confirmada, false);
    assert.match(r.motivo, /^item 2: /);
    assert.deepEqual([await saldo(sal), await saldo(racao), (await quantos()).saidas, (await propostas()).length], [...antes, 1]);
  });

  test('zero, unidade que não existe e itens demais não confirmam; sem nenhum item, não há o que lançar', async () => {
    const d = await paraTodos(docSaida());
    const tentar = async (c_itens) => agir(d, await novo(d, { c_deposito: { id: galpao.id }, c_itens }), 'confirmar');
    const zero = await tentar(itens([sal, '1'], [sal, '0']));
    recusou(zero, 400, 'integracao_sem_valor');
    assert.match(zero.corpo.message, /"Quantidade" no item 2/);
    recusou(await tentar(itens([sal, '1', { i_unidade: 'o_balde' }])), 409, 'efeito_sem_unidade');
    recusou(await tentar(itens(...Array.from({ length: MAX_ITENS + 1 }, () => [sal, '1']))), 400, 'integracao_com_itens_demais');
    assert.equal(CATALOGO_DO_MAIKE.integracoes['estoque.saida'].maximo_de_itens, MAX_ITENS);
    const vazio = await tentar([]);
    assert.equal(vazio.status, 200, JSON.stringify(vazio.corpo));
    assert.deepEqual([await propostas(), await efeitos(d, vazio.corpo.registro)], [[], []]);
    // A unidade que o produto não tem vai como a pessoa escreveu, e o Estoque recusa em palavras.
    await confirmado(d, { c_deposito: { id: galpao.id }, c_itens: itens([racao, '3', { i_unidade: 'o_t' }]) });
    const r = certo(await decidir((await propostas())[0], 'confirmar'));
    assert.deepEqual([r.confirmada, /unidade TONELADA /.test(r.motivo)], [false, true], r.motivo);
  });

  test('a lista de acesso restrito só mostra a proposta a quem a vê', async () => {
    const doc = docSaida({}, { grupos_acesso: [{ id: 'g_i', nome: 'Insumos' }] });
    doc.campos = doc.campos.map((c) => (c.id === 'c_itens' ? { ...c, grupo_acesso: 'g_i' } : c));
    const d = await paraTodos(doc);
    await confirmado(d, { c_deposito: { id: galpao.id }, c_itens: itens([sal, '1']) });
    const estoque = { modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, saida: true };
    const ve = async (grupos) => (await propostas((await A.pessoa([estoque, linha(`studio:${d.id}`, ['visualizar'], { grupos })])).token)).length;
    assert.deepEqual([await ve({}), await ve({ g_i: 'ver' })], [0, 1]);
  });
});

describe('manutenção de máquina', () => {
  test('fica pronta, alguém confirma e nasce uma manutenção aberta; excluir e restaurar lá se reflete aqui', async () => {
    const d = await paraTodos(docManutencao());
    const r = await confirmado(d, { c_data: HOJE, c_maquina: { id: trator.id }, c_oque: 'Trocar o óleo', c_quem: { id: A.usuario.id } });
    const [p] = await propostas();
    assert.deepEqual([p.operacao, p.corpo.bem_id, p.corpo.tipo, p.corpo.descricao, p.corpo.data, (await quantos()).manutencoes], ['manutencao.confirmar', trator.id, 'PREVENTIVA', 'Trocar o óleo', HOJE, 0]);
    // D-PROD-870: quem é usuário do sistema vai na coluna, e não mais na observação.
    assert.equal(p.corpo.responsavel_usuario_id, A.usuario.id);
    assert.match(p.corpo.observacao, /^Uso .+ nº 1$/);
    const { id } = await lancar();
    const m = await prisma().manutencaoBem.findUnique({ where: { id } });
    assert.deepEqual([m.situacao, m.bem_id, m.responsavel_usuario_id, await estados(d, r)], ['ABERTA', trator.id, A.usuario.id, ['lancado']]);
    const x = await agir(d, r, 'cancelar', { motivo: 'engano' });
    recusou(x, 409, 'efeito_lancado');
    assert.match(x.corpo.message, /manutenção de Trator 1/);
    await excluir(`/manutencoes-bem/${id}`);
    assert.deepEqual(await estados(d, r), ['desfeito']);
    await restaurar('ManutencaoBem', id);
    assert.deepEqual(await estados(d, r), ['lancado']);
  });

  test('marcada para depois: fica esperando o dia, com o motivo; e quem não lança manutenção não a vê', async () => {
    const d = await paraTodos(docManutencao());
    const r = await confirmado(d, { c_data: dia(20), c_maquina: { id: trator.id }, c_oque: 'Revisão' });
    const [p] = await propostas();
    const y = certo(await decidir(p, 'confirmar'));
    assert.deepEqual([y.confirmada, /depois de hoje/.test(y.motivo), await estados(d, r)], [false, true, ['proposto']]);
    assert.ok(Date.parse(p.vence_em) > Date.parse(dia(105)));
    const modulo = linha(`studio:${d.id}`, ['visualizar']);
    const semMaquina = await A.pessoa([modulo]);
    const comMaquina = await A.pessoa([modulo, { modulo_id: 'patrimonio', tela_id: 'pat-bens-patrimoniais', visualizar: true, novo: true }]);
    assert.deepEqual([(await propostas(semMaquina.token)).length, (await propostas(comMaquina.token)).length, (await decidir(p, 'confirmar', semMaquina.token)).status], [0, 1, 404]);
    assert.equal(certo(await agir(d, r, 'cancelar', { motivo: 'não precisa' })).registro.situacao, 'cancelado');
    assert.deepEqual(await propostas(), []);
  });
});

describe('Financeiro', () => {
  test('receita: fica pronta, alguém confirma e nasce UM rascunho, sem título em aberto, sem baixa e sem tocar no que já existe', async () => {
    const d = await paraTodos(docFinanceiro('financeiro.receita'));
    const antes = await quantos();
    const r = await confirmado(d, venda());
    assert.deepEqual({ ...await quantos(), propostas: 0 }, { ...antes, propostas: 0 });
    const [p] = await propostas();
    assert.deepEqual([p.operacao, p.corpo.direcao, p.corpo.valor_bruto, p.corpo.condicao, p.corpo.parcelas], ['financeiro.criar', 'RECEBER', '1500.5', 'PRAZO', [{ vencimento: dia(30), valor: '1500.5' }]]);
    assert.match(p.corpo.descricao, /^Venda de esterco \(Uso .+ nº 1\)$/);
    const [um, dois] = await Promise.all([decidir(p, 'confirmar'), decidir(p, 'confirmar')]);
    assert.deepEqual([um.status, dois.status].sort(), [200, 409]);
    const { registro: { id } } = [um, dois].find((x) => x.status === 200).corpo;
    const f = await prisma().operacaoFinanceira.findUnique({ where: { id } });
    assert.deepEqual([f.status, f.direcao, Number(f.valor_total), f.parceiro_id, (await quantos()).titulos, (await quantos()).financeiro], ['RASCUNHO', 'RECEBER', 1500.5, cliente.id, antes.titulos, antes.financeiro + 1]);
    assert.deepEqual((await efeitos(d, r)).map((e) => [e.tipo, e.estado, e.rascunho]), [['financeiro.receita', 'lancado', true]]);
    const x = await agir(d, r, 'cancelar', { motivo: 'engano' });
    recusou(x, 409, 'efeito_lancado');
    assert.match(x.corpo.message, new RegExp(`receita ${f.numero}.*descarte o rascunho`));

    // Confirmada no Financeiro, retificada lá, excluída e restaurada: o registro acompanha.
    const c = certo(await chamar(A.admin, 'POST', `/operacoes-financeiras/${id}/confirmar`, { empresa_id: A.empresa.id, versao: f.versao, operation_id: op() }));
    assert.deepEqual((await efeitos(d, r)).map((e) => [e.estado, e.rascunho]), [['lancado', undefined]]);
    const { empresa_id, direcao, conteudo, parceiro_id, data_emissao, rateios, rateio_modo } = { ...p.corpo, empresa_id: A.empresa.id };
    const doc = { empresa_id, direcao, parceiro_id, data_emissao, rateios, rateio_modo, condicao: 'AVISTA', parcelas: [{ vencimento: HOJE, valor: '1400' }], operation_id: op(), motivo: 'valor certo' };
    const v = certo(await chamar(A.admin, 'POST', `/operacoes-financeiras/${id}/retificar`, { ...doc, conteudo, valor_bruto: '1400', versao: c.versao })).versao;
    assert.deepEqual(await estados(d, r), ['lancado']);
    // Com produto, a retificação troca o documento por outro: vale o novo.
    const item = { tipo_item: 'MERCADORIA', produto_id: racao.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: '10', valor_unitario: '140' };
    const t = certo(await chamar(A.admin, 'POST', `/operacoes-financeiras/${id}/retificar`, { ...doc, operation_id: op(), conteudo: 'COM_PRODUTOS', data_operacional: HOJE, efeito_fisico_confirmado: true, itens: [item], versao: v })).retificacao;
    assert.deepEqual([t.modo, await estados(d, r)], ['SUBSTITUICAO', ['lancado']]);
    const atual = await prisma().operacaoFinanceira.findUnique({ where: { id: t.operacao_atual_id } });
    assert.ok((await chamar(A.admin, 'POST', `/operacoes-financeiras/${atual.id}/excluir`, { empresa_id: A.empresa.id, versao: atual.versao, operation_id: op(), motivo: 'engano' })).status < 300);
    assert.deepEqual(await estados(d, r), ['desfeito']);
    await restaurar('OperacaoFinanceira', atual.id);
    assert.deepEqual(await estados(d, r), ['lancado']);
  });

  test('rascunho descartado no Financeiro: o registro diz que não vale, e cancela', async () => {
    const d = await paraTodos(docFinanceiro('financeiro.despesa'));
    const r = await confirmado(d, venda({ c_parceiro: { id: forn.id }, c_natureza: { id: desp.id }, c_vence: null }));
    assert.deepEqual([(await propostas())[0].corpo.direcao, (await propostas())[0].corpo.condicao], ['PAGAR', 'AVISTA']);
    const { id } = await lancar();
    await excluir(`/operacoes-financeiras/${id}?empresa_id=${A.empresa.id}&versao=1`);
    assert.deepEqual(await estados(d, r), ['desfeito']);
    await restaurar('OperacaoFinanceiraRascunho', id);
    assert.deepEqual(await estados(d, r), ['lancado']);
    const f = await prisma().operacaoFinanceira.findFirst({ where: { cliente_id: A.c, status: 'RASCUNHO', direcao: 'PAGAR' }, orderBy: { createdAt: 'desc' } });
    await excluir(`/operacoes-financeiras/${f.id}?empresa_id=${A.empresa.id}&versao=${f.versao}`);
    assert.equal(certo(await agir(d, r, 'cancelar', { motivo: 'engano' })).registro.situacao, 'cancelado');
  });

  test('sem parceiro ou categoria não publica nem confirma; vencimento antes da data não confirma', async () => {
    const semNatureza = docFinanceiro('financeiro.receita');
    delete semNatureza.integracoes[0].liga.natureza;
    const x = await publicar(A.admin, certo(await publicar(A.admin, await criar(A.admin, { documento: semNatureza }))).definicao, 'todos');
    recusou(x, 400, 'integracao_incompleta');
    assert.match(x.corpo.message, /Categoria financeira/);
    const d = await paraTodos(docFinanceiro('financeiro.receita'));
    recusou(await agir(d, await novo(d, venda({ c_parceiro: null })), 'confirmar'), 400, 'integracao_incompleta');
    recusou(await agir(d, await novo(d, venda({ c_vence: dia(-3) })), 'confirmar'), 409, 'efeito_vencimento');
    recusou(await agir(d, await novo(d, venda({ c_valor: '0' })), 'confirmar'), 400, 'integracao_sem_valor');
  });

  test('só decide quem lança no Financeiro e vê o valor do registro', async () => {
    const d = await paraTodos(docFinanceiro('financeiro.receita'));
    await confirmado(d, venda());
    const [p] = await propostas();
    const fin = { modulo_id: 'gestao-rural', tela_id: 'ges-lancamentos-financeiros', visualizar: true, novo: true };
    const pessoa = (linhas) => A.pessoa(linhas);
    const comTudo = await pessoa([fin, linha(`studio:${d.id}`, ['visualizar'], { grupos: { g_valor: 'ver' } })]);
    const semValor = await pessoa([fin, linha(`studio:${d.id}`, ['visualizar'])]);
    const semFinanceiro = await pessoa([linha(`studio:${d.id}`, ['visualizar'], { grupos: { g_valor: 'ver' } })]);
    assert.deepEqual((await propostas(comTudo.token)).map((x) => x.id), [p.id]);
    for (const x of [semValor, semFinanceiro]) assert.deepEqual([await propostas(x.token), (await decidir(p, 'confirmar', x.token)).status], [[], 404]);
    assert.equal(certo(await decidir(p, 'confirmar', comTudo.token)).confirmada, true);
  });

  test('receita e despesa no mesmo registro: cada uma é uma, e cancelar diz as duas', async () => {
    const doc = docFinanceiro('financeiro.receita');
    doc.campos.push({ id: 'c_forn', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Fornecedor' }, { id: 'c_desp', tipo: 'vinculo', alvo: 'categoria_financeira', rotulo: 'Categoria da despesa' });
    doc.integracoes.push({ id: 'i_d', tipo: 'financeiro.despesa', liga: { valor: { campo: 'c_valor' }, data: { campo: 'c_data' }, parceiro: { campo: 'c_forn' }, natureza: { campo: 'c_desp' } } });
    const d = await paraTodos(doc);
    const r = await confirmado(d, venda({ c_forn: { id: forn.id }, c_desp: { id: desp.id } }));
    for (const p of await propostas()) assert.equal(certo(await decidir(p, 'confirmar')).confirmada, true);
    assert.deepEqual((await efeitos(d, r)).map((e) => [e.tipo, e.estado]).sort(), [['financeiro.despesa', 'lancado'], ['financeiro.receita', 'lancado']]);
    const x = await agir(d, r, 'cancelar', { motivo: 'engano' });
    assert.ok(/receita/.test(x.corpo.message) && /despesa/.test(x.corpo.message), x.corpo.message);
  });
});

describe('desligado, como nasce: nada chega ao Financeiro nem à manutenção por nenhum caminho', () => {
  const casos = () => [['financeiro.receita', docFinanceiro('financeiro.receita'), venda()], ['financeiro.despesa', docFinanceiro('financeiro.despesa'), venda({ c_parceiro: { id: forn.id }, c_natureza: { id: desp.id } })], ['manutencao.tarefa', docManutencao(), { c_data: HOJE, c_maquina: { id: trator.id }, c_oque: 'Trocar o óleo' }]];

  test('confirmar (na hora, em teste, vindo da fila do aparelho, repetido), aprovar, passar uma versão nova, refazer o índice: só simulado', async () => {
    for (const [tipo, doc, valores] of casos()) {
      const d = await paraTodos({ ...doc, fluxo: { confirmacao: true, aprovacao: { sempre: true } } });
      process.env.MAK_STUDIO_EFEITOS_LIGADOS = 'estoque.saida';
      const antes = await quantos();
      const teste = await confirmado(d, valores, { ambiente: 'teste', versao_definicao: d.versao_teste });
      certo(await agir(d, teste, 'aprovar', { ambiente: 'teste', versao_definicao: d.versao_teste }));
      const noAparelho = { criado_no_aparelho: new Date(Date.now() - 86_400_000).toISOString(), aparelho: 'celular' };
      const r = await novo(d, valores, noAparelho);
      const pedido = { operation_id: op(), registro_id: r.id, versao_registro: r.versao, acao: 'confirmar', ...noAparelho };
      const [um, dois] = [await comando(d, pedido), await comando(d, pedido)];
      assert.deepEqual([um.status, dois.corpo.repetido], [200, true]);
      const aprovado = certo(await agir(d, um.corpo.registro, 'aprovar')).registro;
      certo(await chamar(A.admin, 'POST', `/studio/definicoes/${d.id}/indice`, { limite: 100 }));
      assert.deepEqual([await quantos(), (await efeitos(d, aprovado)).map((e) => [e.tipo, e.modo, e.estado]), await propostas()], [antes, [[tipo, 'simulado', 'simulado']], []], tipo);
      // E um módulo que lança ali não chega a todos enquanto o destino está desligado.
      recusou(await publicar(A.admin, certo(await publicar(A.admin, await criar(A.admin, { documento: { ...doc, nome: `Outro ${randomUUID().slice(0, 5)}` } }))).definicao, 'todos'), 400, 'integracao_so_simulada');
      // Ligar depois não lança o que já estava confirmado: nem ligando, nem mexendo nele, nem cancelando.
      process.env.MAK_STUDIO_EFEITOS_LIGADOS = TODOS;
      assert.deepEqual([await estados(d, aprovado), await propostas()], [['simulado'], []]);
      certo(await agir(d, aprovado, 'cancelar', { motivo: 'engano' }));
      assert.deepEqual([await estados(d, aprovado), await quantos()], [['desfeito'], antes]);
    }
  });

  test('o que ficou pronto enquanto estava ligado não entra depois de desligar; a saída de estoque segue como era', async () => {
    for (const [tipo, doc, valores] of casos()) {
      const d = await paraTodos(doc);
      const r = await confirmado(d, valores);
      const [p] = await propostas();
      const antes = await quantos();
      process.env.MAK_STUDIO_EFEITOS_LIGADOS = 'estoque.saida';
      assert.deepEqual([await propostas(), (await decidir(p, 'confirmar')).status, (await decidir(p, 'recusar')).status, await estados(d, r), await quantos()], [[], 404, 404, ['desligado'], antes], tipo);
      certo(await agir(d, r, 'cancelar', { motivo: 'engano' }));
      process.env.MAK_STUDIO_EFEITOS_LIGADOS = TODOS;
      assert.deepEqual(await propostas(), []);
    }
    const d = await paraTodos(docSaida());
    await confirmado(d, { c_deposito: { id: galpao.id }, c_itens: itens([sal, '1']) });
    process.env.MAK_STUDIO_EFEITOS_LIGADOS = '';
    assert.equal((await propostas()).length, 1);
  });
});
