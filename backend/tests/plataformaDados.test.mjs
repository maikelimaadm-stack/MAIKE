/**
 * D-PROD-734 — catálogo de dados e indicadores contra PostgreSQL real: a leitura das fontes, a conta oficial de cada
 * indicador (conferida com a rota que já existe, quando existe), a permissão por fonte e por campo, o isolamento entre
 * clientes e fazendas e as recusas. "Hoje" da fazenda = 2027-06-15.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { avaliarCondicao, avaliarFormula } from '../../compartilhado/plataforma/index.js';
import { lerFonte } from '../src/plataforma/catalogoDados/leitorFonte.js';
import { camposDoMotor } from '../src/plataforma/catalogoDados/catalogoDados.js';
import { lerConsumoPorMaquina } from '../src/plataforma/porta/consumoTanqueCheio.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';
import { calcularIndicadores } from '../src/plataforma/indicadores/calcularIndicadores.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { acoesAbastecimento, corpoAbastecimento, http, montarAbastecimento, prisma } from './patrimonioP1AbastecimentoCenario.mjs';

const dia = (s) => new Date(`${s}T00:00:00.000Z`);
/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {any} */
let s;
/** @type {any} */
let outro;
let req;
let ok;

/** Rebanho direto no banco: vacas desde 01/01, bois desde 01/06, uma morte, dois nascimentos e uma transferência. */
const montarRebanho = async (c, e) => {
  const p = prisma();
  const base = { cliente_id: c, empresa_id: e };
  const setor = await p.setor.create({ data: { ...base, numero_setor: `S-${randomUUID().slice(0, 5)}`, nome: `Setor ${randomUUID().slice(0, 5)}` } });
  const area = (nome, ha, extra = {}) => p.areaPastagem.create({
    data: { ...base, setor_id: setor.id, setor_nome: setor.nome, numero_area: `A-${randomUUID().slice(0, 6)}`, nome, tamanho_hectares: ha, ...extra },
  });
  const A = await area('Pasto A', '100', { area_pastejada: '80' });
  const B = await area('Pasto B', '20');
  await area('Curral', '5', { tipo_cultura: 'Infraestrutura' });
  await area('Pasto parado', '50', { ativo: false });
  const origem = await p.entradaAnimais.create({ data: { ...base, numero_entrada: `E-${randomUUID().slice(0, 6)}`, tipo: 'Compra', data_entrada: dia('2027-01-01') } });
  const grupo = (a, categoria, qtd, peso) => p.posicaoRebanho.create({
    data: { ...base, area_id: a.id, chave_identidade: randomUUID(), nome: categoria, categoria, categoria_manejo_nome: categoria.toUpperCase(), quantidade_cabecas: qtd, peso_medio_kg: peso },
  });
  const vacas = await grupo(A, 'Vaca + 36 meses', 99, '450');
  const bois = await grupo(B, 'Boi 25 a 36 meses', 20, '360.5');
  const bezerros = await grupo(A, 'Bezerro 0 a 12 meses', 2, null);
  const evento = async (tipo, d, partidas, extra = {}) => {
    const ev = await p.eventoRebanho.create({ data: { ...base, tipo, data_operacional: dia(d), operation_id: randomUUID(), ...extra } });
    for (const [posicao, delta] of partidas) await p.partidaRebanho.create({ data: { ...base, evento_id: ev.id, posicao_id: posicao.id, origem_id: origem.id, data_operacional: dia(d), delta } });
  };
  await evento('ENTRADA', '2027-01-01', [[vacas, 100]]);
  await evento('ENTRADA', '2027-06-01', [[bois, 20]]);
  await evento('MORTE', '2027-06-06', [[vacas, -1]]);
  await evento('NASCIMENTO', '2027-06-11', [[bezerros, 2]]);
  await evento('MORTE', '2027-06-07', [[vacas, -5]], { situacao: 'cancelado', cancelado_em: new Date() });
};

