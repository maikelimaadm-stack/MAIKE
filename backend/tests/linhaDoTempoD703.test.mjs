/**
 * D-PROD-703 — a linha do tempo de um registro: famílias ligadas, isolamento entre clientes e fazendas, permissão da tela,
 * valores só para acesso total, cursor assinado, registro excluído e retratos grandes. PostgreSQL real, dados sintéticos.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { montarTenant, acoes, docCom, linhaTela, opId } from './gestaoP3Cenario.mjs';
import { montarAbastecimento, corpoAbastecimento, acoesAbastecimento } from './patrimonioP1AbastecimentoCenario.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { ENTIDADES_DA_LINHA_DO_TEMPO } from '../src/modules/auditoria/linhaDoTempoEntidades.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
/** @type {any} */
let s;
/** @type {any} */
let A;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  A = acoes(app);
  s = await montarTenant(app);
});
after(async () => {
  await app.close();
  await encerrar();
});

const linhaReq = (token, entidade, id, empresaId, extra = '') => A.req('GET', `/registros-globais/${entidade}/${id}/linha-do-tempo?empresa_id=${empresaId}${extra}`, token);
const linha = async (token, entidade, id, empresaId, extra) => {
  const r = await linhaReq(token, entidade, id, empresaId, extra);
  assert.equal(r.statusCode, 200, r.body);
  return r.json();
};
/** Todas as páginas, conferindo que nada repete nem pula. */
const inteira = async (token, entidade, id, empresaId, limite) => {
  const itens = [];
  let cursor = null;
  do {
    const p = await linha(token, entidade, id, empresaId, `&limite=${limite}${cursor ? `&cursor=${cursor}` : ''}`);
    assert.ok(p.itens.length <= limite);
    itens.push(...p.itens);
    cursor = p.next_cursor;
  } while (cursor);
  assert.equal(new Set(itens.map((i) => i.id)).size, itens.length, 'sem repetir');
  return itens;
};
const quais = (itens) => [...new Set(itens.map((i) => `${i.entidade}:${i.acao}`))].sort();

/** Compra com estoque, corrigida (documento novo no lugar do antigo), com uma baixa do documento novo estornada. */
const compraCompleta = async () => {
  const comKg = (quantidade) => docCom(s.e1, s.local, [{ produto: s.e1.sal, quantidade, valor_unitario: '5.00' }]);
  const v0 = await A.criarConfirmar(s.token, comKg('100'));
  await A.ok(A.req('POST', `/operacoes-financeiras/${v0.id}/retificar`, s.token, { ...comKg('120'), versao: v0.versao, operation_id: opId(), motivo: 'quantidade errada na nota' }));
  const evento = await prisma().operacaoFinanceiraEvento.findFirst({ where: { cliente_id: s.c, operacao_id: v0.id } });
  const novaId = evento.operacao_nova_id;
  assert.ok(novaId, 'a correção da quantidade gera documento novo');
  const nova = await A.detalhe(s.token, novaId, s.e1.id);
  const liq = await A.liquidarReq(s.token, nova.titulos[0].id, s.e1.id);
  assert.ok(liq.statusCode < 300, liq.body);
  const baixa = await prisma().liquidacaoFinanceira.findFirst({ where: { cliente_id: s.c, titulo_id: nova.titulos[0].id } });
  const est = await A.estornarReq(s.token, baixa.id, s.e1.id);
  assert.ok(est.statusCode < 300, est.body);
  return { v0, novaId };
};

