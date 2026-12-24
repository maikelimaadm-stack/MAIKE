import { beforeEach, describe, expect, it } from 'vitest';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { mudancasSemPermissao } from '../../compartilhado/makStudio/registro.js';
import { criarArmazemEmMemoria, criarServicoDeDefinicoes, criarServicoDeRegistros } from '../../compartilhado/makStudio/servico/index.js';
import { checklist, comRecibo, saidaDeMadeira } from '../apoio/definicoesDeTeste.js';

const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const acesso = (o = {}) => ({
  clienteId: 'cli1', usuario: { id: 'u1', rotulo: 'Ana' }, construtor: ['visualizar', 'configurar', 'publicar'],
  podeNaEmpresa: (e) => ['e1', 'e2'].includes(e), acoesDoModulo: () => TODAS, gruposDoModulo: () => null, hoje: (_e, i) => i.slice(0, 10), ...o,
});
const dono = acesso();
const operador = acesso({ usuario: { id: 'u2', rotulo: 'Beto' }, construtor: [], acoesDoModulo: () => ['visualizar', 'novo', 'editar', 'confirmar'], gruposDoModulo: () => ({}) });
const maquinas = { m1: { id: 'm1', rotulo: 'Caminhão 12', dados: { placa: 'ABC1D23' }, listas: { combustiveis: ['p1'] } } };

let armazem; let defs; let regs; let relogio; let n;
beforeEach(() => {
  armazem = criarArmazemEmMemoria({ cadastros: { bem_patrimonial: maquinas }, pessoas: ['u1', 'u2'] }); relogio = '2026-12-22T12:00:00.000Z'; n = 0;
  const porta = {
    catalogo: CATALOGO_DO_MAIKE, agora: () => relogio, novoId: () => `id${(n += 1)}`, transacao: armazem.transacao,
  };
  defs = comRecibo(criarServicoDeDefinicoes(porta)); regs = criarServicoDeRegistros(porta);
});
const recusa = (p) => p.then(() => 'passou', (e) => e.codigo);
const publicar = async (documento) => {
  const { definicao: d } = await defs.criar(dono, { documento });
  const r = await defs.publicar(dono, { id: d.id, versao: 1, para: 'teste' });
  return r.definicao;
};
const valores = { c_motorista: 'João', c_especie: 'o_teca', c_quantidade: '30.5', c_preco: '250.10', c_destino: 'Serraria', c_veiculo: { id: 'm1', rotulo: 'nome velho' } };
const comando = (d, o) => ({ operation_id: `op-${(n += 1)}`, modulo_id: d.id, versao_definicao: d.versao_teste, empresa_id: 'e1', ambiente: 'teste', registro_id: 'r1', ...o });

