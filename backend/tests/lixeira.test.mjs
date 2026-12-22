/**
 * D-PROD-730 — a lixeira de 30 dias por HTTP, contra PostgreSQL real: cadastros, tarefas, mapa e a organização.
 * (A cópia coluna a coluna de cada tipo está em `lixeiraCopia.test.mjs`; estoque, financeiro, máquinas e rebanho, nos
 * arquivos próprios.)
 *
 *  LX1 excluir → some do cadastro e aparece na lixeira com quem, quando e quanto falta; restaurar → volta igual.
 *  LX2 repetir e tocar duas vezes não faz de novo; nome já usado, cadastro que falta e o que restaurar antes.
 *  LX3 vínculos: depósito com cochos e local, ponto com bebedouros, automação com avisos, tarefa com tudo dela.
 *  LX4 permissão por tipo, outra organização, fazenda, busca e página.
 *  LX5 prazo: vencido some e não volta; remoção definitiva desligada e ligada.
 *  LX6 aparelho sem internet: o restaurado chega na próxima sincronização.
 *  LX7 organização: 30 dias para voltar, só o dono, e o fim do prazo.
 *  LX8 toda exclusão de linha pela pessoa passa pela lixeira ou está na lista do que fica de fora.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { FOLGA_DA_REMOCAO_MS, removerVencidos } from '../src/modules/lixeira/lixeiraService.js';
import { MAX_AUTOMACOES_POR_EMPRESA, rodarAutomacoes } from '../src/modules/automacoes/automacaoService.js';
import { concluirOrganizacoesVencidas } from '../src/modules/conta/contaService.js';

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

const DIA = 86400000;
const SISTEMA = { requestId: 'teste' };
const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const ok = async (pedido, status = 200) => {
  const r = await pedido;
  assert.equal(r.statusCode, status, r.body);
  return r.body ? r.json() : null;
};

const conta = async (opcoes = { papelTenant: 'administrador' }) => {
  const c = await criarTenant(opcoes);
  const token = (await autenticarNoApp(app, c.credenciais)).corpo.token;
  const empresa = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  return { ...c, cli: c.cliente.id, token, empresa };
};
const linha = (modulo_id, tela_id, acoes) => ({ modulo_id, tela_id, visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false, ...acoes });
const colega = async (c, permissao) => {
  const { senha_hash } = await prisma().usuario.findUnique({ where: { id: c.usuario.id } });
  const login = `op-${c.cliente.codigo}-${Math.random().toString(36).slice(2, 8)}`;
  const u = await prisma().usuario.create({ data: { cliente_id: c.cli, nome: 'Colega da Silva', login, senha_hash, papel_tenant: 'usuario' } });
  if (permissao) await prisma().permissao.create({ data: { cliente_id: c.cli, user_email: login, user_nome: 'Op', ...permissao } });
  const credenciais = { login, senha: c.credenciais.senha };
  return { id: u.id, credenciais, token: (await autenticarNoApp(app, credenciais)).corpo.token };
};

const lixeira = async (token, filtro = '') => (await ok(req('GET', `/lixeira${filtro}`, token))).itens;
const restaurar = (token, item) => req('POST', `/lixeira/${item.id}/restaurar`, token);
const recusa = async (pedido, status, code) => {
  const r = await pedido;
  assert.equal(r.statusCode, status, r.body);
  assert.equal(r.json().code, code);
  return r.json();
};
const semHora = (linha) => ({ ...linha, updatedAt: undefined, updated_date: undefined });
const marca = (c, nome) => ok(req('POST', '/marcas', c.token, { empresa_id: c.empresa.id, nome }), 201);
const apagarMarca = (c, m) => ok(req('DELETE', `/marcas/${m.id}`, c.token), 204);

describe('LX1 — excluir, ver e restaurar', () => {
  test('a marca some do cadastro, aparece na lixeira com quem excluiu e volta igual, com o registro de quem restaurou', async () => {
    const c = await conta();
    const m = await marca(c, 'NELORE');
    const antes = await prisma().marca.findUnique({ where: { id: m.id } });
    await apagarMarca(c, m);
    assert.equal(await prisma().marca.count({ where: { id: m.id } }), 0);

    const pagina = await ok(req('GET', '/lixeira', c.token));
    assert.equal(pagina.dias, 30);
    assert.ok(pagina.tipos.some((t) => t.tipo === 'Marca' && t.nome === 'Marca'));
    const [item] = pagina.itens;
    assert.deepEqual(
      [item.tipo, item.nome, item.registro_id, item.empresa_id, item.como_volta, item.pode_restaurar, item.dias_restantes, item.excluido_por.nome],
      ['Marca', 'NELORE', m.id, c.empresa.id, 'volta_igual', true, 30, 'Operador de Teste']
    );
    assert.ok(!('dados' in item), 'a cópia não sai na lista');

    const r = await ok(restaurar(c.token, item));
    assert.deepEqual([r.repetido, r.avisos, r.item.situacao, r.item.restaurado_por.id], [false, [], 'RESTAURADO', c.usuario.id]);
    const depois = await prisma().marca.findUnique({ where: { id: m.id } });
    assert.deepEqual(semHora(depois), semHora(antes));
    assert.ok(depois.updatedAt > antes.updatedAt);
    assert.deepEqual(await lixeira(c.token), []);
    assert.deepEqual((await lixeira(c.token, '?situacao=restaurados')).map((i) => i.id), [item.id]);

    const guardado = await prisma().itemLixeira.findUnique({ where: { id: item.id } });
    assert.equal(guardado.dados, null, 'a cópia sai do item depois da volta');
    const trilha = await prisma().auditLog.findMany({ where: { cliente_id: c.cli, entidade: 'Marca', entidade_id: m.id }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(trilha.map((t) => [t.acao, t.usuario_id]), [['create', c.usuario.id], ['delete', c.usuario.id], ['restaurar', c.usuario.id]]);
  });

  test('exclusão recusada pela regra do cadastro não deixa nada na lixeira', async () => {
    const c = await conta();
    const pai = await ok(req('POST', '/categorias', c.token, { nome: 'INSUMOS' }), 201);
    await ok(req('POST', '/categorias', c.token, { nome: 'RAÇÃO', categoria_pai_id: pai.id }), 201);
    assert.equal((await req('DELETE', `/categorias/${pai.id}`, c.token)).statusCode, 409);
    assert.equal(await prisma().itemLixeira.count(), 0);
  });
});

describe('LX2 — repetição e o que mudou nesse meio-tempo', () => {
  test('restaurar de novo devolve o mesmo item; dois toques juntos devolvem um registro só', async () => {
    const c = await conta();
    const m = await marca(c, 'NELORE');
    await apagarMarca(c, m);
    const [item] = await lixeira(c.token);
    const respostas = await Promise.all([restaurar(c.token, item), restaurar(c.token, item)]);
    assert.deepEqual(respostas.map((r) => r.statusCode), [200, 200], respostas.map((r) => r.body).join('\n'));
    assert.deepEqual(respostas.map((r) => r.json().repetido).sort(), [false, true]);
    assert.equal((await ok(restaurar(c.token, item))).repetido, true);
    assert.equal(await prisma().marca.count({ where: { cliente_id: c.cli } }), 1);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: c.cli, acao: 'restaurar' } }), 1);
  });

  test('nome já usado por outro cadastro: recusa clara, nada gravado; liberado o nome, volta', async () => {
    const c = await conta();
    const m = await marca(c, 'NELORE');
    await apagarMarca(c, m);
    const nova = await marca(c, 'NELORE');
    const [item] = await lixeira(c.token);
    const r = await recusa(restaurar(c.token, item), 409, 'LIXEIRA_NOME_EM_USO');
    assert.match(r.message, /NELORE/);
    assert.equal((await lixeira(c.token)).length, 1);
    await ok(req('PATCH', `/marcas/${nova.id}`, c.token, { nome: 'NELORE NOVA' }));
    await ok(restaurar(c.token, item));
  });

  test('o que o registro usa também está na lixeira: pede aquele antes; na ordem certa, os dois voltam', async () => {
    const c = await conta();
    const g = await ok(req('POST', '/grupos-atividade', c.token, { nome_grupo: 'MANEJO' }), 201);
    const t = await ok(req('POST', '/tipos-tarefa', c.token, { nome_tipo: 'RONDA', grupo_atividade_id: g.id }), 201);
    await ok(req('DELETE', `/tipos-tarefa/${t.id}`, c.token), 204);
    await ok(req('DELETE', `/grupos-atividade/${g.id}`, c.token), 204);
    const itens = await lixeira(c.token);
    assert.deepEqual(itens.map((i) => i.tipo), ['GrupoAtividade', 'TipoTarefa'], 'o mais recente primeiro');
    const [grupo, tipo] = itens;
    const r = await recusa(restaurar(c.token, tipo), 409, 'LIXEIRA_RESTAURE_ANTES');
    assert.equal(r.message, 'Restaure antes: grupo de atividade "MANEJO".');
    await ok(restaurar(c.token, grupo));
    await ok(restaurar(c.token, tipo));

    // O que faltou não está mais na lixeira: o obrigatório impede, o opcional volta vazio com aviso.
    await ok(req('DELETE', `/tipos-tarefa/${t.id}`, c.token), 204);
    await ok(req('DELETE', `/grupos-atividade/${g.id}`, c.token), 204);
    await prisma().itemLixeira.updateMany({ where: { entidade: 'GrupoAtividade', situacao: 'NA_LIXEIRA' }, data: { expira_em: new Date(Date.now() - DIA) } });
    const [so] = await lixeira(c.token);
    await recusa(restaurar(c.token, so), 409, 'LIXEIRA_SEM_VOLTA');

    const pai = await ok(req('POST', '/categorias', c.token, { nome: 'INSUMOS' }), 201);
    const filha = await ok(req('POST', '/categorias', c.token, { nome: 'RAÇÃO', categoria_pai_id: pai.id }), 201);
    await ok(req('DELETE', `/categorias/${filha.id}`, c.token), 204);
    await ok(req('DELETE', `/categorias/${pai.id}`, c.token), 204);
    await prisma().itemLixeira.updateMany({ where: { registro_id: pai.id }, data: { expira_em: new Date(Date.now() - DIA) } });
    const item = (await lixeira(c.token)).find((i) => i.registro_id === filha.id);
    const volta = await ok(restaurar(c.token, item));
    assert.equal(volta.avisos.length, 1);
    assert.equal((await prisma().categoria.findUnique({ where: { id: filha.id } })).categoria_pai_id, null);
  });
});

describe('LX3 — o que vai junto e o que estava ligado', () => {
  test('depósito: volta com os cochos ligados e o local ativo, menos o que alguém já mudou', async () => {
    const c = await conta();
    const daFazenda = { cliente_id: c.cli, empresa_id: c.empresa.id };
    const local = await prisma().localEstoque.create({ data: { cliente_id: c.cli, numero_local: '1', nome: 'DEP 1' } });
    const dep = await prisma().pontoSuplementacao.create({ data: { ...daFazenda, numero_ponto: '1', nome_ponto: 'DEP 1', categoria_ponto: 'DEPOSITO', local_estoque_id: local.id, local_estoque_nome: 'DEP 1' } });
    const cocho = (n) => prisma().pontoSuplementacao.create({ data: { ...daFazenda, numero_ponto: `${n}`, nome_ponto: `COCHO ${n}`, categoria_ponto: 'COCHO', deposito_origem_id: dep.id, deposito_origem_nome: 'DEP 1' } });
    const [a, b] = [await cocho(2), await cocho(3)];
    const antes = await prisma().pontoSuplementacao.findUnique({ where: { id: dep.id } });
    await ok(req('DELETE', `/pontos-suplementacao/${dep.id}`, c.token), 204);
    assert.equal((await prisma().localEstoque.findUnique({ where: { id: local.id } })).ativo, false);
    // Enquanto isso, alguém ligou o cocho B a outro depósito.
    await prisma().pontoSuplementacao.update({ where: { id: b.id }, data: { deposito_origem_id: 'outro', deposito_origem_nome: 'OUTRO' } });

    const [item] = await lixeira(c.token);
    await ok(restaurar(c.token, item));
    assert.deepEqual(semHora(await prisma().pontoSuplementacao.findUnique({ where: { id: dep.id } })), semHora(antes));
    assert.equal((await prisma().localEstoque.findUnique({ where: { id: local.id } })).ativo, true);
    const origem = async (id) => (await prisma().pontoSuplementacao.findUnique({ where: { id } })).deposito_origem_nome;
    assert.deepEqual([await origem(a.id), await origem(b.id)], ['DEP 1', 'OUTRO']);
  });

  test('ponto do mapa: o bebedouro sem histórico vai e volta junto; o inativo com histórico só é desligado e religado', async () => {
    const c = await conta();
    const daFazenda = { cliente_id: c.cli, empresa_id: c.empresa.id };
    const ponto = await prisma().pontoReferencia.create({ data: { ...daFazenda, numero_ponto: '1', nome: 'BEBEDOURO NORTE', tipo: 'Bebedouro' } });
    const novo = await prisma().bebedouro.create({ data: { ...daFazenda, nome: 'NORTE', tipo: 'Cocho', ponto_referencia_id: ponto.id } });
    const velho = await prisma().bebedouro.create({ data: { ...daFazenda, nome: 'VELHO', tipo: 'Cocho', ativo: false, ponto_referencia_id: ponto.id } });
    await prisma().bebedouroHistorico.create({ data: { ...daFazenda, dados: { bebedouro_id: velho.id, tipo_lancamento: 'Inspeção' } } });
    await ok(req('DELETE', `/pontos-referencia/${ponto.id}`, c.token));
    assert.equal(await prisma().bebedouro.count({ where: { id: novo.id } }), 0);
    assert.equal((await prisma().bebedouro.findUnique({ where: { id: velho.id } })).ponto_referencia_id, null);

    const itens = await lixeira(c.token);
    assert.deepEqual(itens.map((i) => i.tipo), ['PontoReferencia'], 'um item só');
    await ok(restaurar(c.token, itens[0]));
    assert.deepEqual((await prisma().bebedouro.findMany({ where: { cliente_id: c.cli }, orderBy: { nome: 'asc' } })).map((b) => [b.nome, b.ponto_referencia_id]), [['NORTE', ponto.id], ['VELHO', ponto.id]]);
  });

  test('registro do bebedouro: volta com o recibo; com registro mais novo, não volta', async () => {
    const c = await conta();
    const daFazenda = { cliente_id: c.cli, empresa_id: c.empresa.id };
    const beb = await prisma().bebedouro.create({ data: { ...daFazenda, nome: 'NORTE', tipo: 'Cocho' } });
    const corpo = { empresa_id: c.empresa.id, bebedouro_id: beb.id, data_lancamento: '2027-06-15', hora_lancamento: '10:00', tipo_lancamento: 'Inspeção', status: 'Concluído', descricao: '' };
    const h = await ok(req('POST', '/bebedouros-historico', c.token, corpo), 201);
    await ok(req('DELETE', `/bebedouros-historico/${h.id}`, c.token), 204);
    const [item] = await lixeira(c.token);
    await ok(restaurar(c.token, item));
    assert.equal(await prisma().bebedouroHistorico.count({ where: { id: h.id } }), 1);

    await ok(req('DELETE', `/bebedouros-historico/${h.id}`, c.token), 204);
    await ok(req('POST', '/bebedouros-historico', c.token, corpo), 201);
    await recusa(restaurar(c.token, (await lixeira(c.token))[0]), 409, 'LIXEIRA_SEM_VOLTA');
  });

  test('tarefa: volta com responsáveis, comentários, anexos e histórico', async () => {
    const c = await conta();
    const quem = await colega(c);
    const g = await ok(req('POST', '/grupos-atividade', c.token, { nome_grupo: 'MANEJO' }), 201);
    const tipo = await ok(req('POST', '/tipos-tarefa', c.token, { nome_tipo: 'RONDA', grupo_atividade_id: g.id }), 201);
    const daTarefa = { cliente_id: c.cli, empresa_id: c.empresa.id };
    const t = await ok(req('POST', '/lancamentos-tarefa', c.token, { empresa_id: c.empresa.id, titulo: 'Arrumar a cerca', tipo_tarefa_id: tipo.id }), 201);
    await prisma().tarefaResponsavel.create({ data: { cliente_id: c.cli, tarefa_id: t.id, usuario_id: quem.id, usuario_nome: 'Colega da Silva' } });
    const com = await prisma().comentarioTarefa.create({ data: { ...daTarefa, tarefa_id: t.id, autor_id: quem.id, autor_nome: 'Colega da Silva', texto: 'faltou arame' } });
    await prisma().anexoTarefa.create({ data: { ...daTarefa, tarefa_id: t.id, comentario_id: com.id, tipo: 'foto', nome: 'cerca.jpg', autor_id: quem.id, autor_nome: 'Colega da Silva', url: 'data:image/png;base64,AAAA' } });
    const retrato = async () => {
      const w = { where: { cliente_id: c.cli, tarefa_id: t.id }, orderBy: { id: /** @type {const} */ ('asc') } };
      const p = prisma();
      return JSON.stringify([semHora(await p.lancamentoTarefa.findUnique({ where: { id: t.id } })), (await p.tarefaResponsavel.findMany(w)).map(semHora),
        (await p.comentarioTarefa.findMany(w)).map(semHora), (await p.anexoTarefa.findMany(w)).map(semHora), (await p.historicoLancamentoTarefa.findMany(w)).map(semHora)]);
    };
    const antes = await retrato();
    await ok(req('DELETE', `/lancamentos-tarefa/${t.id}`, c.token), 204);
    assert.equal(await prisma().comentarioTarefa.count({ where: { tarefa_id: t.id } }), 0);
    const [item] = await lixeira(c.token);
    assert.equal(item.nome, 'Arrumar a cerca');
    await ok(restaurar(c.token, item));
    assert.equal(await retrato(), antes);

    // Quem saiu da organização não volta pelo nome guardado na lixeira.
    await ok(req('DELETE', `/lancamentos-tarefa/${t.id}`, c.token), 204);
    await ok(req('POST', '/conta/excluir', quem.token, { confirmar: 'EXCLUIR' }));
    await ok(restaurar(c.token, (await lixeira(c.token))[0]));
    assert.ok(!(await retrato()).includes('Colega'));
  });

  test('automação: volta desligada e com os avisos dela', async () => {
    const c = await conta();
    const a = await ok(req('POST', '/automacoes', c.token, { empresa_id: c.empresa.id, operation_id: 'automacao-1', nome: 'Repor', gatilho: 'agenda', agenda_hora: 6, acao: 'aviso_reposicao' }), 201);
    assert.equal(a.ativo, true);
    const aviso = await prisma().avisoInterno.create({ data: { cliente_id: c.cli, empresa_id: c.empresa.id, automacao_id: a.id, titulo: 't', texto: 'x', chave: 'k1', modulo: 'estoque' } });
    await ok(req('DELETE', `/automacoes/${a.id}`, c.token, { empresa_id: c.empresa.id, operation_id: 'automacao-2' }));
    await ok(restaurar(c.token, (await lixeira(c.token))[0]));
    assert.equal((await prisma().automacao.findUnique({ where: { id: a.id } })).ativo, false);
    assert.equal((await prisma().avisoInterno.findUnique({ where: { id: aviso.id } })).automacao_id, a.id);

    await ok(req('DELETE', `/automacoes/${a.id}`, c.token, { empresa_id: c.empresa.id, operation_id: 'automacao-3' }));
    const base = { cliente_id: c.cli, empresa_id: c.empresa.id, gatilho: 'agenda', agenda_hora: 6, acao: 'aviso_reposicao', parametros: {}, criado_por: c.usuario.id };
    await prisma().automacao.createMany({ data: Array.from({ length: MAX_AUTOMACOES_POR_EMPRESA }, (_, i) => ({ ...base, nome: `A${i}` })) });
    await recusa(restaurar(c.token, (await lixeira(c.token))[0]), 409, 'LIXEIRA_SEM_VOLTA');
  });

  test('a fazenda sai mesmo com itens na lixeira; o que era dela pede a fazenda antes', async () => {
    const c = await conta();
    const f = await ok(req('POST', '/empresas', c.token, { nome: 'Retiro', apelido: 'RET', tipo_pessoa: 'Pessoa Física' }), 201);
    const m = await ok(req('POST', '/marcas', c.token, { nome: 'ANGUS', empresa_id: f.id }), 201);
    await ok(req('DELETE', `/marcas/${m.id}`, c.token), 204);
    await ok(req('DELETE', `/empresas/${f.id}`, c.token), 204);
    const itens = await lixeira(c.token);
    assert.deepEqual(itens.map((i) => i.tipo), ['Empresa', 'Marca']);
    await recusa(restaurar(c.token, itens[1]), 409, 'LIXEIRA_RESTAURE_ANTES');
    await ok(restaurar(c.token, itens[0]));
    await ok(restaurar(c.token, itens[1]));
    assert.equal((await prisma().marca.findUnique({ where: { id: m.id } })).empresa_id, f.id);
  });

  test('três pedidos juntos para excluir o mesmo anexo deixam um item só', async () => {
    const c = await conta();
    const anexo = await prisma().registroAnexo.create({ data: { cliente_id: c.cli, entidade: 'Lote', entidade_id: 'x', nome_original: 'foto.jpg', storage_key: 'k-foto', mime_type: 'image/jpeg', tamanho_bytes: 1, criado_por: c.usuario.id } });
    const r = await Promise.all([1, 2, 3].map(() => req('DELETE', `/registros-anexo/${anexo.id}`, c.token)));
    assert.equal(r.filter((x) => x.statusCode < 300).length, 1, r.map((x) => x.body).join());
    assert.equal((await lixeira(c.token)).length, 1);
  });

  test('leitura de cocho: é lançada de novo; a antiga continua fora', async () => {
    const c = await conta();
    const cocho = await prisma().pontoSuplementacao.create({ data: { cliente_id: c.cli, empresa_id: c.empresa.id, numero_ponto: '1', nome_ponto: 'COCHO 1', categoria_ponto: 'COCHO' } });
    const l = await ok(req('POST', '/leituras-cocho', c.token, { empresa_id: c.empresa.id, ponto_suplementacao_id: cocho.id, data_leitura: '2027-06-15', escore: 'VAZIO', observacoes: 'sobrou pouco' }), 201);
    await ok(req('DELETE', `/leituras-cocho/${l.id}`, c.token), 204);
    const [item] = await lixeira(c.token);
    assert.equal(item.como_volta, 'lancado_de_novo');
    const r = await ok(restaurar(c.token, item));
    const [nova, ...mais] = await prisma().leituraCocho.findMany({ where: { cliente_id: c.cli } });
    assert.equal(mais.length, 0);
    assert.equal(nova.id, r.item.restaurado_como_id);
    assert.deepEqual([nova.data_leitura.toISOString().slice(0, 10), nova.escore, nova.estrutura, nova.observacoes], ['2027-06-15', 'VAZIO', 'BOA', 'sobrou pouco']);
  });
});

