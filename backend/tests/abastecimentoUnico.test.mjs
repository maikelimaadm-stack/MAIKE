/**
 * D-PROD-760 — o abastecimento único, contra PostgreSQL real e HTTP autenticado (`app.inject`): o mesmo registro pelo
 * menu Abastecimentos e pelo mapa (o diário da máquina).
 *
 * - sem `tanque_id`: o servidor acha o tanque, marca o aceite que falta ou grava sem tanque; produto em LT;
 * - atividade, responsável, setor e área: opcionais, conferidos no servidor, a área manda no setor;
 * - leitura do mesmo dia não barra; medidor quebrado, salto e abastecimento parecido voltam para a pessoa confirmar;
 * - corrigir no próprio registro: o id e o número ficam, o estoque confere e a versão antiga não aparece em lugar nenhum;
 * - diário: lança, mostra, corrige e exclui o mesmo registro;
 * - permissão de quem só lança pelo mapa, valores escondidos, opções do formulário e consumo sem tanque.
 * Depois de cada fluxo, a reconciliação do estoque e o diagnóstico de integridade saem limpos.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { acoesAbastecimento, corpoAbastecimento, erro, montarAbastecimento, opId, prisma } from './patrimonioP1AbastecimentoCenario.mjs';
import { intervalosDaFazenda } from '../src/modules/patrimonio/abastecimentoConsumo.js';
import { executarDiagnostico } from '../src/modules/diagnosticoIntegridade/diagnosticoIntegridadeService.js';

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof acoesAbastecimento>} */
let A;
before(async () => {
  app = await criarApp();
  await app.ready();
  A = acoesAbastecimento(app);
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const DIARIO = '/processos-area/diario-maquina';

/** O cenário dos abastecimentos com uma atividade aberta na área do Retiro e o trator dentro dela. */
const cenario = async () => {
  const s = await montarAbastecimento(app);
  const { req, ok } = A;
  const marca = opId().slice(-6);
  const pessoa = (nome, tipos, extra = {}) =>
    prisma().fornecedor.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_cadastro: `F-${nome}-${marca}`, tipo_pessoa: 'Física', nome, tipos, ...extra } });
  const joao = await pessoa('João', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });
  const ana = await pessoa('Ana', ['funcionario'], { funcionario_tipo: 'MENSALISTA' });
  const g = await ok(req('POST', '/grupos-atividade', s.token, { nome_grupo: 'Trato do pasto' }), 201);
  const tipo = await ok(req('POST', '/tipos-atividade', s.token, { nome: 'Adubação', grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true }), 201);
  const atividade = (extra = {}) => ok(req('POST', '/processos-area/avulsos', s.token, { empresa_id: s.e1.id, area_id: s.area1.id, tipo_atividade_id: tipo.id, data: '2027-06-05', quantidade: 5, ...extra }), 201);
  const servico = await atividade();
  const noServico = (sv, bem = s.trator) =>
    ok(req('POST', '/processos-area/maquinas-servico', s.token, { servico_id: sv.id, area_id: s.area1.id, tipo_atividade_id: tipo.id, bem_id: bem.id, operador_id: joao.id }), 201);
  const ms = await noServico(servico);
  /** O corpo do lançamento novo: sem tanque. */
  const corpo = (extra = {}) => {
    const c = /** @type {Record<string, any>} */ (corpoAbastecimento(s, { tanque_cheio: false, ...extra }));
    if (!('tanque_id' in extra)) delete c.tanque_id;
    if (c.origem === 'EXTERNO') delete c.local_estoque_id;
    return c;
  };
  const lancar = (extra = {}, tok = s.token) => A.confirmar(tok, corpo(extra));
  const lancarOk = (extra = {}, tok = s.token) => A.confirmarOk(tok, corpo(extra));
  const corrigir = (a, mudancas, tok = s.token) => req('PATCH', `/patrimonio-abastecimentos/${a.id}`, tok, { empresa_id: s.e1.id, versao: a.versao, operation_id: opId(), ...mudancas });
  const saldo = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id } })).estoque_atual);
  const linha = (id) => prisma().abastecimentoBem.findUnique({ where: { id } });
  /** O estoque confere com os movimentos e o diagnóstico de integridade não acha nada nas regras do estoque e dos bens. */
  const conferir = async (rotulo = '') => {
    // Os lotes do cenário nascem direto no banco, sem o movimento da entrada: esse aviso é do cenário, não do fluxo.
    const { achados } = await ok(req('GET', `/estoque-fisico/reconciliacao?empresa_id=${s.e1.id}`, s.token));
    assert.deepEqual(achados.filter((a) => a.classe !== 'LIMITACAO_LEGADA'), [], `${rotulo} reconciliação`);
    const contexto = { auth: { clienteId: s.c, usuarioId: s.adm.usuario.id, papelTenant: 'administrador' } };
    for (const codigo of ['EST-001', 'EST-002', 'EST-003', 'EST-004', 'TRV-001', 'TRV-002']) {
      assert.deepEqual((await executarDiagnostico(contexto, { codigo })).achados, [], `${rotulo} ${codigo}`);
    }
  };
  return { ...s, req, ok, joao, ana, tipo, atividade, servico, noServico, ms, corpo, lancar, lancarOk, corrigir, saldo, linha, conferir };
};

