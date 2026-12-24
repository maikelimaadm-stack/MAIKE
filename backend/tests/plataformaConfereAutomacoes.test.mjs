/**
 * Confere o motor de automações nos casos difíceis do dia a dia, contra PostgreSQL real e pelas rotas oficiais: publicar, ligar,
 * abastecer, corrigir, renomear, confirmar. O que cada automação deveria dizer à pessoa, e o que ela disse.
 */
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { aplicarNaAutomacao, automacaoVazia } from '../../compartilhado/plataforma/automacoes/index.js';
import { diaDaRodada } from '../src/plataforma/automacoes/rodar.js';
import { rodarRegrasDaPlataforma } from '../src/plataforma/porta/index.js';
import { agendador, proximaVez, rodaNoDia } from '../src/plataforma/porta/agendador.js';
import { DAS_DEFINICOES, usarRegras } from '../src/plataforma/porta/regrasPublicadas.js';
import { TELAS } from '../src/shared/auth/autorizacaoTela.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { corpoAbastecimento, montarAbastecimento, prisma } from './patrimonioP1AbastecimentoCenario.mjs';

const op = () => `op-${randomUUID()}`;
const antes = { studio: process.env.MAK_STUDIO_LIGADO_PARA, agora: process.env.MAIKE_TESTE_AGORA };
const DIA_MS = 86_400_000;
let app; let s;
let medidor = 1550;

