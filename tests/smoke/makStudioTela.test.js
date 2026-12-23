/** D-PROD-741 — o formulário, a lista e a consulta que saem só da definição, sem tela feita para o módulo. */
import { describe, expect, it } from 'vitest';
import * as S from '../../compartilhado/makStudio/index.js';
import { linhasDoStudio } from '@/domain/makStudio/listaDoStudio';
import { checklist, saidaDeMadeira } from '../apoio/definicoesDeTeste.js';

const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const contexto = (o = {}) => ({ hoje: '2026-12-22', agora: '2026-12-22T12:00:00.000Z', usuario: { id: 'u1', rotulo: 'Ana' }, grupos: null, ...o });
const carga = { c_data: '2026-12-22', c_motorista: 'João', c_especie: 'o_teca', c_quantidade: '30.5', c_preco: '250.10', c_destino: 'Serraria' };
const campos = (f) => Object.fromEntries(f.secoes.flatMap((s) => s.grupos.flat()).map((c) => [c.id, c]));

describe('formulário', () => {
  it('mostra, calcula e cobra conforme o que está preenchido; o erro só aparece depois de tentar', () => {
    const def = saidaDeMadeira();
    const vazio = S.formularioDoRegistro(def, { entrada: S.entradaInicial(def, contexto()), contexto: contexto(), acoes: TODAS });
    expect([vazio.pronto, vazio.erros, vazio.acoes]).toEqual([false, [], ['criar']]);
    expect(campos(vazio)).toMatchObject({ c_data: { controle: 'data', valor: '2026-12-22', obrigatorio: true, editavel: true }, c_motorista: { erro: null }, c_total: { calculado: true, editavel: false }, c_placa: { editavel: false } });
    expect(campos(vazio)).not.toHaveProperty('c_qual');
    const f = S.formularioDoRegistro(def, { entrada: { ...carga, c_especie: 'o_outra', c_quantidade: '-1' }, contexto: contexto(), acoes: TODAS, mostrar_erros: true });
    expect(campos(f)).toMatchObject({ c_qual: { erro: expect.stringContaining('obrigatório') }, c_quantidade: { valor: '-1', erro: expect.any(String) } });
    const certo = S.formularioDoRegistro(def, { entrada: { ...carga, c_quantidade: '61' }, contexto: contexto(), acoes: TODAS });
    expect(certo).toMatchObject({ pronto: true, pede_aprovacao: true, avisos: [{ campo: 'c_quantidade' }] });
    expect(campos(certo).c_total.valor).toBe('15256.1');
  });
  it('segue a permissão e a situação: campo que não se vê não aparece, o que só se vê não se edita', () => {
    const def = saidaDeMadeira();
    const registro = { situacao: 'aberto', numero: 7, valores: { ...carga, c_total: '7628.05' } };
    expect(campos(S.formularioDoRegistro(def, { registro, contexto: contexto({ grupos: {} }), acoes: TODAS }))).not.toHaveProperty('c_preco');
    expect(campos(S.formularioDoRegistro(def, { registro, contexto: contexto({ grupos: { g_valores: 'ver' } }), acoes: TODAS }))).toMatchObject({ c_preco: { valor: '250.10', editavel: false }, c_numero: { valor: 7 }, c_destino: { editavel: true } });
    const confirmado = S.formularioDoRegistro(def, { registro: { ...registro, situacao: 'confirmado' }, contexto: contexto(), acoes: TODAS });
    expect([confirmado.acoes, campos(confirmado).c_destino.editavel]).toEqual([['cancelar'], false]);
    expect(S.acoesPossiveis(def, { situacao: 'aguardando_aprovacao' }, TODAS)).toEqual(['aprovar', 'recusar', 'cancelar']);
    expect(S.acoesPossiveis(checklist(), { situacao: 'aberto' }, TODAS)).toEqual(['alterar', 'excluir']);
  });
  it('itens: cada linha com os próprios campos, erros no lugar certo e a soma pronta', () => {
    const def = checklist();
    const f = S.formularioDoRegistro(def, {
      entrada: { c_maquina: { id: 'm1', rotulo: 'Trator' }, c_horimetro: '10', c_itens: [{ linha_id: 'l1', valores: { i_item: 'Óleo', i_ok: true, i_minutos: '5' } }, { linha_id: 'l2', valores: { i_item: 'Pneu', i_ok: false, i_minutos: '7' } }] },
      contexto: contexto(), acoes: TODAS, mostrar_erros: true,
    });
    const { c_itens, c_minutos } = campos(f);
    expect(c_minutos.valor).toBe('12');
    expect(c_itens.itens.map((l) => l.campos.map((c) => c.id))).toEqual([['i_item', 'i_ok', 'i_minutos'], ['i_item', 'i_ok', 'i_minutos', 'i_problema']]);
    expect(c_itens.itens[1].campos.find((c) => c.id === 'i_problema').erro).toMatch(/obrigatório/);
  });
  it('trocar o cadastro traz as cópias dele e limpa o que não serve mais', () => {
    const def = saidaDeMadeira();
    expect(S.escolherCadastro(def, 'c_veiculo', { id: 'm1', rotulo: 'Caminhão', dados: { placa: 'ABC1D23' } }, {})).toEqual({ entrada: { c_veiculo: { id: 'm1', rotulo: 'Caminhão' } }, copias: { c_placa: 'ABC1D23' } });
    expect(S.escolherCadastro(def, 'c_veiculo', null, {})).toEqual({ entrada: { c_veiculo: null }, copias: { c_placa: null } });
    def.campos.push({ id: 'c_comb', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'c_veiculo', lista: 'combustiveis' } });
    const trocar = (listas) => S.escolherCadastro(def, 'c_veiculo', { id: 'm1', rotulo: 'C', listas }, { c_comb: { id: 'p2', rotulo: 'G' } }).entrada;
    expect([trocar({ combustiveis: ['p1'] }).c_comb, 'c_comb' in trocar({ combustiveis: ['p2'] }), 'c_comb' in trocar({})]).toEqual([null, false, false]);
  });
});