describe('D-PROD-760 — o lançamento sem escolher o tanque', () => {
  test('o servidor acha o tanque que aceita o produto e confere a capacidade dele; o corpo com tanque segue a regra de antes', async () => {
    const x = await cenario();
    const a = await x.lancarOk();
    assert.deepEqual([a.tanque.id, a.quantidade, a.unidade, a.atividade, a.responsavel, a.setor, a.area], [x.trator.tanques[0].id, '80.0000', 'L', null, null, null, null]);
    assert.deepEqual(erro(await x.lancar({ quantidade: '181' })).slice(0, 2), [422, 'ABASTECIMENTO_EXCEDE_CAPACIDADE']);
    assert.deepEqual(erro(await x.lancar({ tanque_id: x.trator.tanques[0].id, produto_id: x.gasolina.id })).slice(0, 2), [422, 'ABASTECIMENTO_PRODUTO_NAO_ACEITO']);
    await x.conferir();
  });

  test('a máquina sem tanque nenhum grava sem tanque; o tanque sem produto marcado passa a aceitar; o que aceita outro produto não é usado', async () => {
    const x = await cenario();
    await prisma().tanqueBemProduto.deleteMany({ where: { cliente_id: x.c, tanque_id: x.gerador.tanques[0].id } });
    const g = await x.lancarOk({ bem_id: x.gerador.id, medidor_leitura: null, quantidade: '10' });
    assert.equal(g.tanque.id, x.gerador.tanques[0].id);
    const aceites = await prisma().tanqueBemProduto.findMany({ where: { cliente_id: x.c, tanque_id: x.gerador.tanques[0].id } });
    assert.deepEqual(aceites.map((t) => [t.produto_id, t.ativo]), [[x.diesel.id, true]], 'o aceite nasce no lançamento');

    // A caminhonete só aceita gasolina e etanol: o Arla entra sem tanque, sem mexer no cadastro dela.
    const arla = await x.lancarOk({ bem_id: x.caminhonete.id, produto_id: x.arla.id, medidor_leitura: '35300', quantidade: '5' });
    assert.deepEqual([arla.tanque.id, (await x.linha(arla.id)).tanque_id], [null, null]);
    assert.equal(await prisma().tanqueBemProduto.count({ where: { cliente_id: x.c, tanque_id: x.caminhonete.tanques[0].id, ativo: true } }), 2);

    await prisma().tanqueBem.updateMany({ where: { cliente_id: x.c, bem_id: x.trator.id }, data: { ativo: false } });
    const t = await x.lancarOk({ quantidade: '100' });
    assert.equal(t.tanque.id, null);
    assert.equal(await x.saldo(x.diesel), 40);
    const lista = await x.ok(A.lista(x.token, x.e1.id));
    assert.equal(lista.items.length, 3, 'os sem tanque também aparecem na lista');
    await x.conferir();
  });

  test('o produto com o estoque em LT entra em litros', async () => {
    const x = await cenario();
    await prisma().produto.update({ where: { id: x.gasolina.id }, data: { unidade_principal_estoque: 'LT' } });
    const a = await x.lancarOk({ bem_id: x.caminhonete.id, produto_id: x.gasolina.id, medidor_leitura: '35300', quantidade: '30' });
    assert.deepEqual([a.unidade, a.quantidade, await x.saldo(x.gasolina)], ['L', '30.0000', 270]);
    await x.conferir();
  });

  test('repetir a mesma operação devolve o mesmo registro; dois toques ao mesmo tempo gravam um só', async () => {
    const x = await cenario();
    const corpo = x.corpo({ maquina_servico_id: x.ms.id });
    const [r1, r2] = await Promise.all([A.confirmar(x.token, corpo), A.confirmar(x.token, corpo)]);
    assert.deepEqual([r1.statusCode < 300, r2.statusCode < 300, r1.json().id], [true, true, r2.json().id]);
    assert.deepEqual([await prisma().abastecimentoBem.count({ where: { cliente_id: x.c } }), await x.saldo(x.diesel)], [1, 70]);
    assert.equal((await A.confirmar(x.token, { ...corpo, setor_id: x.area1.setor_id })).statusCode, 409, 'outro corpo com a mesma chave');
  });
});

