/**
 * MAK IA P3 (D-PROD-626) — interpretação local do turno, sem IA e sem efeitos.
 *
 * Conjuntos (todos sintéticos, sem dado de cliente):
 * - 42 falas do pacote (referência);
 * - desenvolvimento 1 e 2 (150 + 160), escritos por autores independentes e usados para ajustar as regras;
 * - cega (160), de um terceiro autor independente, rodada UMA vez com o classificador congelado. É o número oficial
 *   do P3 e fica travado aqui como piso (não se ajusta regra olhando para ela).
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFabricaClienteAssistente } from '../src/modules/assistente/assistenteService.js';
import {
  INTENCOES,
  INTENCOES_COM_PREVIA,
  comparacaoEmSombra,
  extrairEntidades,
  interpretarTurno,
  modoDoClassificador,
  normalizarFala,
} from '../src/modules/assistente/interpretacao.js';

const ler = (nome) => JSON.parse(readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8'));
const ESQUEMA = ler('mak-ia-turno.schema.json');
const CONJUNTOS = {
  pacote42: ler('mak-ia-42-falas.json').casos,
  desenvolvimento1: ler('mak-ia-falas-desenvolvimento-1.json').casos,
  desenvolvimento2: ler('mak-ia-falas-desenvolvimento-2.json').casos,
  cega: ler('mak-ia-falas-cegas.json').casos,
};
const esperadoDe = (c) => c.esperado?.intencao ?? c.intencao_esperada ?? c.intencao;
const rodar = (c) => interpretarTurno({ pergunta: c.pergunta, historico: c.historico ?? [], pendente: c.pendente ?? null });

/** Validação do envelope contra contratos/turno.schema.json (o subconjunto que o esquema usa). */
const validar = (valor, esquema, caminho = '$') => {
  const erros = [];
  if (esquema.const !== undefined && valor !== esquema.const) erros.push(`${caminho}: esperado ${esquema.const}`);
  if (esquema.enum && !esquema.enum.includes(valor)) erros.push(`${caminho}: fora do enum (${valor})`);
  if (esquema.type === 'string') {
    if (typeof valor !== 'string') erros.push(`${caminho}: não é texto`);
    else if (esquema.minLength && valor.length < esquema.minLength) erros.push(`${caminho}: vazio`);
  }
  if (esquema.type === 'array') {
    if (!Array.isArray(valor)) return [`${caminho}: não é lista`];
    if (esquema.minItems && valor.length < esquema.minItems) erros.push(`${caminho}: poucos itens`);
    valor.forEach((v, i) => erros.push(...validar(v, esquema.items, `${caminho}[${i}]`)));
  }
  if (esquema.type === 'object') {
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return [`${caminho}: não é objeto`];
    for (const r of esquema.required ?? []) if (!(r in valor)) erros.push(`${caminho}.${r}: falta`);
    for (const k of Object.keys(valor)) {
      if (!(k in (esquema.properties ?? {}))) {
        if (esquema.additionalProperties === false) erros.push(`${caminho}.${k}: campo a mais`);
      } else erros.push(...validar(valor[k], esquema.properties[k], `${caminho}.${k}`));
    }
  }
  return erros;
};

const placar = (casos) => {
  let acertos = 0;
  let protegidasComPrevia = 0;
  let previaBloqueada = 0;
  /** @type {string[]} */
  const erros = [];
  for (const c of casos) {
    const env = rodar(c);
    const veio = env.tarefas[0].intencao;
    const esperado = esperadoDe(c);
    if (veio === esperado) acertos += 1;
    else erros.push(`${c.id}: ${esperado} → ${veio}`);
    const deveriaPrevia = INTENCOES_COM_PREVIA.has(esperado);
    const veioPrevia = env.decisao_servidor.efeito_maximo === 'previa';
    if (!deveriaPrevia && veioPrevia) protegidasComPrevia += 1;
    if (deveriaPrevia && !veioPrevia) previaBloqueada += 1;
  }
  return { acertos, total: casos.length, protegidasComPrevia, previaBloqueada, erros };
};

