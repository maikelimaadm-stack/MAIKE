/**
 * Catálogo do sistema (etapa 1 do MAK IA, D-PROD-586) — o lugar único onde cada módulo diz o que guarda, o que se
 * pode fazer nele e que fatos produz.
 *
 * É a base para o chat (etapa 4) e as automações (etapa 5) só oferecerem o que existe e o que a pessoa pode fazer:
 * a lista de operações de um usuário sai da MESMA regra de tela × ação que as guardas das rotas aplicam
 * (`telaPermite`), lida do banco pela sessão (`carregarAutorizacao`). O catálogo não executa nada: quem grava
 * continua sendo a rota, com a sua guarda, o seu recibo e a sua auditoria.
 *
 * Não é motor genérico nem editor (D-PROD-03): as declarações são código revisado, fechado, uma por módulo.
 */

import { GUARDAS } from '../shared/auth/guardasRotas.js';
import {
  ACOES, ACOES_ABASTECIMENTO_EXTRAS, ACOES_ESTOQUE_EXTRAS, ACOES_GRAVADORAS_MAPA, ACOES_LANCAMENTOS_FINANCEIROS, ACOES_STUDIO_EXTRAS, TELAS,
  carregarAutorizacao, mapaPermite, telaPermite,
} from '../shared/auth/autorizacaoTela.js';
import { TELA_ADMIN, TELA_MAPA, TIPOS_QUE_GRAVAM, problemasDoModulo } from './contratoCatalogo.js';
import { MODULO_ESTOQUE } from './modulos/estoque.js';
import { MODULO_ABASTECIMENTO } from './modulos/abastecimento.js';
import { MODULO_FINANCEIRO } from './modulos/financeiro.js';
import { MODULO_REBANHO } from './modulos/rebanho.js';
import { MODULO_AUTOMACOES } from './modulos/automacoes.js';
import { MODULO_CADASTROS } from './modulos/cadastros.js';
import { MODULO_ATIVIDADES } from './modulos/atividades.js';
import { MODULO_MAQUINAS } from './modulos/maquinas.js';
import { MODULO_MANUTENCAO } from './modulos/manutencao.js';
import { MODULO_BEBEDOUROS } from './modulos/bebedouros.js';
import { MODULO_STUDIO } from './modulos/studio.js';
import { studioLigado, studioLigadoPara } from '../plataforma/porta/studioLigado.js';

/** Ações que uma exigência pode citar: as comuns e as extras das telas já declaradas. */
export const ACOES_CONHECIDAS = Object.freeze([...new Set([
  ...ACOES, ...ACOES_ESTOQUE_EXTRAS, ...ACOES_ABASTECIMENTO_EXTRAS, ...ACOES_LANCAMENTOS_FINANCEIROS, ...ACOES_STUDIO_EXTRAS,
])]);

const TELA_STUDIO = 'MAK_STUDIO';
const REFERENCIAS = Object.freeze({ guardas: GUARDAS, telas: TELAS, acoes: ACOES_CONHECIDAS, mapa: ACOES_GRAVADORAS_MAPA });

const congelar = (v) => {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    Object.values(v).forEach(congelar);
  } else if (v && typeof v === 'object') Object.values(v).forEach(congelar);
  return v;
};

/**
 * Monta um catálogo a partir das declarações. Reprova (lança) se qualquer uma tiver problema, se dois módulos
 * tiverem o mesmo id ou se uma mesma rota for declarada duas vezes.
 * @param {import('./contratoCatalogo.js').ModuloDeclarado[]} modulos
 */
export const montarCatalogo = (modulos) => {
  const problemas = [];
  const ids = new Set();
  const rotas = new Map();
  const cadastros = new Map();
  for (const m of modulos) {
    for (const c of m?.cadastros ?? []) {
      if (cadastros.has(c?.id)) problemas.push(`cadastro declarado em dois módulos: ${c?.id} (${cadastros.get(c?.id)} e ${m?.id})`);
      cadastros.set(c?.id, m?.id);
    }
  }
  for (const m of modulos) {
    problemas.push(...problemasDoModulo(m, REFERENCIAS));
    if (ids.has(m?.id)) problemas.push(`módulo repetido: ${m?.id}`);
    ids.add(m?.id);
    for (const op of m?.operacoes ?? []) {
      // A mesma rota pode virar várias operações só quando cada uma fixa um corpo diferente (D-PROD-597).
      const chave = `${op?.rota?.metodo} ${op?.rota?.url}${op?.corpo_fixo ? ` ${JSON.stringify(op.corpo_fixo)}` : ''}`;
      if (rotas.has(chave)) problemas.push(`rota declarada duas vezes: ${chave} (${rotas.get(chave)} e ${op?.id})`);
      rotas.set(chave, op?.id);
      for (const alvo of op?.alvos ?? []) if (!cadastros.has(alvo?.cadastro)) problemas.push(`${op?.id}: alvo de cadastro não declarado ${alvo?.cadastro}`);
    }
  }
  if (problemas.length) throw new Error(`Catálogo do sistema inválido:\n - ${problemas.join('\n - ')}`);
  const copia = structuredClone(modulos);
  return congelar({
    modulos: copia,
    operacoes: copia.flatMap((m) => m.operacoes.map((op) => ({ ...op, modulo: m.id }))),
    cadastros: copia.flatMap((m) => (m.cadastros ?? []).map((c) => ({ ...c, modulo: m.id }))),
  });
};

