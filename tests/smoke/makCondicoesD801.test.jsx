/** D-PROD-801 — as condições completas, na automação e no relatório: entre, começa com, um campo com outro e condições juntas. */
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { escolherOpcao } from './fixtures/gestaoBackendFake.js';
import { useCondicoes } from '@/components/makAutomacoes/Condicoes';
import { camposComparaveis, comparacaoDa, comparacoesDaTela, escreverCondicoes, lerCondicoes, regraEmPalavras, regraNova, trocarOperador } from '@/domain/makAutomacoes/editor';
import { validarCondicao } from '../../compartilhado/plataforma/index.js';
import { camposDoMotor } from '../../compartilhado/plataforma/leitura.js';

const CAMPOS = /** @type {any[]} */ ([
  { id: 'cliente', nome: 'Cliente', tipo: 'texto' }, { id: 'motorista', nome: 'Motorista', tipo: 'texto' }, { id: 'etapa', nome: 'Etapa', tipo: 'opcao', opcoes: ['Pedido', 'Entregue'] },
  { id: 'gasto', nome: 'Gasto', tipo: 'decimal', casas: 2, grandeza: 'dinheiro' }, { id: 'orcado', nome: 'Orçado', tipo: 'decimal', casas: 2, grandeza: 'dinheiro' }, { id: 'm3', nome: 'Volume', tipo: 'decimal', casas: 2, grandeza: 'volume', unidade: 'm3' },
  { id: 'saida', nome: 'Saída', tipo: 'data' }, { id: 'volta', nome: 'Volta', tipo: 'data' }, { id: 'codigo', nome: 'Código', tipo: 'texto', interno: true },
]);
const vale = (c) => validarCondicao(c, { campos: camposDoMotor(CAMPOS) }).erros.map((e) => e.mensagem);
afterEach(cleanup);

describe('as regras', () => {
  it('toda comparação que a tela oferece começa certa ou só pede o valor', () => {
    for (const campos of [CAMPOS, ...Object.values(EXISTE.fontes).map((f) => /** @type {any} */ (f).campos)]) for (const c of campos.filter((x) => !x.interno && !x.cadastro)) for (const qual of comparacoesDaTela(c.id, campos)) {
      const [op, com] = qual.split(':');
      const regra = com ? { campo: c.id, op, valor: { campo: camposComparaveis(c.id, campos)[0].id } } : trocarOperador(regraNova(c), op, c.tipo);
      const erros = validarCondicao(regra, { campos: camposDoMotor(campos) }).erros.filter((e) => !/falta o valor|lista de 1/.test(e.mensagem));
      expect([c.id, qual, erros]).toEqual([c.id, qual, []]);
      expect(lerCondicoes(regra, campos).linhas[0].propria).toBe(false);
    }
  });
  it('só se compara com campo da mesma medida, e nunca com ele mesmo', () => {
    expect(camposComparaveis('gasto', CAMPOS).map((c) => c.id)).toEqual(['orcado']);
    expect(camposComparaveis('m3', CAMPOS)).toEqual([]);
    expect(camposComparaveis('saida', CAMPOS).map((c) => c.id)).toEqual(['volta']);
    expect(comparacoesDaTela('m3', CAMPOS).some((x) => x.includes(':'))).toBe(false);
  });
  it('trocar a comparação guarda o que serve: do valor para "entre", de "entre" para o valor, do campo para nada', () => {
    expect(trocarOperador({ campo: 'gasto', op: 'maior', valor: '10' }, 'entre', 'decimal').valor).toEqual(['10', '']);
    expect(trocarOperador({ campo: 'gasto', op: 'entre', valor: ['10', '20'] }, 'menor', 'decimal').valor).toBe('10');
    expect(trocarOperador({ campo: 'gasto', op: 'maior', valor: { campo: 'orcado' } }, 'maior', 'decimal')).toEqual({ campo: 'gasto', op: 'maior' });
    expect(vale(trocarOperador({ campo: 'saida', op: 'menor', valor: { hoje: true } }, 'entre', 'data'))).toEqual([]);
    expect(comparacaoDa({ campo: 'gasto', op: 'maior', valor: { campo: 'orcado' } })).toBe('maior:campo');
  });
  it('um grupo dentro se edita; dentro dele, outro grupo fica para a conversa', () => {
    const [a, b, c] = [{ campo: 'gasto', op: 'maior', valor: { campo: 'orcado' } }, { campo: 'etapa', op: 'igual', valor: 'Pedido' }, { campo: 'cliente', op: 'comeca_com', valor: 'A' }];
    const se = { e: [a, { ou: [b, c] }] };
    const lido = lerCondicoes(se, CAMPOS);
    expect([lido.modo, lido.linhas.map((l) => [l.propria, l.grupo?.modo ?? null])]).toEqual(['e', [[false, null], [false, 'ou']]]);
    expect(escreverCondicoes(lido)).toEqual(se);
    expect(vale(se)).toEqual([]);
    expect(regraEmPalavras(se, CAMPOS)).toBe('Gasto maior que Orçado e (Etapa é Pedido ou Cliente começa com A)');
    expect(lerCondicoes({ e: [a, { ou: [b, { e: [a, c] }] }] }, CAMPOS).linhas[1].propria).toBe(true);
    expect(lerCondicoes({ e: [a, { nao: b }] }, CAMPOS).linhas[1].propria).toBe(true);
  });
});

