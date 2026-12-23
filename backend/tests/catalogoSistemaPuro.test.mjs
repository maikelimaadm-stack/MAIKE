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
import { registrarOperacaoFinanceiraRoutes } from '../src/modules/financeiro/operacaoFinanceiraRoutes.js';
import { registrarRebanhoLedgerRoutes } from '../src/modules/rebanhoLedger/rebanhoLedgerRoutes.js';
import { registrarMovimentacaoMapaRoutes } from '../src/modules/movimentacoesMapa/movimentacaoMapaRoutes.js';
import { registrarAutomacaoRoutes } from '../src/modules/automacoes/automacaoRoutes.js';
import { registrarProdutoRoutes } from '../src/modules/produtos/produtoRoutes.js';
import { registrarParceiroRoutes } from '../src/modules/gestao/parceiroRoutes.js';
import { registrarLocalEstoqueRoutes } from '../src/modules/locaisEstoque/localEstoqueRoutes.js';
import { registrarAreaPastagemRoutes } from '../src/modules/areas/areaPastagemRoutes.js';
import { registrarSetorRoutes } from '../src/modules/setores/setorRoutes.js';
import { registrarLoteRoutes } from '../src/modules/lotes/loteRoutes.js';
import { registrarBemPatrimonialRoutes } from '../src/modules/patrimonio/bemPatrimonialRoutes.js';
import { registrarMarcaRoutes } from '../src/modules/marcas/marcaRoutes.js';
import { registrarCategoriaRoutes } from '../src/modules/categorias/categoriaRoutes.js';
import { registrarLeituraCochoRoutes } from '../src/modules/leiturasCocho/leituraCochoRoutes.js';
import { registrarProcessoAreaRoutes } from '../src/modules/processosArea/processoAreaRoutes.js';
import { registrarManutencaoRoutes } from '../src/modules/manutencao/manutencaoRoutes.js';
import { registrarBebedouroRoutes } from '../src/modules/bebedouros/bebedouroRoutes.js';
import { registrarBebedouroHistoricoRoutes } from '../src/modules/bebedourosHistorico/bebedouroHistoricoRoutes.js';

/** Onde estão as rotas de cada módulo do catálogo. Módulo novo sem entrada aqui reprova o teste de cobertura. */
/** Rotas antigas em que o operation_id ainda é opcional (aplicativos que não mandam); o chat sempre manda. */
const RECIBO_OPCIONAL_NA_ROTA = new Set(['POST /leituras-cocho', 'POST /processos-area/avulsos']);

