/**
 * D-PROD-603 — Descoberta do sistema com o APP REAL (registro de rotas de verdade). Não usa o banco: o app é
 * montado e fechado sem escutar porta, nenhum handler é chamado e nenhuma requisição é feita.
 *
 * Aceite A: uma rota nova de um módulo FICTÍCIO, registrada só neste teste e sem mexer no chat, aparece no
 *   inventário sozinha (com os dois tipos de comando) e fica não executável — inclusive quando um catálogo
 *   fictício a publica, porque o direito de executar vem só das listas do chat.
 * Aceite C: o que cada perfil pode ler e lançar é o mesmo antes e depois da descoberta; rota de administrador,
 *   do administrativo do produto e do agendador nunca vira candidata nem executável.
 * Aceite D: duas coletas na mesma revisão dão o mesmo inventário, e ele não leva segredo nem dado pessoal.
 */

import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';

import { coletarFontes } from '../src/descobertaSistema/coletaFontes.js';
import { montarInventario, recortePorDireitos } from '../src/descobertaSistema/inventario.js';
import { contratosPublicados, regressoes } from '../src/descobertaSistema/comparacao.js';
import { procurarDadosSensiveis } from '../src/descobertaSistema/verificacoes.js';
import { CATALOGO, catalogoPermitido } from '../src/catalogoSistema/catalogoSistema.js';
import { OPERACOES_LANCAVEIS, DEFINICOES_LANCAMENTO } from '../src/modules/assistente/assistenteLancamentos.js';
import { OPERACOES_CONSULTAVEIS, DEFINICOES_CATALOGO } from '../src/modules/assistente/assistenteCatalogo.js';
import { readFileSync } from 'node:fs';

/** Perfis de autorização (a forma que `carregarAutorizacao` devolve), sem banco. */
const acoes = (v) => ({ visualizar: v, novo: v, salvar: v, editar: v, excluir: v, entrada: v, saida: v, ajuste: v, cancelar: v, confirmar: v, liquidar: v });
const PERFIS = {
  inativo: { ativo: false, adminReal: false, registro: null },
  'sem linha': { ativo: true, adminReal: false, registro: null },
  'só ver estoque': { ativo: true, adminReal: false, registro: { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ tela_id: 'sup-estoque', ...acoes(false), visualizar: true }] } },
  'estoque completo': { ativo: true, adminReal: false, registro: { modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ tela_id: 'sup-estoque', ...acoes(true) }] } },
  'mapa sem gravar': { ativo: true, adminReal: false, registro: { modulos_permitidos: ['mapa'], permissoes_telas: [{ tela_id: 'pec-mapa-geral', ...acoes(false), visualizar: true }], mapa_geral_permissoes: {} } },
  'concessão is_admin': { ativo: true, adminReal: false, registro: { is_admin: true } },
  administrador: { ativo: true, adminReal: true, registro: null },
};

const fotografia = () => ({
  perfis: Object.fromEntries(Object.entries(PERFIS).map(([nome, aut]) => [nome, catalogoPermitido(aut).flatMap((m) => m.operacoes.map((o) => o.id)).sort()])),
  lancaveis: [...OPERACOES_LANCAVEIS],
  consultaveis: [...OPERACOES_CONSULTAVEIS],
  ferramentas: JSON.stringify([DEFINICOES_LANCAMENTO, DEFINICOES_CATALOGO]),
});

/** Módulo fictício: registrado como um plugin novo, depois das rotas reais. */
const moduloFicticio = async (/** @type {any} */ app) => {
  app.get('/viveiro-ficticio/mudas', { onRequest: [app.autenticar] }, async () => ({ itens: [] }));
  app.post(
    '/viveiro-ficticio/comandos/plantio',
    {
      onRequest: [app.autenticar],
      schema: {
        body: {
          type: 'object',
          required: ['operation_id', 'tipo', 'quantidade'],
          properties: { operation_id: { type: 'string' }, tipo: { type: 'string', enum: ['Semeadura', 'Transplante'] }, quantidade: { type: 'integer' } },
        },
      },
    },
    async () => ({ ok: true }),
  );
};

let antes;
let fontes;
let inventario;
before(async () => {
  antes = fotografia();
  fontes = await coletarFontes({ extras: [moduloFicticio] });
  inventario = montarInventario(fontes);
});

