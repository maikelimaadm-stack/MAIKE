/** D-PROD-738 — montar um relatório pelos toques da tela: cada escolha deixa um documento que o servidor aceita. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { campoSeSoma } from '@/domain/makRelatorios/somas';
import { agruparPor, camposDeColuna, comDataEscrita, contasDa, contasQueSaem, daParaComparar, escolherDados, gruposVistos, incluirColuna, indicadoresQueCabem, mostrarTotal, moverColuna, mudarPeriodo, opcoesDeOrdem, periodoDo, periodoDoTipo, QUANTOS, tirarColuna, totalDo, trocarConta, verColuna } from '@/domain/makRelatorios/editor';
import { comData, mesmoDocumento } from '@/domain/makStudio/documento';
import { PRONTOS, documentoPronto, prontosQueServem } from '@/domain/makRelatorios/prontos';
import { linhasDosRelatorios } from '@/domain/makRelatorios/lista';
import { avisosDoIndicador, celulaNaTela, colunasNaTela, indicadorNaTela, notasDoRelatorio, sentidoDaVariacao, valorNaTela } from '@/domain/makRelatorios/valores';
import { exportCadastroCsv } from '@/components/cadastro/base1/cadastroExportCsv';
import { nomeDaOpcao } from '@/domain/makAutomacoes/palavras';
import { OPCOES_COM_NOME, nomeDaOpcao as nomeNoServidor } from '../../compartilhado/plataforma/opcoes.js';
import { aplicarNoRelatorio, conferirRelatorio, montarRelatorio, relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';

const existe = /** @type {any} */ (EXISTE);
const fazer = (doc, alteracoes) => { const r = /** @type {any} */ (aplicarNoRelatorio(doc, alteracoes)); if (!r.ok) throw new Error(JSON.stringify(r)); return r.definicao; };
const problemas = (doc) => conferirRelatorio(doc, { existe }).problemas.map((p) => p.mensagem);
const de = (fonte) => { const v = relatorioVazio('Teste'); return fazer(v, escolherDados(v, existe, fonte)); };
const porMaquina = () => { const d = de('patrimonio.abastecimentos'); return fazer(d, agruparPor(d, existe, [{ campo: 'bem' }])); };
const conta = (d, id, c) => fazer(d, trocarConta(d, existe, id, c));

describe('escolher os dados', () => {
  it('toda lista de dados começa com um relatório que abre', () => {
    for (const fonte of Object.keys(existe.fontes)) expect([fonte, problemas(de(fonte))]).toEqual([fonte, []]);
  });
  it('campo criado com nome comprido: a coluna ganha um id que cabe, e continua olhando o campo inteiro (D-PROD-773)', () => {
    const [escolha, data, numero, outro] = ['c_classificacao_da_madeira_para_transpor_nome', 'c_data_em_que_a_carga_saiu_da_propriedade_x', 'c_quantidade_de_madeira_pesada_na_balanc_x', 'c_quantidade_de_madeira_pesada_na_balanc_y'];
    const nome = 'Quantidade de madeira pesada na balança da propriedade antes de sair';
    const com = { ...existe, fontes: { 'studio.longo': { nome: 'Longo', modulo: 'studio', natureza: 'fato', data, registro: null, chave: ['registro'], campos: [{ id: escolha, nome: 'Classificação', tipo: 'texto' }, { id: data, nome: 'Saída', tipo: 'data' }, { id: numero, nome, tipo: 'decimal' }, { id: outro, nome: `${nome} 2`, tipo: 'decimal' }] } } };
    const limpo = (d) => conferirRelatorio(d, { existe: com }).problemas.map((x) => x.mensagem);
    const d = fazer(relatorioVazio('Teste'), escolherDados(relatorioVazio('Teste'), com, 'studio.longo'));
    expect(limpo(d)).toEqual([]);
    expect(d.colunas.map((c) => c.campo)).toEqual(expect.arrayContaining([escolha, numero, outro]));
    expect(new Set(d.colunas.map((c) => c.id)).size).toBe(d.colunas.length);
    for (const g of [{ campo: escolha }, { campo: data, por: 'mes' }]) {
      const junto = fazer(d, agruparPor(d, com, [g]));
      expect(limpo(junto)).toEqual([]);
      expect(limpo(fazer(junto, agruparPor(junto, com, [])))).toEqual([]);
    }
  });
  it('agrupar por qualquer campo que a tela oferece também abre, e voltar ao registro também', () => {
    for (const fonte of Object.keys(existe.fontes)) {
      const d = de(fonte);
      for (const c of existe.fontes[fonte].campos.filter((x) => !x.cadastro && x.tipo !== 'decimal' && x.tipo !== 'instante')) {
        const g = fazer(d, agruparPor(d, existe, [{ campo: c.id, ...(c.tipo === 'data' ? { por: 'mes' } : {}) }]));
        expect([fonte, c.id, problemas(g)]).toEqual([fonte, c.id, []]);
        expect(problemas(fazer(g, agruparPor(g, existe, [])))).toEqual([]);
      }
    }
  });
});

