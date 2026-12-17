/**
 * MAK IA etapa 4 — assistente religado no catálogo do sistema (D-PROD-589). PostgreSQL real, API FALSA.
 *
 * Prova: as três ferramentas do catálogo vão para a IA e nenhuma grava; consultar_sistema roda a rota GET
 * real com o token de quem perguntou (guarda e schema da rota valem); a empresa é sempre a do chat; operação
 * que não é leitura nem entra; quem não pode ler o Estoque recebe erro da ferramenta; catalogo_do_sistema
 * mostra só o permitido; eventos_recentes traz a entrada recém-lançada. Nada de negócio é gravado.
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFabricaClienteAssistente, FERRAMENTAS } from '../src/modules/assistente/assistenteService.js';
import { NOMES_CATALOGO, OPERACOES_CONSULTAVEIS } from '../src/modules/assistente/assistenteCatalogo.js';
import { CATALOGO } from '../src/catalogoSistema/catalogoSistema.js';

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

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });

const roteiro = (respostas) => {
  const pedidos = [];
  let i = 0;
  definirFabricaClienteAssistente(() => ({
    beta: {
      messages: {
        create: async (params) => {
          pedidos.push(structuredClone(params));
          const r = respostas[Math.min(i, respostas.length - 1)];
          i += 1;
          return r;
        },
        stream: (params) => ({
          on() {
            return this;
          },
          finalMessage: async () => {
            pedidos.push(structuredClone(params));
            const r = respostas[Math.min(i, respostas.length - 1)];
            i += 1;
            return r;
          },
        }),
      },
    },
  }));
  return pedidos;
};
const usar = (nome, input = {}) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${randomUUID().slice(0, 8)}`, name: nome, input }] });
const final = (texto) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: texto }] });
/** O tool_result que voltou para a IA no pedido seguinte. */
const resultado = (pedido) => pedido.messages.at(-1).content[0];

let seq = 0;
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
  const ureia = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: 'Ureia', unidade_principal_estoque: 'KG' } });
  const ureia2 = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e2.id, numero_produto: String(++seq + 1000), nome_produto: 'Ureia da outra', unidade_principal_estoque: 'KG' } });
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome: 'Galpão' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const motivos = (await chamar('GET', '/estoque/motivos-entrada', corpo.token)).json().items;
  const implantacao = motivos.find((m) => m.nome === 'Saldo de implantação').id;
  const entrar = async (emp, prod, qtd) => {
    const r = await chamar('POST', '/estoque/entradas', corpo.token, {
      empresa_id: emp.id, operation_id: `op-${randomUUID()}`, motivo_id: implantacao, data_entrada: new Date().toISOString().slice(0, 10),
      itens: [{ produto_id: prod.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: qtd, custo_unitario: '3' }],
    });
    assert.equal(r.statusCode, 201, r.body);
    return r.json();
  };
  await entrar(e, ureia, '100');
  await entrar(e2, ureia2, '7');
  return { adm, c, e, e2, ureia, galpao, token: corpo.token };
};
const perguntar = (x, token = x.token, empresa = x.e) => chamar('POST', '/assistente/perguntar', token, { empresa_id: empresa.id, pergunta: 'quanto tem de ureia?' });
const negocio = () => prisma().auditLog.count({ where: { NOT: { entidade: 'AssistenteUso' } } });

