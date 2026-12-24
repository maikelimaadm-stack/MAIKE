/** D-PROD-870 — o usuário responsável pela manutenção de uma máquina, na rota e vindo do MAK Studio, contra PostgreSQL. Dados inventados. */
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma } from './makStudioApoio.mjs';

const HOJE = new Date(Date.now() - 6 * 3_600_000).toISOString().slice(0, 10);
let app; let A; let B; let chamar; let criar; let publicar; let trator;
const M = (campos, integracoes, extra = {}) => ({ formato: 1, tipo: 'modulo', nome: `Uso ${randomUUID().slice(0, 6)}`, nome_plural: 'Usos', categoria: 'operacao', campos, ...(integracoes ? { integracoes, fluxo: { confirmacao: true } } : {}), ...extra });
const paraTodos = async (doc, t = A) => certo(await publicar(t.admin, certo(await publicar(t.admin, await criar(t.admin, { documento: doc }))).definicao, 'todos')).definicao;
const comando = (d, corpo, token = A.admin) => chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real, empresa_id: A.empresa.id, ambiente: 'real', registro_id: randomUUID(), ...corpo });
const novo = async (d, corpo) => { const r = await comando(d, { acao: 'criar', ...corpo }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo.registro; };
const agir = (d, r, acao, o = {}) => comando(d, { registro_id: r.id, versao_registro: r.versao, acao, ...o });
const propostas = async () => certo(await chamar(A.admin, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}`)).propostas;
const decidir = (p) => chamar(A.admin, 'POST', `/plataforma/propostas/${p.id}/confirmar`, { empresa_id: A.empresa.id });
const confirmado = async (d, valores) => certo(await agir(d, await novo(d, { valores }), 'confirmar')).registro;
const excluir = async (url) => { const r = await app.inject({ method: 'DELETE', url, headers: { authorization: `Bearer ${A.admin}` } }); assert.ok(r.statusCode < 300, r.body); };
const restaurar = async (tipo, id) => { const x = certo(await chamar(A.admin, 'GET', `/lixeira?tipo=${tipo}`)).itens.find((i) => i.registro_id === id); assert.ok(x, `${tipo} na lixeira`); certo(await chamar(A.admin, 'POST', `/lixeira/${x.id}/restaurar`)); };

const docManutencao = (quem) => M([
  { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina', obrigatorio: true }, { id: 'c_oque', tipo: 'texto_longo', rotulo: 'O que fazer', obrigatorio: true }, { id: 'c_quem', rotulo: 'Responsável', ...quem },
], [{ id: 'i_m', tipo: 'manutencao.tarefa', liga: { maquina: { campo: 'c_maquina' }, descricao: { campo: 'c_oque' }, responsavel: { campo: 'c_quem' } } }]);

before(async () => {
  process.env[CHAVE] = '*';
  process.env.MAIKE_TESTE_AGORA = new Date().toISOString();
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  B = await cena.montar();
  const p = prisma();
  const base = { cliente_id: A.c, empresa_id: A.empresa.id };
  const familia = await p.familiaPatrimonial.create({ data: { cliente_id: A.c, codigo: 'MAQ_D870', nome: 'Máquinas', natureza: 'MAQUINA' } });
  const tipo = await p.tipoPatrimonial.create({ data: { cliente_id: A.c, familia_id: familia.id, codigo: 'TRATOR_D870', nome: 'Trator' } });
  trator = await p.bemPatrimonial.create({ data: { ...base, numero: 'B-1', nome: 'Trator 1', natureza: 'MAQUINA', familia_id: familia.id, tipo_id: tipo.id, medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: 10, medidor_leitura_atual: 10, medidor_data_leitura: new Date('2026-01-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL' } });
});
beforeEach(async () => { process.env.MAK_STUDIO_EFEITOS_LIGADOS = 'manutencao.tarefa'; await prisma().propostaAutomacao.deleteMany({ where: { cliente_id: A.c } }); });
after(async () => { delete process.env[CHAVE]; delete process.env.MAK_STUDIO_EFEITOS_LIGADOS; delete process.env.MAIKE_TESTE_AGORA; await limparBanco(); await app.close(); await encerrar(); });

describe('o responsável pela manutenção', () => {
  const corpo = (o = {}) => ({ empresa_id: A.empresa.id, bem_id: trator.id, operation_id: randomUUID(), tipo: 'CORRETIVA', descricao: 'Trocar o filtro', data: HOJE, ...o });
  const lancar = (o) => chamar(A.admin, 'POST', '/manutencoes-bem', corpo(o));
  const motivo = (r) => [r.status, r.corpo.reason ?? r.corpo.details?.reason];
  const pessoa = async (nome) => (await prisma().usuario.create({ data: { cliente_id: A.c, nome, login: `u-${randomUUID().slice(0, 8)}`, senha_hash: 'x' } })).id;

  test('é opcional; entra ao criar e ao corrigir, sai com nulo, e volta da lixeira', async () => {
    const quem = await pessoa('Carlos');
    const sem = await lancar();
    assert.deepEqual([sem.status, sem.corpo.responsavel_usuario_id, sem.corpo.responsavel_nome], [201, null, null], JSON.stringify(sem.corpo));
    const { corpo: m } = await lancar({ responsavel_usuario_id: quem });
    assert.deepEqual([m.responsavel_usuario_id, m.responsavel_nome], [quem, 'Carlos']);
    const corrigir = async (o) => certo(await chamar(A.admin, 'PATCH', `/manutencoes-bem/${m.id}`, o));
    assert.equal((await corrigir({ descricao: 'Outro' })).responsavel_usuario_id, quem, 'corrigir outro campo não o tira');
    assert.equal((await corrigir({ responsavel_usuario_id: null })).responsavel_usuario_id, null);
    assert.equal((await corrigir({ responsavel_usuario_id: quem })).responsavel_nome, 'Carlos');
    // Saiu da empresa: fica onde já estava, também na volta da lixeira, e não entra em outra.
    await prisma().usuario.update({ where: { id: quem }, data: { ativo: false } });
    assert.equal((await corrigir({ descricao: 'Mais um' })).responsavel_usuario_id, quem);
    assert.deepEqual(motivo(await lancar({ responsavel_usuario_id: quem })), [422, 'responsavel_inativo']);
    await excluir(`/manutencoes-bem/${m.id}`);
    await restaurar('ManutencaoBem', m.id);
    const lista = certo(await chamar(A.admin, 'GET', `/manutencoes-bem?empresa_id=${A.empresa.id}&bem_id=${trator.id}`));
    assert.equal((lista.items ?? lista.itens ?? lista).find((x) => x.descricao === 'Mais um').responsavel_nome, 'Carlos');
  });

  test('usuário de outro cliente não entra, nem pela rota nem direto no banco', async () => {
    const { corpo: m } = await lancar();
    assert.deepEqual(motivo(await lancar({ responsavel_usuario_id: B.usuario.id })), [422, 'responsavel_inexistente']);
    assert.deepEqual(motivo(await chamar(A.admin, 'PATCH', `/manutencoes-bem/${m.id}`, { responsavel_usuario_id: B.usuario.id })), [422, 'responsavel_inexistente']);
    await assert.rejects(prisma().manutencaoBem.update({ where: { id: m.id }, data: { responsavel_usuario_id: B.usuario.id } }), /responsavel_usuario_id_fkey|Foreign key/);
  });

  test('do Studio: campo de usuário vai na coluna; texto, ou quem já saiu, vai na observação', async () => {
    const feita = async (quem, valor) => {
      const d = await paraTodos(docManutencao(quem));
      await confirmado(d, { c_maquina: { id: trator.id }, c_oque: 'Engraxar', c_quem: valor });
      const [p] = await propostas();
      const { registro } = certo(await decidir(p));
      return prisma().manutencaoBem.findUnique({ where: { id: registro.id }, select: { responsavel_usuario_id: true, observacao: true } });
    };
    const usuario = { tipo: 'vinculo', alvo: 'usuario' };
    const a = await feita(usuario, { id: A.usuario.id });
    assert.equal(a.responsavel_usuario_id, A.usuario.id);
    assert.doesNotMatch(a.observacao, /Responsável/);
    const b = await feita({ tipo: 'texto_curto' }, 'Seu Zé');
    assert.equal(b.responsavel_usuario_id, null);
    assert.match(b.observacao, /^Responsável: Seu Zé · Uso .+ nº 1$/);
    const c = await feita({ tipo: 'lista', opcoes: [{ id: 'o_a', rotulo: 'Equipe A' }] }, 'o_a');
    assert.match(c.observacao, /^Responsável: Equipe A · /);
    // Um cadastro que não é usuário continua não servindo.
    const outro = await publicar(A.admin, await criar(A.admin, { documento: docManutencao({ tipo: 'vinculo', alvo: 'produto' }) }));
    assert.ok(outro.status >= 400 && /ligacao_invalida/.test(JSON.stringify(outro.corpo)), JSON.stringify(outro.corpo));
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
  /** Roda e desfaz tudo no fim: o banco do teste volta como estava. @param {(tx: any) => Promise<void>} fn */
  const ensaiar = (fn) => assert.rejects(prisma().$transaction(async (tx) => { await fn(tx); throw new Error('fim do ensaio'); }, { timeout: 60_000 }), /^Error: fim do ensaio$/);
  const rodar = async (tx, lista) => { for (const x of lista) await tx.$executeRawUnsafe(x); };

  test('responsável: a manutenção antiga fica igual, sem responsável', async () => {
    await ensaiar(async (tx) => {
      const linhas = () => tx.$queryRawUnsafe('SELECT to_jsonb(m) - \'responsavel_usuario_id\' AS m FROM "ManutencaoBem" m ORDER BY id');
      await rodar(tx, ['ALTER TABLE "ManutencaoBem" DROP COLUMN "responsavel_usuario_id"']);
      const antes = await linhas();
      assert.ok(antes.length > 0);
      await rodar(tx, instrucoes('20270204140000_manutencao_responsavel'));
      assert.deepEqual(await linhas(), antes);
      assert.deepEqual(await tx.$queryRawUnsafe('SELECT count(*)::int AS n FROM "ManutencaoBem" WHERE "responsavel_usuario_id" IS NOT NULL'), [{ n: 0 }]);
      await assert.rejects(rodar(tx, instrucoes('20270204140000_manutencao_responsavel')), /nada foi alterado/);
    });
  });
});
