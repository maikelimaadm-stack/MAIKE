/**
 * D-PROD-833 — o que a IA lê para criar cabe na resposta, seja quantos controles a conta tiver, e o que ela cita pelo nome
 * vira o código. A primeira parte é pura; a segunda, contra PostgreSQL real, com IA FALSA (nenhuma chamada paga).
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const CHAVE = 'MAK_STUDIO_LIGADO_PARA';
const antesDaChave = process.env[CHAVE];
process.env[CHAVE] = '*';
const { criarApp, limparBanco, encerrar } = await import('./helpers.mjs');
const { montarTenant, prisma } = await import('./gestaoP3Cenario.mjs');
const { antiga, final, linhas, usar } = await import('./iaFalsaDoConstrutor.mjs');
const { MAX_RESULTADO_CHARS_PADRAO, definirFabricaClienteAssistente } = await import('../src/modules/assistente/assistenteService.js');
const { normalizarAutomacao, normalizarRelatorio } = await import('../src/modules/assistente/construtor/escritaDaPlataforma.js');
const { queCabe, queTem } = await import('../src/modules/assistente/construtor/oQueCabe.js');
const { comOsCodigosDaPlataforma } = await import('../src/modules/assistente/construtor/peloNomeDaPlataforma.js');

const tamanho = (/** @type {any} */ v) => JSON.stringify(v).length;

describe('o vocabulário do tamanho que se lê', () => {
  const muitos = (n, prefixo = 'studio.x') => Array.from({ length: n }, (_, i) => ({ id: `${prefixo}${i}`, nome: `Controle ${i}`, publicado: i % 2 === 0 }));

  test('o que cabe vai como é; o que não cabe vai em linhas, inteiro', () => {
    const pouco = { dados: muitos(3), exemplo: ['a'] };
    assert.deepEqual(queCabe(pouco), pouco);
    const v = queCabe({ dados: muitos(40) }, 1700);
    assert.equal(v.dados.length, 40);
    assert.equal(v.dados[0], 'studio.x0: Controle 0 (publicado)');
    assert.equal(v.dados[1], 'studio.x1: Controle 1 (não publicado)');
    assert.equal(v.observacao, undefined);
  });

  test('o que ficou de fora é dito, com quanto, e o limite vale sempre', () => {
    for (const letras of [1200, 3000, 6000]) {
      const v = queCabe({ dados: muitos(200), modulos: muitos(30), nao_da: ['uma coisa'], exemplo: ['x'.repeat(500)] }, letras);
      assert.ok(tamanho(v) <= letras, `${tamanho(v)} > ${letras}`);
      assert.match(v.observacao, new RegExp(`dados tem 200, vieram ${v.dados.length}.*procurar`));
      assert.deepEqual(v.nao_da, ['uma coisa']);
    }
  });

  test('os três fatos de um controle criado numa linha; os do sistema como são', () => {
    const v = queCabe({ fatos: [{ id: 'estoque.saida_confirmada', nome: 'Uma saída baixou do saldo.' }, ...['criado', 'alterado', 'excluido'].map((f) => ({ id: `studio.d1.${f}`, nome: `Pragas: registro ${f}`, registro_de: ['studio.d1'] }))], enche: 'x'.repeat(300) }, 560);
    assert.deepEqual(v.fatos, ['estoque.saida_confirmada: Uma saída baixou do saldo.', 'studio.d1.(criado|alterado|excluido): Pragas (registro_de: studio.d1)']);
  });

  test('ao mudar um controle grande, os campos dele são os últimos a sair', () => {
    const campos = Array.from({ length: 80 }, (_, i) => ({ id: `c_${i}`, rotulo: `Campo ${i}`, tipo: 'lista', opcoes: [{ id: 'o_a', rotulo: 'A' }], ajuda: 'x'.repeat(60) }));
    const v = queCabe({ cadastros: muitos(60), atual: { nome: 'Pragas', campos } }, 6000);
    assert.ok(tamanho(v) <= 6000);
    assert.equal(v.atual.campos.length, 80);
    assert.equal(v.atual.campos[0], 'c_0: Campo 0 (lista: o_a)');
    assert.match(v.observacao, /cadastros tem 60.*com o id e procurar/);
  });

  test('procurar: todas as palavras ou, sem nenhuma assim, alguma; sem acento e sem plural', () => {
    const v = { dados: [{ id: 'a', nome: 'Controle de pragas' }, { id: 'b', nome: 'Praga no armazém' }, { id: 'c', nome: 'Controle de chuva' }, { id: 'e', nome: 'Diário das máquinas' }], fatos: [{ id: 'd', nome: 'Controle de pragas: novo registro' }], operadores: {} };
    assert.deepEqual(queTem(v, 'controles de praga'), { dados: [v.dados[0]], fatos: v.fatos });
    assert.deepEqual(queTem(v, 'pragas do ARMAZEM').dados, [v.dados[1]]);
    assert.deepEqual(queTem(v, 'chuva forte').dados, [v.dados[2]]);
    const campos = [{ id: 'c_a', rotulo: 'Praga vista', ajuda: 'qual' }, { id: 'c_b', rotulo: 'Itens', campos: [{ id: 'c_c', rotulo: 'Produto usado' }] }];
    assert.deepEqual(queTem(v, 'produto', { campos }), { atual: { campos: [campos[1]] } });
    for (const nada of ['vacina das vacas', 'de']) assert.match(queTem(v, nada).observacao, /Nada/);
  });
});

