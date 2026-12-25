/** D-PROD-748 — campos a mais num cadastro do sistema, no núcleo: o que se aceita, uma por cadastro, quem vê, o que se guarda e o que falta. */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  LIMITE_DE_CAMPOS_EXTRAS, cadastrosExtensiveis, compararExtensoes, conferirExtensao, extensaoVazia, extrasParaGuardar, extrasVisiveis, faltamNosExtras, mudancaDosExtras,
} from '../../compartilhado/makStudio/index.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { abrirExtensao, criarArmazemEmMemoria, criarServicoDeDefinicoes, criarServicoDeRegistros, lerExtras, prepararExtras, valeEm } from '../../compartilhado/makStudio/servico/index.js';
import { camposDoProduto, comRecibo } from '../apoio/definicoesDeTeste.js';

const catalogo = CATALOGO_DO_MAIKE;
const conferir = (d) => conferirExtensao(d, { catalogo });
const codigos = (d) => conferir(d).problemas.map((p) => p.codigo);
const comCampos = (campos, o = {}) => ({ ...extensaoVazia('Campos de Produtos', 'produto'), campos, ...o });
const texto = (id, rotulo, o = {}) => ({ id, tipo: 'texto_curto', rotulo, ...o });

describe('o que uma extensão aceita', () => {
  it('os cinco cadastros e os lançamentos de abastecimento, de atividade e de entrada de animais, e só eles; para um lançamento nenhum campo aponta', () => {
    expect(codigos(comCampos([{ id: 'c_v', tipo: 'vinculo', alvo: 'abastecimento', rotulo: 'Abastecimento' }]))).not.toEqual([]);
    expect(cadastrosExtensiveis(catalogo).map((a) => a.id).sort()).toEqual(['abastecimento', 'atividade', 'bem_patrimonial', 'entrada_animais', 'local_estoque', 'parceiro', 'produto', 'setor']);
    expect(conferir(camposDoProduto())).toMatchObject({ ok: true, guardavel: true });
    expect(conferir({ ...camposDoProduto(), alvo: 'empresa' })).toMatchObject({ guardavel: false });
    expect(conferir({ ...camposDoProduto(), alvo: undefined }).guardavel).toBe(false);
  });
  it('o que é só de módulo não entra: telas, fluxo, integração, foto, itens, cópia de outro cadastro', () => {
    expect(codigos({ ...camposDoProduto(), fluxo: { confirmacao: true } })).toContain('chave_desconhecida');
    expect(codigos(comCampos([{ id: 'c_foto', tipo: 'foto', rotulo: 'Foto' }]))).toContain('tipo_so_de_modulo');
    expect(codigos(comCampos([{ id: 'c_v', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' }, texto('c_p', 'Placa', { somente_leitura: true, copiado_de: { vinculo: 'c_v', dado: 'placa' } })]))).toContain('regra_so_de_modulo');
  });
  it('nome repetido, sem campo, campos demais e cadastro de uma fazenda num que vale para todas', () => {
    expect(codigos(comCampos([texto('c_a', 'Registro'), texto('c_b', 'registro')]))).toContain('nome_repetido');
    expect(codigos(comCampos([]))).toContain('sem_campos');
    expect(codigos(comCampos(Array.from({ length: LIMITE_DE_CAMPOS_EXTRAS + 1 }, (_, i) => texto(`c_${i}`, `Campo ${i}`))))).toContain('limite');
    const deposito = (alvo) => ({ ...extensaoVazia('Campos de Depósitos', 'local_estoque'), campos: [{ id: 'c_v', tipo: 'vinculo', alvo, rotulo: 'Ligado a' }] });
    expect(codigos(deposito('setor'))).toContain('cadastro_de_uma_fazenda');
    expect(codigos(deposito('local_estoque'))).toEqual([]);
  });
  it('um nome que o cadastro já usa é recusado', () => {
    const alvos = { ...catalogo.alvos, produto: { ...catalogo.alvos.produto, nomes: ['Marca'] } };
    expect(conferirExtensao(comCampos([texto('c_m', 'marca')]), { catalogo: { ...catalogo, alvos } }).problemas.map((p) => p.codigo)).toEqual(['nome_do_sistema']);
  });
  it('o cadastro não muda entre versões', () => {
    expect(compararExtensoes(camposDoProduto(), { ...camposDoProduto(), alvo: 'setor' })).toEqual([expect.objectContaining({ nivel: 'incompativel', codigo: 'cadastro' })]);
  });
});

describe('os valores', () => {
  const doc = camposDoProduto();
  const v = { c_registro: '123', c_custo: '10.00', c_perigo: false, c_velho: 'x' };
  it('só sai o que a pessoa vê; `false` é valor, vazio não', () => {
    expect(extrasVisiveis(doc, v, null)).toEqual({ c_registro: '123', c_custo: '10.00', c_perigo: false });
    expect(extrasVisiveis(doc, v, {})).toEqual({ c_registro: '123', c_perigo: false });
    expect(extrasVisiveis(doc, null, null)).toEqual({});
    expect([extrasParaGuardar({ a: '', b: null, c: [] }), extrasParaGuardar({ a: '', b: false })]).toEqual([null, { b: false }]);
  });
  it('diz o obrigatório que ficou vazio, só do que a pessoa pode preencher', () => {
    expect(faltamNosExtras(doc, {}, null)).toEqual(['c_registro']);
    expect(faltamNosExtras(doc, { c_perigo: true }, null)).toEqual(['c_registro', 'c_cuidado']);
    expect(faltamNosExtras(doc, v, null)).toEqual([]);
    expect(faltamNosExtras(comCampos([texto('c_r', 'R', { obrigatorio: true, grupo_acesso: 'g_custo' })]), {}, { g_custo: 'ver' })).toEqual([]);
  });
  it('o histórico traz antes e depois; do restrito, só que mudou; ou só os nomes', () => {
    const depois = { ...v, c_registro: '456', c_custo: '12.00' };
    expect(mudancaDosExtras(doc, v, depois)).toEqual({
      antes: { 'Registro no ministério': '123', 'Custo negociado': '(acesso restrito)' }, depois: { 'Registro no ministério': '456', 'Custo negociado': '(mudou; acesso restrito)' },
    });
    expect(mudancaDosExtras(doc, v, depois, { so_nomes: true })).toEqual({ antes: null, depois: ['Registro no ministério', 'Custo negociado'] });
    expect(mudancaDosExtras(doc, v, { ...v })).toBeNull();
  });
});

describe('no serviço', () => {
  const agora = '2026-12-22T12:00:00.000Z';
  const acesso = (o = {}) => ({
    clienteId: 'cli1', usuario: { id: 'u1', rotulo: 'Ana' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: (e) => ['e1', 'e2'].includes(e),
    acoesDoModulo: () => [], acoesDoCadastro: () => ['visualizar', 'novo', 'editar'], gruposDoModulo: () => null, hoje: (_e, i) => i.slice(0, 10), fazendaPadrao: () => 'e1', ...o,
  });
  const dono = acesso();
  let armazem; let defs; let regs;
  beforeEach(() => {
    let n = 0;
    armazem = criarArmazemEmMemoria({ cadastros: { parceiro: { f1: { id: 'f1', rotulo: 'Agro Sul' }, f2: { id: 'f2', rotulo: 'Agro Norte' } } } });
    const porta = { catalogo, agora: () => agora, novoId: () => `id${(n += 1)}`, transacao: armazem.transacao };
    defs = comRecibo(criarServicoDeDefinicoes(porta)); regs = criarServicoDeRegistros(porta);
  });
  const recusa = (p) => p.then(() => 'passou', (e) => e.codigo);
  const paraTodos = async (id) => {
    let d = (await defs.abrir(dono, id)).definicao;
    d = (await defs.publicar(dono, { id, versao: d.versao, para: 'teste' })).definicao;
    return (await defs.publicar(dono, { id, versao: d.versao, para: 'todos' })).definicao;
  };
  const publicada = async (documento = camposDoProduto()) => paraTodos((await defs.criar(dono, { documento })).definicao.id);
  const gravar = (quem, valores, o = {}) => armazem.transacao(quem, async (a, ac) => prepararExtras(a, await abrirExtensao(a, ac, 'produto'), { versao: 1, valores, antes: {}, novo: true, empresaId: 'e1', agora, ...o }));

  it('uma extensão por cadastro, criada também só por alterações', async () => {
    const { definicao } = await defs.criar(dono, { tipo: 'extensao', nome: 'Campos de Produtos', alteracoes: [{ op: 'definir_cadastro', cadastro: 'produto' }, { op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'Registro' } }] });
    expect(definicao).toMatchObject({ tipo: 'extensao', rascunho: { alvo: 'produto', campos: [{ rotulo: 'Registro' }] } });
    expect(await recusa(defs.criar(dono, { documento: camposDoProduto() }))).toBe('ja_existe');
    expect(await recusa(defs.alterar(dono, { id: definicao.id, versao: 1, alteracoes: [{ op: 'definir_cadastro', cadastro: 'setor' }] }))).not.toBe('passou');
    expect(await recusa(defs.alterar(dono, { id: definicao.id, versao: 1, alteracoes: [{ op: 'definir_fluxo', fluxo: {} }] }))).not.toBe('passou');
    expect((await defs.listar(dono))[0]).toMatchObject({ tipo: 'extensao', alvo: 'produto', sem_internet: true, registros: 0 });
  });
  it('só vale publicada para todos; em teste, o cadastro de verdade não muda', async () => {
    const { definicao: d } = await defs.criar(dono, { documento: camposDoProduto() });
    await defs.publicar(dono, { id: d.id, versao: 1, para: 'teste' });
    expect(await recusa(gravar(dono, {}))).toBe('extras_indisponiveis');
    expect(await defs.disponiveis(dono, { empresa_id: 'e1', ambiente: 'teste' })).toEqual([]);
    await paraTodos(d.id).catch(async () => { const { definicao: x } = await defs.abrir(dono, d.id); await defs.publicar(dono, { id: d.id, versao: x.versao, para: 'todos' }); });
    expect(await defs.disponiveis(dono, { empresa_id: 'e1', ambiente: 'real' })).toMatchObject([{ tipo: 'extensao', acoes: ['visualizar', 'novo', 'editar'], versao: 1, documento: { alvo: 'produto' } }]);
    expect(await defs.disponiveis(acesso({ acoesDoCadastro: () => [] }), { empresa_id: 'e1', ambiente: 'real' })).toEqual([]);
    const [semGrupo] = await defs.disponiveis(acesso({ gruposDoModulo: () => ({}) }), { empresa_id: 'e1', ambiente: 'real' });
    expect(semGrupo.documento.campos.filter((c) => c.oculto).map((c) => c.id)).toEqual(['c_custo', 'c_gasto']);
  });
  it('vai para o aparelho junto dos módulos; automação e relatório continuam só no servidor', async () => {
    await publicada();
    const base = await armazem.transacao(dono, async (a) => (await a.listarDefinicoes())[0]);
    const comOutras = (/** @type {any} */ a) => ({ ...a, listarDefinicoes: async () => [...await a.listarDefinicoes(), { ...base, id: 'aut', tipo: 'automacao' }, { ...base, id: 'rel', tipo: 'relatorio' }] });
    const porta = { catalogo, agora: () => agora, novoId: () => 'x', transacao: (quem, f) => armazem.transacao(quem, (a, ac) => f(comOutras(a), ac)) };
    expect((await criarServicoDeDefinicoes(porta).disponiveis(dono, { empresa_id: 'e1', ambiente: 'real' })).map((x) => x.tipo)).toEqual(['extensao']);
  });
  it('grava só o que veio, relê o cadastro citado, calcula e deixa o resto como estava', async () => {
    await publicada();
    const um = await gravar(dono, { c_registro: '123', c_fornecedor: { id: 'f1', rotulo: 'mentira' }, c_custo: '10', c_dose: '2.5' });
    expect(um.guardar).toMatchObject({ c_registro: '123', c_fornecedor: { id: 'f1', rotulo: 'Agro Sul' }, c_gasto: '25' });
    const dois = await gravar(dono, { c_dose: '4' }, { novo: false, antes: um.guardar });
    expect(dois.guardar).toEqual({ ...um.guardar, c_dose: '4', c_gasto: '40' });
    expect(Object.keys(dois.mudanca.depois)).toEqual(['Dose por hectare', 'Gasto por hectare']);
    expect(await gravar(dono, { c_dose: '4' }, { novo: false, antes: dois.guardar })).toMatchObject({ mudou: false, mudanca: null });
  });
  it('recusa campo que não existe, obrigatório vazio, restrito, cadastro de fora e versão que não existe', async () => {
    await publicada();
    expect(await recusa(gravar(dono, { c_outro: '1', c_registro: '1' }))).toBe('extras_invalidos');
    expect(await recusa(gravar(dono, {}))).toBe('extras_invalidos');
    expect(await recusa(gravar(acesso({ gruposDoModulo: () => ({ g_custo: 'ver' }) }), { c_registro: '1', c_custo: '1' }))).toBe('extras_invalidos');
    expect(await recusa(gravar(dono, { c_registro: '1', c_fornecedor: { id: 'fora' } }))).toBe('registro_invalido');
    expect(await recusa(gravar(dono, { c_registro: '1' }, { versao: 9 }))).toBe('versao_desconhecida');
    expect(await recusa(gravar(dono, { c_registro: '1' }, { empresaId: 'e9' }))).toBe('extras_indisponiveis');
  });
  it('preenchido sem sinal numa versão antiga: o obrigatório novo não recusa, o campo retirado fica guardado, o que virou restrito não muda', async () => {
    const d = await publicada();
    const { definicao } = await defs.alterar(dono, { id: d.id, versao: d.versao, alteracoes: [
      { op: 'adicionar_campo', campo: { id: 'c_novo', tipo: 'texto_curto', rotulo: 'Novo', obrigatorio: true } }, { op: 'remover_campo', campo: 'c_fornecedor' }, { op: 'alterar_campo', campo: 'c_dose', dados: { grupo_acesso: 'g_custo' } },
    ] });
    await paraTodos(definicao.id);
    const r = await gravar(dono, { c_registro: '1', c_fornecedor: { id: 'f1' } }, { versao: 1 });
    expect(r.guardar).toEqual({ c_registro: '1', c_fornecedor: { id: 'f1', rotulo: 'Agro Sul' } });
    expect(r.mudanca.depois).toMatchObject({ 'Fornecedor principal': 'Agro Sul' });
    const semGrupo = acesso({ gruposDoModulo: () => ({}) });
    expect(await recusa(gravar(semGrupo, { c_registro: '1', c_dose: '3' }, { versao: 1 }))).toBe('extras_invalidos');
    expect(await recusa(gravar(dono, { c_registro: '1' }, { versao: 2 }))).toBe('extras_invalidos');
  });
  it('o cadastro que o campo põe sozinho é relido: vale o nome de hoje, e o de fora não entra', async () => {
    const com = (padrao, o = {}) => { const d = camposDoProduto(); Object.assign(d.campos.find((c) => c.id === 'c_fornecedor'), { padrao, ...o }); return d; };
    const d = await publicada(com({ id: 'f1', rotulo: 'mentira' }));
    expect((await gravar(dono, { c_registro: '1' })).guardar).toMatchObject({ c_fornecedor: { id: 'f1', rotulo: 'Agro Sul' } });
    expect((await gravar(dono, { c_registro: '1', c_fornecedor: null })).guardar).not.toHaveProperty('c_fornecedor');
    expect((await gravar(dono, { c_registro: '2' }, { novo: false, antes: { c_registro: '1' } })).guardar).toEqual({ c_registro: '2' });
    const troca = async (x, numero, dados) => {
      const { definicao } = await defs.alterar(dono, { id: d.id, versao: x.versao, alteracoes: [{ op: 'alterar_campo', campo: 'c_fornecedor', dados }] });
      return [await paraTodos(definicao.id), numero];
    };
    const [d2] = await troca(d, 2, { padrao: { id: 'de-outro-cliente', rotulo: 'Forjado' } });
    expect((await gravar(dono, { c_registro: '1' }, { versao: 2 })).guardar).toEqual({ c_registro: '1' });
    await troca(d2, 3, { obrigatorio: true });
    expect(await recusa(gravar(dono, { c_registro: '1' }, { versao: 3 }))).toBe('extras_invalidos');
  });
  it('campo que virou restrito e depois foi retirado segue restrito para quem chega com a versão antiga', async () => {
    const d = await publicada();
    const { definicao } = await defs.alterar(dono, { id: d.id, versao: d.versao, alteracoes: [{ op: 'alterar_campo', campo: 'c_fornecedor', dados: { grupo_acesso: 'g_custo' } }] });
    const d2 = await paraTodos(definicao.id);
    await paraTodos((await defs.alterar(dono, { id: d.id, versao: d2.versao, alteracoes: [{ op: 'remover_campo', campo: 'c_fornecedor' }] })).definicao.id);
    const antes = { c_registro: '1', c_fornecedor: { id: 'f2', rotulo: 'Agro Norte' } };
    const semGrupo = acesso({ gruposDoModulo: () => ({}) });
    expect(await recusa(gravar(semGrupo, { c_fornecedor: { id: 'f1' } }, { novo: false, antes }))).toBe('extras_invalidos');
    const r = await gravar(dono, { c_fornecedor: { id: 'f1' } }, { novo: false, antes });
    expect(r.guardar).toMatchObject({ c_fornecedor: { id: 'f1', rotulo: 'Agro Sul' } });
    expect(r.mudanca.antes['Fornecedor principal']).toBe('(acesso restrito)');
    expect(JSON.stringify(r.mudanca)).not.toContain('Agro');
  });
  it('desativada, os campos somem da tela, e o que já estava a caminho entra', async () => {
    const d = await publicada();
    await defs.mudarSituacao(dono, { id: d.id, versao: d.versao, situacao: 'desativado' });
    await armazem.transacao(dono, async (a, ac) => { const x = await abrirExtensao(a, ac, 'produto'); expect(valeEm(x, 'e1')).toBe(false); });
    expect((await gravar(dono, { c_registro: '1' })).guardar).toMatchObject({ c_registro: '1' });
  });
  it('quem não vê o cadastro não lê os campos dele; a lista de escolha respeita o grupo e a fazenda', async () => {
    const d = await publicada();
    const pode = async (quem) => armazem.transacao(quem, async (a, ac) => lerExtras(await abrirExtensao(a, ac, 'produto'), { c_registro: '1', c_custo: '5' }));
    expect(await pode(dono)).toEqual({ c_registro: '1', c_custo: '5' });
    expect(await pode(acesso({ gruposDoModulo: () => ({}) }))).toEqual({ c_registro: '1' });
    expect(await pode(acesso({ acoesDoCadastro: () => ['novo'] }))).toEqual({});
    const p = { modulo_id: d.id, empresa_id: 'e1', ambiente: 'real', campo_id: 'c_fornecedor' };
    expect((await regs.opcoes(dono, p)).itens.map((i) => i.rotulo).sort()).toEqual(['Agro Norte', 'Agro Sul']);
    expect(await recusa(regs.opcoes(dono, { ...p, campo_id: 'c_registro' }))).toBe('nao_encontrado');
    expect(await recusa(regs.opcoes(dono, { ...p, empresa_id: 'e9' }))).toBe('sem_permissao');
    expect(await recusa(regs.opcoes(acesso({ acoesDoCadastro: () => [] }), p))).toBe('sem_permissao');
  });
});
