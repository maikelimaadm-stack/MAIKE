/**
 * D-PROD-855 — gastos e receitas por natureza e centro de custo, e os itens comprados, com PostgreSQL de verdade: o rateio geral e
 * o por item se juntam sem contar nada duas vezes, e o total é o dos lançamentos confirmados.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { aplicarNaAutomacao, automacaoVazia } from '../../compartilhado/plataforma/automacoes/index.js';
import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { lerFonte } from '../src/plataforma/catalogoDados/leitorFonte.js';
import { agendador } from '../src/plataforma/porta/agendador.js';
import { rodarRegrasDaPlataforma } from '../src/plataforma/porta/index.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { acoes, docSem, montarTenant, opId, prisma } from './gestaoP3Cenario.mjs';

const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;
let app; let A; let s; let geral; let porItem;
before(async () => {
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  A = acoes(app);
  s = await montarTenant(app);
  const outro = await montarTenant(app);
  const pai = await prisma().naturezaFinanceira.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero: '19', tipo: 'DESPESA', nome: 'CUSTEIO', pai_id: (await prisma().naturezaFinanceira.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero: '18', tipo: 'DESPESA', nome: 'DESPESAS' } })).id } });
  await prisma().naturezaFinanceira.update({ where: { id: s.e1.desp2.id }, data: { pai_id: pai.id } });
  geral = await A.criarConfirmar(s.token, docSem(s.e1, { valor_bruto: '500.00', rateios: [{ natureza_id: s.e1.desp.id, centro_custo_id: s.e1.cc.id, valor: '300.00' }, { natureza_id: s.e1.desp2.id, centro_custo_id: s.e1.cc2.id, valor: '200.00' }] }));
  const servico = (descricao, valor, natureza) => ({ tipo_item: 'SERVICO', unidade: 'UN', quantidade: '2', valor_unitario: valor, descricao, rateios: [{ natureza_id: natureza.id, valor: (Number(valor) * 2).toFixed(2) }] });
  porItem = await A.criarConfirmar(s.token, {
    ...docSem(s.e1), conteudo: 'COM_PRODUTOS', valor_bruto: undefined, rateio_escopo: 'POR_ITEM', rateios: [],
    itens: [servico('FRETE DO CALCARIO', '40.00', s.e1.desp2), servico('ENERGIA DO POCO', '10.00', s.e1.desp3)], parcelas: [{ vencimento: '2027-07-10', valor: '100.00' }],
  });
  await A.criarConfirmar(s.token, docSem(s.e1, { direcao: 'RECEBER', valor_bruto: '900.00' }));
  // Nada disto entra: rascunho, cancelado, outra fazenda e outro cliente.
  await A.criar(s.token, docSem(s.e1, { valor_bruto: '77.00' }));
  const cancelado = await A.criarConfirmar(s.token, docSem(s.e1, { valor_bruto: '66.00' }));
  await A.ok(A.cancelarReq(s.token, cancelado.id, s.e1.id));
  await A.criarConfirmar(s.token, docSem(s.e2, { valor_bruto: '55.00' }));
  await A.criarConfirmar(outro.token, docSem(outro.e1, { valor_bruto: '44.00' }));
});
after(async () => {
  if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
  await limparBanco();
  await app.close();
  await encerrar();
});

const JUNHO = { de: '2027-06-01', ate: '2027-06-30' };
const ler = (id, campos, extra = {}) => portaMaike.emLeitura({ clienteId: s.c }, s.e1.id, (f) => lerFonte(portaMaike.oQueExiste().catalogo.get(id), { ...f, clienteId: s.c, campos, periodo: JUNHO, ...extra }));
const gerar = (documento) => A.ok(A.req('POST', '/plataforma/relatorios/gerar', s.token, { empresa_id: s.e1.id, documento: { ...relatorioVazio('R'), periodo: { tipo: 'intervalo', ...JUNHO }, ...documento } }));
const PAGAR = { campo: 'direcao', op: 'igual', valor: 'GASTO' };

describe('gastos por natureza', () => {
  test('o geral e o por item se juntam, e o total é o dos lançamentos confirmados', async () => {
    const r = await gerar({ fonte: 'financeiro.por_natureza', se: PAGAR, grupos: [{ campo: 'natureza' }], colunas: [{ id: 'total', nome: 'Total', conta: 'soma', campo: 'valor' }], ordenar: [{ coluna: 'natureza', sentido: 'cresce' }] });
    assert.deepEqual(r.linhas.map((l) => [l.valores.natureza.replace(/ \S+$/, ''), Number(l.valores.total)]), [['ENERGIA', 20], ['FRETE', 280], ['INSUMOS', 300]]);
    assert.equal(Number(r.total.valores.total), Number(geral.valor_total) + Number(porItem.valor_total));
  });
  test('os níveis vão de cima até a natureza; o centro de custo e o item vêm junto, pelo nome de hoje', async () => {
    await prisma().centroCusto.update({ where: { id: s.e1.cc.id }, data: { nome: 'PECUARIA DE CORTE' } });
    const linhas = await ler('financeiro.por_natureza', ['natureza', 'grupo', 'subgrupo', 'centro_custo', 'item', 'valor', 'direcao']);
    const da = (valor) => linhas.find((l) => Number(l.valor) === valor);
    const semNumero = (t) => t.replace(/ \S+$/, '');
    assert.deepEqual([da(200).grupo, da(200).subgrupo, semNumero(da(200).natureza), semNumero(da(300).grupo), semNumero(da(300).subgrupo)], ['DESPESAS', 'CUSTEIO', 'FRETE', 'INSUMOS', 'INSUMOS']);
    assert.deepEqual([da(300).centro_custo, da(80).item, da(80).centro_custo, da(900).direcao, da(300).direcao], ['PECUARIA DE CORTE', 'FRETE DO CALCARIO', null, 'RECEITA', 'GASTO']);
    assert.equal(linhas.length, 5);
  });
  test('só os lançamentos pedidos, e cada linha abre o lançamento dela pelo número', async () => {
    const linhas = await ler('financeiro.por_natureza', ['valor'], { periodo: null, registros: [porItem.id], com_id: true, com_destino: true });
    assert.deepEqual(linhas.map((l) => [Number(l.valor), l._registro, l._abre]).sort((a, b) => a[0] - b[0]), [20, 80].map((v) => [v, porItem.id, { tipo: 'OperacaoFinanceira', id: porItem.id, numero: porItem.numero }]));
    assert.equal(new Set(linhas.map((l) => l._id)).size, 2);
    await assert.rejects(ler('financeiro.por_natureza', ['valor'], { limite: 3 }), { codigo: 'CONSULTA_GRANDE_DEMAIS' });
  });
});

describe('itens comprados e vendidos', () => {
  test('o serviço aparece pela descrição, com quantidade, preço e valor, e abre o lançamento', async () => {
    const linhas = await ler('financeiro.itens', ['item', 'quantidade', 'unidade', 'valor_unitario', 'valor', 'direcao'], { com_destino: true });
    assert.deepEqual(linhas.map((l) => [l.item, Number(l.quantidade), Number(l.valor_unitario), Number(l.valor), l._abre.numero]).sort((a, b) => b[3] - a[3]), [['FRETE DO CALCARIO', 2, 40, 80, porItem.numero], ['ENERGIA DO POCO', 2, 10, 20, porItem.numero]]);
  });
  test('o preço médio é pela quantidade, e pede a unidade separada', async () => {
    const colunas = [{ id: 'preco', conta: 'media_ponderada', campo: 'valor_unitario', peso: 'quantidade' }];
    const com = await gerar({ fonte: 'financeiro.itens', se: { campo: 'direcao', op: 'igual', valor: 'COMPRA' }, grupos: [{ campo: 'unidade' }], colunas });
    assert.deepEqual(com.linhas.map((l) => [l.valores.unidade, Number(l.valores.preco)]), [['UN', 25]]);
    const sem = await A.req('POST', '/plataforma/relatorios/gerar', s.token, { empresa_id: s.e1.id, documento: { ...relatorioVazio('R'), fonte: 'financeiro.itens', grupos: [{ campo: 'item' }], colunas } });
    assert.match(JSON.stringify(sem.json()), /agrupe também por ..Unidade../);
  });
});

describe('D-PROD-866: a automação que olha cada parte do lançamento', () => {
  /** O atraso de segurança da leitura: a trilha vai para o passado, na mesma ordem. */
  const envelhecer = async () => {
    const linhas = await prisma().auditLog.findMany({ where: { cliente_id: s.c }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
    for (const [i, l] of linhas.entries()) await prisma().auditLog.update({ where: { id: l.id }, data: { createdAt: new Date(Date.now() - 600_000 + i * 10) } });
  };
  const DIVIDIDO = () => docSem(s.e1, { valor_bruto: '700.00', rateios: [{ natureza_id: s.e1.desp.id, valor: '400.00' }, { natureza_id: s.e1.desp2.id, valor: '300.00' }] });
  /** Publica, liga e devolve a passada do servidor, com o que ela deixou esperando. */
  const ligar = async (juntar) => {
    const doc = aplicarNaAutomacao(automacaoVazia(`Cada parte ${juntar}`), [
      { op: 'quando_acontecer', fatos: ['financeiro.confirmado'] }, { op: 'olhar_dados', fonte: 'financeiro.por_natureza', so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'valor', op: 'maior', valor: '250' } },
      { op: 'avisar', aviso: { categoria: 'financeiro', prioridade: 'normal', titulo: 'Parte', texto: '{natureza}', juntar } },
      { op: 'propor', proposta: { titulo: 'Parte {valor}', operacao: 'cadastros.local_estoque.criar', corpo: { nome: { texto: 'Parte {valor}' } } } },
    ]);
    assert.ok(doc.ok, JSON.stringify(doc));
    let { definicao: d } = await A.ok(A.req('POST', '/studio/definicoes', s.token, { operation_id: opId(), documento: doc.definicao }), 201);
    for (const para of ['teste', 'todos']) ({ definicao: d } = await A.ok(A.req('POST', `/studio/definicoes/${d.id}/publicar`, s.token, { operation_id: opId(), versao: d.versao, para })));
    const { id } = await A.ok(A.req('POST', '/plataforma/automacoes/ligar', s.token, { empresa_id: s.e1.id, operation_id: opId(), definicao_id: d.id, ativo: true }));
    await envelhecer();
    const ultimo = await prisma().auditLog.findFirst({ where: { cliente_id: s.c }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    await prisma().automacao.update({ where: { id }, data: { cursor_eventos: agendador.cursorDoFato({ id: ultimo.id, ocorrido_em: new Date(Date.now() - 900_000).toISOString() }) } });
    await prisma().auditLog.deleteMany({ where: { cliente_id: s.c } });
    return async () => {
      await envelhecer();
      await prisma().automacao.update({ where: { id }, data: { proxima_em: new Date(0) } });
      const { erros } = await rodarRegrasDaPlataforma();
      assert.equal(erros, 0, (await prisma().automacao.findUnique({ where: { id } })).ultimo_erro);
      await prisma().auditLog.deleteMany({ where: { cliente_id: s.c } });
      const [prontas, avisos] = [await prisma().propostaAutomacao.findMany({ where: { automacao_id: id, situacao: 'PENDENTE' } }), await prisma().avisoInterno.findMany({ where: { automacao_id: id, resolvido_em: null } })];
      return { prontas: prontas.map((p) => p.titulo).sort(), avisos: avisos.filter((a) => a.registro_tipo !== 'PropostaAutomacao').map((a) => a.registro_id), pedidos: avisos.filter((a) => a.registro_tipo === 'PropostaAutomacao').length };
    };
  };

  for (const juntar of [false, true]) {
    test(`cancelar o lançamento tira o aviso e o que ficou pronto de todas as partes, e só dele (${juntar ? 'num aviso só' : 'um aviso por parte'})`, async () => {
      const rodar = await ligar(juntar);
      const x = await A.criarConfirmar(s.token, DIVIDIDO());
      const outro = await A.criarConfirmar(s.token, docSem(s.e1, { valor_bruto: '900.00' }));
      const antes = await rodar();
      assert.deepEqual(antes.prontas.map((t) => Number(t.replace(/\D/g, '')) / 100), [300, 400, 900]);
      assert.equal(antes.avisos.filter((r) => r === x.id).length, juntar ? 0 : 2);
      await A.ok(A.cancelarReq(s.token, x.id, s.e1.id));
      const depois = await rodar();
      assert.deepEqual([depois.prontas.map((t) => Number(t.replace(/\D/g, '')) / 100), depois.pedidos], [[900], 1]);
      assert.deepEqual(depois.avisos, juntar ? antes.avisos : [outro.id]);
      await A.ok(A.cancelarReq(s.token, outro.id, s.e1.id));
      assert.deepEqual((await rodar()).prontas, []);
    });
  }

  test('o aviso que junta as partes de um lançamento só fala dele: abre o lançamento, e o cancelado o leva', async () => {
    const rodar = await ligar(true);
    const x = await A.criarConfirmar(s.token, DIVIDIDO());
    assert.deepEqual((await rodar()).avisos, [x.id]);
    await A.ok(A.cancelarReq(s.token, x.id, s.e1.id));
    assert.deepEqual(await rodar(), { prontas: [], avisos: [], pedidos: 0 });
  });
});