/** Uma atividade com insumo, máquina e pessoa, uma peça de manutenção, um planejamento e uma medição de capim (D-PROD-855). */
const montarAtividade = async (grupo) => {
  const p = prisma();
  const base = { cliente_id: s.c, empresa_id: s.e1.id };
  const quem = { usuario_id: 'u', usuario_nome: 'U' };
  const pasto = await p.areaPastagem.findFirst({ where: { ...base, nome: 'Pasto A' } });
  const rocada = await p.tipoAtividade.create({ data: { cliente_id: s.c, nome: 'Roçada', grupo_atividade_id: grupo.id, grupo_atividade_nome: 'Geral', vale_para: 'AMBOS', medido_em: 'HA' } });
  const saidas = await p.movimentacaoEstoque.findMany({ where: { ...base, tipo_movimentacao: 'Saída' }, orderBy: { id: 'asc' }, take: 2 });
  const atividade = (extra) => p.apontamentoAtividade.create({ data: { ...base, ...quem, area_id: pasto.id, area_nome: pasto.nome, tipo_atividade_id: rocada.id, tipo_atividade_nome: 'Roçada', data: dia('2027-06-09'), quantidade: '12', medido_em: 'HA', ...extra } });
  const [feita, excluida] = [await atividade({}), await atividade({ excluido_em: new Date() })];
  const insumo = (movimento) => ({ ...base, ordem: 1, produto_id: s.diesel.id, local_estoque_id: s.local.id, unidade: 'L', quantidade: '20', quantidade_estoque: '20', fator: '1', movimentacao_estoque_id: movimento.id });
  const pessoa = await p.fornecedor.create({ data: { ...base, numero_cadastro: 'P-1', tipo_pessoa: 'Física', nome: 'João', tipos: ['funcionario'] } });
  for (const [a, movimento] of [[feita, saidas[0]], [excluida, saidas[1]]]) {
    const da = { ...base, apontamento_atividade_id: a.id, ordem: 1 };
    await p.apontamentoAtividadeProduto.create({ data: { ...insumo(movimento), apontamento_atividade_id: a.id } });
    await p.apontamentoAtividadeMaquina.create({ data: { ...da, bem_id: s.trator.id, medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', leitura_inicial: '10', leitura_final: '18.5', uso: '8.5', custo_unitario: '150', area_feita: '12' } });
    await p.apontamentoAtividadeMaoObra.create({ data: { ...da, parceiro_id: pessoa.id, unidade: 'DIARIA', quantidade: '2', custo_unitario: '180' } });
  }
  const manutencao = await p.manutencaoBem.findFirst({ where: base });
  await p.manutencaoBemItem.create({ data: { ...insumo(saidas[0]), manutencao_id: manutencao.id } });
  await p.manutencaoBemItem.create({ data: { ...insumo(saidas[1]), manutencao_id: manutencao.id, ordem: 2, excluido_em: new Date() } });
  const modelo = await p.modeloProcesso.create({ data: { cliente_id: s.c, nome: 'Reforma', vale_para: 'PASTAGEM' } });
  await p.processoArea.create({ data: { ...base, area_id: pasto.id, area_nome: pasto.nome, modelo_processo_id: modelo.id, modelo_processo_nome: 'Reforma', data_inicio: dia('2027-06-01'), area_trabalhada_ha: '40' } });
  await p.medicaoForragem.create({ data: { ...base, area_id: pasto.id, data_medicao: dia('2027-06-08'), metodo: 'REGUA', altura_media_cm: '32.5', qtd_leituras: 3, situacao: 'PRONTO' } });
  return saidas;
};

const valores = async (query, token = s.token, status = 200) => {
  const r = await req('GET', `/plataforma/indicadores/valores?${new URLSearchParams({ empresa_id: s.e1.id, ...query })}`, token);
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
const um = async (id, query = {}, token = s.token) => (await valores({ ids: id, ...query }, token)).indicadores[0];

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  ({ req, ok } = http(app));
  s = await montarAbastecimento(app);
  outro = await montarAbastecimento(app);
  await montarRebanho(s.c, s.e1.id);
  await montarRebanho(s.c, s.e2.id);
  await montarRebanho(outro.c, outro.e1.id);
  const { confirmar } = acoesAbastecimento(app);
  for (const [x, extra] of [
    [s, { data_operacional: '2027-06-05', medidor_leitura: '1550', quantidade: '20' }],
    [s, { data_operacional: '2027-06-08', medidor_leitura: '1555', quantidade: '30', tanque_cheio: false }],
    [s, { data_operacional: '2027-06-10', medidor_leitura: '1560', quantidade: '45.5' }],
    [outro, { data_operacional: '2027-06-10', medidor_leitura: '1560', quantidade: '10' }],
  ]) await ok(confirmar(x.token, corpoAbastecimento(x, extra)), 201);
  await s.compraP3(s.e1, s.diesel, s.local2, { quantidade: '10', preco: '7.33' });
  await s.compraP3(s.e2, s.diesel2, s.local2, { quantidade: '10', preco: '99' });
  await prisma().manutencaoBem.create({
    data: {
      cliente_id: s.c, empresa_id: s.e1.id, bem_id: s.trator.id, tipo: 'CORRETIVA', descricao: 'troca de correia', data: dia('2027-06-09'), situacao: 'CONCLUIDA', data_conclusao: dia('2027-06-09'),
      horas_parada: '6', valor_mao_de_obra: '150.5', operation_id: randomUUID(), usuario_id: 'u', usuario_nome: 'U',
    },
  });
  for (const [x, bem] of [[s, s.trator], [outro, outro.trator]]) {
    await prisma().produtoReposicaoLocal.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, produto_id: x.diesel.id, local_estoque_id: x.local.id, ponto_reposicao: '9000', estoque_maximo: '9500' } });
    await prisma().planoManutencaoBem.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, bem_id: bem.id, nome: 'Troca de óleo', intervalo_dias: 30, ultima_data: dia('2027-01-01'), usuario_id: 'u', usuario_nome: 'U' } });
  }
  const cocho = await prisma().pontoSuplementacao.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_ponto: '1', nome_ponto: 'Cocho 1', capacidade_cocho_kg: '300', metragem_cocho_m: '4' } });
  await prisma().leituraCocho.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, ponto_suplementacao_id: cocho.id, data_leitura: dia('2027-06-10'), escore: 'VAZIO', estrutura: 'BOA', sobra_estimada_kg: '12.5', desvio_percentual: '-20' } });
  await prisma().bebedouro.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, nome: 'Bebedouro 1', tipo: 'Australiano', capacidade_litros: '5000' } });
  const grupo = await prisma().grupoAtividade.create({ data: { cliente_id: s.c, nome_grupo: 'Geral' } });
  await montarAtividade(grupo);
  const tipo = await prisma().tipoTarefa.create({ data: { cliente_id: s.c, nome_tipo: 'Geral', grupo_atividade_id: grupo.id, grupo_atividade_nome: 'Geral' } });
  await prisma().lancamentoTarefa.createMany({
    data: [['2027-06-14', 'Pendente'], ['2027-06-15', 'Pendente'], ['2027-06-01', 'Concluída'], [null, 'Pendente']].map(([d, status], i) => ({
      cliente_id: s.c, empresa_id: s.e1.id, titulo: `Tarefa ${i}`, tipo: 'Geral', tipo_tarefa_id: tipo.id, tipo_tarefa_nome: 'Geral', status, prioridade: 'Alta', data_prevista: d ? dia(d) : null,
    })),
  });
});
after(async () => {
  await limparBanco();
  await app.close();
  await encerrar();
});

