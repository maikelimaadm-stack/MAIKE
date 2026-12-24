/** D-PROD-859 — desfazer uma importação, contra PostgreSQL real e pelas rotas reais: só sai o que ela criou, pela regra de excluir de cada cadastro. */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { montarTenant, prisma } from './gestaoP3Cenario.mjs';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';

let app;
let s;
const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;
const base = '/plataforma/importacoes';

const chamar = async (method, url, payload, token = s.token) => {
  const r = await app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, corpo: r.body ? r.json() : null };
};
const ok = async (p, status = 200) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
const corpoDoEnvio = (conteudo, { destino = 'produtos', nome = 'lista.csv', empresa = s.e1.id, ...extra } = {}) => ({ empresa_id: empresa, operation_id: `op-${randomUUID()}`, destino, nome, conteudo: Buffer.from(conteudo).toString('base64'), ...extra });
const enviar = (conteudo, o = {}, token = s.token) => ok(chamar('POST', base, corpoDoEnvio(conteudo, o), token), 201);
/** O que a tela faz: aceita a sugestão, com os acertos dados. */
const aceitar = (sugestao, { extra = [], ...o } = {}) => ({
  aba: sugestao.aba, cabecalho: sugestao.cabecalho,
  colunas: [...sugestao.colunas.filter((c) => c.sugestao.campo && !extra.some((e) => e.coluna === c.coluna)).map((c) => ({ coluna: c.coluna, campo: c.sugestao.campo })), ...extra], ...o,
});
const corresponder = (id, mapa, { empresa = s.e1.id, token = s.token } = {}) => chamar('PUT', `${base}/${id}/correspondencia`, { empresa_id: empresa, ...mapa }, token);
const simular = (id, { empresa = s.e1.id, token = s.token } = {}) => chamar('POST', `${base}/${id}/simular`, { empresa_id: empresa }, token);
const gravar = (id, simulacao, { empresa = s.e1.id, token = s.token, limite } = {}) => chamar('POST', `${base}/${id}/gravar`, { empresa_id: empresa, simulacao, confirmo: true, ...(limite ? { limite } : {}) }, token);
const linhas = async (id, q = '') => (await ok(chamar('GET', `${base}/${id}/linhas?empresa_id=${s.e1.id}${q}`))).linhas;
/** Do arquivo à simulação. */
const ateSimular = async (conteudo, o = {}, mapa = {}) => {
  const { importacao, sugestao } = await enviar(conteudo, o);
  const c = await ok(corresponder(importacao.id, aceitar(sugestao, mapa)));
  assert.ok(c.ok, JSON.stringify(c.problemas));
  const { importacao: i } = await ok(simular(importacao.id));
  return { id: importacao.id, digest: i.simulacao.digest, importacao: i, sugestao };
};
const pessoaDeProdutos = (acoes = {}) => s.conta({ modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ tela_id: 'sup-produtos', visualizar: true, novo: true, salvar: true, ...acoes }] });

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  s = await montarTenant(app);
  // O cenário numera os cadastros à mão; longe da sequência, que aqui anda de verdade.
  await prisma().$executeRaw`UPDATE "Produto" SET numero_produto = 'T' || numero_produto`;
  await prisma().$executeRaw`UPDATE "Fornecedor" SET numero_cadastro = 'T' || numero_cadastro`;
  await prisma().$executeRaw`UPDATE "LocalEstoque" SET numero_local = 'T' || numero_local`;
  await prisma().$executeRaw`UPDATE "Setor" SET numero_setor = 'T' || numero_setor`;
  await prisma().unidadeMedida.create({ data: { cliente_id: s.c, numero_unidade: '1', sigla: 'SC', descricao: 'SACA' } });
  await prisma().categoria.create({ data: { cliente_id: s.c, numero_categoria: '1', nome: 'Nutrição' } });
  await prisma().marca.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_marca: '1', nome: 'MARCA TESTE' } });
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
});
after(async () => {
  if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
  await limparBanco();
  await app.close();
  await encerrar();
});
beforeEach(async () => { await prisma().importacaoLinha.deleteMany(); await prisma().importacao.deleteMany(); await prisma().modeloDeImportacao.deleteMany(); });

