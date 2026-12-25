/** D-PROD-811 — copiar um campo e um módulo, levar e trazer num arquivo, os modelos novos e a lista do que falta. Dados inventados. */
import { describe, expect, it } from 'vitest';
import { CATALOGO_DO_MAIKE as catalogo } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { MODELOS_DO_MAIKE as modelos } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import * as S from '../../compartilhado/makStudio/index.js';
import { criarArmazemEmMemoria, criarServicoDeDefinicoes, criarServicoDeRegistros } from '../../compartilhado/makStudio/servico/index.js';
import { criarConversaSimulada } from '../../compartilhado/makStudio/simulado/index.js';
import { oQueFalta } from '@/domain/makStudio/oQueFalta';

const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const EU = { clienteId: 'cli-1', usuario: { id: 'u1', rotulo: 'Dono' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true, acoesDoModulo: () => TODAS, acoesDoCadastro: () => TODAS, fazendaPadrao: () => 'emp-1', gruposDoModulo: () => null, hoje: (_e, i) => i.slice(0, 10) };
const ALVOS = { usuario: 'u1', parceiro: 'par-1', produto: 'pro-1', bem_patrimonial: 'bem-1', area: 'are-1', setor: 'set-1' };
const servidor = () => {
  const armazem = criarArmazemEmMemoria({ cadastros: Object.fromEntries(Object.entries(ALVOS).map(([alvo, id]) => [alvo, { [id]: { id, rotulo: `Cadastro ${alvo}`, ativo: true, empresa_id: 'emp-1', dados: {} } }])) });
  let n = 0;
  const sistema = { catalogo, agora: () => '2026-12-23T12:00:00.000Z', novoId: () => `mod_${(n += 1)}`, transacao: (_q, fazer) => armazem.transacao(EU, fazer) };
  const [defs, registros] = [criarServicoDeDefinicoes(sistema), criarServicoDeRegistros(sistema)];
  return { defs, registros, armazem, onde: { criar: (p) => defs.criar(EU, p), alterar: (p) => defs.alterar(EU, p) } };
};
const texto = (id, mais = {}) => ({ id, tipo: 'texto_curto', rotulo: id.slice(2), ...mais });
const doc = (campos, mais = {}) => ({ formato: 1, tipo: 'modulo', nome: 'Curral', nome_plural: 'Currais', categoria: 'operacao', titulo: [], campos, ...mais });
const app = (itens) => ({ ...S.aplicativoVazio('Curral'), itens, tela_inicial: itens[0].id });
const conferir = (d, modulos = new Map()) => S.conferirDefinicao(d, { catalogo, modulos }).problemas.map((p) => p.mensagem);

describe('modelos prontos novos', () => {
  it.each(modelos.map((m) => [m.id, m]))('%s: publica em memória e grava um registro que passa pelas etapas', async (_id, m) => {
    const s = servidor();
    let feitas = await S.guardarPecas(s.onde, { operation_id: 'modelo-1', pecas: S.pecasDoModelo(m) });
    for (const { definicao } of feitas) {
      const pronta = await s.defs.publicar(EU, { operation_id: `pub-${definicao.id}`, id: definicao.id, versao: definicao.versao, para: 'teste' });
      expect(pronta.definicao.versao_teste).toBe(1);
      if (!(definicao.rascunho.integracoes ?? []).length) expect((await s.defs.publicar(EU, { operation_id: `todos-${definicao.id}`, id: definicao.id, versao: pronta.definicao.versao, para: 'todos' })).definicao.versao_real).toBe(1);
    }
    const def = feitas[0].definicao;
    const semArquivo = Object.entries(S.registroDeExemplo(def.rascunho, '2026-12-23')).filter(([id]) => S.tipoDe(S.campoDe(def.rascunho, id).tipo).base !== 'arquivos');
    const comCadastro = (campos, valores) => Object.fromEntries(Object.entries(valores).map(([id, v]) => {
      const c = campos.find((x) => x.id === id);
      return [id, c.tipo === 'vinculo' ? { id: ALVOS[c.alvo] } : c.tipo === 'subtabela' ? v.map((l) => ({ ...l, valores: comCadastro(c.campos, l.valores) })) : v];
    }));
    const valores = comCadastro(def.rascunho.campos, Object.fromEntries(semArquivo));
    const comum = { modulo_id: def.id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'teste' };
    const registro_id = '3f2b8a10-0000-4000-8000-000000000001';
    const { registro } = await s.registros.executar(EU, { ...comum, operation_id: 'lancar-01', acao: 'criar', registro_id, valores });
    expect(registro.numero).toBe(1);
    const e = S.etapasDe(def.rascunho);
    if (!e) return;
    // Sem passagens, vai direto à última; com elas, pelo caminho montado. O processo que nenhuma etapa encerra vai à última da lista.
    const ultima = e.fim[0] ?? S.campoDe(def.rascunho, e.campo).opcoes.at(-1).id;
    let versao_registro = registro.versao;
    for (const etapa of e.passagens ? ['o_em_andamento', ultima] : [ultima]) versao_registro = (await s.registros.executar(EU, { ...comum, operation_id: `passar-${etapa}`, acao: 'passar', registro_id, versao_registro, etapa })).registro.versao;
    expect((await s.registros.ler(EU, { ...comum, registro_id })).registro.valores[e.campo]).toBe(ultima);
  });

  it('os que têm etapa final cobram o que foi feito antes de encerrar', () => {
    for (const [id, campo, fim] of [['ordem-de-servico', 'c_feito', 'o_concluida'], ['ocorrencia', 'c_providencia', 'o_resolvida']]) {
      const d = modelos.find((m) => m.id === id).pecas[0].documento;
      const passar = (valores) => S.passarDeEtapa(d, { situacao: 'aberto', valores: { c_etapa: 'o_em_andamento', ...valores } }, fim, { acoes: TODAS, hoje: '2026-12-23', agora: '2026-12-23T12:00:00.000Z', usuario: EU.usuario });
      expect(passar({})).toMatchObject({ ok: false, codigo: 'registro_invalido' });
      expect(passar({ [campo]: 'Pronto' }).ok).toBe(true);
    }
  });

  it('as contas do frete, da compra e da folga dão o valor certo', () => {
    const valores = (id, v) => S.prepararRegistro(modelos.find((m) => m.id === id).pecas[0].documento, v, { hoje: '2026-12-23', agora: '2026-12-23T12:00:00.000Z', usuario: EU.usuario }).valores;
    expect(valores('frete', { c_cobranca: 'o_por_tonelada', c_toneladas: '30', c_preco: '120', c_pedagio: '150', c_adiantamento: '1000' })).toMatchObject({ c_total: '3750', c_falta: '2750' });
    expect(valores('frete', { c_cobranca: 'o_por_km', c_km: '200', c_preco: '7.5' })).toMatchObject({ c_total: '1500', c_falta: '1500' });
    expect(valores('frete', { c_cobranca: 'o_valor_fechado', c_preco: '900' }).c_total).toBe('900');
    const item = (q, p) => ({ linha_id: `l${q}`, valores: { i_produto: { id: 'pro-1' }, i_quantidade: q, i_unidade: 'o_kg', i_preco: p } });
    expect(valores('compra-de-insumo', { c_itens: [item('10', '5'), item('2', '100')], c_frete: '30', c_desconto: '20' })).toMatchObject({ c_produtos: '250', c_total: '260' });
    expect(valores('folga-e-hora-extra', { c_tipo: 'o_folga', c_data: '2026-12-21', c_ate: '2026-12-23' }).c_dias).toBe('3');
    expect(valores('folga-e-hora-extra', { c_tipo: 'o_folga', c_data: '2026-12-21' }).c_dias).toBe('1');
    expect(valores('folga-e-hora-extra', { c_tipo: 'o_hora_extra', c_horas: '1.5', c_preco: '40' }).c_total).toBe('60');
    expect(valores('controle-de-pragas', { c_avaliadas: '50', c_atacadas: '4' }).c_ataque).toBe('8');
  });

  it('a conversa acha cada um pelo nome, e ninguém rouba o pedido do outro', () => {
    const c = criarConversaSimulada({ hoje: '2026-12-23', modelos, catalogo, podeAbrir: () => true });
    const usado = (f) => c.dizer(c.mesa(), f).resposta.modelo;
    for (const [frase, id] of [
      ['Crie um módulo de visita técnica', 'visita-tecnica'], ['Quero um controle de ocorrências', 'ocorrencia'], ['Crie um controle de chuva', 'controle-de-chuva'], ['Crie um módulo de fretes', 'frete'],
      ['Crie um módulo de compra de insumos', 'compra-de-insumo'], ['Quero um controle de horas extras', 'folga-e-hora-extra'], ['Crie um controle de pragas', 'controle-de-pragas'], ['Crie um módulo de ordens de serviço', 'ordem-de-servico'],
      ['Crie um checklist de máquinas', 'checklist-de-maquinas'], ['Crie um módulo de romaneio de frete', 'romaneio-de-carga'], ['Crie um módulo de saída de madeira', 'saida-de-madeira'],
      ['Quero um controle de desconto de funcionários', 'desconto-de-funcionarios'], ['Crie um módulo de descontos dos funcionários', 'desconto-de-funcionarios'], ['Crie um módulo de desconto de fornecedores', null],
      ['Crie um módulo de ordem de compra', null], ['Crie um módulo de visita de clientes', null], ['Crie um módulo de serviços', null],
    ]) expect([frase, usado(frase)]).toEqual([frase, id]);
  });
});

describe('duplicar', () => {
  it('campo: entra logo depois, na mesma parte, com nome livre, e sem o que não pode repetir', () => {
    const d = doc([texto('c_a1'), texto('c_b1', { filtro: true, visivel_se: { campo: 'c_a1', op: 'nao_vazio' } }), texto('c_c1'), texto('c_x1', { rotulo: 'Cópia de b1', aposentado: true })], { telas: { formulario: { secoes: [{ id: 's_um', rotulo: 'Um', grupos: [['c_a1', 'c_b1'], ['c_c1']] }] } } });
    const r = S.aplicarAlteracoes(d, S.duplicarCampo(d, 'c_b1', 'Cópia de b1'));
    expect(r.definicao.campos.map((c) => c.rotulo)).toEqual(['a1', 'b1', 'Cópia de b1', 'c1', 'Cópia de b1']);
    expect(r.definicao.campos[2]).toMatchObject({ filtro: true, visivel_se: { campo: 'c_a1', op: 'nao_vazio' } });
    expect(r.definicao.telas.formulario.secoes[0].grupos.flat()).toEqual(['c_a1', 'c_b1', r.criados[0], 'c_c1']);
    expect(S.duplicarCampo(r.definicao, 'c_b1', 'Cópia de b1')[0].campo.rotulo).toBe('Cópia de b1 2');
    const cheio = doc(Array.from({ length: 16 }, (_, i) => texto(`c_f${i}`, { filtro: true })));
    expect(conferir(S.aplicarAlteracoes(cheio, S.duplicarCampo(cheio, 'c_f0', 'Cópia')).definicao)).toEqual([]);
    expect(S.nomeLivre('x'.repeat(100), ['x'.repeat(80)])).toHaveLength(80);
  });

  it('módulo: rascunho novo, sem retirados, e o vínculo com ele mesmo aponta para a cópia', async () => {
    const s = servidor();
    const [m, a] = await S.guardarPecas(s.onde, { operation_id: 'original', pecas: [
      { chave: 'modulo', documento: doc([texto('c_nome'), texto('c_velho'), { id: 'c_pai', tipo: 'vinculo', alvo: 'modulo:modelo:modulo', rotulo: 'Curral de origem' }, { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_curral', tipo: 'vinculo', alvo: 'modulo:modelo:modulo', rotulo: 'Curral' }] }]) },
      { chave: 'aplicativo', documento: app([{ id: 'a_um', modulo: 'modelo:modulo', rotulo: 'Currais' }]) },
    ] });
    expect(m.definicao.rascunho.campos[2].alvo).toBe(`modulo:${m.definicao.id}`);
    expect(m.definicao.rascunho.campos[3].campos[0].alvo).toBe(`modulo:${m.definicao.id}`);
    expect(m.problemas).toEqual([]);
    const v = (await s.defs.publicar(EU, { operation_id: 'publica-1', id: m.definicao.id, versao: m.definicao.versao, para: 'teste' })).definicao;
    const mudado = (await s.defs.alterar(EU, { operation_id: 'retira-01', id: v.id, versao: v.versao, alteracoes: [{ op: 'remover_campo', campo: 'c_velho' }] })).definicao;
    expect(mudado.rascunho.campos.some((c) => c.aposentado)).toBe(true);

    const pecas = S.pecasDaCopia([{ chave: 'modulo', id: mudado.id, documento: mudado.rascunho }, { chave: 'aplicativo', id: a.definicao.id, documento: a.definicao.rascunho }], 'Curral novo');
    // A resposta se perde depois de criar: repetir com o mesmo código termina o que faltava, sem criar outro.
    const caindo = { ...s.onde, alterar: async () => { throw new TypeError('Failed to fetch'); } };
    await expect(S.guardarPecas(caindo, { operation_id: 'copia-01', pecas })).rejects.toThrow('Failed to fetch');
    await S.guardarPecas(s.onde, { operation_id: 'copia-01', pecas });
    const [cm, ca] = await S.guardarPecas(s.onde, { operation_id: 'copia-01', pecas });
    expect(await s.defs.listar(EU)).toHaveLength(4);
    expect(cm.definicao).toMatchObject({ nome: 'Curral novo', situacao: 'rascunho', versao_teste: null, acesso: { empresas: null, testadores: [] } });
    expect(cm.definicao.rascunho.campos.map((c) => [c.id, c.aposentado])).toEqual([['c_nome', undefined], ['c_pai', undefined], ['c_itens', undefined]]);
    expect(cm.definicao.rascunho.nome_plural).toBeUndefined();
    expect(cm.definicao.rascunho.campos[1].alvo).toBe(`modulo:${cm.definicao.id}`);
    expect(cm.definicao.rascunho.campos[2].campos[0].alvo).toBe(`modulo:${cm.definicao.id}`);
    expect(ca.definicao.rascunho.itens).toEqual([{ id: 'a_um', modulo: cm.definicao.id, rotulo: 'Curral novo' }]);
    expect((await s.defs.abrir(EU, cm.definicao.id)).versoes).toEqual([]);
  });
});

it('o nome novo pode ser o plural do antigo; com o mesmo nome, nada muda', () => {
  const pecas = [{ chave: 'modulo', documento: doc([texto('c_a1')]) }, { chave: 'aplicativo', documento: app([{ id: 'a_um', modulo: 'modelo:modulo', rotulo: 'Currais' }]) }];
  expect(S.comNomeNovo(pecas, 'Currais').map((p) => p.documento.nome)).toEqual(['Currais', 'Currais']);
  expect(S.comNomeNovo(pecas, 'Curral')).toEqual(pecas);
});

describe('arquivo', () => {
  const V = { id: 'c_quem', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Quem', padrao: { id: 'par-secreto', rotulo: 'João da Silva' } };
  const cita = { campo: 'c_quem', op: 'igual', valor: 'par-secreto' };
  const original = () => doc([
    texto('c_nome'), V, texto('c_so', { visivel_se: cita }), { id: 'c_n', tipo: 'decimal', rotulo: 'N' },
    { id: 'c_conta', tipo: 'formula', rotulo: 'Conta', formula: { op: 'se', condicao: cita, args: [{ campo: 'c_n' }, { valor: '0' }] } },
    { id: 'c_lote', tipo: 'vinculo', alvo: 'modulo:mod_outro', rotulo: 'Lote' }, { id: 'c_pai', tipo: 'vinculo', alvo: 'modulo:mod_eu', rotulo: 'Pai' },
    { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', padrao: [{ linha_id: 'l1', valores: { i_prod: { id: 'pro-secreto', rotulo: 'Adubo da Fazenda Boa' }, i_txt: 'fica' } }], campos: [{ id: 'i_prod', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'i_txt', tipo: 'texto_curto', rotulo: 'Txt' }] },
    texto('c_velho', { aposentado: true }),
  ], {
    regras: [{ id: 'r_um', quando: cita, entao: 'avisar', mensagem: 'Só para ele' }, { id: 'r_dois', quando: { campo: 'c_n', op: 'maior', valor: '1' }, entao: 'avisar', mensagem: 'Fica' }],
    fluxo: { confirmacao: true, aprovacao: { quando: cita } },
  });
  const gravadas = () => [{ chave: 'modulo', id: 'mod_eu', documento: original() }, { chave: 'aplicativo', id: 'mod_app', documento: app([{ id: 'a_um', modulo: 'mod_eu' }, { id: 'a_lote', modulo: 'mod_outro', rotulo: 'Lotes' }]) }];
  const ida = () => S.paraArquivo(gravadas(), new Map([['mod_outro', { nome: 'Lotes de gado' }]]));
  const ler = (t) => S.lerArquivo(t, { catalogo });

  it('leva a montagem e deixa na conta o que é dela: códigos, cadastros escolhidos e nomes', () => {
    expect(conferir(original(), new Map([['mod_outro', { nome: 'L', publicado: true }], ['mod_eu', { nome: 'E', publicado: true }]]))).toEqual([]);
    const { texto: t, sobras, fora } = ida();
    expect(t).not.toMatch(/secreto|João|Fazenda Boa|mod_/);
    expect(fora).toEqual([{ chave: 'fora_1', nome: 'Lotes de gado' }]);
    expect(sobras.map((x) => [x.que, x.nome])).toEqual([['padrao', 'Quem'], ['condicao', 'so'], ['conta', 'Conta'], ['padrao', 'Itens'], ['regra', 'Só para ele'], ['aprovacao', '']]);
    const d = JSON.parse(t).pecas[0].documento;
    expect(d.campos.map((c) => c.id)).toEqual(['c_nome', 'c_quem', 'c_so', 'c_n', 'c_lote', 'c_pai', 'c_itens']);
    expect(d.campos.at(-1).padrao).toEqual([{ linha_id: 'l1', valores: { i_txt: 'fica' } }]);
    expect(d.regras.map((x) => x.id)).toEqual(['r_dois']);
    expect(d.fluxo.aprovacao).toEqual({ sempre: true });
  });

  it('volta igual; o módulo que se ligava é escolhido, ou o campo e o item saem', async () => {
    const r = ler(`\uFEFF${ida().texto}`);
    expect(r).toMatchObject({ ok: true, lido: { problemas: [], sobras: [] } });
    const com = S.ligarAosDaqui(r.lido, { fora_1: 'mod_1' });
    expect(com.sobras).toEqual([]);
    expect(com.pecas[0].documento.campos.find((c) => c.id === 'c_lote').alvo).toBe('modulo:mod_1');
    expect(com.pecas[1].documento.itens.map((i) => i.modulo)).toEqual(['modelo:modulo', 'mod_1']);
    const sem = S.ligarAosDaqui(r.lido, {});
    expect(sem.sobras).toEqual([{ que: 'campo', nome: 'Lote' }, { que: 'item', nome: 'Lotes' }]);
    const s = servidor();
    const [m] = await S.guardarPecas(s.onde, { operation_id: 'arquivo-1', pecas: S.comNomeNovo(sem.pecas, 'Trazido') });
    expect(m.problemas).toEqual([]);
    expect(m.definicao).toMatchObject({ nome: 'Trazido', situacao: 'rascunho' });
  });

  it.each(modelos.map((m) => [m.id, m]))('o modelo %s vai e volta sem perder nada', (_id, m) => {
    const pecas = S.pecasDoModelo(m).map((p) => ({ chave: p.chave, id: `id_${p.chave}`, documento: JSON.parse(JSON.stringify(p.documento).replace(/"modelo:([a-z_]+)"/g, '"id_$1"')) }));
    const { texto: t, sobras } = S.paraArquivo(pecas, new Map());
    const r = ler(t);
    expect([sobras, r.lido?.sobras, r.lido?.problemas, r.lido?.fora]).toEqual([[], [], [], []]);
    expect(r.lido.pecas).toEqual(S.pecasDoModelo(m));
  });

  it('o que não é do Studio, veio torto ou tenta entrar com código solto é recusado ou solto da conta', () => {
    const bom = JSON.parse(ida().texto);
    const mudado = (f) => { const x = structuredClone(bom); f(x); return ler(JSON.stringify(x)); };
    const codigo = (r) => r.codigo;
    expect(['', '{', 'null', '[]', '"x"', '{}', '{"tipo":"mak-studio"}', `${'['.repeat(50000)}`].map((x) => codigo(ler(x)))).toEqual(['outro', 'outro', 'outro', 'outro', 'outro', 'outro', 'versao', 'outro']);
    expect(codigo(ler('x'.repeat(S.LETRAS_DO_ARQUIVO + 1)))).toBe('grande');
    expect(codigo(mudado((x) => { x.formato = 2; }))).toBe('versao');
    expect(codigo(mudado((x) => { x.extra = 1; }))).toBe('outro');
    expect(codigo(mudado((x) => { x.pecas[0].id = 'mod_9'; }))).toBe('outro');
    expect(codigo(mudado((x) => { x.pecas.push(x.pecas[0]); }))).toBe('outro');
    expect(codigo(mudado((x) => { x.pecas = [x.pecas[1]]; }))).toBe('outro');
    expect(codigo(mudado((x) => { x.fora = 'nada'; }))).toBe('outro');
    expect(codigo(ler(JSON.stringify(bom).replace('"nome":"Curral"', '"__proto__":{"x":1},"nome":"Curral"')))).toBe('outro');
    expect(mudado((x) => { x.pecas[0].documento.script = 'alert(1)'; })).toEqual({ ok: false, codigo: 'definicao', mensagem: '"script" não faz parte da definição' });
    expect(codigo(mudado((x) => { x.pecas[0].documento.campos[0].aoAbrir = '1'; }))).toBe('definicao');
    expect(codigo(mudado((x) => { x.pecas[0].documento.formato = 9; }))).toBe('definicao');
    // Código que já existe nesta conta não é ligado sozinho: a pessoa escolhe.
    const solto = mudado((x) => { x.pecas[0].documento.campos[4].alvo = 'modulo:mod_da_conta'; });
    expect(solto.lido.fora).toEqual([{ chave: 'fora_1', nome: 'Lotes de gado' }, { chave: 'solto_1', nome: '' }]);
    expect(solto.lido.pecas[0].documento.campos[4].alvo).toBe('modulo:modelo:solto_1');
  });
});

describe('o que falta para publicar', () => {
  const falta = (documento, o = {}) => oQueFalta({ pecas: [{ chave: 'modulo', id: 'mod_1', documento }], modulos: new Map(), ...o });
  it('diz tudo de uma vez, sem código, e aponta o lugar de cada coisa', () => {
    const d = doc([
      texto('c_a1', { rotulo: '' }), { id: 'c_l', tipo: 'lista', rotulo: 'Cor', opcoes: [{ id: 'o_x', rotulo: '' }] }, { id: 'c_v', tipo: 'vinculo', rotulo: 'Dono' },
      { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_f', tipo: 'foto', rotulo: 'Foto do item' }] },
      { id: 'c_c', tipo: 'formula', rotulo: 'Conta', formula: { op: 'somar', args: [{ campo: 'c_sumiu' }, { valor: '1' }] } },
    ], {
      titulo: ['c_nada'], telas: { formulario: { secoes: [{ id: 's_a', rotulo: 'A', grupos: [['c_foi']] }] }, listagem: { colunas: [{ campo: 'c_foi' }], filtros_rapidos: ['c_v2'] } },
      regras: [{ id: 'r_x', quando: { campo: 'c_l', op: 'nao_vazio' }, entao: 'avisar', mensagem: '' }], fluxo: { aprovacao: { sempre: true }, etapas: { campo: 'c_l', inicial: 'o_z' } },
    });
    const lista = falta(d);
    expect(lista.map((x) => x.texto).join(' ')).not.toMatch(/\b[cior]_[a-z]/);
    const em = (parte) => lista.find((x) => x.texto.includes(parte));
    expect(em('campo sem nome')).toMatchObject({ aba: 'campos', alvo: 'studio-campo-c_a1' });
    expect(em('"Cor" tem uma opção sem nome')).toMatchObject({ alvo: 'studio-campo-c_l' });
    expect(em('Dono: escolha o cadastro relacionado.')).toMatchObject({ alvo: 'studio-campo-c_v' });
    expect(em('não entra numa lista de itens')).toMatchObject({ alvo: 'studio-item-i_f' });
    expect(em('A conta de "Conta"')).toMatchObject({ alvo: 'studio-campo-c_c' });
    expect(em('O nome de cada registro')).toMatchObject({ aba: 'lista', alvo: 'studio-lista-nome' });
    expect(em('A lista usa')).toMatchObject({ aba: 'lista' });
    expect(em('O formulário usa')).toMatchObject({ aba: 'campos' });
    expect(em('regra sem a mensagem')).toMatchObject({ aba: 'regras', alvo: 'studio-regra-r_x' });
    expect(em('ligue a confirmação')).toMatchObject({ aba: 'regras', alvo: 'studio-aprovacao' });
    expect(em('em que etapa')).toMatchObject({ aba: 'regras', alvo: 'studio-etapas' });
    expect(falta(doc([]))).toEqual([{ texto: 'O módulo precisa de pelo menos um campo.', aba: 'campos', alvo: null }]);
  });
  it('o módulo do próprio aplicativo não conta como falta; efeito simulado só impede publicar para todos', () => {
    const [m, a] = S.pecasDoModelo(modelos.find((x) => x.id === 'saida-de-madeira'));
    const lista = oQueFalta({ pecas: [m, a], modulos: new Map() });
    expect(lista).toMatchObject([{ aba: 'regras', alvo: 'studio-efeitos', soParaTodos: true }]);
    // Ligado, não é mais simulado; mas o servidor só publica para todos com o parceiro e a categoria (D-PROD-813).
    const ligado = oQueFalta({ pecas: [m, a], modulos: new Map(), efeitosLigados: ['financeiro.receita'] });
    expect(ligado.map((x) => [x.texto.split(': ')[1], x.soParaTodos])).toEqual([['Escolha o campo de Parceiro.', true], ['Escolha o campo de Categoria financeira.', true]]);
    const outro = { ...a, documento: { ...a.documento, itens: [...a.documento.itens, { id: 'a_x', modulo: 'mod_7' }] } };
    expect(oQueFalta({ pecas: [m, outro], modulos: new Map([['mod_7', { nome: 'Lotes', publicado: false }]]) })[0]).toMatchObject({ texto: 'O módulo "Lotes" ainda não foi publicado.', aba: 'aplicativo' });
    expect(falta(doc([texto('c_a1')]), { quebram: [{ campo: 'c_a1', mensagem: 'a1 muda de unidade' }] })).toEqual([{ texto: 'A1 muda de unidade.', aba: 'campos', alvo: 'studio-campo-c_a1' }]);
  });
});
