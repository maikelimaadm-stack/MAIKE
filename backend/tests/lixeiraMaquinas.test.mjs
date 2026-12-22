/**
 * D-PROD-730 — a lixeira de atividades e máquinas, contra PostgreSQL real e HTTP autenticado (`app.inject`).
 *
 * - atividade avulsa e de etapa, diário da máquina, manutenção e plano: excluir → aparece na lixeira e o estoque, o
 *   medidor e a situação voltam; restaurar → registro novo igual, campo a campo (produtos, lotes, máquinas, custos, quem
 *   lançou), com o estoque baixado de novo; repetir não duplica;
 * - a atividade que é um serviço volta com as máquinas dele, e o diário e a manutenção voltam depois dela;
 * - quando a regra do módulo não deixa: erro claro, nada gravado, o item continua na lixeira;
 * - sem permissão (também a tela trocada: avulso × etapa) 403; outra organização 404; editar não cria item.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { gerarSenhaHash } from '../src/modules/auth/authService.js';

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

const razao = (r) => r.json().reason ?? r.json().details?.reason;
const op = () => `op-${randomUUID()}`;
const hojeReal = () => new Date().toISOString().slice(0, 10);
const AVULSOS = '/processos-area/avulsos';
const DIARIO = '/processos-area/diario-maquina';
const MANUTENCOES = '/manutencoes-bem';
const PLANOS = '/planos-manutencao-bem';
let seq = 0;

const pedir = (token) => (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const req = pedir((await autenticarNoApp(app, adm.credenciais)).corpo.token);
  const ok = async (p, status = 200) => {
    const r = await p;
    assert.equal(r.statusCode, status, r.body);
    return status === 204 ? null : r.json();
  };

  const produto = (nome, unidade) =>
    prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: unidade } });
  const ureia = await produto('Ureia', 'KG');
  const herbicida = await produto('Herbicida', 'L');
  const diesel = await produto('Diesel', 'L');
  await ok(req('PATCH', `/produtos/${ureia.id}`, { unidades_conversao: [{ sigla: 'SACO', operacao: 'MULTIPLICA', fator: '25' }] }));
  await ok(req('PATCH', `/produtos/${herbicida.id}`, { controla_lote: true, controla_validade: true }));
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const compra = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = (p, unidade, quantidade, custo, lote = null, validade = null) =>
    ok(req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: op(), motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: p.id, local_estoque_id: galpao.id, unidade, quantidade, custo_unitario: custo, lote_fabricante: lote, data_validade: validade }],
    }), 201);
  await entrar(ureia, 'KG', '500', '2');
  await entrar(herbicida, 'L', '10', '40', 'A', '2027-07-01');
  const entradaB = await entrar(herbicida, 'L', '10', '50', 'B', '2028-07-01');
  await entrar(diesel, 'L', '500', '6');
  const saldo = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id } })).estoque_atual);
  const lote = async (nome) => prisma().estoqueLoteNota.findFirst({ where: { cliente_id: c, produto_id: herbicida.id, lote_fabricante: nome } });
  const conferenciaLimpa = async () => assert.deepEqual((await ok(req('GET', `/estoque-fisico/reconciliacao?empresa_id=${e.id}`))).achados, []);

  const g = await ok(req('POST', '/grupos-atividade', { nome_grupo: 'Trato do pasto' }), 201);
  const tipo = await ok(req('POST', '/tipos-atividade', {
    nome: 'Adubação', grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true, pede_maquina: true, pede_mao_de_obra: true,
  }), 201);
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const pasto = await prisma().areaPastagem.create({
    data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome: 'PASTO 3', tamanho_hectares: 60, tipo_cultura: 'Pastagem', ativo: true },
  });

  const familia = (nome, natureza) => prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `F_${++seq}`, nome: `${nome} ${seq}`, natureza } });
  const famMaq = await familia('Máquinas', 'MAQUINA');
  const famImp = await familia('Implementos', 'IMPLEMENTO');
  const tTrator = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famMaq.id, codigo: `T_${++seq}`, nome: 'Trator', salto_maximo_medidor: '50' } });
  const tImpl = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famImp.id, codigo: `I_${++seq}`, nome: 'Implemento' } });
  const bem = (nome, natureza, fam, tipoBem, extra = {}) =>
    prisma().bemPatrimonial.create({ data: { cliente_id: c, empresa_id: e.id, numero: `B-${++seq}`, nome, natureza, familia_id: fam.id, tipo_id: tipoBem.id, ...extra } });
  const trator = await bem('Trator 1', 'MAQUINA', famMaq, tTrator, {
    medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: '1000', medidor_leitura_atual: '1000',
    medidor_data_leitura: new Date('2027-01-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL', custo_uso_unitario: '150',
  });
  const grade = await bem('Grade', 'IMPLEMENTO', famImp, tImpl);
  const tanque = await bem('Tanque', 'IMPLEMENTO', famImp, tImpl);
  const pessoa = (nome, tipos, extra = {}) =>
    prisma().fornecedor.create({ data: { cliente_id: c, empresa_id: e.id, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome, tipos, ...extra } });
  const joao = await pessoa('João', ['funcionario'], { funcionario_tipo: 'MENSALISTA', funcionario_custo_hora: '20' });
  const oficina = await pessoa('Oficina do Zé', ['fornecedor']);
  /** A última leitura do trator (o que a próxima atividade usaria como inicial). */
  const horimetro = async () => (await ok(req('GET', `/processos-area/opcoes/maquinas/${trator.id}/leitura?data=2027-06-15`))).leitura_inicial.leitura;

  /** O corpo completo: produto em saco, produto com o lote escolhido (o que o automático não pegaria), máquina e gente. */
  const atividadeCheia = async (extra = {}) => ({
    data: '2027-06-10', quantidade: 20, observacao: 'beira do córrego', operador_id: joao.id, operation_id: op(),
    produtos: [
      { produto_id: ureia.id, local_estoque_id: galpao.id, unidade: 'SACO', quantidade: '4' },
      { produto_id: herbicida.id, local_estoque_id: galpao.id, unidade: 'L', quantidade: '3', lotes: [{ estoque_lote_nota_id: (await lote('B')).id, quantidade: '3' }] },
    ],
    maquinas: [{ bem_id: trator.id, implemento_bem_id: grade.id, leitura_inicial: '1005', leitura_final: '1065', confirmar_salto: true, operador_id: joao.id, servico_tipo_id: tipo.id, area_feita: '20' }],
    mao_de_obra: [{ parceiro_id: joao.id, unidade: 'HORA', quantidade: '8' }],
    ...extra,
  });
  const avulso = async (extra = {}) => ok(req('POST', AVULSOS, { empresa_id: e.id, area_id: pasto.id, tipo_atividade_id: tipo.id, ...(await atividadeCheia(extra)) }), 201);
  const simples = (extra = {}) => ok(req('POST', AVULSOS, { empresa_id: e.id, area_id: pasto.id, tipo_atividade_id: tipo.id, data: '2027-06-01', quantidade: 10, ...extra }), 201);
  const noServico = (s, extra = {}) =>
    ok(req('POST', '/processos-area/maquinas-servico', { servico_id: s.id, area_id: pasto.id, tipo_atividade_id: tipo.id, bem_id: trator.id, implemento_bem_id: grade.id, operador_id: joao.id, ...extra }), 201);
  const processo = async () => {
    const m = await ok(req('POST', '/modelos-processo', { nome: 'Reforma', vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: tipo.id, dias_apos_anterior: 0 }] }), 201);
    return (await ok(req('POST', '/processos-area', { modelo_processo_id: m.id, area_ids: [pasto.id], data_inicio: '2027-06-01' }), 201))[0];
  };

  const lixeira = async (query = '') => (await ok(req('GET', `/lixeira${query}`))).itens;
  const restaurar = (id, quem = req) => quem('POST', `/lixeira/${id}/restaurar`);
  /** Outra pessoa da mesma organização, só com estas ações nestas telas (`{ tela: ['excluir', 'novo'] }`). */
  const comPermissao = async (telas) => {
    const login = `pessoa-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: c, nome: 'Outra pessoa', login, senha_hash: await gerarSenhaHash('senha-de-teste-1'), papel_tenant: 'usuario' } });
    await prisma().permissao.create({
      data: {
        cliente_id: c, user_email: login, user_nome: 'Outra pessoa', is_admin: false, modulos_permitidos: ['manejo', 'patrimonio', 'mapa'],
        permissoes_telas: Object.entries(telas).map(([tela_id, acoes]) => ({ tela_id, visualizar: true, ...Object.fromEntries(acoes.map((a) => [a, true])) })),
      },
    });
    return pedir((await autenticarNoApp(app, { login, senha: 'senha-de-teste-1' })).corpo.token);
  };
  return {
    adm, c, e, req, ok, entradaB, ureia, herbicida, diesel, galpao, saldo, lote, entrar, conferenciaLimpa, tipo, pasto, trator, grade, tanque, joao, oficina, horimetro,
    atividadeCheia, avulso, simples, noServico, processo, lixeira, restaurar, comPermissao,
  };
};

/** O registro inteiro do banco (com as linhas em vigor), sem o que tem de ser outro: ids, carimbos e movimentos. */
const igual = (valor) =>
  JSON.parse(JSON.stringify(valor, (chave, v) => (['id', 'updatedAt', 'operation_id', 'apontamento_atividade_id', 'diario_maquina_id', 'abastecimento_id', 'manutencao_id', 'numero_movimentacao', 'lancamento_origem_id'].includes(chave) || chave.startsWith('movimentacao_est') ? undefined : v)));
const MOVIMENTO = { select: { data_movimentacao: true, quantidade: true, valor_total: true, lotes_consumidos: true, motivo_movimentacao: true } };
const semCarimbo = (linhas) => linhas.map((l) => ({ ...l, createdAt: undefined }));
const atividadeNoBanco = async (x, id) => {
  const a = await prisma().apontamentoAtividade.findUnique({
    where: { cliente_id_id: { cliente_id: x.c, id } },
    include: { produtos: { where: { movimentacao_estorno_id: null }, orderBy: { ordem: 'asc' }, include: { movimento: MOVIMENTO } }, maquinas: { where: { excluido_em: null }, orderBy: { ordem: 'asc' } }, maoObra: { where: { excluido_em: null }, orderBy: { ordem: 'asc' } } },
  });
  return igual({ ...a, produtos: semCarimbo(a.produtos), maquinas: semCarimbo(a.maquinas), maoObra: semCarimbo(a.maoObra) });
};
/** D-PROD-760: o abastecimento do diário é o registro único (`AbastecimentoBem`). */
const abastecimentoNoBanco = async (x, id) => {
  const a = await prisma().abastecimentoBem.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id } }, include: { consumos: { orderBy: { ordem: 'asc' } }, movimentacao: MOVIMENTO } });
  return a && igual({ ...a, numero: undefined, versao: undefined, consumos: semCarimbo(a.consumos) });
};
const diarioNoBanco = async (x, id) => {
  const a = await abastecimentoNoBanco(x, id);
  if (a) return a;
  const d = await prisma().diarioMaquina.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id } }, include: { produtos: { where: { excluido_em: null }, orderBy: { ordem: 'asc' }, include: { movimento: MOVIMENTO } } } });
  return igual({ ...d, produtos: semCarimbo(d.produtos) });
};
const manutencaoNoBanco = async (x, id) => {
  const m = await prisma().manutencaoBem.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id } }, include: { itens: { where: { excluido_em: null }, orderBy: { ordem: 'asc' }, include: { movimento: MOVIMENTO } } } });
  return igual({ ...m, itens: semCarimbo(m.itens) });
};

describe('lixeira — atividade avulsa', () => {
  test('excluir devolve estoque e medidor; restaurar lança outra igual, campo a campo; repetir e tocar duas vezes não duplicam', async () => {
    const x = await cenario();
    const a = await x.avulso();
    const antes = await atividadeNoBanco(x, a.id);
    assert.deepEqual([await x.saldo(x.ureia), await x.saldo(x.herbicida), await x.horimetro()], [400, 17, '1065.0000']);
    // O cadastro muda depois: o custo do dia, da máquina e da pessoa, é o do lançamento original.
    await prisma().bemPatrimonial.update({ where: { id: x.trator.id }, data: { custo_uso_unitario: '999' } });
    await prisma().fornecedor.update({ where: { id: x.joao.id }, data: { funcionario_custo_hora: '99' } });

    await x.ok(x.req('DELETE', `${AVULSOS}/${a.id}`), 204);
    assert.deepEqual([await x.saldo(x.ureia), await x.saldo(x.herbicida), await x.horimetro()], [500, 20, '1000.0000']);
    const [item, ...outros] = await x.lixeira();
    assert.deepEqual([outros.length, item.tipo, item.registro_id, item.nome, item.empresa_id, item.como_volta, item.pode_restaurar], [
      0, 'ApontamentoAtividade', a.id, 'ADUBAÇÃO · PASTO 3 · 10/06/2027', x.e.id, 'lancado_de_novo', true,
    ]);

    const respostas = await Promise.all([x.restaurar(item.id), x.restaurar(item.id)]);
    for (const r of respostas) assert.equal(r.statusCode, 200, r.body);
    const novo = respostas[0].json().item.restaurado_como_id;
    assert.notEqual(novo, a.id);
    assert.equal(respostas[1].json().item.restaurado_como_id, novo);
    assert.deepEqual(respostas.flatMap((r) => r.json().avisos), []);
    assert.deepEqual(await atividadeNoBanco(x, novo), antes);
    assert.deepEqual([await x.saldo(x.ureia), await x.saldo(x.herbicida), await x.horimetro()], [400, 17, '1065.0000']);
    assert.equal(Number((await x.lote('B')).quantidade_disponivel), 7, 'o mesmo lote');
    assert.deepEqual((await x.ok(x.req('GET', `${AVULSOS}?empresa_id=${x.e.id}`))).map((l) => l.id), [novo]);

    const outraVez = await x.ok(x.restaurar(item.id));
    assert.deepEqual([outraVez.repetido, outraVez.item.restaurado_como_id], [true, novo]);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 2, 'o excluído fica como histórico');
    assert.deepEqual(await x.lixeira(), []);
    await x.conferenciaLimpa();

    // O que voltou pode ser excluído e voltar de novo.
    await x.ok(x.req('DELETE', `${AVULSOS}/${novo}`), 204);
    const [de_novo] = await x.lixeira();
    const r = await x.ok(x.restaurar(de_novo.id));
    assert.deepEqual(await atividadeNoBanco(x, r.item.restaurado_como_id), antes);
  });

  test('sem áreas e sem quantidade também volta; quem lançou continua sendo quem lançou', async () => {
    const x = await cenario();
    const centro = await prisma().centroCusto.create({ data: { cliente_id: x.c, empresa_id: x.e.id, numero: '1', nome: 'Transporte', ativo: true } });
    const outra = await x.comPermissao({ 'pec-lancar-atividade': ['excluir', 'novo'] });
    const a = await x.ok(x.req('POST', AVULSOS, { empresa_id: x.e.id, centro_custo_id: centro.id, tipo_atividade_id: x.tipo.id, data: '2027-06-10', operation_id: op(), maquinas: [{ bem_id: x.trator.id }] }), 201);
    const antes = await atividadeNoBanco(x, a.id);
    assert.deepEqual([antes.quantidade, antes.maquinas[0].leitura_final], [null, null]);
    assert.equal((await outra('DELETE', `${AVULSOS}/${a.id}`)).statusCode, 204);
    const [item] = await x.lixeira();
    assert.equal(item.nome, 'ADUBAÇÃO · Centro de custo Transporte · 10/06/2027');
    const r = await x.ok(x.restaurar(item.id, outra));
    assert.deepEqual(await atividadeNoBanco(x, r.item.restaurado_como_id), antes);
    assert.equal(antes.usuario_id, x.adm.usuario.id);
    const trilha = await prisma().auditLog.findFirst({ where: { cliente_id: x.c, acao: 'restaurar', entidade: 'ApontamentoAtividade' } });
    assert.notEqual(trilha.usuario_id, x.adm.usuario.id, 'quem restaurou fica na auditoria');
  });

  test('a entrada que trouxe o lote também saiu: restaurada a entrada, a atividade volta no lote novo', async () => {
    const x = await cenario();
    const a = await x.avulso();
    const antigo = await x.lote('B');
    await x.ok(x.req('DELETE', `${AVULSOS}/${a.id}`), 204);
    const { versao } = await x.ok(x.req('GET', `/estoque/entradas/${x.entradaB.id}?empresa_id=${x.e.id}`));
    await x.ok(x.req('POST', `/estoque/entradas/${x.entradaB.id}/excluir`, { empresa_id: x.e.id, versao, motivo: 'engano', operation_id: op() }));
    const itens = await x.lixeira();
    const item = (tipo) => itens.find((i) => i.tipo === tipo).id;
    await x.ok(x.restaurar(item('EntradaEstoque')));
    await x.ok(x.restaurar(item('ApontamentoAtividade')));
    const novo = await prisma().estoqueLoteNota.findFirst({ where: { cliente_id: x.c, lote_fabricante: 'B', status: 'Disponivel' } });
    assert.notEqual(novo.id, antigo.id);
    assert.equal(Number(novo.quantidade_disponivel), 7);
  });

  test('o que não deixa voltar: estoque, lote, medidor, fator e unidade do tipo; nada gravado e o item continua', async () => {
    const x = await cenario();
    const a = await x.avulso();
    await x.ok(x.req('DELETE', `${AVULSOS}/${a.id}`), 204);
    const [item] = await x.lixeira();
    const total = await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } });
    const recusa = async (status, codigo, motivo) => {
      const r = await x.restaurar(item.id);
      assert.equal(r.statusCode, status, r.body);
      if (codigo) assert.equal(r.json().code, codigo, r.body);
      if (motivo) assert.equal(razao(r), motivo, r.body);
      assert.deepEqual((await x.lixeira()).map((i) => i.id), [item.id]);
      assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c, excluido_em: null } }), 0);
      assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } }), total);
      assert.equal(await prisma().operacaoIdempotente.count({ where: { cliente_id: x.c, operation_key: `lixeira-${item.id}` } }), 0);
      return r;
    };
    const { produto, tipoAtividade, bemPatrimonial, estoqueLoteNota } = prisma();

    await tipoAtividade.update({ where: { id: x.tipo.id }, data: { medido_em: 'HORA' } });
    assert.match((await recusa(409, 'LIXEIRA_SEM_VOLTA')).json().message, /medido em outra unidade/);
    await tipoAtividade.update({ where: { id: x.tipo.id }, data: { medido_em: 'HA', ativo: false } });
    await recusa(422, 'PROCESSO_AREA_INVALIDO', 'tipo_inativo');
    await tipoAtividade.update({ where: { id: x.tipo.id }, data: { ativo: true } });

    await prisma().produtoUnidadeConversao.updateMany({ where: { cliente_id: x.c, produto_id: x.ureia.id }, data: { fator: '50' } });
    await recusa(422, 'UNIDADE_LANCAMENTO_INVALIDA', 'quantidade_divergente');
    await prisma().produtoUnidadeConversao.updateMany({ where: { cliente_id: x.c, produto_id: x.ureia.id }, data: { fator: '25' } });

    const b = await x.lote('B');
    await estoqueLoteNota.update({ where: { id: b.id }, data: { quantidade_disponivel: '1' } });
    await recusa(422, 'ESTOQUE_LOTE_INVALIDO', 'lote_sem_saldo');
    await estoqueLoteNota.update({ where: { id: b.id }, data: { quantidade_disponivel: '10' } });

    await bemPatrimonial.update({ where: { id: x.trator.id }, data: { medidor_tipo: 'ODOMETRO', medidor_unidade: 'km' } });
    assert.match((await recusa(409, 'LIXEIRA_SEM_VOLTA')).json().message, /medidor da máquina "Trator 1" mudou/);
    await bemPatrimonial.update({ where: { id: x.trator.id }, data: { medidor_tipo: 'HORIMETRO', medidor_unidade: 'h' } });

    // Outra atividade já leu o medidor além do que esta diria.
    const depois = await x.simples({ data: '2027-06-05', operation_id: op(), maquinas: [{ bem_id: x.trator.id, leitura_final: '1040' }] });
    const r = await x.restaurar(item.id);
    assert.deepEqual([r.statusCode, razao(r)], [422, 'leitura_inicial_menor_que_anterior']);
    await x.ok(x.req('DELETE', `${AVULSOS}/${depois.id}`), 204);

    // Sem saldo de ureia.
    await produto.update({ where: { id: x.ureia.id }, data: { estoque_atual: '10' } });
    assert.equal((await x.restaurar(item.id)).statusCode, 422);
    await produto.update({ where: { id: x.ureia.id }, data: { estoque_atual: '500' } });

    await x.ok(x.restaurar(item.id));
    await x.conferenciaLimpa();
  });

  test('o custo da saída mudou desde então: volta com aviso, sem mostrar valor', async () => {
    const x = await cenario();
    const a = await x.avulso();
    await x.ok(x.req('DELETE', `${AVULSOS}/${a.id}`), 204);
    await x.entrar(x.ureia, 'KG', '500', '4');
    const [item] = await x.lixeira();
    const r = await x.ok(x.restaurar(item.id));
    assert.deepEqual(r.avisos, ['O custo de "Ureia" foi calculado de novo com o estoque de hoje.']);
  });

  test('editar não cria item na lixeira', async () => {
    const x = await cenario();
    const a = await x.avulso();
    await x.ok(x.req('PATCH', `${AVULSOS}/${a.id}`, { operation_id: op(), quantidade: 15, produtos: [], maquinas: [], mao_de_obra: [] }));
    assert.deepEqual(await x.lixeira(), []);
    await x.ok(x.req('DELETE', `${AVULSOS}/${a.id}`), 204);
    const [item] = await x.lixeira();
    const r = await x.ok(x.restaurar(item.id));
    const novo = await atividadeNoBanco(x, r.item.restaurado_como_id);
    assert.deepEqual([novo.quantidade, novo.produtos, novo.maquinas, novo.maoObra], ['15', [], [], []], 'volta como estava na exclusão, não como foi lançada');
  });

  test('sem permissão 403 (também a de outra tela); outra organização 404; sem entrar 401', async () => {
    const x = await cenario();
    const a = await x.avulso();
    await x.ok(x.req('DELETE', `${AVULSOS}/${a.id}`), 204);
    const [item] = await x.lixeira();
    const y = await cenario();
    assert.equal((await y.restaurar(item.id)).statusCode, 404);
    assert.deepEqual(await y.lixeira(), []);
    const nada = await x.comPermissao({ 'pec-lancar-atividade': ['novo'] });
    assert.equal((await nada('GET', '/lixeira')).statusCode, 403);
    assert.equal((await x.restaurar(item.id, nada)).statusCode, 403);
    const soPlanejamento = await x.comPermissao({ 'pec-processos': ['excluir', 'novo'] });
    const r = await x.restaurar(item.id, soPlanejamento);
    assert.deepEqual([r.statusCode, r.json().code], [403, 'ACAO_NAO_PERMITIDA']);
    assert.equal((await app.inject({ method: 'POST', url: `/lixeira/${item.id}/restaurar` })).statusCode, 401);
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c, excluido_em: null } }), 0);
  });
});

describe('lixeira — atividade de etapa do planejamento', () => {
  const lancarEtapa = (x, p, corpo) => x.ok(x.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/apontamentos`, corpo), 201);

  test('a que terminou a etapa: excluir reabre o planejamento; restaurar lança igual e conclui de novo', async () => {
    const x = await cenario();
    const p = await x.processo();
    const feito = await lancarEtapa(x, p, { ...(await x.atividadeCheia()), concluiu_etapa: true });
    assert.equal(feito.situacao, 'CONCLUIDO');
    const { id } = feito.etapas[0].apontamentos[0];
    const antes = await atividadeNoBanco(x, id);
    const aberto = await x.ok(x.req('DELETE', `/processos-area/${p.id}/apontamentos/${id}`));
    assert.deepEqual([aberto.situacao, aberto.etapas[0].situacao, await x.saldo(x.ureia)], ['ABERTO', 'PENDENTE', 500]);
    const [item] = await x.lixeira();
    assert.deepEqual([item.nome, item.empresa_id], ['ADUBAÇÃO · PASTO 3 · 10/06/2027', x.e.id]);

    // A tela trocada: quem só tem Lançar atividade não restaura o que é do planejamento.
    const soAvulso = await x.comPermissao({ 'pec-lancar-atividade': ['excluir', 'novo'] });
    assert.equal((await x.restaurar(item.id, soAvulso)).statusCode, 403);

    const r = await x.ok(x.restaurar(item.id));
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(await atividadeNoBanco(x, r.item.restaurado_como_id), antes);
    const agora = (await x.ok(x.req('GET', `/processos-area?empresa_id=${x.e.id}`)))[0];
    assert.deepEqual([agora.situacao, agora.etapas[0].situacao, agora.etapas[0].apontamentos.length, await x.saldo(x.ureia)], ['CONCLUIDO', 'FEITA', 1, 400]);
    assert.equal((await x.ok(x.restaurar(item.id))).repetido, true);
    await x.conferenciaLimpa();
  });

  test('sem produto, máquina nem gente a linha sai do banco e mesmo assim volta; com a etapa feita, o planejamento recusa', async () => {
    const x = await cenario();
    const p = await x.processo();
    const um = await lancarEtapa(x, p, { data: '2027-06-05', quantidade: 10, observacao: 'manhã' });
    const { id } = um.etapas[0].apontamentos[0];
    const antes = await atividadeNoBanco(x, id);
    await x.ok(x.req('DELETE', `/processos-area/${p.id}/apontamentos/${id}`));
    assert.equal(await prisma().apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0);
    const [item] = await x.lixeira();

    await lancarEtapa(x, p, { data: '2027-06-08', quantidade: 20, concluiu_etapa: true });
    const recusado = await x.restaurar(item.id);
    assert.deepEqual([recusado.statusCode, razao(recusado)], [422, 'concluido']);
    assert.match(recusado.json().message, /reabra uma etapa/);
    assert.equal((await x.lixeira()).length, 1);

    await x.ok(x.req('POST', `/processos-area/${p.id}/etapas/${p.etapas[0].id}/reabrir`));
    const r = await x.ok(x.restaurar(item.id));
    assert.deepEqual(await atividadeNoBanco(x, r.item.restaurado_como_id), antes);

    // O planejamento sem lançamento também pode ir para a lixeira: volta ele antes.
    const [q] = await x.ok(x.req('GET', `/processos-area?empresa_id=${x.e.id}`));
    for (const a of q.etapas[0].apontamentos) await x.ok(x.req('DELETE', `/processos-area/${p.id}/apontamentos/${a.id}`));
    await x.ok(x.req('DELETE', `/processos-area/${p.id}`), 204);
    const itens = await x.lixeira();
    const doProcesso = itens.find((i) => i.tipo === 'ProcessoArea');
    const daAtividade = itens.find((i) => i.tipo === 'ApontamentoEtapa');
    const antesDele = await x.restaurar(daAtividade.id);
    assert.deepEqual([antesDele.statusCode, antesDele.json().code], [409, 'LIXEIRA_RESTAURE_ANTES']);
    await x.ok(x.restaurar(doProcesso.id));
    await x.ok(x.restaurar(daAtividade.id));
  });

  test('editar o lançamento da etapa não cria item na lixeira', async () => {
    const x = await cenario();
    const p = await x.processo();
    const feito = await lancarEtapa(x, p, await x.atividadeCheia());
    await x.ok(x.req('PATCH', `/processos-area/${p.id}/apontamentos/${feito.etapas[0].apontamentos[0].id}`, { operation_id: op(), quantidade: 15, produtos: [], maquinas: [], mao_de_obra: [] }));
    assert.deepEqual(await x.lixeira(), []);
  });
});

