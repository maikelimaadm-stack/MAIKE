/**
 * D-PROD-586 — Catálogo do sistema (etapa 1 do MAK IA). Avaliação PURA (sem banco):
 *  - o catálogo sobe com os módulos declarados (estoque e abastecimento) e reprova declarações erradas;
 *  - cada operação declarada bate com a rota REAL: mesmo método e caminho, autenticada e com EXATAMENTE a guarda
 *    declarada; quem grava exige `operation_id` no corpo (recibo); a confirmação do abastecimento tem prévia;
 *  - a lista de operações de uma pessoa respeita a permissão de tela × ação.
 * A prova com PostgreSQL de que a regra pura dá o mesmo resultado que a guarda está em `catalogoSistemaGuardas.test.mjs`.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { GUARDAS } from '../src/shared/auth/guardasRotas.js';
import {
  CATALOGO, MODULOS_DECLARADOS, buscarCadastro, buscarOperacao, operacoesDoCadastro, operacoesDoCadastroPermitidas, catalogoPermitido, listarModulos, montarCatalogo, operacaoGrava, operacaoPermitida,
} from '../src/catalogoSistema/catalogoSistema.js';
import { registrarEstoqueConsultaRoutes } from '../src/modules/estoqueConsulta/estoqueConsultaRoutes.js';
import { registrarEntradaEstoqueRoutes } from '../src/modules/estoqueEntradas/entradaEstoqueRoutes.js';
import { registrarSaidaEstoqueRoutes } from '../src/modules/estoqueSaidas/saidaEstoqueRoutes.js';
import { registrarAjusteEstoqueRoutes } from '../src/modules/estoqueAjustes/ajusteEstoqueRoutes.js';
import { registrarAbastecimentoRoutes } from '../src/modules/patrimonio/abastecimentoRoutes.js';

/** Onde estão as rotas de cada módulo do catálogo. Módulo novo sem entrada aqui reprova o teste de cobertura. */
const REGISTRADORES = {
  estoque: [registrarEstoqueConsultaRoutes, registrarEntradaEstoqueRoutes, registrarSaidaEstoqueRoutes, registrarAjusteEstoqueRoutes],
  abastecimento: [registrarAbastecimentoRoutes],
};

const rotasReais = async (registradores) => {
  /** @type {Record<string, any>} */
  const rotas = {};
  const registrar = (metodo) => (url, opcoes) => { rotas[`${metodo} ${url}`] = opcoes; };
  const app = {
    autenticar: async () => {},
    addHook: () => {}, // hooks de validação do corpo, fora do contrato de permissão
    get: registrar('GET'), post: registrar('POST'), put: registrar('PUT'), patch: registrar('PATCH'), delete: registrar('DELETE'),
  };
  for (const r of registradores) await r(/** @type {any} */ (app));
  return { app, rotas };
};

/** O campo do item existe na consulta, no corpo ou nos itens do corpo (`itens[].campo`) da rota real. */
const campoExiste = (schema, campo) => {
  const [lista, nome] = campo.includes('[].') ? campo.split('[].') : [null, campo];
  if (lista) return Boolean(schema?.body?.properties?.[lista]?.items?.properties?.[nome]);
  return Boolean(schema?.querystring?.properties?.[nome] || schema?.body?.properties?.[nome]);
};

