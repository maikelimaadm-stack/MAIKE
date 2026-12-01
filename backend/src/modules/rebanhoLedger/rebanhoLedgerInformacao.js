/**
 * Editar Informação da POSIÇÃO do rebanho (grupo de animais numa área) — D-PROD-139.
 *
 * O botão "Editar Informação" do Detalhes do Lote, no controle por posições,
 * mudava nada (toast "renomeie no Cadastro de Lotes"). Aqui ele passa a editar os
 * dados DESCRITIVOS da posição — o que o mapa mostra sobre aquele grupo:
 *
 *   editável na posição      nome e a cor do identificador
 *   somente leitura          origens, raça, sistema, data de entrada
 *   exige comando            identificador (sigla/nome: `POST /rebanho/comandos/identificador`,
 *                            porque faz parte da identidade do grupo — D-PROD-403),
 *                            quantidade, área, peso, categoria, sexo, categoria de manejo
 *                            (transferir, pesar, mudar categoria — motor do ledger)
 *
 * Saldo, partidas, pesos, eventos e data operacional não são tocados; o cadastro
 * da entrada (`Lote`) não é escrito. Etapa 3B-1 (D-PROD-408): só existe o modelo
 * pasto × categoria — a regra é `editarInformacaoPastoCategoria`.
 *
 * Contrato: tenant do auth_context; a posição precisa ser do tenant E da empresa
 * informada (senão 404, igual para outro tenant e outra empresa); ledger ativo
 * na empresa (409); posição com cabeças (409 — a vazia não aparece no mapa).
 * Trava a posição (FOR UPDATE) e audita antes/depois na mesma transação.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { ativacaoTravadaDaEmpresa, invalido, recusa } from './rebanhoLedgerNucleo.js';
import { editarInformacaoPastoCategoria } from './rebanhoLedgerPastoCategoria.js';

/** Únicos campos que este comando grava. */
export const CAMPOS_INFORMACAO_POSICAO = Object.freeze(['nome', 'identificador_nome', 'identificador_sigla', 'identificador_cor']);

/** Identificador em maiúsculas, como o Cadastro de Lotes grava: o filtro e o selo do mapa comparam exato. */
const EM_MAIUSCULAS = new Set(['identificador_nome', 'identificador_sigla']);
/** Controle (inclui NUL, que o PostgreSQL recusa em texto) — mesmo critério dos anexos. */
const CONTROLE = /[\u0000-\u001F\u007F]/;
/** Surrogate isolado (texto UTF-16 mal formado, que o PostgreSQL recusa). */
const SURROGATE_ISOLADO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * Normaliza: texto aparado; identificador em maiúsculas; nos opcionais, vazio
 * vira null; o nome é obrigatório. O tamanho já vem conferido pelo schema da
 * rota (maxLength conta caracteres, como a coluna VarChar).
 */
const normalizar = (entrada) => {
  /** @type {Record<string, string|null>} */
  const out = {};
  for (const campo of CAMPOS_INFORMACAO_POSICAO) {
    if (!Object.prototype.hasOwnProperty.call(entrada, campo)) continue;
    const bruto = entrada[campo];
    if (typeof bruto === 'string' && (CONTROLE.test(bruto) || SURROGATE_ISOLADO.test(bruto))) {
      throw invalido(`${campo} tem caractere inválido`, { field: campo, reason: 'caractere_invalido' });
    }
    const aparado = typeof bruto === 'string' ? bruto.trim() : null;
    const texto = aparado && EM_MAIUSCULAS.has(campo) ? aparado.toUpperCase() : aparado;
    if (campo === 'nome') {
      if (!texto) throw invalido('o nome da posição não pode ficar vazio', { field: 'nome' });
      out.nome = texto;
    } else {
      out[campo] = texto ? texto : null;
    }
  }
  return out;
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} posicaoId
 * @param {Record<string, unknown>} entrada corpo já validado pelo schema estrito da rota
 */
export const editarInformacaoPosicao = async (contexto, posicaoId, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const empresaId = String(entrada.empresa_id);
  const patch = normalizar(entrada);
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const ativacao = await ativacaoTravadaDaEmpresa(tx, auth.clienteId, empresaId);
    if (!ativacao) {
      throw recusa('REBANHO_LEDGER_INATIVO', 'o ledger de posições não está ativo nesta empresa');
    }
    return editarInformacaoPastoCategoria(tx, contexto, posicaoId, patch, ativacao);
  });
};
