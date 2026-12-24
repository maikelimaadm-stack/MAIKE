/** D-PROD-869 — o que um registro do MAK Studio lançou em outro módulo fica marcado nele, pelas rotas reais, contra PostgreSQL. Dados inventados. */
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import { executarComIdempotencia, gravandoJunto } from '../src/shared/idempotency/operacaoIdempotenteService.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma, recusou } from './makStudioApoio.mjs';

const HOJE = new Date(Date.now() - 6 * 3_600_000).toISOString().slice(0, 10);
let app; let A; let chamar; let criar; let publicar; let trator; let sal; let galpao;
const M = (campos, integracoes, extra = {}) => ({ formato: 1, tipo: 'modulo', nome: `Uso ${randomUUID().slice(0, 6)}`, nome_plural: 'Usos', categoria: 'operacao', campos, ...(integracoes ? { integracoes, fluxo: { confirmacao: true } } : {}), ...extra });
const paraTodos = async (doc, t = A) => certo(await publicar(t.admin, certo(await publicar(t.admin, await criar(t.admin, { documento: doc }))).definicao, 'todos')).definicao;
const comando = (d, corpo, token = A.admin) => chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real, empresa_id: A.empresa.id, ambiente: 'real', registro_id: randomUUID(), ...corpo });
const novo = async (d, corpo) => { const r = await comando(d, { acao: 'criar', ...corpo }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo.registro; };
const agir = (d, r, acao, o = {}) => comando(d, { registro_id: r.id, versao_registro: r.versao, acao, ...o });

const propostas = async () => certo(await chamar(A.admin, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}`)).propostas;
const decidir = (p) => chamar(A.admin, 'POST', `/plataforma/propostas/${p.id}/confirmar`, { empresa_id: A.empresa.id });
const efeitos = async (d, r) => certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}?modulo_id=${d.id}&empresa_id=${A.empresa.id}&ambiente=real`)).efeitos;
const marcas = (r) => prisma().registroStudioEfeito.findMany({ where: { cliente_id: A.c, registro_id: r.id }, select: { modo: true, estado: true, destino_id: true, destino_numero: true } });
const confirmado = async (d, valores) => certo(await agir(d, await novo(d, { valores }), 'confirmar')).registro;
const excluir = async (url) => { const r = await app.inject({ method: 'DELETE', url, headers: { authorization: `Bearer ${A.admin}` } }); assert.ok(r.statusCode < 300, r.body); };
const restaurar = async (tipo, id) => { const x = certo(await chamar(A.admin, 'GET', `/lixeira?tipo=${tipo}`)).itens.find((i) => i.registro_id === id); assert.ok(x, `${tipo} na lixeira`); certo(await chamar(A.admin, 'POST', `/lixeira/${x.id}/restaurar`)); };

