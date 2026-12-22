/**
 * D-PROD-679 — o dinheiro dos custos de máquina nas casas da moeda da empresa (o dinar tem três; o guarani, nenhuma).
 * As colunas têm 4 casas; o valor digitado pode ter até as casas da moeda; a resposta mostra ao menos 2 casas e as que
 * o valor tiver (com o Real, sempre 2, como antes).
 */
import { casasDaMoeda } from '../modules/financeiro/financeiroCatalogo.js';
import { Dec } from '../modules/financeiro/decimalFinanceiro.js';

/** Casas da moeda da empresa; sem perfil financeiro, as do Real. @param {any} tx @param {string} clienteId @param {string|null|undefined} empresaId */
export const casasDaMoedaDaEmpresa = async (tx, clienteId, empresaId) => {
  if (!empresaId) return 2;
  const perfil = await tx.perfilFinanceiroEmpresa.findUnique({ where: { cliente_id_empresa_id: { cliente_id: clienteId, empresa_id: empresaId } }, select: { moeda: true } });
  return casasDaMoeda(perfil?.moeda) ?? 2;
};

/** Até 12 dígitos inteiros e até 4 casas: o que cabe na coluna DECIMAL(16,4). */
export const VALOR_ATE_4_CASAS = /^\d{1,12}(\.\d{1,4})?$/;

/** O valor gravado como texto, com ao menos 2 casas e as que ele tiver (até 4). @param {unknown} v */
export const textoDinheiro = (v) => {
  if (v === null || v === undefined) return null;
  const d = new Dec(String(v));
  return d.toFixed(Math.min(4, Math.max(2, d.decimalPlaces())));
};

/**
 * Recusa o valor com mais casas do que a moeda da empresa tem.
 * @param {any} tx @param {string} clienteId @param {string} empresaId
 * @param {Record<string, unknown>} valores campo → valor (vazio não conta)
 * @param {(campo: string, casas: number) => Error} erro
 */
export const exigirCasasDaMoeda = async (tx, clienteId, empresaId, valores, erro) => {
  const informados = Object.entries(valores).filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!informados.length) return;
  const casas = await casasDaMoedaDaEmpresa(tx, clienteId, empresaId);
  for (const [campo, v] of informados) if (new Dec(String(v)).decimalPlaces() > casas) throw erro(campo, casas);
};
