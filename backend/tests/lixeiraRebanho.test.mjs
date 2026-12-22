/**
 * D-PROD-730 — a lixeira do rebanho: a movimentação e a entrada de animais excluídas pela pessoa voltam COMO ERAM.
 *
 * Para cada tipo de movimento: excluir → está em GET /lixeira e o rebanho volta ao de antes do lançamento; restaurar →
 * todas as linhas (movimento, evento, partidas, pesos, grupos, origem, recibo) idênticas ao retrato de antes da exclusão,
 * menos `updatedAt`. O que depende de algo que mudou é recusado com 409, sem gravar nada, e o item continua lá.
 *
 * PostgreSQL real e isolado (DATABASE_URL de teste) + HTTP autenticado.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, posicaoDaEntrada, criarEmpresaNoLedger, criarCurvaGanhoDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFalhaInjetadaLedger } from '../src/modules/rebanhoLedger/rebanhoLedgerService.js';

process.env.MAIKE_TESTE_AGORA ??= '2027-06-15T15:00:00.000Z';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  definirFalhaInjetadaLedger(null);
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  definirFalhaInjetadaLedger(null);
  await limparBanco();
});

const BOI = 'Boi 25 a 36 meses';
const GARROTE = 'Garrote 13 a 24 meses';
const VACA = 'Vaca + 36 meses';

const req = (method, url, token, payload) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const op = () => `op-${randomUUID()}`;
const ok = async (r, status = 201) => {
  const x = await r;
  assert.equal(x.statusCode, status, x.body);
  return x.json();
};
const recusado = async (r, status, codigo, trecho) => {
  const x = await r;
  assert.equal(x.statusCode, status, x.body);
  assert.equal(x.json().code, codigo, x.body);
  if (trecho) assert.match(x.json().message, trecho);
  return x.json();
};

/** Administrador, fazenda no ledger e três pastos. */
const base = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const cli = adm.cliente.id;
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: cli, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: `Fazenda ${cli}` } });
  const setor = await p.setor.create({ data: { cliente_id: cli, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n, nome) => p.areaPastagem.create({ data: { cliente_id: cli, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  return { adm, cli, tok, empresa, setor, A: await area(1, 'PASTO A'), B: await area(2, 'PASTO B'), C: await area(3, 'PASTO C') };
};
const entrada = (c, { qtd = 10, area = c.A, data = '2026-10-01', categoria = BOI, sexo = 'Macho', peso = 400.1234, ...mais } = {}) =>
  ok(req('POST', '/lotes', c.tok, {
    empresa_id: c.empresa.id, setor_id: c.setor.id, area_destino_id: area.id, data_entrada: data, tipo: 'Compra',
    linhas: [{ categoria, sexo, cabecas: qtd, peso_medio_kg: peso }], ...mais,
  }));
const grupo = async (c, area, categoria = BOI) => prisma().posicaoRebanho.findFirst({ where: { cliente_id: c.cli, area_id: area.id, categoria } });
const cabecas = async (c, area, categoria = BOI) => (await grupo(c, area, categoria))?.quantidade_cabecas ?? 0;

/** Bois de duas compras com pesos diferentes, vacas e garrotes no pasto A. */
const cenario = async () => {
  const c = await base();
  c.l1 = await entrada(c, { qtd: 40 });
  c.l2 = await entrada(c, { qtd: 30, peso: 380.55 });
  c.vacas = await entrada(c, { qtd: 10, categoria: VACA, sexo: 'Fêmea', peso: 450 });
  c.garrotes = await entrada(c, { qtd: 20, categoria: GARROTE, peso: 300 });
  c.boi = await grupo(c, c.A);
  return c;
};
const transferir = (c, posicao, quantidade, destino, data = '2026-10-10', operation_id = op()) =>
  req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id, empresa_id: c.empresa.id, area_destino_id: destino.id, data_movimentacao: data, itens: [{ posicao_id: posicao.id, quantidade }] });
const manejo = (c, tipo, linhas, data = '2026-10-20', area = c.A) =>
  req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, { operation_id: op(), tipo, empresa_id: c.empresa.id, area_id: area.id, data_movimentacao: data, linhas });
const baixa = (c, tipo, linha, data = '2026-10-20', area = c.A) =>
  req('POST', '/movimentacoes-mapa/comandos/baixa-rebanho', c.tok, { operation_id: op(), tipo, empresa_id: c.empresa.id, area_id: area.id, data_movimentacao: data, linhas: [linha] });
const nascer = (c, quantidade = 3, data = '2026-10-20') => manejo(c, 'Nascimento', [{ sexo: 'Macho', categoria_mae: VACA, quantidade, peso_medio_kg: 35.7 }, { sexo: 'Fêmea', categoria_mae: VACA, quantidade: 2 }], data);

const excluir = (c, id, token = c.tok) => req('POST', `/movimentacoes-mapa/${id}/exclusao`, token, { operation_id: op(), motivo: 'lançado errado' });
const excluirEntrada = (c, id, token = c.tok) => req('DELETE', `/lotes/${id}`, token);
const restaurar = (id, token) => req('POST', `/lixeira/${id}/restaurar`, token);
const naLixeira = async (c, registroId, situacao = 'na_lixeira') => (await ok(req('GET', `/lixeira?situacao=${situacao}`, c.tok), 200)).itens.filter((i) => i.registro_id === registroId);
const itemDe = async (c, registroId) => {
  const itens = await naLixeira(c, registroId);
  assert.equal(itens.length, 1, 'um item na lixeira');
  return itens[0];
};

/** Todas as linhas do rebanho do cliente, como o banco as escreve, sem a hora da última alteração. */
const TABELAS = ['MovimentacaoMapa', 'EventoRebanho', 'PartidaRebanho', 'PesoRebanho', 'PosicaoRebanho', 'CADANIMAIS', 'CADANIMAISLINHA'];
const retrato = async (c) => {
  const foto = {};
  for (const t of TABELAS) {
    foto[t] = (await prisma().$queryRawUnsafe(`SELECT (to_jsonb(x) - 'updatedAt')::text AS r FROM "${t}" x WHERE x."cliente_id" = $1 ORDER BY x."id"`, c.cli)).map((l) => l.r);
  }
  // Os recibos dos lançamentos (o da própria exclusão é outro tipo).
  foto.recibos = (await prisma().operacaoIdempotente.findMany({ where: { cliente_id: c.cli, NOT: { tipo_operacao: { startsWith: 'exclusao' } } }, orderBy: { id: 'asc' } })).map((o) => [o.id, o.status]);
  return foto;
};
/** Nada muda: nem o rebanho, nem o item, nem a trilha. */
const exigirNadaMuda = async (c, itemId, acao) => {
  const foto = async () => ({
    ...(await retrato(c)),
    item: (await prisma().$queryRaw`SELECT to_jsonb(i)::text AS r FROM "ItemLixeira" i WHERE i.id = ${itemId}`)[0].r,
    trilha: await prisma().auditLog.count({ where: { cliente_id: c.cli } }),
  });
  const antes = await foto();
  const r = await acao();
  assert.deepEqual(await foto(), antes, 'nada pode mudar');
  return r;
};
/** A verificação do rebanho e as regras de integridade da pecuária, sem nenhuma divergência. */
const verificar = async (c) => {
  const v = await ok(req('GET', `/rebanho/verificacao?empresa_id=${c.empresa.id}`, c.tok), 200);
  assert.equal(v.integro, true, JSON.stringify(v));
  for (const filtro of ['modulo=pecuaria', 'codigo=TRV-005']) {
    const d = await ok(req('GET', `/diagnostico/integridade?${filtro}`, c.tok), 200);
    assert.deepEqual(d.achados, [], JSON.stringify(d.achados));
  }
};
const conta = async (c, permissao) => {
  const p = prisma();
  const { senha_hash } = await p.usuario.findUnique({ where: { id: c.adm.usuario.id } });
  const login = `op-${randomUUID().slice(0, 8)}`;
  await p.usuario.create({ data: { cliente_id: c.cli, nome: 'Operador', login, senha_hash, papel_tenant: 'usuario' } });
  await p.permissao.create({ data: { cliente_id: c.cli, user_email: login, user_nome: 'Operador', ...permissao } });
  return (await autenticarNoApp(app, { login, senha: c.adm.credenciais.senha })).corpo.token;
};
const doMapa = (mapa) => ({ modulos_permitidos: ['mapa'], permissoes_telas: [{ tela_id: 'pec-mapa-geral', visualizar: true }], mapa_geral_permissoes: mapa });
const dosLotes = (acoes) => ({ modulos_permitidos: ['manejo'], permissoes_telas: [{ tela_id: 'pec-lotes', visualizar: true, ...acoes }] });

// ═══ Cada tipo de movimento ════════════════════════════════════════════════

describe('cada movimento excluído volta como era', () => {
  const casos = {
    'transferência para pasto vazio': { fazer: (c) => transferir(c, c.boi, 7, c.B), nome: /^Transferência de Área · 7 cab\. · .*PASTO A.* → PASTO B · 10\/10\/2026$/ },
    'transferência total': { fazer: (c) => transferir(c, c.boi, 70, c.B), nome: /70 cab\./ },
    'transferência retroativa': { fazer: (c) => transferir(c, c.boi, 7, c.B, '2026-10-05'), nome: /05\/10\/2026$/ },
    nascimento: { fazer: (c) => nascer(c), nome: /^Nascimento · 5 cab\. · .*PASTO A.* · 20\/10\/2026$/ },
    morte: { fazer: (c) => baixa(c, 'Morte', { categoria: BOI, quantidade: 5, causa_morte: 'Doença' }), nome: /^Morte · 5 cab\./ },
    abate: { fazer: (c) => baixa(c, 'Abate', { categoria: BOI, quantidade: 4, destino: 'Consumo Próprio' }), nome: /^Abate · 4 cab\./ },
    pesagem: { fazer: (c) => manejo(c, 'Pesagem', [{ lote_id: c.boi.id, peso_medio_kg: 455.3217 }]), nome: /^Pesagem · PASTO A.* · 20\/10\/2026$/ },
    'mudança de categoria': { fazer: (c) => manejo(c, 'Mudança de Categoria', [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 5 }]), nome: /^Mudança de Categoria · 5 cab\./ },
    identificador: {
      fazer: (c) => req('POST', '/rebanho/comandos/identificador', c.tok, { operation_id: op(), empresa_id: c.empresa.id, posicao_id: c.boi.id, quantidade: 20, data_movimentacao: '2026-10-25', identificador: { nome: 'TERMINACAO', sigla: 'TERM', cor: '#3b82f6' } }),
      nome: /^Identificador · 20 cab\./,
    },
    'atribuição de lote': {
      fazer: (c) => req('POST', '/rebanho/comandos/lote-operacional', c.tok, { operation_id: op(), empresa_id: c.empresa.id, escopo: 'pasto', area_id: c.A.id, lote_origem_id: null, novo_nome: 'LOTE 20', modo_categorias: 'selecionadas', categorias_selecionadas: [GARROTE], data_movimentacao: '2026-10-25' }),
      nome: /^Atribuição de Lote · 20 cab\. · PASTO A · LOTE 20/,
    },
  };
  for (const [nome, caso] of Object.entries(casos)) {
    test(nome, async () => {
      const c = await cenario();
      const antesDoLancamento = await retrato(c);
      const mov = (await ok(caso.fazer(c))).movimentacao;
      const lancado = await retrato(c);
      assert.notDeepEqual(lancado, antesDoLancamento);

      await ok(excluir(c, mov.id), 200);
      const excluido = await retrato(c);
      assert.deepEqual(excluido.PosicaoRebanho, antesDoLancamento.PosicaoRebanho, 'o saldo voltou');
      assert.equal(excluido.MovimentacaoMapa.length, 0);
      const item = await itemDe(c, mov.id);
      assert.match(item.nome, caso.nome);
      assert.deepEqual([item.tipo, item.empresa_id, item.como_volta, item.pode_restaurar], ['MovimentacaoMapa', c.empresa.id, 'volta_igual', true]);
      await verificar(c);

      const r = await ok(restaurar(item.id, c.tok), 200);
      assert.deepEqual([r.item.situacao, r.item.restaurado_como_id, r.avisos, r.repetido], ['RESTAURADO', null, [], false]);
      assert.deepEqual(await retrato(c), lancado, 'linha a linha');
      await verificar(c);

      // Repetir não duplica.
      assert.equal((await ok(restaurar(item.id, c.tok), 200)).repetido, true);
      assert.deepEqual(await retrato(c), lancado);
      assert.deepEqual(await naLixeira(c, mov.id), []);
      assert.equal((await naLixeira(c, mov.id, 'restaurados')).length, 1);
      const { dados } = await prisma().itemLixeira.findUnique({ where: { id: item.id } });
      assert.equal(dados, null, 'a cópia sai do item restaurado');

      // Pode ser excluído e restaurado de novo.
      await ok(excluir(c, mov.id), 200);
      assert.deepEqual((await retrato(c)).PosicaoRebanho, antesDoLancamento.PosicaoRebanho);
      await ok(restaurar((await itemDe(c, mov.id)).id, c.tok), 200);
      assert.deepEqual(await retrato(c), lancado);
      await verificar(c);
    });
  }

  test('o recibo volta a valer: reenviar o lançamento devolve o mesmo movimento, sem lançar outro', async () => {
    const c = await cenario();
    const chave = op();
    const mov = (await ok(transferir(c, c.boi, 7, c.B, '2026-10-10', chave))).movimentacao;
    await ok(excluir(c, mov.id), 200);
    await recusado(transferir(c, c.boi, 7, c.B, '2026-10-10', chave), 409, 'IDEMPOTENCY_EFEITO_EXCLUIDO');
    await ok(restaurar((await itemDe(c, mov.id)).id, c.tok), 200);
    const de_novo = await ok(transferir(c, c.boi, 7, c.B, '2026-10-10', chave));
    assert.deepEqual([de_novo.replay, de_novo.movimentacao.id], [true, mov.id]);
    assert.equal(await cabecas(c, c.B), 7);
  });

  test('nascimento: a origem dos filhotes sai e volta com ele', async () => {
    const c = await cenario();
    const mov = (await ok(nascer(c))).movimentacao;
    const origem = () => prisma().entradaAnimais.findFirst({ where: { cliente_id: c.cli, tipo: 'NASCIMENTO' } });
    await ok(excluir(c, mov.id), 200);
    assert.ok((await origem()).excluido_em);
    await ok(restaurar((await itemDe(c, mov.id)).id, c.tok), 200);
    assert.deepEqual([(await origem()).excluido_em, (await origem()).excluido_por_usuario_id], [null, null]);
    await verificar(c);
  });

  test('o que foi lançado depois da exclusão e não depende dele não impede: entra no meio da linha do tempo', async () => {
    const c = await cenario();
    const mov = (await ok(transferir(c, c.boi, 7, c.B))).movimentacao;
    await ok(excluir(c, mov.id), 200);
    await ok(transferir(c, c.boi, 5, c.C, '2026-10-15'));
    await ok(baixa(c, 'Morte', { categoria: BOI, quantidade: 1, causa_morte: 'Doença' }, '2026-10-16'));
    await ok(restaurar((await itemDe(c, mov.id)).id, c.tok), 200);
    assert.deepEqual([await cabecas(c, c.A), await cabecas(c, c.B), await cabecas(c, c.C)], [57, 7, 5]);
    await verificar(c);
  });

  test('duas movimentações em cadeia: a segunda pede a primeira; na ordem certa, as duas voltam iguais', async () => {
    const c = await cenario();
    const t1 = (await ok(transferir(c, c.boi, 7, c.B, '2026-10-10'))).movimentacao;
    const t2 = (await ok(transferir(c, await grupo(c, c.B), 4, c.C, '2026-10-12'))).movimentacao;
    const lancado = await retrato(c);
    await ok(excluir(c, t2.id), 200);
    await ok(excluir(c, t1.id), 200);
    const [i1, i2] = [await itemDe(c, t1.id), await itemDe(c, t2.id)];
    const e = await exigirNadaMuda(c, i2.id, () => recusado(restaurar(i2.id, c.tok), 409, 'LIXEIRA_RESTAURE_ANTES', /Restaure antes: "Transferência de Área · 7 cab\./));
    assert.deepEqual(e.details, { item_id: i1.id, entidade: 'MovimentacaoMapa' });
    await ok(restaurar(i1.id, c.tok), 200);
    await ok(restaurar(i2.id, c.tok), 200);
    assert.deepEqual(await retrato(c), lancado);
    await verificar(c);
  });

  test('duas transferências para o mesmo pasto, restauradas na ordem contrária: o grupo é um só, com o mesmo id', async () => {
    const c = await cenario();
    const t1 = (await ok(transferir(c, c.boi, 7, c.B, '2026-10-10'))).movimentacao;
    const t2 = (await ok(transferir(c, c.boi, 2, c.B, '2026-10-12'))).movimentacao;
    const lancado = await retrato(c);
    await ok(excluir(c, t2.id), 200);
    await ok(excluir(c, t1.id), 200);
    await ok(restaurar((await itemDe(c, t2.id)).id, c.tok), 200);
    assert.equal(await cabecas(c, c.B), 2);
    await verificar(c);
    await ok(restaurar((await itemDe(c, t1.id)).id, c.tok), 200);
    assert.deepEqual(await retrato(c), lancado);
    await verificar(c);
  });
});

// ═══ O que impede ══════════════════════════════════════════════════════════

describe('o que mudou depois impede a volta: 409 claro, nada gravado, item na lixeira', () => {
  const recusar = async (c, movId, codigo, trecho) => {
    const item = await itemDe(c, movId);
    const r = await exigirNadaMuda(c, item.id, () => recusado(restaurar(item.id, c.tok), 409, codigo, trecho));
    assert.equal((await itemDe(c, movId)).pode_restaurar, true);
    await verificar(c);
    return r;
  };

  test('os animais já saíram por outro lançamento: o saldo ficaria negativo', async () => {
    const c = await cenario();
    const mov = (await ok(transferir(c, c.boi, 60, c.B))).movimentacao;
    await ok(excluir(c, mov.id), 200);
    await ok(baixa(c, 'Abate', { categoria: BOI, quantidade: 20, destino: 'Consumo Próprio' }, '2026-10-15'));
    const r = await recusar(c, mov.id, 'LIXEIRA_SEM_VOLTA', /^Não dá para restaurar: em 15\/10\/2026 o grupo "PASTO A · Boi 25 a 36 meses" ficaria com -10 cabeças/);
    assert.equal(r.details.saldo_resultante, -10);
  });

  test('o grupo do destino foi recriado por outro lançamento', async () => {
    const c = await cenario();
    const mov = (await ok(transferir(c, c.boi, 7, c.B))).movimentacao;
    await ok(excluir(c, mov.id), 200);
    const outro = (await ok(transferir(c, c.boi, 7, c.B, '2026-10-11'))).movimentacao;
    await recusar(c, mov.id, 'LIXEIRA_SEM_VOLTA', /outro lançamento já pôs animais no grupo "PASTO B/);
    await ok(excluir(c, outro.id), 200);
    await ok(restaurar((await itemDe(c, mov.id)).id, c.tok), 200);
    await verificar(c);
  });

  test('o peso de um lançamento posterior foi calculado sem a pesagem', async () => {
    const c = await cenario();
    const mov = (await ok(manejo(c, 'Pesagem', [{ lote_id: c.boi.id, peso_medio_kg: 455 }], '2026-10-08'))).movimentacao;
    await ok(excluir(c, mov.id), 200);
    await ok(transferir(c, c.boi, 5, c.B, '2026-10-10'));
    await recusar(c, mov.id, 'LIXEIRA_SEM_VOLTA', /o peso médio de outro lançamento \(transferência de 10\/10\/2026\) foi calculado sem este/);
  });

  test('o rebanho mudou antes da data dele: o peso guardado não vale mais', async () => {
    const c = await cenario();
    const mov = (await ok(transferir(c, c.boi, 7, c.B))).movimentacao;
    await ok(excluir(c, mov.id), 200);
    await ok(manejo(c, 'Pesagem', [{ lote_id: c.boi.id, peso_medio_kg: 455 }], '2026-10-08'));
    await recusar(c, mov.id, 'LIXEIRA_SEM_VOLTA', /o rebanho mudou antes da data deste lançamento/);
  });

  test('nascimento sem as matrizes na data; pesagem de grupo que não tem mais animais', async () => {
    const c = await cenario();
    const nasc = (await ok(nascer(c))).movimentacao;
    const pes = (await ok(manejo(c, 'Pesagem', [{ lote_id: (await grupo(c, c.A, GARROTE)).id, peso_medio_kg: 310 }]))).movimentacao;
    await ok(excluir(c, nasc.id), 200);
    await ok(excluir(c, pes.id), 200);
    await ok(transferir(c, await grupo(c, c.A, VACA), 10, c.B, '2026-10-12'));
    await ok(transferir(c, await grupo(c, c.A, GARROTE), 20, c.B, '2026-10-12'));
    await recusar(c, nasc.id, 'LIXEIRA_SEM_VOLTA', /em 20\/10\/2026 não há mais animais de matriz no pasto/);
    await recusar(c, pes.id, 'LIXEIRA_SEM_VOLTA', /em 20\/10\/2026 não há mais animais no grupo/);
  });

  test('a entrada de onde vieram as cabeças também está na lixeira: pede para restaurá-la antes', async () => {
    const c = await base();
    c.lote = await entrada(c);
    c.boi = await grupo(c, c.A);
    const mov = (await ok(transferir(c, c.boi, 7, c.B))).movimentacao;
    const lancado = await retrato(c);
    await ok(excluir(c, mov.id), 200);
    assert.equal((await excluirEntrada(c, c.lote.id)).statusCode, 204);
    const r = await recusar(c, mov.id, 'LIXEIRA_RESTAURE_ANTES', /Restaure antes: "Compra/);
    assert.equal(r.details.entidade, 'Lote');
    await ok(restaurar(r.details.item_id, c.tok), 200);
    await ok(restaurar((await itemDe(c, mov.id)).id, c.tok), 200);
    assert.deepEqual(await retrato(c), lancado);
    await verificar(c);
  });

  test('o nascimento de onde vieram as cabeças também está na lixeira', async () => {
    const c = await cenario();
    const nasc = (await ok(manejo(c, 'Nascimento', [{ sexo: 'Macho', categoria_mae: VACA, quantidade: 3, peso_medio_kg: 35 }]))).movimentacao;
    const bezerros = await prisma().posicaoRebanho.findUnique({ where: { id: nasc.linhas[0].posicao_id } });
    const t = (await ok(transferir(c, bezerros, 2, c.B, '2026-10-25'))).movimentacao;
    await ok(excluir(c, t.id), 200);
    await ok(excluir(c, nasc.id), 200);
    const r = await recusar(c, t.id, 'LIXEIRA_RESTAURE_ANTES', /Restaure antes: "Nascimento · 3 cab\./);
    await ok(restaurar(r.details.item_id, c.tok), 200);
    await ok(restaurar((await itemDe(c, t.id)).id, c.tok), 200);
    await verificar(c);
  });

  test('pasto inativo que receberia os animais; categoria de manejo do grupo que não existe mais', async () => {
    const c = await cenario();
    const curva = await criarCurvaGanhoDeTeste(prisma(), { clienteId: c.cli, empresaId: c.empresa.id });
    const cm = await ok(req('POST', '/categorias-manejo', c.tok, { empresa_id: c.empresa.id, nome: 'BOI GORDO', sexo: 'Macho', idade_minima_meses: 25, idade_maxima_meses: 36, curva_ganho_id: curva.id }));
    const muda = (await ok(manejo(c, 'Mudança de Categoria', [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 5, categoria_manejo_id_novo: cm.id }]))).movimentacao;
    const mov = (await ok(transferir(c, c.boi, 7, c.B))).movimentacao;
    await ok(excluir(c, mov.id), 200);
    await ok(excluir(c, muda.id), 200);
    await prisma().areaPastagem.update({ where: { id: c.B.id }, data: { ativo: false } });
    await recusar(c, mov.id, 'LIXEIRA_SEM_VOLTA', /o pasto "PASTO B" está inativo/);
    assert.equal((await req('DELETE', `/categorias-manejo/${cm.id}`, c.tok)).statusCode, 204);
    const r = await recusar(c, muda.id, 'LIXEIRA_RESTAURE_ANTES', /Restaure antes: categoria de manejo "BOI GORDO"/);
    await ok(restaurar(r.details.item_id, c.tok), 200);
    await ok(restaurar((await itemDe(c, muda.id)).id, c.tok), 200);
    await verificar(c);
  });

  test('falha no meio da volta: nada fica gravado', async () => {
    const c = await cenario();
    const mov = (await ok(transferir(c, c.boi, 7, c.B))).movimentacao;
    await ok(excluir(c, mov.id), 200);
    const item = await itemDe(c, mov.id);
    definirFalhaInjetadaLedger('restauracao_apos_gravar');
    const r = await exigirNadaMuda(c, item.id, () => restaurar(item.id, c.tok));
    assert.equal(r.statusCode, 500);
    definirFalhaInjetadaLedger(null);
    await ok(restaurar(item.id, c.tok), 200);
    await verificar(c);
  });
});

// ═══ Entrada de animais ════════════════════════════════════════════════════

describe('entrada de animais', () => {
  const semCorpo = async (r) => assert.equal((await r).statusCode, 204, (await r).body);

  test('volta com o mesmo id, número, animais, peso e anexo; dá para excluir e restaurar de novo', async () => {
    const c = await base();
    await entrada(c, { qtd: 5, data: '2026-09-20', peso: 351.77 });
    const lote = await ok(req('POST', '/lotes', c.tok, {
      empresa_id: c.empresa.id, setor_id: c.setor.id, area_destino_id: c.A.id, data_entrada: '2026-10-01', tipo: 'Compra', cidade_origem: 'Cuiabá', estado_origem: 'MT',
      linhas: [{ categoria: BOI, sexo: 'Macho', cabecas: 10, peso_medio_kg: 400.1234 }, { categoria: GARROTE, sexo: 'Macho', cabecas: 4, peso_medio_kg: 288.9 }],
    }));
    const anexo = await prisma().registroAnexo.create({
      data: { cliente_id: c.cli, entidade: 'Lote', entidade_id: lote.id, nome_original: 'gta.pdf', storage_key: `k-${lote.id}`, mime_type: 'application/pdf', tamanho_bytes: 10, criado_por: c.adm.usuario.id },
    });
    const lancado = await retrato(c);
    await semCorpo(excluirEntrada(c, lote.id));
    assert.deepEqual([await cabecas(c, c.A), await cabecas(c, c.A, GARROTE)], [5, 0]);
    const item = await itemDe(c, lote.id);
    assert.equal(item.nome, `Compra · Cuiabá/MT · 01/10/2026 · Nº ${lote.numero_entrada} · 14 cab.`);
    assert.deepEqual([item.tipo, item.empresa_id], ['Lote', c.empresa.id]);
    await semCorpo(excluirEntrada(c, lote.id)); // repetir a exclusão não cria outro item
    await itemDe(c, lote.id);

    const r = await ok(restaurar(item.id, c.tok), 200);
    assert.deepEqual([r.item.restaurado_como_id, r.avisos], [null, []]);
    assert.deepEqual(await retrato(c), lancado, 'linha a linha');
    assert.equal((await prisma().registroAnexo.findUnique({ where: { id: anexo.id } })).entidade_id, lote.id);
    assert.ok((await ok(req('GET', '/lotes', c.tok), 200)).some((l) => l.id === lote.id));
    assert.equal((await ok(restaurar(item.id, c.tok), 200)).repetido, true);
    assert.deepEqual(await retrato(c), lancado);
    await verificar(c);

    await semCorpo(excluirEntrada(c, lote.id));
    await ok(restaurar((await itemDe(c, lote.id)).id, c.tok), 200);
    assert.deepEqual(await retrato(c), lancado);
    await verificar(c);
  });

  test('restaurada, a entrada pode ser corrigida e usada pelos manejos', async () => {
    const c = await base();
    const lote = await entrada(c);
    await semCorpo(excluirEntrada(c, lote.id));
    await ok(restaurar((await itemDe(c, lote.id)).id, c.tok), 200);
    const e = await ok(req('GET', `/lotes/${lote.id}/elegibilidade-correcao-entrada`, c.tok), 200);
    assert.equal(e.elegivel, true, JSON.stringify(e));
    await ok(transferir(c, await posicaoDaEntrada(c.cli, lote.id, c.A.id), 4, c.B));
    assert.deepEqual([await cabecas(c, c.A), await cabecas(c, c.B)], [6, 4]);
    assert.equal((await excluirEntrada(c, lote.id)).statusCode, 409);
    await verificar(c);
  });

  test('uma compra posterior no mesmo grupo calculou o peso sem ela: 409, nada gravado; excluída a outra, volta', async () => {
    const c = await base();
    const lote = await entrada(c);
    await semCorpo(excluirEntrada(c, lote.id));
    const nova = await entrada(c, { qtd: 6, data: '2026-10-05', peso: 300 });
    const item = await itemDe(c, lote.id);
    await exigirNadaMuda(c, item.id, () => recusado(restaurar(item.id, c.tok), 409, 'LIXEIRA_SEM_VOLTA', /peso médio de outro lançamento \(entrada de animais de 05\/10\/2026\)/));
    await semCorpo(excluirEntrada(c, nova.id));
    await ok(restaurar(item.id, c.tok), 200);
    assert.equal(await cabecas(c, c.A), 10);
    await verificar(c);
  });
});

// ═══ Cocho ═════════════════════════════════════════════════════════════════

describe('o cocho acompanha a volta', () => {
  const comCocho = async () => {
    const c = await base();
    const a = await entrada(c, { qtd: 120, data: '2027-05-01', peso: 330 });
    const d = await entrada(c, { qtd: 60, data: '2027-05-01', peso: 330, area: c.C });
    c.posA = await posicaoDaEntrada(c.cli, a.id, c.A.id);
    c.posD = await posicaoDaEntrada(c.cli, d.id, c.C.id);
    const cocho = await prisma().pontoSuplementacao.create({ data: { cliente_id: c.cli, empresa_id: c.empresa.id, numero_ponto: 'C-1', nome_ponto: 'COCHO 1', categoria_ponto: 'COCHO' } });
    c.cocho = cocho.id;
    c.lancar = () => ok(req('POST', '/suplementacao-eventos/comandos/lancamento-com-lotes', c.tok, {
      operation_id: op(),
      evento: {
        empresa_id: c.empresa.id, ponto_suplementacao_id: cocho.id, ponto_nome: 'Cocho 1', area_id: c.A.id, area_ids: [c.A.id], data_lancamento: '2027-06-01', produto: 'Proteinado',
        quantidade_total_kg: 420, dias_periodo: null, consumo_diario_grupo_kg: null, total_cabecas_afetadas: 120, base_consumo: 'G_CAB_DIA', consumo_esperado_g_cab_dia: 300, sobra_kg: 0,
      },
      lotes: [{
        empresa_id: c.empresa.id, posicao_id: c.posA.id, lote_id: null, lote_nome: c.posA.nome, data_lancamento: '2027-06-01', percentual_consumo_lote: 1, fator_consumo: 1, cabecas_na_area: 120,
        consumo_esperado_pv_lote_kg: 39.6, dias_periodo: null, dias_ativos_periodo: null, animal_dias_periodo: null, consumo_unitario_dia: null, consumo_por_cabeca_dia_kg: null, consumo_total_lote_periodo_kg: null,
      }],
    }));
    return c;
  };
  /** As passagens em vigor (o id da linha do servidor é outro: a de antes foi cancelada) e o resumo do ciclo. */
  const passagens = async (c) => ({
    linhas: (await prisma().suplementacaoLote.findMany({ where: { cliente_id: c.cli } })).filter((l) => l.dados.situacao !== 'cancelado').map((l) => JSON.stringify(l.dados)).sort(),
    ciclo: (await prisma().suplementacaoEvento.findMany({ where: { cliente_id: c.cli } })).map((e) => e.dados),
  });

  test('a passagem aberta pela transferência e a mistura do fator voltam', async () => {
    const c = await comCocho();
    await prisma().posicaoRebanho.update({ where: { id: c.posA.id }, data: { fator_consumo: 0.9 } });
    await prisma().posicaoRebanho.update({ where: { id: c.posD.id }, data: { fator_consumo: 0.6 } });
    await c.lancar();
    const mov = (await ok(transferir(c, c.posD, 60, c.A, '2027-06-04'))).movimentacao;
    const [lancado, cocho] = [await retrato(c), await passagens(c)];
    assert.equal(cocho.linhas.length, 2);
    await ok(excluir(c, mov.id), 200);
    assert.equal((await passagens(c)).linhas.length, 1);
    const r = await ok(restaurar((await itemDe(c, mov.id)).id, c.tok), 200);
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(await retrato(c), lancado, 'com o fator 0,8 da mistura');
    assert.deepEqual(await passagens(c), cocho);
    await verificar(c);
  });

  test('a medição que corrigiu o consumo não é refeita: a volta avisa', async () => {
    const c = await comCocho();
    await c.lancar();
    const mov = (await ok(transferir(c, c.posA, 120, c.B, '2027-06-04'))).movimentacao;
    await ok(req('POST', '/leituras-cocho', c.tok, { empresa_id: c.empresa.id, ponto_suplementacao_id: c.cocho, data_leitura: '2027-06-06', escore: 'ADEQUADO', sobra_estimada_kg: 220 }));
    await ok(excluir(c, mov.id), 200);
    const r = await ok(restaurar((await itemDe(c, mov.id)).id, c.tok), 200);
    assert.equal(r.avisos.length, 1);
    assert.match(r.avisos[0], /estimativa/);
    assert.equal(await cabecas(c, c.B), 120);
    await verificar(c);
  });
});

// ═══ Concorrência ══════════════════════════════════════════════════════════

describe('concorrência', () => {
  test('duas restaurações ao mesmo tempo: uma volta só', async () => {
    const c = await cenario();
    const mov = (await ok(transferir(c, c.boi, 7, c.B))).movimentacao;
    const lancado = await retrato(c);
    await ok(excluir(c, mov.id), 200);
    const item = await itemDe(c, mov.id);
    const rs = await Promise.all([restaurar(item.id, c.tok), restaurar(item.id, c.tok), restaurar(item.id, c.tok)]);
    for (const r of rs) assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(await retrato(c), lancado);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: c.cli, entidade: 'MovimentacaoMapa', acao: 'restaurar' } }), 1);
    await verificar(c);
  });

  test('restauração × lançamento que usa os mesmos animais: só um dos dois cabe, sem saldo negativo', async () => {
    const c = await cenario();
    for (let i = 0; i < 4; i += 1) {
      const mov = (await ok(transferir(c, c.boi, 60, c.B))).movimentacao;
      await ok(excluir(c, mov.id), 200);
      const item = await itemDe(c, mov.id);
      const [r, t] = await Promise.all([restaurar(item.id, c.tok), transferir(c, c.boi, 60, c.C, '2026-10-12')]);
      assert.deepEqual([r.statusCode, t.statusCode].sort(), r.statusCode === 200 ? [200, 409] : [201, 409], `${r.body} ${t.body}`);
      await verificar(c);
      assert.equal(await cabecas(c, c.A), 10);
      await ok(excluir(c, r.statusCode === 200 ? mov.id : t.json().movimentacao.id), 200);
    }
  });

  test('entrada: duas restaurações ao mesmo tempo, com um manejo no mesmo pasto', async () => {
    const c = await cenario();
    const lote = await entrada(c, { qtd: 8, data: '2026-10-02', area: c.B });
    assert.equal((await excluirEntrada(c, lote.id)).statusCode, 204);
    const item = await itemDe(c, lote.id);
    const [r1, r2, t] = await Promise.all([restaurar(item.id, c.tok), restaurar(item.id, c.tok), transferir(c, await grupo(c, c.A, VACA), 3, c.B)]);
    for (const r of [r1, r2]) assert.equal(r.statusCode, 200, r.body);
    assert.equal(t.statusCode, 201, t.body);
    assert.deepEqual([await cabecas(c, c.B), await cabecas(c, c.B, VACA)], [8, 3]);
    await verificar(c);
  });
});

