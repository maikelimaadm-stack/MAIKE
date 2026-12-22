/** D-PROD-760 — as regras puras do lançamento único do abastecimento (sem React e sem rede). */
import { describe, expect, it } from 'vitest';
import {
  confirmacaoPedida,
  corpoDoLancamento,
  erroDaLeitura,
  escolherAtividade,
  escolherMaquina,
  escolherSetor,
  lancamentoDoRegistro,
  lancamentoNovo,
  mudancasDaCorrecao,
  opcoesComORegistro,
  validarLancamento,
} from '@/lib/abastecimentoLancamento';

const HOJE = '2026-12-22';
const OPCOES = {
  maquinas: [{ id: 'm1', nome: 'TRATOR', medidor: { tipo: 'HORIMETRO' } }, { id: 'm2', nome: 'MOTOSSERRA', medidor: { tipo: 'SEM_MEDIDOR' } }],
  responsaveis: [{ id: 'f1', nome: 'ANA' }, { id: 'f2', nome: 'BRUNO' }],
  atividades: [
    { maquina_servico_id: 'ms1', bem_id: 'm1', nome: 'ROÇADA', setor_id: 's1', area_id: 'a1', operador_id: 'f1' },
    { maquina_servico_id: 'ms2', bem_id: 'm1', nome: 'ROÇADA', setor_id: 's2', area_id: 'a3', operador_id: 'f2' },
  ],
  setores: [{ id: 's1', nome: 'NORTE' }, { id: 's2', nome: 'SUL' }],
  areas: [{ id: 'a1', nome: '12 A', setor_id: 's1' }, { id: 'a3', nome: '07', setor_id: 's2' }],
  combustiveis: [{ id: 'p1', nome: 'DIESEL', unidade: 'L', controla_lote: false, depositos: [{ id: 'd1', nome: 'SEDE' }] }],
};
const DETALHE = {
  id: 'ab-1', data_operacional: '2026-12-20', bem: { id: 'm9', nome: 'VENDIDA' }, medidor: { tipo: 'HORIMETRO', leitura: '5012.5000' }, produto: { id: 'p9', nome: 'S500' }, unidade: 'L',
  local_estoque: { id: 'd9', nome: 'ANTIGO' }, quantidade: '80.5000', tanque_cheio: true, observacao: null, responsavel: { id: 'f9', nome: 'SAIU' },
  atividade: { maquina_servico_id: 'ms9', nome: 'GRADAGEM', area_id: 'a9' }, setor: { id: 's9', nome: 'X' }, area: { id: 'a9', nome: 'Y' },
};

describe('D-PROD-760 — uma escolha puxa a outra', () => {
  it('o que só tem um já vem; no mapa, a máquina e a atividade vêm escolhidas com o lugar e quem está com ela', () => {
    expect(lancamentoNovo(HOJE, OPCOES)).toMatchObject({ data_operacional: HOJE, produto_id: 'p1', local_estoque_id: 'd1', responsavel_id: '', bem_id: '' });
    expect(lancamentoNovo(HOJE, OPCOES, 'ms2')).toMatchObject({ bem_id: 'm1', maquina_servico_id: 'ms2', setor_id: 's2', area_id: 'a3', responsavel_id: 'f2', produto_id: 'p1' });
  });

  it('máquina com duas atividades abertas: nenhuma vem escolhida; tirar a atividade tira o lugar que veio dela', () => {
    const f = escolherMaquina(lancamentoNovo(HOJE, OPCOES), OPCOES, 'm1');
    expect(f.maquina_servico_id).toBe('');
    const com = escolherAtividade(f, OPCOES, 'ms1');
    expect(com).toMatchObject({ setor_id: 's1', area_id: 'a1', responsavel_id: 'f1' });
    expect(escolherAtividade(com, OPCOES, '')).toMatchObject({ setor_id: '', area_id: '', responsavel_id: 'f1' });
  });

  it('o responsável que a pessoa escolheu não é trocado pela atividade; trocar o setor limpa a área de outro setor', () => {
    const f = { ...lancamentoNovo(HOJE, OPCOES), responsavel_id: 'f2', responsavel_sugerido: false };
    expect(escolherAtividade({ ...f, bem_id: 'm1' }, OPCOES, 'ms1').responsavel_id).toBe('f2');
    expect(escolherSetor({ ...f, setor_id: 's1', area_id: 'a1' }, OPCOES, 's2').area_id).toBe('');
    expect(escolherSetor({ ...f, setor_id: 's1', area_id: 'a1' }, OPCOES, 's1').area_id).toBe('a1');
  });
});

