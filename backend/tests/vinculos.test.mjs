/**
 * D-PROD-740 — a janela Vínculos por HTTP, contra PostgreSQL real.
 *
 *  VI1 a janela e a exclusão dizem a mesma coisa: se mostra que prende, o DELETE recusa com 409; se não mostra, exclui.
 *  VI2 os casos que hoje excluíam em uso (marca, categoria, unidade) e os que recusavam sem explicação.
 *  VI3 lançamentos: o motivo da recusa e o registro que prende, sem gravar nada na consulta.
 *  VI4 permissão: sem ver a tela, 403; sem ver o módulo do vínculo, só a quantidade; outra organização, 404.
 *  VI5 lista grande vem em páginas, sem repetir nem pular.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, criarEmpresaNoLedger, limparBanco, encerrar, autenticarNoApp, pastoDeTeste, criarCurvaGanhoDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { ENTIDADES_COM_VINCULOS } from '../src/modules/vinculos/vinculosTipos.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
});
after(async () => {
  await limparBanco();
  await app.close();
  await encerrar();
});

const req = (metodo, url, token, payload) => app.inject({ method: metodo, url, headers: { authorization: `Bearer ${token}` }, ...(payload !== undefined ? { payload } : {}) });
const ok = async (pedido, status = 200) => {
  const r = await pedido;
  assert.equal(r.statusCode, status, r.body);
  return r.body ? r.json() : null;
};
const recusa = async (pedido, status, code) => {
  const r = await pedido;
  assert.deepEqual([r.statusCode, r.json().code], [status, code], r.body);
  return r.json();
};
const op = () => `op-${randomUUID()}`;
const hoje = () => new Date().toISOString().slice(0, 10);
const naLinha = (tela_id, modulo_id) => ({ modulo_id, tela_id, visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false });

let seq = 0;
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const { token } = (await autenticarNoApp(app, adm.credenciais)).corpo;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const daFazenda = { cliente_id: c, empresa_id: e.id };
  const n = () => String((seq += 1) + 1000);
  const x = {
    c, e, token, adm, daFazenda, n,
    produto: (nome, extra = {}) => prisma().produto.create({ data: { ...daFazenda, numero_produto: n(), nome_produto: nome, unidade_principal_estoque: 'KG', ...extra } }),
    local: (nome) => prisma().localEstoque.create({ data: { cliente_id: c, numero_local: n(), nome } }),
    vinculos: (entidade, id, filtro = '', tok = token) => req('GET', `/vinculos/${entidade}/${id}${filtro}`, tok),
    colega: async (...telas) => {
      const { senha_hash } = await prisma().usuario.findUnique({ where: { id: adm.usuario.id } });
      const login = `op-${randomUUID().slice(0, 8)}`;
      await prisma().usuario.create({ data: { cliente_id: c, nome: 'Op', login, senha_hash, papel_tenant: 'usuario' } });
      await prisma().permissao.create({ data: { cliente_id: c, user_email: login, user_nome: 'Op', modulos_permitidos: [...new Set(telas.map(([m]) => m))], permissoes_telas: telas.map(([m, t]) => naLinha(t, m)) } });
      return (await autenticarNoApp(app, { login, senha: adm.credenciais.senha })).corpo.token;
    },
  };
  x.entrar = async (produto, local, quantidade, extra = {}) => {
    const compra = (await ok(req('GET', '/estoque/motivos-entrada', token))).items.find((m) => m.nome === 'Compra').id;
    return ok(req('POST', '/estoque/entradas', token, { empresa_id: e.id, operation_id: op(), motivo_id: compra, data_entrada: hoje(), itens: [{ produto_id: produto.id, local_estoque_id: local.id, unidade: 'KG', quantidade, custo_unitario: '2' }], ...extra }), 201);
  };
  x.sair = async (produto, local, quantidade) => {
    const perda = (await ok(req('GET', '/estoque/motivos-saida', token))).items.find((m) => m.nome === 'Perda').id;
    return ok(req('POST', '/estoque/saidas', token, { empresa_id: e.id, operation_id: op(), motivo_id: perda, data_saida: hoje(), itens: [{ produto_id: produto.id, local_estoque_id: local.id, unidade: 'KG', quantidade }] }), 201);
  };
  return x;
};
const resumo = (v) => v.grupos.map((g) => [g.chave, g.total, g.prende]);

describe('VI1/VI2 cadastros: a janela e a exclusão dizem o mesmo', () => {
  test('produto livre: sem vínculo e exclui; com movimento: mostra e recusa com o código de sempre', async () => {
    const x = await cenario();
    const livre = await x.produto('LIVRE');
    const v = await ok(x.vinculos('Produto', livre.id));
    assert.deepEqual([v.pode_excluir, v.total, v.grupos, v.nome], [true, 0, [], 'LIVRE']);
    await ok(req('DELETE', `/produtos/${livre.id}`, x.token), 204);

    const usado = await x.produto('USADO');
    const galpao = await x.local('GALPÃO');
    await x.entrar(usado, galpao, '10');
    const w = await ok(x.vinculos('Produto', usado.id));
    assert.deepEqual([w.pode_excluir, resumo(w)], [false, [['movimentacoes_estoque', 1, true], ['lotes_estoque', 1, true]]]);
    const [mov] = w.grupos[0].itens;
    assert.deepEqual([mov.tipo_registro, mov.titulo, mov.quantidade, mov.unidade, mov.data, mov.empresa_id], ['MovimentacaoEstoque', 'USADO', '10', 'KG', hoje(), x.e.id]);
    const r = await recusa(req('DELETE', `/produtos/${usado.id}`, x.token), 409, 'PRODUTO_DELETE_BLOCKED');
    assert.deepEqual([r.details.vinculo, r.details.quantidade], ['movimentações de estoque', 1]);

    const loc = await ok(x.vinculos('LocalEstoque', galpao.id));
    assert.deepEqual(resumo(loc), [['movimentacoes_estoque', 1, true], ['saldo_estoque', 1, true]]);
    assert.equal((await recusa(req('DELETE', `/locais-estoque/${galpao.id}`, x.token), 409, 'LOCAL_ESTOQUE_DELETE_BLOCKED')).details.motivo, 'movimentacoes_vinculadas');
  });

  test('produto em formulação (como produto e como ingrediente): 409 com o porquê, não 403', async () => {
    const x = await cenario();
    const mistura = await x.produto('MISTURA');
    const milho = await x.produto('MILHO');
    const f = await prisma().formulacao.create({ data: { ...x.daFazenda, nome: 'SECA', tipo: 'BATELADA', produto_id: mistura.id, base_consumo: 'PV', percentual_pv_padrao: '0.1' } });
    await prisma().formulacaoIngrediente.create({ data: { ...x.daFazenda, formulacao_id: f.id, produto_id: milho.id, quantidade_kg: '100' } });
    for (const p of [mistura, milho]) {
      const v = await ok(x.vinculos('Produto', p.id));
      assert.deepEqual([resumo(v), v.grupos[0].itens[0].id, v.grupos[0].itens[0].titulo], [[['formulacoes', 1, true]], f.id, 'SECA']);
      assert.equal((await recusa(req('DELETE', `/produtos/${p.id}`, x.token), 409, 'PRODUTO_DELETE_BLOCKED')).details.vinculo, 'formulações');
    }
  });

  test('marca, categoria e unidade usadas em produto: agora recusam; sem uso, continuam saindo', async () => {
    const x = await cenario();
    const outra = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: x.c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Outra ${x.c}` } });
    const marca = await prisma().marca.create({ data: { ...x.daFazenda, numero_marca: x.n(), nome: 'BOI_100%' } });
    const marcaDaOutra = await prisma().marca.create({ data: { cliente_id: x.c, empresa_id: outra.id, numero_marca: x.n(), nome: 'BOI_100%' } });
    const parecida = await prisma().marca.create({ data: { ...x.daFazenda, numero_marca: x.n(), nome: 'BOI%' } });
    const categoria = await prisma().categoria.create({ data: { cliente_id: x.c, numero_categoria: x.n(), nome: 'Defensivos' } });
    const unidade = await prisma().unidadeMedida.create({ data: { cliente_id: x.c, numero_unidade: x.n(), sigla: 'TB', descricao: 'TAMBOR' } });
    const produto = await x.produto('GLIFOSATO', { marca: 'BOI_100%', categoria: 'DEFENSIVOS', unidade_medida: 'tb' });
    for (const [entidade, id, url, code] of [
      ['Marca', marca.id, '/marcas', 'MARCA_DELETE_BLOCKED'], ['Categoria', categoria.id, '/categorias', 'CATEGORIA_DELETE_BLOCKED'], ['UnidadeMedida', unidade.id, '/unidades-medida', 'UNIDADE_MEDIDA_DELETE_BLOCKED'],
    ]) {
      const v = await ok(x.vinculos(entidade, id));
      assert.deepEqual([v.pode_excluir, resumo(v), v.grupos[0].itens[0].id], [false, [['produtos', 1, true]], produto.id], entidade);
      const r = await recusa(req('DELETE', `${url}/${id}`, x.token), 409, code);
      assert.deepEqual([r.details.vinculo, r.details.quantidade], ['produtos', 1]);
    }
    // A mesma marca em outra fazenda e o nome parecido (curinga do banco) não estão em uso.
    for (const m of [marcaDaOutra, parecida]) {
      assert.equal((await ok(x.vinculos('Marca', m.id))).pode_excluir, true);
      await ok(req('DELETE', `/marcas/${m.id}`, x.token), 204);
    }
    await prisma().produto.update({ where: { id: produto.id }, data: { marca: null, categoria: null, unidade_medida: null } });
    for (const url of [`/marcas/${marca.id}`, `/categorias/${categoria.id}`, `/unidades-medida/${unidade.id}`]) await ok(req('DELETE', url, x.token), 204);
  });

  test('tipo de atividade em atividade lançada e cultura com medição: 409 com o porquê', async () => {
    const x = await cenario();
    const grupo = await prisma().grupoAtividade.create({ data: { cliente_id: x.c, nome_grupo: `G${x.n()}` } });
    const tipo = await prisma().tipoAtividade.create({ data: { cliente_id: x.c, nome: 'ROÇADA', grupo_atividade_id: grupo.id, grupo_atividade_nome: grupo.nome_grupo, vale_para: 'AMBOS', medido_em: 'HA' } });
    const area = await prisma().areaPastagem.findUnique({ where: { id: (await pastoDeTeste(prisma(), x.c, x.e.id)).area_destino_id } });
    const at = await prisma().apontamentoAtividade.create({
      data: { ...x.daFazenda, area_id: area.id, area_nome: area.nome, tipo_atividade_id: tipo.id, tipo_atividade_nome: 'ROÇADA', data: new Date('2026-10-02'), quantidade: '5', medido_em: 'HA', usuario_id: x.adm.usuario.id, usuario_nome: 'Dono' },
    });
    const v = await ok(x.vinculos('TipoAtividade', tipo.id));
    assert.deepEqual([resumo(v), v.grupos[0].itens[0].id, v.grupos[0].itens[0].detalhe], [[['atividades', 1, true]], at.id, area.nome]);
    assert.equal((await recusa(req('DELETE', `/tipos-atividade/${tipo.id}`, x.token), 409, 'TIPO_ATIVIDADE_DELETE_BLOCKED')).details.motivo, 'atividades');
    assert.deepEqual(resumo(await ok(x.vinculos('GrupoAtividade', grupo.id))), [['tipos_atividade', 1, true]]);

    const cultura = await prisma().cultura.create({ data: { ...x.daFazenda, codigo: x.n(), tipo: 'PASTAGEM', nome: 'MOMBAÇA' } });
    await prisma().medicaoForragem.create({ data: { ...x.daFazenda, area_id: area.id, cultura_id: cultura.id, data_medicao: new Date('2026-10-02'), metodo: 'REGUA', leituras_cm: [30], qtd_leituras: 1, altura_media_cm: '30' } });
    assert.deepEqual(resumo(await ok(x.vinculos('Cultura', cultura.id))), [['medicoes_forragem', 1, true]]);
    assert.equal((await recusa(req('DELETE', `/culturas/${cultura.id}?empresa_id=${x.e.id}`, x.token), 409, 'CULTURA_EM_USO')).reason, 'com_medicao_forragem');

    // A área mostra o que a usa; o que não prende vem marcado.
    const daArea = Object.fromEntries((await ok(x.vinculos('AreaPastagem', area.id))).grupos.map((g) => [g.chave, g.prende]));
    assert.deepEqual([daArea.atividades, daArea.medicoes_forragem], [false, false]);
  });

  test('curva, fazenda e cadastro que só se inativa', async () => {
    const x = await cenario();
    const curva = await criarCurvaGanhoDeTeste(prisma(), { clienteId: x.c, empresaId: x.e.id, nome: 'CURVA' });
    await prisma().categoriaManejo.create({ data: { ...x.daFazenda, nome: 'BEZERRO', curva_ganho_id: curva.id } });
    assert.deepEqual(resumo(await ok(x.vinculos('CadCurvaGanho', curva.id))), [['categorias_manejo', 1, true]]);

    const fazenda = await ok(x.vinculos('Empresa', x.e.id));
    assert.deepEqual([fazenda.pode_excluir, fazenda.grupos.find((g) => g.chave === 'categorias_manejo').total], [false, 1]);
    await recusa(req('DELETE', `/empresas/${x.e.id}`, x.token), 409, 'EMPRESA_COM_VINCULOS');

    const setor = await prisma().setor.create({ data: { ...x.daFazenda, numero_setor: x.n(), nome: 'SEDE', tipo: 'Pecuária' } });
    const v = await ok(x.vinculos('Setor', setor.id));
    assert.deepEqual([v.so_inativa, v.pode_excluir, v.total], [true, false, 0]);
  });
});

describe('VI3 lançamentos: a recusa de verdade, sem gravar nada', () => {
  test('entrada já consumida mostra a saída que a prende; a saída, livre, exclui; consultar não muda o banco', async () => {
    const x = await cenario();
    const produto = await x.produto('SAL');
    const galpao = await x.local('GALPÃO');
    const entrada = await x.entrar(produto, galpao, '10');
    const saida = await x.sair(produto, galpao, '4');
    const foto = async () => JSON.stringify([
      await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' } }), await prisma().entradaEstoque.findMany({ where: { cliente_id: x.c } }),
      await prisma().itemLixeira.count(), await prisma().auditLog.count(), await prisma().operacaoIdempotente.count(), await prisma().entidadeCodigoSequencia.findMany({ orderBy: { id: 'asc' } }),
    ]);
    const antes = await foto();
    const v = await ok(x.vinculos('EntradaEstoque', entrada.id));
    assert.equal(v.pode_excluir, false);
    assert.equal(v.motivos.length, 1);
    assert.ok(v.motivos[0].codigo && !/nada foi/.test(v.motivos[0].mensagem), v.motivos[0].mensagem);
    assert.deepEqual(v.grupos.map((g) => [g.chave, g.total]), [['movimentacoes_estoque', 1]]);
    assert.equal(v.grupos[0].itens[0].id, (await prisma().saidaEstoqueItem.findFirst({ where: { saida_id: saida.id } })).movimentacao_estoque_id);
    const livre = await ok(x.vinculos('SaidaEstoque', saida.id));
    assert.deepEqual([livre.pode_excluir, livre.motivos, livre.grupos], [true, [], []]);
    assert.equal(await foto(), antes);

    const corpo = (d) => ({ empresa_id: x.e.id, versao: d.versao, motivo: 'lançado por engano', operation_id: op() });
    const r = await req('POST', `/estoque/entradas/${entrada.id}/excluir`, x.token, corpo(entrada));
    assert.deepEqual([r.statusCode, r.json().code], [409, v.motivos[0].codigo]);
    await ok(req('POST', `/estoque/saidas/${saida.id}/excluir`, x.token, corpo(saida)));
    assert.equal((await ok(x.vinculos('EntradaEstoque', entrada.id))).pode_excluir, true);
  });

  test('tarefa com andamento: mostra o andamento e recusa', async () => {
    const x = await cenario();
    const grupo = await prisma().grupoAtividade.create({ data: { cliente_id: x.c, nome_grupo: `G${x.n()}` } });
    const tipo = await prisma().tipoTarefa.create({ data: { cliente_id: x.c, nome_tipo: 'CERCA', grupo_atividade_id: grupo.id, grupo_atividade_nome: grupo.nome_grupo } });
    const t = await prisma().lancamentoTarefa.create({ data: { ...x.daFazenda, titulo: 'ARRUMAR', tipo: 'Tarefa', tipo_tarefa_id: tipo.id, tipo_tarefa_nome: 'CERCA', prioridade: 'Média', status: 'Em andamento' } });
    assert.equal((await ok(x.vinculos('LancamentoTarefa', t.id))).pode_excluir, true);
    await prisma().historicoLancamentoTarefa.create({ data: { ...x.daFazenda, tarefa_id: t.id, evento: 'Início', data_evento: new Date() } });
    assert.deepEqual(resumo(await ok(x.vinculos('LancamentoTarefa', t.id))), [['execucao_tarefa', 1, true]]);
    await recusa(req('DELETE', `/lancamentos-tarefa/${t.id}`, x.token), 409, 'TAREFA_COM_EXECUCAO');
    assert.deepEqual(resumo(await ok(x.vinculos('TipoTarefa', tipo.id))), [['tarefas', 1, true]]);
  });
});

describe('VI4/VI5 permissão, organização e páginas', () => {
  test('sem ver a tela, 403; sem ver o estoque, só a quantidade; outra organização e tipo desconhecido recusam', async () => {
    const x = await cenario();
    const outro = await cenario();
    const produto = await x.produto('SAL');
    const galpao = await x.local('GALPÃO');
    const entrada = await x.entrar(produto, galpao, '10');
    await x.sair(produto, galpao, '1');
    const soProdutos = await x.colega(['suporte-mapa', 'sup-produtos']);
    const v = await ok(x.vinculos('Produto', produto.id, '', soProdutos));
    assert.deepEqual(v.grupos.map((g) => [g.chave, g.total, g.detalhes, g.itens.length, g.proximo_cursor]), [['movimentacoes_estoque', 2, false, 0, null], ['lotes_estoque', 1, false, 0, null]]);
    await recusa(x.vinculos('LocalEstoque', galpao.id, '', soProdutos), 403, 'ACAO_NAO_PERMITIDA');
    await recusa(x.vinculos('EntradaEstoque', entrada.id, '', soProdutos), 403, 'ACAO_NAO_PERMITIDA');
    await recusa(x.vinculos('Produto', produto.id, '', outro.token), 404, 'VINCULOS_REGISTRO_NOT_FOUND');
    assert.equal((await x.vinculos('Usuario', x.adm.usuario.id)).statusCode, 400);
    assert.equal((await app.inject({ method: 'GET', url: `/vinculos/Produto/${produto.id}` })).statusCode, 401);
    assert.equal((await x.vinculos('Produto', produto.id, '?cursor=xx')).statusCode, 400);
  });

  test('12 movimentos: 5 na abertura e o resto por página, sem repetir nem pular', async () => {
    const x = await cenario();
    const produto = await x.produto('SAL');
    const mesmaHora = new Date('2026-10-01T12:00:00Z');
    await prisma().movimentacaoEstoque.createMany({
      data: Array.from({ length: 12 }, () => ({ ...x.daFazenda, numero_movimentacao: x.n(), tipo_movimentacao: 'Entrada', data_movimentacao: mesmaHora, createdAt: mesmaHora, produto_id: produto.id, quantidade: '1', unidade_medida: 'KG' })),
    });
    const abertura = await ok(x.vinculos('Produto', produto.id));
    const [grupo] = abertura.grupos;
    assert.deepEqual([grupo.total, grupo.itens.length], [12, 5]);
    const vistos = grupo.itens.map((i) => i.id);
    let cursor = grupo.proximo_cursor;
    while (cursor) {
      const pag = (await ok(x.vinculos('Produto', produto.id, `?grupo=movimentacoes_estoque&limite=4&cursor=${cursor}`))).grupos[0];
      vistos.push(...pag.itens.map((i) => i.id));
      cursor = pag.proximo_cursor;
    }
    assert.deepEqual([vistos.length, new Set(vistos).size], [12, 12]);
  });

  test('id que não existe responde 404 em todos os tipos', async () => {
    const x = await cenario();
    for (const entidade of ENTIDADES_COM_VINCULOS) await recusa(x.vinculos(entidade, 'nao-existe'), 404, 'VINCULOS_REGISTRO_NOT_FOUND');
  });
});
