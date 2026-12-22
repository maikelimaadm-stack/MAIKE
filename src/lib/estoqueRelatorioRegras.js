/**
 * D-PROD-386/388 — regras puras do relatório "Estoque atual": números no padrão brasileiro, o cabeçalho da empresa,
 * a porcentagem do resumo e o texto dos filtros. Os números chegam do servidor como texto decimal com ponto ("1234.5000").
 */
import { casasDaEmpresa, dataNaTela, dinheiroNaTela, horaNaTela, numeroNaTela } from "./regional/formato.js";
import { t } from "./i18n/estado.js";

/** @param {unknown} texto */
const numero = (texto) => {
  const n = Number(texto);
  return Number.isFinite(n) ? n : 0;
};

/** Quantidade: até 4 casas, sem zeros à direita ("4.250", "6,5"). @param {unknown} texto */
export const formatarSaldo = (texto) => numeroNaTela(numero(texto), { maximumFractionDigits: 4 });

/** Valor com 2 casas, sem o símbolo ("13.515,00"): o "(R$)" fica no título da coluna. @param {unknown} texto */
export const formatarValor = (texto) => numeroNaTela(numero(texto), { minimumFractionDigits: casasDaEmpresa(), maximumFractionDigits: casasDaEmpresa() });

/** Valor com o símbolo ("R$ 13.515,00"), para subtotal e total. @param {unknown} texto */
export const formatarReais = (texto) => dinheiroNaTela(numero(texto));

/** "1 produto" / "4 produtos". @param {number} n */
export const textoProdutos = (n) => t("inventory.contagemDeProdutos", { one: "{{count}} produto", other: "{{count}} produtos" }, { count: n });

/** "1 categoria" / "5 categorias". @param {number} n */
export const textoCategorias = (n) => t("inventory.contagemDeCategorias", { one: "{{count}} categoria", other: "{{count}} categorias" }, { count: n });

/** Data e hora no fuso do aparelho ("30/11/2026 às 10:42"); sem data válida, vazio. @param {string|null|undefined} iso */
export const formatarDataHora = (iso) => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const dia = dataNaTela(d);
  const hora = horaNaTela(d, { hour: '2-digit', minute: '2-digit' });
  return t("inventory.dataAsHora", "{{dia}} às {{hora}}", { dia, hora });
};

/** Só a data ("30/11/2026"). @param {string|null|undefined} iso */
export const formatarData = (iso) => {
  const d = iso ? new Date(iso) : null;
  return !d || Number.isNaN(d.getTime()) ? '' : dataNaTela(d);
};

/**
 * Cabeçalho da empresa, no desenho do MAKGESTÃO que o proprietário mostrou: o NOME em destaque (maiúsculas), a fazenda
 * (apelido) embaixo, e o endereço com a cidade e a UF ("GLEBA RICARDO FRANCO SN - ZONA RURAL, VILA BELA-MT"). Sem
 * nome, a fazenda vira o destaque; linhas vazias somem.
 * @param {{ nome?: string|null, apelido?: string|null, endereco?: string|null, cidade?: string|null, estado?: string|null } | null | undefined} empresa
 */
export const cabecalhoDaEmpresa = (empresa) => {
  const limpo = (/** @type {unknown} */ v) => String(v ?? '').trim();
  const nome = limpo(empresa?.nome);
  const apelido = limpo(empresa?.apelido);
  const cidadeUf = [limpo(empresa?.cidade), limpo(empresa?.estado)].filter(Boolean).join('-');
  const endereco = [limpo(empresa?.endereco), cidadeUf].filter(Boolean).join(', ');
  const titulo = (nome || apelido || t("inventory.empresa", "Empresa")).toUpperCase();
  const fazenda = nome && apelido && apelido.toUpperCase() !== titulo ? apelido : '';
  return { titulo, fazenda, endereco };
};

/** Parte do total em porcentagem, com uma casa ("48,6%"); total zero → "0,0%". @param {unknown} valor @param {unknown} total */
export const formatarPercentual = (valor, total) => {
  const soma = numero(total);
  const p = soma > 0 ? (numero(valor) / soma) * 100 : 0;
  return `${numeroNaTela(p, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
};

/**
 * Linha "Filtros" da folha (só o que foi filtrado na tabela): depósito, busca e "com e sem saldo". Sem filtro, vazio.
 * @param {{ deposito?: string|null, busca?: string|null, somente_com_saldo?: boolean } | null | undefined} filtros
 */
export const textoDosFiltros = (filtros) =>
  [
    filtros?.deposito ? t("inventory.filtroDeposito", "Depósito: {{deposito}}", { deposito: filtros.deposito }) : '',
    filtros?.busca ? t("inventory.filtroBusca", "Busca: {{busca}}", { busca: filtros.busca }) : '',
    filtros?.somente_com_saldo === false ? t("inventory.comESemSaldo", "Com e sem saldo") : '',
  ].filter(Boolean).join(' · ');
