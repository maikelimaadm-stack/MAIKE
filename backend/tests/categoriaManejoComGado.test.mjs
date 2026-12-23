/**
 * O cadastro da categoria de manejo e a entrada de animais valem para o gado que já está no pasto (erros B-05, B-08,
 * B-11 a B-14). PostgreSQL real e HTTP autenticado.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, ativacaoJaFeita, criarCurvaGanhoDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
let app; const prisma = () => getPrismaClient();
before(async () => { app = await criarApp(); await app.ready(); });
after(async () => { await app.close(); await encerrar(); });
beforeEach(async () => { await limparBanco(); });
const req = (m, url, token, payload) => app.inject({ method: m, url, headers: { authorization: `Bearer ${token}` }, ...(payload !== undefined ? { payload } : {}) });
const opId = () => `op-${randomUUID()}`;
const ok = async (r, st = 201) => { const x = await r; assert.equal(x.statusCode, st, x.body); return x.json(); };
const BOI = 'Boi 25 a 36 meses';
const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const emp = async (n) => criarEmpresaNoLedger(p, { data: { cliente_id: adm.cliente.id, numero_empresa: n, fuso_horario: 'America/Sao_Paulo', apelido: `FAZ${n}`, nome: `Fazenda ${n}` } });
  const empresa = await emp(1);
  const outra = await emp(2);
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n, nome, extra = {}) => p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10, ...extra } });
  const c = { cliente: adm.cliente, tok, empresa, outra, setor, A: await area(1, 'PASTO A'), B: await area(2, 'PASTO B'), inativa: await area(3, 'PASTO INATIVO', { ativo: false }) };
  const at = await ok(ativacaoJaFeita({ operation_id: opId(), empresa_id: empresa.id, modo: 'entradas' }));
  assert.equal(at.modelo, 'pasto_categoria');
  return c;
};
const corpoEntrada = (c, linhas, extra = {}) => ({ empresa_id: c.empresa.id, setor_id: c.setor.id, area_destino_id: c.A.id, area_atual_id: c.A.id, data_entrada: '2026-10-01', tipo: 'Compra', status: 'Ativo', linhas, ...extra });
const linhaBoi = (x = {}) => ({ categoria: BOI, sexo: 'Macho', cabecas: 10, peso_medio_kg: 300, ...x });
const manejo = async (c, empresa_id, nome, min, max) => {
  const curva = await criarCurvaGanhoDeTeste(prisma(), { clienteId: c.cliente.id, empresaId: empresa_id, nome: `CURVA ${nome}`, gmd: '0.500' });
  return ok(req('POST', '/categorias-manejo', c.tok, { empresa_id, nome, sexo: 'Macho', idade_minima_meses: min, idade_maxima_meses: max, curva_ganho_id: curva.id }));
};

describe('B-05 — o nome da categoria de manejo acompanha o cadastro', () => {
  test('renomear muda o grupo do mapa e a linha da entrada, e o pasto que recebe já nasce com o nome novo', async () => {
    const c = await cenario();
    const cm = await manejo(c, c.empresa.id, 'BOI MAGRO', 25, 36);
    await ok(req('POST', '/lotes', c.tok, corpoEntrada(c, [linhaBoi({ categoria_manejo_id: cm.id, categoria_manejo_nome: cm.nome })])));
    await ok(req('PATCH', `/categorias-manejo/${cm.id}`, c.tok, { nome: 'BOI GORDO' }), 200);
    const pos = await ok(req('GET', `/rebanho/posicoes?empresa_id=${c.empresa.id}`, c.tok), 200);
    assert.deepEqual((pos.posicoes ?? pos.itens).map((x) => x.categoria_manejo_nome), ['BOI GORDO']);
    assert.deepEqual((await prisma().entradaAnimaisLinha.findMany({ where: { cliente_id: c.cliente.id } })).map((l) => l.categoria_manejo_nome), ['BOI GORDO']);
    const g = await prisma().posicaoRebanho.findFirst({ where: { area_id: c.A.id } });
    await ok(req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_destino_id: c.B.id, data_movimentacao: '2026-11-01', itens: [{ posicao_id: g.id, quantidade: 4 }] }));
    assert.equal((await prisma().posicaoRebanho.findFirst({ where: { area_id: c.B.id } })).categoria_manejo_nome, 'BOI GORDO');
  });

  test('cópia que já estava velha se acerta ao salvar a categoria', async () => {
    const c = await cenario();
    const cm = await manejo(c, c.empresa.id, 'BOI', 25, 36);
    await ok(req('POST', '/lotes', c.tok, corpoEntrada(c, [linhaBoi({ categoria_manejo_id: cm.id, categoria_manejo_nome: cm.nome })])));
    await prisma().posicaoRebanho.updateMany({ where: { area_id: c.A.id }, data: { categoria_manejo_nome: 'NOME ANTIGO' } });
    await ok(req('PATCH', `/categorias-manejo/${cm.id}`, c.tok, { nome: 'BOI' }), 200);
    assert.equal((await prisma().posicaoRebanho.findFirst({ where: { area_id: c.A.id } })).categoria_manejo_nome, 'BOI');
  });
});

describe('B-08 — o fator do cocho anda com o gado em toda troca de grupo', () => {
  const GARROTE = 'Garrote 13 a 24 meses';
  /** O grupo de 10 garrotes com fator 1,3 já aprendido. */
  const comFator = async () => {
    const c = await cenario();
    await ok(req('POST', '/lotes', c.tok, corpoEntrada(c, [linhaBoi({ categoria: GARROTE })])));
    const g = await prisma().posicaoRebanho.findFirst({ where: { area_id: c.A.id } });
    await prisma().posicaoRebanho.update({ where: { id: g.id }, data: { fator_consumo: 1.3 } });
    return { c, g };
  };
  const fator = async (onde) => { const f = (await prisma().posicaoRebanho.findFirst({ where: onde })).fator_consumo; return f === null ? null : Number(f); };
  const cancelar = (c, r) => ok(req('POST', `/movimentacoes-mapa/${r.movimentacao.id}/cancelamento`, c.tok, { operation_id: opId(), motivo: 'engano' }), 200);

  test('mudança de categoria: o grupo novo recebe o fator, a média conta quem já estava, e cancelar desfaz', async () => {
    const { c } = await comFator();
    await ok(req('POST', '/lotes', c.tok, corpoEntrada(c, [linhaBoi({ cabecas: 5 })])));
    await prisma().posicaoRebanho.updateMany({ where: { area_id: c.A.id, categoria: BOI }, data: { fator_consumo: 1 } });
    const r = await ok(req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, { operation_id: opId(), tipo: 'Mudança de Categoria', empresa_id: c.empresa.id, area_id: c.A.id, data_movimentacao: '2026-11-02', linhas: [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 10 }] }));
    assert.equal(await fator({ area_id: c.A.id, categoria: BOI }), 1.2); // (5 × 1 + 10 × 1,3) ÷ 15
    await cancelar(c, r);
    assert.equal(await fator({ area_id: c.A.id, categoria: BOI }), 1);
  });

  test('identificador: o grupo com a marca nova recebe o fator; quem fica mantém o seu', async () => {
    const { c, g } = await comFator();
    await ok(req('POST', '/rebanho/comandos/identificador', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, posicao_id: g.id, quantidade: 4, data_movimentacao: '2026-10-25', identificador: { nome: 'TERMINACAO', sigla: 'TERM', cor: '#3b82f6' } }));
    assert.deepEqual([await fator({ area_id: c.A.id, identificador_sigla: 'TERM' }), await fator({ id: g.id })], [1.3, 1.3]);
  });

  test('lote: o fato guarda a mistura, para o cancelamento desfazer', async () => {
    const { c, g } = await comFator();
    const r = await ok(req('POST', '/rebanho/comandos/lote-operacional', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, data_movimentacao: '2026-11-05', escopo: 'pasto', area_id: c.A.id, modo_categorias: 'todas', novo_nome: 'LOTE 14' }));
    const novo = await prisma().posicaoRebanho.findFirst({ where: { area_id: c.A.id, id: { not: g.id } } });
    assert.equal(Number(novo.fator_consumo), 1.3);
    const ev = await prisma().eventoRebanho.findUnique({ where: { id: r.evento.id } });
    assert.deepEqual(ev.dados.fatores_misturados, [{ posicao_id: novo.id, antes: null, depois: 1.3 }]);
  });
});

