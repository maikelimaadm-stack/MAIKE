/** D-PROD-738 — montar um relatório pelos toques da tela: cada escolha deixa um documento que o servidor aceita. */
import { describe, expect, it } from 'vitest';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { agruparPor, camposDeColuna, contasDa, daParaComparar, escolherDados, gruposVistos, incluirColuna, moverColuna, mudarPeriodo, opcoesDeOrdem, QUANTOS, tirarColuna, trocarConta, verColuna } from '@/domain/makRelatorios/editor';
import { PRONTOS, documentoPronto, prontosQueServem } from '@/domain/makRelatorios/prontos';
import { linhasDosRelatorios } from '@/domain/makRelatorios/lista';
import { celulaNaTela, colunasNaTela, indicadorNaTela, sentidoDaVariacao, valorNaTela } from '@/domain/makRelatorios/valores';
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

describe('os prontos e a lista', () => {
  it('todos abrem com o que o servidor diz que existe; sem ver o financeiro, os dele somem', () => {
    expect(prontosQueServem(existe).length).toBe(PRONTOS.length);
    const sem = { ...existe, fontes: Object.fromEntries(Object.entries(existe.fontes).filter(([id]) => !id.startsWith('financeiro'))) };
    expect(prontosQueServem(sem).map((p) => p.id)).toEqual(PRONTOS.map((p) => p.id).filter((id) => !['contas-da-semana', 'gastos-por-fornecedor'].includes(id)));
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

it('o arquivo, o aviso e a tela dão o mesmo nome à opção gravada em código (D-PROD-776)', () => {
  const codigos = new Set([...OPCOES_COM_NOME, 'NAO_MAPEADA', 'KG', ...Object.values(existe.fontes).flatMap((f) => f.campos.flatMap((c) => c.opcoes ?? []))]);
  for (const c of codigos) expect([c, nomeNoServidor(c)]).toEqual([c, nomeDaOpcao(c)]);
});