const naFazenda = (fn, x = s, empresa = x.e1.id) => portaMaike.emLeitura({ clienteId: x.c }, empresa, (f) => fn({ ...f, clienteId: x.c }));
const fonte = (id) => portaMaike.oQueExiste().catalogo.get(id);

describe('leitura das fontes', () => {
  test('as 35 fontes leem todos os campos, só do cliente e da fazenda pedidos', async () => {
    const { catalogo } = portaMaike.oQueExiste();
    assert.equal(catalogo.size, 35);
    const vazias = [];
    for (const f of catalogo.values()) {
      const campos = f.campos.map((c) => c.id);
      const linhas = await naFazenda((x) => lerFonte(f, { ...x, campos, ...(f.data ? { periodo: { de: null, ate: x.hoje } } : {}) }));
      for (const l of linhas) assert.deepEqual(Object.keys(l).sort(), [...campos].sort(), f.id);
      // Todo valor lido é do tipo declarado: o motor aceita cada campo sem erro.
      for (const c of f.campos) for (const l of linhas) assert.equal(avaliarCondicao({ campo: c.id, op: 'vazio' }, l, { campos: camposDoMotor(f.campos) }), l[c.id] === null, `${f.id}.${c.id}`);
      if (!linhas.length) vazias.push(f.id);
    }
    assert.deepEqual(vazias, ['financeiro.titulos', 'financeiro.baixas', 'patrimonio.diario'], 'as outras têm dado no cenário');
  });

  test('a condição corta no banco só o que sobra: o resultado é igual ao de avaliar tudo na memória', async () => {
    const f = fonte('estoque.movimentos');
    const campos = f.campos.map((c) => c.id);
    const tudo = await naFazenda((x) => lerFonte(f, { ...x, campos }));
    assert.ok(tudo.length >= 4, String(tudo.length));
    const casos = [
      { campo: 'quantidade', op: 'maior', valor: '20' }, { campo: 'quantidade', op: 'entre', valor: ['20', '30'] },
      { campo: 'data', op: 'menor_igual', valor: { hoje: true, dias: -7 } }, { campo: 'data', op: 'igual', valor: '2027-06-10' },
      { e: [{ campo: 'tipo', op: 'igual', valor: 'Saída' }, { campo: 'valor', op: 'menor', valor: '200.5' }] },
      { ou: [{ campo: 'quantidade', op: 'maior', valor: '40' }, { campo: 'produto', op: 'contem', valor: 'DIESEL' }] },
      { campo: 'tipo', op: 'em', valor: ['Entrada', 'Saída'] },
      { nao: { campo: 'data', op: 'maior', valor: '2027-06-05' } }, { campo: 'fornecedor', op: 'diferente', valor: 'x' },
    ];
    for (const condicao of casos) {
      const r = await naFazenda((x) => lerFonte(f, { ...x, campos, condicao }));
      const esperado = tudo.filter((l) => avaliarCondicao(condicao, l, { campos: camposDoMotor(f.campos), hoje: '2027-06-15' }));
      assert.deepEqual(r, esperado, JSON.stringify(condicao));
    }
  });

  test('passa de uma página sem repetir nem perder, e acima do teto recusa em vez de somar pela metade', async () => {
    const p = prisma();
    const marca = randomUUID().slice(0, 6);
    const produto = await p.produto.create({ data: { cliente_id: s.c, empresa_id: s.e2.id, numero_produto: marca, nome_produto: `P ${marca}`, unidade_principal_estoque: 'L' } });
    await p.estoqueLoteNota.createMany({
      data: Array.from({ length: 4100 }, () => ({
        cliente_id: s.c, empresa_id: s.e2.id, produto_id: produto.id, produto_nome: `P ${marca}`, local_estoque_id: s.local.id, local_estoque_nome: 'L', custo_unitario: '0.1', quantidade_entrada: '1.0001', quantidade_disponivel: '1.0001', status: 'Disponivel',
      })),
    });
    const f = fonte('estoque.camadas');
    const condicao = { campo: 'produto', op: 'comeca_com', valor: `P ${marca}` };
    const linhas = await naFazenda((x) => lerFonte(f, { ...x, campos: ['quantidade', 'valor'], condicao }), s, s.e2.id);
    assert.equal(linhas.length, 4100);
    const soma = avaliarFormula({ agregar: 'soma', tabela: 'l', valor: { campo: 'quantidade' } }, { l: linhas }, { campos: { l: { tipo: 'tabela', campos: camposDoMotor(f.campos) } } });
    assert.equal(soma.valor, '4100.41');
    await assert.rejects(naFazenda((x) => lerFonte(f, { ...x, campos: ['quantidade'], limite: 4000 }), s, s.e2.id), (e) => e.codigo === 'CONSULTA_GRANDE_DEMAIS');
    const r = await naFazenda((x) => calcularIndicadores({ ...x, ...portaMaike.oQueExiste(), permite: () => true, casasDaMoeda: () => 2, ids: ['estoque.valor'], limite: 4000 }), s, s.e2.id);
    assert.deepEqual([r.indicadores[0].situacao, r.indicadores[0].valor, r.indicadores[0].motivo], ['SEM_VALOR', null, 'CONSULTA_GRANDE_DEMAIS']);
    await p.estoqueLoteNota.deleteMany({ where: { cliente_id: s.c, produto_nome: `P ${marca}` } });
    await p.produto.delete({ where: { id: produto.id } });
  });

  test('produto em saco tem o saldo em quilo; quilo com litro não se somam', async () => {
    const f = fonte('estoque.camadas');
    const linhas = await naFazenda((x) => lerFonte(f, { ...x, campos: ['produto_id', 'quantidade'] }));
    assert.equal(linhas.find((l) => l.produto_id === s.emSaco.id).unidade, 'KG');
    const somar = (onde) => avaliarFormula({ agregar: 'soma', tabela: 'l', valor: { campo: 'quantidade' }, ...(onde ? { onde } : {}) }, { l: linhas }, { campos: { l: { tipo: 'tabela', campos: camposDoMotor(f.campos) } } });
    assert.deepEqual([somar().valor, somar().motivo], [null, 'UNIDADES_MISTURADAS']);
    assert.equal(somar({ campo: 'unidade', op: 'igual', valor: 'KG' }).valor, '400');
  });

  test('dentro da leitura o banco recusa gravar', async () => {
    await assert.rejects(naFazenda((x) => x.tx.setor.updateMany({ where: { cliente_id: s.c }, data: { nome: 'mudou' } })), /read-only|25006/);
  });
});