describe('aceite A — módulo novo aparece sozinho e não ganha direito de execução', () => {
  test('as rotas fictícias estão no inventário, com os dois tipos do comando', () => {
    const consulta = inventario.rotas.find((r) => r.id === 'rota:GET /viveiro-ficticio/mudas');
    const comando = inventario.rotas.find((r) => r.id === 'rota:POST /viveiro-ficticio/comandos/plantio');
    assert.ok(consulta && comando);
    assert.equal(comando.origem.arquivo, 'backend/tests/descobertaSistema.test.mjs');
    assert.deepEqual(comando.variantes.map((v) => v.id.split('#')[1]), ['tipo=Semeadura', 'tipo=Transplante']);
    for (const item of [consulta, ...comando.variantes]) {
      assert.equal(item.alcance.executavel, false);
      assert.ok(item.alcance.estados.includes('indisponivel'));
      assert.ok(inventario.lacunas.some((l) => l.alvo === item.id), item.id);
    }
    assert.equal(comando.revisao.estado, 'descoberto');
  });

  test('publicar num catálogo fictício documenta, mas não torna executável: o chat não mudou', () => {
    const comCatalogo = montarInventario({
      ...fontes,
      catalogo: {
        modulos: [
          ...fontes.catalogo.modulos,
          {
            id: 'viveiro',
            versao: 1,
            operacoes: [
              { id: 'viveiro.semeadura.confirmar', tipo: 'confirmacao', rota: { metodo: 'POST', url: '/viveiro-ficticio/comandos/plantio' }, corpo_fixo: { tipo: 'Semeadura' }, permissao: { guarda: null, exige: [] } },
            ],
          },
        ],
      },
    });
    const op = comCatalogo.operacoes.find((o) => o.operacao === 'viveiro.semeadura.confirmar');
    assert.deepEqual(op.alcance, { estados: ['visivel_engenharia', 'documentado', 'indisponivel'], executavel: false });
    assert.ok(!OPERACOES_LANCAVEIS.includes('viveiro.semeadura.confirmar'));
  });

  test('o chat e o catálogo real não ganharam nada', () => {
    assert.deepEqual(fotografia(), antes);
    assert.ok(!CATALOGO.operacoes.some((o) => o.rota.url.startsWith('/viveiro-ficticio')));
  });
});

describe('aceite C — direitos idênticos antes e depois', () => {
  test('cada perfil lê e lança o mesmo conjunto; as listas e as ferramentas do chat não mudaram', () => {
    assert.deepEqual(fotografia(), antes);
    assert.ok(antes.perfis.administrador.length > antes.perfis['estoque completo'].length);
  });

  test('rota administrativa, do agendador ou só de administrador nunca é candidata nem executável por descoberta', () => {
    const agendador = inventario.rotas.filter((r) => r.url === '/automacoes/rodar');
    assert.equal(agendador.length, 2);
    for (const r of inventario.rotas.filter((x) => x.classe === 'administrativa' || (x.permissao.so_administrador && !x.operacoes.length))) {
      assert.equal(r.alcance.executavel, false, r.id);
      assert.equal(r.revisao.estado, 'excluido', r.id);
      assert.ok(!inventario.lacunas.some((l) => l.alvo === r.id || l.alvo.startsWith(`${r.id}#`)), r.id);
    }
    assert.ok(inventario.rotas.every((r) => r.alcance.executavel === r.operacoes.some((id) => OPERACOES_LANCAVEIS.includes(id) || OPERACOES_CONSULTAVEIS.includes(id))));
  });

  test('o recorte de um perfil só traz o que ele já tem; sem acesso, nada', () => {
    assert.deepEqual(recortePorDireitos(inventario, antes.perfis['sem linha']), []);
    const visto = recortePorDireitos(inventario, antes.perfis['só ver estoque']).map((x) => x.operacao);
    assert.deepEqual(visto.sort(), antes.perfis['só ver estoque']);
    assert.ok(!visto.some((id) => id.startsWith('automacoes.')));
  });
});

describe('aceite D — reprodutível e sem dado sensível', () => {
  test('duas coletas na mesma revisão dão o mesmo inventário', async () => {
    const outra = montarInventario(await coletarFontes({ extras: [moduloFicticio] }));
    assert.equal(JSON.stringify(outra), JSON.stringify(inventario));
  });

  test('sem segredo, sem dado pessoal, sem exemplo de produção', () => {
    const texto = JSON.stringify(inventario);
    assert.deepEqual(procurarDadosSensiveis(texto, { permitidos: [inventario.revisao], segredos: [process.env.AUTH_SECRET, process.env.DATABASE_URL].filter(Boolean) }), []);
  });

  test('os contratos publicados do repositório batem com o código (sem regressão)', () => {
    const base = JSON.parse(readFileSync(new URL('../../config/descoberta-contratos-publicados.json', import.meta.url), 'utf8'));
    const semFicticio = montarInventario({ ...fontes, rotas: fontes.rotas.filter((r) => !r.url.startsWith('/viveiro-ficticio')) });
    assert.deepEqual(regressoes(base, contratosPublicados(semFicticio)), { regressoes: [], novas: [] });
    assert.deepEqual(semFicticio.divergencias, []);
  });
});
