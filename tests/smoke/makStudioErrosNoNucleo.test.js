/** D-PROD-787 — as regras do núcleo por trás dos erros de uso do MAK Studio: as mesmas no aparelho e no servidor. */
import { describe, expect, it } from 'vitest';
import * as S from '../../compartilhado/makStudio/index.js';
import { fraseDaFalha, fraseDaRecusa } from '@/domain/makStudio/frasesDoUso';

const def = (campos, o = {}) => ({ formato: 1, tipo: 'modulo', nome: 'Visita', campos, ...o });
const TEXTO = (id, o = {}) => ({ id, tipo: 'texto_curto', rotulo: id.slice(2), ...o });
const CTX = { hoje: '2026-11-16', agora: '2026-11-16T02:30:00.000Z', usuario: { id: 'u1', rotulo: 'Dono' }, grupos: null };
const QUANDO = { campo: 'c_tem', op: 'igual', valor: true };
const TEM = { id: 'c_tem', tipo: 'sim_nao', rotulo: 'Tem' };

describe('o que a condição escondeu', () => {
  it('leva junto o erro dele e o dos itens dele; à vista, volta a cobrar', () => {
    const d = def([TEM, { id: 'c_q', tipo: 'quantidade', rotulo: 'Quilos', visivel_se: QUANDO }, { id: 'c_l', tipo: 'subtabela', rotulo: 'Itens', visivel_se: QUANDO, campos: [TEXTO('i_nome', { obrigatorio: true }), { id: 'i_q', tipo: 'inteiro', rotulo: 'Quantos' }] }]);
    const errado = { c_q: 'x', c_l: [{ linha_id: 'l1', valores: { i_q: 'x' } }] };
    expect(S.prepararRegistro(d, { c_tem: false, ...errado }, CTX)).toMatchObject({ ok: true, erros: [], valores: { c_q: null, c_l: null } });
    expect(S.prepararRegistro(d, { c_tem: true, ...errado }, CTX).erros.map((e) => [e.campo, e.item, e.codigo])).toEqual([['c_q', undefined, 'formato'], ['c_l', 'i_q', 'formato'], ['c_l', 'i_nome', 'obrigatorio']]);
  });
  it('dentro de um item, idem; a recusa por permissão nunca some', () => {
    const d = def([{ id: 'c_l', tipo: 'subtabela', rotulo: 'Itens', campos: [TEM, { id: 'i_q', tipo: 'inteiro', rotulo: 'Quantos', visivel_se: QUANDO }] }]);
    expect(S.prepararRegistro(d, { c_l: [{ linha_id: 'l1', valores: { c_tem: false, i_q: 'x' } }] }, CTX).ok).toBe(true);
    const restrito = def([TEM, TEXTO('c_segredo', { grupo_acesso: 'g', visivel_se: QUANDO })]);
    expect(S.prepararRegistro(restrito, { c_tem: false, c_segredo: 'a' }, { ...CTX, grupos: {} }).erros).toMatchObject([{ codigo: 'sem_permissao_campo' }]);
  });
  it('a cópia de um cadastro que a pessoa não vê fica como está', () => {
    const d = def([{ id: 'c_p', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', oculto: true }, TEXTO('c_u', { copiado_de: { vinculo: 'c_p', dado: 'unidade' } })]);
    expect(S.prepararRegistro(d, {}, { ...CTX, anteriores: { c_u: 'KG' } }).valores.c_u).toBe('KG');
  });
});

describe('hora de agora', () => {
  it('é a do fuso da fazenda; fuso que não existe não derruba', () => {
    const d = def([{ id: 'c_h', tipo: 'hora', rotulo: 'Hora', padrao: 'agora' }]);
    expect(S.entradaInicial(d, { ...CTX, fuso: 'America/Cuiaba' }).c_h).toBe('22:30');
    expect(S.entradaInicial(d, { ...CTX, fuso: 'Lugar/Nenhum' }).c_h).toMatch(/^\d{2}:\d{2}$/);
  });
});

describe('módulo publicado de novo com o formulário aberto', () => {
  it('sai do envio só o que o módulo não tem mais, também dentro dos itens, e o que já estava gravado não vira aviso', () => {
    const d = def([TEXTO('c_nome'), TEXTO('c_obs', { aposentado: true }), { id: 'c_l', tipo: 'subtabela', rotulo: 'Itens', campos: [TEXTO('i_nome'), TEXTO('i_cor', { aposentado: true })] }]);
    const antes = { c_l: [{ linha_id: 'l1', valores: { i_nome: 'a', i_cor: 'azul' } }] };
    const entrada = { c_nome: 'Ana', c_l: [{ linha_id: 'l1', valores: { i_nome: 'b', i_cor: 'azul' } }] };
    expect(S.soOQueExiste(d, entrada, antes)).toEqual({ entrada: { c_nome: 'Ana', c_l: [{ linha_id: 'l1', valores: { i_nome: 'b' } }] }, sairam: [] });
    expect(S.prepararRegistro(d, S.soOQueExiste(d, entrada, antes).entrada, { ...CTX, anteriores: antes }).valores.c_l[0].valores).toEqual({ i_nome: 'b', i_cor: 'azul' });
    expect(S.soOQueExiste(d, { ...entrada, c_obs: 'oi', c_l: [{ linha_id: 'l2', valores: { i_cor: 'verde' } }] }, antes).sairam).toEqual(['cor', 'obs']);
  });
});

describe('a fila', () => {
  const enviado = (versao, o = {}) => ({ operationId: `o${versao}`, estado: 'enviado', criado_em: CTX.agora, enviado_em: CTX.agora, payload: { registro_id: 'r1' }, resultado: { versao, registro: { id: 'r1', versao, numero: 1, valores: {} } }, ...o });
  it('a versão anda só pelos envios deste aparelho; com outra pessoa no meio, para', () => {
    expect(S.versaoDepoisDosMeus({ id: 'r1' }, [enviado(1), enviado(2)])).toBe(2);
    expect(S.versaoDepoisDosMeus({ id: 'r1', versao: 1 }, [enviado(3)])).toBe(1);
    expect(S.versaoDepoisDosMeus({ id: 'r1', versao: 1 }, [enviado(2, { payload: { registro_id: 'r2' } })])).toBe(1);
  });
  it('o que sumiu do servidor sai da lista, menos se ainda há mudança dele esperando', () => {
    const ctx = { hoje: CTX.hoje, sumiu: () => true };
    expect(S.comOsDoAparelho(def([TEXTO('c_nome')]), [], [enviado(1)], ctx)).toEqual([]);
    const espera = { operationId: 'x', estado: 'pendente', criado_em: CTX.agora, payload: { registro_id: 'r1', acao: 'alterar', valores: { c_nome: 'a' } } };
    expect(S.comOsDoAparelho(def([TEXTO('c_nome')]), [], [enviado(1), espera], ctx)).toHaveLength(1);
  });
});

describe('a busca', () => {
  it('sem campo marcado, procura em tudo o que se lê; com um marcado, só nele; o restrito nunca entra', () => {
    const campos = [TEXTO('c_nome'), TEXTO('c_segredo', { grupo_acesso: 'g' }), { id: 'c_e', tipo: 'lista', rotulo: 'Espécie', opcoes: [{ id: 'o_t', rotulo: 'Teca' }] }];
    const valores = { c_nome: 'Ana', c_segredo: 'x9', c_e: 'o_t' };
    const marcado = [{ ...campos[0], pesquisa: true }, ...campos.slice(1)];
    expect(S.buscaDoRegistro(def(campos), valores, 7)).toBe('7 ana teca');
    expect(S.buscaDoRegistro(def(marcado), valores, 7)).toBe('7 ana');
    // Marcar um campo muda o que a busca guarda: os registros antigos são refeitos.
    expect(S.assinaturaDoIndice(def(campos))).not.toBe(S.assinaturaDoIndice(def(marcado)));
  });
  it('no meio das palavras, sinal sozinho não conta; só o sinal procura o próprio sinal', () => {
    expect(S.palavrasDaBusca('Serraria · 15/11 -')).toEqual(['serraria', '15/11']);
    expect(S.palavrasDaBusca('%')).toEqual(['%']);
  });
});

describe('as frases', () => {
  it('em português dizem o mesmo que o núcleo, com o limite no formato da tela', () => {
    const d = def([
      TEXTO('c_nome', { obrigatorio: true, max_caracteres: 3 }), { id: 'c_n', tipo: 'inteiro', rotulo: 'Quantos', maximo: '10' }, { id: 'c_q', tipo: 'peso', rotulo: 'Peso' }, { id: 'c_k', tipo: 'peso', rotulo: 'Carga', minimo: '1500.5' },
      { id: 'c_d', tipo: 'data', rotulo: 'Dia', minimo: '2026-11-01' }, { id: 'c_m', tipo: 'email', rotulo: 'E-mail' }, { id: 'c_l', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_q', tipo: 'inteiro', rotulo: 'Peças' }] },
    ]);
    const frases = (entrada) => S.prepararRegistro(d, entrada, CTX).erros.map((e) => fraseDaFalha(d, e));
    expect(frases({ c_n: '11', c_q: '-1', c_k: '2', c_d: '2026-10-01', c_m: 'x', c_l: [{ linha_id: 'l', valores: { i_q: '1.5' } }] })).toEqual([
      'Quantos deve ser no máximo 10', 'Peso não pode ser negativo', 'Carga deve ser no mínimo 1.500,5 kg', 'Dia deve ser a partir de 01/11/2026', 'E-mail deve ser um e-mail', 'Peças não aceita casas decimais', 'nome é obrigatório',
    ]);
    expect(frases({ c_nome: 'comprido', c_n: 'x' })).toEqual(['nome passa de 3 letras', 'Quantos deve ser um número']);
  });
  it('a regra sai como foi escrita; o código desconhecido, com a frase que veio', () => {
    const d = def([TEXTO('c_nome')]);
    expect(fraseDaRecusa(d, { codigo: 'registro_invalido', mensagem: 'Passa do limite', erros: [{ campo: 'c_nome', codigo: 'regra:r1', mensagem: 'Passa do limite' }] })).toBe('Passa do limite');
    expect(fraseDaRecusa(d, { codigo: 'efeito_lancado', mensagem: 'exclua antes a saída' })).toBe('exclua antes a saída');
    expect(fraseDaRecusa(d, { codigo: 'registro_desatualizado', mensagem: 'x' })).toBe('Este registro foi mudado por outra pessoa');
  });
});
