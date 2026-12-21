/**
 * MAK IA P8 (D-PROD-631) — conversa ao vivo em piloto restrito. Só fetch falso (nenhuma chamada paga).
 * Cobre: desligado, bloqueio, fora do piloto (permissão negada), SDP inválido, empresa de outro tenant, sessão sem
 * ferramentas, reconexão e troca de empresa, sessões simultâneas, encerramento pela pessoa e pelo servidor (prazo e
 * bloqueio com hangup remoto), falha na negociação, teto de gasto, nada de SDP no banco.
 */
import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { montarTenant } from './gestaoP3Cenario.mjs';
import { definirBuscaRealtime, encerrarSessoesVencidas, sessoesAbertas, ACOES_REALTIME, ENTIDADE_REALTIME } from '../src/modules/assistente/assistenteRealtime.js';
import { usoRecente } from '../src/modules/assistente/assistenteCusto.js';
import { getPrismaClient } from '../src/database/prismaClient.js';

const SEGREDO = 'r'.repeat(40);
const AMBIENTE = ['MAK_IA_REALTIME_PARADA_SEG', 'MAK_IA_REALTIME_ENABLED', 'MAK_IA_OPENAI_ENABLED', 'MAK_IA_REALTIME_BLOQUEADO', 'MAK_IA_REALTIME_PILOTO', 'MAK_IA_REALTIME_MAX_CLIENTE', 'MAK_IA_REALTIME_MAX_MIN', 'MAK_IA_REALTIME_MODELO', 'ASSISTENTE_TETO_30D_CLIENTE_USD', 'AUTOMACOES_SEGREDO'];
const salvo = Object.fromEntries(AMBIENTE.map((k) => [k, process.env[k]]));
const restaurar = () => {
  for (const k of AMBIENTE) {
    if (salvo[k] === undefined) delete process.env[k];
    else process.env[k] = salvo[k];
  }
};

/** @type {import('fastify').FastifyInstance} */
let app;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
});
after(async () => {
  definirBuscaRealtime(null);
  restaurar();
  await app.close();
  await encerrar();
});
afterEach(() => {
  definirBuscaRealtime(null);
  restaurar();
});

const OFERTA = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n';
const RESPOSTA = 'v=0\r\no=- 9 9 IN IP4 0.0.0.0\r\ns=openai\r\nm=audio 3478 UDP/TLS/RTP/SAVPF 111\r\n';

let contador = 0;
const falso = (registro, opcoes = {}) => async (url, init) => {
  const u = String(url);
  if (u.endsWith('/realtime/calls')) {
    const sessao = JSON.parse(String(init.body.get('session')));
    registro.push({ tipo: 'criar', sessao, sdp: String(init.body.get('sdp')), auth: init.headers.authorization });
    if (opcoes.statusCriar) return new Response('erro', { status: opcoes.statusCriar });
    contador += 1;
    return new Response(RESPOSTA, { status: 201, headers: { location: `/v1/realtime/calls/rtc_teste${contador}` } });
  }
  const m = /calls\/([^/]+)\/hangup$/.exec(u);
  if (m) {
    registro.push({ tipo: 'hangup', call: m[1] });
    return new Response(null, { status: 200 });
  }
  throw new Error(`url inesperada ${u}`);
};

const ligar = (x, extra = {}) => {
  process.env.MAK_IA_OPENAI_ENABLED = 'true';
  process.env.MAK_IA_REALTIME_ENABLED = 'true';
  process.env.MAK_IA_REALTIME_PILOTO = x.admLogin;
  Object.assign(process.env, extra);
};
const abrir = (x, payload = {}, token = x.token) =>
  app.inject({ method: 'POST', url: '/assistente/realtime/sessao', headers: { authorization: `Bearer ${token}` }, payload: { empresa_id: x.e1.id, sdp: OFERTA, ...payload } });