describe('as colunas', () => {
  it('a unidade entra e sai do agrupamento sozinha, sem aparecer para a pessoa', () => {
    const d = porMaquina();
    expect(d.grupos).toEqual([{ campo: 'bem' }, { campo: 'unidade' }]);
    expect(gruposVistos(d, existe)).toEqual([{ campo: 'bem' }]);
    expect(opcoesDeOrdem(d, existe).map((o) => o.label)).not.toContain('Unidade');
    const s = fazer(d, tirarColuna(d, existe, 'total_quantidade').alteracoes);
    expect([s.grupos, problemas(s)]).toEqual([[{ campo: 'bem' }], []]);
  });
  it('parte do total, acumulado, antes e variação saem da soma; sem ela, ela entra; sem comparação, a comparação entra', () => {
    let d = porMaquina();
    const antes = d.colunas.length;
    d = fazer(d, incluirColuna(d, existe, 'custo'));
    const nova = d.colunas.at(-1).id;
    for (const c of ['percentual', 'acumulado', 'anterior', 'variacao']) {
      const x = conta(d, nova, c);
      expect([c, x.colunas.length, x.colunas.at(-1)[c], problemas(x)]).toEqual([c, antes + 1, 'total_custo', []]);
      expect(verColuna(x, existe, x.colunas.at(-1))).toMatchObject({ campo: 'Custo', conta: c, editavel: true });
      expect(x.comparar).toBe(c === 'anterior' || c === 'variacao' ? 'periodo_anterior' : null);
    }
    const so = fazer(d, [{ op: 'definir_colunas', colunas: [{ id: 'x', conta: 'soma', campo: 'custo' }] }]);
    const parte = conta(so, 'x', 'percentual');
    expect([parte.colunas.map((c) => Object.keys(c)[1]), problemas(parte)]).toEqual([['nome', 'percentual'], []]);
  });
  it('tirar a soma leva junto o que sai dela e diz o quê; tirar a comparação leva o antes e a variação', () => {
    const d = documentoPronto('combustivel');
    const r = tirarColuna(d, existe, 'total_custo');
    expect(r.juntas).toEqual(['Custo (% do total)', 'Custo (antes)', 'Custo (variação %)']);
    expect(problemas(fazer(d, r.alteracoes))).toEqual([]);
    const s = fazer(d, mudarPeriodo(d, d.periodo, null));
    expect([s.colunas.map((c) => c.id), problemas(s)]).toEqual([['total_quantidade', 'total_custo', 'parte'], []]);
  });
  it('toda conta oferecida para toda coluna é aceita', () => {
    for (const p of PRONTOS) {
      const d = documentoPronto(p.id);
      for (const c of d.colunas) for (const x of contasDa(d, existe, c)) expect([p.id, c.id, x, problemas(conta(d, c.id, x))]).toEqual([p.id, c.id, x, []]);
      for (const c of [...camposDeColuna(d, existe).map((o) => o.value), ...(d.grupos.length ? [QUANTOS] : [])]) expect([p.id, c, problemas(fazer(d, incluirColuna(d, existe, c)))]).toEqual([p.id, c, []]);
    }
  });
  it('mudar de lugar nunca põe a parte antes da soma; agrupar por data tira a comparação', () => {
    const d = documentoPronto('combustivel');
    expect(moverColuna(d, 'parte', 0)).toEqual([]);
    expect(fazer(d, moverColuna(d, 'mudou', 2)).colunas.map((c) => c.id)).toEqual(['total_quantidade', 'total_custo', 'mudou', 'parte', 'antes']);
    const g = fazer(d, agruparPor(d, existe, [{ campo: 'data', por: 'mes' }]));
    expect([g.comparar, daParaComparar(g, existe), problemas(g)]).toEqual([null, false, []]);
  });
});

