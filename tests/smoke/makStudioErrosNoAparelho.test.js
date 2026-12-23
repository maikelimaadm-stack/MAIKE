/** D-PROD-787 — os erros da revisão do MAK Studio que valem no aparelho: o que a tela oferece, cobra e mostra. */
import { describe, expect, it } from 'vitest';
import * as S from '../../compartilhado/makStudio/index.js';
import { informacoesDoEfeito } from '@/domain/makStudio/efeitos';
import { camposDaCondicao } from '@/domain/makStudio/montagem';
import { valorNoRegistro } from '@/domain/makStudio/usoNaTela';

const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const contexto = (o = {}) => ({ hoje: '2026-12-22', agora: '2026-12-22T12:00:00.000Z', grupos: null, ...o });
const def = (campos, mais = {}) => ({ ...S.moduloVazio('M'), campos, ...mais });

describe('registro no aparelho', () => {
  it('com a confirmação desligada, quem esperava ou já estava confirmado ainda tem saída', () => {
    const d = def([]);
    expect(S.acoesPossiveis(d, { situacao: 'aguardando_aprovacao' }, TODAS)).toEqual(['aprovar', 'recusar', 'cancelar']);
    expect(S.acoesPossiveis(d, { situacao: 'confirmado' }, TODAS)).toEqual(['cancelar']);
    expect(S.acoesPossiveis(d, { situacao: 'aberto' }, TODAS)).toEqual(['alterar', 'excluir']);
  });
  it('a cópia obrigatória que apareceu agora não trava o aparelho: quem a preenche é o servidor', () => {
    const d = def([
      { id: 'c_ok', tipo: 'sim_nao', rotulo: 'Detalhar' }, { id: 'c_v', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' },
      { id: 'c_u', tipo: 'texto_curto', rotulo: 'Unidade', obrigatorio: true, copiado_de: { vinculo: 'c_v', dado: 'unidade' }, visivel_se: { campo: 'c_ok', op: 'igual', valor: true } },
    ]);
    const anteriores = { c_ok: false, c_v: { id: 'p1', rotulo: 'Sal' }, c_u: null };
    expect(S.prepararRegistro(d, { c_ok: true }, contexto({ anteriores, copias: {} })).ok).toBe(true);
    // O cadastro foi lido e não tem o dado, ou nem há cadastro: aí falta mesmo.
    expect(S.prepararRegistro(d, { c_ok: true }, contexto({ anteriores, copias: { c_u: null } })).ok).toBe(false);
    expect(S.prepararRegistro(d, { c_ok: true, c_v: null }, contexto({ anteriores, copias: {} })).ok).toBe(false);
  });
  it('quem só vê a lista de itens a devolve igual, com um cadastro renomeado; mudada, é recusado', () => {
    const d = def([{ id: 'c_i', tipo: 'subtabela', rotulo: 'Itens', grupo_acesso: 'g_v', campos: [{ id: 'c_v', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'c_n', tipo: 'inteiro', rotulo: 'N' }] }]);
    const itens = (rotulo, c_n) => ({ c_i: [{ linha_id: 'a', valores: { c_v: { id: 'p1', rotulo }, c_n } }] });
    const mandar = (entrada) => S.prepararRegistro(d, entrada, contexto({ grupos: { g_v: 'ver' }, anteriores: itens('Sal', '1') }));
    expect(mandar(itens('Sal moído', '1'))).toMatchObject({ ok: true, valores: itens('Sal', '1') });
    expect(mandar(itens('Sal', '2')).erros[0].codigo).toBe('sem_permissao_campo');
  });
  it('o total que não diz as casas aparece como foi gravado, na lista e no formulário', () => {
    const total = { id: 'c_t', tipo: 'totalizador', rotulo: 'Total', total: { itens: 'c_i', campo: 'c_n', operacao: 'soma' } };
    const d = def([{ id: 'c_i', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'c_n', tipo: 'decimal', rotulo: 'N' }] }, total]);
    expect([valorNoRegistro(total, '1.115'), valorNoRegistro(total, '12'), valorNoRegistro({ ...total, casas: 2 }, '1.115')]).toEqual(['1,115', '12,00', '1,12']);
    const f = S.formularioDoRegistro(d, { entrada: { c_i: [{ linha_id: 'a', valores: { c_n: '1.115' } }] }, contexto: contexto(), acoes: TODAS });
    expect(f.secoes.flatMap((s) => s.grupos.flat()).find((c) => c.id === 'c_t')).toMatchObject({ valor: '1.115', casas: 4 });
  });
});

describe('o que a montagem oferece', () => {
  it('campo de várias escolhas não serve para a saída no Estoque', () => {
    const vinculo = { tipo: 'vinculo', alvo: 'produto' };
    const infos = informacoesDoEfeito(def([{ ...vinculo, id: 'c_a', rotulo: 'Um' }, { ...vinculo, id: 'c_b', rotulo: 'Vários', multiplo: true }]), 'estoque.saida');
    expect(infos.find((i) => i.id === 'produto').campos.map((c) => c.value)).toEqual(['c_a']);
  });
  it('o número automático não serve de condição', () => {
    expect(camposDaCondicao(def([{ id: 'c_n', tipo: 'numero_automatico', rotulo: 'N' }, { id: 'c_t', tipo: 'texto_curto', rotulo: 'T' }])).map((c) => c.id)).toEqual(['c_t']);
  });
});
