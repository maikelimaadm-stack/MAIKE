/**
 * D-PROD-794 — a leitura única do número que a pessoa digita. Mora em `lib` porque o motor de cadastros também lê os
 * filtros por ela. Módulo puro: sem React e sem alias, para os testes de contrato carregarem direto pelo Node.
 */
import { lerNumeroLocal } from "./dinheiroDecimal.js";

/**
 * O número que a PESSOA digitou, no formato da empresa. É o leitor dos campos de tela.
 *
 * Um ponto que separa grupos de 3 é milhar: `'1.250'` → 1250, `'1.250,50'` → 1250.5. Fora desse lugar, ou começando por
 * zero, é o ponto do teclado do aparelho: `'12.5'` → 12.5, `'0.300'` → 0.3 (DBT-25). Em empresa com ponto decimal vale
 * o espelho (`'1,250'` → 1250; `'1.250'` → 1.25). Vazio, texto ou milhar fora do lugar (`'1.2,3'`) → `null`.
 *
 * NUNCA passe aqui um valor que veio do servidor ou do banco: `'12.500'` gravado é 12,5 e viraria 12500. O campo é
 * preenchido com `decimalNoCampo` e só então lido aqui; valor canônico em texto é `Number(...)`.
 *
 * @param {unknown} valor texto do campo (um número já numérico passa direto)
 * @returns {number|null}
 */
export const lerDigitado = (valor) => {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  const texto = String(valor ?? '').trim();
  const negativo = texto.startsWith('-');
  const lido = lerNumeroLocal(negativo ? texto.slice(1) : texto, undefined, { inteiros: 15, casas: 20 });
  if (!lido.ok) return null;
  return negativo ? -Number(lido.valor) : Number(lido.valor);
};