describe('definições', () => {
  it('guarda, altera, publica para teste e promove; sem teste ou com integração simulada não vai para todos', async () => {
    const { definicao: d } = await defs.criar(dono, { documento: saidaDeMadeira() });
    expect(await recusa(defs.publicar(dono, { id: d.id, versao: 1, para: 'todos' }))).toBe('sem_teste');
    const p = await defs.publicar(dono, { id: d.id, versao: 1, para: 'teste' });
    expect(p).toMatchObject({ numero: 1, definicao: { versao_teste: 1, versao_real: null } });
    expect(await recusa(defs.publicar(dono, { id: d.id, versao: 2, para: 'todos' }))).toBe('integracao_so_simulada');
    expect(await recusa(defs.publicar(dono, { id: d.id, versao: 2, para: 'teste' }))).toBe('sem_mudanca');
    const c = await publicar(checklist());
    expect((await defs.publicar(dono, { id: c.id, versao: c.versao, para: 'todos' })).definicao.versao_real).toBe(1);
  });
  it('simular não guarda; duas pessoas ao mesmo tempo não se atropelam; sem permissão não mexe', async () => {
    const { definicao: d } = await defs.criar(dono, { documento: checklist() });
    const alteracoes = [{ op: 'adicionar_campo', campo: { tipo: 'foto', rotulo: 'Foto' } }];
    expect(await defs.simular(dono, { id: d.id, alteracoes })).toMatchObject({ mudancas: [{ codigo: 'novo' }] });
    expect((await defs.alterar(dono, { id: d.id, versao: 1, alteracoes })).definicao.versao).toBe(2);
    expect(await recusa(defs.alterar(dono, { id: d.id, versao: 1, alteracoes }))).toBe('definicao_desatualizada');
    expect(await recusa(defs.alterar(operador, { id: d.id, versao: 2, alteracoes }))).toBe('sem_permissao');
    expect(await recusa(defs.trocarRascunho(acesso({ clienteId: 'cli2' }), { id: d.id, versao: 2, documento: checklist() }))).toBe('nao_encontrado');
  });
  it('repetir o envio não cria nem publica de novo; o mesmo código com outro conteúdo é recusado', async () => {
    const pedido = { operation_id: 'x1', documento: checklist() };
    const um = await defs.criar(dono, pedido);
    expect(await defs.criar(dono, structuredClone(pedido))).toEqual({ ...um, repetido: true });
    expect(await defs.listar(dono)).toHaveLength(1);
    expect((await defs.listar(dono))[0]).not.toHaveProperty('rascunho');
    expect(await recusa(defs.criar(dono, { ...pedido, documento: saidaDeMadeira() }))).toBe('operacao_repetida');
    const publica = { operation_id: 'x2', id: um.definicao.id, versao: 1, para: 'teste' };
    await defs.publicar(dono, publica);
    expect(await defs.publicar(dono, publica)).toMatchObject({ repetido: true, numero: 1, definicao: { versao: 2 } });
    expect(await recusa(defs.publicar(acesso({ construtor: ['visualizar'] }), publica))).toBe('sem_permissao');
    expect(Object.values(armazem.ver('cli1').operacoes).map((o) => o.resposta)).toEqual([{ id: um.definicao.id, versao: 1 }, { id: um.definicao.id, versao: 2, numero: 1, mudancas: [] }]);
  });
  it('nasce em branco com alterações, ou de um documento com alterações por cima', async () => {
    const alteracoes = [{ op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'Motorista' } }];
    const a = await defs.criar(dono, { tipo: 'modulo', nome: 'Visitas', alteracoes });
    expect(a.definicao).toMatchObject({ nome: 'Visitas', tipo: 'modulo', rascunho: { campos: [{ id: 'c_motorista' }] } });
    expect((await defs.criar(dono, { documento: a.definicao.rascunho, alteracoes: [{ op: 'remover_campo', campo: 'c_motorista' }] })).definicao.rascunho.campos).toEqual([]);
    expect(await recusa(defs.criar(dono, { tipo: 'nada', nome: 'x' }))).toBe('definicao_invalida');
    expect(await recusa(defs.criar(dono, { tipo: 'modulo', nome: 'x', alteracoes: [{ op: 'apagar_tudo' }] }))).toBe('alteracao_recusada');
    expect(await recusa(defs.criar(dono, { tipo: 'modulo', nome: 'x', alteracoes: [{ op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'a', padrao: 'a\u0000' } }] }))).toBe('definicao_invalida');
  });
  it('mostra o que mudou entre versões e só entrega a quem existe', async () => {
    let d = await publicar(checklist());
    d = (await defs.alterar(dono, { id: d.id, versao: d.versao, alteracoes: [{ op: 'adicionar_campo', campo: { tipo: 'inteiro', rotulo: 'Nota' } }] })).definicao;
    expect(await defs.comparar(dono, { id: d.id, de: 1 })).toMatchObject({ mudancas: [{ codigo: 'novo', campo: 'c_nota' }] });
    expect(await defs.comparar(dono, { id: d.id })).toEqual(await defs.comparar(dono, { id: d.id, de: 1 }));
    expect(await defs.abrir(dono, d.id)).toMatchObject({ publicacao: { ok: true }, publicados: ['c_maquina', 'c_horimetro', 'c_itens', 'c_itens.i_item', 'c_itens.i_ok', 'c_itens.i_minutos', 'c_itens.i_problema', 'c_minutos'], versoes: [{ numero: 1, criado_por: 'u1' }] });
    expect(await recusa(defs.comparar(dono, { id: d.id, de: 1, ate: 7 }))).toBe('nao_encontrado');
    expect(await recusa(defs.definirAcesso(dono, { id: d.id, versao: d.versao, empresas: ['e9'], testadores: [] }))).toBe('nao_encontrado');
    expect(await recusa(defs.definirAcesso(dono, { id: d.id, versao: d.versao, empresas: null, testadores: ['u9'] }))).toBe('nao_encontrado');
  });
  it('voltar a uma versão antiga aposenta o que nasceu depois', async () => {
    let d = await publicar(checklist());
    d = (await defs.alterar(dono, { id: d.id, versao: d.versao, alteracoes: [{ op: 'adicionar_campo', campo: { id: 'c_nota', tipo: 'inteiro', rotulo: 'Nota' } }] })).definicao;
    d = (await defs.publicar(dono, { id: d.id, versao: d.versao, para: 'teste' })).definicao;
    d = (await defs.trocarRascunho(dono, { id: d.id, versao: d.versao, da_versao: 1 })).definicao;
    expect(d.rascunho.campos.find((c) => c.id === 'c_nota').aposentado).toBe(true);
    expect((await defs.publicar(dono, { id: d.id, versao: d.versao, para: 'teste' })).numero).toBe(3);
  });
  it('cada pessoa baixa só o que recebeu, sem os campos que não vê', async () => {
    let d = await publicar(saidaDeMadeira());
    expect(await defs.disponiveis(operador, { empresa_id: 'e1', ambiente: 'teste' })).toEqual([]);
    d = (await defs.definirAcesso(dono, { id: d.id, versao: d.versao, empresas: ['e1'], testadores: ['u2'] })).definicao;
    const [x] = await defs.disponiveis(operador, { empresa_id: 'e1', ambiente: 'teste' });
    expect(x.documento.campos.find((c) => c.id === 'c_total')).toEqual({ id: 'c_total', tipo: 'formula', rotulo: 'Valor total', grupo_acesso: 'g_valores', oculto: true });
    expect(await defs.disponiveis(operador, { empresa_id: 'e2', ambiente: 'teste' })).toEqual([]);
    expect(await defs.disponiveis(operador, { empresa_id: 'e1', ambiente: 'real' })).toEqual([]);
    await defs.mudarSituacao(dono, { id: d.id, versao: d.versao, situacao: 'desativado' });
    expect(await defs.disponiveis(dono, { empresa_id: 'e1', ambiente: 'teste' })).toEqual([]);
  });
  it('o arquivado volta: em rascunho se nunca teve versão, fora do ar se já teve; ninguém volta a rascunho sem estar arquivado', async () => {
    const mudar = async (d, situacao) => (await defs.mudarSituacao(dono, { id: d.id, versao: d.versao, situacao })).definicao;
    let novo = (await defs.criar(dono, { documento: saidaDeMadeira() })).definicao;
    await expect(mudar(novo, 'rascunho')).rejects.toMatchObject({ codigo: 'situacao_invalida' });
    novo = await mudar(novo, 'arquivado');
    await expect(mudar(novo, 'desativado')).rejects.toMatchObject({ codigo: 'situacao_invalida' });
    expect((await mudar(novo, 'rascunho')).situacao).toBe('rascunho');
    let usado = await mudar(await publicar(saidaDeMadeira()), 'arquivado');
    await expect(mudar(usado, 'rascunho')).rejects.toMatchObject({ codigo: 'situacao_invalida' });
    usado = await mudar(usado, 'desativado');
    expect(await defs.disponiveis(dono, { empresa_id: 'e1', ambiente: 'teste' })).toEqual([]);
  });
});