describe('pelo nome, no relatório e na automação', () => {
  const existe = {
    fontes: { 'rebanho.a': { nome: 'Acontecimentos do rebanho', campos: [{ id: 'tipo', nome: 'O que aconteceu', tipo: 'opcao', opcoes: ['MORTE', 'MUDANCA_CATEGORIA'] }, { id: 'pasto', nome: 'Pasto', tipo: 'texto' }, { id: 'cabecas', nome: 'Cabeças', tipo: 'inteiro' }, { id: 'v1', nome: 'Valor' }, { id: 'v2', nome: 'Valor' }, { id: 'total_do_dia', nome: 'Total' }] } },
    fatos: { 'rebanho.morte': { nome: 'Animais morreram.' } }, indicadores: { 'rebanho.mortes': { nome: 'Mortes' } },
    operacoes: { 'studio.m.criar': { nome: 'Lançar em Vistoria', lanca_em: 'Vistoria', campos: { c_obs: { nome: 'Observação' }, c_grau: { nome: 'Grau', opcoes: [{ id: 'o_alto', nome: 'Alto' }] } } } },
  };
  const automacao = (...a) => comOsCodigosDaPlataforma({ tipo: 'automacao' }, normalizarAutomacao(a), existe);
  const relatorio = (...a) => comOsCodigosDaPlataforma({ tipo: 'relatorio' }, normalizarRelatorio(a), existe);

  test('fato, lista, campo, opção e o texto do aviso', () => {
    const [q, o, c, a] = automacao(
      { op: 'quando_acontecer', fato: 'Animais morreram' }, { op: 'olhar_dados', fonte: 'acontecimentos do rebanho' },
      { op: 'definir_condicao', condicao: { e: [{ campo: 'O que aconteceu', op: 'em', valor: ['Morte', 'Mudança de categoria'] }, { campo: 'Cabeças', op: 'maior', valor: 2 }] } },
      { op: 'avisar', aviso: { titulo: 'Morreram {Cabeças}', texto: '{Pasto}, {Outra coisa}' } },
    );
    assert.deepEqual([q.fatos, o.fonte], [['rebanho.morte'], 'rebanho.a']);
    assert.deepEqual(c.condicao.e.map((x) => [x.campo, x.valor]), [['tipo', ['MORTE', 'MUDANCA_CATEGORIA']], ['cabecas', '2']]);
    assert.deepEqual([a.aviso.titulo, a.aviso.texto, a.aviso.juntar], ['Morreram {cabecas}', '{pasto}, {Outra coisa}', false], 'título com campo é um aviso por registro');
  });

  test('nome de dois campos não se escolhe; o que o pedido batiza vem antes do campo de mesmo nome', () => {
    const [, r] = relatorio({ op: 'escolher_dados', fonte: 'rebanho.a' }, { op: 'definir_colunas', colunas: [
      { nome: 'Total', conta: 'soma', campo: 'Cabeças' }, { nome: 'Dobro', formula: { op: 'multiplicar', args: [{ campo: 'Total' }, { valor: 2 }] } }, { nome: 'X', conta: 'soma', campo: 'Valor' }, { nome: 'Do dia', conta: 'soma', campo: 'Total' },
    ] });
    assert.deepEqual(r.colunas.map((c) => c.campo ?? c.formula.args[0].campo), ['cabecas', 'c_total', 'Valor', 'total_do_dia']);
  });

  test('na lista sem grupo, a conta é entre os campos da linha, mesmo com uma coluna de mesmo nome', () => {
    const colunas = [{ id: 'c_cabecas', nome: 'Cabeças', campo: 'Cabeças' }, { id: 'c_dobro', nome: 'Dobro', formula: { op: 'multiplicar', args: [{ campo: 'Cabeças' }, { valor: 2 }] } }];
    const daConta = (...a) => relatorio({ op: 'escolher_dados', fonte: 'rebanho.a' }, ...a, { op: 'definir_colunas', colunas }).at(-1).colunas[1].formula.args[0].campo;
    assert.equal(daConta(), 'cabecas');
    assert.equal(daConta({ op: 'agrupar', grupos: ['Pasto'] }), 'c_cabecas');
  });

  test('ao mudar um relatório guardado, a coluna dele pelo nome', () => {
    const guardado = { tipo: 'relatorio', fonte: 'rebanho.a', colunas: [{ id: 'c1', nome: 'Total', conta: 'soma', campo: 'cabecas' }, { id: 'c2', nome: 'Quantos', conta: 'contagem' }] };
    const r = comOsCodigosDaPlataforma(guardado, normalizarRelatorio([
      { op: 'ordenar', por: 'Total' }, { op: 'definir_grafico', grafico: { tipo: 'barra', colunas: 'Quantos' } }, { op: 'remover_coluna', id: 'Quantos' }, { op: 'coluna', coluna: { nome: '% do total', percentual: 'Total' } }, { op: 'definir_indicador', indicador: { coluna: 'Total' } }, { op: 'ordenar', por: 'Pasto' },
    ]), existe);
    assert.deepEqual([r[0].por[0].coluna, r[1].grafico.colunas, r[2].id, r[3].coluna.percentual, r[4].indicador.coluna, r[5].por[0].coluna], ['c1', ['c2'], 'c2', 'c1', 'c1', 'pasto']);
  });

  test('o número com cor, dito como se fala (D-PROD-848)', () => {
    const guardado = { tipo: 'relatorio', fonte: 'rebanho.a', colunas: [{ id: 'c1', nome: 'Total', conta: 'soma', campo: 'cabecas' }] };
    const [a] = comOsCodigosDaPlataforma(guardado, normalizarRelatorio([{ op: 'destacar', destaques: [{ coluna: 'Total', quando: 'acima de', valor: 'R$ 5.000,00', cor: 'Vermelho' }, { coluna: 'c1', quando: 'menor que', valor: 100, cor: 'verde' }] }]), existe);
    const [b] = normalizarRelatorio([{ op: 'destacar', destaques: ['5.000', '10 mil', '5.5', 5.5, '1.500', '1.125'].map((valor) => ({ coluna: 'c1', quando: 'a_partir', valor, cor: 'verde' })) }]);
    assert.deepEqual(b.destaques.map((d) => d.valor), ['5000', '10000', '5.5', '5.5', '1500', '1.125']);
    assert.deepEqual(a.destaques, [{ coluna: 'c1', quando: 'a_partir', valor: '5000.00', cor: 'vermelho' }, { coluna: 'c1', quando: 'abaixo', valor: '100', cor: 'verde' }]);
  });

  test('conta do grupo sem id, citada pelo nome na condição e no aviso', () => {
    const [, g, c, a] = automacao({ op: 'olhar_dados', fonte: 'rebanho.a', periodo: 'mês passado' }, { op: 'agrupar', campos: 'Pasto', contas: { nome: 'Total', conta: 'soma', campo: 'Cabeças' } }, { op: 'definir_condicao', condicao: { campo: 'Total', op: 'maior', valor: 5 } }, { op: 'avisar', aviso: { titulo: '{Total} em {pasto}', juntar: true } });
    assert.deepEqual([g.campos, g.contas], [['pasto'], [{ nome: 'Total', conta: 'soma', campo: 'cabecas', id: 'c_total' }]]);
    assert.deepEqual([c.condicao.campo, a.aviso.titulo, a.aviso.juntar], ['c_total', '{c_total} em {pasto}', true]);
  });

  test('o lançamento pronto: a operação, os campos do controle e as opções dele', () => {
    const [, p] = automacao({ op: 'olhar_dados', fonte: 'rebanho.a' }, { op: 'propor', proposta: { titulo: 'Ver {Pasto}', operacao: 'Lançar em Vistoria', corpo: { Observação: { texto: 'Morreram {Cabeças}' }, c_grau: 'Alto', c_x: { campo: 'Pasto' } } } });
    assert.deepEqual(p.proposta, { titulo: 'Ver {pasto}', operacao: 'studio.m.criar', corpo: { c_obs: { texto: 'Morreram {cabecas}' }, c_grau: 'o_alto', c_x: { campo: 'pasto' } } });
  });

  test('períodos como se fala', () => {
    const de = (periodo) => relatorio({ op: 'definir_periodo', periodo })[0].periodo;
    assert.deepEqual(['mês passado', 'este_ano', 'últimos 7 dias', { tipo: 'ultimos_dias', dias: 30 }, 'mes_atual'].map(de), [{ tipo: 'mes_anterior' }, { tipo: 'ano_atual' }, { tipo: 'ultimos_dias', dias: 7 }, { tipo: 'ultimos_dias', dias: 30 }, { tipo: 'mes_atual' }]);
  });
});

