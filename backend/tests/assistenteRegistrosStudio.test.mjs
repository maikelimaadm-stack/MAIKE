/**
 * MAK IA — ver, calcular e lançar pela conversa nos módulos criados no MAK Studio (D-PROD-781). PostgreSQL real, rotas reais,
 * HTTP autenticado; a IA é FALSA (nenhuma chamada paga, nenhum tráfego externo).
 *
 * Prova o que a IA recebe, o que a pessoa lê no cartão e o que fica gravado: nomes no lugar de códigos, a conta feita, o que
 * não se acha volta com as opções, e nada se grava sem o Confirmar.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const CHAVE = 'MAK_STUDIO_LIGADO_PARA';
const antesDaChave = process.env[CHAVE];
process.env[CHAVE] = '*';
const { criarApp, limparBanco, encerrar } = await import('./helpers.mjs');
const { montarTenant, prisma } = await import('./gestaoP3Cenario.mjs');
const { antiga, final, linhas, nomes, usar } = await import('./iaFalsaDoConstrutor.mjs');
const { MAX_RESULTADO_CHARS_PADRAO, definirFabricaClienteAssistente } = await import('../src/modules/assistente/assistenteService.js');
const { NOMES_DOS_REGISTROS } = await import('../src/modules/assistente/construtor/registrosDoStudio.js');
const { instanteDito, numeroDito, valorEscrito } = await import('../src/modules/assistente/construtor/valorDito.js');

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
const registros = () => prisma().registroStudio.findMany({ where: { cliente_id: x.c }, orderBy: { criado_em: 'asc' } });
const recibo = () => `op-${randomUUID()}`;

const MADEIRA = {
  formato: 1, tipo: 'modulo', nome: 'Saída de madeira', titulo: ['c_data', 'c_especie'], fluxo: { confirmacao: true },
  campos: [
    { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje', filtro: true, ordenavel: true },
    { id: 'c_especie', tipo: 'lista', rotulo: 'Espécie', obrigatorio: true, filtro: true, opcoes: [{ id: 'o_teca', rotulo: 'Teca' }, { id: 'o_pinus', rotulo: 'Pínus' }, { id: 'o_velha', rotulo: 'Cedro', inativa: true }] },
    { id: 'c_volume', tipo: 'volume', rotulo: 'Volume', unidade: 'm³', obrigatorio: true, filtro: true },
    { id: 'c_preco', tipo: 'monetario', rotulo: 'Preço', obrigatorio: true },
    { id: 'c_total', tipo: 'formula', rotulo: 'Valor total', filtro: true, grandeza: 'dinheiro', formula: { op: 'multiplicar', args: [{ campo: 'c_volume' }, { campo: 'c_preco' }] } },
    { id: 'c_area', tipo: 'vinculo', alvo: 'area', rotulo: 'Área', filtro: true },
    { id: 'c_hora', tipo: 'data_hora', rotulo: 'Saiu às' },
    { id: 'c_fone', tipo: 'telefone', rotulo: 'Telefone do motorista' },
    { id: 'c_pago', tipo: 'sim_nao', rotulo: 'Pago' },
    { id: 'c_itens', tipo: 'subtabela', rotulo: 'Toras', campos: [{ id: 'f_medida', tipo: 'texto_curto', rotulo: 'Medida', obrigatorio: true }, { id: 'f_quantas', tipo: 'inteiro', rotulo: 'Quantas' }] },
    { id: 'c_fotos', tipo: 'foto', rotulo: 'Fotos' },
  ],
  telas: { listagem: { totais: ['c_volume', 'c_total'] } },
};
/** @param {any} [documento] @param {'todos'|'teste'} [para] */
const modulo = async (documento = MADEIRA, para = 'todos') => {
  const { definicao: d } = certo(await chamar('POST', '/studio/definicoes', x.token, { operation_id: recibo(), documento }), 201);
  let r = certo(await chamar('POST', `/studio/definicoes/${d.id}/publicar`, x.token, { operation_id: recibo(), versao: d.versao, para: 'teste' }));
  if (para === 'todos') r = certo(await chamar('POST', `/studio/definicoes/${d.id}/publicar`, x.token, { operation_id: recibo(), versao: r.definicao.versao, para: 'todos' }));
  return { id: d.id, versao: r.numero ?? 1 };
};
const lancar = async (m, valores, ambiente = 'real') => certo(await chamar('POST', '/studio/registros', x.token, { operation_id: recibo(), acao: 'criar', modulo_id: m.id, versao_definicao: 1, empresa_id: x.e1.id, ambiente, registro_id: randomUUID(), valores }), 201).registro;
const area = async (nome, n) => {
  const setor = await prisma().setor.findFirst({ where: { cliente_id: x.c } }) ?? await prisma().setor.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, numero_setor: '1', nome: 'Sede' } });
  return prisma().areaPastagem.create({ data: { cliente_id: x.c, empresa_id: x.e1.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
};
/** Um passo só: o que a ferramenta devolveu à IA e o cartão. */
const passo = async (nome, entrada, token) => {
  const ia = antiga([usar(nome, entrada), final()]);
  const r = await perguntar('e o controle de madeira?', token);
  return { volta: ia.voltou(0), acao: r.acoes?.[0], ia };
};

test('números, datas e valores como a pessoa fala e lê', () => {
  for (const [v, certo_] of [['8,5', '8.5'], ['8.5', '8.5'], ['1.234,56', '1234.56'], ['R$ 1.234,00', '1234.00'], ['12,5 m³', '12.5'], ['1.234.567', '1234567'], ['R$ 5.000', '5000'], ['R$ 12.5', '12.5'], ['5.899', '5.899'], [8.5, '8.5'], ['-3', '-3'], ['oito', 'oito'], ['10 mil', '10000'], ['R$ 10 mil', '10000'], ['1,5 milhão de litros', '1500000'], ['2 milhões', '2000000'], ['-0,5 mil', '-500'], ['10k', '10000'], ['10 kg', '10'], ['3 milímetros', '3'], ['0,0005 mil', '0.5']]) assert.equal(numeroDito(v), certo_, String(v));
  assert.equal(instanteDito('2026-12-23T08:30', 'America/Cuiaba'), '2026-12-23T12:30:00.000Z');
  assert.equal(instanteDito('2026-12-23T08:30:00Z', 'America/Cuiaba'), '2026-12-23T08:30:00Z');
  assert.equal(instanteDito('amanhã', 'America/Cuiaba'), 'amanhã');
  const r = { locale: 'pt-BR', fuso: 'America/Cuiaba', moeda: 'BRL' };
  assert.equal(valorEscrito({ tipo: 'volume', unidade: 'm³' }, '1234.5678', r), '1.234,5678 m³', 'o cartão não arredonda');
  assert.equal(valorEscrito({ tipo: 'monetario' }, '1500.5', r).replace(/\s/g, ' '), 'R$ 1.500,50');
  assert.equal(valorEscrito({ tipo: 'data_hora' }, '2026-12-23T02:30:00.000Z', r), '22/12/2026 22:30');
});

describe('ver', () => {
  test('os controles que ela usa, os campos, a lista com filtro pelo nome, os totais e um só', async () => {
    const vazio = await passo('consultar_controle', {});
    assert.ok(NOMES_DOS_REGISTROS.every((n) => nomes(vazio.ia.pedidos[0]).includes(n)));
    assert.deepEqual(vazio.volta.controles, []);
    assert.match(vazio.volta.observacao, /Testar e lançar/);

    const m = await modulo();
    const [sede] = [await area('Pasto da Sede', 1), await area('Pasto do Rio', 2)];
    await lancar(m, { c_data: '2027-06-01', c_especie: 'o_teca', c_volume: '10.5', c_preco: '100', c_area: { id: sede.id }, c_fone: '65 99999-1234', c_itens: [{ linha_id: 'a1', valores: { f_medida: '3 m', f_quantas: '4' } }] });
    await lancar(m, { c_data: '2027-06-10', c_especie: 'o_pinus', c_volume: '2', c_preco: '50' });

    assert.deepEqual((await passo('consultar_controle', {})).volta.controles.map((c) => [c.id, c.nome, c.pode_lancar]), [[m.id, 'Saída de madeira', true]]);
    const { volta: tudo, ia } = await passo('consultar_controle', { controle: 'saida de madeira' });
    assert.ok(ia.tamanho(0) < MAX_RESULTADO_CHARS_PADRAO);
    const campo = (n) => tudo.campos.find((c) => c.nome === n);
    assert.deepEqual(campo('Espécie').opcoes, ['Teca', 'Pínus'], 'opção desligada não se oferece');
    assert.deepEqual([campo('Volume').unidade, campo('Valor total').preenchido_sozinho, campo('Data').ja_vem_preenchido, campo('Área').de], ['m³', true, true, 'Área ou pasto']);
    assert.deepEqual([tudo.quantidade, tudo.totais.Volume, tudo.para_calcular], [2, '12,5 m³', `studio.${m.id}`]);
    assert.match(tudo.depois_de_lancar, /confirmar/);
    assert.ok(!JSON.stringify(tudo).includes('99999-1234'), 'dado pessoal não vai para a IA');

    const { volta: teca } = await passo('consultar_controle', { controle: m.id, filtros: [{ campo: 'Espécie', op: 'igual', valor: 'teca' }, { campo: 'área', op: 'em', valor: ['sede'] }, { campo: 'Data', op: 'maior_igual', valor: '2027-06-01' }, { campo: 'Volume', op: 'maior_igual', valor: '10,5' }], ordem: { campo: 'Data' } });
    assert.deepEqual([teca.quantidade, teca.totais.Volume, teca.campos], [1, '10,5 m³', undefined], JSON.stringify(teca));
    const [l] = teca.lancamentos;
    assert.deepEqual([l.situacao, l.valores.Espécie, l.valores.Data, l.valores.Área, l.valores.Toras], ['Aberto', 'Teca', '01/06/2027', 'Pasto da Sede', 'Medida: 3 m, Quantas: 4']);
    assert.match(l.valores['Valor total'], /1\.050,00/);

    const { volta: um } = await passo('consultar_controle', { controle: m.id, registro: l.id });
    assert.deepEqual(um.registro.valores.Toras, [{ linha_id: 'a1', Medida: '3 m', Quantas: '4' }]);
    assert.deepEqual([...um.da_para].sort(), ['alterar', 'confirmar', 'excluir']);

    assert.match((await passo('consultar_controle', { controle: 'colheita' })).volta.erro, /não achei.*Saída de madeira/);
    assert.match((await passo('consultar_controle', { controle: m.id, filtros: [{ campo: 'Peso', op: 'igual', valor: '1' }] })).volta.erro, /não existe o campo "Peso"; os campos são: Data, Espécie/);
    assert.match((await passo('consultar_controle', { controle: m.id, filtros: [{ campo: 'Espécie', op: 'igual', valor: 'mogno' }] })).volta.erro, /são: Teca, Pínus/);
    assert.match((await passo('consultar_controle', { controle: m.id, filtros: [{ campo: 'Área', op: 'igual', valor: 'pasto' }] })).volta.erro, /mais de um \(.*Pasto da Sede.*\)/);
  });

  test('muitos lançamentos: o que não cabe sai inteiro da lista, e a IA sabe', async () => {
    const m = await modulo({ formato: 1, tipo: 'modulo', nome: 'Diário', campos: [{ id: 'c_obs', tipo: 'texto_longo', rotulo: 'Anotação' }] });
    for (let i = 0; i < 12; i += 1) await lancar(m, { c_obs: `${i} ${'chuva forte no pasto '.repeat(90)}` });
    const { volta, ia } = await passo('consultar_controle', { controle: 'Diário', limite: 50 });
    assert.ok(ia.tamanho(0) < MAX_RESULTADO_CHARS_PADRAO, String(ia.tamanho(0)));
    assert.ok(volta.lancamentos.length >= 1 && volta.lancamentos.length < 12);
    assert.match(volta.cortado, /de 12/);
    assert.equal(volta.quantidade, 12);
  });
});

describe('calcular', () => {
  test('quantos m³ por espécie, sem guardar nada', async () => {
    const m = await modulo();
    for (const [e, v] of [['o_teca', '10.5'], ['o_teca', '1.5'], ['o_pinus', '2']]) await lancar(m, { c_data: '2027-06-05', c_especie: e, c_volume: v, c_preco: '100' });
    const { volta: campos } = await passo('vocabulario_construcao', { tipo: 'relatorio', dados: [`studio.${m.id}`] });
    const especie = campos.campos_de[0].campos.find((c) => /^Espécie/.test(c.nome) && c.id !== 'c_especie')?.id ?? 'c_especie';
    const conta = [{ op: 'escolher_dados', fonte: `studio.${m.id}` }, { op: 'definir_periodo', periodo: { tipo: 'mes_atual' } }, { op: 'agrupar', grupos: [especie] }, { op: 'definir_colunas', colunas: [{ nome: 'Volume', conta: 'soma', campo: 'c_volume' }, { nome: 'Cargas', conta: 'contagem' }] }];
    const { volta, acao } = await passo('calcular_dados', { alteracoes: conta });
    assert.equal(volta.calculado, true, JSON.stringify(volta));
    assert.equal(acao, undefined);
    assert.equal(volta.registros_lidos, 3);
    const teca = volta.linhas.find((l) => Object.values(l).includes('Teca'));
    assert.deepEqual([teca.Volume, teca.Cargas], ['12 m³', '2'], JSON.stringify(volta));
    assert.match(volta.total.Volume, /14/);
    assert.equal(await prisma().definicao.count({ where: { cliente_id: x.c, tipo: 'relatorio' } }), 0);
    const ruim = await passo('calcular_dados', { alteracoes: [{ op: 'escolher_dados', fonte: 'nao.existe' }] });
    assert.equal(ruim.volta.calculado, false);
    assert.ok(ruim.volta.problemas.length);
  });
});

describe('lançar', () => {
  test('do jeito que ela fala: nomes viram códigos, o cartão mostra a conta, e só o Confirmar grava', async () => {
    const m = await modulo();
    const pasto = await area('Pasto da Sede', 1);
    const valores = { 'espécie': 'teca', Volume: '10,5 m³', 'preço': 'R$ 100,00', 'Área': 'pasto da sede', 'Saiu às': '2027-06-15T08:30', Pago: 'sim', 'Telefone do motorista': '65 99999-1234', Toras: [{ Medida: '3 m', Quantas: 4 }] };
    const { volta, acao } = await passo('preparar_registro', { controle: 'saída de madeira', acao: 'criar', valores, resumo: 'Saída de 10,5 m³ de teca' });
    assert.equal(volta.preparado, true, JSON.stringify(volta));
    assert.match(volta.depois, /nasce aberto/);
    assert.ok(!JSON.stringify(volta).includes('99999-1234'));
    const l = linhas(acao);
    assert.deepEqual([l.Controle, l.Espécie, l.Volume, l.Área, l.Pago, l.Toras, l.Fica], ['Saída de madeira', 'Teca', '10,5 m³', 'Pasto da Sede', 'Sim', 'Medida: 3 m, Quantas: 4', 'Aberto']);
    assert.match(l['Valor total'], /1\.050,00/, 'a conta que o servidor faz aparece antes do Confirmar');
    assert.match(l.Data, /^\d\d\/\d\d\/\d{4}$/, 'o que já vem preenchido também');
    assert.equal(l['Telefone do motorista'], '65 99999-1234', 'a pessoa vê tudo');
    assert.ok(!/c_|o_teca/.test(JSON.stringify(acao.linhas)));
    assert.equal((await registros()).length, 0, 'preparar não grava');

    const feito = await confirmar(acao.vale);
    assert.equal(feito.lancado, true, JSON.stringify(feito));
    assert.equal(feito.registro.numero, 1);
    assert.deepEqual(feito.no_studio, { tipo: 'registro', id: feito.registro.id, modulo: m.id });
    assert.equal((await confirmar(acao.vale)).lancado, true);
    const [r, ...resto] = await registros();
    assert.equal(resto.length, 0, 'o segundo toque não lança de novo');
    assert.deepEqual([r.valores.c_especie, r.valores.c_volume, r.valores.c_preco, r.valores.c_area.id, r.valores.c_pago, r.situacao], ['o_teca', '10.5', '100', pasto.id, true, 'aberto']);
  });

  test('lançar e já confirmar: dois cartões, na ordem, o segundo conferido depois do primeiro', async () => {
    await modulo();
    // O código do lançamento só se conhece na volta: a IA falsa o lê do passo anterior.
    const dois = [usar('preparar_registro', { controle: 'Saída de madeira', acao: 'criar', valores: { Espécie: 'Pínus', Volume: 2, Preço: 50 }, resumo: 'Saída' }), { nome: 'preparar_registro', get entrada() { return { controle: 'Saída de madeira', acao: 'confirmar', registro: ia2.voltou(0).registro, resumo: 'Confirma a saída' }; } }, final()];
    const ia2 = antiga(dois);
    const { acoes } = await perguntar('lança 2 m³ de pinus a 50 e já confirma');
    assert.equal(acoes.length, 2, JSON.stringify(ia2.voltou(1)));
    assert.equal(linhas(acoes[1]).Fica, 'Confirmado');
    assert.equal((await confirmar(acoes[0].vale)).lancado, true);
    assert.equal((await confirmar(acoes[1].vale)).lancado, true);
    assert.equal((await registros())[0].situacao, 'confirmado');
  });

  test('alterar, cancelar com motivo e excluir: o cartão mostra o antes e o depois, e o que não cabe é recusado', async () => {
    const m = await modulo();
    const r = await lancar(m, { c_especie: 'o_teca', c_volume: '10', c_preco: '100', c_itens: [{ linha_id: 'a1', valores: { f_medida: '3 m', f_quantas: '4' } }] });
    const { acao } = await passo('preparar_registro', { controle: m.id, acao: 'alterar', registro: r.id, valores: { Volume: '12', Toras: [{ linha_id: 'a1', Medida: '3 m', Quantas: 5 }] }, resumo: 'Volume certo' });
    const l = linhas(acao);
    assert.equal(l.Volume, '10 m³ → 12 m³');
    assert.match(l['Valor total'], /1\.000,00 → .*1\.200,00/);
    assert.match(l.Toras, /Quantas: 4 → Medida: 3 m, Quantas: 5/);
    assert.equal(l.Espécie, undefined, 'o que não muda não polui');
    assert.equal((await confirmar(acao.vale)).lancado, true);
    const [depois] = await registros();
    assert.deepEqual([depois.valores.c_volume, depois.valores.c_itens[0].linha_id], ['12', 'a1']);

    assert.match((await passo('preparar_registro', { controle: m.id, acao: 'cancelar', registro: r.id, motivo: 'erro', resumo: 'x' })).volta.erro, /não dá para cancelar este lançamento \(aberto\); dá para: alterar, confirmar, excluir/);
    const c = await passo('preparar_registro', { controle: m.id, acao: 'confirmar', registro: r.id, resumo: 'Confirma' });
    assert.equal((await confirmar(c.acao.vale)).lancado, true);
    assert.match((await passo('preparar_registro', { controle: m.id, acao: 'cancelar', registro: r.id, resumo: 'x' })).volta.erro, /motivo/);
    const k = await passo('preparar_registro', { controle: m.id, acao: 'cancelar', registro: r.id, motivo: 'Carga voltou', resumo: 'Cancela' });
    assert.deepEqual([k.acao.perigoso, linhas(k.acao).Fica, linhas(k.acao).Motivo], [true, 'Cancelado', 'Carga voltou']);
    assert.equal((await confirmar(k.acao.vale)).lancado, true);
    const e = await passo('preparar_registro', { controle: m.id, acao: 'excluir', registro: r.id, resumo: 'Exclui' });
    assert.equal(linhas(e.acao).Fica, 'Excluído');
    const feito = await confirmar(e.acao.vale);
    assert.deepEqual([feito.lancado, feito.no_studio], [true, undefined]);
  });

  test('passar de etapa pelo nome: o cartão mostra de onde para onde, e só por onde a pessoa pode ir', async () => {
    const etapa = { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', opcoes: [{ id: 'o_pedido', rotulo: 'Pedido' }, { id: 'o_cortado', rotulo: 'Cortado' }, { id: 'o_entregue', rotulo: 'Entregue' }] };
    const m = await modulo({ formato: 1, tipo: 'modulo', nome: 'Encomenda', campos: [{ id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente' }, { id: 'c_peso', tipo: 'decimal', rotulo: 'Peso' }, etapa], titulo: ['c_cliente'],
      fluxo: { etapas: { campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'], passagens: [{ de: 'o_pedido', para: 'o_cortado' }, { de: 'o_cortado', para: 'o_entregue', quando: { campo: 'c_peso', op: 'nao_vazio' } }] } } });
    const r = await lancar(m, { c_cliente: 'Ana' });
    const { volta } = await passo('consultar_controle', { controle: m.id, registro: r.id });
    assert.deepEqual([volta.passa_para, volta.da_para.includes('passar')], [['Cortado'], true]);
    const pedido = (o) => passo('preparar_registro', { controle: m.id, acao: 'passar', registro: r.id, resumo: 'Passa de etapa', ...o });
    for (const [o, diz] of [[{ etapa: 'Entregue' }, /daqui dá para passar para: Cortado/], [{}, /diga a etapa/], [{ acao: 'alterar', etapa: 'Cortado', valores: { Cliente: 'Bia' } }, /só vai com acao passar/], [{ acao: 'alterar', valores: { Etapa: 'Cortado' } }, /use acao passar/]]) {
      const n = await pedido(o);
      assert.equal(n.acao, undefined);
      assert.match(n.volta.erro, diz);
    }
    const { acao } = await pedido({ etapa: 'cortado' });
    assert.equal(linhas(acao).Etapa, 'Pedido → Cortado');
    assert.equal((await confirmar(acao.vale)).lancado, true);
    assert.equal((await registros())[0].valores.c_etapa, 'o_cortado');
    // A condição é do servidor: o ensaio já a mostra, antes de qualquer cartão.
    const falta = await pedido({ etapa: 'Entregue' });
    assert.equal(falta.acao, undefined);
    assert.match(JSON.stringify(falta.volta), /Peso|condi/i);
  });

  test('o que falta ou não serve volta à IA em palavras, sem cartão', async () => {
    const m = await modulo();
    const erra = async (e) => { const r = await passo('preparar_registro', { controle: m.id, acao: 'criar', resumo: 'x', ...e }); assert.equal(r.acao, undefined); return r.volta.erro; };
    assert.match(await erra({ valores: { Volume: '2', Preço: '5' } }), /Espécie é obrigatório/);
    assert.match(await erra({ valores: { Espécie: 'Cedro', Volume: '2', Preço: '5' } }), /não é uma das opções; são: Teca, Pínus/);
    assert.match(await erra({ valores: { Espécie: 'Teca', Volume: 'dois', Preço: '5' } }), /Volume deve ser um número/);
    assert.match(await erra({ valores: { Espécie: 'Teca', Volume: '2', Preço: '5', 'Valor total': '10' } }), /preenchido sozinho/);
    assert.match(await erra({ valores: { Espécie: 'Teca', Volume: '2', Preço: '5', Fotos: ['x'] } }), /foto se põe na tela/);
    assert.match(await erra({ valores: { Espécie: 'Teca', Volume: '2', Preço: '5', Área: 'Retiro' } }), /não achei "Retiro" em Área ou pasto/);
    assert.match(await erra({ valores: { Espécie: 'Teca', Volume: '2', Preço: '5', Placa: 'X' } }), /não existe o campo "Placa"/);
    assert.match(await erra({ acao: 'alterar', valores: { Volume: '2' } }), /diga qual lançamento/);
    const direto = await passo('preparar_lancamento', { operacao: 'studio.registro.criar', corpo: { modulo_id: m.id }, resumo: 'x' });
    assert.match(direto.volta.erro, /preparar_registro/);
    assert.equal((await registros()).length, 0);
  });

  test('dado pessoal no título ou dentro de uma lista: a pessoa vê no cartão, a IA não recebe', async () => {
    const m = await modulo({
      formato: 1, tipo: 'modulo', nome: 'Visitas', titulo: ['c_fone', 'c_local'],
      campos: [{ id: 'c_local', tipo: 'texto_curto', rotulo: 'Local' }, { id: 'c_fone', tipo: 'telefone', rotulo: 'Telefone' }, { id: 'c_gente', tipo: 'subtabela', rotulo: 'Contatos', campos: [{ id: 'f_nome', tipo: 'texto_curto', rotulo: 'Quem' }, { id: 'f_fone', tipo: 'telefone', rotulo: 'Número' }] }],
    });
    const r = await lancar(m, { c_local: 'Sede', c_fone: '65 98888-1111', c_gente: [{ linha_id: 'a1', valores: { f_nome: 'Ana', f_fone: '65 97777-2222' } }] });
    const { volta: lida } = await passo('consultar_controle', { controle: m.id, registro: r.id });
    assert.equal(lida.registro.titulo, 'Sede');
    const { volta, acao, ia } = await passo('preparar_registro', { controle: m.id, registro: r.id, acao: 'alterar', valores: { Contatos: [{ linha_id: 'a1', Quem: 'Ana Paula' }] }, resumo: 'x' });
    assert.match(linhas(acao).Contatos, /Ana, Número: .*97777-?2222 → Quem: Ana Paula, Número: .*97777-?2222/);
    assert.match(linhas(acao).Lançamento, /98888-?1111/);
    assert.equal(volta.cartao.linhas.find((l) => l.rotulo === 'Contatos').valor, 'Quem: Ana → Quem: Ana Paula');
    for (const x of [lida, volta, ia.pedidos]) assert.ok(!/9777|98888/.test(JSON.stringify(x)), 'o telefone não vai para a IA');
  });

  test('módulo só em teste: lança no teste, e o cartão diz', async () => {
    const m = await modulo(MADEIRA, 'teste');
    const { acao } = await passo('preparar_registro', { controle: 'madeira', acao: 'criar', valores: { Espécie: 'Teca', Volume: 1, Preço: 1 }, resumo: 'x' });
    assert.match(linhas(acao).Controle, /em teste: não conta/);
    assert.deepEqual((await confirmar(acao.vale)).no_studio, { tipo: 'registro', id: (await registros())[0].id, modulo: m.id, teste: true });
    assert.equal((await registros())[0].ambiente, 'teste');
  });

  test('com uma versão valendo e outra em teste, o nome é o de verdade e "teste:" é o de teste', async () => {
    const m = await modulo(MADEIRA, 'todos');
    const de = async (/** @type {string} */ controle) => { const { acao } = await passo('preparar_registro', { controle, acao: 'criar', valores: { Espécie: 'Teca', Volume: 1, Preço: 1 }, resumo: 'x' }); return linhas(acao).Controle; };
    assert.equal(await de(m.id), 'Saída de madeira');
    assert.match(await de(`teste:${m.id}`), /em teste: não conta/);
  });

  test('quem não tem o Studio não recebe as ferramentas', async () => {
    process.env[CHAVE] = 'outra-pessoa';
    const { ia } = await passo('resumo_rebanho', {});
    assert.ok(!NOMES_DOS_REGISTROS.some((n) => nomes(ia.pedidos[0]).includes(n)));
  });
});

describe('lançamentos prontos (D-PROD-835)', () => {
  /** O que uma automação deixou: um registro no controle, com o corpo que ela montaria. */
  const deixar = async (m, valores, mais = {}) => prisma().propostaAutomacao.create({
    data: {
      cliente_id: x.c, empresa_id: x.e1.id, operacao: 'studio.registro.criar', titulo: 'Saída de Teca', url: '/studio/registros', fonte: `studio.${m.id}`, campos: [], chave: randomUUID(), origem: randomUUID(), vence_em: new Date(Date.now() + 86_400_000),
      corpo: { modulo_id: m.id, ambiente: 'real', versao_definicao: m.versao, registro_id: randomUUID(), acao: 'criar', empresa_id: x.e1.id, operation_id: recibo(), valores }, ...mais,
    },
  });

  test('o que espera, com o que leva, até quando e onde se decide; nada vira cartão', async () => {
    const m = await modulo();
    await deixar(m, { c_data: '2026-12-01', c_especie: 'o_teca', c_volume: '12.5', c_fone: '65 99999-1234' });
    await deixar(m, { c_data: '2026-12-02', c_especie: 'o_pinus', c_volume: '3', c_fone: '65 98888-0000' }, { titulo: 'Avisar 65 98888-0000' });
    const { volta, acao } = await passo('lancamentos_prontos', {});
    assert.equal(acao, undefined);
    assert.equal(volta.quantidade, 2, JSON.stringify(volta));
    assert.match(volta.para_decidir, /Lançamentos prontos: confirmar, corrigir/);
    const teca = volta.lancamentos.find((l) => l.titulo === 'Saída de Teca');
    assert.deepEqual([teca.lancamento, teca.leva], ['Saída de madeira', { Data: '01/12/2026', Espécie: 'Teca', Volume: '12,5 m³' }]);
    assert.match(teca.vence_em, /^\d{2}\/\d{2}\/\d{4}/);
    assert.deepEqual(teca.so_na_tela, ['Telefone do motorista']);
    // O telefone não chega à IA nem pelo título que a automação escreveu com ele.
    assert.equal(volta.lancamentos.filter((l) => !l.titulo).length, 1);
    assert.ok(!/99999-1234|98888/.test(JSON.stringify(volta)));
    assert.deepEqual((await passo('lancamentos_prontos', { busca: 'pinus' })).volta.lancamentos.map((l) => l.leva['Espécie']), ['Pínus']);
    assert.equal(await prisma().registroStudio.count(), 0);
  });

  test('o que já se decidiu: quem lançou e quando, o desfeito, e o que terminou sem lançar', async () => {
    const m = await modulo();
    const valores = { c_data: '2026-12-01', c_especie: 'o_teca', c_volume: '12.5' };
    const decidida = { decidida_por: x.admId, decidida_em: new Date('2026-12-02T15:30:00Z') };
    await deixar(m, valores, { ...decidida, situacao: 'CONFIRMADA', resultado: { registro: { id: 'r1', numero: 7 }, tipo: `studio.${m.id}` } });
    await deixar(m, valores, { ...decidida, situacao: 'ENCERRADA', titulo: 'Desfeita', resultado: { registro: { id: 'r2', numero: 8 } } });
    await deixar(m, valores, { ...decidida, situacao: 'RECUSADA', titulo: 'Recusada' });
    await deixar(m, valores, { situacao: 'VENCIDA', titulo: 'Vencida' });
    assert.equal((await passo('lancamentos_prontos', {})).volta.quantidade, 0);
    const lancados = (await passo('lancamentos_prontos', { situacao: 'lancados' })).volta.lancamentos;
    const [certa, desfeita] = ['Saída de Teca', 'Desfeita'].map((t) => lancados.find((l) => l.titulo === t));
    assert.equal(lancados.length, 2);
    assert.equal(certa.numero, 7);
    assert.ok(certa.por && /^02\/12\/2026/.test(certa.em), JSON.stringify(certa));
    assert.equal(desfeita.depois, 'foi desfeito');
    const nao = (await passo('lancamentos_prontos', { situacao: 'nao_lancados' })).volta.lancamentos;
    assert.deepEqual(Object.fromEntries(nao.map((l) => [l.titulo, l.terminou])), { Recusada: 'recusado', Vencida: 'venceu sem ninguém decidir' });
  });
});

describe('comentários e visões guardadas (D-PROD-839)', () => {
  const comentar = async (m, r, texto) => certo(await chamar('POST', `/studio/registros/${r.id}/comentarios`, x.token, { operation_id: recibo(), modulo_id: m.id, empresa_id: x.e1.id, ambiente: 'real', texto }), 201);
  const visoes = async (m) => certo(await chamar('GET', `/studio/visoes?${new URLSearchParams({ modulo_id: m.id, empresa_id: x.e1.id, ambiente: 'real' })}`, x.token)).visoes;
  const guardar = async (m, nome, dados) => certo(await chamar('POST', '/studio/visoes', x.token, { operation_id: recibo(), modulo_id: m.id, empresa_id: x.e1.id, ambiente: 'real', nome, dados }), 201);

  test('o comentário: a IA lê os que há; o novo passa pelo cartão, grava uma vez e não mexe no lançamento', async () => {
    const m = await modulo();
    const r = await lancar(m, { c_especie: 'o_teca', c_volume: '10', c_preco: '100' });
    await comentar(m, r, 'Falta a nota do frete.');
    const { volta } = await passo('consultar_controle', { controle: m.id, registro: r.id });
    assert.deepEqual(volta.comentarios.map((c) => c.texto), ['Falta a nota do frete.']);
    assert.match(volta.comentarios[0].em, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);

    const antes = await registros();
    const { acao, volta: v } = await passo('comentar_registro', { controle: 'madeira', registro: r.id, texto: 'A nota chegou.' });
    assert.ok(acao, JSON.stringify(v));
    const l = linhas(acao);
    assert.deepEqual([acao.titulo, l.Controle, l.Comentário, l.Avisa], ['Comentar no lançamento', 'Saída de madeira', 'A nota chegou.', undefined]);
    assert.match(l.Lançamento, /^nº 1 · .*Teca/);
    assert.equal(await prisma().registroStudioComentario.count(), 1, 'preparar não grava');
    const feito = await confirmar(acao.vale);
    assert.deepEqual([feito.lancado, feito.no_studio], [true, { tipo: 'comentario', id: r.id, modulo: m.id }], JSON.stringify(feito));
    assert.equal((await confirmar(acao.vale)).lancado, true);
    assert.equal(await prisma().registroStudioComentario.count(), 2, 'o segundo toque não escreve de novo');
    assert.deepEqual(await registros(), antes);
  });

  test('marcar pelo nome: só quem usa o controle; quem não serve volta com os nomes', async () => {
    const m = await modulo();
    const r = await lancar(m, { c_especie: 'o_teca', c_volume: '10', c_preco: '100' });
    const { pessoas } = certo(await chamar('GET', `/studio/pessoas?${new URLSearchParams({ modulo_id: m.id, empresa_id: x.e1.id, ambiente: 'real' })}`, x.token));
    const pede = (marcar) => passo('comentar_registro', { controle: m.id, registro: r.id, texto: 'Confere?', marcar });
    assert.match((await pede(['Fulano de Tal'])).volta.erro, pessoas.length ? /não usa este controle nesta fazenda; dá para marcar/ : /ninguém mais usa este controle/);
    if (!pessoas.length) return;
    const { acao } = await pede([pessoas[0].nome]);
    assert.equal(linhas(acao).Avisa, pessoas[0].nome);
    assert.equal((await confirmar(acao.vale)).lancado, true);
    assert.deepEqual((await prisma().registroStudioComentario.findFirst()).marcados, [pessoas[0].id]);
  });

  test('guardar a visão pelo que ela disse, e abri-la depois pelo nome traz os mesmos lançamentos', async () => {
    const m = await modulo();
    await lancar(m, { c_data: '2026-12-01', c_especie: 'o_teca', c_volume: '10', c_preco: '100' });
    await lancar(m, { c_data: '2026-12-02', c_especie: 'o_teca', c_volume: '30', c_preco: '100' });
    await lancar(m, { c_data: '2026-12-03', c_especie: 'o_pinus', c_volume: '12', c_preco: '100' });
    const { acao, volta } = await passo('guardar_visao', { controle: 'madeira', nome: 'Teca até 20', filtros: [{ campo: 'Espécie', op: 'igual', valor: 'teca' }, { campo: 'Volume', op: 'maior_igual', valor: '5' }, { campo: 'Volume', op: 'menor_igual', valor: '20' }], ordem: { campo: 'Data', direcao: 'asc' } });
    assert.ok(acao, JSON.stringify(volta));
    assert.deepEqual(acao.linhas, [
      { rotulo: 'Controle', valor: 'Saída de madeira' }, { rotulo: 'Visão', valor: 'Teca até 20' }, { rotulo: 'Para quem', valor: 'Só você' }, { rotulo: 'Espécie', valor: 'Teca' },
      { rotulo: 'Volume', valor: 'a partir de 5 m³' }, { rotulo: 'Volume', valor: 'até 20 m³' }, { rotulo: 'Em ordem de', valor: 'Data, do menor para o maior' },
    ]);
    const feito = await confirmar(acao.vale);
    assert.deepEqual([feito.lancado, feito.no_studio?.tipo, feito.no_studio?.modulo], [true, 'visao', m.id], JSON.stringify(feito));
    const [v] = await visoes(m);
    assert.deepEqual(v.dados.filtros, [{ campo: 'c_especie', op: '', v1: '', v2: '', valores: ['o_teca'] }, { campo: 'c_volume', op: 'entre', v1: '5', v2: '20', valores: null }]);
    assert.deepEqual([v.nome, v.de_todos, v.fora], ['Teca até 20', false, 0]);

    assert.deepEqual((await passo('consultar_controle', { controle: 'madeira' })).volta.visoes_guardadas, ['Teca até 20']);
    const aberta = (await passo('consultar_controle', { controle: 'madeira', visao: 'teca até 20' })).volta;
    assert.deepEqual([aberta.quantidade, aberta.lancamentos.map((l) => l.valores.Volume), aberta.sem_igual], [1, ['10 m³'], undefined], JSON.stringify(aberta));
    // O que ela pede agora vale por cima do mesmo campo da visão.
    assert.equal((await passo('consultar_controle', { controle: 'madeira', visao: 'Teca até 20', filtros: [{ campo: 'Volume', op: 'maior_igual', valor: 5 }] })).volta.quantidade, 2);
    assert.match((await passo('consultar_controle', { controle: 'madeira', visao: 'Grandes' })).volta.erro, /não há a visão guardada "Grandes"; há: Teca até 20/);
    assert.match(JSON.stringify((await passo('guardar_visao', { controle: 'madeira', nome: 'teca ATÉ 20', busca: 'x' })).volta), /já há uma visão com este nome/);
  });

  test('o filtro da tela que a consulta não tem é dito, e o resto da visão vale', async () => {
    const m = await modulo();
    await lancar(m, { c_data: '2026-12-01', c_especie: 'o_teca', c_volume: '10', c_preco: '100' });
    await lancar(m, { c_data: '2026-12-02', c_especie: 'o_teca', c_volume: '30', c_preco: '100' });
    const f = (campo, op, v1, valores = null) => ({ campo, op, v1, v2: '', valores });
    await guardar(m, 'Da tela', { filtros: [f('c_volume', 'mai', '10'), f('c_data', 'mai', '2026-12-01'), f('c_especie', 'cont', 'te'), f('_situacao', '', '', ['aberto', 'no_aparelho'])] });
    const { volta } = await passo('consultar_controle', { controle: m.id, visao: 'Da tela' });
    assert.equal(volta.quantidade, 1, JSON.stringify(volta));
    assert.deepEqual(volta.sem_igual, ['Volume igual a 10 entrou, e na visão não entra', 'Espécie contém "te"']);
  });

  test('o que não cabe numa visão volta com o motivo, sem cartão; e nada disso se monta à mão', async () => {
    const m = await modulo();
    const erra = async (e) => { const r = await passo('guardar_visao', { controle: m.id, nome: 'V', ...e }); assert.equal(r.acao, undefined); return r.volta.erro; };
    assert.match(await erra({}), /diga o que a visão mostra/);
    assert.match(await erra({ filtros: [{ campo: 'Volume', op: 'igual', valor: 1 }, { campo: 'Volume', op: 'igual', valor: 2 }] }), /cabe um filtro por campo/);
    assert.match(await erra({ colunas: ['Placa'] }), /não existe o campo "Placa"/);
    for (const [operacao, ferramenta] of [['studio.comentario.criar', /comentar_registro/], ['studio.visao.criar', /guardar_visao/], ['studio.registro.passar', /preparar_registro/]]) {
      assert.match((await passo('preparar_lancamento', { operacao, corpo: { modulo_id: m.id }, resumo: 'x' })).volta.erro, ferramenta);
    }
  });
});

describe('documento num campo, pela conversa (D-PROD-839)', () => {
  const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n');

  test('"um campo para o PDF do contrato" vira Documento; o que já está lá aparece pelo nome, e pôr o arquivo é na tela', async () => {
    const { acao, volta } = await passo('propor_construcao', { tipo: 'modulo', resumo: 'Contratos', alteracoes: [{ op: 'definir_nome', nome: 'Contratos' }, { op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'Quem', obrigatorio: true } }, { op: 'adicionar_campo', campo: { tipo: 'pdf', rotulo: 'Contrato assinado', limite: 2 } }] });
    assert.ok(acao, JSON.stringify(volta));
    assert.match(JSON.stringify(acao.linhas), /Contrato assinado.*[Dd]ocumento/);
    assert.equal((await confirmar(acao.vale)).lancado, true);
    const d = await prisma().definicao.findFirst({ where: { cliente_id: x.c, nome: 'Contratos' } });
    const [quem, contrato] = d.rascunho.campos;
    assert.deepEqual([contrato.tipo, contrato.limite], ['documento', 2]);

    const m = await modulo({ formato: 1, tipo: 'modulo', nome: 'Arrendamentos', titulo: [quem.id], campos: [quem, contrato] });
    const arquivo_id = randomUUID();
    const r = certo(await chamar('POST', '/studio/registros', x.token, {
      operation_id: recibo(), acao: 'criar', modulo_id: m.id, versao_definicao: 1, empresa_id: x.e1.id, ambiente: 'real', registro_id: randomUUID(),
      valores: { [quem.id]: 'Ana', [contrato.id]: [{ arquivo_id, nome: 'arrendamento 2027.pdf', mime: 'application/pdf', tamanho: PDF.length }] }, arquivos: [{ arquivo_id, mime: 'application/pdf', conteudo: PDF.toString('base64') }],
    }), 201).registro;
    const lista = (await passo('consultar_controle', { controle: 'Arrendamentos' })).volta;
    assert.equal(lista.campos.find((c) => c.nome === 'Contrato assinado').so_na_tela, true);
    assert.equal(lista.lancamentos[0].valores['Contrato assinado'], 'arrendamento 2027.pdf');
    assert.match((await passo('preparar_registro', { controle: 'Arrendamentos', acao: 'alterar', registro: r.id, valores: { 'Contrato assinado': 'outro.pdf' }, resumo: 'x' })).volta.erro, /documento se põe na tela/);
    const muda = await passo('preparar_registro', { controle: 'Arrendamentos', acao: 'alterar', registro: r.id, valores: { Quem: 'Bia' }, resumo: 'x' });
    assert.equal((await confirmar(muda.acao.vale)).lancado, true);
    assert.equal((await registros())[0].valores[contrato.id].length, 1, 'mudar outro campo não perde o documento');
  });
});

describe('campos criados nos cadastros', () => {
  const NO_PRODUTO = {
    formato: 1, tipo: 'extensao', alvo: 'produto', nome: 'Campos de Produtos', campos: [
      { id: 'c_registro', tipo: 'texto_curto', rotulo: 'Registro no ministério', obrigatorio: true },
      { id: 'c_fornecedor', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Fornecedor principal' },
      { id: 'c_dose', tipo: 'decimal', rotulo: 'Dose por hectare' },
      { id: 'c_uso', tipo: 'lista', rotulo: 'Uso', padrao: 'o_pasto', opcoes: [{ id: 'o_pasto', rotulo: 'Pasto' }, { id: 'o_curral', rotulo: 'Curral' }] },
    ],
  };
  const produto = (campos_criados) => ({ operacao: 'cadastros.produto.criar', corpo: { nome_produto: 'Herbicida X', ...(campos_criados ? { campos_criados } : {}) }, resumo: 'Novo produto' });

  test('o formato mostra, o cartão confere, e o produto nasce com eles, com o que já vem preenchido', async () => {
    await modulo(NO_PRODUTO);
    certo(await chamar('POST', '/parceiros', x.token, { empresa_id: x.e1.id, nome: 'Agro Norte', tipo_pessoa: 'Jurídica', papeis: ['fornecedor'] }), 201);
    const { volta: f } = await passo('formato_lancamento', { operacao: 'cadastros.produto.criar' });
    assert.deepEqual(f.campos_criados.campos.map((c) => [c.nome, c.obrigatorio === true]), [['Registro no ministério', true], ['Fornecedor principal', false], ['Dose por hectare', false], ['Uso', false]]);
    assert.ok(!JSON.stringify(f.corpo).includes('extras'));

    const { acao, volta } = await passo('preparar_lancamento', produto({ 'Registro no ministério': 'MAPA 123', 'fornecedor principal': 'agro norte', 'Dose por hectare': '2,5' }));
    assert.ok(acao, JSON.stringify(volta));
    const l = linhas(acao);
    assert.deepEqual([l['Registro no ministério'], l['Fornecedor principal'], l['Dose por hectare'], l.Uso], ['MAPA 123', 'AGRO NORTE', '2,5', 'Pasto']);
    assert.ok(!Object.keys(l).some((k) => /extras/i.test(k)), JSON.stringify(l));
    assert.equal((await confirmar(acao.vale)).lancado, true);
    const [p] = await prisma().produto.findMany({ where: { cliente_id: x.c, nome_produto: { equals: 'Herbicida X', mode: 'insensitive' } }, select: { extras: true } });
    assert.deepEqual([p.extras.c_registro, p.extras.c_dose, p.extras.c_uso, p.extras.c_fornecedor.rotulo], ['MAPA 123', '2.5', 'o_pasto', 'AGRO NORTE']);
  });

  test('o obrigatório que falta, o nome que não existe e o cadastro sem campos voltam com o motivo', async () => {
    assert.match((await passo('preparar_lancamento', produto({ Nota: 'x' }))).volta.erro, /não tem campos criados/);
    assert.ok((await passo('preparar_lancamento', produto())).acao, 'sem campo criado, nada muda');
    await modulo(NO_PRODUTO);
    assert.match((await passo('preparar_lancamento', produto())).volta.erro, /Registro no ministério/);
    assert.match((await passo('preparar_lancamento', produto({ Marca: 'x' }))).volta.erro, /não existe o campo "Marca"; os campos são: Registro no ministério/);
    process.env[CHAVE] = 'outra-pessoa';
    assert.ok((await passo('preparar_lancamento', produto())).acao, 'quem não tem o Studio segue como antes');
  });

  test('a consulta de máquinas traz os campos pelo nome, sem o dado pessoal', async () => {
    await modulo({ formato: 1, tipo: 'extensao', alvo: 'bem_patrimonial', nome: 'Campos de Máquinas', campos: [{ id: 'c_nota', tipo: 'texto_curto', rotulo: 'Apelido' }, { id: 'c_fone', tipo: 'telefone', rotulo: 'Telefone do dono' }, { id: 'c_vence', tipo: 'data', rotulo: 'Seguro vence' }] });
    const [tipo] = certo(await chamar('GET', '/bens-patrimoniais-opcoes/tipos?natureza=BENFEITORIA', x.token)).itens;
    certo(await chamar('POST', '/bens-patrimoniais', x.token, { empresa_id: x.e1.id, nome: 'Trator 1', tipo_id: tipo.id, extras: { c_nota: 'Azulão', c_fone: '65 99999-1234', c_vence: '2027-08-01' }, extras_versao: 1 }), 201);
    const { volta } = await passo('consultar_sistema', { operacao: 'maquinas.consultar' });
    assert.deepEqual(volta.items[0].campos_criados, { Apelido: 'Azulão', 'Seguro vence': '01/08/2027' }, JSON.stringify(volta).slice(0, 600));
    assert.ok(!/99999-1234|extras/.test(JSON.stringify(volta)));
  });
});
