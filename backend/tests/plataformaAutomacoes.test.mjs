/**
 * D-PROD-731 — automações por regra, propostas e central de avisos, contra PostgreSQL real e pelas rotas reais.
 * As definições publicadas entram por um leitor de teste: a base de definições é do MAK Studio.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';

import { aplicarNaAutomacao, automacaoVazia, conferirAutomacao } from '../../compartilhado/plataforma/automacoes/index.js';
import { lerSituacoes } from '../src/plataforma/automacoes/situacoes.js';
import { codificarCursor } from '../src/centralEventos/centralEventos.js';
import { esperaDepoisDaFalha, diaDaRodada, AVISOS_POR_DIA, FALHAS_ATE_PARAR } from '../src/plataforma/automacoes/rodar.js';
import { emSilencio } from '../src/plataforma/avisos/centralDeAvisos.js';
import { devendo, proximaVez } from '../src/plataforma/porta/agendador.js';
import { PROPONIVEIS } from '../src/plataforma/porta/propostas.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';
import { usarRegras } from '../src/plataforma/porta/regrasPublicadas.js';
import { rodarRegrasDaPlataforma } from '../src/plataforma/porta/index.js';
import { TELAS } from '../src/shared/auth/autorizacaoTela.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { corpoAbastecimento, montarAbastecimento, prisma } from './patrimonioP1AbastecimentoCenario.mjs';

const COPIA_DO_MONTADOR = new URL('../../tests/apoio/montadorDasAutomacoes.js', import.meta.url);
const recibo = () => `op-${randomUUID()}`;
let app;
let s;
/** As regras publicadas no teste. @type {Map<string, any>} */
const publicadas = new Map();
const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;