/** Os módulos declarados. Para entrar no catálogo, um módulo novo é acrescentado aqui (e ganha os testes de contrato). */
export const MODULOS_DECLARADOS = Object.freeze([
  MODULO_ESTOQUE, MODULO_ABASTECIMENTO, MODULO_FINANCEIRO, MODULO_REBANHO, MODULO_AUTOMACOES, MODULO_CADASTROS,
  MODULO_ATIVIDADES, MODULO_MAQUINAS, MODULO_MANUTENCAO, MODULO_BEBEDOUROS,
  // D-PROD-740: desligado no servidor, o Studio não existe para o assistente.
  ...(studioLigado() ? [MODULO_STUDIO] : []),
]);

export const CATALOGO = montarCatalogo(/** @type {any} */ (MODULOS_DECLARADOS));

export const listarModulos = (catalogo = CATALOGO) => catalogo.modulos.map((m) => ({ id: m.id, nome: m.nome, versao: m.versao, descricao: m.descricao }));

/** @param {string} id */
export const buscarOperacao = (id, catalogo = CATALOGO) => catalogo.operacoes.find((op) => op.id === id) ?? null;

export const operacaoGrava = (op) => TIPOS_QUE_GRAVAM.includes(op?.tipo);

/**
 * A pessoa pode fazer esta operação? Pura: a mesma regra das guardas (`telaPermite`), basta UMA alternativa.
 * Fail-closed: autorização ausente, conta inativa ou operação desconhecida → não.
 * D-PROD-745: o que é do MAK Studio só existe para quem o servidor ligou, como no menu e nas rotas.
 * @param {any} autorizacao  resultado de `carregarAutorizacao`
 * @param {any} operacao
 */
export const operacaoPermitida = (autorizacao, operacao) =>
  Boolean(operacao?.permissao?.exige?.length) &&
  (!operacao.permissao.exige.some(([tela]) => tela === TELA_STUDIO) || studioLigadoPara(autorizacao?.usuarioId)) &&
  operacao.permissao.exige.some(([tela, acao]) => (tela === TELA_MAPA
    ? mapaPermite(autorizacao, acao)
    : tela === TELA_ADMIN
      ? autorizacao?.ativo === true && autorizacao?.adminReal === true
      : Boolean(TELAS[tela]) && telaPermite(autorizacao, TELAS[tela], acao)));

/** @param {string} id código fixo do tipo de cadastro (ex.: `local_estoque`) */
export const buscarCadastro = (id, catalogo = CATALOGO) => catalogo.cadastros.find((c) => c.id === id) ?? null;

/**
 * As operações que valem para UM item de um tipo de cadastro, de qualquer módulo, com o campo onde vai o id do item.
 * É o que uma etiqueta (QR ou NFC) com "tipo + id" vai abrir. Cadastro desconhecido → lista vazia.
 * @param {string} cadastroId
 */
export const operacoesDoCadastro = (cadastroId, catalogo = CATALOGO) =>
  catalogo.operacoes
    .map((op) => ({ op, alvo: (op.alvos ?? []).find((a) => a.cadastro === cadastroId) }))
    .filter(({ alvo }) => alvo)
    .map(({ op, alvo }) => ({ ...op, campo_do_item: alvo.campo }));

/**
 * As operações de um item que a pessoa pode fazer. Pura (recebe a autorização já carregada).
 * @param {any} autorizacao @param {string} cadastroId
 */
export const operacoesDoCadastroPermitidas = (autorizacao, cadastroId, catalogo = CATALOGO) =>
  operacoesDoCadastro(cadastroId, catalogo).filter((op) => operacaoPermitida(autorizacao, op));

/**
 * O catálogo visto por uma pessoa: só os módulos com alguma operação permitida, e neles só as operações permitidas.
 * Pura (recebe a autorização já carregada).
 * @param {any} autorizacao
 */
export const catalogoPermitido = (autorizacao, catalogo = CATALOGO) =>
  catalogo.modulos
    .map((m) => ({ ...m, operacoes: m.operacoes.filter((op) => operacaoPermitida(autorizacao, op)) }))
    .filter((m) => m.operacoes.length > 0);

/**
 * O catálogo da pessoa da sessão: a autorização é relida do banco pelo tenant e pelo ator da sessão (R11),
 * nunca do corpo ou da consulta.
 * @param {{auth: import('../shared/auth/authContext.js').AuthContext}} contexto
 */
export const catalogoDaSessao = async (contexto, catalogo = CATALOGO) => catalogoPermitido(await carregarAutorizacao(contexto), catalogo);
