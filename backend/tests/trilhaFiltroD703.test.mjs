/**
 * D-PROD-703 — o filtro central da trilha: segredo por palavra, documento mascarado, binário em texto vira resumo; e a
 * IA gravando pelo mesmo serviço, sem mudar o que ela lê de volta. PostgreSQL real descartável, dados sintéticos.
 */
import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { montarTenant } from './gestaoP3Cenario.mjs';
import { sanitizarPayload } from '../src/modules/auditoria/auditService.js';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { CAMPOS_PATCH_PERMITIDOS as CAMPOS_DO_EVENTO } from '../src/modules/suplementacaoEventos/suplementacaoEventoService.js';
import { CAMPOS_PATCH_PERMITIDOS as CAMPOS_DO_LOTE } from '../src/modules/suplementacaoLotes/suplementacaoLoteService.js';
import { CAMPO_FATORES_APRENDIDOS, CAMPOS_EVENTO_FECHAMENTO_PASSAGENS, CAMPOS_LINHA_FECHAMENTO_PASSAGENS } from '../src/modules/suplementacaoEventos/fatorDoGrupoCocho.js';

const REMOVIDO = '[removido]';

describe('filtro da trilha (puro)', () => {
  test('segredo é reconhecido por palavra: camelCase, sublinhado, hífen, espaço e maiúsculas', () => {
    const chaves = [
      'senhaAtual', 'senha_atual', 'Senha-Atual', 'novaSenha', 'senhaHash', 'accessToken', 'refreshToken', 'tokenTroca', 'openaiKey', 'openai_key',
      'clientSecret', 'mfa_segredo_cifrado', 'chave_api', 'chaveApi', 'API_KEY', 'apiKey', 'x-api-key', 'privateKey', 'SENHA', 'hash_da_senha', 'bearerToken',
      // os que já eram barrados continuam
      'senha', 'nova_senha', 'senha_hash', 'access_token', 'api_key', 'apikey', 'token', 'client_secret', 'Authorization', 'cookie', 'credencial', 'passwd',
    ];
    const saida = sanitizarPayload(Object.fromEntries(chaves.map((c) => [c, 'valor-secreto'])));
    assert.deepEqual(Object.entries(saida).filter(([, v]) => v !== REMOVIDO).map(([k]) => k), []);
    assert.equal(sanitizarPayload({ a: [{ b: { senhaAtual: { x: 'valor-secreto' } } }] }).a[0].b.senhaAtual, REMOVIDO);
  });

  test('o fato passa: booleano, vazio e chave que só parece segredo', () => {
    const fato = {
      senha_alterada: true, senha_redefinida: true, troca_senha_pendente: false, token: null, desenhado: 'sim', resenha: 'ok', chave: 'k1', chave_documento: 'NF|1', chave_nfe: '3527',
      conta_apelido: 'Banco da fazenda', natureza_id: 'n1', tokens: 1200, produto: 'Sal', quantidade: 3,
    };
    assert.deepEqual(sanitizarPayload(fato), fato);
  });

  test('CPF, Pix, conta bancária e cartão saem mascarados; o tipo da chave e o vazio passam', () => {
    const s = sanitizarPayload({ cpf: '123.456.789-01', cpf_cnpj: 12345678901, chavePix: 'fulano@exemplo.com', conta_bancaria: { banco: '001', numero: '12345-6', ativa: true }, agencia: '1234', numero_conta: '998877665', numeroCartao: '4111111111111111', tipo_chave_pix: 'CPF', pix: null });
    assert.deepEqual(s, { cpf: '***01', cpf_cnpj: '***01', chavePix: '***om', conta_bancaria: { banco: '***', numero: '***', ativa: true }, agencia: '***', numero_conta: '***65', numeroCartao: '***11', tipo_chave_pix: 'CPF', pix: null });
    assert.doesNotMatch(JSON.stringify(s), /12345678901|123\.456|fulano|998877|4111/);
  });

  test('imagem e áudio em texto viram o resumo com o hash; o resto do texto fica', () => {
    const bytes = Buffer.from('imagem de teste '.repeat(500));
    const b64 = bytes.toString('base64');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const s = sanitizarPayload({ fotos: [`data:image/jpeg;base64,${b64}`], audio: `data:audio/webm;codecs=opus;base64,${b64}`, nota: `veja data:image/png;base64,${b64} aqui`, url: 'https://exemplo.test/a.jpg', texto: 'data: 12/01; base64' });
    assert.deepEqual(s.fotos, [{ removido: 'binario', tipo: 'image/jpeg', bytes: bytes.length, sha256 }]);
    assert.deepEqual(s.audio, { removido: 'binario', tipo: 'audio/webm', bytes: bytes.length, sha256 });
    assert.equal(s.nota, `veja [removido: binario image/png ${bytes.length} bytes sha256 ${sha256}] aqui`);
    assert.equal(s.url, 'https://exemplo.test/a.jpg');
    assert.equal(s.texto, 'data: 12/01; base64');
    const outra = sanitizarPayload({ f: `data:image/jpeg;base64,${Buffer.from('outra').toString('base64')}` });
    assert.notEqual(outra.f.sha256, sha256, 'o hash prova que a imagem mudou');
    assert.deepEqual(sanitizarPayload(s), s, 'passar de novo não muda');
  });

  test('o que o cancelamento do cocho restaura a partir do retrato passa sem mudar', () => {
    const campos = [...new Set([...CAMPOS_DO_EVENTO, ...CAMPOS_DO_LOTE, CAMPO_FATORES_APRENDIDOS, ...CAMPOS_EVENTO_FECHAMENTO_PASSAGENS, ...CAMPOS_LINHA_FECHAMENTO_PASSAGENS, 'custo_unitario_kg', 'sobra_kg'])];
    assert.ok(campos.length > 5);
    const retrato = Object.fromEntries(campos.map((c, i) => [c, i % 2 ? `valor ${i}` : i + 0.5]));
    for (const entidade of ['SuplementacaoEvento', 'SuplementacaoLote']) assert.deepEqual(sanitizarPayload(retrato, entidade), retrato);
  });

  test('ninguém grava na trilha por fora do serviço', () => {
    const raiz = new URL('../src/', import.meta.url);
    const fora = readdirSync(raiz, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.js') && !f.endsWith('auditRepository.js'))
      .filter((f) => /auditLog\.(create|createMany|upsert|update|updateMany|delete|deleteMany)\b/.test(readFileSync(new URL(f, raiz), 'utf8')));
    assert.deepEqual(fora, []);
  });
});

describe('a IA grava pelo mesmo serviço', () => {
  const AMBIENTE = ['MAK_IA_COTACOES_ENABLED', 'MAK_IA_CANAIS', 'MAK_IA_CONECTORES_ENABLED'];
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
    restaurar();
    await app.close();
    await encerrar();
  });
  afterEach(restaurar);
  const req = (x, method, url, payload, id) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${x.token}`, ...(id ? { 'x-request-id': id } : {}) }, ...(payload ? { payload } : {}) });
  const linhas = (x, entidade) => getPrismaClient().auditLog.findMany({ where: { cliente_id: x.c, entidade }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });

  test('cotação: request_id verdadeiro em cada linha, e a resposta repetida ainda é reconhecida (o hash volta inteiro)', async () => {
    const x = await montarTenant(app);
    process.env.MAK_IA_COTACOES_ENABLED = 'true';
    process.env.MAK_IA_CANAIS = 'sandbox';
    await req(x, 'POST', '/assistente/cotacoes/consentimento', { empresa_id: x.e1.id, fornecedor_id: x.e1.forn.id, canal: 'sandbox', aceito: true }, 'req-consentir');
    const criada = await req(x, 'POST', '/assistente/cotacoes', { empresa_id: x.e1.id, titulo: 'Diesel', validade: '2027-06-30', canal: 'sandbox', itens: [{ descricao: 'Diesel', quantidade: 10, unidade: 'L' }], fornecedores: [x.e1.forn.id] }, 'req-criar');
    assert.equal(criada.statusCode, 200, criada.body);
    const { id, minutas } = criada.json();
    const aprovada = await req(x, 'POST', `/assistente/cotacoes/${id}/aprovar`, { operation_id: 'op-aprovar-703' }, 'req-aprovar');
    assert.equal(aprovada.json().envios[0].estado, 'enviado', aprovada.body);
    const texto = `Ref. ${minutas[0].referencia}: R$ 5,50 prazo 3 dias CIF com impostos`;
    const primeira = await req(x, 'POST', '/assistente/cotacoes/respostas', { empresa_id: x.e1.id, texto }, 'req-resposta');
    assert.equal(primeira.json().repetida, false, primeira.body);
    const segunda = await req(x, 'POST', '/assistente/cotacoes/respostas', { empresa_id: x.e1.id, texto });
    assert.equal(segunda.json().repetida, true, 'o hash gravado é o hash, não "[removido]"');

    const gravadas = await linhas(x, 'AssistenteCotacao');
    assert.deepEqual([...new Set(gravadas.map((l) => l.request_id))], ['req-criar', 'req-aprovar', 'req-resposta']);
    assert.equal(gravadas.at(-1).dados_novos.hash, createHash('sha256').update(texto).digest('hex'));
    assert.deepEqual(gravadas.filter((l) => l.acao === 'cotacao.envio').map((l) => l.usuario_id), [x.admId, null, null], 'a entrega é do servidor');
    assert.equal((await linhas(x, 'CotacaoConsentimento'))[0].request_id, 'req-consentir');
  });

  test('extrato: a descrição entra sem o documento, a conta e o e-mail de terceiro; a resposta e a repetição não mudam', async () => {
    const x = await montarTenant(app);
    process.env.MAK_IA_CONECTORES_ENABLED = 'true';
    await req(x, 'POST', '/assistente/conectores/extrato/autorizacao', { empresa_id: x.e1.id, autorizar: true, dias: 10 });
    const descricao = 'PIX RECEBIDO 123.456.789-01 AG 1234 CC 0012345-6 fulano@exemplo.com';
    const corpo = { empresa_id: x.e1.id, conta: 'Banco A', formato: 'csv', conteudo: `Data;Valor;Descricao\n10/06/2027;-150,00;${descricao}\n` };
    const r = await req(x, 'POST', '/assistente/conectores/extrato/importar', corpo, 'req-extrato');
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().sugestoes[0].descricao, descricao, 'a pessoa vê o que ela mandou');
    const [l] = await linhas(x, 'ConectorExtrato');
    assert.equal(l.dados_novos.descricao, 'PIX RECEBIDO ***01 AG 1234 CC ***56 ***');
    assert.deepEqual([l.dados_novos.data, l.dados_novos.valor, l.dados_novos.conta_apelido, l.request_id, l.usuario_id], ['2027-06-10', -150, 'Banco A', 'req-extrato', x.admId]);
    assert.equal((await req(x, 'POST', '/assistente/conectores/extrato/importar', corpo)).json().repetidos, 1);
  });
});
