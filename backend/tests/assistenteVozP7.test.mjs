/**
 * MAK IA P7 (D-PROD-630) — voz e áudio curto pela OpenAI, só com cliente falso (nenhuma chamada paga).
 */
import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { montarTenant } from './gestaoP3Cenario.mjs';
import { definirFabricaClienteOpenAI } from '../src/modules/assistente/provedores/openaiResponses.js';
import { provedorDeVoz, transcricaoLigada, MAX_AUDIO_BYTES } from '../src/modules/assistente/assistenteVozOpenAI.js';
import { usoRecente } from '../src/modules/assistente/assistenteCusto.js';
import { getPrismaClient } from '../src/database/prismaClient.js';

const AMBIENTE = ['MAK_IA_OPENAI_PILOTO', 'MAK_IA_VOZ_PROVEDOR', 'MAK_IA_OPENAI_ENABLED', 'MAK_IA_TRANSCRICAO', 'GOOGLE_TTS_API_KEY', 'OPENAI_API_KEY', 'MAK_IA_VOZ_OPENAI', 'ASSISTENTE_TETO_30D_CLIENTE_USD', 'ASSISTENTE_PERGUNTAS_DIA_USUARIO'];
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
  definirFabricaClienteOpenAI(null);
  restaurar();
  await app.close();
  await encerrar();
});
afterEach(() => {
  definirFabricaClienteOpenAI(null);
  restaurar();
});

const MP3 = Buffer.from('ID3 fala falsa');
const falso = (registro, opcoes = {}) => () => ({
  audio: {
    speech: {
      create: async (p) => {
        registro.push({ fala: p });
        if (opcoes.erroFala) throw opcoes.erroFala;
        return { arrayBuffer: async () => MP3.buffer.slice(MP3.byteOffset, MP3.byteOffset + MP3.length) };
      },
    },
    transcriptions: {
      create: async (p) => {
        registro.push({ transcricao: { model: p.model, language: p.language, nome: p.file?.name, tamanho: p.file?.size } });
        if (opcoes.erroTranscricao) throw opcoes.erroTranscricao;
        return { text: '  quantas cabeças tem no pasto 3  ' };
      },
    },
  },
});

const ligarOpenAI = () => {
  process.env.MAK_IA_OPENAI_ENABLED = 'true';
  process.env.MAK_IA_VOZ_PROVEDOR = 'openai';
  delete process.env.GOOGLE_TTS_API_KEY;
};
const voz = (x, texto = 'O pasto 3 tem 120 cabeças.') =>
  app.inject({ method: 'POST', url: '/assistente/voz', headers: { authorization: `Bearer ${x.token}` }, payload: { texto, empresa_id: x.e1.id } });
const transcrever = (x, payload) =>
  app.inject({ method: 'POST', url: '/assistente/transcrever', headers: { authorization: `Bearer ${x.token}` }, payload: { empresa_id: x.e1.id, ...payload } });
const AUDIO = Buffer.from('webm falso de dois segundos').toString('base64');