describe('D-PROD-760 — atividade, responsável, setor e área', () => {
  test('a atividade traz o setor e a área dela; sem atividade, a área traz o setor; o setor sozinho também vale', async () => {
    const x = await cenario();
    const a = await x.lancarOk({ maquina_servico_id: x.ms.id, responsavel_id: x.joao.id });
    assert.deepEqual([a.atividade.servico_id, a.atividade.maquina_servico_id, a.responsavel.nome, a.setor.nome, a.area.nome], [x.servico.id, x.ms.id, 'João', 'Setor Retiro', 'Retiro']);
    const b = await x.lancarOk({ area_id: x.area1.id, data_operacional: '2027-06-11', medidor_leitura: '1560', quantidade: '20' });
    assert.deepEqual([b.atividade, b.setor.id, b.area.id], [null, x.area1.setor_id, x.area1.id]);
    const c = await x.lancarOk({ setor_id: x.area1.setor_id, data_operacional: '2027-06-12', medidor_leitura: '1570', quantidade: '20' });
    assert.deepEqual([c.setor.id, c.area], [x.area1.setor_id, null]);
    await x.conferir();
  });

  test('recusas: outra fazenda, área de outro setor, atividade de outra máquina, concluída ou antes do início, e quem não é funcionário; nada é gravado', async () => {
    const x = await cenario();
    const outroSetor = await prisma().setor.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, numero_setor: 'S-OUTRO', nome: 'Outro setor' } });
    const casos = [
      [{ area_id: x.area2.id }, 'area_id', 'area_inexistente'],
      [{ setor_id: x.area2.setor_id }, 'setor_id', 'setor_inexistente'],
      [{ area_id: x.area1.id, setor_id: outroSetor.id }, 'area_id', 'area_de_outro_setor'],
      [{ maquina_servico_id: x.ms.id, setor_id: outroSetor.id }, 'setor_id', 'setor_da_atividade'],
      [{ maquina_servico_id: 'nao-existe' }, 'maquina_servico_id', 'maquina_servico_inexistente'],
      [{ maquina_servico_id: x.ms.id, bem_id: x.gerador.id, medidor_leitura: null }, 'maquina_servico_id', 'maquina_servico_de_outra_maquina'],
      [{ maquina_servico_id: x.ms.id, data_operacional: '2027-06-02' }, 'data_operacional', 'data_antes_do_servico'],
    ];
    for (const [extra, campo, motivo] of casos) {
      assert.deepEqual(erro(await x.lancar(extra)), [422, 'ABASTECIMENTO_VINCULO_INVALIDO', campo, motivo]);
    }
    assert.equal((await x.lancar({ responsavel_id: x.parceiro1.id })).statusCode, 422, 'só funcionário abastece');
    await x.ok(x.req('POST', '/processos-area/servicos-concluidos', x.token, { servico_id: x.servico.id, area_id: x.area1.id, tipo_atividade_id: x.tipo.id, data: '2027-06-12' }), 201);
    const concluida = await x.lancar({ maquina_servico_id: x.ms.id });
    assert.equal(concluida.statusCode, 422, concluida.body);
    assert.deepEqual([await prisma().abastecimentoBem.count({ where: { cliente_id: x.c } }), await x.saldo(x.diesel)], [0, 150]);
  });
});

