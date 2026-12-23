/**
 * D-PROD-586 — Catálogo do sistema: a regra de permissão do catálogo dá o MESMO resultado que a guarda real da rota.
 * PostgreSQL descartável: a autorização é relida do banco pela sessão (`carregarAutorizacao`), como nas rotas.
 *
 * Para cada configuração de permissão e cada operação declarada: a guarda `GUARDAS.<recurso>.<acao>` deixa passar
 * exatamente quando o catálogo da sessão lista a operação. Se uma guarda mudar e a declaração não, este teste reprova.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarTenant, limparBanco, encerrar } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { construirAuthContext } from '../src/shared/auth/authContext.js';
import { GUARDAS } from '../src/shared/auth/guardasRotas.js';
import { CATALOGO, catalogoDaSessao } from '../src/catalogoSistema/catalogoSistema.js';

before(async () => { await limparBanco(); });
beforeEach(async () => { await limparBanco(); });
after(async () => { await limparBanco(); await encerrar(); });

const acoes = (v) => ({ visualizar: v, novo: v, salvar: v, editar: v, excluir: v, importar: v, exportar: v, entrada: v, saida: v, ajuste: v, cancelar: v });
const estoque = (a) => ({ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', ...acoes(false), ...a });
const abast = (a) => ({ modulo_id: 'patrimonio', tela_id: 'pat-abastecimentos', ...acoes(false), ...a });
const fin = (a) => ({ modulo_id: 'gestao-rural', tela_id: 'ges-lancamentos-financeiros', ...acoes(false), confirmar: false, liquidar: false, estornar_liquidacao: false, ...a });
const mapa = { modulo_id: 'mapa', tela_id: 'pec-mapa-geral', ...acoes(false), visualizar: true };

/** Configurações de permissão (null = sem linha de Permissão). */
const CENARIOS = {
  'sem linha de permissão': null,
  'só ver o estoque': { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [estoque({ visualizar: true })] },
  'estoque com entrada': { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [estoque({ visualizar: true, entrada: true })] },
  'estoque com saída e ajuste': { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [estoque({ visualizar: true, saida: true, ajuste: true })] },
  'estoque sem visualizar': { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [estoque({ entrada: true, saida: true })] },
  'estoque sem o módulo': { modulos_permitidos: [], permissoes_telas: [estoque({ visualizar: true, entrada: true })] },
  'abastecimento só novo': { modulos_permitidos: ['patrimonio'], permissoes_telas: [abast({ visualizar: true, novo: true })] },
  'abastecimento só salvar': { modulos_permitidos: ['patrimonio'], permissoes_telas: [abast({ visualizar: true, salvar: true })] },
  'abastecimento só cancelar': { modulos_permitidos: ['patrimonio'], permissoes_telas: [abast({ visualizar: true, cancelar: true })] },
  'financeiro só ver': { modulos_permitidos: ['gestao-rural'], permissoes_telas: [fin({ visualizar: true })] },
  'financeiro novo e confirmar': { modulos_permitidos: ['gestao-rural'], permissoes_telas: [fin({ visualizar: true, novo: true, confirmar: true })] },
  'financeiro baixa e estorno': { modulos_permitidos: ['gestao-rural'], permissoes_telas: [fin({ visualizar: true, liquidar: true, estornar_liquidacao: true, cancelar: true })] },
  'mapa só pesar': { modulos_permitidos: ['mapa'], permissoes_telas: [mapa], mapa_geral_permissoes: { pesar_lotes: true } },
  'mapa mover, nascer e abater': { modulos_permitidos: ['mapa'], permissoes_telas: [mapa], mapa_geral_permissoes: { mover_lotes: true, registrar_nascimento: true, registrar_abate: true } },
  'mapa com chaves sem ver a tela': { modulos_permitidos: ['mapa'], permissoes_telas: [], mapa_geral_permissoes: { mover_lotes: true, pesar_lotes: true } },
  'ver bebedouros': { modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-bebedouros', ...acoes(false), visualizar: true }] },
  'atividade: ver e lançar': { modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-lancar-atividade', ...acoes(false), visualizar: true, novo: true }] },
  'atividade só ver': { modulos_permitidos: ['manejo'], permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-lancar-atividade', ...acoes(false), visualizar: true }] },
  'bens: ver e salvar': { modulos_permitidos: ['patrimonio'], permissoes_telas: [{ modulo_id: 'patrimonio', tela_id: 'pat-bens-patrimoniais', ...acoes(false), visualizar: true, salvar: true }] },
  'acesso total (is_admin)': { is_admin: true },
};

/** O corpo fixo da operação vai no corpo, como a rota recebe (a guarda do manejo lê o `tipo`). */
const guardaPassa = async (guarda, contexto, body = {}) => {
  try {
    await guarda({ contexto, body });
    return true;
  } catch (e) {
    if (e?.code === 'ACAO_NAO_PERMITIDA' || e?.code === 'TENANT_ADMIN_REQUIRED' || e?.statusCode === 403) return false;
    throw e;
  }
};

describe('Catálogo do sistema × guardas reais (PostgreSQL)', () => {
  for (const [nome, permissao] of Object.entries(CENARIOS)) {
    test(`${nome}: o catálogo da sessão lista exatamente o que as guardas deixam passar`, async () => {
      const t = await criarTenant({ semPermissao: true, login: `cat-${randomUUID().slice(0, 8)}` });
      if (permissao) {
        await getPrismaClient().permissao.create({
          data: { cliente_id: t.cliente.id, user_email: t.credenciais.login, user_nome: 'Operador', ...permissao },
        });
      }
      const contexto = { auth: construirAuthContext({ cliente_id: t.cliente.id, usuario_id: t.usuario.id, login: t.credenciais.login }) };
      const listadas = new Set((await catalogoDaSessao(contexto)).flatMap((m) => m.operacoes.map((op) => op.id)));
      for (const op of CATALOGO.operacoes) {
        if (!op.permissao.guarda) {
          // D-PROD-752: rota aberta a quem entra na conta; o catálogo só lista para quem vê a tela.
          assert.equal(listadas.has(op.id), op.permissao.exige.some(([tela]) => (nome.includes('bebedouro') && tela === 'BEBEDOUROS') || (nome.startsWith('mapa ') && !nome.includes('sem ver') && tela === 'MAPA_GERAL')) || permissao?.is_admin === true, `${nome} · ${op.id}`);
          continue;
        }
        const [recurso, acao] = op.permissao.guarda;
        assert.equal(listadas.has(op.id), await guardaPassa(GUARDAS[recurso][acao], contexto, { ...(op.corpo_fixo ?? {}) }), `${nome} · ${op.id}`);
      }
    });
  }

  test('administrador da fazenda vê tudo; conta desativada não vê nada', async () => {
    const adm = await criarTenant({ papelTenant: 'administrador', semPermissao: true });
    const ctx = (t) => ({ auth: construirAuthContext({ cliente_id: t.cliente.id, usuario_id: t.usuario.id, login: t.credenciais.login }) });
    const tudo = (await catalogoDaSessao(ctx(adm))).flatMap((m) => m.operacoes).length;
    assert.equal(tudo, CATALOGO.operacoes.length);
    // D-PROD-599: as automações (só do administrador) passam na guarda real para ele.
    for (const op of CATALOGO.operacoes.filter((o) => o.modulo === 'automacoes')) {
      const [recurso, acao] = op.permissao.guarda;
      assert.equal(await guardaPassa(GUARDAS[recurso][acao], ctx(adm)), true, op.id);
    }
    await getPrismaClient().usuario.update({ where: { id: adm.usuario.id }, data: { ativo: false } });
    assert.deepEqual(await catalogoDaSessao(ctx(adm)), []);
  });
});
