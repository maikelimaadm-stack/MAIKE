/**
 * D-PROD-867 — a leitura de um módulo criado com muitos registros: o que o índice corta é o que o motor cortaria, nenhum a menos;
 * só sai do banco o que a conta usa; e quem não cabe é recusado antes de ler. Contra PostgreSQL real.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { corteDaCondicao } from '../../compartilhado/makStudio/index.js';
import { compilarCondicao } from '../../compartilhado/plataforma/index.js';
import { camposDoMotor } from '../src/plataforma/catalogoDados/catalogoDados.js';
import { lerFonte } from '../src/plataforma/catalogoDados/leitorFonte.js';
import { fontesDoStudio } from '../src/plataforma/porta/leiturasStudio.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma } from './makStudioApoio.mjs';

const HOJE = '2027-03-10';
const DOC = {
  formato: 1, tipo: 'modulo', nome: 'Encomenda', nome_plural: 'Encomendas', titulo: ['c_nome'],
  campos: [
    { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true, filtro: true }, { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true, filtro: true }, { id: 'c_entrega', tipo: 'data', rotulo: 'Entrega' },
    { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', filtro: true, opcoes: [{ id: 'o_a', rotulo: 'Pedido' }, { id: 'o_b', rotulo: 'Entregue' }, { id: 'o_c', rotulo: 'PEDIDO' }] },
    { id: 'c_solta', tipo: 'lista', rotulo: 'Sem filtro', opcoes: [{ id: 'o_x', rotulo: 'X' }, { id: 'o_y', rotulo: 'Y' }] },
    { id: 'c_valor', tipo: 'decimal', rotulo: 'Valor', filtro: true }, { id: 'c_pago', tipo: 'sim_nao', rotulo: 'Pago', filtro: true }, { id: 'c_quando', tipo: 'data_hora', rotulo: 'Quando', filtro: true },
    { id: 'c_cliente', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Cliente' }, { id: 'c_obs', tipo: 'texto_longo', rotulo: 'Obs' },
  ],
};
const se = (campo, o, valor) => ({ campo, op: o, ...(valor === undefined ? {} : { valor }) });
let app; let A; let modulo; let parceiros; let chamar;
const leitura = (pedido, espiar = () => {}) => prisma().$transaction(async (tx) => {
  const [fonte] = await fontesDoStudio(tx, { auth: { clienteId: A.c, usuarioId: A.usuario.id, login: A.usuario.login } }, A.empresa.id);
  const visto = new Proxy(tx, { get: (alvo, k) => (k === '$queryRaw' ? async (...a) => { const r = await tx.$queryRaw(...a); if (r[0]?.texto !== undefined) espiar(r); return r; } : alvo[k]) });
  return { fonte, linhas: await lerFonte(fonte, { tx: visto, clienteId: A.c, empresaId: A.empresa.id, hoje: HOJE, com_id: true, ...pedido }) };
});
const mudar = async (m, acao, r, extra = {}) => certo(await chamar(A.admin, 'POST', '/studio/registros', { operation_id: op(), modulo_id: modulo.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: r.id, versao_registro: r.versao, acao, ...extra })).registro;

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar } = cena);
  A = await cena.montar();
  const teste = certo(await cena.publicar(A.admin, await cena.criar(A.admin, { documento: { ...DOC, fluxo: { confirmacao: true } } }))).definicao;
  modulo = certo(await cena.publicar(A.admin, teste, 'todos')).definicao;
  parceiros = [];
  for (const n of ['1', '2']) parceiros.push(await prisma().fornecedor.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_cadastro: `90${n}`, nome: `Cliente ${n}`, tipo_pessoa: 'Jurídica' } }));
  for (let i = 0; i < 24; i += 1) {
    const de = (lista) => lista[i % lista.length];
    const r = await chamar(A.admin, 'POST', '/studio/registros', {
      operation_id: op(), modulo_id: modulo.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: randomUUID(), acao: 'criar',
      valores: {
        c_nome: `N${i}`, c_data: `2027-03-${String(1 + (i % 20)).padStart(2, '0')}`, c_entrega: de(['2027-03-10', null, '2027-04-01']), c_etapa: de(['o_a', 'o_b', 'o_c', null]), c_solta: de(['o_x', 'o_y']), c_valor: de(['10', '10.5', '-3', null, '100']),
        c_pago: de([true, false, null]), c_quando: de(['2027-03-10T03:30:00.000Z', null]), c_cliente: de([{ id: parceiros[0].id }, { id: parceiros[1].id }, null]), c_obs: 'x'.repeat(50),
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.corpo));
    if (i % 6 === 0) await mudar(modulo, 'confirmar', r.corpo.registro);
    if (i % 11 === 10) await mudar(modulo, 'cancelar', await mudar(modulo, 'confirmar', r.corpo.registro), { motivo: 'desistiu' });
  }
});
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('o corte pelo índice', () => {
  const casos = () => ({
    'escolha pelo código': [se('c_etapa', 'igual', 'o_b')], 'escolha pelo nome, com dois iguais': [se('c_etapa_nome', 'igual', 'Pedido')], 'uma lista de nomes': [se('c_etapa_nome', 'em', ['Entregue', 'PEDIDO'])],
    'situação do registro': [se('situacao', 'igual', 'Confirmado')], 'sim ou não': [se('c_pago', 'igual', false)], 'número maior e menor': [se('c_valor', 'maior', '10'), se('c_valor', 'menor', '100')], 'número entre': [se('c_valor', 'entre', ['-3', '10'])],
    'data de hoje': [se('c_data', 'igual', { hoje: true })], 'data até daqui a dois dias': [se('c_data', 'menor_igual', { hoje: true, dias: 2 })], 'cadastro': [se('c_cliente', 'igual', parceiros[0].id)],
    'um ou outro': [{ ou: [se('c_etapa', 'igual', 'o_b'), se('c_valor', 'igual', '100')] }],
  });
  const soDoMotor = () => ({
    'diferente': se('c_etapa', 'diferente', 'o_b'), 'vazio': se('c_valor', 'vazio'), 'nao': { nao: se('c_etapa', 'igual', 'o_b') }, 'campo sem filtro': se('c_solta', 'igual', 'o_x'), 'data sem filtro': se('c_entrega', 'igual', HOJE),
    'dia de uma data com hora': se('c_quando_dia', 'igual', HOJE), 'texto': se('c_nome', 'comeca_com', 'N1'), 'outro campo': se('c_data', 'menor', { campo: 'c_entrega' }), 'um ou outro, com um que não corta': { ou: [se('c_etapa', 'igual', 'o_b'), se('c_nome', 'igual', 'N3')] },
  });
  const conferir = async (condicao, cortou) => {
    const campos = ['c_nome', 'c_valor'];
    const { fonte } = await leitura({ campos: ['numero'] });
    const todas = (await leitura({ campos: fonte.campos.map((c) => c.id) })).linhas;
    const serve = compilarCondicao(condicao, { campos: camposDoMotor(fonte.campos) }, { hoje: HOJE });
    let lidas = 0;
    const { linhas } = await leitura({ campos, condicao }, (r) => { lidas += r.length; });
    const certas = todas.filter((l) => serve(l)).map((l) => l._id);
    assert.deepEqual(linhas.map((l) => l._id), certas);
    assert.ok(certas.length > 0 && certas.length < todas.length, 'o caso separa alguma coisa');
    assert.equal(lidas < todas.length, cortou, `${lidas} de ${todas.length}`);
  };
  test('traz do banco só os que servem, e a resposta é a do motor', async () => {
    for (const [nome, e] of Object.entries(casos())) await conferir({ e }, true).catch((erro) => { throw new Error(`${nome}: ${erro.message}`, { cause: erro }); });
  });
  test('o que o índice não responde fica inteiro para o motor', async () => {
    for (const [nome, condicao] of Object.entries(soDoMotor())) {
      assert.equal(corteDaCondicao(DOC, condicao, HOJE), null, nome);
      await conferir(condicao, false).catch((erro) => { throw new Error(`${nome}: ${erro.message}`, { cause: erro }); });
    }
  });
  test('com o índice de uma versão anterior, o corte não vale: nenhum registro falta', async () => {
    const versao = await prisma().definicaoVersao.findFirst({ where: { definicao_id: modulo.id, numero: 1 } });
    await prisma().definicaoVersao.create({ data: { ...versao, id: undefined, numero: 99, documento: { ...versao.documento, campos: versao.documento.campos.map((c) => (c.id === 'c_etapa' ? { ...c, filtro: false } : c)) } } });
    const [um] = await prisma().registroStudio.findMany({ where: { definicao_id: modulo.id, valores: { path: ['c_etapa'], equals: 'o_b' }, situacao: { not: 'cancelado' } }, take: 1 });
    await prisma().registroStudio.update({ where: { id: um.id }, data: { versao_indice: 99 } });
    const guardado = await prisma().registroStudioIndice.findMany({ where: { registro_id: um.id, campo_id: 'c_etapa' } });
    await prisma().registroStudioIndice.deleteMany({ where: { registro_id: um.id, campo_id: 'c_etapa' } });
    try {
      assert.ok((await leitura({ campos: ['c_nome'], condicao: se('c_etapa', 'igual', 'o_b') })).linhas.some((l) => l._id === um.id));
    } finally {
      await prisma().registroStudio.update({ where: { id: um.id }, data: { versao_indice: 1 } });
      await prisma().registroStudioIndice.createMany({ data: guardado });
    }
  });
});

test('só sai do banco o que a conta usa, e o dia do período vem junto', async () => {
  let vistos = [];
  const { linhas } = await leitura({ campos: ['c_valor', 'c_etapa_nome'], periodo: { de: '2027-03-01', ate: '2027-03-05' } }, (r) => { vistos = r.map((x) => Object.keys(JSON.parse(x.texto)).sort()); });
  assert.deepEqual([...new Set(vistos.map(String))], ['c_data,c_etapa,c_valor']);
  assert.ok(linhas.length && linhas.every((l) => l.c_data >= '2027-03-01' && l.c_data <= '2027-03-05'));
});

test('o que não cabe é recusado sem ler nenhum; o que cabe certinho passa', async () => {
  let leu = false;
  const total = (await leitura({ campos: ['numero'] })).linhas.length;
  await assert.rejects(leitura({ campos: ['numero'], limite: total - 1 }, () => { leu = true; }), { codigo: 'CONSULTA_GRANDE_DEMAIS' });
  assert.equal(leu, false);
  assert.equal((await leitura({ campos: ['numero'], limite: total })).linhas.length, total);
  assert.equal((await leitura({ campos: ['numero'], limite: total - 1, condicao: se('c_etapa', 'igual', 'o_b') })).linhas.length < total, true, 'o limite conta só o que a condição deixa passar');
});
