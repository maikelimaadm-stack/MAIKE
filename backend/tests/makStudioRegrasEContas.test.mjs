/**
 * D-PROD-784 — as mesmas condições e contas do teste de tela (`tests/apoio/regrasEContas.js`), pelas rotas reais e com a
 * definição lida de volta do PostgreSQL: o servidor chega ao mesmo resultado que a tela e o aparelho mostram.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { prepararRegistro } from '../../compartilhado/makStudio/registro.js';
import { ESPERADO, VALORES, moduloDeRegras, recorte } from '../../tests/apoio/regrasEContas.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op } from './makStudioApoio.mjs';

let app; let cena; let t;
before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  cena = cenarioDoStudio(app);
  t = await cena.montar();
});
after(async () => { delete process.env[CHAVE]; await limparBanco(); await app.close(); await encerrar(); });

/** O dia de hoje do servidor anda; as datas do exemplo andam junto. */
const mexer = (dia, dias) => new Date(Date.parse(`${dia}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
const comAsDatas = (no, dias) => JSON.parse(JSON.stringify(no).replace(/"(2026-12-\d{2})"/g, (_, dia) => `"${mexer(dia, dias)}"`));

test('regras, campos que aparecem, aprovação e contas dão no servidor o que dão na tela', async () => {
  const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const dias = Math.round((Date.parse(hoje) - Date.parse('2026-12-22')) / 86_400_000);
  const [documento, valores] = [comAsDatas(moduloDeRegras(), dias), comAsDatas(VALORES, dias)];
  const naTela = prepararRegistro(documento, valores, { hoje, agora: new Date().toISOString() });
  assert.deepEqual({ ...recorte(naTela.valores), avisos: naTela.avisos.map((a) => a.mensagem) }, ESPERADO);

  const d = certo(await cena.publicar(t.admin, await cena.criar(t.admin, { documento }))).definicao;
  const onde = { modulo_id: d.id, versao_definicao: d.versao_teste, empresa_id: t.empresa.id, ambiente: 'teste', registro_id: randomUUID() };
  const criado = await cena.chamar(t.admin, 'POST', '/studio/registros', { ...onde, operation_id: op(), acao: 'criar', valores });
  assert.equal(criado.status, 201, JSON.stringify(criado.corpo));
  const { registro, avisos } = criado.corpo;
  assert.deepEqual({ ...recorte(registro.valores), avisos: avisos.map((a) => a.mensagem) }, ESPERADO);
  const lido = certo(await cena.chamar(t.admin, 'GET', `/studio/registros/${registro.id}?${new URLSearchParams({ modulo_id: d.id, empresa_id: t.empresa.id, ambiente: 'teste' })}`)).registro;
  for (const [id, v] of Object.entries(naTela.valores)) assert.deepEqual(lido.valores[id] ?? null, v ?? null, id);

  const confirmado = certo(await cena.chamar(t.admin, 'POST', '/studio/registros', { ...onde, operation_id: op(), acao: 'confirmar', versao_registro: registro.versao }));
  assert.equal(confirmado.registro.situacao, naTela.pedeAprovacao ? 'aguardando_aprovacao' : 'confirmado');
  assert.equal(naTela.pedeAprovacao, true);
});