const fechar = (x, id, token = x.token) => app.inject({ method: 'POST', url: `/assistente/realtime/sessao/${id}/encerrar`, headers: { authorization: `Bearer ${token}` } });
const fecharComMotivo = (x, id, motivo) =>
  app.inject({ method: 'POST', url: `/assistente/realtime/sessao/${id}/encerrar`, headers: { authorization: `Bearer ${x.token}` }, payload: { motivo } });
const linhas = (x) => getPrismaClient().auditLog.findMany({ where: { cliente_id: x.c, entidade: ENTIDADE_REALTIME }, orderBy: { createdAt: 'asc' } });
const abertasDe = async (x) => sessoesAbertas(await linhas(x), new Date());

describe('MAK IA P8 — conversa ao vivo em piloto restrito (D-PROD-631)', () => {
  test('desligada por padrão e com bloqueio: 503 sem chamar a OpenAI', async () => {
    const x = await montarTenant(app);
    const registro = [];
    definirBuscaRealtime(falso(registro));
    let r = await abrir(x);
    assert.equal(r.statusCode, 503);
    assert.match(r.body, /ASSISTENTE_REALTIME_DESLIGADO/);
    ligar(x, { MAK_IA_REALTIME_BLOQUEADO: 'true' });
    r = await abrir(x);
    assert.equal(r.statusCode, 503);
    process.env.MAK_IA_REALTIME_BLOQUEADO = 'false';
    delete process.env.MAK_IA_OPENAI_ENABLED;
    assert.equal((await abrir(x)).statusCode, 503, 'Realtime sem a OpenAI ligada fica desligado');
    assert.equal(registro.length, 0);
  });

  test('D-PROD-639: estado diz se o botão aparece (só piloto, ligado e com chave), sem chamar a OpenAI', async () => {
    const x = await montarTenant(app);
    const y = await montarTenant(app);
    const registro = [];
    const estado = (t) => app.inject({ method: 'GET', url: '/assistente/realtime/estado', headers: { authorization: `Bearer ${t}` } });
    let r = await estado(x.token);
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().disponivel, false);
    definirBuscaRealtime(falso(registro));
    ligar(x, { MAK_IA_REALTIME_PARADA_SEG: '45' });
    r = await estado(x.token);
    assert.deepEqual(r.json(), { disponivel: true, limite_min: 5, parada_seg: 45 });
    assert.equal((await estado(y.token)).json().disponivel, false);
    assert.equal((await app.inject({ method: 'GET', url: '/assistente/realtime/estado' })).statusCode, 401);
    assert.equal(registro.length, 0);
  });

  test('D-PROD-640: o app diz por que fechou (parada, X…); motivo estranho vira "usuario"', async () => {
    const x = await montarTenant(app);
    const registro = [];
    definirBuscaRealtime(falso(registro));
    ligar(x);
    const a = (await abrir(x)).json();
    assert.equal((await fecharComMotivo(x, a.sessao_id, 'parada')).statusCode, 200);
    const b = (await abrir(x)).json();
    assert.equal((await fecharComMotivo(x, b.sessao_id, '<script>')).statusCode, 200);
    const motivos = (await linhas(x)).filter((l) => l.acao === 'realtime.encerrada').map((l) => /** @type {any} */ (l.dados_novos).motivo);
    assert.ok(motivos.includes('app:parada'));
    assert.ok(motivos.includes('usuario'));
    assert.ok(!motivos.some((m) => String(m).includes('script')));
  });

  test('permissão negada: fora do piloto 403; sem login 401; empresa de outro tenant recusada', async () => {
    const x = await montarTenant(app);
    const y = await montarTenant(app);
    const registro = [];
    definirBuscaRealtime(falso(registro));
    ligar(x);
    let r = await abrir(y, {}, y.token);
    assert.equal(r.statusCode, 403);
    assert.match(r.body, /ASSISTENTE_REALTIME_FORA_DO_PILOTO/);
    r = await app.inject({ method: 'POST', url: '/assistente/realtime/sessao', payload: { empresa_id: x.e1.id, sdp: OFERTA } });
    assert.equal(r.statusCode, 401);
    r = await abrir(x, { empresa_id: y.e1.id });
    assert.ok(r.statusCode >= 400 && r.statusCode < 500, r.body);
    assert.equal(registro.length, 0);
  });

  test('SDP inválido, com vídeo ou sem áudio: 400 antes de chamar', async () => {
    const x = await montarTenant(app);
    const registro = [];
    definirBuscaRealtime(falso(registro));
    ligar(x);
    for (const sdp of ['nao e sdp nenhum', OFERTA.replace('m=audio', 'm=texto'), `${OFERTA}m=video 9 UDP/TLS/RTP/SAVPF 96\r\n`]) {
      assert.equal((await abrir(x, { sdp })).statusCode, 400, sdp);
    }
    assert.equal(registro.length, 0);
  });

  test('abre: devolve SDP e id local, sem cache; sessão sem ferramentas; chave e SDP fora do banco', async () => {
    const x = await montarTenant(app);
    const registro = [];
    definirBuscaRealtime(falso(registro));
    ligar(x);
    const r = await abrir(x);
    assert.equal(r.statusCode, 200, r.body);
    const corpo = r.json();
    assert.equal(corpo.sdp, RESPOSTA);
    assert.match(corpo.sessao_id, /^[0-9a-f-]{36}$/);
    assert.equal(corpo.modelo, 'gpt-realtime-mini');
    assert.equal(corpo.limite_min, 5);
    assert.ok(!('call_id' in corpo), 'o id da chamada da OpenAI não vai ao app');
    assert.equal(r.headers['cache-control'], 'no-store');
    const criar = registro.find((e) => e.tipo === 'criar');
    assert.deepEqual(criar.sessao.tools, []);
    assert.equal(criar.sessao.tool_choice, 'none');
    assert.equal(criar.sessao.type, 'realtime');
    assert.equal(criar.sdp, OFERTA);
    const gravado = JSON.stringify(await getPrismaClient().auditLog.findMany({ where: { cliente_id: x.c } }));
    assert.ok(!gravado.includes('m=audio'), 'SDP não vai para o banco');
    const uso = await usoRecente({ clienteId: x.c, usuarioId: x.admId });
    assert.ok(uso.custo_30d_usd > 0, 'o custo do prazo entra no teto');
    assert.equal(uso.perguntas_24h, 0, 'não conta como pergunta');
  });

  test('reconexão e troca de empresa encerram a sessão anterior (hangup remoto)', async () => {
    const x = await montarTenant(app);
    const registro = [];
    definirBuscaRealtime(falso(registro));
    ligar(x);
    const a = (await abrir(x)).json();
    const b = await abrir(x, { empresa_id: x.e2.id });
    assert.equal(b.statusCode, 200, b.body);
    const abertas = await abertasDe(x);
    assert.equal(abertas.length, 1);
    assert.equal(abertas[0].id, b.json().sessao_id);
    assert.equal(abertas[0].empresa_id, x.e2.id);
    assert.ok(registro.some((e) => e.tipo === 'hangup'), 'a chamada anterior foi desligada');
    assert.notEqual(a.sessao_id, b.json().sessao_id);
  });

  test('sessões simultâneas: limite por conta (429) sem chamar a OpenAI de novo', async () => {
    const x = await montarTenant(app);
    const p = getPrismaClient();
    const outro = await p.usuario.create({ data: { cliente_id: x.c, nome: 'Piloto 2', login: `p2-${x.c}@t.dev`, senha_hash: x.hash, papel_tenant: 'administrador' } });
    const registro = [];
    definirBuscaRealtime(falso(registro));
    ligar(x, { MAK_IA_REALTIME_MAX_CLIENTE: '1' });
    process.env.MAK_IA_REALTIME_PILOTO = `${x.admLogin},${outro.id}`;
    // A sessão do outro usuário, aberta direto no registro.
    await p.auditLog.create({
      data: { cliente_id: x.c, usuario_id: outro.id, acao: ACOES_REALTIME.aberta, entidade: ENTIDADE_REALTIME, entidade_id: '00000000-0000-4000-8000-000000000001', dados_anteriores: null, dados_novos: { empresa_id: x.e1.id, expira_em: new Date(Date.now() + 60_000).toISOString() }, request_id: 't' },
    });
    const r = await abrir(x);
    assert.equal(r.statusCode, 429, r.body);
    assert.match(r.body, /ASSISTENTE_REALTIME_LOTADO/);
    assert.equal(registro.length, 0);
  });

  test('encerrar: só a dona; repetir é seguro; hangup remoto', async () => {
    const x = await montarTenant(app);
    const y = await montarTenant(app);
    const registro = [];
    definirBuscaRealtime(falso(registro));
    ligar(x);
    const s = (await abrir(x)).json();
    assert.equal((await fechar(y, s.sessao_id, y.token)).statusCode, 404);
    const r = await fechar(x, s.sessao_id);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { encerrada: true });
    assert.equal((await fechar(x, s.sessao_id)).statusCode, 200);
    assert.equal((await abertasDe(x)).length, 0);
    assert.equal(registro.filter((e) => e.tipo === 'hangup').length, 1);
  });

  test('corte pelo servidor: vencidas encerradas pelo agendador; bloqueio encerra todas', async () => {
    const x = await montarTenant(app);
    const registro = [];
    definirBuscaRealtime(falso(registro));
    ligar(x);
    await abrir(x);
    await encerrarSessoesVencidas();
    assert.equal((await abertasDe(x)).length, 1, 'dentro do prazo, fica aberta');
    assert.ok((await encerrarSessoesVencidas({ agora: new Date(Date.now() + 6 * 60_000) })).encerradas >= 1, '(outras contas do teste também vencem)');
    assert.equal((await abertasDe(x)).length, 0);

    await abrir(x);
    process.env.MAK_IA_REALTIME_BLOQUEADO = 'true';
    process.env.AUTOMACOES_SEGREDO = SEGREDO;
    const r = await app.inject({ method: 'POST', url: '/automacoes/rodar', headers: { authorization: `Bearer ${SEGREDO}` } });
    assert.equal(r.statusCode, 200, r.body);
    assert.ok(r.json().realtime?.encerradas >= 1, r.body);
    assert.equal((await abertasDe(x)).length, 0);
    assert.ok(registro.filter((e) => e.tipo === 'hangup').length >= 2);
  });

  test('falha na negociação: 503, sessão não fica aberta; chave recusada = desligado', async () => {
    const x = await montarTenant(app);
    ligar(x);
    definirBuscaRealtime(falso([], { statusCriar: 500 }));
    let r = await abrir(x);
    assert.equal(r.statusCode, 503);
    assert.match(r.body, /ASSISTENTE_INDISPONIVEL/);
    definirBuscaRealtime(falso([], { statusCriar: 401 }));
    r = await abrir(x);
    assert.match(r.body, /ASSISTENTE_REALTIME_DESLIGADO/);
    assert.equal((await abertasDe(x)).length, 0);
  });

  test('teto de gasto: segunda sessão recusada antes da chamada paga', async () => {
    const x = await montarTenant(app);
    const registro = [];
    definirBuscaRealtime(falso(registro));
    ligar(x, { ASSISTENTE_TETO_30D_CLIENTE_USD: '0.0001' });
    assert.equal((await abrir(x)).statusCode, 200);
    const r = await abrir(x);
    assert.match(r.body, /ASSISTENTE_TETO_MENSAL/);
    assert.equal(registro.filter((e) => e.tipo === 'criar').length, 1);
  });
});
