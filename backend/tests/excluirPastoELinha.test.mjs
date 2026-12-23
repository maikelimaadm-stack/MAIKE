/** Excluir pasto e linha é o PATCH com `ativo: false`: pede a permissão de excluir, e o pasto com gado dentro não sai. */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, posicaoDaEntrada } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(limparBanco);

const req = (metodo, url, token, payload) => app.inject({ method: metodo, url, headers: { authorization: `Bearer ${token}` }, ...(payload !== undefined ? { payload } : {}) });
const ok = async (p, s = 200) => {
  const r = await p;
  assert.equal(r.statusCode, s, r.body);
  return r.json();
};
const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const cli = adm.cliente.id;
  const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: cli, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: cli, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n) => p.areaPastagem.create({ data: { cliente_id: cli, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome: `PASTO ${n}`, tamanho_hectares: 10 } });
  const [A, B] = [await area(1), await area(2)];
  const linha = await ok(req('POST', '/linhas-geograficas', tok, { empresa_id: empresa.id, nome: 'CERCA', tipo: 'Cerca' }), 201);
  /** Conta comum com estas ações no Cadastro do Mapa. */
  const conta = async (acoes) => {
    const login = `op-${randomUUID().slice(0, 8)}`;
    const senha_hash = (await p.usuario.findUnique({ where: { id: adm.usuario.id } })).senha_hash;
    await p.usuario.create({ data: { cliente_id: cli, nome: 'Operador', login, senha_hash, papel_tenant: 'usuario' } });
    await p.permissao.create({ data: { cliente_id: cli, user_email: login, user_nome: 'Operador', modulos_permitidos: ['mapa'], permissoes_telas: [{ modulo_id: 'mapa', tela_id: 'pec-mapa-cadastro', visualizar: true, ...acoes }] } });
    return (await autenticarNoApp(app, { login, senha: adm.credenciais.senha })).corpo.token;
  };
  return { tok, cli, empresa, setor, A, B, linha, conta };
};

describe('excluir pasto e linha', () => {
  test('quem só edita não exclui; continua editando', async () => {
    const c = await cenario();
    const t = await c.conta({ editar: true, salvar: true });
    for (const url of [`/areas-pastagem/${c.B.id}`, `/linhas-geograficas/${c.linha.id}`]) {
      assert.equal((await req('PATCH', url, t, { ativo: false })).statusCode, 403, url);
      assert.equal((await req('PATCH', url, t, { nome: 'OUTRO', ativo: false })).statusCode, 403, url);
      await ok(req('PATCH', url, t, { nome: 'NOVO NOME', ativo: true }));
      // Já inativo (por quem pode): reenviar a ficha inteira com `ativo: false` continua sendo edição.
      await ok(req('PATCH', url, c.tok, { ativo: false }));
      await ok(req('PATCH', url, t, { nome: 'NOVO 2', ativo: false }));
    }
  });

  test('quem só exclui, exclui (a tela mostra o botão), mas não muda outros campos', async () => {
    const c = await cenario();
    const t = await c.conta({ excluir: true });
    for (const url of [`/areas-pastagem/${c.B.id}`, `/linhas-geograficas/${c.linha.id}`]) {
      assert.equal((await req('PATCH', url, t, { nome: 'X', ativo: false })).statusCode, 403, url);
      assert.equal((await req('PATCH', url, t, { ativo: true })).statusCode, 403, url);
      await ok(req('PATCH', url, t, { ativo: false }));
    }
  });

  test('pasto com gado não sai e diz quantas cabeças; vazio (depois de mover tudo), sai', async () => {
    const c = await cenario();
    const lote = await ok(req('POST', '/lotes', c.tok, {
      empresa_id: c.empresa.id, nome: 'LOTE', quantidade_cabecas: 10, categoria: 'Boi 25 a 36 meses', sexo: 'Macho', setor_id: c.setor.id,
      area_destino_id: c.A.id, area_atual_id: c.A.id, data_entrada: '2026-10-01', tipo: 'Compra', status: 'Ativo', peso_medio_kg: 400,
    }), 201);
    const r = await req('PATCH', `/areas-pastagem/${c.A.id}`, c.tok, { ativo: false });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'AREA_PASTAGEM_DELETE_BLOCKED');
    assert.match(r.json().message, /10 cabeças/);
    assert.equal((await prisma().areaPastagem.findUnique({ where: { id: c.A.id } })).ativo, true);
    const pos = await posicaoDaEntrada(c.cli, lote.id, c.A.id);
    await ok(req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id: `op-${randomUUID()}`, empresa_id: c.empresa.id, area_destino_id: c.B.id, data_movimentacao: '2026-10-05', itens: [{ posicao_id: pos.id, quantidade: 10 }] }), 201);
    await ok(req('PATCH', `/areas-pastagem/${c.A.id}`, c.tok, { ativo: false }));
  });
});