describe('registros', () => {
  it('cria com número, conta, nome e placa de hoje; repetir o envio não duplica', async () => {
    const d = await publicar(saidaDeMadeira());
    const c = comando(d, { acao: 'criar', valores, criado_no_aparelho: '2026-12-20T09:00:00.000Z' });
    const um = await regs.executar(dono, c);
    expect(um).toMatchObject({ repetido: false, registro: { numero: 1, situacao: 'aberto', titulo: '1 · Serraria', versao: 1, valores: { c_data: '2026-12-20', c_total: '7628.05', c_placa: 'ABC1D23', c_veiculo: { id: 'm1', rotulo: 'Caminhão 12' } } } });
    expect(await regs.executar(dono, structuredClone(c))).toEqual({ ...um, repetido: true });
    expect(await recusa(regs.executar(dono, { ...c, valores: { ...valores, c_quantidade: '1' } }))).toBe('operacao_repetida');
    expect(await recusa(regs.executar(dono, { ...c, operation_id: 'outra' }))).toBe('id_em_uso');
    expect((await regs.listar(dono, { modulo_id: d.id, empresa_id: 'e1', ambiente: 'teste' })).registros).toHaveLength(1);
  });
  it('confirma com aprovação, simula o financeiro e desfaz ao cancelar', async () => {
    const d = await publicar(saidaDeMadeira());
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { ...valores, c_quantidade: '50' } }));
    expect(await regs.executar(dono, comando(d, { acao: 'confirmar', versao_registro: 1 }))).toMatchObject({ registro: { situacao: 'aguardando_aprovacao' } });
    expect(await recusa(regs.executar(acesso({ acoesDoModulo: () => ['visualizar', 'confirmar'] }), comando(d, { acao: 'aprovar', versao_registro: 2 })))).toBe('sem_permissao');
    expect(await regs.executar(dono, comando(d, { acao: 'aprovar', versao_registro: 2 }))).toMatchObject({ registro: { situacao: 'confirmado' } });
    const onde = { modulo_id: d.id, empresa_id: 'e1', ambiente: 'teste', registro_id: 'r1' };
    expect((await regs.ler(dono, onde)).efeitos).toMatchObject([{ tipo: 'financeiro.receita', modo: 'simulado', estado: 'simulado', pedido: { valor: '12505' } }]);
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'alterar', versao_registro: 3, valores: { c_obs: 'x' } })))).toBe('situacao_nao_permite');
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'cancelar', versao_registro: 3 })))).toBe('falta_motivo');
    await regs.executar(dono, comando(d, { acao: 'cancelar', versao_registro: 3, motivo: 'erro' }));
    expect((await regs.ler(dono, onde)).efeitos).toMatchObject([{ estado: 'desfeito' }]);
  });
  it('mudança ao mesmo tempo vira conflito, com o valor atual para comparar', async () => {
    const d = await publicar(checklist());
    const linha = [{ linha_id: 'l1', valores: { i_item: 'Óleo', i_ok: true } }];
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { c_maquina: { id: 'm1' }, c_horimetro: '10', c_itens: linha } }));
    await regs.executar(dono, comando(d, { acao: 'alterar', versao_registro: 1, valores: { c_horimetro: '11' } }));
    const erro = await regs.executar(dono, comando(d, { acao: 'alterar', versao_registro: 1, valores: { c_horimetro: '12' } })).catch((e) => e);
    expect(erro).toMatchObject({ codigo: 'registro_desatualizado', especie: 'conflito', detalhes: { versao: 2, atual: { valores: { c_horimetro: '11' } } } });
  });
  it('feito sem internet numa versão antiga entra e fica para revisão', async () => {
    let d = await publicar(checklist());
    const feitoNaV1 = comando(d, { acao: 'criar', valores: { c_maquina: { id: 'm1' }, c_horimetro: '10', c_itens: [{ linha_id: 'l1', valores: { i_item: 'Óleo', i_ok: true } }] } });
    d = (await defs.alterar(dono, { id: d.id, versao: d.versao, alteracoes: [{ op: 'adicionar_campo', campo: { id: 'c_turno', tipo: 'texto_curto', rotulo: 'Turno', obrigatorio: true } }, { op: 'remover_campo', campo: 'c_horimetro' }] })).definicao;
    d = (await defs.publicar(dono, { id: d.id, versao: d.versao, para: 'teste' })).definicao;
    const { registro } = await regs.executar(dono, feitoNaV1);
    expect(registro).toMatchObject({ versao_criacao: 1, versao_atual: 2, revisar: ['c_turno'], valores: { c_horimetro: '10' } });
    const pronto = await regs.executar(dono, comando(d, { acao: 'alterar', versao_registro: 1, valores: { c_turno: 'Manhã' } }));
    expect(pronto.registro.revisar).toEqual([]);
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'criar', registro_id: 'r9', versao_definicao: 99, valores: {} })))).toBe('versao_desconhecida');
  });
  it('acesso: módulo não recebido, empresa de fora, campo restrito na resposta, no filtro e nos efeitos', async () => {
    let d = await publicar(saidaDeMadeira());
    expect(await recusa(regs.executar(operador, comando(d, { acao: 'criar', valores })))).toBe('modulo_indisponivel');
    d = (await defs.definirAcesso(dono, { id: d.id, versao: d.versao, empresas: null, testadores: ['u2'] })).definicao;
    expect(await recusa(regs.executar(operador, comando(d, { acao: 'criar', empresa_id: 'e9', valores })))).toBe('modulo_indisponivel');
    expect(await recusa(regs.executar(operador, comando(d, { acao: 'criar', valores })))).toBe('registro_invalido');
    const { c_preco: _preco, ...semPreco } = valores;
    const { registro } = await regs.executar(operador, comando(d, { acao: 'criar', valores: semPreco }));
    expect(registro.valores).not.toHaveProperty('c_total');
    expect(registro.revisar).toEqual([]);
    const onde = { modulo_id: d.id, empresa_id: 'e1', ambiente: 'teste' };
    expect((await regs.ler(dono, { ...onde, registro_id: 'r1' })).registro.revisar).toEqual(['c_preco']);
    expect(await recusa(regs.executar(operador, comando(d, { acao: 'confirmar', versao_registro: 1 })))).toBe('falta_revisar');
    expect(await recusa(regs.listar(operador, { ...onde, filtros: [{ campo: 'c_total', op: 'maior_igual', valor: '1' }] }))).toBe('filtro_invalido');
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'criar', registro_id: 'r2', valores: { ...valores, c_veiculo: { id: 'inventado' } } })))).toBe('registro_invalido');
  });
  it('restringir um campo vale também para quem cita a versão antiga', async () => {
    const livre = saidaDeMadeira();
    for (const c of livre.campos) if (c.grupo_acesso) delete c.grupo_acesso;
    livre.campos.push({ id: 'c_pecas', tipo: 'subtabela', rotulo: 'Peças', campos: [{ id: 'i_nome', tipo: 'texto_curto', rotulo: 'Peça' }, { id: 'i_custo', tipo: 'monetario', rotulo: 'Custo' }] });
    const restrito = structuredClone(livre);
    for (const c of restrito.campos) if (['c_preco', 'c_total'].includes(c.id)) c.grupo_acesso = 'g_valores';
    let d = await publicar(livre);
    const pecas = [{ linha_id: 'l1', valores: { i_nome: 'Corrente', i_custo: '10' } }];
    await regs.executar(dono, comando(d, { acao: 'criar', valores: { ...valores, c_pecas: pecas } }));
    d = (await defs.trocarRascunho(dono, { id: d.id, versao: d.versao, documento: restrito })).definicao;
    d = (await defs.publicar(dono, { id: d.id, versao: d.versao, para: 'teste' })).definicao;
    d = (await defs.definirAcesso(dono, { id: d.id, versao: d.versao, empresas: null, testadores: ['u2'] })).definicao;
    const erroDe = (c) => regs.executar(operador, c).then(() => null, (e) => e);
    for (const versao_definicao of [1, 2]) {
      const semPermissao = { codigo: 'registro_invalido', detalhes: { erros: [{ campo: 'c_preco', codigo: 'sem_permissao_campo' }] } };
      expect(await erroDe(comando(d, { acao: 'alterar', versao_definicao, versao_registro: 1, valores: { c_preco: '1' } }))).toMatchObject(semPermissao);
      expect(await erroDe(comando(d, { acao: 'confirmar', versao_definicao, versao_registro: 1, valores: { c_preco: null } }))).toMatchObject(semPermissao);
      expect(await erroDe(comando(d, { acao: 'criar', versao_definicao, registro_id: `n${versao_definicao}`, valores }))).toMatchObject(semPermissao);
    }
    // O conflito devolve o registro como a versão de hoje o mostra, e não com o que a antiga mostrava.
    const conflito = await erroDe(comando(d, { acao: 'alterar', versao_definicao: 1, versao_registro: 9, valores: { c_destino: 'x' } }));
    expect(conflito.codigo).toBe('registro_desatualizado');
    expect(conflito.detalhes.atual.valores).not.toHaveProperty('c_preco');
    // O que não é restrito continua entrando pela versão antiga, e quem tem o grupo também.
    expect((await regs.executar(operador, comando(d, { acao: 'alterar', versao_definicao: 1, versao_registro: 1, valores: { c_destino: 'Usina' } }))).registro.valores).toMatchObject({ c_destino: 'Usina' });
    const comGrupo = acesso({ usuario: { id: 'u2', rotulo: 'Beto' }, gruposDoModulo: () => ({ g_valores: 'editar' }) });
    expect((await regs.executar(comGrupo, comando(d, { acao: 'alterar', versao_definicao: 1, versao_registro: 2, valores: { c_preco: '2' } }))).registro.valores.c_preco).toBe('2');
  });
  it('num item de lista, a restrição de hoje também vale', () => {
    const def = { campos: [{ id: 'c_pecas', tipo: 'subtabela', rotulo: 'Peças', campos: [{ id: 'i_nome', tipo: 'texto_curto', rotulo: 'Peça' }, { id: 'i_custo', tipo: 'monetario', rotulo: 'Custo', grupo_acesso: 'g' }] }] };
    const antes = { c_pecas: [{ linha_id: 'l1', valores: { i_nome: 'Corrente', i_custo: '10' } }] };
    const com = (i_custo, linha_id = 'l1') => mudancasSemPermissao(def, { c_pecas: [{ linha_id, valores: { i_nome: 'Outra', i_custo } }] }, antes, {});
    // Quem não vê o custo não acerta tentando: o valor certo é recusado igual ao errado.
    expect(com('10')).toHaveLength(1);
    expect(com('11')).toMatchObject([{ campo: 'c_pecas', linha: 'l1', item: 'i_custo', codigo: 'sem_permissao_campo' }]);
    expect(com('5', 'l2')).toMatchObject([{ linha: 'l2', item: 'i_custo' }]);
    expect(com(undefined, 'l2')).toEqual([]);
  });
  it('confirmar já corrigindo pede também a permissão de editar', async () => {
    const d = await publicar(saidaDeMadeira());
    await regs.executar(dono, comando(d, { acao: 'criar', valores }));
    const soConfirma = acesso({ acoesDoModulo: () => ['visualizar', 'confirmar'] });
    expect(await recusa(regs.executar(soConfirma, comando(d, { acao: 'confirmar', versao_registro: 1, valores: { c_quantidade: '1' } })))).toBe('sem_permissao');
    expect((await regs.executar(soConfirma, comando(d, { acao: 'confirmar', versao_registro: 1, valores: {} }))).registro.valores.c_quantidade).toBe('30.5');
  });
  it('o que se copia do cadastro nunca vem do pedido, e fica quando o cadastro sai do alcance', async () => {
    const d = await publicar(saidaDeMadeira());
    const criado = await regs.executar(dono, comando(d, { acao: 'criar', valores: { ...valores, c_placa: 'FALSA' } }));
    expect(criado.registro.valores.c_placa).toBe('ABC1D23');
    expect((await regs.executar(dono, comando(d, { acao: 'alterar', versao_registro: 1, valores: { c_placa: 'FALSA' } }))).registro.valores.c_placa).toBe('ABC1D23');
    expect((await regs.executar(dono, comando(d, { acao: 'criar', registro_id: 'r2', valores: { ...valores, c_veiculo: null, c_placa: 'FALSA' } }))).registro.valores.c_placa).toBeNull();
    const guardado = maquinas.m1;
    delete maquinas.m1;
    try {
      const r = await regs.executar(dono, comando(d, { acao: 'alterar', versao_registro: 2, valores: { c_veiculo: { id: 'm1', rotulo: 'x' }, c_destino: 'Usina' } }));
      expect(r.registro.valores).toMatchObject({ c_veiculo: { id: 'm1', rotulo: 'Caminhão 12' }, c_placa: 'ABC1D23', c_destino: 'Usina' });
    } finally { maquinas.m1 = guardado; }
  });
  it('a resposta a quem não vê o campo é a mesma com o valor certo e com o errado', async () => {
    const d = await publicar(saidaDeMadeira());
    await regs.executar(dono, comando(d, { acao: 'criar', valores }));
    const semGrupo = acesso({ gruposDoModulo: () => ({}) });
    for (const c_preco of ['250.10', '250.1', '9', null]) expect(await regs.executar(semGrupo, comando(d, { acao: 'alterar', versao_registro: 1, valores: { c_preco } })).then(() => null, (e) => e.detalhes.erros[0].codigo)).toBe('sem_permissao_campo');
  });
  it('restringir um campo tira o valor dele do título e da busca antes de refazer o índice', async () => {
    let d = await publicar(saidaDeMadeira());
    await regs.executar(dono, comando(d, { acao: 'criar', valores }));
    const doc = saidaDeMadeira();
    doc.titulo = ['c_numero'];
    doc.campos.find((c) => c.id === 'c_destino').grupo_acesso = 'g_valores';
    doc.campos.find((c) => c.id === 'c_motorista').filtro = true;
    d = (await defs.trocarRascunho(dono, { id: d.id, versao: d.versao, documento: doc })).definicao;
    d = (await defs.publicar(dono, { id: d.id, versao: d.versao, para: 'teste' })).definicao;
    const semGrupo = acesso({ gruposDoModulo: () => ({}) });
    const onde = { modulo_id: d.id, empresa_id: 'e1', ambiente: 'teste' };
    expect((await regs.listar(semGrupo, onde)).registros.map((r) => r.titulo)).toEqual(['1']);
    expect((await regs.mudancas(semGrupo, onde)).itens.map((r) => r.titulo)).toEqual(['1']);
    expect(await regs.listar(semGrupo, { ...onde, busca: 'serraria' })).toMatchObject({ registros: [], indice_atrasado: true });
    await regs.refazerIndice(dono, { id: d.id });
    expect(await regs.listar(semGrupo, { ...onde, busca: 'serraria' })).toMatchObject({ registros: [], indice_atrasado: false });
    expect((await regs.listar(semGrupo, { ...onde, filtros: [{ campo: 'c_motorista', op: 'igual', valor: 'João' }] })).registros).toHaveLength(1);
  });
  it('valor de versão antiga que a de hoje não aceita entra, mas não se confirma até ser corrigido', async () => {
    let d = await publicar(saidaDeMadeira());
    const doc = saidaDeMadeira();
    doc.campos.find((c) => c.id === 'c_quantidade').maximo = '40';
    d = (await defs.trocarRascunho(dono, { id: d.id, versao: d.versao, documento: doc })).definicao;
    d = (await defs.publicar(dono, { id: d.id, versao: d.versao, para: 'teste' })).definicao;
    expect((await regs.executar(dono, comando(d, { acao: 'criar', versao_definicao: 1, valores: { ...valores, c_quantidade: '41' } }))).registro.revisar).toEqual(['c_quantidade']);
    // Mexer em outro campo não apaga a marca.
    expect((await regs.executar(dono, comando(d, { acao: 'alterar', versao_registro: 1, valores: { c_destino: 'Usina' } }))).registro.revisar).toEqual(['c_quantidade']);
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'confirmar', versao_registro: 2 })))).toBe('falta_revisar');
    expect((await regs.executar(dono, comando(d, { acao: 'confirmar', versao_registro: 2, valores: { c_quantidade: '39' } }))).registro.revisar).toEqual([]);
  });
  it('lista com filtro, ordem numérica, busca e páginas; falha no meio não deixa rastro', async () => {
    const d = await publicar(saidaDeMadeira());
    for (const [i, q] of ['9', '100', '30.5'].entries()) await regs.executar(dono, comando(d, { acao: 'criar', registro_id: `r${i}`, valores: { ...valores, c_quantidade: q, c_destino: ['Pátio sul', 'Pátio norte', 'Pátio leste'][i] } }));
    const onde = { modulo_id: d.id, empresa_id: 'e1', ambiente: 'teste' };
    const qtd = (r) => r.registros.map((x) => x.valores.c_quantidade);
    expect(qtd(await regs.listar(dono, { ...onde, ordem: { campo: 'c_quantidade', direcao: 'asc' } }))).toEqual(['9', '30.5', '100']);
    expect(qtd(await regs.listar(dono, { ...onde, filtros: [{ campo: 'c_quantidade', op: 'maior_igual', valor: '30' }], ordem: { campo: 'numero', direcao: 'asc' } }))).toEqual(['100', '30.5']);
    expect(qtd(await regs.listar(dono, { ...onde, busca: 'patio nor' }))).toEqual(['100']);
    const p1 = await regs.listar(dono, { ...onde, limite: 2 });
    expect([qtd(p1), qtd(await regs.listar(dono, { ...onde, limite: 2, cursor: p1.proximo }))]).toEqual([['30.5', '100'], ['9']]);
    expect(await recusa(regs.executar(dono, comando(d, { acao: 'criar', registro_id: 'r8', valores: {} })))).toBe('registro_invalido');
    expect((await regs.executar(dono, comando(d, { acao: 'criar', registro_id: 'r8', valores }))).registro.numero).toBe(4);
  });
});
