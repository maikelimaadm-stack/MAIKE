/** D-PROD-803 — a automação deixa pronto um registro num módulo criado, montado pela tela. */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { escolherOpcao } from './fixtures/gestaoBackendFake.js';
import * as relatorios from '@/services/makRelatoriosService';
import EtapaEntao from '@/components/makAutomacoes/EtapaEntao';
import { acertarAcoes, escolherOlhar, lancamentosPossiveis, opcoesDoOlhar, propostaNova } from '@/domain/makAutomacoes/editor';
import { aplicarNaAutomacao, automacaoVazia, camposDaRegra, conferirAutomacao } from '../../compartilhado/plataforma/automacoes/index.js';

vi.mock('@/apis/mak-studio', async (original) => ({ ...await original(), operacoesDoStudio: { opcoes: vi.fn(async () => ({ itens: [{ id: 'u1', rotulo: 'João' }] })) } }));

const VISITA = 'studio.v1.criar';
const existe = /** @type {any} */ ({
  ...EXISTE,
  fontes: { ...EXISTE.fontes, 'studio.p1': { nome: 'Pedidos', modulo: 'studio', natureza: 'cadastro', registro: 'studio.p1', chave: ['registro'], periodo_livre: true, datas: [], campos: [{ id: 'registro', nome: 'Código do registro', tipo: 'texto', interno: true }, { id: 'c_cliente', nome: 'Cliente', tipo: 'texto' }, { id: 'c_volumes', nome: 'Volumes', tipo: 'inteiro' }, { id: 'c_resp', nome: 'Responsável (código)', tipo: 'texto', interno: true, alvo: 'usuario', rotulo: 'Responsável' }] } },
  operacoes: {
    ...EXISTE.operacoes,
    [VISITA]: { nome: 'Lançar em Visitas', lanca_em: 'Visitas', modulo: 'studio', campos: {
      c_data: { nome: 'Data', especie: 'data', obrigatorio: true }, c_pedido: { nome: 'Pedido', especie: 'vinculo', obrigatorio: false, alvo: 'modulo:p1' }, c_resp: { nome: 'Responsável', especie: 'vinculo', obrigatorio: false, alvo: 'usuario' },
      c_nota: { nome: 'Nota', especie: 'texto', obrigatorio: true }, c_volumes: { nome: 'Volumes', especie: 'numero', obrigatorio: false, casas: 0 }, c_tipo: { nome: 'Tipo', especie: 'opcao', obrigatorio: false, opcoes: [{ id: 'o_a', nome: 'Entrega' }, { id: 'o_b', nome: 'Coleta' }] },
      c_ok: { nome: 'Conferido', especie: 'logico', obrigatorio: false, automatico: 'Não' },
    } },
    'studio.v2.criar': { nome: 'Lançar em Fotos', lanca_em: 'Fotos', modulo: 'studio', impede: 'Foto', campos: {} },
  },
});
const fazer = (doc, alteracoes) => { const r = /** @type {any} */ (aplicarNaAutomacao(doc, alteracoes)); if (!r.ok) throw new Error(JSON.stringify(r)); return r.definicao; };
const olhando = (escolha) => { const d = fazer(automacaoVazia('Teste'), [{ op: 'no_horario', hora: 7 }]); const e = fazer(d, escolherOlhar(d, existe, escolha)); return fazer(e, acertarAcoes(e, existe)); };
const propondo = (escolha) => { const d = olhando(escolha); return fazer(d, [{ op: 'remover_acao', id: d.entao[0].id }, { op: 'propor', proposta: propostaNova(d, existe, VISITA) }]); };
const problemas = (doc) => conferirAutomacao(doc, { existe }).problemas.filter((p) => p.caminho.startsWith('entao')).map((p) => p.mensagem);
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const montar = (/** @type {React.ReactElement} */ tela) => { vi.spyOn(relatorios, 'listarRelatorios').mockResolvedValue([]); return render(<QueryClientProvider client={new QueryClient()}>{tela}</QueryClientProvider>); };

