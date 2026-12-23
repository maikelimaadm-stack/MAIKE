/** D-PROD-816 — o campo que é uma data tirada de outra (vencimento, fim da carência): no núcleo, no relatório e na janela do campo. Dados inventados. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JanelaDoCampo from '@/components/makStudio/JanelaDoCampo';
import JanelaDoCampoDoItem from '@/components/makStudio/JanelaDoCampoDoItem';
import { arvoreDaData, contaEmPalavras, dataNaTela, medidaDaConta, numeroNaEdicao } from '@/domain/makStudio/montagem';
import * as S from '../../compartilhado/makStudio/index.js';
import { conferirModulo } from '../../compartilhado/makStudio/definicao.js';
import { conferirExtensao } from '../../compartilhado/makStudio/extensao.js';
import { colunasDosCampos } from '../../compartilhado/makStudio/fonte.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { formularioDoRegistro } from '../../compartilhado/makStudio/tela.js';
import { linhasDoIndice } from '../../compartilhado/makStudio/tipos.js';

afterEach(cleanup);
const mais = (data, dias) => ({ op: 'somar_dias', args: [data, dias] });
const menos = (data, dias) => mais(data, { op: 'negativo', args: [dias] });
const C = (campo) => ({ campo });
const DATA = { id: 'c_data', tipo: 'data', rotulo: 'Data' };
const PRAZO = { id: 'c_prazo', tipo: 'inteiro', rotulo: 'Prazo' };
const vence = (formula) => ({ id: 'c_vence', tipo: 'data_calculada', rotulo: 'Vencimento', filtro: true, formula });
const modulo = (...campos) => ({ ...S.moduloVazio('Conta'), campos });
const codigos = (def) => conferirModulo(def, { catalogo: CATALOGO_DO_MAIKE }).problemas.map((p) => p.codigo);
const ctx = { hoje: '2026-12-23', agora: '2026-12-23T15:00:00.000Z', grupos: null };

describe('a data calculada no núcleo', () => {
  const def = modulo(DATA, PRAZO, vence(mais(C('c_data'), C('c_prazo'))));
  it('sai da outra data, muda com ela, e o que vem de fora não entra', () => {
    expect(codigos(def)).toEqual([]);
    const v = (entrada, anterior) => S.prepararRegistro(def, entrada, { ...ctx, ...(anterior ? { anterior } : {}) }).valores.c_vence;
    expect(v({ c_data: '2026-12-10', c_prazo: '30' })).toBe('2027-01-09');
    expect(v({ c_data: '2028-02-28', c_prazo: '1' })).toBe('2028-02-29');
    expect(v({ c_data: '2026-12-10' })).toBeNull();
    expect(v({ c_data: '2026-12-10', c_prazo: '30', c_vence: '1999-01-01' })).toBe('2027-01-09');
  });
  it('dias antes, e fora do calendário não grava data torta', () => {
    const antes = modulo(DATA, PRAZO, vence(menos(C('c_data'), C('c_prazo'))));
    expect(codigos(antes)).toEqual([]);
    expect(S.prepararRegistro(antes, { c_data: '2027-01-05', c_prazo: '10' }, ctx).valores.c_vence).toBe('2026-12-26');
    for (const c_prazo of ['99999999', '80000']) {
      const r = S.prepararRegistro(antes, { c_data: '2027-01-05', c_prazo }, ctx);
      expect(r.valores.c_vence).toBeNull();
      expect(r.erros.map((e) => e.campo)).toEqual(['c_vence']);
    }
  });
  it('serve de base para outra conta, condição, índice e relatório como data', () => {
    const depois = { ...vence(mais(C('c_vence'), { valor: '5' })), id: 'c_corte', rotulo: 'Corte' };
    const faltam = { id: 'c_faltam', tipo: 'formula', rotulo: 'Faltam', casas: 0, formula: { op: 'dias_entre', args: [{ hoje: true }, C('c_vence')] } };
    const d = modulo(depois, faltam, ...def.campos);
    expect(codigos(d)).toEqual([]);
    const { valores } = S.prepararRegistro(d, { c_data: '2026-12-10', c_prazo: '30' }, ctx);
    expect(valores).toMatchObject({ c_vence: '2027-01-09', c_corte: '2027-01-14', c_faltam: '17' });
    expect(linhasDoIndice(def.campos[2], valores.c_vence)).toEqual(linhasDoIndice({ ...DATA, id: 'c_vence', filtro: true }, '2027-01-09'));
    expect(colunasDosCampos(def, null).find((c) => c.id === 'c_vence')).toMatchObject({ tipo: 'data', calculado: true });
    const tela = formularioDoRegistro(def, { entrada: { c_data: '2026-12-10', c_prazo: '30' }, contexto: ctx, acoes: ['visualizar', 'novo', 'editar'] });
    expect(tela.secoes.flatMap((s) => s.grupos.flat()).find((c) => c.id === 'c_vence')).toMatchObject({ controle: 'data', editavel: false, calculado: true, valor: '2027-01-09' });
  });
  it('recusa conta que não dá data, data no campo de número, círculo e fórmula em data comum', () => {
    const soma = { op: 'somar', args: [C('c_prazo'), { valor: '1' }] };
    expect(codigos(modulo(DATA, PRAZO, vence(soma)))).toEqual(['conta_sem_data']);
    expect(codigos(modulo(DATA, PRAZO, { id: 'c_n', tipo: 'formula', rotulo: 'N', formula: mais(C('c_data'), C('c_prazo')) }))).toEqual(['conta_sem_numero']);
    expect(codigos(modulo(DATA, vence(mais(C('c_vence'), { valor: '1' }))))).toContain('formula_em_circulo');
    expect(codigos(modulo(DATA, { ...DATA, id: 'c_d', rotulo: 'D', formula: mais(C('c_data'), { valor: '1' }) }))).toEqual(['formula_fora']);
    expect(codigos(modulo(DATA, vence(undefined))).length).toBeGreaterThan(0);
  });
  it('dentro de um item e num cadastro do sistema', () => {
    const lista = { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ ...DATA, id: 'i_data' }, { ...vence(mais(C('i_data'), { valor: '7' })), id: 'i_vence', filtro: undefined }] };
    delete lista.campos[1].filtro;
    expect(codigos(modulo(lista))).toEqual([]);
    const { valores } = S.prepararRegistro(modulo(lista), { c_itens: [{ linha_id: 'l1', valores: { i_data: '2026-12-30' } }] }, ctx);
    expect(valores.c_itens[0].valores.i_vence).toBe('2027-01-06');
    const alvo = Object.entries(CATALOGO_DO_MAIKE.alvos).find(([, a]) => a.extensivel)[0];
    expect(conferirExtensao({ formato: 1, tipo: 'extensao', alvo, nome: 'Mais dados', campos: def.campos }, { catalogo: CATALOGO_DO_MAIKE }).problemas).toEqual([]);
  });
});

describe('a medida de quantidade × preço', () => {
  const v = [{ id: 'c_q', tipo: 'peso', rotulo: 'Peso' }, { id: 'c_p', tipo: 'monetario', rotulo: 'Preço' }, { id: 'c_f', tipo: 'monetario', rotulo: 'Frete' }];
  const total = { op: 'multiplicar', args: [C('c_q'), C('c_p')] };
  it('é dinheiro, e aí se soma ao frete e serve ao lançamento', () => {
    const medida = medidaDaConta(total, v);
    expect(medida).toEqual({ grandeza: 'dinheiro', unidade: null });
    const campos = [...v, { id: 'c_t', tipo: 'formula', rotulo: 'Total', formula: total, grandeza: medida.grandeza }];
    expect(medidaDaConta({ op: 'somar', args: [C('c_t'), C('c_f')] }, campos)).toEqual({ grandeza: 'dinheiro', unidade: null });
    expect(S.medidaServe('dinheiro', campos, campos[3])).toBe(true);
  });
});

describe('a data calculada na tela', () => {
  const campos = [DATA, PRAZO];
  it.each([
    [mais(C('c_data'), C('c_prazo')), 'Data mais Prazo dias'], [menos(C('c_data'), { valor: '30' }), 'Data menos 30 dias'], [mais({ hoje: true }, { valor: '3' }), 'hoje mais 3 dias'], [C('c_data'), 'Data'],
  ])('vai para a tela, volta igual e se lê: %j', (arvore, frase) => {
    expect(arvoreDaData(dataNaTela(arvore, numeroNaEdicao), campos)).toEqual({ arvore });
    expect(contaEmPalavras(arvore, campos)).toBe(frase);
  });

  const clicar = (el) => act(async () => { fireEvent.click(el); });
  const escolher = async (rotulo, opcao) => { await clicar(screen.getByRole('combobox', { name: rotulo })); await clicar(await screen.findByRole('option', { name: opcao })); };
  const abrir = (campo, def = modulo(...campos)) => {
    const salvar = vi.fn(async () => null);
    render(<JanelaDoCampo campo={campo} definicao={def} secoes={[]} modulos={new Map()} salvar={salvar} aoFechar={() => {}} />);
    return salvar;
  };
  it('cria o campo, mostra que dia dá e só aceita completa', async () => {
    const salvar = abrir(null);
    fireEvent.change(screen.getByTestId('studio-campo-nome'), { target: { value: 'Vencimento' } });
    await escolher('Tipo', 'Data calculada');
    await clicar(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Complete a data/);
    await clicar(screen.getByRole('combobox', { name: 'A partir de' }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Data']);
    await clicar(screen.getByRole('option', { name: 'Data' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Quantos dias/ }), { target: { value: '30' } });
    expect(screen.getByTestId('studio-data-frase').textContent).toMatch(/= Data mais 30 dias.*Com o dia .+, fica .+\./);
    await escolher('Antes ou depois', 'Dias antes');
    await clicar(screen.getByRole('button', { name: 'Salvar' }));
    expect(salvar).toHaveBeenCalledTimes(1);
    expect(salvar.mock.calls[0][0][0]).toMatchObject({ op: 'adicionar_campo', campo: { tipo: 'data_calculada', rotulo: 'Vencimento', formula: menos(C('c_data'), { valor: '30' }) } });
  });
  it('abrir e salvar sem mexer não muda nada; trocar os dias por um campo muda só a conta', async () => {
    const campo = vence(mais(C('c_data'), { valor: '30' }));
    const def = modulo(...campos, campo);
    let salvar = abrir(campo, def);
    await clicar(screen.getByRole('button', { name: 'Salvar' }));
    expect(salvar).not.toHaveBeenCalled();
    cleanup();
    salvar = abrir(campo, def);
    await escolher('Somar dias', 'Prazo');
    await clicar(screen.getByRole('button', { name: 'Salvar' }));
    expect(salvar.mock.calls[0][0]).toEqual([{ op: 'alterar_campo', campo: 'c_vence', dados: { formula: mais(C('c_data'), C('c_prazo')) } }]);
  });
  it('sem nenhuma data no módulo o tipo não é oferecido', async () => {
    abrir(null, modulo(PRAZO));
    await clicar(screen.getByRole('combobox', { name: 'Tipo' }));
    expect(screen.queryByRole('option', { name: 'Data calculada' })).toBeNull();
    expect(await screen.findByRole('option', { name: 'Data' })).toBeTruthy();
  });
  it('no item da lista também', async () => {
    const lista = { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ ...DATA, id: 'i_data' }] };
    const salvar = vi.fn(async () => null);
    render(<JanelaDoCampoDoItem lista={lista} campo={null} modulos={new Map()} salvar={salvar} aoFechar={() => {}} publicado={false} />);
    fireEvent.change(screen.getByTestId('studio-item-nome'), { target: { value: 'Validade' } });
    await escolher('Tipo', 'Data calculada');
    await escolher('A partir de', 'Data');
    fireEvent.change(within(screen.getByTestId('studio-janela-item')).getByRole('textbox', { name: /Quantos dias/ }), { target: { value: '7' } });
    await clicar(screen.getByRole('button', { name: 'Salvar' }));
    expect(salvar.mock.calls[0][0][0]).toMatchObject({ op: 'adicionar_campo_do_item', lista: 'c_itens', campo: { tipo: 'data_calculada', formula: mais(C('i_data'), { valor: '7' }) } });
  });
});
