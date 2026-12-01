/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397, D-PROD-389) — a ORIGEM NASCIMENTO.
 *
 * No modelo `pasto_categoria` toda cabeça tem origem. A dos filhotes é uma linha em `Lote` com
 * `motivo_entrada = 'NASCIMENTO'` e `nascimento_evento_id` = o `EventoRebanho` NASCIMENTO que a criou — escondida da
 * lista "Entrada de animais" (`GET /lotes` não a mostra). É a ÚNICA escrita em `Lote` permitida ao motor do rebanho
 * (exceção fechada do gate `gate:rebanho-ssot`, P107-LEDGER-SEM-LOTE): só este arquivo chama `tx.lote.create`, uma
 * vez, sempre com `motivo_entrada: 'NASCIMENTO'` e `nascimento_evento_id`.
 *
 * Contrato da origem criada (pacote WP-B implementa):
 *  - `cliente_id`/`empresa_id` do evento; `numero_lote` pela mesma sequência das entradas (`EntidadeCodigoSequencia`,
 *    como o cadastro), `nome` = rótulo automático ("Nascimento · Nº <n> · dd/mm/aaaa");
 *  - `data_entrada` = dia do evento; `area_entrada_*` e `area_atual_*` = a área do nascimento;
 *  - `quantidade_entrada` = `quantidade_cabecas` = filhotes da linha; `categoria`/`sexo`/`categoria_manejo_*` do filhote;
 *  - `status 'Ativo'`, `origem 'NASCIMENTO'`, `motivo_entrada 'NASCIMENTO'`, `nascimento_evento_id`;
 *  - NÃO passa por `registrarEntradaSeAtivo` (as cabeças entram pela partida do próprio nascimento, com esta origem);
 *  - a volta registra `RebanhoMigracaoItem` tipo `origem_nascimento_criada` quando a origem nasce na MIGRAÇÃO.
 */

import { AppError } from '../../shared/errors/AppError.js';

/**
 * Cria a origem NASCIMENTO de um evento de nascimento (uma por linha de filhotes, ou uma por evento — decisão do WP-B,
 * documentada no relatório) e devolve a linha de `Lote` criada.
 * @param {import('@prisma/client').Prisma.TransactionClient | any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ clienteId: string, empresaId: string, evento: {id: string, data_operacional: Date}, dia: string,
 *   areaId: string, areaNome: string|null, quantidade: number, categoria: string, sexo: string|null,
 *   categoriaManejoId: string|null, categoriaManejoNome: string|null }} p
 * @returns {Promise<{id: string, numero_lote: string, data_entrada: Date, motivo_entrada: 'NASCIMENTO', nascimento_evento_id: string}>}
 */
export const criarOrigemNascimento = async (tx, contexto, p) => {
  throw new AppError('INTERNAL_ERROR', 'modelo pasto × categoria: criarOrigemNascimento ainda não implementado (etapa 3A)', {
    details: { caminho: 'criarOrigemNascimento', argumentos: [tx, contexto, p].length },
  });
};
