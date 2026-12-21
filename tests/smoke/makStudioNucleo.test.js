import { describe, expect, it } from 'vitest';
import * as S from '../../compartilhado/makStudio/index.js';
import { checklist, saidaDeMadeira } from '../apoio/definicoesDeTeste.js';
import { motorDeTeste as motor } from '../apoio/motorDeTeste.js';

const ctx = (o = {}) => ({ motor, hoje: '2026-12-21', agora: '2026-12-21T15:00:00.000Z', ...o });
const codigos = (def, c = {}) => S.conferirDefinicao(def, { motor, ...c }).problemas.map((p) => p.codigo);
const com = (def, id, dados) => ({ ...def, campos: def.campos.map((c) => (c.id === id ? { ...c, ...dados } : c)) });
const base = { c_motorista: 'João', c_especie: 'o_teca', c_quantidade: '30.5', c_preco: '250.10', c_destino: 'Serraria Norte' };

describe('definição do módulo', () => {
  it('as duas definições de teste passam sem problema', () => {
    expect(S.conferirDefinicao(saidaDeMadeira(), { motor })).toEqual({ ok: true, guardavel: true, problemas: [] });
    expect(S.conferirDefinicao(checklist(), { motor })).toEqual({ ok: true, guardavel: true, problemas: [] });
  });
  it('cada tipo funcional pode ser publicado, e o preparado não', () => {
    for (const t of S.catalogoDeTipos()) {
      const extra = { lista: 1, lista_multipla: 1, situacao: 1, categoria: 1, classificacao: 1 }[t.id] ? { opcoes: [{ id: 'o_um', rotulo: 'Um' }] }
        : t.id === 'vinculo' ? { alvo: 'produto' } : t.id === 'formula' ? { formula: { op: 'somar', args: [{ valor: '1' }, { valor: '2' }] } }
          : t.id === 'subtabela' ? { campos: [{ id: 'i_n', tipo: 'inteiro', rotulo: 'N' }] } : t.id === 'totalizador' ? { total: { itens: 'c_lista', campo: 'i_n' } } : {};
      const campos = [{ id: 'c_x', tipo: t.id, rotulo: 'X', ...extra }, { id: 'c_lista', tipo: 'subtabela', rotulo: 'L', campos: [{ id: 'i_n', tipo: 'inteiro', rotulo: 'N' }] }];
      expect([t.id, codigos({ ...S.moduloVazio('Teste'), campos })]).toEqual([t.id, t.estado === 'preparado' ? ['tipo_preparado'] : []]);
    }
  });
  it('recusa chave de fora do contrato, id reservado e id repetido já no rascunho', () => {
    const d = saidaDeMadeira();
    const r = S.conferirDefinicao({ ...d, sql: 'drop table', campos: [...d.campos, { id: 'c_data', tipo: 'data', rotulo: 'Outra' }, { id: 'cliente_id', tipo: 'texto_curto', rotulo: 'X' }] }, { motor });
    expect(r.guardavel).toBe(false);
    expect(r.problemas.map((p) => p.codigo)).toEqual(['chave_desconhecida', 'id_repetido', 'id_invalido']);
  });
  it('acha a conta em círculo, também pela regra de aparecer', () => {
    const soma = (a, b) => ({ op: 'somar', args: [{ campo: a }, { campo: b }] });
    const campos = [{ id: 'c_a', tipo: 'formula', rotulo: 'A', formula: soma('c_b', 'c_n') }, { id: 'c_b', tipo: 'formula', rotulo: 'B', formula: soma('c_a', 'c_n') }, { id: 'c_n', tipo: 'inteiro', rotulo: 'N' }];
    expect(codigos({ ...S.moduloVazio('T'), campos })).toEqual(['formula_em_circulo']);
    const vis = (id) => ({ op: 'igual', args: [{ campo: id }, { valor: '1' }] });
    expect(codigos({ ...S.moduloVazio('T'), campos: [{ id: 'c_a', tipo: 'inteiro', rotulo: 'A', visivel_se: vis('c_b') }, { id: 'c_b', tipo: 'inteiro', rotulo: 'B', visivel_se: vis('c_a') }] })).toEqual(['formula_em_circulo']);
  });
  it('conta aberta não pode usar campo restrito, nem o título', () => {
    expect(codigos(com(saidaDeMadeira(), 'c_total', { grupo_acesso: undefined }))).toEqual(['conta_expoe_campo']);
    expect(codigos({ ...saidaDeMadeira(), titulo: ['c_total'] })).toEqual(['titulo_expoe_campo']);
  });
  it('confere vínculo, cópia, integração, telas e padrão', () => {
    const d = saidaDeMadeira();
    expect(codigos(com(d, 'c_veiculo', { alvo: 'usuarios_secretos' }))).toEqual(['alvo_desconhecido', 'copia_invalida']);
    expect(codigos(com(d, 'c_veiculo', { alvo: 'modulo:abc' }), { modulos: new Map([['abc', { nome: 'Y', publicado: false }]]) })).toEqual(['alvo_nao_publicado', 'copia_invalida']);
    expect(codigos({ ...d, integracoes: [{ id: 'i_x', tipo: 'financeiro.receita', liga: { valor: { campo: 'c_data' } } }] })).toEqual(['ligacao_invalida', 'falta']);
    expect(codigos({ ...d, telas: { listagem: { colunas: [{ campo: 'c_nada' }], filtros_rapidos: ['c_destino'] } } })).toEqual(['campo_desconhecido', 'sem_indice']);
    expect(codigos(com(d, 'c_especie', { padrao: 'o_nenhuma' }))).toEqual(['padrao_invalido']);
  });
  it('sem motor ligado, definição com conta não publica', () => {
    expect(new Set(S.conferirDefinicao(saidaDeMadeira()).problemas.map((p) => p.codigo))).toEqual(new Set(['motor_indisponivel']));
  });
});