describe('as listas do financeiro e das atividades (D-PROD-855)', () => {
  const doCampo = (/** @type {any} */ d) => d.colunas.map((/** @type {any} */ c) => c.campo ?? c.id);
  it('a lista abre com a data dela e o valor; o preço de cada um fica para depois', () => {
    const itens = de('financeiro.itens');
    expect(doCampo(itens)).toEqual(['emissao', 'direcao', 'item', 'parceiro', 'quantidade', 'valor']);
    expect(itens.ordenar).toEqual([{ coluna: 'emissao', sentido: 'decresce' }]);
    expect(doCampo(de('atividades.maquinas'))).toEqual(['data', 'atividade', 'pasto', 'centro_custo', 'trabalho', 'custo']);
  });
  it('o preço entra pela média ponderada, com a unidade separada, e a pessoa pode trocar a conta', () => {
    const base = { ...de('financeiro.itens'), se: { campo: 'direcao', op: 'igual', valor: 'COMPRA' }, ordenar: [], colunas: [{ id: 'quantos', conta: 'contagem' }], grupos: [{ campo: 'item' }] };
    const d = fazer(base, incluirColuna(base, existe, 'valor_unitario'));
    expect(problemas({ ...d, grupos: [{ campo: 'item' }] })).toEqual([expect.stringContaining('agrupe também por "Unidade"')]);
    expect(problemas(d)).toEqual([]);
    const preco = d.colunas.at(-1);
    expect([preco.conta, preco.peso]).toEqual(['media_ponderada', 'quantidade']);
    expect(d.grupos).toEqual([{ campo: 'item' }, { campo: 'unidade' }]);
    expect(verColuna(d, existe, preco).editavel).toBe(true);
    expect(contasDa(d, existe, preco)).toContain('media_ponderada');
    expect(contasDa(d, existe, preco)).not.toContain('media');
    const maior = fazer(d, trocarConta(d, existe, preco.id, 'maximo'));
    expect(maior.colunas.at(-1)).not.toHaveProperty('peso');
    expect(fazer(maior, trocarConta(maior, existe, preco.id, 'media_ponderada')).colunas.at(-1).peso).toBe('quantidade');
  });
  it('hora e diária aparecem por extenso', () => {
    const c = /** @type {any} */ ({ id: 'q', nome: 'Q', tipo: 'decimal', casas: 4, unidade_de: 'unidade' });
    expect([valorNaTela(c, '8.0000', 'HORA'), valorNaTela(c, '2', 'DIARIA')]).toEqual(['8 h', '2 diária(s)']);
  });
});

describe('os prontos e a lista', () => {
  it('todos abrem com o que o servidor diz que existe; sem ver o financeiro, os dele somem', () => {
    expect(prontosQueServem(existe).length).toBe(PRONTOS.length);
    const sem = { ...existe, fontes: Object.fromEntries(Object.entries(existe.fontes).filter(([id]) => !id.startsWith('financeiro'))) };
    expect(prontosQueServem(sem).map((p) => p.id)).toEqual(PRONTOS.map((p) => p.id).filter((id) => !['contas-da-semana', 'gastos-por-fornecedor', 'gastos-por-natureza', 'centro-de-custo-por-mes'].includes(id)));
  });
  it('uma linha por relatório, com quem abre', () => {
    const c = { nome: 'x', abre: true };
    const linhas = linhasDosRelatorios({
      meus: [{ id: '1', ...c, nome: 'Meu' }], publicados: [{ id: 'a', ambiente: 'real', ...c, nome: 'Publicado' }, { id: 'b', ambiente: 'teste', ...c, nome: 'Testando' }, { id: 'e', ambiente: 'real', ...c, nome: 'De outro' }],
      montados: [{ id: 'a', situacao: 'publicado', versao_real: 1, ...c, nome: 'Rascunho novo' }, { id: 'b', situacao: 'publicado', versao_real: null, ...c, nome: 'Testando' }, { id: 'c', situacao: 'rascunho', versao_real: null, abre: false, motivo: 'falta', nome: 'Ideia' }, { id: 'd', situacao: 'desativado', versao_real: 1, ...c, nome: 'Velho' }],
    });
    expect(linhas.map((l) => [l.id, l.nome, l.situacao])).toEqual([['d:e', 'De outro', 'todos'], ['d:c', 'Ideia', 'rascunho'], ['g:1', 'Meu', 'so_eu'], ['d:a', 'Publicado', 'todos'], ['d:b', 'Testando', 'teste'], ['d:d', 'Velho', 'fora']]);
  });
});