const REGISTRADORES = {
  estoque: [registrarEstoqueConsultaRoutes, registrarEntradaEstoqueRoutes, registrarSaidaEstoqueRoutes, registrarAjusteEstoqueRoutes],
  abastecimento: [registrarAbastecimentoRoutes],
  financeiro: [registrarOperacaoFinanceiraRoutes],
  rebanho: [registrarRebanhoLedgerRoutes, registrarMovimentacaoMapaRoutes],
  automacoes: [registrarAutomacaoRoutes],
  cadastros: [
    registrarProdutoRoutes, registrarParceiroRoutes, registrarLocalEstoqueRoutes, registrarAreaPastagemRoutes, registrarSetorRoutes, registrarLoteRoutes,
    registrarBemPatrimonialRoutes, registrarMarcaRoutes, registrarCategoriaRoutes, registrarLeituraCochoRoutes, registrarProcessoAreaRoutes,
  ],
  atividades: [registrarProcessoAreaRoutes],
  maquinas: [registrarBemPatrimonialRoutes, registrarProcessoAreaRoutes],
  manutencao: [registrarManutencaoRoutes],
  bebedouros: [registrarBebedouroRoutes, registrarBebedouroHistoricoRoutes],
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
  test('os módulos do sistema estão no catálogo, com dados e operações', () => {
    assert.deepEqual(listarModulos().map((m) => m.id), ['estoque', 'abastecimento', 'financeiro', 'rebanho', 'automacoes', 'cadastros', 'atividades', 'maquinas', 'manutencao', 'bebedouros']);
    for (const m of CATALOGO.modulos) {
      assert.ok(m.dados.length > 0, `${m.id}: dados`);
      assert.ok(m.operacoes.length > 0, `${m.id}: operações`);
      if (['estoque', 'abastecimento'].includes(m.id)) assert.ok(m.eventos.length > 0, `${m.id}: eventos`);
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
      ['grava sem guarda', (m) => { m.operacoes[3].permissao.guarda = null; }],
      ['leitura com guarda esquecida', (m) => { delete m.operacoes[0].permissao.guarda; }],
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
    const escopoErrado = base();
    escopoErrado.operacoes[0].escopo = 'tenant';
    assert.throws(() => montarCatalogo([escopoErrado]), /escopo 'tenant' só em criação/);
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
        // D-PROD-752: `guarda: null` só quando a rota não tem mesmo guarda; se ela ganhar uma, a declaração tem de citá-la.
        const [recurso, acao] = op.permissao.guarda ?? [];
        assert.deepEqual(rota.preHandler, op.permissao.guarda ? [GUARDAS[recurso][acao]] : undefined, `${op.id}: guarda GUARDAS.${recurso}.${acao}`);
        if (operacaoGrava(op)) {
          const corpo = rota.schema?.body;
          const campo = op.recibo.campo;
          assert.ok(corpo?.properties?.[campo], `${op.id}: corpo aceita ${campo}`);
          // O id do aparelho é opcional na rota (a tela antiga cria sem ele); o chat sempre manda. A leitura de cocho
          // aceita operation_id opcional pelo mesmo motivo (aplicativos antigos).
          if (campo === 'operation_id' && !RECIBO_OPCIONAL_NA_ROTA.has(chave)) assert.ok(corpo?.required?.includes('operation_id'), `${op.id}: operation_id obrigatório`);
          if (op.escopo === 'tenant') assert.ok(!corpo?.properties?.empresa_id && corpo?.additionalProperties === false, `${op.id}: cadastro do tenant, sem empresa no corpo`);
          else assert.ok(corpo?.required?.includes('empresa_id'), `${op.id}: empresa no corpo, conferida contra o tenant da sessão`);
        }
        if (op.rota.metodo === 'GET') {
          const qs = rota.schema?.querystring;
          // O chat sempre manda empresa_id na consulta (assistenteCatalogo); um esquema fechado sem ele recusaria com 400.
          assert.ok(!qs || qs.additionalProperties !== false || qs.properties?.empresa_id, `${op.id}: a consulta aceita empresa_id`);
        }
        for (const [campo, valor] of Object.entries(op.corpo_fixo ?? {})) {
          const prop = rota.schema?.body?.properties?.[campo];
          assert.ok(prop?.enum?.includes(valor) || prop?.const === valor, `${op.id}: a rota aceita ${campo} = ${valor}`);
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
    // D-PROD-599: automações são só do administrador da conta (a mesma guarda das rotas); o acesso total da tela não basta.
    const doAdmin = todas.filter((id) => id.startsWith('automacoes.'));
    assert.deepEqual(doAdmin, ['automacoes.alterar', 'automacoes.consultar', 'automacoes.criar', 'automacoes.excluir']);
    assert.deepEqual(ids(catalogoPermitido({ ativo: true, adminReal: false, registro: { is_admin: true } })), todas.filter((id) => !doAdmin.includes(id)));
    assert.ok(doAdmin.every((id) => !operacaoPermitida(operador([estoque({ visualizar: true })]), buscarOperacao(id))));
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
      ['abastecimento.confirmar', 'abastecimento.consultar', 'abastecimento.consumo.consultar', 'abastecimento.previa', 'atividades.consultar',
        'manutencao.confirmar', 'manutencao.consultar', 'manutencao.planos.consultar']);
    assert.deepEqual(operacoesDoCadastro('nao_existe'), []);
  });

  test('as operações de um item respeitam a permissão', () => {
    const soVer = operacoesDoCadastroPermitidas(operador([estoque({ visualizar: true })]), 'local_estoque').map((op) => op.id).sort();
    assert.deepEqual(soVer, ['estoque.movimentos.consultar', 'estoque.reposicao.consultar', 'estoque.saldo.consultar']);
    assert.deepEqual(operacoesDoCadastroPermitidas(operador([]), 'local_estoque'), []);
    assert.deepEqual(operacoesDoCadastroPermitidas(null, 'bem_patrimonial'), []);
  });
});