describe('LX4 — quem vê o quê', () => {
  test('sem sessão 401; sem nenhuma permissão de excluir 403; cada um vê e restaura só os tipos dele', async () => {
    const c = await conta();
    const m = await marca(c, 'NELORE');
    await apagarMarca(c, m);
    const cat = await ok(req('POST', '/categorias', c.token, { nome: 'INSUMOS' }), 201);
    await ok(req('DELETE', `/categorias/${cat.id}`, c.token), 204);
    const [itemCategoria, itemMarca] = await lixeira(c.token);

    assert.equal((await req('GET', '/lixeira')).statusCode, 401);
    const soVe = await colega(c, { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [linha('suporte-mapa', 'sup-marcas', {})] });
    await recusa(req('GET', '/lixeira', soVe.token), 403, 'ACAO_NAO_PERMITIDA');
    await recusa(restaurar(soVe.token, itemMarca), 403, 'ACAO_NAO_PERMITIDA');

    const dasMarcas = await colega(c, { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [linha('suporte-mapa', 'sup-marcas', { excluir: true })] });
    const pagina = await ok(req('GET', '/lixeira', dasMarcas.token));
    assert.deepEqual([pagina.itens.map((i) => i.tipo), pagina.tipos.map((t) => t.tipo)], [['Marca'], ['Marca']]);
    assert.deepEqual(await lixeira(dasMarcas.token, '?tipo=Categoria'), []);
    await recusa(restaurar(dasMarcas.token, itemCategoria), 403, 'ACAO_NAO_PERMITIDA');
    const r = await ok(restaurar(dasMarcas.token, itemMarca));
    assert.equal(r.item.restaurado_por.nome, 'Colega da Silva');

    // O que falta restaurar antes: o nome só aparece para quem pode ver aquele tipo.
    const g = await ok(req('POST', '/grupos-atividade', c.token, { nome_grupo: 'SEGREDO' }), 201);
    const t = await ok(req('POST', '/tipos-tarefa', c.token, { nome_tipo: 'RONDA', grupo_atividade_id: g.id }), 201);
    await ok(req('DELETE', `/tipos-tarefa/${t.id}`, c.token), 204);
    await ok(req('DELETE', `/grupos-atividade/${g.id}`, c.token), 204);
    const [, itemTipo] = await lixeira(c.token);
    const dosTipos = await colega(c, { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [linha('suporte-mapa', 'sup-tipos-tarefa', { excluir: true })] });
    const antes = await recusa(restaurar(dosTipos.token, itemTipo), 409, 'LIXEIRA_RESTAURE_ANTES');
    assert.ok(!JSON.stringify(antes).includes('SEGREDO'));
  });

  test('outra organização não vê nem restaura', async () => {
    const [a, b] = [await conta(), await conta()];
    const m = await marca(a, 'NELORE');
    await apagarMarca(a, m);
    const [item] = await lixeira(a.token);
    assert.deepEqual(await lixeira(b.token), []);
    await recusa(restaurar(b.token, item), 404, 'LIXEIRA_ITEM_NOT_FOUND');
    assert.equal(await prisma().marca.count(), 0);
  });

  test('fazenda, busca e página', async () => {
    const c = await conta();
    const outra = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c.cli, numero_empresa: 2, fuso_horario: 'America/Sao_Paulo', apelido: 'F2', nome: 'Fazenda 2' } });
    for (const nome of ['ANGUS', 'NELORE', 'BRAHMAN']) await apagarMarca(c, await marca(c, nome));
    const daOutra = await ok(req('POST', '/marcas', c.token, { empresa_id: outra.id, nome: 'SENEPOL' }), 201);
    await apagarMarca(c, daOutra);
    const nomes = async (filtro) => (await lixeira(c.token, filtro)).map((i) => i.nome);
    assert.deepEqual(await nomes(`?empresa_id=${c.empresa.id}`), ['BRAHMAN', 'NELORE', 'ANGUS']);
    assert.deepEqual(await nomes('?busca=nel'), ['NELORE']);
    const vistos = [];
    const totais = [];
    let cursor = '';
    do {
      const p = await ok(req('GET', `/lixeira?limite=3${cursor && `&cursor=${encodeURIComponent(cursor)}`}`, c.token));
      vistos.push(...p.itens.map((i) => i.nome));
      totais.push(p.total);
      cursor = p.proximo_cursor;
    } while (cursor);
    assert.deepEqual(vistos, ['SENEPOL', 'BRAHMAN', 'NELORE', 'ANGUS']);
    // O total de tudo o que casa com o filtro vem só na primeira página.
    assert.deepEqual(totais, [4, null]);
    assert.equal((await ok(req('GET', '/lixeira?busca=nel', c.token))).total, 1);
    assert.equal((await req('GET', '/lixeira?cursor=torto', c.token)).statusCode, 400);
    assert.equal((await req('GET', '/lixeira?tipo=Usuario', c.token)).statusCode, 400);
  });
});