describe('os valores', () => {
  it('na tela: dinheiro, unidade ao lado, porcentagem com sinal só na variação, vazio com o motivo', () => {
    const d = documentoPronto('combustivel');
    const l = (bem, quantidade, custo) => ({ bem, unidade: 'L', quantidade, custo });
    const r = montarRelatorio(d, { linhas: [l('Trator', '1240.0000', '7564.00'), l('Caminhão', '980.5', '5978')], anteriores: [l('Trator', '1100', '6750')] }, { existe, hoje: '2026-12-22' });
    const colunas = colunasNaTela(r.colunas);
    expect(colunas.map((c) => c.nome)).toEqual(['Máquina ou veículo', 'Quantidade', 'Custo', 'Custo (% do total)', 'Custo (antes)', 'Custo (variação %)']);
    const escrita = (x) => colunas.map((c) => celulaNaTela(c, x).replace(/\u00a0/g, ' '));
    expect(escrita(r.linhas[0])).toEqual(['Trator', '1.240 L', 'R$ 7.564,00', '55,9%', 'R$ 6.750,00', '+12,1%']);
    expect(escrita(r.linhas[1]).slice(0, 2)).toEqual(['Caminhão', '980,5 L']);
    expect(celulaNaTela(colunas[1], { tipo: 'total', valores: {}, unidades: {}, motivos: { total_quantidade: 'UNIDADES_MISTURADAS' }, vazios: {} })).toBe('Unidades diferentes');
    expect(valorNaTela({ id: 'm', nome: 'Mês', tipo: 'data' }, '2026-12', undefined)).toBe('12/2026');
    expect([indicadorNaTela({ valor: '0.40', unidade: '%', casas: 2 }), indicadorNaTela({ valor: '38', unidade: 'cab', casas: 0 }), indicadorNaTela({ valor: null })]).toEqual(['0,4%', '38', '']);
    expect([sentidoDaVariacao('patrimonio.custo_combustivel', '2.0'), sentidoDaVariacao('rebanho.nascimentos', '2.0'), sentidoDaVariacao('financeiro.pago', '2.0'), sentidoDaVariacao('rebanho.mortes', '0')]).toEqual(['ruim', 'bom', null, null]);
  });
});

