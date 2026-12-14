/**
 * Versão no PATCH dos documentos JSON (SuplementacaoLote, AplicacaoMedicamento, EventoSanitario,
 * ManejoTecnicoRebanho) — a mesma regra da D-PROD-316 das entidades com colunas.
 *
 * Sem versão, duas edições do mesmo documento (uma feita sem internet e outra no site, por exemplo) se sobrescreviam
 * em silêncio: o PATCH juntava o corpo por cima do que estivesse gravado. Agora a edição pode levar a versão que a
 * pessoa viu (`versao_esperada`, o `updated_date` do documento) e o servidor só grava se o documento ainda está
 * nela; senão, 409 `REGISTRO_VERSAO_CONFLITO`, nada gravado, com quem alterou e quando.
 *
 * A versão é o `updatedAt` da linha (já existe em todas essas tabelas: sem migration). Sem `versao_esperada` (app
 * antigo, comando do servidor), grava como antes. `versao_esperada` nunca entra no JSON do documento.
 * O tenant vem do `auth_context` (R11); toda consulta começa por `cliente_id`.
 */
import { Prisma } from '@prisma/client';

import { exigirVersaoEsperada, separarVersaoEsperada } from '../sincronizacao/versaoDoRegistro.js';

/** Campos do servidor que o corpo pode trazer de volta e o PATCH ignora (não contam como "a edição pedida"). */
const DO_SERVIDOR = Object.freeze(new Set(['id', 'cliente_id', 'createdAt', 'updatedAt', 'created_date', 'updated_date']));

/** Tabelas de documento JSON com a trava da linha aqui (lista fechada: o nome vai cru no SQL). */
const TABELAS = Object.freeze(new Set(['AplicacaoMedicamento', 'EventoSanitario', 'ManejoTecnicoRebanho', 'SuplementacaoLote']));

/**
 * Trava a linha do documento (FOR NO KEY UPDATE) antes de ler e conferir a versão: duas edições simultâneas não
 * conferem a mesma versão. Documento inexistente: nada travado (quem chama dá o 404).
 * @param {any} tx @param {string} tabela @param {string} clienteId @param {string} id
 */
export const travarDocumento = async (tx, tabela, clienteId, id) => {
  if (!TABELAS.has(tabela)) throw new Error(`travarDocumento: tabela fora da lista (${tabela})`);
  await tx.$queryRaw`SELECT id FROM ${Prisma.raw(`"${tabela}"`)} WHERE cliente_id = ${clienteId} AND id = ${id} FOR NO KEY UPDATE`;
};

/**
 * Tira `versao_esperada` do corpo e confere com o documento JÁ travado. Devolve o corpo sem ela.
 * A repetição da mesma edição (resposta perdida, D-PROD-342) não é conflito: o documento já está como ela pede.
 * @param {any} tx
 * @param {{ clienteId: string, entidade: string, existente: { id: string, empresa_id?: unknown, dados?: unknown, updatedAt?: unknown },
 *   entrada: Record<string, unknown>, rotulo: string }} a
 * @returns {Promise<Record<string, unknown>>}
 * @throws 409 `REGISTRO_VERSAO_CONFLITO`; 400 com `versao_esperada` em formato inválido
 */
export const conferirVersaoDoDocumento = async (tx, { clienteId, entidade, existente, entrada, rotulo }) => {
  const { versaoEsperada, resto } = separarVersaoEsperada(entrada);
  const dados = existente.dados && typeof existente.dados === 'object' && !Array.isArray(existente.dados) ? existente.dados : {};
  // O documento como o servidor o expõe (campos do JSON + colunas): é com ele que a repetição da mesma edição é comparada.
  /** @type {{ id: string, updatedAt?: unknown, [campo: string]: unknown }} */
  const registro = { ...dados, id: existente.id, empresa_id: existente.empresa_id, updatedAt: existente.updatedAt };
  await exigirVersaoEsperada(tx, {
    clienteId,
    entidade,
    registro,
    versaoEsperada,
    rotulo,
    pedido: Object.fromEntries(Object.entries(resto).filter(([campo]) => !DO_SERVIDOR.has(campo))),
  });
  return resto;
};
