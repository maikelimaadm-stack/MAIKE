/**
 * Regras do cadastro de área — uma só fonte para o formulário manual e para a
 * importação por arquivo (D-PROD-90). O servidor aplica a mesma regra na
 * importação (`backend/src/modules/areas/areaImportacaoService.js`).
 *
 * `tipo_cultura` é o "Tipo de uso" da tela. `tipo_pastagem` guarda a cultura
 * (Pastagem/Agricultura/Reserva/APP) ou, em Infraestrutura, o tipo de
 * infraestrutura — não existe coluna própria para ele.
 *
 * Nada aqui conhece React, rede ou storage.
 */
import { digitadoComVirgula } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

export const TIPOS_USO = Object.freeze(["Pastagem", "Agricultura", "Reserva", "APP", "Infraestrutura"]);
export const APROVEITAMENTO = Object.freeze(["Alta", "Média", "Baixa"]);
export const TIPOS_CULTURAS = Object.freeze([
  "Brachiaria", "Mombaça", "Tanzânia", "Tifton", "Piatã", "Marandu", "Panicum", "Elefante",
  "Milho", "Soja", "Sorgo", "Arroz", "Trigo", "Cevada", "Cana-de-açúcar", "Algodão",
  "Feijão", "Girassol", "Aveia", "Café", "Eucalipto", "Floresta", "Outros",
]);
export const TIPOS_INFRAESTRUTURA = Object.freeze([
  "Curral", "Oficina", "Casa", "Barracão", "Galpão", "Depósito", "Embarcador", "Brete", "Outro",
]);
export const CORES_DISPONIVEIS = Object.freeze([
  { get nome() { return t("maps.branco", "Branco"); }, cor: "#f8f9fa" },
  { get nome() { return t("maps.cinzaClaro", "Cinza claro"); }, cor: "#d8dee2" },
  { get nome() { return t("maps.preto", "Preto"); }, cor: "#2c303e" },
  { get nome() { return t("maps.azulEscuro", "Azul escuro"); }, cor: "#0d67ad" },
  { get nome() { return t("maps.azulCeleste", "Azul celeste"); }, cor: "#61aad9" },
  { get nome() { return t("maps.amarelo", "Amarelo"); }, cor: "#efcb19" },
  { get nome() { return t("maps.verdeClaro", "Verde claro"); }, cor: "#92ca25" },
  { get nome() { return t("maps.laranja", "Laranja"); }, cor: "#f5a01b" },
  { get nome() { return t("maps.roxo", "Roxo"); }, cor: "#966fe1" },
]);
export const MAX_NOME = 255;
export const MAX_SIGLA = 10;

/** Cor neutra das áreas importadas (editável antes de gravar). */
export const COR_PADRAO_IMPORTACAO = "#f8f9fa";

/** Uso que explora a área: exige cultura e área pastejada/arável. */
export const usoExploraArea = (uso) => uso === "Pastagem" || uso === "Agricultura";
/** Uso sem exploração pecuária: cultura opcional, área pastejada pode ser 0. */
export const usoDePreservacao = (uso) => uso === "Reserva" || uso === "APP";

/** Tolerância da comparação pastejada ≤ total (arredondamento a 2 casas). */
const TOLERANCIA_HA = 0.005;

/**
 * Número de hectares digitado em pt-BR ("1.234,56") ou já numérico.
 * Vazio → `null` (não informado); "0" → 0 (informado). Nunca confunde os dois.
 * @param {unknown} valor
 * @returns {number | null | typeof NaN}
 */
export const lerHectares = (valor) => {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : NaN;
  const texto = digitadoComVirgula(String(valor).trim());
  if (texto === "") return null;
  const normal = texto.includes(",") ? texto.replace(/\./g, "").replace(",", ".") : texto;
  const n = Number(normal);
  return Number.isFinite(n) ? n : NaN;
};

/** "1.500" / "12.345.678": só grupos de milhar com ponto, sem vírgula (pt-BR). */
const SO_MILHAR_PT_BR = /^\d{1,3}(\.\d{3})+$/;

/**
 * Hectares digitados num formulário em pt-BR. Igual a {@link lerHectares}, mas
 * "1.500" (ponto separando grupos de 3 dígitos, sem vírgula) é milhar — 1500 ha,
 * não 1,5 ha —, como já leem os demais formulários do produto. "10.5" e "1.5"
 * (ponto decimal do teclado) continuam decimais; "1.234,56" segue como pt-BR.
 *
 * Não muda a leitura da importação por arquivo, que segue em {@link lerHectares}.
 * @param {unknown} valor
 * @returns {number | null | typeof NaN}
 */