describe('MAK IA P7 — voz pela OpenAI e transcrição avulsa (D-PROD-630)', () => {
  test('escolha do provedor: padrão google; openai só com a OpenAI ligada; aparelho desliga', () => {
    delete process.env.MAK_IA_VOZ_PROVEDOR;
    delete process.env.MAK_IA_OPENAI_ENABLED;
    assert.equal(provedorDeVoz(), 'google');
    process.env.MAK_IA_VOZ_PROVEDOR = 'openai';
    assert.equal(provedorDeVoz(), 'aparelho', 'sem a OpenAI ligada, cai para a voz do aparelho');
    process.env.MAK_IA_OPENAI_ENABLED = 'true';
    assert.equal(provedorDeVoz(), 'openai');
    process.env.MAK_IA_VOZ_PROVEDOR = 'aparelho';
    assert.equal(provedorDeVoz(), 'aparelho');
    delete process.env.MAK_IA_TRANSCRICAO;
    assert.equal(transcricaoLigada(), false);
  });

  test('D-PROD-635: com piloto, só as pessoas da lista ouvem a voz da OpenAI', () => {
    ligarOpenAI();
    process.env.MAK_IA_OPENAI_PILOTO = 'u-piloto';
    assert.equal(provedorDeVoz('u-piloto'), 'openai');
    assert.equal(provedorDeVoz('u-outro'), 'aparelho');
    delete process.env.MAK_IA_OPENAI_PILOTO;
    assert.equal(provedorDeVoz('u-outro'), 'openai');
  });

  test('fala pela OpenAI sem GOOGLE_TTS_API_KEY: mesmo formato MP3 base64, uma chamada, custo anotado', async () => {
    const x = await montarTenant(app);
    ligarOpenAI();
    const registro = [];
    definirFabricaClienteOpenAI(falso(registro));
    const r = await voz(x);
    assert.equal(r.statusCode, 200, r.body);
    const corpo = r.json();
    assert.equal(corpo.tipo, 'audio/mpeg');
    assert.equal(Buffer.from(corpo.audio, 'base64').toString(), MP3.toString());
    assert.equal(corpo.voz, 'openai/sage');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(registro.length, 1, 'um provedor só, uma chamada');
    assert.equal(registro[0].fala.model, 'gpt-4o-mini-tts');
    assert.equal(registro[0].fala.response_format, 'mp3');
    const linhas = await getPrismaClient().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'AssistenteUso' } });
    const deVoz = linhas.filter((l) => /** @type {any} */ (l.dados_novos)?.desfecho === 'voz');
    assert.equal(deVoz.length, 1);
    const dados = /** @type {any} */ (deVoz[0].dados_novos);
    assert.ok(dados.custo_usd > 0);
    assert.equal(dados.provedor, 'openai');
    assert.ok(!JSON.stringify(dados).includes('cabeças'), 'o texto falado não vai para o banco');
  });

  test('voz OpenAI escolhida pela variável; valor fora da lista volta à padrão', async () => {
    const x = await montarTenant(app);
    ligarOpenAI();
    const registro = [];
    definirFabricaClienteOpenAI(falso(registro));
    process.env.MAK_IA_VOZ_OPENAI = 'coral';
    assert.equal((await voz(x)).json().voz, 'openai/coral');
    process.env.MAK_IA_VOZ_OPENAI = 'invalida';
    assert.equal((await voz(x, 'outra frase')).json().voz, 'openai/sage');
  });

  test('aparelho e OpenAI desligada respondem 503 ASSISTENTE_VOZ_NAO_CONFIGURADA sem chamar ninguém', async () => {
    const x = await montarTenant(app);
    const registro = [];
    definirFabricaClienteOpenAI(falso(registro));
    process.env.MAK_IA_VOZ_PROVEDOR = 'aparelho';
    let r = await voz(x);
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().code ?? r.json().error?.code, 'ASSISTENTE_VOZ_NAO_CONFIGURADA');
    process.env.MAK_IA_VOZ_PROVEDOR = 'openai';
    delete process.env.MAK_IA_OPENAI_ENABLED;
    r = await voz(x);
    assert.equal(r.statusCode, 503);
    assert.equal(registro.length, 0);
  });

  test('falha da OpenAI vira 503 (cliente fala com a voz do aparelho); chave recusada = não configurada', async () => {
    const x = await montarTenant(app);
    ligarOpenAI();
    definirFabricaClienteOpenAI(falso([], { erroFala: Object.assign(new Error('caiu'), { status: 500 }) }));
    let r = await voz(x);
    assert.equal(r.statusCode, 503);
    assert.match(r.body, /ASSISTENTE_VOZ_INDISPONIVEL/);
    definirFabricaClienteOpenAI(falso([], { erroFala: Object.assign(new Error('chave'), { status: 401 }) }));
    r = await voz(x);
    assert.match(r.body, /ASSISTENTE_VOZ_NAO_CONFIGURADA/);
  });

  test('teto de gasto: voz recusada antes da chamada paga', async () => {
    const x = await montarTenant(app);
    ligarOpenAI();
    const registro = [];
    definirFabricaClienteOpenAI(falso(registro));
    process.env.ASSISTENTE_TETO_30D_CLIENTE_USD = '0.0000001';
    assert.equal((await voz(x)).statusCode, 200, 'primeira passa (nada gasto ainda)');
    const r = await voz(x, 'segunda frase');
    assert.match(r.body, /ASSISTENTE_TETO_MENSAL/);
    assert.equal(registro.length, 1, 'a segunda não chamou a OpenAI');
  });

  test('transcrição desligada por padrão: 503 ASSISTENTE_TRANSCRICAO_DESLIGADA', async () => {
    const x = await montarTenant(app);
    const registro = [];
    definirFabricaClienteOpenAI(falso(registro));
    process.env.MAK_IA_OPENAI_ENABLED = 'true';
    const r = await transcrever(x, { audio: AUDIO, tipo: 'audio/webm' });
    assert.equal(r.statusCode, 503);
    assert.match(r.body, /ASSISTENTE_TRANSCRICAO_DESLIGADA/);
    assert.equal(registro.length, 0);
  });

  test('transcrição ligada devolve só o texto, em português; custo anotado sem contar como pergunta', async () => {
    const x = await montarTenant(app);
    process.env.MAK_IA_OPENAI_ENABLED = 'true';
    process.env.MAK_IA_TRANSCRICAO = 'openai';
    const registro = [];
    definirFabricaClienteOpenAI(falso(registro));
    const r = await transcrever(x, { audio: AUDIO, tipo: 'audio/webm;codecs=opus' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { texto: 'quantas cabeças tem no pasto 3' });
    assert.equal(registro[0].transcricao.model, 'gpt-4o-mini-transcribe');
    assert.equal(registro[0].transcricao.language, 'pt');
    assert.equal(registro[0].transcricao.nome, 'audio.webm');
    const uso = await usoRecente({ clienteId: x.c, usuarioId: x.admId });
    assert.equal(uso.perguntas_24h, 0, 'voz e transcrição não contam como pergunta');
  });

  test('transcrição recusa tipo estranho e áudio grande antes de chamar', async () => {
    const x = await montarTenant(app);
    process.env.MAK_IA_OPENAI_ENABLED = 'true';
    process.env.MAK_IA_TRANSCRICAO = 'openai';
    const registro = [];
    definirFabricaClienteOpenAI(falso(registro));
    assert.equal((await transcrever(x, { audio: AUDIO, tipo: 'video/mp4' })).statusCode, 400);
    const grande = Buffer.alloc(MAX_AUDIO_BYTES + 10, 1).toString('base64');
    assert.ok([400, 413].includes((await transcrever(x, { audio: grande, tipo: 'audio/webm' })).statusCode));
    assert.equal(registro.length, 0);
  });

  test('sem login: 401', async () => {
    const r = await app.inject({ method: 'POST', url: '/assistente/transcrever', payload: { audio: AUDIO, tipo: 'audio/webm' } });
    assert.equal(r.statusCode, 401);
  });
});
