/**
 * D-PROD-731 — a automação sem banco: conferência, alterações, contas, textos, propostas e resumo. Tudo em
 * `compartilhado/plataforma/automacoes`, que roda igual no servidor e no aparelho.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  LINHAS_POR_AVISO, SEPARADOS_POR_RODADA, TIPO_DE_DEFINICAO_AUTOMACAO, aplicarNaAutomacao, automacaoVazia, camposDaFonteUsados, camposDaRegra, compararAutomacoes, conferirAutomacao, criarConstrutorDaAutomacao,
  encontrar, montarAvisos, oQueFalta, preencher, resumirAutomacao, vocabularioDaAutomacao,
} from '../../compartilhado/plataforma/automacoes/index.js';

const TITULOS = {
  nome: 'Contas', modulo: 'financeiro', natureza: 'fato', data: 'vencimento', registro: 'TituloFinanceiro', chave: null,
  campos: [
    { id: 'vencimento', nome: 'Vencimento', tipo: 'data' }, { id: 'direcao', nome: 'Pagar ou receber', tipo: 'opcao', opcoes: ['PAGAR', 'RECEBER'] },
    { id: 'parceiro', nome: 'Parceiro', tipo: 'texto' }, { id: 'moeda', nome: 'Moeda', tipo: 'texto' },
    { id: 'saldo', nome: 'Falta pagar', tipo: 'decimal', casas: 2, grandeza: 'dinheiro', unidade_de: 'moeda' },
  ],
};
const LOTES = {
  nome: 'Saldo por lote', modulo: 'estoque', natureza: 'retrato', data: null, registro: 'EstoqueLoteNota', chave: null,
  campos: [
    { id: 'produto_id', nome: 'Produto (código)', tipo: 'texto', cadastro: 'produto' }, { id: 'produto', nome: 'Produto', tipo: 'texto' },
    { id: 'quantidade', nome: 'Saldo', tipo: 'decimal', casas: 4, unidade_de: 'unidade' }, { id: 'unidade', nome: 'Unidade', tipo: 'opcao', opcoes: ['KG', 'L'] },
  ],
};
const existe = {
  fontes: { 'financeiro.titulos': TITULOS, 'estoque.camadas': LOTES, 'x.calculada': { ...LOTES, nome: 'Calculada', registro: null, chave: null } },
  fatos: { 'financeiro.criado': { nome: 'Uma conta foi criada.', modulo: 'financeiro', registro: 'TituloFinanceiro' }, 'estoque.saida': { nome: 'Uma saída baixou do saldo.', modulo: 'estoque', registro: 'SaidaEstoque' } },
  indicadores: { 'rebanho.mortalidade': { nome: 'Mortalidade (%)', modulo: 'rebanho', tipo: 'decimal', casas: 2, grandeza: {}, com_periodo: true, recortes: [] } },
  operacoes: { 'manutencao.confirmar': { nome: 'Lança uma manutenção', modulo: 'manutencao', campos: { bem_id: { obrigatorio: true }, descricao: { obrigatorio: true }, data: { obrigatorio: false } } } },
  pessoas: null,
};
const ctx = { existe };
const montar = (...alteracoes) => { const r = aplicarNaAutomacao(automacaoVazia('Contas que vencem'), alteracoes); assert.ok(r.ok, JSON.stringify(r)); return r.definicao; };
const AVISO = { titulo: 'Contas que vencem', texto: '{parceiro}: {saldo} em {vencimento}', categoria: 'financeiro', prioridade: 'alta', juntar: true, para: { quem: 'quem_ve' } };
const contas = (...mais) => montar(
  { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'financeiro.titulos', periodo: { tipo: 'proximos_dias', dias: 3 } },
  { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, { op: 'avisar', aviso: AVISO }, ...mais,
);
const saldoBaixo = (campos = ['produto_id', 'produto', 'unidade']) => montar(
  { op: 'quando_acontecer', fatos: ['estoque.saida'] }, { op: 'olhar_dados', fonte: 'estoque.camadas' },
  { op: 'agrupar', campos, contas: [{ id: 'total', nome: 'Saldo', conta: 'soma', campo: 'quantidade' }] },
  { op: 'definir_condicao', condicao: { campo: 'total', op: 'menor', valor: '100' } }, { op: 'avisar', aviso: { titulo: 'Saldo baixo de {produto}', texto: '{produto}: {total}', juntar: false } },
);
const conta = (id, parceiro, saldo, extra = {}) => ({ _id: id, parceiro, saldo, moeda: 'BRL', vencimento: '2027-06-16', direcao: 'PAGAR', ...extra });
const formatar = (c, v, l) => (c.unidade_de ? `${v} ${l[c.unidade_de]}` : String(v));
const codigos = (doc, c = ctx) => conferirAutomacao(doc, c).problemas.map((p) => p.codigo);

describe('conferência', () => {
  test('uma regra completa passa; a vazia guarda, mas não publica', () => {
    assert.deepEqual(conferirAutomacao(contas(), ctx), { ok: true, guardavel: true, problemas: [] });
    assert.deepEqual(conferirAutomacao(saldoBaixo(), ctx).problemas, []);
    const vazia = conferirAutomacao(automacaoVazia(''), ctx);
    assert.equal(vazia.ok, false);
    assert.equal(vazia.guardavel, true, 'rascunho incompleto pode ser guardado');
  });

  test('o que não existe, ou a pessoa não vê, impede publicar e diz onde', () => {
    const semFonte = { existe: { ...existe, fontes: { 'estoque.camadas': LOTES } } };
    assert.deepEqual(codigos(contas(), semFonte), ['dados_desconhecidos']);
    const semCampo = { existe: { ...existe, fontes: { ...existe.fontes, 'financeiro.titulos': { ...TITULOS, campos: TITULOS.campos.filter((c) => c.id !== 'parceiro') } } } };
    const r = conferirAutomacao(contas(), semCampo);
    assert.deepEqual(r.problemas.map((p) => [p.codigo, p.caminho]), [['campo_desconhecido', 'entao[0].texto']]);
    assert.ok(codigos({ ...contas(), quando: { tipo: 'fato', fatos: ['nao.existe'] } }).includes('fato_desconhecido'));
  });

  test('forma errada não guarda: ação que grava sozinha, código, chave de fora e campo do servidor', () => {
    const base = contas();
    for (const ruim of [
      { ...base, tipo: 'modulo' }, { ...base, sql: 'select 1' }, { ...base, entao: [{ id: 'a', tipo: 'executar', codigo: 'x' }] }, { ...base, entao: [{ id: 'a', tipo: 'enviar_mensagem' }] },
      { ...base, quando: { tipo: 'horario', hora: 25 } }, { ...base, quando: { tipo: 'horario', hora: 7, dias: [0] } }, { ...base, repetir: 'sempre' },
      { ...base, entao: [{ ...base.entao[0], para: { quem: 'numero', telefone: '1' } }] },
      { ...base, entao: [{ id: 'p', tipo: 'propor', titulo: 'x', operacao: 'manutencao.confirmar', corpo: { bem_id: 'b', descricao: 'd', empresa_id: 'outra' } }] },
      { ...base, olhar: { ...base.olhar, recorte: { produto_id: { $ne: null } } } }, null, 'texto', [],
    ]) assert.equal(conferirAutomacao(ruim, ctx).guardavel, false, JSON.stringify(ruim));
  });

  test('não deixa varrer a vida toda, avisar de tudo nem somar unidades diferentes', () => {
    const semPeriodo = contas();
    delete semPeriodo.olhar.periodo;
    assert.deepEqual(codigos(semPeriodo), ['periodo']);
    assert.deepEqual(codigos({ ...semPeriodo, se: { e: [{ campo: 'vencimento', op: 'menor', valor: { hoje: true } }, { campo: 'direcao', op: 'igual', valor: 'PAGAR' }] } }), [], 'a condição sobre a data basta');
    assert.ok(codigos({ ...saldoBaixo(), se: null }).includes('falta'));
    assert.deepEqual(codigos(saldoBaixo(['produto_id', 'produto'])), ['unidade']);
    assert.ok(codigos({ ...saldoBaixo(), olhar: { fonte: 'x.calculada' }, se: { campo: 'quantidade', op: 'menor', valor: '1' } }).includes('agrupar'));
  });

  test('só o registro do fato: precisa ser um registro daquela lista', () => {
    const doFato = (fato) => montar({ op: 'quando_acontecer', fatos: [fato] }, { op: 'olhar_dados', fonte: 'financeiro.titulos', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'saldo', op: 'maior', valor: '1000' } }, { op: 'avisar', aviso: AVISO });
    assert.deepEqual(codigos(doFato('financeiro.criado')), []);
    assert.deepEqual(codigos(doFato('estoque.saida')), ['so_do_fato']);
    // D-PROD-777: o registro cancelado já não está na lista; olhar só ele nunca acharia nada.
    const comCancelar = { existe: { ...existe, fatos: { ...existe.fatos, 'financeiro.cancelado': { nome: 'Uma conta foi cancelada.', modulo: 'financeiro', registro: 'TituloFinanceiro', desfaz: true } } } };
    const { problemas } = conferirAutomacao(doFato('financeiro.cancelado'), comCancelar);
    assert.deepEqual(problemas.map((p) => p.codigo), ['so_do_fato']);
    assert.match(problemas[0].mensagem, /sai de "Contas"/);
    assert.deepEqual(codigos({ ...doFato('financeiro.criado'), quando: { tipo: 'fato', fatos: ['financeiro.criado', 'financeiro.cancelado'] } }, comCancelar), [], 'junto de um que acha, continua valendo');
  });

  test('D-PROD-808: o "entre" trocado é de quem monta; a que já está publicada segue rodando', () => {
    const trocada = { ...contas(), se: { e: [contas().se, { campo: 'saldo', op: 'entre', valor: ['10', '1'] }] } };
    assert.deepEqual(codigos(trocada), ['valor_invalido']);
    assert.deepEqual(codigos(trocada, { existe, publicado: true }), []);
    assert.equal(conferirAutomacao({ ...trocada, sql: 'x' }, { existe, publicado: true }).guardavel, false, 'o resto continua conferido');
  });

  test('D-PROD-777: o período por outra data da lista, e a lista que aceita ficar sem período', () => {
    const comDatas = (mais) => ({ existe: { ...existe, fontes: { ...existe.fontes, 'financeiro.titulos': { ...TITULOS, campos: [...TITULOS.campos, { id: 'emissao', nome: 'Emissão', tipo: 'data' }], datas: ['vencimento', 'emissao'], ...mais } } } });
    const por = (campo) => ({ ...contas(), olhar: { fonte: 'financeiro.titulos', periodo: { tipo: 'mes_atual', campo } } });
    assert.deepEqual(codigos(por('emissao'), comDatas()), []);
    assert.deepEqual(conferirAutomacao(por('saldo'), comDatas()).problemas.map((p) => p.caminho), ['olhar.periodo.campo']);
    assert.equal(conferirAutomacao(por(7), comDatas()).guardavel, false);
    assert.ok(resumirAutomacao(por('emissao'), comDatas().existe).some((l) => l.valor === 'Contas, este mês, por Emissão'));
    const semPeriodo = { ...contas(), olhar: { fonte: 'financeiro.titulos' } };
    assert.deepEqual([codigos(semPeriodo, comDatas()), codigos(semPeriodo, comDatas({ periodo_livre: true }))], [['periodo'], []]);
    assert.deepEqual(codigos({ ...por(undefined), se: null }, comDatas({ natureza: 'cadastro', periodo_livre: true })), [], 'com período, a condição é livre');
  });

  test('D-PROD-802: várias horas e dias do mês, conferidos e em palavras', () => {
    const com = (quando) => ({ ...contas(), quando: { tipo: 'horario', hora: 7, ...quando } });
    const caminhos = (quando) => conferirAutomacao(com(quando), ctx).problemas.map((p) => p.caminho);
    for (const bom of [{ mais_horas: [12, 17] }, { dias_do_mes: [1, 31] }, { mais_horas: [23], dias: [1] }]) assert.deepEqual(caminhos(bom), []);
    for (const ruim of [[], [7], [6], [12, 12], [24], [8, 9, 10, 11, 12, 13], '12']) assert.deepEqual(caminhos({ mais_horas: ruim }), ['quando.mais_horas']);
    for (const ruim of [[], [0], [32], [5, 5], 5]) assert.deepEqual(caminhos({ dias_do_mes: ruim }), ['quando.dias_do_mes']);
    assert.deepEqual(caminhos({ dias_do_mes: [5], dias: [1] }), ['quando.dias_do_mes'], 'um ou outro');
    const quando = (q) => resumirAutomacao(com(q), existe).find((l) => l.rotulo === 'Quando').valor;
    assert.deepEqual([quando({ mais_horas: [17, 12] }), quando({ dias_do_mes: [20, 5] })], ['todo dia, às 07h, 12h e 17h', 'dia 5 e 20 de cada mês, às 07h']);
    assert.deepEqual(aplicarNaAutomacao(contas(), [{ op: 'no_horario', hora: 6, mais_horas: [18], dias_do_mes: [1] }]).definicao.quando, { tipo: 'horario', hora: 6, mais_horas: [18], dias_do_mes: [1] });
  });

  test('proposta: campos da operação conferidos, sem aceitar o que não existe', () => {
    const p = (corpo) => montar({ op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'financeiro.titulos', periodo: { tipo: 'hoje' } }, { op: 'propor', proposta: { titulo: 'Manutenção', operacao: 'manutencao.confirmar', corpo } });
    assert.deepEqual(codigos(p({ bem_id: 'b1', descricao: { texto: 'Revisão {parceiro}' }, data: { hoje: true, dias: 2 } })), []);
    assert.deepEqual(codigos(p({ bem_id: 'b1', inventado: 1 })), ['campo_da_operacao', 'campo_da_operacao']);
    assert.deepEqual(codigos(p({ bem_id: { campo: 'nao_ha' }, descricao: 'x' })), ['campo_desconhecido']);
    let fundo = 'x';
    for (let i = 0; i < 10; i += 1) fundo = { a: fundo };
    assert.equal(conferirAutomacao(p({ bem_id: 'b', descricao: fundo }), ctx).guardavel, false);
  });
});

describe('alterações', () => {
  test('tudo ou nada, sem mexer no original', () => {
    const antes = contas();
    const copia = structuredClone(antes);
    const r = aplicarNaAutomacao(antes, [{ op: 'definir_dados', dados: { nome: 'Outro' } }, { op: 'apagar_tudo' }]);
    assert.equal(r.ok, false);
    assert.equal(r.problemas[0].indice, 1);
    assert.deepEqual(antes, copia);
    assert.equal(aplicarNaAutomacao(antes, [{ op: 'definir_dados', dados: { formato: 9 } }]).ok, false);
    assert.equal(aplicarNaAutomacao(antes, []).ok, false);
  });
  test('ação nasce com id, muda pelo id e sai pelo id; trocar a lista apaga a condição', () => {
    const a = contas();
    assert.equal(a.entao[0].id, 'avisar_1');
    const b = aplicarNaAutomacao(a, [{ op: 'avisar', aviso: { id: 'avisar_1', prioridade: 'critica' } }]).definicao;
    assert.equal(b.entao.length, 1);
    assert.equal(b.entao[0].prioridade, 'critica');
    assert.equal(b.entao[0].texto, AVISO.texto);
    assert.deepEqual(aplicarNaAutomacao(b, [{ op: 'remover_acao', id: 'avisar_1' }]).definicao.entao, []);
    assert.equal(aplicarNaAutomacao(b, [{ op: 'remover_acao', id: 'nada' }]).ok, false);
    assert.equal(aplicarNaAutomacao(b, [{ op: 'olhar_dados', fonte: 'estoque.camadas' }]).definicao.se, null);
  });
  test('cada exemplo da lista de alterações é aceito', () => {
    const c = criarConstrutorDaAutomacao({ nomes: () => existe });
    for (const { op, exemplo } of c.alteracoes) {
      const base = op === 'remover_acao' ? contas() : op === 'agrupar' ? saldoBaixo() : c.vazia('x');
      assert.equal(c.aplicar(base, [{ op, ...exemplo }]).ok, true, op);
    }
  });
});

describe('contas', () => {
  test('uma situação por registro em que a condição vale', () => {
    const s = encontrar(contas(), [conta('t1', 'Agro', '10.00'), conta('t2', 'Posto', '5', { direcao: 'RECEBER' })], { existe, hoje: '2027-06-15' });
    assert.deepEqual(s.map((x) => [x.chave, x.registro_id, x.valores.parceiro]), [['t1', 't1', 'Agro']]);
  });
  test('agrupa e soma exato; grupo que mistura unidades recusa em vez de calar', () => {
    const l = (produto, quantidade, unidade = 'KG') => ({ _id: `${produto}${quantidade}`, produto_id: produto, produto, quantidade, unidade });
    const s = encontrar(saldoBaixo(), [l('Sal', '33.3333'), l('Sal', '66.6666'), l('Ureia', '60'), l('Ureia', '60')], { existe, hoje: '2027-06-15' });
    assert.deepEqual(s.map((x) => [x.valores.produto, x.valores.total]), [['Sal', '99.9999']]);
    const doc = saldoBaixo();
    doc.olhar.agrupar.campos = ['produto'];
    const [a, b] = [[l('SAL', '10'), l('Sal', '5')], [l('Sal', '5'), l('SAL', '10')]].map((x) => encontrar(saldoBaixo(), x, { existe, hoje: '2027-06-15' }));
    assert.deepEqual([a.map((s) => s.valores.total), a[0].chave], [['15.0000'], b[0].chave], '"SAL" e "Sal" são um grupo só, em qualquer ordem (D-PROD-846)');
    assert.throws(() => encontrar(doc, [l('Oleo', '1', 'L'), l('Oleo', '1', 'KG')], { existe, hoje: '2027-06-15' }), (e) => e.codigo === 'UNIDADES_MISTURADAS');
  });
  test('sem grupo, a soma de nada é zero: também é uma situação', () => {
    const doc = saldoBaixo([]);
    doc.olhar.agrupar.contas = [{ id: 'total', nome: 'Lotes', conta: 'contagem' }];
    doc.entao[0] = { ...doc.entao[0], titulo: 'Sem lotes', texto: '{total}' };
    assert.deepEqual(encontrar(doc, [], { existe, hoje: '2027-06-15' }).map((s) => s.valores.total), ['0']);
  });
  test('o que falta: cada ação por si; aviso pode lembrar todo dia, proposta não', () => {
    const achadas = ['a', 'b', 'c'].map((marca) => ({ marca }));
    const [avisar, propor] = [{ id: 'av', tipo: 'avisar' }, { id: 'pr', tipo: 'propor' }];
    const antes = { a: { av: '2027-06-14', pr: '2027-06-14' }, b: { av: '2027-06-15' } };
    const falta = (acao, repetir) => oQueFalta(acao, repetir, achadas, antes, '2027-06-15').map((x) => x.marca);
    assert.deepEqual(falta(avisar, 'quando_comecar'), ['c']);
    assert.deepEqual(falta(avisar, 'todo_dia'), ['a', 'c']);
    assert.deepEqual([falta(propor, 'quando_comecar'), falta(propor, 'todo_dia')], [['b', 'c'], ['b', 'c']]);
  });
});

describe('avisos e propostas', () => {
  const campos = camposDaRegra(contas(), existe);
  const situacoes = (n) => encontrar(contas(), Array.from({ length: n }, (_, i) => conta(`t${i}`, `Forn ${i}`, String(i))), { existe, hoje: '2027-06-15' });
  test('texto comprido: para numa linha inteira e conta o que ficou de fora', () => {
    const acao = { ...contas().entao[0], juntar: true, texto: `{parceiro} ${'x'.repeat(500)}` };
    const [a] = montarAvisos(acao, situacoes(6), { campos, formatar: (_c, v) => String(v) });
    const linhas = a.texto.split('\n');
    assert.ok(a.texto.length <= 2000, String(a.texto.length));
    assert.deepEqual([linhas.length, linhas.at(-1), a.dados.linhas.length, a.situacoes.length], [4, 'e mais 3', 3, 6]);
    assert.ok(linhas.slice(0, 3).every((l) => l.endsWith('x'.repeat(500))));
    const [longo] = montarAvisos({ ...acao, texto: 'y'.repeat(5000) }, situacoes(1), { campos, formatar: String });
    assert.ok(longo.texto.length <= 2000 && longo.texto.endsWith('…'));
  });
  test('juntado: um aviso, as primeiras linhas e quantas faltam; os valores crus vão junto', () => {
    const [a, ...resto] = montarAvisos(contas().entao[0], situacoes(25), { campos, formatar });
    assert.equal(resto.length, 0);
    const linhas = a.texto.split('\n');
    assert.equal(linhas.length, LINHAS_POR_AVISO + 1);
    assert.equal(linhas[0], 'Forn 0: 0 BRL em 2027-06-16');
    assert.equal(linhas.at(-1), 'e mais 15');
    assert.equal(a.situacoes.length, 25);
    assert.deepEqual(Object.keys(a.dados.campos).sort(), ['moeda', 'parceiro', 'saldo', 'vencimento']);
    assert.equal(a.dados.linhas[1].saldo, '1');
  });
  test('separado: um por registro até o teto, e o resto num só', () => {
    const acao = { ...contas().entao[0], juntar: false, titulo: 'Vence: {parceiro}' };
    const r = montarAvisos(acao, situacoes(25), { campos, formatar });
    assert.equal(r.length, SEPARADOS_POR_RODADA + 1);
    assert.equal(r[0].titulo, 'Vence: Forn 0');
    assert.equal(r[0].registro_id, 't0');
    assert.equal(r.at(-1).titulo, 'Vence: …');
    assert.equal(r.at(-1).situacoes.length, 5);
  });
  test('campo vazio não some do texto, e texto do dado não vira campo', () => {
    const s = encontrar(contas(), [conta('t', '{saldo}', '7', { vencimento: null })], { existe, hoje: '2027-06-15' });
    assert.equal(montarAvisos(contas().entao[0], s, { campos, formatar })[0].texto, '{saldo}: 7 BRL em (vazio)');
  });
  test('proposta preenchida com o valor da situação, o texto e a data', () => {
    const [s] = situacoes(1);
    const corpo = { bem_id: { campo: 'parceiro' }, itens: [{ n: 1, texto: { texto: 'De {parceiro}' } }], data: { hoje: true, dias: 2 }, nulo: null };
    assert.deepEqual(preencher(corpo, s, { campos, formatar, hoje: '2027-06-15' }), { bem_id: 'Forn 0', itens: [{ n: 1, texto: 'De Forn 0' }], data: '2027-06-17', nulo: null });
  });
  test('os campos da fonte que a regra usa decidem quem vê: conta de grupo conta como o campo dela', () => {
    assert.deepEqual(camposDaFonteUsados(contas(), existe), ['direcao', 'parceiro', 'saldo', 'vencimento']);
    assert.deepEqual(camposDaFonteUsados(saldoBaixo(), existe), ['produto', 'produto_id', 'quantidade', 'unidade']);
  });
});

describe('para quem monta', () => {
  test('resumo em palavras, sem código técnico', () => {
    const doc = contas({ op: 'no_horario', hora: 7, dias: [1, 5] }, { op: 'definir_condicao', condicao: { e: [{ campo: 'direcao', op: 'igual', valor: 'PAGAR' }, { ou: [{ campo: 'saldo', op: 'maior', valor: '100' }, { campo: 'vencimento', op: 'menor', valor: { hoje: true, dias: 3 } }] }] } });
    const r = Object.fromEntries(resumirAutomacao(doc, existe).map((l) => [l.rotulo, l.valor]));
    assert.equal(r.Quando, 'segunda e sexta, às 07h');
    assert.equal(r['O que olha'], 'Contas, próximos 3 dias');
    assert.equal(r.Se, 'Pagar ou receber é A pagar e (Falta pagar maior que 100 ou Vencimento menor que hoje mais 3 dias)');
    assert.equal(r.Repete, 'uma vez; de novo só se parar e voltar');
    for (const d of [saldoBaixo(), automacaoVazia('x')]) assert.ok(resumirAutomacao(d, existe).every((l) => typeof l.valor === 'string' && !l.valor.includes('undefined')));
  });
  test('vocabulário só com o que a pessoa vê; versões comparadas', () => {
    const v = vocabularioDaAutomacao({ existe: { ...existe, fontes: { 'estoque.camadas': LOTES } } });
    assert.deepEqual(v.dados.map((d) => d.id), ['estoque.camadas']);
    assert.deepEqual(v.operacoes[0].campos, ['bem_id*', 'descricao*', 'data']);
    const a = contas();
    assert.deepEqual(compararAutomacoes(a, a), []);
    assert.deepEqual(compararAutomacoes(a, { ...a, nome: 'N', se: null }).map((m) => [m.codigo, m.nivel]), [['nome', 'livre'], ['se', 'atencao']]);
    assert.equal(TIPO_DE_DEFINICAO_AUTOMACAO.id, 'automacao');
  });
});
