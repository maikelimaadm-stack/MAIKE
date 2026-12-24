/**
 * D-PROD-808 — os fatos do rebanho e do Financeiro nas automações, contra PostgreSQL real e pelas rotas reais: cada tipo de
 * acontecimento vira o seu fato, a lista "Acontecimentos do rebanho" diz o quê, onde e por quê, e a baixa aponta para ela.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { aplicarNaAutomacao, automacaoVazia } from '../../compartilhado/plataforma/automacoes/index.js';
import { codificarCursor, lerEventos } from '../src/centralEventos/centralEventos.js';
import { lerFonte } from '../src/plataforma/catalogoDados/leitorFonte.js';
import { partesDaBaixa } from '../src/plataforma/porta/rebanhoAcontecimentos.js';
import { rodarRegrasDaPlataforma } from '../src/plataforma/porta/index.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';
import { usarRegras } from '../src/plataforma/porta/regrasPublicadas.js';
import { ativacaoJaFeita, autenticarNoApp, criarApp, criarEmpresaNoLedger, criarTenant, encerrar, limparBanco } from './helpers.mjs';
import { montarAbastecimento, prisma } from './patrimonioP1AbastecimentoCenario.mjs';

const BOI = 'Boi 25 a 36 meses';
const VACA = 'Vaca + 36 meses';
const op = () => `op-${randomUUID()}`;
let app;
/** @type {Map<string, any>} */
const publicadas = new Map();
const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;