describe('lista e consulta', () => {
  const def = saidaDeMadeira();
  const registro = (id, numero, valores, situacao = 'aberto') => ({ id, numero, situacao, criado_em: '2026-12-22T12:00:00.000Z', valores: { ...carga, ...valores } });
  const registros = [registro('a', 1, { c_quantidade: '9', c_destino: 'Pátio Norte' }), registro('b', 2, { c_quantidade: '100', c_especie: 'o_eucalipto' }), registro('c', 3, { c_quantidade: '30.5' }, 'confirmado'), registro('d', null, { c_quantidade: null, c_data: '2026-12-25' })];
  const ids = (pedido, pagina = { limite: 50 }) => {
    const p = S.prepararConsulta(def, null, pedido);
    return p.ok ? S.consultarRegistros(def, registros, p.consulta, pagina).registros.map((r) => r.id).join('') : p.mensagem;
  };
  it('colunas, filtros e totais saem da definição, sem o que a pessoa não vê', () => {
    const tudo = S.listaDoModulo(def, null);
    expect(tudo.colunas.map((c) => c.id)).toEqual(['c_numero', 'c_data', 'c_motorista', 'c_veiculo', 'c_placa', 'c_especie', 'c_qual', 'c_quantidade']);
    expect(tudo.filtros.map((c) => c.id)).toContain('c_total');
    expect(S.listaDoModulo(def, {}).filtros.map((c) => c.id)).not.toContain('c_total');
    expect(tudo.pesquisa).toEqual(['Motorista', 'Destino']);
    expect([S.celula(def.campos[5], 'o_teca').texto, S.celula(def.campos[7], '30.5'), S.celula(def.campos[11], [{}, {}]).valor]).toEqual(['Teca', { controle: 'numero', valor: '30.5', texto: null, cor: null }, 2]);
  });
  it('procura sem acento, filtra, ordena número como número e deixa o vazio no fim', () => {
    expect(ids({})).toBe('dcba');
    expect(ids({ busca: 'PATIO nor' })).toBe('a');
    expect(ids({ situacoes: ['confirmado'] })).toBe('c');
    expect(ids({ ordem: { campo: 'c_quantidade', direcao: 'asc' } })).toBe('acbd');
    expect(ids({ ordem: { campo: 'c_quantidade', direcao: 'desc' } })).toBe('bcad');
    expect(ids({ filtros: [{ campo: 'c_quantidade', op: 'maior_igual', valor: '30.5' }] })).toBe('cb');
    expect(ids({ filtros: [{ campo: 'c_quantidade', op: 'vazio' }] })).toBe('d');
    expect(ids({ filtros: [{ campo: 'c_especie', op: 'em', valor: ['o_eucalipto'] }, { campo: 'c_data', op: 'igual', valor: '2026-12-22' }] })).toBe('b');
    expect([ids({}, { limite: 2 }), ids({}, { limite: 2, cursor: 'c' })]).toEqual(['dc', 'ba']);
  });
  it('recusa filtro em campo que não aceita, valor torto e campo que a pessoa não vê', () => {
    expect(ids({ filtros: [{ campo: 'c_obs', op: 'igual', valor: 'x' }] })).toMatch(/não pode ser usado para filtrar/);
    expect(ids({ filtros: [{ campo: 'c_especie', op: 'maior_igual', valor: 'o_teca' }] })).toMatch(/não aceita este filtro/);
    expect(ids({ filtros: [{ campo: 'c_data', op: 'igual', valor: '2026-02-31' }] })).toMatch(/formato certo/);
    expect(S.prepararConsulta(def, {}, { ordem: { campo: 'c_total', direcao: 'asc' } })).toMatchObject({ ok: false, campo: 'c_total' });
    expect(S.prepararConsulta(def, {}, { filtros: [{ campo: 'c_total', op: 'vazio' }] })).toMatchObject({ ok: false });
  });
  it('cinco mil registros no aparelho respondem na hora', () => {
    const muitos = Array.from({ length: 5000 }, (_, i) => registro(`r${i}`, i + 1, { c_quantidade: `${i % 97}.5`, c_destino: `Destino ${i % 50}` }));
    const { consulta } = S.prepararConsulta(def, null, { busca: 'destino 7', ordem: { campo: 'c_quantidade', direcao: 'asc' } });
    const t = performance.now();
    expect(S.consultarRegistros(def, muitos, consulta, { limite: 50 }).registros).toHaveLength(50);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

describe('lista de quem cria', () => {
  it('automação e relatório são definições, mas não módulos: ficam fora desta lista (D-PROD-736)', () => {
    const d = (id, tipo) => ({ id, tipo, nome: id, situacao: 'publicado', versao_teste: 1, versao_real: 1, modulos: [], sem_internet: false, registros: 0, alterado_em: null });
    expect(linhasDoStudio([d('m', 'modulo'), d('a', 'automacao'), d('r', 'relatorio')]).map((l) => l.id)).toEqual(['m']);
  });
  it('campos criados num cadastro ficam na lista, com o nome do cadastro (D-PROD-749)', () => {
    const d = (id, tipo, o = {}) => ({ id, tipo, nome: id, situacao: 'publicado', versao_teste: 1, versao_real: 1, modulos: [], sem_internet: true, registros: 0, alterado_em: null, ...o });
    expect(linhasDoStudio([d('m', 'modulo'), d('x', 'extensao', { alvo: 'produto' }), d('a', 'automacao')]).map((l) => [l.tipo, l.nome])).toEqual([['modulo', 'm'], ['extensao', 'Produtos']]);
  });
});
