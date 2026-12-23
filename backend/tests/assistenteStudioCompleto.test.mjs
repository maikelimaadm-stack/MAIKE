/**
 * MAK IA — a conversa monta no MAK Studio tudo o que a definição aceita (D-PROD-810). PostgreSQL real, rotas reais, HTTP
 * autenticado; a IA é FALSA (nenhuma chamada paga, nenhum tráfego externo).
 *
 * O que se prova: o que a IA escreve, com os deslizes dela, vira definição que publica; cada coisa aparece no cartão em
 * palavras; mudar um pedaço não apaga o resto; e nenhuma propriedade entra sem a pessoa ver.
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
const { definirFabricaClienteAssistente } = await import('../src/modules/assistente/assistenteService.js');
const { CONSTRUTOR_DO_MODULO, conferirModulo } = await import('../../compartilhado/makStudio/index.js');
const { CATALOGO_DO_MAIKE } = await import('../../compartilhado/makStudio/hospedeiro/maike.js');
const { campoEmPalavras, mudancasDoModulo } = await import('../src/modules/assistente/construtor/studioEmPalavras.js');
const { contaEmPalavras } = await import('../src/modules/assistente/construtor/contaEmPalavras.js');
const { comOsCodigos } = await import('../src/modules/assistente/construtor/peloNome.js');
const { completarCom, normalizar } = await import('../src/modules/assistente/construtor/escritaDoStudio.js');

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

const chamar = async (method, url, payload) => {
  const r = await app.inject({ method, url, headers: { authorization: `Bearer ${x.token}` }, ...(payload ? { payload } : {}) });
  assert.equal(r.statusCode, 200, `${url}: ${r.body}`);
  return r.json();
};
const perguntar = (pergunta) => chamar('POST', '/assistente/perguntar', { empresa_id: x.e1.id, pergunta });
const confirmar = async (acao) => { const r = await chamar('POST', '/assistente/lancamentos/confirmar', { vale: acao.vale }); assert.equal(r.lancado, true, JSON.stringify(r)); };
const ultima = async () => (await prisma().definicao.findMany({ where: { cliente_id: x.c }, orderBy: { createdAt: 'asc' } })).at(-1);
const propor = (alteracoes, extra = {}) => usar('propor_construcao', { tipo: 'modulo', alteracoes, resumo: 'Romaneio de madeira', ...extra });
/** Propõe, confere que virou cartão, e devolve o cartão e o que a IA leu. */
const pedir = async (alteracoes, extra = {}) => {
  const ia = antiga([propor(alteracoes, extra), final()]);
  const [acao] = (await perguntar('monta um controle no studio')).acoes ?? [];
  assert.ok(acao, JSON.stringify(ia.voltou(0)));
  return { acao, l: linhas(acao), voltou: ia.voltou(0) };
};