describe('registro', () => {
  it('completa o padrão, calcula com exatidão e ignora total vindo de fora', () => {
    const r = S.prepararRegistro(saidaDeMadeira(), { ...base, c_total: '1' }, ctx());
    expect(r.erros).toEqual([]);
    expect(r.valores).toMatchObject({ c_data: '2026-12-21', c_total: '7628.05', c_qual: null });
    expect(r.pedeAprovacao).toBe(false);
    expect(S.prepararRegistro(saidaDeMadeira(), { ...base, c_quantidade: '61' }, ctx())).toMatchObject({ pedeAprovacao: true, avisos: [{ codigo: 'regra:r_grande' }] });
  });
  it('devolve todos os erros de uma vez', () => {
    const r = S.prepararRegistro(saidaDeMadeira(), { c_quantidade: '0', c_preco: '1.234', c_intruso: 1 }, ctx());
    expect(r.erros.map((e) => [e.campo, e.codigo])).toEqual([['c_quantidade', 'minimo'], ['c_preco', 'casas'], ['c_intruso', 'campo_desconhecido'], ['c_motorista', 'obrigatorio'], ['c_especie', 'obrigatorio']]);
  });
  it('campo que só aparece às vezes é cobrado e limpo na hora certa', () => {
    const d = saidaDeMadeira();
    expect(S.prepararRegistro(d, { ...base, c_especie: 'o_outra' }, ctx()).erros).toMatchObject([{ campo: 'c_qual', codigo: 'obrigatorio' }]);
    const um = S.prepararRegistro(d, { ...base, c_especie: 'o_outra', c_qual: 'Ipê' }, ctx());
    expect(um.valores.c_qual).toBe('Ipê');
    expect(S.prepararRegistro(d, { c_especie: 'o_teca' }, ctx({ anteriores: um.valores })).valores.c_qual).toBeNull();
  });
  it('edição é remendo: o que não veio fica, e o restrito não se altera nem se cobra de quem não vê', () => {
    const d = saidaDeMadeira();
    const antes = S.prepararRegistro(d, base, ctx()).valores;
    const r = S.prepararRegistro(d, { c_quantidade: '10' }, ctx({ anteriores: antes, grupos: {} }));
    expect(r.erros).toEqual([]);
    expect(r.valores).toMatchObject({ c_preco: '250.1', c_total: '2501', c_motorista: 'João' });
    expect(S.valoresVisiveis(d, r.valores, {})).not.toHaveProperty('c_total');
    expect(S.valoresVisiveis(d, r.valores, { g_valores: 'ver' })).toHaveProperty('c_total', '2501');
    expect(S.prepararRegistro(d, { c_preco: '1' }, ctx({ anteriores: antes, grupos: { g_valores: 'ver' } })).erros).toMatchObject([{ campo: 'c_preco', codigo: 'sem_permissao_campo' }]);
    const novo = S.prepararRegistro(d, { ...base, c_preco: undefined }, ctx({ grupos: {} }));
    expect([novo.erros.map((e) => e.codigo), novo.pendencias.map((p) => p.campo)]).toEqual([[], ['c_preco']]);
  });
  it('a cópia do cadastro relacionado vence o que o aparelho mandou', () => {
    const r = S.prepararRegistro(saidaDeMadeira(), { ...base, c_veiculo: { id: 'v1', rotulo: 'Caminhão' }, c_placa: 'FALSA' }, ctx({ copias: { c_placa: 'ABC1D23' } }));
    expect(r.valores.c_placa).toBe('ABC1D23');
  });
  it('lista de itens: cobra, esconde e soma por item', () => {
    const linha = (id, valores) => ({ linha_id: id, valores });
    const entrada = { c_maquina: { id: 'm1', rotulo: 'Trator' }, c_horimetro: '1200.5', c_itens: [linha('a', { i_item: 'Óleo', i_ok: true, i_minutos: '5', i_problema: 'x' }), linha('b', { i_item: 'Freio', i_ok: false, i_minutos: '7' })] };
    const r = S.prepararRegistro(checklist(), entrada, ctx());
    expect(r.erros).toMatchObject([{ campo: 'c_itens', linha: 'b', item: 'i_problema', codigo: 'obrigatorio' }]);
    expect(r.valores.c_itens[0].valores.i_problema).toBeNull();
    expect(r.valores.c_minutos).toBe('12');
  });
  it('título, busca, índice e pedido de integração', () => {
    const d = saidaDeMadeira();
    const { valores } = S.prepararRegistro(d, base, ctx());
    expect(S.tituloDoRegistro(d, valores, 7)).toBe('7 · Serraria Norte');
    expect(S.buscaDoRegistro(d, valores, 7)).toBe('7 joao serraria norte');
    expect(S.indiceDoRegistro(d, valores).map((l) => [l.campo_id, l.texto ?? l.numero ?? l.data])).toEqual([['c_data', '2026-12-21T00:00:00.000Z'], ['c_especie', 'o_teca'], ['c_quantidade', '30.5'], ['c_total', '7628.05']]);
    expect(S.pedidosDeIntegracao(d, valores, motor)).toEqual([{ integracao_id: 'i_receita', tipo: 'financeiro.receita', pedido: { valor: '7628.05', data: '2026-12-21', descricao: 'Venda de madeira' } }]);
  });
});

