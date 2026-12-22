/**
 * D-PROD-702 — o diagnóstico de integridade depois de uso REAL: PostgreSQL de verdade e HTTP autenticado. Cada cenário é
 * lançado pelas rotas do sistema (só o cadastro básico entra direto no banco) e, a cada passo, o diagnóstico inteiro tem
 * de sair com ZERO achados e cobertura completa. Um achado aqui é regra errada ou defeito do sistema.
 *
 * O último bloco guarda os defeitos REAIS que o diagnóstico apontou no sistema e que foram corrigidos: cada um refaz o
 * caminho que deixava o achado e exige zero achados.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar, posicaoDaEntrada, criarCurvaGanhoDeTeste } from './helpers.mjs';
import { docCom, docSem, montarTenant, opId, prisma } from './gestaoP3Cenario.mjs';
import {
  DIA, compraComAjustes, doc, entrada, excluirLancamento, limpo, linhaEstoque, montarPecuaria, motivos, retificar, saida, usarApp,
} from './diagnosticoIntegridadeApoio.mjs';
import { acoesAbastecimento, corpoAbastecimento, montarAbastecimento } from './patrimonioP1AbastecimentoCenario.mjs';

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof usarApp>} */
let A;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  A = usarApp(app);
});
after(async () => {
  await app.close();
  await encerrar();
});

const semCampos = (o, campos) => Object.fromEntries(Object.entries(o).filter(([k]) => !campos.includes(k)));

describe('Estoque — documentos lançados, editados e excluídos pela tela', () => {
  test('compra com desconto, acréscimo e despesas; saída; ajuste; transferência; edição e exclusão de cada um', async () => {
    const s = await montarTenant(app);
    const m = await motivos(s);
    const e = s.e1;
    await limpo(s, 'só o cadastro');

    const compra = await entrada(s, m, e, [
      linhaEstoque(e.sal, s.local, 'KG', '100', { custo_unitario: '20', desconto: { tipo: 'PERCENTUAL', percentual: '10' } }),
      linhaEstoque(e.racao, s.local2, 'SACO', '12.5', { custo_unitario: '90', acrescimo: { tipo: 'VALOR', valor: '33.33' } }),
    ], { fornecedor_id: e.forn.id, documento_numero: 'NF-501' });
    await limpo(s, 'compra com desconto e acréscimo na linha');
    const outra = await entrada(s, m, e, [linhaEstoque(e.sal, s.local, 'KG', '37.123', { custo_unitario: '19.87654321' })], { fornecedor_id: e.forn.id, documento_numero: 'NF-502' });
    await limpo(s, 'segunda compra do mesmo produto');

    const perda = await saida(s, m, e, [linhaEstoque(e.sal, s.local, 'KG', '50.5'), linhaEstoque(e.racao, s.local2, 'SACO', '2')]);
    await limpo(s, 'saída de dois produtos');
    const comDespesa = await A.ok(A.req('POST', `/estoque/entradas/${compra.id}/despesas`, s.token, {
      empresa_id: e.id, versao: compra.versao, motivo: 'fatura do frete chegou', operation_id: opId(), despesas: [{ tipo: 'FRETE', valor: '380.01' }],
    }));
    await limpo(s, 'frete lançado depois da saída (o custo da saída é refeito)');

    const transferencia = await A.ok(A.req('POST', '/movimentacoes-estoque/comandos/transferencia-locais', s.token, {
      operation_id: opId(), empresa_id: e.id, produto_id: e.sal.id, local_origem_id: s.local.id, local_destino_id: s.local2.id, quantidade: 21,
    }), 201);
    await limpo(s, 'transferência entre depósitos');
    await A.ok(A.req('POST', `/movimentacoes-estoque/${transferencia.movimentacao_saida.id}/cancelar-transferencia`, s.token, { empresa_id: e.id, motivo: 'depósito errado', operation_id: opId() }));
    await limpo(s, 'transferência cancelada');
    await A.ok(A.req('POST', '/movimentacoes-estoque/comandos/transferencia-locais', s.token, {
      operation_id: opId(), empresa_id: e.id, produto_id: e.sal.id, local_origem_id: s.local.id, local_destino_id: s.local2.id, quantidade: 5.25,
    }), 201);

    const ajuste = await A.ok(A.req('POST', '/estoque/ajustes', s.token, { empresa_id: e.id, operation_id: opId(), itens: [
      { produto_id: e.sal.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade_contada: '70' },
      { produto_id: e.racao.id, local_estoque_id: s.local2.id, unidade: 'SACO', quantidade_contada: '11' },
    ] }), 201);
    await limpo(s, 'ajuste de inventário para baixo e para cima');
    await doc(s, 'ajustes', e, ajuste, 'excluir', { motivo: 'contagem errada' });
    await limpo(s, 'ajuste excluído');

    // Outro produto: só o último registro do depósito pode sair ou mudar (D-PROD-314).
    const milho = (custo) => [linhaEstoque(e.milho, s.local, 'KG', '137.123', { custo_unitario: custo })];
    const nota = await entrada(s, m, e, milho('1.98765432'), { fornecedor_id: e.forn.id, documento_numero: 'NF-503' });
    const editada = await doc(s, 'entradas', e, nota, 'editar', {
      motivo_id: m.compra, data_entrada: DIA, fornecedor_id: e.forn.id, documento_numero: 'NF-503', motivo_edicao: 'conferência da nota', itens: milho('1.85'),
    });
    await limpo(s, 'entrada editada');
    const engano = await saida(s, m, e, [linhaEstoque(e.milho, s.local, 'KG', '12.5')]);
    await doc(s, 'saidas', e, engano, 'excluir', { motivo: 'não foi perda' });
    await limpo(s, 'saída excluída');
    await doc(s, 'entradas', e, editada, 'excluir', { motivo: 'nota lançada errada' });
    await limpo(s, 'entrada excluída');
    assert.ok(perda.id && outra.id && comDespesa.id);
  });

  test('duas fazendas e dois clientes: o que uma lança não aparece na outra', async () => {
    const s = await montarTenant(app);
    const outro = await montarTenant(app);
    const m = await motivos(s);
    const mo = await motivos(outro);
    await entrada(s, m, s.e1, [linhaEstoque(s.e1.milho, s.local, 'KG', '1000', { custo_unitario: '1.1' })]);
    await entrada(s, m, s.e2, [linhaEstoque(s.e2.milho, s.local, 'KG', '900', { custo_unitario: '1.2' })]);
    await entrada(outro, mo, outro.e1, [linhaEstoque(outro.e1.milho, outro.local, 'KG', '800', { custo_unitario: '1.3' })]);
    await limpo(s, 'cliente com duas fazendas');
    await limpo(outro, 'outro cliente');
  });
});