const add = (campo, extra = {}) => ({ op: 'adicionar_campo', campo, ...extra });
/** Um romaneio de verdade, escrito como uma IA escreve: conta com número solto e sinal, opção pelo nome, partes sem id, ordem em texto. */
const ROMANEIO = [
  { op: 'definir_dados', dados: { nome: 'Romaneio de madeira', nome_plural: 'Romaneios', categoria: 'operacao', icone: 'patrimonio' } },
  { op: 'definir_grupo', item: { nome: 'Valores' } },
  add({ tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje' }),
  add({ tipo: 'data', rotulo: 'Entrega' }),
  add({ tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Caminhão' }),
  add({ tipo: 'texto_curto', rotulo: 'Placa', copiado_de: { vinculo: 'c_caminhao', dado: 'placa' }, pesquisa: true }),
  add({ tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'c_caminhao', lista: 'combustiveis' } }),
  add({ tipo: 'situacao', rotulo: 'Situação', padrao: 'Pedido', opcoes: [{ rotulo: 'Pedido', cor: 'amarelo' }, { rotulo: 'Entregue', cor: 'verde' }] }),
  add({ tipo: 'subtabela', rotulo: 'Toras', campos: [{ tipo: 'decimal', rotulo: 'Comprimento' }, { tipo: 'inteiro', rotulo: 'Peças' }, { tipo: 'formula', rotulo: 'Metros', formula: { op: '*', args: ['c_comprimento', 'c_pecas'] } }] }),
  add({ tipo: 'totalizador', rotulo: 'Total', total: { itens: 'c_toras', campo: 'c_metros', operacao: 'soma' } }),
  add({ tipo: 'decimal', rotulo: 'Desconto', casas: 1, minimo: 0, maximo: 100 }),
  add({ tipo: 'formula', rotulo: 'Cobrar', formula: { op: 'arredondar', casas: 1, args: [{ op: 'se', condicao: { campo: 'c_situacao', op: 'igual', valor: 'Entregue' }, entao: { op: '-', args: ['c_total', { op: 'se_vazio', args: ['c_desconto', 0] }] }, senao: 0 }] } }),
  add({ tipo: 'formula', rotulo: 'Dias', formula: { op: 'dias_entre', args: ['c_data', 'hoje'] } }),
  add({ tipo: 'monetario', rotulo: 'Preço', grupo_acesso: 'g_valores' }),
  { op: 'definir_regra', item: { quando: { e: [{ campo: 'c_situacao', op: 'igual', valor: 'Entregue' }, { campo: 'c_entrega', op: 'vazio' }] }, entao: 'recusar', mensagem: 'Falta a data da entrega', campo: 'c_entrega' } },
  { op: 'definir_regra', item: { quando: { campo: 'c_data', op: 'menor', valor: { hoje: true, dias: -30 } }, entao: 'avisar', mensagem: 'Data antiga' } },
  { op: 'definir_fluxo', fluxo: { aprovacao: { campo: 'c_desconto', op: 'maior', valor: 10 } } },
  { op: 'definir_telas', telas: { formulario: { secoes: [{ rotulo: 'Carga', campos: [['c_data', 'c_entrega'], 'c_caminhao', 'c_placa', 'c_toras'] }, { rotulo: 'Fecho', campos: ['c_situacao', 'c_desconto', 'c_preco'] }] },
    listagem: { colunas: ['c_data', { campo: 'c_situacao', largura: 160 }, 'c_total'], ordem: { campo: 'c_data', direcao: 'desc' }, filtros_rapidos: ['c_situacao'], totais: ['c_total'], agrupar: 'c_situacao', modo: 'tabela' } } },
  { op: 'definir_offline', offline: { excluir: true, dados: { recorte: 'usuario', dias: 30 } } },
  { op: 'definir_titulo', campos: ['c_data', 'c_caminhao'] },
];

describe('a conversa monta tudo o que o Studio aceita', () => {
  beforeEach(async () => {
    globalThis.fetch = /** @type {any} */ (async () => { throw new Error('rede bloqueada no teste'); });
    await limparBanco();
    x = await montarTenant(app);
    process.env[CHAVE] = x.admId;
  });

  test('um romaneio inteiro: o cartão diz cada coisa em palavras, e o rascunho publica para teste', async () => {
    const { acao, l, voltou } = await pedir(ROMANEIO);
    assert.equal(voltou.falta_para_publicar, undefined, JSON.stringify(voltou.falta_para_publicar));
    assert.match(l.Placa, /vem preenchido de Caminhão: Placa.*entra na busca/);
    assert.match(l.Combustível, /mostra só Combustíveis aceitos de Caminhão/);
    assert.match(l.Situação, /Pedido \(amarelo\), Entregue \(verde\).*já vem com: Pedido/);
    assert.match(l.Toras, /Comprimento, Peças, Metros \(Comprimento × Peças\)/);
    assert.match(l.Desconto, /1 casa decimal.*no mínimo 0; no máximo 100/);
    assert.equal(l.Cobrar, 'Campo calculado; (Total − (Desconto, ou 0 se estiver vazio) se Situação é Entregue, senão 0), arredondado para 1 casa decimal');
    assert.match(l.Dias, /dias entre Data e hoje/);
    assert.match(l.Preço, /só quem é do grupo Valores vê/);
    assert.match(l['Grupos de quem vê'], /^Valores;/);
    assert.equal(l['Regra 1'], 'não deixa gravar quando Situação é Entregue e Entrega está vazio: Falta a data da entrega (mostra em Entrega)');
    assert.equal(l['Regra 2'], 'avisa quando Data menor que hoje menos 30 dias: Data antiga');
    assert.equal(l.Confirmação, 'com aprovação quando Desconto maior que 10');
    assert.equal(l['Partes do formulário'], 'Carga (Data ao lado de Entrega, Caminhão, Placa, Toras); Fecho (Situação, Desconto, Preço)');
    assert.equal(l['Colunas da lista'], 'Data, Situação (largura 160), Total');
    assert.equal(l['Ordem da lista'], 'Data, do mais novo para o mais antigo');
    assert.equal(l['Filtros à mão'], 'Situação');
    assert.equal(l['Totais no pé da lista'], 'Total');
    assert.equal(l['Lista agrupada por'], 'Situação');
    assert.equal(l['Sem internet'], 'criar, editar, excluir; guarda no aparelho só os lançamentos da própria pessoa dos últimos 30 dias');

    await confirmar(acao);
    const d = await ultima();
    assert.deepEqual(d.rascunho.regras.map((r) => r.id), ['r_falta_a_data_da_entrega', 'r_data_antiga']);
    assert.deepEqual(d.rascunho.telas.formulario.secoes[0], { id: 's_carga', rotulo: 'Carga', grupos: [['c_data', 'c_entrega'], ['c_caminhao'], ['c_placa'], ['c_toras']] });
    // O filtro, a ordem e o total pediram a marca no campo, e ela foi junto.
    assert.deepEqual(['c_situacao', 'c_data', 'c_total'].map((id) => { const c = d.rascunho.campos.find((y) => y.id === id); return [c.filtro, c.ordenavel]; }), [[true, undefined], [undefined, true], [undefined, true]]);
    await chamar('POST', `/studio/definicoes/${d.id}/publicar`, { operation_id: `op-${randomUUID()}`, versao: d.versao, para: 'teste' });
  });

  test('mudar um pedaço da lista guarda o resto; tirar a aprovação deixa a confirmação', async () => {
    await confirmar((await pedir(ROMANEIO)).acao);
    const d = await ultima();
    const { acao, l } = await pedir([
      { op: 'definir_telas', telas: { listagem: { totais: ['c_total', 'c_desconto'], agrupar: null } } },
      { op: 'definir_fluxo', fluxo: { aprovacao: false } },
      { op: 'definir_grupo', item: { id: 'g_valores', nome: 'Preços' } },
    ], { id: d.id });
    assert.equal(l['Totais no pé da lista'], 'Total → Total, Desconto');
    assert.equal(l['Lista agrupada por'], 'Situação → sai');
    assert.equal(l['Colunas da lista'], undefined, 'o que não muda não aparece');
    assert.equal(l.Confirmação, 'com aprovação quando Desconto maior que 10 → sem aprovação');
    assert.match(l.Preço, /grupo Valores vê → .*grupo Preços vê/);
    assert.equal(l.Também, undefined);
    await confirmar(acao);
    const { rascunho } = await ultima();
    assert.deepEqual(rascunho.telas.listagem.colunas.length, 3);
    assert.deepEqual(rascunho.fluxo, { confirmacao: true });
    assert.equal(rascunho.telas.formulario.secoes.length, 2);
  });

  test('etapas, quadro, calendário, assinatura e o que está dentro da lista de itens (D-PROD-815)', async () => {
    const ENCOMENDA = [
      { op: 'definir_dados', dados: { nome: 'Encomenda' } },
      { op: 'definir_grupo', item: { nome: 'Chefia' } },
      add({ tipo: 'texto_curto', rotulo: 'Cliente' }), add({ tipo: 'data', rotulo: 'Entrega' }), add({ tipo: 'decimal', rotulo: 'Peso' }),
      add({ tipo: 'situacao', rotulo: 'Etapa', opcoes: [{ rotulo: 'Pedido' }, { rotulo: 'Cortado' }, { rotulo: 'Entregue' }] }),
      add({ tipo: 'assinatura', rotulo: 'Quem recebeu' }),
      add({ tipo: 'subtabela', rotulo: 'Peças', campos: [{ tipo: 'texto_curto', rotulo: 'Medida' }, { tipo: 'inteiro', rotulo: 'Quantas' }] }),
      { op: 'definir_etapas', etapas: { campo: 'c_etapa', inicial: 'Pedido', fim: ['Entregue'], passagens: [{ de: 'Pedido', para: 'Cortado' }, { de: 'Cortado', para: 'Entregue', grupo: 'Chefia', quando: { campo: 'c_peso', op: 'nao_vazio' } }] } },
      { op: 'definir_telas', telas: { listagem: { modo: 'quadro', quadro_por: 'c_etapa', calendario_por: 'c_entrega' } } },
    ];
    const { acao, l, voltou } = await pedir(ENCOMENDA);
    assert.equal(voltou.falta_para_publicar, undefined, JSON.stringify(voltou.falta_para_publicar));
    for (const parte of [/Pedido/, /Cortado/, /Entregue/, /Chefia/, /Peso/]) assert.match(l.Etapas, parte);
    assert.deepEqual([l['Quadro por'], l['Calendário por']], ['Etapa', 'Entrega']);
    assert.match(l['Quem recebeu'], /ssinatura/);
    assert.ok(!/o_pedido|c_etapa|g_chefia/.test(JSON.stringify(l)), 'nenhum código no cartão');
    await confirmar(acao);
    let d = await ultima();
    assert.deepEqual([d.rascunho.fluxo.etapas.inicial, d.rascunho.fluxo.etapas.passagens[1].grupo], ['o_pedido', 'g_chefia']);
    await chamar('POST', `/studio/definicoes/${d.id}/publicar`, { operation_id: `op-${randomUUID()}`, versao: d.versao, para: 'teste' });

    d = await ultima();
    const muda = await pedir([
      { op: 'adicionar_campo_do_item', lista: 'c_pecas', campo: { tipo: 'decimal', rotulo: 'Largura' } },
      { op: 'alterar_campo_do_item', lista: 'c_pecas', campo: 'c_medida', dados: { obrigatorio: true } },
    ], { id: d.id });
    assert.match(JSON.stringify(muda.l), /Largura/);
    await confirmar(muda.acao);
    const pecas = (await ultima()).rascunho.campos.find((c) => c.id === 'c_pecas');
    assert.deepEqual(pecas.campos.map((c) => [c.rotulo, c.obrigatorio === true]), [['Medida', true], ['Quantas', false], ['Largura', false]]);
  });

  test('um igual a outro (D-PROD-830): vem tudo menos o que é só do original, com o nome novo e o que muda', async () => {
    await confirmar((await pedir(ROMANEIO)).acao);
    const d = await ultima();
    await confirmar((await pedir([add({ tipo: 'vinculo', alvo: `modulo:${d.id}`, rotulo: 'Volta de' }), { op: 'remover_campo', campo: 'c_entrega' }, { op: 'remover_regra', id: 'r_falta_a_data_da_entrega' }], { id: d.id })).acao);
    const original = await ultima();
    const { acao, l } = await pedir([{ op: 'definir_dados', dados: { nome: 'Romaneio de gado' } }, add({ tipo: 'inteiro', rotulo: 'Cabeças' })], { copiar_de: d.id });
    assert.deepEqual([l['Cópia de'], l.Nome], ['Romaneio de madeira; o original não muda, e os lançamentos dele não vêm', 'Romaneio de gado']);
    assert.match(l['Fica de fora'], /^Volta de: aponta para o próprio original/);
    assert.match(l.Cabeças, /inteiro/i);
    assert.ok(l.Placa && l['Regra 1'] && l['Colunas da lista']);
    await confirmar(acao);
    const nova = await ultima();
    assert.notEqual(nova.id, d.id);
    assert.deepEqual([nova.nome, nova.situacao, nova.rascunho.campos.some((c) => c.id === 'c_volta_de' || c.aposentado)], ['Romaneio de gado', 'rascunho', false]);
    assert.deepEqual((await prisma().definicao.findUnique({ where: { cliente_id_id: { cliente_id: x.c, id: d.id } } })).rascunho, original.rascunho);
    // Regra que citava o campo que ficou de fora: volta à IA pelo nome, e ela tira na mesma proposta.
    await confirmar((await pedir([{ op: 'definir_regra', item: { id: 'r_volta', quando: { campo: 'c_volta_de', op: 'nao_vazio' }, entao: 'avisar', mensagem: 'É uma volta' } }], { id: d.id })).acao);
    const presa = antiga([propor([], { copiar_de: d.id }), final()]);
    await perguntar('copia');
    assert.match(JSON.stringify(presa.voltou(0).problemas), /regras/);
    assert.equal((await pedir([{ op: 'remover_regra', id: 'r_volta' }], { copiar_de: d.id })).l.Nome, 'Cópia de Romaneio de madeira');
    await confirmar((await pedir([{ op: 'remover_regra', id: 'r_volta' }], { id: d.id })).acao);
    // Sem mudar nada, nasce "Cópia de"; o mesmo nome do original é recusado, e copiar não se mistura com mudar.
    assert.equal((await pedir([], { copiar_de: d.id })).l.Nome, 'Cópia de Romaneio de madeira');
    const recusa = async (alteracoes, extra) => { const ia = antiga([propor(alteracoes, extra), final()]); await perguntar('copia'); return JSON.stringify(ia.voltou(0)); };
    assert.match(await recusa([{ op: 'definir_dados', dados: { nome: 'Romaneio de madeira' } }], { copiar_de: d.id }), /já existe/);
    assert.match(await recusa([], { copiar_de: d.id, id: d.id }), /não vai com id/);
  });

  test('o cadastro que a definição cita aparece pelo nome e tem de existir (D-PROD-831)', async () => {
    const [sal, racao] = await Promise.all(['Sal mineral', 'Ração'].map((nome_produto, i) => prisma().produto.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, numero_produto: String(9100 + i), nome_produto, unidade_principal_estoque: 'KG' } })));
    const montar = (nome, padrao, valor) => [
      { op: 'definir_dados', dados: { nome } },
      add({ tipo: 'vinculo', alvo: 'produto', rotulo: 'Insumo', padrao }),
      add({ tipo: 'decimal', rotulo: 'Dose', minimo: '0.5', maximo: '10', padrao: '1.5' }),
      add({ tipo: 'lista_multipla', rotulo: 'Turnos', padrao: ['Manhã', 'Tarde'], opcoes: [{ rotulo: 'Manhã' }, { rotulo: 'Tarde' }] }),
      add({ tipo: 'texto_curto', rotulo: 'Motivo', visivel_se: { campo: 'c_insumo', op: 'em', valor: [valor] } }),
      { op: 'definir_regra', item: { quando: { e: [{ campo: 'c_insumo', op: 'igual', valor }, { campo: 'c_dose', op: 'maior', valor: '5' }] }, entao: 'avisar', mensagem: 'Dose alta' } },
    ];
    const { acao, l } = await pedir(montar('Trato', { id: sal.id, rotulo: 'Sal mineral' }, racao.id));
    assert.match(l.Insumo, /já vem com: Sal mineral/);
    assert.match(l.Motivo, /aparece se Insumo é um de Ração/);
    assert.match(l['Regra 1'], /quando Insumo é Ração e Dose maior que 5/);
    assert.match(l.Dose, /já vem com: 1,5; no mínimo 0,5; no máximo 10/);
    assert.match(l.Turnos, /já vem com: Manhã, Tarde/);
    assert.ok(![sal.id, racao.id].some((id) => JSON.stringify(l).includes(id)), JSON.stringify(l));
    await confirmar(acao);
    const d = await ultima();
    assert.equal(d.rascunho.campos[0].padrao.id, sal.id);
    // Uma escolha só, num campo de várias, também vira lista.
    const so = await pedir([{ op: 'alterar_campo', campo: 'c_turnos', dados: { padrao: 'Tarde' } }], { id: d.id });
    assert.match(so.l.Turnos, /já vem com: Manhã, Tarde → .*já vem com: Tarde$/);
    // Trocar só o cadastro aparece, com o antes e o depois.
    const troca = await pedir([{ op: 'alterar_campo', campo: 'c_insumo', dados: { padrao: { id: racao.id, rotulo: 'Ração' } } }], { id: d.id });
    assert.match(troca.l.Insumo, /já vem com: Sal mineral → .*já vem com: Ração/);

    for (const [padrao, valor, codigo] of [[{ id: 'nao_existe', rotulo: 'Sal' }, sal.id, 'cadastro_nao_achado'], [{ id: sal.id, rotulo: 'Ração' }, sal.id, 'cadastro_trocado'], [null, 'Ração', 'cadastro_nao_achado']]) {
      const ia = antiga([propor(montar(`Outro ${codigo} ${valor}`, padrao, valor)), final()]);
      assert.equal((await perguntar('monta um controle no studio')).acoes?.[0], undefined);
      assert.equal(ia.voltou(0).problemas?.[0]?.codigo, codigo, JSON.stringify(ia.voltou(0)));
    }
  });

  test('o que a IA pôs fora do lugar entra ou volta; nunca some (D-PROD-832)', async () => {
    const base = [{ op: 'definir_dados', dados: { nome: 'Rondas' } }, add({ tipo: 'data', rotulo: 'Data' }), add({ tipo: 'texto_curto', rotulo: 'Quem' })];
    const { l } = await pedir([...base, { op: 'alterar_campo', campo: 'c_quem', obrigatorio: true, ajuda: 'Nome de quem fez' }, { op: 'definir_titulo', titulo: 'c_quem' }]);
    assert.match(l.Quem, /obrigatório; ajuda: Nome de quem fez/);
    assert.equal(l['Nome de cada lançamento'], 'Quem');
    for (const [ultima_, espera] of [[add({ tipo: 'foto', rotulo: 'Foto' }, { obrigatorio: true }), /adicionar_campo: não leva "obrigatorio"/], [{ op: 'definir_titulo' }, /definir_titulo: falta "campos"/]]) {
      const ia = antiga([propor([...base, ultima_]), final()]);
      assert.equal((await perguntar('monta um controle no studio')).acoes?.[0], undefined);
      assert.match(ia.voltou(0).problemas[0].mensagem, espera);
      assert.equal(ia.voltou(0).problemas[0].indice, 3);
    }
  });

  test('a data que sai de outra: vencimento e fim da carência (D-PROD-816)', async () => {
    const { acao, l } = await pedir([
      { op: 'definir_dados', dados: { nome: 'Aplicações' } },
      add({ tipo: 'data', rotulo: 'Aplicada em', obrigatorio: true }),
      add({ tipo: 'inteiro', rotulo: 'Carência' }),
      add({ tipo: 'data_calculada', rotulo: 'Liberado em', formula: { op: 'somar_dias', args: ['c_aplicada_em', 'c_carencia'] }, filtro: true }),
      add({ tipo: 'data_calculada', rotulo: 'Avisar em', formula: { op: 'somar_dias', args: ['c_aplicada_em', -2] } }),
      { op: 'definir_telas', telas: { listagem: { modo: 'calendario', calendario_por: 'c_liberado_em' } } },
    ]);
    assert.match(l['Liberado em'], /Aplicada em mais Carência dias/);
    assert.match(l['Avisar em'], /Aplicada em menos 2 dias/);
    await confirmar(acao);
    assert.equal(conferirModulo((await ultima()).rascunho, { catalogo: CATALOGO_DO_MAIKE, existem: [], modulos: new Map() }).problemas.length, 0);
  });

  test('campo, cadastro, tipo e grupo pelo nome, e condição com sinal, entram de primeira (D-PROD-832)', async () => {
    const { acao, l } = await pedir([
      { op: 'definir_nome', nome: 'Entregas de insumo' },
      add({ tipo: 'data', rotulo: 'Data' }), add({ tipo: 'vinculo', alvo: 'talhão', rotulo: 'Talhão' }), add({ tipo: 'vinculo', alvo: 'máquinas', rotulo: 'Trator' }),
      add({ tipo: 'texto', rotulo: 'Placa', copiado_de: { vinculo: 'Trator', dado: 'placa' } }),
      // "Quantidade" existe no item e fora dele: a conta do item usa a do item.
      add({ tipo: 'numero', rotulo: 'Quantidade' }),
      add({ tipo: 'itens', rotulo: 'Produtos', campos: [{ tipo: 'numero', rotulo: 'Quantidade' }, { tipo: 'moeda', rotulo: 'Preço' }, { tipo: 'formula', rotulo: 'Valor', formula: { op: '*', args: ['Quantidade', 'Preço'] } }] }),
      add({ tipo: 'total', rotulo: 'Total', total: { itens: 'Produtos', campo: 'Valor', operacao: 'soma' }, grupo_acesso: 'Preços' }),
      { op: 'definir_grupo', item: { nome: 'Preços' } },
      { op: 'definir_regra', item: { quando: [{ campo: 'Quantidade', operador: '>', valor: 100 }], entao: 'bloquear', mensagem: 'Demais' } },
      { op: 'alterar_campo_do_item', lista: 'Produtos', campo: 'Preço', dados: { obrigatorio: true } },
      { op: 'definir_titulo', campos: ['Data', 'Talhão'] },
      { op: 'definir_telas', telas: { listagem: { colunas: ['Data', 'Total'], ordem: '-Data', filtros_rapidos: ['Talhão'] } } },
      { op: 'definir_offline', offline: false },
    ]);
    assert.match(l.Talhão, /escolhido em Área ou pasto/);
    assert.match(l.Placa, /vem preenchido de Trator: Placa/);
    assert.match(l.Total, /soma de Valor em Produtos; só quem é do grupo Preços vê/);
    assert.equal(l['Regra 1'], 'não deixa gravar quando Quantidade maior que 100: Demais');
    assert.deepEqual([l['Nome de cada lançamento'], l['Colunas da lista'], l['Ordem da lista'], l['Filtros à mão']], ['Data · Talhão', 'Data, Total', 'Data, do mais novo para o mais antigo', 'Talhão']);
    assert.match(l['Sem internet'], /^só consulta/);
    await confirmar(acao);
    const { rascunho: d } = await ultima();
    const campo = (id) => d.campos.find((c) => c.id === id);
    assert.deepEqual(campo('c_produtos').campos.find((c) => c.id === 'c_valor').formula.args, [{ campo: 'c_quantidade' }, { campo: 'c_preco' }]);
    assert.equal(campo('c_produtos').campos.find((c) => c.id === 'c_preco').obrigatorio, true);
    assert.deepEqual([campo('c_talhao').alvo, campo('c_trator').alvo, d.regras[0].quando.campo], ['area', 'bem_patrimonial', 'c_quantidade']);
  });

  test('campo de mesmo código no item e fora dele: cada condição olha o cadastro do seu', async () => {
    const quem = { cliente_id: x.c, empresa_id: x.e1.id };
    const p = await prisma().produto.create({ data: { ...quem, numero_produto: '9200', nome_produto: 'Adubo', unidade_principal_estoque: 'KG' } });
    const s = await prisma().setor.create({ data: { ...quem, numero_setor: '91', nome: 'Setor Norte' } });
    const { l } = await pedir([
      { op: 'definir_dados', dados: { nome: 'Rateio' } }, add({ tipo: 'vinculo', alvo: 'produto', rotulo: 'Cadastro' }),
      add({ tipo: 'texto_curto', rotulo: 'Obs', visivel_se: { campo: 'c_cadastro', op: 'igual', valor: p.id } }),
      add({ tipo: 'subtabela', rotulo: 'Partes', campos: [{ tipo: 'vinculo', alvo: 'setor', rotulo: 'Cadastro' }, { tipo: 'texto_curto', rotulo: 'Nota', visivel_se: { campo: 'c_cadastro', op: 'igual', valor: s.id } }] }),
    ]);
    assert.match(l.Obs, /aparece se Cadastro é Adubo/);
  });

  test('nome que serve para dois não é escolhido por conta própria', () => {
    const campos = [{ id: 'c_a', rotulo: 'Peso' }, { id: 'c_b', rotulo: 'peso' }, { id: 'c_c', rotulo: 'Data', aposentado: true }, { id: 'c_d', rotulo: 'Data' }];
    assert.deepEqual(comOsCodigos({ op: 'definir_titulo', campos: ['Peso', 'Data', 'c_a'] }, campos, []).campos, ['Peso', 'c_d', 'c_a']);
  });

  test('o vocabulário ensina tudo isso e ainda cabe na resposta', async () => {
    const ia = antiga([usar('vocabulario_construcao', { tipo: 'modulo' }), final()]);
    await perguntar('monta um controle no studio');
    const v = ia.voltou(0);
    assert.ok(ia.tamanho(0) < 14_000, String(ia.tamanho(0)));
    for (const k of ['regra', 'aprovacao', 'formulario', 'tabela', 'quem_ve', 'sem_internet', 'conta', 'condicao', 'etapas']) assert.ok(v.como_escrever[k], k);
    assert.deepEqual(v.cadastros.find((c) => c.alvo === 'bem_patrimonial').listas, ['combustiveis']);
    const cadastro = antiga([usar('vocabulario_construcao', { tipo: 'extensao' }), final()]);
    await perguntar('põe um campo novo no cadastro de produtos');
    const texto = JSON.stringify(cadastro.voltou(0));
    assert.ok(!/não é preenchido pela conversa/.test(texto), 'desde a D-PROD-781 a conversa preenche');
    assert.match(texto, /definir_grupo/);
  });

  test('módulo com muitos campos: a IA recebe a lista inteira, resumida, e nunca um texto cortado', async () => {
    const muitos = Array.from({ length: 60 }, (_, i) => add({ tipo: 'texto_curto', rotulo: `Informação número ${i + 1}`, ajuda: 'Escreva do jeito que a pessoa falou, sem abreviar nada do que foi dito', obrigatorio: i % 2 === 0 }));
    await confirmar((await pedir([{ op: 'definir_dados', dados: { nome: 'Ficha grande' } }, ...muitos])).acao);
    const { id } = await ultima();
    const ia = antiga([usar('vocabulario_construcao', { tipo: 'modulo', id }), final()]);
    await perguntar('muda a ficha grande no studio');
    const v = ia.voltou(0);
    assert.equal(v.atual.campos.length, 60);
    assert.ok(v.como_escrever && v.alteracoes.length && ia.tamanho(0) <= 14_500, String(ia.tamanho(0)));
    assert.match(v.observacao, /muitos campos/);
  });

  test('aplicativo: o cartão diz o que cada item abre, os atalhos, onde abre primeiro e o que não faz sem internet', async () => {
    await confirmar((await pedir(ROMANEIO)).acao);
    const { id } = await ultima();
    const ia = antiga([usar('vocabulario_construcao', { tipo: 'aplicativo' }), usar('propor_construcao', { tipo: 'aplicativo', resumo: 'App', alteracoes: [
      { op: 'definir_dados', dados: { nome: 'App da serraria', tela_inicial: 'a_cargas', plataformas: ['android', 'ios'], funcionamento: 'offline' } },
      { op: 'definir_item', item: { rotulo: 'Cargas', modulo: id } }, { op: 'definir_item', tela: 'Estoque' },
      { op: 'definir_acao_rapida', item: { item: 'a_cargas', acao: 'novo', rotulo: 'Lançar carga' } }, { op: 'definir_offline', offline: { excluir: false } },
    ] }), final()]);
    const [acao] = (await perguntar('cria um aplicativo com o romaneio')).acoes ?? [];
    assert.ok(ia.voltou(0).como_escrever.atalho);
    assert.ok(acao, JSON.stringify(ia.voltou(1)));
    const l = linhas(acao);
    assert.deepEqual([l['O que junta'], l['Abre em'], l.Atalhos, l['Onde funciona'], l['Sem internet'], l.Funcionamento], ['Cargas (Romaneio de madeira), Estoque', 'Cargas (Romaneio de madeira)', 'Lançar carga (lançar em Cargas (Romaneio de madeira))', 'Android, iPhone', 'não deixa excluir', 'Primeiro no aparelho']);
    await confirmar(acao);
  });

  test('o que está errado de verdade volta com o motivo, e no lugar em que a IA escreveu', async () => {
    const base = [{ op: 'definir_dados', dados: { nome: 'X' } }, add({ tipo: 'data', rotulo: 'Data' })];
    const casos = [
      [[...base, { op: 'definir_telas', telas: { listagem: { filtros_rapidos: ['c_nada'] } } }], /campo que não existe: c_nada/],
      [[...base, add({ tipo: 'texto_longo', rotulo: 'Nota' }), { op: 'definir_telas', telas: { listagem: { totais: ['c_nota'] } } }], /o total precisa de um número/],
      [[...base, { op: 'definir_telas', telas: { listagem: { ordem: 'c_data' } } }, { op: 'remover_campo', campo: 'c_nada' }], /alteracoes\[3\]|"indice":3/],
      [[...base, add({ tipo: 'texto_curto', rotulo: 'Quem', grupo_acesso: 'g_chefes' })], /grupo de acesso não existe/],
    ];
    for (const [alteracoes, motivo] of casos) {
      const ia = antiga([propor(alteracoes), final('Ainda não dá.')]);
      assert.deepEqual((await perguntar('monta um controle no studio')).acoes ?? [], [], String(motivo));
      assert.match(JSON.stringify(ia.voltou(0)), motivo);
    }
  });
});