const chamar = async (method, url, payload, token = s.token) => {
  const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, corpo: r.body ? r.json() : null };
};
const certo = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
const montar = (...alteracoes) => { const r = aplicarNaAutomacao(automacaoVazia('Regra'), alteracoes); assert.ok(r.ok, JSON.stringify(r)); return r.definicao; };
/** Publica para todos pela rota do Studio: a primeira vez, ou a versão nova de `d`. */
const publicar = async (documento, d = null) => {
  const mudar = async (metodo, url, corpo, status) => certo(await chamar(metodo, url, { operation_id: op(), ...corpo }), status).definicao;
  let x = d ? await mudar('PATCH', `/studio/definicoes/${d.id}`, { versao: d.versao, alteracoes: documento }) : await mudar('POST', '/studio/definicoes', { documento }, 201);
  for (const para of ['teste', 'todos']) x = await mudar('POST', `/studio/definicoes/${x.id}/publicar`, { versao: x.versao, para });
  return x;
};
/** A automação publicada e ligada, com o que o teste precisa dela. */
const automacao = async (documento) => {
  let d = await publicar(documento);
  const { id } = certo(await chamar('POST', '/plataforma/automacoes/ligar', { empresa_id: s.e1.id, operation_id: op(), definicao_id: d.id, ativo: true }));
  const onde = { where: { id } };
  const r = {
    id,
    linha: () => prisma().automacao.findUnique(onde),
    avisos: () => prisma().avisoInterno.findMany({ where: { automacao_id: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    abertos: async () => (await r.avisos()).filter((a) => !a.resolvido_em).map((a) => a.texto),
    propostas: () => prisma().propostaAutomacao.findMany({ where: { automacao_id: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    /** Chegou a hora dela: uma passada do servidor. */
    rodar: async () => {
      await prisma().automacao.update({ ...onde, data: { proxima_em: new Date(0) } });
      const total = await rodarRegrasDaPlataforma();
      assert.equal(total.erros, 0, (await r.linha()).ultimo_erro);
      return total;
    },
    novaVersao: async (alteracoes) => { d = await publicar(alteracoes, d); await agendador.sincronizar(); },
    simular: async () => certo(await chamar('POST', '/plataforma/automacoes/simular', { empresa_id: s.e1.id, documento })).simulacao,
  };
  return r;
};
/** O atraso de segurança da central: o que já aconteceu fica no passado, na mesma ordem. */
const passarOTempo = async () => {
  const novos = await prisma().auditLog.findMany({ where: { cliente_id: s.c, createdAt: { gt: new Date(Date.now() - 100_000) } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
  const ultimo = await prisma().auditLog.findFirst({ where: { cliente_id: s.c, createdAt: { lte: new Date(Date.now() - 100_000) } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  const base = Math.max(ultimo?.createdAt.getTime() ?? 0, Date.now() - 6 * 3_600_000) + 1;
  for (const [i, l] of novos.entries()) await prisma().auditLog.update({ where: { id: l.id }, data: { createdAt: new Date(base + i) } });
};
/** A regra de acontecimento começa a ler do agora; no teste, daqui a pouco é antes dos fatos que vêm. */
const lerDaqui = async (r) => {
  await passarOTempo();
  const ultimo = await prisma().auditLog.findFirst({ where: { cliente_id: s.c }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, createdAt: true } });
  await prisma().automacao.update({ where: { id: r.id }, data: { cursor_eventos: agendador.cursorDoFato({ id: ultimo.id, ocorrido_em: ultimo.createdAt.toISOString() }) } });
};
const abastecer = async (quantidade, extra = {}) => {
  medidor += 10;
  return certo(await chamar('POST', '/patrimonio-abastecimentos', corpoAbastecimento(s, { quantidade, medidor_leitura: String(medidor), ...extra })), 201);
};
/** O saldo de um produto, direto no lote: o teste é da automação, não do estoque. */
const saldo = async (produto, quantidade) => {
  await prisma().estoqueLoteNota.updateMany({ where: { cliente_id: s.c, produto_id: produto.id }, data: { quantidade_disponivel: '0', status: 'Esgotado' } });
  await s.lote(s.e1, produto, s.local, { quantidade, custo: '5', dia: '2027-06-01' });
  await prisma().produto.update({ where: { id: produto.id }, data: { estoque_atual: quantidade } });
};
const AVISO = { categoria: 'estoque', prioridade: 'normal' };
const saldoPor = (campos) => [{ op: 'olhar_dados', fonte: 'estoque.camadas' }, { op: 'agrupar', campos, contas: [{ id: 'total', nome: 'Saldo', conta: 'soma', campo: 'quantidade' }] }];
const abaixo = (produto, limite) => ({ op: 'definir_condicao', condicao: { e: [{ campo: 'total', op: 'menor', valor: limite }, { campo: 'produto', op: 'contem', valor: produto }] } });
const avisar = (texto, extra = {}) => ({ op: 'avisar', aviso: { ...AVISO, titulo: 'Aviso', texto, ...extra } });

before(async () => {
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  s = await montarAbastecimento(app);
});
beforeEach(async () => {
  usarRegras(null);
  await prisma().automacao.updateMany({ data: { ativo: false } });
});
after(async () => {
  usarRegras(null);
  for (const [k, v] of [['MAK_STUDIO_LIGADO_PARA', antes.studio], ['MAIKE_TESTE_AGORA', antes.agora]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('o que aconteceu', () => {
  const grande = () => montar({ op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'maior', valor: '50' } }, avisar('{quantidade}', { juntar: false }));
  const comPedido = (fatos) => montar(
    { op: 'quando_acontecer', fatos }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'quantidade', op: 'maior', valor: '50' } }, avisar('{quantidade}', { juntar: false }),
    { op: 'propor', proposta: { titulo: 'Conferir {quantidade}', operacao: 'manutencao.confirmar', corpo: { bem_id: s.trator.id, tipo: 'CORRETIVA', descricao: { texto: 'Conferir {quantidade}' }, data: { hoje: true } } } },
  );

  test('abastecimento corrigido avisa, se a regra escuta; o cancelado leva junto o aviso e o que ficou pronto', async () => {
    const [r, so] = [await automacao(comPedido(['abastecimento.confirmado', 'abastecimento.corrigido'])), await automacao(comPedido(['abastecimento.confirmado']))];
    await lerDaqui(r); await lerDaqui(so);
    const x = (({ abastecimento, ...r0 }) => abastecimento ?? r0)(await abastecer('10'));
    await passarOTempo(); await r.rodar();
    assert.deepEqual(await r.abertos(), []);
    const versao = async () => { const lido = certo(await chamar('GET', `/patrimonio-abastecimentos/${x.id}?empresa_id=${s.e1.id}`)); return (lido.abastecimento ?? lido).versao; };
    certo(await chamar('PATCH', `/patrimonio-abastecimentos/${x.id}`, { empresa_id: s.e1.id, operation_id: op(), versao: await versao(), quantidade: '90' }));
    await passarOTempo(); await r.rodar(); await so.rodar();
    const pendentes = async (a) => (await a.propostas()).filter((p) => p.situacao === 'PENDENTE').map((p) => p.titulo);
    assert.deepEqual([await r.abertos().then((l) => l.filter((t) => /90/.test(t)).length), await pendentes(r)], [1, ['Conferir 90 L']]);
    certo(await chamar('POST', `/patrimonio-abastecimentos/${x.id}/cancelar`, { empresa_id: s.e1.id, operation_id: op(), versao: await versao(), motivo: 'lançado em dobro' }));
    await passarOTempo(); await r.rodar(); await so.rodar();
    for (const a of [r, so]) assert.deepEqual([await a.abertos(), await pendentes(a)], [[], []]);
  });

  test('a fila sem internet manda duas vezes o mesmo lançamento: um aviso; cancelado antes da passada: nenhum', async () => {
    const r = await automacao(grande());
    await lerDaqui(r);
    await saldo(s.diesel, '1000');
    medidor += 10;
    const corpo = corpoAbastecimento(s, { quantidade: '60', medidor_leitura: String(medidor) });
    const [um, dois] = [await chamar('POST', '/patrimonio-abastecimentos', corpo), await chamar('POST', '/patrimonio-abastecimentos', corpo)];
    assert.deepEqual([um.corpo.id, dois.status < 300], [dois.corpo.id, true]);
    await passarOTempo();
    await r.rodar();
    assert.deepEqual(await r.abertos(), ['60 L']);
    certo(await chamar('POST', '/patrimonio-abastecimentos', corpo), 200);
    const outro = await abastecer('70');
    certo(await chamar('POST', `/patrimonio-abastecimentos/${outro.id}/cancelar`, { empresa_id: s.e1.id, versao: outro.versao, motivo: 'engano', operation_id: op() }));
    await passarOTempo();
    await r.rodar();
    assert.deepEqual(await r.abertos(), ['60 L']);
  });

  test('acontecimento que olha o saldo: baixou, voltou e baixou de novo são dois avisos', async () => {
    const r = await automacao(montar({ op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, ...saldoPor(['produto', 'unidade']), abaixo('Diesel S10 (L)', '100'), avisar('{total}')));
    await lerDaqui(r);
    await saldo(s.diesel, '120');
    await abastecer('40');
    await passarOTempo();
    await r.rodar();
    assert.deepEqual(await r.abertos(), ['80 L']);
    // Chegou diesel. Nenhum abastecimento ainda: a passada seguinte já vê que o aviso não vale mais.
    await saldo(s.diesel, '500');
    await r.rodar();
    assert.deepEqual(await r.abertos(), [], 'o saldo voltou: o aviso não vale mais');
    await saldo(s.diesel, '110');
    await r.rodar();
    assert.equal((await r.avisos()).length, 1, 'sem acontecimento, ela não avisa');
    await abastecer('40');
    await passarOTempo();
    await r.rodar();
    assert.deepEqual([(await r.avisos()).length, await r.abertos()], [2, ['70 L']], 'baixou de novo');
  });
});

describe('o mesmo caso', () => {
  test('trocar o nome do produto não faz dele outro caso', async () => {
    await saldo(s.gasolina, '5');
    const r = await automacao(montar({ op: 'no_horario', hora: 7 }, ...saldoPor(['produto', 'unidade']), abaixo('Gasolina', '10'), avisar('{produto}: {total}')));
    await r.rodar();
    assert.deepEqual(await r.abertos(), ['Gasolina comum (L): 5 L']);
    await prisma().produto.update({ where: { id: s.gasolina.id }, data: { nome_produto: 'Gasolina C (L)' } });
    try {
      await r.rodar();
      assert.deepEqual([(await r.avisos()).length, (await r.abertos()).length], [1, 1], 'não avisa de novo, e o aviso continua valendo');
    } finally { await prisma().produto.update({ where: { id: s.gasolina.id }, data: { nome_produto: 'Gasolina comum (L)' } }); }
  });

  test('publicada de novo: avisa pela regra nova, e o aviso da antiga não fica em aberto ao lado', async () => {
    await saldo(s.gasolina, '5');
    const doc = (limite) => [{ op: 'no_horario', hora: 7 }, ...saldoPor(['produto', 'unidade']), abaixo('Gasolina', limite), avisar('{total}')];
    const r = await automacao(montar(...doc('10')));
    await r.rodar();
    await r.novaVersao([abaixo('Gasolina', '20')]);
    await r.rodar();
    assert.deepEqual([(await r.avisos()).length, await r.abertos()], [2, ['5 L']]);
    // Passou a olhar só o acontecimento: o que ela avisava antes ninguém mais confere.
    await r.novaVersao([{ op: 'quando_acontecer', fatos: ['abastecimento.confirmado'] }, { op: 'olhar_so_o_fato' }, { op: 'definir_condicao', condicao: null }, { op: 'avisar', aviso: { id: 'avisar_1', texto: '{fatos}' } }]);
    await r.rodar();
    assert.deepEqual(await r.abertos(), []);
  });
});

describe('a hora', () => {
  const CUIABA = 'America/Cuiaba';
  const vezes = (quando, de, n) => { const r = []; for (let t = new Date(de), i = 0; i < n; i += 1) { t = proximaVez(quando, t, CUIABA); r.push(t.toISOString()); } return r; };

  test('Cuiabá é UTC-4: a noite, a virada do ano e o dia 31 em mês curto', () => {
    assert.deepEqual(vezes({ tipo: 'horario', hora: 22 }, '2026-12-31T23:00:00Z', 2), ['2027-01-01T02:00:00.000Z', '2027-01-02T02:00:00.000Z'], '22h do dia 31 já é ano novo em Londres');
    assert.deepEqual(vezes({ tipo: 'horario', hora: 20, dias_do_mes: [31] }, '2026-12-31T23:59:00Z', 4), ['2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z', '2027-03-01T00:00:00.000Z', '2027-04-01T00:00:00.000Z'], '31/12, 31/01, 28/02 e 31/03, às 20h');
    assert.deepEqual(vezes({ tipo: 'horario', hora: 0, dias: [1] }, '2027-01-03T12:00:00Z', 1), ['2027-01-04T04:00:00.000Z'], 'segunda-feira à meia-noite');
  });

  test('o servidor parado: a rodada atrasada ainda é a do dia dela', () => {
    const dia = (quando, hoje, hora) => diaDaRodada({ tipo: 'horario', ...quando }, { hoje, hora }, rodaNoDia);
    assert.equal(dia({ hora: 7 }, '2027-07-01', 10), '2027-07-01');
    assert.equal(dia({ hora: 23 }, '2027-07-01', 1), '2027-06-30');
    assert.equal(dia({ hora: 7, dias_do_mes: [31] }, '2027-07-01', 10), '2027-06-30', 'o fechamento de junho');
    assert.equal(dia({ hora: 7, dias: [1] }, '2027-06-16', 10), '2027-06-14', 'a de segunda');
    assert.equal(diaDaRodada({ tipo: 'fato' }, { hoje: '2027-07-01', hora: 1 }, rodaNoDia), '2027-07-01');
  });

  test('fechamento do último dia do mês que só saiu no dia 1: soma o mês que fechou', async () => {
    await saldo(s.diesel, '1000');
    await prisma().empresa.update({ where: { id: s.e1.id }, data: { fuso_horario: CUIABA } });
    const r = await automacao(montar(
      { op: 'no_horario', hora: 7, dias_do_mes: [31] }, { op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', periodo: { tipo: 'mes_atual' } }, { op: 'agrupar', campos: ['unidade'], contas: [{ id: 'n', nome: 'Quantos', conta: 'contagem' }] },
      { op: 'definir_condicao', condicao: { campo: 'n', op: 'maior', valor: '0' } }, avisar('{n}'),
    ));
    await abastecer('10');
    const doMes = await prisma().abastecimentoBem.count({ where: { cliente_id: s.c, status: 'CONFIRMADO' } });
    const agora = process.env.MAIKE_TESTE_AGORA;
    process.env.MAIKE_TESTE_AGORA = '2027-07-01T14:00:00Z';
    try { await r.rodar(); } finally { if (agora === undefined) delete process.env.MAIKE_TESTE_AGORA; else process.env.MAIKE_TESTE_AGORA = agora; }
    assert.deepEqual(await r.abertos(), [String(doMes)]);
  });

  test('parado três dias, roda uma vez só; dois servidores juntos, também, até na hora de trocar a versão', async () => {
    await saldo(s.gasolina, '5');
    const r = await automacao(montar({ op: 'no_horario', hora: 7 }, ...saldoPor(['produto', 'unidade']), abaixo('Gasolina', '10'), avisar('{total}'), { op: 'repetir', como: 'todo_dia' }));
    await prisma().automacao.update({ where: { id: r.id }, data: { proxima_em: new Date(Date.now() - 3 * DIA_MS) } });
    await Promise.all([1, 2, 3].map(() => rodarRegrasDaPlataforma()));
    await rodarRegrasDaPlataforma();
    assert.equal((await r.avisos()).length, 1);
    // O segundo servidor viu a versão antiga e ficou para trás, enquanto o primeiro trocou e já rodou a nova.
    let segundo = false;
    usarRegras({
      ...DAS_DEFINICOES,
      documento: async (...p) => {
        if (segundo) { segundo = false; await agendador.sincronizar(); await r.rodar(); }
        return DAS_DEFINICOES.documento(...p);
      },
    });
    await prisma().automacao.update({ where: { id: r.id }, data: { definicao_versao: 0, proxima_em: new Date(0) } });
    segundo = true;
    await agendador.sincronizar();
    const quantos = (await r.avisos()).length;
    assert.equal(quantos, 2, 'a versão nova avisou');
    assert.ok(Object.keys((await r.linha()).situacoes).length, 'o que ela já avisou não se esquece');
  });
});

describe('o lançamento que ela deixa pronto', () => {
  const lista = async (r) => (certo(await chamar('GET', `/plataforma/propostas?empresa_id=${s.e1.id}`)).propostas).filter((p) => p.automacao_id === r.id);
  const confirmar = (id, extra = {}) => chamar('POST', `/plataforma/propostas/${id}/confirmar`, { empresa_id: s.e1.id, ...extra });

  test('um lançamento só com muitas linhas: todas ficam prontas, sem prometer uma próxima vez que não vem', async () => {
    const naturezas = await Promise.all(Array.from({ length: 25 }, (_, i) => prisma().naturezaFinanceira.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero: `N${i}-${randomUUID().slice(0, 5)}`, tipo: 'DESPESA', nome: `Natureza ${i}` } })));
    const r = await automacao(montar(
      { op: 'quando_acontecer', fatos: ['financeiro.confirmado'] }, { op: 'olhar_dados', fonte: 'financeiro.por_natureza', so_do_fato: true },
      { op: 'propor', proposta: { titulo: 'Conferir {natureza}', operacao: 'manutencao.confirmar', corpo: { bem_id: s.trator.id, tipo: 'CORRETIVA', descricao: { texto: '{natureza}' }, data: { hoje: true } } } },
    ));
    await lerDaqui(r);
    const doc = await s.docCompraP3(s.e1, s.arla, s.local2, { quantidade: '100', preco: '1' });
    const semProduto = Object.fromEntries(Object.entries(doc).filter(([k]) => !['itens', 'efeito_fisico_confirmado', 'data_operacional'].includes(k)));
    const conta = certo(await chamar('POST', '/operacoes-financeiras', { ...semProduto, conteudo: 'SEM_PRODUTOS', descricao: 'Rateada', valor_bruto: '100', rateios: naturezas.map((n) => ({ natureza_id: n.id, percentual: '4' })), operation_id: op() }), 201);
    certo(await chamar('POST', `/operacoes-financeiras/${conta.id}/confirmar`, { empresa_id: s.e1.id, operation_id: op(), versao: conta.versao }));
    await passarOTempo();
    await r.rodar();
    await r.rodar();
    assert.deepEqual([(await r.propostas()).length, (await r.avisos()).map((a) => a.texto)], [25, ['25 lançamentos prontos para você conferir e confirmar.']]);
  });

  test('confirmar depois que o cadastro saiu de uso, ou que o saldo não dá mais: recusa com o motivo, e grava quando dá', async () => {
    const motivo = certo(await chamar('GET', '/estoque/motivos-saida')).items[0].id;
    await saldo(s.etanol, '100');
    const r = await automacao(montar(
      { op: 'no_horario', hora: 7 }, ...saldoPor(['produto', 'produto_id', 'local_id', 'unidade']), { op: 'definir_condicao', condicao: { campo: 'produto', op: 'comeca_com', valor: 'Etanol' } },
      { op: 'propor', proposta: { titulo: 'Baixar {produto}', operacao: 'estoque.saida.confirmar', corpo: { motivo_id: motivo, data_saida: { hoje: true }, itens: [{ produto_id: { campo: 'produto_id' }, local_estoque_id: { campo: 'local_id' }, unidade: { campo: 'unidade' }, quantidade: '80' }] } } },
    ));
    await r.rodar();
    const [p] = await lista(r);
    const saidas = () => prisma().saidaEstoque.count({ where: { cliente_id: s.c } });
    const tinha = await saidas();
    await saldo(s.etanol, '50');
    const semSaldo = certo(await confirmar(p.id));
    assert.deepEqual([semSaldo.confirmada, /saldo/i.test(semSaldo.motivo), await saidas()], [false, true, tinha], semSaldo.motivo);
    await saldo(s.etanol, '100');
    await prisma().localEstoque.update({ where: { id: s.local.id }, data: { ativo: false } });
    const inativo = certo(await confirmar(p.id));
    await prisma().localEstoque.update({ where: { id: s.local.id }, data: { ativo: true } });
    assert.deepEqual([inativo.confirmada, Boolean(inativo.motivo), await saidas()], [false, true, tinha]);
    const certa = certo(await confirmar(p.id, { corrigir: [{ id: 'itens.0.quantidade', valor: '30' }] }));
    assert.equal(certa.confirmada, true, certa.motivo);
    assert.deepEqual([await saidas(), (await confirmar(p.id)).corpo.details.motivo, (await r.propostas()).length], [tinha + 1, 'proposta_decidida', 1]);
    const [camada] = await prisma().estoqueLoteNota.findMany({ where: { cliente_id: s.c, produto_id: s.etanol.id, status: 'Disponivel' } });
    assert.equal(String(camada.quantidade_disponivel), '70');
  });
});

describe('módulo criado', () => {
  let modulo; let F;
  const mandar = async (acao, registro, valores) => certo(await chamar('POST', '/studio/registros', {
    operation_id: op(), modulo_id: modulo.id, versao_definicao: 1, empresa_id: s.e1.id, ambiente: 'real', registro_id: registro?.id ?? randomUUID(), acao,
    ...(registro ? { versao_registro: registro.versao } : {}), ...(valores ? { valores } : {}),
  }), registro ? 200 : 201).registro;
  before(async () => {
    usarRegras(null);
    modulo = await publicar({ formato: 1, tipo: 'modulo', nome: 'Pedidos', titulo: ['c_cliente'], campos: [{ id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente' }, { id: 'c_volumes', tipo: 'inteiro', rotulo: 'Volumes' }] });
    F = `studio.${modulo.id}`;
  });
  const dosGrandes = (fatos, ...faz) => montar({ op: 'quando_acontecer', fatos: fatos.map((x) => `${F}.${x}`) }, { op: 'olhar_dados', fonte: F, so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'c_volumes', op: 'maior', valor: '10' } }, ...faz);

  test('corrigido para um valor que não atende, e depois de volta: avisa cada vez que passa a atender', async () => {
    const r = await automacao(dosGrandes(['criado', 'alterado'], avisar('{c_cliente}: {c_volumes}', { juntar: false })));
    await lerDaqui(r);
    let x = await mandar('criar', null, { c_cliente: 'Ana', c_volumes: '20' });
    await passarOTempo(); await r.rodar();
    x = await mandar('alterar', x, { c_volumes: '5' });
    await passarOTempo(); await r.rodar();
    assert.deepEqual((await r.avisos()).map((a) => a.texto), ['Ana: 20']);
    x = await mandar('alterar', x, { c_volumes: '30' });
    x = await mandar('alterar', x, { c_volumes: '31' });
    await passarOTempo(); await r.rodar();
    assert.deepEqual((await r.avisos()).map((a) => a.texto), ['Ana: 20', 'Ana: 31'], 'duas correções na mesma passada são um aviso, com o valor de agora');
    await mandar('excluir', x);
    await passarOTempo(); await r.rodar();
    assert.equal((await r.avisos()).length, 2);
  });

  test('corrigido antes de alguém confirmar: o que está pronto passa a ser o de agora', async () => {
    const r = await automacao(dosGrandes(['criado', 'alterado'], { op: 'propor', proposta: { titulo: 'Separar {c_volumes}', operacao: `${F}.criar`, corpo: { c_cliente: { texto: 'Cópia de {c_cliente}' }, c_volumes: { campo: 'c_volumes' } } } }));
    await lerDaqui(r);
    const x = await mandar('criar', null, { c_cliente: 'Bia', c_volumes: '20' });
    await passarOTempo(); await r.rodar();
    await mandar('alterar', x, { c_volumes: '50' });
    await passarOTempo(); await r.rodar();
    assert.deepEqual((await r.propostas()).map((p) => [p.titulo, p.situacao]), [['Separar 20', 'ENCERRADA'], ['Separar 50', 'PENDENTE']]);
  });

  test('uma automação que lança no próprio módulo que ela olha: nada anda sem uma pessoa', async () => {
    const r = await automacao(dosGrandes(['criado'], { op: 'propor', proposta: { titulo: 'Repetir', operacao: `${F}.criar`, corpo: { c_cliente: 'Eco', c_volumes: '99' } } }));
    await lerDaqui(r);
    await mandar('criar', null, { c_cliente: 'Caio', c_volumes: '20' });
    await passarOTempo();
    for (let i = 0; i < 4; i += 1) { await r.rodar(); await passarOTempo(); }
    const [p, ...mais] = await r.propostas();
    assert.equal(mais.length, 0);
    assert.equal(certo(await chamar('POST', `/plataforma/propostas/${p.id}/confirmar`, { empresa_id: s.e1.id })).confirmada, true);
    await passarOTempo();
    for (let i = 0; i < 4; i += 1) await r.rodar();
    assert.deepEqual((await r.propostas()).map((x) => x.situacao), ['CONFIRMADA', 'PENDENTE'], 'cada volta pede outra confirmação');
  });
});

describe('quem recebe, e a simulação', () => {
  test('quem foi escolhido e perdeu a permissão não lê o aviso', async () => {
    const tela = { modulo_id: TELAS.ESTOQUE.modulo, tela_id: TELAS.ESTOQUE.tela, visualizar: true };
    const pessoa = await s.conta({ modulos_permitidos: [tela.modulo_id], permissoes_telas: [tela] });
    await saldo(s.gasolina, '5');
    const r = await automacao(montar({ op: 'no_horario', hora: 7 }, ...saldoPor(['produto', 'unidade']), abaixo('Gasolina', '10'), avisar('{total}', { titulo: 'Só dela', para: { quem: 'pessoas', pessoas: [pessoa.id] } })));
    await r.rodar();
    const le = async (token) => certo(await chamar('GET', `/plataforma/avisos?empresa_id=${s.e1.id}`, null, token)).itens.filter((a) => a.titulo === 'Só dela').length;
    assert.deepEqual([await le(pessoa.token), await le(s.token)], [1, 0]);
    await prisma().permissao.updateMany({ where: { cliente_id: s.c, user_email: pessoa.login }, data: { permissoes_telas: [{ ...tela, visualizar: false }] } });
    const depois = await chamar('GET', `/plataforma/avisos?empresa_id=${s.e1.id}`, null, pessoa.token);
    assert.deepEqual(certo(depois).itens, []);
    // Dali em diante, o aviso novo segue para quem lê: sozinha na lista, ela já não o receberia.
    await saldo(s.gasolina, '100'); await r.rodar();
    await saldo(s.gasolina, '4'); await r.rodar();
    assert.equal(await le(s.token), 1);
  });

  test('a simulação diz o mesmo que a rodada', async () => {
    await saldo(s.gasolina, '5');
    await saldo(s.diesel, '1000');
    for (const doc of [
      montar({ op: 'no_horario', hora: 7 }, ...saldoPor(['produto', 'unidade']), { op: 'definir_condicao', condicao: { campo: 'total', op: 'menor', valor: '5000' } }, avisar('{produto}: {total}')),
      montar({ op: 'no_horario', hora: 7 }, ...saldoPor(['produto', 'unidade']), abaixo('Gasolina', '10'), avisar('{produto}: {total}', { juntar: false, titulo: '{produto}' })),
      montar({ op: 'no_horario', hora: 7 }, { op: 'olhar_indicador', indicador: 'estoque.valor' }, { op: 'definir_condicao', condicao: { campo: 'valor', op: 'maior', valor: '1' } }, avisar('{valor}')),
      montar({ op: 'no_horario', hora: 7 }, avisar('Ronda de {dia}')),
    ]) {
      const r = await automacao(doc);
      const { agora } = await r.simular();
      await r.rodar();
      const [a] = await r.avisos();
      assert.deepEqual(agora.aviso, { titulo: a.titulo, texto: a.texto });
      assert.equal(agora.total, a.dados.total);
    }
  });
});