test('B-11 — nascimento com duas categorias iguais: a recusa diz para inativar uma, e inativando passa', async () => {
  const c = await cenario();
  await ok(req('POST', '/lotes', c.tok, corpoEntrada(c, [linhaBoi({ categoria: 'Vaca + 36 meses', sexo: 'Fêmea' })])));
  await manejo(c, c.empresa.id, 'BEZERRO A', 0, 8);
  const b = await manejo(c, c.empresa.id, 'BEZERRO B', 0, 8);
  const nascer = () => req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, { operation_id: opId(), tipo: 'Nascimento', empresa_id: c.empresa.id, area_id: c.A.id, data_movimentacao: '2026-11-02', linhas: [{ sexo: 'Macho', quantidade: 1, categoria_mae: 'Vaca + 36 meses' }] });
  const r = await nascer();
  assert.deepEqual([r.statusCode, r.json().code], [409, 'MANEJO_CATEGORIA_AMBIGUA'], r.body);
  assert.match(r.json().message, /inative uma delas em Categorias de Manejo/);
  await ok(req('PATCH', `/categorias-manejo/${b.id}`, c.tok, { ativo: false }), 200);
  await ok(nascer());
});

test('B-12 — entrada com categoria de manejo de outra fazenda, ou inexistente, é recusada; o nome gravado é o do cadastro', async () => {
  const c = await cenario();
  const alheia = await manejo(c, c.outra.id, 'BOI DA OUTRA', 25, 36);
  const daqui = await manejo(c, c.empresa.id, 'BOI DAQUI', 25, 36);
  const entrar = (id) => req('POST', '/lotes', c.tok, corpoEntrada(c, [linhaBoi({ categoria_manejo_id: id, categoria_manejo_nome: 'NOME DO APP' })]));
  for (const id of [alheia.id, 'nao-existe']) {
    const r = await entrar(id);
    assert.deepEqual([r.statusCode, r.json().details?.reason ?? r.json().reason], [400, 'categoria_de_manejo_inexistente'], r.body);
  }
  assert.equal(await prisma().entradaAnimais.count({ where: { cliente_id: c.cliente.id } }), 0);
  await ok(entrar(daqui.id));
  assert.equal((await prisma().posicaoRebanho.findFirst({ where: { area_id: c.A.id } })).categoria_manejo_nome, 'BOI DAQUI');
  // Sem linhas (app antigo): a mesma regra.
  const antigo = await req('POST', '/lotes', c.tok, { ...corpoEntrada(c, undefined), quantidade_cabecas: 5, categoria: BOI, sexo: 'Macho', categoria_manejo_id: alheia.id });
  assert.equal(antigo.statusCode, 400, antigo.body);
});