const chamar = async (method, url, token, payload) => {
  const r = await app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, corpo: r.body ? r.json() : null };
};
const rodar = async () => rodarRegrasDaPlataforma();
const montar = (...alteracoes) => { const r = aplicarNaAutomacao(automacaoVazia('Regra'), alteracoes); assert.ok(r.ok, JSON.stringify(r)); return r.definicao; };
/** Publica e, se pedido, liga: devolve a linha do andamento na fazenda. */
const publicar = async (doc, { autor, ligar = true, empresas = [s.e1.id], versao = 1, id = `def-${randomUUID().slice(0, 8)}` } = {}) => {
  publicadas.set(id, { id, cliente_id: s.c, versao, empresas, autor_id: autor ?? s.usuario.id, doc });
  await portaMaike.agendador.sincronizar();
  const linha = await prisma().automacao.findFirst({ where: { cliente_id: s.c, definicao_id: id, empresa_id: s.e1.id } });
  if (ligar) await prisma().automacao.update({ where: { id: linha.id }, data: { ativo: true, proxima_em: new Date(0) } });
  return { id, linha, ver: () => prisma().automacao.findUnique({ where: { id: linha.id } }), devida: () => prisma().automacao.update({ where: { id: linha.id }, data: { proxima_em: new Date(0) } }) };
};
const avisosDe = (automacaoId) => prisma().avisoInterno.findMany({ where: { automacao_id: automacaoId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
/** Joga os fatos para trás, para passar do atraso de segurança da central, e o cursor da regra para antes deles. */
const envelhecer = async (linhaId) => {
  await prisma().auditLog.updateMany({ where: { cliente_id: s.c }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
  if (linhaId) await prisma().automacao.update({ where: { id: linhaId }, data: { cursor_eventos: codificarCursor({ t: new Date(Date.now() - 10 * 60_000).toISOString(), i: '~' }) } });
};
const pessoaCom = async (permissoes_telas, extra = {}) => {
  const login = `p-${randomUUID().slice(0, 8)}`;
  const u = await prisma().usuario.create({ data: { cliente_id: s.c, nome: `Pessoa ${login}`, login, senha_hash: 'x' } });
  await prisma().permissao.create({ data: { cliente_id: s.c, user_email: login, user_nome: u.nome, permissoes_telas, modulos_permitidos: ['suporte-mapa'], ...extra } });
  return { u, ctx: { requestId: `req-${randomUUID()}`, aparelhoId: null, auth: { clienteId: s.c, usuarioId: u.id, login } } };
};
const AVISO = { categoria: 'estoque', prioridade: 'normal' };
const SALDO_POR_PRODUTO = [
  { op: 'olhar_dados', fonte: 'estoque.camadas' },
  { op: 'agrupar', campos: ['produto_id', 'produto', 'unidade'], contas: [{ id: 'total', nome: 'Saldo', conta: 'soma', campo: 'quantidade' }] },
];
const saldoAbaixo = (limite, extra = []) => montar(
  { op: 'no_horario', hora: 7 }, ...SALDO_POR_PRODUTO, { op: 'definir_condicao', condicao: { campo: 'total', op: 'menor', valor: String(limite) } },
  { op: 'avisar', aviso: { ...AVISO, titulo: 'Saldo baixo', texto: '{produto}: {total}' } }, ...extra,
);
/** Muda o saldo do diesel direto no lote: o teste é da regra, não do estoque. */
const saldoDoDiesel = async (quantidade) => {
  await prisma().estoqueLoteNota.updateMany({ where: { cliente_id: s.c, produto_id: s.diesel.id }, data: { quantidade_disponivel: '0' } });
  const l = await prisma().estoqueLoteNota.findFirst({ where: { cliente_id: s.c, produto_id: s.diesel.id }, orderBy: { id: 'asc' } });
  await prisma().estoqueLoteNota.update({ where: { id: l.id }, data: { quantidade_disponivel: quantidade } });
};

const LEITOR_DE_TESTE = {
  publicadas: async () => [...publicadas.values()].filter((r) => !r.fora).map((r) => ({ id: r.id, cliente_id: r.cliente_id, versao: r.versao, empresas: r.empresas, autor_id: r.autor_id })),
  documento: async (_db, clienteId, id, versao) => { const r = publicadas.get(id); return r?.cliente_id === clienteId && r.versao === versao ? r.doc : null; },
};

before(async () => {
  usarRegras(LEITOR_DE_TESTE);
  app = await criarApp();
  await app.ready();
  await limparBanco();
  s = await montarAbastecimento(app);
  s.usuario = s.adm.usuario;
  let medidor = 1550;
  s.abastecer = async ({ quantidade }) => {
    medidor += 10;
    await s.lote(s.e1, s.diesel, s.local, { quantidade, custo: '5', dia: '2027-06-01' });
    const r = await chamar('POST', '/patrimonio-abastecimentos', s.token, corpoAbastecimento(s, { quantidade, medidor_leitura: String(medidor) }));
    assert.equal(r.status, 201, JSON.stringify(r.corpo));
  };
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
});
after(async () => {
  usarRegras(null);
  if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
  await limparBanco();
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  publicadas.clear();
  for (const t of ['avisoDaPessoa', 'preferenciaDeAviso', 'automacaoExecucao', 'propostaAutomacao', 'avisoInterno', 'automacao']) await prisma()[t].deleteMany();
});

describe('sem banco', () => {
  test('próxima vez: a hora no fuso da fazenda, só nos dias escolhidos', () => {
    const agora = new Date('2027-06-15T15:20:00Z'); // terça, 11:20 em Cuiabá
    assert.equal(proximaVez({ tipo: 'horario', hora: 7 }, agora, 'America/Cuiaba').toISOString(), '2027-06-16T11:00:00.000Z');
    assert.equal(proximaVez({ tipo: 'horario', hora: 13, dias: [2] }, agora, 'America/Cuiaba').toISOString(), '2027-06-15T17:00:00.000Z');
    assert.equal(proximaVez({ tipo: 'horario', hora: 7, dias: [1] }, agora, 'America/Cuiaba').toISOString(), '2027-06-21T11:00:00.000Z');
    // Domingo às 23h em Cuiabá já é segunda em UTC: vale o dia da fazenda.
    assert.equal(proximaVez({ tipo: 'horario', hora: 23, dias: [7] }, agora, 'America/Cuiaba').toISOString(), '2027-06-21T03:00:00.000Z');
    assert.equal(proximaVez({ tipo: 'fato' }, agora, 'America/Cuiaba'), agora);
  });
  test('D-PROD-802: várias horas por dia, e dias do mês; o que o mês não tem é o último', () => {
    const vez = (quando, agora) => proximaVez({ tipo: 'horario', ...quando }, new Date(agora), 'America/Cuiaba').toISOString();
    const varias = { hora: 7, mais_horas: [17, 12] };
    assert.equal(vez(varias, '2027-06-15T10:00:00Z'), '2027-06-15T11:00:00.000Z');
    assert.equal(vez(varias, '2027-06-15T11:00:00Z'), '2027-06-15T16:00:00.000Z', 'rodou às 7h: a próxima é ao meio-dia');
    assert.equal(vez(varias, '2027-06-15T21:30:00Z'), '2027-06-16T11:00:00.000Z', 'depois da última, a primeira de amanhã');
    assert.equal(vez({ ...varias, dias: [1] }, '2027-06-14T21:30:00Z'), '2027-06-21T11:00:00.000Z');
    assert.equal(vez({ hora: 7, dias_do_mes: [1, 15] }, '2027-06-15T11:30:00Z'), '2027-07-01T11:00:00.000Z');
    assert.equal(vez({ hora: 7, dias_do_mes: [31] }, '2027-02-01T11:30:00Z'), '2027-02-28T11:00:00.000Z');
    assert.equal(vez({ hora: 7, dias_do_mes: [31] }, '2028-02-28T11:30:00Z'), '2028-02-29T11:00:00.000Z');
    assert.equal(vez({ hora: 23, dias_do_mes: [31] }, '2027-06-30T12:00:00Z'), '2027-07-01T03:00:00.000Z', 'vale o dia da fazenda');
    assert.equal(diaDaRodada({ tipo: 'horario', ...varias }, { hoje: '2027-06-15', hora: 8 }), '2027-06-15');
  });
  test('D-PROD-846: no dia em que o relógio pula a hora, vale a seguinte; no dia em que ele a repete, roda uma vez só', () => {
    const vez = (hora, agora) => proximaVez({ tipo: 'horario', hora }, new Date(agora), 'America/New_York').toISOString();
    assert.equal(vez(2, '2027-03-14T06:30:00Z'), '2027-03-14T07:00:00.000Z', 'das 2h não há; roda às 3h');
    assert.equal(vez(2, '2027-03-14T07:00:00Z'), '2027-03-15T06:00:00.000Z');
    assert.equal(vez(3, '2027-03-14T06:30:00Z'), '2027-03-14T07:00:00.000Z');
    assert.equal(vez(1, '2027-11-07T04:30:00Z'), '2027-11-07T05:00:00.000Z');
    assert.equal(vez(1, '2027-11-07T05:00:00Z'), '2027-11-08T06:00:00.000Z', 'a segunda 1h não conta');
    assert.equal(vez(0, '2027-11-07T03:30:00Z'), '2027-11-07T04:00:00.000Z');
  });
  test('D-PROD-846: corrigida, sai na hora só a rodada que ela devia', () => {
    const agora = new Date('2027-06-15T19:00:00Z'); // 15h em Cuiabá
    const vez = (l, quando) => devendo({ ativo: true, falhas: 0, proxima_em: new Date('2027-06-16T11:00:00Z'), gatilho: 'agenda', agenda_hora: 7, ...l }, { tipo: 'horario', ...quando }, agora, 'America/Cuiaba').toISOString();
    const [ja, as18, amanha] = [agora.toISOString(), '2027-06-15T22:00:00.000Z', '2027-06-16T11:00:00.000Z'];
    assert.equal(vez({}, { hora: 7 }), amanha, 'já rodou hoje');
    assert.equal(vez({ falhas: 2 }, { hora: 7 }), ja);
    assert.equal(vez({ falhas: 2 }, { hora: 10 }), ja, 'a hora nova já passou hoje');
    assert.equal(vez({ falhas: 2 }, { hora: 18 }), as18, 'trocou das 7h para as 18h: espera');
    assert.equal(vez({ falhas: 2, agenda_hora: 18 }, { hora: 18 }), ja, 'devia a das 18h de ontem');
    assert.equal(vez({ gatilho: 'evento', agenda_hora: null, proxima_em: new Date(0) }, { hora: 7 }), amanha, 'era por acontecimento: não devia hora nenhuma');
    assert.equal(vez({ falhas: 2 }, { hora: 7, dias: [1] }), '2027-06-21T11:00:00.000Z');
    // D-PROD-851: a semanal e a mensal que pararam por erro ainda devem a rodada em que falharam, seja quando for que se religue.
    const na = (dia) => new Date(`2027-06-${dia}T11:00:05Z`);
    assert.equal(vez({ falhas: 8, ativo: false, desde: na('14') }, { hora: 7, dias: [1] }), ja, 'falhou na segunda, religada na terça à tarde');
    assert.equal(vez({ falhas: 8, ativo: false, desde: na('01') }, { hora: 7, dias_do_mes: [1] }), ja, 'a do dia 1, religada no dia 15');
    assert.equal(vez({ falhas: 8, ativo: false, desde: na('14') }, { hora: 7, dias_do_mes: [10] }), '2027-07-10T11:00:00.000Z', 'mudou para o dia 10: espera o dia 10');
    assert.equal(vez({ falhas: 8, ativo: false, desde: new Date('2027-03-01T11:00:05Z') }, { hora: 7, dias_do_mes: [1] }), ja, 'parada há meses: uma rodada só, a deste mês');
    // Quem religa já encontra a hora da versão nova na linha: o que ela deve é o da versão que falhou.
    const parada = { falhas: 8, ativo: false };
    assert.equal(vez({ ...parada, desde: na('01'), antes: { tipo: 'fato' } }, { hora: 7, dias_do_mes: [1] }), '2027-07-01T11:00:00.000Z', 'era por acontecimento');
    assert.equal(vez({ ...parada, desde: na('01'), antes: { tipo: 'horario', hora: 7, dias_do_mes: [1] } }, { hora: 7, dias_do_mes: [10] }), '2027-07-10T11:00:00.000Z', 'era do dia 1, passou para o dia 10');
    assert.equal(vez({ ...parada, desde: na('01'), antes: { tipo: 'horario', hora: 7, dias_do_mes: [1] } }, { hora: 7, dias_do_mes: [1, 10] }), ja, 'o dia 1 continua');
    assert.equal(vez({ ...parada, desde: na('14'), agenda_hora: 18, antes: { tipo: 'horario', hora: 7 } }, { hora: 18 }), as18, 'era das 7h, passou para as 18h');
  });
  test('espera cresce até seis horas; silêncio que vira a noite', () => {
    assert.deepEqual([1, 2, 3, 7, 20].map(esperaDepoisDaFalha), [5, 10, 20, 320, 360]);
    const p = { silencio_de: 22, silencio_ate: 6 };
    assert.deepEqual([21, 22, 23, 0, 5, 6].map((h) => emSilencio(p, h)), [false, true, true, true, true, false]);
    assert.equal(emSilencio({ silencio_de: 12, silencio_ate: 14 }, 14), false);
    assert.equal(emSilencio(null, 3), false);
  });
  test('a regra das 23h que só conseguiu depois da meia-noite ainda é a de ontem', () => {
    const q = { tipo: 'horario', hora: 23 };
    assert.equal(diaDaRodada(q, { hoje: '2027-06-15', hora: 23 }), '2027-06-15');
    assert.equal(diaDaRodada(q, { hoje: '2027-06-16', hora: 1 }), '2027-06-15');
    assert.equal(diaDaRodada({ tipo: 'fato' }, { hoje: '2027-06-16', hora: 1 }), '2027-06-16');
  });
  test('só dá para propor criar: nada que mude, cancele ou exclua o que existe, nem automação', () => {
    assert.ok(PROPONIVEIS.length > 3);
    for (const op of PROPONIVEIS) assert.ok(op.rota.metodo === 'POST' && !op.rota.url.includes(':id') && !op.id.startsWith('automacoes.'), op.id);
  });
});

describe('regras publicadas', () => {
  test('nasce desligada em cada fazenda; versão nova troca a regra; fora do ar, para', async () => {
    const r = await publicar(saldoAbaixo(10), { ligar: false, empresas: null });
    const linhas = await prisma().automacao.findMany({ where: { definicao_id: r.id } });
    assert.deepEqual(linhas.map((l) => l.empresa_id).sort(), [s.e1.id, s.e2.id].sort());
    assert.ok(linhas.every((l) => !l.ativo));
    assert.deepEqual(await rodar(), { rodadas: 0, avisos: 0, propostas: 0, erros: 0, puladas: 0, paradas: 0 });

    await prisma().automacao.update({ where: { id: r.linha.id }, data: { ativo: true, situacoes: { x: {} }, falhas: 3 } });
    publicadas.set(r.id, { ...publicadas.get(r.id), versao: 2, doc: { ...saldoAbaixo(20), nome: 'Nome novo' } });
    await portaMaike.agendador.sincronizar();
    const nova = await r.ver();
    assert.deepEqual([nova.definicao_versao, nova.nome, nova.ativo, nova.situacoes, nova.falhas], [2, 'Nome novo', true, {}, 0]);

    publicadas.set(r.id, { ...publicadas.get(r.id), fora: true });
    await portaMaike.agendador.sincronizar();
    assert.equal((await r.ver()).ativo, false);
  });

  test('duas sincronizações ao mesmo tempo não criam a regra duas vezes', async () => {
    const r = await publicar(saldoAbaixo(10), { ligar: false });
    await prisma().automacao.deleteMany();
    await Promise.allSettled([1, 2, 3].map(() => portaMaike.agendador.sincronizar()));
    assert.equal(await prisma().automacao.count({ where: { definicao_id: r.id } }), 1);
  });
});

describe('rodada', () => {
  test('avisa quando a situação começa, cala enquanto dura, resolve quando acaba e avisa se voltar', async () => {
    await saldoDoDiesel('5');
    const r = await publicar(saldoAbaixo(10, [{ op: 'definir_condicao', condicao: { e: [{ campo: 'total', op: 'menor', valor: '10' }, { campo: 'produto_id', op: 'igual', valor: s.diesel.id }] } }]));
    assert.equal((await rodar()).avisos, 1);
    const [a] = await avisosDe(r.linha.id);
    assert.equal(a.titulo, 'Saldo baixo');
    assert.equal(a.texto, 'Diesel S10 (L): 5 L');
    assert.deepEqual([a.modulo, a.fonte, a.categoria, a.resolvido_em], ['estoque', 'estoque.camadas', 'estoque', null]);
    assert.deepEqual(a.campos, ['produto', 'produto_id', 'quantidade', 'unidade']);

    await r.devida();
    assert.deepEqual([(await rodar()).avisos, (await avisosDe(r.linha.id)).length], [0, 1], 'continua baixo: não repete');
    await saldoDoDiesel('50');
    await r.devida();
    await rodar();
    assert.ok((await avisosDe(r.linha.id))[0].resolvido_em, 'o saldo voltou: resolvido sozinho');
    await saldoDoDiesel('4');
    await r.devida();
    assert.equal((await rodar()).avisos, 1, 'baixou de novo: avisa de novo');
    assert.equal((await avisosDe(r.linha.id)).length, 2);
    const linha = await r.ver();
    assert.ok(linha.proxima_em > new Date(), 'marca a próxima hora');
    assert.equal(await prisma().automacaoExecucao.count({ where: { automacao_id: r.linha.id, resultado: 'AGIU' } }), 2);
    assert.ok(!JSON.stringify(linha.situacoes).includes('Diesel'), 'o andamento não guarda o dado');
  });

  test('todo dia: lembra uma vez por dia', async () => {
    await saldoDoDiesel('5');
    const r = await publicar(saldoAbaixo(10, [{ op: 'repetir', como: 'todo_dia' }]));
    await rodar();
    await r.devida();
    await rodar();
    assert.equal((await avisosDe(r.linha.id)).length, 1);
    const { situacoes } = await r.ver();
    const deOntem = Object.fromEntries(Object.entries(situacoes).map(([m, x]) => [m, Object.fromEntries(Object.keys(x).map((a) => [a, '2000-01-01']))]));
    await prisma().automacao.update({ where: { id: r.linha.id }, data: { situacoes: deOntem, proxima_em: new Date(0) } });
    await rodar();
    assert.equal((await avisosDe(r.linha.id)).length, 2);
  });

  test('por fato: só os fatos novos, um aviso com o resumo, e nunca duas vezes', async () => {
    const r = await publicar(montar({ op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Abasteceram', texto: '{fatos}', categoria: 'maquinas' } }));
    await s.abastecer({ quantidade: '10' });
    assert.equal((await rodar()).avisos, 0, 'fato de agora espera o atraso de segurança');
    await envelhecer(r.linha.id);
    await r.devida();
    assert.equal((await rodar()).avisos, 1);
    await rodar();
    await rodar();
    const avisos = await avisosDe(r.linha.id);
    assert.equal(avisos.length, 1);
    assert.match(avisos[0].texto, /: 1$/);
  });

  test('só o registro do fato: a condição olha o abastecimento que o fato criou', async () => {
    const regra = (minimo) => montar(
      { op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true },
      { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'maior', valor: String(minimo) } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Abastecimento grande em {bem}', texto: '{quantidade}', juntar: false } },
    );
    const grande = await publicar(regra(25));
    const maior = await publicar(regra(9999));
    const comRelatorio = await publicar({ ...regra(20), entao: regra(20).entao.map((a) => ({ ...a, relatorio: 'rel_1' })) });
    await s.abastecer({ quantidade: '10' });
    await s.abastecer({ quantidade: '30' });
    await envelhecer(grande.linha.id);
    await envelhecer(maior.linha.id);
    await envelhecer(comRelatorio.linha.id);
    await rodar();
    const avisos = await avisosDe(grande.linha.id);
    // D-PROD-850: o aviso que abre um relatório leva a ele, e não ao registro.
    assert.deepEqual((await avisosDe(comRelatorio.linha.id)).map((a) => [a.registro_tipo, a.registro_id]), [['Relatorio', 'rel_1']]);
    assert.deepEqual(avisos.map((a) => a.texto), ['30 L']);
    assert.equal(avisos[0].registro_tipo, 'AbastecimentoBem');
    assert.equal(avisos[0].dados.registro.numero, (await prisma().abastecimentoBem.findUnique({ where: { id: avisos[0].registro_id } })).numero, 'com o número por que a tela o acha (D-PROD-853)');
    assert.ok(avisos[0].registro_id);
    assert.equal((await avisosDe(maior.linha.id)).length, 0);
  });

  test('indicador: compara o valor e avisa uma vez enquanto passar', async () => {
    const r = await publicar(montar({ op: 'no_horario', hora: 6 }, { op: 'olhar_indicador', indicador: 'estoque.valor' }, { op: 'definir_condicao', condicao: { campo: 'valor', op: 'maior', valor: '1' } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Estoque alto', texto: '{valor}' } }));
    await rodar();
    await r.devida();
    await rodar();
    const avisos = await avisosDe(r.linha.id);
    assert.equal(avisos.length, 1);
    assert.match(avisos[0].texto, /^R\$\s?[\d.]+,\d{2}$/, avisos[0].texto);
    assert.equal(avisos[0].fonte, 'indicador:estoque.valor');
  });

  test('roda com a permissão de quem publicou, relida: perdeu a permissão, falha, espera e para com aviso', async () => {
    const { u } = await pessoaCom([{ tela_id: 'sup-estoque', visualizar: true }]);
    const r = await publicar(saldoAbaixo(10_000_000), { autor: u.id });
    const primeira = await rodar();
    const texto = (await r.ver()).ultimo_erro;
    assert.equal(primeira.avisos, 1, texto);
    await prisma().permissao.updateMany({ where: { cliente_id: s.c, user_email: u.login }, data: { permissoes_telas: [] } });
    await r.devida();
    assert.equal((await rodar()).erros, 1);
    let linha = await r.ver();
    assert.equal(linha.falhas, 1);
    assert.match(linha.ultimo_erro, /não existem ou você não pode ver/);
    assert.ok(linha.proxima_em > new Date(Date.now() + 3 * 60_000), 'não tenta de novo em seguida');
    for (let i = 1; i < FALHAS_ATE_PARAR; i += 1) { await r.devida(); await rodar(); }
    linha = await r.ver();
    assert.deepEqual([linha.falhas, linha.ativo], [FALHAS_ATE_PARAR, false]);
    const [aviso] = await prisma().avisoInterno.findMany({ where: { automacao_id: r.linha.id, categoria: 'sistema' } });
    assert.match(aviso.titulo, /parou/);
    assert.deepEqual(aviso.destinatarios, [u.id, s.usuario.id], 'quem publicou e o administrador');
    await r.devida();
    assert.equal((await rodar()).erros, 0, 'parada não tenta mais');
  });

  test('uma regra com erro não segura as outras, e a falha não deixa nada pela metade', async () => {
    const ruim = await publicar({ ...saldoAbaixo(10_000_000), se: { campo: 'nao_ha', op: 'menor', valor: '1' } });
    const boa = await publicar(saldoAbaixo(10_000_000));
    const r = await rodar();
    assert.deepEqual([r.erros, r.avisos], [1, 1]);
    assert.equal((await avisosDe(ruim.linha.id)).length, 0);
    assert.equal((await avisosDe(boa.linha.id)).length, 1);
  });

  test('duas passadas ao mesmo tempo avisam uma vez', async () => {
    const r = await publicar(saldoAbaixo(10_000_000));
    await Promise.all([rodar(), rodar(), rodar()]);
    assert.equal((await avisosDe(r.linha.id)).length, 1);
    assert.equal((await r.ver()).falhas, 0);
  });

  test('teto de avisos por dia: avisa uma vez que passou e segura o resto', async () => {
    const r = await publicar(saldoAbaixo(10_000_000));
    await prisma().avisoInterno.createMany({ data: Array.from({ length: AVISOS_POR_DIA }, (_, i) => ({ cliente_id: s.c, empresa_id: s.e1.id, automacao_id: r.linha.id, modulo: 'estoque', titulo: 't', texto: 't', chave: `cheio-${i}` })) });
    assert.equal((await rodar()).avisos, 0);
    await prisma().automacao.update({ where: { id: r.linha.id }, data: { proxima_em: new Date(0) } });
    await rodar();
    const avisos = await avisosDe(r.linha.id);
    assert.equal(avisos.length, AVISOS_POR_DIA + 1);
    assert.equal(avisos.filter((a) => a.categoria === 'sistema').length, 1);
  });

  test('a passada do agendador e a tela antiga: a regra roda junto e não aparece como automação simples', async () => {
    const antes = process.env.AUTOMACOES_SEGREDO;
    process.env.AUTOMACOES_SEGREDO = 'segredo-do-agendador-de-teste-1234';
    try {
      const r = await publicar(saldoAbaixo(10_000_000));
      const resposta = await chamar('POST', '/automacoes/rodar', process.env.AUTOMACOES_SEGREDO);
      assert.equal(resposta.status, 200);
      assert.equal(resposta.corpo.regras.avisos, 1);
      assert.deepEqual((await chamar('GET', `/automacoes?empresa_id=${s.e1.id}`, s.token)).corpo.items, []);
      const mudar = await chamar('PATCH', `/automacoes/${r.linha.id}`, s.token, { empresa_id: s.e1.id, operation_id: recibo(), nome: 'x' });
      assert.equal(mudar.corpo.code, 'AUTOMACAO_NOT_FOUND');
    } finally { if (antes === undefined) delete process.env.AUTOMACOES_SEGREDO; else process.env.AUTOMACOES_SEGREDO = antes; }
  });
});

describe('propostas', () => {
  const PRODUTO_NOVO = () => montar(
    { op: 'no_horario', hora: 7 }, ...SALDO_POR_PRODUTO, { op: 'definir_condicao', condicao: { campo: 'produto_id', op: 'igual', valor: s.diesel.id } },
    { op: 'propor', proposta: { titulo: 'Manutenção por causa de {produto}', operacao: 'manutencao.confirmar', corpo: { bem_id: s.trator.id, tipo: 'CORRETIVA', descricao: { texto: 'Olhar o tanque: {total}' }, data: { hoje: true } } } },
  );

  test('fica pronta sem gravar nada; confirmada, grava uma vez pela rota real', async () => {
    const r = await publicar(PRODUTO_NOVO());
    const antes = await prisma().manutencaoBem.count();
    const rodada = await rodar();
    assert.deepEqual([rodada.propostas, rodada.avisos], [1, 1], (await r.ver()).ultimo_erro);
    assert.equal(await prisma().manutencaoBem.count(), antes, 'a automação não lança');
    const { corpo: { propostas } } = await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}`, s.token);
    assert.equal(propostas.length, 1);
    assert.match(propostas[0].titulo, /Diesel/);
    assert.ok(!('operation_id' in propostas[0].corpo) && !('empresa_id' in propostas[0].corpo));
    assert.deepEqual(propostas[0].linhas.map((l) => l.rotulo).sort(), ['Data', 'Descrição', 'Máquina', 'Tipo'], 'quem confere lê nomes, não códigos');
    assert.ok(!JSON.stringify(propostas[0].linhas).includes(s.trator.id));
    assert.notEqual(propostas[0].operacao_nome, propostas[0].operacao);
    const url = `/plataforma/propostas/${propostas[0].id}/confirmar`;
    const [a, b] = await Promise.all([1, 2].map(() => chamar('POST', url, s.token, { empresa_id: s.e1.id })));
    const certa = [a, b].find((x) => x.status === 200);
    assert.equal(certa?.corpo.confirmada, true, JSON.stringify([a, b]));
    assert.equal(await prisma().manutencaoBem.count(), antes + 1);
    // O que já se decidiu continua à vista: quem lançou, quando e o registro que saiu.
    const historico = async (situacao, resto = '') => (await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}&situacao=${situacao}${resto}`, s.token)).corpo;
    const gravada = await prisma().manutencaoBem.findFirst({ where: { cliente_id: s.c }, orderBy: { createdAt: 'desc' } });
    const [feita] = (await historico('LANCADA')).propostas;
    assert.deepEqual([feita.id, feita.decidida_por_nome, Boolean(feita.decidida_em), feita.registro?.tipo, feita.registro?.id], [propostas[0].id, s.usuario.nome, true, 'ManutencaoBem', gravada.id]);
    assert.deepEqual([(await historico('NAO_LANCADA')).propostas, (await historico('PENDENTE')).propostas], [[], []]);
    assert.equal((await chamar('POST', url, s.token, { empresa_id: s.e1.id })).corpo.details.motivo, 'proposta_decidida');
    assert.ok((await avisosDe(r.linha.id))[0].resolvido_em, 'sem proposta pendente, o aviso fica resolvido');
    const trilha = await prisma().auditLog.findFirst({ where: { cliente_id: s.c, entidade: 'ManutencaoBem' }, orderBy: { createdAt: 'desc' } });
    assert.equal(trilha.origem, 'automacao');
    assert.equal(trilha.usuario_id, s.usuario.id, 'quem confirmou responde pelo lançamento');
  });

  test('corrigir antes de confirmar: grava o corrigido, conta o que mudou, e só o que se corrige (D-PROD-844)', async () => {
    await publicar(PRODUTO_NOVO());
    await rodar();
    const lista = async () => (await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}`, s.token)).corpo.propostas;
    const [p] = await lista();
    assert.deepEqual(p.corrigir.map((c) => [c.id, c.especie, c.obrigatorio, c.maximo]).sort(), [['data', 'data', true, undefined], ['descricao', 'texto', true, 2000]], 'a máquina e o tipo não se corrigem aqui; o que cada um aceita vem da rota');
    assert.deepEqual(p.linhas_fixas.map((l) => l.rotulo).sort(), ['Máquina', 'Tipo'], 'o resumo que fica ao lado dos campos');
    const confirmar = (corrigir, visto) => chamar('POST', `/plataforma/propostas/${p.id}/confirmar`, s.token, { empresa_id: s.e1.id, corrigir, ...(visto ? { visto } : {}) });
    const antes = await prisma().manutencaoBem.count();
    for (const errada of [[{ id: 'bem_id', valor: 'outro' }], [{ id: 'data', valor: 'ontem' }], [{ id: 'data', valor: '' }], [{ id: 'descricao', valor: ' ' }], [{ id: 'descricao', valor: 'x'.repeat(2001) }], [{ id: 'operation_id', valor: 'x' }]]) {
      const r = await confirmar(errada);
      assert.deepEqual([r.status, r.corpo.confirmada, Boolean(r.corpo.motivo)], [200, false, true], JSON.stringify([errada, r.corpo]));
    }
    // A rota recusou o corrigido: nada gravado, e ela volta a ser a que a automação deixou.
    assert.equal((await confirmar([{ id: 'data', valor: '2099-01-01' }])).corpo.confirmada, false);
    const [depois] = await lista();
    assert.deepEqual([depois.corpo.data, await prisma().manutencaoBem.count(), Object.keys(depois.resultado)], [p.corpo.data, antes, ['recusa']]);
    // Quem ficou com a lista de antes aberta confere de novo, em vez de confirmar o que não leu.
    assert.equal((await confirmar([], p.visto)).corpo.details.motivo, 'proposta_mudou');
    assert.equal((await confirmar([{ id: 'descricao', valor: '  Trocar o filtro ' }, { id: 'data', valor: p.corpo.data }], depois.visto)).corpo.confirmada, true);
    const gravada = await prisma().manutencaoBem.findFirst({ where: { cliente_id: s.c }, orderBy: { createdAt: 'desc' } });
    assert.deepEqual([gravada.descricao.toLowerCase(), await prisma().manutencaoBem.count()], ['trocar o filtro', antes + 1]);
    const trilha = await prisma().auditLog.findFirst({ where: { cliente_id: s.c, acao: 'automacao.proposta_confirmada' }, orderBy: { createdAt: 'desc' } });
    assert.deepEqual(trilha.dados_novos.corrigido.map((x) => [x.campo, x.para]), [['descricao', 'Trocar o filtro']], 'a data igual não conta como correção');
  });
  test('uma presa não se corrige; quem retoma repete o corrigido, e a trilha e a volta sabem como era', async () => {
    await publicar(PRODUTO_NOVO());
    await rodar();
    const { id, corpo } = await prisma().propostaAutomacao.findFirst();
    const presa = (mudado, mudou) => prisma().propostaAutomacao.update({ where: { id }, data: { situacao: 'CONFIRMANDO', decidida_em: new Date(0), corpo: { ...corpo, ...mudado }, resultado: { correcao: { mudou, corpo } } } });
    await presa({ data: '2099-01-01' }, [{ campo: 'data', de: corpo.data, para: '2099-01-01' }]);
    const [p] = (await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}`, s.token)).corpo.propostas;
    assert.deepEqual([p.id, p.corrigir, 'correcao' in p.resultado], [id, undefined, false]);
    const confirmar = (corrigir) => chamar('POST', `/plataforma/propostas/${id}/confirmar`, s.token, { empresa_id: s.e1.id, ...(corrigir ? { corrigir } : {}) });
    const r = await confirmar([{ id: 'descricao', valor: 'OUTRA' }]);
    assert.deepEqual([r.status, r.corpo.details?.motivo], [409, 'confirmacao_incerta']);
    // A rota recusou o que ficou preso: volta a ser o que a automação deixou.
    assert.equal((await confirmar()).corpo.confirmada, false);
    assert.deepEqual(await prisma().propostaAutomacao.findUnique({ where: { id }, select: { situacao: true, corpo: true } }), { situacao: 'PENDENTE', corpo });
    await presa({ descricao: 'Corrigida' }, [{ campo: 'descricao', de: corpo.descricao, para: 'Corrigida' }]);
    assert.equal((await confirmar()).corpo.confirmada, true);
    const trilha = await prisma().auditLog.findFirst({ where: { cliente_id: s.c, acao: 'automacao.proposta_confirmada' }, orderBy: { createdAt: 'desc' } });
    assert.deepEqual(trilha.dados_novos.corrigido, [{ campo: 'descricao', de: corpo.descricao, para: 'Corrigida' }]);
  });

  test('a rota recusou: nada gravado, continua pendente com o motivo; recusar encerra', async () => {
    const doc = PRODUTO_NOVO();
    doc.entao[0].corpo.data = '2099-01-01';
    await publicar(doc);
    await rodar();
    const { id } = await prisma().propostaAutomacao.findFirst();
    const r = await chamar('POST', `/plataforma/propostas/${id}/confirmar`, s.token, { empresa_id: s.e1.id });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    assert.equal(r.corpo.confirmada, false);
    assert.ok(r.corpo.motivo);
    assert.equal((await prisma().propostaAutomacao.findUnique({ where: { id } })).situacao, 'PENDENTE');
    assert.equal((await chamar('POST', `/plataforma/propostas/${id}/recusar`, s.token, { empresa_id: s.e1.id })).status, 200);
    assert.equal((await chamar('POST', `/plataforma/propostas/${id}/recusar`, s.token, { empresa_id: s.e1.id })).status, 409);
  });

  test('a que ficou no meio se recusa se nada foi gravado; se foi, só o Confirmar termina (D-PROD-851)', async () => {
    await publicar(PRODUTO_NOVO());
    await rodar();
    const { id, corpo } = await prisma().propostaAutomacao.findFirst();
    const presa = () => prisma().propostaAutomacao.update({ where: { id }, data: { situacao: 'CONFIRMANDO', decidida_em: new Date(0) } });
    const pedir = (como) => chamar('POST', `/plataforma/propostas/${id}/${como}`, s.token, { empresa_id: s.e1.id });
    // A caminho agora mesmo: ninguém recusa por baixo de quem está confirmando.
    await prisma().propostaAutomacao.update({ where: { id }, data: { situacao: 'CONFIRMANDO', decidida_em: new Date() } });
    assert.equal((await pedir('recusar')).corpo.details.motivo, 'proposta_decidida');
    await presa();
    assert.equal((await pedir('recusar')).status, 200);
    assert.equal((await prisma().propostaAutomacao.findUnique({ where: { id } })).situacao, 'RECUSADA');
    // Agora com o lançamento já gravado, e a confirmação que não chegou a ser anotada.
    await prisma().propostaAutomacao.update({ where: { id }, data: { situacao: 'PENDENTE', decidida_em: null } });
    assert.equal((await pedir('confirmar')).corpo.confirmada, true);
    const quantas = await prisma().manutencaoBem.count();
    await presa();
    assert.equal((await pedir('recusar')).corpo.details.motivo, 'ja_gravada');
    assert.deepEqual([(await pedir('confirmar')).corpo.confirmada, await prisma().manutencaoBem.count()], [true, quantas], corpo.operation_id);
  });

  test('o que espera vem em páginas, o que vence antes primeiro (D-PROD-851)', async () => {
    await publicar(PRODUTO_NOVO());
    await rodar();
    const p = await prisma().propostaAutomacao.findFirst();
    const agora = Date.now();
    await prisma().propostaAutomacao.createMany({ data: Array.from({ length: 59 }, (_, i) => ({ ...p, id: `esp-${String(i).padStart(2, '0')}`, chave: `esp-${i}`, origem: `esp-${i}`, vence_em: new Date(agora + (60 + Math.floor(i / 2)) * 60_000), createdAt: new Date(agora - i * 1000) })) });
    const pagina = async (depois) => (await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}${depois ? `&depois=${encodeURIComponent(depois)}` : ''}`, s.token)).corpo;
    const um = await pagina();
    const dois = await pagina(um.proximo);
    const todas = [...um.propostas, ...dois.propostas];
    assert.deepEqual([um.propostas.length, dois.propostas.length, dois.proximo, new Set(todas.map((x) => x.id)).size], [50, 10, null, 60]);
    assert.deepEqual([todas[0].id, todas.at(-1).id], ['esp-00', p.id]);
  });

  test('o que terminou sem lançar aparece junto, em páginas, e só para quem pode decidir', async () => {
    await publicar(PRODUTO_NOVO());
    await rodar();
    const p = await prisma().propostaAutomacao.findFirst();
    await prisma().propostaAutomacao.delete({ where: { id: p.id } });
    const agora = Date.now();
    const situacoes = ['RECUSADA', 'VENCIDA', 'ENCERRADA', 'CONFIRMADA'];
    await prisma().propostaAutomacao.createMany({ data: Array.from({ length: 56 }, (_, i) => ({ ...p, id: `hist-${String(i).padStart(2, '0')}`, chave: `hist-${i}`, situacao: situacoes[i % 4], updatedAt: new Date(agora - Math.floor(i / 2) * 1000) })) });
    const pagina = async (depois = '', token = s.token) => (await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}&situacao=NAO_LANCADA${depois}`, token));
    await prisma().propostaAutomacao.createMany({ data: Array.from({ length: 12 }, (_, i) => ({ ...p, id: `velha-${i}`, chave: `velha-${i}`, situacao: 'VENCIDA', updatedAt: new Date(agora - 1e6) })) });
    const [um, ...resto] = [(await pagina()).corpo];
    assert.deepEqual([um.propostas.length, Boolean(um.proximo), resto.length], [50, true, 0]);
    const dois = (await pagina(`&depois=${encodeURIComponent(um.proximo)}`)).corpo;
    assert.deepEqual([dois.propostas.length, dois.proximo], [4, null]);
    assert.equal(new Set([...um.propostas, ...dois.propostas].map((x) => x.id)).size, 54, 'nenhuma se repete nem falta, também com a mesma hora');
    assert.deepEqual([um.propostas[0].id, dois.propostas.at(-1).id.startsWith('velha-')], ['hist-01', true], 'o que terminou por último vem primeiro, seja quando for que nasceu');
    assert.equal((await pagina('&depois=nada')).status, 400);
    const { ctx } = await pessoaCom([{ tela_id: 'sup-estoque', visualizar: true }]);
    assert.deepEqual(await portaMaike.propostas.pagina(await portaMaike.pessoa(ctx), s.e1.id, { situacao: 'NAO_LANCADA' }), { propostas: [], proximo: null });
  });

  test('vencida não confirma; outra fazenda e quem não pode fazer a operação não a encontram', async () => {
    await publicar(PRODUTO_NOVO());
    await rodar();
    const { id } = await prisma().propostaAutomacao.findFirst();
    assert.equal((await chamar('POST', `/plataforma/propostas/${id}/confirmar`, s.token, { empresa_id: s.e2.id })).status, 404);
    const { ctx } = await pessoaCom([{ tela_id: 'sup-estoque', visualizar: true }]);
    const pessoa = await portaMaike.pessoa(ctx);
    assert.deepEqual(await portaMaike.propostas.listar(pessoa, s.e1.id), []);
    await assert.rejects(portaMaike.propostas.confirmar(ctx, pessoa, s.e1.id, id, async () => { throw new Error('não pode chegar aqui'); }), (e) => e.code === 'PLATAFORMA_NAO_ENCONTRADO');
    await prisma().propostaAutomacao.update({ where: { id }, data: { vence_em: new Date(Date.now() - 1000) } });
    assert.equal((await chamar('POST', `/plataforma/propostas/${id}/confirmar`, s.token, { empresa_id: s.e1.id })).status, 409);
    await portaMaike.agendador.sincronizar();
    assert.equal((await prisma().propostaAutomacao.findUnique({ where: { id } })).situacao, 'VENCIDA');
  });

  test('quem publicou não pode fazer a operação: a regra nem propõe', async () => {
    const { u } = await pessoaCom([{ tela_id: 'sup-estoque', visualizar: true }]);
    const r = await publicar(PRODUTO_NOVO(), { autor: u.id });
    assert.equal((await rodar()).erros, 1);
    assert.match((await r.ver()).ultimo_erro, /não pode fazer/);
    assert.equal(await prisma().propostaAutomacao.count(), 0);
  });
});

describe('central de avisos', () => {
  const aviso = (extra = {}) => prisma().avisoInterno.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, modulo: 'estoque', titulo: 'Aviso', texto: 'x', chave: randomUUID(), fonte: 'estoque.camadas', campos: ['produto'], ...extra } });
  const listar = async (q = '') => (await chamar('GET', `/plataforma/avisos?empresa_id=${s.e1.id}${q}`, s.token)).corpo;

  test('ler, arquivar, adiar e voltar; a contagem de novos acompanha', async () => {
    const [a, b] = [await aviso(), await aviso({ prioridade: 'critica' })];
    assert.deepEqual([(await listar()).novos, (await listar()).criticos], [2, 1]);
    const marcar = (ids, acao, ate) => chamar('POST', '/plataforma/avisos/marcar', s.token, { empresa_id: s.e1.id, ids, acao, ...(ate ? { ate } : {}) });
    assert.equal((await marcar([a.id, a.id, 'nao-existe'], 'ler')).corpo.marcados, 1);
    assert.deepEqual((await listar('&mostrar=novos')).itens.map((x) => x.id), [b.id]);
    await marcar([a.id], 'arquivar');
    assert.deepEqual((await listar()).itens.map((x) => x.id), [b.id]);
    assert.deepEqual((await listar('&mostrar=arquivados')).itens.map((x) => x.id), [a.id]);
    await marcar([a.id], 'restaurar');
    assert.equal((await marcar([b.id], 'adiar')).status, 400, 'adiar pede a data');
    assert.equal((await marcar([b.id], 'adiar', new Date(Date.now() + 200 * 86_400_000).toISOString())).status, 400);
    assert.equal((await marcar([b.id], 'adiar', new Date(Date.now() + 86_400_000).toISOString())).status, 200);
    assert.deepEqual([(await listar()).itens.map((x) => x.id), (await listar()).novos], [[a.id], 0]);
    await prisma().avisoDaPessoa.updateMany({ where: { aviso_id: b.id }, data: { adiado_ate: new Date(Date.now() - 1000), lido_em: new Date(Date.now() - 5000) } });
    assert.equal((await listar()).novos, 1, 'o adiado volta como novo');
  });

  test('cada um vê só o que é para ele e o que pode ver; o mesmo vale para o sino do chat', async () => {
    const { u, ctx } = await pessoaCom([{ tela_id: 'sup-estoque', visualizar: true }]);
    const doEstoque = await aviso();
    const doFinanceiro = await aviso({ modulo: 'financeiro', fonte: 'financeiro.titulos', campos: ['saldo'] });
    const campoFechado = await aviso({ fonte: 'patrimonio.manutencoes', campos: ['mao_de_obra'] });
    const deOutro = await aviso({ destinatarios: [s.usuario.id] });
    const dele = await aviso({ destinatarios: [u.id] });
    const fonteSumiu = await aviso({ fonte: 'nao.existe', campos: [] });
    const { listarAvisos } = await import('../src/plataforma/porta/index.js');
    const vistos = async (c) => new Set((await listarAvisos(c, { empresa_id: s.e1.id })).items.map((x) => x.id));
    assert.deepEqual(await vistos(ctx), new Set([doEstoque.id, dele.id]));
    const doAdmin = await vistos({ requestId: 'r', auth: { clienteId: s.c, usuarioId: s.usuario.id, login: s.usuario.login } });
    assert.deepEqual(doAdmin, new Set([doEstoque.id, doFinanceiro.id, campoFechado.id, deOutro.id]));
    assert.ok(!doAdmin.has(fonteSumiu.id), 'dado que não existe mais não aparece para ninguém');
    // Marcar aviso que não vê não vale.
    const { criarCentralDeAvisos } = await import('../src/plataforma/avisos/centralDeAvisos.js');
    assert.deepEqual(await criarCentralDeAvisos(portaMaike).marcar(ctx, { empresa_id: s.e1.id, ids: [doFinanceiro.id, deOutro.id], acao: 'arquivar' }), { marcados: 0 });
  });

  test('outro cliente não vê nem marca, e não usa a fazenda daqui', async () => {
    const a = await aviso();
    const outro = await montarAbastecimento(app);
    assert.equal((await chamar('GET', `/plataforma/avisos?empresa_id=${s.e1.id}`, outro.token)).status, 404);
    const r = await chamar('POST', '/plataforma/avisos/marcar', outro.token, { empresa_id: outro.e1.id, ids: [a.id], acao: 'ler' });
    assert.equal(r.corpo.marcados, 0);
  });

  test('categoria desligada some, menos o crítico; silêncio; preferência inválida', async () => {
    const [normal, critico] = [await aviso({ categoria: 'estoque' }), await aviso({ categoria: 'estoque', prioridade: 'critica' })];
    const guardar = (p) => chamar('PUT', '/plataforma/avisos/preferencias', s.token, p);
    assert.equal((await guardar({ desligadas: ['estoque'], silencio_de: null, silencio_ate: null })).status, 200);
    const r = await listar();
    assert.deepEqual([r.itens.map((x) => x.id), r.novos], [[critico.id], 1]);
    assert.ok(normal.id);
    assert.equal((await guardar({ desligadas: ['inventada'], silencio_de: null, silencio_ate: null })).status, 400);
    assert.equal((await guardar({ desligadas: [], silencio_de: 22, silencio_ate: null })).status, 400);
    assert.equal((await guardar({ desligadas: [], silencio_de: 22, silencio_ate: 6 })).status, 200);
    assert.deepEqual((await chamar('GET', '/plataforma/avisos/preferencias', s.token)).corpo.silencio_de, 22);
  });

  test('páginas sem repetir nem pular, mesmo com aviso do mesmo instante', async () => {
    const createdAt = new Date();
    const ids = [];
    for (let i = 0; i < 7; i += 1) ids.push((await aviso({ createdAt })).id);
    const vistos = [];
    let depois = '';
    do {
      const r = await listar(`&limite=3${depois}`);
      vistos.push(...r.itens.map((x) => x.id));
      depois = r.proximo ? `&depois=${encodeURIComponent(r.proximo)}` : '';
    } while (depois);
    assert.deepEqual([...vistos].sort(), [...ids].sort());
    assert.equal((await chamar('GET', `/plataforma/avisos?empresa_id=${s.e1.id}&depois=lixo`, s.token)).status, 400);
  });
});

describe('montar e acompanhar', () => {
  test('desligado, ninguém entra; ligado, só o administrador', async () => {
    process.env.MAK_STUDIO_LIGADO_PARA = '';
    assert.equal((await chamar('GET', `/plataforma/automacoes?empresa_id=${s.e1.id}`, s.token)).status, 403);
    assert.equal((await chamar('GET', `/plataforma/avisos?empresa_id=${s.e1.id}`, s.token)).status, 200, 'os avisos são de todos');
    process.env.MAK_STUDIO_LIGADO_PARA = `outro, ${s.usuario.id}`;
    assert.equal((await chamar('GET', `/plataforma/automacoes?empresa_id=${s.e1.id}`, s.token)).status, 200);
    process.env.MAK_STUDIO_LIGADO_PARA = '*';
  });

  test('ligar e desligar com recibo; religar começa do agora; histórico', async () => {
    const r = await publicar(saldoAbaixo(10_000_000), { ligar: false });
    const op = recibo();
    const ligar = (ativo, operation_id = recibo()) => chamar('PATCH', `/plataforma/automacoes/${r.linha.id}`, s.token, { empresa_id: s.e1.id, operation_id, ativo });
    assert.equal((await ligar(true, op)).corpo.ativo, true);
    assert.equal((await ligar(true, op)).status, 200, 'repetir o mesmo pedido');
    assert.equal((await ligar(false, op)).status, 409, 'o mesmo recibo com outro pedido');
    assert.ok((await r.ver()).proxima_em > new Date(), 'liga e espera a hora');
    await r.devida();
    await rodar();
    const { corpo } = await chamar('GET', `/plataforma/automacoes?empresa_id=${s.e1.id}`, s.token);
    assert.equal(corpo.automacoes[0].ativo, true);
    assert.equal(corpo.automacoes[0].resumo.find((l) => l.rotulo === 'Se').valor, 'Saldo menor que 10000000');
    const h = await chamar('GET', `/plataforma/automacoes/${r.linha.id}/historico?empresa_id=${s.e1.id}`, s.token);
    assert.deepEqual(h.corpo.rodadas.map((x) => [x.resultado, x.avisos, x.versao]), [['AGIU', 1, 1]]);
    await ligar(false);
    await ligar(true);
    assert.deepEqual((await r.ver()).situacoes, {});
    assert.equal((await chamar('PATCH', `/plataforma/automacoes/${r.linha.id}`, s.token, { empresa_id: s.e2.id, operation_id: recibo(), ativo: false })).status, 404);
  });

  test('simular diz o que encontraria e quantas vezes teria avisado, sem gravar nada', async () => {
    const simular = async (documento) => (await chamar('POST', '/plataforma/automacoes/simular', s.token, { empresa_id: s.e1.id, documento })).corpo;
    const agora = await simular(saldoAbaixo(10_000_000));
    assert.equal(agora.ok, true, JSON.stringify(agora));
    assert.ok(agora.simulacao.agora.total > 0);
    assert.match(agora.simulacao.agora.exemplos[0], /: [\d.,]+ (L|KG)$/);
    assert.equal(agora.simulacao.agora.aviso.titulo, 'Saldo baixo');
    assert.ok(agora.simulacao.agora.aviso.texto.split('\n').includes(agora.simulacao.agora.exemplos[0]), 'o aviso como vai chegar');
    await s.abastecer({ quantidade: '12' });
    await s.abastecer({ quantidade: '40' });
    await envelhecer();
    const doFato = await simular(montar(
      { op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true },
      { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'entre', valor: ['39', '41'] } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Grande', texto: '{bem}: {quantidade}', juntar: false } },
    ));
    assert.equal(doFato.simulacao.historico.avisos, 1, JSON.stringify(doFato));
    assert.ok(doFato.simulacao.historico.fatos >= 2);
    const comPassado = await simular(montar(
      { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', periodo: { tipo: 'hoje' } }, { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'maior', valor: '0' } },
      { op: 'avisar', aviso: { ...AVISO, titulo: 'Abastecimentos do dia', texto: '{bem}: {quantidade}' } },
    ));
    assert.equal(typeof comPassado.simulacao.historico.avisos, 'number');
    assert.ok(comPassado.simulacao.avisos.some((a) => a.includes('às 7h o dia mal começou')), 'de manhã, "hoje" ainda está quase vazio (D-PROD-777)');
    const errada = await simular({ ...saldoAbaixo(1), se: { campo: 'nao_ha', op: 'igual', valor: '1' } });
    assert.deepEqual([errada.ok, errada.simulacao], [false, null]);
    assert.deepEqual([await prisma().automacao.count(), await prisma().avisoInterno.count()], [0, 0]);
  });

  test('as fontes de reposição e de preventiva existem para a regra; o vocabulário vem conferível', async () => {
    const { corpo } = await chamar('GET', '/plataforma/automacoes/vocabulario', s.token);
    for (const f of ['estoque.reposicao', 'patrimonio.preventivas']) assert.ok(corpo.dados.some((d) => d.id === f && !d.so_agrupada), f);
    assert.ok(corpo.operacoes.some((o) => o.id === 'manutencao.confirmar' && o.campos.includes('bem_id*')));
    const existe = portaMaike.existePara();
    const repor = montar({ op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'estoque.reposicao' }, { op: 'definir_condicao', condicao: { campo: 'pede_reposicao', op: 'igual', valor: true } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Repor', texto: '{produto} em {local}: {saldo}, repor {repor}' } });
    assert.deepEqual(conferirAutomacao(repor, { existe }).problemas, []);
    await prisma().produtoReposicaoLocal.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, produto_id: s.diesel.id, local_estoque_id: s.local.id, ponto_reposicao: '9000000', estoque_maximo: '9500000' } });
    const r = await publicar(repor);
    await rodar();
    const [a] = await avisosDe(r.linha.id);
    assert.match(a?.texto ?? (await r.ver()).ultimo_erro, /^Diesel S10 \(L\) em Tanque/);
    const preventiva = montar({ op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'patrimonio.preventivas' }, { op: 'definir_condicao', condicao: { campo: 'situacao', op: 'em', valor: ['VENCIDO', 'PROXIMO'] } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Preventivas', texto: '{plano} de {bem}' } });
    await prisma().planoManutencaoBem.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, bem_id: s.trator.id, nome: 'Troca de óleo', intervalo_dias: 30, ultima_data: new Date('2027-01-01T00:00:00Z'), usuario_id: s.usuario.id, usuario_nome: 'x' } });
    const p = await publicar(preventiva);
    await rodar();
    assert.match((await avisosDe(p.linha.id))[0]?.texto ?? (await p.ver()).ultimo_erro, /^Troca de óleo de /);
  });
});

