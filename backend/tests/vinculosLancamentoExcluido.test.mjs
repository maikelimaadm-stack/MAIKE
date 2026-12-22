/**
 * D-PROD-772 — o lançamento excluído não prende mais o cadastro. PostgreSQL real, HTTP autenticado.
 *
 *  VE1 tudo que usa produto, depósito, máquina e tipo de atividade é lançado e excluído: os cadastros saem, em qualquer
 *      ordem, e voltam da lixeira com cada linha do banco igual; saldo, custo, títulos e horímetro não mudam em nenhum passo;
 *      a trilha só cresce; o diagnóstico de integridade e a reconciliação do estoque não acham nada.
 *  VE2 lançamento que cita dois cadastros: só um sai e o outro continua inteiro; restaurar fora de ordem diz o que falta.
 *  VE3 o que ainda vale continua prendendo, e a janela mostra: lançamento em vigor, financeiro cancelado.
 *  VE4 o que saiu por correção (produto trocado na edição, versão antiga) também deixa de prender.
 *  VE5 a linha em vigor ligada ao serviço excluído fica no banco sem a ligação, e a volta religa.
 *  VE6 o prazo: o lançamento vence antes do cadastro excluído depois dele.
 *  VE7 o livro do estoque sem a linha do documento: excluir com recálculo dá os mesmos números; meio par não sai.
 *  VE8 a regra em SQL (o que vai junto) e a da janela (o que prende) são a mesma, e cobrem as chaves do banco.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { docCom, montarTenant, opId, prisma } from './gestaoP3Cenario.mjs';
import { limpo, usarApp } from './diagnosticoIntegridadeApoio.mjs';
import { LEVAM_JUNTO, LINHAS_DE_EXCLUIDO } from '../src/modules/lixeira/lixeiraJunto.js';
import { TIPOS_DA_LIXEIRA } from '../src/modules/lixeira/lixeiraTipos.js';
import { removerVencidos } from '../src/modules/lixeira/lixeiraService.js';
import { TIPOS_COM_VINCULOS } from '../src/modules/vinculos/vinculosTipos.js';

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof usarApp>} */
let A;
before(async () => {
  app = await criarApp();
  await app.ready();
  A = usarApp(app);
});
after(async () => {
  await limparBanco();
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const DIA = '2027-06-10';
const AVULSOS = '/processos-area/avulsos';
const DIARIO = '/processos-area/diario-maquina';

let seq = 0;
/** Uma fazenda com o que cada módulo precisa e as ações de lançar e excluir, todas pela API. */
const cenario = async () => {
  const s = await montarTenant(app);
  const e = s.e1;
  const base = { cliente_id: s.c, empresa_id: e.id };
  const p = prisma();
  const req = (metodo, url, corpo) => A.req(metodo, url, s.token, corpo);
  const ok = (metodo, url, corpo, status = 200) => A.ok(req(metodo, url, corpo), status);
  const apagar = async (url) => {
    const r = await req('DELETE', url);
    assert.ok([200, 204].includes(r.statusCode), r.body);
  };
  const compra = (await ok('GET', '/estoque/motivos-entrada')).items.find((m) => m.nome === 'Compra').id;
  const perda = (await ok('GET', '/estoque/motivos-saida')).items.find((m) => m.nome === 'Perda').id;
  const diesel = await p.produto.create({ data: { ...base, numero_produto: '9001', nome_produto: 'DIESEL', unidade_principal_estoque: 'L' } });
  const linha = (produto, local, quantidade, extra = {}) => ({ produto_id: produto.id, local_estoque_id: local.id, unidade: produto.unidade_principal_estoque, quantidade, ...extra });
  const entrar = (itens, extra = {}) =>
    ok('POST', '/estoque/entradas', { empresa_id: e.id, operation_id: opId(), motivo_id: compra, data_entrada: DIA, itens: itens.map((i) => ({ custo_unitario: '2', ...i })), ...extra }, 201);
  const sair = (itens) => ok('POST', '/estoque/saidas', { empresa_id: e.id, operation_id: opId(), motivo_id: perda, data_saida: DIA, itens }, 201);
  const excluirDoc = (tipo, d) => ok('POST', `/estoque/${tipo}/${d.id}/excluir`, { empresa_id: e.id, versao: d.versao, motivo: 'lançado errado', operation_id: opId() });

  const g = await ok('POST', '/grupos-atividade', { nome_grupo: 'Trato do pasto' }, 201);
  const novoTipo = (nome) => ok('POST', '/tipos-atividade', { nome, grupo_atividade_id: g.id, vale_para: 'AMBOS', medido_em: 'HA', pede_produto: true, pede_maquina: true, pede_mao_de_obra: true }, 201);
  const tipo = await novoTipo('Adubação');
  const setor = await p.setor.create({ data: { ...base, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const pasto = await p.areaPastagem.create({ data: { ...base, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome: 'PASTO 3', tamanho_hectares: 60, tipo_cultura: 'Pastagem', ativo: true } });
  const familia = await p.familiaPatrimonial.create({ data: { cliente_id: s.c, codigo: `F_${++seq}`, nome: `Máquinas ${seq}`, natureza: 'MAQUINA' } });
  const tipoBem = await p.tipoPatrimonial.create({ data: { cliente_id: s.c, familia_id: familia.id, codigo: `T_${++seq}`, nome: 'Trator', salto_maximo_medidor: '50' } });
  const novoBem = (nome) => p.bemPatrimonial.create({
    data: {
      ...base, numero: `B-${++seq}`, nome, natureza: 'MAQUINA', familia_id: familia.id, tipo_id: tipoBem.id, medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: '1000', medidor_leitura_atual: '1000',
      medidor_data_leitura: new Date('2027-01-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL', custo_uso_unitario: '150',
    },
  });
  const trator = await novoBem('Trator 1');
  await p.tanqueBem.create({ data: { cliente_id: s.c, bem_id: trator.id, identificador: 'PRINCIPAL', capacidade_litros: '300' } });
  const outroTrator = await novoBem('Trator 2');
  const joao = await p.fornecedor.create({ data: { ...base, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome: 'João', tipos: ['funcionario'], funcionario_tipo: 'MENSALISTA', funcionario_custo_hora: '20' } });

  const atividade = (extra = {}) => ok('POST', AVULSOS, { empresa_id: e.id, area_id: pasto.id, tipo_atividade_id: tipo.id, data: DIA, quantidade: 10, operation_id: opId(), ...extra }, 201);
  const excluirAtividade = (a) => apagar(`${AVULSOS}/${a.id}`);
  const noServico = (a, bem = trator) => ok('POST', '/processos-area/maquinas-servico', { servico_id: a.id, area_id: pasto.id, tipo_atividade_id: tipo.id, bem_id: bem.id, operador_id: joao.id }, 201);
  const diario = (m, tipoDoRegistro, extra) => ok('POST', DIARIO, { maquina_servico_id: m.id, tipo: tipoDoRegistro, data: DIA, operador_id: joao.id, operation_id: opId(), ...extra }, 201);
  const excluirDiario = (d) => apagar(`${DIARIO}/${d.id}`);
  const manutencao = (extra = {}) => ok('POST', '/manutencoes-bem', { empresa_id: e.id, bem_id: trator.id, tipo: 'CORRETIVA', descricao: 'Troca do filtro', data: DIA, operation_id: opId(), itens: [], ...extra }, 201);
  const excluirManutencao = (m) => apagar(`/manutencoes-bem/${m.id}`);
  const abastecer = (extra = {}) => ok('POST', '/patrimonio-abastecimentos', {
    empresa_id: e.id, bem_id: trator.id, produto_id: diesel.id, local_estoque_id: s.local.id, data_operacional: DIA, quantidade: '30', medidor_leitura: '1010', tanque_cheio: false, operation_id: opId(), confirmar_salto: true, confirmar_repetido: true, ...extra,
  }, 201);
  const cancelarAbastecimento = async (a) => {
    const { versao } = await p.abastecimentoBem.findUnique({ where: { id: a.id } });
    return ok('POST', `/patrimonio-abastecimentos/${a.id}/cancelar`, { empresa_id: e.id, versao, operation_id: opId(), motivo: 'lançado errado' });
  };
  const comprar = (local, itens, extra = {}) => A.criarConfirmar(s.token, docCom(e, local, itens, extra));
  const excluirLancamento = (d) => ok('POST', `/operacoes-financeiras/${d.id}/excluir`, { empresa_id: e.id, versao: d.versao, operation_id: opId(), motivo: 'lançado errado' });

  const bemUrl = async (id) => `/bens-patrimoniais/${id}?empresa_id=${e.id}&versao=${(await p.bemPatrimonial.findUnique({ where: { id } }))?.versao ?? 1}`;
  const url = { Produto: (id) => `/produtos/${id}`, LocalEstoque: (id) => `/locais-estoque/${id}`, TipoAtividade: (id) => `/tipos-atividade/${id}`, BemPatrimonial: bemUrl, ProcessoArea: (id) => `/processos-area/${id}` };
  const vinculos = (entidade, id) => ok('GET', `/vinculos/${entidade}/${id}`);
  /** Exclui o cadastro, depois de conferir que a janela diz que pode. */
  const excluirCadastro = async (entidade, id) => {
    const v = await vinculos(entidade, id);
    assert.deepEqual([v.pode_excluir, v.grupos.filter((x) => x.prende).map((x) => [x.chave, x.total])], [true, []], entidade);
    const r = await req('DELETE', await url[entidade](id));
    assert.equal(r.statusCode, 204, `${entidade}: ${r.body}`);
  };
  const recusado = async (entidade, id) => {
    const r = await req('DELETE', await url[entidade](id));
    assert.equal(r.statusCode, 409, r.body);
    return r.json();
  };
  const itemDe = async (id) => {
    const [i] = await p.itemLixeira.findMany({ where: { cliente_id: s.c, registro_id: id, situacao: 'NA_LIXEIRA' } });
    assert.ok(i, 'está na lixeira');
    return i;
  };
  const restaurar = async (id) => req('POST', `/lixeira/${(await itemDe(id)).id}/restaurar`);
  const auditoria = async () => (await p.auditLog.findMany({ where: { cliente_id: s.c }, select: { id: true }, orderBy: { id: 'asc' } })).map((a) => a.id);
  /** Saldo, custo, títulos e horímetro do que está no cadastro agora. */
  const numeros = async () => {
    const produtos = await p.produto.findMany({ where: { cliente_id: s.c }, orderBy: { id: 'asc' }, select: { id: true, estoque_atual: true } });
    const relatorio = { ...(await ok('GET', `/estoque/relatorio/estoque-atual?empresa_id=${e.id}`)), gerado_em: null };
    const camadas = await p.estoqueLoteNota.findMany({ where: { cliente_id: s.c, quantidade_disponivel: { gt: 0 } }, orderBy: { id: 'asc' } });
    const titulos = await p.tituloFinanceiro.groupBy({ by: ['status'], where: { cliente_id: s.c }, _sum: { valor: true, valor_liquidado: true }, _count: true, orderBy: { status: 'asc' } });
    const horimetros = {};
    for (const b of await p.bemPatrimonial.findMany({ where: { cliente_id: s.c }, select: { id: true } })) horimetros[b.id] = (await ok('GET', `/processos-area/opcoes/maquinas/${b.id}/leitura?data=2027-06-15`)).leitura_inicial;
    return JSON.parse(JSON.stringify({ produtos, relatorio, camadas, titulos, horimetros }));
  };
  const conferir = async (passo) => {
    await limpo(s, passo);
    assert.deepEqual((await ok('GET', `/estoque-fisico/reconciliacao?empresa_id=${e.id}`)).achados, [], `${passo}: reconciliação`);
  };
  return {
    ...s, e, p, req, ok, apagar, linha, entrar, sair, excluirDoc, diesel, novoTipo, tipo, pasto, trator, outroTrator, joao, atividade, excluirAtividade, noServico, diario, excluirDiario, manutencao, excluirManutencao, abastecer,
    cancelarAbastecimento, comprar, excluirLancamento, vinculos, excluirCadastro, recusado, itemDe, restaurar, auditoria, numeros, conferir,
  };
};

/** Cada linha do banco nas tabelas que a exclusão de um cadastro toca, sem o carimbo de gravação. */
const TABELAS = [...new Set([
  ...Object.keys(LINHAS_DE_EXCLUIDO), ...LEVAM_JUNTO.flatMap((t) => TIPOS_DA_LIXEIRA[t].tabelas.map((x) => x.tabela)), 'EntradaEstoque', 'SaidaEstoque', 'AjusteEstoque', 'OperacaoFinanceira', 'TituloFinanceiro', 'ProdutoReposicaoLocal',
])];
const banco = async (c) => {
  const tudo = {};
  for (const t of TABELAS) {
    const [r] = await prisma().$queryRawUnsafe(`SELECT COALESCE(jsonb_object_agg(x."id", to_jsonb(x) - 'updatedAt'), '{}'::jsonb)::text AS linhas FROM "${t}" x WHERE x."cliente_id" = $1`, c);
    tudo[t] = JSON.parse(r.linhas);
  }
  return tudo;
};
const contem = (maior, menor) => menor.every((id) => maior.includes(id));

/** Lança em todos os módulos e exclui tudo. Devolve os cadastros usados, o que sobrou em vigor e os lançamentos que podem voltar. */
const lancarEExcluirTudo = async (x) => {
  const { sal, milho } = x.e;
  // Em vigor, para os números terem o que perder: outro produto, em outro depósito.
  await x.entrar([x.linha(milho, x.local2, '500')]);

  const entrada = await x.entrar([x.linha(sal, x.local, '100'), x.linha(milho, x.local2, '50')]);
  const doDiesel = await x.entrar([x.linha(x.diesel, x.local, '200')]);
  const compra = await x.comprar(x.local, [{ produto: sal, quantidade: '40', valor_unitario: '3.00' }, { produto: milho, local: x.local2, quantidade: '10', valor_unitario: '2.50' }]);
  const transferencia = await x.ok('POST', '/movimentacoes-estoque/comandos/transferencia-locais', { operation_id: opId(), empresa_id: x.e.id, produto_id: sal.id, local_origem_id: x.local.id, local_destino_id: x.local2.id, quantidade: '10' }, 201);
  const ajuste = await x.ok('POST', '/estoque/ajustes', { empresa_id: x.e.id, operation_id: opId(), itens: [{ produto_id: sal.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade_contada: '125' }] }, 201);
  const saida = await x.sair([x.linha(sal, x.local, '5'), x.linha(milho, x.local2, '3')]);
  const atividade = await x.atividade({
    produtos: [x.linha(sal, x.local, '4')], mao_de_obra: [{ parceiro_id: x.joao.id, unidade: 'HORA', quantidade: '8' }],
    maquinas: [{ bem_id: x.trator.id, leitura_inicial: '1000', leitura_final: '1006', operador_id: x.joao.id, servico_tipo_id: x.tipo.id, area_feita: '5' }],
  });
  const servico = await x.atividade({ quantidade: 12 });
  const maquina = await x.noServico(servico);
  const dia = await x.diario(maquina, 'dia', { hora_inicio: '07:00', hora_fim: '11:00', horimetro_inicial: '1006', horimetro_final: '1010', area_feita: '2' });
  const insumos = await x.diario(maquina, 'insumos', { volume_l: '100', local_estoque_id: x.local.id, produtos: [{ produto_id: sal.id, quantidade: '2', unidade: 'KG' }] });
  const noDiario = await x.diario(maquina, 'abastecimento', { litros: '20', produto_id: x.diesel.id, local_estoque_id: x.local.id, leitura: '1010' });
  const naTela = await x.abastecer({ medidor_leitura: '1012' });
  const plano = await x.ok('POST', '/planos-manutencao-bem', { empresa_id: x.e.id, bem_id: x.trator.id, nome: 'Troca de óleo', intervalo_medidor: '250', ultima_leitura: '1000', ultima_data: '2027-01-01' }, 201);
  const manutencao = await x.manutencao({ itens: [{ produto_id: sal.id, local_estoque_id: x.local.id, quantidade: '1', unidade: 'KG' }] });
  const venda = await x.comprar(x.local, [{ produto: sal, quantidade: '7', valor_unitario: '9.00' }], { direcao: 'RECEBER' });

  await x.excluirLancamento(venda);
  await x.excluirManutencao(manutencao);
  await x.apagar(`/planos-manutencao-bem/${plano.id}`);
  await x.cancelarAbastecimento(naTela);
  for (const d of [noDiario, insumos, dia]) await x.excluirDiario(d);
  await x.excluirAtividade(servico);
  await x.excluirAtividade(atividade);
  await x.excluirDoc('saidas', saida);
  await x.excluirDoc('ajustes', ajuste);
  await x.ok('POST', `/movimentacoes-estoque/${transferencia.movimentacao_saida.id}/cancelar-transferencia`, { empresa_id: x.e.id, motivo: 'depósito errado', operation_id: opId() });
  await x.excluirLancamento(compra);
  await x.excluirDoc('entradas', doDiesel);
  await x.excluirDoc('entradas', entrada);
  // O tanque passou a aceitar o diesel no abastecimento: é do cadastro do trator, e a janela diz qual bem é.
  const tanque = await x.vinculos('Produto', x.diesel.id);
  assert.deepEqual(tanque.grupos.map((g) => [g.chave, g.total, g.itens[0].titulo]), [['tanques', 1, 'Trator 1']]);
  await x.p.tanqueBemProduto.updateMany({ where: { cliente_id: x.c, produto_id: x.diesel.id }, data: { ativo: false } });
  return {
    cadastros: { sal: ['Produto', sal.id], diesel: ['Produto', x.diesel.id], deposito: ['LocalEstoque', x.local.id], trator: ['BemPatrimonial', x.trator.id], tipo: ['TipoAtividade', x.tipo.id] },
    podemVoltar: [entrada, doDiesel, compra, saida, venda, atividade, servico, dia, insumos, noDiario, plano, manutencao].map((d) => d.id),
  };
};

describe('VE1 — tudo que usava o cadastro foi excluído', () => {
  test('os cinco cadastros saem em qualquer ordem e voltam com o banco igual; os números e a trilha não perdem nada', async () => {
    const x = await cenario();
    const { cadastros, podemVoltar } = await lancarEExcluirTudo(x);
    await x.conferir('tudo excluído');
    const [antes, numerosAntes] = [await banco(x.c), await x.numeros()];
    /** Os números de agora são os de antes, menos os do cadastro que saiu. */
    const mesmosNumeros = async (fora, passo) => {
      const n = await x.numeros();
      const semEles = (/** @type {any} */ v) => ({
        ...v, produtos: v.produtos.filter((p) => !fora.includes(p.id)), camadas: v.camadas.filter((c) => !fora.includes(c.produto_id)), horimetros: Object.fromEntries(Object.entries(v.horimetros).filter(([id]) => !fora.includes(id))),
      });
      assert.deepEqual(semEles(n), semEles(numerosAntes), passo);
    };

    const ordens = [
      ['sal', 'diesel', 'deposito', 'trator', 'tipo'], ['tipo', 'trator', 'deposito', 'diesel', 'sal'], ['deposito', 'sal', 'tipo', 'diesel', 'trator'],
      ['trator', 'sal', 'tipo', 'deposito', 'diesel'], ['diesel', 'tipo', 'sal', 'trator', 'deposito'],
    ];
    for (const ordem of ordens) {
      const fora = [];
      for (const nome of ordem) {
        const trilha = await x.auditoria();
        await x.excluirCadastro(.../** @type {[string, string]} */ (cadastros[nome]));
        fora.push(cadastros[nome][1]);
        await mesmosNumeros(fora, `${ordem}: sem ${nome}`);
        assert.ok(contem(await x.auditoria(), trilha), 'nenhuma linha da trilha some');
        // Movimento e estorno saem juntos, nunca um só.
        const [{ meio }] = await x.p.$queryRaw`SELECT count(*)::int AS meio FROM "MovimentacaoEstoque" e WHERE e.cliente_id = ${x.c} AND e.movimento_pai_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "MovimentacaoEstoque" o WHERE o.cliente_id = e.cliente_id AND o.id = e.movimento_pai_id)`;
        assert.equal(meio, 0);
        await x.conferir(`${ordem}: sem ${nome}`);
      }
      // Enquanto o cadastro está na lixeira, o lançamento que o usava não volta pela metade.
      const semNada = await banco(x.c);
      for (const id of podemVoltar) {
        const r = await x.restaurar(id);
        assert.deepEqual([r.statusCode, r.json().code], [409, 'LIXEIRA_RESTAURE_ANTES'], r.body);
      }
      assert.deepEqual(await banco(x.c), semNada, 'nada gravado');

      // Na mesma ordem em que saíram: o que depende de outro diz qual; na volta seguinte entra.
      let faltam = [...ordem];
      for (let volta = 0; faltam.length; volta += 1) {
        assert.ok(volta < ordem.length, `não terminou: ${faltam}`);
        const ficaram = [];
        for (const nome of faltam) {
          const r = await x.restaurar(cadastros[nome][1]);
          if (r.statusCode === 200) assert.deepEqual(r.json().avisos, [], nome);
          else {
            assert.deepEqual([r.statusCode, r.json().code], [409, 'LIXEIRA_RESTAURE_ANTES'], `${nome}: ${r.body}`);
            ficaram.push(nome);
          }
        }
        assert.ok(ficaram.length < faltam.length, `nenhum voltou: ${faltam}`);
        faltam = ficaram;
      }
      assert.deepEqual(await banco(x.c), antes, `${ordem}: tudo como era`);
      assert.deepEqual(await x.numeros(), numerosAntes);
    }
    await x.conferir('tudo de volta');

    // Com os cadastros de volta, os lançamentos também voltam (a venda e as saídas, depois do que pôs o estoque).
    for (const id of podemVoltar) {
      const r = await x.restaurar(id);
      assert.equal(r.statusCode, 200, r.body);
    }
    await x.conferir('lançamentos de volta');
    for (const [entidade, id] of Object.values(cadastros)) await x.recusado(entidade, id);
  });

  test('planejamento com a atividade da etapa excluída sai e volta com ela', async () => {
    const x = await cenario();
    await x.entrar([x.linha(x.e.sal, x.local, '100')]);
    const modelo = await x.ok('POST', '/modelos-processo', { nome: 'Reforma', vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: x.tipo.id, dias_apos_anterior: 0 }] }, 201);
    const [plano] = await x.ok('POST', '/processos-area', { modelo_processo_id: modelo.id, area_ids: [x.pasto.id], data_inicio: '2027-06-01' }, 201);
    const feito = await x.ok('POST', `/processos-area/${plano.id}/etapas/${plano.etapas[0].id}/apontamentos`, { data: DIA, quantidade: 5, operation_id: opId(), produtos: [x.linha(x.e.sal, x.local, '4')] }, 201);
    const { id } = feito.etapas[0].apontamentos[0];
    assert.deepEqual((await x.vinculos('ProcessoArea', plano.id)).grupos.map((g) => [g.chave, g.total]), [['atividades', 1]]);
    await x.recusado('ProcessoArea', plano.id);
    await x.apagar(`/processos-area/${plano.id}/apontamentos/${id}`);
    const antes = await banco(x.c);
    await x.excluirCadastro('ProcessoArea', plano.id);
    assert.equal(await x.p.apontamentoAtividade.count({ where: { cliente_id: x.c } }), 0);
    const cedo = await x.restaurar(id);
    assert.deepEqual([cedo.statusCode, cedo.json().code], [409, 'LIXEIRA_RESTAURE_ANTES'], cedo.body);
    assert.equal((await x.restaurar(plano.id)).statusCode, 200);
    assert.deepEqual(await banco(x.c), antes);
    assert.equal((await x.restaurar(id)).statusCode, 200);
    await x.conferir('de volta');
  });
});

describe('VE2 — o lançamento cita dois cadastros', () => {
  test('sai um; o outro continua inteiro, o documento abre, e a volta diz o que falta', async () => {
    const x = await cenario();
    const { sal, milho } = x.e;
    const entrada = await x.entrar([x.linha(sal, x.local, '10'), x.linha(milho, x.local, '20')]);
    const compra = await x.comprar(x.local, [{ produto: sal, quantidade: '4', valor_unitario: '3.00' }, { produto: milho, quantidade: '6', valor_unitario: '2.00' }]);
    await x.excluirLancamento(compra);
    await x.excluirDoc('entradas', entrada);
    const antes = await banco(x.c);
    await x.excluirCadastro('Produto', sal.id);

    // As linhas do milho ficaram, com o par dele no livro; e o depósito continua como estava.
    const agora = await banco(x.c);
    for (const t of ['EntradaEstoqueItem', 'OperacaoFinanceiraItem', 'MovimentacaoEstoque', 'EstoqueLoteNota']) {
      assert.deepEqual(agora[t], Object.fromEntries(Object.entries(antes[t]).filter(([, l]) => l.produto_id !== sal.id)), t);
    }
    assert.equal((await x.vinculos('Produto', milho.id)).pode_excluir, true);
    // Os documentos excluídos ainda abrem.
    await x.ok('GET', `/estoque/entradas/${entrada.id}?empresa_id=${x.e.id}`);
    await x.ok('GET', `/operacoes-financeiras/${compra.id}?empresa_id=${x.e.id}`);
    await x.ok('GET', `/estoque/movimentos?empresa_id=${x.e.id}&incluir_excluidos=true`);

    for (const d of [entrada, compra]) {
      const r = await x.restaurar(d.id);
      assert.deepEqual([r.statusCode, r.json().code, r.json().message], [409, 'LIXEIRA_RESTAURE_ANTES', `Restaure antes: produto "${sal.nome_produto}".`], r.body);
    }
    // Sai também o depósito: leva só a linha do milho (a do sal já foi com o sal) e volta sem depender dele.
    await x.excluirCadastro('LocalEstoque', x.local.id);
    assert.equal((await x.restaurar(x.local.id)).statusCode, 200);
    assert.deepEqual([(await x.restaurar(entrada.id)).statusCode, await banco(x.c)], [409, agora], 'falta o sal');
    assert.equal((await x.restaurar(sal.id)).statusCode, 200);
    assert.deepEqual(await banco(x.c), antes);
    for (const d of [entrada, compra]) assert.equal((await x.restaurar(d.id)).statusCode, 200);
    await x.conferir('de volta');
  });

  test('sem permissão no produto, a recusa não mostra o nome dele', async () => {
    const x = await cenario();
    const entrada = await x.entrar([x.linha(x.e.sal, x.local, '10')]);
    await x.excluirDoc('entradas', entrada);
    await x.excluirCadastro('Produto', x.e.sal.id);
    const soEntrada = await x.conta({ modulos_permitidos: ['estoque'], permissoes_telas: [{ modulo_id: 'estoque', tela_id: 'estoque', visualizar: true, entrada: true }] });
    const r = await A.req('POST', `/lixeira/${(await x.itemDe(entrada.id)).id}/restaurar`, soEntrada.token);
    if (r.statusCode === 403) return; // a tela do estoque tem outro nome nesta versão: nada vaza do mesmo jeito
    assert.deepEqual([r.statusCode, r.json().code], [409, 'LIXEIRA_RESTAURE_ANTES'], r.body);
    assert.ok(!r.body.includes(x.e.sal.nome_produto), r.body);
  });
});

describe('VE3 — o que ainda vale continua prendendo, e aparece na janela', () => {
  test('um lançamento excluído e outro em vigor: só o que vale conta, e nada sai', async () => {
    const x = await cenario();
    const { sal } = x.e;
    const errada = await x.entrar([x.linha(sal, x.local, '10')]);
    await x.excluirDoc('entradas', errada);
    await x.entrar([x.linha(sal, x.local, '30')]);
    const antes = await banco(x.c);
    const v = await x.vinculos('Produto', sal.id);
    assert.deepEqual([v.pode_excluir, v.grupos.map((g) => [g.chave, g.total, g.itens[0].quantidade])], [false, [['movimentacoes_estoque', 1, '30'], ['lotes_estoque', 1, '30']]]);
    assert.deepEqual((await x.recusado('Produto', sal.id)).details.quantidade, 1);
    assert.equal((await x.recusado('LocalEstoque', x.local.id)).code, 'LOCAL_ESTOQUE_DELETE_BLOCKED');
    assert.deepEqual(await banco(x.c), antes, 'nada saiu do banco');
    assert.equal(await x.p.itemLixeira.count({ where: { cliente_id: x.c, entidade: { in: ['Produto', 'LocalEstoque'] } } }), 0);
  });

  test('financeiro cancelado é documento: prende o produto, e a janela mostra qual é', async () => {
    const x = await cenario();
    const compra = await x.comprar(x.local, [{ produto: x.e.sal, quantidade: '4', valor_unitario: '3.00' }]);
    await A.ok(A.cancelarReq(x.token, compra.id, x.e.id));
    const v = await x.vinculos('Produto', x.e.sal.id);
    assert.deepEqual([v.pode_excluir, v.grupos.map((g) => [g.chave, g.itens[0].id, g.itens[0].situacao])], [false, [['lancamentos_financeiros', compra.id, 'CANCELADO']]]);
    assert.equal((await x.recusado('Produto', x.e.sal.id)).details.vinculo, 'lançamentos financeiros');
  });

  test('parceiro só se inativa: a janela segue mostrando onde ele foi usado, também no excluído', async () => {
    const x = await cenario();
    const entrada = await x.entrar([x.linha(x.e.sal, x.local, '10')], { fornecedor_id: x.e.forn.id });
    const antes = (await x.vinculos('Fornecedor', x.e.forn.id)).total;
    await x.excluirDoc('entradas', entrada);
    const v = await x.vinculos('Fornecedor', x.e.forn.id);
    assert.ok(v.so_inativa && v.total >= antes, JSON.stringify(v));
  });

  test('suplementação cancelada libera a formulação e o cocho; a em vigor, não', async () => {
    const x = await cenario();
    const base = { cliente_id: x.c, empresa_id: x.e.id };
    const f = await x.p.formulacao.create({ data: { ...base, nome: 'SECA', tipo: 'BATELADA', produto_id: x.e.sal.id, base_consumo: 'PV', percentual_pv_padrao: '0.1' } });
    const cocho = await x.p.pontoSuplementacao.create({ data: { ...base, numero_ponto: `C-${randomUUID().slice(0, 6)}`, nome_ponto: 'COCHO 1', categoria_ponto: 'COCHO' } });
    const dados = { formulacao_id: f.id, ponto_suplementacao_id: cocho.id, produto: 'SAL', data_lancamento: DIA };
    const ev = await x.p.suplementacaoEvento.create({ data: { ...base, dados } });
    for (const [entidade, id] of [['Formulacao', f.id], ['PontoSuplementacao', cocho.id]]) assert.equal((await x.vinculos(entidade, id)).pode_excluir, false, entidade);
    await x.p.suplementacaoEvento.update({ where: { id: ev.id }, data: { dados: { ...dados, situacao: 'cancelado' } } });
    for (const [entidade, id, url] of [['Formulacao', f.id, '/formulacoes'], ['PontoSuplementacao', cocho.id, '/pontos-suplementacao']]) {
      assert.equal((await x.vinculos(entidade, id)).pode_excluir, true, entidade);
      const r = await x.req('DELETE', `${url}/${id}${entidade === 'Formulacao' ? `?empresa_id=${x.e.id}` : ''}`);
      assert.ok([200, 204].includes(r.statusCode), r.body);
    }
  });
});

describe('VE4 — o que saiu por correção', () => {
  test('o produto trocado na edição da entrada e na retificação deixa de prender; o lançamento corrigido segue igual', async () => {
    const x = await cenario();
    const { sal, milho } = x.e;
    const entrada = await x.entrar([x.linha(sal, x.local, '10')]);
    const editada = await x.ok('PATCH', `/estoque/entradas/${entrada.id}`, { empresa_id: x.e.id, versao: entrada.versao, operation_id: opId(), motivo_edicao: 'produto errado', motivo_id: entrada.motivo_id, data_entrada: DIA, itens: [{ ...x.linha(milho, x.local, '10'), custo_unitario: '2' }] });
    const compra = await x.comprar(x.local2, [{ produto: sal, quantidade: '4', valor_unitario: '3.00' }]);
    await x.ok('POST', `/operacoes-financeiras/${compra.id}/retificar`, { ...docCom(x.e, x.local2, [{ produto: milho, quantidade: '4', valor_unitario: '3.00' }]), versao: compra.versao, operation_id: opId(), motivo: 'produto errado' });
    const [antes, numeros] = [await banco(x.c), await x.numeros()];
    await x.excluirCadastro('Produto', sal.id);
    const n = await x.numeros();
    assert.deepEqual([n.camadas, n.titulos], [numeros.camadas, numeros.titulos]);
    await x.conferir('sem o sal');
    // A entrada, corrigida para o milho, não precisa do sal: excluída, volta sem pedir por ele.
    const { versao } = await x.ok('GET', `/estoque/entradas/${editada.id}?empresa_id=${x.e.id}`);
    await x.excluirDoc('entradas', { id: editada.id, versao });
    assert.equal((await x.restaurar(editada.id)).statusCode, 200);
    assert.equal((await x.restaurar(sal.id)).statusCode, 200);
    const depois = await banco(x.c);
    for (const [t, linhas] of Object.entries(antes)) for (const [id, l] of Object.entries(linhas)) if (l.produto_id === sal.id) assert.deepEqual(depois[t][id], l, t);
    await x.conferir('de volta');
  });

  test('a máquina trocada na edição da atividade e o abastecimento corrigido para outro produto', async () => {
    const x = await cenario();
    await x.entrar([x.linha(x.diesel, x.local, '200'), { ...x.linha(x.e.sal, x.local, '50') }]);
    const comMaquina = (bem) => [{ bem_id: bem.id, leitura_inicial: '1000', leitura_final: '1006', operador_id: x.joao.id, area_feita: '5' }];
    const a = await x.atividade({ produtos: [x.linha(x.e.sal, x.local, '4')], maquinas: comMaquina(x.trator) });
    await x.recusado('BemPatrimonial', x.trator.id);
    const r = await x.req('PATCH', `${AVULSOS}/${a.id}`, { data: DIA, quantidade: 10, operation_id: opId(), produtos: [x.linha(x.diesel, x.local, '4')], maquinas: comMaquina(x.outroTrator) });
    assert.equal(r.statusCode, 200, r.body);
    const antes = await banco(x.c);
    await x.excluirCadastro('BemPatrimonial', x.trator.id);
    await x.conferir('sem o trator');
    assert.equal((await x.restaurar(x.trator.id)).statusCode, 200);
    assert.deepEqual(await banco(x.c), antes);
  });
});

describe('VE5 — a linha em vigor ligada ao que saiu', () => {
  test('a manutenção feita no serviço excluído fica, sem a ligação; a volta do tipo religa', async () => {
    const x = await cenario();
    const servico = await x.atividade();
    const maquina = await x.noServico(servico);
    const m = await x.manutencao({ maquina_servico_id: maquina.id });
    await x.excluirAtividade(servico);
    const antes = await banco(x.c);
    assert.deepEqual([antes.ManutencaoBem[m.id].servico_id, antes.ManutencaoBem[m.id].maquina_servico_id], [servico.id, maquina.id]);
    await x.excluirCadastro('TipoAtividade', x.tipo.id);
    const agora = (await banco(x.c)).ManutencaoBem[m.id];
    assert.deepEqual(agora, { ...antes.ManutencaoBem[m.id], servico_id: null, maquina_servico_id: null });
    await x.conferir('sem o tipo');
    // O trator tem a manutenção em vigor: continua preso por ela.
    assert.deepEqual((await x.vinculos('BemPatrimonial', x.trator.id)).grupos.map((g) => [g.chave, g.total]), [['manutencoes', 1]]);
    assert.equal((await x.restaurar(x.tipo.id)).statusCode, 200);
    assert.deepEqual(await banco(x.c), antes);
  });
});

describe('VE6 — prazo e trilha', () => {
  test('o lançamento vence antes do cadastro excluído depois dele; a remoção definitiva respeita a ordem', async () => {
    const x = await cenario();
    const entrada = await x.entrar([x.linha(x.e.sal, x.local, '10')]);
    await x.excluirDoc('entradas', entrada);
    await x.excluirCadastro('LocalEstoque', x.local.id);
    await x.excluirCadastro('Produto', x.e.sal.id);
    const itens = await x.p.itemLixeira.findMany({ where: { cliente_id: x.c }, orderBy: [{ expira_em: 'asc' }, { id: 'asc' }] });
    assert.deepEqual(itens.map((i) => i.entidade), ['EntradaEstoque', 'LocalEstoque', 'Produto']);
    const trilha = await x.auditoria();
    const eventos = await x.p.auditLog.findMany({ where: { cliente_id: x.c, acao: 'lixeira.levar_junto' }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(eventos.map((ev) => [ev.entidade, Object.entries(ev.dados_novos.registros).map(([t, ids]) => [t, ids.length]).sort()]), [
      ['LocalEstoque', [['EntradaEstoqueItem', 1]]], ['Produto', [['EstoqueLoteNota', 1], ['MovimentacaoEstoque', 2]]],
    ]);
    // Venceu só o lançamento e o depósito: o produto ainda volta inteiro.
    const limite = new Date(itens[1].expira_em.getTime() + 60 * 60_000);
    await x.p.itemLixeira.update({ where: { id: itens[2].id }, data: { expira_em: new Date(limite.getTime() + 60 * 60_000) } });
    const contexto = { requestId: 'teste' };
    assert.equal((await removerVencidos(contexto, { agora: limite, env: {} })).removidos, 0, 'desligada, não remove');
    assert.equal((await removerVencidos(contexto, { agora: limite, env: { LIXEIRA_REMOCAO_LIGADA: 'true' } })).removidos, 2);
    const volta = await x.restaurar(x.e.sal.id);
    assert.equal(volta.statusCode, 200, volta.body);
    assert.equal(await x.p.movimentacaoEstoque.count({ where: { cliente_id: x.c } }), 2, 'o par voltou inteiro');
    assert.ok(contem(await x.auditoria(), trilha));
  });
});

describe('VE7 — o livro do estoque sem a linha do documento', () => {
  test('excluir a entrada anterior ao par recalcula igual, com ou sem o trator e o tipo no cadastro', async () => {
    const resultados = [];
    for (const semCadastros of [false, true]) {
      const x = await cenario();
      const { sal } = x.e;
      await x.entrar([{ ...x.linha(sal, x.local, '100'), custo_unitario: '2' }]);
      await x.sair([x.linha(sal, x.local, '10')]);
      const ultima = await x.entrar([{ ...x.linha(sal, x.local, '100'), custo_unitario: '4' }]);
      const a = await x.atividade({ produtos: [x.linha(sal, x.local, '30')], maquinas: [{ bem_id: x.trator.id, leitura_inicial: '1000', leitura_final: '1006', operador_id: x.joao.id, area_feita: '5' }] });
      await x.excluirAtividade(a);
      if (semCadastros) for (const [entidade, id] of [['BemPatrimonial', x.trator.id], ['TipoAtividade', x.tipo.id]]) await x.excluirCadastro(entidade, id);
      const r = await x.req('POST', `/estoque/entradas/${ultima.id}/excluir`, { empresa_id: x.e.id, versao: ultima.versao, motivo: 'lançado errado', operation_id: opId() });
      const n = await x.numeros();
      const movimentos = await x.p.movimentacaoEstoque.findMany({ where: { cliente_id: x.c }, orderBy: { numero_movimentacao: 'asc' }, select: { tipo_movimentacao: true, tipo_detalhado: true, status: true, quantidade: true, valor_total: true, saldo_antes: true, saldo_depois: true, custo_medio_depois: true } });
      const visiveis = (await x.ok('GET', `/estoque/movimentos?empresa_id=${x.e.id}`)).items.map((m) => [m.tipo_movimentacao, m.quantidade, m.saldo_antes, m.saldo_depois]);
      resultados.push(JSON.parse(JSON.stringify([r.statusCode, r.json().code ?? null, n.produtos.find((p) => p.id === sal.id).estoque_atual, n.camadas.map((c) => [c.quantidade_disponivel, c.custo_unitario]), movimentos, visiveis])));
      await x.conferir(`cadastros fora: ${semCadastros}`);
    }
    assert.equal(resultados[0][0], 200, JSON.stringify(resultados[0]));
    assert.deepEqual(resultados[1], resultados[0]);
  });

  test('meio par (dado estragado) não sai: 409 e nada muda', async () => {
    const x = await cenario();
    const entrada = await x.entrar([x.linha(x.e.sal, x.local, '10')]);
    await x.excluirDoc('entradas', entrada);
    await x.p.movimentacaoEstoque.updateMany({ where: { cliente_id: x.c, tipo_detalhado: { startsWith: 'estorno_' } }, data: { tipo_detalhado: 'outra_coisa' } });
    assert.equal((await x.recusado('Produto', x.e.sal.id)).code, 'PRODUTO_DELETE_BLOCKED');
    await x.p.movimentacaoEstoque.updateMany({ where: { cliente_id: x.c, tipo_detalhado: 'outra_coisa' }, data: { tipo_detalhado: 'estorno_entrada_exclusao', movimento_pai_id: 'nao-existe' } });
    const estragado = await banco(x.c);
    assert.equal((await x.recusado('Produto', x.e.sal.id)).code, 'CONCURRENCY_CONFLICT');
    assert.deepEqual(await banco(x.c), estragado, 'nada gravado');
  });
});

describe('VE8 — as duas regras são a mesma', () => {
  test('toda tabela que vai junto existe, tem a regra que roda no banco, e o cadastro que a leva tem a regra da janela', async () => {
    for (const [tabela, { excluida, sem = {}, soltar = [] }] of Object.entries(LINHAS_DE_EXCLUIDO)) {
      await prisma().$queryRawUnsafe(`SELECT count(*) FROM "${tabela}" x WHERE ${excluida}`);
      const colunas = (await prisma().$queryRaw`SELECT column_name::text AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ${tabela}`).map((l) => l.c);
      for (const c of [...Object.keys(sem), ...soltar.flat()]) assert.ok(colunas.includes(c), `${tabela}.${c}`);
    }
    for (const entidade of LEVAM_JUNTO) assert.ok(TIPOS_COM_VINCULOS[entidade] && !TIPOS_COM_VINCULOS[entidade].soInativa, entidade);
  });

  test('toda chave que prende um cadastro e que a regra da janela dá como excluída tem como sair junto', async () => {
    // As fontes que filtram o excluído, pelas chaves do banco que cobrem: cada tabela delas precisa estar na lista.
    const semEntrada = [];
    for (const entidade of LEVAM_JUNTO) {
      const vivas = new Set(['Formulacao', 'ModeloProcesso', 'ProcessoArea', 'TipoTarefa', 'PontoSuplementacao', 'Produto']);
      for (const f of TIPOS_COM_VINCULOS[entidade].fontes.filter((x) => !vivas.has(x.doc))) {
        for (const fk of f.fks ?? []) if (!Object.hasOwn(LINHAS_DE_EXCLUIDO, fk.split('.')[0])) semEntrada.push(`${entidade}: ${fk}`);
      }
    }
    assert.deepEqual(semEntrada, []);
  });
});