const ok = async (metodo, url, token, payload, status = 201) => {
  const r = await app.inject({ method: metodo, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  assert.equal(r.statusCode, status, `${url} ${r.body}`);
  return r.json();
};
const contexto = (/** @type {any} */ t) => ({ requestId: `req-${randomUUID()}`, aparelhoId: null, auth: { clienteId: t.cliente.id, usuarioId: t.usuario.id, login: t.credenciais.login } });
const montar = (...alteracoes) => { const r = aplicarNaAutomacao(automacaoVazia('Regra'), alteracoes); assert.ok(r.ok, JSON.stringify(r)); return r.definicao; };
/** Publica, liga e põe o cursor antes dos fatos, que vão para trás do atraso de segurança. */
const avisosDa = async (t, empresaId, doc) => {
  const id = `def-${randomUUID().slice(0, 8)}`;
  publicadas.set(id, { id, cliente_id: t.cliente.id, versao: 1, empresas: [empresaId], autor_id: t.usuario.id, doc });
  await portaMaike.agendador.sincronizar();
  const linha = await prisma().automacao.findFirst({ where: { definicao_id: id, empresa_id: empresaId } });
  await prisma().auditLog.updateMany({ where: { cliente_id: t.cliente.id }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
  await prisma().automacao.update({ where: { id: linha.id }, data: { ativo: true, proxima_em: new Date(0), cursor_eventos: codificarCursor({ t: new Date(Date.now() - 10 * 60_000).toISOString(), i: '~' }) } });
  await rodarRegrasDaPlataforma();
  const depois = await prisma().automacao.findUnique({ where: { id: linha.id } });
  assert.equal(depois.falhas, 0, JSON.stringify(depois));
  return prisma().avisoInterno.findMany({ where: { automacao_id: linha.id }, orderBy: [{ createdAt: 'asc' }, { texto: 'asc' }] });
};
const avisar = (titulo, texto, extra = {}) => ({ op: 'avisar', aviso: { categoria: 'pecuaria', prioridade: 'normal', titulo, texto, juntar: false, ...extra } });

before(async () => {
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
  usarRegras({
    publicadas: async () => [...publicadas.values()].map(({ id, cliente_id, versao, empresas, autor_id }) => ({ id, cliente_id, versao, empresas, autor_id })),
    documento: async (_db, clienteId, id, versao) => { const r = publicadas.get(id); return r?.cliente_id === clienteId && r.versao === versao ? r.doc : null; },
  });
  app = await criarApp();
  await app.ready();
  await limparBanco();
});
after(async () => {
  usarRegras(null);
  if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('a baixa separada por causa, sem banco', () => {
  const L = (causa, ...d) => ({ causa_morte: causa, distribuicao: d.map(([lote_id, quantidade]) => ({ lote_id, quantidade })) });
  test('cada causa com as cabeças do grupo; o que não fecha com o livro fica inteiro, sem causa', () => {
    const linhas = [L('Doença', ['g1', 3], ['g2', 1]), L('Acidente', ['g1', 2]), L('Doença', ['g1', 1])];
    assert.deepEqual(partesDaBaixa(linhas, 'g1', -6).map((p) => [p.causa, p.cabecas]), [['Doença', -4], ['Acidente', -2]]);
    assert.deepEqual(partesDaBaixa(linhas, 'g2', -1).map((p) => [p.causa, p.cabecas]), [['Doença', -1]]);
    for (const [l, n] of [[linhas, -5], [null, -5], [[{}], -5], ['x', -5], [linhas, null]]) assert.deepEqual(partesDaBaixa(l, 'g1', n), [{ cabecas: n, causa: null, destino: null }]);
  });
});

describe('rebanho', () => {
  let adm;
  let c;
  before(async () => {
    adm = await criarTenant({ papelTenant: 'administrador' });
    const p = prisma();
    const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
    const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Cuiaba', apelido: 'FAZ', nome: 'Fazenda' } });
    const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Retiro 1' } });
    const area = (n, nome) => p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
    c = { token, empresa, setor, A: await area(1, 'Pasto A'), B: await area(2, 'Pasto B') };
    const entrada = (qtd, categoria, sexo) => ok('POST', '/lotes', token, {
      empresa_id: empresa.id, nome: 'LOTE', quantidade_cabecas: qtd, categoria, sexo, setor_id: setor.id, area_destino_id: c.A.id, area_atual_id: c.A.id, data_entrada: '2026-10-01', tipo: 'Compra', status: 'Ativo', peso_medio_kg: 400,
    });
    // Duas compras no mesmo grupo: a morte tira cabeças das duas origens, e mesmo assim é uma linha só.
    await entrada(10, BOI, 'Macho');
    await entrada(10, BOI, 'Macho');
    await entrada(6, VACA, 'Fêmea');
    await ativacaoJaFeita({ operation_id: op(), empresa_id: empresa.id, modo: 'entradas' });
    const mapa = (rota, tipo, linhas, extra = {}) => ok('POST', `/movimentacoes-mapa/comandos/${rota}`, token, { operation_id: op(), tipo, empresa_id: empresa.id, area_id: c.A.id, data_movimentacao: '2026-10-20', linhas, ...extra });
    const boi = await p.posicaoRebanho.findFirst({ where: { cliente_id: adm.cliente.id, categoria: BOI } });
    await mapa('baixa-rebanho', 'Morte', [{ categoria: BOI, quantidade: 4, causa_morte: 'Doença' }, { categoria: BOI, quantidade: 1, causa_morte: 'Acidente' }]);
    await mapa('baixa-rebanho', 'Morte', [{ categoria: VACA, quantidade: 1, causa_morte: 'Acidente' }]);
    await mapa('baixa-rebanho', 'Abate', [{ categoria: BOI, quantidade: 2, destino: 'Consumo Próprio' }]);
    await mapa('manejo-rebanho', 'Nascimento', [{ sexo: 'Macho', categoria_mae: VACA, quantidade: 2, peso_medio_kg: 30 }]);
    await mapa('manejo-rebanho', 'Pesagem', [{ lote_id: boi.id, peso_medio_kg: 420 }], { modo_pesagem: 'por_lote' });
    await ok('POST', '/rebanho/comandos/transferencia', token, { operation_id: op(), empresa_id: empresa.id, area_destino_id: c.B.id, data_movimentacao: '2026-10-21', itens: [{ posicao_id: boi.id, quantidade: 3 }] });
    // Dar um identificador a parte do grupo grava uma mudança de grupo com o mesmo tipo da mudança de categoria.
    const vaca = await p.posicaoRebanho.findFirst({ where: { cliente_id: adm.cliente.id, categoria: VACA } });
    await ok('POST', '/rebanho/comandos/identificador', token, { operation_id: op(), empresa_id: empresa.id, posicao_id: vaca.id, quantidade: 2, data_movimentacao: '2026-10-25', identificador: { nome: 'TERMINAÇÃO' } });
  });

  test('cada tipo de acontecimento é um fato, e só o pedido vem', async () => {
    const tipos = async (filtro) => (await lerEventos(contexto(adm), { empresa_id: c.empresa.id, atraso_segundos: 0, ...filtro })).eventos.map((e) => e.tipo).filter((t) => t.startsWith('rebanho.')).sort();
    assert.deepEqual(await tipos({}), ['rebanho.abate_registrado', 'rebanho.morte_registrada', 'rebanho.morte_registrada', 'rebanho.nascido', 'rebanho.pesado', 'rebanho.transferido']);
    assert.deepEqual(await tipos({ tipos: ['rebanho.morte_registrada'] }), ['rebanho.morte_registrada', 'rebanho.morte_registrada']);
  });

  test('a lista junta as origens, diz o pasto, a causa e o peso, e a transferência sai de um e entra no outro', async () => {
    const f = portaMaike.oQueExiste().catalogo.get('rebanho.acontecimentos');
    const ler = (extra) => portaMaike.emLeitura({ clienteId: adm.cliente.id }, c.empresa.id, (x) => lerFonte(f, { ...x, clienteId: adm.cliente.id, campos: ['tipo', 'pasto', 'setor', 'categoria_oficial', 'cabecas', 'sentido', 'peso_medio', 'causa', 'destino'], ...extra }));
    const linhas = (await ler({ periodo: { de: '2026-10-20', ate: '2026-10-31' } })).map((l) => [l.tipo, l.pasto, l.categoria_oficial, l.cabecas, l.sentido, l.causa, l.destino]);
    assert.deepEqual(linhas.filter(([t]) => ['MORTE', 'ABATE', 'TRANSFERENCIA'].includes(t)).sort(), [
      ['ABATE', 'Pasto A', BOI, '2', 'SAIU', null, 'Consumo Próprio'],
      ['MORTE', 'Pasto A', BOI, '1', 'SAIU', 'Acidente', null],
      ['MORTE', 'Pasto A', BOI, '4', 'SAIU', 'Doença', null],
      ['MORTE', 'Pasto A', VACA, '1', 'SAIU', 'Acidente', null],
      ['TRANSFERENCIA', 'Pasto A', BOI, '3', 'SAIU', null, null],
      ['TRANSFERENCIA', 'Pasto B', BOI, '3', 'ENTROU', null, null],
    ]);
    assert.deepEqual(linhas.filter(([t]) => t === 'MUDANCA_CATEGORIA'), [], 'o identificador não é mudança de categoria');
    const pesagem = (await ler({ periodo: { de: null, ate: '2026-10-31' } })).filter((l) => l.tipo === 'PESAGEM');
    assert.deepEqual(pesagem.map((l) => [l.setor, l.cabecas, l.sentido, Number(l.peso_medio)]), [['Retiro 1', null, null, 420]]);
    assert.deepEqual(await ler({ registros: [], com_id: true }), []);
  });

  test('a regra avisa só da morte por doença, com o pasto e o acontecimento certo', async () => {
    const avisos = await avisosDa(adm, c.empresa.id, montar(
      { op: 'quando_acontecer', fatos: ['rebanho.morte_registrada'] }, { op: 'olhar_dados', fonte: 'rebanho.acontecimentos', so_do_fato: true },
      { op: 'definir_condicao', condicao: { campo: 'causa', op: 'contem', valor: 'Doença' } }, avisar('Morte em {pasto}', '{cabecas} de {categoria_oficial}: {causa}'),
    ));
    assert.deepEqual(avisos.map((a) => [a.titulo, a.texto.replace(/ cabeças?/, '')]), [['Morte em Pasto A', `4 de ${BOI}: Doença`]]);
    const evento = await prisma().eventoRebanho.findUnique({ where: { id: avisos[0].registro_id } });
    assert.equal(evento?.tipo, 'MORTE');
    assert.equal(avisos[0].registro_tipo, 'EventoRebanho');
  });

  test('a transferência rende duas linhas no mesmo fato; a pesagem também avisa', async () => {
    const regra = (fato, texto) => montar({ op: 'quando_acontecer', fatos: [fato] }, { op: 'olhar_dados', fonte: 'rebanho.acontecimentos', so_do_fato: true }, avisar('Rebanho', texto));
    assert.deepEqual((await avisosDa(adm, c.empresa.id, regra('rebanho.transferido', '{pasto}'))).map((a) => a.texto), ['Pasto A', 'Pasto B']);
    const [peso] = await avisosDa(adm, c.empresa.id, regra('rebanho.pesado', '{peso_medio}'));
    assert.match(peso.texto, /^420/);
  });

  test('a compra de animais é um fato, e a lista diz de quem, quanto pesou e quanto custou (D-PROD-842)', async () => {
    const p = prisma();
    const fornecedor = await p.fornecedor.create({ data: { cliente_id: adm.cliente.id, empresa_id: c.empresa.id, numero_cadastro: '77', nome: 'SÍTIO DO JOÃO', tipo_pessoa: 'Física', tipos: ['fornecedor'] } });
    const lote = (extra) => ok('POST', '/lotes', c.token, {
      empresa_id: c.empresa.id, setor_id: c.setor.id, area_destino_id: c.B.id, area_atual_id: c.B.id, data_entrada: '2026-10-28', status: 'Ativo', ...extra,
    });
    await lote({ tipo: 'Compra', fornecedor_id: fornecedor.id, cidade_origem: 'Sorriso', estado_origem: 'MT', peso_origem_total_kg: 6000, peso_chegada_total_kg: 5880, preco_forma: 'por_cabeca', preco_valor: 2500, valor_frete: 800, valor_comissao: 200,
      linhas: [{ categoria: BOI, sexo: 'Macho', cabecas: 15, peso_medio_kg: 300 }, { categoria: VACA, sexo: 'Fêmea', cabecas: 5, peso_medio_kg: 276 }] });
    await lote({ tipo: 'Transferência', quantidade_cabecas: 3, categoria: BOI, sexo: 'Macho', peso_medio_kg: 400 });
    const f = portaMaike.oQueExiste().catalogo.get('rebanho.entradas');
    const campos = f.campos.map((x) => x.id);
    const linhas = await portaMaike.emLeitura({ clienteId: adm.cliente.id }, c.empresa.id, (x) => lerFonte(f, { ...x, clienteId: adm.cliente.id, campos, periodo: { de: '2026-10-28', ate: '2026-10-28' }, hoje: '2026-10-31' }));
    assert.deepEqual(linhas.map((l) => [l.motivo, l.fornecedor, l.cidade, l.pasto, l.cabecas]), [['Compra', 'SÍTIO DO JOÃO', 'Sorriso', 'Pasto B', '20'], ['Transferência', null, null, 'Pasto B', '3']]);
    const [compra, veio] = linhas;
    assert.deepEqual(['peso_pago', 'peso_chegada', 'quebra', 'arrobas', 'valor', 'custo', 'custo_por_cabeca', 'custo_por_arroba'].map((k) => Number(compra[k])), [6000, 5880, 120, 200, 50000, 51000, 2550, 255]);
    assert.deepEqual([veio.valor, veio.custo, veio.custo_por_cabeca], [null, null, null], 'sem preço não é zero');
    assert.deepEqual([Number(veio.peso_chegada), veio.quebra], [1200, null], 'sem o peso da origem não se sabe a quebra, e ela não é zero');
    const avisos = await avisosDa(adm, c.empresa.id, montar(
      { op: 'quando_acontecer', fatos: ['cadastros.animais_entraram'] }, { op: 'olhar_dados', fonte: 'rebanho.entradas', so_do_fato: true },
      { op: 'definir_condicao', condicao: { campo: 'motivo', op: 'igual', valor: 'Compra' } }, avisar('Compra de {fornecedor}', '{cabecas} por {custo_por_cabeca}'),
    ));
    assert.deepEqual(avisos.filter((a) => a.titulo.includes('JOÃO')).map((a) => a.titulo), ['Compra de SÍTIO DO JOÃO']);
    const aviso = avisos.find((a) => a.titulo.includes('JOÃO'));
    assert.match(aviso.texto, /20.*2\.550,00/);
    assert.deepEqual([aviso.registro_tipo, (await p.eventoRebanho.findUnique({ where: { id: aviso.registro_id } }))?.tipo], ['EventoRebanho', 'ENTRADA']);
  });

  test('a leitura de cocho é um fato: a regra avisa do cocho vazio, com o nome e o pasto (D-PROD-842)', async () => {
    const cocho = await prisma().pontoSuplementacao.create({ data: { cliente_id: adm.cliente.id, empresa_id: c.empresa.id, numero_ponto: '1', nome_ponto: 'Cocho da sede', categoria_ponto: 'COCHO', area_vinculada_id: c.A.id, area_vinculada_nome: 'Pasto A' } });
    const ler = (dia, escore, extra = {}) => ok('POST', '/leituras-cocho', c.token, { empresa_id: c.empresa.id, ponto_suplementacao_id: cocho.id, data_leitura: dia, escore, operation_id: op(), ...extra });
    await ler('2026-10-28', 'CHEIO');
    await ler('2026-10-29', 'VAZIO', { cocho_precisa: 'LIMPAR' });
    const avisos = await avisosDa(adm, c.empresa.id, montar(
      { op: 'quando_acontecer', fatos: ['cadastros.cocho_lido'] }, { op: 'olhar_dados', fonte: 'pastos.leituras_de_cocho', so_do_fato: true },
      { op: 'definir_condicao', condicao: { campo: 'escore', op: 'igual', valor: 'VAZIO' } }, avisar('{cocho}: {escore}', '{pasto}. Precisa: {precisa}'),
    ));
    assert.deepEqual(avisos.map((a) => [a.titulo, a.texto, a.registro_tipo]), [['Cocho da sede: Vazio', 'Pasto A. Precisa: Limpar', 'LeituraCocho']]);
  });

  test('quem não vê o rebanho não recebe o fato', async () => {
    const login = `p-${randomUUID().slice(0, 8)}`;
    const u = await prisma().usuario.create({ data: { cliente_id: adm.cliente.id, nome: login, login, senha_hash: 'x' } });
    await prisma().permissao.create({ data: { cliente_id: adm.cliente.id, user_email: login, user_nome: login, permissoes_telas: [{ tela_id: 'sup-estoque', visualizar: true }], modulos_permitidos: ['suporte-mapa'] } });
    const r = await lerEventos({ requestId: 'r', auth: { clienteId: adm.cliente.id, usuarioId: u.id, login } }, { empresa_id: c.empresa.id, atraso_segundos: 0 });
    assert.deepEqual(r.eventos.filter((e) => !e.tipo.startsWith('estoque.')), []);
  });
});

describe('financeiro', () => {
  test('a conta paga é um fato que aponta para a baixa: a regra diz quem e quanto', async () => {
    const s = await montarAbastecimento(app);
    const { operacao } = await s.compraP3(s.e1, s.diesel, s.local2, { quantidade: '10', preco: '7.33' });
    const titulo = operacao.titulos[0];
    await ok('POST', `/titulos-financeiros/${titulo.id}/liquidacoes`, s.token, { empresa_id: s.e1.id, operation_id: op(), valor: '20.00', data: '2027-06-12', metodo: 'PIX' });
    await ok('POST', `/titulos-financeiros/${titulo.id}/liquidacoes`, s.token, { empresa_id: s.e1.id, operation_id: op(), valor: '5.00', data: '2027-06-12', metodo: 'PIX' });
    const avisos = await avisosDa(s.adm, s.e1.id, montar(
      { op: 'quando_acontecer', fatos: ['financeiro.baixado'] }, { op: 'olhar_dados', fonte: 'financeiro.baixas', so_do_fato: true },
      { op: 'definir_condicao', condicao: { campo: 'valor', op: 'maior', valor: '10' } }, avisar('Pagamento', '{valor}', { categoria: 'financeiro' }),
    ));
    assert.equal(avisos.length, 1);
    assert.match(avisos[0].texto, /20,00/);
    // A baixa não tem tela: o aviso abre o lançamento dela, achado pelo número (D-PROD-853).
    const lancamento = await prisma().operacaoFinanceira.findUnique({ where: { id: operacao.id } });
    assert.deepEqual([avisos[0].registro_tipo, avisos[0].registro_id, avisos[0].dados.registro.numero], ['OperacaoFinanceira', operacao.id, lancamento.numero]);
    const { eventos } = await lerEventos(contexto(s.adm), { empresa_id: s.e1.id, atraso_segundos: 0, limite: 200 });
    assert.equal(eventos.filter((e) => e.tipo === 'financeiro.confirmado').length >= 1, true);
    assert.equal(eventos.filter((e) => e.tipo === 'financeiro.baixado').length, 2);
  });

  test('a conta paga na hora de confirmar também: a mesma confirmação dá os dois fatos, e a sem baixa só um', async () => {
    const s = await montarAbastecimento(app);
    const doc = await s.docCompraP3(s.e1, s.diesel, s.local2, { quantidade: '10', preco: '7.33' });
    const criada = await ok('POST', '/operacoes-financeiras', s.token, { ...doc, condicao: 'AVISTA', parcelas: [{ ...doc.parcelas[0], vencimento: '2027-06-10' }], operation_id: op() });
    await ok('POST', `/operacoes-financeiras/${criada.id}/confirmar`, s.token, { empresa_id: s.e1.id, operation_id: op(), versao: criada.versao, baixa_no_ato: { metodo: 'PIX', data: '2027-06-10' } }, 200);
    const { eventos } = await lerEventos(contexto(s.adm), { empresa_id: s.e1.id, atraso_segundos: 0, limite: 200 });
    const baixas = eventos.filter((e) => e.tipo === 'financeiro.baixado');
    assert.deepEqual(baixas.map((e) => e.entidade), ['LiquidacaoFinanceira']);
    assert.equal(eventos.filter((e) => e.tipo === 'financeiro.confirmado' && e.entidade_id === criada.id).length, 1);
    assert.equal((await prisma().liquidacaoFinanceira.findUnique({ where: { id: baixas[0].entidade_id } })).metodo, 'PIX');
  });
});