describe('por qual data o período vale', () => {
  const campos = [{ id: 'c_data', nome: 'Data', tipo: 'data' }, { id: 'criado_em_dia', nome: 'Criado em', tipo: 'data' }, { id: 'c_quantidade', nome: 'Quantidade', tipo: 'decimal' }];
  const modulo = { nome: 'Cargas', modulo: 'studio', natureza: 'fato', data: 'c_data', datas: ['c_data', 'criado_em_dia'], periodo_livre: true, registro: null, chave: ['registro'], campos };
  const com = (f) => ({ ...existe, fontes: { ...existe.fontes, 'studio.cargas': f } });
  const dos = (d, e) => conferirRelatorio(d, { existe: e }).problemas.map((p) => p.mensagem);
  const carga = () => { const v = relatorioVazio('Teste'); return fazer(v, escolherDados(v, com(modulo), 'studio.cargas')); };

  it('escolher de novo a mesma lista não apaga nada', () => {
    const d = porMaquina();
    expect(escolherDados(d, existe, d.fonte)).toEqual([]);
  });
  it('trocar de lista tira a data que a nova não tem', () => {
    const d = fazer(de('financeiro.titulos'), [{ op: 'definir_periodo', periodo: { tipo: 'mes_atual', campo: 'emissao' }, comparar: null }]);
    const novo = fazer(d, escolherDados(d, existe, 'patrimonio.abastecimentos'));
    expect([novo.periodo, problemas(novo)]).toEqual([{ tipo: 'mes_atual' }, []]);
  });
  it('num módulo criado, a data vai sempre escrita: ele perde a data obrigatória e o relatório continua o mesmo', () => {
    const d = carga();
    expect(d.periodo).toEqual({ tipo: 'mes_ate_hoje', campo: 'c_data' });
    const semObrigatoria = com({ ...modulo, natureza: 'cadastro', data: null });
    expect(dos(d, semObrigatoria)).toEqual([]);
    expect(comDataEscrita({ ...d, periodo: { tipo: 'hoje' } }, com(modulo)).periodo).toEqual({ tipo: 'hoje', campo: 'c_data' });
  });
  it('trocar o período não perde a data; a lista sem data principal ganha uma', () => {
    expect(periodoDoTipo('ultimos_dias', { tipo: 'hoje', campo: 'emissao' })).toEqual({ tipo: 'ultimos_dias', dias: 30, campo: 'emissao' });
    expect(periodoDoTipo('hoje', { tipo: 'intervalo', de: '2026-01-01', ate: '2026-01-02', campo: 'emissao' })).toEqual({ tipo: 'hoje', campo: 'emissao' });
    const d = de('tarefas.lancamentos');
    expect(periodoDo(d, existe)).toMatchObject({ tem: true, livre: true });
    const comPeriodo = fazer(d, mudarPeriodo(d, comData(existe.fontes[d.fonte], { tipo: 'hoje' }), null));
    expect([comPeriodo.periodo, problemas(comPeriodo)]).toEqual([{ tipo: 'hoje', campo: 'pedido' }, []]);
  });
  it('o módulo ficou sem data nenhuma: o período aparece e dá para tirar', () => {
    const semData = com({ ...modulo, natureza: 'cadastro', data: null, datas: [], campos: campos.slice(2) });
    const d = { ...carga(), colunas: [{ id: 'c_quantidade', campo: 'c_quantidade' }], ordenar: [] };
    expect(dos(d, semData)).not.toEqual([]);
    expect(periodoDo(d, semData)).toEqual({ tem: true, livre: true, datas: [] });
    expect(dos(fazer(d, mudarPeriodo(d, null, null)), semData)).toEqual([]);
    expect(periodoDo({ ...d, periodo: null }, semData).tem).toBe(false);
    expect(periodoDo(carga(), com(modulo)).livre).toBe(true);
    expect(periodoDo(de('financeiro.baixas'), existe).livre).toBe(false);
  });
  it('sem período, o indicador que precisa de um não é oferecido', () => {
    const e = com({ ...modulo, natureza: 'cadastro', data: null });
    const d = carga();
    const ids = (x) => indicadoresQueCabem(x, e).map((o) => o.value);
    expect(ids(d)).toContain('patrimonio.custo_combustivel');
    expect(ids({ ...d, periodo: null })).not.toContain('patrimonio.custo_combustivel');
    expect(ids({ ...d, periodo: null })).toContain('estoque.valor');
  });
});