describe('Financeiro — a Central com e sem estoque', () => {
  test('compra com desconto, acréscimo e frete; liquidação e estorno; retificação; cancelamento; exclusão; venda', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const frete = { tipo: 'FRETE', descricao: 'FRETE DA NOTA', valor: '600.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' };
    const itens = [
      { produto: e.sal, quantidade: '100', valor_unitario: '10', desconto: { tipo: 'PERCENTUAL', percentual: '10' } },
      { produto: e.milho, quantidade: '100', valor_unitario: '20', acrescimo: { tipo: 'VALOR', valor: '50.00' } },
    ];
    // 900 + 2.050 − 300 + 600 = 3.250.
    const compra = await A.criarConfirmar(s.token, compraComAjustes(e, s.local, itens, { valor_desconto: '300.00', despesas: [frete], total: '3250.00', documento_referencia: 'NF-610' }));
    assert.equal(compra.valor_total, '3250.00');
    await limpo(s, 'compra com desconto, acréscimo e frete na nota');

    await A.criarConfirmar(s.token, compraComAjustes(e, s.local2, [{ produto: e.racao, unidade: 'SACO', quantidade: '40', valor_unitario: '88.80' }], {
      documento_referencia: 'NF-611', despesas: [{ tipo: 'FRETE', valor: '150.00', criterio: 'VALOR', cobranca: 'FORA_DO_DOCUMENTO', fornecedor_id: e.prest.id, documento_numero: 'CTE-9' }],
    }));
    await limpo(s, 'compra com frete cobrado à parte');

    const conta = await A.criarConfirmar(s.token, docSem(e, { documento_referencia: 'REC-1', parcelas: [{ vencimento: '2027-07-10', valor: '200.00' }, { vencimento: '2027-08-10', valor: '300.00' }], condicao: 'PARCELADO' }));
    const pagamento = await A.ok(A.liquidarReq(s.token, conta.titulos[0].id, e.id, { valor: '120.50' }), 201);
    await limpo(s, 'conta sem produtos paga em parte');
    const liquidacao = await prisma().liquidacaoFinanceira.findFirst({ where: { cliente_id: s.c } });
    assert.ok(pagamento && liquidacao);
    await A.ok(A.estornarReq(s.token, liquidacao.id, e.id), 201);
    await limpo(s, 'pagamento estornado');

    const outra = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.milho, quantidade: '70', valor_unitario: '21' }], { documento_referencia: 'NF-612' }));
    const mesma = await retificar(s, outra, docCom(e, s.local, [{ produto: e.milho, quantidade: '70', valor_unitario: '21' }], { documento_referencia: 'NF-612', descricao: 'só a descrição' }));
    await limpo(s, 'retificação que não mexe no estoque');
    const corrigida = await retificar(s, mesma, docCom(e, s.local, [{ produto: e.milho, quantidade: '65', valor_unitario: '21' }], { documento_referencia: 'NF-612' }));
    await limpo(s, 'retificação que troca o documento (outra quantidade)');

    const venda = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '30', valor_unitario: '15.5' }], { direcao: 'RECEBER', documento_referencia: 'VD-1' }));
    await limpo(s, 'venda com baixa de estoque');
    await A.ok(A.cancelarReq(s.token, venda.id, e.id));
    await limpo(s, 'venda cancelada');
    await A.ok(A.cancelarReq(s.token, corrigida.id, e.id));
    await limpo(s, 'compra cancelada');
    const engano = await A.criarConfirmar(s.token, docCom(e, s.local2, [{ produto: e.sal, quantidade: '9', valor_unitario: '11' }], { documento_referencia: 'NF-613' }));
    await excluirLancamento(s, engano, e);
    await limpo(s, 'compra excluída');
  });

  test('o vínculo entre a entrada ou a saída e o lançamento: nasce junto, liga depois, só financeiro, retifica e desfaz', async () => {
    const s = await montarTenant(app);
    const m = await motivos(s);
    const e = s.e1;
    const financeiro = (d) => ({ financeiro: { documento: semCampos(d, ['empresa_id', 'direcao']) } });
    const junto = await entrada(s, m, e, [linhaEstoque(e.sal, s.local, 'KG', '30', { custo_unitario: '4' })], {
      fornecedor_id: e.forn.id, documento_numero: 'NF-700', ...financeiro(docCom(e, s.local, [{ produto: e.sal, quantidade: '30', valor_unitario: '4' }], { documento_referencia: 'NF-700' })),
    });
    assert.ok(junto.lancamento_gerado.id);
    await limpo(s, 'a entrada nasce com a conta a pagar');
    await saida(s, m, e, [linhaEstoque(e.sal, s.local, 'KG', '10')], {
      documento_numero: 'VD-70', ...financeiro(docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '9' }], { direcao: 'RECEBER' })),
    });
    await limpo(s, 'a saída nasce com a conta a receber');

    const soFinanceiro = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.milho, quantidade: '100', valor_unitario: '20' }], { documento_referencia: 'NF-701' }), { efeito_estoque: 'NENHUM' });
    await limpo(s, 'compra só no financeiro, sem mexer no estoque');
    const depois = await entrada(s, m, e, [linhaEstoque(e.milho, s.local, 'KG', '100', { custo_unitario: '20' })], { fornecedor_id: e.forn.id, documento_numero: 'NF-701' });
    await limpo(s, 'a mercadoria da mesma nota entra depois, ainda sem ligar');
    const ligado = await A.ok(A.req('POST', `/operacoes-financeiras/${soFinanceiro.id}/vincular-estoque`, s.token, { empresa_id: e.id, operation_id: opId(), versao: soFinanceiro.versao, vinculo_estoque_id: depois.id }));
    await limpo(s, 'a entrada é ligada ao lançamento');
    const atual = await A.detalhe(s.token, ligado.id ?? soFinanceiro.id, e.id);
    const novo = await retificar(s, atual, docCom(e, s.local, [{ produto: e.milho, quantidade: '100', valor_unitario: '20.5' }], { documento_referencia: 'NF-701' }));
    await limpo(s, 'o lançamento ligado é retificado e continua ligado');
    await A.ok(A.cancelarReq(s.token, novo.id, e.id));
    await limpo(s, 'o lançamento ligado é cancelado; a mercadoria fica');
  });
});

