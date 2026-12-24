/**
 * O serviço de máquinas visto pelo custo e pelo histórico, contra PostgreSQL real e HTTP autenticado (`app.inject`).
 *
 * - o que sai pelo diário das máquinas (insumos e combustível) entra no custo da atividade, uma vez só: a correção, a
 *   exclusão, o abastecimento cancelado e a atividade excluída saem da conta; o custo da máquina não muda;
 * - o serviço de uma ETAPA do planejamento é o lançamento dela: máquina, diário, custo do processo e conclusão acham;
 * - o histórico da máquina mostra o pasto e a atividade do lançamento que veio do planejamento;
 * - concluir tira as máquinas do serviço sem mais nenhuma chamada; trocar o operador para a própria pessoa grava.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { lerFonte } from '../src/plataforma/catalogoDados/leitorFonte.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';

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
const URL_DIARIO = '/processos-area/diario-maquina';
let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  const req = (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const ok = async (p, status = 200) => {
    const r = await p;
    assert.equal(r.statusCode, status, r.body);
    return r.body ? r.json() : null;
  };

  // Estoque: ureia (kg) e diesel (litros) no galpão.
  const produto = (nome, unidade) =>
    prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: unidade } });
  const ureia = await produto('Ureia', 'KG');
  const diesel = await produto('Diesel', 'L');
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const compra = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = (p, unidade, quantidade, custo) =>
    ok(req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: op(), motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: p.id, local_estoque_id: galpao.id, unidade, quantidade, custo_unitario: custo }],
    }), 201);
  await entrar(ureia, 'KG', '100', '2');
  await entrar(diesel, 'L', '500', '6');
  const saldo = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id } })).estoque_atual);

  // O serviço: um avulso de adubação no pasto.
  const g = await ok(req('POST', '/grupos-atividade', { nome_grupo: 'Trato do pasto' }), 201);
  const tipo = await ok(req('POST', '/tipos-atividade', { nome: 'Adubação', grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true }), 201);
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const pasto = await prisma().areaPastagem.create({
    data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome: 'PASTO 1', tamanho_hectares: 60, tipo_cultura: 'Pastagem', ativo: true },
    select: { id: true, nome: true },
  });
  const servico = await ok(req('POST', '/processos-area/avulsos', { empresa_id: e.id, area_id: pasto.id, tipo_atividade_id: tipo.id, data: '2027-06-01', quantidade: 10 }), 201);

  // Bens e funcionário.
  const famMaq = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `MAQ_D${++seq}`, nome: `Máquinas ${seq}`, natureza: 'MAQUINA' } });
  const famImp = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: `IMP_D${++seq}`, nome: `Implementos ${seq}`, natureza: 'IMPLEMENTO' } });
  const tTrator = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famMaq.id, codigo: `TRATOR_D${++seq}`, nome: 'Trator' } });
  const tImpl = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: famImp.id, codigo: `IMPL_D${++seq}`, nome: 'Implemento' } });
  const bem = (empresaId, nome, natureza, familia, tipoBem, extra = {}) =>
    prisma().bemPatrimonial.create({ data: { cliente_id: c, empresa_id: empresaId, numero: `B-${++seq}`, nome, natureza, familia_id: familia.id, tipo_id: tipoBem.id, ...extra } });
  const trator = await bem(e.id, 'Trator 1', 'MAQUINA', famMaq, tTrator, { medidor_tipo: 'SEM_MEDIDOR' });
  const grade = await bem(e.id, 'Grade', 'IMPLEMENTO', famImp, tImpl);
  const pulverizador = await bem(e.id, 'Pulverizador', 'IMPLEMENTO', famImp, tImpl);
  const implementoOutra = await bem(e2.id, 'Grade fazenda 2', 'IMPLEMENTO', famImp, tImpl);
  const pessoa = (nome, tipos, extra = {}) =>
    prisma().fornecedor.create({ data: { cliente_id: c, empresa_id: e.id, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome, tipos, ...extra } });
  const joao = await pessoa('João', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });
  const loja = await pessoa('Loja', ['fornecedor']);

  // A máquina no serviço (a rota dela é feita em paralelo: aqui, direto no banco).
  const maquinaNoServico = (extra = {}) =>
    prisma().maquinaServico.create({
      data: {
        cliente_id: c, empresa_id: e.id, servico_id: servico.id, area_id: pasto.id, area_nome: pasto.nome,
        tipo_atividade_id: tipo.id, tipo_atividade_nome: servico.tipo_atividade_nome, bem_id: trator.id, implemento_bem_id: grade.id,
        operador_id: joao.id, operador_nome: 'João', usuario_id: adm.usuario.id, usuario_nome: 'Adm', ...extra,
      },
    });
  const ms = await maquinaNoServico();
  /** O corpo mínimo de um registro do tipo pedido. */
  const corpoBase = (tipoRegistro, extra = {}) => ({
    maquina_servico_id: ms.id, tipo: tipoRegistro, data: '2027-06-10', operador_id: joao.id, operador_nome: 'nome da tela', operation_id: op(), ...extra,
  });
  const lancar = (corpoReq) => req('POST', URL_DIARIO, corpoReq);
  return { adm, tipo, pasto, setor, bem, famMaq, tTrator, entrar, produto, c, e, e2, req, ok, ureia, diesel, galpao, saldo, servico, trator, grade, pulverizador, implementoOutra, joao, loja, ms, maquinaNoServico, corpoBase, lancar };
};

