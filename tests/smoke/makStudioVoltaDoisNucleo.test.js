/** Segunda volta de revisão do núcleo do MAK Studio: cada teste falhava antes da correção. */
import { describe, expect, it } from 'vitest';

import {
  camposPublicados, compararVersoes, aplicarAlteracoes, buscaDoRegistro, comOsDoAparelho, conferirModulo, escolherCadastro, impedemPublicar, lerValor, linhasDoIndice, moduloVazio, offlineNoAplicativo, palavrasDaBusca, passarDeEtapa, prepararConsulta, prepararRegistro, tituloDoRegistro,
} from '../../compartilhado/makStudio/index.js';

const M = (campos, extra = {}) => ({ ...moduloVazio('Teste'), campos, ...extra });
const CTX = { grupos: null, anteriores: null, hoje: '2026-12-23', agora: '2026-12-23T12:00:00.000Z' };
const NOME = { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', filtro: true };

describe('texto que o banco não guarda', () => {
  it('o corte no tamanho não parte um emoji ao meio: título, busca, índice, nome de cadastro e de foto', () => {
    const longo = (n) => `${'a'.repeat(n - 1)}😀fim`;
    const def = M([NOME], { titulo: ['c_nome'] });
    const inteiro = (t) => expect(t.isWellFormed() && t.length > 0).toBe(true);
    inteiro(tituloDoRegistro(def, { c_nome: longo(200) }, 1));
    inteiro(buscaDoRegistro(def, { c_nome: longo(3998) }, 1));
    inteiro(linhasDoIndice(NOME, longo(190))[0].texto);
    inteiro(linhasDoIndice({ tipo: 'vinculo' }, { id: 'x', rotulo: longo(190) })[0].texto);
    inteiro(lerValor({ tipo: 'vinculo' }, { id: 'x', rotulo: longo(200) }).valor.rotulo);
    inteiro(lerValor({ tipo: 'foto' }, [{ arquivo_id: 'x', nome: longo(120), mime: 'image/png', tamanho: 1 }]).valor[0].nome);
    palavrasDaBusca(longo(100)).forEach(inteiro);
  });
  it('caractere nulo no nome da foto, na busca e no filtro não chega ao banco', () => {
    expect(lerValor({ tipo: 'foto' }, [{ arquivo_id: 'x', nome: 'a\u0000.png', mime: 'image/png', tamanho: 1 }]).valor[0].nome).toBe('');
    expect(palavrasDaBusca('sal a\u0000b')).toEqual(['sal']);
    expect(prepararConsulta(M([NOME]), null, { filtros: [{ campo: 'c_nome', op: 'igual', valor: 'a\u0000' }] }).ok).toBe(false);
  });
  it('data e hora que em UTC passa do ano 9999 é recusada no campo', () => {
    expect(lerValor({ tipo: 'data_hora' }, '9999-12-31T23:00-05:00').ok).toBe(false);
    expect(lerValor({ tipo: 'data_hora' }, '9999-12-31T23:00Z').ok).toBe(true);
  });
});

describe('versões', () => {
  const v1 = M([{ id: 'c_a', tipo: 'texto_curto', rotulo: 'A' }, { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_a', tipo: 'peso', rotulo: 'P' }, { id: 'i_b', tipo: 'peso', rotulo: 'Q' }] }]);
  const mudar = (def, ...ops) => aplicarAlteracoes(def, ops, { publicados: camposPublicados(v1) }).definicao;
  it('retirar um campo já com outro tipo não abre a porta para ele voltar mudado', () => {
    expect(impedemPublicar(compararVersoes(v1, mudar(v1, { op: 'alterar_campo', campo: 'c_a', dados: { tipo: 'data' } }, { op: 'remover_campo', campo: 'c_a' }))).map((x) => x.codigo)).toEqual(['retirado_mudado']);
    expect(impedemPublicar(compararVersoes(v1, mudar(v1, { op: 'alterar_campo_do_item', lista: 'c_itens', campo: 'i_a', dados: { unidade: 't' } }, { op: 'remover_campo_do_item', lista: 'c_itens', campo: 'i_a' }))).map((x) => x.campo)).toEqual(['c_itens.i_a']);
  });
  it('retirar sem mexer, ou mudando só o nome, continua livre', () => {
    expect(impedemPublicar(compararVersoes(v1, mudar(v1, { op: 'alterar_campo', campo: 'c_a', dados: { rotulo: 'Outro' } }, { op: 'remover_campo', campo: 'c_a' })))).toEqual([]);
  });
});

describe('definição malformada', () => {
  it('opções ou itens que não são uma lista são recusados, em vez de derrubar a conferência', () => {
    const recusou = (campo) => { const r = conferirModulo(M([campo])); expect([r.guardavel, r.problemas.some((x) => x.codigo === 'formato')]).toEqual([false, true]); };
    recusou({ id: 'c_o', tipo: 'lista', rotulo: 'O', opcoes: 'x' });
    recusou({ id: 'c_i', tipo: 'subtabela', rotulo: 'I', campos: 'x' });
    recusou({ id: 'c_i', tipo: 'subtabela', rotulo: 'I', campos: [{ id: 'i_o', tipo: 'lista', rotulo: 'O', opcoes: { a: 1 } }] });
  });
  it('acrescentar uma opção sem dizer qual é recusado', () => {
    expect(aplicarAlteracoes(M([{ id: 'c_o', tipo: 'lista', rotulo: 'O', opcoes: [] }]), [{ op: 'adicionar_opcao', campo: 'c_o' }]).ok).toBe(false);
  });
});

describe('uso', () => {
  it('o registro guardado no aparelho não mostra no nome um campo que virou restrito', () => {
    const def = M([NOME, { id: 'c_preco', tipo: 'texto_curto', rotulo: 'Preço', grupo_acesso: 'g_dono' }], { titulo: ['c_nome'] });
    const _antes = { id: 'r1', numero: 3, versao: 2, situacao: 'aberto', titulo: 'Ana · 9000', valores: { c_nome: 'Ana', c_preco: '9000' } };
    const envio = { operationId: 'op1', estado: 'atencao', criado_em: CTX.agora, ultimo_erro: { codigo: 'sem_permissao' }, payload: { registro_id: 'r1', acao: 'alterar', valores: { c_nome: 'Bia' }, _antes } };
    const [r] = comOsDoAparelho(def, [], [envio], { hoje: CTX.hoje, grupos: {} });
    expect([r.titulo, r.valores]).toEqual(['Ana', { c_nome: 'Ana' }]);
  });
  it('passar de etapa não apaga em silêncio a data calculada que deixou de fechar', () => {
    const def = M([
      { id: 'c_dia', tipo: 'data', rotulo: 'Dia' }, { id: 'c_dias', tipo: 'inteiro', rotulo: 'Dias' },
      { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', opcoes: [{ id: 'o_a', rotulo: 'A' }, { id: 'o_b', rotulo: 'B' }] },
      { id: 'c_prazo', tipo: 'data_calculada', rotulo: 'Prazo', formula: { op: 'somar_dias', args: [{ campo: 'c_dia' }, { op: 'se', condicao: { campo: 'c_etapa', op: 'igual', valor: 'o_b' }, args: [{ campo: 'c_dias' }, { valor: '1' }] }] } },
    ], { fluxo: { etapas: { campo: 'c_etapa', inicial: 'o_a' } } });
    const r = prepararRegistro(def, { c_dia: '2026-12-23', c_dias: '99999999' }, CTX);
    expect([r.ok, r.valores.c_prazo]).toEqual([true, '2026-12-24']);
    const p = passarDeEtapa(def, { situacao: 'aberto', valores: r.valores }, 'o_b', { ...CTX, acoes: ['editar'] });
    expect([p.ok, p.detalhes?.erros?.[0]?.campo]).toEqual([false, 'c_prazo']);
  });
  it('trocar o cadastro só tira, do campo de várias escolhas que depende dele, o que não serve mais', () => {
    const def = M([
      { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' },
      { id: 'c_oleos', tipo: 'vinculo', alvo: 'produto', multiplo: true, rotulo: 'Óleos', restrito_por: { vinculo: 'c_maquina', lista: 'combustiveis' } },
    ]);
    const trocar = (listas, oleos) => escolherCadastro(def, 'c_maquina', { id: 'm2', rotulo: 'M2', listas: { combustiveis: listas } }, { c_oleos: oleos }).entrada;
    const [a, b] = [{ id: 'a', rotulo: 'A' }, { id: 'b', rotulo: 'B' }];
    expect(trocar(['a', 'b'], [a, b])).not.toHaveProperty('c_oleos');
    expect(trocar(['a'], [a, b]).c_oleos).toEqual([a]);
    expect(trocar(['x'], [a, b]).c_oleos).toBe(null);
  });
  it('o aplicativo não diz guardar mais do que o módulo guarda', () => {
    const modulo = { ...M([NOME]), offline: { dados: { recorte: 'usuario', dias: 30 } } };
    const com = (dados) => offlineNoAplicativo({ funcionamento: 'hibrido', offline: { dados } }, modulo).dados;
    expect(com({ recorte: 'empresa', dias: null })).toEqual({ recorte: 'usuario', dias: 30 });
    expect(com({ dias: 7 })).toEqual({ recorte: 'usuario', dias: 7 });
  });
});
