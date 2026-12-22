/**
 * MAK IA — o contrato de um CONSTRUTOR (D-PROD-751, desenho do módulo único, passo 7).
 *
 * Tudo que a conversa sabe criar (automação, relatório, indicador, módulo, aplicativo) é uma DEFINIÇÃO: um documento de
 * dados que a frente dona valida. O construtor é o que ela entrega à conversa: a lista fechada de alterações, a
 * conferência, a simulação e o resumo. A conversa não conhece campo, condição nem relatório; ela só chama este contrato.
 *
 * A frente escreve as sete funções puras (decisão M17 do desenho) e `ligarConstrutor` junta o que é deste sistema:
 *
 *  - `alteracoes`: as operações aceitas, cada uma com os campos ou um exemplo (o que não está aqui não existe para a IA);
 *  - `vazia()`: a definição em branco;
 *  - `aplicar(definicao, alteracoes)`: tudo ou nada, numa cópia;
 *  - `conferir(definicao, ctx)`: TODOS os problemas de uma vez, com caminho e mensagem para a IA corrigir. O que só impede
 *    publicar (`impede: 'publicacao'`) não barra a proposta: volta para a IA como o que ainda falta;
 *  - `vocabulario(ctx)`: o que esta pessoa pode citar (eventos, campos, operadores), já sem o que ela não vê;
 *  - `resumir(definicao)`: as linhas que a pessoa lê na prévia, sem id técnico;
 *  - `simular(definicao, ctx)`: o que aconteceria, só lendo;
 *  - `operacoes`: as operações do catálogo que gravam (`criar`, `alterar`). `null` = a frente ainda não tem onde gravar:
 *    a conversa desenha e mostra a prévia, sem Confirmar;
 *  - `corpo` e `deCorpo`: ida e volta para o corpo da rota que grava;
 *  - `consulta`: a leitura do catálogo que traz a definição gravada, e como achá-la na resposta.
 *
 * A validação é fail-closed: construtor com problema derruba a subida, nunca aparece pela metade.
 */

import { AppError } from '../../../shared/errors/AppError.js';
import { EXECUTAVEIS } from '../../../plataforma/porta/executorDeOperacoes.js';
import { CATALOGO } from '../../../catalogoSistema/catalogoSistema.js';
import { validarEntrada } from '../assistenteFiltros.js';

/**
 * @typedef {Record<string, any>} Definicao
 * @typedef {{ codigo: string, mensagem: string, caminho?: string, indice?: number, impede?: 'rascunho' | 'publicacao' }} Problema
 * @typedef {{ rotulo: string, valor: string }} Linha
 * @typedef {{ contexto: any, empresaId: string, autorizacao: any }} ContextoDoConstrutor
 * @typedef {Linha[] | { linhas: Linha[], avisos?: string[] }} Simulacao
 * @typedef {{ op: string, descricao: string, campos?: any, exemplo?: Record<string, any> }} AlteracaoDeclarada
 * @typedef {{
 *   tipo: string, nome: string, descricao: string,
 *   operacoes: { criar: string, alterar: string } | null,
 *   consulta?: { operacao: string, achar: (corpo: any, id: string) => any } | null,
 *   alteracoes: readonly AlteracaoDeclarada[],
 *   vazia: () => Definicao,
 *   aplicar: (definicao: Definicao, alteracoes: any[]) => { ok: true, definicao: Definicao } | { ok: false, problemas: Problema[] },
 *   conferir: (definicao: Definicao, ctx: ContextoDoConstrutor) => { problemas: Problema[] },
 *   vocabulario: (ctx: ContextoDoConstrutor) => any,
 *   resumir: (definicao: Definicao) => Linha[],
 *   simular?: (definicao: Definicao, ctx: ContextoDoConstrutor) => Simulacao | Promise<Simulacao>,
 *   corpo?: (definicao: Definicao) => Record<string, any>,
 *   deCorpo?: (corpo: Record<string, any>) => Definicao,
 *   deRegistro?: (registro: any) => Definicao,
 * }} Construtor
 */

const PADRAO = /^[a-z][a-z0-9_]{1,39}$/;
/** Alterações por proposta: cabe um módulo inteiro, não um texto sem fim. */
export const MAX_ALTERACOES = 100;
/** O cartão mostra até 20 linhas; duas ficam para a ordem e o registro. */
export const LINHAS_NO_CARTAO = 18;

/** Problemas de um construtor (lista vazia = válido). @param {any} c @returns {string[]} */
export const problemasDoConstrutor = (c) => {
  /** @type {string[]} */
  const p = [];
  const erro = (/** @type {string} */ m) => p.push(`${c?.tipo ?? '(sem tipo)'}: ${m}`);
  if (!PADRAO.test(c?.tipo ?? '')) erro('tipo inválido');
  if (!c?.nome || !c?.descricao) erro('sem nome ou descrição');
  for (const f of ['vazia', 'aplicar', 'conferir', 'vocabulario', 'resumir']) if (typeof c?.[f] !== 'function') erro(`falta ${f}`);
  const ops = Array.isArray(c?.alteracoes) ? c.alteracoes : [];
  if (!ops.length) erro('sem alterações');
  const vistas = new Set();
  for (const a of ops) {
    if (!PADRAO.test(a?.op ?? '') || !a?.descricao || (a?.campos ? a.campos.type !== 'object' : !a?.exemplo)) erro(`alteração inválida: ${a?.op}`);
    if (vistas.has(a?.op)) erro(`alteração repetida: ${a?.op}`);
    vistas.add(a?.op);
  }
  if (c?.operacoes === undefined) erro('declare operacoes (ou null, só desenho)');
  if (c?.operacoes) {
    for (const k of /** @type {const} */ (['criar', 'alterar'])) {
      const op = EXECUTAVEIS.find((o) => o.id === c.operacoes[k]);
      if (!op) erro(`operação que grava não está no catálogo: ${c.operacoes[k]}`);
      else if (op.rota.url.includes(':id') !== (k === 'alterar')) erro(`${op.id}: ${k === 'alterar' ? 'alterar pede' : 'criar não tem'} :id na rota`);
    }
    for (const f of ['corpo', 'deCorpo', 'deRegistro']) if (typeof c[f] !== 'function') erro(`falta ${f}`);
    if (!CATALOGO.operacoes.some((o) => o.id === c.consulta?.operacao && o.tipo === 'leitura') || typeof c.consulta?.achar !== 'function') erro('falta a consulta que traz a definição gravada');
  }
  return p;
};

