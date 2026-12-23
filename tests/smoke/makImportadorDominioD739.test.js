/** D-PROD-739 — qual coluna é qual campo, o que falta e o que se diz de cada importação e de cada linha. */
import { describe, expect, it } from 'vitest';
import { campoDoNome, comModelo, duvidaDaColuna, igualParaTodas, lerComo, ligar, modelosQueServem, oQueEntra, oQueFalta, paraConferir, planilhaDeFora, rascunhoDa, valorDaCelula } from '@/domain/makImportador/colunas';
import { contado, linhaDaImportacao, motivoDaLinha, situacaoDa, situacaoDaLinha } from '@/domain/makImportador/palavras';

const DESTINO = { id: 'parceiros', nome: 'Parceiros', campos: [{ id: 'papeis', nome: 'Papel', tipo: 'opcao', obrigatorio: true }, { id: 'nome', nome: 'Nome', tipo: 'texto', obrigatorio: true }, { id: 'nascimento', nome: 'Nascimento', tipo: 'data' }, { id: 'limite', nome: 'Limite', tipo: 'dinheiro' }] };
const coluna = (n, titulo, campo, extra = {}) => ({ coluna: n, titulo, cheias: 2, exemplos: [], data: null, numero: null, sugestao: { campo, motivo: null }, ...extra });
const SUGESTAO = {
  aba: 0, cabecalho: 1, modelo: null, destino: DESTINO, linhas: 2, previa: [],
  colunas: [coluna(0, 'Nome', 'nome'), coluna(1, 'Nasc.', 'nascimento', { data: { situacao: 'ambiguo', formato: null } }), coluna(2, 'Cor', null), coluna(3, 'Limite', 'limite', { numero: { situacao: 'certo', formato: 'virgula' } })],
};
const IMPORTACAO = { aba: null, cabecalho: null, correspondencia: null };

describe('o rascunho das colunas', () => {
  const r = rascunhoDa(SUGESTAO, IMPORTACAO);
  it('começa da sugestão, e o obrigatório sem coluna já aparece para receber um valor', () => {
    expect(r).toMatchObject({ colunas: { 0: { campo: 'nome' }, 1: { campo: 'nascimento' }, 3: { campo: 'limite' } }, padroes: { papeis: '' }, parecidas: false });
    expect(oQueFalta(r, SUGESTAO)).toEqual({ semColuna: ['Papel'], comoLer: ['Nasc.'] });
    expect(paraConferir(r).padroes).toEqual({});
  });
  it('volta com o que já foi confirmado naquela aba; em outra linha de títulos, com a sugestão', () => {
    const confirmada = { aba: 0, cabecalho: 1, correspondencia: { colunas: [{ coluna: 2, campo: 'nome', formato: null }], padroes: { papeis: 'Fornecedor' }, gravar_parecidas: true } };
    expect(rascunhoDa(SUGESTAO, confirmada)).toMatchObject({ colunas: { 2: { campo: 'nome' } }, padroes: { papeis: 'Fornecedor' }, parecidas: true });
    expect(rascunhoDa({ ...SUGESTAO, cabecalho: 3 }, confirmada).colunas[0].campo).toBe('nome');
  });
  it('um campo vem de um lugar só: outra coluna ou o valor igual para todas', () => {
    const outro = ligar(r, 2, 'nome');
    expect(outro.colunas[0]).toBeUndefined();
    expect(outro.colunas[2]).toEqual({ campo: 'nome', formato: null });
    expect(ligar(igualParaTodas(r, 'papeis', 'Cliente'), 2, 'papeis').padroes).toEqual({});
    expect(ligar(r, 0, '').colunas[0]).toBeUndefined();
    expect(igualParaTodas(r, 'papeis', null).padroes).toEqual({});
  });
  it('só pergunta como ler quando o conteúdo não prova', () => {
    expect(SUGESTAO.colunas.map((c) => duvidaDaColuna(c, DESTINO.campos.find((x) => x.id === c.sugestao.campo)))).toEqual([null, 'data', null, null]);
    const pronto = lerComo(igualParaTodas(r, 'papeis', 'Cliente'), 1, 'dma');
    expect(oQueFalta(pronto, SUGESTAO)).toEqual({ semColuna: [], comoLer: [] });
    expect(paraConferir(pronto)).toEqual({ aba: 0, cabecalho: 1, gravar_parecidas: false, padroes: { papeis: 'Cliente' }, colunas: [{ coluna: 0, campo: 'nome' }, { coluna: 1, campo: 'nascimento', formato: 'dma' }, { coluna: 3, campo: 'limite' }] });
  });
  it('o modelo serve quando todos os títulos dele estão na planilha', () => {
    const modelo = (id, colunas) => ({ id, nome: id, documento: { colunas, padroes: { papeis: 'Fornecedor' } } });
    const servem = modelosQueServem([modelo('a', [{ titulo: 'cor', campo: 'nome' }]), modelo('b', [{ titulo: 'placa', campo: 'nome' }])], SUGESTAO);
    expect(servem.map((m) => m.id)).toEqual(['a']);
    expect(comModelo(r, servem[0], DESTINO)).toMatchObject({ colunas: { 2: { campo: 'nome' } }, padroes: { papeis: 'Fornecedor' } });
  });
  it('o que entra sai na ordem do cadastro, e o nome é o primeiro texto obrigatório', () => {
    const entra = oQueEntra(igualParaTodas(r, 'papeis', 'Cliente'), DESTINO);
    expect(entra.map((e) => e.campo.nome)).toEqual(['Papel', 'Nome', 'Nascimento', 'Limite']);
    expect(campoDoNome(entra).campo.id).toBe('nome');
    const linha = { celulas: ['ANA'] };
    expect([valorDaCelula(entra[0], linha), valorDaCelula(entra[1], linha), valorDaCelula(null, linha)]).toEqual(['Cliente', 'ANA', '']);
    // Na linha que muda quem já existe, o valor igual para todas não entra, nem aparece.
    expect([valorDaCelula(entra[0], { ...linha, muda: 'p1' }), valorDaCelula(entra[1], { ...linha, muda: 'p1' })]).toEqual(['', 'ANA']);
  });
});

