/**
 * Manejos do mapa no ledger por posição — R2E-PR174-R1 (D-PROD-107).
 *
 * Numa empresa ATIVADA, os comandos atômicos existentes (R2B manejo-rebanho e
 * R2D baixa) delegam para cá DENTRO da própria transação e reserva idempotente
 * deles. Nada aqui escreve em `Lote`: todo efeito é evento + partidas
 * (quantidade, sempre com origem) + observações de peso, com a linha do tempo
 * revalidada (fim de dia ≥ 0, por posição e por origem) e a projeção recalculada.
 *
 * As regras de domínio que já existiam nos comandos (categorias oficiais,
 * política materna, categoria do filhote, categoria de manejo, distribuição da
 * baixa) chegam por `deps` — injeção, para não criar ciclo de import.
 *
 * Etapa 3B-1 (D-PROD-410): só existe o modelo pasto × categoria; cada manejo
 * chama direto a implementação dele (`rebanhoLedgerPastoCategoria.js`). A
 * Junção de lotes (R2C) saiu: no modelo pasto × categoria o grupo igual na
 * mesma área já é um só (D-PROD-403).
 *
 * Os ids que o mapa envia numa empresa ativada são ids de POSIÇÃO (grupo).
 */

import { AppError } from '../../shared/errors/AppError.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { anotarFazendaConferida } from '../../shared/request/fazendaDaRequisicao.js';
import { ativacaoTravadaDaEmpresa } from './rebanhoLedgerNucleo.js';
import { baixaPastoCategoria, rebanhoPastoCategoria } from './rebanhoLedgerPastoCategoria.js';

/**
 * PR174-R5 (D-PROD-107): guarda ÚNICA dos comandos do mapa. Etapa 3C: toda fazenda nasce no ledger (a ativação é
 * gravada na criação da empresa e a migration da etapa recusa banco com fazenda sem ela) — sem a ativação, 409
 * `REBANHO_LEDGER_INATIVO` e nada é gravado. Não existe mais cutover nem modelo de saldo no cabeçalho da entrada.
 */
export const exigirEmpresaNoLedger = async (tx, clienteId, empresaId) => {
  const ativacao = await ativacaoTravadaDaEmpresa(tx, clienteId, empresaId);
  if (ativacao) {
    anotarFazendaConferida(empresaId); // D-PROD-703
    return ativacao;
  }
  throw new AppError('REBANHO_LEDGER_INATIVO', 'o ledger de posições não está ativo nesta empresa (nada foi gravado)', {
    details: { empresa_id: empresaId },
  });
};

/**
 * Morte e Abate (multi-posição, baixa R2D).
 * @param {any} tx
 * @param {{requestId: string, auth: any}} contexto
 * @param {any} e entrada normalizada da baixa (lerEntradaBaixa)
 * @param {{CATEGORIAS_OFICIAIS: Record<string,string>, distribuirBaixa: Function, POLITICA_ALOCACAO: string}} deps
 */
export const baixaNoLedger = async (tx, contexto, e, deps) => {
  const auth = exigirAuthContext(contexto?.auth);
  const ativacao = await ativacaoTravadaDaEmpresa(tx, auth.clienteId, e.empresaId);
  return baixaPastoCategoria(tx, contexto, e, deps, ativacao);
};

/**
 * Nascimento, Pesagem e Mudança de Categoria (R2B).
 * @param {any} tx
 * @param {{requestId: string, auth: any}} contexto
 * @param {any} e entrada normalizada do comando do rebanho (lerEntradaRebanho)
 * @param {{CATEGORIAS_OFICIAIS: Record<string,string>, CATEGORIAS_MATERNAS: readonly string[], categoriaDoFilhote: Function, resolverCategoriaManejo: Function}} deps
 */
export const rebanhoNoLedger = async (tx, contexto, e, deps) => {
  const auth = exigirAuthContext(contexto?.auth);
  const ativacao = await ativacaoTravadaDaEmpresa(tx, auth.clienteId, e.empresaId);
  return rebanhoPastoCategoria(tx, contexto, e, deps, ativacao);
};
