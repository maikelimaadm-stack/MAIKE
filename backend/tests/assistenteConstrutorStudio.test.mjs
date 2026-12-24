/**
 * MAK IA — criar e mudar módulos do MAK Studio pela conversa (D-PROD-762). PostgreSQL real, rotas reais, HTTP autenticado;
 * as duas IAs são FALSAS (nenhuma chamada paga, nenhum tráfego externo).
 *
 * O pedido é o que falhou em produção em 22/12: "Me crie um controle de lançamento de controle de pragas no meu mapa".
 * A IA falsa segue o roteiro; o que se prova é o que o sistema entrega a ela, o que a pessoa vê e o que fica gravado:
 * vocabulário, proposta, cartão, Confirmar, rascunho, teste e o primeiro lançamento no módulo criado; ajustar antes de
 * confirmar, mudar depois, listar, pedir o que o Studio não faz, e quem não pode.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// O catálogo do sistema só conhece o Studio se ele estava ligado quando o servidor subiu: a chave vem antes dos imports.
const CHAVE = 'MAK_STUDIO_LIGADO_PARA';
const antesDaChave = process.env[CHAVE];
process.env[CHAVE] = '*';
const { criarApp, limparBanco, encerrar } = await import('./helpers.mjs');
const { montarTenant, prisma } = await import('./gestaoP3Cenario.mjs');
const { antiga, final, linhas, nomes, usar } = await import('./iaFalsaDoConstrutor.mjs');
const { definirFabricaClienteAssistente } = await import('../src/modules/assistente/assistenteService.js');
const { definirFabricaClienteOpenAI, MAX_SAIDA_CONSTRUCAO } = await import('../src/modules/assistente/provedores/openaiResponses.js');
const { OPERACOES_CONSULTAVEIS, parametrosDaConsulta } = await import('../src/modules/assistente/assistenteCatalogo.js');
const { formatoDaRota } = await import('../src/modules/assistente/assistenteEnsaio.js');
const { CONSTRUTORES, construtoresDaPessoa, pedidoDeConstrucao, sempreOferece } = await import('../src/modules/assistente/construtor/construtores.js');
const { problemasDoConstrutor } = await import('../src/modules/assistente/construtor/contratoConstrutor.js');
const { INSTRUCAO_STUDIO, NOMES_CONSTRUTOR } = await import('../src/modules/assistente/construtor/assistenteConstrutor.js');
const { buscarExecutavel, ensaiarPedido } = await import('../src/plataforma/porta/executorDeOperacoes.js');
const { CATALOGO } = await import('../src/catalogoSistema/catalogoSistema.js');

const PEDIDO = 'Me crie um controle de lançamento de controle de pragas no meu mapa';
const VARS = ['MAK_IA_CONSTRUTOR_ENABLED', 'MAK_IA_CONSTRUTOR_PILOTO', 'MAK_IA_PROVIDER', 'MAK_IA_OPENAI_ENABLED', 'OPENAI_API_KEY', 'MAK_IA_TEXT_MODEL', 'MAK_IA_TEXT_PRICE', 'MAK_IA_OPENAI_LEITURA', 'MAK_IA_WRITE_ENABLED'];
const guardadas = Object.fromEntries(VARS.map((v) => [v, process.env[v]]));
const fetchOriginal = globalThis.fetch;
/** @type {any} */
let app;
/** @type {any} */
let x;

before(async () => { app = await criarApp(); await app.ready(); });
after(async () => {
  for (const v of VARS) (guardadas[v] === undefined ? delete process.env[v] : (process.env[v] = guardadas[v]));
  if (antesDaChave === undefined) delete process.env[CHAVE]; else process.env[CHAVE] = antesDaChave;
  globalThis.fetch = fetchOriginal;
  definirFabricaClienteAssistente(null);
  definirFabricaClienteOpenAI(null);
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  for (const v of VARS) delete process.env[v];
  globalThis.fetch = /** @type {any} */ (async () => { throw new Error('rede bloqueada no teste'); });
  await limparBanco();
  x = await montarTenant(app);
  process.env[CHAVE] = x.admId;
});

const chamar = async (method, url, token, payload) => {
  const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, corpo: r.json() };
};
const certo = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
const perguntar = async (pergunta, extra = {}) => certo(await chamar('POST', '/assistente/perguntar', extra.token ?? x.token, { empresa_id: extra.empresaId ?? x.e1.id, pergunta }));
const confirmar = async (vale) => certo(await chamar('POST', '/assistente/lancamentos/confirmar', x.token, { vale }));
const definicoes = () => prisma().definicao.findMany({ where: { cliente_id: x.c }, orderBy: { createdAt: 'asc' } });