describe('a planilha das linhas de fora', () => {
  it('volta sem dúvida: número de verdade em campo de número, código como veio e telefone sem apóstrofo', () => {
    const sugestao = { colunas: ['Nome', 'Peso', 'Código', 'Telefone'].map((titulo, coluna) => ({ titulo, coluna })) };
    const entra = /** @type {any[]} */ ([{ campo: { id: 'peso', tipo: 'decimal' }, coluna: 1 }, { campo: { id: 'codigo', tipo: 'texto' }, coluna: 2 }]);
    const linhas = [
      { celulas: ['A', '1.234', '1.234', '+55 65 99999-0000'], numeros: [1, 2], motivos: [], situacao: 'ERRO' },
      { celulas: ['B', '1500.5', '7', "d'água"], numeros: [1], motivos: [], situacao: 'ERRO' },
      { celulas: ['C', '1.234', '8', ''], motivos: [], situacao: 'ERRO' },
    ];
    const csv = planilhaDeFora(sugestao, linhas, ';', entra);
    expect(csv.split('\r\n').slice(1, 4).map((l) => l.split(';').slice(0, 4))).toEqual([
      ['A', '1,2340', '1.234', "'+55 65 99999-0000"], ['B', '1500,5', '7', "d'água"], ['C', '1.234', '8', ''],
    ]);
    expect(planilhaDeFora(sugestao, linhas, ',', entra).split('\r\n')[1]).toMatch(/^A,1\.2340,1\.234,/);
  });
});

describe('o que se diz', () => {
  const imp = (o = {}) => ({ id: 'i', situacao: 'LIDA', vencida: false, destino_nome: 'Produtos', arquivo: { nome: 'a.csv' }, criado_em: 'x', abas: [{ linhas: 5, cabecalho: 1 }, { linhas: 3, cabecalho: null }], relatorio: { linhas: 0, puladas: 0, gravadas: 0 }, ...o });
  it('a situação de cada importação e as linhas dela', () => {
    expect([imp(), imp({ vencida: true }), imp({ situacao: 'GRAVANDO' }), imp({ situacao: 'CONCLUIDA' }), imp({ situacao: 'CANCELADA' })].map(situacaoDa)).toEqual(['espera', 'venceu', 'faltou', 'concluida', 'cancelada']);
    expect(linhaDaImportacao(imp())).toMatchObject({ linhas: 4, gravadas: null });
    expect(linhaDaImportacao(imp({ situacao: 'CONCLUIDA', relatorio: { linhas: 10, puladas: 2, gravadas: 7 } }))).toMatchObject({ linhas: 8, gravadas: 7 });
  });
  it('a linha repetida diz se já existe ou se repete na planilha', () => {
    const l = (situacao, codigo, mensagem = 'x') => ({ situacao, motivos: codigo ? [{ codigo, mensagem }] : [] });
    expect([l('DUPLICADA', 'JA_CADASTRADA'), l('DUPLICADA', 'REPETIDA_NO_ARQUIVO'), l('ERRO', 'VAZIO'), l('RECUSADA', 'X'), l('PRONTA'), l('GRAVADA')].map(situacaoDaLinha)).toEqual(['existe', 'repetida', 'erro', 'recusada', 'pronta', 'gravada']);
    expect(motivoDaLinha({ celulas: ['', 'ROLO'], motivos: [{ mensagem: 'nome: vazio', coluna: 0 }, { mensagem: 'unidade: outra', coluna: 1 }, { mensagem: 'repetida' }] })).toBe('Nome: vazio; unidade: outra ("ROLO"); repetida');
  });
  it('conta com o nome do cadastro', () => { expect([contado('produtos', 1), contado('maquinas', 2), contado('outro', 3)]).toEqual(['1 produto', '2 máquinas', '3 registros']); });
});