describe('alterações e versões', () => {
  it('aplica tudo ou nada, sem mexer no original', () => {
    const d = saidaDeMadeira();
    const r = S.aplicarAlteracoes(d, [{ op: 'adicionar_campo', campo: { tipo: 'telefone', rotulo: 'Telefone do motorista' }, antes_de: 'c_veiculo' }, { op: 'alterar_campo', campo: 'c_destino', dados: { obrigatorio: true } }]);
    expect(r).toMatchObject({ ok: true, criados: ['c_telefone_do_motorista'], anterior: d });
    expect(r.definicao.campos[3].id).toBe('c_telefone_do_motorista');
    expect(S.conferirDefinicao(r.definicao, { motor }).ok).toBe(true);
    expect(S.aplicarAlteracoes(d, [{ op: 'remover_campo', campo: 'c_obs' }, { op: 'executar_sql', sql: 'x' }])).toMatchObject({ ok: false, problemas: [{ indice: 1, codigo: 'operacao_desconhecida' }] });
    expect(d).toEqual(saidaDeMadeira());
    expect(S.aplicarAlteracoes(d, [{ op: 'alterar_campo', campo: 'c_obs', dados: { id: 'c_y' } }]).problemas[0].codigo).toBe('fixo');
  });
  it('campo já publicado é aposentado, e o valor antigo continua no registro', () => {
    const d = saidaDeMadeira();
    const publicados = d.campos.map((c) => c.id);
    const r = S.aplicarAlteracoes(d, [{ op: 'remover_campo', campo: 'c_destino' }], { publicados });
    expect(r.definicao.campos.find((c) => c.id === 'c_destino').aposentado).toBe(true);
    expect(r.definicao.titulo).toEqual(['c_numero']);
    expect(S.impedemPublicar(S.compararVersoes(d, r.definicao))).toEqual([]);
    const antes = S.prepararRegistro(d, base, ctx()).valores;
    expect(S.prepararRegistro(r.definicao, { c_obs: 'ok' }, ctx({ anteriores: antes })).valores).toMatchObject({ c_destino: 'Serraria Norte', c_obs: 'ok' });
    expect(S.impedemPublicar(S.compararVersoes(d, S.aplicarAlteracoes(d, [{ op: 'remover_campo', campo: 'c_destino' }]).definicao))).toMatchObject([{ codigo: 'removido' }]);
  });
  it('mudança de tipo sem estratégia não publica; a troca por outro campo publica', () => {
    const d = saidaDeMadeira();
    expect(S.impedemPublicar(S.compararVersoes(d, com(d, 'c_destino', { tipo: 'inteiro' })))).toMatchObject([{ codigo: 'tipo', campo: 'c_destino' }]);
    expect(S.impedemPublicar(S.compararVersoes(d, com(d, 'c_destino', { tipo: 'codigo' })))).toEqual([]);
    expect(S.impedemPublicar(S.compararVersoes(d, com(d, 'c_especie', { opcoes: [{ id: 'o_teca', rotulo: 'Teca' }] })))).toMatchObject([{ codigo: 'opcao_removida' }]);
    const r = S.aplicarAlteracoes(d, [{ op: 'substituir_campo', campo: 'c_destino', por: { tipo: 'vinculo', alvo: 'parceiro' } }], { publicados: ['c_destino'] });
    expect(S.conferirDefinicao(r.definicao, { motor }).problemas).toEqual([]);
    expect(S.impedemPublicar(S.compararVersoes(d, r.definicao))).toEqual([]);
  });
});