describe('o que os dados já respondem', () => {
  it('nasce ligado ao registro, ao mesmo responsável e ao mesmo número; falta só o que ninguém sabe', () => {
    const d = propondo('f:studio.p1');
    expect(d.entao[0]).toMatchObject({ titulo: 'Visitas: {c_cliente}', operacao: VISITA, corpo: { c_data: { hoje: true }, c_pedido: { campo: 'registro' }, c_resp: { campo: 'c_resp' }, c_volumes: { campo: 'c_volumes' } } });
    expect(problemas(d)).toEqual(['preencha "Nota"']);
  });
  it('trocar os dados tira só o que citava os antigos', () => {
    const d = propondo('f:studio.p1');
    const com = fazer(d, [{ op: 'propor', proposta: { id: d.entao[0].id, corpo: { ...d.entao[0].corpo, c_nota: { texto: 'Levar {c_cliente}' }, c_tipo: 'o_a' } } }]);
    const outra = fazer(com, escolherOlhar(com, existe, 'f:patrimonio.bens'));
    const certo = fazer(outra, acertarAcoes(outra, existe));
    expect(certo.entao[0].tipo).toBe('propor');
    expect(Object.keys(certo.entao[0].corpo).sort()).toEqual(['c_data', 'c_tipo']);
    expect(certo.entao[0].titulo).not.toContain('c_cliente');
  });
  it('só o horário também serve, com o dia; o módulo que pede foto não aparece', () => {
    const d = propondo('');
    expect([d.olhar, d.entao[0].titulo]).toEqual([null, 'Visitas: {dia}']);
    expect(opcoesDoOlhar(d, existe)[0]).toEqual({ value: '', label: 'Nada, só o horário' });
    expect(lancamentosPossiveis(d, existe).map((o) => o.label)).toEqual(['Visitas']);
    expect(lancamentosPossiveis(olhando('f:patrimonio.bens'), existe).map((o) => o.label)).toEqual(['Manutenção', 'Visitas']);
  });
});

describe('a tela', () => {
  let doc;
  const clicar = (el) => act(async () => { fireEvent.click(el); });
  const Tela = ({ inicio }) => {
    const [d, setD] = React.useState(inicio);
    doc = d;
    return <EtapaEntao mesa={/** @type {any} */ ({ doc: d, existe, empresaId: 'e1', campos: camposDaRegra(d, existe), pessoas: [] })} mudar={(a) => setD(fazer(d, a))} />;
  };
  const lista = (nome) => screen.getByRole('combobox', { name: nome });

  it('campo que saiu do módulo é dito e dá para tirar, sem mexer nos outros', async () => {
    const d = propondo('f:studio.p1');
    montar(<Tela inicio={{ ...d, entao: [{ ...d.entao[0], corpo: { ...d.entao[0].corpo, c_antigo: 'x' } }] }} />);
    const aviso = screen.getByTestId('automacao-campos-sairam');
    expect(aviso).toHaveTextContent('1 campo preenchido aqui saiu do módulo');
    await clicar(within(aviso).getByRole('button', { name: 'Tirar' }));
    expect(doc.entao[0].corpo).toEqual(d.entao[0].corpo);
    expect(screen.queryByTestId('automacao-campos-sairam')).toBeNull();
  });
  it('de aviso para registro pronto, campo a campo, até não faltar nada', async () => {
    montar(<Tela inicio={olhando('f:studio.p1')} />);
    await clicar(screen.getByRole('radio', { name: 'Deixar pronto' }));
    expect(doc.entao[0].operacao).toBe(VISITA);
    await escolherOpcao(lista('Nota'), 'Escrever');
    fireEvent.change(screen.getByTestId('automacao-texto-c_nota'), { target: { value: 'Levar para {Cliente}' } });
    expect(doc.entao[0].corpo.c_nota).toEqual({ texto: 'Levar para {c_cliente}' });
    await escolherOpcao(lista('Volumes'), 'Sempre o mesmo');
    fireEvent.change(screen.getByTestId('automacao-valor-c_volumes'), { target: { value: '3' } });
    expect(doc.entao[0].corpo.c_volumes).toBe('3');
    await clicar(screen.getByTestId('automacao-outro-campo'));
    await clicar(await screen.findByText('Tipo'));
    await escolherOpcao(lista('Tipo'), 'Coleta');
    expect(doc.entao[0].corpo.c_tipo).toBe('o_b');
    await escolherOpcao(lista('Volumes'), 'Deixar vazio');
    expect('c_volumes' in doc.entao[0].corpo).toBe(false);
    expect(problemas(doc)).toEqual([]);
  });
  it('de uma lista de máquinas, escolhe entre a manutenção e o módulo', async () => {
    montar(<Tela inicio={olhando('f:patrimonio.bens')} />);
    await clicar(screen.getByRole('radio', { name: 'Deixar pronto' }));
    expect(doc.entao[0].operacao).toBe('manutencao.confirmar');
    await escolherOpcao(lista('O que fica pronto'), 'Visitas');
    expect(doc.entao[0].operacao).toBe(VISITA);
    expect(within(document.body).queryByText('Descrição da manutenção')).toBeNull();
  });
});