describe('de ponta a ponta, pela base de definições', () => {
  after(() => usarRegras(LEITOR_DE_TESTE));
  test('criar, publicar para teste e para todos, ligar, avisar, mudar a versão e desativar', async () => {
    usarRegras(null);
    const definir = async (metodo, url, corpo, espera = 200) => { const r = await chamar(metodo, url, s.token, { operation_id: recibo(), ...corpo }); assert.equal(r.status, espera, JSON.stringify(r.corpo)); return r.corpo; };
    const partes = (limite) => [
      { op: 'no_horario', hora: 7 }, ...SALDO_POR_PRODUTO, { op: 'definir_condicao', condicao: { e: [{ campo: 'produto_id', op: 'igual', valor: s.diesel.id }, { campo: 'total', op: 'menor', valor: String(limite) }] } },
      { op: 'avisar', aviso: { ...AVISO, titulo: 'Diesel baixo', texto: '{total}' } },
    ];
    const ruim = await chamar('POST', '/studio/definicoes', s.token, { operation_id: recibo(), tipo: 'automacao', nome: 'x', alteracoes: [{ op: 'agrupar', campos: [], contas: [] }] });
    assert.deepEqual([ruim.status, ruim.corpo.details?.motivo], [400, 'alteracao_recusada'], 'a recusa da automação chega como recusa, não como defeito');
    let { definicao: d, problemas } = await definir('POST', '/studio/definicoes', { tipo: 'automacao', nome: 'Diesel', alteracoes: partes(10) }, 201);
    assert.deepEqual(problemas, []);
    // Só em teste, ainda não roda para ninguém.
    ({ definicao: d } = await definir('POST', `/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'teste' }));
    await rodar();
    assert.equal(await prisma().automacao.count(), 0);
    ({ definicao: d } = await definir('POST', `/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'todos' }));
    await rodar();
    const daFazenda = () => prisma().automacao.findUnique({ where: { cliente_id_definicao_id_empresa_id: { cliente_id: s.c, definicao_id: d.id, empresa_id: s.e1.id } } });
    let linha = await daFazenda();
    assert.deepEqual([linha.ativo, linha.criado_por, linha.definicao_versao], [false, s.usuario.id, 1], 'nasce desligada');
    const devida = () => prisma().automacao.update({ where: { id: linha.id }, data: { proxima_em: new Date(0) } });
    await saldoDoDiesel('5');
    assert.equal((await chamar('PATCH', `/plataforma/automacoes/${linha.id}`, s.token, { empresa_id: s.e1.id, operation_id: recibo(), ativo: true })).status, 200);
    await devida();
    assert.equal((await rodar()).avisos, 1, (await daFazenda()).ultimo_erro);
    assert.equal((await chamar('GET', `/plataforma/avisos?empresa_id=${s.e1.id}`, s.token)).corpo.itens[0].texto, '5 L');

    // Versão nova: continua ligada, com a regra trocada.
    ({ definicao: d } = await definir('PATCH', `/studio/definicoes/${d.id}`, { versao: d.versao, alteracoes: partes(3) }));
    ({ definicao: d } = await definir('POST', `/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'teste' }));
    await rodar();
    assert.equal((await daFazenda()).definicao_versao, 1, 'em teste, a dos outros continua');
    ({ definicao: d } = await definir('POST', `/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'todos' }));
    await rodar();
    await devida();
    assert.equal((await rodar()).avisos, 0, 'o saldo 5 não está abaixo de 3');
    linha = await daFazenda();
    assert.deepEqual([linha.definicao_versao, linha.ativo], [2, true]);

    // Só numa fazenda, e depois fora do ar.
    ({ definicao: d } = await definir('PUT', `/studio/definicoes/${d.id}/acesso`, { versao: d.versao, empresas: [s.e2.id], testadores: [] }));
    await rodar();
    assert.equal((await daFazenda()).ativo, false);
    ({ definicao: d } = await definir('PUT', `/studio/definicoes/${d.id}/situacao`, { versao: d.versao, situacao: 'desativado' }));
    assert.equal((await rodar()).rodadas, 0);
  });

  test('a tela: rascunho na lista, ligar logo depois de publicar, e o que ela precisa para montar', async () => {
    usarRegras(null);
    const definir = async (url, corpo, espera = 200) => { const r = await chamar('POST', url, s.token, { operation_id: recibo(), ...corpo }); assert.equal(r.status, espera, JSON.stringify(r.corpo)); return r.corpo.definicao; };
    const ligar = (corpo) => chamar('POST', '/plataforma/automacoes/ligar', s.token, { empresa_id: s.e1.id, operation_id: recibo(), ativo: true, ...corpo });
    const lista = async (empresa = s.e1.id) => (await chamar('GET', `/plataforma/automacoes?empresa_id=${empresa}`, s.token)).corpo;
    const doc = saldoAbaixo(10);
    let d = await definir('/studio/definicoes', { documento: { ...doc, nome: 'Diesel no fim' } }, 201);
    const daLista = async () => (await lista()).definicoes.find((x) => x.id === d.id);
    let l = await daLista();
    assert.deepEqual([l.nome, l.situacao, l.versao_real, l.quando, l.faz], ['Diesel no fim', 'rascunho', null, { tipo: 'horario', hora: 7 }, ['avisar']]);
    assert.ok(l.resumo.some((x) => x.rotulo === 'Se') && !('rascunho' in l) && !('acesso' in l));
    assert.deepEqual([(await ligar({ definicao_id: d.id })).corpo.details?.motivo, (await ligar({ definicao_id: 'nao-ha' })).status], ['automacao_nao_publicada', 409]);

    d = await definir(`/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'teste' });
    assert.equal((await ligar({ definicao_id: d.id })).status, 409, 'só em teste, não liga');
    d = await definir(`/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'todos' });
    const operation_id = recibo();
    const [a, b] = [await ligar({ definicao_id: d.id, operation_id }), await ligar({ definicao_id: d.id, operation_id })];
    assert.deepEqual([a.status, a.corpo.ativo, a.corpo.definicao_id, a.corpo.versao], [200, true, d.id, 1], JSON.stringify(a.corpo));
    assert.deepEqual(b.corpo, a.corpo, 'repetir o mesmo pedido');
    assert.ok(a.corpo.proxima_em, 'já diz quando roda');
    const { automacoes } = await lista();
    assert.deepEqual([automacoes.length, automacoes[0].ativo, automacoes[0].quando.hora, automacoes[0].faz], [1, true, 7, ['avisar']]);
    assert.equal((await ligar({ definicao_id: d.id, ativo: false })).corpo.ativo, false);
    assert.equal(await prisma().automacao.count({ where: { empresa_id: s.e2.id, ativo: true } }), 0, 'a outra fazenda não liga junto');

    // Publicar a versão nova e ligar troca a regra na hora.
    const mudou = await chamar('PATCH', `/studio/definicoes/${d.id}`, s.token, { operation_id: recibo(), versao: d.versao, alteracoes: [{ op: 'no_horario', hora: 9 }] });
    d = mudou.corpo.definicao;
    d = await definir(`/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'teste' });
    d = await definir(`/studio/definicoes/${d.id}/publicar`, { versao: d.versao, para: 'todos' });
    assert.equal((await ligar({ definicao_id: d.id })).corpo.versao, 2);

    // Só na outra fazenda: daqui some, e não liga.
    const r = await chamar('PUT', `/studio/definicoes/${d.id}/acesso`, s.token, { operation_id: recibo(), versao: d.versao, empresas: [s.e2.id], testadores: [] });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    assert.equal(await daLista(), undefined);
    assert.equal((await ligar({ definicao_id: d.id })).status, 409);
    assert.ok((await lista(s.e2.id)).definicoes.some((x) => x.id === d.id));

    // O aparelho de quem usa não recebe a regra.
    const { definicoes } = (await chamar('GET', `/studio/disponiveis?empresa_id=${s.e2.id}`, s.token)).corpo;
    assert.deepEqual(definicoes, []);

    const { existe, pessoas } = (await chamar('GET', '/plataforma/automacoes/montador', s.token)).corpo;
    assert.deepEqual(conferirAutomacao(doc, { existe }), { ok: true, guardavel: true, problemas: [] }, 'a tela confere com as mesmas regras do servidor');
    assert.ok(pessoas.some((p) => p.id === s.usuario.id && p.nome) && existe.pessoas.includes(s.usuario.id));
    // Os testes da tela usam uma cópia do que esta rota manda; mudou de propósito, `ATUALIZAR_MONTADOR=1` regrava.
    const cita = { ...existe };
    delete cita.pessoas;
    if (process.env.ATUALIZAR_MONTADOR === '1') writeFileSync(COPIA_DO_MONTADOR, `/** Gerado: o que \`GET /plataforma/automacoes/montador\` manda. Regrave com \`ATUALIZAR_MONTADOR=1\` em plataformaAutomacoes.test.mjs. */\nexport default {\n${Object.entries(cita).map(([k, g]) => ` ${JSON.stringify(k)}: {\n${Object.entries(g).map(([i, v]) => `  ${JSON.stringify(i)}: ${JSON.stringify(v)}`).join(',\n')}\n }`).join(',\n')}\n};\n`);
    assert.deepEqual(cita, (await import(COPIA_DO_MONTADOR.href)).default, 'tests/apoio/montadorDasAutomacoes.js ficou para trás: rode este teste com ATUALIZAR_MONTADOR=1');
    const comum = await pessoaCom([{ tela_id: 'sup-estoque', visualizar: true }]);
    assert.ok(pessoas.length && !Object.hasOwn(pessoas[0], 'login') && comum.u.id);
  });

  test('quem publica não passa da própria permissão; com o módulo desligado, nada roda', async () => {
    usarRegras(null);
    const { u, ctx } = await pessoaCom([{ tela_id: 'sup-estoque', visualizar: true }]);
    assert.ok(u && ctx);
    const existe = await portaMaike.existeParaPublicar(await portaMaike.pessoa(ctx));
    assert.ok(existe.fontes['estoque.camadas'] && !existe.fontes['financeiro.titulos'] && existe.pessoas.includes(u.id));
    process.env.MAK_STUDIO_LIGADO_PARA = '';
    try { assert.equal(await rodar(), null); } finally { process.env.MAK_STUDIO_LIGADO_PARA = '*'; }
  });
});

describe('o que a revisão independente achou', () => {
  const todas = { visualizar: true, novo: true, salvar: true, editar: true };
  const linhaDe = (t) => ({ modulo_id: t.modulo, tela_id: t.tela, ...todas });
  /** Uma proposta por produto cujo nome começa com o prefixo. */
  const proporPorProduto = (prefixo) => montar(
    { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'cadastros.produtos' }, { op: 'definir_condicao', condicao: { campo: 'nome', op: 'contem', valor: prefixo } },
    { op: 'propor', proposta: { titulo: 'Olhar {nome}', operacao: 'manutencao.confirmar', corpo: { bem_id: s.trator.id, tipo: 'CORRETIVA', descricao: 'x', data: { hoje: true } } } },
  );
  const produtos = (prefixo, quantos) => prisma().produto.createMany({ data: Array.from({ length: quantos }, (_, i) => ({ cliente_id: s.c, empresa_id: s.e1.id, numero_produto: `${prefixo}-${i}`, nome_produto: `${prefixo} ${i}`, unidade_principal_estoque: 'L' })) });
  const proporDoDiesel = (titulo = 'Olhar o tanque', extra = []) => montar(
    { op: 'no_horario', hora: 7 }, ...SALDO_POR_PRODUTO, { op: 'definir_condicao', condicao: { e: [{ campo: 'produto_id', op: 'igual', valor: s.diesel.id }, { campo: 'total', op: 'menor', valor: '10' }] } },
    { op: 'propor', proposta: { titulo, operacao: 'manutencao.confirmar', corpo: { bem_id: s.trator.id, tipo: 'CORRETIVA', descricao: { texto: 'Saldo {total}' }, data: { hoje: true } } } }, ...extra,
  );
  const propostas = (situacao) => prisma().propostaAutomacao.findMany({ where: { cliente_id: s.c, ...(situacao ? { situacao } : {}) }, orderBy: { createdAt: 'asc' } });
  const grandes = (extra = []) => montar(
    { op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true },
    { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'maior', valor: '1' } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Abasteceram', texto: '{quantidade}' } }, ...extra,
  );

  test('1: quem pode fazer a operação mas não vê os dados não vê nem decide a proposta', async () => {
    await saldoDoDiesel('5');
    await publicar(proporDoDiesel());
    await rodar();
    const [p] = await propostas();
    assert.deepEqual([p.fonte, p.campos], ['estoque.camadas', ['produto', 'produto_id', 'quantidade', 'unidade']]);
    const { ctx } = await pessoaCom([linhaDe(TELAS.PATRIMONIO_BENS), linhaDe(TELAS.LANCAR_ATIVIDADE)], { modulos_permitidos: ['suporte-mapa', 'patrimonio', 'gestao-rural', 'suporte'] });
    const pessoa = await portaMaike.pessoa(ctx);
    assert.ok(pessoa.podeFazer(PROPONIVEIS.find((o) => o.id === 'manutencao.confirmar')), 'o teste precisa de quem possa fazer');
    assert.deepEqual(await portaMaike.propostas.listar(pessoa, s.e1.id), []);
    const nada = async () => { throw new Error('não pode chegar aqui'); };
    for (const f of [portaMaike.propostas.confirmar(ctx, pessoa, s.e1.id, p.id, nada), portaMaike.propostas.recusar(ctx, pessoa, s.e1.id, p.id)]) await assert.rejects(f, (e) => e.code === 'PLATAFORMA_NAO_ENCONTRADO');
  });

  test('2: uma proposta em aberto por situação, mesmo todo dia ou religando; acabou a situação, ela é encerrada', async () => {
    await saldoDoDiesel('5');
    const r = await publicar(proporDoDiesel('Olhar', [{ op: 'repetir', como: 'todo_dia' }]));
    await rodar();
    const ligar = (ativo) => chamar('PATCH', `/plataforma/automacoes/${r.linha.id}`, s.token, { empresa_id: s.e1.id, operation_id: recibo(), ativo });
    await ligar(false);
    await ligar(true);
    await r.devida();
    await rodar();
    assert.equal((await propostas()).length, 1);
    await saldoDoDiesel('50');
    await r.devida();
    await rodar();
    assert.deepEqual((await propostas()).map((p) => p.situacao), ['ENCERRADA']);
    assert.ok((await avisosDe(r.linha.id)).every((a) => a.resolvido_em));
    await saldoDoDiesel('5');
    await r.devida();
    await rodar();
    assert.deepEqual((await propostas()).map((p) => p.situacao), ['ENCERRADA', 'PENDENTE'], 'voltou: propõe de novo');
  });

  test('corrigida, troca o que a versão anterior deixou pronto; até lá, quem confere sabe que é de antes (D-PROD-851)', async () => {
    await saldoDoDiesel('5');
    const r = await publicar(proporDoDiesel('Errado'));
    await rodar();
    const lista = async () => (await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}`, s.token)).corpo.propostas.map((p) => [p.titulo, p.de_antes]);
    assert.deepEqual(await lista(), [['Errado', false]]);
    publicadas.set(r.id, { ...publicadas.get(r.id), versao: 2, doc: proporDoDiesel('Certo') });
    await portaMaike.agendador.sincronizar();
    assert.deepEqual(await lista(), [['Errado', true]]);
    await r.devida();
    assert.equal((await rodar()).propostas, 1, (await r.ver()).ultimo_erro);
    assert.deepEqual([await lista(), (await propostas()).map((p) => p.situacao)], [[['Certo', false]], ['ENCERRADA', 'PENDENTE']]);
    // Deixou de propor: o que estava pronto também sai.
    publicadas.set(r.id, { ...publicadas.get(r.id), versao: 3, doc: saldoAbaixo(10) });
    await portaMaike.agendador.sincronizar();
    await r.devida();
    await rodar();
    assert.deepEqual(await lista(), []);
  });

  test('3: os fatos do tempo em que ela falhava saem depois da correção, também se já tinha parado', async () => {
    for (const parada of [false, true]) {
      const doc = grandes();
      const r = await publicar({ ...doc, se: { campo: 'nao_ha', op: 'igual', valor: '1' } });
      await s.abastecer({ quantidade: '10' });
      await envelhecer(r.linha.id);
      for (let i = 0; i < (parada ? FALHAS_ATE_PARAR : 1); i += 1) { await r.devida(); assert.equal((await rodar()).erros, 1); }
      assert.equal((await r.ver()).ativo, !parada);
      publicadas.set(r.id, { ...publicadas.get(r.id), versao: 2, doc });
      await portaMaike.agendador.sincronizar();
      if (parada) await chamar('PATCH', `/plataforma/automacoes/${r.linha.id}`, s.token, { empresa_id: s.e1.id, operation_id: recibo(), ativo: true });
      await r.devida();
      assert.equal((await rodar()).avisos, 1, (await r.ver()).ultimo_erro ?? `parada: ${parada}`);
      publicadas.clear();
      await portaMaike.agendador.sincronizar();
    }
    // Desligada por alguém, sem erro: o que aconteceu nesse meio tempo não dispara.
    const r = await publicar(grandes(), { ligar: false });
    await prisma().automacao.update({ where: { id: r.linha.id }, data: { cursor_eventos: codificarCursor({ t: new Date(Date.now() - 600_000).toISOString(), i: '~' }) } });
    await chamar('PATCH', `/plataforma/automacoes/${r.linha.id}`, s.token, { empresa_id: s.e1.id, operation_id: recibo(), ativo: true });
    await r.devida();
    assert.equal((await rodar()).avisos, 0);
  });

  test('5: o que passa do limite sai na próxima vez, sem se perder', async () => {
    await produtos('ZZ', 25);
    const r = await publicar(proporPorProduto('ZZ'));
    assert.equal((await rodar()).propostas, 20, (await r.ver()).ultimo_erro);
    assert.match((await avisosDe(r.linha.id))[0].texto, /^20 lançamentos prontos .* Mais 5 na próxima vez\.$/);
    await r.devida();
    assert.equal((await rodar()).propostas, 5);
    await r.devida();
    assert.equal((await rodar()).propostas, 0);
    await prisma().produto.deleteMany({ where: { numero_produto: { startsWith: 'ZZ-' } } });
  });

  test('5: teto do dia: a situação fica sem marcar e avisa quando o número baixa; o crítico não espera', async () => {
    const cheio = (id) => prisma().avisoInterno.createMany({ data: Array.from({ length: AVISOS_POR_DIA }, (_, i) => ({ cliente_id: s.c, empresa_id: s.e1.id, automacao_id: id, modulo: 'estoque', titulo: 't', texto: 't', chave: `${id}-${i}` })) });
    const r = await publicar(saldoAbaixo(10_000_000));
    await cheio(r.linha.id);
    assert.equal((await rodar()).avisos, 0);
    await prisma().avisoInterno.updateMany({ data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } });
    await r.devida();
    assert.equal((await rodar()).avisos, 1);
    const critica = await publicar(saldoAbaixo(10_000_000, [{ op: 'avisar', aviso: { id: 'avisar_1', prioridade: 'critica' } }]));
    await cheio(critica.linha.id);
    assert.equal((await rodar()).avisos, 1);
  });

  test('5: regra de fato no teto segura os fatos e manda tudo quando o número baixa', async () => {
    const r = await publicar(grandes());
    await prisma().avisoInterno.createMany({ data: Array.from({ length: AVISOS_POR_DIA }, (_, i) => ({ cliente_id: s.c, empresa_id: s.e1.id, automacao_id: r.linha.id, modulo: 'estoque', titulo: 't', texto: 't', chave: `${r.linha.id}-${i}` })) });
    await s.abastecer({ quantidade: '10' });
    await envelhecer(r.linha.id);
    assert.equal((await rodar()).avisos, 0);
    await prisma().avisoInterno.updateMany({ data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } });
    await r.devida();
    assert.equal((await rodar()).avisos, 1);
  });

  test('5: regra de fato com mais propostas do que cabem deixa os outros fatos para a próxima', async () => {
    const r = await publicar(montar(
      { op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'maior', valor: '1' } },
      { op: 'propor', proposta: { titulo: 'Revisar', operacao: 'manutencao.confirmar', corpo: { bem_id: s.trator.id, tipo: 'CORRETIVA', descricao: 'x', data: { hoje: true } } } },
    ));
    for (let i = 0; i < 23; i += 1) await s.abastecer({ quantidade: '2' });
    await envelhecer(r.linha.id);
    // Só os 23 deste teste, cada um no seu instante.
    const fatos = await prisma().auditLog.findMany({ where: { cliente_id: s.c, entidade: 'AbastecimentoBem' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const doTeste = new Set((await prisma().abastecimentoBem.findMany({ where: { cliente_id: s.c }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 23, select: { id: true } })).map((x) => x.id));
    for (const [i, f] of fatos.entries()) await prisma().auditLog.update({ where: { id: f.id }, data: { createdAt: new Date(Date.now() - (doTeste.has(f.entidade_id) ? 400_000 : 3_600_000) + i) } });
    let total = 0;
    const vezes = [];
    for (let i = 0; i < 4; i += 1) { await r.devida(); const n = (await rodar()).propostas; vezes.push(n); total += n; }
    assert.equal(total, 23, `${vezes} ${(await r.ver()).ultimo_erro}`);
    assert.ok(Math.max(...vezes) <= 20);
  });

  test('5: regra de fato com mais avisos do que o dia aceita manda os que cabem, e o resto sai quando o número baixa, sem repetir', async () => {
    const outro = (titulo) => ({ op: 'avisar', aviso: { ...AVISO, titulo, texto: '{quantidade}', juntar: false } });
    const r = await publicar(montar(
      { op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'entre', valor: ['3', '4'] } },
      outro('Um'), outro('Dois'), outro('Três'),
    ));
    const ids = [];
    for (let i = 0; i < 25; i += 1) await s.abastecer({ quantidade: '3' });
    await envelhecer(r.linha.id);
    ids.push(...(await prisma().abastecimentoBem.findMany({ where: { cliente_id: s.c }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 25, select: { id: true } })).map((x) => x.id));
    for (const [i, id] of ids.entries()) await prisma().auditLog.updateMany({ where: { cliente_id: s.c, entidade: 'AbastecimentoBem', entidade_id: id }, data: { createdAt: new Date(Date.now() - 400_000 + i) } });
    const dosFatos = async () => (await avisosDe(r.linha.id)).filter((a) => a.registro_id);
    const passar = async () => { for (let i = 0; i < 5; i += 1) { await r.devida(); const t = await rodar(); assert.equal(t.erros, 0, (await r.ver()).ultimo_erro); } };
    await passar();
    const primeiro = await dosFatos();
    assert.ok(primeiro.length > 0 && primeiro.length <= AVISOS_POR_DIA, `no primeiro dia saíram ${primeiro.length}`);
    await prisma().avisoInterno.updateMany({ where: { automacao_id: r.linha.id }, data: { createdAt: new Date(Date.now() - 3 * 86_400_000) } });
    await passar();
    const todos = await dosFatos();
    assert.equal(todos.length, 75, 'nenhum se perdeu');
    assert.equal(new Set(todos.map((a) => `${a.registro_id}|${a.titulo}`)).size, 75, 'nenhum repetido');
  });

  test('6 e 7: só os fatos: um aviso por módulo, para quem vê aqueles fatos, e a condição vale', async () => {
    const regra = (maior) => montar({ op: 'quando_acontecer', fatos: ['estoque.ajuste_confirmado', 'abastecimento.confirmado'] }, ...(maior ? [{ op: 'olhar_so_o_fato' }, { op: 'definir_condicao', condicao: { campo: 'quantos', op: 'maior', valor: String(maior) } }] : []), { op: 'avisar', aviso: { ...AVISO, titulo: 'Movimento', texto: '{fatos}' } });
    const r = await publicar(regra(0));
    const muitos = await publicar(regra(1000));
    await s.abastecer({ quantidade: '10' });
    // Um fato do estoque, direto na trilha: o teste é de quem vê o aviso.
    const ajuste = await prisma().ajusteEstoque.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero: 'AJ-TESTE', status: 'CONFIRMADA', data_ajuste: new Date('2027-06-01T00:00:00Z'), confirmada_em: new Date() } });
    await prisma().auditLog.create({ data: { cliente_id: s.c, usuario_id: s.usuario.id, entidade: 'AjusteEstoque', acao: 'ajuste_estoque.confirmar', entidade_id: ajuste.id, request_id: 'teste' } });
    await envelhecer(r.linha.id);
    await envelhecer(muitos.linha.id);
    const total = await rodar();
    assert.equal(total.erros, 0, (await r.ver()).ultimo_erro);
    const avisos = await avisosDe(r.linha.id);
    assert.deepEqual(avisos.map((a) => a.fonte), ['fatos', 'fatos']);
    assert.equal(new Set(avisos.map((a) => a.modulo)).size, 2);
    assert.equal((await avisosDe(muitos.linha.id)).length, 0, 'a condição não valeu');
    const { listarAvisos } = await import('../src/plataforma/porta/index.js');
    const { ctx } = await pessoaCom([{ tela_id: 'sup-estoque', visualizar: true }]);
    const vistos = (await listarAvisos(ctx, { empresa_id: s.e1.id })).items;
    assert.deepEqual(vistos.map((a) => a.id), avisos.filter((a) => a.campos[0].startsWith('estoque.')).map((a) => a.id));
  });

  test('8: confirmação que ficou pelo meio volta para a lista e outra pessoa termina, com o mesmo recibo', async () => {
    await saldoDoDiesel('5');
    await publicar(proporDoDiesel());
    await rodar();
    const [p] = await propostas();
    const { u } = await pessoaCom([]);
    const presa = (minutos) => prisma().propostaAutomacao.update({ where: { id: p.id }, data: { situacao: 'CONFIRMANDO', decidida_por: u.id, decidida_em: new Date(Date.now() - minutos * 60_000), vence_em: new Date(Date.now() - 1000) } });
    const lista = async () => (await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}`, s.token)).corpo.propostas.map((x) => x.situacao);
    const confirmar = () => chamar('POST', `/plataforma/propostas/${p.id}/confirmar`, s.token, { empresa_id: s.e1.id });
    await presa(1);
    assert.deepEqual([await lista(), (await confirmar()).status], [[], 409], 'a outra pessoa ainda pode estar confirmando');
    await presa(5);
    assert.deepEqual(await lista(), ['CONFIRMANDO']);
    const antes = await prisma().manutencaoBem.count();
    assert.equal((await confirmar()).corpo.confirmada, true);
    // A mesma confirmação refeita depois de já ter gravado não grava outra.
    await presa(5);
    assert.equal((await confirmar()).corpo.confirmada, true);
    assert.equal(await prisma().manutencaoBem.count(), antes + 1);
  });

  test('9: sem tempo para uma regra inteira, ela fica para a próxima passada', async () => {
    const r = await publicar(saldoAbaixo(10_000_000));
    assert.equal((await rodarRegrasDaPlataforma({ tempo_ms: 5000 })).rodadas, 0);
    assert.equal((await r.ver()).falhas, 0);
    assert.equal((await rodarRegrasDaPlataforma({ tempo_ms: 20_000 })).rodadas, 1);
  });

  test('10: proposta vencida resolve o aviso dela', async () => {
    await saldoDoDiesel('5');
    const r = await publicar(proporDoDiesel());
    await rodar();
    await prisma().propostaAutomacao.updateMany({ data: { vence_em: new Date(Date.now() - 1000) } });
    await portaMaike.agendador.sincronizar();
    assert.deepEqual([(await propostas())[0].situacao, Boolean((await avisosDe(r.linha.id))[0].resolvido_em)], ['VENCIDA', true]);
  });

  test('11: erro do banco não aparece para a pessoa; vai inteiro para o registro do servidor', async () => {
    const r = await publicar(saldoAbaixo(10_000_000));
    const erros = [];
    const quebrada = { ...portaMaike, emLeitura: async () => { throw new Error('Invalid `prisma.x.findMany()` invocation: coluna secreta'); } };
    const { rodarRegras } = await import('../src/plataforma/automacoes/rodar.js');
    assert.equal((await rodarRegras(quebrada, { registrar: (e, regra) => erros.push([e.message, regra.id]) })).erros, 1);
    assert.match((await r.ver()).ultimo_erro, /^não rodou por um erro do sistema/);
    assert.deepEqual(erros.map((e) => e[1]), [r.linha.id]);
    assert.match(erros[0][0], /coluna secreta/);
  });

  test('12 e 13: a simulação respeita os dias da regra, agrupa por passada e diz quem não receberia', async () => {
    const simular = async (documento) => (await chamar('POST', '/plataforma/automacoes/simular', s.token, { empresa_id: s.e1.id, documento })).corpo;
    // Roda só num dia da semana que não é hoje nem ontem: em sete dias, uma vez.
    const pessoa = await portaMaike.pessoa({ auth: { clienteId: s.c, usuarioId: s.usuario.id, login: s.usuario.login } });
    const hoje = await portaMaike.emLeitura(pessoa, s.e1.id, async (f) => f.hoje);
    const dia = ((new Date(`${hoje}T00:00:00Z`).getUTCDay() || 7) + 3) % 7 + 1;
    const semanal = await simular(montar(
      { op: 'no_horario', hora: 7, dias: [dia] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', periodo: { tipo: 'intervalo', de: '2020-01-01', ate: '2040-01-01' } }, { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'maior', valor: '0' } },
      { op: 'avisar', aviso: { ...AVISO, titulo: 'Abastecimentos', texto: '{quantidade}' } }, { op: 'repetir', como: 'todo_dia' },
    ));
    assert.equal(semanal.simulacao?.historico.avisos, 1, JSON.stringify(semanal));

    const r = await publicar(grandes());
    await s.abastecer({ quantidade: '10' });
    await s.abastecer({ quantidade: '10' });
    await envelhecer(r.linha.id);
    const agrupada = montar(
      { op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true }, { op: 'agrupar', campos: ['bem'], contas: [{ id: 'vezes', nome: 'Vezes', conta: 'contagem' }] },
      { op: 'definir_condicao', condicao: { campo: 'vezes', op: 'maior_igual', valor: '2' } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Seguidos', texto: '{bem}: {vezes}' } },
    );
    const g = await simular(agrupada);
    assert.equal(g.simulacao?.historico.avisos, 1, JSON.stringify(g));

    const { u } = await pessoaCom([]);
    const para = (pessoas) => montar({ op: 'no_horario', hora: 7 }, ...SALDO_POR_PRODUTO, { op: 'definir_condicao', condicao: { campo: 'total', op: 'menor', valor: '1' } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'x', texto: '{total}', para: { quem: 'pessoas', pessoas } } });
    assert.match((await simular(para([u.id, s.usuario.id]))).simulacao.avisos.join(), new RegExp(`^não receberia, por não ver estes dados: ${u.nome}$`));
    assert.deepEqual((await simular(para(['nao-existe']))).problemas.map((p) => p.codigo), ['pessoa']);
  });

  test('D-PROD-846: mais de mil lançamentos de uma vez saem por partes, sem derrubar a regra', async () => {
    const r = await publicar(grandes());
    await s.abastecer({ quantidade: '2' });
    const [modelo] = await prisma().abastecimentoBem.findMany({ where: { cliente_id: s.c }, orderBy: { createdAt: 'desc' }, take: 1 });
    const fato = await prisma().auditLog.findFirst({ where: { cliente_id: s.c, entidade: 'AbastecimentoBem', entidade_id: modelo.id } });
    const ids = Array.from({ length: 1005 }, () => `mil-${randomUUID()}`);
    const linha = { ...modelo, id: undefined, operation_id: undefined };
    const trilha = { ...fato, id: undefined };
    const limpo = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
    try {
      await prisma().abastecimentoBem.createMany({ data: ids.map((id, i) => ({ ...limpo(linha), id, numero: `MIL-${i}`, operation_id: recibo(), origem: 'EXTERNO', local_estoque_id: null, movimentacao_estoque_id: null })) });
      await prisma().auditLog.createMany({ data: ids.map((id) => ({ ...limpo(trilha), entidade_id: id })) });
      const pessoa = await portaMaike.pessoaComModulos({ requestId: recibo(), aparelhoId: null, auth: { clienteId: s.c, usuarioId: s.usuario.id, login: s.usuario.login } }, s.e1.id);
      const ler = (extra) => portaMaike.emLeitura(pessoa, s.e1.id, (f) => lerSituacoes({ doc: grandes(), existe: portaMaike.existePara(pessoa), porta: portaMaike, pessoa, f, fatos: ids.map((entidade_id) => ({ entidade_id })), ...extra }));
      await assert.rejects(ler({}), (e) => e.codigo === 'CONDICAO_LARGA');
      assert.equal((await ler({ sem_limite: true })).situacoes.length, ids.length);
      await envelhecer(r.linha.id);
      let erros = 0;
      for (let i = 0; i < 3; i += 1) { await r.devida(); erros += (await rodar()).erros; }
      assert.equal(erros, 0, (await r.ver()).ultimo_erro);
      assert.ok((await avisosDe(r.linha.id)).length > 0);
    } finally { await prisma().abastecimentoBem.deleteMany({ where: { id: { in: ids } } }); }
  });

  test('D-PROD-846: a revisão confirmada reprograma o plano, e quem confere não lê código', async () => {
    const plano = await prisma().planoManutencaoBem.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, bem_id: s.trator.id, nome: 'Lubrificar', intervalo_dias: 30, ultima_data: new Date('2026-01-01T00:00:00Z'), usuario_id: s.usuario.id, usuario_nome: 'x' } });
    try {
      const r = await publicar(montar(
        { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'patrimonio.preventivas' }, { op: 'definir_condicao', condicao: { e: [{ campo: 'situacao', op: 'igual', valor: 'VENCIDO' }, { campo: 'plano', op: 'igual', valor: 'Lubrificar' }] } },
        { op: 'propor', proposta: { titulo: 'Fazer {plano}', operacao: 'manutencao.confirmar', corpo: { bem_id: { campo: 'bem_id' }, plano_id: { campo: 'plano_id' }, leitura: { campo: 'leitura' }, tipo: 'PREVENTIVA', descricao: { texto: 'Preventiva: {plano}' }, data: { hoje: true } } } },
      ));
      assert.equal((await rodar()).propostas, 1, (await r.ver()).ultimo_erro);
      const [p] = (await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}`, s.token)).corpo.propostas;
      assert.ok(!JSON.stringify(p.linhas).includes(plano.id), JSON.stringify(p.linhas));
      const c = await chamar('POST', `/plataforma/propostas/${p.id}/confirmar`, s.token, { empresa_id: s.e1.id });
      assert.equal(c.corpo.confirmada, true, JSON.stringify(c.corpo));
      const feita = await prisma().manutencaoBem.findFirst({ where: { plano_id: plano.id } });
      const depois = await prisma().planoManutencaoBem.findUnique({ where: { id: plano.id } });
      assert.equal(depois.ultima_data.toISOString(), feita.data.toISOString());
      await r.devida();
      assert.equal((await rodar()).propostas, 0, 'o plano andou: não propõe de novo');
    } finally {
      await prisma().manutencaoBem.updateMany({ where: { plano_id: plano.id }, data: { plano_id: null } });
      await prisma().planoManutencaoBem.delete({ where: { id: plano.id } });
    }
  });

  test('D-PROD-846: a mesma condição num mês novo é notícia nova; em "últimos dias", não', async () => {
    const doc = (periodo) => montar(
      { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', periodo }, { op: 'agrupar', campos: [], contas: [{ id: 'n', nome: 'Quantos', conta: 'contagem', campo: 'data' }] },
      { op: 'definir_condicao', condicao: { campo: 'n', op: 'menor', valor: '99999' } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Mês', texto: '{n}' } },
    );
    const pessoa = await portaMaike.pessoaComModulos({ requestId: recibo(), aparelhoId: null, auth: { clienteId: s.c, usuarioId: s.usuario.id, login: s.usuario.login } }, s.e1.id);
    const existe = portaMaike.existePara(pessoa);
    const chaves = (periodo, dias) => portaMaike.emLeitura(pessoa, s.e1.id, async (f) => {
      const r = [];
      for (const hoje of dias) r.push((await lerSituacoes({ doc: doc(periodo), existe, porta: portaMaike, pessoa, f, hoje })).situacoes[0].chave);
      return r;
    });
    const [a, b, c] = await chaves({ tipo: 'mes_anterior' }, ['2027-06-10', '2027-06-20', '2027-07-01']);
    assert.equal(a, b, 'dentro do mês, avisa uma vez');
    assert.notEqual(b, c);
    const [d, e] = await chaves({ tipo: 'ultimos_dias', dias: 7 }, ['2027-06-10', '2027-06-11']);
    assert.equal(d, e);
  });

  test('D-PROD-846: a rodada que falhou sai na hora depois de corrigida, e desligar apaga o erro antigo', async () => {
    const boa = saldoAbaixo(10_000_000);
    const r = await publicar({ ...boa, se: { campo: 'nao_ha', op: 'igual', valor: '1' } });
    assert.equal((await rodar()).erros, 1);
    publicadas.set(r.id, { ...publicadas.get(r.id), versao: 2, doc: boa });
    await portaMaike.agendador.sincronizar();
    assert.equal((await rodar()).avisos, 1, 'sem esperar amanhã');
    // A que já rodou hoje espera a hora dela, também quando muda de versão.
    publicadas.set(r.id, { ...publicadas.get(r.id), versao: 3 });
    await portaMaike.agendador.sincronizar();
    assert.ok((await r.ver()).proxima_em > new Date());
    await prisma().automacao.update({ where: { id: r.linha.id }, data: { falhas: 3, ultimo_erro: 'x' } });
    const desligada = await chamar('PATCH', `/plataforma/automacoes/${r.linha.id}`, s.token, { empresa_id: s.e1.id, operation_id: recibo(), ativo: false });
    assert.equal(desligada.status, 200);
    const l = await r.ver();
    assert.deepEqual([l.ativo, l.falhas, l.ultimo_erro], [false, 0, null]);
  });

  test('D-PROD-846: aviso para quem saiu da conta vai para quem publicou e os administradores', async () => {
    const { u: saiu } = await pessoaCom([linhaDe(TELAS.ESTOQUE)]);
    const { u: fica } = await pessoaCom([linhaDe(TELAS.ESTOQUE)]);
    const para = (pessoas) => saldoAbaixo(10_000_000, [{ op: 'avisar', aviso: { id: 'avisar_1', para: { quem: 'pessoas', pessoas } } }]);
    const [um, dois] = [await publicar(para([saiu.id])), await publicar(para([saiu.id, fica.id]))];
    await prisma().usuario.update({ where: { id: saiu.id }, data: { ativo: false } });
    assert.equal((await rodar()).avisos, 2, (await um.ver()).ultimo_erro);
    const [so] = await avisosDe(um.linha.id);
    assert.ok(so.destinatarios.includes(s.usuario.id) && !so.destinatarios.includes(saiu.id), JSON.stringify(so.destinatarios));
    assert.deepEqual((await avisosDe(dois.linha.id))[0].destinatarios, [fica.id]);
  });

  test('D-PROD-856: o que acabou continua na soma: não some, não resolve o aviso, e avisa quem zerou de uma vez', async () => {
    const doDiesel = [{ op: 'definir_condicao', condicao: { e: [{ campo: 'total', op: 'menor', valor: '10' }, { campo: 'produto_id', op: 'igual', valor: s.diesel.id }] } }];
    await saldoDoDiesel('5');
    const r = await publicar(saldoAbaixo(10, doDiesel));
    await rodar();
    await saldoDoDiesel('0');
    await r.devida();
    await rodar();
    assert.deepEqual((await avisosDe(r.linha.id)).map((a) => a.resolvido_em), [null], 'zerado ainda é baixo');
    const novo = await publicar(saldoAbaixo(10, doDiesel));
    await rodar();
    assert.deepEqual((await avisosDe(novo.linha.id)).map((a) => a.texto), ['Diesel S10 (L): 0 L']);
    await prisma().produto.update({ where: { id: s.diesel.id }, data: { ativo: false } });
    await novo.devida();
    await rodar();
    assert.ok((await avisosDe(novo.linha.id))[0].resolvido_em, 'produto inativo não falta');
    await prisma().produto.update({ where: { id: s.diesel.id }, data: { ativo: true } });
  });

  test('D-PROD-856: "este mês" também é outro mês; dentro dele, avisa uma vez', async () => {
    const doc = montar(
      { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', periodo: { tipo: 'mes_ate_hoje' } }, { op: 'agrupar', campos: [], contas: [{ id: 'n', nome: 'Quantos', conta: 'contagem', campo: 'data' }] },
      { op: 'definir_condicao', condicao: { campo: 'n', op: 'menor', valor: '99999' } }, { op: 'avisar', aviso: { ...AVISO, titulo: 'Mês', texto: '{n}' } },
    );
    const pessoa = await portaMaike.pessoaComModulos({ requestId: recibo(), aparelhoId: null, auth: { clienteId: s.c, usuarioId: s.usuario.id, login: s.usuario.login } }, s.e1.id);
    const existe = portaMaike.existePara(pessoa);
    const [a, b, c] = await portaMaike.emLeitura(pessoa, s.e1.id, async (f) => {
      const r = [];
      for (const hoje of ['2027-06-10', '2027-06-20', '2027-07-01']) r.push((await lerSituacoes({ doc, existe, porta: portaMaike, pessoa, f, hoje })).situacoes[0].chave);
      return r;
    });
    assert.deepEqual([a === b, b === c], [true, false]);
  });

  test('D-PROD-856: a proposta que venceu volta se a situação continua; a recusada, não', async () => {
    await saldoDoDiesel('5');
    const r = await publicar(proporDoDiesel());
    await rodar();
    await prisma().propostaAutomacao.updateMany({ data: { vence_em: new Date(Date.now() - 1000) } });
    await r.devida();
    await rodar();
    assert.deepEqual((await propostas()).map((p) => p.situacao), ['VENCIDA', 'PENDENTE']);
    await r.devida();
    await rodar();
    assert.equal((await propostas()).length, 2, 'uma em aberto por vez');
    await prisma().propostaAutomacao.updateMany({ where: { situacao: 'PENDENTE' }, data: { situacao: 'RECUSADA' } });
    await r.devida();
    await rodar();
    assert.deepEqual((await propostas()).map((p) => p.situacao), ['VENCIDA', 'RECUSADA']);
  });

  test('D-PROD-856: desligada, o que ela avisava deixa de contar como em aberto', async () => {
    await saldoDoDiesel('5');
    const r = await publicar(saldoAbaixo(10_000_000));
    await rodar();
    await chamar('PATCH', `/plataforma/automacoes/${r.linha.id}`, s.token, { empresa_id: s.e1.id, operation_id: recibo(), ativo: false });
    const avisos = await avisosDe(r.linha.id);
    assert.ok(avisos.length && avisos.every((a) => a.resolvido_em));
  });
});
