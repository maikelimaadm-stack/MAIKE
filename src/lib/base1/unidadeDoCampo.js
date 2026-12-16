/**
 * MODELO BASE1 DO CELULAR — a UNIDADE do campo de número.
 *
 * No campo de número decimal a unidade fica ao lado do valor, separada dele: "0,00 kg", "350,5 kg", "0,00 ha".
 * O nome que traz a unidade no fim, entre parênteses ("Peso médio (kg)"), é desenhado sem ela ("Peso médio") e a
 * unidade vai para o lado do valor. Vale só para unidade de medida curta; o que não é unidade ("(opcional)"), o
 * dinheiro ("(R$)": o valor em dinheiro é só "0,00") e a contagem inteira ("(dias)", "(meses)") ficam no nome.
 *
 * Quem aplica é a linha (`B1Linha`), sozinha: nenhuma tela escreve a unidade duas vezes nem muda o nome do campo.
 */

/** As unidades de medida que saem do nome (a primeira parte; depois dela pode vir "MS" e até dois "/algo"). */
const UNIDADES = ["kg", "g", "mg", "t", "@", "ha", "m²", "m2", "m³", "m3", "m", "cm", "mm", "km", "L", "l", "mL", "ml", "litros", "litro", "h", "%"];

const UNIDADE_NO_FIM = new RegExp(`^(.*\\S)\\s*\\(((?:${UNIDADES.join("|")})(?:\\s?MS)?(?:\\/[A-Za-zÀ-ÿ²³]+){0,2})\\)$`);

/**
 * Separa o nome da unidade: "Peso médio (kg)" → { nome: "Peso médio", unidade: "kg" }. Sem unidade no fim: `null`.
 * @param {unknown} rotulo
 * @returns {{ nome: string, unidade: string } | null}
 */
export function unidadeDoNome(rotulo) {
  if (typeof rotulo !== "string") return null;
  const achado = UNIDADE_NO_FIM.exec(rotulo.trim());
  return achado ? { nome: achado[1], unidade: achado[2] } : null;
}

/**
 * A caixa de digitar é de número DECIMAL? (teclado decimal, ou número com passo quebrado). Número inteiro e texto: não.
 * @param {{ getAttribute: (nome: string) => string | null, type?: string } | null | undefined} caixa
 */
export function ehCaixaDecimal(caixa) {
  if (!caixa) return false;
  const teclado = (caixa.getAttribute("inputmode") || "").toLowerCase();
  if (teclado === "decimal") return true;
  if (teclado === "numeric") return false;
  const passo = caixa.getAttribute("step") || "";
  return (caixa.getAttribute("type") || caixa.type || "").toLowerCase() === "number" && (passo === "any" || passo.includes("."));
}