describe('D-PROD-760 — a leitura e o abastecimento parecido', () => {
  test('a leitura do mesmo dia não barra; a de outro dia barra; sem leitura só confirmando o medidor quebrado', async () => {
    const x = await cenario();
    await x.lancarOk({ quantidade: '20', medidor_leitura: '1560' });
    await x.lancarOk({ quantidade: '40', medidor_leitura: '1550' });
    assert.deepEqual(erro(await x.lancar({ quantidade: '10', medidor_leitura: '1555', data_operacional: '2027-06-12' })).slice(0, 2), [422, 'MEDIDOR_LEITURA_REGRESSIVA']);
    assert.deepEqual(erro(await x.lancar({ quantidade: '10', medidor_leitura: null })), [422, 'MEDIDOR_LEITURA_INVALIDA', 'medidor_leitura', 'obrigatoria']);
    const a = await x.lancarOk({ quantidade: '10', medidor_leitura: null, sem_leitura: true, tanque_cheio: true });
    const gravado = await x.linha(a.id);
    assert.deepEqual([gravado.medidor_tipo, gravado.medidor_unidade, gravado.medidor_leitura, gravado.medidor_origem], ['HORIMETRO', 'h', null, null]);
    assert.equal(a.consumo.motivo, 'sem_leitura');
    await x.conferir();
  });

  test('abasteceu no meio do dia: as horas da máquina que começaram antes entram inteiras; o que não pode é repetir horas já lançadas', async () => {
    const x = await cenario();
    const g = await x.ok(x.req('POST', '/grupos-atividade', x.token, { nome_grupo: 'Preparo' }), 201);
    const tipo = await x.ok(x.req('POST', '/tipos-atividade', x.token, { nome: 'Gradagem', grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_maquina: true }), 201);
    const horas = (m, data = '2027-06-10') =>
      x.req('POST', '/processos-area/avulsos', x.token, { empresa_id: x.e1.id, area_id: x.area1.id, tipo_atividade_id: tipo.id, data, operation_id: opId(), maquinas: [{ bem_id: x.trator.id, confirmar_salto: true, ...m }] });
    const leituras = async (r) => (await x.ok(r, 201)).maquinas.map((m) => [m.leitura_inicial, m.leitura_final])[0].map(Number);
    const naTela = async (data = '2027-06-10') => (await x.ok(x.req('GET', `/processos-area/opcoes/maquinas/${x.trator.id}/leitura?data=${data}`, x.token))).leitura_inicial.leitura;

    const antes = Number(await naTela());
    await x.lancarOk({ data_operacional: '2027-06-10', medidor_leitura: String(antes + 5) });
    assert.equal(Number(await naTela()), antes, 'a leitura do abastecimento do dia não vira o começo das horas');
    // Automática: parte da última leitura de antes do dia, não da do abastecimento.
    assert.deepEqual(await leituras(horas({ leitura_final: String(antes + 10) })), [antes, antes + 10]);
    // Outro lançamento no mesmo dia: segue de onde o primeiro parou, e não repete horas.
    assert.equal(Number(await naTela()), antes + 10);
    const repete = await horas({ leitura_inicial: String(antes + 4), leitura_final: String(antes + 12) });
    assert.deepEqual([repete.statusCode, repete.json().reason ?? repete.json().details?.reason], [422, 'leitura_inicial_menor_que_anterior']);
    assert.deepEqual(await leituras(horas({ leitura_final: String(antes + 14) })), [antes + 10, antes + 14]);
    // No dia seguinte tudo o que veio antes conta, o abastecimento também.
    await x.lancarOk({ data_operacional: '2027-06-10', medidor_leitura: String(antes + 15), quantidade: '10' });
    assert.equal(Number(await naTela('2027-06-11')), antes + 15);
    const abaixo = await horas({ leitura_inicial: String(antes + 14), leitura_final: String(antes + 20) }, '2027-06-11');
    assert.deepEqual([abaixo.statusCode, abaixo.json().reason ?? abaixo.json().details?.reason], [422, 'leitura_inicial_menor_que_anterior']);
  });

  test('horas digitadas fora de ordem no mesmo dia: a parte da manhã entra depois da parte da tarde, sem se sobrepor', async () => {
    const x = await cenario();
    const g = await x.ok(x.req('POST', '/grupos-atividade', x.token, { nome_grupo: 'Preparo' }), 201);
    const tipo = await x.ok(x.req('POST', '/tipos-atividade', x.token, { nome: 'Gradagem', grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_maquina: true }), 201);
    const horas = (inicial, final) =>
      x.req('POST', '/processos-area/avulsos', x.token, { empresa_id: x.e1.id, area_id: x.area1.id, tipo_atividade_id: tipo.id, data: '2027-06-10', operation_id: opId(), maquinas: [{ bem_id: x.trator.id, leitura_inicial: String(inicial), leitura_final: String(final), confirmar_salto: true }] });
    const base = Number((await x.ok(x.req('GET', `/processos-area/opcoes/maquinas/${x.trator.id}/leitura?data=2027-06-10`, x.token))).leitura_inicial.leitura);
    await x.ok(horas(base + 5, base + 9), 201);
    await x.ok(horas(base, base + 5), 201);
    assert.equal((await horas(base + 3, base + 6)).statusCode, 422);
  });

  test('o uso acima do salto do tipo e o abastecimento parecido voltam para confirmar', async () => {
    const x = await cenario();
    await prisma().tipoPatrimonial.update({ where: { id: (await prisma().bemPatrimonial.findUnique({ where: { id: x.trator.id } })).tipo_id }, data: { salto_maximo_medidor: '50' } });
    assert.deepEqual(erro(await x.lancar({ medidor_leitura: '1700' })), [422, 'MEDIDOR_LEITURA_INVALIDA', 'medidor_leitura', 'salto_grande']);
    const a = await x.lancarOk({ medidor_leitura: '1700', confirmar_salto: true, quantidade: '40' });
    const parecido = await x.lancar({ medidor_leitura: '1700', quantidade: '41' });
    assert.deepEqual(erro(parecido).slice(0, 2), [422, 'ABASTECIMENTO_REPETIDO']);
    assert.ok(parecido.json().message.includes(a.numero), 'diz qual é o parecido');
    await x.lancarOk({ medidor_leitura: '1700', quantidade: '41', confirmar_repetido: true });
    await x.lancarOk({ medidor_leitura: '1700', quantidade: '10' });
    await x.conferir();
  });
});