export const lerHectaresDigitados = (valor) => {
  if (typeof valor === "string" && SO_MILHAR_PT_BR.test(valor.trim())) {
    return lerHectares(valor.trim().replace(/\./g, ""));
  }
  return lerHectares(valor);
};

/**
 * Pendências de uma área, na ordem da tela. Vazio = pode gravar.
 *
 * @param {{
 *   nome?: string, sigla?: string, setor_id?: string, tipo_cultura?: string, tipo_pastagem?: string,
 *   area_pastejada?: unknown, total_ha?: number | null, cultura_id?: string | null
 * }} campos `total_ha` é a área total geodésica (ou `null` se ainda não há contorno). Com `cultura_id` (D-PROD-216),
 * `tipo_pastagem` é o nome da cultura do cadastro (derivado pelo servidor) e não precisa estar na lista fixa.
 * @returns {{ campo: string, mensagem: string }[]}
 */
export const pendenciasDaArea = (campos) => {
  /** @type {{ campo: string, mensagem: string }[]} */
  const pend = [];
  const uso = String(campos.tipo_cultura ?? "").trim();
  const tipo = String(campos.tipo_pastagem ?? "").trim();

  const nome = String(campos.nome ?? "").replace(/\s+/g, " ").trim();
  if (!nome) pend.push({ campo: "nome", mensagem: t("maps.informeONome", "Informe o nome.") });
  else if (nome.length > MAX_NOME) pend.push({ campo: "nome", mensagem: t("maps.nomeComMaisDeCaracteres", "Nome com mais de {{MAX_NOME}} caracteres.", { MAX_NOME }) });
  if (String(campos.sigla ?? "").trim().length > MAX_SIGLA) {
    pend.push({ campo: "sigla", mensagem: t("maps.siglaComMaisDeCaracteres", "Sigla com mais de {{MAX_SIGLA}} caracteres.", { MAX_SIGLA }) });
  }
  if (!String(campos.setor_id ?? "").trim()) pend.push({ campo: "setor_id", mensagem: t("maps.escolhaOSetor", "Escolha o setor.") });
  if (!uso) {
    pend.push({ campo: "tipo_cultura", mensagem: t("maps.escolhaOTipoDeUso", "Escolha o tipo de uso.") });
    return pend;
  }
  if (!TIPOS_USO.includes(uso)) {
    pend.push({ campo: "tipo_cultura", mensagem: t("maps.tipoDeUsoDesconhecido", "Tipo de uso desconhecido.") });
    return pend;
  }

  if (uso === "Infraestrutura") {
    if (!tipo) pend.push({ campo: "tipo_infraestrutura", mensagem: t("maps.escolhaOTipoDeInfraestrutura", "Escolha o tipo de infraestrutura.") });
    else if (!TIPOS_INFRAESTRUTURA.includes(tipo)) {
      pend.push({ campo: "tipo_infraestrutura", mensagem: t("maps.tipoDeInfraestruturaDesconhecido", "Tipo de infraestrutura desconhecido.") });
    }
    return pend;
  }

  if (usoExploraArea(uso) && !tipo) pend.push({ campo: "tipo_pastagem", mensagem: t("maps.escolhaOTipoDeCultura", "Escolha o tipo de cultura.") });
  if (tipo && !campos.cultura_id && !TIPOS_CULTURAS.includes(tipo)) pend.push({ campo: "tipo_pastagem", mensagem: t("maps.tipoDeCulturaDesconhecido", "Tipo de cultura desconhecido.") });

  const pastejada = lerHectares(campos.area_pastejada);
  if (pastejada === null) {
    pend.push({
      campo: "area_pastejada",
      mensagem: usoDePreservacao(uso)
        ? t("maps.informeAAreaPastejadaOuAravelUse", "Informe a área pastejada ou arável (use 0 se não houver).")
        : t("maps.informeAAreaPastejadaOuAravel", "Informe a área pastejada ou arável."),
    });
  } else if (Number.isNaN(pastejada)) {
    pend.push({ campo: "area_pastejada", mensagem: t("maps.areaPastejadaInvalida", "Área pastejada inválida.") });
  } else if (pastejada < 0) {
    pend.push({ campo: "area_pastejada", mensagem: t("maps.areaPastejadaNaoPodeSerNegativa", "Área pastejada não pode ser negativa.") });
  } else if (typeof campos.total_ha === "number" && pastejada > campos.total_ha + TOLERANCIA_HA) {
    pend.push({ campo: "area_pastejada", mensagem: t("maps.areaPastejadaMaiorQueAAreaTotal", "Área pastejada maior que a área total.") });
  }
  return pend;
};