describe('na conversa, com muitos controles', () => {
  const fetchOriginal = globalThis.fetch;
  /** @type {any} */ let app;
  /** @type {any} */ let x;
  const chamar = async (method, url, payload, status = 200) => {
    const r = await app.inject({ method, url, headers: { authorization: `Bearer ${x.token}` }, ...(payload ? { payload } : {}) });
    assert.equal(r.statusCode, status, r.body);
    return r.json();
  };
  const perguntar = (pergunta) => chamar('POST', '/assistente/perguntar', { empresa_id: x.e1.id, pergunta });
  const vocabulario = async (entrada) => { const ia = antiga([usar('vocabulario_construcao', entrada), final()]); await perguntar('me avise quando'); return { letras: ia.tamanho(0), v: ia.voltou(0) }; };
  before(async () => {
    delete process.env.MAK_IA_PROVIDER;
    globalThis.fetch = /** @type {any} */ (async () => { throw new Error('rede bloqueada no teste'); });
    app = await criarApp(); await app.ready();
    await limparBanco();
    x = await montarTenant(app);
    process.env[CHAVE] = x.admId;
    const op = () => `op-${randomUUID()}`;
    for (let i = 0; i < 12; i += 1) {
      const nome = i === 11 ? 'Vistoria de cercas' : `Controle número ${i}`;
      const documento = { formato: 1, tipo: 'modulo', nome, campos: [{ id: 'c_data', tipo: 'data', rotulo: 'Data' }, { id: 'c_quantidade', tipo: 'decimal', rotulo: 'Quantidade' }], titulo: ['c_data'] };
      const { definicao } = await chamar('POST', '/studio/definicoes', { operation_id: op(), documento }, 201);
      const a = await chamar('POST', `/studio/definicoes/${definicao.id}/publicar`, { operation_id: op(), versao: definicao.versao, para: 'teste' });
      await chamar('POST', `/studio/definicoes/${definicao.id}/publicar`, { operation_id: op(), versao: a.definicao.versao, para: 'todos' });
    }
  });
  after(async () => {
    if (antesDaChave === undefined) delete process.env[CHAVE]; else process.env[CHAVE] = antesDaChave;
    globalThis.fetch = fetchOriginal;
    definirFabricaClienteAssistente(null);
    await limparBanco();
    await app.close();
    await encerrar();
  });

  test('a resposta chega inteira, em cada tipo, e o que não veio se acha pelo nome', async () => {
    for (const tipo of ['automacao', 'relatorio', 'modulo', 'aplicativo', 'extensao']) {
      const { letras, v } = await vocabulario({ tipo });
      assert.ok(letras < MAX_RESULTADO_CHARS_PADRAO, `${tipo}: ${letras}`);
      assert.ok(v.alteracoes.length && v.nao_da.length, tipo);
    }
    const { v } = await vocabulario({ tipo: 'automacao', procurar: 'vistoria das cercas' });
    assert.ok(v.dados.length === 1 && v.fatos.length === 3 && v.lancamentos_que_deixa_prontos.length === 1 && !v.alteracoes, JSON.stringify(v));
  });

  test('consulta maior que o teto volta inteira por item, com quantos são; o catálogo tem folga', async () => {
    const antes = process.env.ASSISTENTE_MAX_RESULTADO_CHARS;
    const consulta = async (nome, entrada) => { const ia = antiga([usar(nome, entrada), final()]); await perguntar('quais controles eu tenho'); return { letras: ia.tamanho(0), v: ia.voltou(0) }; };
    process.env.ASSISTENTE_MAX_RESULTADO_CHARS = '2000';
    try {
      const { letras, v } = await consulta('consultar_sistema', { operacao: 'studio.definicao.listar' });
      assert.ok(letras <= 2000 && v.definicoes.length < 12, String(letras));
      assert.deepEqual(v.definicoes_corte, { cortado: true, vieram: v.definicoes.length, total: 12 });
    } finally { if (antes === undefined) delete process.env.ASSISTENTE_MAX_RESULTADO_CHARS; else process.env.ASSISTENTE_MAX_RESULTADO_CHARS = antes; }
    const { letras, v } = await consulta('catalogo_do_sistema', {});
    assert.ok(letras < MAX_RESULTADO_CHARS_PADRAO - 300, `o catálogo chegou a ${letras}: tire repetição dele antes de pôr mais`);
    assert.equal(v.eventos['rebanho.morte_registrada'], 'Animais morreram.');
  });

  test('do pedido ao cartão pelo nome: o controle criado, o fato do rebanho e a soma do grupo por extenso', async () => {
    const cartao = async (alteracoes) => { const ia = antiga([usar('propor_construcao', { tipo: 'automacao', alteracoes, resumo: 'aviso' }), final()]); const r = await perguntar('me avise'); assert.equal(ia.voltou(0).proposto, true, JSON.stringify(ia.voltou(0))); return linhas(r.acoes[0]); };
    const morte = await cartao([{ op: 'definir_nome', nome: 'Mortes' }, { op: 'quando_acontecer', fato: 'Animais morreram' }, { op: 'olhar_dados', fonte: 'Acontecimentos do rebanho', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'O que aconteceu', op: 'igual', valor: 'Morte' } }, { op: 'avisar', aviso: { titulo: 'Morreram {Cabeças}', texto: '{Pasto}: {Causa da morte}', categoria: 'pecuaria' } }]);
    assert.equal(morte.Se, 'O que aconteceu é Morte');
    assert.match(morte.Avisa, /\[Cabeças\].*um por registro/);
    const soma = await cartao([{ op: 'definir_nome', nome: 'Cercas' }, { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'Vistoria de cercas' }, { op: 'agrupar', campos: ['Data'], contas: [{ nome: 'Metros', conta: 'soma', campo: 'Quantidade' }] }, { op: 'definir_condicao', condicao: { campo: 'Metros', op: 'maior', valor: 10 } }, { op: 'avisar', aviso: { titulo: 'Cercas', texto: '{Data}: {Metros}', categoria: 'pendencia' } }]);
    assert.equal(soma['Junta por'], 'Data: Metros (soma de Quantidade)');
    assert.equal(await prisma().definicao.count({ where: { cliente_id: x.c, tipo: 'automacao' } }), 0, 'propor não grava');
  });
});
