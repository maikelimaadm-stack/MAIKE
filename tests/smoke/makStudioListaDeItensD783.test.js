/** D-PROD-783 — lista de itens e totais: as operações do item, a aposentadoria, o que depende de outro cadastro do item, e o que a tela monta. Dados inventados. */
import { beforeEach, describe, expect, it } from 'vitest';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { MODELOS_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import * as S from '../../compartilhado/makStudio/index.js';
import { ondeSeUsa } from '../../compartilhado/makStudio/ondeSeUsa.js';
import { criarArmazemEmMemoria, criarServicoDeDefinicoes, criarServicoDeRegistros } from '../../compartilhado/makStudio/servico/index.js';
import { comRecibo } from '../apoio/definicoesDeTeste.js';
import { alteracoesDoCampoDoItem, alteracoesDoTotal, comTotaisEmDia, dependenciasPossiveis, herdaDoItem, novaListaDeItens, unidadesDoTipo } from '@/domain/makStudio/listaDeItens';
import { fichaDoRegistro } from '@/domain/makStudio/fichaDoRegistro';
import { camposParaConta, gruposHerdados, medidaDaConta } from '@/domain/makStudio/montagem';
import { usosEmPalavras } from '@/domain/makStudio/textosDoStudio';

const ITENS = () => ({
  id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [
    { id: 'i_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true },
    { id: 'i_qtd', tipo: 'quantidade', rotulo: 'Quantidade' },
    { id: 'i_preco', tipo: 'monetario', rotulo: 'Preço' },
    { id: 'i_valor', tipo: 'formula', rotulo: 'Valor', grandeza: 'dinheiro', formula: { op: 'multiplicar', args: [{ campo: 'i_qtd' }, { campo: 'i_preco' }] } },
    { id: 'i_un', tipo: 'lista', rotulo: 'Unidade', opcoes: [{ id: 'o_kg', rotulo: 'kg' }, { id: 'o_sc', rotulo: 'Saca' }] },
  ],
});
const TOTAL = () => ({ id: 'c_total', tipo: 'totalizador', rotulo: 'Total', grandeza: 'dinheiro', casas: 2, total: { itens: 'c_itens', campo: 'i_valor', operacao: 'soma' } });
const nota = (...mais) => ({ formato: 1, tipo: 'modulo', nome: 'Nota', campos: [ITENS(), TOTAL(), ...mais] });
const mudar = (d, alteracoes, publicados = []) => S.aplicarAlteracoes(d, alteracoes, { publicados });
const nosItens = (d) => d.campos.find((c) => c.id === 'c_itens').campos;
const conferir = (d) => S.conferirModulo(d, { catalogo: CATALOGO_DO_MAIKE }).problemas.map((p) => p.mensagem);
/** O dinheiro sai com espaço que não quebra. */
const comEspaco = (v) => JSON.parse(JSON.stringify(v).replaceAll('\u00a0', ' '));
const CTX = { hoje: '2026-12-23', agora: '2026-12-23T12:00:00.000Z' };

describe('operações do campo de dentro do item', () => {
  it('inclui, altera, move, e mexe nas opções; o que não é lista ou não existe é recusado inteiro', () => {
    const r = mudar(nota(), [
      { op: 'adicionar_campo_do_item', lista: 'c_itens', campo: { tipo: 'texto_curto', rotulo: 'Marca' }, antes_de: 'i_qtd' },
      { op: 'alterar_campo_do_item', lista: 'c_itens', campo: 'i_qtd', dados: { obrigatorio: true, casas: 2 } },
      { op: 'mover_campo_do_item', lista: 'c_itens', campo: 'i_un', antes_de: 'i_preco' },
      { op: 'adicionar_opcao_do_item', lista: 'c_itens', campo: 'i_un', opcao: { rotulo: 'Caixa' } },
      { op: 'ordenar_opcoes_do_item', lista: 'c_itens', campo: 'i_un', ordem: ['o_caixa', 'o_kg', 'o_sc'] },
      { op: 'alterar_opcao_do_item', lista: 'c_itens', campo: 'i_un', opcao: 'o_sc', dados: { inativa: true } },
    ]);
    expect(r).toMatchObject({ ok: true, criados: ['c_marca', 'o_caixa'] });
    expect(nosItens(r.definicao).map((c) => c.id)).toEqual(['i_nome', 'c_marca', 'i_qtd', 'i_un', 'i_preco', 'i_valor']);
    expect(nosItens(r.definicao)[2]).toMatchObject({ obrigatorio: true, casas: 2 });
    expect(nosItens(r.definicao)[3].opcoes).toEqual([{ id: 'o_caixa', rotulo: 'Caixa' }, { id: 'o_kg', rotulo: 'kg' }, { id: 'o_sc', rotulo: 'Saca', inativa: true }]);
    expect(conferir(r.definicao)).toEqual([]);
    const recusado = (a) => mudar(nota({ id: 'c_x', tipo: 'texto_curto', rotulo: 'X' }), [a]).problemas?.[0].codigo;
    expect(recusado({ op: 'adicionar_campo_do_item', lista: 'c_x', campo: { tipo: 'inteiro', rotulo: 'N' } })).toBe('nao_e_lista');
    expect(recusado({ op: 'remover_campo_do_item', lista: 'c_nada', campo: 'i_qtd' })).toBe('nao_encontrado');
    expect(recusado({ op: 'remover_campo_do_item', lista: 'c_itens', campo: 'c_total' })).toBe('nao_encontrado');
    expect(recusado({ op: 'alterar_campo_do_item', lista: 'c_itens', campo: 'i_qtd', dados: { id: 'outro' } })).toBe('fixo');
  });
  it('retirar: o que já foi publicado se aposenta e volta; o que nunca foi some de vez', () => {
    const publicados = S.camposPublicados(nota());
    expect(publicados).toEqual(['c_itens', 'c_itens.i_nome', 'c_itens.i_qtd', 'c_itens.i_preco', 'c_itens.i_valor', 'c_itens.i_un', 'c_total']);
    const fora = mudar(nota(), [{ op: 'remover_campo_do_item', lista: 'c_itens', campo: 'i_un' }], publicados).definicao;
    expect(nosItens(fora).at(-1)).toMatchObject({ id: 'i_un', aposentado: true });
    expect(S.compararVersoes(nota(), fora)).toMatchObject([{ nivel: 'atencao', codigo: 'aposentado', campo: 'c_itens.i_un' }]);
    expect(S.impedemPublicar(S.compararVersoes(nota(), fora))).toEqual([]);
    expect(mudar(fora, [{ op: 'reativar_campo_do_item', lista: 'c_itens', campo: 'i_un' }]).definicao).toEqual(nota());
    // Um campo do módulo com o mesmo código, já publicado, não aposenta o do item.
    const nunca = mudar(nota(), [{ op: 'remover_campo_do_item', lista: 'c_itens', campo: 'i_un' }], ['i_un', 'c_itens']).definicao;
    expect(nosItens(nunca)).toHaveLength(4);
    expect(S.compararVersoes(nota(), nunca)).toMatchObject([{ nivel: 'incompativel', codigo: 'removido', campo: 'c_itens.i_un' }]);
  });
  it('o retirado não ocupa o lugar de um campo novo, e a lista não fica sem nenhum', () => {
    const d = nota();
    d.campos = [{ ...ITENS(), campos: [...Array.from({ length: 20 }, (_, i) => ({ id: `i_${i}x`, tipo: 'texto_curto', rotulo: `C${i}` })), { id: 'i_velho', tipo: 'texto_curto', rotulo: 'Velho', aposentado: true }] }];
    expect(conferir(d)).toEqual([]);
    d.campos[0].campos.push({ id: 'i_outro', tipo: 'texto_curto', rotulo: 'Outro' });
    expect(conferir(d)).toEqual(['aceita até 20 campos por item']);
    d.campos[0].campos = [{ id: 'i_velho', tipo: 'texto_curto', rotulo: 'Velho', aposentado: true }];
    expect(conferir(d)).toEqual(['todos os campos de "Itens" foram retirados; crie ou traga de volta pelo menos um']);
  });
  it('retirar um campo em uso diz quem ficou sem ele, pelo nome', () => {
    const semValor = mudar(nota(), [{ op: 'remover_campo_do_item', lista: 'c_itens', campo: 'i_valor' }], S.camposPublicados(nota())).definicao;
    expect(conferir(semValor)[0]).toBe('"Total" usa "Valor", que foi retirado em "Itens"');
    const semPreco = mudar(nota(), [{ op: 'remover_campo_do_item', lista: 'c_itens', campo: 'i_preco' }], S.camposPublicados(nota())).definicao;
    expect(conferir(semPreco)[0]).toBe('a conta de "Valor" usa "Preço", que foi retirado');
    expect([usosEmPalavras(nota(), 'c_itens.i_valor'), usosEmPalavras(nota(), 'c_itens.i_preco'), usosEmPalavras(nota(), 'c_itens')]).toEqual(['"Total"', '"Valor"', '"Total"']);
  });
  it('o campo do módulo e o do item com o mesmo código não se confundem ao dizer onde se usa', () => {
    const d = { campos: [{ id: 'c_i', tipo: 'subtabela', rotulo: 'I', campos: [{ id: 'c_v', tipo: 'inteiro', rotulo: 'V' }] }, { id: 'c_v', tipo: 'inteiro', rotulo: 'V' }, { id: 'c_t', tipo: 'totalizador', rotulo: 'T', total: { itens: 'c_i', campo: 'c_v' } }, { id: 'c_f', tipo: 'formula', rotulo: 'F', formula: { op: 'somar', args: [{ campo: 'c_v' }, { agregar: 'contagem', tabela: 'c_i', onde: { campo: 'c_v', op: 'maior', valor: '1' } }] } }] };
    expect([ondeSeUsa(d, 'c_v').campos.map((c) => c.id), ondeSeUsa(d, 'c_i.c_v').campos.map((c) => c.id), ondeSeUsa(d, 'c_i').campos.map((c) => c.id)]).toEqual([['c_f'], ['c_t', 'c_f'], ['c_t', 'c_f']]);
  });
});

describe('o que a tela monta', () => {
  it('uma lista nova: cada nome vira um campo do tipo que ele sugere, só com o que cabe num item', () => {
    const [a] = novaListaDeItens({ rotulo: ' Produtos ', nomes: 'Produto\nQuantidade\n\nPreço\nFoto\nTipo\nQuantidade', obrigatorio: true, secao: 's_a' });
    expect(a).toMatchObject({ op: 'adicionar_campo', secao: 's_a', campo: { tipo: 'subtabela', rotulo: 'Produtos', obrigatorio: true } });
    expect(a.campo.campos).toEqual([
      { id: 'i_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'i_quantidade', tipo: 'quantidade', rotulo: 'Quantidade' }, { id: 'i_preco', tipo: 'monetario', rotulo: 'Preço' },
      { id: 'i_foto', tipo: 'texto_curto', rotulo: 'Foto' }, { id: 'i_tipo', tipo: 'texto_curto', rotulo: 'Tipo' },
    ]);
  });
  it('o campo do item: novo, e depois só o que mudou', () => {
    const f = { rotulo: 'Peso', tipo: 'peso', alvo: '', obrigatorio: true, ajuda: '', opcoes: '', unidade: 't', casas: '1', depende: '', montado: {} };
    const [nova] = alteracoesDoCampoDoItem(ITENS(), null, f);
    expect(nova).toEqual({ op: 'adicionar_campo_do_item', lista: 'c_itens', campo: { id: 'i_peso', tipo: 'peso', rotulo: 'Peso', obrigatorio: true, unidade: 't', casas: 1 } });
    expect(alteracoesDoCampoDoItem(ITENS(), nova.campo, f)).toEqual([]);
    expect(alteracoesDoCampoDoItem(ITENS(), nova.campo, { ...f, unidade: 'kg', casas: '', obrigatorio: false })).toMatchObject([{ op: 'alterar_campo_do_item', campo: 'i_peso', dados: { unidade: null, casas: null, obrigatorio: null } }]);
    expect([unidadesDoTipo('volume'), unidadesDoTipo('monetario'), unidadesDoTipo('texto_curto')]).toEqual([['L', 'mL', 'm³'], [], []]);
    const un = ITENS().campos[4];
    const daLista = { rotulo: 'Unidade', tipo: 'lista', alvo: '', obrigatorio: false, ajuda: '', unidade: '', casas: '', depende: '', montado: {} };
    expect(alteracoesDoCampoDoItem(ITENS(), un, { ...daLista, opcoes: 'kg\nSaca' })).toEqual([]);
    const ops = alteracoesDoCampoDoItem(ITENS(), un, { ...daLista, opcoes: 'Caixa\nkg' });
    expect(nosItens(mudar(nota(), ops).definicao)[4].opcoes).toEqual([{ id: 'o_caixa', rotulo: 'Caixa' }, { id: 'o_kg', rotulo: 'kg' }, { id: 'o_sc', rotulo: 'Saca', inativa: true }]);
  });
  it('o total herda medida e casas do campo que usa, e acompanha quando elas mudam', () => {
    const base = { formato: 1, tipo: 'modulo', nome: 'Carga', campos: [{ id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_peso', tipo: 'peso', rotulo: 'Peso', unidade: 't', casas: 1 }, { id: 'i_n', tipo: 'inteiro', rotulo: 'N' }, { id: 'i_q', tipo: 'quantidade', rotulo: 'Q' }] }] };
    const novo = (operacao, campo) => alteracoesDoTotal(base, null, { rotulo: `T ${operacao}`, lista: 'c_itens', operacao, campo }).alteracoes;
    const d = mudar(base, [...novo('soma', 'i_peso'), ...novo('contagem', ''), ...novo('media', 'i_n'), ...novo('minimo', 'i_q'), ...novo('maximo', 'i_peso')]).definicao;
    expect(d.campos.slice(1).map(({ grandeza, unidade, casas, total }) => [total.operacao, grandeza, unidade, casas])).toEqual([['soma', 'massa', 't', 1], ['contagem', undefined, undefined, 0], ['media', undefined, undefined, 2], ['minimo', undefined, undefined, undefined], ['maximo', 'massa', 't', 1]]);
    expect(conferir(d)).toEqual([]);
    const v = S.prepararRegistro(d, { c_itens: [{ linha_id: 'a', valores: { i_peso: '1.5', i_n: '1', i_q: '0.125' } }, { linha_id: 'b', valores: { i_peso: '2', i_n: '2', i_q: '3' } }, { linha_id: 'c', valores: {} }] }, CTX).valores;
    expect([v.c_t_soma, v.c_t_contagem, v.c_t_media, v.c_t_minimo, v.c_t_maximo]).toEqual(['3.5', '3', '1.5', '0.125', '2']);
    // Trocar a unidade do campo leva junto os dois totais que a tinham herdado.
    const ops = comTotaisEmDia(d, [{ op: 'alterar_campo_do_item', lista: 'c_itens', campo: 'i_peso', dados: { unidade: null, casas: 0 } }], []);
    expect(ops.slice(1)).toEqual(['c_t_soma', 'c_t_maximo'].map((campo) => ({ op: 'alterar_campo', campo, dados: { unidade: null, casas: 0 } })));
    expect(conferir(mudar(d, ops).definicao)).toEqual([]);
    const soma = d.campos[1];
    expect(alteracoesDoTotal(d, soma, { rotulo: 'T soma', lista: 'c_itens', operacao: 'soma', campo: 'i_peso' }).alteracoes).toEqual([]);
    expect(alteracoesDoTotal(d, soma, { rotulo: 'Quantos', lista: 'c_itens', operacao: 'contagem', campo: 'i_peso' }).alteracoes).toEqual([{ op: 'alterar_campo', campo: 'c_t_soma', dados: { rotulo: 'Quantos', total: { itens: 'c_itens', operacao: 'contagem' }, grandeza: null, unidade: null, casas: 0 } }]);
    expect(herdaDoItem(nota(), { itens: 'c_itens', campo: 'i_valor' })).toEqual({ grandeza: 'dinheiro', unidade: null, casas: 2 });
  });
  it('o total entra numa conta do módulo, com a medida dele, e segue a restrição da lista', () => {
    const d = nota({ id: 'c_frete', tipo: 'monetario', rotulo: 'Frete' });
    expect(camposParaConta(d).map((c) => c.id)).toEqual(['c_total', 'c_frete']);
    const formula = { op: 'somar', args: [{ campo: 'c_total' }, { campo: 'c_frete' }] };
    expect(medidaDaConta(formula, camposParaConta(d))).toMatchObject({ grandeza: 'dinheiro' });
    d.campos.push({ id: 'c_pagar', tipo: 'formula', rotulo: 'A pagar', grandeza: 'dinheiro', formula });
    expect(conferir(d)).toEqual([]);
    expect(S.prepararRegistro(d, { c_frete: '10', c_itens: [{ linha_id: 'a', valores: { i_nome: 'x', i_qtd: '2', i_preco: '3.5' } }] }, CTX).valores).toMatchObject({ c_total: '7', c_pagar: '17' });
    const restrita = { ...d, grupos_acesso: [{ id: 'g_v', nome: 'Valores' }], campos: [{ ...ITENS(), grupo_acesso: 'g_v' }] };
    expect(gruposHerdados(restrita, TOTAL())).toEqual({ grupos: { c_total: 'g_v' } });
  });
});

const MAQUINA = { id: 'i_maq', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' };
const COMB = { id: 'i_comb', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'i_maq', lista: 'combustiveis' } };
const abastecer = (maq = {}, comb = {}, mais = []) => ({ formato: 1, tipo: 'modulo', nome: 'Abastecida', campos: [{ id: 'c_itens', tipo: 'subtabela', rotulo: 'Máquinas', campos: [{ ...MAQUINA, ...maq }, { ...COMB, ...comb }, { id: 'i_obs', tipo: 'texto_curto', rotulo: 'Obs' }] }, ...mais] });

describe('o cadastro que depende de outro, dentro do item', () => {
  it('a conferência aceita o que vale no item e recusa, com o nome, o que não vale', () => {
    expect(conferir(abastecer())).toEqual([]);
    const doModulo = { id: 'c_maq', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' };
    expect(conferir(abastecer({}, { restrito_por: { vinculo: 'c_maq', lista: 'combustiveis' } }, [doModulo]))).toEqual(['"Combustível" só pode depender de um cadastro do mesmo item que tenha essa lista']);
    expect(conferir(abastecer({}, { restrito_por: { vinculo: 'i_maq', lista: 'pneus' } }))).toHaveLength(1);
    expect(conferir(abastecer({ aposentado: true }))).toHaveLength(1);
    expect(conferir(abastecer({ multiplo: true }))).toEqual(['"Combustível" depende de "Máquina", que aceita várias escolhas; deixe uma escolha só']);
    expect(conferir(abastecer({}, { padrao: { id: 'p1', rotulo: 'Diesel' } }))).toEqual(['"Combustível" depende de outro cadastro do item e não pode já vir preenchido']);
    expect(dependenciasPossiveis(abastecer().campos[0], 'produto', 'i_comb')).toEqual([{ value: 'i_maq:combustiveis', label: 'Máquina: Combustíveis aceitos' }]);
    expect(dependenciasPossiveis(abastecer().campos[0], 'parceiro')).toEqual([]);
  });
  let n; let defs; let regs; let d; let maquinas;
  const dono = { clienteId: 'cli1', usuario: { id: 'u1', rotulo: 'Ana' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true, acoesDoModulo: () => ['visualizar', 'novo', 'editar'], gruposDoModulo: () => null, hoje: (_e, i) => i.slice(0, 10) };
  beforeEach(async () => {
    n = 0;
    maquinas = { m1: { id: 'm1', rotulo: 'Trator', listas: { combustiveis: ['p1'] } }, m2: { id: 'm2', rotulo: 'Moto', listas: { combustiveis: ['p2'] } } };
    const armazem = criarArmazemEmMemoria({ cadastros: { bem_patrimonial: maquinas, produto: { p1: { id: 'p1', rotulo: 'Diesel' }, p2: { id: 'p2', rotulo: 'Gasolina' } } }, pessoas: ['u1'] });
    const porta = { catalogo: CATALOGO_DO_MAIKE, agora: () => CTX.agora, novoId: () => `id${(n += 1)}`, transacao: armazem.transacao };
    defs = comRecibo(criarServicoDeDefinicoes(porta)); regs = criarServicoDeRegistros(porta);
    ({ definicao: d } = await defs.criar(dono, { documento: abastecer() }));
    ({ definicao: d } = await defs.publicar(dono, { id: d.id, versao: 1, para: 'teste' }));
  });
  const item = (linha_id, m, p, i_obs = null) => ({ linha_id, valores: { i_maq: m && { id: m }, i_comb: p && { id: p }, i_obs } });
  const enviar = (acao, c_itens, o = {}) => regs.executar(dono, { operation_id: `op-${(n += 1)}`, modulo_id: d.id, versao_definicao: 1, empresa_id: 'e1', ambiente: 'teste', registro_id: 'r1', acao, valores: { c_itens }, ...o }).then((r) => r.registro, (e) => e.detalhes.erros);
  it('o servidor recusa o que não serve, no item e no campo certos; o que ninguém mexeu continua valendo', async () => {
    expect(await enviar('criar', [item('a', 'm1', 'p1'), item('b', 'm2', 'p1')])).toEqual([{ campo: 'c_itens', linha: 'b', item: 'i_comb', codigo: 'fora_da_lista', mensagem: 'não é aceito pelo cadastro escolhido' }]);
    let r = await enviar('criar', [item('a', 'm1', 'p1'), item('b', 'm2', 'p2'), item('c', null, 'p1')]);
    expect(r.valores.c_itens.map((l) => l.valores.i_comb?.rotulo)).toEqual(['Diesel', 'Gasolina', 'Diesel']);
    // A máquina deixou de aceitar diesel: corrigir outra coisa no mesmo item não é barrado, trocar o cadastro é.
    maquinas.m1.listas.combustiveis = ['p2'];
    const v = () => ({ versao_registro: r.versao });
    r = await enviar('alterar', [item('a', 'm1', 'p1', 'corrigido'), item('b', 'm2', 'p2'), item('c', null, 'p1')], v());
    expect(r.valores.c_itens[0].valores).toMatchObject({ i_obs: 'corrigido', i_comb: { id: 'p1' } });
    expect(await enviar('alterar', [item('a', 'm1', 'p1'), item('b', 'm1', 'p1')], v())).toMatchObject([{ linha: 'b', codigo: 'fora_da_lista' }]);
    // Só o que mudou veio no item: vale o que já estava no outro campo.
    expect(await enviar('alterar', [{ linha_id: 'b', valores: { i_maq: { id: 'm1' } } }, item('a', 'm1', 'p1')], v())).toMatchObject({ valores: {} });
    expect(await enviar('alterar', [{ linha_id: 'a', valores: { i_maq: { id: 'm2' } } }], { versao_registro: r.versao + 1 })).toMatchObject([{ linha: 'a', item: 'i_comb', codigo: 'fora_da_lista' }]);
  });
  it('na escolha, com ou sem internet, só aparece o que serve para o item', async () => {
    const uso = S.criarUsoDoStudio({
      online: () => false,
      opcoes: async ({ campo_id }) => ({ 'c_itens.i_maq': { itens: Object.values(maquinas), completo: true }, 'c_itens.i_comb': { itens: [{ id: 'p1', rotulo: 'Diesel' }, { id: 'p2', rotulo: 'Gasolina' }], completo: true } })[campo_id] ?? null,
    });
    const m = { id: 'x', documento: abastecer() };
    const de = async (valores) => (await uso.opcoes(m, { empresa_id: 'e1', ambiente: 'real' }, { campo_id: 'c_itens.i_comb', valores })).itens.map((x) => x.rotulo);
    expect([await de({ i_maq: { id: 'm1' } }), await de({ i_maq: { id: 'm2' } }), await de({})]).toEqual([['Diesel'], ['Gasolina'], ['Diesel', 'Gasolina']]);
  });
});

describe('preencher', () => {
  const linhas = (...v) => ({ c_itens: v.map((valores, i) => ({ linha_id: `l${i}`, valores })) });
  it('o número errado num item continua na tela como foi digitado, também ao corrigir um registro gravado', () => {
    const registro = { situacao: 'aberto', valores: S.prepararRegistro(nota(), linhas({ i_nome: 'A', i_qtd: '10', i_preco: '2' }), CTX).valores };
    const f = S.formularioDoRegistro(nota(), { registro, entrada: linhas({ i_nome: 'A', i_qtd: '10.123456', i_preco: '2' }), contexto: CTX, acoes: ['editar'], mostrar_erros: true });
    const [l] = f.secoes[0].grupos[0][0].itens;
    expect([f.pronto, l.valores.i_qtd, l.campos.find((c) => c.id === 'i_qtd')]).toMatchObject([false, '10.123456', { valor: '10.123456', erro: 'Quantidade aceita até 4 casas decimais' }]);
  });
  it('três ou quatro casas são o que o tipo aceita: na tela, 12 não vira 12,0000', () => {
    const f = S.formularioDoRegistro(nota(), { entrada: linhas({ i_qtd: '12', i_preco: '2' }), contexto: CTX, acoes: ['novo'] });
    const casas = Object.fromEntries(f.secoes[0].grupos[0][0].itens[0].campos.map((c) => [c.id, c.casas_a_vista]));
    expect(casas).toMatchObject({ i_qtd: 0, i_preco: 2, i_valor: 2 });
  });
  it('um campo retirado dos itens some da tela, da ficha e do que é novo, e o valor antigo continua guardado', () => {
    const antes = S.prepararRegistro(nota(), linhas({ i_nome: 'A', i_un: 'o_kg', i_qtd: '1', i_preco: '5' }), CTX).valores;
    const d = mudar(nota(), [{ op: 'remover_campo_do_item', lista: 'c_itens', campo: 'i_un' }], S.camposPublicados(nota())).definicao;
    const r = S.prepararRegistro(d, linhas({ i_nome: 'B', i_qtd: '2', i_preco: '5' }), { ...CTX, anteriores: antes });
    expect([r.ok, r.valores.c_itens[0].valores.i_un, r.valores.c_total]).toEqual([true, 'o_kg', '10']);
    const ficha = fichaDoRegistro(d, { numero: 1, situacao: 'aberto', valores: r.valores }, CTX, 'real');
    expect(comEspaco(ficha.partes[0].listas[0])).toMatchObject({ colunas: [{ rotulo: 'Nome' }, { rotulo: 'Quantidade' }, { rotulo: 'Preço' }, { rotulo: 'Valor' }], linhas: [['B', '2', 'R$ 5,00', 'R$ 10,00']], totais: [{ rotulo: 'Total', texto: 'R$ 10,00' }] });
  });
});

it('modelo Romaneio de carga: o exemplo faz as contas e a ficha sai com os itens e os totais', () => {
  const d = S.pecasDoModelo(MODELOS_DO_MAIKE.find((m) => m.id === 'romaneio-de-carga'))[0].documento;
  const itens = [{ i_produto: { id: 'p1', rotulo: 'Soja' }, i_quantidade: '100', i_unidade: 'o_sc', i_preco: '120.5' }, { i_produto: { id: 'p2', rotulo: 'Sal' }, i_quantidade: '2.5', i_unidade: 'o_t', i_preco: '900' }];
  const entrada = { c_destino: 'Porto', c_itens: itens.map((valores, i) => ({ linha_id: `l${i}`, valores })) };
  const r = S.prepararRegistro(d, entrada, CTX);
  expect([r.ok, r.valores.c_quantos, r.valores.c_total]).toEqual([true, '2', '14300']);
  expect(S.prepararRegistro(d, { c_destino: 'Porto' }, CTX).erros).toMatchObject([{ campo: 'c_itens', codigo: 'obrigatorio' }]);
  const lista = comEspaco(fichaDoRegistro(d, { numero: 1, situacao: 'aberto', valores: r.valores }, CTX, 'real').partes[1].listas[0]);
  expect(lista.linhas).toEqual([['Soja', '100,00', 'Saca', 'R$ 120,50', 'R$ 12.050,00'], ['Sal', '2,50', 'Tonelada', 'R$ 900,00', 'R$ 2.250,00']]);
  expect(lista.totais).toEqual([{ rotulo: 'Quantidade de produtos', texto: '2' }, { rotulo: 'Valor da carga', texto: 'R$ 14.300,00' }]);
});