const docManutencao = () => M([
  { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina', obrigatorio: true }, { id: 'c_oque', tipo: 'texto_longo', rotulo: 'O que fazer', obrigatorio: true },
], [{ id: 'i_m', tipo: 'manutencao.tarefa', liga: { maquina: { campo: 'c_maquina' }, descricao: { campo: 'c_oque' } } }]);
const docSaida = () => M([{ id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true }, { id: 'c_qtd', tipo: 'quantidade', rotulo: 'Quantidade', obrigatorio: true }, { id: 'c_dep', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito' }],
  [{ id: 'i_s', tipo: 'estoque.saida', liga: { produto: { campo: 'c_produto' }, quantidade: { campo: 'c_qtd' }, deposito: { campo: 'c_dep' } } }]);

before(async () => {
  process.env[CHAVE] = '*';
  process.env.MAIKE_TESTE_AGORA = new Date().toISOString();
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  const p = prisma();
  const base = { cliente_id: A.c, empresa_id: A.empresa.id };
  const familia = await p.familiaPatrimonial.create({ data: { cliente_id: A.c, codigo: 'MAQ_D869', nome: 'Máquinas', natureza: 'MAQUINA' } });
  const tipo = await p.tipoPatrimonial.create({ data: { cliente_id: A.c, familia_id: familia.id, codigo: 'TRATOR_D869', nome: 'Trator' } });
  trator = await p.bemPatrimonial.create({ data: { ...base, numero: 'B-1', nome: 'Trator 1', natureza: 'MAQUINA', familia_id: familia.id, tipo_id: tipo.id, medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: 10, medidor_leitura_atual: 10, medidor_data_leitura: new Date('2026-01-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL' } });
  sal = await p.produto.create({ data: { ...base, numero_produto: 'P-1', nome_produto: 'Sal mineral', unidade_principal_estoque: 'KG' } });
  galpao = await p.localEstoque.create({ data: { cliente_id: A.c, numero_local: '9001', nome: 'Galpão' } });
  const compra = certo(await chamar(A.admin, 'GET', '/estoque/motivos-entrada')).items.find((m) => m.nome === 'Compra').id;
  const e = await chamar(A.admin, 'POST', '/estoque/entradas', { empresa_id: A.empresa.id, operation_id: op(), motivo_id: compra, data_entrada: HOJE, itens: [{ produto_id: sal.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: '1000', custo_unitario: '3' }] });
  assert.equal(e.status, 201, JSON.stringify(e.corpo));
});
beforeEach(async () => { process.env.MAK_STUDIO_EFEITOS_LIGADOS = 'manutencao.tarefa,estoque.saida'; await prisma().propostaAutomacao.deleteMany({ where: { cliente_id: A.c } }); });
after(async () => { delete process.env[CHAVE]; delete process.env.MAK_STUDIO_EFEITOS_LIGADOS; delete process.env.MAIKE_TESTE_AGORA; await limparBanco(); await app.close(); await encerrar(); });

describe('o efeito de verdade marcado no Studio', () => {
  test('a saída confirmada fica marcada com código e número, uma vez só, com dois toques ao mesmo tempo; excluir e restaurar lá aparece aqui', async () => {
    const d = await paraTodos(docSaida());
    const r = await confirmado(d, { c_produto: { id: sal.id }, c_qtd: '10', c_dep: { id: galpao.id } });
    assert.deepEqual([await marcas(r), (await efeitos(d, r)).map((e) => e.estado)], [[], ['proposto']], 'nada marcado antes de alguém confirmar');
    const [p] = await propostas();
    assert.deepEqual((await Promise.all([decidir(p), decidir(p)])).map((x) => x.status).sort(), [200, 409]);
    const s = await prisma().saidaEstoque.findFirst({ where: { cliente_id: A.c }, orderBy: { createdAt: 'desc' } });
    const real = { modo: 'real', estado: 'feito', destino_id: s.id, destino_numero: String(s.numero) };
    assert.deepEqual(await marcas(r), [real]);
    const [e, ...mais] = await efeitos(d, r);
    assert.deepEqual([mais, e.modo, e.estado, e.destino], [[], 'proposta', 'lancado', { id: s.id, numero: String(s.numero) }]);
    // Sem a proposta, o registro ainda sabe o que entrou, e não deixa cancelar por cima.
    await prisma().propostaAutomacao.deleteMany({ where: { cliente_id: A.c } });
    assert.deepEqual((await efeitos(d, r)).map((x) => [x.estado, x.destino.id]), [['lancado', s.id]]);
    recusou(await agir(d, r, 'cancelar', { motivo: 'engano' }), 409, 'efeito_lancado');

    assert.ok((await chamar(A.admin, 'POST', `/estoque/saidas/${s.id}/excluir`, { empresa_id: A.empresa.id, versao: s.versao, motivo: 'engano', operation_id: op() })).status < 300);
    assert.deepEqual([(await efeitos(d, r)).map((x) => x.estado), await marcas(r)], [['desfeito'], [{ ...real, estado: 'desfeito' }]]);
    await restaurar('SaidaEstoque', s.id);
    assert.deepEqual([(await efeitos(d, r)).map((x) => x.estado), (await marcas(r)).map((x) => x.estado)], [['lancado'], ['feito']]);
  });

  test('a marca entra na transação do lançamento: se ela falha, o lançamento também não fica; a repetição não marca de novo', async () => {
    const chave = op();
    const criarSetor = (nome) => prisma().$transaction((tx) => executarComIdempotencia(tx, {
      clienteId: A.c, operationKey: chave, tipoOperacao: 'teste_junto', fingerprint: 'x',
      executar: async () => ({ httpStatus: 201, body: { id: (await tx.localEstoque.create({ data: { cliente_id: A.c, numero_local: nome, nome } })).id } }),
    }));
    const existe = () => prisma().localEstoque.count({ where: { cliente_id: A.c, nome: '7001' } });
    await assert.rejects(gravandoJunto(chave, async () => { throw new Error('caiu'); }, () => criarSetor('7001')), /caiu/);
    assert.equal(await existe(), 0);
    let vezes = 0;
    const contar = async (_tx, corpo) => { assert.ok(corpo.id); vezes += 1; };
    await gravandoJunto(chave, contar, () => criarSetor('7001'));
    assert.equal((await gravandoJunto(chave, contar, () => criarSetor('7001'))).replay, true);
    await gravandoJunto('outra-chave', contar, () => prisma().$transaction((tx) => executarComIdempotencia(tx, { clienteId: A.c, operationKey: op(), tipoOperacao: 'teste_junto', fingerprint: 'x', executar: async () => ({ httpStatus: 200, body: { id: 'z' } }) })));
    assert.deepEqual([await existe(), vezes], [1, 1]);
  });

  test('o que entrou antes de o banco guardar a marca aparece como antes; a confirmação que ficou pela metade ganha a marca', async () => {
    const d = await paraTodos(docManutencao());
    const r = await confirmado(d, { c_maquina: { id: trator.id }, c_oque: 'Trocar o óleo' });
    const [p] = await propostas();
    const { registro } = certo(await decidir(p));
    const apagarMarca = () => prisma().registroStudioEfeito.deleteMany({ where: { cliente_id: A.c, registro_id: r.id } });
    await apagarMarca();
    assert.deepEqual((await efeitos(d, r)).map((e) => e.estado), ['lancado']);
    recusou(await agir(d, r, 'cancelar', { motivo: 'engano' }), 409, 'efeito_lancado');
    assert.deepEqual(await marcas(r), [], 'ler não inventa marca');
    // A resposta se perdeu: a manutenção entrou e a proposta ficou "confirmando".
    await prisma().propostaAutomacao.update({ where: { cliente_id_id: { cliente_id: A.c, id: p.id } }, data: { situacao: 'CONFIRMANDO', decidida_em: new Date(Date.now() - 10 * 60_000) } });
    const de_novo = await decidir(p);
    assert.equal(de_novo.status, 200, JSON.stringify(de_novo.corpo));
    assert.deepEqual([(await marcas(r)).map((m) => [m.estado, m.destino_id]), await prisma().manutencaoBem.count({ where: { cliente_id: A.c, descricao: 'Trocar o óleo' } })], [[['feito', registro.id]], 1]);
    await excluir(`/manutencoes-bem/${registro.id}`);
    assert.equal(certo(await agir(d, r, 'cancelar', { motivo: 'engano' })).registro.situacao, 'cancelado');
    assert.deepEqual((await marcas(r)).map((m) => m.estado), ['desfeito']);
  });

  test('desligado, nada chega ao destino nem é marcado', async () => {
    const d = await paraTodos(docManutencao());
    const quantas = await prisma().manutencaoBem.count();
    delete process.env.MAK_STUDIO_EFEITOS_LIGADOS;
    const r = await comando(d, { acao: 'criar', valores: { c_maquina: { id: trator.id }, c_oque: 'x' } });
    if (r.status === 201) await agir(d, r.corpo.registro, 'confirmar');
    assert.deepEqual([await propostas(), await prisma().manutencaoBem.count(), await prisma().registroStudioEfeito.count({ where: { modo: 'real', registro_id: r.corpo.registro?.id ?? '-' } })], [[], quantas, 0]);
  });
});

describe('a migração sobre linhas de antes', () => {
  const ler = (nome) => readFileSync(new URL(`../prisma/migrations/${nome}/migration.sql`, import.meta.url), 'utf8');
  /** Cada instrução da migração, com o bloco da guarda inteiro. @param {string} nome */
  const instrucoes = (nome) => {
    const sql = ler(nome).replace(/^\s*--.*$/gm, '');
    const fim = sql.indexOf('END $$;') + 7;
    return [sql.slice(0, fim), ...sql.slice(fim).split(';')].map((x) => x.trim()).filter(Boolean);
  };
  const checkAntigo = (nome) => ler('20270201100000_studio_registros').split('\n').find((l) => l.includes(`ADD CONSTRAINT "${nome}"`)).replace(/;$/, '');
  /** Roda e desfaz tudo no fim: o banco do teste volta como estava. @param {(tx: any) => Promise<void>} fn */
  const ensaiar = (fn) => assert.rejects(prisma().$transaction(async (tx) => { await fn(tx); throw new Error('fim do ensaio'); }, { timeout: 60_000 }), /^Error: fim do ensaio$/);
  const rodar = async (tx, lista) => { for (const x of lista) await tx.$executeRawUnsafe(x); };

  test('efeito: os simulados antigos passam iguais; o de verdade exige o código do lançamento, e o simulado não o aceita', async () => {
    const r = await novo(await paraTodos(docManutencao()), { valores: { c_maquina: { id: trator.id }, c_oque: 'Antigo' } });
    await ensaiar(async (tx) => {
      const por = (chave, modo, estado, destino) => tx.$executeRawUnsafe(`INSERT INTO "RegistroStudioEfeito"(id,cliente_id,registro_id,chave,integracao_id,tipo,modo,estado,pedido,criado_em,"updatedAt"${destino === undefined ? '' : ',destino_id'}) VALUES ($1,$2,$3,$1,'i','estoque.saida',$4,$5,'{}',now(),now()${destino === undefined ? '' : ',$6'})`, chave, A.c, r.id, modo, estado, ...(destino === undefined ? [] : [destino]));
      const linhas = () => tx.$queryRawUnsafe('SELECT id, chave, modo, estado, pedido, criado_em, "updatedAt" FROM "RegistroStudioEfeito" ORDER BY id');
      await rodar(tx, ['DELETE FROM "RegistroStudioEfeito"', 'ALTER TABLE "RegistroStudioEfeito" DROP CONSTRAINT "RegistroStudioEfeito_estado_check"', 'ALTER TABLE "RegistroStudioEfeito" DROP COLUMN "destino_id"', 'ALTER TABLE "RegistroStudioEfeito" DROP COLUMN "destino_numero"', checkAntigo('RegistroStudioEfeito_estado_check')]);
      await por('a', 'simulado', 'simulado'); await por('b', 'simulado', 'desfeito');
      const antes = await linhas();
      await rodar(tx, instrucoes('20270204130000_studio_efeito_real'));
      assert.deepEqual(await linhas(), antes);
      await por('c', 'real', 'feito', 'x1'); await por('d', 'real', 'desfeito', 'x2');
      for (const [i, x] of [['real', 'feito', null], ['real', 'simulado', 'x'], ['simulado', 'simulado', 'x'], ['outro', 'feito', 'x']].entries()) {
        await tx.$executeRawUnsafe(`SAVEPOINT s${i}`);
        await assert.rejects(por(`x${i}`, ...x), /estado_check/, JSON.stringify(x));
        await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT s${i}`);
      }
      await assert.rejects(rodar(tx, instrucoes('20270204130000_studio_efeito_real')), /nada foi alterado/);
    });
  });
});