// ─── as duas IAs falsas, com o mesmo roteiro ─────────────────────────────────
const propor = (alteracoes, extra = {}) => usar('propor_construcao', { tipo: 'modulo', alteracoes, resumo: 'Controle de pragas', ...extra });
const ligarOpenAI = () => Object.assign(process.env, { MAK_IA_PROVIDER: 'openai', MAK_IA_OPENAI_ENABLED: 'true', OPENAI_API_KEY: 'sk-teste-nao-e-real', MAK_IA_TEXT_MODEL: 'modelo-texto-teste', MAK_IA_TEXT_PRICE: '2,1,8', MAK_IA_OPENAI_LEITURA: 'true', MAK_IA_WRITE_ENABLED: 'true' });
const openai = (passos) => {
  const pedidos = [];
  const usage = { input_tokens: 500, input_tokens_details: { cached_tokens: 0 }, output_tokens: 50, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 550 };
  const fim = (output) => ({ type: 'response.completed', response: { model: 'modelo-texto-teste', status: 'completed', usage, output } });
  definirFabricaClienteAssistente(() => { throw new Error('não era para usar este provedor'); });
  definirFabricaClienteOpenAI(() => ({ responses: { create: async (p) => {
    pedidos.push(structuredClone(p));
    const s = passos[Math.min(pedidos.length, passos.length) - 1];
    const chamada = { type: 'function_call', id: `fc_${pedidos.length}`, call_id: `c${pedidos.length}`, name: s.nome, arguments: JSON.stringify(s.entrada ?? {}), status: 'completed' };
    const eventos = s.nome ? [{ type: 'response.output_item.added', item: { ...chamada, arguments: '' } }, fim([chamada])]
      : [{ type: 'response.output_text.delta', delta: s.texto }, fim([{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: s.texto }] }])];
    return (async function* () { yield* eventos; })();
  } } }));
  const lido = (i) => pedidos[i + 1].input.at(-1).output;
  return { pedidos, voltou: (i) => JSON.parse(lido(i)), tamanho: (i) => lido(i).length };
};

