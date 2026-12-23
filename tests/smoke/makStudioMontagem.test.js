import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import JanelaDoCampo from '@/components/makStudio/JanelaDoCampo';
import { arvoreDaConta, camposDaCondicao, camposParaConta, condicaoNaTela, condicaoPronta, contaEmPalavras, dadosQueFaltam, escolhaDaCondicao, medidaDaConta, moverParte, novaParte, parcelasDaConta, retirarParte, trazerDado } from '@/domain/makStudio/montagem';
import { aplicarNaDefinicao, OPERACOES_COMUNS, OPERACOES_DO_MODULO } from '../../compartilhado/makStudio/alteracoes.js';
import { conferirModulo, moduloVazio } from '../../compartilhado/makStudio/definicao.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { motorDe } from '../../compartilhado/makStudio/motor.js';

const CAMPOS = [
  { id: 'c_bruto', tipo: 'peso', rotulo: 'Peso bruto' }, { id: 'c_tara', tipo: 'peso', rotulo: 'Tara' }, { id: 'c_preco', tipo: 'monetario', rotulo: 'Preço' },
  { id: 'c_volume', tipo: 'volume', rotulo: 'Volume', unidade: 'm³' }, { id: 'c_pago', tipo: 'sim_nao', rotulo: 'Pago' }, { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Caminhão' },
];
const def = (mais = {}) => ({ ...moduloVazio('Carga'), campos: CAMPOS, ...mais });
const aplicar = (d, alteracoes) => { const r = aplicarNaDefinicao(d, alteracoes, { operacoes: { ...OPERACOES_COMUNS, ...OPERACOES_DO_MODULO } }); expect(r.problemas).toBeUndefined(); return r.definicao; };
const p = (sinal, campo, numero = '') => ({ sinal, campo, numero });

describe('conta montada na tela', () => {
  const parcelas = [p('', 'c_bruto'), p('subtrair', 'c_tara'), p('multiplicar', '', '0.5')];
  it('vai e volta, calcula na ordem da tela e se lê com parêntese', () => {
    const arvore = arvoreDaConta(parcelas);
    expect(parcelasDaConta(arvore)).toEqual(parcelas);
    expect(contaEmPalavras(arvore, CAMPOS)).toBe('(Peso bruto − Tara) × 0,5');
    expect(motorDe(CAMPOS).calcular(arvore, { c_bruto: '100', c_tara: '40' }, 2)).toMatchObject({ ok: true, valor: '30.00' });
  });
  it('o que a tela não monta não vira outra conta', () => {
    for (const a of [{ op: 'se_vazio', args: [{ campo: 'c_bruto' }, { campo: 'c_tara' }] }, { op: 'somar', args: [{ campo: 'c_bruto' }, { op: 'negativo', args: [{ campo: 'c_tara' }] }] }, { agregar: 'contagem', tabela: 'c_itens' }, undefined]) expect(parcelasDaConta(a)).toBeNull();
  });
  it('a medida sai dos campos, e medidas diferentes não se somam', () => {
    expect(medidaDaConta(arvoreDaConta([p('', 'c_volume'), p('multiplicar', '', '2')]), CAMPOS)).toEqual({ grandeza: 'volume', unidade: 'm³' });
    expect(medidaDaConta(arvoreDaConta([p('', 'c_preco'), p('multiplicar', '', '2')]), CAMPOS)).toEqual({ grandeza: 'dinheiro', unidade: null });
    expect(medidaDaConta(arvoreDaConta([p('', 'c_preco'), p('somar', 'c_volume')]), CAMPOS)).toHaveProperty('problema');
  });
  it('a conta não oferece quem já depende dela', () => {
    const d = def({ campos: [...CAMPOS, { id: 'c_a', tipo: 'formula', rotulo: 'A', formula: { op: 'somar', args: [{ campo: 'c_bruto' }, { campo: 'c_tara' }] } }, { id: 'c_b', tipo: 'formula', rotulo: 'B', formula: { op: 'somar', args: [{ campo: 'c_a' }, { campo: 'c_tara' }] } }] });
    expect(camposParaConta(d, 'c_a').map((c) => c.id)).toEqual(['c_bruto', 'c_tara', 'c_preco', 'c_volume', 'c_pago', 'c_maquina']);
    expect(camposParaConta(d).map((c) => c.id)).toContain('c_b');
  });
});

it('condição: vai e volta, uma só ou várias', () => {
  const sim = condicaoPronta({ campo: 'c_pago', op: 'igual', valor: 'sim' }, CAMPOS);
  expect(sim).toEqual({ campo: 'c_pago', op: 'igual', valor: true });
  expect(escolhaDaCondicao(sim, CAMPOS)).toEqual({ campo: 'c_pago', op: 'igual', valor: 'sim' });
  const duas = { e: [sim, { campo: 'c_preco', op: 'maior', valor: '10' }] };
  expect(condicaoPronta(condicaoNaTela(duas, CAMPOS), CAMPOS)).toEqual(duas);
});

it('número guardado não sai arredondado: ou volta igual, ou fica como está', () => {
  const conta = (valor) => ({ op: 'multiplicar', args: [{ campo: 'c_preco' }, { valor }] });
  expect(arvoreDaConta(parcelasDaConta(conta('0.12345678')))).toEqual(conta('0.12345678'));
  expect(contaEmPalavras(conta('0.12345678'), CAMPOS)).toBe('Preço × 0,12345678');
  expect(parcelasDaConta(conta('0.123456789'))).toBeNull();
  const cond = (valor) => ({ campo: 'c_preco', op: 'maior', valor });
  expect([escolhaDaCondicao(cond('10.25'), CAMPOS)?.valor, escolhaDaCondicao(cond('10.123456789'), CAMPOS)]).toEqual(['10.25', null]);
});

it('trocar só o nome não mexe na conta nem na condição guardadas', async () => {
  const campo = { id: 'c_taxa', tipo: 'formula', rotulo: 'Taxa', formula: { op: 'multiplicar', args: [{ campo: 'c_preco' }, { valor: '0.12345678' }] }, grandeza: 'dinheiro', visivel_se: { campo: 'c_preco', op: 'maior', valor: '10.123456789' } };
  const salvar = vi.fn(async () => null);
  render(createElement(JanelaDoCampo, { campo, definicao: def({ campos: [...CAMPOS, campo] }), secoes: [], modulos: new Map(), salvar, aoFechar: () => {} }));
  fireEvent.change(screen.getByTestId('studio-campo-nome'), { target: { value: 'Taxa nova' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salvar' })); });
  expect(salvar).toHaveBeenCalledWith([{ op: 'alterar_campo', campo: 'c_taxa', dados: { rotulo: 'Taxa nova' } }]);
});

it('só vira condição o campo que o motor lê', () => {
  const campos = [...CAMPOS, { id: 'c_quando', tipo: 'periodo', rotulo: 'Período' }, { id: 'c_onde', tipo: 'gps', rotulo: 'Posição' }];
  expect(camposDaCondicao(def({ campos })).map((c) => c.id)).toEqual(CAMPOS.map((c) => c.id));
});

it('partes: a primeira divisão leva os campos junto, e juntar não perde nenhum', () => {
  let d = aplicar(def(), novaParte(def(), 'Pagamento'));
  const secoes = () => d.telas.formulario.secoes.map((s) => [s.rotulo, s.grupos.flat().length]);
  expect(secoes()).toEqual([['Dados', 6], ['Pagamento', 0]]);
  d = aplicar(d, [{ op: 'mover_campo', campo: 'c_preco', antes_de: null, secao: 's_pagamento' }]);
  d = aplicar(d, moverParte(d, 's_pagamento', -1));
  expect(secoes()).toEqual([['Pagamento', 1], ['Dados', 5]]);
  d = aplicar(d, retirarParte(d, 's_pagamento'));
  expect(secoes()).toEqual([['Dados', 6]]);
  expect(d.telas.formulario.secoes[0].grupos.flat()[0]).toBe('c_preco');
  expect(conferirModulo(d, { catalogo: CATALOGO_DO_MAIKE }).problemas).toEqual([]);
});

it('trazer dado do cadastro: um campo que se preenche sozinho, uma vez só', () => {
  const caminhao = CAMPOS.at(-1);
  expect(dadosQueFaltam(def(), caminhao).map((x) => x.id)).toEqual(['placa', 'medidor', 'codigo_frota']);
  const d = aplicar(def(), trazerDado(def(), caminhao, dadosQueFaltam(def(), caminhao)[0]));
  expect(d.campos.at(-1)).toMatchObject({ rotulo: 'Placa', tipo: 'texto_curto', somente_leitura: true, copiado_de: { vinculo: 'c_maquina', dado: 'placa' } });
  expect(dadosQueFaltam(d, caminhao).map((x) => x.id)).toEqual(['medidor', 'codigo_frota']);
  expect(conferirModulo(d, { catalogo: CATALOGO_DO_MAIKE }).problemas).toEqual([]);
});