describe('grupos, subtotal e total', () => {
  it('a conta própria atravessa o agrupamento quando o sentido fica, e a que não fica é dita antes (D-PROD-804)', () => {
    const d = de('patrimonio.abastecimentos');
    const f = (id, op, a, b) => ({ id, nome: id, formula: { op, args: [a, b] } });
    const com = { ...d, colunas: [{ id: 'quantidade', campo: 'quantidade' }, { id: 'custo', campo: 'custo' }, f('preco', 'dividir', { campo: 'custo' }, { campo: 'quantidade' }), f('dobro', 'multiplicar', { valor: '2' }, { campo: 'custo' }), f('vezes', 'multiplicar', { campo: 'custo' }, { campo: 'quantidade' }), f('mais_um', 'somar', { campo: 'custo' }, { valor: '1' })] };
    const ida = agruparPor(com, existe, [{ campo: 'bem' }]);
    expect(contasQueSaem(com, ida, existe)).toEqual(['vezes', 'mais_um']);
    const g = fazer(com, ida);
    expect([problemas(g), g.colunas.filter((c) => c.formula).map((c) => [c.nome, c.formula.args])]).toEqual([[], [['preco', [{ campo: 'total_custo' }, { campo: 'total_quantidade' }]], ['dobro', [{ valor: '2' }, { campo: 'total_custo' }]]]]);
    const volta = agruparPor(g, existe, []);
    expect(contasQueSaem(g, volta, existe)).toEqual([]);
    const l = fazer(g, volta);
    expect([problemas(l), l.colunas.find((c) => c.nome === 'preco').formula]).toEqual([[], com.colunas[2].formula]);
    // Trocar de grupo já agrupado não mexe em coluna nenhuma.
    expect(contasQueSaem(g, agruparPor(g, existe, [{ campo: 'local' }]), existe)).toEqual([]);
  });
  it('na lista, tirar a coluna não tira a conta que usa o mesmo campo; no grupo, tira', () => {
    const d = de('patrimonio.abastecimentos');
    const preco = { id: 'preco', nome: 'Preço', formula: { op: 'dividir', args: [{ campo: 'custo' }, { campo: 'quantidade' }] } };
    const com = { ...d, colunas: [{ id: 'quantidade', campo: 'quantidade' }, { id: 'custo', campo: 'custo' }, preco] };
    expect(fazer(com, tirarColuna(com, existe, 'custo').alteracoes).colunas.map((c) => c.id)).toEqual(['quantidade', 'preco']);
    const g = fazer(com, agruparPor(com, existe, [{ campo: 'bem' }]));
    expect(fazer(g, tirarColuna(g, existe, 'total_custo').alteracoes).colunas.map((c) => c.id)).toEqual(['total_quantidade']);
  });
  it('juntar só pela unidade: o grupo aparece na tela, na ordem e na tabela', () => {
    const d = de('patrimonio.abastecimentos');
    const g = fazer(d, agruparPor(d, existe, [{ campo: 'unidade' }]));
    expect([gruposVistos(g, existe), problemas(g)]).toEqual([[{ campo: 'unidade' }], []]);
    expect(opcoesDeOrdem(g, existe).map((o) => o.value)).toContain('unidade');
    const r = montarRelatorio(g, { linhas: [{ unidade: 'L', quantidade: '10', custo: '5' }, { unidade: 'KG', quantidade: '3', custo: '9' }] }, { existe, hoje: '2026-12-22' });
    expect(colunasNaTela(r.colunas).map((c) => c.id)).toContain('unidade');
    // Com outro grupo, ela volta a acompanhar sozinha, depois dele.
    const m = fazer(g, agruparPor(g, existe, [{ campo: 'unidade' }, { campo: 'bem' }]));
    expect([m.grupos, gruposVistos(m, existe)]).toEqual([[{ campo: 'bem' }, { campo: 'unidade' }], [{ campo: 'bem' }]]);
  });
  it('sem o segundo grupo o subtotal sai junto, também quando a unidade entra por causa de uma coluna', () => {
    const d = documentoPronto('saldo-por-deposito');
    expect(d.subtotais).toBe(true);
    const s = fazer(d, agruparPor(d, existe, [{ campo: 'local' }]));
    expect([s.subtotais, s.grupos, problemas(s)]).toEqual([false, [{ campo: 'local' }, { campo: 'unidade' }], []]);
    const c = { ...d, grupos: [{ campo: 'local' }, { campo: 'unidade' }], colunas: [{ id: 'quantos', conta: 'contagem' }], ordenar: [] };
    expect(fazer(c, incluirColuna(c, existe, 'quantidade')).subtotais).toBe(false);
    expect(fazer(d, agruparPor(d, existe, [{ campo: 'local' }, { campo: 'categoria' }])).subtotais).toBe(true);
  });
  it('a lista já nasce com a soma do que se soma, e ligar o total põe a soma numa que não tem', () => {
    const d = de('patrimonio.abastecimentos');
    const daColuna = (x, campo) => x.colunas.find((c) => c.campo === campo)?.total;
    expect(daColuna(d, 'custo')).toBe('soma');
    expect(daColuna(d, 'data')).toBeUndefined();
    const r = montarRelatorio(d, { linhas: [{ custo: '10', moeda: 'BRL' }, { custo: '5.5', moeda: 'BRL' }] }, { existe, hoje: '2026-12-22' });
    expect(celulaNaTela(r.colunas.find((c) => c.campo === 'custo'), r.total).replace(/\u00a0/g, ' ')).toBe('R$ 15,50');
    const antiga = { ...d, colunas: d.colunas.map(({ total: _t, ...c }) => c) };
    expect(totalDo(antiga, existe)).toEqual({ ligado: false, cabe: true });
    expect(daColuna(fazer(antiga, mostrarTotal(antiga, existe, true)), 'custo')).toBe('soma');
    expect(totalDo({ ...antiga, colunas: [{ id: 'bem', campo: 'bem' }] }, existe)).toEqual({ ligado: false, cabe: false });
    expect(fazer(d, mostrarTotal(d, existe, false)).totais).toBe(false);
  });
  it('a pagar e a receber, entrada e saída: sem escolher um lado, nada se soma sozinho; agrupar traz o lado junto (D-PROD-846)', () => {
    for (const [fonte, campo, um] of [['financeiro.titulos', 'direcao', 'PAGAR'], ['financeiro.baixas', 'direcao', 'RECEBER'], ['estoque.movimentos', 'tipo', 'Entrada'], ['rebanho.movimentos', 'tipo', 'ENTRADA']]) {
      const d = de(fonte);
      expect([fonte, d.colunas.some((c) => c.total)]).toEqual([fonte, false]);
      const outro = existe.fontes[fonte].campos.find((c) => c.tipo === 'texto' && !c.cadastro && !c.interno && !c.id.endsWith('_id')).id;
      const g = fazer(d, agruparPor(d, existe, [{ campo: outro }]));
      expect([fonte, g.grupos.some((x) => x.campo === campo), g.totais, problemas(g)]).toEqual([fonte, true, false, []]);
      // Tirar o lado é escolha da pessoa: ele não volta.
      const sem = fazer(g, agruparPor(g, existe, [{ campo: outro }]));
      expect(sem.grupos.some((x) => x.campo === campo)).toBe(false);
      const so = fazer(d, [{ op: 'definir_condicao', condicao: { e: [{ campo, op: 'igual', valor: um }] } }]);
      expect(fazer(so, agruparPor(so, existe, [{ campo: outro }])).grupos.some((x) => x.campo === campo)).toBe(false);
      expect(totalDo(so, existe).cabe).toBe(true);
      expect(totalDo(d, existe).cabe).toBe(false);
    }
  });
  it('o mesmo relatório com as chaves em outra ordem é o mesmo', () => {
    const d = porMaquina();
    const doBanco = Object.fromEntries(Object.entries(d).reverse());
    expect(JSON.stringify(doBanco)).not.toBe(JSON.stringify(d));
    expect(mesmoDocumento(d, doBanco)).toBe(true);
    expect(mesmoDocumento(d, { ...d, nome: 'Outro' })).toBe(false);
  });
});