/** Como uma IA escreve o pedido: parte no formato pedido, parte com os deslizes que ela comete. */
const PRAGAS = [
  { op: 'definir_dados', nome: 'Controle de pragas', categoria: 'operacao' },
  { op: 'adicionar_campo', campo: { tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje', filtro: true, ordenavel: true } },
  { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'area', rotulo: 'Área ou pasto', obrigatorio: true, filtro: true } },
  { op: 'adicionar_campo', campo: { tipo: 'lista', rotulo: 'Praga', obrigatorio: true, opcoes: ['Formiga', 'Cigarrinha', 'Lagarta', 'Outra'] } },
  { op: 'adicionar_campo', tipo: 'texto_curto', rotulo: 'Qual praga', visivel_se: { campo: 'c_praga', op: 'igual', valor: 'o_outra' } },
  { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto usado' } },
  { op: 'adicionar_campo', campo: { tipo: 'quantidade', nome: 'Quantidade', unidade: 'L', minimo: 0 } },
  { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'usuario', rotulo: 'Responsável', padrao: 'usuario_atual' } },
  { op: 'adicionar_campo', campo: { tipo: 'gps', rotulo: 'Posição' } },
  { op: 'adicionar_campo', campo: { tipo: 'foto', rotulo: 'Fotos' } },
  { op: 'adicionar_campo', campo: { tipo: 'observacoes', rotulo: 'Observações' } },
  { op: 'definir_titulo', campos: ['c_data', 'c_area_ou_pasto', 'c_praga'] },
];
const criarPragas = async () => {
  antiga([propor(PRAGAS), final()]);
  const [acao] = (await perguntar(PEDIDO)).acoes;
  assert.equal((await confirmar(acao.vale)).lancado, true);
  return (await definicoes()).at(-1);
};

describe('o pedido de Maike, do começo ao fim', () => {
  for (const [caminho, montar] of /** @type {const} */ ([['a IA nova', openai], ['a IA antiga', antiga]])) {
    test(`${caminho}: vocabulário, cartão com tudo, Confirmar, teste e o primeiro lançamento`, async () => {
      if (montar === openai) ligarOpenAI();
      const ia = montar([usar('vocabulario_construcao', { tipo: 'modulo' }), propor(PRAGAS), final('No Mapa Geral ainda não dá; montei fora do mapa. Confira e toque em Confirmar.')]);
      const r = await perguntar(PEDIDO);

      // O que a IA recebeu para montar: as duas ferramentas, a instrução em palavras da fazenda e o que ainda não dá.
      assert.deepEqual(nomes(ia.pedidos[0]).filter((n) => NOMES_CONSTRUTOR.includes(n)), [...NOMES_CONSTRUTOR]);
      assert.ok(JSON.stringify(ia.pedidos[0]).includes('não use essas palavras com ela'));
      if (montar === openai) assert.equal(ia.pedidos[0].max_output_tokens, MAX_SAIDA_CONSTRUCAO);
      const v = ia.voltou(0);
      assert.ok(ia.tamanho(0) < 14_000, `o vocabulário tem de caber na resposta da ferramenta: ${ia.tamanho(0)}`);
      assert.ok(v.cadastros.some((c) => c.alvo === 'area') && v.tipos.gps && v.alteracoes.some((a) => a.op === 'adicionar_campo'));
      assert.match(v.nao_da[0], /Mapa Geral.*fora do mapa/);

      // O cartão mostra cada campo, em palavras, e diz que fica em rascunho.
      assert.equal(ia.voltou(1).proposto, true, JSON.stringify(ia.voltou(1)));
      const [acao] = r.acoes;
      assert.ok(!JSON.stringify(ia.pedidos).includes(acao.vale), 'o vale vai só para a pessoa');
      const l = linhas(acao);
      assert.equal(l.Nome, 'Controle de pragas');
      assert.equal(l.Data, 'Data; obrigatório; já vem com: hoje');
      assert.equal(l['Área ou pasto'], 'escolhido em Área ou pasto; obrigatório');
      assert.equal(l.Praga, 'Lista de opções; Formiga, Cigarrinha, Lagarta, Outra; obrigatório');
      assert.equal(l['Qual praga'], 'Texto curto; aparece se Praga é Outra');
      assert.equal(l.Quantidade, 'Quantidade; em L; no mínimo 0');
      assert.equal(l.Responsável, 'escolhido em Usuário do sistema; já vem com: quem está lançando');
      assert.match(l['Como fica'], /rascunho/);
      assert.ok(!/c_|o_|modulo|documento|definicao/.test(JSON.stringify(acao.linhas)), JSON.stringify(acao.linhas));
      assert.equal((await definicoes()).length, 0, 'propor não grava');

      const feito = await confirmar(acao.vale);
      assert.equal(feito.lancado, true, JSON.stringify(feito));
      assert.equal((await confirmar(acao.vale)).lancado, true, 'o segundo toque não cria outro');
      const [d, ...resto] = await definicoes();
      assert.equal(resto.length, 0);
      assert.deepEqual([d.nome, d.tipo, d.situacao, d.versao_teste, d.versao_real, d.criado_por, feito.registro.id], ['Controle de pragas', 'modulo', 'rascunho', null, null, x.admId, d.id]);

      // Abre no Studio sem nada faltando, vai para teste e recebe o primeiro lançamento, pelas rotas da tela.
      const aberta = certo(await chamar('GET', `/studio/definicoes/${d.id}`, x.token));
      assert.deepEqual([aberta.publicacao.ok, aberta.publicacao.problemas], [true, []]);
      const { numero } = certo(await chamar('POST', `/studio/definicoes/${d.id}/publicar`, x.token, { operation_id: `op-${randomUUID()}`, versao: d.versao, para: 'teste' }));
      const setor = await prisma().setor.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, numero_setor: '1', nome: 'Sede' } });
      const area = await prisma().areaPastagem.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: '1', nome: 'Pasto da Sede', tamanho_hectares: 10 } });
      const lancado = certo(await chamar('POST', '/studio/registros', x.token, {
        operation_id: `op-${randomUUID()}`, acao: 'criar', modulo_id: d.id, versao_definicao: numero, empresa_id: x.e1.id, ambiente: 'teste', registro_id: randomUUID(),
        valores: { c_data: '2027-06-15', c_area_ou_pasto: { id: area.id, rotulo: 'Pasto da Sede' }, c_praga: 'o_formiga', c_quantidade: '2.5' },
      }), 201);
      assert.equal(lancado.registro.valores.c_praga, 'o_formiga');
    });
  }

  test('ajustar antes de confirmar: o cartão novo toma o lugar do antigo e grava tudo junto', async () => {
    antiga([propor(PRAGAS), final()]);
    const [velho] = (await perguntar(PEDIDO)).acoes;
    const ia = antiga([propor([{ op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'Lote do produto' } }, { op: 'remover_campo', campo: 'c_fotos' }], { continuar: true }), final()]);
    const [novo] = (await perguntar('pode ser fora do mapa, tira as fotos e põe o lote do produto')).acoes;
    assert.equal(ia.voltou(0).proposto, true, JSON.stringify(ia.voltou(0)));
    assert.ok(linhas(novo).Praga && linhas(novo)['Lote do produto'] && !linhas(novo).Fotos);
    assert.notEqual((await confirmar(velho.vale)).lancado, true);
    assert.equal((await confirmar(novo.vale)).lancado, true);
    const [d, ...resto] = await definicoes();
    assert.equal(resto.length, 0);
    assert.ok(d.rascunho.campos.some((c) => c.id === 'c_lote_do_produto') && !d.rascunho.campos.some((c) => c.id === 'c_fotos'));
  });
});