describe('a tela', () => {
  let agora;
  const Tela = ({ inicio }) => { const [c, setC] = useState(inicio); agora = c; const { naGrade, depois, janela } = useCondicoes({ condicao: c, campos: CAMPOS, onChange: setC, testId: 'cond' }); return <>{naGrade}{depois}{janela}</>; };
  const clicar = (el) => act(async () => { fireEvent.click(el); });
  const digitar = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
  const lista = (nome, onde = screen) => onde.getByRole('combobox', { name: nome });

  it('comparar um campo com outro, e de um valor até outro', async () => {
    render(<Tela inicio={{ campo: 'gasto', op: 'maior', valor: '10' }} />);
    await escolherOpcao(lista(/Comparação/), 'maior que o campo');
    expect(agora).toEqual({ campo: 'gasto', op: 'maior', valor: { campo: 'orcado' } });
    expect(lista(/Outro campo/)).toBeInTheDocument();
    await escolherOpcao(lista(/Comparação/), 'entre');
    await digitar(screen.getByTestId('cond').querySelector('[data-testid="automacao-valor-de"]'), '1.000,50');
    await digitar(screen.getByTestId('cond').querySelector('[data-testid="automacao-valor-ate"]'), '2000');
    expect([agora, vale(agora)]).toEqual([{ campo: 'gasto', op: 'entre', valor: ['1000.5', '2000'] }, []]);
  });
  it('condições juntas: entram, mudam o modo, e a última que sai leva o grupo', async () => {
    render(<Tela inicio={{ campo: 'etapa', op: 'igual', valor: 'Pedido' }} />);
    await clicar(screen.getByTestId('cond-mais-grupo'));
    expect(agora.e[1].ou.length).toBe(2);
    const grupo = () => within(screen.getByRole('group', { name: 'Condições juntas' }));
    await clicar(grupo().getByTestId('cond-mais-no-grupo'));
    expect(agora.e[1].ou.length).toBe(3);
    await clicar(grupo().getByText('Vale quando uma delas for verdade'));
    expect(Object.keys(agora.e[1])).toEqual(['e']);
    for (let i = 0; i < 3; i += 1) await clicar(grupo().getByRole('button', { name: 'Tirar do grupo a condição 1' }));
    expect(agora).toEqual({ campo: 'etapa', op: 'igual', valor: 'Pedido' });
  });
});