describe('indicadores oficiais', () => {
  test('o valor em estoque é o do Saldo do Estoque', async () => {
    const { items } = await ok(req('GET', `/estoque/saldo?empresa_id=${s.e1.id}`, s.token));
    const total = items.reduce((t, i) => t + Math.round(Number(i.valor) * 10000), 0) / 10000;
    const i = await um('estoque.valor');
    assert.equal(Number(i.valor), Math.round(total * 100) / 100);
    assert.deepEqual([i.moeda, i.casas, i.situacao, i.periodo], ['BRL', 2, 'OK', null]);
  });

  test('litros por hora entre tanques cheios é o da tela; sem dois cheios vira estimado; o recorte por máquina vale', async () => {
    const consumo = await ok(req('GET', `/patrimonio-abastecimentos-consumo?empresa_id=${s.e1.id}&bem_id=${s.trator.id}`, s.token));
    const daTela = consumo.intervalos.find((x) => x.situacao === 'CALCULADO').valor;
    assert.equal(daTela, '7.5500');
    for (const q of [{}, { bem_id: s.trator.id }]) {
      const i = await um('patrimonio.litros_por_hora', q);
      assert.deepEqual([i.valor, i.unidade, i.avisos], ['7.55', 'L/h', []]);
    }
    assert.equal((await um('patrimonio.litros_por_hora', { bem_id: s.caminhonete.id })).motivo, 'DIVISAO_POR_ZERO');
    // O painel só de uma máquina (D-PROD-858): o custo é o dela, e não o da fazenda.
    const modelo = await prisma().abastecimentoBem.findFirst({ where: { cliente_id: s.c, bem_id: s.trator.id, status: 'CONFIRMADO' } });
    const dados = Object.fromEntries(Object.entries(modelo).filter(([k, v]) => v !== null && !['id', 'local_estoque_id', 'movimentacao_estoque_id', 'versao_de_id', 'tanque_id'].includes(k)));
    const { id: outro } = await prisma().abastecimentoBem.create({ data: { ...dados, numero: 'SO-DE-UM', origem: 'EXTERNO', bem_id: s.caminhonete.id, custo_total: '100', operation_id: randomUUID() } });
    const custo = async (q = {}) => Number((await um('patrimonio.custo_combustivel', { comparar: 'periodo_anterior', ...q })).valor);
    const [daFazenda, ...deCada] = [await custo(), await custo({ bem_id: s.trator.id }), await custo({ bem_id: s.caminhonete.id })];
    await prisma().abastecimentoBem.delete({ where: { id: outro } });
    assert.deepEqual([deCada[1], (deCada[0] + deCada[1]).toFixed(2)], [100, daFazenda.toFixed(2)]);
    assert.ok(deCada[0] > 0);
    const estimado = await um('patrimonio.litros_por_hora', { periodo: 'intervalo', de: '2027-06-05', ate: '2027-06-08' });
    // O segundo tanque cheio só vem no dia 10: até o dia 8, 30 L em 5 h (os 20 L do primeiro são de antes da conta).
    assert.deepEqual([estimado.valor, estimado.avisos.map((a) => a.codigo)], ['6.00', ['ESTIMADO']]);
  });

  test('lotação: 450 kg por UA, área pastejada (sem ela, o tamanho), só pastagem ativa; grupo sem peso é avisado', async () => {
    // (99 × 450 + 20 × 360,5) ÷ 450 = 115,0222 UA; 80 + 20 + 10 (pasto que o cenário já tem) = 110 ha pastejados; 130 no total.
    const { indicadores } = await valores({ ids: 'rebanho.cabecas,rebanho.ua,pastos.ua_por_hectare,pastos.ua_por_hectare_total' });
    assert.deepEqual(indicadores.map((i) => [i.valor, i.unidade]), [['121', 'cab'], ['115.02', 'UA'], ['1.05', 'UA/ha'], ['0.88', 'UA/ha']]);
    // Gado em lavoura não está na área de pastagem: sai da conta por hectare, não do rebanho.
    await prisma().areaPastagem.updateMany({ where: { cliente_id: s.c, empresa_id: s.e1.id, nome: 'Pasto B' }, data: { tipo_cultura: 'Agricultura' } });
    const semB = await valores({ ids: 'rebanho.ua,pastos.ua_por_hectare' });
    assert.deepEqual(semB.indicadores.map((i) => i.valor), ['115.02', '1.10']);
    await prisma().areaPastagem.updateMany({ where: { cliente_id: s.c, empresa_id: s.e1.id, nome: 'Pasto B' }, data: { tipo_cultura: 'Pastagem' } });
    assert.deepEqual(indicadores[1].avisos, [{ codigo: 'VALORES_VAZIOS_IGNORADOS', tabela: 'grupos', quantidade: 1 }]);
  });

  test('mortalidade: mortes ÷ rebanho médio do período, contado dia a dia; o período começa no primeiro dado', async () => {
    // 1 a 10 de junho: 120 nos dias 1 a 5 e 119 do dia 6 ao 10 → média 119,5; 1 morte.
    const p = { periodo: 'intervalo', de: '2027-06-01', ate: '2027-06-10' };
    const { indicadores } = await valores({ ids: 'rebanho.media,rebanho.mortes,rebanho.mortalidade', ...p });
    assert.deepEqual(indicadores.map((i) => i.valor), ['119.5', '1', '0.84']);
    // Transferência entre pastos e evento cancelado não mexem na média.
    const porDia = await naFazenda((x) => lerFonte(fonte('rebanho.por_dia'), { ...x, campos: ['data', 'cabecas'], periodo: { de: null, ate: x.hoje } }));
    assert.deepEqual(porDia.map((l) => [l.data, l.cabecas]), [['2027-01-01', '100'], ['2027-06-01', '20'], ['2027-06-06', '-1'], ['2027-06-11', '2']]);
    const ano = await um('rebanho.mortalidade');
    assert.deepEqual(ano.avisos, [{ codigo: 'PERIODO_COMECA_EM', desde: '2027-01-01' }]);
    assert.deepEqual(ano.periodo, { de: '2026-06-16', ate: '2027-06-15' });
  });

  test('natalidade sobre a média de matrizes; sem vaca na categoria, sem valor', async () => {
    // 11 a 15 de junho: 99 vacas todos os dias, 2 nascidos.
    assert.equal((await um('rebanho.natalidade', { periodo: 'intervalo', de: '2027-06-11', ate: '2027-06-15' })).valor, '2.02');
    await prisma().posicaoRebanho.updateMany({ where: { cliente_id: s.c, empresa_id: s.e1.id, categoria: 'Vaca + 36 meses' }, data: { categoria: 'Novilha 13 a 24 meses' } });
    const sem = await um('rebanho.natalidade');
    assert.deepEqual([sem.situacao, sem.valor, sem.motivo], ['SEM_VALOR', null, 'SEM_DADOS']);
    await prisma().posicaoRebanho.updateMany({ where: { cliente_id: s.c, empresa_id: s.e1.id, categoria: 'Novilha 13 a 24 meses' }, data: { categoria: 'Vaca + 36 meses' } });
  });

  test('contas a pagar em aberto e no período; a comparação usa o período anterior', async () => {
    const { indicadores } = await valores({ ids: 'financeiro.a_pagar,financeiro.a_pagar_vencido,financeiro.a_receber' });
    assert.deepEqual(indicadores.map((i) => i.valor), ['73.30', '0.00', '0.00']);
    const julho = await um('financeiro.a_pagar_no_periodo', { periodo: 'intervalo', de: '2027-07-01', ate: '2027-07-31', comparar: 'periodo_anterior' });
    assert.equal(julho.valor, '73.30');
    assert.deepEqual(julho.comparacao, { periodo: { de: '2027-06-01', ate: '2027-06-30' }, valor: '0.00', motivo: null, avisos: [], variacao_percentual: null });
  });

  test('disponibilidade: 8 horas por dia, ou as que a fazenda disser; parada além do possível não fica negativa', async () => {
    // Trator e caminhonete ativos × 15 dias × 8 h = 240 h; 6 paradas.
    assert.equal((await um('patrimonio.disponibilidade')).valor, '97.5');
    assert.equal((await um('patrimonio.disponibilidade', { bem_id: s.trator.id, horas_por_dia: '10' })).valor, '96.0');
    assert.equal((await um('patrimonio.disponibilidade', { bem_id: s.trator.id, periodo: 'intervalo', de: '2027-06-09', ate: '2027-06-09', horas_por_dia: '1' })).valor, '0.0');
    // Parada de bem que não é da frota conta nas horas paradas, mas não tira disponibilidade das máquinas.
    const doGerador = await prisma().manutencaoBem.create({
      data: {
        cliente_id: s.c, empresa_id: s.e1.id, bem_id: s.gerador.id, tipo: 'CORRETIVA', descricao: 'motor', data: dia('2027-06-02'), situacao: 'ABERTA', horas_parada: '200', operation_id: randomUUID(), usuario_id: 'u', usuario_nome: 'U',
      },
    });
    const r = await valores({ ids: 'patrimonio.horas_paradas,patrimonio.disponibilidade' });
    assert.deepEqual(r.indicadores.map((i) => i.valor), ['206.0', '97.5']);
    await prisma().manutencaoBem.delete({ where: { id: doGerador.id } });
    assert.equal((await valores({ ids: 'patrimonio.disponibilidade', horas_por_dia: '99' }, s.token, 400)).details.motivo, 'parametro_invalido');
  });

  test('tarefas vencidas são as de antes de hoje, sem as concluídas; período que ainda vem não tem valor', async () => {
    assert.equal((await um('tarefas.vencidas')).valor, '1');
    assert.equal((await um('rebanho.mortes', { periodo: 'intervalo', de: '2027-07-01', ate: '2027-07-31' })).motivo, 'PERIODO_FUTURO');
  });

  test('todos os indicadores calculam de uma vez, sem erro', async () => {
    const { indicadores: lista } = await ok(req('GET', '/plataforma/indicadores', s.token));
    assert.equal(lista.length, portaMaike.oQueExiste().indicadores.size);
    for (let i = 0; i < lista.length; i += 20) {
      const r = await valores({ ids: lista.slice(i, i + 20).map((x) => x.id).join(','), comparar: 'mesmo_periodo_ano_anterior' });
      for (const x of r.indicadores) assert.ok(['OK', 'SEM_VALOR'].includes(x.situacao), `${x.id} ${x.situacao}`);
    }
  });
});

