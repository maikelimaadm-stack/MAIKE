/**
 * D-PROD-730 — o que cada exclusão chama para o registro ir para a lixeira.
 *
 * `guardarNaLixeira` roda DENTRO da transação que exclui, imediatamente antes de apagar: se a exclusão falhar, nada fica
 * na lixeira; se a cópia falhar, nada é apagado. Este arquivo não importa nenhum módulo do negócio além da auditoria.
 */

import { Prisma } from '@prisma/client';

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { sqlDaCopia } from './lixeiraCopia.js';
import { levarJunto } from './lixeiraJunto.js';
import { DIAS_NA_LIXEIRA, DIA_MS, tipoDaLixeira } from './lixeiraTipos.js';

/** As tabelas do tipo que este banco já tem: a `recente` sobe no código antes da migração dela. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {readonly import('./lixeiraTipos.js').TabelaDoTipo[]} tabelas */
const asQueExistem = async (tx, tabelas) => {
  const recentes = tabelas.filter((t) => t.recente).map((t) => t.tabela);
  if (!recentes.length) return tabelas;
  const faltam = (/** @type {Array<{ nome: string }>} */ (await tx.$queryRaw`SELECT t.nome FROM unnest(${recentes}::text[]) AS t(nome) WHERE to_regclass(format('public.%I', t.nome)) IS NULL`)).map((l) => l.nome);
  return tabelas.filter((t) => !faltam.includes(t.tabela));
};

/**
 * Guarda na lixeira o registro que ESTA transação vai excluir. Chamar antes de apagar as linhas.
 *
 * @param {any} contexto
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{ entidade: string, id: string, nome?: string|null, empresaId?: string|null, dados?: Record<string, unknown>|null,
 *   copias?: Record<string, string>, ligacoes?: import('./lixeiraCopia.js').Ligacao[] }} p
 *   `nome` e `empresaId`: só quando não saem das colunas da própria linha. `dados`: o que o REFAZER precisa além do
 *   documento que fica no banco. `copias`: chaves de `dados` cujo valor é JSON já escrito pelo banco (texto), para os
 *   números não passarem pelo JavaScript.
 */
export const guardarNaLixeira = async (contexto, tx, { entidade, id, nome = null, empresaId = null, dados = null, copias = {}, ligacoes = [] }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const tipo = tipoDaLixeira(entidade);
  if (!tipo) throw new Error(`entidade fora da lixeira: ${entidade}`);
  const raiz = tipo.tabelas?.[0]?.tabela ?? null;
  let copia = raiz ? sqlDaCopia(await asQueExistem(tx, tipo.tabelas ?? []), auth.clienteId, id) : Prisma.sql`${dados ? JSON.stringify(dados) : null}::jsonb`;
  for (const [chave, texto] of Object.entries(copias)) copia = Prisma.sql`COALESCE(${copia}, '{}'::jsonb) || jsonb_build_object(${chave}::text, ${texto}::jsonb)`;
  const doRegistro = (/** @type {string} */ coluna) => (raiz ? Prisma.sql`NULLIF(btrim(c.d->${raiz}::text->0->>${coluna}::text), '')` : Prisma.sql`NULL::text`);
  const nomes = [Prisma.sql`NULLIF(btrim(${nome}::text), '')`, ...(tipo.nome ?? []).map(doRegistro), Prisma.sql`${tipo.rotulo}::text`];
  const agora = new Date();
  const item = await tx.itemLixeira.create({
    data: {
      cliente_id: auth.clienteId,
      entidade,
      registro_id: id,
      nome: tipo.rotulo,
      modo: tipo.modo,
      excluido_em: agora,
      excluido_por_id: auth.usuarioId,
      expira_em: new Date(agora.getTime() + DIAS_NA_LIXEIRA * DIA_MS),
      ...(ligacoes.length ? { ligacoes: /** @type {any} */ (ligacoes) } : {}),
    },
    select: { id: true },
  });
  // A cópia é feita pelo próprio banco: nenhum número passa pelo JavaScript.
  const copiadas = await tx.$executeRaw`
    UPDATE "ItemLixeira" i SET "dados" = c.d, "nome" = left(COALESCE(${Prisma.join(nomes)}), 255), "empresa_id" = COALESCE(${empresaId}::text, ${doRegistro('empresa_id')})
      FROM (SELECT ${copia} AS d) c
     WHERE i."cliente_id" = ${auth.clienteId} AND i."id" = ${item.id} AND ${raiz ? Prisma.sql`jsonb_array_length(c.d->${raiz}::text) = 1` : Prisma.sql`true`}`;
  if (copiadas !== 1) throw new Error(`nada a guardar na lixeira: ${entidade}`);

  // D-PROD-772: as linhas de lançamentos já excluídos que citam o cadastro vão com ele. A trilha diz quais.
  const junto = await levarJunto(tx, { clienteId: auth.clienteId, itemId: item.id, entidade });
  if (junto) await registrarEvento(contexto, { acao: 'lixeira.levar_junto', entidade: tipo.trilha ?? entidade, entidadeId: id, dadosNovos: { lixeira_id: item.id, ...junto } }, tx);
};