/** Cada teste com os seus produtos e depósitos. */
const cenario = async (extras = {}) => {
  const q = randomUUID().slice(0, 6).toUpperCase();
  const deposito = async (nome) => prisma().localEstoque.create({ data: { cliente_id: s.c, numero_local: randomUUID().slice(0, 12), nome: `${nome} ${q}`, ativo: true } });
  const produto = async (nome, dados = {}) => prisma().produto.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_produto: randomUUID().slice(0, 12), nome_produto: `${nome} ${q}`, unidade_medida: 'KG', unidade_principal_estoque: 'KG', ativo: true, ...dados } });
  return { q, galpao: await deposito('GALPAO'), sala: await deposito('SALA'), sal: await produto('SAL'), oleo: await produto('OLEO', { unidade_medida: 'L', unidade_principal_estoque: 'L' }), vacina: await produto('VACINA', { controla_lote: true, controla_validade: true }), ...extras };
};
const destino = { destino: 'estoque_inicial' };
const entradasDe = (produtoId) => prisma().entradaEstoque.findMany({ where: { cliente_id: s.c, itens: { some: { produto_id: produtoId } } }, include: { itens: { orderBy: { ordem: 'asc' } } } });

const desfazer = (id, { depois, limite, token = s.token } = {}) => chamar('POST', `${base}/${id}/desfazer`, { empresa_id: s.e1.id, confirmo: true, ...(depois === undefined ? {} : { depois }), ...(limite ? { limite } : {}) }, token);
const importar = async (texto, o = {}, mapa = {}) => { const { id, digest } = await ateSimular(texto, o, mapa); const g = await ok(gravar(id, digest)); assert.ok(g.terminou, JSON.stringify(g)); return { id, importacao: g.importacao, linhas: await linhas(id, '&situacao=GRAVADA') }; };
const nomes = (q, ...n) => `Nome;Und;Preço\n${n.map((x) => `${x} ${q};KG;10`).join('\n')}`;
const quantos = (q) => prisma().produto.count({ where: { cliente_id: s.c, nome_produto: { endsWith: q } } });