describe('o que a pessoa precisa saber dos números', () => {
  it('embaixo da tabela: sem valor, moedas e unidades misturadas; nada quando está tudo certo', () => {
    const d = fazer(relatorioVazio('T'), [{ op: 'escolher_dados', fonte: 'financeiro.titulos' }, { op: 'definir_periodo', periodo: { tipo: 'hoje' } }, { op: 'definir_colunas', colunas: [{ id: 'parceiro', campo: 'parceiro' }, { id: 'valor', campo: 'valor', total: 'soma' }] }]);
    const notas = (linhas) => notasDoRelatorio(montarRelatorio(d, { linhas }, { existe, hoje: '2026-12-22' }));
    expect(notas([{ parceiro: 'A', valor: '1', moeda: 'BRL' }])).toEqual([]);
    expect(notas([{ parceiro: 'A', valor: '1', moeda: 'BRL' }, { parceiro: 'B', valor: null, moeda: 'BRL' }])).toEqual(['Registros sem valor ficaram fora da conta: Valor (1).']);
    expect(notas([{ parceiro: 'A', valor: '1', moeda: 'BRL' }, { parceiro: 'B', valor: '2', moeda: 'USD' }])).toEqual(['Moedas diferentes não se somam: Valor. Junte ou filtre por uma só.']);
    const [linha, colunas] = [{ tipo: 'linha', valores: {}, unidades: {}, motivos: { q: 'UNIDADES_MISTURADAS' }, vazios: { v: 2 } }, [{ id: 'q', nome: 'Quantidade', tipo: 'decimal' }, { id: 'v', nome: 'Custo', tipo: 'decimal' }]];
    expect(notasDoRelatorio(/** @type {any} */ ({ colunas, linhas: [linha], total: null }))).toEqual(['Unidades diferentes não se somam: Quantidade. Junte ou filtre por uma só.', 'Registros sem valor ficaram fora da conta: Custo.']);
  });
  it('em cada indicador: estimado, dados que começam depois, sem valor; vazio diz por quê', () => {
    expect(avisosDoIndicador({ valor: '1', avisos: [] })).toEqual([]);
    expect(avisosDoIndicador({ valor: '1', avisos: [{ codigo: 'ESTIMADO' }, { codigo: 'PERIODO_COMECA_EM', desde: '2026-11-03' }, { codigo: 'VALORES_VAZIOS_IGNORADOS', quantidade: 2 }, { codigo: 'VALORES_VAZIOS_IGNORADOS', quantidade: 1 }] })).toEqual(['Valor estimado.', 'Só há dados a partir de 03/11/2026.', 'Registros sem valor ficaram fora da conta.']);
    expect(avisosDoIndicador({ valor: null, motivo: 'MOEDAS_MISTURADAS', avisos: [] })).toEqual(['Há moedas diferentes, que não se somam.']);
    expect(avisosDoIndicador({ valor: '1', avisos: [], comparacao: { valor: '2', avisos: [{ codigo: 'ESTIMADO' }] } })).toEqual(['O valor de antes é estimado.']);
  });
  it('a opção que a pessoa escreveu fica como ela escreveu', () => {
    const c = { id: 's', nome: 'S', tipo: 'opcao' };
    expect(valorNaTela(c, 'ABERTA', undefined)).toBe('Aberta');
    expect(valorNaTela(/** @type {any} */ ({ ...c, opcoes_da_pessoa: true }), 'ABERTA', undefined)).toBe('ABERTA');
    expect(valorNaTela(/** @type {any} */ ({ ...c, opcoes_da_pessoa: true }), 'PAGAR', undefined)).toBe('PAGAR');
  });
});