// ═══ Permissão e organização ═══════════════════════════════════════════════

describe('permissão e organização', () => {
  test('movimento: precisa da chave de excluir e da de lançar o tipo; outra organização não encontra', async () => {
    const c = await cenario();
    const mov = (await ok(transferir(c, c.boi, 7, c.B))).movimentacao;
    await ok(excluir(c, mov.id), 200);
    const item = await itemDe(c, mov.id);
    const semNada = await conta(c, doMapa({ mover_lotes: true }));
    const soExcluir = await conta(c, doMapa({ excluir_movimentacoes_lote: true }));
    const outroTipo = await conta(c, doMapa({ excluir_movimentacoes_lote: true, registrar_morte: true }));
    const asDuas = await conta(c, doMapa({ excluir_movimentacoes_lote: true, mover_lotes: true }));
    await exigirNadaMuda(c, item.id, async () => {
      for (const t of [semNada, soExcluir, outroTipo]) await recusado(restaurar(item.id, t), 403, 'ACAO_NAO_PERMITIDA');
    });
    const outra = await base();
    await recusado(restaurar(item.id, outra.tok), 404, 'LIXEIRA_ITEM_NOT_FOUND');
    assert.equal((await ok(req('GET', '/lixeira', outra.tok), 200)).itens.length, 0);
    await ok(restaurar(item.id, asDuas), 200);
    await verificar(c);
  });

  test('entrada: precisa excluir e criar no cadastro de lotes', async () => {
    const c = await base();
    const lote = await entrada(c);
    assert.equal((await excluirEntrada(c, lote.id)).statusCode, 204);
    const item = await itemDe(c, lote.id);
    const soExcluir = await conta(c, dosLotes({ excluir: true }));
    const asDuas = await conta(c, dosLotes({ excluir: true, novo: true }));
    await exigirNadaMuda(c, item.id, () => recusado(restaurar(item.id, soExcluir), 403, 'ACAO_NAO_PERMITIDA'));
    await recusado(restaurar(item.id, (await base()).tok), 404, 'LIXEIRA_ITEM_NOT_FOUND');
    await ok(restaurar(item.id, asDuas), 200);
    await verificar(c);
  });
});

test('o ensaio (elegibilidade), a exclusão recusada e o cancelamento não põem nada na lixeira', async () => {
  const c = await cenario();
  const mov = (await ok(transferir(c, c.boi, 7, c.B))).movimentacao;
  await ok(req('GET', `/movimentacoes-mapa/${mov.id}/elegibilidade-exclusao`, c.tok), 200);
  const morte = (await ok(baixa(c, 'Morte', { categoria: BOI, quantidade: 1, causa_morte: 'Doença' }))).movimentacao;
  assert.equal((await excluir(c, mov.id)).statusCode, 409);
  await ok(req('POST', `/movimentacoes-mapa/${morte.id}/cancelamento`, c.tok, { operation_id: op(), motivo: 'engano' }), 200);
  assert.equal(await prisma().itemLixeira.count({ where: { cliente_id: c.cli } }), 0);
});