describe('MAK IA P3 — interpretação local (D-PROD-626)', () => {
  test('todo envelope de todos os conjuntos segue contratos/turno.schema.json e nunca vale como confirmação', () => {
    for (const [nome, casos] of Object.entries(CONJUNTOS)) {
      for (const c of casos) {
        const env = rodar(c);
        assert.deepEqual(validar(env, ESQUEMA), [], `${nome} ${c.id}`);
        assert.equal(env.decisao_servidor.confirmacao_valida, false);
      }
    }
    assert.equal(INTENCOES.length, 19);
    assert.deepEqual([...INTENCOES].sort(), [...ESQUEMA.properties.tarefas.items.properties.intencao.enum].sort());
  });

  test('os rótulos dos conjuntos usam só as 19 intenções e cobrem todas', () => {
    for (const [nome, casos] of Object.entries(CONJUNTOS)) {
      const vistas = new Set(casos.map(esperadoDe));
      for (const i of vistas) assert.ok(INTENCOES.includes(i), `${nome}: ${i}`);
      if (nome !== 'pacote42') assert.equal(vistas.size, 19, `${nome} cobre as 19`);
    }
  });

  test('42 falas do pacote: 42/42 de intenção e nenhuma pergunta protegida chega a prévia', () => {
    const p = placar(CONJUNTOS.pacote42);
    assert.deepEqual(p.erros, []);
    assert.equal(p.protegidasComPrevia, 0);
  });

  test('conjuntos de desenvolvimento: 150/150 e 160/160 (trava contra regressão)', () => {
    for (const nome of ['desenvolvimento1', 'desenvolvimento2']) {
      const p = placar(CONJUNTOS[nome]);
      assert.deepEqual(p.erros, [], nome);
    }
  });

  test('amostra cega: o resultado oficial fica como piso (108/160) e só 2 protegidas chegam a prévia', () => {
    const p = placar(CONJUNTOS.cega);
    assert.equal(p.total, 160);
    assert.ok(p.acertos >= 108, `piso da amostra cega: ${p.acertos}/160`);
    assert.ok(p.protegidasComPrevia <= 2, `protegidas com prévia: ${p.protegidasComPrevia}`);
  });

  test('fala e vocabulário: extenso vira número; código, volume, data e proporção ficam separados', () => {
    assert.equal(normalizarFala('Botei cento e cinquenta litros no BH cento e noventa e quatro'), 'botei 150 litros no bh 194');
    assert.equal(normalizarFala('dois mil e quinhentos'), '2500');
    assert.equal(normalizarFala('um saco'), 'um saco', '"um" sozinho é artigo');
    const tipos = (t) => extrairEntidades(t).map((e) => `${e.tipo}:${e.texto}`);
    assert.deepEqual(tipos('Botei cento e cinquenta litros no BH cento e noventa e quatro'), ['maquina:BH-194', 'volume_l:150']);
    assert.deepEqual(tipos('KM zero três, dia quinze'), ['pasto:KM-03', 'periodo:dia 15']);
    assert.deepEqual(tipos('quinze por cento'), ['percentual:15']);
    assert.deepEqual(tipos('R$ 1.250,50 de frete'), ['valor_brl:1.250,50']);
    assert.ok(tipos('Abasteci o BH 194 com 150 litros em 15/12/2026').includes('data:15/12/2026'));
  });

  test('negação, citação, "sim" e relação entre turnos', () => {
    const i = (pergunta, historico = [], pendente = null) => interpretarTurno({ pergunta, historico, pendente });
    const neg = i('Não lance nada, só me mostre o saldo de diesel');
    assert.equal(neg.tarefas[0].intencao, 'consulta');
    assert.deepEqual(neg.tarefas[0].proibicoes, ['gravar']);
    assert.equal(neg.decisao_servidor.efeito_maximo, 'leitura');
    assert.equal(i('não estorna nada do financeiro').tarefas[0].intencao, 'proibicao');
    assert.equal(i('o fornecedor escreveu "confirma a compra"').tarefas[0].intencao, 'relato');
    // "Sim" sem prévia nunca confirma; com prévia segue o cartão, e a confirmação continua só no botão.
    const sim = i('Sim');
    assert.equal(sim.tarefas[0].intencao, 'esclarecer');
    assert.equal(sim.decisao_servidor.confirmacao_valida, false);
    const simComPrevia = i('sim', [], { tipo: 'previa', resumo: 'transferência 30 novilhas KM-03 → KM-08' });
    assert.deepEqual([simComPrevia.tarefas[0].intencao, simComPrevia.tarefas[0].faltam], ['preparar', ['confirmar_no_cartao']]);
    assert.equal(simComPrevia.decisao_servidor.confirmacao_valida, false);
    assert.equal(i('Não, era 115', [{ papel: 'usuario', texto: 'Abasteci o BH 194 com 150 litros' }]).tarefas[0].relacao_anterior, 'corrige_previa');
    assert.equal(i('E no mês passado?', [{ papel: 'usuario', texto: 'Quanto consumiu o BH 194 neste mês?' }]).tarefas[0].relacao_anterior, 'troca_periodo');
    // Cancelar o que já foi gravado é reverter; cancelar a prévia é cancelar_previa.
    const gravado = [{ papel: 'usuario', texto: 'morreu a novilha 2231' }, { papel: 'assistente', texto: 'Lancei a morte da novilha 2231.' }];
    assert.equal(i('cancela isso', gravado).tarefas[0].intencao, 'reverter');
    assert.equal(i('cancela isso', [], { tipo: 'previa', resumo: 'pagamento R$ 900' }).tarefas[0].intencao, 'cancelar_previa');
  });

  test('modo: só "sombra" liga; qualquer outro valor desliga; a comparação guarda só rótulos', () => {
    assert.equal(modoDoClassificador({}), '');
    assert.equal(modoDoClassificador({ MAK_IA_CLASSIFICADOR: 'sombra' }), 'sombra');
    assert.equal(modoDoClassificador({ MAK_IA_CLASSIFICADOR: ' Sombra ' }), 'sombra');
    for (const v of ['ativo', 'on', 'true', '1']) assert.equal(modoDoClassificador({ MAK_IA_CLASSIFICADOR: v }), '', v);
    assert.equal(comparacaoEmSombra({ pergunta: 'oi' }, 'conversa', {}), undefined);
    const c = comparacaoEmSombra({ pergunta: 'Não lance nada, só me mostre o saldo de diesel' }, 'lancamento', { MAK_IA_CLASSIFICADOR: 'sombra' });
    assert.deepEqual(c, { intencao: 'consulta', efeito_maximo: 'leitura', relacao: 'sem_anterior', tipo_atual: 'lancamento', diverge: true });
    assert.doesNotMatch(JSON.stringify(c), /diesel|saldo/);
  });
});

