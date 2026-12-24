import { describe, expect, it } from 'vitest';
import * as S from '../../compartilhado/makStudio/index.js';
import { checklist, saidaDeMadeira } from '../apoio/definicoesDeTeste.js';
import { CATALOGO_DO_MAIKE as catalogo } from '../../compartilhado/makStudio/hospedeiro/maike.js';

const ctx = (o = {}) => ({ hoje: '2026-12-21', agora: '2026-12-21T15:00:00.000Z', ...o });
const codigos = (def, c = {}) => S.conferirDefinicao(def, { catalogo, ...c }).problemas.map((p) => p.codigo);
const com = (def, id, dados) => ({ ...def, campos: def.campos.map((c) => (c.id === id ? { ...c, ...dados } : c)) });
const base = { c_motorista: 'João', c_especie: 'o_teca', c_quantidade: '30.5', c_preco: '250.10', c_destino: 'Serraria Norte' };

describe('definição do módulo', () => {
  it('as duas definições de teste passam sem problema', () => {
    expect(S.conferirDefinicao(saidaDeMadeira(), { catalogo })).toEqual({ ok: true, guardavel: true, problemas: [] });
    expect(S.conferirDefinicao(checklist(), { catalogo })).toEqual({ ok: true, guardavel: true, problemas: [] });
  });
  it('cada tipo funcional pode ser publicado, e o preparado não', () => {
    for (const t of S.catalogoDeTipos()) {
      const extra = { lista: 1, lista_multipla: 1, situacao: 1, categoria: 1, classificacao: 1 }[t.id] ? { opcoes: [{ id: 'o_um', rotulo: 'Um' }] }
        : t.id === 'vinculo' ? { alvo: 'produto' } : t.id === 'formula' ? { formula: { op: 'somar', args: [{ valor: '1' }, { valor: '2' }] } }
          : t.id === 'data_calculada' ? { formula: { op: 'somar_dias', args: [{ hoje: true }, { valor: '2' }] } }
          : t.id === 'subtabela' ? { campos: [{ id: 'i_n', tipo: 'inteiro', rotulo: 'N' }] } : t.id === 'totalizador' ? { total: { itens: 'c_lista', campo: 'i_n' } } : {};
      const campos = [{ id: 'c_x', tipo: t.id, rotulo: 'X', ...extra }, { id: 'c_lista', tipo: 'subtabela', rotulo: 'L', campos: [{ id: 'i_n', tipo: 'inteiro', rotulo: 'N' }] }];
      expect([t.id, codigos({ ...S.moduloVazio('Teste'), campos })]).toEqual([t.id, t.estado === 'preparado' ? ['tipo_preparado'] : []]);
    }
  });
  it('recusa chave de fora do contrato, id reservado e id repetido já no rascunho', () => {
    const d = saidaDeMadeira();
    const r = S.conferirDefinicao({ ...d, sql: 'drop table', campos: [...d.campos, { id: 'c_data', tipo: 'data', rotulo: 'Outra' }, { id: 'cliente_id', tipo: 'texto_curto', rotulo: 'X' }] }, { catalogo });
    expect(r.guardavel).toBe(false);
    expect(r.problemas.map((p) => p.codigo)).toEqual(['chave_desconhecida', 'id_repetido', 'id_invalido']);
  });
  it('acha a conta em círculo, também pela regra de aparecer', () => {
    const soma = (a, b) => ({ op: 'somar', args: [{ campo: a }, { campo: b }] });
    const campos = [{ id: 'c_a', tipo: 'formula', rotulo: 'A', formula: soma('c_b', 'c_n') }, { id: 'c_b', tipo: 'formula', rotulo: 'B', formula: soma('c_a', 'c_n') }, { id: 'c_n', tipo: 'inteiro', rotulo: 'N' }];
    expect(codigos({ ...S.moduloVazio('T'), campos })).toEqual(['formula_em_circulo']);
    const vis = (id) => ({ campo: id, op: 'igual', valor: '1' });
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
  it('sem o catálogo do sistema em volta, só valem os próprios módulos', () => {
    expect(new Set(S.conferirDefinicao(saidaDeMadeira()).problemas.map((p) => p.codigo))).toEqual(new Set(['icone_desconhecido', 'alvo_desconhecido', 'copia_invalida', 'integracao_desconhecida']));
    const proprio = { ...checklist(), campos: checklist().campos.map((c) => (c.id === 'c_maquina' ? { ...c, alvo: 'modulo:frota' } : c)) };
    expect(S.conferirDefinicao(proprio, { modulos: new Map([['frota', { nome: 'Frota', publicado: true }]]) }).problemas).toEqual([]);
  });
  it('a conta não mistura medida diferente nem unidade fora do padrão', () => {
    const soma = { op: 'somar', args: [{ campo: 'c_a' }, { campo: 'c_b' }] };
    const m = (a, b) => ({ ...S.moduloVazio('T'), campos: [{ id: 'c_a', tipo: 'volume', rotulo: 'A', ...a }, { id: 'c_b', tipo: 'volume', rotulo: 'B', ...b }, { id: 'c_s', tipo: 'formula', rotulo: 'S', formula: soma }] });
    expect(codigos(m({}, {}))).toEqual([]);
    expect(codigos(m({ unidade: 'm³' }, {}))).toEqual(['UNIDADE_INCOMPATIVEL']);
    expect(codigos(m({}, { tipo: 'peso' }))).toEqual(['UNIDADE_INCOMPATIVEL']);
    expect(codigos(m({ unidade: 'm³' }, { unidade: 'barril' }))).toEqual(['UNIDADE_INCOMPATIVEL']);
    expect(codigos(m({ tipo: 'horimetro' }, { tipo: 'duracao' }))).toEqual(['UNIDADE_INCOMPATIVEL']);
    expect(codigos(m({ unidade: '!!' }, {}))).toEqual(['medida_invalida']);
    const horas = m({ tipo: 'horimetro' }, { tipo: 'duracao' });
    horas.campos[2].formula = { op: 'somar', args: [{ campo: 'c_a' }, { op: 'converter', args: [{ campo: 'c_b' }], para: 'h' }] };
    expect(codigos(horas)).toEqual([]);
    expect(S.prepararRegistro(horas, { c_a: '2.5', c_b: '90' }, ctx()).valores.c_s).toBe('4');
  });
  it('condição enxerga fotos, escolhas e vínculos', () => {
    const foto = { arquivo_id: 'a1', nome: 'x', mime: 'image/jpeg', tamanho: 10 };
    const def = { ...S.moduloVazio('T'), campos: [
      { id: 'c_fotos', tipo: 'foto', rotulo: 'Fotos' }, { id: 'c_quem', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Quem' },
      { id: 'c_n', tipo: 'formula', rotulo: 'Quantas', casas: 0, formula: { agregar: 'contagem', tabela: 'c_fotos' } },
      { id: 'c_obs', tipo: 'texto_curto', rotulo: 'Obs', obrigatorio_se: { campo: 'c_quem', op: 'nao_vazio' } }] };
    expect(codigos(def)).toEqual([]);
    const r = S.prepararRegistro(def, { c_fotos: [foto, { ...foto, arquivo_id: 'a2' }], c_quem: { id: 'p1', rotulo: 'Ana' } }, ctx());
    expect([r.valores.c_n, r.erros.map((e) => e.campo)]).toEqual(['2', ['c_obs']]);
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
  it('no aparelho, a regra que usa campo escondido fica para o servidor', () => {
    const d = saidaDeMadeira();
    const noAparelho = S.definicaoVisivel(d, {});
    expect(JSON.stringify(noAparelho)).not.toContain('multiplicar');
    const r = S.prepararRegistro(noAparelho, { ...base, c_preco: undefined, c_quantidade: '90' }, ctx({ grupos: {} }));
    expect(r).toMatchObject({ erros: [], soNoServidor: ['aprovacao'], pedeAprovacao: false, avisos: [{ codigo: 'regra:r_grande' }] });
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
    expect(S.indiceDoRegistro(d, valores).map((l) => [l.campo_id, l.codigo ?? l.texto ?? l.numero ?? l.data])).toEqual([['c_data', '2026-12-21T00:00:00.000Z'], ['c_especie', 'o_teca'], ['c_quantidade', '30.5'], ['c_total', '7628.05']]);
    expect(S.pedidosDeIntegracao(d, valores)).toEqual([{ integracao_id: 'i_receita', tipo: 'financeiro.receita', pedido: { valor: '7628.05', data: '2026-12-21', descricao: 'Venda de madeira' }, campos: ['c_total', 'c_data'], unidades: { valor: 'moeda' } }]);
  });
});

describe('alterações e versões', () => {
  it('aplica tudo ou nada, sem mexer no original', () => {
    const d = saidaDeMadeira();
    const r = S.aplicarAlteracoes(d, [{ op: 'adicionar_campo', campo: { tipo: 'telefone', rotulo: 'Telefone do motorista' }, antes_de: 'c_veiculo' }, { op: 'alterar_campo', campo: 'c_destino', dados: { obrigatorio: true } }]);
    expect(r).toMatchObject({ ok: true, criados: ['c_telefone_do_motorista'], anterior: d });
    expect(r.definicao.campos[3].id).toBe('c_telefone_do_motorista');
    expect(S.conferirDefinicao(r.definicao, { catalogo }).ok).toBe(true);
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
    expect(S.conferirDefinicao(r.definicao, { catalogo }).problemas).toEqual([]);
    expect(S.impedemPublicar(S.compararVersoes(d, r.definicao))).toEqual([]);
  });
});

describe('aplicativo', () => {
  const modulos = new Map([['m1', { nome: 'Saída de madeira', publicado: true }], ['m2', { nome: 'Outro', publicado: false }]]);
  const app = () => ({ ...S.aplicativoVazio('Madeira'), itens: [{ id: 'a_saidas', modulo: 'm1' }, { id: 'a_mapa', tela: 'MapaGeral' }], tela_inicial: 'a_saidas', acoes_rapidas: [{ id: 'q_nova', item: 'a_saidas', acao: 'novo' }], funcionamento: 'offline' });
  it('confere itens, tela inicial e destino', () => {
    expect(S.conferirDefinicao(app(), { catalogo, modulos }).problemas).toEqual([]);
    expect(S.conferirDefinicao({ ...app(), itens: [{ id: 'a_x', modulo: 'm2' }, { id: 'a_y', tela: 'AdminTenant' }], acoes_rapidas: [] }, { catalogo, modulos }).problemas.map((p) => p.codigo)).toEqual(['modulo_nao_publicado', 'tela_desconhecida', 'tela_inicial']);
  });
  it('a ordem dos itens muda com todos, uma vez cada; tirar um item leva o atalho e a tela inicial dele', () => {
    const mudar = (...alteracoes) => S.CONSTRUTOR_DO_APLICATIVO.aplicar(app(), alteracoes);
    expect(mudar({ op: 'ordenar_itens', ordem: ['a_mapa', 'a_saidas'] }).definicao.itens.map((i) => i.id)).toEqual(['a_mapa', 'a_saidas']);
    expect(S.compararVersoes(app(), mudar({ op: 'ordenar_itens', ordem: ['a_mapa', 'a_saidas'] }).definicao).map((m) => m.codigo)).toEqual(['itens']);
    for (const ordem of [['a_mapa'], ['a_mapa', 'a_mapa'], ['a_mapa', 'a_nada'], undefined]) expect(mudar({ op: 'ordenar_itens', ordem }).ok).toBe(false);
    expect(mudar({ op: 'remover_item', id: 'a_saidas' }).definicao).toMatchObject({ itens: [{ id: 'a_mapa' }], acoes_rapidas: [] });
  });
  it('sem internet vale só o que o módulo e o aplicativo permitem', () => {
    const m = { offline: { excluir: true, gps: false } };
    expect(S.offlineNoAplicativo({ ...app(), offline: { editar: false } }, m)).toMatchObject({ criar: true, editar: false, excluir: true, gps: false, confirmar: false, ligado: true });
    expect(S.offlineNoAplicativo({ ...app(), funcionamento: 'online' }, m)).toMatchObject({ criar: false, ligado: false });
  });
});

describe('ciclo comum das definições', () => {
  it('outra frente usa rascunho, alterações e publicação com o seu próprio tipo', () => {
    const relatorio = {
      id: 'relatorio', nome: 'Relatório',
      conferir: (d) => ({ ok: Boolean(d.nome), guardavel: true, problemas: d.nome ? [] : [{ codigo: 'falta', caminho: 'nome', mensagem: 'falta o nome', impede: 'publicacao' }] }),
      operacoes: { definir_fonte: (d, a) => { d.fonte = a.fonte; } },
      comparar: (a, b) => (a.fonte === b.fonte ? [] : [{ nivel: 'atencao', codigo: 'fonte', campo: null, mensagem: 'muda a fonte' }]),
    };
    const ciclo = S.criarCicloDeDefinicoes([...S.TIPOS_DO_STUDIO, relatorio]);
    const v1 = { formato: 1, tipo: 'relatorio', nome: 'Estoque baixo', fonte: 'estoque.saldo' };
    const r = ciclo.alterar(v1, [{ op: 'definir_fonte', fonte: 'estoque.movimentos' }, { op: 'definir_dados', dados: { nome: 'Movimentos' } }]);
    expect(r).toMatchObject({ ok: true, anterior: v1, definicao: { nome: 'Movimentos', fonte: 'estoque.movimentos' } });
    expect(ciclo.paraPublicar(r.definicao, v1)).toMatchObject({ ok: true, mudancas: [{ codigo: 'fonte' }] });
    expect(ciclo.paraPublicar(v1, v1)).toMatchObject({ ok: false, igual: true });
    expect(ciclo.alterar(v1, [{ op: 'adicionar_campo', campo: {} }])).toMatchObject({ ok: false });
    expect(S.conferirDefinicao(v1).problemas).toMatchObject([{ codigo: 'tipo_invalido' }]);
    // A recusa da outra frente é o erro dela, com `codigo`; erro sem código é falha de programa e não se esconde.
    const outro = (erro) => S.criarCicloDeDefinicoes([{ ...relatorio, operacoes: { definir_fonte: () => { throw erro; } } }]).alterar(v1, [{ op: 'definir_fonte' }]);
    expect(outro(Object.assign(new Error('a fonte não existe'), { codigo: 'FONTE', caminho: 'fonte' }))).toEqual({ ok: false, problemas: [{ indice: 0, codigo: 'fonte', mensagem: 'a fonte não existe', caminho: 'fonte' }] });
    expect(() => outro(new TypeError('x'))).toThrow(TypeError);
  });
});

describe('construtor para a conversa e fonte para as outras partes', () => {
  it('a lista para a IA é exatamente a lista aceita', () => {
    for (const c of [S.CONSTRUTOR_DO_MODULO, S.CONSTRUTOR_DO_APLICATIVO]) {
      expect(c.alteracoes.map((a) => a.op).sort()).toEqual([...S.CICLO_DO_STUDIO.tipos().find((t) => t.id === c.tipo).operacoes].sort());
    }
  });
  it('monta a Saída de madeira só com alterações e simula com dado fictício', () => {
    const c = S.CONSTRUTOR_DO_MODULO;
    const alvo = saidaDeMadeira();
    const alteracoes = [
      { op: 'definir_dados', dados: { nome_plural: alvo.nome_plural, categoria: alvo.categoria, icone: alvo.icone } },
      ...alvo.grupos_acesso.map((item) => ({ op: 'definir_grupo', item })), ...alvo.campos.map((campo) => ({ op: 'adicionar_campo', campo })),
      { op: 'definir_titulo', campos: alvo.titulo }, { op: 'definir_fluxo', fluxo: alvo.fluxo },
      ...alvo.regras.map((item) => ({ op: 'definir_regra', item })), ...alvo.integracoes.map((item) => ({ op: 'definir_integracao', item })),
    ];
    const r = c.aplicar(c.vazia('Saída de madeira'), alteracoes);
    expect(r.definicao).toEqual(alvo);
    const linhas = c.simular(alvo, { hoje: '2026-12-22', valores: { ...S.registroDeExemplo(alvo, '2026-12-22'), c_quantidade: '61.5', c_preco: '250.10' } });
    expect(linhas).toEqual(expect.arrayContaining([{ rotulo: 'Valor total', valor: '15381.15' }, { rotulo: 'Avisaria', valor: 'Carga acima de 60 m³' }, { rotulo: 'Ao confirmar', valor: 'pediria aprovação' }, { rotulo: 'Efeito simulado', valor: 'financeiro.receita' }]));
    expect(linhas.some((l) => l.rotulo === 'Recusaria')).toBe(false);
    expect(c.resumir(alvo)).toEqual(expect.arrayContaining([{ rotulo: 'Quantidade (m³)', valor: 'Volume, m³, obrigatório' }]));
    expect(c.simular(checklist(), { hoje: '2026-12-22' }).some((l) => l.rotulo === 'Recusaria')).toBe(false);
  });
  it('o vocabulário só traz o que a pessoa pode abrir', () => {
    const v = S.CONSTRUTOR_DO_MODULO.vocabulario({ catalogo, podeAbrir: (t) => t === 'PRODUTOS' });
    expect(v.cadastros.map((x) => x.id)).toEqual(['produto']);
    expect(['assinatura', 'documento', 'anexo'].map((id) => v.tipos.some((t) => t.id === id)), 'o anexo é outro nome do documento: a escolha mostra um só').toEqual([true, true, false]);
  });
  it('vira fonte sem o campo restrito e sem contato pessoal', () => {
    const def = saidaDeMadeira();
    def.campos.push({ id: 'c_fone', tipo: 'telefone', rotulo: 'Telefone' });
    const ids = (g) => S.fonteDoModulo({ id: 'm1', versao: 1, documento: def }, g).campos.map((c) => c.id);
    expect(ids(null)).toEqual(expect.arrayContaining(['numero', 'c_total', 'c_veiculo', 'c_veiculo_nome']));
    expect(ids(null)).not.toContain('c_fone');
    expect(ids({})).not.toContain('c_total');
    const { valores } = S.prepararRegistro(def, { ...base, c_veiculo: { id: 'v1', rotulo: 'Caminhão' } }, ctx());
    expect(S.linhaDaFonte(def, { numero: 3, situacao: 'aberto', valores }, {})).toMatchObject({ numero: 3, c_veiculo: 'v1', c_veiculo_nome: 'Caminhão', c_quantidade: '30.5' });
  });
});

describe('o núcleo roda separado do MAIKE', () => {
  it('só importa a si mesmo e a base da plataforma', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const pasta = 'compartilhado/makStudio/';
    for (const f of readdirSync(pasta).filter((x) => x.endsWith('.js'))) {
      const alvos = [...readFileSync(pasta + f, 'utf8').matchAll(/from '([^']+)'/g)].map((m) => m[1]);
      expect([f, alvos.filter((a) => !/^\.\/[A-Za-z]+\.js$/.test(a) && a !== '../plataforma/index.js')]).toEqual([f, []]);
    }
  });
});