describe('nada entra sem aparecer no cartão', () => {
  const campo = { id: 'c_a', tipo: 'decimal', rotulo: 'A' };
  const outros = [{ id: 'c_m', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' }];
  test('cada propriedade do campo que muda o uso tem palavras próprias', () => {
    const casos = {
      obrigatorio: true, obrigatorio_se: { campo: 'c_m', op: 'vazio' }, visivel: false, visivel_se: { campo: 'c_m', op: 'vazio' }, somente_leitura: true, casas: 2, unidade: 'kg', minimo: '1', maximo: '9', max_caracteres: 10, limite: 2,
      padrao: '5', multiplo: null, so_nome: true, pesquisa: true, ajuda: 'Olhe o visor', grupo_acesso: 'g_x', copiado_de: { vinculo: 'c_m', dado: 'medidor' }, restrito_por: { vinculo: 'c_m', lista: 'combustiveis' },
      opcoes: [{ id: 'o_a', rotulo: 'Um', cor: 'azul' }], formula: { valor: '1' },
    };
    const antes = campoEmPalavras(campo, outros);
    for (const [k, v] of Object.entries(casos)) if (v !== null) assert.notEqual(campoEmPalavras({ ...campo, [k]: v }, outros), antes, k);
  });
  test('opção de mesmo código em dois campos: cada uma com o nome dela; casas e dia como se escreve', () => {
    const campos = [{ id: 'c_a', tipo: 'lista', rotulo: 'A', opcoes: [{ id: 'o_x', rotulo: 'Norte' }] }, { id: 'c_b', tipo: 'lista', rotulo: 'B', opcoes: [{ id: 'o_x', rotulo: 'Sul' }] }, { id: 'c_peso', tipo: 'peso', rotulo: 'Peso' }, { id: 'c_dia', tipo: 'data', rotulo: 'Dia' }];
    const visivel_se = { e: [{ campo: 'c_a', op: 'igual', valor: 'o_x' }, { campo: 'c_b', op: 'em', valor: ['o_x'] }, { campo: 'c_peso', op: 'maior', valor: '10.5' }, { campo: 'c_dia', op: 'menor', valor: '2026-12-01' }] };
    assert.match(campoEmPalavras({ id: 'c_t', tipo: 'texto_curto', rotulo: 'T', visivel_se }, campos), /aparece se A é Norte e B é um de Sul e Peso maior que 10,5 e Dia menor que 01\/12\/2026/);
  });

  test('cada parte da definição que muda aparece, com nome próprio ou pelo Studio', () => {
    const antes = { formato: 1, tipo: 'modulo', nome: 'X', categoria: 'outros', titulo: [], campos: [campo, ...outros], telas: { listagem: { colunas: [{ campo: 'c_a' }] } } };
    const mudancas = [
      { nome_plural: 'Xis' }, { icone: 'mapa' }, { categoria: 'operacao' }, { descricao: 'Oi' }, { titulo: ['c_a'] }, { fluxo: { confirmacao: true } }, { grupos_acesso: [{ id: 'g_a', nome: 'A' }] },
      { regras: [{ id: 'r_a', quando: { campo: 'c_a', op: 'maior', valor: '1' }, entao: 'avisar', mensagem: 'M' }] }, { offline: { anexos: false } }, { offline: { arquivos_so_wifi: true, sincronizar: 'manual' } }, { offline: { dados: { recorte: 'todos', dias: null } } },
      { integracoes: [{ id: 'i_a', tipo: 'manutencao.tarefa', liga: {} }] }, { telas: { listagem: { colunas: [{ campo: 'c_a', largura: 90 }] } } }, { telas: { listagem: { colunas: [{ campo: 'c_a', visivel: false }] } } }, { telas: { listagem: { colunas: [{ campo: 'c_a' }], modo: 'cartoes' } } },
      { telas: { ...antes.telas, formulario: { secoes: [{ id: 's_a', rotulo: 'P', grupos: [['c_a']] }] } } },
    ];
    for (const m of mudancas) assert.ok(mudancasDoModulo(antes, { ...antes, ...m }).length > 0, JSON.stringify(m));
    // Texto fixo numa ligação: antes saía "[object Object]".
    const [linha] = mudancasDoModulo(antes, { ...antes, integracoes: [{ id: 'i_a', tipo: 'manutencao.tarefa', quando: { campo: 'c_a', op: 'maior', valor: '1' }, liga: { maquina: { campo: 'c_m' }, descricao: { fixo: 'Lavar' } } }] });
    assert.equal(linha.valor, 'Abrir tarefa de manutenção, quando A maior que 1: só simulado, não lança de verdade (Máquina: Máquina, O que fazer: Lavar)');
  });
  test('toda operação de conta do motor sai em palavras', async () => {
    const { OPERACOES } = await import('../../compartilhado/plataforma/formulas.js');
    for (const [op, [min]] of Object.entries(OPERACOES)) {
      const frase = contaEmPalavras({ op, args: Array.from({ length: min }, (_, i) => ({ campo: `c_${i}` })), casas: 1, para: 'h', grandeza: 'volume', condicao: {} }, (id) => id.toUpperCase());
      assert.ok(min === 1 ? frase !== 'C_0' : frase.includes('C_1'), `${op}: ${frase}`);
    }
  });
  test('item sem id é novo: nunca toma o lugar de outro com o mesmo nome, e repetir o mesmo não duplica', () => {
    const aplicar = (d, a) => CONSTRUTOR_DO_MODULO.aplicar(d, a, { publicados: [] });
    const completar = completarCom(aplicar);
    const regra = (op, valor) => ({ op: 'definir_regra', item: { quando: { campo: 'c_a', op, valor }, entao: 'recusar', mensagem: 'Valor inválido' } });
    const grupo = (nome) => ({ op: 'definir_grupo', item: { nome } });
    const passar = (d, lista) => { const r = completar(d, normalizar(lista)); assert.equal(r.problemas, undefined); return aplicar(d, r.alteracoes).definicao; };
    const antes = passar({ ...CONSTRUTOR_DO_MODULO.vazia('X'), campos: [campo] }, [regra('menor', '0'), grupo('Valores')]);
    const depois = passar(antes, [regra('maior', '100'), regra('menor', 0), grupo('valores'), grupo('Chefia')]);
    assert.deepEqual(depois.regras.map((r) => [r.id, r.quando.op]), [['r_valor_invalido', 'menor'], ['r_valor_invalido_2', 'maior']]);
    assert.deepEqual(depois.grupos_acesso.map((g) => g.id), ['g_valores', 'g_chefia']);
    const trocada = passar(depois, [{ ...regra('maior', '200'), item: { ...regra('maior', '200').item, id: 'r_valor_invalido_2' } }]);
    assert.deepEqual(trocada.regras.map((r) => r.quando.valor), ['0', '200'], 'com id, muda a que existe');
    assert.deepEqual(completar(antes, normalizar([grupo('A'), { op: 'definir_telas', telas: { listagem: { ordem: 'c_a' } } }, { op: 'remover_campo', campo: 'c_nada' }])).problemas.map((p) => p.indice), [2], 'o índice é o do que a IA mandou');
    assert.deepEqual(conferirModulo(depois, { catalogo: CATALOGO_DO_MAIKE }).problemas, []);
  });
});
