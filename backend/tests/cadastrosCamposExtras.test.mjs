/**
 * D-PROD-748 — campos a mais nos cadastros que já existem, pelas rotas reais e contra PostgreSQL, nos cinco cadastros:
 * criar, ler, editar, histórico, permissão por campo, isolamento entre clientes e fazendas, aplicativo antigo, duas
 * pessoas ao mesmo tempo, lixeira, e o estoque igual antes e depois. A coluna só é lida e gravada num arquivo.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import { camposDoProduto } from '../../tests/apoio/definicoesDeTeste.js';
import { criarApp, encerrar, garantirEmpresaDeTeste, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma } from './makStudioApoio.mjs';

let app; let A; let B; let chamar; let criar; let publicar; let tipoDeBem;

const extensao = (alvo, campos, o = {}) => ({ formato: 1, tipo: 'extensao', alvo, nome: `Campos de ${alvo}`, campos, ...o });
const NOTA = { id: 'c_nota', tipo: 'texto_curto', rotulo: 'Nota' };
const SEGREDO = { id: 'c_combinado', tipo: 'monetario', rotulo: 'Valor combinado', grupo_acesso: 'g_valores' };
const GRUPOS = [{ id: 'g_valores', nome: 'Valores' }];
const paraTodos = async (quem, documento) => {
  let d = await criar(quem.admin, { documento });
  d = certo(await publicar(quem.admin, d)).definicao;
  return certo(await publicar(quem.admin, d, 'todos')).definicao;
};
const feito = (r, status = 201) => { assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
const motivo = (r) => [r.status, r.corpo.reason ?? r.corpo.details?.reason ?? r.corpo.code];
const historico = (entidade, id) => prisma().auditLog.findMany({ where: { entidade, entidade_id: id }, orderBy: { createdAt: 'asc' } });
let n = 0;

/** Como se cria, edita e lista cada cadastro. */
const CADASTROS = {
  produto: { url: '/produtos', entidade: 'Produto', modelo: 'produto', valores: true, novo: (e) => ({ empresa_id: e, nome_produto: `Produto ${n += 1}` }), nativo: { marca: 'Forte' }, lista: (e) => `/produtos/page?empresa_id=${e}`, tela: ['suporte-mapa', 'sup-produtos'] },
  setor: { url: '/setores', entidade: 'Setor', modelo: 'setor', valores: true, novo: (e) => ({ empresa_id: e, nome: `Setor ${n += 1}`, tipo: 'Próprio' }), nativo: { sigla: 'S1' }, lista: (e) => `/setores/page?empresa_id=${e}`, tela: ['manejo', 'pec-setores'] },
  local_estoque: { url: '/locais-estoque', entidade: 'LocalEstoque', modelo: 'localEstoque', valores: true, novo: () => ({ nome: `Depósito ${n += 1}` }), nativo: { descricao: 'ao lado do curral' }, lista: () => '/locais-estoque/page', tela: ['suporte-mapa', 'sup-locais'] },
  parceiro: { url: '/parceiros', entidade: 'Fornecedor', modelo: 'fornecedor', valores: false, novo: (e) => ({ empresa_id: e, nome: `Parceiro ${n += 1}`, tipo_pessoa: 'Jurídica', papeis: ['fornecedor'] }), nativo: { cidade: 'Sorriso' }, editar: (r) => ({ empresa_id: r.empresa_id }), um: (r) => `/parceiros/${r.id}?empresa_id=${r.empresa_id}`, lista: (e) => `/parceiros?empresa_id=${e}`, tela: ['gestao-rural', 'ges-parceiros'] },
  bem_patrimonial: { url: '/bens-patrimoniais', entidade: 'BemPatrimonial', modelo: 'bemPatrimonial', valores: false, novo: (e) => ({ empresa_id: e, nome: `Máquina ${n += 1}`, tipo_id: tipoDeBem }), nativo: { observacoes: 'perto do rio' }, editar: (r) => ({ empresa_id: r.empresa_id, versao: r.versao }), um: (r) => `/bens-patrimoniais/${r.id}?empresa_id=${r.empresa_id}`, lista: (e) => `/bens-patrimoniais?empresa_id=${e}`, tela: ['patrimonio', 'pat-bens-patrimoniais'] },
};

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  process.env[CHAVE] = '*';
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  B = await cena.montar();
  const tipos = certo(await chamar(A.admin, 'GET', '/bens-patrimoniais-opcoes/tipos?natureza=BENFEITORIA')).itens;
  tipoDeBem = tipos[0].id;
  for (const alvo of Object.keys(CADASTROS)) await paraTodos(A, alvo === 'produto' ? camposDoProduto() : extensao(alvo, [NOTA, SEGREDO], { grupos_acesso: GRUPOS }));
});
beforeEach(() => { process.env[CHAVE] = '*'; });
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