describe('assistente religado no catálogo (D-PROD-589)', () => {
  test('as ferramentas do catálogo vão para a IA; só leitura pelo chat', () => {
    assert.deepEqual([...NOMES_CATALOGO].sort(), ['avisos_recentes', 'buscar_conhecimento', 'catalogo_do_sistema', 'conhecimento_do_produto', 'consultar_sistema', 'eventos_recentes']);
    for (const nome of NOMES_CATALOGO) assert.ok(FERRAMENTAS.some((f) => f.name === nome));
    for (const id of OPERACOES_CONSULTAVEIS) {
      const op = CATALOGO.operacoes.find((o) => o.id === id);
      assert.equal(op.tipo, 'leitura', id);
      assert.equal(op.rota.metodo, 'GET', id);
    }
    assert.ok(OPERACOES_CONSULTAVEIS.includes('estoque.saldo.consultar'));
    assert.ok(!OPERACOES_CONSULTAVEIS.some((id) => /confirmar|excluir|cancelar|gravar/.test(id)));
  });

  test('consultar_sistema: rota real, empresa do chat (a da IA é trocada), nada de negócio gravado', async () => {
    const x = await cenario();
    const antes = await negocio();
    const pedidos = roteiro([
      usar('consultar_sistema', { operacao: 'estoque.saldo.consultar', parametros: { empresa_id: x.e2.id, produto_id: x.ureia.id } }),
      final('Tem 100 kg.'),
    ]);
    const r = await perguntar(x);
    assert.equal(r.statusCode, 200, r.body);
    const tr = resultado(pedidos[1]);
    assert.notEqual(tr.is_error, true, tr.content);
    assert.match(tr.content, /100/);
    assert.doesNotMatch(tr.content, /Ureia da outra/);
    assert.equal(await negocio(), antes);
    assert.deepEqual(r.json().ferramentas, ['consultar_sistema']);
  });

  test('o schema da rota vale: filtro desconhecido volta como erro da ferramenta', async () => {
    const x = await cenario();
    const pedidos = roteiro([usar('consultar_sistema', { operacao: 'estoque.saldo.consultar', parametros: { cliente_id: 'outro' } }), final('ok')]);
    assert.equal((await perguntar(x)).statusCode, 200);
    assert.equal(resultado(pedidos[1]).is_error, true);
  });

  test('operação que não é leitura não entra; parâmetro estranho é recusado sem chamar a rota', async () => {
    const x = await cenario();
    for (const input of [
      { operacao: 'estoque.entrada.confirmar' },
      { operacao: 'estoque.saldo.consultar', parametros: { 'x-y': '1' } },
      { operacao: 'estoque.saldo.consultar', parametros: { produto_id: { a: 1 } } },
      { operacao: 'abastecimento.detalhar', id: '../../estoque/entradas' },
    ]) {
      const pedidos = roteiro([usar('consultar_sistema', input), final('ok')]);
      assert.equal((await perguntar(x)).statusCode, 200);
      assert.equal(resultado(pedidos[1]).is_error, true, JSON.stringify(input));
    }
  });

  test('sem permissão no Estoque: a consulta volta como erro e o catálogo não mostra o Estoque', async () => {
    const x = await cenario();
    const hash = (await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['suporte-mapa', 'mak-ia'], permissoes_telas: [{ tela_id: 'mak-ia-chat', visualizar: true }] } });
    const { corpo } = await autenticarNoApp(app, { login, senha: x.adm.credenciais.senha });
    const pedidos = roteiro([usar('consultar_sistema', { operacao: 'estoque.saldo.consultar' }), usar('catalogo_do_sistema', {}), final('ok')]);
    assert.equal((await perguntar(x, corpo.token)).statusCode, 200);
    assert.equal(resultado(pedidos[1]).is_error, true);
    const cat = JSON.parse(resultado(pedidos[2]).content);
    assert.deepEqual([cat.modulos, cat.eventos], [[], []]);
  });

  test('catalogo_do_sistema e eventos_recentes para o administrador; o fluxo também consulta', async () => {
    const x = await cenario();
    const pedidos = roteiro([usar('catalogo_do_sistema', {}), usar('eventos_recentes', { limite: 5 }), final('ok')]);
    assert.equal((await perguntar(x)).statusCode, 200);
    const cat = JSON.parse(resultado(pedidos[1]).content);
    assert.deepEqual(cat.modulos.map((m) => m.id).sort(), ['abastecimento', 'automacoes', 'cadastros', 'estoque', 'financeiro', 'rebanho']);
    assert.ok(cat.modulos.find((m) => m.id === 'rebanho').operacoes.some((o) => o.id === 'rebanho.pesagem.confirmar' && o.pelo_chat === 'preparar_lancamento'));
    assert.ok(cat.modulos.find((m) => m.id === 'financeiro').operacoes.some((o) => o.id === 'financeiro.criar' && o.pelo_chat === 'preparar_lancamento'));
    assert.ok(cat.modulos.find((m) => m.id === 'estoque').operacoes.some((o) => o.id === 'estoque.saldo.consultar' && o.pelo_chat === 'consultar'));
    assert.ok(cat.modulos.find((m) => m.id === 'estoque').operacoes.some((o) => o.id === 'estoque.entrada.confirmar' && o.pelo_chat === 'preparar_lancamento'));
    const ev = JSON.parse(resultado(pedidos[2]).content);
    assert.deepEqual(ev.eventos.map((e) => e.tipo), ['estoque.entrada_confirmada'], 'só a da empresa do chat');

    const p2 = roteiro([usar('consultar_sistema', { operacao: 'estoque.saldo.consultar' }), final('Tem 100 kg.')]);
    const fluxo = await chamar('POST', '/assistente/perguntar/stream', x.token, { empresa_id: x.e.id, pergunta: 'saldo?' });
    assert.match(fluxo.body, /event: fim/);
    assert.match(resultado(p2[1]).content, /100/);
  });
});
