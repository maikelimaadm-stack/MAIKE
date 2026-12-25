/**
 * MAK IA — relatório, automação com condição e campos novos num cadastro pela conversa (D-PROD-780). PostgreSQL real, rotas
 * reais, HTTP autenticado; a IA é FALSA (nenhuma chamada paga, nenhum tráfego externo).
 *
 * Prova o que o sistema entrega à IA, o que a pessoa lê no cartão, o que fica gravado, e que o que foi confirmado funciona de
 * verdade depois de publicado pela tela: o relatório abre, a automação simula e liga, o campo aparece no produto.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const CHAVE = 'MAK_STUDIO_LIGADO_PARA';
const antesDaChave = process.env[CHAVE];
process.env[CHAVE] = '*';
const { criarApp, limparBanco, encerrar } = await import('./helpers.mjs');
const { montarTenant, prisma } = await import('./gestaoP3Cenario.mjs');
const { antiga, final, linhas, usar } = await import('./iaFalsaDoConstrutor.mjs');
const { MAX_RESULTADO_CHARS_PADRAO, definirFabricaClienteAssistente } = await import('../src/modules/assistente/assistenteService.js');
const { comOsCodigosDaPlataforma } = await import('../src/modules/assistente/construtor/peloNomeDaPlataforma.js');
const { contaEmPalavras } = await import('../src/modules/assistente/construtor/contaEmPalavras.js');
const { CONSTRUTOR_PAINEL } = await import('../src/modules/assistente/construtor/construtorPainel.js');
const { CONSTRUTOR_REGRA, CONSTRUTOR_RELATORIO } = await import('../src/modules/assistente/construtor/construtorPlataforma.js');
const { CONSTRUTOR_APLICATIVO, CONSTRUTOR_CAMPOS, CONSTRUTOR_MODULO } = await import('../src/modules/assistente/construtor/construtorStudio.js');
const { LEVA_NA_AUTOMACAO, LEVA_NO_PAINEL, LEVA_NO_RELATORIO, LEVA_NO_STUDIO } = await import('../src/modules/assistente/construtor/oQueCadaUmaLeva.js');

const fetchOriginal = globalThis.fetch;
/** @type {any} */
let app;
/** @type {any} */
let x;
before(async () => { app = await criarApp(); await app.ready(); });
after(async () => {
  if (antesDaChave === undefined) delete process.env[CHAVE]; else process.env[CHAVE] = antesDaChave;
  globalThis.fetch = fetchOriginal;
  definirFabricaClienteAssistente(null);
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  delete process.env.MAK_IA_PROVIDER;
  globalThis.fetch = /** @type {any} */ (async () => { throw new Error('rede bloqueada no teste'); });
  await limparBanco();
  x = await montarTenant(app);
  process.env[CHAVE] = x.admId;
});

const chamar = async (method, url, token, payload) => {
  const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, corpo: r.body ? r.json() : null };
};
const certo = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
const perguntar = async (pergunta, token = x.token) => certo(await chamar('POST', '/assistente/perguntar', token, { empresa_id: x.e1.id, pergunta }));
const confirmar = async (vale) => certo(await chamar('POST', '/assistente/lancamentos/confirmar', x.token, { vale }));
const definicoes = () => prisma().definicao.findMany({ where: { cliente_id: x.c }, orderBy: { createdAt: 'asc' } });
const publicar = async (d) => {
  const op = () => `op-${randomUUID()}`;
  const a = certo(await chamar('POST', `/studio/definicoes/${d.id}/publicar`, x.token, { operation_id: op(), versao: d.versao, para: 'teste' }));
  return certo(await chamar('POST', `/studio/definicoes/${d.id}/publicar`, x.token, { operation_id: op(), versao: a.definicao.versao, para: 'todos' }));
};
const propor = (tipo, alteracoes, extra = {}) => usar('propor_construcao', { tipo, alteracoes, resumo: 'pedido', ...extra });
/** Um passo só: propõe e devolve o cartão e o que a IA leu. */
const cartao = async (tipo, alteracoes, extra, pergunta = 'faz isso pra mim') => {
  const ia = antiga([propor(tipo, alteracoes, extra), final()]);
  const r = await perguntar(pergunta);
  return { ia, volta: ia.voltou(0), acao: r.acoes?.[0] };
};
let numero = 900;
const produto = (nome) => prisma().produto.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, numero_produto: String(numero++), nome_produto: nome, unidade_principal_estoque: 'KG' } });

describe('relatório', () => {
  const POR_TIPO = [
    { op: 'definir_nome', nome: 'Produtos por tipo' },
    { op: 'escolher_dados', fonte: 'cadastros.produtos' },
    { op: 'agrupar', grupos: ['tipo_uso'] },
    { op: 'definir_colunas', colunas: [{ nome: 'Quantos', conta: 'contagem' }, { id: 'parte', nome: '% do total', percentual: 'c_quantos' }] },
    { op: 'ordenar', por: [{ coluna: 'c_quantos', sentido: 'decresce' }] },
  ];

  test('do pedido ao relatório aberto: nomes primeiro, campos quando pede, cartão em palavras, simulação e Confirmar', async () => {
    const campos = certo(await chamar('GET', '/plataforma/relatorios/vocabulario', x.token)).dados.find((f) => f.id === 'cadastros.produtos').campos.map((c) => c.id);
    const tipo = campos.includes('tipo_uso') ? 'tipo_uso' : campos.find((c) => /tipo|categoria/.test(c));
    await produto('Sal'); await produto('Ureia');
    const alteracoes = POR_TIPO.map((a) => (a.op === 'agrupar' ? { ...a, grupos: [tipo] } : a));
    const ia = antiga([usar('vocabulario_construcao', { tipo: 'relatorio' }), usar('vocabulario_construcao', { tipo: 'relatorio', dados: ['cadastros.produtos', 'nao.existe'] }), propor('relatorio', alteracoes), final()]);
    const [acao] = (await perguntar('quero um relatório de quantos produtos eu tenho por tipo')).acoes;

    const v = ia.voltou(0);
    assert.ok(ia.tamanho(0) < MAX_RESULTADO_CHARS_PADRAO, String(ia.tamanho(0)));
    assert.ok(v.dados.some((d) => d.id === 'financeiro.titulos') && v.dados.every((d) => !d.campos) && v.alteracoes.length > 8);
    const doPedido = ia.voltou(1);
    assert.ok(doPedido.campos_de[0].campos.some((c) => c.id === tipo) && !doPedido.alteracoes);
    assert.deepEqual(doPedido.nao_achei, ['nao.existe']);

    assert.equal(ia.voltou(2).proposto, true, JSON.stringify(ia.voltou(2)));
    const l = linhas(acao);
    assert.equal(l.Nome, 'Produtos por tipo');
    assert.equal(l.Dados, 'Produtos');
    assert.equal(l['Coluna Quantos'], 'quantos registros');
    assert.equal(l['Coluna % do total'], '% do total de Quantos');
    assert.match(l['Se abrisse agora'], /linha/);
    assert.match(l['Como fica'], /rascunho.*Relatórios/);
    assert.ok(!/cadastros\.|c_quantos|documento/.test(JSON.stringify(acao.linhas)), JSON.stringify(acao.linhas));
    assert.equal((await definicoes()).length, 0, 'propor não grava');

    const feito = await confirmar(acao.vale);
    assert.equal(feito.lancado, true);
    const [d] = await definicoes();
    assert.deepEqual([d.tipo, d.nome, d.situacao], ['relatorio', 'Produtos por tipo', 'rascunho']);
    // D-PROD-781: o chat sabe o que abrir, também no toque repetido e na conversa que volta depois.
    const noStudio = { tipo: 'relatorio', id: d.id };
    assert.deepEqual(feito.no_studio, noStudio);
    assert.deepEqual((await confirmar(acao.vale)).no_studio, noStudio);
    const guardada = certo(await chamar('GET', `/assistente/conversa?empresa_id=${x.e1.id}`, x.token)).mensagens.at(-1).cartoes[0];
    assert.deepEqual([guardada.estado, guardada.no_studio], ['lancado', noStudio]);
    await publicar(d);
    const aberto = certo(await chamar('POST', '/plataforma/relatorios/gerar', x.token, { empresa_id: x.e1.id, id: d.id }));
    assert.ok(aberto.linhas.length >= 1 && aberto.colunas.some((c) => c.nome === 'Quantos'));
  });

  test('ajustar, mudar um criado e não mudar nada', async () => {
    const LISTA = [{ op: 'definir_dados', dados: { nome: 'Produtos' } }, { op: 'escolher_dados', fonte: 'cadastros.produtos' }, { op: 'definir_colunas', colunas: ['nome'] }];
    const um = await cartao('relatorio', LISTA);
    assert.equal(um.volta.proposto, true, JSON.stringify(um.volta));
    const dois = await cartao('relatorio', [{ op: 'definir_condicao', condicao: { campo: 'nome', op: 'contem', valor: 'sal' } }], { continuar: true });
    assert.equal(linhas(dois.acao).Filtro, 'Produto contém sal');
    assert.notEqual((await confirmar(um.acao.vale)).lancado, true);
    assert.equal((await confirmar(dois.acao.vale)).lancado, true);
    const [d] = await definicoes();

    const ia = antiga([usar('vocabulario_construcao', { tipo: 'relatorio', id: d.id }), propor('relatorio', [{ op: 'definir_condicao', condicao: null }, { op: 'mostrar', limite: 10 }], { id: d.id }), final()]);
    const [acao] = (await perguntar('tira o filtro do relatório e mostra só 10')).acoes;
    assert.equal(ia.voltou(0).atual.fonte, 'cadastros.produtos');
    assert.equal(ia.voltou(0).campos_de[0].id, 'cadastros.produtos', 'os campos da lista que ele já usa vêm juntos');
    const l = linhas(acao);
    assert.equal(l.Relatório, 'Produtos', 'diz qual é o que muda');
    assert.equal(l.Filtro, 'Produto contém sal → sai');
    assert.match(l.Mostra, /10 primeiras/);
    assert.equal(l.Dados, undefined);
    assert.equal((await confirmar(acao.vale)).lancado, true);
    assert.equal((await definicoes())[0].rascunho.limite, 10);
    assert.match((await cartao('relatorio', [{ op: 'mostrar', limite: 10 }], { id: d.id })).volta.erro, /nada muda/);
  });

  test('gráfico e painel pela conversa: aparecem no cartão, abrem, e tirar também aparece', async () => {
    await produto('Sal');
    const DESENHO = [{ op: 'definir_grafico', grafico: { tipo: 'pizza', colunas: ['c_quantos'] } }, { op: 'mostrar', painel: true }];
    const { ia, volta, acao } = await cartao('relatorio', [...POR_TIPO.map((a) => (a.op === 'agrupar' ? { ...a, grupos: ['nome'] } : a)), ...DESENHO]);
    assert.equal(volta.proposto, true, JSON.stringify(ia.voltou(0)));
    const l = linhas(acao);
    assert.deepEqual([l.Gráfico, l.Painel], ['pizza, de Quantos', 'aparece no painel desta lista de dados']);
    assert.equal((await confirmar(acao.vale)).lancado, true);
    const [d] = await definicoes();
    await publicar(d);
    const aberto = certo(await chamar('POST', '/plataforma/relatorios/gerar', x.token, { empresa_id: x.e1.id, id: d.id }));
    assert.equal(aberto.documento?.grafico?.tipo ?? aberto.grafico?.tipo, 'pizza', JSON.stringify(Object.keys(aberto)));
    const outro = await cartao('relatorio', [{ op: 'definir_nome', nome: 'Em barras' }, { op: 'definir_grafico', grafico: { tipo: 'barras', colunas: ['c_quantos'] } }], { copiar_de: d.id });
    assert.deepEqual([linhas(outro.acao)['Cópia de'], linhas(outro.acao).Nome, linhas(outro.acao).Gráfico], ['Produtos por tipo; o original não muda', 'Em barras', 'barras, de Quantos']);
    const tira = await cartao('relatorio', [{ op: 'definir_grafico', grafico: null }, { op: 'mostrar', painel: false }], { id: d.id });
    assert.deepEqual([linhas(tira.acao).Gráfico, linhas(tira.acao).Painel], ['pizza, de Quantos → sai', 'aparece no painel desta lista de dados → sai']);
    assert.equal(linhas(tira.acao).Também, undefined);
    const semGrupo = await cartao('relatorio', [{ op: 'definir_dados', dados: { nome: 'Lista' } }, { op: 'escolher_dados', fonte: 'cadastros.produtos' }, { op: 'definir_colunas', colunas: ['nome'] }, DESENHO[0]]);
    assert.ok(semGrupo.volta.problemas || semGrupo.volta.falta_para_publicar, JSON.stringify(semGrupo.volta));
  });

  test('defeito volta à IA com o motivo, sem cartão', async () => {
    const base = [{ op: 'definir_dados', dados: { nome: 'R' } }, { op: 'escolher_dados', fonte: 'financeiro.titulos' }];
    for (const [alteracoes, motivo] of [
      [[...base, { op: 'definir_colunas', colunas: ['valor'] }], /precisa de um período/],
      [[...base, { op: 'definir_periodo', periodo: { tipo: 'mes_atual' } }, { op: 'definir_colunas', colunas: ['nada'] }], /campo não existe/],
      [[{ op: 'definir_dados', dados: { nome: 'R' } }, { op: 'escolher_dados', fonte: 'inventada' }, { op: 'definir_colunas', colunas: ['valor'] }], /não existem/],
      [[{ op: 'fazer_grafico' }], /use uma de/],
    ]) {
      const { volta, acao } = await cartao('relatorio', alteracoes);
      assert.equal(acao, undefined, String(motivo));
      assert.match(JSON.stringify(volta.problemas), motivo);
    }
  });
});