describe('D-PROD-760 — corrigir no próprio registro', () => {
  test('mudar a quantidade: o mesmo id e número, o estoque confere, a versão antiga não aparece em lista, total nem consumo', async () => {
    const x = await cenario();
    const a = await x.lancarOk({ quantidade: '80', maquina_servico_id: x.ms.id, responsavel_id: x.joao.id });
    const b = await x.ok(x.corrigir(a, { quantidade: '60' }));
    assert.deepEqual([b.id, b.numero, b.quantidade, b.status, b.versao, b.responsavel.nome, b.atividade.servico_id], [a.id, a.numero, '60.0000', 'CONFIRMADO', a.versao + 1, 'João', x.servico.id]);
    assert.equal(await x.saldo(x.diesel), 90);
    // FIFO: 50 L do lote A e 10 L do lote B.
    assert.deepEqual(b.fatias.map((f) => [f.lote_id, f.quantidade]), [[x.lotes.dieselA.id, '50.0000'], [x.lotes.dieselB.id, '10.0000']]);
    const c = await x.ok(x.corrigir(b, { quantidade: '90', data_operacional: '2027-06-11' }));
    assert.equal(await x.saldo(x.diesel), 60);
    await x.conferir('depois de duas correções');

    const versoes = await prisma().abastecimentoBem.findMany({ where: { cliente_id: x.c, versao_de_id: a.id }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual([versoes.length, versoes.every((v) => v.status === 'CANCELADO' && v.movimentacao_estorno_id !== null)], [2, true]);
    const lista = await x.ok(A.lista(x.token, x.e1.id));
    assert.deepEqual([lista.total, lista.items.map((i) => [i.id, i.quantidade]), lista.totais.totais], [1, [[a.id, '90.0000']], [{ unidade: 'L', total: '90.0000' }]]);
    assert.equal((await x.ok(A.lista(x.token, x.e1.id, '&status=CANCELADO'))).total, 0, 'a versão antiga não é um cancelado à vista');
    for (const v of versoes) {
      assert.equal((await A.detalhe(x.token, v.id, x.e1.id)).statusCode, 404);
      assert.equal((await A.cancelar(x.token, v.id, { empresa_id: x.e1.id, versao: v.versao, operation_id: opId(), motivo: 'não existe' })).statusCode, 404);
    }
    const [ev] = await prisma().auditLog.findMany({ where: { cliente_id: x.c, acao: 'abastecimento_bem.corrigir' }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual([Number(ev.dados_anteriores.quantidade), Number(ev.dados_novos.quantidade)], [80, 60]);

    await x.ok(A.cancelar(x.token, a.id, { empresa_id: x.e1.id, versao: c.versao, operation_id: opId(), motivo: 'lançado errado' }));
    assert.equal(await x.saldo(x.diesel), 150);
    await x.conferir('cancelado depois de corrigido');
  });

  test('o que não mexe no estoque só atualiza a linha: nenhum movimento novo, mesmo com o produto inativo', async () => {
    const x = await cenario();
    const a = await x.lancarOk();
    const movimentos = await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } });
    await prisma().produto.update({ where: { id: x.diesel.id }, data: { ativo: false } });
    const b = await x.ok(x.corrigir(a, { responsavel_id: x.ana.id, area_id: x.area1.id, observacao: 'bomba nova', medidor_leitura: '1551' }));
    assert.deepEqual([b.responsavel.nome, b.area.id, b.setor.id, b.observacao, b.medidor.leitura, b.quantidade], ['Ana', x.area1.id, x.area1.setor_id, 'bomba nova', '1551.0000', '80.0000']);
    const c = await x.ok(x.corrigir(b, { responsavel_id: null, area_id: null, setor_id: null }));
    assert.deepEqual([c.responsavel, c.area, c.setor], [null, null, null]);
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c } }), movimentos);
    assert.equal(await prisma().abastecimentoBem.count({ where: { cliente_id: x.c } }), 1, 'sem versão guardada: a saída é a mesma');
    await x.conferir();
  });

  test('trocar a máquina, o produto e o depósito; faltar saldo recusa e nada muda; a versão velha dá conflito; repetir a correção não repete', async () => {
    const x = await cenario();
    const a = await x.lancarOk({ maquina_servico_id: x.ms.id });
    assert.deepEqual(erro(await x.corrigir(a, { quantidade: '170' })).slice(0, 2), [422, 'ESTOQUE_SALDO_INSUFICIENTE']);
    assert.deepEqual([await x.saldo(x.diesel), Number((await x.linha(a.id)).quantidade)], [70, 80], 'a transação inteira volta');
    const corpo = { empresa_id: x.e1.id, versao: a.versao, operation_id: opId(), bem_id: x.caminhonete.id, produto_id: x.gasolina.id, quantidade: '40', medidor_leitura: '35300' };
    const url = `/patrimonio-abastecimentos/${a.id}`;
    const b = await x.ok(x.req('PATCH', url, x.token, corpo));
    assert.deepEqual([b.bem.id, b.produto.id, b.tanque.id, b.atividade, await x.saldo(x.diesel), await x.saldo(x.gasolina)], [x.caminhonete.id, x.gasolina.id, x.caminhonete.tanques[0].id, null, 150, 260], 'a atividade era da outra máquina');
    const rep = await x.ok(x.req('PATCH', url, x.token, corpo));
    assert.deepEqual([rep.versao, await x.saldo(x.gasolina)], [b.versao, 260]);
    assert.deepEqual(erro(await x.corrigir(b, {})), [400, 'REQUEST_VALIDATION_FAILED', 'corpo', 'nada_a_corrigir']);
    assert.equal((await x.corrigir(a, { quantidade: '10' })).statusCode, 409, 'a versão que a tela leu já não é a de agora');
    await x.conferir();
  });

  test('vínculos (D-PROD-770): o corrigido aparece uma vez; a máquina de antes deixa de ser citada (D-PROD-772); responsável, setor e área mostram onde são usados', async () => {
    const x = await cenario();
    const a = await x.lancarOk({ responsavel_id: x.ana.id, area_id: x.area1.id });
    const b = await x.ok(x.corrigir(a, { quantidade: '60' }));
    const abastecimentos = async (entidade, id) => {
      const v = await x.ok(x.req('GET', `/vinculos/${entidade}/${id}`, x.token));
      const g = v.grupos.find((y) => y.chave === 'abastecimentos');
      return g ? [g.total, g.prende, g.itens.map((y) => [y.id, y.situacao, Number(y.quantidade)])] : null;
    };
    const agora = [[a.id, 'CONFIRMADO', 60]];
    assert.deepEqual(await abastecimentos('BemPatrimonial', x.trator.id), [1, true, agora]);
    assert.deepEqual(await abastecimentos('Fornecedor', x.ana.id), [1, true, agora]);
    assert.deepEqual(await abastecimentos('AreaPastagem', x.area1.id), [1, false, agora]);
    assert.deepEqual(await abastecimentos('Setor', x.area1.setor_id), [1, false, agora]);
    assert.equal((await x.req('DELETE', `/fornecedores/${x.ana.id}`, x.token)).statusCode, 409, 'quem abasteceu não some');

    await x.ok(x.corrigir(b, { bem_id: x.caminhonete.id, produto_id: x.gasolina.id, quantidade: '40', medidor_leitura: '35300' }));
    assert.deepEqual(await abastecimentos('BemPatrimonial', x.caminhonete.id), [1, true, [[a.id, 'CONFIRMADO', 40]]]);
    assert.equal(await abastecimentos('BemPatrimonial', x.trator.id), null, 'a versão guardada não prende mais a máquina que saiu');
  });

  test('com a atividade excluída, o abastecimento segue corrigível e pode ser cancelado, mesmo se ela já tinha sido concluída', async () => {
    const x = await cenario();
    const a = await x.lancarOk({ maquina_servico_id: x.ms.id });
    await x.ok(x.req('POST', '/processos-area/servicos-concluidos', x.token, { servico_id: x.servico.id, area_id: x.area1.id, tipo_atividade_id: x.tipo.id, data: '2027-06-14' }), 201);
    assert.equal((await x.req('DELETE', `/processos-area/avulsos/${x.servico.id}`, x.token)).statusCode, 204);
    const b = await x.ok(x.corrigir(a, { quantidade: '60' }));
    assert.deepEqual([b.quantidade, b.atividade, b.area.id], ['60.0000', null, x.area1.id]);
    assert.equal((await x.linha(a.id)).maquina_servico_id, x.ms.id, 'a ligação fica: se a atividade voltar da lixeira, volta com ela');
    // Sem atividade à vista, o setor e a área são livres de novo.
    const c = await x.ok(x.corrigir(b, { setor_id: null, area_id: null }));
    assert.deepEqual([c.setor, c.area], [null, null]);
    await x.ok(A.cancelar(x.token, a.id, { empresa_id: x.e1.id, versao: c.versao, operation_id: opId(), motivo: 'engano' }));
    // Ligar a uma atividade excluída segue recusado.
    const n = await x.lancarOk({ quantidade: '10' });
    assert.equal((await x.corrigir(n, { maquina_servico_id: x.ms.id })).statusCode, 422);
    await x.conferir();
  });

  test('não corrige: cancelado, posto externo, atividade concluída, e o registro de outra fazenda ou organização', async () => {
    const x = await cenario();
    const a = await x.lancarOk({ maquina_servico_id: x.ms.id });
    await x.ok(x.req('POST', '/processos-area/servicos-concluidos', x.token, { servico_id: x.servico.id, area_id: x.area1.id, tipo_atividade_id: x.tipo.id, data: '2027-06-12' }), 201);
    const recusa = await x.corrigir(a, { quantidade: '10' });
    assert.ok(recusa.statusCode >= 400 && recusa.statusCode < 500, recusa.body);
    const externo = await x.lancarOk({ origem: 'EXTERNO', custo_total: '100.00', data_operacional: '2027-06-13', medidor_leitura: '1600' });
    assert.equal(erro(await x.corrigir(externo, { quantidade: '10' }))[1], 'ABASTECIMENTO_CORRECAO_BLOQUEADA');
    const b = await x.lancarOk({ quantidade: '10', data_operacional: '2027-06-14', medidor_leitura: '1610' });
    const k = await x.ok(A.cancelar(x.token, b.id, { empresa_id: x.e1.id, versao: b.versao, operation_id: opId(), motivo: 'engano' }));
    assert.deepEqual(erro(await x.corrigir(k, { quantidade: '9' })).slice(1, 2), ['ABASTECIMENTO_STATUS_INVALIDO']);
    assert.equal((await x.req('PATCH', `/patrimonio-abastecimentos/${a.id}`, x.token, { empresa_id: x.e2.id, versao: a.versao, operation_id: opId(), quantidade: '10' })).statusCode, 404);
    const y = await montarAbastecimento(app);
    assert.equal((await x.req('PATCH', `/patrimonio-abastecimentos/${a.id}`, y.token, { empresa_id: y.e1.id, versao: a.versao, operation_id: opId(), quantidade: '10' })).statusCode, 404);
    await x.conferir();
  });
});

