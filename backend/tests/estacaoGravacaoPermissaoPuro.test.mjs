/**
 * Situação do capim no mapa (D-PROD-490/558): marcar e confirmar gravam no cadastro de Estações (POST e PATCH de
 * `/estacoes`). Avaliação PURA (sem banco): as rotas de escrita têm a guarda da tela `pec-estacoes` e a regra da tela
 * recusa quem só vê. A prova HTTP com PostgreSQL real está em `estacaoNativo.test.mjs` e `permissoesR2Rotas.test.mjs`.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { TELAS, telaPermite } from '../src/shared/auth/autorizacaoTela.js';
import { GUARDAS } from '../src/shared/auth/guardasRotas.js';
import { registrarEstacaoRoutes } from '../src/modules/estacoes/estacaoRoutes.js';

const acoes = (v) => ({ visualizar: v, novo: v, salvar: v, editar: v, excluir: v });
const operador = (linha, modulos = ['manejo']) => ({
  ativo: true,
  adminReal: false,
  registro: { is_admin: false, modulos_permitidos: modulos, permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-estacoes', ...acoes(false), ...linha }] },
});

describe('Estações — a gravação da situação do capim exige a tela pec-estacoes', () => {
  test('POST, PATCH e DELETE registram a guarda da própria tela (criar, editar, excluir), depois de autenticar', async () => {
    /** @type {Record<string, any>} */
    const rotas = {};
    const registrar = (metodo) => (url, opcoes) => { rotas[`${metodo} ${url}`] = opcoes; };
    const app = { autenticar: async () => {}, get: registrar('GET'), post: registrar('POST'), patch: registrar('PATCH'), delete: registrar('DELETE') };
    await registrarEstacaoRoutes(/** @type {any} */ (app));
    assert.deepEqual(rotas['POST /estacoes'].preHandler, [GUARDAS.estacao.criar]);
    assert.deepEqual(rotas['PATCH /estacoes/:id'].preHandler, [GUARDAS.estacao.editar]);
    assert.deepEqual(rotas['DELETE /estacoes/:id'].preHandler, [GUARDAS.estacao.excluir]);
    for (const chave of ['POST /estacoes', 'PATCH /estacoes/:id', 'DELETE /estacoes/:id']) {
      assert.deepEqual(rotas[chave].onRequest, [app.autenticar], `${chave} autenticada`);
      assert.equal(typeof rotas[chave].preHandler[0], 'function', `${chave} com guarda`);
    }
  });

  test('quem só vê a tela não cria nem edita; novo/salvar criam, editar/salvar editam; sem o módulo, nada', () => {
    const t = TELAS.ESTACOES;
    assert.deepEqual(t, { modulo: 'manejo', tela: 'pec-estacoes' });
    const ver = operador({ visualizar: true });
    assert.equal(telaPermite(ver, t, 'visualizar'), true);
    assert.equal(telaPermite(ver, t, 'novo'), false);
    assert.equal(telaPermite(ver, t, 'salvar'), false);
    assert.equal(telaPermite(ver, t, 'editar'), false);
    assert.equal(telaPermite(operador({ visualizar: true, novo: true }), t, 'novo'), true);
    assert.equal(telaPermite(operador({ visualizar: true, editar: true }), t, 'editar'), true);
    assert.equal(telaPermite(operador({ visualizar: true, salvar: true }), t, 'salvar'), true);
    assert.equal(telaPermite(operador({ novo: true, editar: true }), t, 'editar'), false, 'sem visualizar');
    assert.equal(telaPermite(operador({ visualizar: true, editar: true }, []), t, 'editar'), false, 'sem o módulo');
    assert.equal(telaPermite({ ativo: true, adminReal: true, registro: null }, t, 'editar'), true, 'administrador real');
    assert.equal(telaPermite({ ativo: false, adminReal: true, registro: null }, t, 'editar'), false, 'conta inativa');
  });
});
