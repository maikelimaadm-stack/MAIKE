/**
 * Conhecimento do produto (D-PROD-604) — provas puras (sem banco, sem servidor).
 *
 * Montagem determinística e versionada, com origem; rótulo revisado × derivado; fluxo de uma gravação;
 * contexto da tela (outra empresa, antigo, no futuro, limpeza); corpo de duas formas lido como alternativas;
 * o arquivo gerado tem origem que existe, versão curta e nenhum dado sensível; fluxos de negócio com passos que
 * existem, regras com origem no código e a ordem da apartação.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { montarConhecimento, renderizarModulo, FONTES_PENDENTES } from '../../../backend/src/conhecimentoProduto/montarConhecimento.js';
import { validarContexto, blocoDeContexto, MAX_SELECAO, VALIDADE_MS } from '../../../backend/src/conhecimentoProduto/contextoDaTela.js';
import { CONHECIMENTO_PRODUTO } from '../../../backend/src/conhecimentoProduto/conhecimento.gerado.js';
import { FLUXOS_NEGOCIO } from '../../../backend/src/conhecimentoProduto/fluxosNegocio.js';
import { resumirSchema } from '../../../backend/src/descobertaSistema/inventario.js';
import { procurarDadosSensiveis } from '../../../backend/src/descobertaSistema/verificacoes.js';

const TELAS = { POMAR: { modulo: 'roca', tela: 'roc-pomar' }, SEGREDO: { modulo: 'adm', tela: 'adm-segredo' } };
const menu = [{ id: 'roca', title: 'Roça', submenu: [{ id: 'roc-pomar', title: 'Pomar', url: 'Pomar', secao: 'Rotina' }] }];
const ver = { exige: [['POMAR', 'visualizar']] };
const gravar = { exige: [['POMAR', 'novo']] };
const fontes = (descricao = 'Grava a colheita.', fluxosNegocio = []) => ({
  fluxosNegocio,
  telas: TELAS,
  menu,
  catalogo: {
    modulos: [
      {
        id: 'pomar', nome: 'Pomar', versao: 1, descricao: 'Frutas.', dados: [{ entidade: 'Colheita', descricao: 'Uma colheita.' }],
        cadastros: [{ id: 'arvore', entidade: 'Arvore', descricao: 'Uma árvore.' }],
        operacoes: [{ id: 'pomar.colheita.confirmar' }, { id: 'pomar.opcoes_arvores.consultar' }],
        eventos: [{ id: 'pomar.colhido', descricao: 'Houve colheita.' }],
      },
    ],
    operacoes: [
      { id: 'pomar.opcoes_arvores.consultar', modulo: 'pomar', tipo: 'leitura', descricao: 'Árvores.', rota: { metodo: 'GET', url: '/arvores' }, permissao: ver },
      { id: 'pomar.colheita.previa', modulo: 'pomar', tipo: 'previa', descricao: 'Prévia.', rota: { metodo: 'POST', url: '/colheitas-previa' }, permissao: gravar },
      {
        id: 'pomar.colheita.confirmar', modulo: 'pomar', tipo: 'confirmacao', descricao, rota: { metodo: 'POST', url: '/colheitas' }, permissao: gravar,
        previa: 'pomar.colheita.previa', emite: ['pomar.colhido'], recibo: { campo: 'operation_id' }, alvos: [{ cadastro: 'arvore', campo: 'arvore_id' }],
      },
    ],
    cadastros: [],
  },
  inventario: {
    telas: [{ id: 'tela:roca/roc-pomar', chave: 'POMAR', modulo: 'roca' }, { id: 'tela:adm/adm-segredo', chave: 'SEGREDO', modulo: 'adm' }],
    rotas: [{ metodo: 'POST', url: '/colheitas', origem: { arquivo: 'backend/src/modules/pomar/pomarRoutes.js', simbolo: 'registrar', linha: 9 } }],
    eventos: [{ id: 'evento:pomar.colhido', na_central: true }],
    operacoes: [
      {
        operacao: 'pomar.colheita.confirmar',
        entradas: { corpo: { campos: [{ nome: 'arvore_id', tipo: 'string', obrigatorio: true }, { nome: 'quantidade', tipo: 'string', obrigatorio: true }, { nome: 'calibre_fruta', tipo: 'string', obrigatorio: false, valores: ['A', 'B'] }] }, consulta: null },
      },
      { operacao: 'pomar.opcoes_arvores.consultar', entradas: { corpo: null, consulta: { campos: [{ nome: 'q', tipo: 'string', obrigatorio: false }] } } },
    ],
  },
});
const porId = (k, id) => k.entradas.find((e) => e.id === id);

describe('conhecimento do produto — montagem (D-PROD-604)', () => {
  test('determinístico, com versão por entrada e revisão do todo', () => {
    const a = montarConhecimento(fontes());
    const b = montarConhecimento(fontes());
    assert.equal(renderizarModulo(a), renderizarModulo(b));
    for (const e of a.entradas) {
      assert.match(e.versao, /^[a-f0-9]{12}$/, e.id);
      assert.ok(e.origem?.arquivo, `${e.id} sem origem`);
      assert.ok(e.permissao, `${e.id} sem permissão`);
    }
    assert.match(a.revisao, /^[a-f0-9]{16}$/);
    assert.deepEqual(a.fontes.pendentes, FONTES_PENDENTES.map((f) => ({ ...f })), 'manuais e testes ainda não são fonte: o artefato diz');
  });

  test('mudar uma descrição muda só as entradas que a usam e a revisão', () => {
    const a = montarConhecimento(fontes());
    const b = montarConhecimento(fontes('Grava a colheita do dia.'));
    const mudou = a.entradas.filter((e) => porId(b, e.id).versao !== e.versao).map((e) => e.id).sort();
    assert.deepEqual(mudou, ['fluxo:pomar.colheita.confirmar', 'operacao:pomar.colheita.confirmar']);
    assert.notEqual(a.revisao, b.revisao);
  });

  test('tela com o nome do menu e as operações que libera; campo revisado × derivado', () => {
    const k = montarConhecimento(fontes());
    const tela = porId(k, 'tela:roc-pomar');
    assert.equal(tela.rotulos['pt-BR'].rotulo, 'Pomar');
    assert.deepEqual(tela.operacoes, ['pomar.colheita.confirmar', 'pomar.colheita.previa', 'pomar.opcoes_arvores.consultar']);
    assert.deepEqual(tela.permissao, { exige: [['POMAR', 'visualizar']] });
    assert.equal(porId(k, 'tela:adm-segredo').no_menu, false);
    assert.equal(porId(k, 'campo:quantidade').rotulos['pt-BR'].rotulo_fonte, 'revisado');
    const calibre = porId(k, 'campo:calibre_fruta');
    assert.deepEqual([calibre.rotulos['pt-BR'].rotulo, calibre.rotulos['pt-BR'].rotulo_fonte, calibre.valores], ['Calibre fruta', 'derivado', ['A', 'B']]);
    assert.deepEqual(calibre.permissao, { via_operacoes: ['pomar.colheita.confirmar'] });
  });

  test('fluxo: achar ids, prévia, gravar com confirmação, fato emitido e automações', () => {
    const f = porId(montarConhecimento(fontes()), 'fluxo:pomar.colheita.confirmar');
    assert.deepEqual(f.passos.map((p) => p.passo), ['achar_ids', 'previa', 'gravar', 'fatos_emitidos', 'automacoes_podem_reagir']);
    assert.equal(f.passos.find((p) => p.passo === 'gravar').confirmacao_obrigatoria, true);
    assert.deepEqual(f.permissao, gravar);
    assert.equal(porId(montarConhecimento(fontes()), 'operacao:pomar.colheita.confirmar').origem_rota.arquivo, 'backend/src/modules/pomar/pomarRoutes.js');
  });
});

describe('fluxos de negócio — montagem (D-PROD-604)', () => {
  const textos = (n, r) => ({ 'pt-BR': { rotulo: 'Colher', sinonimos: ['colheita'], gatilhos: ['colh'], descricao: 'Colher.', passos: Array(n).fill('p'), regras: Array(r).fill('r'), cuidados: [] } });
  const fluxo = (passos, r = 1) => ({ id: 'pomar.colher', modulo: 'pomar', passos, regras: Array(r).fill({ arquivo: 'a.js', simbolo: 'S' }), textos: textos(passos.length, r) });

  test('passos em ordem, operações do catálogo, regras com origem e permissão pelas operações', () => {
    const k = montarConhecimento(fontes(undefined, [fluxo([{ ferramenta: 'listar_arvores' }, { operacao: 'pomar.colheita.confirmar' }])]));
    const f = porId(k, 'fluxo_negocio:pomar.colher');
    assert.deepEqual(f.passos, [{ ordem: 1, ferramenta: 'listar_arvores' }, { ordem: 2, operacao: 'pomar.colheita.confirmar' }]);
    assert.deepEqual(f.permissao, { via_operacoes: ['pomar.colheita.confirmar'] });
    assert.deepEqual(f.regras, [{ origem: { arquivo: 'a.js', simbolo: 'S' } }]);
    assert.equal(f.rotulos['pt-BR'].rotulo, 'Colher');
    assert.deepEqual(f.textos['pt-BR'].gatilhos, ['colh']);
    assert.match(f.versao, /^[a-f0-9]{12}$/);
  });

  test('operação fora do catálogo ou texto fora do número de passos: a montagem para', () => {
    assert.throws(() => montarConhecimento(fontes(undefined, [fluxo([{ operacao: 'pomar.inventada.confirmar' }])])), /fora do catálogo/);
    const torto = fluxo([{ operacao: 'pomar.colheita.confirmar' }]);
    torto.textos['pt-BR'].passos = ['a', 'b'];
    assert.throws(() => montarConhecimento(fontes(undefined, [torto])), /textos fora/);
  });
});

describe('contexto da tela (D-PROD-604)', () => {
  const agora = new Date('2026-12-17T12:00:00Z');
  const base = { empresa_id: 'emp-1', capturado_em: '2026-12-17T11:55:00Z', tela: 'sup-estoque', fuso: 'America/Cuiaba' };

  test('válido: só o que o formato aceita, limpo', () => {
    const r = validarContexto(
      { ...base, registro: { tipo: 'produto', id: 'p-1' }, selecao: { tipo: 'produto', ids: ['a', 'a', 'b', 'x y'] }, filtros: { setor: 'KM <b>1</b>\n', peso_min: 300, ativos: true, 'chave ruim': 1, lista: ['A', { x: 1 }] } },
      { empresaId: 'emp-1', agora },
    );
    assert.equal(r.valido, true);
    assert.deepEqual(r.contexto, {
      capturado_em: '2026-12-17T11:55:00.000Z', tela: 'sup-estoque', fuso: 'America/Cuiaba', registro: { tipo: 'produto', id: 'p-1' },
      selecao: { tipo: 'produto', ids: ['a', 'b'] }, filtros: { setor: 'KM b 1 /b', peso_min: 300, ativos: true, lista: ['A'] },
    });
    assert.match(blocoDeContexto(r.contexto), /confirmado="nao"[\s\S]*não trate como fato/);
  });

  test('outra empresa, antigo, no futuro ou sem instante: descartado', () => {
    assert.deepEqual(validarContexto({ ...base, empresa_id: 'emp-2' }, { empresaId: 'emp-1', agora }), { valido: false, motivo: 'outra_empresa' });
    const velho = new Date(agora.getTime() - VALIDADE_MS - 1000).toISOString();
    assert.equal(validarContexto({ ...base, capturado_em: velho }, { empresaId: 'emp-1', agora }).motivo, 'expirado');
    assert.equal(validarContexto({ ...base, capturado_em: '2026-12-17T13:00:00Z' }, { empresaId: 'emp-1', agora }).motivo, 'no_futuro');
    assert.equal(validarContexto({ ...base, capturado_em: 'ontem' }, { empresaId: 'emp-1', agora }).motivo, 'instante_invalido');
    assert.equal(validarContexto(undefined, { empresaId: 'emp-1', agora }).motivo, 'ausente');
    assert.equal(blocoDeContexto(null), '');
  });

  test('fuso que não é IANA cai; seleção tem teto', () => {
    const r = validarContexto({ ...base, fuso: '-04:00', selecao: { tipo: 'lote', ids: Array.from({ length: 80 }, (_, i) => `l${i}`) } }, { empresaId: 'emp-1', agora });
    assert.equal(r.valido && r.contexto.fuso, undefined);
    assert.equal(r.valido && r.contexto.selecao.ids.length, MAX_SELECAO);
  });
});

describe('anotações mínimas da descoberta (D-PROD-604)', () => {
  test('corpo com uma de duas exigências vira alternativas, não duas formas', () => {
    const r = resumirSchema({
      type: 'object',
      properties: { quantidade: { type: 'string' }, unidade: { type: 'string' }, nome: { type: 'string' } },
      required: ['nome'],
      anyOf: [{ required: ['quantidade'] }, { required: ['unidade'] }],
    });
    assert.deepEqual(r.alternativas, [['quantidade'], ['unidade']]);
    assert.equal(r.formas, undefined);
  });
});

describe('conhecimento gerado (o arquivo do repositório)', () => {
  test('toda entrada tem origem que existe, versão curta e permissão', () => {
    const k = CONHECIMENTO_PRODUTO;
    assert.equal(k.totais.entradas, k.entradas.length);
    for (const e of k.entradas) {
      assert.ok(existsSync(e.origem.arquivo), `${e.id}: origem ${e.origem.arquivo} não existe`);
      assert.match(e.versao, /^[a-f0-9]{12}$/);
      assert.ok(e.permissao.exige?.length || e.permissao.via_operacoes?.length, `${e.id} sem permissão`);
      assert.ok(e.rotulos[k.idioma_padrao]?.rotulo, `${e.id} sem rótulo no idioma padrão`);
    }
    for (const tipo of ['tela', 'modulo', 'operacao', 'campo', 'fluxo']) assert.ok(k.totais[tipo] > 0, tipo);
  });

  test('sem dado sensível', () => {
    assert.deepEqual(procurarDadosSensiveis(JSON.stringify(CONHECIMENTO_PRODUTO)), []);
  });
});

describe('fluxos de negócio revisados (o arquivo do repositório)', () => {
  const fontesFerramentas = readFileSync('backend/src/modules/assistente/assistenteFerramentas.js', 'utf8');

  test('cobrem rebanho, estoque, financeiro, abastecimento e atividades; todos no conhecimento gerado', () => {
    const modulos = new Set(FLUXOS_NEGOCIO.map((f) => f.modulo));
    for (const m of ['rebanho', 'estoque', 'financeiro', 'abastecimento', 'cadastros']) assert.ok(modulos.has(m), m);
    assert.ok(FLUXOS_NEGOCIO.some((f) => f.id.startsWith('atividades.')));
    const gerados = CONHECIMENTO_PRODUTO.entradas.filter((e) => e.tipo === 'fluxo_negocio').map((e) => e.id).sort();
    assert.deepEqual(gerados, FLUXOS_NEGOCIO.map((f) => `fluxo_negocio:${f.id}`).sort());
  });

  test('toda regra aponta um arquivo que existe e contém o trecho citado; toda ferramenta existe no chat', () => {
    for (const f of FLUXOS_NEGOCIO) {
      for (const r of f.regras) {
        assert.ok(existsSync(r.arquivo), `${f.id}: ${r.arquivo} não existe`);
        assert.ok(readFileSync(r.arquivo, 'utf8').includes(r.simbolo), `${f.id}: "${r.simbolo}" não está em ${r.arquivo}`);
      }
      for (const p of f.passos) {
        assert.ok(Boolean(p.operacao) !== Boolean(p.ferramenta), `${f.id}: passo precisa de operação OU ferramenta`);
        if (p.ferramenta) assert.ok(fontesFerramentas.includes(`name: '${p.ferramenta}'`), `${f.id}: ferramenta ${p.ferramenta} não existe`);
      }
      for (const [idioma, t] of Object.entries(f.textos)) {
        assert.equal(t.passos.length, f.passos.length, `${f.id} ${idioma}`);
        assert.equal(t.regras.length, f.regras.length, `${f.id} ${idioma}`);
        assert.ok(t.gatilhos.length > 0 && t.rotulo && t.descricao, `${f.id} ${idioma}`);
      }
    }
  });

  test('apartação: curral, distribuição por pasto, e só então pesagem e mudança de categoria no destino', () => {
    const f = FLUXOS_NEGOCIO.find((x) => x.id === 'rebanho.apartacao');
    const ops = f.passos.map((p) => p.operacao ?? p.ferramenta);
    const primeiraPesagem = ops.indexOf('rebanho.pesagem.confirmar');
    const mudanca = ops.indexOf('rebanho.mudanca_categoria.confirmar');
    const transferencias = ops.flatMap((o, i) => (o === 'rebanho.transferencia.confirmar' ? [i] : []));
    assert.equal(transferencias.length, 2, 'levar ao curral e distribuir');
    assert.ok(transferencias.every((i) => i < primeiraPesagem) && primeiraPesagem < mudanca);
    // Entre cada gravação e a seguinte há uma leitura nova (o grupo no destino tem outro id).
    for (const i of [...transferencias]) assert.equal(ops[i + 1], 'rebanho_por_pasto');
  });
});