describe('mudar, listar e ligar para teste', () => {
  test('mudar um criado: a IA vê o que existe, o cartão diz o que muda, e o ajuste da mudança também vale', async () => {
    const d = await criarPragas();
    const ia = antiga([usar('vocabulario_construcao', { tipo: 'modulo', id: d.id }), propor([
      { op: 'alterar_campo', campo: 'c_quantidade', dados: { rotulo: 'Dose', obrigatorio: true } },
      { op: 'adicionar_opcao', campo: 'c_praga', opcao: 'Carrapato' },
      { op: 'definir_regra', id: 'r_dose', quando: { campo: 'c_quantidade', op: 'maior', valor: 20 }, entao: 'avisar', mensagem: 'Dose alta, confira' },
    ], { id: d.id }), final()]);
    const [acao] = (await perguntar('no controle de pragas, põe um campo obrigatório de dose e a opção carrapato')).acoes;
    const v = ia.voltou(0);
    assert.deepEqual(v.ja_existem.map((e) => [e.id, e.nome, e.situacao]), [[d.id, 'Controle de pragas', 'rascunho']]);
    assert.ok(ia.tamanho(0) < 15_000, String(ia.tamanho(0)));
    assert.ok(v.atual.campos.some((c) => c.id === 'c_quantidade'));
    assert.equal(ia.voltou(1).proposto, true, JSON.stringify(ia.voltou(1)));
    const l = linhas(acao);
    assert.equal(l.Módulo, 'Controle de pragas', 'diz qual é o que muda');
    assert.equal(l.Quantidade, 'passa a se chamar Dose');
    assert.equal(l.Dose, 'Quantidade; em L; no mínimo 0 → Quantidade; em L; obrigatório; no mínimo 0');
    assert.match(l.Praga, /Outra; obrigatório → .*Outra, Carrapato; obrigatório/);
    assert.equal(l['Regra 1'], 'avisa quando Dose maior que 20: Dose alta, confira');
    assert.equal(l.Data, undefined, 'o que não muda não aparece');

    // Ajuste sobre a mudança que espera: a gravação leva as duas partes.
    antiga([propor([{ op: 'remover_campo', campo: 'c_posicao' }], { continuar: true }), final()]);
    const [novo] = (await perguntar('e tira a posição do controle')).acoes;
    assert.ok(linhas(novo).Dose && /sai do formulário/.test(linhas(novo).Posição));
    assert.notEqual((await confirmar(acao.vale)).lancado, true);
    assert.equal((await confirmar(novo.vale)).lancado, true);
    const [g, ...resto] = await definicoes();
    assert.deepEqual([resto.length, g.id, g.versao], [0, d.id, 2]);
    assert.ok(g.rascunho.campos.some((c) => c.rotulo === 'Dose') && !g.rascunho.campos.some((c) => c.id === 'c_posicao') && g.rascunho.regras.length === 1);

    const nada = antiga([propor([{ op: 'alterar_campo', campo: 'c_quantidade', dados: { rotulo: 'Dose' } }], { id: d.id }), final('Já está assim.')]);
    assert.deepEqual((await perguntar('muda o nome do campo quantidade para dose no controle')).acoes ?? [], []);
    assert.match(nada.voltou(0).erro, /nada muda/);
  });

  test('campo já publicado sai do formulário sem perder o que foi lançado', async () => {
    const d = await criarPragas();
    certo(await chamar('POST', `/studio/definicoes/${d.id}/publicar`, x.token, { operation_id: `op-${randomUUID()}`, versao: d.versao, para: 'teste' }));
    antiga([propor([{ op: 'remover_campo', campo: 'c_fotos' }], { id: d.id }), final()]);
    const [acao] = (await perguntar('tira o campo de fotos do controle de pragas')).acoes;
    assert.equal((await confirmar(acao.vale)).lancado, true);
    assert.equal((await definicoes())[0].rascunho.campos.find((c) => c.id === 'c_fotos').aposentado, true);
  });

  test('listar e abrir: a consulta que falhava responde; parâmetro que não existe volta com o nome dele', async () => {
    const d = await criarPragas();
    let ia = antiga([usar('consultar_sistema', { operacao: 'studio.definicao.listar' }), usar('consultar_sistema', { operacao: 'studio.definicao.abrir', id: d.id }), final('Você tem um.')]);
    await perguntar('quais controles eu já criei?');
    assert.deepEqual(ia.voltou(0).definicoes.map((e) => [e.id, e.nome, e.situacao]), [[d.id, 'Controle de pragas', 'rascunho']]);
    assert.equal(ia.voltou(1).definicao.versao, 1);
    ia = antiga([usar('consultar_sistema', { operacao: 'studio.definicao.listar', parametros: { limite: 50 } }), final()]);
    await perguntar('quais controles eu já criei?');
    assert.match(ia.voltou(0).erro, /não aceita limite; chame sem parâmetros/);
    // A rota confere que a empresa é da pessoa, e segue valendo sem ela, como a tela chama.
    certo(await chamar('GET', '/studio/definicoes', x.token));
    for (const url of ['/studio/definicoes', `/studio/definicoes/${d.id}`, `/studio/definicoes/${d.id}/comparar`]) assert.equal((await chamar('GET', `${url}?empresa_id=de-outro`, x.token)).status, 404, url);
  });

  test('ligar para teste pela conversa; para todos, nunca por aqui', async () => {
    const d = await criarPragas();
    antiga([usar('preparar_lancamento', { operacao: 'studio.definicao.publicar', id: d.id, corpo: { versao: d.versao, para: 'todos' }, resumo: 'Liberar para teste' }), final()]);
    const [acao] = (await perguntar('libera o controle de pragas')).acoes;
    assert.match(acao.titulo, /teste/);
    assert.equal(linhas(acao).Módulo, 'Controle de pragas');
    assert.equal((await confirmar(acao.vale)).lancado, true);
    const [g] = await definicoes();
    assert.deepEqual([g.situacao, g.versao_teste, g.versao_real], ['publicado', 1, null]);
  });
});