describe('o arquivo de uma lista', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  it('nome que a planilha leria como fórmula vai com apóstrofo; número com sinal continua número', async () => {
    let blob = /** @type {any} */ (null);
    Object.assign(URL, { createObjectURL: (/** @type {any} */ b) => { blob = b; return 'blob:x'; }, revokeObjectURL: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const celulas = async (/** @type {string[]} */ valores) => {
      exportCadastroCsv('x.csv', [{ id: 'v', label: 'Valor' }], valores.map((v) => ({ v })), (/** @type {any} */ l) => l.v);
      const texto = await new Promise((ok) => { const l = new FileReader(); l.onload = () => ok(String(l.result)); l.readAsText(blob); });
      return texto.split('\n').slice(1).map((x) => x.slice(1, -1));
    };
    const perigo = ['=HYPERLINK("http://x")', '+55 65 99999-0000', '-1+cmd|x', '@SUM(A1)', '\t=1+1', '-A1'];
    expect(await celulas(perigo)).toEqual(perigo.map((v) => `'${v.replace(/"/g, '""')}`));
    const certo = ['-1.234,50', '-R$\u00a010,00', '-5', '+2,0%', '-4,1%', '-12,5 kg', '-Bs 10,00', '-¥10', '-10 °C', '-', 'TRATOR-01', ''];
    expect(await celulas(certo)).toEqual(certo);
  });
});

it('o arquivo, o aviso e a tela dão o mesmo nome à opção gravada em código (D-PROD-777)', () => {
  const codigos = new Set([...OPCOES_COM_NOME, 'NAO_MAPEADA', 'KG', ...Object.values(existe.fontes).flatMap((f) => f.campos.flatMap((c) => c.opcoes ?? []))]);
  for (const c of codigos) expect([c, nomeNoServidor(c)]).toEqual([c, nomeDaOpcao(c)]);
});

it('leitura de medidor não se soma, nem a de um módulo criado', () => {
  const campo = (o) => /** @type {any} */ ({ id: 'c_horas', nome: 'Horímetro', tipo: 'decimal', ...o });
  expect([campo({}), campo({ leitura: true }), campo({ ligado: true }), campo({ id: 'leitura' })].map(campoSeSoma)).toEqual([true, false, false, false]);
});