describe('LX5 — o prazo e a remoção definitiva', () => {
  const vencer = (id, ha = 1000) => prisma().itemLixeira.update({ where: { id }, data: { expira_em: new Date(Date.now() - ha) } });

  test('vencido some da lista e não volta; desligada, a remoção não apaga nada', async () => {
    const c = await conta();
    const m = await marca(c, 'NELORE');
    await apagarMarca(c, m);
    const [item] = await lixeira(c.token);
    await vencer(item.id);
    assert.deepEqual(await lixeira(c.token), []);
    await recusa(restaurar(c.token, item), 404, 'LIXEIRA_ITEM_NOT_FOUND');
    for (const env of [{}, { LIXEIRA_REMOCAO_LIGADA: '' }, { LIXEIRA_REMOCAO_LIGADA: 'false' }, { LIXEIRA_REMOCAO_LIGADA: '1' }]) {
      assert.deepEqual(await removerVencidos(SISTEMA, { env }), { ligada: false, removidos: 0 });
    }
    assert.ok((await prisma().itemLixeira.findUnique({ where: { id: item.id } })).dados, 'a cópia continua no banco');
  });

  test('ligada, apaga a cópia só do que venceu e deixa o registro de quem excluiu', async () => {
    const c = await conta();
    for (const nome of ['VELHA', 'NOVA']) await apagarMarca(c, await marca(c, nome));
    const [nova, velha] = await lixeira(c.token);
    const env = { LIXEIRA_REMOCAO_LIGADA: 'true' };
    // Recém-vencido ainda não sai: uma restauração aceita no último instante pode estar terminando.
    await vencer(velha.id);
    assert.deepEqual(await removerVencidos(SISTEMA, { env }), { ligada: true, removidos: 0 });
    await vencer(velha.id, FOLGA_DA_REMOCAO_MS + 1000);
    assert.deepEqual(await removerVencidos(SISTEMA, { env }), { ligada: true, removidos: 1 });
    assert.deepEqual(await removerVencidos(SISTEMA, { env }), { ligada: true, removidos: 0 });
    const v = await prisma().itemLixeira.findUnique({ where: { id: velha.id } });
    assert.deepEqual([v.situacao, v.dados, v.nome, v.excluido_por_id], ['REMOVIDO', null, 'Marca', c.usuario.id]);
    assert.deepEqual((await lixeira(c.token)).map((i) => i.id), [nova.id]);
    await ok(restaurar(c.token, nova));
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: c.cli, acao: 'lixeira.remover', entidade_id: velha.registro_id } }), 1);
  });
});

