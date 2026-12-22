/**
 * Conhecimento do produto no chat (D-PROD-604). PostgreSQL real, API FALSA.
 *
 * Prova: o recorte por direitos (quem não pode o Estoque não vê nada do Estoque, nem pelo id); os trechos que a
 * pergunta pede vão na mensagem com fonte e versão; o contexto da tela vai marcado como não confirmado e é
 * descartado quando é de outra fazenda ou antigo; nada do contexto é gravado; a ferramenta nova não grava; as
 * guardas descrevem o que exigem.
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFabricaClienteAssistente, FERRAMENTAS } from '../src/modules/assistente/assistenteService.js';
import { NOMES_CATALOGO } from '../src/modules/assistente/assistenteCatalogo.js';
import { conhecimentoPermitido, recuperar, buscarEntrada, fluxosDoPedido } from '../src/conhecimentoProduto/conhecimentoProduto.js';
import { CONHECIMENTO_PRODUTO } from '../src/conhecimentoProduto/conhecimento.gerado.js';
import { CATALOGO } from '../src/catalogoSistema/catalogoSistema.js';
import { TELAS, descreverGuarda, porTela, porQualquer, porMapa, apenasAdminTenant, nomearGuarda, autorizar } from '../src/shared/auth/autorizacaoTela.js';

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
      },
    },
  }));
  return pedidos;
};
const usar = (nome, input = {}) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${randomUUID().slice(0, 8)}`, name: nome, input }] });
const final = (texto) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: texto }] });
const resultado = (pedido) => pedido.messages.at(-1).content[0];
const mensagemDaPessoa = (pedido) => pedido.messages.at(-1).content;

const ADMIN = { ativo: true, adminReal: true, registro: null };
const SO_CHAT = { ativo: true, adminReal: false, registro: { modulos_permitidos: ['mak-ia'], permissoes_telas: [{ tela_id: 'mak-ia-chat', visualizar: true }] } };
const SO_ESTOQUE_VER = {
  ativo: true, adminReal: false,
  registro: { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ tela_id: 'sup-estoque', visualizar: true }] },
};

// Só vê o Mapa Geral e só pode mover lotes (não pesa nem muda categoria).
const SO_MOVER = {
  ativo: true, adminReal: false,
  registro: { modulos_permitidos: [TELAS.MAPA_GERAL.modulo], permissoes_telas: [{ tela_id: TELAS.MAPA_GERAL.tela, visualizar: true }], mapa_geral_permissoes: { mover_lotes: true } },
};
const APARTACAO = 'apartei 120 garrotes no curral: 60 vão pro pasto 5 e 60 pro pasto 7; pesar e mudar a categoria lá';

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const e2 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${c}` } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  return { adm, c, e, e2, token: corpo.token };
};
const contextoDe = (empresa, extra = {}) => ({
  empresa_id: empresa.id, capturado_em: new Date().toISOString(), tela: 'Estoque', fuso: 'America/Cuiaba',
  filtros: { produto: 'Ureia marcador-filtro-604' }, selecao: { tipo: 'produto', ids: ['p1', 'p2'] }, ...extra,
});

describe('conhecimento do produto — recorte por direitos (D-PROD-604)', () => {
  test('administrador vê tudo; quem só usa o chat não vê operação nenhuma; quem só vê o Estoque não vê gravação', () => {
    // D-PROD-745: a tela do MAK Studio só entra para quem o servidor ligou.
    const fora = CONHECIMENTO_PRODUTO.entradas.filter((e) => !conhecimentoPermitido(ADMIN).some((v) => v.id === e.id)).map((e) => e.id);
    assert.deepEqual(fora, ['tela:mak-studio']);
    const soChat = conhecimentoPermitido(SO_CHAT);
    assert.deepEqual(soChat.map((e) => e.id), ['tela:mak-ia-chat']);
    const ver = conhecimentoPermitido(SO_ESTOQUE_VER);
    assert.ok(ver.some((e) => e.id === 'operacao:estoque.saldo.consultar'));
    assert.ok(!ver.some((e) => e.id === 'operacao:estoque.entrada.confirmar' || e.id === 'fluxo:estoque.entrada.confirmar'));
    assert.ok(!ver.some((e) => e.id.startsWith('operacao:financeiro.')));
    // Dentro da tela e dos campos, as operações que a pessoa não pode somem.
    const tela = buscarEntrada(ver, 'tela:sup-estoque');
    assert.ok(tela.operacoes.length > 0 && tela.operacoes.every((id) => !/confirmar|excluir/.test(id)));
    for (const campo of ver.filter((e) => e.tipo === 'campo')) assert.ok(campo.usado_em.length > 0, campo.id);
    assert.equal(buscarEntrada(ver, 'fluxo:estoque.entrada.confirmar'), null, 'fora do recorte é igual a não existir');
  });

  test('a busca cita fonte e versão, pesa a tela aberta e só devolve o recorte', () => {
    const r = recuperar(conhecimentoPermitido(ADMIN), { pergunta: 'como lanço entrada de estoque?', tela: 'Estoque', limite: 5 });
    assert.ok(r.trechos.length > 0);
    for (const t of r.trechos) assert.match(t.fonte.versao, /^[a-f0-9]{12}$/);
    assert.ok(r.operacoes_relevantes.includes('estoque.entrada.confirmar'));
    assert.equal(r.revisao, CONHECIMENTO_PRODUTO.revisao);
    const nada = recuperar(conhecimentoPermitido(SO_CHAT), { pergunta: 'como lanço entrada de estoque?' });
    assert.deepEqual(nada.trechos, []);
  });

  test('o conhecimento não dá direito: toda operação do conhecimento é do catálogo, com a mesma permissão', () => {
    for (const e of CONHECIMENTO_PRODUTO.entradas.filter((x) => x.tipo === 'operacao')) {
      const op = CATALOGO.operacoes.find((o) => `operacao:${o.id}` === e.id);
      assert.ok(op, e.id);
      assert.deepEqual(e.permissao.exige, op.permissao.exige, e.id);
    }
  });
});

describe('fluxos de negócio — recorte e pedido (D-PROD-604)', () => {
  test('o passo que a pessoa não pode fazer fica na ordem, sem a operação e marcado como de outro acesso', () => {
    const vis = conhecimentoPermitido(SO_MOVER);
    const f = buscarEntrada(vis, 'fluxo_negocio:rebanho.apartacao');
    assert.ok(f, 'quem move lotes vê a apartação');
    assert.deepEqual(f.operacoes, ['rebanho.transferencia.confirmar']);
    const pesar = f.passos.find((p) => /Pesar/.test(p.faz));
    assert.equal(pesar.precisa_de_outro_acesso, true);
    assert.equal(pesar.operacao, undefined);
    assert.ok(f.passos.filter((p) => p.operacao === 'rebanho.transferencia.confirmar').length === 2);
    assert.ok(f.regras.every((r) => r.regra && r.origem.arquivo));
    assert.equal(buscarEntrada(vis, 'fluxo_negocio:financeiro.conta'), null, 'financeiro fora do recorte');
    assert.ok(!conhecimentoPermitido(SO_CHAT).some((e) => e.tipo === 'fluxo_negocio'));
    const estoque = buscarEntrada(conhecimentoPermitido(SO_ESTOQUE_VER), 'fluxo_negocio:estoque.compra_produto');
    assert.equal(estoque.passos.at(-1).precisa_de_outro_acesso, true, 'só vê o estoque: a entrada é de outra pessoa');
  });

  test('pedido de lançamento cita o fluxo; pergunta só sobre dados não', () => {
    const tudo = conhecimentoPermitido(ADMIN);
    assert.equal(fluxosDoPedido(tudo, { pergunta: APARTACAO }).trechos[0].id, 'fluxo_negocio:rebanho.apartacao');
    assert.equal(fluxosDoPedido(tudo, { pergunta: 'comprei 50 bezerros do vizinho' }).trechos[0].id, 'fluxo_negocio:rebanho.compra_animais');
    assert.equal(fluxosDoPedido(tudo, { pergunta: 'paguei o boleto da ração' }).trechos[0].id, 'fluxo_negocio:financeiro.baixa');
    for (const q of ['Quais pastos estão prontos?', 'quanto gastei de despesa', 'mostra os garrotes acima de 350 kg']) {
      assert.deepEqual(fluxosDoPedido(tudo, { pergunta: q }).trechos, [], q);
    }
  });
});

describe('guardas que se descrevem (D-PROD-604)', () => {
  test('cada fábrica registra o que exige; guarda à mão pode ser nomeada', () => {
    assert.deepEqual(descreverGuarda(porTela(TELAS.ESTOQUE, 'visualizar')), { regra: 'tela', alternativas: [{ tela: 'sup-estoque', acao: 'visualizar' }] });
    assert.equal(descreverGuarda(porQualquer([TELAS.LOTES, 'editar'], { mapa: 'renomear_lotes' })).regra, 'qualquer');
    assert.equal(descreverGuarda(porMapa('mover_lotes')).regra, 'mapa');
    assert.equal(descreverGuarda(porMapa(() => 'x')).regra, 'mapa_pelo_corpo');
    assert.deepEqual(descreverGuarda(apenasAdminTenant()), { regra: 'administrador_real' });
    assert.equal(descreverGuarda(nomearGuarda(autorizar(async () => {}), 'propria')).regra, 'propria');
    assert.equal(descreverGuarda(() => {}), null);
  });
});

describe('conhecimento do produto no chat (D-PROD-604)', () => {
  test('a ferramenta vai para a IA, no fim das do catálogo', () => {
    assert.ok(FERRAMENTAS.some((f) => f.name === 'conhecimento_do_produto'));
    assert.equal(NOMES_CATALOGO.at(-1), 'conhecimento_do_produto');
  });

  test('contexto da mesma fazenda vai marcado como não confirmado, com os trechos do produto; nada dele é gravado', async () => {
    const x = await cenario();
    const pedidos = roteiro([final('Na tela Estoque, toque em Entrada.')]);
    const r = await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: 'como lanço entrada de estoque?', tela: 'Estoque', contexto: contextoDe(x.e) });
    assert.equal(r.statusCode, 200, r.body);
    const msg = mensagemDaPessoa(pedidos[0]);
    assert.match(msg, /<contexto_da_tela confirmado="nao">/);
    assert.match(msg, /marcador-filtro-604/);
    assert.match(msg, /<conhecimento_do_produto revisao="[a-f0-9]{16}">/);
    assert.match(msg, /estoque\.entrada\.confirmar/);
    // O prompt do sistema (cacheado) não muda com o contexto.
    assert.ok(!JSON.stringify(pedidos[0].system).includes('marcador-filtro-604'));
    const gravado = JSON.stringify(await prisma().auditLog.findMany());
    assert.ok(!gravado.includes('marcador-filtro-604') && !gravado.includes('contexto_da_tela'), 'o contexto não vai para o banco');
  });

  test('contexto de outra fazenda ou antigo é descartado', async () => {
    const x = await cenario();
    const pedidos = roteiro([final('ok'), final('ok')]);
    assert.equal((await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: 'oi', contexto: contextoDe(x.e2) })).statusCode, 200);
    const velho = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    assert.equal((await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: 'oi', contexto: contextoDe(x.e, { capturado_em: velho }) })).statusCode, 200);
    for (const p of pedidos) assert.doesNotMatch(mensagemDaPessoa(p), /contexto_da_tela/);
  });

  test('contexto fora do formato: 400 antes de chamar a IA', async () => {
    const x = await cenario();
    const pedidos = roteiro([final('ok')]);
    const estranho = await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: 'oi', contexto: { ...contextoDe(x.e), senha: 'x' } });
    assert.equal(estranho.statusCode, 400);
    const muitos = await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: 'oi', contexto: contextoDe(x.e, { selecao: { tipo: 'lote', ids: Array.from({ length: 51 }, (_, i) => `l${i}`) } }) });
    assert.equal(muitos.statusCode, 400);
    assert.equal(pedidos.length, 0);
  });

  test('a ferramenta respeita o recorte: quem só usa o chat não acha o Estoque nem pelo id', async () => {
    const x = await cenario();
    const hash = (await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['mak-ia'], permissoes_telas: [{ tela_id: 'mak-ia-chat', visualizar: true }] } });
    const { corpo } = await autenticarNoApp(app, { login, senha: x.adm.credenciais.senha });
    const pedidos = roteiro([
      usar('conhecimento_do_produto', { busca: 'entrada de estoque' }),
      usar('conhecimento_do_produto', { id: 'fluxo:estoque.entrada.confirmar' }),
      final('ok'),
    ]);
    const r = await chamar('POST', '/assistente/perguntar', corpo.token, { empresa_id: x.e.id, pergunta: 'como lanço entrada de estoque?' });
    assert.equal(r.statusCode, 200, r.body);
    assert.doesNotMatch(mensagemDaPessoa(pedidos[0]), /conhecimento_do_produto revisao/);
    assert.deepEqual(JSON.parse(resultado(pedidos[1]).content).trechos, []);
    assert.match(resultado(pedidos[2]).content, /nada com esse id/);
  });

  test('pedido de apartação leva o fluxo de negócio na mensagem, com a ordem e as regras; pergunta de dados não leva', async () => {
    const x = await cenario();
    const pedidos = roteiro([final('ok'), final('ok')]);
    assert.equal((await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: APARTACAO })).statusCode, 200);
    const msg = mensagemDaPessoa(pedidos[0]);
    assert.match(msg, /<conhecimento_do_produto revisao="[a-f0-9]{16}">/);
    assert.match(msg, /fluxo_negocio:rebanho\.apartacao/);
    assert.match(msg, /REBANHO_DESTINO_IGUAL_ORIGEM/);
    assert.ok(JSON.stringify(pedidos[0].system).includes('um cartão por vez'), 'a regra de seguir o fluxo está no prompt fixo');
    assert.equal((await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: 'Quais pastos estão prontos?' })).statusCode, 200);
    assert.doesNotMatch(mensagemDaPessoa(pedidos[1]), /conhecimento_do_produto/);
  });

  test('o administrador lê um fluxo inteiro pelo id', async () => {
    const x = await cenario();
    const pedidos = roteiro([usar('conhecimento_do_produto', { id: 'fluxo:estoque.entrada.confirmar' }), final('ok')]);
    assert.equal((await chamar('POST', '/assistente/perguntar', x.token, { empresa_id: x.e.id, pergunta: 'passo a passo da entrada' })).statusCode, 200);
    const fluxo = JSON.parse(resultado(pedidos[1]).content);
    assert.equal(fluxo.id, 'fluxo:estoque.entrada.confirmar');
    assert.ok(fluxo.passos.some((p) => p.passo === 'gravar' && p.confirmacao_obrigatoria === true));
    assert.match(fluxo.versao, /^[a-f0-9]{12}$/);
  });
});