describe('linha do tempo', () => {
  test('compra: documento, retificação, estoque, parcela, baixa e estorno, do mais novo para o mais antigo, em páginas', async () => {
    const { v0, novaId } = await compraCompleta();
    const tudo = await linha(s.token, 'OperacaoFinanceira', v0.id, s.e1.id);
    assert.deepEqual([tudo.entidade, tudo.registro_id, tudo.empresa_id, tudo.valores_visiveis, tudo.next_cursor], ['OperacaoFinanceira', v0.id, s.e1.id, true, null]);
    const q = quais(tudo.itens);
    for (const esperado of ['OperacaoFinanceira:operacao_financeira.criar', 'OperacaoFinanceira:operacao_financeira.confirmar', 'TituloFinanceiro:parcela', 'LiquidacaoFinanceira:baixa', 'LiquidacaoFinanceiraEstorno:estorno_da_baixa']) {
      assert.ok(q.includes(esperado), `${esperado} em ${q.join(' | ')}`);
    }
    assert.ok(tudo.itens.some((i) => i.entidade === 'MovimentacaoEstoque' && i.tipo === 'fato' && i.depois.quantidade === 100), q.join(' | '));
    assert.ok(tudo.itens.some((i) => i.entidade === 'OperacaoFinanceiraEvento' && i.depois.motivo === 'quantidade errada na nota'));
    const instantes = tudo.itens.map((i) => i.em);
    assert.deepEqual(instantes, [...instantes].sort().reverse());
    assert.deepEqual(tudo.itens.find((i) => i.acao === 'operacao_financeira.criar').usuario.id, s.admId);
    assert.deepEqual((await linha(s.token, 'OperacaoFinanceira', novaId, s.e1.id)).itens.map((i) => i.id), tudo.itens.map((i) => i.id), 'pela retificação chega à mesma história');
    for (const limite of [1, 4, 7]) assert.deepEqual((await inteira(s.token, 'OperacaoFinanceira', v0.id, s.e1.id, limite)).map((i) => i.id), tudo.itens.map((i) => i.id), `de ${limite} em ${limite}`);
  });

  test('outra fazenda, outro cliente, entidade fora da lista e registro que não existe: o mesmo 404', async () => {
    const { v0 } = await compraCompleta();
    const outro = await montarTenant(app);
    const respostas = [
      await linhaReq(s.token, 'OperacaoFinanceira', v0.id, s.e2.id),
      await linhaReq(outro.token, 'OperacaoFinanceira', v0.id, outro.e1.id),
      await linhaReq(outro.token, 'OperacaoFinanceira', v0.id, s.e1.id),
      await linhaReq(s.token, 'OperacaoFinanceira', 'nao-existe', s.e1.id),
      await linhaReq(s.token, 'EntradaEstoque', v0.id, s.e1.id),
      await linhaReq(s.token, 'Usuario', s.admId, s.e1.id),
      await linhaReq(s.token, 'SessaoUsuario', s.admId, s.e1.id),
      await linhaReq(s.token, 'constructor', v0.id, s.e1.id),
    ];
    const corpos = respostas.map((r) => {
      assert.equal(r.statusCode, 404, r.body);
      return `${r.json().code}|${r.json().message}`;
    });
    assert.equal(new Set(corpos).size, 1);
    assert.equal((await linhaReq(null, 'OperacaoFinanceira', v0.id, s.e1.id)).statusCode, 401);
    for (const extra of ['&cliente_id=x', '&limite=0', '&limite=201', '&limite=abc']) assert.equal((await linhaReq(s.token, 'OperacaoFinanceira', v0.id, s.e1.id, extra)).statusCode, 400, extra);
    assert.equal((await A.req('GET', `/registros-globais/OperacaoFinanceira/${v0.id}/linha-do-tempo`, s.token)).statusCode, 400, 'a fazenda é obrigatória');
  });

  test('quem vê a tela vê o que aconteceu e o nome dos campos, nunca os valores; sem a tela, 403', async () => {
    const { v0 } = await compraCompleta();
    const leitor = await s.contaCom({});
    const r = await linha(leitor.token, 'OperacaoFinanceira', v0.id, s.e1.id);
    const completa = await linha(s.token, 'OperacaoFinanceira', v0.id, s.e1.id);
    assert.equal(r.valores_visiveis, false);
    assert.deepEqual(r.itens.map((i) => [i.id, i.acao, i.usuario?.id ?? null, i.campos_alterados]), completa.itens.map((i) => [i.id, i.acao, i.usuario?.id ?? null, i.campos_alterados]));
    for (const i of r.itens) assert.ok(!('antes' in i) && !('depois' in i));
    assert.doesNotMatch(JSON.stringify(r), /500\.00|quantidade errada|"quantidade"/);
    const semTela = await s.conta({ modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true }] });
    assert.equal((await linhaReq(semTela.token, 'OperacaoFinanceira', v0.id, s.e1.id)).statusCode, 403);
    assert.equal((await linhaReq(semTela.token, 'OperacaoFinanceira', 'nao-existe', s.e1.id)).statusCode, 403, 'sem a tela não descobre se existe');
    const semNada = await s.conta(null);
    assert.equal((await linhaReq(semNada.token, 'Produto', s.e1.sal.id, s.e1.id)).statusCode, 403);
    const isAdmin = await s.conta({ is_admin: true, permissoes_telas: [linhaTela({})] });
    assert.equal((await linha(isAdmin.token, 'OperacaoFinanceira', v0.id, s.e1.id)).valores_visiveis, true);
  });

  test('cursor: mexido, de outro registro, de outra fazenda ou de outro cliente é 400', async () => {
    const a = await compraCompleta();
    const b = await compraCompleta();
    const { next_cursor: cursor } = await linha(s.token, 'OperacaoFinanceira', a.v0.id, s.e1.id, '&limite=2');
    assert.ok(cursor);
    assert.doesNotMatch(Buffer.from(cursor, 'base64url').toString('latin1'), new RegExp(s.c));
    const outro = await montarTenant(app);
    const mexido = `${cursor.slice(0, 5)}${cursor[5] === 'A' ? 'B' : 'A'}${cursor.slice(6)}`;
    for (const r of [
      await linhaReq(s.token, 'OperacaoFinanceira', a.v0.id, s.e1.id, `&cursor=${mexido}`),
      await linhaReq(s.token, 'OperacaoFinanceira', b.v0.id, s.e1.id, `&cursor=${cursor}`),
      await linhaReq(s.token, 'OperacaoFinanceira', a.v0.id, s.e2.id, `&cursor=${cursor}`),
      await linhaReq(outro.token, 'OperacaoFinanceira', a.v0.id, s.e1.id, `&cursor=${cursor}`),
    ]) {
      assert.equal(r.statusCode, 400, r.body);
      assert.equal(r.json().field ?? r.json().details?.field, 'cursor');
    }
  });

  test('cadastro: a edição mostra só o que mudou; o excluído de vez continua legível só na fazenda dele', async () => {
    const p = await A.ok(A.req('POST', '/pontos-referencia', s.token, { empresa_id: s.e1.id, nome: 'COCHO VELHO', tipo: 'Cocho' }), 201);
    await A.ok(A.req('PATCH', `/pontos-referencia/${p.id}`, s.token, { nome: 'COCHO NOVO' }));
    const [edicao, criacao] = (await linha(s.token, 'PontoReferencia', p.id, s.e1.id)).itens;
    assert.deepEqual([edicao.acao, edicao.campos_alterados, edicao.antes, edicao.depois], ['update', ['nome'], { nome: 'COCHO VELHO' }, { nome: 'COCHO NOVO' }]);
    assert.deepEqual([criacao.acao, criacao.antes, criacao.depois.nome, criacao.campos_alterados], ['create', null, 'COCHO VELHO', null]);
    const del = await A.req('DELETE', `/pontos-referencia/${p.id}`, s.token);
    assert.ok(del.statusCode < 300, del.body);
    assert.deepEqual((await linha(s.token, 'PontoReferencia', p.id, s.e1.id)).itens.map((i) => i.acao), ['delete', 'update', 'create']);
    assert.equal((await linhaReq(s.token, 'PontoReferencia', p.id, s.e2.id)).statusCode, 404);
  });

  test('linha antiga: calcula os campos, passa pelo filtro de hoje, e o retrato grande sai sem os valores', async () => {
    const id = s.e1.milho.id;
    const base = { cliente_id: s.c, usuario_id: s.admId, acao: 'update', entidade: 'Produto', entidade_id: id, request_id: 'antiga' };
    const foto = (n) => `data:image/png;base64,${Buffer.alloc(n, 7).toString('base64')}`;
    await prisma().auditLog.create({ data: { ...base, dados_anteriores: { id, nome_produto: 'A', foto: foto(900), senhaAtual: 'segredo-antigo', igual: 1 }, dados_novos: { id, nome_produto: 'B', foto: foto(901), senhaAtual: 'segredo-novo', igual: 1 } } });
    const aleatorio = Array.from({ length: 12000 }, (_, i) => (i * 7919.123).toString(36)).join('');
    await prisma().auditLog.create({ data: { ...base, dados_anteriores: { id, texto: 'x' }, dados_novos: { id, texto: aleatorio } } });
    const { itens } = await linha(s.token, 'Produto', id, s.e1.id);
    const [grande, antiga] = itens;
    assert.deepEqual([grande.campos_alterados, grande.valores_omitidos, grande.antes, grande.depois], [['texto'], true, null, null]);
    assert.deepEqual(antiga.campos_alterados, ['foto', 'nome_produto', 'senhaAtual']);
    assert.equal(antiga.depois.nome_produto, 'B');
    assert.equal(antiga.depois.senhaAtual, '[removido]');
    assert.equal(antiga.depois.foto.bytes, 901);
    assert.doesNotMatch(JSON.stringify(itens), /segredo-|base64/);
  });

  test('a ação do assistente é marcada pelo request_id do cartão; a da administração não tem pessoa', async () => {
    const id = s.e1.racao.id;
    const base = { cliente_id: s.c, entidade: 'Produto', entidade_id: id, dados_novos: { id } };
    await prisma().auditLog.create({ data: { ...base, usuario_id: s.admId, acao: 'update', request_id: 'req-ia-1' } });
    await prisma().auditLog.create({ data: { cliente_id: s.c, usuario_id: s.admId, acao: 'assistente.cartao.confirmar', entidade: 'AssistenteCartao', entidade_id: 'op', request_id: 'req-ia-1' } });
    await prisma().auditLog.create({ data: { ...base, usuario_id: null, acao: 'administracao_maike.teste', request_id: 'req-2' } });
    const { itens } = await linha(s.token, 'Produto', id, s.e1.id);
    assert.deepEqual(itens.map((i) => [i.pelo_assistente, i.usuario?.id ?? null]), [[false, null], [true, s.admId]]);
  });

  test('abastecimento confirmado e cancelado: a baixa e o estorno do estoque entram como fatos', async () => {
    const x = await montarAbastecimento(app);
    const ab = acoesAbastecimento(app);
    const a = await ab.confirmarOk(x.token, corpoAbastecimento(x));
    const c = await ab.cancelar(x.token, a.id, { empresa_id: x.e1.id, operation_id: opId(), motivo: 'lançado no bem errado', versao: a.versao });
    assert.equal(c.statusCode, 200, c.body);
    const { itens } = await linha(x.token, 'AbastecimentoBem', a.id, x.e1.id);
    const q = quais(itens);
    assert.ok(q.includes('AbastecimentoBem:abastecimento_bem.confirmar') && q.includes('AbastecimentoBem:abastecimento_bem.cancelar'), q.join(' | '));
    assert.equal(itens.filter((i) => i.entidade === 'MovimentacaoEstoque' && i.tipo === 'fato').length, 2);
    assert.equal((await linha(x.leitor.token, 'AbastecimentoBem', a.id, x.e1.id)).valores_visiveis, false);
    assert.equal((await linhaReq(x.leitor.token, 'OperacaoFinanceira', a.id, x.e1.id)).statusCode, 403);
  });

  test('entrada, saída e ajuste do estoque: o documento, os movimentos e o motivo da exclusão', async () => {
    const motivo = async (url, nome) => (await A.ok(A.req('GET', url, s.token))).items.find((m) => !nome || m.nome === nome).id;
    const item = { produto_id: s.e2.milho.id, local_estoque_id: s.local2.id, unidade: 'KG' };
    const comum = { empresa_id: s.e2.id };
    const entrada = await A.ok(A.req('POST', '/estoque/entradas', s.token, { ...comum, operation_id: opId(), motivo_id: await motivo('/estoque/motivos-entrada', 'Doação'), data_entrada: '2027-06-01', itens: [{ ...item, quantidade: '100', custo_unitario: '2' }] }), 201);
    const saida = await A.ok(A.req('POST', '/estoque/saidas', s.token, { ...comum, operation_id: opId(), motivo_id: await motivo('/estoque/motivos-saida'), data_saida: '2027-06-02', itens: [{ ...item, quantidade: '10' }] }), 201);
    const ajuste = await A.ok(A.req('POST', '/estoque/ajustes', s.token, { ...comum, operation_id: opId(), itens: [{ ...item, quantidade_contada: '80' }] }), 201);
    for (const [entidade, d, acao] of [['EntradaEstoque', entrada, 'entrada_estoque.confirmar'], ['SaidaEstoque', saida, 'saida_estoque.confirmar'], ['AjusteEstoque', ajuste, 'ajuste_estoque.confirmar']]) {
      const id = d.id ?? d.entrada?.id ?? d.saida?.id ?? d.ajuste?.id;
      const { itens } = await linha(s.token, entidade, id, s.e2.id);
      assert.ok(quais(itens).includes(`${entidade}:${acao}`), quais(itens).join(' | '));
      assert.ok(itens.some((i) => i.entidade === 'MovimentacaoEstoque' && i.tipo === 'fato'), entidade);
      assert.equal((await linhaReq(s.token, entidade, id, s.e1.id)).statusCode, 404);
    }
    const ajusteId = ajuste.id ?? ajuste.ajuste?.id;
    const { versao } = await prisma().ajusteEstoque.findUnique({ where: { id: ajusteId } });
    await A.ok(A.req('POST', `/estoque/ajustes/${ajusteId}/excluir`, s.token, { ...comum, versao, motivo: 'contagem errada', operation_id: opId() }));
    const { itens } = await linha(s.token, 'AjusteEstoque', ajusteId, s.e2.id);
    assert.ok(itens.some((i) => i.entidade === 'AjusteEstoqueEvento' && i.depois.motivo === 'contagem errada'), quais(itens).join(' | '));
    assert.equal(itens.filter((i) => i.entidade === 'MovimentacaoEstoque' && i.tipo === 'fato').length, 2, 'a falta e o estorno');
  });

  test('rebanho: o movimento traz as cabeças de cada grupo; o grupo traz os movimentos; o excluído de vez segue legível', async () => {
    const setor = await prisma().setor.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_setor: 'LT', nome: 'SETOR LT' } });
    const pasto = (n) => prisma().areaPastagem.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: `LT-${n}`, nome: `PASTO LT ${n}`, tamanho_hectares: 10 } });
    const [a, b] = [await pasto(1), await pasto(2)];
    await A.ok(A.req('POST', '/lotes', s.token, { empresa_id: s.e1.id, nome: 'L1', quantidade_cabecas: 10, categoria: 'Vaca', sexo: 'Fêmea', setor_id: setor.id, area_destino_id: a.id, area_atual_id: a.id, data_entrada: '2026-10-25', tipo: 'Compra', status: 'Ativo', peso_medio_kg: 400 }), 201);
    const grupo = await prisma().posicaoRebanho.findFirst({ where: { cliente_id: s.c, area_id: a.id } });
    await A.ok(A.req('POST', '/rebanho/comandos/transferencia', s.token, { operation_id: opId(), empresa_id: s.e1.id, area_destino_id: b.id, data_movimentacao: '2026-11-01', itens: [{ posicao_id: grupo.id, quantidade: 4 }] }), 201);
    const evento = await prisma().eventoRebanho.findFirst({ where: { cliente_id: s.c, movimentacao_id: { not: null } }, orderBy: { createdAt: 'desc' } });
    const mov = await linha(s.token, 'MovimentacaoMapa', evento.movimentacao_id, s.e1.id);
    assert.deepEqual(mov.itens.filter((i) => i.entidade === 'PartidaRebanho').map((i) => i.depois.cabecas).sort((x, y) => x - y), [-4, 4]);
    assert.ok(quais(mov.itens).includes('MovimentacaoMapa:create') && quais(mov.itens).includes('EventoRebanho:create'));
    const doGrupo = await linha(s.token, 'PosicaoRebanho', grupo.id, s.e1.id);
    assert.deepEqual(doGrupo.itens.filter((i) => i.entidade === 'EventoRebanho').map((i) => i.depois.cabecas), [-4, 10]);
    assert.ok(doGrupo.itens.some((i) => i.entidade === 'PosicaoRebanho' && i.campos_alterados?.includes('quantidade_cabecas')));

    await A.ok(A.req('POST', `/movimentacoes-mapa/${evento.movimentacao_id}/exclusao`, s.token, { operation_id: opId(), motivo: 'lançado errado' }));
    assert.equal(await prisma().movimentacaoMapa.count({ where: { id: evento.movimentacao_id } }), 0);
    const depois = await linha(s.token, 'MovimentacaoMapa', evento.movimentacao_id, s.e1.id);
    assert.equal(depois.itens[0].acao, 'exclusao_definitiva');
    assert.equal((await linhaReq(s.token, 'MovimentacaoMapa', evento.movimentacao_id, s.e2.id)).statusCode, 404);
  });

  test('todas as entidades da lista: a consulta existe no banco (404 para id que não existe, nunca erro)', async () => {
    for (const entidade of Object.keys(ENTIDADES_DA_LINHA_DO_TEMPO)) assert.equal((await linhaReq(s.token, entidade, 'nao-existe', s.e1.id)).statusCode, 404, entidade);
  });

  test('só lê', async () => {
    const { v0 } = await compraCompleta();
    const antes = await prisma().auditLog.count();
    await linha(s.token, 'OperacaoFinanceira', v0.id, s.e1.id);
    assert.equal(await prisma().auditLog.count(), antes);
  });
});