describe('desfazer uma importação (D-PROD-859)', () => {
  test('produtos: sai o que ela criou e vai para a Lixeira; o usado e o mudado depois ficam, com o motivo', async () => {
    const q = randomUUID().slice(0, 6).toUpperCase();
    const x = await cenario();
    const { id, importacao, linhas: feitas } = await importar(nomes(q, 'LIVRE', 'USADO', 'MUDADO', 'OUTRO'));
    assert.deepEqual(importacao.desfazer, { jeito: 'exclui', quantas: 4 });
    const saldo = await importar(`Produto;Depósito;Quantidade;Custo\nUSADO ${q};GALPAO ${x.q};5;1`, destino);
    await ok(chamar('PATCH', `/produtos/${feitas[2].registro_id}`, { empresa_id: s.e1.id, estoque_minimo: 3 }));

    const r = await ok(desfazer(id));
    assert.deepEqual([r.desfeitas, r.ficaram, r.terminou, r.parou, r.importacao.desfazer], [2, 2, true, null, { jeito: 'exclui', quantas: 2 }], JSON.stringify(r));
    assert.deepEqual([r.importacao.relatorio.gravadas, r.importacao.relatorio.desfeitas, r.importacao.relatorio.ficaram], [4, 2, 2]);
    assert.equal(await quantos(q), 2);
    const ficaram = await linhas(id, '&situacao=FICOU');
    assert.deepEqual(ficaram.map((l) => l.numero), [3, 4]);
    assert.match(ficaram[0].avisos.find((a) => a.codigo === 'FICOU').mensagem, /movimenta|estoque/i);
    assert.match(ficaram[1].avisos.find((a) => a.codigo === 'FICOU').mensagem, /alguém mudou depois/);
    assert.equal(await prisma().itemLixeira.count({ where: { cliente_id: s.c, entidade: 'Produto', registro_id: { in: [feitas[0].registro_id, feitas[3].registro_id] } } }), 2);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: s.c, acao: 'importacao.desfazer', entidade_id: id } }), 1);

    // Repetir não desfaz de novo nem perde o motivo.
    const outra = await ok(desfazer(id));
    assert.deepEqual([outra.desfeitas, outra.ficaram, outra.terminou], [0, 2, true]);
    const { importacoes } = await ok(chamar('GET', `${base}?empresa_id=${s.e1.id}`));
    assert.equal(importacoes.find((i) => i.id === id).relatorio.desfeitas, 2);

    // A mesma planilha de novo: os que saíram entram, os que ficaram são repetidos.
    const { importacao: denovo } = await ateSimular(nomes(q, 'LIVRE', 'USADO', 'MUDADO', 'OUTRO'));
    assert.deepEqual([denovo.simulacao.por_situacao.PRONTA, denovo.simulacao.por_situacao.DUPLICADA], [2, 2]);

    // O saldo sai pela exclusão da entrada.
    const e = await ok(desfazer(saldo.id));
    assert.deepEqual([e.desfeitas, e.ficaram], [1, 0]);
    assert.equal(String((await prisma().produto.findUnique({ where: { cliente_id_id: { cliente_id: s.c, id: feitas[1].registro_id } } })).estoque_atual), '0');
  });

  test('o saldo de duas linhas é uma entrada só: as duas saem juntas', async () => {
    const x = await cenario();
    const { id } = await importar(`Produto;Depósito;Quantidade;Custo\nSAL ${x.q};GALPAO ${x.q};5;1\nSAL ${x.q};SALA ${x.q};7;1`, destino);
    const r = await ok(desfazer(id));
    assert.deepEqual([r.desfeitas, r.ficaram, r.importacao.desfazer], [2, 0, null]);
    assert.deepEqual((await entradasDe(x.sal.id)).map((e) => e.status), ['EXCLUIDA']);
  });

  test('em pedaços: cada chamada diz de onde continuar, e quem já existia e só mudou não é tocado', async () => {
    const q = randomUUID().slice(0, 6).toUpperCase();
    await importar(nomes(q, 'ANTIGO'));
    const { id, importacao } = await importar(`Nome;Und;Preço\nANTIGO ${q};KG;99\n${['A', 'B', 'C'].map((n) => `${n} ${q};KG;1`).join('\n')}`, {}, { atualizar: true });
    assert.deepEqual(importacao.desfazer, { jeito: 'exclui', quantas: 3 });
    const p1 = await ok(desfazer(id, { limite: 2 }));
    assert.deepEqual([p1.desfeitas, p1.terminou], [2, false]);
    const p2 = await ok(desfazer(id, { limite: 2, depois: p1.depois }));
    assert.deepEqual([p2.desfeitas, p2.terminou, p2.importacao.desfazer], [1, true, null]);
    assert.equal(await quantos(q), 1, 'o que já existia continua');
  });

  test('máquinas, depósitos, parceiros e setores: cada um pela regra da sua tela', async () => {
    const q = randomUUID().slice(0, 6).toUpperCase();
    const depositos = await importar(`Nome\nTULHA ${q}\nSILO ${q}`, { destino: 'depositos' });
    assert.deepEqual([(await ok(desfazer(depositos.id))).desfeitas, await prisma().localEstoque.count({ where: { cliente_id: s.c, nome: { endsWith: q } } })], [2, 0]);
    const maquinas = await importar(`Máquina;Tipo;Frota\nTRATOR ${q};Trator de pneus;T-${q}\nCARRO ${q};Caminhonete;C-${q}`, { destino: 'maquinas' });
    const aMao = maquinas.linhas[1].registro_id;
    await prisma().bemPatrimonial.update({ where: { id: aMao }, data: { nome: `CARRO NOVO ${q}` } });
    await prisma().auditLog.create({ data: { cliente_id: s.c, acao: 'update', entidade: 'BemPatrimonial', entidade_id: aMao, request_id: 'r' } });
    const m = await ok(desfazer(maquinas.id));
    assert.deepEqual([m.desfeitas, m.ficaram], [1, 1], JSON.stringify(await linhas(maquinas.id)));
    assert.deepEqual((await prisma().bemPatrimonial.findMany({ where: { cliente_id: s.c, nome: { endsWith: q } } })).map((x) => x.id), [aMao]);
    for (const [qual, texto, tabela] of [['parceiros', `Nome;Papel;Tipo de pessoa\nJOAO ${q};Fornecedor;Física`, 'fornecedor'], ['setores', `Nome\nRETIRO ${q}`, 'setor']]) {
      const { id, importacao } = await importar(texto, { destino: qual });
      assert.equal(importacao.desfazer.jeito, 'inativa', qual);
      assert.deepEqual([(await ok(desfazer(id))).desfeitas, (await prisma()[tabela].findFirst({ where: { cliente_id: s.c, nome: { endsWith: q } } })).ativo], [1, false], qual);
    }
  });

  test('o que já foi usado fica: setor com pasto, cadastro citado no Studio, e linha marcada depois da correção', async () => {
    const q = randomUUID().slice(0, 6).toUpperCase();
    const setores = await importar(`Nome\nCOM PASTO ${q}\nVAZIO ${q}`, { destino: 'setores' });
    await prisma().areaPastagem.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, setor_id: setores.linhas[0].registro_id, setor_nome: `COM PASTO ${q}`, numero_area: q, nome: `P ${q}`, tamanho_hectares: 1 } });
    const r = await ok(desfazer(setores.id));
    assert.deepEqual([r.desfeitas, r.ficaram], [1, 1]);
    assert.equal((await linhas(setores.id, '&situacao=FICOU'))[0].avisos.find((a) => a.codigo === 'FICOU').mensagem, 'já foi usado em outro lugar');

    const { id, linhas: feitas } = await importar(nomes(q, 'CITADO', 'CORRIGIDO', 'SOLTO'));
    await prisma().setor.update({ where: { id: setores.linhas[0].registro_id }, data: { extras: { c_1: { id: feitas[0].registro_id, rotulo: 'CITADO' } } } });
    await ok(chamar('PATCH', `/produtos/${feitas[1].registro_id}`, { empresa_id: s.e1.id, estoque_minimo: 3 }));
    // O servidor tinha caído: a linha só foi marcada depois da correção.
    await prisma().importacaoLinha.updateMany({ where: { importacao_id: id }, data: { gravada_em: new Date(Date.now() + 60_000) } });
    const p = await ok(desfazer(id));
    assert.deepEqual([p.desfeitas, p.ficaram], [1, 2], JSON.stringify(await linhas(id)));

    // O setor que o desfazer inativou não atrapalha: a planilha corrigida entra de novo. O que alguém inativou é repetição, e a linha diz.
    await prisma().setor.update({ where: { id: setores.linhas[0].registro_id }, data: { ativo: false } });
    const { id: outra } = await ateSimular(`Nome\nVAZIO ${q}\nCOM PASTO ${q}`, { destino: 'setores' });
    const [volta, parada] = await linhas(outra);
    assert.deepEqual([volta.situacao, volta.motivos, parada.situacao], ['PRONTA', [], 'DUPLICADA']);
    assert.match(parada.motivos[0].mensagem, /, inativo\)/);
  });

  test('enquanto outra planilha grava no mesmo cadastro, espera; o mesmo arquivo de novo diz que foi desfeito', async () => {
    const q = randomUUID().slice(0, 6).toUpperCase();
    const { id } = await importar(nomes(q, 'UM'));
    const { id: outra, digest } = await ateSimular(nomes(q, 'DOIS', 'TRES'));
    await ok(gravar(outra, digest, { limite: 1 }));
    await prisma().importacao.update({ where: { id: outra }, data: { gravando_ate: new Date(Date.now() + 60_000) } });
    assert.equal((await desfazer(id)).corpo.details.motivo, 'outra_gravando');
    await prisma().importacao.update({ where: { id: outra }, data: { gravando_ate: null } });
    await ok(desfazer(id));
    const { importacao } = await enviar(nomes(q, 'UM'));
    assert.match(importacao.avisos.join(), /já foi importado em .*, e desfeito depois/);
  });

  test('sem poder excluir, sem ter terminado, de outra fazenda: não desfaz', async () => {
    const q = randomUUID().slice(0, 6).toUpperCase();
    const { id } = await importar(nomes(q, 'SOZINHO'));
    const colega = await pessoaDeProdutos();
    assert.equal((await ok(chamar('GET', `${base}/${id}?empresa_id=${s.e1.id}`, null, colega.token))).importacao.desfazer, null);
    assert.equal((await desfazer(id, { token: colega.token })).status, 403);
    const pode = await pessoaDeProdutos({ excluir: true });
    assert.equal((await ok(desfazer(id, { token: pode.token }))).desfeitas, 1);
    const { id: aberta } = await ateSimular(nomes(q, 'ABERTA'));
    assert.equal((await desfazer(aberta)).status, 409);
    assert.equal((await desfazer('nao-existe')).status, 404);
  });
});