describe('D-PROD-760 — a leitura do medidor', () => {
  const f = { ...lancamentoNovo(HOJE, OPCOES, 'ms1'), quantidade: '80', medidor_leitura: '4.999' };
  it('menor que a última só é erro quando a última é de um dia antes', () => {
    expect(erroDaLeitura(f, { leitura: '5000.0000', data: '2026-12-21' }, 'h')).toBe('Menor que a última leitura (5.000 h em 21/12/2026).');
    expect(erroDaLeitura(f, { leitura: '5000.0000', data: HOJE }, 'h')).toBeNull();
    expect(erroDaLeitura(f, null, 'h')).toBeNull();
  });
  it('vazia num medidor pede certeza; sem medidor não pede nada', () => {
    expect(validarLancamento({ ...f, medidor_leitura: '' }, OPCOES, { hoje: HOJE })).toEqual({ erros: {}, semLeitura: true });
    const semMedidor = { ...escolherMaquina(f, OPCOES, 'm2') };
    expect(validarLancamento(semMedidor, OPCOES, { hoje: HOJE })).toEqual({ erros: {}, semLeitura: false });
    expect(corpoDoLancamento('emp-1', { ...semMedidor, medidor_leitura: '10' }, OPCOES).medidor_leitura).toBeNull();
  });
});

describe('D-PROD-760 — corrigir', () => {
  it('o que saiu das listas (vendida, inativado, atividade concluída) continua no registro: mudar a quantidade manda só ela', () => {
    const o = opcoesComORegistro(OPCOES, DETALHE);
    const antes = lancamentoDoRegistro(DETALHE);
    expect(antes).toMatchObject({ quantidade: '80,5', medidor_leitura: '5.012,5' });
    const depois = { ...antes, quantidade: '90' };
    expect(validarLancamento(depois, o, { hoje: HOJE }).erros).toEqual({});
    const corpo = (/** @type {any} */ x) => corpoDoLancamento('emp-1', x, o);
    expect(mudancasDaCorrecao(corpo(depois), corpo(antes))).toEqual({ quantidade: '90' });
    expect(mudancasDaCorrecao(corpo(antes), corpo(antes))).toBeNull();
    expect(mudancasDaCorrecao(corpo({ ...antes, area_id: '' }), corpo(antes))).toEqual({ area_id: null });
  });
  it('a confirmação vai junto da mudança', () => {
    const o = opcoesComORegistro(OPCOES, DETALHE);
    const antes = lancamentoDoRegistro(DETALHE);
    expect(mudancasDaCorrecao(corpoDoLancamento('emp-1', { ...antes, medidor_leitura: '' }, o, { sem_leitura: true }), corpoDoLancamento('emp-1', antes, o))).toEqual({ medidor_leitura: null, sem_leitura: true });
    expect(confirmacaoPedida({ code: 'ABASTECIMENTO_REPETIDO' })).toBe('confirmar_repetido');
    expect(confirmacaoPedida({ code: 'MEDIDOR_LEITURA_INVALIDA', reason: 'salto_grande' })).toBe('confirmar_salto');
    expect(confirmacaoPedida({ code: 'MEDIDOR_LEITURA_INVALIDA', reason: 'obrigatoria' })).toBeNull();
  });
});
