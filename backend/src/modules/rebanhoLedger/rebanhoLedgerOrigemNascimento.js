/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400, D-PROD-389) — a ORIGEM NASCIMENTO.
 *
 * No modelo `pasto_categoria` toda cabeça tem origem. A dos filhotes é uma entrada (`CADANIMAIS`) com
 * `motivo_entrada = 'NASCIMENTO'` e `nascimento_evento_id` = o `EventoRebanho` NASCIMENTO que a criou — escondida da
 * lista "Entrada de animais" (`GET /lotes` não a mostra). É a ÚNICA escrita na entrada permitida ao motor do rebanho
 * (exceção fechada do gate `gate:rebanho-ssot`, P107-LEDGER-SEM-LOTE): só este arquivo chama `tx.entradaAnimais.create`, uma
 * vez, sempre com `motivo_entrada: 'NASCIMENTO'` e `nascimento_evento_id`.
 *
 * Contrato da origem criada:
 *  - `cliente_id`/`empresa_id` do evento; `numero_lote` pela mesma sequência das entradas (`EntidadeCodigoSequencia`,
 *    entidade `Lote`, escopo do tenant — como o cadastro), `nome` = rótulo automático ("Nascimento · Nº <n> · dd/mm/aaaa");
 *  - `data_entrada` = dia do evento; `area_entrada_*` e `area_atual_*` = a área do nascimento (setor da área);
 *  - `quantidade_cabecas` = filhotes do evento; `categoria`/`sexo`/`categoria_manejo_*` do filhote (nulos quando o evento
 *    tem filhotes de mais de uma classificação); etapa 3B-2: UMA linha (`CADANIMAISLINHA`) com as mesmas cabeças e
 *    classificação (categoria vazia sem classificação única);
 *  - `status 'Ativo'`, `origem 'NASCIMENTO'`, `motivo_entrada 'NASCIMENTO'`, `nascimento_evento_id`;
 *  - NÃO passa por `registrarEntradaSeAtivo` (as cabeças entram pela partida do próprio nascimento, com esta origem).
 *
 * Decisão do WP-B: UMA origem por EVENTO de nascimento (a mesma regra da migração: "uma origem NASCIMENTO por evento"),
 * não uma por linha — machos e fêmeas do mesmo parto contam como a mesma procedência.
 */

import { registrarEvento } from '../auditoria/auditService.js';
import { ESCOPO_TENANT, reservarNumero } from '../sequencias/entidadeCodigoService.js';

/** Mesma entidade de sequência do cadastro de entradas (`loteService.ENTIDADE_SEQUENCIA`; literal para não criar ciclo). */
const ENTIDADE_SEQUENCIA_ENTRADA = 'Lote';

/** dd/mm/aaaa de um dia AAAA-MM-DD. */
const dataBr = (dia) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dia ?? '').slice(0, 10));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(dia ?? '');
};

/** Rótulo automático da origem NASCIMENTO (sem fornecedor nem cidade: o número da entrada). */
export const rotuloDaOrigemNascimento = (numero, dia) => `Nascimento · Nº ${numero} · ${dataBr(dia)}`.slice(0, 255);

/**
 * Cria a origem NASCIMENTO de um evento de nascimento (uma por evento) e devolve a linha de `Lote` criada.
 * A área já está travada pelo chamador (ordem área → posição); aqui só se lê o setor dela.
 * @param {import('@prisma/client').Prisma.TransactionClient | any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ clienteId: string, empresaId: string, evento: {id: string, data_operacional: Date}, dia: string,
 *   areaId: string, areaNome: string|null, quantidade: number, categoria: string|null, sexo: string|null,
 *   categoriaManejoId: string|null, categoriaManejoNome: string|null }} p
 * @returns {Promise<{id: string, numero_lote: string, data_entrada: Date, motivo_entrada: 'NASCIMENTO', nascimento_evento_id: string}>}
 */
export const criarOrigemNascimento = async (tx, contexto, p) => {
  const area = await tx.areaPastagem.findFirst({ where: { cliente_id: p.clienteId, empresa_id: p.empresaId, id: p.areaId }, select: { nome: true, setor_id: true, setor_nome: true } });
  const numero = String(await reservarNumero(tx, { clienteId: p.clienteId, entidade: ENTIDADE_SEQUENCIA_ENTRADA, escopoTipo: ESCOPO_TENANT }));
  const areaNome = p.areaNome ?? area?.nome ?? null;
  const origem = await tx.entradaAnimais.create({
    data: {
      cliente_id: p.clienteId,
      empresa_id: p.empresaId,
      numero_lote: numero,
      nome: rotuloDaOrigemNascimento(numero, p.dia),
      quantidade_cabecas: p.quantidade,
      categoria: p.categoria ?? null,
      categoria_manejo_id: p.categoriaManejoId ?? null,
      categoria_manejo_nome: p.categoriaManejoNome ?? null,
      sexo: p.sexo ?? null,
      setor_id: area?.setor_id ?? null,
      setor_nome: area?.setor_nome ?? null,
      area_entrada_id: p.areaId,
      area_entrada_nome: areaNome,
      area_atual_id: p.areaId,
      area_atual_nome: areaNome,
      data_entrada: p.evento.data_operacional,
      motivo_entrada: 'NASCIMENTO',
      origem: 'NASCIMENTO',
      nascimento_evento_id: p.evento.id,
      status: 'Ativo',
      campos_personalizados: {},
      // Etapa 3B-2: o que entrou mora na linha (uma, como toda entrada de uma categoria; sem classificação única, a
      // categoria fica vazia, a mesma regra da migration).
      ...(p.quantidade > 0
        ? {
          linhas: {
            create: [{
              cliente_id: p.clienteId, empresa_id: p.empresaId, ordem: 0, categoria: p.categoria ?? '', sexo: p.sexo ?? null,
              categoria_manejo_id: p.categoriaManejoId ?? null, categoria_manejo_nome: p.categoriaManejoNome ?? null, cabecas: p.quantidade,
            }],
          },
        }
        : {}),
    },
  });
  await registrarEvento(contexto, {
    acao: 'create',
    entidade: 'Lote',
    entidadeId: origem.id,
    dadosNovos: {
      id: origem.id, empresa_id: origem.empresa_id, numero_lote: origem.numero_lote, nome: origem.nome, motivo_entrada: origem.motivo_entrada,
      nascimento_evento_id: p.evento.id, data_entrada: p.dia, area_entrada_id: p.areaId, quantidade_entrada: p.quantidade, categoria: origem.categoria, sexo: origem.sexo,
    },
  }, tx);
  return /** @type {any} */ (origem);
};