describe('Catálogo do sistema — chave do Mapa Geral e corpo fixo (D-PROD-597)', () => {
  const mapaGeral = { modulo_id: 'mapa', tela_id: 'pec-mapa-geral', ...acoes(false), visualizar: true };
  const peao = (chaves) => ({
    ativo: true,
    adminReal: false,
    registro: { is_admin: false, modulos_permitidos: ['mapa'], permissoes_telas: [mapaGeral], mapa_geral_permissoes: chaves },
  });

  test('cada comando do rebanho sai pela chave dele no Mapa Geral', () => {
    assert.deepEqual(ids(catalogoPermitido(peao({ pesar_lotes: true }))), ['rebanho.grupos.consultar', 'rebanho.pesagem.confirmar']);
    assert.deepEqual(ids(catalogoPermitido(peao({ mover_lotes: true, registrar_morte: true }))), ['rebanho.grupos.consultar', 'rebanho.morte.confirmar', 'rebanho.transferencia.confirmar']);
    assert.deepEqual(ids(catalogoPermitido(peao({}))), ['rebanho.grupos.consultar'], 'quem vê o mapa vê os grupos');
    assert.deepEqual(ids(catalogoPermitido(peao({ pesar_lotes: 'sim' }))), ['rebanho.grupos.consultar'], 'só true vale');
    const semVer = { ...peao({ pesar_lotes: true }), registro: { ...peao({ pesar_lotes: true }).registro, permissoes_telas: [] } };
    assert.deepEqual(catalogoPermitido(semVer), [], 'sem ver o Mapa Geral, nada');
  });

  test('a mesma rota vira várias operações só com corpo fixo diferente', () => {
    const manejo = CATALOGO.operacoes.filter((op) => op.rota.url === '/movimentacoes-mapa/comandos/manejo-rebanho');
    assert.deepEqual(manejo.map((op) => op.corpo_fixo.tipo).sort(), ['Mudança de Categoria', 'Nascimento', 'Pesagem']);
    const [pesagem] = MODULOS_DECLARADOS.find((m) => m.id === 'rebanho').operacoes.filter((op) => op.id === 'rebanho.pesagem.confirmar');
    const repetida = { ...pesagem, id: 'rebanho.pesagem2.confirmar' };
    const rebanho = MODULOS_DECLARADOS.find((m) => m.id === 'rebanho');
    const outros = MODULOS_DECLARADOS.filter((m) => m.id !== 'rebanho');
    assert.throws(() => montarCatalogo([...outros, { ...rebanho, operacoes: [...rebanho.operacoes, repetida] }]), /rota declarada duas vezes/);
  });

  test('declaração errada de chave do mapa ou de corpo fixo reprova', () => {
    const rebanho = MODULOS_DECLARADOS.find((m) => m.id === 'rebanho');
    const outros = MODULOS_DECLARADOS.filter((m) => m.id !== 'rebanho');
    const trocar = (mudanca) => montarCatalogo([...outros, { ...rebanho, operacoes: rebanho.operacoes.map((op, i) => (i === 1 ? { ...op, ...mudanca(op) } : op)) }]);
    assert.throws(() => trocar((op) => ({ permissao: { ...op.permissao, exige: [['MAPA', 'chave_inventada']] } })), /chave do Mapa Geral desconhecida/);
    assert.throws(() => trocar(() => ({ corpo_fixo: { empresa_id: 'x' } })), /não pode fixar/);
    assert.throws(() => trocar(() => ({ corpo_fixo: { tipo: 7 } })), /corpo_fixo inválido/);
    assert.throws(() => trocar(() => ({ corpo_fixo: {} })), /corpo_fixo inválido/);
    const financeiro = MODULOS_DECLARADOS.find((m) => m.id === 'financeiro');
    const leituraComFixo = { ...financeiro, operacoes: financeiro.operacoes.map((op, i) => (i === 0 ? { ...op, corpo_fixo: { tipo: 'x' } } : op)) };
    assert.throws(() => montarCatalogo([...MODULOS_DECLARADOS.filter((m) => m.id !== 'financeiro'), leituraComFixo]), /só em operação que grava/);
  });

  test('financeiro: ver, criar, confirmar, baixar e estornar são ações separadas da tela', () => {
    const fin = (a) => ({ modulo_id: 'gestao-rural', tela_id: 'ges-lancamentos-financeiros', ...acoes(false), confirmar: false, liquidar: false, estornar_liquidacao: false, ...a });
    const pessoa = (a) => operador([fin(a)], ['gestao-rural']);
    const so = (a) => ids(catalogoPermitido(pessoa(a))).filter((id) => !id.includes('.opcoes_'));
    assert.deepEqual(so({ visualizar: true }), ['financeiro.consultar', 'financeiro.detalhar', 'financeiro.previa']);
    assert.ok(so({ visualizar: true, novo: true }).includes('financeiro.criar'));
    assert.ok(!so({ visualizar: true, novo: true }).includes('financeiro.confirmar'));
    assert.deepEqual(so({ visualizar: true, liquidar: true }).filter((id) => !['financeiro.consultar', 'financeiro.detalhar', 'financeiro.previa'].includes(id)), ['financeiro.liquidar']);
    assert.ok(so({ visualizar: true, estornar_liquidacao: true }).includes('financeiro.estornar_liquidacao'));
  });
});