describe('o que não dá, e quem não pode', () => {
  test('defeito volta à IA com o motivo, sem cartão; nada fica pela metade', async () => {
    await criarPragas();
    const casos = [
      [[{ op: 'definir_dados', dados: { nome: 'Vazio' } }], /pelo menos um campo/],
      [[PRAGAS[1]], /falta preencher/],
      [[{ op: 'definir_dados', dados: { nome: 'X' } }, { op: 'mostrar_no_mapa' }], /não é da lista/],
      [PRAGAS, /já existe .*mande o id dele/],
    ];
    for (const [alteracoes, motivo] of casos) {
      const ia = antiga([propor(alteracoes), final('Ainda não dá.')]);
      assert.deepEqual((await perguntar(PEDIDO)).acoes ?? [], [], String(motivo));
      assert.match(JSON.stringify(ia.voltou(0).problemas), motivo);
    }
    assert.equal((await definicoes()).length, 1);
  });

  test('D-PROD-813: a ligação que sai de uma lista de itens, ou de um texto fixo, é dita em palavras; desligado, montar pela conversa não lança nada', async () => {
    antiga([propor([{ op: 'definir_dados', dados: { nome: 'Uso de insumos' } }, { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito' } },
      { op: 'adicionar_campo', campo: { tipo: 'subtabela', rotulo: 'Insumos', campos: [{ id: 'i_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'i_quantidade', tipo: 'quantidade', rotulo: 'Quantidade' }] } },
      { op: 'definir_fluxo', fluxo: { confirmacao: true } },
      { op: 'definir_integracao', item: { id: 'i_saida', tipo: 'estoque.saida', liga: { produto: { itens: 'c_insumos', campo: 'i_produto' }, quantidade: { itens: 'c_insumos', campo: 'i_quantidade' }, deposito: { campo: 'c_deposito' }, motivo: { fixo: 'Perda' } } } }]), final()]);
    const [acao] = (await perguntar(PEDIDO)).acoes;
    assert.equal(linhas(acao)['Ligação 1'], 'Dar saída no Estoque: só simulado, não lança de verdade (Produto: Produto de cada item de Insumos, Quantidade: Quantidade de cada item de Insumos, Depósito: Depósito, Motivo da saída: Perda)');
    assert.equal(await prisma().propostaAutomacao.count(), 0);
  });

  test('D-PROD-871: na tarefa de manutenção, o responsável aceita usuário ou nome escrito', async () => {
    const pedido = (campo) => [{ op: 'definir_dados', dados: { nome: 'Vistoria de máquina' } }, { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina', obrigatorio: true } },
      { op: 'adicionar_campo', campo: { tipo: 'texto_longo', rotulo: 'O que fazer', obrigatorio: true } }, { op: 'adicionar_campo', campo: { rotulo: 'Quem cuida', ...campo } }, { op: 'definir_fluxo', fluxo: { confirmacao: true } },
      { op: 'definir_integracao', item: { id: 'i_m', tipo: 'manutencao.tarefa', liga: { maquina: { campo: 'c_maquina' }, descricao: { campo: 'c_o_que_fazer' }, responsavel: { campo: 'c_quem_cuida' } } } }];
    for (const campo of [{ tipo: 'vinculo', alvo: 'usuario' }, { tipo: 'texto_curto' }]) {
      const ia = antiga([usar('vocabulario_construcao', { tipo: 'modulo' }), propor(pedido(campo)), final()]);
      const [acao] = (await perguntar(PEDIDO)).acoes;
      const { liga } = ia.voltou(0).ligacoes.find((l) => l.tipo === 'manutencao.tarefa');
      assert.equal(liga.find((l) => l.startsWith('responsavel')), 'responsavel (vinculo com usuario ou texto)');
      assert.match(linhas(acao)['Ligação 1'], /^Abrir tarefa de manutenção: .*Responsável: Quem cuida/);
    }
  });

  test('efeito em outro módulo aparece como simulado, e montar à mão é recusado com o caminho certo', async () => {
    antiga([propor([...PRAGAS, { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito' } }, { op: 'definir_fluxo', fluxo: { confirmacao: true } },
      { op: 'definir_integracao', item: { id: 'i_saida', tipo: 'estoque.saida', liga: { produto: { campo: 'c_produto_usado' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_quantidade' } } } }]), final()]);
    const [acao] = (await perguntar(PEDIDO)).acoes;
    assert.equal(linhas(acao)['Ligação 1'], 'Dar saída no Estoque: só simulado, não lança de verdade (Produto: Produto usado, Depósito: Depósito, Quantidade: Quantidade)');
    // D-PROD-780: com o destino ligado no servidor, a pessoa lê o que acontece de verdade, e a IA também.
    process.env.MAK_STUDIO_EFEITOS_LIGADOS = 'estoque.saida';
    try {
      const deVerdade = antiga([usar('vocabulario_construcao', { tipo: 'modulo' }), propor([{ op: 'definir_regra', item: { id: 'r_x', quando: { campo: 'c_quantidade', op: 'maior', valor: 9 }, entao: 'avisar', mensagem: 'Muito' } }], { continuar: true }), final()]);
      const [outra] = (await perguntar('avisa se passar de 9')).acoes;
      assert.match(linhas(outra)['Ligação 1'], /^Dar saída no Estoque: deixa pronto, e só entra lá quando uma pessoa confirmar \(Produto/);
      const v = deVerdade.voltou(0);
      assert.match(v.ligacoes.find((l) => l.tipo === 'estoque.saida').vale, /deixa pronto/);
      assert.ok(!v.nao_da.some((n) => n.includes('Dar saída no Estoque')) && v.nao_da.some((n) => /Gerar receita.*só simulado/.test(n)));
    } finally { delete process.env.MAK_STUDIO_EFEITOS_LIGADOS; }
    const ia = antiga([usar('preparar_lancamento', { operacao: 'studio.definicao.criar', corpo: { nome: 'x' }, resumo: 'x' }), final('Um momento.')]);
    await perguntar(PEDIDO);
    assert.match(ia.voltou(0).erro, /propor_construcao/);
  });

  test('sem o Studio a pessoa não recebe as ferramentas; outra conta não acha o módulo; sem permissão não há cartão', async () => {
    const d = await criarPragas();
    const outro = await montarTenant(app);
    process.env[CHAVE] = `${x.admId},${outro.admId}`;
    let ia = antiga([propor([{ op: 'remover_campo', campo: 'c_fotos' }], { id: d.id }), final()]);
    await perguntar('tira o campo de fotos do controle', { token: outro.token, empresaId: outro.e1.id });
    assert.match(ia.voltou(0).erro, /não achei/);

    const comum = await x.conta({ is_admin: true });
    ia = antiga([final('Certo.')]);
    await perguntar(PEDIDO, { token: comum.token });
    assert.ok(!nomes(ia.pedidos[0]).some((n) => NOMES_CONSTRUTOR.includes(n)));
    const semLinha = await x.conta({ modulos_permitidos: ['mak-ia'], permissoes_telas: [{ tela_id: 'mak-ia-chat', visualizar: true }] });
    process.env[CHAVE] = `${x.admId},${semLinha.id}`;
    ia = antiga([propor(PRAGAS), final()]);
    const r = await perguntar(PEDIDO, { token: semLinha.token });
    assert.match(ia.voltou(0).erro, /não tem permissão para criar/);
    assert.deepEqual(r.acoes ?? [], []);
  });
});

test('conta e total de itens aparecem escritos no cartão, e não só o nome do tipo', async () => {
  antiga([propor([
    { op: 'definir_dados', dados: { nome: 'Compra de lenha' } }, { op: 'adicionar_campo', campo: { tipo: 'data', rotulo: 'Data', obrigatorio: true } },
    { op: 'adicionar_campo', campo: { tipo: 'subtabela', rotulo: 'Cargas', campos: [{ tipo: 'decimal', rotulo: 'Metros' }] } },
    { op: 'adicionar_campo', campo: { tipo: 'totalizador', rotulo: 'Total de metros', total: { itens: 'c_cargas', campo: 'c_metros', operacao: 'soma' } } },
    { op: 'adicionar_campo', campo: { tipo: 'monetario', rotulo: 'Preço' } }, { op: 'adicionar_campo', campo: { tipo: 'monetario', rotulo: 'Frete' } },
    { op: 'adicionar_campo', campo: { tipo: 'formula', rotulo: 'A pagar', formula: { op: 'multiplicar', args: [{ op: 'somar', args: [{ campo: 'c_preco' }, { campo: 'c_frete' }] }, { valor: 2 }] } } },
    { op: 'definir_titulo', campos: ['c_data'] },
  ]), final()]);
  const [acao] = (await perguntar('cria um controle de compra de lenha')).acoes;
  assert.match(linhas(acao)['Total de metros'], /soma de Metros em Cargas/);
  assert.match(linhas(acao)['A pagar'], /\(Preço \+ Frete\) × 2/);
});

test('mudar um campo de dentro de uma lista de itens: o formato solto se acerta, e o cartão diz o que muda no item', async () => {
  antiga([propor([
    { op: 'definir_dados', dados: { nome: 'Nota de entrega' } }, { op: 'adicionar_campo', campo: { tipo: 'data', rotulo: 'Data', obrigatorio: true } },
    { op: 'adicionar_campo', campo: { tipo: 'subtabela', rotulo: 'Produtos', campos: [{ tipo: 'texto_curto', rotulo: 'Produto' }, { tipo: 'lista', rotulo: 'Unidade', opcoes: ['Saca', 'Quilo'] }] } },
    { op: 'definir_titulo', campos: ['c_data'] },
  ]), final()]);
  assert.equal((await confirmar((await perguntar('cria uma nota de entrega')).acoes[0].vale)).lancado, true);
  const d = (await definicoes()).at(-1);
  antiga([propor([
    { op: 'alterar_campo_do_item', lista: 'c_produtos', campo: 'c_produto', dados: { obrigatorio: true } },
    { op: 'adicionar_campo_do_item', lista: 'c_produtos', tipo: 'quantidade', nome: 'Quantidade', minimo: 0 },
    { op: 'adicionar_opcao_do_item', lista: 'c_produtos', campo: 'c_unidade', opcao: 'Caixa' },
  ], { id: d.id }), final()]);
  const [acao] = (await perguntar('na nota de entrega, põe quantidade nos produtos')).acoes;
  assert.deepEqual(Object.entries(linhas(acao)).filter(([k]) => k.startsWith('Produtos')), [
    ['Produtos', 'Lista de itens; Produto, Unidade → Lista de itens; Produto, Unidade, Quantidade'], ['Produtos: Produto', 'Texto curto → Texto curto; obrigatório'],
    ['Produtos: Unidade', 'Lista de opções; Saca, Quilo → Lista de opções; Saca, Quilo, Caixa'], ['Produtos: Quantidade', 'campo novo: Quantidade; no mínimo 0'],
  ]);
  assert.equal((await confirmar(acao.vale)).lancado, true);
  const itens = (await definicoes()).at(-1).rascunho.campos.find((c) => c.id === 'c_produtos').campos;
  assert.deepEqual(itens.map((c) => [c.id, c.obrigatorio ?? false, c.minimo, c.opcoes?.map((o) => o.rotulo)]), [['c_produto', true, undefined, undefined], ['c_unidade', false, undefined, ['Saca', 'Quilo', 'Caixa']], ['c_quantidade', false, '0', undefined]]);
});

test('um id de outro tipo não serve, e "continuar" só pega a proposta do mesmo tipo', async () => {
  const d = await criarPragas();
  let ia = antiga([usar('vocabulario_construcao', { tipo: 'aplicativo', id: d.id }), final()]);
  await perguntar('muda o aplicativo');
  assert.match(ia.voltou(0).erro, /não achei aplicativo/);
  antiga([propor([{ op: 'remover_campo', campo: 'c_fotos' }], { id: d.id }), final()]);
  const [doModulo] = (await perguntar('tira as fotos do controle de pragas')).acoes;
  ia = antiga([usar('propor_construcao', { tipo: 'aplicativo', continuar: true, resumo: 'x', alteracoes: [{ op: 'definir_dados', dados: { nome: 'App' } }] }), final()]);
  await perguntar('e no aplicativo põe o nome App');
  assert.match(ia.voltou(0).erro, /não há proposta de aplicativo esperando/);
  assert.equal((await confirmar(doModulo.vale)).lancado, true, 'a do módulo continua valendo');
});

test('aplicativo: junta o módulo criado, com o nome dele no cartão', async () => {
  const d = await criarPragas();
  const ia = antiga([usar('vocabulario_construcao', { tipo: 'aplicativo' }), usar('propor_construcao', { tipo: 'aplicativo', resumo: 'App do campo', alteracoes: [
    { op: 'definir_dados', dados: { nome: 'App do campo' } }, { op: 'definir_item', item: { id: 'a_pragas', modulo: d.id } }, { op: 'definir_acao_rapida', item: { id: 'q_nova', item: 'a_pragas', acao: 'novo' } },
  ] }), final()]);
  const [acao] = (await perguntar('cria um aplicativo com o controle de pragas')).acoes ?? [];
  assert.deepEqual(ia.voltou(0).modulos.map((m) => m.id), [d.id]);
  assert.equal(ia.voltou(1).proposto, true, JSON.stringify(ia.voltou(1)));
  assert.match(JSON.stringify(ia.voltou(1).falta_para_publicar), /ainda não foi publicado/);
  assert.equal(linhas(acao)['O que junta'], 'Controle de pragas');
  assert.equal((await confirmar(acao.vale)).lancado, true);
  assert.deepEqual((await definicoes()).map((e) => e.tipo), ['modulo', 'aplicativo']);
});

describe('contratos', () => {
  test('toda consulta que a conversa faz aceita a fazenda, ou a conversa não a manda', () => {
    const leituras = CATALOGO.operacoes.filter((op) => OPERACOES_CONSULTAVEIS.includes(op.id));
    assert.ok(leituras.some((op) => op.id === 'studio.definicao.listar'));
    const semFormato = leituras.filter((op) => !formatoDaRota(op.rota.metodo, op.rota.url)).map((op) => op.id);
    assert.deepEqual(semFormato, [], 'a rota de toda consulta é conhecida');
    for (const op of leituras.filter((o) => o.modulo === 'studio')) assert.ok(parametrosDaConsulta(op)?.includes('empresa_id'), op.id);
  });

  test('tudo o que se cria é válido e segue a chave do Studio', () => {
    assert.deepEqual([...CONSTRUTORES.keys()], ['modulo', 'aplicativo', 'extensao', 'relatorio', 'painel', 'automacao']);
    for (const c of CONSTRUTORES.values()) assert.deepEqual(problemasDoConstrutor(c), []);
    const de = (env) => [...construtoresDaPessoa('u1', env).keys()];
    assert.deepEqual(de({}), []);
    assert.deepEqual(de({ [CHAVE]: 'u2' }), []);
    assert.deepEqual(de({ [CHAVE]: 'u2,u1' }), ['modulo', 'aplicativo', 'extensao', 'relatorio', 'painel', 'automacao']);
    assert.deepEqual(de({ MAK_IA_CONSTRUTOR_ENABLED: 'true', MAK_IA_CONSTRUTOR_PILOTO: 'u1' }), [], 'com o Studio no servidor, a automação antiga não se cria pela conversa');
    assert.deepEqual([...construtoresDaPessoa(undefined, { [CHAVE]: '*' }).keys()], []);
    assert.equal(sempreOferece(construtoresDaPessoa('u1', { [CHAVE]: '*' })), true);
    assert.ok(!/defini[cç][aã]o de tipo/i.test(INSTRUCAO_STUDIO));
  });

  test('o assunto: os jeitos de pedir um controle, sem pegar lançamento nem consulta', () => {
    for (const pergunta of [PEDIDO, 'faz pra mim um controle de vacina', 'quero uma ficha de visita', 'monta um checklist de trator', 'põe mais um campo de dose', 'preciso de uma planilha de chuva', 'abre o MAK Studio']) assert.equal(pedidoDeConstrucao({ pergunta }), true, pergunta);
    for (const pergunta of ['lança 40 kg de sal', 'coloca 30 bois no campo 3', 'tira o gado do campo da sede', 'quanto tem de ureia?', 'faz a transferência do lote 2']) assert.equal(pedidoDeConstrucao({ pergunta }), false, pergunta);
    assert.equal(pedidoDeConstrucao({ pergunta: 'Pode ser fora do mapa', historico: [{ texto: PEDIDO }, { texto: 'Não consegui.' }] }), true);
  });

  test('a conferência leve também passa pela rota do Studio', async () => {
    const op = buscarExecutavel('studio.definicao.criar');
    const passo = { metodo: 'POST', url: op.rota.url, opId: op.id, pedido: {}, titulo: 'x', ajustar: async () => ({ operation_id: `op-${randomUUID()}`, empresa_id: x.e1.id, tipo: 'modulo', nome: 'A' }) };
    const { CABECALHO_ENSAIO, segredoDoEnsaio } = await import('../src/modules/assistente/assistenteEnsaio.js');
    const escreverRota = async (method, url, payload) => { const r = await app.inject({ method, url, headers: { authorization: `Bearer ${x.token}`, [CABECALHO_ENSAIO]: segredoDoEnsaio() }, payload }); return { statusCode: r.statusCode, body: r.body }; };
    assert.equal((await ensaiarPedido([passo], { escreverRota })).nome, 'A');
    assert.equal((await definicoes()).length, 0);
  });
});