describe('Máquinas e atividades', () => {
  test('abastecimento, manutenção, atividade avulsa e diário da máquina: lançar, corrigir, cancelar e excluir', async () => {
    const s = await montarAbastecimento(app, { lotes: false });
    const m = await motivos(s);
    const e = s.e1;
    const acoesTanque = acoesAbastecimento(app);
    const novoProduto = (nome, unidade) => prisma().produto.create({ data: { cliente_id: s.c, empresa_id: e.id, numero_produto: `DG-${randomUUID().slice(0, 6)}`, nome_produto: nome, unidade_principal_estoque: unidade } });
    const filtro = await novoProduto('Filtro de óleo', 'UN');
    const ureia = await novoProduto('Ureia', 'KG');
    await entrada(s, m, e, [
      linhaEstoque(s.diesel, s.local, 'L', '1000', { custo_unitario: '6.123' }), linhaEstoque(filtro, s.local, 'UN', '10', { custo_unitario: '50' }), linhaEstoque(ureia, s.local, 'KG', '500', { custo_unitario: '2.35' }),
    ]);
    const abastecimento = await acoesTanque.confirmarOk(s.token, corpoAbastecimento(s));
    await acoesTanque.confirmarOk(s.token, corpoAbastecimento(s, { data_operacional: '2027-06-12', quantidade: '61.5', medidor_leitura: '1561' }));
    await limpo(s, 'dois abastecimentos');
    const ultimo = await acoesTanque.confirmarOk(s.token, corpoAbastecimento(s, { data_operacional: '2027-06-13', quantidade: '20', medidor_leitura: '1570' }));
    await A.ok(acoesTanque.cancelar(s.token, ultimo.id, { empresa_id: e.id, versao: ultimo.versao, operation_id: opId(), motivo: 'bomba errada' }));
    await limpo(s, 'abastecimento cancelado');
    assert.ok(abastecimento.id);

    const peca = (quantidade) => [{ produto_id: filtro.id, local_estoque_id: s.local.id, quantidade, unidade: 'UN' }];
    const corpoManutencao = { empresa_id: e.id, bem_id: s.trator.id, tipo: 'CORRETIVA', descricao: 'Troca do filtro', data: '2027-06-13', operation_id: opId(), valor_mao_de_obra: '150.50', itens: peca('2') };
    const manutencao = await A.ok(A.req('POST', '/manutencoes-bem', s.token, corpoManutencao), 201);
    await limpo(s, 'manutenção com peças');
    await A.ok(A.req('PATCH', `/manutencoes-bem/${manutencao.id}`, s.token, { operation_id: opId(), itens: peca('3') }));
    await limpo(s, 'peças corrigidas');
    const engano = await A.ok(A.req('POST', '/manutencoes-bem', s.token, { ...corpoManutencao, descricao: 'Lançada por engano', operation_id: opId(), itens: peca('1') }), 201);
    await A.ok(A.req('DELETE', `/manutencoes-bem/${engano.id}`, s.token));
    await limpo(s, 'manutenção excluída');

    const grupo = await A.ok(A.req('POST', '/grupos-atividade', s.token, { nome_grupo: 'Trato do pasto' }), 201);
    const tipo = await A.ok(A.req('POST', '/tipos-atividade', s.token, { nome: 'Adubação', grupo_atividade_id: grupo.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true }), 201);
    const adubo = (quantidade) => [{ produto_id: ureia.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade }];
    const avulso = (extra) => A.ok(A.req('POST', '/processos-area/avulsos', s.token, { empresa_id: e.id, area_id: s.area1.id, tipo_atividade_id: tipo.id, data: '2027-06-01', quantidade: 5, ...extra }), 201);
    const servico = await avulso({ operation_id: opId(), produtos: adubo('40') });
    await limpo(s, 'atividade avulsa com produto');
    await A.ok(A.req('PATCH', `/processos-area/avulsos/${servico.id}`, s.token, { data: '2027-06-02', operation_id: opId(), produtos: adubo('30') }));
    await limpo(s, 'atividade corrigida');
    const errado = await avulso({ data: '2027-06-03', quantidade: 2, operation_id: opId(), produtos: adubo('11') });
    assert.ok([200, 204].includes((await A.req('DELETE', `/processos-area/avulsos/${errado.id}`, s.token)).statusCode));
    await limpo(s, 'atividade excluída');

    const pessoa = await prisma().fornecedor.create({ data: { cliente_id: s.c, empresa_id: e.id, numero_cadastro: `OP-${randomUUID().slice(0, 6)}`, tipo_pessoa: 'Física', nome: 'Operador', tipos: ['funcionario'], funcionario_tipo: 'MENSALISTA' } });
    const maquina = await A.ok(A.req('POST', '/processos-area/maquinas-servico', s.token, {
      servico_id: servico.id, area_id: s.area1.id, tipo_atividade_id: tipo.id, bem_id: s.trator.id, operador_id: pessoa.id, operador_nome: 'Operador',
    }), 201);
    await limpo(s, 'máquina no serviço');
    const diario = (tipoRegistro, extra) => A.ok(A.req('POST', '/processos-area/diario-maquina', s.token, { maquina_servico_id: maquina.id, tipo: tipoRegistro, data: DIA, operador_id: pessoa.id, operation_id: opId(), ...extra }), 201);
    const insumos = await diario('insumos', { volume_l: '400', local_estoque_id: s.local.id, produtos: [{ produto_id: ureia.id, quantidade: '25', unidade: 'KG' }] });
    await diario('abastecimento', { litros: '33', produto_id: s.diesel.id, local_estoque_id: s.local.id });
    await limpo(s, 'diário com insumos e abastecimento');
    await A.ok(A.req('PATCH', `/processos-area/diario-maquina/${insumos.id}/corrigir`, s.token, { operation_id: opId(), produtos: [{ produto_id: ureia.id, quantidade: '27', unidade: 'KG' }] }));
    await limpo(s, 'insumos do diário corrigidos');
    assert.ok([200, 204].includes((await A.req('DELETE', `/processos-area/diario-maquina/${insumos.id}`, s.token)).statusCode));
    await limpo(s, 'registro do diário excluído');
  });
});