describe('consumo por máquina', () => {
  /** Janela de um tanque cheio, como o banco devolve. */
  const cheio = (bem_id, tanque_id, de, ate, litros) => ({
    id: randomUUID(), bem_id, tanque_id, data_operacional: dia('2027-06-10'), medidor_tipo: 'HORIMETRO', medidor_leitura: ate, unidade: 'L', acumulado_l: litros, acumulado_kg: '0',
    ant_id: 'a', ant_tipo: 'HORIMETRO', ant_leitura: de, ant_acumulado_l: '0', ant_acumulado_kg: '0',
  });
  const lancado = (tanque_id, d, leitura, quantidade) => ({ bem_id: 'm', tanque_id, unidade: 'L', medidor_tipo: 'HORIMETRO', medidor_leitura: leitura, quantidade, data_operacional: dia(d) });
  const ler = async (cheios, lancados = [], limite = 100) => (await lerConsumoPorMaquina({
    tx: { $queryRaw: async () => cheios, abastecimentoBem: { findMany: async () => lancados }, bemPatrimonial: { findMany: async () => [] } },
    clienteId: 'c', empresaId: 'e', periodo: { de: '2027-06-01', ate: '2027-06-30' }, recorte: {}, limite,
  })).map((l) => [l.metodo, l.tanques, Number(l.quantidade), Number(l.uso)]);

  test('dois tanques de diesel: o gasto soma, as horas contam uma vez; o aditivo fica de fora', async () => {
    assert.deepEqual(await ler([cheio('m', 't1', '1000', '1010', '100'), cheio('m', 't2', '1000', '1010', '100')]), [['TANQUE_CHEIO', 2, 200, 10]]);
    assert.deepEqual(await ler([cheio('m', 't1', '1000', '1010', '100'), cheio('m', 't2', '1000', '1005', '50')]), [['TANQUE_CHEIO', 2, 200, 10]], 'os dois gastam 10 L/h');
    assert.deepEqual(await ler([cheio('m', 't1', '1000', '1010', '100'), cheio('m', 'arla', '1000', '1010', '5')]), [['TANQUE_CHEIO', 1, 100, 10]]);
  });

  test('estimado: só o que entrou depois da primeira leitura; um abastecimento só, ou medidor parado, não dá conta', async () => {
    assert.deepEqual(await ler([], [lancado('t', '2027-06-01', '1500', '80'), lancado('t', '2027-06-05', '1540', '100'), lancado('t', '2027-06-05', '1540', '20')]), [['ESTIMADO', 1, 120, 40]]);
    assert.deepEqual(await ler([], [lancado('t', '2027-06-01', '1500', '80')]), []);
    assert.deepEqual(await ler([], [lancado('t', '2027-06-01', '1500', '80'), lancado('t', '2027-06-02', '1500', '80')]), []);
    await assert.rejects(ler([], [lancado('t', '2027-06-01', '1', '1'), lancado('t', '2027-06-02', '2', '1')], 2), (e) => e.codigo === 'CONSULTA_GRANDE_DEMAIS');
  });

  test('sem tanque (D-PROD-760): cada produto é uma conta; o que entrou sem leitura no meio soma, nas pontas não', async () => {
    const semTanque = (produto_id, d, leitura, quantidade) => ({ ...lancado(null, d, leitura, quantidade), produto_id });
    assert.deepEqual(await ler([{ ...cheio('m', null, '1000', '1010', '100'), produto_id: 'diesel' }, { ...cheio('m', null, '1000', '1010', '5'), produto_id: 'arla' }]), [['TANQUE_CHEIO', 1, 100, 10]]);
    assert.deepEqual(await ler([], [
      semTanque('diesel', '2027-06-01', null, '7'), semTanque('diesel', '2027-06-02', '1500', '80'), semTanque('diesel', '2027-06-03', null, '30'),
      semTanque('diesel', '2027-06-05', '1540', '100'), semTanque('diesel', '2027-06-06', null, '9'),
    ]), [['ESTIMADO', 1, 130, 40]]);
    assert.deepEqual(await ler([], [semTanque('diesel', '2027-06-01', null, '7'), semTanque('diesel', '2027-06-02', '1500', '80')]), []);
  });
});