describe('aplicativo', () => {
  const modulos = new Map([['m1', { nome: 'Saída de madeira', publicado: true }], ['m2', { nome: 'Outro', publicado: false }]]);
  const app = () => ({ ...S.aplicativoVazio('Madeira'), itens: [{ id: 'a_saidas', modulo: 'm1' }, { id: 'a_mapa', tela: 'MapaGeral' }], tela_inicial: 'a_saidas', acoes_rapidas: [{ id: 'q_nova', item: 'a_saidas', acao: 'novo' }], funcionamento: 'offline' });
  it('confere itens, tela inicial e destino', () => {
    expect(S.conferirDefinicao(app(), { modulos }).problemas).toEqual([]);
    expect(S.conferirDefinicao({ ...app(), itens: [{ id: 'a_x', modulo: 'm2' }, { id: 'a_y', tela: 'AdminTenant' }], acoes_rapidas: [] }, { modulos }).problemas.map((p) => p.codigo)).toEqual(['modulo_nao_publicado', 'tela_desconhecida', 'tela_inicial']);
  });
  it('sem internet vale só o que o módulo e o aplicativo permitem', () => {
    const m = { offline: { excluir: true, gps: false } };
    expect(S.offlineNoAplicativo({ ...app(), offline: { editar: false } }, m)).toMatchObject({ criar: true, editar: false, excluir: true, gps: false, confirmar: false, ligado: true });
    expect(S.offlineNoAplicativo({ ...app(), funcionamento: 'online' }, m)).toMatchObject({ criar: false, ligado: false });
  });
});
