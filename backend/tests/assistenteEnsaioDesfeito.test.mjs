/**
 * D-PROD-607 — MAK IA: o cartão só aparece se a rota REAL passa (ensaio desfeito), e uma sequência de cartões na
 * mesma resposta é conferida em ordem. PostgreSQL real, HTTP autenticado, IA de roteiro.
 *
 * Caso da apartação: bezerros vão ao curral, do curral para um pasto (citados pela categoria, porque o grupo do curral
 * só existe depois do 1º cartão) e lá mudam de categoria com o nome do CADASTRO. Antes, o cartão da mudança aparecia
 * e falhava no Confirmar com "saldo insuficiente na categoria nesta área".
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarCurvaGanhoDeTeste, criarEmpresaNoLedger, ativacaoJaFeita } from './helpers.mjs';
import { getPrismaClient, emEnsaioDesfeito } from '../src/database/prismaClient.js';
import { definirFabricaClienteAssistente } from '../src/modules/assistente/assistenteService.js';
import { ENTIDADE_USO } from '../src/modules/assistente/assistenteCusto.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  definirFabricaClienteAssistente(null);
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});
afterEach(() => definirFabricaClienteAssistente(null));

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

const roteiro = (respostas) => {
  const pedidos = [];
  let i = 0;
  const proxima = (params) => {
    pedidos.push(structuredClone(params));
    const r = respostas[Math.min(i, respostas.length - 1)];
    i += 1;
    return r;
  };
  definirFabricaClienteAssistente(() => ({
    beta: { messages: { create: async (params) => proxima(params), stream: (params) => ({ on() { return this; }, finalMessage: async () => proxima(params) }) } },
  }));
  return pedidos;
};
const usar = (nome, input = {}) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${randomUUID().slice(0, 8)}`, name: nome, input }] });
const final = (texto) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: texto }] });
const resultado = (pedido) => pedido.messages.at(-1).content[0];

const BEZERRO = 'Bezerro 0 a 12 meses';

const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n, nome) => p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  const curva = await criarCurvaGanhoDeTeste(p, { clienteId: adm.cliente.id, empresaId: empresa.id, nome: 'PASTO 0,5', gmd: '0.500' });
  const c = { cliente: adm.cliente, tok, empresa, setor, curva, A: await area(1, 'KM - 14'), CURRAL: await area(2, 'CURRAL'), B: await area(3, 'KM - 11 B') };
  const categoria = async (nome, min, max) => {
    const r = await req('POST', '/categorias-manejo', tok, { empresa_id: empresa.id, nome, sexo: 'Macho', idade_minima_meses: min, idade_maxima_meses: max, curva_ganho_id: curva.id });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  c.bez = await categoria('BEZERRO 09 A 12 MESES', 9, 12);
  c.gar = await categoria('GARROTE 13 A 24 MESES', 13, 24);
  const lote = await req('POST', '/lotes', tok, {
    empresa_id: empresa.id, nome: 'BEZERROS', quantidade_cabecas: 30, categoria: BEZERRO, sexo: 'Macho', categoria_manejo_id: c.bez.id,
    setor_id: setor.id, area_destino_id: c.A.id, area_atual_id: c.A.id, data_entrada: '2027-06-01', tipo: 'Compra', status: 'Ativo', peso_medio_kg: 250,
  });
  assert.equal(lote.statusCode, 201, lote.body);
  const at = await ativacaoJaFeita({ operation_id: `op-${randomUUID()}`, empresa_id: empresa.id, modo: 'entradas' });
  assert.equal(at.statusCode, 201, at.body);
  return c;
};

const posicoes = async (c) => (await req('GET', `/rebanho/posicoes?empresa_id=${c.empresa.id}&incluir_vazias=true`, c.tok)).json().itens;
const cabecas = async (c) => {
  const m = {};
  for (const p of await posicoes(c)) if (p.quantidade_cabecas > 0) m[`${p.area_atual_nome} · ${p.categoria}`] = p.quantidade_cabecas;
  return m;
};
const gravados = async (c) => {
  const w = { cliente_id: c.cliente.id };
  const p = prisma();
  // O registro de uso do próprio chat (custo da pergunta) fica de fora: não é lançamento.
  return [await p.eventoRebanho.count({ where: w }), await p.partidaRebanho.count({ where: w }), await p.auditLog.count({ where: { ...w, NOT: { entidade: ENTIDADE_USO } } }), await p.operacaoIdempotente.count({ where: w })];
};
const confirmar = (c, vale) => req('POST', '/assistente/lancamentos/confirmar', c.tok, { vale });

describe('MAK IA — ensaio desfeito e sequência de cartões (D-PROD-607)', () => {
  test('emEnsaioDesfeito: o que a função grava some; o erro dela sai como veio', async () => {
    const c = await cenario();
    const antes = await prisma().setor.count({ where: { cliente_id: c.cliente.id } });
    const visto = await emEnsaioDesfeito(async () => {
      await prisma().setor.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, numero_setor: '9', nome: 'Some' } });
      // o $transaction de quem está dentro continua na mesma transação
      await prisma().$transaction(async (tx) => tx.setor.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, numero_setor: '8', nome: 'Some 2' } }));
      return prisma().setor.count({ where: { cliente_id: c.cliente.id } });
    });
    assert.equal(visto, antes + 2, 'dentro do ensaio a gravação aparece');
    assert.equal(await prisma().setor.count({ where: { cliente_id: c.cliente.id } }), antes, 'fora, nada ficou');
    await assert.rejects(emEnsaioDesfeito(async () => { throw new Error('recusou'); }), /recusou/);
  });

  test('apartação numa resposta: curral → pasto pela categoria → mudança com o nome do cadastro; nada gravado até confirmar, na ordem', async () => {
    const c = await cenario();
    const grupoA = (await posicoes(c)).find((p) => p.area_atual_id === c.A.id && p.quantidade_cabecas > 0);
    const dia = '2027-06-10';
    const pedidos = roteiro([
      usar('preparar_lancamento', { operacao: 'rebanho.transferencia.confirmar', corpo: { area_destino_id: c.CURRAL.id, data_movimentacao: dia, itens: [{ posicao_id: grupoA.id, quantidade: 30 }] }, resumo: '30 bezerros para o curral' }),
      usar('preparar_lancamento', { operacao: 'rebanho.transferencia.confirmar', corpo: { area_origem_id: c.CURRAL.id, area_destino_id: c.B.id, data_movimentacao: dia, itens: [{ categoria: 'BEZERRO 09 A 12 MESES', quantidade: 12 }] }, resumo: '12 bezerros do curral para o KM - 11 B' }),
      usar('preparar_lancamento', { operacao: 'rebanho.mudanca_categoria.confirmar', corpo: { area_id: c.B.id, data_movimentacao: dia, linhas: [{ categoria_atual: 'BEZERRO 09 A 12 MESES', categoria_nova: 'GARROTE 13 A 24 MESES', quantidade: 5, peso_medio_kg: 300 }] }, resumo: '5 viram garrote' }),
      usar('preparar_lancamento', { operacao: 'rebanho.pesagem.confirmar', corpo: { area_id: c.B.id, data_movimentacao: dia, lotes_selecionados: [grupoA.id], linhas: [{ categoria: 'BEZERRO 09 A 12 MESES', peso_medio_kg: 265 }] }, resumo: 'pesagem dos bezerros' }),
      usar('preparar_lancamento', { operacao: 'rebanho.mudanca_categoria.confirmar', corpo: { area_id: c.B.id, data_movimentacao: dia, linhas: [{ categoria_atual: 'BEZERRO 09 A 12 MESES', categoria_nova: 'GARROTE 13 A 24 MESES', quantidade: 20 }] }, resumo: 'demais' }),
      final('Prontos os cartões.'),
    ]);
    const antes = await gravados(c);
    const r = await req('POST', '/assistente/perguntar', c.tok, { empresa_id: c.empresa.id, pergunta: 'faz a apartação' });
    assert.equal(r.statusCode, 200, r.body);
    const { acoes } = r.json();
    for (let i = 1; i <= 4; i += 1) assert.notEqual(resultado(pedidos[i]).is_error, true, resultado(pedidos[i]).content);
    assert.equal(acoes.length, 4, 'quatro cartões; o quinto (mais do que o pasto teria) foi recusado antes de virar cartão');
    assert.deepEqual(acoes.map((a) => a.passo), [1, 2, 3, 4]);
    assert.match(acoes[1].linhas.find((l) => l.rotulo === 'Ordem').valor, /depois do passo 1/);
    const recusa = resultado(pedidos[5]);
    assert.equal(recusa.is_error, true);
    assert.match(recusa.content, /tem só 7 cab\./, 'conferido depois dos passos anteriores: 12 chegaram, 5 viraram garrote');
    assert.deepEqual(await gravados(c), antes, 'preparar não grava nada');

    // Fora de ordem: o passo 2 não acha o grupo no curral e diz para confirmar na ordem.
    const fora = (await confirmar(c, acoes[1].vale)).json();
    assert.equal(fora.lancado, false);
    assert.match(fora.mensagem, /passo 2: confirme antes os anteriores/);

    for (const a of acoes) {
      const x = await confirmar(c, a.vale);
      assert.equal(x.statusCode, 200, x.body);
      assert.equal(x.json().lancado, true, x.body);
    }
    assert.deepEqual(await cabecas(c), {
      [`CURRAL · ${BEZERRO}`]: 18,
      [`KM - 11 B · ${BEZERRO}`]: 7,
      'KM - 11 B · Garrote 13 a 24 meses': 5,
    });
  });

  test('D-PROD-612: mudança recusada no destino trava a pesagem desse pasto até ser refeita; outro pasto segue', async () => {
    const c = await cenario();
    const grupoA = (await posicoes(c)).find((p) => p.area_atual_id === c.A.id && p.quantidade_cabecas > 0);
    const dia = '2027-06-10';
    const pesagemB = usar('preparar_lancamento', { operacao: 'rebanho.pesagem.confirmar', corpo: { area_id: c.B.id, data_movimentacao: dia, linhas: [{ categoria: 'BEZERRO 09 A 12 MESES', peso_medio_kg: 310 }] }, resumo: 'pesagem no KM - 11 B' });
    const pedidos = roteiro([
      usar('preparar_lancamento', { operacao: 'rebanho.transferencia.confirmar', corpo: { area_destino_id: c.CURRAL.id, data_movimentacao: dia, itens: [{ posicao_id: grupoA.id, quantidade: 30 }] }, resumo: '30 para o curral' }),
      usar('preparar_lancamento', { operacao: 'rebanho.transferencia.confirmar', corpo: { area_origem_id: c.CURRAL.id, area_destino_id: c.B.id, data_movimentacao: dia, itens: [{ categoria: 'BEZERRO 09 A 12 MESES', quantidade: 12 }] }, resumo: '12 para o KM - 11 B' }),
      usar('preparar_lancamento', { operacao: 'rebanho.mudanca_categoria.confirmar', corpo: { area_id: c.B.id, data_movimentacao: dia, linhas: [{ categoria_atual: 'BEZERRO 09 A 12 MESES', categoria_nova: 'GARROTE 13 A 24 MESES', quantidade: 99 }] }, resumo: 'mudança errada' }),
      pesagemB,
      usar('preparar_lancamento', { operacao: 'rebanho.pesagem.confirmar', corpo: { area_id: c.CURRAL.id, data_movimentacao: dia, linhas: [{ categoria: 'BEZERRO 09 A 12 MESES', peso_medio_kg: 280 }] }, resumo: 'pesagem no curral' }),
      usar('preparar_lancamento', { operacao: 'rebanho.mudanca_categoria.confirmar', corpo: { area_id: c.B.id, data_movimentacao: dia, linhas: [{ categoria_atual: 'BEZERRO 09 A 12 MESES', categoria_nova: 'GARROTE 13 A 24 MESES', quantidade: 12, peso_medio_kg: 310 }] }, resumo: 'mudança certa' }),
      usar('preparar_lancamento', { operacao: 'rebanho.pesagem.confirmar', corpo: { area_id: c.B.id, data_movimentacao: dia, linhas: [{ categoria: 'GARROTE 13 A 24 MESES', peso_medio_kg: 310 }] }, resumo: 'pesagem no KM - 11 B' }),
      final('Prontos.'),
    ]);
    const r = await req('POST', '/assistente/perguntar', c.tok, { empresa_id: c.empresa.id, pergunta: 'faz a apartação' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(resultado(pedidos[3]).is_error, true, 'a mudança com mais do que o pasto tem é recusada');
    const travada = resultado(pedidos[4]);
    assert.equal(travada.is_error, true, 'a pesagem do mesmo pasto não vira cartão sem a mudança');
    assert.match(travada.content, /cartão anterior neste pasto \(Mudança de categoria\) foi recusado/);
    assert.notEqual(resultado(pedidos[5]).is_error, true, `outro pasto segue: ${resultado(pedidos[5]).content}`);
    assert.notEqual(resultado(pedidos[6]).is_error, true, `a mudança refeita passa: ${resultado(pedidos[6]).content}`);
    assert.notEqual(resultado(pedidos[7]).is_error, true, `depois dela, a pesagem do pasto passa: ${resultado(pedidos[7]).content}`);
    assert.deepEqual(r.json().acoes.map((a) => a.titulo), ['Transferência de pasto', 'Transferência de pasto', 'Pesagem', 'Mudança de categoria', 'Pesagem']);
  });

  test('transferência para pasto que já tem a categoria: o cartão avisa que junta', async () => {
    const c = await cenario();
    const grupoA = (await posicoes(c)).find((p) => p.area_atual_id === c.A.id && p.quantidade_cabecas > 0);
    const dia = '2027-06-10';
    roteiro([
      usar('preparar_lancamento', { operacao: 'rebanho.transferencia.confirmar', corpo: { area_destino_id: c.B.id, data_movimentacao: dia, itens: [{ posicao_id: grupoA.id, quantidade: 10 }] }, resumo: '10 para o B' }),
      usar('preparar_lancamento', { operacao: 'rebanho.transferencia.confirmar', corpo: { area_destino_id: c.B.id, data_movimentacao: dia, itens: [{ posicao_id: grupoA.id, quantidade: 5 }] }, resumo: 'mais 5 para o B' }),
      final('ok'),
    ]);
    const r = await req('POST', '/assistente/perguntar', c.tok, { empresa_id: c.empresa.id, pergunta: 'manda' });
    const { acoes } = r.json();
    assert.equal(acoes.length, 2);
    assert.equal(acoes[0].linhas.some((l) => l.rotulo === 'No destino'), false, 'destino vazio: nada a avisar');
    assert.match(acoes[1].linhas.find((l) => l.rotulo === 'No destino').valor, /5 cab\. .* se juntam ao grupo que já está no destino \(10 cab\.\)/);
  });
});
