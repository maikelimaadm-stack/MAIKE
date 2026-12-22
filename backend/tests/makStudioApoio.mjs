/** Cenário comum dos testes do MAK Studio pelas rotas reais: cliente, fazenda, administrador e pessoas com permissão. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { getPrismaClient } from '../src/database/prismaClient.js';
import { autenticarNoApp, criarTenant, garantirEmpresaDeTeste } from './helpers.mjs';

export const prisma = () => getPrismaClient();
export const CHAVE = 'MAK_STUDIO_LIGADO_PARA';

/** @param {any} app */
export const cenarioDoStudio = (app) => {
  /** Cliente com administrador, uma fazenda e quem mais o teste pedir. */
  const montar = async () => {
    const t = await criarTenant({ papelTenant: 'administrador' });
    const c = t.cliente.id;
    const empresa = { id: `emp-${randomUUID().slice(0, 8)}` };
    await garantirEmpresaDeTeste(prisma(), c, empresa.id);
    const entrar = async (login, senha) => {
      const { corpo } = await autenticarNoApp(app, { login, senha });
      assert.ok(corpo.token, JSON.stringify(corpo));
      return corpo.token;
    };
    const admin = await entrar(t.usuario.login, t.credenciais.senha);
    const { senha_hash } = await prisma().usuario.findUnique({ where: { id: t.usuario.id } });
    /** Pessoa comum com as linhas de permissão pedidas, gravadas pela rota que a tela Permissões usa. */
    const pessoa = async (linhas) => {
      const login = `p-${randomUUID().slice(0, 8)}`;
      const u = await prisma().usuario.create({ data: { cliente_id: c, nome: login, login, senha_hash } });
      const r = await app.inject({ method: 'POST', url: '/permissoes', headers: { authorization: `Bearer ${admin}` }, payload: { user_email: login, user_nome: login, modulos_permitidos: [...new Set(['mak-studio', ...linhas.map((l) => l.modulo_id)])], permissoes_telas: linhas } });
      assert.ok(r.statusCode < 300, r.body);
      return { u, token: await entrar(login, t.credenciais.senha) };
    };
    return { c, empresa, admin, usuario: t.usuario, pessoa };
  };
  const chamar = async (token, method, url, payload) => {
    const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
    return { status: r.statusCode, corpo: r.json() };
  };
  const criar = async (token, corpo) => {
    const r = await chamar(token, 'POST', '/studio/definicoes', { operation_id: op(), ...corpo });
    assert.equal(r.status, 201, JSON.stringify(r.corpo));
    return r.corpo.definicao;
  };
  const publicar = (token, d, para = 'teste', extra = {}) => chamar(token, 'POST', `/studio/definicoes/${d.id}/publicar`, { operation_id: op(), versao: d.versao, para, ...extra });
  return { montar, chamar, criar, publicar };
};
export const linha = (tela, acoes, extra = {}) => ({ modulo_id: 'mak-studio', tela_id: tela, ...Object.fromEntries(acoes.map((a) => [a, true])), ...extra });
export const op = () => `op-${randomUUID()}`;
export const certo = (r) => { assert.equal(r.status, 200, JSON.stringify(r.corpo)); return r.corpo; };
export const recusou = (r, status, motivo) => assert.deepEqual([r.status, r.corpo.details?.motivo], [status, motivo], JSON.stringify(r.corpo));