describe('lixeira — diário da máquina e o serviço inteiro', () => {
  const lancar = (x, m, tipo, extra = {}) => x.ok(x.req('POST', DIARIO, { maquina_servico_id: m.id, tipo, data: '2027-06-10', operador_id: x.joao.id, operation_id: op(), ...extra }), 201);
  const excluir = (x, d) => x.ok(x.req('DELETE', `${DIARIO}/${d.id}`));

  test('os sete tipos: excluir devolve o estoque e o medidor; restaurar lança outro igual; repetir não duplica', async () => {
    const x = await cenario();
    const m = await x.noServico(await x.simples());
    const registros = [
      ['dia', { hora_inicio: '07:00', hora_fim: '11:30', horimetro_inicial: '1000', horimetro_final: '1070', confirmar_salto: true, area_feita: '12.5', parou: true, motivo_parada: 'chuva', observacao: 'ok' }, 'Dia de trabalho'],
      ['deslocamento', { hora_inicio: '06:00', hora_fim: '06:30', horimetro_inicial: '1000', horimetro_final: '1001' }, 'Deslocamento'],
      ['troca_implemento', { implemento_bem_id: x.tanque.id, motivo_troca_implemento: 'quebrou' }, 'Troca de implemento'],
      ['parada', { motivo_parada: 'pneu furado', horas_deslocamento: '1' }, 'Parada'],
      ['abastecimento', { litros: '80', produto_id: x.diesel.id, local_estoque_id: x.galpao.id, leitura: '1000' }, 'Abastecimento'],
      ['manutencao', { tipo_manutencao: 'Troca de óleo', descricao: 'filtro novo', horas_parada: '2', custo: '120.50' }, 'Manutenção'],
      ['insumos', { volume_l: '400', local_estoque_id: x.galpao.id, produtos: [{ produto_id: x.ureia.id, quantidade: '2', unidade: 'SACO' }, { produto_id: x.herbicida.id, quantidade: '12', unidade: 'L' }] }, 'Insumos'],
    ];
    for (const [tipo, extra, rotulo] of registros) {
      const saldos = async () => [await x.saldo(x.ureia), await x.saldo(x.herbicida), await x.saldo(x.diesel), await x.horimetro()];
      const semNada = await saldos();
      const d = await lancar(x, m, tipo, extra);
      const antes = await diarioNoBanco(x, d.id);
      const comEle = await saldos();
      const implemento = (await prisma().maquinaServico.findUnique({ where: { id: m.id } })).implemento_bem_id;
      await excluir(x, d);
      assert.deepEqual(await saldos(), semNada, tipo);
      const [item] = await x.lixeira();
      assert.deepEqual([item.tipo, item.registro_id, item.nome, item.empresa_id], [tipo === 'abastecimento' ? 'AbastecimentoBem' : 'DiarioMaquina', d.id, `${rotulo} · Trator 1 · ADUBAÇÃO · PASTO 3 · 10/06/2027`, x.e.id]);
      const r = await x.ok(x.restaurar(item.id));
      assert.deepEqual(r.avisos, [], tipo);
      assert.deepEqual(await diarioNoBanco(x, r.item.restaurado_como_id), antes, tipo);
      assert.deepEqual(await saldos(), comEle, tipo);
      assert.equal((await prisma().maquinaServico.findUnique({ where: { id: m.id } })).implemento_bem_id, implemento, tipo);
      assert.equal((await x.ok(x.restaurar(item.id))).repetido, true);
      const emVigor = (await prisma().diarioMaquina.count({ where: { cliente_id: x.c, excluido_em: null } })) + (await prisma().abastecimentoBem.count({ where: { cliente_id: x.c, status: 'CONFIRMADO' } }));
      assert.equal(emVigor, 1, tipo);
      // Sai de vez da conta para o próximo tipo.
      await excluir(x, { id: r.item.restaurado_como_id });
      await prisma().itemLixeira.deleteMany({ where: { cliente_id: x.c } });
    }
    await x.conferenciaLimpa();
  });

  test('a troca de implemento restaurada não desfaz a troca feita depois', async () => {
    const x = await cenario();
    const m = await x.noServico(await x.simples());
    const d = await lancar(x, m, 'troca_implemento', { implemento_bem_id: x.tanque.id });
    await excluir(x, d);
    await x.ok(x.req('PATCH', `/processos-area/maquinas-servico/${m.id}`, { implemento_bem_id: x.grade.id }));
    const [item] = await x.lixeira();
    await x.ok(x.restaurar(item.id));
    assert.equal((await prisma().maquinaServico.findUnique({ where: { id: m.id } })).implemento_bem_id, x.grade.id);
  });

  test('corrigir não cria item; o serviço concluído recusa a volta e o item continua', async () => {
    const x = await cenario();
    const s = await x.simples();
    const m = await x.noServico(s);
    const d = await lancar(x, m, 'abastecimento', { litros: '80', produto_id: x.diesel.id, local_estoque_id: x.galpao.id });
    await x.ok(x.req('PATCH', `${DIARIO}/${d.id}/corrigir`, { litros: '60', operation_id: op() }));
    assert.deepEqual(await x.lixeira(), []);
    const antes = await diarioNoBanco(x, d.id);
    await excluir(x, d);
    const [item] = await x.lixeira();
    await x.ok(x.req('POST', '/processos-area/servicos-concluidos', { servico_id: s.id, area_id: x.pasto.id, tipo_atividade_id: x.tipo.id, data: '2027-06-14' }), 201);
    const r = await x.restaurar(item.id);
    assert.equal(r.statusCode, 422, r.body);
    assert.ok(['servico_concluido', 'maquina_fora_do_servico'].includes(razao(r)), r.body);
    assert.deepEqual([(await x.lixeira()).length, await x.saldo(x.diesel)], [1, 500]);
    // A conclusão desfeita (sem tela hoje), ele volta com os litros corrigidos.
    await prisma().servicoConcluido.deleteMany({ where: { cliente_id: x.c } });
    await prisma().maquinaServico.update({ where: { id: m.id }, data: { ativo: true, saiu_em: null } });
    const volta = await x.ok(x.restaurar(item.id));
    assert.deepEqual(await diarioNoBanco(x, volta.item.restaurado_como_id), antes);
    assert.equal(await x.saldo(x.diesel), 440);
  });

  test('o serviço inteiro: a atividade volta com as máquinas, a manutenção segue ligada a ela e o diário volta depois', async () => {
    const x = await cenario();
    const s = await x.simples();
    const m = await x.noServico(s);
    const d = await lancar(x, m, 'abastecimento', { litros: '80', produto_id: x.diesel.id, local_estoque_id: x.galpao.id });
    const man = await x.ok(x.req('POST', MANUTENCOES, { empresa_id: x.e.id, bem_id: x.trator.id, maquina_servico_id: m.id, tipo: 'CORRETIVA', descricao: 'Correia', data: '2027-06-10', operation_id: op() }), 201);
    await excluir(x, d);
    await x.ok(x.req('DELETE', `${AVULSOS}/${s.id}`), 204);
    const itens = await x.lixeira();
    assert.deepEqual(itens.map((i) => i.tipo), ['ApontamentoAtividade', 'AbastecimentoBem'], 'a atividade é um item só');
    assert.equal((await prisma().maquinaServico.findUnique({ where: { id: m.id } })).ativo, false);

    const cedo = await x.restaurar(itens[1].id);
    assert.deepEqual([cedo.statusCode, cedo.json().code], [409, 'LIXEIRA_RESTAURE_ANTES']);

    const novo = (await x.ok(x.restaurar(itens[0].id))).item.restaurado_como_id;
    const maquinas = await x.ok(x.req('GET', `/processos-area/maquinas-servico?empresa_id=${x.e.id}&incluir_inativas=true`));
    assert.deepEqual(maquinas.map((l) => [l.id, l.servico_id, l.ativo, l.saiu_em, l.implemento_bem_id]), [[m.id, novo, true, null, x.grade.id]]);
    const ligada = await prisma().manutencaoBem.findUnique({ where: { id: man.id } });
    assert.deepEqual([ligada.servico_id, ligada.maquina_servico_id], [novo, m.id]);

    const volta = (await x.ok(x.restaurar(itens[1].id))).item.restaurado_como_id;
    const abastecimento = await prisma().abastecimentoBem.findUnique({ where: { id: volta } });
    assert.deepEqual([abastecimento.servico_id, abastecimento.maquina_servico_id, abastecimento.status, await x.saldo(x.diesel)], [novo, m.id, 'CONFIRMADO', 420]);
    await x.conferenciaLimpa();
  });

  test('a conclusão volta com a atividade; a máquina inativada no cadastro fica fora, com aviso', async () => {
    const x = await cenario();
    const s = await x.simples();
    await x.noServico(s);
    await x.ok(x.req('POST', '/processos-area/servicos-concluidos', { servico_id: s.id, area_id: x.pasto.id, tipo_atividade_id: x.tipo.id, data: '2027-06-14', observacao: 'fim' }), 201);
    await x.ok(x.req('DELETE', `${AVULSOS}/${s.id}`), 204);
    const novo = (await x.ok(x.restaurar((await x.lixeira())[0].id))).item.restaurado_como_id;
    const conclusoes = await x.ok(x.req('GET', `/processos-area/servicos-concluidos?empresa_id=${x.e.id}`));
    assert.deepEqual(conclusoes.map((c) => [c.servico_id, c.data, c.observacao]), [[novo, '2027-06-14', 'FIM']]);

    const s2 = await x.simples({ data: '2027-06-15' });
    const m2 = await x.noServico(s2);
    await x.ok(x.req('DELETE', `${AVULSOS}/${s2.id}`), 204);
    await prisma().bemPatrimonial.update({ where: { id: x.trator.id }, data: { ativo: false } });
    const r = await x.ok(x.restaurar((await x.lixeira())[0].id));
    assert.deepEqual(r.avisos, ['A máquina "Trator 1" não voltou para o serviço: ela está inativa no cadastro.']);
    assert.equal((await prisma().maquinaServico.findUnique({ where: { id: m2.id } })).ativo, false);
  });

  test('sem permissão 403; outra organização 404', async () => {
    const x = await cenario();
    const d = await lancar(x, await x.noServico(await x.simples()), 'parada', { motivo_parada: 'chuva' });
    await excluir(x, d);
    const [item] = await x.lixeira();
    const soExclui = await x.comPermissao({ 'pec-lancar-atividade': ['excluir'], 'pec-lotes': ['excluir'] });
    assert.equal((await x.restaurar(item.id, soExclui)).statusCode, 403);
    const y = await cenario();
    assert.equal((await y.restaurar(item.id)).statusCode, 404);
  });
});

