/** D-PROD-785 — as etapas do processo no núcleo: a definição, quem passa, a condição, as regras e o serviço que decide. */
import { beforeEach, describe, expect, it } from 'vitest';
import * as S from '../../compartilhado/makStudio/index.js';
import { ondeSeUsa } from '../../compartilhado/makStudio/ondeSeUsa.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { criarArmazemEmMemoria, criarServicoDeDefinicoes, criarServicoDeRegistros } from '../../compartilhado/makStudio/servico/index.js';
import { comRecibo } from '../apoio/definicoesDeTeste.js';

const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const passagens = [
  { de: 'o_pedido', para: 'o_cortado' },
  { de: 'o_cortado', para: 'o_entregue', acao: 'confirmar', quando: { campo: 'c_peso', op: 'nao_vazio' } },
  { de: 'o_cortado', para: 'o_pedido', grupo: 'g_chefes' },
];
const modulo = (etapas = {}, resto = {}) => ({
  formato: 1, tipo: 'modulo', nome: 'Encomenda', grupos_acesso: [{ id: 'g_chefes', nome: 'Chefes' }],
  campos: [
    { id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente', obrigatorio: true },
    { id: 'c_peso', tipo: 'decimal', rotulo: 'Peso' },
    { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', filtro: true, opcoes: [{ id: 'o_pedido', rotulo: 'Pedido', cor: 'azul' }, { id: 'o_cortado', rotulo: 'Cortado' }, { id: 'o_entregue', rotulo: 'Entregue', cor: 'verde' }] },
    { id: 'c_taxa', tipo: 'formula', rotulo: 'Taxa', formula: { op: 'se', condicao: { campo: 'c_etapa', op: 'igual', valor: 'o_pedido' }, args: [{ valor: '1' }, { valor: '2' }] } },
  ],
  fluxo: { confirmacao: true, etapas: { campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'], passagens, ...etapas } }, ...resto,
});
const problemas = (d) => S.conferirModulo(d, { catalogo: CATALOGO_DO_MAIKE }).problemas.map((p) => p.codigo);
const aplicar = (d, ...alteracoes) => S.CONSTRUTOR_DO_MODULO.aplicar(d, alteracoes).definicao;

describe('a definição', () => {
  it('confere campo, começo, fim e passagens, cada uma com frase própria', () => {
    expect(problemas(modulo())).toEqual([]);
    expect(problemas(modulo({ passagens: undefined }))).toEqual([]);
    expect(problemas(modulo({ campo: 'c_peso' }))).toEqual(['etapas_sem_campo']);
    expect(problemas(modulo({ inicial: 'o_nada' }))).toEqual(['etapa_inicial']);
    expect(problemas(modulo({ fim: ['o_pedido'] }))).toEqual(expect.arrayContaining(['etapa_inicial', 'etapa_encerrada']));
    expect(problemas(modulo({ passagens: [{ de: 'o_pedido', para: 'o_nada' }] }))).toEqual(['etapa_desconhecida']);
    expect(problemas(modulo({ passagens: [passagens[0], passagens[0]] }))).toEqual(['repetido']);
    expect(problemas(modulo({ passagens: [{ ...passagens[0], grupo: 'g_nada' }] }))).toEqual(['grupo_desconhecido']);
    expect(problemas(modulo({ passagens: [{ ...passagens[0], quando: { campo: 'c_nada', op: 'vazio' } }] }))).toHaveLength(1);
    expect(problemas(modulo({ passagens: [{ ...passagens[0], acao: 'mandar' }] }))).toEqual(['formato']);
    expect(problemas(modulo({ outra: 1 }))).toEqual(['chave_desconhecida']);
    const escondida = modulo(); escondida.campos[2].visivel_se = { campo: 'c_peso', op: 'nao_vazio' };
    expect(problemas(escondida)).toContain('etapa_escondida');
  });
  it('as visões quadro e calendário pedem o campo certo, e somem junto com ele', () => {
    const com = (listagem) => modulo({}, { telas: { listagem } });
    expect(problemas(com({ modo: 'quadro', quadro_por: 'c_etapa' }))).toEqual([]);
    expect(problemas(com({ modo: 'quadro' }))).toEqual(['visao_sem_campo']);
    expect(problemas(com({ modo: 'calendario', calendario_por: 'c_peso' }))).toEqual(['visao_sem_campo']);
    expect(problemas(com({ modo: 'mapa' }))).toEqual(['formato']);
    expect(aplicar(com({ modo: 'quadro', quadro_por: 'c_etapa' }), { op: 'remover_campo', campo: 'c_etapa' }).telas.listagem).toEqual({});
    expect(S.listaDoModulo(com({ modo: 'quadro', quadro_por: 'c_etapa' }), null)).toMatchObject({ modo: 'quadro', quadro_por: 'c_etapa' });
    const restrito = com({ modo: 'quadro', quadro_por: 'c_etapa' }); restrito.campos[2].grupo_acesso = 'g_chefes';
    expect(S.listaDoModulo(restrito, {})).toMatchObject({ modo: 'tabela', quadro_por: null });
  });
  it('definir_etapas troca só o que veio; desligar a aprovação não leva as etapas embora', () => {
    let d = aplicar(modulo(), { op: 'definir_etapas', etapas: { passagens: null } });
    expect(d.fluxo).toEqual({ confirmacao: true, etapas: { campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'] } });
    d = aplicar(d, { op: 'definir_fluxo', fluxo: null });
    expect(d.fluxo).toEqual({ etapas: { campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'] } });
    expect(aplicar(d, { op: 'definir_etapas', etapas: null })).not.toHaveProperty('fluxo');
    expect(aplicar(modulo(), { op: 'definir_etapas', etapas: null }).fluxo).toEqual({ confirmacao: true });
    expect(S.compararVersoes(modulo(), modulo({ fim: [] })).map((m) => m.codigo)).toEqual(['etapas']);
    expect(S.compararVersoes(modulo(), { ...modulo(), fluxo: { ...modulo().fluxo, confirmacao: false } }).map((m) => m.codigo)).toEqual(['fluxo']);
    expect(ondeSeUsa(modulo(), 'c_etapa')).toMatchObject({ aprovacao: false, etapas: true });
    expect(S.etapasEmPalavras(modulo())).toBe('Pedido (começa), Cortado, Entregue (encerra); passa de Pedido para Cortado; de Cortado para Entregue (quem confirma, só se com condição); de Cortado para Pedido (grupo Chefes)');
  });
});

describe('quem pode passar', () => {
  const r = (etapa, situacao = 'aberto') => ({ situacao, valores: { c_cliente: 'Ana', c_etapa: etapa } });
  const para = (reg, acoes = TODAS, grupos = null, d = modulo()) => S.passagensPossiveis(d, reg, { acoes, grupos }).map((o) => o.id);
  it('mostra só as passagens da pessoa e da etapa em que o registro está', () => {
    expect(para(r('o_pedido'))).toEqual(['o_cortado']);
    expect(para(r(undefined))).toEqual(['o_cortado']);
    expect(para(r('o_cortado'))).toEqual(['o_pedido', 'o_entregue']);
    expect(para(r('o_cortado'), ['visualizar', 'editar'], {})).toEqual([]);
    expect(para(r('o_cortado'), ['visualizar', 'confirmar'], {})).toEqual(['o_entregue']);
    expect(para(r('o_cortado'), ['visualizar'], { g_chefes: 'editar' })).toEqual(['o_pedido']);
    expect(para(r('o_entregue'))).toEqual([]);
    expect(para(r('o_pedido', 'confirmado'))).toEqual(['o_cortado']);
    expect(para(r('o_pedido', 'aguardando_aprovacao'))).toEqual([]);
    expect(para(r('o_pedido', 'cancelado'))).toEqual([]);
    expect(para(r('o_pedido'), TODAS, null, modulo({ passagens: undefined }))).toEqual(['o_cortado', 'o_entregue']);
  });
  it('sem etapas, nada muda no que se pode fazer', () => {
    const d = { ...modulo(), fluxo: { confirmacao: true } };
    expect(S.acoesPossiveis(d, { situacao: 'aberto' }, TODAS)).toEqual(['alterar', 'confirmar', 'excluir']);
    expect(S.acoesPossiveis(modulo(), { situacao: 'confirmado' }, TODAS)).toEqual(['cancelar', 'passar']);
    expect(para(r('o_pedido'), TODAS, null, d)).toEqual([]);
  });
});

describe('o que a etapa nova passa a exigir', () => {
  const d = modulo(); d.grupos_acesso = [...d.grupos_acesso, { id: 'g_gestao', nome: 'Gestão' }];
  d.campos = [...d.campos, { id: 'c_nota', tipo: 'texto_curto', rotulo: 'Nota', grupo_acesso: 'g_gestao', obrigatorio_se: { campo: 'c_etapa', op: 'igual', valor: 'o_cortado' } }];
  const passar = (grupos) => S.passarDeEtapa(d, { situacao: 'aberto', valores: { c_cliente: 'Ana', c_etapa: 'o_pedido' } }, 'o_cortado', { acoes: TODAS, grupos, hoje: '2026-12-22', agora: '2026-12-22T12:00:00.000Z' });
  it('impede só quem pode preencher; quem só vê o campo passa e é avisado, e quem não vê não fica sabendo', () => {
    expect(passar(null)).toMatchObject({ ok: false, codigo: 'registro_invalido', detalhes: { erros: [{ campo: 'c_nota' }] } });
    expect(passar({ g_gestao: 'editar' })).toMatchObject({ ok: false, codigo: 'registro_invalido' });
    expect(passar({ g_gestao: 'ver' })).toMatchObject({ ok: true, avisos: [{ campo: 'c_nota', codigo: 'obrigatorio' }] });
    expect(passar({})).toMatchObject({ ok: true, avisos: [] });
  });
});

describe('o serviço', () => {
  let regs; let defs; let armazem; let n;
  const pessoa = (o = {}) => ({ clienteId: 'cli1', usuario: { id: 'u1', rotulo: 'Ana' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true, acoesDoModulo: () => TODAS, gruposDoModulo: () => null, hoje: (_e, i) => i.slice(0, 10), ...o });
  const dono = pessoa();
  beforeEach(() => {
    armazem = criarArmazemEmMemoria(); n = 0;
    const porta = { catalogo: CATALOGO_DO_MAIKE, agora: () => '2026-12-22T12:00:00.000Z', novoId: () => `id${(n += 1)}`, transacao: armazem.transacao };
    defs = comRecibo(criarServicoDeDefinicoes(porta)); regs = criarServicoDeRegistros(porta);
  });
  const publicar = async (documento) => { const { definicao: d } = await defs.criar(dono, { documento }); return (await defs.publicar(dono, { id: d.id, versao: 1, para: 'teste' })).definicao; };
  const comando = (d, o) => ({ operation_id: `op-${(n += 1)}`, modulo_id: d.id, versao_definicao: d.versao_teste, empresa_id: 'e1', ambiente: 'teste', registro_id: 'r1', ...o });
  const recusa = (p) => p.then(() => 'passou', (e) => e.codigo);

  it('começa na primeira, ignora a etapa que vem no formulário e só passa por onde se passa', async () => {
    const d = await publicar(modulo());
    const criado = await regs.executar(dono, comando(d, { acao: 'criar', valores: { c_cliente: 'Ana', c_etapa: 'o_entregue' } }));
    expect(criado).toMatchObject({ registro: { valores: { c_etapa: 'o_pedido', c_taxa: '1' } }, avisos: [{ codigo: 'etapa_so_passando' }] });
    expect(await regs.executar(dono, comando(d, { acao: 'alterar', versao_registro: 1, valores: { c_etapa: 'o_cortado' } }))).toMatchObject({ registro: { valores: { c_etapa: 'o_pedido' } } });
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 2, etapa: 'o_entregue' })))).toBe('passagem_nao_permitida');
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 1, etapa: 'o_cortado' })))).toBe('registro_desatualizado');
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 2 })))).toBe('etapa_desconhecida');
    // A conta que depende da etapa acompanha enquanto o registro está aberto.
    expect(await regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 2, etapa: 'o_cortado' }))).toMatchObject({ versao: 3, registro: { situacao: 'aberto', valores: { c_etapa: 'o_cortado', c_taxa: '2', c_cliente: 'Ana' } } });
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 3, etapa: 'o_entregue' })))).toBe('condicao_da_etapa');
    expect((await regs.listar(dono, { modulo_id: d.id, empresa_id: 'e1', ambiente: 'teste', filtros: [{ campo: 'c_etapa', op: 'igual', valor: 'o_cortado' }] })).registros).toHaveLength(1);
  });
  it('confirmado, a etapa anda sem mudar o que foi lançado, fica na trilha, e cancelado não anda', async () => {
    const d = await publicar(modulo());
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { c_cliente: 'Ana', c_peso: '10' } }));
    await regs.executar(dono, comando(d, { acao: 'confirmar', versao_registro: 1 }));
    const passou = await regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 2, etapa: 'o_cortado' }));
    expect(passou.registro).toMatchObject({ situacao: 'confirmado', valores: { c_cliente: 'Ana', c_peso: '10', c_etapa: 'o_cortado', c_taxa: '1' } });
    expect(armazem.ver('cli1').trilha.at(-1)).toMatchObject({ acao: 'studio.registro.mudou_de_etapa', antes: { valores: { c_etapa: 'o_pedido' } }, depois: { valores: { c_etapa: 'o_cortado' } } });
    await regs.executar(dono, comando(d, { acao: 'cancelar', versao_registro: 3, motivo: 'erro' }));
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 4, etapa: 'o_pedido' })))).toBe('situacao_nao_permite');
  });
  it('quem não pode é recusado; a versão antiga do aparelho não abre passagem fechada, e quem só confirma passa a dele', async () => {
    const antes = { ...modulo(), fluxo: { confirmacao: true } };
    let d = await publicar(antes);
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { c_cliente: 'Ana', c_peso: '10', c_etapa: 'o_cortado' } }));
    await regs.executar(dono, comando(d, { acao: 'criar', registro_id: 'r2', valores: { c_cliente: 'Bia' } }));
    await defs.alterar(dono, { id: d.id, versao: d.versao, alteracoes: [{ op: 'definir_etapas', etapas: modulo().fluxo.etapas }] });
    const velha = d.versao_teste;
    d = (await defs.publicar(dono, { id: d.id, versao: d.versao + 1, para: 'teste' })).definicao;
    const so = (acoes, grupos = {}) => pessoa({ acoesDoModulo: () => acoes, gruposDoModulo: () => grupos });
    expect(await recusa(regs.executar(so(['visualizar', 'editar']), comando(d, { acao: 'passar', versao_registro: 1, etapa: 'o_entregue' })))).toBe('sem_permissao_etapa');
    expect(await recusa(regs.executar(so(['visualizar', 'editar']), comando(d, { acao: 'passar', versao_registro: 1, etapa: 'o_pedido' })))).toBe('sem_permissao_etapa');
    expect(await regs.executar(so(['visualizar', 'confirmar']), comando(d, { acao: 'passar', versao_registro: 1, etapa: 'o_entregue' }))).toMatchObject({ registro: { valores: { c_etapa: 'o_entregue' } } });
    // Da versão de antes das etapas: Pedido → Entregue não existe hoje, e o resto da mudança vale; Pedido → Cortado existe.
    const pulou = await regs.executar(dono, comando(d, { acao: 'alterar', registro_id: 'r2', versao_definicao: velha, versao_registro: 1, valores: { c_etapa: 'o_entregue', c_peso: '5' } }));
    expect(pulou).toMatchObject({ registro: { valores: { c_etapa: 'o_pedido', c_peso: '5' } }, avisos: [{ codigo: 'etapa_so_passando' }] });
    expect(await regs.executar(dono, comando(d, { acao: 'alterar', registro_id: 'r2', versao_definicao: velha, versao_registro: 2, valores: { c_etapa: 'o_cortado' } }))).toMatchObject({ registro: { valores: { c_etapa: 'o_cortado', c_taxa: '2' } }, avisos: [] });
  });
  it('a regra do módulo que a etapa nova faz valer recusa a passagem; a que já valia não atrapalha', async () => {
    const quando = { campo: 'c_etapa', op: 'igual', valor: 'o_cortado' };
    const d = await publicar(modulo({}, { regras: [
      { id: 'r_peso', quando: { e: [quando, { campo: 'c_peso', op: 'vazio' }] }, entao: 'recusar', mensagem: 'Pese antes de cortar' },
      { id: 'r_leve', quando: { campo: 'c_peso', op: 'menor', valor: '5' }, entao: 'avisar', mensagem: 'Muito leve' },
      { id: 'r_corte', quando, entao: 'avisar', mensagem: 'Avise o cliente' },
    ] }));
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { c_cliente: 'Ana' } }));
    await expect(regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 1, etapa: 'o_cortado' }))).rejects.toThrow('Pese antes de cortar');
    await regs.executar(dono, comando(d, { acao: 'alterar', versao_registro: 1, valores: { c_peso: '3' } }));
    expect((await regs.executar(dono, comando(d, { acao: 'passar', versao_registro: 2, etapa: 'o_cortado' }))).avisos.map((a) => a.mensagem)).toEqual(['Avise o cliente']);
  });
});