const URL_AB = '/patrimonio-abastecimentos';
const COM_HORIMETRO = { medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: '100', medidor_leitura_atual: '100', medidor_data_leitura: new Date('2027-05-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL' };

/** Os insumos do diário: `kg` de ureia a R$ 2. */
const insumos = (x, kg, extra = {}) => x.corpoBase('insumos', { volume_l: '400', local_estoque_id: x.galpao.id, produtos: [{ produto_id: x.ureia.id, quantidade: kg, unidade: 'KG' }], ...extra });
/** O abastecimento pelo diário: `litros` de diesel a R$ 6. */
const abastecer = (x, litros, extra = {}) => x.corpoBase('abastecimento', { litros, produto_id: x.diesel.id, local_estoque_id: x.galpao.id, ...extra });
const custoDoAvulso = async (x, id = x.servico.id) => (await x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}`))).find((a) => a.id === id).custo;

/** Um planejamento de uma etapa no pasto, com um lançamento de 5 ha (o serviço). */
const etapaLancada = async (x, extra = {}) => {
  const modelo = await x.ok(x.req('POST', '/modelos-processo', { nome: 'Reforma', vale_para: 'AMBOS', etapas: [{ tipo_atividade_id: x.tipo.id, dias_apos_anterior: 0 }] }), 201);
  const [processo] = await x.ok(x.req('POST', '/processos-area', { modelo_processo_id: modelo.id, area_ids: [x.pasto.id], data_inicio: '2027-06-01' }), 201);
  await prisma().tipoAtividade.updateMany({ data: { pede_maquina: true } });
  const depois = await x.ok(x.req('POST', `/processos-area/${processo.id}/etapas/${processo.etapas[0].id}/apontamentos`, { data: '2027-06-05', quantidade: 5, operation_id: op(), ...extra }), 201);
  return { processoId: processo.id, servicoId: (depois.processo ?? depois).etapas[0].apontamentos[0].id };
};

describe('custo da atividade com o que saiu pelo diário', () => {
  test('insumos em produtos e combustível em máquinas, uma vez só; corrigir e excluir no diário acertam a conta', async () => {
    const x = await cenario();
    assert.deepEqual(await custoDoAvulso(x), { produtos: 0, maquinas: 0, mao_de_obra: 0, total: 0, linhas_sem_custo: 0 }, 'sem diário, a resposta de sempre');
    const calda = await x.ok(x.lancar(insumos(x, '30')), 201);
    const diesel = await x.ok(x.lancar(abastecer(x, '50')), 201);
    const esperado = { produtos: 60, maquinas: 300, mao_de_obra: 0, total: 360, linhas_sem_custo: 0, diario_por_ano: { 2027: 360 } };
    assert.deepEqual(await custoDoAvulso(x), esperado);
    // A lista dos relatórios soma o mesmo, sem o combustível, que é dos abastecimentos (D-PROD-855).
    const naLista = async (extra = {}) => portaMaike.emLeitura({ clienteId: x.c }, x.e.id, (f) => lerFonte(portaMaike.oQueExiste().catalogo.get('atividades.produtos'), { ...f, clienteId: x.c, campos: ['pasto', 'atividade', 'maquina', 'produto', 'quantidade', 'unidade', 'custo'], periodo: { de: '2027-06-01', ate: '2027-06-30' }, com_id: true, ...extra }));
    const [insumo, ...mais] = await naLista();
    assert.deepEqual([mais.length, insumo._registro, insumo.pasto, insumo.maquina, Number(insumo.quantidade), insumo.unidade, Number(insumo.custo)], [0, x.servico.id, x.pasto.nome, x.trator.nome, 30, 'KG', 60]);
    assert.deepEqual([(await naLista({ recorte: { produto_id: x.ureia.id } })).length, (await naLista({ recorte: { produto_id: x.diesel.id } })).length], [1, 0]);

    // O custo da máquina é o de antes: o combustível dela, e nada dos insumos da atividade.
    const historico = await x.ok(x.req('GET', `/processos-area/maquinas/${x.trator.id}/historico?empresa_id=${x.e.id}`));
    assert.deepEqual([historico.resumo.combustivel.custo, historico.resumo.custo, historico.abastecimentos.length], ['300.00', '300.00', 1]);

    // A correção guarda a saída antiga marcada: não soma de novo.
    await x.ok(x.req('PATCH', `${URL_DIARIO}/${calda.id}/corrigir`, { produtos: [{ produto_id: x.ureia.id, quantidade: '10', unidade: 'KG' }], operation_id: op() }));
    await x.ok(x.req('PATCH', `${URL_DIARIO}/${diesel.id}/corrigir`, { litros: '20', operation_id: op() }));
    assert.deepEqual(await custoDoAvulso(x), { ...esperado, produtos: 20, maquinas: 120, total: 140, diario_por_ano: { 2027: 140 } });

    // Excluído no diário: sai da conta.
    assert.ok((await x.req('DELETE', `${URL_DIARIO}/${calda.id}`)).statusCode < 300);
    assert.equal((await custoDoAvulso(x)).total, 120);
    assert.ok((await x.req('DELETE', `${URL_DIARIO}/${diesel.id}`)).statusCode < 300);
    assert.deepEqual(await custoDoAvulso(x), { produtos: 0, maquinas: 0, mao_de_obra: 0, total: 0, linhas_sem_custo: 0 });
  });

  test('o abastecimento do menu ligado à atividade conta; cancelado ou sem atividade, não; a linha antiga do diário conta uma vez', async () => {
    const x = await cenario();
    const doMenu = (extra) => x.ok(x.req('POST', URL_AB, { empresa_id: x.e.id, bem_id: x.trator.id, responsavel_id: x.joao.id, produto_id: x.diesel.id, local_estoque_id: x.galpao.id, data_operacional: '2027-06-10', tanque_cheio: false, operation_id: op(), ...extra }), 201);
    await doMenu({ quantidade: '40' }); // sem atividade
    assert.equal((await custoDoAvulso(x)).total, 0);
    const ligado = await doMenu({ quantidade: '10', maquina_servico_id: x.ms.id });
    assert.deepEqual([(await custoDoAvulso(x)).maquinas, (await custoDoAvulso(x)).total], [60, 60]);
    await x.ok(x.req('POST', `${URL_AB}/${ligado.id}/cancelar`, { empresa_id: x.e.id, versao: ligado.versao, operation_id: op(), motivo: 'engano' }));
    assert.equal((await custoDoAvulso(x)).total, 0);

    // Antes do abastecimento único, o combustível era uma linha do próprio diário (sem par em AbastecimentoBem).
    const antigo = await x.ok(x.lancar(insumos(x, '5')), 201);
    await prisma().diarioMaquina.update({ where: { id: antigo.id }, data: { tipo: 'abastecimento' } });
    const custo = await custoDoAvulso(x);
    assert.deepEqual([custo.produtos, custo.maquinas, custo.total], [0, 10, 10]);
  });

  test('só no lançamento que é o serviço, com o ano de cada registro; a atividade excluída leva o combustível junto', async () => {
    const x = await cenario();
    const outro = await x.ok(x.req('POST', '/processos-area/avulsos', { empresa_id: x.e.id, area_id: x.pasto.id, tipo_atividade_id: x.tipo.id, data: '2027-06-08', quantidade: 3 }), 201);
    await prisma().apontamentoAtividade.update({ where: { id: x.servico.id }, data: { data: new Date('2026-12-20T00:00:00Z') } });
    await x.ok(x.lancar(insumos(x, '10')), 201);
    await x.ok(x.lancar(abastecer(x, '10')), 201);
    await prisma().diarioMaquina.updateMany({ data: { data: new Date('2026-12-28T00:00:00Z') } });
    const custo = await custoDoAvulso(x);
    assert.deepEqual([custo.total, custo.diario_por_ano], [80, { 2026: 20, 2027: 60 }]);
    assert.equal((await custoDoAvulso(x, outro.id)).total, 0);

    const registros = await x.ok(x.req('GET', `${URL_DIARIO}?empresa_id=${x.e.id}`));
    for (const r of registros.filter((i) => i.tipo !== 'abastecimento')) assert.ok((await x.req('DELETE', `${URL_DIARIO}/${r.id}`)).statusCode < 300);
    assert.ok((await x.req('DELETE', `/processos-area/avulsos/${x.servico.id}`)).statusCode < 300);
    const lista = await x.ok(x.req('GET', `/processos-area/avulsos?empresa_id=${x.e.id}`));
    assert.deepEqual(lista.map((a) => [a.id, a.custo.total]), [[outro.id, 0]]);
  });
});

describe('o serviço de uma etapa do planejamento', () => {
  test('o lançamento da etapa recebe máquina, diário e conclusão; o custo vai para a etapa e o processo', async () => {
    const x = await cenario();
    const { processoId, servicoId } = await etapaLancada(x);
    const ms = await x.ok(x.req('POST', '/processos-area/maquinas-servico', { servico_id: servicoId, area_id: x.pasto.id, tipo_atividade_id: x.tipo.id, bem_id: x.trator.id, operador_id: x.joao.id }), 201);
    await x.ok(x.lancar(insumos(x, '20', { maquina_servico_id: ms.id })), 201);
    await x.ok(x.lancar(abastecer(x, '10', { maquina_servico_id: ms.id })), 201);
    await x.ok(x.lancar(x.corpoBase('dia', { maquina_servico_id: ms.id, area_feita: '4' })), 201);
    const processo = (await x.ok(x.req('GET', `/processos-area?empresa_id=${x.e.id}`))).find((p) => p.id === processoId);
    assert.deepEqual([processo.etapas[0].apontamentos[0].custo.total, processo.etapas[0].custo.total, processo.custo.total], [100, 100, 100]);
    assert.deepEqual([processo.custo.produtos, processo.custo.maquinas], [40, 60]);

    const conclusao = await x.ok(x.req('POST', '/processos-area/servicos-concluidos', { servico_id: servicoId, area_id: x.pasto.id, tipo_atividade_id: x.tipo.id, data: '2027-06-12' }), 201);
    assert.equal(conclusao.servico_id, servicoId);
    // Concluir o serviço da etapa termina a etapa: ela não volta para as planejadas.
    const etapa = await prisma().processoAreaEtapa.findFirst({ where: { processo_area_id: processoId }, include: { apontamentos: true, processo: true } });
    assert.deepEqual([etapa.situacao, etapa.apontamentos.map((a) => a.concluiu_etapa)], ['FEITA', [true]]);
    // As máquinas já saíram na própria conclusão: a tela não precisa (nem pode) tirá-las depois.
    const [saiu] = (await x.ok(x.req('GET', `/processos-area/maquinas-servico?empresa_id=${x.e.id}&incluir_inativas=true`))).filter((m) => m.id === ms.id);
    assert.equal(saiu.ativo, false);
    assert.equal(razao(await x.req('PATCH', `/processos-area/maquinas-servico/${ms.id}`, { ativo: false })), 'servico_concluido');
  });

  test('o histórico da máquina traz o pasto e a atividade do lançamento do planejamento e do avulso', async () => {
    const x = await cenario();
    const trator = await x.bem(x.e.id, 'Trator h', 'MAQUINA', x.famMaq, x.tTrator, COM_HORIMETRO);
    await etapaLancada(x, { maquinas: [{ bem_id: trator.id, leitura_final: '108' }] });
    await x.ok(x.req('POST', '/processos-area/avulsos', { empresa_id: x.e.id, area_id: x.pasto.id, tipo_atividade_id: x.tipo.id, data: '2027-06-09', operation_id: op(), maquinas: [{ bem_id: trator.id, leitura_final: '110' }] }), 201);
    const h = await x.ok(x.req('GET', `/processos-area/maquinas/${trator.id}/historico?empresa_id=${x.e.id}`));
    assert.deepEqual(h.lancamentos.map((l) => [l.area_nome, l.tipo_atividade_nome]), [[x.pasto.nome, x.servico.tipo_atividade_nome], [x.pasto.nome, x.servico.tipo_atividade_nome]]);
  });
});

describe('o operador do lançamento', () => {
  test('`operador_id: null` na edição tira o funcionário (avulso e etapa); sem o campo, ele fica', async () => {
    const x = await cenario();
    const a = await x.ok(x.req('POST', '/processos-area/avulsos', { empresa_id: x.e.id, area_id: x.pasto.id, tipo_atividade_id: x.tipo.id, data: '2027-06-10', operation_id: op(), operador_id: x.joao.id }), 201);
    const editar = (corpo) => x.ok(x.req('PATCH', `/processos-area/avulsos/${a.id}`, corpo));
    assert.equal((await editar({ observacao: 'x' })).operador_id, x.joao.id);
    assert.deepEqual([(await editar({ operador_id: null })).operador_id, (await custoDoAvulso(x, a.id)).total], [null, 0]);

    const { processoId, servicoId } = await etapaLancada(x, { operador_id: x.joao.id });
    const r = await x.ok(x.req('PATCH', `/processos-area/${processoId}/apontamentos/${servicoId}`, { operador_id: null }));
    assert.equal((r.processo ?? r).etapas[0].apontamentos[0].operador_id, null);
  });
});