describe('LX6 — aparelho sem internet', () => {
  test('a volta chega na sincronização como registro mudado, depois da exclusão', async () => {
    const c = await conta();
    const daFazenda = { cliente_id: c.cli, empresa_id: c.empresa.id };
    const ponto = await prisma().pontoReferencia.create({ data: { ...daFazenda, numero_ponto: '1', nome: 'PORTEIRA', tipo: 'Porteira' } });
    await prisma().$executeRaw`UPDATE "PontoReferencia" SET "updatedAt" = now() - interval '1 day', "createdAt" = now() - interval '1 day' WHERE "id" = ${ponto.id}`;
    const desde = new Date(Date.now() - 5 * 60_000).toISOString();
    assert.deepEqual((await ok(req('GET', `/pontos-referencia/mudancas?desde=${encodeURIComponent(desde)}`, c.token))).itens, []);
    await ok(req('DELETE', `/pontos-referencia/${ponto.id}`, c.token));
    const mudou = () => ok(req('GET', `/pontos-referencia/mudancas?desde=${encodeURIComponent(desde)}`, c.token));
    assert.deepEqual([(await mudou()).itens, (await mudou()).excluidos], [[], [ponto.id]]);
    await ok(restaurar(c.token, (await lixeira(c.token))[0]));
    assert.deepEqual((await mudou()).itens.map((i) => i.id), [ponto.id], 'o aparelho tira o excluído e depois põe o que voltou');
  });
});