test('B-13 — entrada em pasto inativo é recusada como na transferência, e nada é gravado', async () => {
  const c = await cenario();
  const r = await req('POST', '/lotes', c.tok, corpoEntrada(c, [linhaBoi()], { area_destino_id: c.inativa.id, area_atual_id: c.inativa.id }));
  assert.deepEqual([r.statusCode, r.json().code], [409, 'REBANHO_AREA_INATIVA'], r.body);
  assert.match(r.json().message, /PASTO INATIVO está inativo/);
  assert.equal(await prisma().entradaAnimais.count({ where: { cliente_id: c.cliente.id } }), 0);
});

test('B-14 — com animais no pasto, o sexo e a faixa não mudam para outra categoria oficial; a mesma oficial, o conserto e a vazia passam', async () => {
  const c = await cenario();
  const cm = await manejo(c, c.empresa.id, 'BOI MAGRO', 25, 36);
  const bez = await manejo(c, c.empresa.id, 'BEZERRO', 0, 8);
  const editar = (id, dados) => req('PATCH', `/categorias-manejo/${id}`, c.tok, dados);
  await ok(editar(cm.id, { sexo: 'Fêmea' }), 200); // ainda sem animais
  await ok(editar(cm.id, { sexo: 'Macho' }), 200);
  await ok(req('POST', '/lotes', c.tok, corpoEntrada(c, [linhaBoi({ categoria_manejo_id: cm.id }), linhaBoi({ categoria: 'Bezerro 0 a 12 meses', categoria_manejo_id: bez.id })])));
  for (const dados of [{ sexo: 'Fêmea' }, { idade_minima_meses: 13, idade_maxima_meses: 24 }]) {
    const r = await editar(cm.id, dados);
    assert.deepEqual([r.statusCode, r.json().code, r.json().details?.cabecas ?? r.json().cabecas], [409, 'CATEGORIA_MANEJO_COM_ANIMAIS', 10], r.body);
  }
  assert.equal((await prisma().categoriaManejo.findUnique({ where: { id: cm.id } })).sexo, 'Macho');
  await ok(editar(cm.id, { sexo: 'Macho', idade_minima_meses: 25, idade_maxima_meses: 36, nome: 'BOI GORDO' }), 200);
  await ok(editar(bez.id, { idade_minima_meses: 9, idade_maxima_meses: 12 }), 200);
  // Cadastro que já estava trocado: voltar para o sexo dos animais passa.
  await prisma().categoriaManejo.update({ where: { id: cm.id }, data: { sexo: 'Fêmea' } });
  await ok(editar(cm.id, { sexo: 'Macho' }), 200);
});