const acoes = (v) => ({ visualizar: v, novo: v, salvar: v, editar: v, excluir: v, entrada: v, saida: v, ajuste: v, cancelar: v });
const operador = (linhas, modulos = ['suporte-mapa', 'patrimonio']) => ({
  ativo: true,
  adminReal: false,
  registro: { is_admin: false, modulos_permitidos: modulos, permissoes_telas: linhas },
});
const estoque = (a) => ({ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', ...acoes(false), ...a });
const abast = (a) => ({ modulo_id: 'patrimonio', tela_id: 'pat-abastecimentos', ...acoes(false), ...a });
const ids = (cat) => cat.flatMap((m) => m.operacoes.map((op) => op.id)).sort();

describe('Catálogo do sistema — declarações', () => {
  test('estoque e abastecimento estão no catálogo, com dados, operações e eventos', () => {
    assert.deepEqual(listarModulos().map((m) => m.id), ['estoque', 'abastecimento']);
    for (const m of CATALOGO.modulos) {
      assert.ok(m.dados.length > 0, `${m.id}: dados`);
      assert.ok(m.operacoes.length > 0, `${m.id}: operações`);
      assert.ok(m.eventos.length > 0, `${m.id}: eventos`);
    }
    assert.equal(buscarOperacao('abastecimento.confirmar')?.previa, 'abastecimento.previa');
    assert.equal(buscarOperacao('abastecimento.previa')?.tipo, 'previa');
    assert.equal(buscarOperacao('nao.existe'), null);
    assert.ok(Object.isFrozen(CATALOGO) && Object.isFrozen(CATALOGO.modulos[0].operacoes[0]), 'congelado');
  });

  test('um módulo novo declarado aparece no catálogo', () => {
    const novo = {
      id: 'teste', nome: 'Teste', versao: 1, descricao: 'Módulo de teste.',
      dados: [{ entidade: 'Coisa', descricao: 'Uma coisa.' }],
      operacoes: [{ id: 'teste.ver', tipo: 'leitura', descricao: 'Vê.', rota: { metodo: 'GET', url: '/teste' }, permissao: { guarda: ['estoque', 'ver'], exige: [['ESTOQUE', 'visualizar']] } }],
      eventos: [],
    };
    const cat = montarCatalogo([...MODULOS_DECLARADOS, novo]);
    assert.ok(cat.modulos.some((m) => m.id === 'teste'));
    assert.ok(cat.operacoes.some((op) => op.id === 'teste.ver' && op.modulo === 'teste'));
  });

  test('declaração errada reprova o catálogo inteiro (fail-closed)', () => {
    const base = () => structuredClone(MODULOS_DECLARADOS[0]);
    const casos = [
      ['guarda inexistente', (m) => { m.operacoes[3].permissao.guarda = ['estoque', 'naoExiste']; }],
      ['grava sem recibo', (m) => { delete m.operacoes[3].recibo; }],
      ['grava sem auditoria', (m) => { m.operacoes[3].auditoria = []; }],
      ['grava por GET', (m) => { m.operacoes[3].rota.metodo = 'GET'; }],
      ['leitura com recibo', (m) => { m.operacoes[0].recibo = { tipo_operacao: 'x', campo: 'operation_id' }; }],
      ['evento não declarado', (m) => { m.operacoes[3].emite = ['estoque.inventado']; }],
      ['tela desconhecida', (m) => { m.operacoes[0].permissao.exige = [['TELA_QUE_NAO_EXISTE', 'visualizar']]; }],
      ['ação desconhecida', (m) => { m.operacoes[0].permissao.exige = [['ESTOQUE', 'voar']]; }],
      ['prévia que não é prévia', (m) => { m.operacoes[3].previa = 'estoque.saldo.consultar'; }],
      ['id fora do módulo', (m) => { m.operacoes[0].id = 'outro.saldo'; }],
      ['entidade de evento não declarada', (m) => { m.eventos[0].entidade = 'Inexistente'; }],
      ['cadastro com entidade não declarada', (m) => { m.cadastros[0].entidade = 'Inexistente'; }],
      ['código de cadastro com ponto', (m) => { m.cadastros[0].id = 'estoque.local'; }],
      ['alvo para cadastro não declarado', (m) => { m.operacoes[0].alvos = [{ cadastro: 'cocho_inventado', campo: 'cocho_id' }]; }],
      ['alvo com campo inválido', (m) => { m.operacoes[0].alvos = [{ cadastro: 'local_estoque', campo: 'local estoque' }]; }],
    ];
    for (const [nome, estragar] of casos) {
      const m = base();
      estragar(m);
      assert.throws(() => montarCatalogo([m]), /Catálogo do sistema inválido/, nome);
    }
    assert.throws(() => montarCatalogo([base(), base()]), /módulo repetido/);
    const outro = structuredClone(MODULOS_DECLARADOS[1]);
    outro.cadastros.push({ id: 'local_estoque', entidade: outro.dados[0].entidade, descricao: 'Repetido.' });
    assert.throws(() => montarCatalogo([base(), outro]), /cadastro declarado em dois módulos/);
  });
});

describe('Catálogo do sistema — cada operação é a rota real, com a guarda real', () => {
  test('todo módulo do catálogo tem as suas rotas cobertas por este teste', () => {
    assert.deepEqual(Object.keys(REGISTRADORES).sort(), CATALOGO.modulos.map((m) => m.id).sort());
  });

  for (const modulo of MODULOS_DECLARADOS) {
    test(`${modulo.id}: método, caminho, autenticação, guarda e recibo batem com o registro das rotas`, async () => {
      const { app, rotas } = await rotasReais(REGISTRADORES[modulo.id]);
      for (const op of modulo.operacoes) {
        const chave = `${op.rota.metodo} ${op.rota.url}`;
        const rota = rotas[chave];
        assert.ok(rota, `${op.id}: rota ${chave} registrada`);
        assert.deepEqual(rota.onRequest, [app.autenticar], `${op.id}: autenticada`);
        const [recurso, acao] = op.permissao.guarda;
        assert.deepEqual(rota.preHandler, [GUARDAS[recurso][acao]], `${op.id}: guarda GUARDAS.${recurso}.${acao}`);
        if (operacaoGrava(op)) {
          const corpo = rota.schema?.body;
          assert.ok(corpo?.properties?.operation_id, `${op.id}: corpo aceita operation_id`);
          assert.ok(corpo?.required?.includes('operation_id'), `${op.id}: operation_id obrigatório`);
          assert.ok(corpo?.required?.includes('empresa_id'), `${op.id}: empresa no corpo, conferida contra o tenant da sessão`);
        }
        for (const alvo of op.alvos ?? []) {
          assert.ok(campoExiste(rota.schema, alvo.campo), `${op.id}: a rota recebe ${alvo.campo} (alvo ${alvo.cadastro})`);
        }
      }
    });
  }
});

describe('Catálogo do sistema — respeita a permissão de tela × ação', () => {
  test('quem só vê a tela Estoque vê as consultas do estoque e nada que grava', () => {
    const cat = catalogoPermitido(operador([estoque({ visualizar: true })]));
    assert.deepEqual(ids(cat), [
      'estoque.ajustes.consultar', 'estoque.ajustes.detalhar', 'estoque.entradas.consultar', 'estoque.entradas.detalhar',
      'estoque.motivos_entrada.consultar', 'estoque.motivos_saida.consultar', 'estoque.movimentos.consultar', 'estoque.reposicao.consultar',
      'estoque.saidas.consultar', 'estoque.saidas.detalhar', 'estoque.saldo.consultar',
    ]);
    assert.ok(cat.every((m) => m.operacoes.every((op) => op.tipo === 'leitura')));
  });

  test('com a ação "entrada" ganha entrada (lançar e excluir), sem saída nem ajuste', () => {
    const cat = catalogoPermitido(operador([estoque({ visualizar: true, entrada: true })]));
    assert.ok(ids(cat).includes('estoque.entrada.confirmar') && ids(cat).includes('estoque.entrada.excluir'));
    assert.ok(!ids(cat).some((id) => id.startsWith('estoque.saida.') || id.startsWith('estoque.ajuste.')));
  });

  test('sem visualizar, sem o módulo ou sem a linha da tela: nada', () => {
    assert.deepEqual(catalogoPermitido(operador([estoque({ entrada: true })])), []);
    assert.deepEqual(catalogoPermitido(operador([estoque({ visualizar: true, entrada: true })], [])), []);
    assert.deepEqual(catalogoPermitido(operador([])), []);
  });

  test('abastecimento: novo OU salvar libera prévia e confirmação; cancelar é separado', () => {
    const soNovo = ids(catalogoPermitido(operador([abast({ visualizar: true, novo: true })])));
    const soSalvar = ids(catalogoPermitido(operador([abast({ visualizar: true, salvar: true })])));
    for (const lista of [soNovo, soSalvar]) {
      assert.ok(lista.includes('abastecimento.previa') && lista.includes('abastecimento.confirmar'));
      assert.ok(!lista.includes('abastecimento.cancelar'));
    }
    assert.ok(ids(catalogoPermitido(operador([abast({ visualizar: true, cancelar: true })]))).includes('abastecimento.cancelar'));
  });

  test('administrador da fazenda e acesso total veem tudo; conta inativa ou sem autorização, nada', () => {
    const todas = CATALOGO.operacoes.map((op) => op.id).sort();
    assert.deepEqual(ids(catalogoPermitido({ ativo: true, adminReal: true, registro: null })), todas);
    assert.deepEqual(ids(catalogoPermitido({ ativo: true, adminReal: false, registro: { is_admin: true } })), todas);
    assert.deepEqual(catalogoPermitido({ ativo: false, adminReal: true, registro: null }), []);
    assert.deepEqual(catalogoPermitido(null), []);
    assert.equal(operacaoPermitida({ ativo: true, adminReal: true }, null), false, 'operação desconhecida');
  });
});

describe('Catálogo do sistema — tipos de cadastro com código fixo (base para etiquetas QR e NFC)', () => {
  test('os códigos são estes e não mudam (uma etiqueta gravada tem de continuar abrindo o mesmo cadastro)', () => {
    assert.deepEqual(CATALOGO.cadastros.map((c) => c.id).sort(), ['bem_patrimonial', 'local_estoque', 'produto']);
    assert.equal(buscarCadastro('local_estoque')?.entidade, 'LocalEstoque');
    assert.equal(buscarCadastro('local_estoque')?.modulo, 'estoque');
    assert.equal(buscarCadastro('nao_existe'), null);
  });

  test('um item de depósito abre as operações dele, de qualquer módulo, com o campo onde vai o id', () => {
    const ops = operacoesDoCadastro('local_estoque');
    const porId = Object.fromEntries(ops.map((op) => [op.id, op.campo_do_item]));
    assert.equal(porId['estoque.saldo.consultar'], 'local_estoque_id');
    assert.equal(porId['estoque.entrada.confirmar'], 'itens[].local_estoque_id');
    assert.ok(!('estoque.entrada.excluir' in porId), 'excluir é de um documento, não de um depósito');
    assert.deepEqual(operacoesDoCadastro('bem_patrimonial').map((op) => op.id).sort(),
      ['abastecimento.confirmar', 'abastecimento.consultar', 'abastecimento.consumo.consultar', 'abastecimento.previa']);
    assert.deepEqual(operacoesDoCadastro('nao_existe'), []);
  });

  test('as operações de um item respeitam a permissão', () => {
    const soVer = operacoesDoCadastroPermitidas(operador([estoque({ visualizar: true })]), 'local_estoque').map((op) => op.id).sort();
    assert.deepEqual(soVer, ['estoque.movimentos.consultar', 'estoque.reposicao.consultar', 'estoque.saldo.consultar']);
    assert.deepEqual(operacoesDoCadastroPermitidas(operador([]), 'local_estoque'), []);
    assert.deepEqual(operacoesDoCadastroPermitidas(null, 'bem_patrimonial'), []);
  });
});