for (const [alvo, c] of Object.entries(CADASTROS)) {
  describe(`campos a mais em ${c.entidade}`, () => {
    const produto = alvo === 'produto';
    const [nota, valor] = produto ? ['c_registro', 'c_custo'] : ['c_nota', 'c_combinado'];
    const editar = (token, r, corpo) => chamar(token, 'PATCH', `${c.url}/${r.id}`, { ...(c.editar?.(r) ?? {}), ...corpo });
    const gravado = async (id) => (await prisma()[c.modelo].findUnique({ where: { id }, select: { extras: true } })).extras;

    test('nasce com os campos, aparece na lista, muda sozinho e fica no histórico do cadastro', async () => {
      const r = feito(await chamar(A.admin, 'POST', c.url, { ...c.novo(A.empresa.id), extras: { [nota]: 'um', [valor]: '10.5' }, extras_versao: 1 }));
      assert.deepEqual([r.extras, r.extras_versao], [{ [nota]: 'um', [valor]: '10.5' }, 1]);
      const item = certo(await chamar(A.admin, 'GET', c.lista(A.empresa.id))).items.find((x) => x.id === r.id);
      assert.deepEqual(item.extras, r.extras);
      if (c.um) assert.deepEqual(certo(await chamar(A.admin, 'GET', c.um(r))).extras, r.extras);

      const m = certo(await editar(A.admin, r, { extras: { [nota]: 'dois' }, extras_versao: 1 }));
      assert.deepEqual(m.extras, { [nota]: 'dois', [valor]: '10.5' });
      if (r.versao) assert.equal(m.versao, r.versao + 1, 'mudar só um campo a mais também muda a versão da máquina');
      const [criou, mudou] = await historico(c.entidade, r.id);
      const rotulo = produto ? 'Registro no ministério' : 'Nota';
      if (c.valores) {
        assert.equal(criou.dados_novos.campos_extras[rotulo], 'um');
        assert.deepEqual([mudou.dados_anteriores.campos_extras, mudou.dados_novos.campos_extras], [{ [rotulo]: 'um' }, { [rotulo]: 'dois' }]);
        certo(await editar(A.admin, m, { extras: { [valor]: '11' }, extras_versao: 1 }));
        // Só os campos e o que mudou neles: a hora do registro também pode ter "10.5" (19:19:10.592).
        const { dados_anteriores: de, dados_novos: para } = (await historico(c.entidade, r.id)).at(-1);
        const restrito = JSON.stringify([de, para], (chave, v) => (['created_date', 'updated_date'].includes(chave) ? undefined : v));
        assert.ok(restrito.includes('campos_extras') && !restrito.includes('10.5'), restrito);
      } else {
        assert.deepEqual([mudou.dados_novos.campos_extras, mudou.dados_novos.campos_alterados], [[rotulo], ['campos_extras']]);
        assert.ok(!JSON.stringify([criou, mudou]).includes('"dois"'), 'este histórico não guarda texto livre');
      }
    });

    test('o aplicativo antigo não conhece os campos e não apaga nada; repetir sem mudança não grava', async () => {
      const r = feito(await chamar(A.admin, 'POST', c.url, { ...c.novo(A.empresa.id), extras: { [nota]: 'fica' }, extras_versao: 1 }));
      const m = certo(await editar(A.admin, r, c.nativo));
      assert.deepEqual(m.extras, { [nota]: 'fica' });
      const antes = (await historico(c.entidade, r.id)).length;
      const igual = certo(await editar(A.admin, m, { extras: { [nota]: 'fica' }, extras_versao: 1 }));
      assert.equal(igual.versao, m.versao);
      if (r.versao || alvo === 'parceiro') assert.equal((await historico(c.entidade, r.id)).length, antes);
      const novo = feito(await chamar(A.admin, 'POST', c.url, c.novo(A.empresa.id)));
      assert.equal(await gravado(novo.id), null);
      assert.deepEqual([novo.extras, novo.extras_versao], [{}, 1]);
    });

    test('quem não tem o grupo não vê nem muda o campo restrito, e o valor dele não se perde', async () => {
      const [modulo_id, tela_id] = c.tela;
      const { token } = await A.pessoa([{ modulo_id, tela_id, visualizar: true, novo: true, editar: true }]);
      const r = feito(await chamar(A.admin, 'POST', c.url, { ...c.novo(A.empresa.id), extras: { [nota]: 'um', [valor]: '10.5' }, extras_versao: 1 }));
      const m = certo(await editar(token, r, { extras: { [nota]: 'dois' }, extras_versao: 1 }));
      assert.deepEqual(m.extras, { [nota]: 'dois' });
      assert.equal((await gravado(r.id))[valor], '10.5');
      const negado = await editar(token, m, { ...c.nativo, extras: { [valor]: '1' }, extras_versao: 1 });
      assert.deepEqual(motivo(negado), [400, 'extras_invalidos'], JSON.stringify(negado.corpo));
      const depois = await prisma()[c.modelo].findUnique({ where: { id: r.id } });
      assert.equal(depois[Object.keys(c.nativo)[0]] ?? null, null, 'a recusa desfaz tudo, também o campo do sistema');
      const soVe = await A.pessoa([{ modulo_id, tela_id, visualizar: true }]);
      assert.equal((await editar(soVe.token, r, { extras: { [nota]: 'x' }, extras_versao: 1 })).status, 403);
    });

    test('desligado para a pessoa, ou noutro cliente, o cadastro é o de sempre', async () => {
      const r = feito(await chamar(A.admin, 'POST', c.url, { ...c.novo(A.empresa.id), extras: { [nota]: 'um' }, extras_versao: 1 }));
      const doOutro = B.empresa.id;
      assert.ok(!('extras' in feito(await chamar(B.admin, 'POST', c.url, alvo === 'bem_patrimonial' ? { ...c.novo(doOutro), tipo_id: (await chamar(B.admin, 'GET', '/bens-patrimoniais-opcoes/tipos?natureza=BENFEITORIA')).corpo.itens[0].id } : c.novo(doOutro)))));
      const alheio = await editar(B.admin, { ...r, empresa_id: doOutro }, { extras: { [nota]: 'x' }, extras_versao: 1 });
      assert.equal(alheio.status, 404, JSON.stringify(alheio.corpo));
      delete process.env[CHAVE];
      const itens = certo(await chamar(A.admin, 'GET', c.lista(A.empresa.id))).items;
      assert.ok(itens.length && itens.every((x) => !('extras' in x)));
      assert.deepEqual(motivo(await editar(A.admin, r, { extras: { [nota]: 'x' }, extras_versao: 1 })), [400, 'extras_indisponiveis']);
      certo(await editar(A.admin, r, c.nativo));
      assert.deepEqual(await gravado(r.id), { [nota]: 'um' });
    });
  });
}