describe('Pecuária e cocho', () => {
  test('compra de animais com conta a pagar, transferência, nascimento, morte, cancelamento e exclusão', async () => {
    const s = await montarPecuaria();
    const lote = await s.comprar({ pagamento: { forma: 'a_prazo', natureza_id: s.e1.desp.id, vencimentos: [{ data: '2027-07-10', valor: 61000 }, { data: '2027-08-10', valor: 61000 }] } });
    assert.ok(lote.operacao_financeira_id);
    await limpo(s, 'entrada de animais com conta a pagar');
    const vacas = await s.comprar({ data_entrada: '2027-05-11', linhas: [{ categoria: 'Vaca + 36 meses', sexo: 'Fêmea', cabecas: 20, peso_medio_kg: 450 }], preco_forma: null, preco_valor: null, valor_frete: null });
    await limpo(s, 'segunda entrada, sem preço');

    const grupo = await posicaoDaEntrada(s.c, lote.id, s.pastoA.id);
    const t = await s.transferir(grupo, 15, '2027-05-20');
    await limpo(s, 'transferência entre pastos');
    await s.mapa('manejo-rebanho', 'Nascimento', s.pastoA, '2027-05-21', { linhas: [{ sexo: 'Macho', categoria_mae: 'Vaca + 36 meses', quantidade: 4, peso_medio_kg: 35 }] });
    await limpo(s, 'nascimento');
    const matriz = await posicaoDaEntrada(s.c, vacas.id, s.pastoA.id);
    const morte = await s.mapa('baixa-rebanho', 'Morte', s.pastoA, '2027-05-25', { lotes_selecionados: [matriz.id], linhas: [{ categoria: matriz.categoria, quantidade: 1, causa_morte: 'Doença' }] });
    await limpo(s, 'morte');

    await A.ok(s.desfazer(morte.movimentacao, 'exclusao'));
    await limpo(s, 'morte excluída de vez (o número dela fica explicado pela auditoria)');
    const cancelada = await s.desfazer(t.movimentacao, 'cancelamento');
    assert.ok([200, 201].includes(cancelada.statusCode), cancelada.body);
    await limpo(s, 'transferência cancelada');
  });

  test('entrada de animais excluída depois de cancelar a conta', async () => {
    const s = await montarPecuaria();
    const lote = await s.comprar({ pagamento: { forma: 'a_vista', natureza_id: s.e1.desp.id } });
    await A.ok(A.cancelarReq(s.token, lote.operacao_financeira_id, s.e1.id));
    await limpo(s, 'a conta da compra foi cancelada');
    const r = await A.req('DELETE', `/lotes/${lote.id}`, s.token);
    assert.ok([200, 204].includes(r.statusCode), r.body);
    await limpo(s, 'a entrada foi excluída');
  });

  test('apagar a tarefa leva o histórico dela junto, e o número dele fica explicado', async () => {
    const s = await montarPecuaria();
    const tarefa = await A.ok(A.req('POST', '/lancamentos-tarefa', s.token, { empresa_id: s.e1.id, titulo: 'Conferir a cerca' }), 201);
    const linha = await A.ok(A.req('POST', '/historicos-lancamento-tarefa', s.token, {
      empresa_id: s.e1.id, tarefa_id: tarefa.id, titulo_tarefa: tarefa.titulo, evento: 'Criação', data_evento: `${DIA}T12:00:00.000Z`, status: tarefa.status,
    }), 201);
    await limpo(s, 'tarefa com histórico');
    assert.equal(await prisma().registroGlobal.count({ where: { cliente_id: s.c, registro_id: { in: [tarefa.id, linha.id] } } }), 2, 'os dois têm número global');
    const r = await A.req('DELETE', `/lancamentos-tarefa/${tarefa.id}`, s.token);
    assert.ok([200, 204].includes(r.statusCode), r.body);
    assert.equal(await prisma().historicoLancamentoTarefa.count({ where: { cliente_id: s.c } }), 0);
    await limpo(s, 'tarefa apagada');
  });

  test('cocho: baixa do depósito e lançamento com os grupos do pasto, dois ciclos e o cancelamento do último', async () => {
    const s = await montarPecuaria();
    const m = await motivos(s);
    const e = s.e1;
    await entrada(s, m, e, [linhaEstoque(e.sal, s.local, 'KG', '1000', { custo_unitario: '2.17' })]);
    const lote = await s.comprar();
    const grupo = await posicaoDaEntrada(s.c, lote.id, s.pastoA.id);
    const lancar = (kg, data, anterior = null) => lancarCocho(s, grupo, { kg, data, anterior });
    const primeiro = await lancar(300, '2027-06-01');
    await limpo(s, 'primeiro lançamento no cocho');
    const segundo = await lancar(275, '2027-06-08', primeiro);
    await limpo(s, 'segundo lançamento, que fecha o primeiro');
    const r = await A.req('POST', `/suplementacao-eventos/${segundo.id}/cancelamento`, s.token, { empresa_id: e.id, operation_id: opId(), motivo: 'lançado errado' });
    assert.ok([200, 201].includes(r.statusCode), r.body);
    await limpo(s, 'segundo lançamento cancelado');
  });
});

