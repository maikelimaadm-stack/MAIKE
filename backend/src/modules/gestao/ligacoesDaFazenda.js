/**
 * D-PROD-702 — setor, pastos e cocho citados por id de texto (sem FK) num cadastro: têm de existir neste cliente e ser
 * da mesma fazenda do registro. Inexistente ou de outro cliente → 400 `*_inexistente`; de outra fazenda → 400
 * `*_de_outra_fazenda`. O que o registro já cita segue aceito (o app reenvia o cadastro inteiro na edição), e sem fazenda
 * de verdade de um dos lados não há o que comparar (`deOutraFazenda`).
 *
 * O registro criado no aparelho nasce com o id definitivo e a fila envia na ordem em que ele foi feito, então o pasto
 * novo chega antes do cocho que o cita.
 */
import { deOutraFazenda, invalido } from './gestaoComum.js';

/** Texto, nulo ou ausente: outro tipo (um objeto) passaria sem conferência para o banco. @param {unknown} valor @param {string} field */
const exigirIdOuVazio = (valor, field) => {
  if (valor === undefined || valor === null || typeof valor === 'string') return;
  throw invalido(`${field} deve ser texto`, { field, reason: 'type' });
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {{ setorId: unknown, empresaId: unknown, setorAtualId?: unknown }} p
 */
export const exigirSetorDaFazenda = async (tx, clienteId, { setorId, empresaId, setorAtualId }) => {
  exigirIdOuVazio(setorId, 'setor_id');
  if (!setorId || setorId === setorAtualId) return;
  const setor = await tx.setor.findFirst({ where: { cliente_id: clienteId, id: String(setorId) }, select: { empresa_id: true } });
  if (!setor) throw invalido('setor não encontrado neste cliente', { field: 'setor_id', reason: 'setor_inexistente' });
  if (deOutraFazenda(setor.empresa_id, empresaId, clienteId)) throw invalido('o setor é de outra fazenda', { field: 'setor_id', reason: 'setor_de_outra_fazenda' });
};

/**
 * Setor, pasto principal (`campoDoPasto`) e lista de pastos (`area_vinculada_ids`) do cocho e do bebedouro.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {{ dados: Record<string, unknown>, campoDoPasto: 'area_vinculada_id'|'pasto_id', existente?: Record<string, unknown>|null }} p
 *   `dados`: o que vai ser gravado; `existente`: o registro na edição
 */
export const exigirSetorEPastosDaFazenda = async (tx, clienteId, { dados, campoDoPasto, existente = null }) => {
  const empresaId = dados.empresa_id ?? existente?.empresa_id;
  await exigirSetorDaFazenda(tx, clienteId, { setorId: dados.setor_id, empresaId, setorAtualId: existente?.setor_id });

  exigirIdOuVazio(dados[campoDoPasto], campoDoPasto);
  const lista = dados.area_vinculada_ids ?? [];
  if (!Array.isArray(lista)) throw invalido('area_vinculada_ids deve ser uma lista', { field: 'area_vinculada_ids', reason: 'type' });
  for (const id of lista) exigirIdOuVazio(id, 'area_vinculada_ids');

  const jaLigados = new Set([existente?.[campoDoPasto], .../** @type {unknown[]} */ (existente?.area_vinculada_ids ?? [])]);
  const novos = [{ id: dados[campoDoPasto], field: campoDoPasto }, ...lista.map((id) => ({ id, field: 'area_vinculada_ids' }))]
    .filter((p) => p.id && !jaLigados.has(p.id));
  if (!novos.length) return;
  const areas = await tx.areaPastagem.findMany({ where: { cliente_id: clienteId, id: { in: [...new Set(novos.map((p) => String(p.id)))] } }, select: { id: true, empresa_id: true } });
  const fazendaDaArea = new Map(areas.map((a) => [a.id, a.empresa_id]));
  for (const { id, field } of novos) {
    if (!fazendaDaArea.has(String(id))) throw invalido('pasto não encontrado neste cliente', { field, reason: 'area_inexistente' });
    if (deOutraFazenda(fazendaDaArea.get(String(id)), empresaId, clienteId)) throw invalido('o pasto é de outra fazenda', { field, reason: 'area_de_outra_fazenda' });
  }
};

/**
 * O cocho ou depósito citado por outro registro (a tarefa).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {{ pontoId: unknown, empresaId: unknown, pontoAtualId?: unknown }} p
 */
export const exigirPontoSuplementacaoDaFazenda = async (tx, clienteId, { pontoId, empresaId, pontoAtualId }) => {
  const field = 'ponto_suplementacao_id';
  exigirIdOuVazio(pontoId, field);
  if (!pontoId || pontoId === pontoAtualId) return;
  const ponto = await tx.pontoSuplementacao.findFirst({ where: { cliente_id: clienteId, id: String(pontoId) }, select: { empresa_id: true } });
  if (!ponto) throw invalido('cocho não encontrado neste cliente', { field, reason: 'ponto_inexistente' });
  if (deOutraFazenda(ponto.empresa_id, empresaId, clienteId)) throw invalido('o cocho é de outra fazenda', { field, reason: 'ponto_de_outra_fazenda' });
};

/**
 * Depósito de origem do cocho (deste cliente, da mesma fazenda e DEPÓSITO de verdade) e local de estoque do depósito
 * (deste cliente; local não é de uma fazenda só). Como nas outras ligações, o que o registro já cita segue aceito.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {{ dados: Record<string, unknown>, existente?: Record<string, unknown>|null }} p
 */
export const exigirDepositoELocalDoPonto = async (tx, clienteId, { dados, existente = null }) => {
  const { deposito_origem_id: depositoId, local_estoque_id: localId } = dados;
  exigirIdOuVazio(depositoId, 'deposito_origem_id');
  exigirIdOuVazio(localId, 'local_estoque_id');
  if (depositoId && depositoId !== existente?.deposito_origem_id) {
    const field = 'deposito_origem_id';
    const deposito = await tx.pontoSuplementacao.findFirst({ where: { cliente_id: clienteId, id: String(depositoId) }, select: { empresa_id: true, categoria_ponto: true } });
    if (!deposito || String(deposito.categoria_ponto ?? '').toUpperCase() !== 'DEPOSITO') throw invalido('depósito não encontrado neste cliente', { field, reason: 'deposito_inexistente' });
    if (deOutraFazenda(deposito.empresa_id, dados.empresa_id ?? existente?.empresa_id, clienteId)) throw invalido('o depósito é de outra fazenda', { field, reason: 'deposito_de_outra_fazenda' });
  }
  if (localId && localId !== existente?.local_estoque_id) {
    const local = await tx.localEstoque.findFirst({ where: { cliente_id: clienteId, id: String(localId) }, select: { id: true } });
    if (!local) throw invalido('local de estoque não encontrado neste cliente', { field: 'local_estoque_id', reason: 'local_inexistente' });
  }
};

/**
 * O ponto do mapa a que o bebedouro pertence.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {{ dados: Record<string, unknown>, existente?: Record<string, unknown>|null }} p
 */
export const exigirPontoDoMapaDaFazenda = async (tx, clienteId, { dados, existente = null }) => {
  const field = 'ponto_referencia_id';
  const pontoId = dados[field];
  exigirIdOuVazio(pontoId, field);
  if (!pontoId || pontoId === existente?.[field]) return;
  const ponto = await tx.pontoReferencia.findFirst({ where: { cliente_id: clienteId, id: String(pontoId) }, select: { empresa_id: true } });
  if (!ponto) throw invalido('ponto do mapa não encontrado neste cliente', { field, reason: 'ponto_inexistente' });
  if (deOutraFazenda(ponto.empresa_id, dados.empresa_id ?? existente?.empresa_id, clienteId)) throw invalido('o ponto do mapa é de outra fazenda', { field, reason: 'ponto_de_outra_fazenda' });
};