describe('regras de todos', () => {
  const novo = (extras, o = {}) => chamar(A.admin, 'POST', '/produtos', { ...CADASTROS.produto.novo(A.empresa.id), extras, extras_versao: 1, ...o });

  test('duas pessoas, cada uma num campo, ao mesmo tempo: ficam os dois', async () => {
    const r = feito(await novo({ c_registro: 'um' }));
    const [x, y] = await Promise.all([{ c_registro: 'dois' }, { c_dose: '3' }].map((extras) => chamar(A.admin, 'PATCH', `/produtos/${r.id}`, { extras, extras_versao: 1 })));
    certo(x); certo(y);
    assert.deepEqual((await prisma().produto.findUnique({ where: { id: r.id }, select: { extras: true } })).extras, { c_registro: 'dois', c_dose: '3' });
  });

  test('criar de novo com o id do aparelho devolve o mesmo, com os campos', async () => {
    const corpo = { ...CADASTROS.produto.novo(A.empresa.id), id: randomUUID(), extras: { c_registro: 'um' }, extras_versao: 1 };
    const [um, dois] = [feito(await chamar(A.admin, 'POST', '/produtos', corpo)), feito(await chamar(A.admin, 'POST', '/produtos', corpo))];
    assert.deepEqual(dois, um);
  });

  test('recusas: obrigatório, campo que não existe, cadastro de outra fazenda, sem versão e versão que não existe', async () => {
    const outra = `emp-${randomUUID().slice(0, 8)}`;
    await garantirEmpresaDeTeste(prisma(), A.c, outra);
    const daOutra = feito(await chamar(A.admin, 'POST', '/parceiros', CADASTROS.parceiro.novo(outra)));
    const daqui = feito(await chamar(A.admin, 'POST', '/parceiros', CADASTROS.parceiro.novo(A.empresa.id)));
    assert.deepEqual(motivo(await novo({ c_dose: '1' })), [400, 'extras_invalidos']);
    assert.deepEqual(motivo(await novo({ c_registro: '1', c_nada: '1' })), [400, 'extras_invalidos']);
    assert.deepEqual(motivo(await novo({ c_registro: '1', c_fornecedor: { id: daOutra.id } })), [400, 'registro_invalido']);
    assert.deepEqual(motivo(await novo({ c_registro: '1' }, { extras_versao: undefined })), [400, 'extras_sem_versao']);
    assert.deepEqual(motivo(await novo({ c_registro: '1' }, { extras_versao: 7 })), [400, 'versao_desconhecida']);
    const r = feito(await novo({ c_registro: '1', c_fornecedor: { id: daqui.id, rotulo: 'outro nome' } }));
    assert.deepEqual(r.extras.c_fornecedor, { id: daqui.id, rotulo: daqui.nome });
    const [d] = certo(await chamar(A.admin, 'GET', '/studio/definicoes')).definicoes.filter((x) => x.alvo === 'produto');
    const itens = certo(await chamar(A.admin, 'GET', `/studio/opcoes?modulo_id=${d.id}&empresa_id=${A.empresa.id}&campo_id=c_fornecedor`)).itens.map((i) => i.id);
    assert.ok(itens.includes(daqui.id) && !itens.includes(daOutra.id));
  });

  test('uma extensão por cadastro: a segunda é recusada pelo servidor', async () => {
    const r = await chamar(A.admin, 'POST', '/studio/definicoes', { operation_id: op(), documento: camposDoProduto() });
    assert.deepEqual([r.status, r.corpo.details?.motivo], [409, 'ja_existe'], JSON.stringify(r.corpo));
  });

  test('excluir e restaurar da lixeira devolve os campos', async () => {
    const r = feito(await novo({ c_registro: 'zz-reg', c_custo: '9' }));
    assert.equal((await app.inject({ method: 'DELETE', url: `/produtos/${r.id}`, headers: { authorization: `Bearer ${A.admin}` } })).statusCode, 204);
    const item = await prisma().itemLixeira.findFirst({ where: { cliente_id: A.c, registro_id: r.id } });
    const lista = await chamar(A.admin, 'GET', '/lixeira');
    assert.ok(!JSON.stringify(lista.corpo).includes('zz-reg'), 'a lista da lixeira não mostra o conteúdo');
    const volta = await chamar(A.admin, 'POST', `/lixeira/${item.id}/restaurar`, { operation_id: op() });
    assert.ok(volta.status < 300, JSON.stringify(volta.corpo));
    const { extras } = await prisma().produto.findFirst({ where: { cliente_id: A.c, nome_produto: r.nome_produto }, select: { extras: true } });
    assert.deepEqual(extras, { c_registro: 'zz-reg', c_custo: '9' });
  });

  test('saldo, custo e lotes ficam iguais antes e depois de preencher os campos', async () => {
    const p = feito(await novo({ c_registro: 'um' }));
    const local = feito(await chamar(A.admin, 'POST', '/locais-estoque', CADASTROS.local_estoque.novo()));
    const compra = certo(await chamar(A.admin, 'GET', '/estoque/motivos-entrada')).items.find((m) => m.nome === 'Compra').id;
    feito(await chamar(A.admin, 'POST', '/estoque/entradas', { empresa_id: A.empresa.id, operation_id: op(), motivo_id: compra, data_entrada: new Date().toISOString().slice(0, 10), itens: [{ produto_id: p.id, local_estoque_id: local.id, unidade: 'KG', quantidade: '10', custo_unitario: '3.5' }] }));
    const retrato = async () => JSON.stringify([
      await prisma().estoqueLoteNota.findMany({ where: { produto_id: p.id }, orderBy: { id: 'asc' } }), await prisma().movimentacaoEstoque.findMany({ where: { produto_id: p.id }, orderBy: { id: 'asc' } }),
      await prisma().produto.findUnique({ where: { id: p.id }, select: { estoque_atual: true, preco_custo: true, unidade_principal_estoque: true } }),
    ]);
    const antes = await retrato();
    certo(await chamar(A.admin, 'PATCH', `/produtos/${p.id}`, { extras: { c_registro: 'dois', c_custo: '99', c_dose: '2' }, extras_versao: 1 }));
    assert.equal(await retrato(), antes);
    assert.ok(antes.includes('3.5'));
  });
});

test('só um arquivo do servidor lê ou grava a coluna, e nenhuma outra consulta a traz', async () => {
  const p = await prisma().produto.findFirst({ where: { cliente_id: A.c } });
  assert.ok(p && !('extras' in p));
  const achados = readdirSync('backend/src', { recursive: true }).map(String).filter((f) => f.endsWith('.js') && /extras: true|"extras"|\.extras\b/.test(readFileSync(`backend/src/${f}`, 'utf8')));
  // O terceiro é texto gerado (os nomes dos campos das rotas), sem consulta nenhuma.
  const donos = ['database/prismaClient.js', 'plataforma/porta/camposExtras.js', 'conhecimentoProduto/conhecimento.gerado.js'];
  const outros = achados.filter((f) => !donos.includes(f) && /(produto|bemPatrimonial|fornecedor|setor|localEstoque|abastecimentoBem|apontamentoAtividade)[\s\S]{0,200}extras: true|"extras"/.test(readFileSync(`backend/src/${f}`, 'utf8')));
  assert.deepEqual(outros, []);
});