describe('LX7 — a organização excluída', () => {
  const excluir = (c, extra = {}) => req('POST', '/conta/organizacao/excluir', c.token, { nome_organizacao: c.cliente.nome, ...extra });
  const entrar = (credenciais) => req('POST', '/auth/login', null, credenciais);
  const voltar = (credenciais) => req('POST', '/conta/organizacao/restaurar', null, credenciais);

  test('o dono volta atrás em 30 dias com os dados; as outras contas saíram na hora', async () => {
    const c = await conta();
    const outro = await colega(c);
    const m = await marca(c, 'NELORE');
    const r = await ok(excluir(c, { guardar_30_dias: true }));
    assert.equal(r.usuarios_anonimizados, 1);
    assert.equal(Math.round((new Date(r.pode_voltar_ate) - Date.now()) / DIA), 30);

    // Fechada para todos: sessão de antes, login do colega e login do dono (que recebe o aviso de que pode voltar).
    assert.equal((await req('GET', '/marcas', c.token)).statusCode, 401);
    await recusa(entrar(outro.credenciais), 401, 'AUTH_INVALID_CREDENTIALS');
    await recusa(entrar({ ...c.credenciais, senha: 'errada-errada' }), 401, 'AUTH_INVALID_CREDENTIALS');
    const aviso = await recusa(entrar(c.credenciais), 403, 'ORGANIZACAO_NA_LIXEIRA');
    assert.ok(!('token' in aviso));
    const saiu = await prisma().usuario.findUnique({ where: { id: outro.id } });
    assert.deepEqual([saiu.nome, saiu.ativo], ['Usuário removido', false]);

    await recusa(voltar({ ...c.credenciais, senha: 'errada-errada' }), 401, 'AUTH_INVALID_CREDENTIALS');
    await recusa(voltar(outro.credenciais), 401, 'AUTH_INVALID_CREDENTIALS');
    assert.deepEqual(await ok(voltar(c.credenciais)), { organizacao_restaurada: true, organizacao_nome: c.cliente.nome });
    await recusa(voltar(c.credenciais), 401, 'AUTH_INVALID_CREDENTIALS');
    assert.equal((await req('GET', '/marcas', c.token)).statusCode, 401, 'a sessão de antes continua morta');
    const { token } = await ok(entrar(c.credenciais));
    assert.ok((await ok(req('GET', '/marcas', token))).items.some((x) => x.id === m.id));
    const trilha = await prisma().auditLog.findMany({ where: { cliente_id: c.cli, entidade: 'Cliente' }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(trilha.map((t) => t.acao), ['excluir_organizacao', 'restaurar_organizacao']);
  });

  test('nos 30 dias ninguém toma o login do dono: outra organização recebe login em uso, e ele ainda volta', async () => {
    const c = await conta();
    const outra = await conta();
    const novo = (login) => req('POST', '/usuarios', outra.token, { nome: 'Outra pessoa', login, senha: 'senha-de-teste-1' });
    await ok(excluir(c, { guardar_30_dias: true }));
    await recusa(novo(c.credenciais.login), 409, 'USUARIO_LOGIN_DUPLICADO');
    await ok(novo(`${c.credenciais.login}x`), 201);
    assert.equal((await ok(voltar(c.credenciais))).organizacao_restaurada, true);
    await ok(entrar(c.credenciais));
  });

  test('sem pedir os 30 dias (app antigo ou "apagar agora"), sai na hora e não volta', async () => {
    const c = await conta();
    const r = await ok(excluir(c));
    assert.deepEqual([r.usuarios_anonimizados, 'pode_voltar_ate' in r], [1, false]);
    await recusa(entrar(c.credenciais), 401, 'AUTH_INVALID_CREDENTIALS');
    await recusa(voltar(c.credenciais), 401, 'AUTH_INVALID_CREDENTIALS');
  });

  test('no fim do prazo não volta mais, e a conta do dono sai mesmo com a remoção definitiva desligada', async () => {
    const c = await conta();
    const outra = await conta();
    await ok(excluir(c, { guardar_30_dias: true }));
    assert.deepEqual(await concluirOrganizacoesVencidas(SISTEMA), { concluidas: 0, falhas: [] }, 'dentro do prazo não sai');
    await prisma().cliente.update({ where: { id: c.cli }, data: { excluido_em: new Date(Date.now() - 31 * DIA) } });
    await recusa(entrar(c.credenciais), 401, 'AUTH_INVALID_CREDENTIALS');
    await recusa(voltar(c.credenciais), 401, 'AUTH_INVALID_CREDENTIALS');
    assert.deepEqual(await concluirOrganizacoesVencidas(SISTEMA), { concluidas: 1, falhas: [] });
    assert.deepEqual(await concluirOrganizacoesVencidas(SISTEMA), { concluidas: 0, falhas: [] });
    const dono = await prisma().usuario.findUnique({ where: { id: c.usuario.id } });
    assert.deepEqual([dono.nome, dono.ativo, dono.login], ['Usuário removido', false, `removido-${dono.id}`]);
    assert.equal((await entrar(outra.credenciais)).statusCode, 200, 'a outra organização não é tocada');
  });

  test('a que falha no fim do prazo não segura as outras', async () => {
    const [a, b] = [await conta(), await conta()];
    for (const [c, dias] of [[a, 40], [b, 31]]) {
      await ok(excluir(c, { guardar_30_dias: true }));
      await prisma().cliente.update({ where: { id: c.cli }, data: { excluido_em: new Date(Date.now() - dias * DIA) } });
    }
    await prisma().$executeRawUnsafe(`CREATE FUNCTION trava_teste_lixeira() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de teste'; END $$`);
    await prisma().$executeRawUnsafe(`CREATE TRIGGER trava_teste_lixeira BEFORE UPDATE ON "Usuario" FOR EACH ROW WHEN (OLD.id = '${a.usuario.id}') EXECUTE FUNCTION trava_teste_lixeira()`);
    try {
      const r = await concluirOrganizacoesVencidas(SISTEMA);
      assert.deepEqual([r.concluidas, r.falhas.map((f) => f.cliente_id)], [1, [a.cli]]);
    } finally {
      await prisma().$executeRawUnsafe('DROP FUNCTION trava_teste_lixeira() CASCADE');
    }
    assert.equal((await concluirOrganizacoesVencidas(SISTEMA)).concluidas, 1, 'na próxima rodada ela sai');
  });

  test('enquanto está fechada, as automações do dono não rodam; se ele volta atrás, rodam de novo', async () => {
    const c = await conta();
    await ok(req('POST', '/automacoes', c.token, { empresa_id: c.empresa.id, operation_id: 'automacao-1', nome: 'Avisar', gatilho: 'evento', eventos: ['estoque.entrada_confirmada'], acao: 'aviso_eventos' }), 201);
    await ok(excluir(c, { guardar_30_dias: true }));
    assert.deepEqual(await rodarAutomacoes(), { rodadas: 0, avisos: 0, erros: 0, puladas: 0 });
    await ok(voltar(c.credenciais));
    assert.equal((await rodarAutomacoes()).rodadas, 1);
  });
});

describe('LX8 — nenhuma exclusão fica de fora sem querer', () => {
  /** Apaga linha e NÃO passa pela lixeira → por quê. */
  const FORA = Object.freeze({
    'modules/adminMaike/adminService.js': 'códigos de recuperação do administrador do produto',
    'modules/assistente/assistenteConversa.js': 'conversa com o assistente: é da pessoa',
    'modules/assistente/documentos/documentosService.js': 'documento mandado para a conversa: é da pessoa, com prazo',
    'modules/canais/canalFila.js': 'fila e envios do WhatsApp, no fim do prazo de guarda',
    'modules/canais/esquecerPessoa.js': 'o número e as mensagens de quem excluiu a própria conta',
    'modules/canais/vinculoService.js': 'código do WhatsApp trocado por um novo',
    'modules/bebedouros/bebedouroRepository.js': 'só o DELETE; quem guarda é o serviço',
    'modules/catalogoGlobal/catalogoGlobalService.js': 'catálogo do produto, sem organização',
    'modules/conta/contaRepository.js': 'permissão da conta que saiu',
    'modules/gestao/centroService.js': 'vínculo desmarcado na edição do centro de custo',
    'modules/patrimonio/bemPatrimonialFilhos.js': 'produto aceito tirado na edição do bem',
    'modules/permissoes/permissaoRepository.js': 'permissão de usuário',
    'modules/estoqueLotesNota/estoqueLoteNotaRepository.js': 'a rota sempre recusa',
    'modules/movimentacoesEstoque/movimentacaoEstoqueRepository.js': 'a rota sempre recusa',
    'modules/movimentacoesPecuaria/movimentacaoPecuariaRepository.js': 'a rota sempre recusa',
    'modules/movimentacoesMapa/movimentacaoMapaRepository.js': 'a rota sempre recusa; a exclusão é a do ledger',
    'modules/suplementacaoEventos/suplementacaoEventoRepository.js': 'a rota sempre recusa',
    'modules/suplementacaoLotes/suplementacaoLoteRepository.js': 'a rota sempre recusa',
    'modules/rebanhoLedger/rebanhoLedgerExclusao.js': 'quem guarda é movimentacaoMapaExclusaoService',
    'modules/estoqueEntradas/entradaEstoqueService.js': 'despesas trocadas na edição; a exclusão guarda',
    'modules/estoqueRecalculo/estoqueExclusaoRecalculo.js': 'linhas técnicas do recálculo',
    'modules/lancamentosTarefa/tarefaComentarioRepository.js': 'responsável tirado na edição; o anexo é guardado pelo serviço',
    'modules/processosArea/processoAreaRepository.js': 'produtos trocados na edição; a exclusão é guardada pelo serviço',
    'modules/formulacoes/formulacaoRepository.js': 'linhas trocadas na edição; a exclusão é guardada pelo serviço',
    'modules/modelosProcesso/modeloProcessoRepository.js': 'etapas trocadas na edição; a exclusão é guardada pelo serviço',
    'modules/mapGeography/pontoReferenciaRepository.js': 'só o DELETE; quem guarda é o serviço',
  });

  test('cada arquivo que apaga linha guarda na lixeira, é o repositório de um serviço que guarda ou está na lista com o porquê', () => {
    const raiz = new URL('../src/', import.meta.url).pathname;
    const arquivos = readdirSync(join(raiz, 'modules'), { recursive: true }).map(String).filter((f) => f.endsWith('.js')).map((f) => `modules/${f.replaceAll('\\', '/')}`);
    const fonte = new Map(arquivos.map((f) => [f, readFileSync(join(raiz, f), 'utf8')]));
    const apaga = arquivos.filter((f) => /\b(?:tx|prisma|db|getPrismaClient\(\))\.\w+\.delete(?:Many)?\(/.test(fonte.get(f) ?? ''));
    assert.ok(apaga.length > 30);
    const pastaGuarda = (f) => arquivos.some((g) => g.startsWith(f.slice(0, f.lastIndexOf('/') + 1)) && (fonte.get(g) ?? '').includes('guardarNaLixeira('));
    const faltam = apaga.filter((f) => !(fonte.get(f) ?? '').includes('guardarNaLixeira(') && !(f.endsWith('Repository.js') && pastaGuarda(f)) && !(f in FORA));
    assert.deepEqual(faltam, [], 'chame guardarNaLixeira antes de apagar, ou explique aqui por que não vai para a lixeira');
  });
});