describe('o que se gastou em cada atividade e manutenção (D-PROD-855)', () => {
  const ler = (id, campos, x = s, empresa = x.e1.id) => naFazenda((f) => lerFonte(fonte(id), { ...f, campos, periodo: { de: '2027-06-01', ate: '2027-06-30' } }), x, empresa);
  test('insumo, máquina e pessoa trazem a atividade, o pasto e o custo; o excluído não entra', async () => {
    const [insumo, ...mais] = await ler('atividades.produtos', ['atividade', 'pasto', 'produto', 'quantidade', 'unidade', 'custo']);
    const saida = await prisma().movimentacaoEstoque.findFirst({ where: { cliente_id: s.c, empresa_id: s.e1.id, tipo_movimentacao: 'Saída' }, orderBy: { id: 'asc' } });
    assert.deepEqual([mais.length, insumo.atividade, insumo.pasto, Number(insumo.quantidade), insumo.unidade, Number(insumo.custo)], [0, 'Roçada', 'Pasto A', Number(saida.quantidade), saida.unidade_medida, Number(saida.valor_total)]);
    assert.deepEqual((await ler('atividades.maquinas', ['bem', 'trabalho', 'uso_unidade', 'area_feita', 'custo'])).map((l) => [l.uso_unidade, Number(l.trabalho), Number(l.area_feita), Number(l.custo)]), [['h', 8.5, 12, 1275]]);
    assert.deepEqual((await ler('atividades.pessoas', ['pessoa', 'unidade', 'quantidade', 'custo'])).map((l) => [l.pessoa, l.unidade, Number(l.quantidade), Number(l.custo)]), [['João', 'DIARIA', 2, 360]]);
    const pecas = await ler('patrimonio.pecas', ['bem', 'tipo', 'produto', 'custo']);
    assert.deepEqual(pecas.map((l) => [l.tipo, Number(l.custo)]), [['CORRETIVA', Number(saida.valor_total)]]);
    for (const id of ['atividades.produtos', 'atividades.maquinas', 'atividades.pessoas', 'patrimonio.pecas', 'atividades.planejamentos', 'pastos.forragem']) assert.deepEqual(await ler(id, [fonte(id).data], s, s.e2.id), [], `${id}: a outra fazenda não entra`);
  });
  test('sem ver custo, o custo da atividade e da peça não existe para a pessoa', async () => {
    const u = await s.conta({ modulos_permitidos: ['patrimonio', 'manejo'], permissoes_telas: [{ modulo_id: 'patrimonio', tela_id: 'pat-bens-patrimoniais', visualizar: true }, { modulo_id: 'manejo', tela_id: 'pec-lancar-atividade', visualizar: true }] });
    const vistas = (await ok(req('GET', '/plataforma/fontes', u.token))).fontes.filter((f) => ['atividades.produtos', 'atividades.maquinas', 'atividades.pessoas', 'patrimonio.pecas'].includes(f.id));
    assert.equal(vistas.length, 4);
    assert.deepEqual(vistas.flatMap((f) => f.campos).filter((c) => c.id.startsWith('custo')), []);
  });
});

