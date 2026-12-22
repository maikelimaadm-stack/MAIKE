/**
 * D-PROD-703 — a edição guarda só o que mudou (7 entidades, lista fechada), a vazia não grava linha; o rateio do cocho em
 * bloco registra e numera; os motivos do estoque gravam e auditam juntos. PostgreSQL real descartável, dados sintéticos.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { registrarEvento, registrarEventosEmLote } from '../src/modules/auditoria/auditService.js';
import { ENTIDADES_SO_O_QUE_MUDOU, camposQueMudaram } from '../src/modules/auditoria/soOQueMudou.js';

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
beforeEach(limparBanco);

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const cli = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: cli, numero_empresa: 1, apelido: 'E1', nome: `Fazenda ${cli}`, fuso_horario: 'America/Sao_Paulo' } });
  const ok = async (method, url, payload, status) => {
    const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
    assert.equal(r.statusCode, status ?? (method === 'POST' ? 201 : 200), `${method} ${url}: ${r.body}`);
    return r.statusCode === 204 ? null : r.json();
  };
  const setor = await ok('POST', '/setores', { empresa_id: e.id, nome: 'SETOR 1', tipo: 'Próprio' });
  const linhas = (entidade, id) => prisma().auditLog.findMany({ where: { cliente_id: cli, entidade, entidade_id: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const contexto = { requestId: 'teste', auth: { clienteId: cli, usuarioId: adm.usuario.id, login: 'x' } };
  return { cli, adm, token, e, setor, ok, linhas, contexto };
};
const pontos = Array.from({ length: 60 }, (_, i) => [-54.2 - (i % 7) / 1000, -19.5 - i / 1000]);
const poligono = { type: 'Polygon', coordinates: [pontos] };

describe('só o que mudou', () => {
  test('cadastros do mapa e tarefa: a linha leva id, fazenda e o campo; a edição igual não grava nem muda a versão', async () => {
    const x = await cenario();
    const base = { empresa_id: x.e.id };
    const imagem = (n) => `data:image/png;base64,${Buffer.from(`imagem ${n}`.repeat(50)).toString('base64')}`;
    const casos = [
      { entidade: 'AreaPastagem', url: '/areas-pastagem', corpo: { ...base, nome: 'PASTO 1', setor_id: x.setor.id, tamanho_hectares: 12.5, coordenadas: poligono }, muda: { nome: 'PASTO NOVO' }, versao: true },
      { entidade: 'PontoReferencia', url: '/pontos-referencia', corpo: { ...base, nome: 'COCHO 1', tipo: 'Cocho' }, muda: { nome: 'COCHO NOVO' }, versao: true },
      { entidade: 'LinhaGeografica', url: '/linhas-geograficas', corpo: { ...base, nome: 'ESTRADA 1', tipo: 'Estrada' }, muda: { nome: 'ESTRADA NOVA' }, versao: true },
      { entidade: 'ConfiguracaoIcone', url: '/configuracao-icones', corpo: { tipo_entidade: 'Ponto', categoria: 'COCHO', icone_url: imagem(1), cor_padrao: '#10b981' }, muda: { cor_padrao: '#000000' } },
      { entidade: 'Bebedouro', url: '/bebedouros', corpo: { ...base, nome: 'BEBEDOURO 1', tipo: 'Australiano' }, muda: { nome: 'BEBEDOURO NOVO' } },
      { entidade: 'LancamentoTarefa', url: '/lancamentos-tarefa', corpo: { ...base, titulo: 'ARRUMAR CERCA', fotos: [imagem(2)] }, muda: { titulo: 'ARRUMAR PORTEIRA' }, versao: true },
    ];
    for (const { entidade, url, corpo, muda, versao } of casos) {
      const criado = await x.ok('POST', url, corpo);
      const [campo] = Object.keys(muda);
      await x.ok('PATCH', `${url}/${criado.id}`, muda);
      const igual = await x.ok('PATCH', `${url}/${criado.id}`, muda);
      const [criacao, edicao, ...resto] = await x.linhas(entidade, criado.id);
      assert.equal(resto.length, 0, `${entidade}: a edição igual não grava linha`);
      assert.ok(Object.keys(criacao.dados_novos).length > 5, `${entidade}: a criação continua inteira`);
      const comum = { id: criado.id, empresa_id: criado.empresa_id ?? null };
      assert.deepEqual(edicao.dados_anteriores, { ...comum, [campo]: criado[campo] }, entidade);
      assert.deepEqual(edicao.dados_novos, { ...comum, [campo]: muda[campo], campos_alterados: [campo] }, entidade);
      if (versao) {
        const conflito = await app.inject({ method: 'PATCH', url: `${url}/${criado.id}`, headers: { authorization: `Bearer ${x.token}` }, payload: { [campo]: 'OUTRO', versao_esperada: igual.updated_date } });
        assert.equal(conflito.statusCode, 200, `${entidade}: ${conflito.body}`);
      }
    }
  });

  test('a edição igual não toca a linha: quem abriu antes dela ainda grava, sem conflito falso', async () => {
    const x = await cenario();
    const p = await x.ok('POST', '/pontos-referencia', { empresa_id: x.e.id, nome: 'P', tipo: 'Cocho' });
    const depois = await x.ok('PATCH', `/pontos-referencia/${p.id}`, { nome: 'P' });
    assert.equal(depois.updated_date, p.updated_date);
    await x.ok('PATCH', `/pontos-referencia/${p.id}`, { nome: 'Q', versao_esperada: p.updated_date });
  });

  test('registro mais antigo que a trilha: a primeira edição entra inteira, a seguinte só com o que mudou', async () => {
    const x = await cenario();
    const area = await prisma().areaPastagem.create({ data: { cliente_id: x.cli, empresa_id: x.e.id, setor_id: x.setor.id, setor_nome: x.setor.nome, numero_area: '77', nome: 'ANTIGA', tamanho_hectares: 10 } });
    await x.ok('PATCH', `/areas-pastagem/${area.id}`, { nome: 'ANTIGA 2' });
    await x.ok('PATCH', `/areas-pastagem/${area.id}`, { nome: 'ANTIGA 3' });
    const [a, b] = await x.linhas('AreaPastagem', area.id);
    assert.ok(Object.keys(a.dados_anteriores).length > 10 && Object.keys(a.dados_novos).length > 10);
    assert.equal(a.dados_novos.campos_alterados, undefined);
    assert.deepEqual(b.dados_novos, { id: area.id, empresa_id: x.e.id, nome: 'ANTIGA 3', campos_alterados: ['nome'] });
  });

  test('da criação para a frente, as linhas refazem o registro de hoje', async () => {
    const x = await cenario();
    const a = await x.ok('POST', '/areas-pastagem', { empresa_id: x.e.id, nome: 'PASTO 1', setor_id: x.setor.id, tamanho_hectares: 12.5, coordenadas: poligono });
    await x.ok('PATCH', `/areas-pastagem/${a.id}`, { nome: 'PASTO 2', tamanho_hectares: 13 });
    await x.ok('PATCH', `/areas-pastagem/${a.id}`, { coordenadas: { ...poligono, coordinates: [pontos.slice(0, 5)] } });
    const [criacao, ...edicoes] = await x.linhas('AreaPastagem', a.id);
    const estado = edicoes.reduce((s, l) => ({ ...s, ...Object.fromEntries(l.dados_novos.campos_alterados.map((c) => [c, l.dados_novos[c]])) }), criacao.dados_novos);
    const hoje = (await x.ok('GET', '/areas-pastagem')).find((r) => r.id === a.id);
    for (const c of Object.keys(criacao.dados_novos).filter((c) => c !== 'updated_date')) assert.deepEqual(estado[c], hoje[c] ?? null, c);
  });

  test('grupo do rebanho: o primeiro manejo grava o retrato inteiro, os seguintes só o que mudou', async () => {
    const x = await cenario();
    const pasto = (nome) => x.ok('POST', '/areas-pastagem', { empresa_id: x.e.id, nome, setor_id: x.setor.id, tamanho_hectares: 10 });
    const [a, b] = [await pasto('PASTO A'), await pasto('PASTO B')];
    // A entrada de animais cria o grupo sem linha própria na trilha (a linha é da entrada): a base é o primeiro manejo.
    await x.ok('POST', '/lotes', {
      empresa_id: x.e.id, nome: 'L1', quantidade_cabecas: 10, categoria: 'Vaca', sexo: 'Fêmea', setor_id: x.setor.id, area_destino_id: a.id, area_atual_id: a.id, data_entrada: '2026-10-25', tipo: 'Compra', status: 'Ativo', peso_medio_kg: 400,
    });
    const origem = await prisma().posicaoRebanho.findFirst({ where: { cliente_id: x.cli, area_id: a.id } });
    const mover = (n) => x.ok('POST', '/rebanho/comandos/transferencia', { operation_id: `op-${x.cli}-${n}`, empresa_id: x.e.id, area_destino_id: b.id, data_movimentacao: '2026-11-01', itens: [{ posicao_id: origem.id, quantidade: n }] });
    for (const n of [1, 2, 3]) await mover(n);
    const [primeira, ...outras] = await x.linhas('PosicaoRebanho', origem.id);
    assert.ok(Object.keys(primeira.dados_novos).length > 15 && !primeira.dados_novos.campos_alterados);
    assert.deepEqual(outras.map((l) => [l.dados_anteriores, l.dados_novos]), [
      [{ id: origem.id, empresa_id: x.e.id, quantidade_cabecas: 9 }, { id: origem.id, empresa_id: x.e.id, quantidade_cabecas: 7, campos_alterados: ['quantidade_cabecas'] }],
      [{ id: origem.id, empresa_id: x.e.id, quantidade_cabecas: 7 }, { id: origem.id, empresa_id: x.e.id, quantidade_cabecas: 4, campos_alterados: ['quantidade_cabecas'] }],
    ]);
  });

  test('a lista é fechada: as entidades com leitor do retrato, e qualquer outra, gravam inteiro', async () => {
    const x = await cenario();
    for (const proibida of ['Lote', 'SuplementacaoEvento', 'SuplementacaoLote', 'EstoqueLoteNota', 'Produto']) assert.ok(!ENTIDADES_SO_O_QUE_MUDOU.includes(proibida));
    assert.equal(ENTIDADES_SO_O_QUE_MUDOU.length, 7);
    const antes = { id: 'r1', nome: 'A', saldo: 1 };
    for (const entidade of ['Lote', 'Produto', 'EntidadeNova']) {
      await registrarEvento(x.contexto, { acao: 'create', entidade, entidadeId: 'r1', dadosNovos: antes });
      await registrarEvento(x.contexto, { acao: 'update', entidade, entidadeId: 'r1', dadosAnteriores: antes, dadosNovos: antes });
      const [, l] = await x.linhas(entidade, 'r1');
      assert.deepEqual([l.dados_anteriores, l.dados_novos], [antes, antes], entidade);
    }
  });

  test('no lote de eventos: criação e edição juntas, contexto do comando, ordem e responsável com o id ao lado', async () => {
    const x = await cenario();
    const a = { id: 't1', empresa_id: 'e', titulo: 'A', responsavel: 'Ana', responsavel_id: 'u1', updated_date: 'x' };
    const b = { ...a, responsavel: 'Beto', updated_date: 'y' };
    const ev = (acao, id, dadosAnteriores, dadosNovos) => ({ acao, entidade: 'PontoReferencia', entidadeId: id, dadosAnteriores, dadosNovos });
    const r = await registrarEventosEmLote(x.contexto, [
      ev('create', 't1', undefined, a), ev('update', 't1', a, { ...b, comando: 'renomear' }), ev('update', 't2', a, { ...a, updated_date: 'z', comando: 'nada' }), ev('update', 't3', a, b), ev('delete', 't1', b, undefined),
    ], prisma());
    assert.equal(r.count, 4);
    const [, edicao, exclusao] = await x.linhas('PontoReferencia', 't1');
    assert.deepEqual(edicao.dados_novos, { id: 't1', empresa_id: 'e', responsavel: 'Beto', responsavel_id: 'u1', comando: 'renomear', campos_alterados: ['responsavel'] });
    assert.deepEqual(exclusao.dados_anteriores, b);
    assert.equal((await x.linhas('PontoReferencia', 't2')).length, 0);
    assert.deepEqual((await x.linhas('PontoReferencia', 't3'))[0].dados_novos, b, 'sem retrato na trilha: inteiro');
    assert.deepEqual(camposQueMudaram({ a: { x: 1, y: 2 }, b: null, c: '1' }, { a: { y: 2, x: 1 }, c: 1 }), ['c'], 'ordem das chaves e ausente × nulo não são mudança');
  });
});

describe('o que faltava registrar', () => {
  test('rateio do cocho em bloco: uma linha e um número por registro, como na criação unitária', async () => {
    const x = await cenario();
    const registro = (d) => ({ empresa_id: x.e.id, data_lancamento: d, cabecas_na_area: 10 });
    const um = await x.ok('POST', '/suplementacao-lotes', registro('2026-10-01'));
    const varios = await x.ok('POST', '/suplementacao-lotes/bulk', { registros: [registro('2026-10-02'), registro('2026-10-03')] });
    const numeros = [];
    for (const r of [um, ...varios]) {
      const linhas = await x.linhas('SuplementacaoLote', r.id);
      assert.deepEqual(linhas.map((l) => [l.acao, l.usuario_id]), [['create', x.adm.usuario.id]]);
      assert.deepEqual(linhas[0].dados_novos, r);
      numeros.push((await x.ok('GET', `/registros-globais/SuplementacaoLote/${r.id}`)).id_global);
    }
    assert.deepEqual(numeros, [numeros[0], numeros[0] + 1, numeros[0] + 2]);
    // tudo ou nada: um registro recusado não deixa linha nem número dos outros
    const antes = await prisma().auditLog.count();
    const r = await app.inject({ method: 'POST', url: '/suplementacao-lotes/bulk', headers: { authorization: `Bearer ${x.token}` }, payload: { registros: [registro('2026-10-04'), { ...registro('2026-10-04'), empresa_id: 'inventada' }] } });
    assert.ok(r.statusCode >= 400);
    assert.equal(await prisma().auditLog.count(), antes);
  });

  for (const [nome, url, modelo, acao] of /** @type {const} */ ([
    ['entrada', '/estoque/motivos-entrada', 'motivoEntradaEstoque', 'motivo_entrada_estoque'],
    ['saída', '/estoque/motivos-saida', 'motivoSaidaEstoque', 'motivo_saida_estoque'],
  ])) {
    test(`motivo de ${nome}: sem a linha na trilha, o cadastro também não fica`, async () => {
      const x = await cenario();
      const m = await x.ok('POST', url, { nome: 'Permuta' });
      const chamar = (method, caminho, payload) => app.inject({ method, url: caminho, headers: { authorization: `Bearer ${x.token}` }, payload });
      const db = /** @type {any} */ (prisma());
      await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT teste_sem_motivo CHECK (acao NOT LIKE '${acao}.%') NOT VALID`);
      try {
        assert.equal((await chamar('POST', url, { nome: 'Ajuste de safra' })).statusCode, 500);
        assert.equal((await chamar('PATCH', `${url}/${m.id}`, { nome: 'Permuta 2' })).statusCode, 500);
      } finally {
        await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT teste_sem_motivo');
      }
      const nomes = (await db[modelo].findMany({ where: { cliente_id: x.cli } })).map((r) => r.nome);
      assert.ok(nomes.includes('Permuta') && !nomes.includes('Permuta 2') && !nomes.includes('Ajuste de safra'), nomes.join());
      await x.ok('PATCH', `${url}/${m.id}`, { nome: 'Permuta 3' });
      assert.equal((await chamar('POST', url, { nome: 'permuta 3' })).statusCode, 409, 'o nome repetido segue 409');
      assert.deepEqual((await prisma().auditLog.findMany({ where: { cliente_id: x.cli, entidade_id: m.id }, orderBy: { createdAt: 'asc' } })).map((l) => l.acao), [`${acao}.criar`, `${acao}.editar`]);
    });
  }
});