describe('D-PROD-760 — o mesmo registro no diário da máquina', () => {
  test('lançado no menu aparece no diário; lançado no diário aparece no menu; corrigir e excluir de um lado vale no outro', async () => {
    const x = await cenario();
    const doMenu = await x.lancarOk({ maquina_servico_id: x.ms.id, responsavel_id: x.joao.id });
    const doDiario = await x.ok(x.req('POST', DIARIO, x.token, {
      maquina_servico_id: x.ms.id, tipo: 'abastecimento', data: '2027-06-11', operador_id: x.ana.id, litros: '20', produto_id: x.diesel.id, local_estoque_id: x.local.id, leitura: '1560', operation_id: opId(),
    }), 201);
    const diario = () => x.ok(x.req('GET', `${DIARIO}?empresa_id=${x.e1.id}&servico_id=${x.servico.id}`, x.token));
    const menu = async () => (await x.ok(A.lista(x.token, x.e1.id))).items.map((i) => [i.id, i.quantidade]);
    assert.deepEqual((await diario()).map((d) => [d.id, d.litros, d.operador_nome]), [[doDiario.id, '20.0000', 'Ana'], [doMenu.id, '80.0000', 'João']]);
    assert.deepEqual(await menu(), [[doDiario.id, '20.0000'], [doMenu.id, '80.0000']]);
    assert.equal(await prisma().diarioMaquina.count({ where: { cliente_id: x.c } }), 0, 'uma linha só, no abastecimento');

    // A regra de sempre do estoque (D-PROD-314): a saída que tem outra depois só muda na ordem, da mais nova para a mais antiga.
    const ordem = await x.req('PATCH', `${DIARIO}/${doMenu.id}/corrigir`, x.token, { litros: '50', operation_id: opId() });
    assert.deepEqual([ordem.statusCode, ordem.json().code], [409, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR']);
    const obs = await x.ok(x.req('PATCH', `${DIARIO}/${doMenu.id}/corrigir`, x.token, { observacao: 'bomba 2', operation_id: opId() }));
    assert.deepEqual([obs.id, obs.litros, obs.observacao], [doMenu.id, '80.0000', 'bomba 2'], 'o que não mexe no estoque corrige sempre');
    const r = await x.ok(x.req('PATCH', `${DIARIO}/${doDiario.id}/corrigir`, x.token, { litros: '50', operation_id: opId() }));
    assert.deepEqual([r.id, r.litros], [doDiario.id, '50.0000']);
    assert.deepEqual(await menu(), [[doDiario.id, '50.0000'], [doMenu.id, '80.0000']]);
    assert.equal(await x.saldo(x.diesel), 20);

    await x.ok(x.req('DELETE', `${DIARIO}/${doDiario.id}`, x.token));
    assert.deepEqual((await diario()).map((d) => d.id), [doMenu.id]);
    assert.equal(await x.saldo(x.diesel), 70);
    await x.ok(A.cancelar(x.token, doMenu.id, { empresa_id: x.e1.id, versao: (await x.linha(doMenu.id)).versao, operation_id: opId(), motivo: 'engano' }));
    assert.equal(await x.saldo(x.diesel), 150);
    assert.deepEqual(await diario(), []);
    await x.conferir();
  });
});

describe('D-PROD-760 — permissões, opções e consumo', () => {
  test('quem só lança pelo mapa lança, vê e corrige sem os valores; quem não tem nada disso recebe 403', async () => {
    const x = await cenario();
    const conta = (acoes) => x.conta({ modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-lancar-atividade', visualizar: true, ...acoes }] });
    const doMapa = await conta({ novo: true, editar: true });
    const soVe = await conta({});
    const a = await x.lancarOk({ quantidade: '20' }, doMapa.token);
    const d = await x.ok(A.detalhe(doMapa.token, a.id, x.e1.id));
    const b = await x.ok(x.corrigir(a, { quantidade: '15' }, doMapa.token));
    for (const r of [a, d, b]) assert.doesNotMatch(JSON.stringify(r), /"(custo_total|custo_unitario|valor_total|valor_unitario)"/);
    assert.equal((await x.ok(A.detalhe(x.token, a.id, x.e1.id))).custo_total !== undefined, true);
    assert.equal((await x.lancar({ quantidade: '9' }, soVe.token)).statusCode, 403);
    assert.equal((await x.corrigir(b, { quantidade: '9' }, soVe.token)).statusCode, 403);
    assert.equal((await A.lista(doMapa.token, x.e1.id)).statusCode, 403, 'a lista de Abastecimentos é da tela dela');
    assert.equal((await x.corrigir(b, { quantidade: '9' }, x.operador.token)).statusCode, 403, 'em Abastecimentos, corrigir pede a ação de cancelar');
  });

  test('o formulário traz máquinas, responsáveis, atividades abertas, setores, áreas e os combustíveis com os depósitos que têm o produto', async () => {
    const x = await cenario();
    const o = await x.ok(A.opcoes(x.operador.token, 'formulario', `empresa_id=${x.e1.id}`));
    assert.deepEqual(o.maquinas.map((m) => m.id).sort(), [x.trator.id, x.caminhonete.id, x.gerador.id].sort());
    assert.deepEqual(o.responsaveis, [{ id: x.ana.id, nome: 'Ana' }, { id: x.joao.id, nome: 'João' }], 'só funcionário');
    assert.deepEqual(o.atividades.map((t) => [t.maquina_servico_id, t.bem_id, t.inicio, t.setor_id, t.area_id]), [[x.ms.id, x.trator.id, '2027-06-05', x.area1.setor_id, x.area1.id]]);
    assert.deepEqual([o.setores.map((s) => s.id), o.areas], [[x.area1.setor_id], [{ id: x.area1.id, nome: 'Retiro', setor_id: x.area1.setor_id }]], 'só desta fazenda');
    assert.deepEqual(o.combustiveis.map((p) => p.nome), ['Arla 32 (L)', 'Diesel S10 (L)', 'Diesel S10 granel (kg)', 'Etanol hidratado (L)', 'Gasolina comum (L)']);
    assert.deepEqual(o.combustiveis[1].depositos, [{ id: x.local.id, nome: x.local.nome, disponivel: '150.0000' }]);
    await x.lancarOk({ quantidade: '150' });
    const zerado = await x.ok(A.opcoes(x.operador.token, 'formulario', `empresa_id=${x.e1.id}`));
    assert.deepEqual(zerado.combustiveis[1].depositos, [{ id: x.local.id, nome: x.local.nome, disponivel: '0.0000' }], 'o depósito zerado continua na lista');

    const m = await x.ok(A.opcoes(x.operador.token, 'medidor', `empresa_id=${x.e1.id}&bem_id=${x.trator.id}`));
    assert.deepEqual(m, { bem_id: x.trator.id, tipo: 'HORIMETRO', unidade: 'h', leitura: '1550.5000', data: '2027-06-10' });
    assert.equal((await A.opcoes(x.operador.token, 'medidor', `empresa_id=${x.e2.id}&bem_id=${x.trator.id}`)).statusCode, 404);
    assert.equal((await A.opcoes(x.leitor.token, 'formulario', `empresa_id=${x.e1.id}`)).statusCode, 403);
    await x.ok(x.req('PATCH', `/processos-area/maquinas-servico/${x.ms.id}`, x.token, { ativo: false }));
    assert.deepEqual((await x.ok(A.opcoes(x.operador.token, 'formulario', `empresa_id=${x.e1.id}`))).atividades, [], 'a máquina que saiu não oferece a atividade');
  });

  test('sem tanque, o consumo entre dois tanques cheios sai pelo produto', async () => {
    const x = await cenario();
    await prisma().tanqueBem.updateMany({ where: { cliente_id: x.c, bem_id: x.trator.id }, data: { ativo: false } });
    await x.lancarOk({ quantidade: '20', tanque_cheio: true, medidor_leitura: '1550' });
    const b = await x.lancarOk({ quantidade: '40', tanque_cheio: true, medidor_leitura: '1560', data_operacional: '2027-06-12' });
    assert.deepEqual([b.tanque.id, b.consumo.situacao, Number(b.consumo.valor ?? b.consumo.consumo)], [null, 'CALCULADO', 4]);

    // Na fazenda inteira (relatórios), outra máquina sem tanque com o mesmo produto não entra na conta desta.
    const outra = { bem_id: x.caminhonete.id, produto_id: x.diesel.id, medidor_leitura: '35500', data_operacional: '2027-06-06', quantidade: '5', tanque_cheio: true };
    await prisma().tanqueBem.updateMany({ where: { cliente_id: x.c, bem_id: x.caminhonete.id }, data: { ativo: false } });
    await x.lancarOk(outra);
    const daFazenda = await intervalosDaFazenda(prisma(), x.c, x.e1.id, { ate: '2027-06-30', limite: 50 });
    const calculados = daFazenda.filter((i) => i.situacao === 'CALCULADO');
    assert.deepEqual(calculados.map((i) => [i.bem_id, i.tanque_id, i.produto_id, Number(i.valor)]), [[x.trator.id, null, x.diesel.id, 4]]);
  });
});