describe('permissão, isolamento e recusas', () => {
  test('cada pessoa vê só as fontes, os campos e os indicadores das telas dela', async () => {
    const ver = async (token) => (await ok(req('GET', '/plataforma/fontes', token))).fontes;
    assert.equal((await ver(s.token)).length, 35);
    assert.deepEqual((await ver(s.leitor.token)).map((f) => f.id), ['patrimonio.abastecimentos', 'patrimonio.consumo', 'patrimonio.consumo_por_maquina']);
    assert.ok(!JSON.stringify(await ver(s.token)).includes('caminho'), 'o caminho no banco não sai');
    const { indicadores } = await valores({ ids: 'patrimonio.litros_por_hora,financeiro.a_pagar,estoque.valor' }, s.leitor.token);
    assert.deepEqual(indicadores.map((i) => [i.situacao, i.valor]), [['OK', '7.55'], ['SEM_PERMISSAO', null], ['SEM_PERMISSAO', null]]);
    const nada = await s.conta(null);
    assert.deepEqual(await ver(nada.token), []);
    assert.deepEqual((await ok(req('GET', '/plataforma/indicadores', nada.token))).indicadores, []);
  });

  test('o preço da compra de animais é de quem abre as entradas: quem só vê o mapa vê as cabeças (D-PROD-842)', async () => {
    const campos = async (modulo_id, tela_id) => {
      const u = await s.conta({ modulos_permitidos: [modulo_id], permissoes_telas: [{ modulo_id, tela_id, visualizar: true }] });
      return (await ok(req('GET', '/plataforma/fontes', u.token))).fontes.find((f) => f.id === 'rebanho.entradas')?.campos.map((c) => c.id) ?? [];
    };
    const [mapa, entradas] = [await campos('mapa', 'pec-mapa-geral'), await campos('manejo', 'pec-lotes')];
    const preco = ['valor', 'frete', 'comissao', 'outras', 'custo', 'custo_por_cabeca', 'custo_por_arroba'];
    assert.equal(mapa.includes('cabecas'), true);
    assert.deepEqual(mapa.filter((id) => preco.includes(id)), []);
    assert.deepEqual(entradas.filter((id) => preco.includes(id)), preco);
  });

  test('sem ver custo, o valor da manutenção não existe para a pessoa', async () => {
    const linha = (tela_id, modulo_id, extra = {}) => ({ modulo_id, tela_id, visualizar: true, ...extra });
    const sem = await s.conta({ modulos_permitidos: ['patrimonio', 'manejo'], permissoes_telas: [linha('pat-bens-patrimoniais', 'patrimonio')] });
    const com = await s.conta({ modulos_permitidos: ['patrimonio', 'manejo'], permissoes_telas: [linha('pat-bens-patrimoniais', 'patrimonio'), linha('pec-processos', 'manejo', { ver_custo: true })] });
    const campos = async (t) => (await ok(req('GET', '/plataforma/fontes', t))).fontes.find((f) => f.id === 'patrimonio.manutencoes').campos.map((c) => c.id);
    assert.ok(!(await campos(sem.token)).includes('mao_de_obra'));
    assert.ok((await campos(com.token)).includes('mao_de_obra'));
  });

  test('a outra fazenda e o outro cliente não entram na conta', async () => {
    assert.equal((await um('financeiro.a_pagar', { empresa_id: s.e2.id })).valor, '990.00');
    const r = await req('GET', `/plataforma/indicadores/valores?empresa_id=${outro.e1.id}&ids=rebanho.cabecas`, s.token);
    assert.equal(r.statusCode, 404, r.body);
    const doOutro = await req('GET', `/plataforma/indicadores/valores?empresa_id=${s.e1.id}&ids=rebanho.cabecas`, outro.token);
    assert.equal(doOutro.statusCode, 404);
    assert.equal((await um('patrimonio.litros_por_hora', { bem_id: outro.trator.id })).valor, null, 'máquina de outro cliente não existe aqui');
  });

  test('pedido errado é recusado com o motivo; sem sessão, 401', async () => {
    const recusa = async (q) => (await valores(q, s.token, 400)).details?.motivo;
    assert.equal(await recusa({ ids: 'rebanho.inventado' }), 'indicador_desconhecido');
    assert.equal(await recusa({ ids: 'estoque.valor', bem_id: s.trator.id }), 'recorte_nao_aceito');
    assert.equal(await recusa({ ids: 'rebanho.mortes', periodo: 'intervalo', de: '2027-06-10', ate: '2027-06-01' }), 'periodo_invalido');
    assert.equal(await recusa({ ids: 'rebanho.mortes', periodo: 'intervalo', de: '2027-02-30', ate: '2027-06-01' }), 'data_invalida');
    assert.equal(await recusa({ ids: 'rebanho.mortes', de: '2027-06-01' }), 'periodo_invalido');
    await valores({ ids: 'rebanho.mortes;DROP TABLE x' }, s.token, 400);
    await valores({ ids: 'rebanho.mortes', cliente_id: outro.c }, s.token, 400);
    assert.equal((await req('GET', '/plataforma/fontes')).statusCode, 401);
  });

  test('fazenda sem fuso não tem "hoje": recusa, não chuta', async () => {
    await prisma().empresa.update({ where: { id: s.e2.id }, data: { fuso_horario: null } });
    const r = await req('GET', `/plataforma/indicadores/valores?empresa_id=${s.e2.id}&ids=rebanho.cabecas`, s.token);
    assert.equal(r.json().code, 'EMPRESA_FUSO_NAO_CONFIGURADO');
    await prisma().empresa.update({ where: { id: s.e2.id }, data: { fuso_horario: 'America/Cuiaba' } });
  });
});