/** @param {readonly Construtor[]} lista @returns {ReadonlyMap<string, Construtor>} */
export const montarConstrutores = (lista) => {
  const problemas = lista.flatMap(problemasDoConstrutor);
  const mapa = new Map(lista.map((c) => [c.tipo, c]));
  if (mapa.size !== lista.length) problemas.push('construtor repetido');
  if (problemas.length) throw new Error(`Construtores do MAK IA inválidos:\n - ${problemas.join('\n - ')}`);
  return mapa;
};

/**
 * Junta a peça pura de uma frente (as sete funções) ao que é deste sistema: a descrição para a conversa, onde grava, e
 * como a sessão vira o contexto que a peça espera (`contexto`). A peça não conhece sessão nem banco.
 * @param {any} peca @param {{ descricao: string, operacoes: Construtor['operacoes'], consulta?: Construtor['consulta'], contexto?: (ctx: ContextoDoConstrutor) => any } & Partial<Construtor>} ligacao
 * @returns {Construtor}
 */
export const ligarConstrutor = (peca, { contexto = (ctx) => ctx, ...ligacao }) => Object.freeze({
  ...peca,
  ...ligacao,
  conferir: (/** @type {Definicao} */ d, /** @type {ContextoDoConstrutor} */ ctx) => peca.conferir(d, contexto(ctx)),
  vocabulario: (/** @type {ContextoDoConstrutor} */ ctx) => peca.vocabulario(contexto(ctx)),
  ...(peca.simular ? { simular: (/** @type {Definicao} */ d, /** @type {ContextoDoConstrutor} */ ctx) => peca.simular(d, contexto(ctx)) } : {}),
});

/** Linhas de um cartão: o que não couber do resumo vira "e mais N"; a simulação sempre aparece. @param {Linha[]} resumo @param {Linha[]} simulacao */
export const caberNoCartao = (resumo, simulacao) => {
  const daSimulacao = simulacao.slice(0, 8);
  const vagas = LINHAS_NO_CARTAO - daSimulacao.length;
  if (resumo.length <= vagas) return [...resumo, ...daSimulacao];
  return [...resumo.slice(0, vagas - 1), { rotulo: 'E mais', valor: `${resumo.length - vagas + 1} itens` }, ...daSimulacao];
};

/**
 * `aplicar` pronto para quem não tem o seu (o MAK Studio tem): cada alteração confere os próprios campos e muda a cópia.
 * Tudo ou nada: a primeira que não serve devolve o problema com o índice, e a definição original fica como estava.
 * @param {ReadonlyArray<AlteracaoDeclarada & { fazer: (definicao: Definicao, dados: any) => Definicao }>} operacoes
 */
export const aplicadorDe = (operacoes) => {
  const porNome = new Map(operacoes.map((o) => [o.op, o]));
  return (/** @type {Definicao} */ definicao, /** @type {any[]} */ alteracoes) => {
    let nova = structuredClone(definicao);
    for (const [i, alteracao] of alteracoes.entries()) {
      const { op, ...dados } = alteracao && typeof alteracao === 'object' && !Array.isArray(alteracao) ? alteracao : { op: undefined };
      const o = porNome.get(op);
      if (!o) return { ok: /** @type {const} */ (false), problemas: [{ codigo: 'alteracao_desconhecida', caminho: `alteracoes[${i}]`, mensagem: `use uma de: ${[...porNome.keys()].join(', ')}` }] };
      try {
        nova = o.fazer(nova, structuredClone(validarEntrada(o.campos, dados, String(op))));
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        return { ok: /** @type {const} */ (false), problemas: [{ codigo: 'alteracao_invalida', caminho: `alteracoes[${i}]`, mensagem: e.message }] };
      }
    }
    return { ok: /** @type {const} */ (true), definicao: nova };
  };
};

/**
 * O que muda entre duas prévias, linha a linha. Pura.
 * @param {Linha[]} antes @param {Linha[]} depois @returns {Linha[]}
 */
export const mudancasDoResumo = (antes, depois) => {
  const velho = new Map(antes.map((l) => [l.rotulo, l.valor]));
  const novo = new Map(depois.map((l) => [l.rotulo, l.valor]));
  return [
    ...depois.filter((l) => velho.get(l.rotulo) !== l.valor).map((l) => ({ rotulo: l.rotulo, valor: velho.has(l.rotulo) ? `${velho.get(l.rotulo)} → ${l.valor}` : l.valor })),
    ...antes.filter((l) => !novo.has(l.rotulo)).map((l) => ({ rotulo: l.rotulo, valor: `${l.valor} → sai` })),
  ];
};