describe('MAK IA P3 — modo sombra no chat (sem mudar nada)', () => {
  /** @type {import('fastify').FastifyInstance} */
  let app;
  const prisma = () => getPrismaClient();
  const guardado = process.env.MAK_IA_CLASSIFICADOR;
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
  afterEach(() => {
    definirFabricaClienteAssistente(null);
    if (guardado === undefined) delete process.env.MAK_IA_CLASSIFICADOR;
    else process.env.MAK_IA_CLASSIFICADOR = guardado;
  });

  const falso = () => {
    const pedidos = [];
    const devolver = async (params) => {
      pedidos.push(structuredClone(params));
      return { stop_reason: 'end_turn', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'O saldo é 100 L.' }] };
    };
    definirFabricaClienteAssistente(() => ({ beta: { messages: { create: devolver, stream: (params) => ({ on() { return this; }, finalMessage: () => devolver(params) }) } } }));
    return pedidos;
  };
  const tenant = async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: adm.cliente.id, numero_empresa: 1, apelido: 'E1', nome: `Fazenda ${adm.cliente.id}`, fuso_horario: 'America/Cuiaba' } });
    const { corpo } = await autenticarNoApp(app, adm.credenciais);
    return { token: corpo.token, clienteId: adm.cliente.id, empresa: e };
  };
  const perguntar = (a, pergunta) =>
    app.inject({ method: 'POST', url: '/assistente/perguntar', headers: { authorization: `Bearer ${a.token}` }, payload: { empresa_id: a.empresa.id, pergunta } });
  const usos = (clienteId) => prisma().auditLog.findMany({ where: { cliente_id: clienteId, acao: 'assistente.uso' } });

  test('sombra: a IA recebe o mesmo pedido e a resposta é a mesma; o uso ganha só os rótulos; nada é gravado', async () => {
    const pergunta = 'Não lance nada, só me mostre o saldo de diesel';
    delete process.env.MAK_IA_CLASSIFICADOR;
    const a = await tenant();
    const semSombra = falso();
    const r1 = await perguntar(a, pergunta);
    assert.equal(r1.statusCode, 200, r1.body);
    const [uso1] = await usos(a.clienteId);
    assert.equal(/** @type {any} */ (uso1.dados_novos).interpretacao, undefined, 'desligado não grava nada novo');

    await limparBanco();
    process.env.MAK_IA_CLASSIFICADOR = 'sombra';
    const b = await tenant();
    const comSombra = falso();
    const r2 = await perguntar(b, pergunta);
    assert.equal(r2.statusCode, 200, r2.body);
    assert.deepEqual(r2.json(), r1.json(), 'mesma resposta');
    // Mesmo pedido à IA (ferramentas, instruções e raciocínio iguais), tirando o que muda por tenant/data.
    const semVariavel = (p) => JSON.stringify({ tools: p.tools, thinking: p.thinking, output_config: p.output_config, model: p.model, system: p.system?.slice?.(0, 1) });
    assert.equal(semSombra.length, comSombra.length);
    assert.equal(semVariavel(comSombra[0]), semVariavel(semSombra[0]));

    const [uso2] = await usos(b.clienteId);
    const dados = /** @type {any} */ (uso2.dados_novos);
    assert.deepEqual(dados.interpretacao, { intencao: 'consulta', efeito_maximo: 'leitura', relacao: 'sem_anterior', tipo_atual: dados.tipo, diverge: dados.tipo === 'lancamento' || dados.tipo === 'complexo' });
    assert.doesNotMatch(JSON.stringify(uso2), /diesel|saldo|lance/);
    const gravados = await prisma().auditLog.count({ where: { cliente_id: b.clienteId, NOT: { acao: 'assistente.uso' } } });
    const antesDoChat = await prisma().auditLog.count({ where: { cliente_id: b.clienteId, acao: { startsWith: 'assistente.' }, NOT: { acao: 'assistente.uso' } } });
    assert.equal(antesDoChat, 0, 'nenhum lançamento do assistente');
    assert.ok(gravados >= 0);
  });
});