/** Baixa do depósito e lançamento no cocho com a mesma chave, como o formulário faz. */
async function lancarCocho(s, grupo, { kg, data, anterior = null, sobra = { sobra_kg: 0 } }) {
  const e = s.e1;
  const chave = opId();
  const { movimentacao } = await A.ok(A.req('POST', '/movimentacoes-estoque/comandos/saida-suplementacao', s.token, {
    operation_id: chave, empresa_id: e.id, produto_id: e.sal.id, local_origem_id: s.local.id, quantidade: kg, ponto_suplementacao_id: s.cocho.id, data_movimentacao: data,
  }), 201);
  const nulos = { dias_periodo: null, dias_ativos_periodo: null, animal_dias_periodo: null, consumo_unitario_dia: null, consumo_por_cabeca_dia_kg: null, consumo_total_lote_periodo_kg: null };
  const corpo = await A.ok(A.req('POST', '/suplementacao-eventos/comandos/lancamento-com-lotes', s.token, {
    operation_id: chave,
    evento: {
      empresa_id: e.id, ponto_suplementacao_id: s.cocho.id, ponto_nome: 'COCHO 1', area_id: s.pastoA.id, area_ids: [s.pastoA.id], data_lancamento: data, produto: e.sal.nome_produto, produto_id: e.sal.id,
      quantidade_total_kg: kg, dias_periodo: null, consumo_diario_grupo_kg: null, total_cabecas_afetadas: 40, movimentacao_estoque_id: movimentacao.id, custo_unitario_kg: Number(movimentacao.valor_unitario), ...sobra,
    },
    lotes: [{ empresa_id: e.id, posicao_id: grupo.id, lote_id: null, lote_nome: grupo.nome, data_lancamento: data, percentual_consumo_lote: 1, fator_consumo: 1, ...nulos }],
    evento_anterior_id: anterior?.id ?? null,
  }), 201);
  return corpo.evento;
}