describe('lixeira — manutenção e plano', () => {
  const plano = (x, extra = {}) => x.ok(x.req('POST', PLANOS, { empresa_id: x.e.id, bem_id: x.trator.id, nome: 'Troca de óleo', intervalo_medidor: '250', intervalo_dias: 180, ultima_leitura: '1000', ultima_data: '2027-01-01', ...extra }), 201);
  const planoNoBanco = async (id) => igual(await prisma().planoManutencaoBem.findUnique({ where: { id } }));
  const manutencao = (x, extra = {}) =>
    x.ok(x.req('POST', MANUTENCOES, {
      empresa_id: x.e.id, bem_id: x.trator.id, tipo: 'PREVENTIVA', descricao: 'Troca do filtro', data: '2027-06-10', leitura: '1100', oficina_id: x.oficina.id, valor_mao_de_obra: '150.50', valor_terceiro: '80',
      horas_parada: '6', observacao: 'na oficina', operation_id: op(),
      itens: [{ produto_id: x.diesel.id, local_estoque_id: x.galpao.id, quantidade: '15', unidade: 'L' }, { produto_id: x.herbicida.id, local_estoque_id: x.galpao.id, quantidade: '12', unidade: 'L' }],
      ...extra,
    }), 201);

  test('aberta e concluída: excluir devolve as peças e o plano; restaurar lança igual e reprograma o plano; repetir não duplica', async () => {
    const x = await cenario();
    const p = await plano(x);
    for (const extra of [{ plano_id: p.id, data_conclusao: '2027-06-12' }, { tipo: 'CORRETIVA' }]) {
      const semEla = await planoNoBanco(p.id);
      const m = await manutencao(x, extra);
      const antes = await manutencaoNoBanco(x, m.id);
      const comEla = await planoNoBanco(p.id);
      assert.deepEqual([antes.situacao, await x.saldo(x.diesel), await x.horimetro()], [extra.data_conclusao ? 'CONCLUIDA' : 'ABERTA', 485, '1100.0000']);
      await x.ok(x.req('DELETE', `${MANUTENCOES}/${m.id}`));
      assert.deepEqual([await planoNoBanco(p.id), await x.saldo(x.diesel), await x.saldo(x.herbicida), await x.horimetro()], [semEla, 500, 20, '1000.0000']);
      const [item] = await x.lixeira();
      assert.deepEqual([item.tipo, item.nome, item.empresa_id], ['ManutencaoBem', 'Troca do filtro · Trator 1 · 10/06/2027', x.e.id]);
      const r = await x.ok(x.restaurar(item.id));
      assert.deepEqual(r.avisos, []);
      const novo = r.item.restaurado_como_id;
      assert.deepEqual([await manutencaoNoBanco(x, novo), await planoNoBanco(p.id)], [antes, comEla]);
      assert.deepEqual([await x.saldo(x.diesel), await x.saldo(x.herbicida), await x.horimetro()], [485, 8, '1100.0000']);
      assert.equal((await x.ok(x.restaurar(item.id))).repetido, true);
      assert.deepEqual((await x.ok(x.req('GET', `${MANUTENCOES}?empresa_id=${x.e.id}`))).map((l) => l.id), [novo]);
      await x.ok(x.req('DELETE', `${MANUTENCOES}/${novo}`));
      await prisma().itemLixeira.deleteMany({ where: { cliente_id: x.c } });
    }
    await x.conferenciaLimpa();
  });

  test('sem saldo ou com o medidor trocado recusa; corrigir não cria item; permissão e tenancy', async () => {
    const x = await cenario();
    const m = await manutencao(x);
    await x.ok(x.req('PATCH', `${MANUTENCOES}/${m.id}`, { operation_id: op(), itens: [{ produto_id: x.diesel.id, local_estoque_id: x.galpao.id, quantidade: '20', unidade: 'L' }] }));
    assert.deepEqual(await x.lixeira(), []);
    const antes = await manutencaoNoBanco(x, m.id);
    await x.ok(x.req('DELETE', `${MANUTENCOES}/${m.id}`));
    const [item] = await x.lixeira();
    const continua = async () => {
      assert.equal((await x.lixeira()).length, 1);
      assert.equal(await prisma().manutencaoBem.count({ where: { cliente_id: x.c, excluido_em: null } }), 0);
    };
    await prisma().produto.update({ where: { id: x.diesel.id }, data: { estoque_atual: '10' } });
    assert.equal((await x.restaurar(item.id)).statusCode, 422);
    await continua();
    await prisma().produto.update({ where: { id: x.diesel.id }, data: { estoque_atual: '500' } });
    await prisma().bemPatrimonial.update({ where: { id: x.trator.id }, data: { medidor_tipo: 'ODOMETRO', medidor_unidade: 'km' } });
    const trocado = await x.restaurar(item.id);
    assert.deepEqual([trocado.statusCode, trocado.json().code], [409, 'LIXEIRA_SEM_VOLTA'], trocado.body);
    await continua();
    await prisma().bemPatrimonial.update({ where: { id: x.trator.id }, data: { medidor_tipo: 'HORIMETRO', medidor_unidade: 'h' } });

    const soExclui = await x.comPermissao({ 'pec-lancar-atividade': ['excluir'] });
    assert.equal((await x.restaurar(item.id, soExclui)).statusCode, 403);
    const y = await cenario();
    assert.equal((await y.restaurar(item.id)).statusCode, 404);
    await continua();
    const r = await x.ok(x.restaurar(item.id));
    assert.deepEqual(await manutencaoNoBanco(x, r.item.restaurado_como_id), antes);
  });

  test('plano: excluir desliga e restaurar liga o mesmo; dois pedidos juntos viram um item; a manutenção dele espera por ele', async () => {
    const x = await cenario();
    const p = await plano(x, { observacao: 'óleo 15W40' });
    const m = await manutencao(x, { plano_id: p.id });
    const antes = await planoNoBanco(p.id);
    await x.ok(x.req('PATCH', `${PLANOS}/${p.id}`, { observacao: 'óleo 15W40' }));
    assert.deepEqual(await x.lixeira(), []);
    const dois = await Promise.all([x.req('DELETE', `${PLANOS}/${p.id}`), x.req('DELETE', `${PLANOS}/${p.id}`)]);
    assert.deepEqual(dois.map((r) => r.statusCode).sort(), [200, 404]);
    await x.ok(x.req('DELETE', `${MANUTENCOES}/${m.id}`));
    const itens = await x.lixeira();
    assert.deepEqual(itens.map((i) => i.tipo), ['ManutencaoBem', 'PlanoManutencaoBem']);
    assert.deepEqual([itens[1].nome, itens[1].empresa_id], ['Troca de óleo · Trator 1', x.e.id]);

    const cedo = await x.restaurar(itens[0].id);
    assert.deepEqual([cedo.statusCode, cedo.json().code], [409, 'LIXEIRA_RESTAURE_ANTES']);
    const semNada = await x.comPermissao({ 'pec-lotes': ['excluir'] });
    assert.equal((await x.restaurar(itens[1].id, semNada)).statusCode, 403);
    const y = await cenario();
    assert.equal((await y.restaurar(itens[1].id)).statusCode, 404);

    const juntos = await Promise.all([x.restaurar(itens[1].id), x.restaurar(itens[1].id)]);
    for (const r of juntos) assert.deepEqual([r.statusCode, r.json().item.situacao, r.json().item.restaurado_como_id], [200, 'RESTAURADO', null], r.body);
    await x.ok(x.restaurar(itens[0].id));
    assert.deepEqual(await planoNoBanco(p.id), antes);
    assert.deepEqual((await x.ok(x.req('GET', `${PLANOS}?empresa_id=${x.e.id}`))).map((l) => l.id), [p.id]);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: x.c, acao: 'restaurar', entidade: 'PlanoManutencaoBem' } }), 1);
  });
});