describe('nada do que a IA mandou some calado (D-PROD-832)', () => {
  const base = (...mais) => [{ op: 'definir_nome', nome: 'Contas' }, { op: 'escolher_dados', fonte: 'financeiro.titulos' }, { op: 'definir_periodo', periodo: 'mes_atual' }, { op: 'definir_colunas', colunas: ['parceiro', 'valor'] }, ...mais];

  test('filtro, ordem e gráfico escritos soltos entram no relatório', async () => {
    const solto = await cartao('relatorio', base({ op: 'definir_condicao', campo: 'direcao', operador: '=', valor: 'PAGAR' }, { op: 'ordenar', coluna: 'valor', sentido: 'desc' }));
    const l = linhas(solto.acao);
    assert.deepEqual([l.Filtro, l.Ordem, l.Dados], ['Pagar ou receber é A pagar', 'Valor, do maior para o menor', 'Contas a pagar e a receber, este mês'], JSON.stringify(solto.volta));
    const emLista = await cartao('relatorio', base({ op: 'definir_condicao', condicao: [{ campo: 'direcao', op: 'igual', valor: 'PAGAR' }, { campo: 'valor', op: '>', valor: 10.5 }] }));
    assert.equal(linhas(emLista.acao).Filtro, 'Pagar ou receber é A pagar e Valor maior que 10,5', JSON.stringify(emLista.volta));
    const desenho = await cartao('relatorio', [{ op: 'definir_nome', nome: 'Por mês' }, { op: 'escolher_dados', fonte: 'financeiro.titulos' }, { op: 'definir_periodo', tipo: 'ano_atual' }, { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, { op: 'agrupar', grupos: [{ campo: 'vencimento', por: 'mês' }] }, { op: 'definir_colunas', colunas: [{ nome: 'Total', conta: 'soma', campo: 'valor' }] }, { op: 'definir_grafico', tipo: 'coluna', colunas: 'Total' }]);
    assert.equal(linhas(desenho.acao).Gráfico, 'colunas, de Total', JSON.stringify(desenho.volta));
  });

  test('o que não se entende volta com o que a alteração leva, sem cartão', async () => {
    for (const [tipo, alteracoes, espera] of [
      ['relatorio', base({ op: 'definir_condicao', campo: 'direcao', valor: 'PAGAR' }), /definir_condicao: não leva "campo", "valor"; falta "condicao"/],
      ['relatorio', base({ op: 'mostrar', painel: true, cor: 'verde' }), /mostrar: não leva "cor"/],
      ['relatorio', base({ op: 'definir_condicao' }), /falta "condicao"/],
      ['automacao', [{ op: 'definir_nome', nome: 'X' }, { op: 'no_horario', hora: 7, fuso: 'Cuiabá' }], /no_horario: não leva "fuso"/],
    ]) {
      const { volta, acao } = await cartao(tipo, alteracoes);
      assert.equal(acao, undefined);
      assert.match(volta.problemas[0].mensagem, espera);
      assert.equal(volta.problemas[0].indice, alteracoes.length - 1);
    }
  });

  test('hora e dia escritos como se fala', async () => {
    const aviso = { op: 'avisar', aviso: { titulo: 'Reunião', texto: 'Às oito' } };
    const { volta, acao } = await cartao('automacao', [{ op: 'definir_nome', nome: 'Reunião' }, { op: 'no_horario', hora: '07:00', mais_horas: '17h', dias: ['segunda-feira', 'Terça', 5] }, { op: 'olhar_so_o_fato' }, aviso]);
    assert.equal(linhas(acao).Quando, 'segunda, terça e sexta, às 07h e 17h', JSON.stringify(volta));
    // Hora quebrada não vira outra hora sem a pessoa saber.
    assert.match(JSON.stringify((await cartao('automacao', [{ op: 'definir_nome', nome: 'R' }, { op: 'no_horario', hora: '07:30' }, { op: 'olhar_so_o_fato' }, aviso])).volta.problemas), /quando\.hora/);
  });

  test('toda alteração que se ensina está na lista do que cada uma leva, e o exemplo dela passa', () => {
    for (const [construtor, leva] of [[CONSTRUTOR_RELATORIO, LEVA_NO_RELATORIO], [CONSTRUTOR_REGRA, LEVA_NA_AUTOMACAO], [CONSTRUTOR_PAINEL, LEVA_NO_PAINEL], [CONSTRUTOR_MODULO, LEVA_NO_STUDIO], [CONSTRUTOR_APLICATIVO, LEVA_NO_STUDIO], [CONSTRUTOR_CAMPOS, LEVA_NO_STUDIO]]) {
      for (const a of construtor.alteracoes) {
        assert.ok(leva[a.op], `${construtor.tipo}: ${a.op}`);
        const [precisa, pode] = leva[a.op];
        const veio = Object.keys(a.exemplo);
        assert.deepEqual([veio.filter((k) => ![...precisa, ...pode].includes(k)), precisa.filter((k) => !veio.includes(k))], [[], []], `${construtor.tipo}: ${a.op} ${JSON.stringify(a.exemplo)}`);
      }
    }
  });
});

describe('automação com condição', () => {
  const VENCEM = [
    { op: 'definir_dados', nome: 'Contas que vencem' },
    { op: 'no_horario', hora: 7 },
    { op: 'olhar_dados', fonte: 'financeiro.titulos', periodo: { tipo: 'proximos_dias', dias: 3 } },
    { op: 'definir_condicao', condicao: { e: [{ campo: 'direcao', op: 'igual', valor: 'PAGAR' }, { campo: 'saldo', op: 'maior', valor: 100 }] } },
    { op: 'avisar', titulo: 'Contas que vencem', texto: '{parceiro}: {saldo}', prioridade: 'alta' },
  ];

  test('do pedido à regra ligada: o cartão diz quando, o quê, a condição e o texto; nada roda antes de publicar', async () => {
    const ia = antiga([usar('vocabulario_construcao', { tipo: 'automacao' }), usar('vocabulario_construcao', { tipo: 'automacao', dados: ['financeiro.titulos'] }), propor('automacao', VENCEM), final()]);
    const [acao] = (await perguntar('me avise todo dia às 7 das contas acima de 100 reais que vencem em 3 dias')).acoes ?? [];
    const v = ia.voltou(0);
    assert.ok(ia.tamanho(0) < MAX_RESULTADO_CHARS_PADRAO, String(ia.tamanho(0)));
    assert.ok(v.fatos.some((f) => String(f.id ?? f).startsWith('estoque.saida_confirmada')) && v.alteracoes.some((a) => a.op === 'no_horario') && v.pessoas.length >= 1 && v.exemplo);
    assert.ok(ia.voltou(1).campos_de[0].campos.some((c) => c.id === 'saldo'));
    assert.equal(ia.voltou(2).proposto, true, JSON.stringify(ia.voltou(2)));
    const l = linhas(acao);
    assert.equal(l.Quando, 'todo dia, às 07h');
    assert.match(l['O que olha'], /Contas a pagar e a receber.*próximos 3 dias/);
    assert.match(l.Se, /A pagar.*maior que 100/);
    assert.match(l.Avisa, /Contas que vencem, para quem pode ver os dados.*prioridade alta/);
    assert.match(l['Texto do aviso'], /^\[.+\]: \[.+\]$/);
    assert.ok(l['Se rodasse agora'], JSON.stringify(l));
    assert.match(l['Como fica'], /não roda nem avisa ninguém até você publicar e ligar/);
    assert.ok(!/financeiro\.|avisar_1|quem_ve/.test(JSON.stringify(acao.linhas)), JSON.stringify(acao.linhas));

    assert.equal((await confirmar(acao.vale)).lancado, true);
    const [d] = await definicoes();
    assert.deepEqual([d.tipo, d.situacao, d.rascunho.quando.hora], ['automacao', 'rascunho', 7]);
    assert.equal(await prisma().automacao.count(), 0);
    await publicar(d);
    const ligada = certo(await chamar('POST', '/plataforma/automacoes/ligar', x.token, { empresa_id: x.e1.id, operation_id: `op-${randomUUID()}`, definicao_id: d.id, ativo: true }));
    assert.equal(ligada.ativo, true);
  });

  test('mudar: antes e depois; duas ações não se confundem; o que não tem linha aparece pelo nome', async () => {
    const um = await cartao('automacao', [...VENCEM, { op: 'avisar', aviso: { titulo: 'Só para mim', texto: '{parceiro}', para: 'eu' } }]);
    assert.equal(um.volta.proposto, true, JSON.stringify(um.volta));
    assert.match(linhas(um.acao)['Avisa (ação 2)'], /Só para mim, só para quem criou/);
    assert.equal((await confirmar(um.acao.vale)).lancado, true);
    const [d] = await definicoes();
    const { acao } = await cartao('automacao', [{ op: 'no_horario', hora: 18, dias: [1, 5] }, { op: 'avisar', aviso: { id: 'avisar_1', categoria: 'financeiro' } }], { id: d.id });
    const l = linhas(acao);
    assert.equal(l.Automação, 'Contas que vencem');
    assert.equal(l.Quando, 'todo dia, às 07h → segunda e sexta, às 18h');
    assert.equal(l['Avisa (ação 2)'], undefined);
    assert.equal(l.Também, 'muda o que ela faz');
  });

  test('deixar um lançamento pronto: o cartão diz o que vai preenchido', async () => {
    const { volta, acao } = await cartao('automacao', [
      { op: 'definir_dados', dados: { nome: 'Revisão vencida' } }, { op: 'no_horario', hora: 6 }, { op: 'olhar_dados', fonte: 'patrimonio.preventivas' },
      { op: 'definir_condicao', condicao: { campo: 'bem', op: 'nao_vazio' } },
      { op: 'propor', proposta: { titulo: 'Revisão de {bem}', operacao: 'manutencao.confirmar', corpo: { bem_id: { campo: 'bem_id' }, tipo: 'PREVENTIVA', descricao: { texto: 'Revisão de {bem}' }, data: { hoje: true } } } },
    ]);
    assert.equal(volta.proposto, true, JSON.stringify(volta));
    const l = linhas(acao);
    assert.match(l['Deixa pronto'], /só grava com a confirmação de uma pessoa/);
    assert.match(l['Preenche com'], /bem: \[.+\]; descricao: Revisão de \[.+\]; data: hoje; plano: \[Plano\]; leitura: \[Leitura de agora\]$/, 'sem o plano, a revisão feita continuaria vencida (D-PROD-837)');
    assert.ok(Object.keys(l).some((k) => k.startsWith('Fixo: ')), JSON.stringify(l));
  });

  test('D-PROD-871: o responsável da manutenção no relatório, no aviso e no lançamento que fica pronto', async () => {
    const r = await cartao('relatorio', [
      { op: 'definir_nome', nome: 'Manutenções por responsável' }, { op: 'escolher_dados', fonte: 'Manutenções' }, { op: 'definir_periodo', periodo: 'mes_atual' },
      { op: 'definir_condicao', condicao: { campo: 'Situação', op: 'igual', valor: 'Aberta' } },
      { op: 'agrupar', grupos: ['Responsável'] }, { op: 'definir_colunas', colunas: [{ nome: 'Quantas', conta: 'contagem' }] },
    ]);
    assert.equal(r.volta.proposto, true, JSON.stringify(r.volta));
    assert.match(JSON.stringify(r.acao.linhas), /Responsável/);
    const quem = await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Ana Lima', login: `u-${randomUUID().slice(0, 8)}`, senha_hash: 'x' } });
    const a = await cartao('automacao', [
      { op: 'definir_dados', dados: { nome: 'Revisão com a Ana' } }, { op: 'no_horario', hora: 6 }, { op: 'olhar_dados', fonte: 'patrimonio.preventivas' }, { op: 'definir_condicao', condicao: { campo: 'bem', op: 'nao_vazio' } },
      { op: 'propor', proposta: { titulo: 'Revisão de {bem}', operacao: 'manutencao.confirmar', corpo: { bem_id: { campo: 'bem_id' }, tipo: 'PREVENTIVA', descricao: { texto: 'Revisão de {bem}' }, data: { hoje: true }, responsavel_usuario_id: quem.id } } },
    ]);
    assert.equal(a.volta.proposto, true, JSON.stringify(a.volta));
    const l = linhas(a.acao);
    assert.equal(l['Fixo: Responsável'], 'Ana Lima', JSON.stringify(l));
    const aviso = await cartao('automacao', [
      { op: 'definir_dados', dados: { nome: 'Sem responsável' } }, { op: 'no_horario', hora: 6 }, { op: 'olhar_dados', fonte: 'Manutenções', periodo: { tipo: 'ultimos_dias', dias: 30 } },
      { op: 'definir_condicao', condicao: { campo: 'Responsável', op: 'vazio' } }, { op: 'avisar', aviso: { titulo: 'Sem responsável', texto: '{Máquina ou bem}' } },
    ]);
    assert.equal(aviso.volta.proposto, true, JSON.stringify(aviso.volta));
  });

  test('nos módulos criados: um registro novo deixa pronto outro, e o que se repete vira lançamento com hora', async () => {
    const criado = async (documento) => {
      const { definicao } = certo(await chamar('POST', '/studio/definicoes', x.token, { operation_id: `op-${randomUUID()}`, documento: { formato: 1, tipo: 'modulo', ...documento } }), 201);
      await publicar(definicao);
      return definicao.id;
    };
    const pedido = await criado({ nome: 'Pedidos', campos: [{ id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente', obrigatorio: true }] });
    const entrega = await criado({ nome: 'Entregas', campos: [{ id: 'c_quem', tipo: 'texto_curto', rotulo: 'Quem recebe', obrigatorio: true }, { id: 'c_dia', tipo: 'data', rotulo: 'Dia' }, { id: 'c_situacao', tipo: 'situacao', rotulo: 'Situação', opcoes: [{ id: 'o_aberta', rotulo: 'Aberta' }] }] });
    const assinado = await criado({ nome: 'Vistorias', campos: [{ id: 'c_foto', tipo: 'foto', rotulo: 'Foto do bem', obrigatorio: true }] });
    const [F, OP] = [`studio.${pedido}`, `studio.${entrega}.criar`];

    const ia = antiga([usar('vocabulario_construcao', { tipo: 'automacao' }), usar('vocabulario_construcao', { tipo: 'automacao', dados: [F, OP] }), final()]);
    await perguntar('quando entrar um pedido, deixa a entrega pronta');
    const [v, pedidos] = [ia.voltou(0), ia.voltou(1)];
    assert.ok(ia.tamanho(0) < MAX_RESULTADO_CHARS_PADRAO && ia.tamanho(1) < MAX_RESULTADO_CHARS_PADRAO, `${ia.tamanho(0)} ${ia.tamanho(1)}`);
    // Com três controles já não cabe por extenso: cada um vai numa linha (D-PROD-833).
    const linha = (chave, id) => v[chave].find((l) => l.startsWith(id));
    assert.match(linha('fatos', F), /\(criado\|alterado\|excluido\): Pedidos/);
    assert.match(linha('lancamentos_que_deixa_prontos', OP), /: Lançar em Entregas$/);
    assert.match(linha('lancamentos_que_deixa_prontos', `studio.${assinado}.criar`), /nao_da_porque.*Foto do bem.*na tela/);
    assert.match(JSON.stringify(pedidos.campos_do_lancamento), /c_quem\*: Quem recebe.*o_aberta=Aberta/);

    const { volta, acao } = await cartao('automacao', [
      { op: 'definir_dados', dados: { nome: 'Entrega do pedido' } }, { op: 'quando_acontecer', fatos: [`${F}.criado`] }, { op: 'olhar_dados', fonte: F, so_do_fato: true },
      { op: 'propor', proposta: { titulo: 'Entrega de {c_cliente}', operacao: OP, corpo: { c_quem: { texto: '{c_cliente}' }, c_dia: { hoje: true }, c_situacao: 'o_aberta' } } },
    ]);
    assert.equal(volta.proposto, true, JSON.stringify(volta));
    const l = linhas(acao);
    assert.deepEqual([l['Preenche Quem recebe'], l['Preenche Situação'], l['Preenche Dia']], ['[Cliente]', 'Aberta', 'hoje']);
    assert.ok(!/c_cliente|c_quem|o_aberta|studio\./.test(JSON.stringify(acao.linhas)), JSON.stringify(acao.linhas));
    assert.equal((await confirmar(acao.vale)).lancado, true);

    const toda = await cartao('automacao', [
      { op: 'definir_dados', dados: { nome: 'Entrega de segunda' } }, { op: 'no_horario', hora: 6, mais_horas: [14], dias: [1] }, { op: 'olhar_so_o_fato' },
      { op: 'propor', proposta: { titulo: 'Entrega da semana', operacao: OP, corpo: { c_quem: 'Cooperativa', c_dia: { hoje: true } } } },
    ]);
    assert.equal(toda.volta.proposto, true, JSON.stringify(toda.volta));
    assert.deepEqual([linhas(toda.acao).Quando, linhas(toda.acao)['Preenche Quem recebe']], ['segunda, às 06h e 14h', 'Cooperativa']);
    // Mudar o que ela preenche aparece no cartão, com o antes e o depois.
    const [, , , d] = await definicoes();
    const muda = await cartao('automacao', [{ op: 'propor', proposta: { id: d.rascunho.entao[0].id, corpo: { ...d.rascunho.entao[0].corpo, c_situacao: undefined, c_quem: 'Cooperativa' } } }], { id: d.id });
    assert.equal(linhas(muda.acao)['Preenche Quem recebe'], '[Cliente] → Cooperativa', JSON.stringify(muda.volta));
    assert.equal(linhas(muda.acao).Também, undefined, JSON.stringify(muda.acao?.linhas));
    // O que o módulo exige e falta volta à IA pelo nome.
    const falta = await cartao('automacao', [{ op: 'definir_dados', dados: { nome: 'X' } }, { op: 'no_horario', hora: 6 }, { op: 'olhar_so_o_fato' }, { op: 'propor', proposta: { titulo: 'X', operacao: OP, corpo: { c_situacao: 'o_nada' } } }]);
    assert.match(JSON.stringify(falta.volta), /Quem recebe/);
  });

  test('o cadastro citado pelo código aparece pelo nome; código inventado ou trocado volta à IA', async () => {
    const [sal, racao] = [await produto('Sal mineral'), await produto('Ração')];
    const criado = async (documento) => {
      const { definicao } = certo(await chamar('POST', '/studio/definicoes', x.token, { operation_id: `op-${randomUUID()}`, documento: { formato: 1, tipo: 'modulo', ...documento } }), 201);
      await publicar(definicao);
      return definicao.id;
    };
    const uso = await criado({ nome: 'Usos', campos: [{ id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Insumo', obrigatorio: true }] });
    const [F, OP] = [`studio.${uso}`, `studio.${uso}.criar`];

    const DE_UM = [{ op: 'definir_nome', nome: 'Só o sal' }, { op: 'escolher_dados', fonte: 'cadastros.produtos' }, { op: 'definir_colunas', colunas: ['nome'] }];
    const um = await cartao('relatorio', [...DE_UM, { op: 'recortar', recorte: { produto_id: sal.id } }]);
    assert.equal(linhas(um.acao)['Só de'], 'Produto: Sal mineral', JSON.stringify(um.volta));
    assert.equal((await confirmar(um.acao.vale)).lancado, true);
    const d = (await definicoes()).at(-1);
    assert.equal(d.rascunho.recorte.produto_id, sal.id);
    const troca = await cartao('relatorio', [{ op: 'recortar', recorte: { produto_id: racao.id } }], { id: d.id });
    assert.equal(linhas(troca.acao)['Só de'], 'Produto: Sal mineral → Produto: Ração');
    assert.equal(linhas(troca.acao).Também, undefined);

    const filtrado = await cartao('relatorio', [{ op: 'definir_nome', nome: 'Usos do sal' }, { op: 'escolher_dados', fonte: F }, { op: 'definir_colunas', colunas: ['c_produto_nome'] }, { op: 'definir_condicao', condicao: { ou: [{ campo: 'c_produto', op: 'em', valor: [sal.id, racao.id] }, { campo: 'c_produto', op: 'vazio' }] } }]);
    assert.equal(linhas(filtrado.acao).Filtro, 'Insumo é um de Sal mineral e Ração ou Insumo está vazio', JSON.stringify(filtrado.volta));

    for (const alteracoes of [[...DE_UM, { op: 'definir_nome', nome: 'Outro' }, { op: 'recortar', recorte: { produto_id: 'nao_existe' } }], [{ op: 'definir_nome', nome: 'X' }, { op: 'escolher_dados', fonte: F }, { op: 'definir_colunas', colunas: ['c_produto_nome'] }, { op: 'definir_condicao', condicao: { campo: 'c_produto', op: 'igual', valor: 'Sal mineral' } }]]) {
      const { volta, acao } = await cartao('relatorio', alteracoes);
      assert.deepEqual([acao, volta.problemas?.[0]?.codigo], [undefined, 'cadastro_nao_achado'], JSON.stringify(volta));
    }

    const regra = (id, rotulo) => [
      { op: 'definir_dados', dados: { nome: 'Sal do mês' } }, { op: 'no_horario', hora: 7, mais_horas: [17], dias_do_mes: [1, 31] },
      { op: 'olhar_dados', fonte: 'cadastros.produtos', recorte: { produto_id: sal.id } }, { op: 'definir_condicao', condicao: { campo: 'nome', op: 'nao_vazio' } },
      { op: 'avisar', aviso: { titulo: 'Conferir o sal', texto: '{nome}' } }, { op: 'propor', proposta: { titulo: 'Uso de {nome}', operacao: OP, corpo: { c_produto: { id, rotulo } } } },
    ];
    const { volta, acao } = await cartao('automacao', regra(racao.id, 'ração'));
    const l = linhas(acao);
    assert.deepEqual([l.Quando, l['Só de'], l['Preenche Insumo (ação 2)']], ['dia 1 e 31 de cada mês, às 07h e 17h', 'Produto: Sal mineral', 'Ração'], JSON.stringify([volta, acao?.linhas]));
    assert.ok(![sal.id, racao.id].some((t) => JSON.stringify(acao.linhas).includes(t)), JSON.stringify(acao.linhas));
    assert.equal((await cartao('automacao', regra('nao_existe', 'Ração'))).volta.problemas?.[0]?.codigo, 'cadastro_nao_achado');
    const trocado = (await cartao('automacao', regra(racao.id, 'Sal mineral'))).volta.problemas?.[0];
    assert.deepEqual([trocado?.codigo, /é de "Ração", e não de "Sal mineral"/.test(trocado?.mensagem)], ['cadastro_trocado', true]);
  });

  test('quem não é administrador não monta automação', async () => {
    const comum = await x.conta({ modulos_permitidos: ['mak-ia'], permissoes_telas: [{ tela_id: 'mak-ia-chat', visualizar: true }, { tela_id: 'mak-studio', visualizar: true, configurar: true, acoes: ['visualizar', 'configurar'] }] });
    process.env[CHAVE] = `${x.admId},${comum.id}`;
    const ia = antiga([propor('automacao', VENCEM), final()]);
    const r = await perguntar('me avise das contas', comum.token);
    assert.deepEqual(r.acoes ?? [], []);
    assert.match(JSON.stringify(ia.voltou(0)), /só o administrador|não tem permissão/);
  });
});

describe('campos novos num cadastro que já existe', () => {
  const REGISTRO = [{ op: 'definir_cadastro', cadastro: 'Produtos' }, { op: 'adicionar_campo', tipo: 'texto_curto', rotulo: 'Registro no ministério', filtro: true }];

  test('do pedido ao campo na ficha: cria, publica pela tela e o produto guarda o valor', async () => {
    const ia = antiga([usar('vocabulario_construcao', { tipo: 'extensao' }), propor('extensao', REGISTRO), final()]);
    const [acao] = (await perguntar('põe um campo de registro no ministério nos produtos')).acoes ?? [];
    const v = ia.voltou(0);
    assert.ok(ia.tamanho(0) < MAX_RESULTADO_CHARS_PADRAO, String(ia.tamanho(0)));
    assert.deepEqual(v.cadastros_que_aceitam.map((c) => c.cadastro).sort(), ['abastecimento', 'atividade', 'bem_patrimonial', 'entrada_animais', 'local_estoque', 'parceiro', 'produto', 'setor']);
    assert.ok(!v.tipos.foto && !v.tipos.subtabela);
    assert.equal(ia.voltou(1).proposto, true, JSON.stringify(ia.voltou(1)));
    const l = linhas(acao);
    assert.deepEqual([l.Cadastro, l['Registro no ministério']], ['Produto', 'Texto curto']);
    assert.match(l['Como fica'], /só aparecem na ficha e na tabela de Produto quando você publicar/);
    assert.equal((await confirmar(acao.vale)).lancado, true);
    const [d] = await definicoes();
    assert.deepEqual([d.tipo, d.nome, d.rascunho.alvo], ['extensao', 'Produto', 'produto']);
    await publicar(d);
    const p = await produto('Herbicida');
    const lista = certo(await chamar('GET', `/produtos?empresa_id=${x.e1.id}`, x.token));
    const lido = (lista.items ?? lista).find((i) => i.id === p.id);
    assert.deepEqual([lido.extras, lido.extras_versao], [{}, 1]);
  });

  test('o cadastro que já tem campos é mudado, não recusado; arquivado, a pessoa sabe o que fazer', async () => {
    const um = await cartao('extensao', REGISTRO);
    assert.equal((await confirmar(um.acao.vale)).lancado, true);
    const dois = await cartao('extensao', [REGISTRO[0], { op: 'adicionar_campo', campo: { tipo: 'lista', rotulo: 'Classe', opcoes: ['I', 'II'] } }]);
    assert.equal(dois.volta.proposto, true, JSON.stringify(dois.volta));
    assert.deepEqual([linhas(dois.acao)['Campos novos em'], linhas(dois.acao).Classe], ['Produto', 'campo novo: Lista de opções; I, II']);
    assert.equal(linhas(dois.acao)['Registro no ministério'], undefined);
    assert.equal((await confirmar(dois.acao.vale)).lancado, true);
    const [d, ...resto] = await definicoes();
    assert.deepEqual([resto.length, d.rascunho.campos.length], [0, 2]);

    await prisma().definicao.update({ where: { cliente_id_id: { cliente_id: x.c, id: d.id } }, data: { situacao: 'arquivado' } });
    assert.match(JSON.stringify((await cartao('extensao', REGISTRO)).volta.problemas), /arquivados.*ativar de novo/);
  });

  test('o que o cadastro não aceita volta com o motivo', async () => {
    for (const [alteracoes, motivo] of [
      [[{ op: 'definir_cadastro', cadastro: 'lotes' }, REGISTRO[1]], /escolha um cadastro que aceite campos novos/],
      [[REGISTRO[0], { op: 'adicionar_campo', campo: { tipo: 'foto', rotulo: 'Rótulo' } }], /só existe em módulo criado/],
      [[REGISTRO[0], { op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'Marca' } }], /já é um campo deste cadastro/],
      [[REGISTRO[0]], /pelo menos um campo/],
      [[REGISTRO[1]], /escolha um cadastro/],
    ]) {
      const { volta, acao } = await cartao('extensao', alteracoes);
      assert.equal(acao, undefined, String(motivo));
      assert.match(JSON.stringify(volta.problemas), motivo);
    }
    // "máquinas", "Depósito": como a pessoa fala.
    for (const [dito, nome] of [['máquinas', 'Máquina, veículo ou implemento'], ['Depósito', 'Depósito'], ['fazenda ou setor', null], ['setores', null]]) {
      const { volta, acao } = await cartao('extensao', [{ op: 'definir_cadastro', cadastro: dito }, REGISTRO[1]]);
      if (nome) assert.equal(linhas(acao).Cadastro, nome, JSON.stringify(volta));
    }
  });
});

describe('o indicador que a pessoa cria, com meta (D-PROD-834)', () => {
  const GASTO = [
    { op: 'definir_nome', nome: 'Gasto do mês' }, { op: 'escolher_dados', fonte: 'Contas a pagar e a receber' }, { op: 'definir_periodo', periodo: 'este mês' },
    { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, { op: 'agrupar', grupos: ['parceiro'] }, { op: 'definir_colunas', colunas: [{ nome: 'Total', conta: 'soma', campo: 'valor' }] },
  ];
  const indicadorNoCartao = async (indicador, extra) => { const { volta, acao } = await cartao('relatorio', [...(extra ? [] : GASTO), { op: 'definir_indicador', ...indicador }], extra); assert.equal(volta.proposto, true, JSON.stringify(volta)); return linhas(acao).Indicador; };
  const passouDaMeta = (se, extra = {}, texto = 'São {Valor}, e a meta é {Meta}') => cartao('automacao', [
    { op: 'definir_nome', nome: 'Passou' }, { op: 'no_horario', hora: 7 }, { op: 'olhar_indicador', indicador: 'Quantos produtos', ...extra }, { op: 'definir_condicao', condicao: se }, { op: 'avisar', aviso: { titulo: 'Passou da meta', texto, categoria: 'estoque' } },
  ]);

  test('a meta como se fala, e o cartão com o ponto do milhar', async () => {
    for (const [indicador, escrito] of [
      [{ indicador: 'Total' }, 'o total de Total'],
      [{ indicador: { coluna: 'Total', meta: { valor: 5000, quando: 'até' } } }, 'o total de Total, com meta: até 5.000'],
      [{ indicador: { coluna: 'Total', meta: { valor: 'R$ 5.000', quando: 'no máximo' } } }, 'o total de Total, com meta: até 5.000'],
      [{ coluna: 'Total', meta: { valor: '5.000,50', quando: 'A partir de' } }, 'o total de Total, com meta: a partir de 5.000,50'],
    ]) assert.equal(await indicadorNoCartao(indicador), escrito, JSON.stringify(indicador));
    const { volta, acao } = await cartao('relatorio', [...GASTO, { op: 'definir_indicador', indicador: { coluna: 'Total', meta: 5000 } }]);
    assert.equal(acao, undefined, 'sem dizer se é teto ou alvo, não se escolhe por ela');
    assert.match(JSON.stringify(volta.problemas), /ate ou a_partir/);
  });

  test('a meta de um indicador que já vem pronto, como se fala; mudar uma não apaga a outra (D-PROD-854)', async () => {
    const comMetas = async (metas) => { const { volta, acao } = await cartao('relatorio', [...GASTO, { op: 'escolher_indicadores', ids: ['A pagar no período'], metas }]); assert.equal(volta.proposto, true, JSON.stringify(volta)); return linhas(acao)['No alto']; };
    for (const valor of ['50.000', 50000, 'R$ 50.000,00']) assert.match(await comMetas({ 'A pagar no período': { valor, quando: 'no máximo' } }), /\(meta: até 50\.000(,00)?\)$/, String(valor));
  });

  test('o aviso que abre um relatório, pelo nome dele (D-PROD-850)', async () => {
    const toda = (relatorio) => cartao('automacao', [{ op: 'definir_nome', nome: 'Gasto da semana' }, { op: 'no_horario', hora: 7, dias: ['segunda'] }, { op: 'avisar', aviso: { titulo: 'O gasto da semana', texto: 'Veja no relatório', juntar: true, relatorio } }]);
    const motivo = async (/** @type {string} */ r) => JSON.stringify((await toda(r)).volta.problemas);
    assert.match(await motivo('gasto do mês'), /não há o relatório.*monte o relatório antes/);
    const { acao: relatorio } = await cartao('relatorio', GASTO);
    await confirmar(relatorio.vale);
    assert.match(await motivo('gasto do mês'), /só se abre por um aviso depois de publicado/);
    await publicar((await definicoes())[0]);
    assert.match(await motivo('outro'), /Há: Gasto do mês/);
    const ia = antiga([usar('vocabulario_construcao', { tipo: 'automacao', procurar: 'gasto' }), final()]);
    await perguntar('que relatório um aviso abre?');
    assert.match(JSON.stringify(ia.voltou(0).relatorios_do_aviso), /Gasto do mês/);
    const { volta, acao } = await toda('gasto do mês');
    assert.ok(acao, JSON.stringify(volta));
    assert.match(linhas(acao).Avisa, /abrindo o relatório "Gasto do mês"$/);
    await confirmar(acao.vale);
    const daRegra = (await definicoes()).find((d) => d.tipo === 'automacao');
    assert.ok(daRegra);
  });

  test('mudar só a meta guarda a coluna e o teto; tirar só a meta deixa o indicador', async () => {
    const { acao } = await cartao('relatorio', [...GASTO, { op: 'definir_indicador', indicador: { coluna: 'Total', meta: { valor: '5000', quando: 'ate' } } }]);
    await confirmar(acao.vale);
    const [{ id }] = await definicoes();
    const antes = 'o total de Total, com meta: até 5.000 → ';
    assert.equal(await indicadorNoCartao({ indicador: { meta: { valor: 7000 } } }, { id }), `${antes}o total de Total, com meta: até 7.000`);
    assert.equal(await indicadorNoCartao({ indicador: { coluna: 'Total' } }, { id }), `${antes}o total de Total`);
    assert.equal(await indicadorNoCartao({ indicador: null }, { id }), `${antes}sai`);
  });

  test('"como está a minha meta?" e "avisa quando passar": o valor de verdade, pelo nome', async () => {
    const vazio = antiga([usar('calcular_dados', { indicadores: [] }), final()]);
    await perguntar('como está a minha meta?');
    assert.match(vazio.voltou(0).observacao, /ainda não criou.*Custo de combustível/);

    await produto('Sal'); await produto('Ureia'); await produto('Milho');
    const { volta, acao } = await cartao('relatorio', [{ op: 'definir_nome', nome: 'Quantos produtos' }, { op: 'escolher_dados', fonte: 'Produtos' }, { op: 'agrupar', grupos: ['Unidade de estoque'] }, { op: 'definir_colunas', colunas: [{ nome: 'Quantos', conta: 'contagem' }] }, { op: 'definir_indicador', indicador: { coluna: 'Quantos', meta: { valor: 2, quando: 'teto' } } }]);
    assert.ok(acao, JSON.stringify(volta));
    await confirmar(acao.vale);
    assert.match(JSON.stringify((await passouDaMeta({ campo: 'valor', op: 'maior', valor: { campo: 'meta' } })).volta.problemas), /\\?"Quantos produtos\\?" só serve de indicador.*depois de publicado/, 'rascunho ainda não é indicador');
    await publicar((await definicoes())[0]);

    const existem = await prisma().produto.count({ where: { cliente_id: x.c, empresa_id: x.e1.id } });
    const ia = antiga([usar('calcular_dados', { indicadores: ['quantos produtos'] }), usar('calcular_dados', { indicadores: [], alteracoes: GASTO }), usar('calcular_dados', { indicadores: ['Custo de combustível'], periodo: { tipo: 'mês passado' }, comparar: 'periodo_anterior' }), usar('calcular_dados', { indicadores: ['mortes por raio'] }), usar('vocabulario_construcao', { tipo: 'automacao', procurar: 'quantos produtos' }), final()]);
    await perguntar('como está a minha meta?');
    const [i] = ia.voltou(0).indicadores;
    assert.deepEqual([i.nome, i.valor, i.periodo, i.meta.alvo, i.meta.situacao], ['Quantos produtos', String(existem), 'situação de agora', 'até 2', 'passou da meta']);
    assert.match(ia.voltou(1).erro, /alteracoes, para fazer uma conta, ou indicadores/);
    assert.deepEqual([ia.voltou(2).indicadores[0].valor.replace(/\s/g, ' '), ia.voltou(2).indicadores[0].periodo, ia.voltou(2).indicadores[0].antes.periodo], ['R$ 0,00', '01/05/2027 a 31/05/2027', '01/04/2027 a 30/04/2027']);
    assert.match(ia.voltou(3).erro, /não achei o indicador.*Quantos produtos/);
    assert.equal(ia.voltou(4).indicadores[0].meta, 'até 2');

    for (const [n, valor] of [['1.5', 'até 1,5'], ['1.125', 'até 1,125']]) {
      const { acao: outra } = await cartao('relatorio', [{ op: 'definir_nome', nome: `Quebrada ${n}` }, { op: 'escolher_dados', fonte: 'Produtos' }, { op: 'agrupar', grupos: ['Ativo'] }, { op: 'definir_colunas', colunas: [{ nome: 'Quantos', conta: 'contagem' }] }, { op: 'definir_indicador', indicador: { coluna: 'Quantos', meta: { valor: n, quando: 'ate' } } }]);
      await confirmar(outra.vale);
      await publicar((await definicoes()).at(-1));
      const lida = antiga([usar('calcular_dados', { indicadores: [`Quebrada ${n}`] }), final()]);
      await perguntar('e esta?');
      assert.equal(lida.voltou(0).indicadores[0].meta.alvo, valor, 'a meta quebrada não se arredonda');
    }

    for (const se of [{ campo: 'valor', op: 'maior', valor: { campo: 'meta' } }, { campo: 'Valor', op: '>', valor: 'Meta' }, { campo: 'Quantos produtos', op: 'maior', valor: { campo: 'Meta' } }]) {
      const { volta, acao: a } = await passouDaMeta(se);
      assert.equal(volta.proposto, true, JSON.stringify(volta));
      const l = linhas(a);
      assert.deepEqual([l.Se, l['Texto do aviso']], ['Quantos produtos maior que Meta', 'São [Quantos produtos], e a meta é [Meta]']);
      assert.match(JSON.stringify(a.linhas), new RegExp(`São ${existem}, e a meta é 2`), 'a simulação mostra o aviso pronto');
    }
  });

  test('a meta em dinheiro, na moeda da fazenda, e só entre as que ela criou', async () => {
    const { acao } = await cartao('relatorio', [...GASTO, { op: 'definir_indicador', indicador: { coluna: 'Total', meta: { valor: '5000', quando: 'ate' } } }]);
    await confirmar(acao.vale);
    await publicar((await definicoes())[0]);
    const ia = antiga([usar('calcular_dados', { indicadores: [] }), final()]);
    await perguntar('minhas metas');
    assert.deepEqual(ia.voltou(0).indicadores.map((i) => [i.nome, i.meta.alvo.replace(/\s/g, ' '), i.meta.situacao]), [['Gasto do mês', 'até R$ 5.000,00', 'dentro da meta']]);
  });
});

describe('relatório cruzado, cocho e compra de animais (D-PROD-834, com 841 e 842)', () => {
  test('uma coluna para cada mês, do jeito que se fala, e volta a linhas', async () => {
    const base = [{ op: 'definir_nome', nome: 'Por mês' }, { op: 'escolher_dados', fonte: 'Contas a pagar e a receber' }, { op: 'definir_periodo', periodo: 'este ano' }, { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, { op: 'agrupar', grupos: ['Parceiro', { campo: 'Vencimento', por: 'mês' }] }, { op: 'definir_colunas', colunas: [{ nome: 'Total', conta: 'soma', campo: 'valor' }] }];
    for (const grupo of ['vencimento_mes', 'vencimento', 'Vencimento por mês', 'mês', { campo: 'Vencimento', por: 'mes' }]) assert.match(linhas((await cartao('relatorio', [...base, { op: 'cruzar', grupo }])).acao)?.Cruza ?? '', /uma coluna para cada vencimento, por mês/, JSON.stringify(grupo));
    const { acao } = await cartao('relatorio', [...base, { op: 'cruzar', grupo: 'mês' }]);
    await confirmar(acao.vale);
    const [{ id }] = await definicoes();
    assert.match(linhas((await cartao('relatorio', [{ op: 'cruzar', grupo: null }], { id })).acao).Cruza, /→ sai$/);
    assert.match(JSON.stringify((await cartao('relatorio', [...base.map((a) => (a.op === 'definir_nome' ? { ...a, nome: 'Outro' } : a)), { op: 'cruzar', grupo: 'Situação' }])).volta.problemas), /precisa estar entre os grupos/);
  });

  test('a conta sem guardar traz cada coluna com o nome dela, e aceita o nome de um relatório que já existe', async () => {
    await produto('Sal'); await produto('Ureia'); const oleo = await produto('Óleo');
    await prisma().produto.update({ where: { id: oleo.id }, data: { unidade_principal_estoque: 'L' } });
    const conta = [{ op: 'definir_nome', nome: 'Produtos' }, { op: 'escolher_dados', fonte: 'Produtos' }, { op: 'agrupar', grupos: ['Ativo', 'Unidade de estoque'] }, { op: 'cruzar', grupo: 'Unidade de estoque' }, { op: 'definir_colunas', colunas: [{ nome: 'Quantos', conta: 'contagem' }] }];
    await confirmar((await cartao('relatorio', conta)).acao.vale);
    const ia = antiga([usar('calcular_dados', { alteracoes: conta }), final()]);
    await perguntar('quantos produtos por unidade?');
    const v = ia.voltou(0);
    assert.equal(v.calculado, true, JSON.stringify(v));
    const existem = async (unidade) => prisma().produto.count({ where: { cliente_id: x.c, empresa_id: x.e1.id, ...(unidade ? { unidade_principal_estoque: unidade } : {}) } });
    const nomes = Object.keys(v.total).filter((k) => k.startsWith('Quantos'));
    assert.equal(nomes.length, 3, JSON.stringify(v.total));
    assert.equal(v.total['Quantos, ao todo'], String(await existem()));
    assert.deepEqual(nomes.filter((k) => !/ao todo/.test(k)).map((k) => v.total[k]).sort(), [String(await existem('L')), String(await existem() - await existem('L'))].sort());
  });

  test('avisar do cocho vazio e da compra cara, só do que acabou de acontecer', async () => {
    const aviso = async (fato, fonte, condicao, titulo) => { const { volta, acao } = await cartao('automacao', [{ op: 'definir_nome', nome: titulo }, { op: 'quando_acontecer', fato }, { op: 'olhar_dados', fonte, so_do_fato: true }, { op: 'definir_condicao', condicao }, { op: 'avisar', aviso: { titulo, texto: '{Pasto}', categoria: 'pecuaria' } }]); assert.equal(volta.proposto, true, JSON.stringify(volta)); return linhas(acao); };
    const cocho = await aviso('Um cocho foi lido', 'Leituras de cocho', { campo: 'Como estava', op: 'igual', valor: 'Vazio' }, 'Cocho {Cocho} vazio');
    assert.deepEqual([cocho.Se, cocho.Avisa], ['Como estava é Vazio', 'Cocho [Cocho] vazio, para quem pode ver os dados, um por registro']);
    const compra = await aviso('Animais entraram na fazenda', 'Compras e entradas de animais', { e: [{ campo: 'Motivo', op: 'igual', valor: 'compra' }, { campo: 'Custo por arroba', op: '>', valor: 320 }] }, 'Compra a {Custo por arroba}');
    assert.match(compra.Se, /Motivo é Compra e Custo por arroba maior que/);
  });
});

describe('relatório e automação como se fala (D-PROD-835)', () => {
  const ABASTECIMENTOS = [{ op: 'escolher_dados', fonte: 'Abastecimentos' }, { op: 'definir_periodo', periodo: 'este ano' }];
  const cartaoDo = async (tipo, alteracoes) => { const { volta, acao } = await cartao(tipo, [{ op: 'definir_nome', nome: `Pedido ${numero++}` }, ...alteracoes]); assert.equal(volta.proposto, true, JSON.stringify(volta)); return linhas(acao); };
  const recusa = async (tipo, alteracoes) => { const { volta, acao } = await cartao(tipo, [{ op: 'definir_nome', nome: 'Pedido' }, ...alteracoes]); assert.equal(acao, undefined); return volta.problemas.map((p) => p.mensagem); };

  test('a ordem dita ao lado do campo vale; antes, "do maior para o menor" virava o contrário', async () => {
    const lista = [...ABASTECIMENTOS, { op: 'definir_colunas', colunas: ['Data', 'Custo'] }];
    assert.equal((await cartaoDo('relatorio', [...lista, { op: 'ordenar', por: 'Data', sentido: 'desc' }])).Ordem, 'Data, do maior para o menor');
    assert.equal((await cartaoDo('relatorio', [...lista, { op: 'ordenar', por: ['Data', { coluna: 'Custo', sentido: 'asc' }], sentido: 'do maior para o menor' }])).Ordem, 'Data, do maior para o menor e Custo, do menor para o maior');
    assert.equal((await cartaoDo('relatorio', [...lista, { op: 'ordenar', por: ['Custo desc', 'Data'] }])).Ordem, 'Custo, do maior para o menor e Data, do menor para o maior');
    assert.match((await recusa('relatorio', [...lista, { op: 'ordenar', por: 'Litros' }]))[0], /não há a coluna Litros; as colunas são: Data \(.*Custo \(/);
    // O período junto da lista de dados, como se faz na automação.
    assert.match((await cartaoDo('relatorio', [{ op: 'escolher_dados', fonte: 'Abastecimentos', periodo: 'este mês' }, { op: 'definir_colunas', colunas: ['Data'] }])).Dados, /este mês/);
  });

  test('conta, mês, período, comparação e gráfico', async () => {
    const mes = await cartaoDo('relatorio', [...ABASTECIMENTOS, { op: 'agrupar', grupos: ['Máquina ou veículo', 'Unidade', 'mês'] }, { op: 'definir_colunas', colunas: [{ nome: 'Litros', conta: 'somar', campo: 'Quantidade' }] }, { op: 'cruzar', grupo: 'mês' }, { op: 'definir_grafico', grafico: 'colunas' }]);
    assert.deepEqual([mes['Agrupa por'], mes['Coluna Litros'], mes['Gráfico']], ['Máquina ou veículo, Unidade e Data por mês', 'soma de Quantidade', 'colunas, de Litros']);
    const intervalo = await cartaoDo('relatorio', [ABASTECIMENTOS[0], { op: 'definir_periodo', de: '01/01/2027', ate: '31/1/2027', comparar: 'mesmo período do ano passado' }, { op: 'definir_colunas', colunas: ['Data', { campo: 'Custo', total: 'média' }] }, { op: 'mostrar', limite: '10' }]);
    assert.match(intervalo.Dados, /de 01\/01\/2027 a 31\/01\/2027/);
    assert.match(`${intervalo['Compara com']} ${intervalo.Mostra} ${intervalo['Coluna Custo']}`, /mesmo período do ano anterior.*10 primeiras.*média/);
    // O mês passado só é "o período anterior" quando o período é um mês.
    assert.equal((await cartaoDo('relatorio', [ABASTECIMENTOS[0], { op: 'definir_periodo', periodo: 'este mês', comparar: 'mês passado' }, { op: 'definir_colunas', colunas: ['Data', 'Custo'] }]))['Compara com'], 'o período anterior');
    assert.match((await recusa('relatorio', [...ABASTECIMENTOS.slice(0, 1), { op: 'definir_periodo', periodo: 'este ano', comparar: 'mês passado' }, { op: 'definir_colunas', colunas: ['Data', 'Custo'] }])).join(), /comparar com/);
  });

  test('dias, horas, categoria e para quem', async () => {
    const quando = async (h) => (await cartaoDo('automacao', [{ op: 'no_horario', ...h }, { op: 'olhar_so_o_fato' }, { op: 'avisar', aviso: { titulo: 'Oi', texto: 'x', categoria: 'Pendência', para: 'todos', prioridade: 'Alta' } }]));
    for (const [h, escrito] of [
      [{ hora: '7h', dias: 'segunda a sexta' }, 'segunda, terça, quarta, quinta e sexta, às 07h'], [{ hora: ['18h', '7h'], dias: ['sábado', 'domingo'] }, 'sábado e domingo, às 07h e 18h'], [{ hora: 7, dias: 'segundas-feiras e quintas' }, 'segunda e quinta, às 07h'],
      [{ hora: 7, dias: 'sexta a segunda' }, /sexta.*sábado.*domingo|segunda.*sexta/], [{ hora: 'meio-dia', dias_do_mes: 'dia 5 e 20' }, 'dia 5 e 20 de cada mês, às 12h'], [{ hora: 7, dias: 'todos os dias' }, 'todo dia, às 07h'],
      [{ hora: '7 da manhã', dias: 'dias úteis' }, 'segunda, terça, quarta, quinta e sexta, às 07h'], [{ hora: '7 da noite' }, 'todo dia, às 19h'], [{ hora: '12 da tarde' }, 'todo dia, às 12h'],
    ]) { const l = await quando(h); if (typeof escrito === 'string') assert.equal(l.Quando, escrito); else assert.match(l.Quando, escrito); assert.equal(l.Avisa, 'Oi, para quem pode ver os dados, num aviso só, prioridade alta'); }
    for (const h of [{ hora: '7:30' }, { hora: 7, dias: 'dia sim, dia não' }]) assert.equal((await recusa('automacao', [{ op: 'no_horario', ...h }, { op: 'olhar_so_o_fato' }, { op: 'avisar', aviso: { titulo: 'Oi', texto: 'x', categoria: 'pendencia' } }])).length, 1, JSON.stringify(h));
  });

  test('o valor da regra como se fala: dinheiro, data, hoje, lista e o sinal por extenso', async () => {
    const filtro = async (condicao) => (await cartaoDo('relatorio', [{ op: 'escolher_dados', fonte: 'Contas a pagar e a receber' }, { op: 'definir_periodo', periodo: 'este ano' }, { op: 'definir_colunas', colunas: ['Valor'] }, { op: 'definir_condicao', condicao }])).Filtro;
    for (const [condicao, escrito] of [
      [{ campo: 'Valor', op: 'maior que', valor: 'R$ 1.000' }, 'Valor maior que 1000'], [{ campo: 'Valor', op: '>', valor: '1.000,50' }, 'Valor maior que 1000,50'], [{ campo: 'Vencimento', op: '<', valor: '31/12/2027' }, 'Vencimento menor que 31/12/2027'],
      [{ campo: 'Vencimento', op: 'menor que', valor: 'hoje' }, 'Vencimento menor que hoje'], [{ campo: 'Descrição', op: 'contém', valor: 'diesel' }, 'Descrição contém diesel'], [{ campo: 'Parceiro', op: 'igual', valor: ['A', 'B'] }, 'Parceiro é um de A e B'],
    ]) assert.equal(await filtro(condicao), escrito);
    assert.match((await recusa('relatorio', [{ op: 'escolher_dados', fonte: 'Contas a pagar e a receber' }, { op: 'definir_periodo', periodo: 'este ano' }, { op: 'definir_colunas', colunas: ['Valor'] }, { op: 'definir_condicao', condicao: { campo: 'Situação', op: 'igual', valor: 'Perdida' } }]))[0], /opção desconhecida: Perdida\. As opções: Situação: .*\(ABERTO\)/i);
  });

  test('mudar só um pedaço do que já existe guarda o resto', async () => {
    const r = await cartao('relatorio', [{ op: 'definir_nome', nome: 'Gastos' }, { op: 'escolher_dados', fonte: 'Contas a pagar e a receber' }, { op: 'definir_periodo', periodo: 'este mês' }, { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, { op: 'agrupar', grupos: ['Parceiro'] }, { op: 'definir_colunas', colunas: [{ nome: 'Total', conta: 'soma', campo: 'Valor' }, { nome: 'Quantas', conta: 'quantos' }] }]);
    await confirmar(r.acao.vale);
    const rel = (await definicoes()).at(-1).id;
    const nome = linhas((await cartao('relatorio', [{ op: 'coluna', coluna: { id: 'Total', nome: 'Gasto' } }], { id: rel })).acao);
    assert.equal(nome['Coluna Gasto'], 'soma de Valor');
    assert.equal((await cartao('relatorio', [{ op: 'coluna', coluna: { nome: 'Média', conta: 'média', campo: 'Valor' }, antes_de: 'Quantas' }], { id: rel })).volta.proposto, true);

    const a = await cartao('automacao', [{ op: 'definir_nome', nome: 'Muito a pagar' }, { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'Contas a pagar e a receber', periodo: 'próximos 3 dias' }, { op: 'agrupar', campos: ['Parceiro', 'Moeda', 'Pagar ou receber'], contas: [{ nome: 'Total', conta: 'soma', campo: 'Valor' }] }, { op: 'definir_condicao', condicao: { e: [{ campo: 'Pagar ou receber', op: 'igual', valor: 'A pagar' }, { campo: 'Total', op: 'maior', valor: 'R$ 1.000' }] } }, { op: 'avisar', aviso: { titulo: 'Contas', texto: '{Parceiro}: {Total}', categoria: 'financeiro' } }]);
    assert.equal(a.volta.proposto, true, JSON.stringify(a.volta));
    assert.equal(linhas(a.acao).Se, 'Pagar ou receber é A pagar e Total maior que 1000');
    await confirmar(a.acao.vale);
    const { id } = (await definicoes()).at(-1);
    const muda = async (x) => { const { volta, acao } = await cartao('automacao', x, { id }); assert.equal(volta.proposto, true, JSON.stringify(volta)); return linhas(acao); };
    for (const x of [{ op: 'olhar_dados', periodo: 'próximos 7 dias' }, { op: 'olhar_dados', fonte: 'financeiro.titulos', periodo: 'próximos 7 dias' }]) {
      const l = await muda([x]);
      assert.match(l['O que olha'], /próximos 3 dias → .*próximos 7 dias/);
      assert.deepEqual([l['Junta por'], l.Se], [undefined, undefined], 'a soma e a condição não mudam');
    }
    const texto = await muda([{ op: 'avisar', aviso: { texto: '{Total} a {Parceiro}' } }]);
    assert.deepEqual([texto['Texto do aviso'], texto.Avisa], ['[Parceiro]: [Total] → [Total] a [Parceiro]', undefined], 'é o mesmo aviso, e não um segundo');
  });

  test('o que não se acha volta com o parecido, e o aviso não sai com chaves escritas', async () => {
    const m = await recusa('relatorio', [ABASTECIMENTOS[0], { op: 'definir_periodo', periodo: 'esta semana' }, { op: 'definir_colunas', colunas: ['Máquina', 'Litros'] }]);
    assert.match(m.join('\n'), /período desconhecido; use um de: hoje.*ultimos_dias com dias 7/);
    assert.match(m.join('\n'), /Máquina\. Parecidos: Máquina ou veículo \(bem\)/);
    assert.match(m.join('\n'), /Litros\. Os campos são: .*Quantidade \(quantidade\)/);
    assert.match((await recusa('relatorio', [{ op: 'escolher_dados', fonte: 'Contas a pagar' }, { op: 'definir_colunas', colunas: ['Valor'] }]))[0], /Parecidos: Contas a pagar e a receber \(financeiro\.titulos\)/);
    const aviso = (texto) => [{ op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'Contas a pagar e a receber', periodo: 'hoje' }, { op: 'avisar', aviso: { titulo: 'Contas', texto, categoria: 'financeiro' } }];
    assert.match((await recusa('automacao', aviso('{valor total}')))[0], /cita \{valor total\}, que não é um campo\. Pode citar: .*Valor \(valor\)/);
    const cocho = (fatos) => [{ op: 'quando_acontecer', fatos }, { op: 'olhar_so_o_fato' }, { op: 'avisar', aviso: { titulo: 'Cocho', texto: 'x', categoria: 'pendencia' } }];
    assert.equal((await cartaoDo('automacao', cocho(['cocho foi lido']))).Quando, 'Um cocho foi lido.');
    assert.match((await recusa('automacao', cocho(['leitura do cocho'])))[0], /leitura do cocho\. Parecidos: Um cocho foi lido\. \(cadastros\.cocho_lido\)$/);
    assert.equal((await cartaoDo('automacao', aviso('{Vencimento}: {Valor}')))['Texto do aviso'], '[Vencimento]: [Valor]');
  });
});

describe('a pagar não se soma com a receber, e a revisão pronta cumpre o plano (D-PROD-837)', () => {
  const TITULOS = [{ op: 'definir_nome', nome: 'Contas do mês' }, { op: 'escolher_dados', fonte: 'Contas a pagar e a receber' }, { op: 'definir_periodo', periodo: 'este mês' }];
  const SOMA = { op: 'definir_colunas', colunas: [{ id: 'total', nome: 'Total', conta: 'soma', campo: 'Valor' }] };
  const UM_LADO = { op: 'definir_condicao', condicao: { campo: 'Pagar ou receber', op: 'igual', valor: 'A pagar' } };
  const motivo = async (tipo, alteracoes, extra) => { const { volta, acao } = await cartao(tipo, alteracoes, extra); assert.ok(volta.proposto === true ? acao : !acao); return volta.proposto === true ? null : volta.problemas.map((p) => p.mensagem).join('\n'); };

  test('no relatório, a soma dos dois lados volta com o que fazer; com um lado, ou separada, passa', async () => {
    const porParceiro = [...TITULOS, { op: 'agrupar', grupos: ['Parceiro'] }, SOMA];
    assert.match(await motivo('relatorio', porParceiro), /o que se paga com o que se recebe: escolha um lado com definir_condicao, pelo campo direcao, ou agrupe também por direcao/);
    assert.equal(await motivo('relatorio', [...porParceiro, UM_LADO]), null);

    const separado = [...TITULOS, { op: 'agrupar', grupos: ['Parceiro', 'Pagar ou receber'] }, SOMA];
    assert.match(await motivo('relatorio', separado), /o total no fim.*totais: false/);
    assert.equal(await motivo('relatorio', [...separado, { op: 'mostrar', totais: false }]), null);
    assert.match(await motivo('relatorio', [...separado, { op: 'mostrar', totais: false, subtotais: true }]), /o subtotal.*agrupe primeiro por direcao/);
    assert.match(await motivo('relatorio', [...separado, { op: 'mostrar', totais: false }, { op: 'definir_indicador', indicador: 'Total' }]), /indicador é um número só/);

    const lista = (coluna) => [...TITULOS, { op: 'definir_colunas', colunas: ['Parceiro', coluna] }];
    assert.match(await motivo('relatorio', lista({ campo: 'Valor', total: 'soma' })), /tire o total da coluna/);
    assert.equal(await motivo('relatorio', lista('Valor')), null, 'a lista sem total não soma nada');
    assert.equal(await motivo('relatorio', [...TITULOS, { op: 'agrupar', grupos: ['Parceiro'] }, { op: 'definir_colunas', colunas: [{ nome: 'Quantas', conta: 'quantos' }] }]), null, 'contar não é somar');
    assert.match(await motivo('relatorio', [{ op: 'definir_nome', nome: 'Estoque' }, { op: 'escolher_dados', fonte: 'estoque.movimentos' }, { op: 'definir_periodo', periodo: 'este mês' }, { op: 'agrupar', grupos: ['produto'] }, { op: 'definir_colunas', colunas: [{ nome: 'Total', conta: 'soma', campo: 'quantidade' }] }]), /o que entra com o que sai/);
  });

  test('a conta feita na hora segue a mesma regra: a IA não diz um número sem sentido', async () => {
    const conta = [...TITULOS.slice(1), { op: 'agrupar', grupos: ['Parceiro'] }, SOMA];
    const ia = antiga([usar('calcular_dados', { alteracoes: conta }), usar('calcular_dados', { alteracoes: [...conta, UM_LADO] }), final()]);
    await perguntar('quanto deu este mês?');
    assert.equal(ia.voltou(0).calculado, false);
    assert.match(ia.voltou(0).problemas[0].mensagem, /o que se paga com o que se recebe/);
    assert.equal(ia.voltou(1).calculado, true, JSON.stringify(ia.voltou(1)));
  });

  test('na automação, o lado entra no grupo', async () => {
    const regra = (campos, se) => [{ op: 'definir_nome', nome: 'Muito' }, { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'Contas a pagar e a receber', periodo: 'este mês' }, { op: 'agrupar', campos, contas: [{ nome: 'Total', conta: 'soma', campo: 'Valor' }] }, { op: 'definir_condicao', condicao: se }, { op: 'avisar', aviso: { titulo: 'Contas', texto: '{Total}', categoria: 'financeiro' } }];
    const passou = { campo: 'Total', op: 'maior', valor: '1000' };
    assert.match(await motivo('automacao', regra(['Moeda'], passou)), /ponha direcao também em campos de agrupar/);
    assert.equal(await motivo('automacao', regra(['Moeda', 'Pagar ou receber'], { e: [UM_LADO.condicao, passou] })), null);
  });

  test('o relatório que já somava os dois lados, feito na tela, aceita outra mudança', async () => {
    const documento = { ...CONSTRUTOR_RELATORIO.vazia(), nome: 'Feito na tela', fonte: 'financeiro.titulos', periodo: { tipo: 'mes_atual' }, grupos: [{ campo: 'parceiro' }], colunas: [{ id: 'total', nome: 'Total', conta: 'soma', campo: 'valor' }] };
    const { definicao } = certo(await chamar('POST', '/studio/definicoes', x.token, { operation_id: `op-${randomUUID()}`, documento }), 201);
    assert.equal(await motivo('relatorio', [{ op: 'definir_nome', nome: 'Outro nome' }], { id: definicao.id }), null);
  });

  test('a revisão pronta leva o plano e a leitura; a corretiva, e a que junta, não', async () => {
    const comum = { titulo: 'Revisão de {bem}', operacao: 'manutencao.confirmar' };
    const corpo = (tipo, mais = {}) => ({ bem_id: { campo: 'bem_id' }, tipo, descricao: { texto: 'Revisão de {bem}' }, data: { hoje: true }, ...mais });
    const existe = { fontes: { 'patrimonio.preventivas': { nome: 'P', campos: ['plano_id', 'bem_id', 'bem', 'leitura'].map((id) => ({ id, nome: id, tipo: 'texto' })) }, outra: { nome: 'O', campos: [{ id: 'bem_id', nome: 'bem_id', tipo: 'texto' }] } }, fatos: {}, operacoes: { 'manutencao.confirmar': { nome: 'Manutenção' } }, indicadores: {} };
    const feito = (c, { fonte = 'patrimonio.preventivas', partida = {}, mais = [] } = {}) => comOsCodigosDaPlataforma(partida, [{ op: 'olhar_dados', fonte }, ...mais, { op: 'propor', proposta: { ...comum, corpo: c } }], existe).at(-1).proposta.corpo;
    assert.deepEqual([feito(corpo('PREVENTIVA')).plano_id, feito(corpo('PREVENTIVA')).leitura], [{ campo: 'plano_id' }, { campo: 'leitura' }]);
    assert.deepEqual(feito(corpo('PREVENTIVA', { leitura: '10' })).leitura, '10', 'o que a IA escreveu fica');
    assert.equal(feito(corpo('CORRETIVA', { plano_id: { campo: 'plano_id' } })).plano_id, undefined);
    assert.equal(feito(corpo('PREVENTIVA'), { fonte: 'outra' }).plano_id, undefined);
    assert.equal(feito(corpo('PREVENTIVA'), { mais: [{ op: 'agrupar', campos: ['bem'], contas: [] }] }).plano_id, undefined, 'no grupo não há um plano só');
  });
});

describe('o painel montado pela conversa (D-PROD-838)', () => {
  const relatorioPronto = async (nome, mais = []) => {
    const { volta, acao } = await cartao('relatorio', [{ op: 'definir_nome', nome }, { op: 'escolher_dados', fonte: 'Produtos' }, { op: 'agrupar', grupos: ['Unidade de estoque'] }, { op: 'definir_colunas', colunas: [{ id: 'quantos', nome: 'Quantos', conta: 'contagem' }] }, ...mais]);
    assert.equal(volta.proposto, true, JSON.stringify(volta));
    await confirmar(acao.vale);
    return (await definicoes()).at(-1);
  };
  const GRAFICO = [{ op: 'definir_grafico', grafico: { tipo: 'barras', colunas: ['quantos'] } }];

  test('pelo nome, na ordem dela, com o cartão em palavras; confirmado, abre em Painéis', async () => {
    const [comGrafico, semGrafico] = [await relatorioPronto('Produtos por unidade', GRAFICO), await relatorioPronto('Lista por unidade')];
    await publicar(comGrafico); await publicar(semGrafico);
    const ia = antiga([usar('vocabulario_construcao', { tipo: 'painel' }), final()]);
    await perguntar('monta um painel da fazenda');
    const v = ia.voltou(0);
    assert.ok(ia.tamanho(0) < MAX_RESULTADO_CHARS_PADRAO, String(ia.tamanho(0)));
    assert.deepEqual(v.relatorios.map((r) => [r.nome, r.grafico ?? false]).sort(), [['Lista por unidade', false], ['Produtos por unidade', true]]);
    const [indicador] = v.indicadores;
    assert.ok(indicador.id && indicador.nome);

    const { volta, acao } = await cartao('painel', [
      { op: 'definir_nome', nome: 'Minha fazenda' }, { op: 'definir_periodo', periodo: 'este mês' }, { op: 'incluir_parte', texto: 'Hoje' }, { op: 'incluir_parte', parte: { indicador: indicador.nome } },
      { op: 'incluir_parte', parte: { relatorio: 'produtos por unidade', largura: 'metade' } }, { op: 'incluir_parte', parte: { tipo: 'relatório', relatorio: 'Lista por unidade' } },
    ]);
    assert.equal(volta.proposto, true, JSON.stringify(volta));
    const l = linhas(acao);
    assert.deepEqual([l.Nome, l['1º'], l['2º'], l['3º'], l['4º']], ['Minha fazenda', 'título: Hoje', `indicador: ${indicador.nome}`, 'relatório: Produtos por unidade, em gráfico, em meia largura', 'relatório: Lista por unidade, em tabela, na largura toda']);
    assert.match(l.Período, /^este mês, em tudo/);
    assert.match(l['Como fica'], /rascunho.*Painéis/);
    assert.ok(!JSON.stringify(acao.linhas).includes(comGrafico.id), 'nenhum código no cartão');

    const feito = await confirmar(acao.vale);
    const painel = (await definicoes()).at(-1);
    assert.deepEqual([painel.tipo, painel.situacao, feito.no_studio], ['painel', 'rascunho', { tipo: 'painel', id: painel.id }]);
    await publicar(painel);
    assert.deepEqual(certo(await chamar('GET', `/plataforma/paineis?empresa_id=${x.e1.id}`, x.token)).publicados.map((p) => p.nome), ['Minha fazenda']);

    const muda = async (alteracoes) => { const r = await cartao('painel', alteracoes, { id: painel.id }); assert.equal(r.volta.proposto, true, JSON.stringify(r.volta)); return r.acao.linhas.map((x) => `${x.rotulo}: ${x.valor}`).join('\n'); };
    const tirou = await muda([{ op: 'tirar_parte', id: 'Hoje' }]);
    assert.match(tirou, /Sai: título: Hoje/);
    assert.ok(!/Muda|Ordem|Entra/.test(tirou), `só o que saiu: ${tirou}`);
    assert.match(await muda([{ op: 'mover_parte', id: 'Lista por unidade', para: 0 }]), /Ordem: Lista por unidade, Hoje, /);
    assert.match(await muda([{ op: 'mudar_parte', id: 'produtos por unidade', mostra: 'tabela' }]), /Muda: relatório: Produtos por unidade, em gráfico, em meia largura → .*em tabela/);
    assert.match(await muda([{ op: 'definir_periodo', periodo: null }]), /Período: este mês.* → cada relatório no período dele/);
  });

  test('o que não serve volta com o que fazer, sem cartão', async () => {
    await relatorioPronto('Ainda rascunho');
    const recusa = async (parte) => { const { volta, acao } = await cartao('painel', [{ op: 'definir_nome', nome: 'P' }, { op: 'incluir_parte', parte }]); assert.equal(acao, undefined); return JSON.stringify(volta.problemas); };
    assert.match(await recusa({ relatorio: 'Ainda rascunho' }), /só entra num painel depois de publicado/);
    assert.match(await recusa({ relatorio: 'Gasto de diesel' }), /não há o relatório .*entre os publicados/);
    assert.match(await recusa({ indicador: 'valor do estoque inventado' }), /não há o indicador .*(Parecidos|procurar)/);
    assert.match(await recusa({ relatorio: 'x', cor: 'verde' }), /cor/);
    assert.match(JSON.stringify((await cartao('painel', [{ op: 'definir_nome', nome: 'Vazio' }])).volta.problemas), /inclua um relatório ou um indicador/);
    assert.match(JSON.stringify((await cartao('painel', [{ op: 'definir_nome', nome: 'P' }, { op: 'incluir_parte', parte: { texto: 'A' }, posicao: 1 }])).volta.problemas), /incluir_parte: não leva .*posicao/);
  });

  test('o painel com um relatório que saiu de uso ainda aceita outra mudança', async () => {
    const [um, dois] = [await relatorioPronto('Um', GRAFICO), await relatorioPronto('Dois', GRAFICO)];
    await publicar(um); await publicar(dois);
    const { acao } = await cartao('painel', [{ op: 'definir_nome', nome: 'Os dois' }, { op: 'incluir_parte', relatorio: 'Um' }, { op: 'incluir_parte', relatorio: 'Dois' }]);
    await confirmar(acao.vale);
    const painel = (await definicoes()).at(-1);
    await prisma().definicao.update({ where: { id: dois.id }, data: { situacao: 'desativado' } });
    const { volta } = await cartao('painel', [{ op: 'definir_nome', nome: 'Só um' }], { id: painel.id });
    assert.equal(volta.proposto, true, JSON.stringify(volta));
    assert.match(JSON.stringify(volta.falta_para_publicar), /saiu de uso|não há o relatório/);
  });
});

test('a conta escrita como se lê', () => {
  const c = (id) => ({ campo: id });
  const ler = (no) => contaEmPalavras(no, (id) => id.toUpperCase());
  const casos = [
    [{ op: 'multiplicar', args: [{ op: 'subtrair', args: [c('a'), c('b')] }, { valor: '1.5' }] }, '(A − B) × 1,5'],
    [{ op: 'subtrair', args: [c('a'), { op: 'somar', args: [c('b'), c('d')] }] }, 'A − (B + D)'],
    [{ op: 'dividir', args: [{ op: 'multiplicar', args: [c('a'), c('b')] }, c('d')] }, 'A × B ÷ D'],
    [{ op: 'arredondar', args: [c('a')], casas: 2 }, 'A, arredondado para 2 casas decimais'], [{ op: 'percentual', args: [c('a'), c('b')] }, 'A em % de B'],
    [{ agregar: 'soma', tabela: 'itens', valor: c('a') }, 'soma de A'], [{ agregar: 'soma', tabela: 'itens', valor: c('a'), onde: { campo: 'b', op: 'vazio' } }, 'soma de A, só quando a condição valer'], [{ op: 'dias_entre', args: [c('a'), { hoje: true }] }, 'dias entre A e hoje'], [{ op: 'somar_dias', args: [c('a'), { valor: '30' }] }, 'A mais 30 dias'],
    [{ op: 'somar_dias', args: [c('a'), { valor: '-1' }] }, 'A menos 1 dia'], [{ op: 'somar_dias', args: [c('a'), { op: 'negativo', args: [c('b')] }] }, 'A menos B dias'],
  ];
  for (const [no, texto] of casos) assert.equal(ler(no), texto);
});