/** Defeitos REAIS que o diagnóstico apontou no sistema, já corrigidos: o mesmo caminho agora sai limpo. */
describe('Defeitos que o diagnóstico apontou, corrigidos', () => {
  /** O cocho com a baixa de 275 kg que devolveu 30 kg de sobra ao depósito. @param {any} s */
  const cochoComDevolucao = async (s) => {
    const m = await motivos(s);
    await entrada(s, m, s.e1, [linhaEstoque(s.e1.sal, s.local, 'KG', '1000', { custo_unitario: '2' })]);
    const lote = await s.comprar();
    const grupo = await posicaoDaEntrada(s.c, lote.id, s.pastoA.id);
    const primeiro = await lancarCocho(s, grupo, { kg: 300, data: '2027-06-01' });
    // Outra compra, mais cara, entre os dois: a baixa e a devolução ficam com o custo médio novo.
    await entrada(s, m, s.e1, [linhaEstoque(s.e1.sal, s.local, 'KG', '100', { custo_unitario: '3.1' })]);
    const segundo = await lancarCocho(s, grupo, { kg: 275, data: '2027-06-08', anterior: primeiro, sobra: { sobra_medida_kg: 40, sobra_devolvida_estoque_kg: 30, sobra_kg: 10 } });
    await limpo(s, 'com a devolução');
    return segundo;
  };
  test('cancelar o lançamento do cocho que devolveu sobra ao depósito numera os dois estornos na ordem do efeito', async () => {
    const s = await montarPecuaria();
    const segundo = await cochoComDevolucao(s);
    const r = await A.req('POST', `/suplementacao-eventos/${segundo.id}/cancelamento`, s.token, { empresa_id: s.e1.id, operation_id: opId(), motivo: 'lançado errado' });
    assert.ok([200, 201].includes(r.statusCode), r.body);
    const estornos = await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: s.c, movimento_pai_id: { not: null } }, select: { tipo_detalhado: true, numero_movimentacao: true, saldo_antes: true, saldo_depois: true } });
    assert.equal(estornos.length, 2);
    const devolucao = estornos.find((x) => x.tipo_detalhado === 'estorno_devolucao_suplementacao');
    const baixa = estornos.find((x) => x !== devolucao);
    assert.equal(Number(devolucao.saldo_depois), Number(baixa.saldo_antes), 'o efeito da devolução veio antes');
    assert.ok(Number(devolucao.numero_movimentacao) < Number(baixa.numero_movimentacao), 'e o número dela é menor');
    await limpo(s, 'lançamento cancelado');
  });

  /** Produto com lote no depósito 1 e no 2, e a transferência do 2 para o 1 cancelada. @param {string[][]} saldos quantidade e custo */
  const cancelarTransferenciaDeLote = async (saldos, quantidade) => {
    const s = await montarTenant(app);
    const m = await motivos(s);
    const e = s.e1;
    await A.ok(A.req('PATCH', `/produtos/${e.milho.id}`, s.token, { controla_lote: true }));
    await entrada(s, m, e, saldos.map(([q, custo], i) => linhaEstoque(e.milho, [s.local, s.local2][i], 'KG', q, { custo_unitario: custo, lote_fabricante: 'L1' })));
    const t = await A.ok(A.req('POST', '/movimentacoes-estoque/comandos/transferencia-locais', s.token, {
      operation_id: opId(), empresa_id: e.id, produto_id: e.milho.id, local_origem_id: s.local2.id, local_destino_id: s.local.id, quantidade,
    }), 201);
    await limpo(s, 'transferência');
    await A.ok(A.req('POST', `/movimentacoes-estoque/${t.movimentacao_saida.id}/cancelar-transferencia`, s.token, { empresa_id: e.id, motivo: 'depósito errado', operation_id: opId() }));
    await limpo(s, 'transferência cancelada');
    return prisma().movimentacaoEstoque.findFirst({ where: { cliente_id: s.c, tipo_detalhado: 'estorno_transferencia_recebida' } });
  };
  test('transferência de lote com custo de mais de 4 casas: a camada do destino refeita tem o custo inteiro (D-PROD-704)', async () => {
    // O médio do depósito antes do estorno é 11,6339 com o custo inteiro e 11,6338 com o de 4 casas.
    const estorno = await cancelarTransferenciaDeLote([['150.6801', '9.77000878'], ['467.0001', '12.294723']], 424.97);
    assert.equal(estorno.custo_medio_antes.toFixed(4), '11.6339');
  });

  test('transferência de lote cancelada: o médio depois é refeito com a conta do motor, até na 4ª casa (D-PROD-704)', async () => {
    const estorno = await cancelarTransferenciaDeLote([['0.5', '3.00022'], ['10', '22.16287']], 4.543);
    assert.equal(estorno.custo_medio_depois.toFixed(4), '3.0003');
  });

  test('excluir de vez um nascimento exclui junto a origem dos filhotes, com auditoria', async () => {
    const s = await montarPecuaria();
    await s.comprar({ linhas: [{ categoria: 'Vaca + 36 meses', sexo: 'Fêmea', cabecas: 20, peso_medio_kg: 450 }] });
    const nascer = (dia, quantidade) => s.mapa('manejo-rebanho', 'Nascimento', s.pastoA, dia, { linhas: [{ sexo: 'Macho', categoria_mae: 'Vaca + 36 meses', quantidade, peso_medio_kg: 35 }] });
    const fica = await nascer('2027-05-20', 2);
    const sai = await nascer('2027-05-21', 4);
    await limpo(s, 'com os dois nascimentos');
    const evento = (n) => n.movimentacao.efeito_servidor.evento_id;
    const origem = (eventoId) => prisma().entradaAnimais.findFirst({ where: { cliente_id: s.c, tipo: 'NASCIMENTO', nascimento_evento_id: eventoId } });
    const antes = await origem(evento(sai));
    assert.equal(antes.excluido_em, null);
    // A consulta de elegibilidade ensaia e desfaz: não marca nada.
    assert.equal((await A.ok(A.req('GET', `/movimentacoes-mapa/${sai.movimentacao.id}/elegibilidade-exclusao`, s.token))).elegivel, true);
    assert.equal((await origem(evento(sai))).excluido_em, null);

    await A.ok(s.desfazer(sai.movimentacao, 'exclusao'));
    const depois = await prisma().entradaAnimais.findUnique({ where: { id: antes.id } });
    assert.ok(depois.excluido_em, 'a origem do nascimento apagado sai do cadastro (a linha fica para a auditoria)');
    assert.ok(depois.excluido_por_usuario_id);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: s.c, entidade: 'Lote', entidade_id: antes.id, acao: 'exclusao_logica' } }), 1);
    assert.equal((await origem(evento(fica))).excluido_em, null, 'a do outro nascimento fica');
    await limpo(s, 'nascimento excluído');
  });

  test('retificar a conta da compra de animais por substituição leva a entrada para a conta nova', async () => {
    const s = await montarPecuaria();
    const e = s.e1;
    const lote = await s.comprar({ pagamento: { forma: 'a_vista', natureza_id: e.desp.id } });
    const conta = await A.detalhe(s.token, lote.operacao_financeira_id, e.id);
    const nova = await retificar(s, conta, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '3' }], { documento_referencia: 'NF-900' }));
    assert.notEqual(nova.id, conta.id, 'a conta foi substituída por outra');
    assert.equal((await prisma().entradaAnimais.findUnique({ where: { id: lote.id } })).operacao_financeira_id, nova.id);
    await limpo(s, 'conta retificada');
  });

  test('a categoria de manejo com animais não é excluída; a sem uso sai', async () => {
    const s = await montarPecuaria();
    const curva = await criarCurvaGanhoDeTeste(prisma(), { clienteId: s.c, empresaId: s.e1.id });
    const nova = (nome) => prisma().categoriaManejo.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, nome, curva_ganho_id: curva.id } });
    const [categoria, livre] = [await nova('RECRIA'), await nova('SEM USO')];
    await s.comprar({ linhas: [{ categoria: 'Garrote 13 a 24 meses', sexo: 'Macho', categoria_manejo_id: categoria.id, categoria_manejo_nome: 'RECRIA', cabecas: 10, peso_medio_kg: 300 }] });
    await limpo(s, 'com a categoria');
    const r = await A.req('DELETE', `/categorias-manejo/${categoria.id}`, s.token);
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'CATEGORIA_DELETE_BLOCKED');
    assert.ok(await prisma().categoriaManejo.findUnique({ where: { id: categoria.id } }), 'nada foi apagado');
    const sem = await A.req('DELETE', `/categorias-manejo/${livre.id}`, s.token);
    assert.ok([200, 204].includes(sem.statusCode), sem.body);
    await limpo(s, 'categoria em uso mantida');
  });
});
