// @vitest-environment jsdom
/**
 * D-PROD-711 — moedas, números, datas e medidas: a camada única.
 *
 * Dois compromissos. (1) No Brasil em Real nada muda: cada função é comparada com a conta que estava escrita nas telas
 * antes. (2) Uma empresa de outro país vê e digita no formato dela, sem que nenhum valor mude. Dados fictícios.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { LOCALES, MOEDAS, PAISES as PAISES_DO_SERVIDOR, casasDaMoeda } from "../../backend/src/modules/financeiro/financeiroCatalogo.js";
import { contasDaCompra as contasDoServidor } from "../../backend/src/modules/lotes/compraDaEntrada.js";
import RaizDoIdioma from "@/components/app/RaizDoIdioma";
import { getDiasDesde } from "@/services/bebedouroService";
import { numeroBr, numeroNoCampo } from "@/components/lancar-atividade/regrasDaTela";
import { calcularDiasPeriodo } from "@/components/utils/consumoUtils";
import { lerDigitacaoDaData } from "@/components/cadastro/base1/MgDatePicker";
import { parseNumber } from "@/components/utils/pecuariaUtils";
import { lerHectares } from "@/domain/areas/regrasCadastroArea";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { contasDaCompra } from "@/domain/rebanho/compraDaEntrada";
import { diasDeRelogio, formatarDia, formatarInstante } from "@/lib/diaCivil";
import { formatarMoeda, formatarNumero, lerNumeroLocal, paraTextoDeEdicao } from "@/lib/dinheiroDecimal";
import { formatarCustoUnitario, formatarDia as diaDoEstoque, formatarReais } from "@/lib/estoqueConsultaRegras";
import { textoDaQuantidadeDoLote } from "@/lib/estoqueLotesRegras";
import { brParaIso, isoParaBr } from "@/lib/nativo/dataNativaIos";
import { diasAntesDoMes, lerDataDigitada, mascaraDaData, mesEAno, mesesNaTela, modeloDaData, semanaNaTela } from "@/lib/regional/calendario";
import {
  CHAVE_FORMATO,
  FORMATO_PADRAO,
  comSimbolo,
  dataHoraNaTela,
  dataNaTela,
  decimalNoCampo,
  diaNaTela,
  dinheiroNaTela,
  digitadoComVirgula,
  formatoAtual,
  formatoDoPerfil,
  horaNaTela,
  juntarData,
  numeroNaTela,
  reiniciarFormato,
  simboloDaEmpresa,
  soDecimal,
  usarFormatoDaEmpresa,
} from "@/lib/regional/formato";
import { fusosDeOutrosPaises, horaDoFuso } from "@/lib/regional/fusos";
import { ARROBAS, UNIDADES, converterMedida, distanciaNaTela, medidaNaTela, sistemaDeMedidas } from "@/lib/regional/medidas";
import { CASAS_DA_MOEDA, LOCALES_DO_PERFIL, PAISES, sugestaoDoPais } from "@/lib/regional/paises";
import { reiniciarPreferenciasRegionais, salvarPreferenciaRegional, usarPessoaRegional } from "@/lib/regional/preferencias";
import { CATALOGO_PADRAO, ROTULO_LOCALE, ROTULO_PAIS } from "@/services/operacaoFinanceiraService";

/** @param {string} pais */
const empresaDe = (pais) => usarFormatoDaEmpresa({ pais, moeda: PAISES[pais].moeda, locale: PAISES[pais].locale });
/** Espaço comum no lugar do que não quebra linha, para ler o esperado. @param {string} s */
const lido = (s) => s.replace(/[\u00a0\u202f]/g, " ");

beforeEach(() => {
  window.localStorage.clear();
  reiniciarPreferenciasRegionais();
  usarFormatoDaEmpresa(null);
  reiniciarFormato();
});
afterEach(() => {
  cleanup();
  usarFormatoDaEmpresa(null);
});

describe("catálogo", () => {
  it("a tela e o servidor têm os mesmos países, moedas, casas e formatos", () => {
    expect(CASAS_DA_MOEDA).toEqual(MOEDAS);
    expect(Object.keys(PAISES).sort()).toEqual([...PAISES_DO_SERVIDOR].sort());
    expect([...LOCALES_DO_PERFIL].sort()).toEqual([...LOCALES].sort());
    expect(CATALOGO_PADRAO.moedas).toHaveLength(12);
    expect(Object.keys(ROTULO_PAIS).sort()).toEqual([...PAISES_DO_SERVIDOR].sort());
    for (const l of LOCALES) expect(ROTULO_LOCALE[l]).toBeTruthy();
  });

  it("cada país sugere moeda e formato que existem, e tem fusos que o sistema conhece", () => {
    for (const p of Object.values(PAISES)) {
      expect(CASAS_DA_MOEDA).toHaveProperty(p.moeda);
      expect(LOCALES_DO_PERFIL).toContain(p.locale);
      for (const fuso of p.fusos) expect(() => new Intl.DateTimeFormat("en-US", { timeZone: fuso })).not.toThrow();
    }
    expect(sugestaoDoPais("PY")).toEqual({ moeda: "PYG", locale: "es-PY" });
    expect(sugestaoDoPais("XX")).toBeNull();
  });

  it("moedas com 0, 2 e 3 casas", () => {
    expect([casasDaMoeda("PYG"), casasDaMoeda("JPY"), casasDaMoeda("BRL"), casasDaMoeda("KWD")]).toEqual([0, 0, 2, 3]);
  });
});

describe("Brasil em Real: igual a antes", () => {
  const numeros = [0, 1, 12.5, 999.995, 1234.5, 1234567.891, -0.5, -1234.56, 0.00421875];

  it("números e dinheiro", () => {
    for (const n of numeros) {
      expect(numeroNaTela(n)).toBe(n.toLocaleString("pt-BR"));
      expect(numeroNaTela(n, { maximumFractionDigits: 4 })).toBe(n.toLocaleString("pt-BR", { maximumFractionDigits: 4 }));
      expect(dinheiroNaTela(n)).toBe(n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
      expect(dinheiroNaTela(n)).toBe(n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      expect(decimalNoCampo(n)).toBe(String(n).replace(".", ","));
    }
    expect(simboloDaEmpresa()).toBe("R$");
    expect(comSimbolo("12,00")).toBe("R$ 12,00");
    expect(lido(formatarMoeda("1234.5"))).toBe("R$ 1.234,50");
    expect(lido(formatarReais("1234.5678"))).toBe("R$ 1.234,57");
    expect(lido(formatarCustoUnitario("0.0042"))).toBe("R$ 0,0042");
  });

  it("datas e horas", () => {
    const d = new Date(2026, 11, 5, 14, 3, 9);
    expect(dataNaTela(d)).toBe(d.toLocaleDateString("pt-BR"));
    expect(horaNaTela(d, { hour: "2-digit", minute: "2-digit" })).toBe(d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    expect(dataHoraNaTela(d)).toBe(d.toLocaleString("pt-BR"));
    expect(diaNaTela("2026-12-05T03:00:00Z")).toBe("05/12/2026");
    expect(diaDoEstoque("2026-12-05")).toBe("05/12/2026");
    expect(formatarDia("2026-12-05")).toBe("05/12/2026");
    expect(juntarData("05", "12", 2026)).toBe("05/12/2026");
    expect([diaNaTela(""), diaNaTela(null), diaNaTela("ontem")]).toEqual(["", "", ""]);
  });

  it("campo de data, calendário e o seletor do iPhone", () => {
    expect(modeloDaData()).toBe("dd/mm/aaaa");
    expect(["0", "05", "0512", "05122", "05122026", "051220269"].map(mascaraDaData)).toEqual(["0", "05", "05/12", "05/12/2", "05/12/2026", "05/12/2026"]);
    expect(lerDigitacaoDaData("2026-12-05")).toEqual({ texto: "05/12/2026", iso: "2026-12-05" });
    expect(["05/12/26", "5/12/2026", "31/02/2026", "12/2026", "05-12-2026"].map((t) => lerDataDigitada(t))).toEqual(["2026-12-05", "2026-12-05", "", "", ""]);
    expect([brParaIso("05/12/2026"), brParaIso("05/12/26"), isoParaBr("2026-12-05")]).toEqual(["2026-12-05", "", "05/12/2026"]);
    expect(semanaNaTela(["D", "S", "T", "Q", "Q", "S", "S"], "narrow").join("")).toBe("DSTQQSS");
    expect(mesEAno(["janeiro"], 0, 2026)).toBe("janeiro de 2026");
    expect(diasAntesDoMes(new Date(2026, 11, 1))).toBe(2);
  });

  it("números digitados", () => {
    expect(digitadoComVirgula("1.234,56")).toBe("1.234,56");
    expect(["12,5", "12.5", "1.234,56", "1.234", "", "abc"].map(parseDecimalPtBR)).toEqual([12.5, 12.5, 1234.56, 1.234, null, null]);
    expect(["1.5", "1,5", "1.234,5", "1.234.567", "12"].map(textoDaQuantidadeDoLote)).toEqual(["1,5", "1,5", "1234,5", "1234567", "12"]);
    // um filtro de digitação só, nas duas famílias de tela: o primeiro sinal fora do lugar de milhar é o decimal
    expect([soDecimal("1.2,3x"), numeroNoCampo(12.5), numeroBr(1234.5)]).toEqual(["1,23", "12,5", "1.234,5"]);
  });

  it("não guarda nada no aparelho", () => {
    empresaDe("BR");
    expect(window.localStorage.getItem(CHAVE_FORMATO)).toBeNull();
    expect(formatoAtual()).toBe(FORMATO_PADRAO);
  });
});

describe("cenários: uma fazenda em cada país (dados fictícios)", () => {
  /** valor de uma nota, custo por unidade, área, dia, sinal decimal e o texto digitado do mesmo valor */
  const CENARIOS = /** @type {const} */ ([
    ["BR", "R$ 1.234.567,89", "R$ 0,0042", "1.250,75", "05/12/2026", "1.234.567,89"],
    ["PY", "Gs. 1.234.568", "Gs. 0,0042", "1.250,75", "05/12/2026", "1.234.568"],
    ["AR", "$ 1.234.567,89", "$ 0,0042", "1.250,75", "05/12/2026", "1.234.567,89"],
    ["US", "$1,234,567.89", "$0.0042", "1,250.75", "12/05/2026", "1,234,567.89"],
    ["AU", "$1,234,567.89", "$0.0042", "1,250.75", "05/12/2026", "1,234,567.89"],
  ]);

  it.each(CENARIOS)("%s: dinheiro, custo, área e dia", (pais, nota, custo, area, dia) => {
    empresaDe(pais);
    expect(lido(formatarMoeda("1234567.89"))).toBe(nota);
    // o custo por unidade mostra as casas que tem, mesmo onde a moeda não tem centavo
    expect(lido(formatarCustoUnitario("0.0042"))).toBe(custo);
    expect(numeroNaTela(1250.75, { minimumFractionDigits: 2 })).toBe(area);
    expect(diaNaTela("2026-12-05")).toBe(dia);
    expect(formatarDia("2026-12-05")).toBe(dia);
  });

  it.each(CENARIOS)("%s: o que se digita volta ao mesmo valor", (pais, _n, _c, _a, dia, digitado) => {
    empresaDe(pais);
    const casas = formatoAtual().casas;
    const valor = casas ? "1234567.89" : "1234568";
    expect(lerNumeroLocal(digitado, undefined, { casas: 2 })).toEqual({ ok: true, valor });
    expect(lerNumeroLocal(paraTextoDeEdicao(valor), undefined, { casas: 2 }).valor).toBe(valor);
    expect(parseDecimalPtBR(casas ? digitado : "1.234.568,0")).toBe(Number(valor));
    expect(lerDataDigitada(dia)).toBe("2026-12-05");
    expect(mascaraDaData(dia)).toBe(dia);
    // o que sai de um campo entra em outro igual
    for (const n of [0.5, 12.5, 1234.75]) {
      expect(parseDecimalPtBR(decimalNoCampo(n))).toBe(n);
      expect(parseNumber(decimalNoCampo(n))).toBe(n);
      expect(lerHectares(numeroNaTela(n))).toBe(n);
    }
  });

  it("onde o decimal é ponto, a vírgula é milhar; e a vírgula do teclado ainda vale", () => {
    empresaDe("US");
    expect(["1,234.5", "1,234", "12.5", "12,5", "1234", "-1,234.5"].map(digitadoComVirgula)).toEqual(["1234,5", "1234", "12,5", "12,5", "1234", "-1234,5"]);
    expect([soDecimal("1,2.3x"), numeroNoCampo(12.5)]).toEqual(["1.23", "12.5"]);
    expect(["1.5", "1,5", "1,234.5"].map(textoDaQuantidadeDoLote)).toEqual(["1.5", "1.5", "1234.5"]);
  });

  it("as doze moedas: casas certas e o valor cheio de volta", () => {
    for (const [moeda, casas] of Object.entries(CASAS_DA_MOEDA)) {
      const locale = Object.values(PAISES).find((p) => p.moeda === moeda)?.locale ?? "pt-BR";
      usarFormatoDaEmpresa({ pais: "BR", moeda, locale });
      const valor = casas === 0 ? "1500" : casas === 3 ? "1500.125" : "1500.25";
      const texto = formatarMoeda(valor);
      expect(texto.replace(/\D/g, "")).toBe(valor.replace(/\D/g, ""));
      expect(dinheiroNaTela(Number(valor)).replace(/\D/g, "")).toBe(valor.replace(/\D/g, ""));
      expect(lerNumeroLocal(formatarNumero(valor), undefined, { casas: 3 }).valor).toBe(String(Number(valor)));
    }
  });

  it("o financeiro, que diz a moeda do documento, não depende da empresa aberta", () => {
    empresaDe("US");
    expect(lido(formatarMoeda("10", { locale: "pt-BR", moeda: "BRL", casas: 2 }))).toBe("R$ 10,00");
    expect(lido(formatarMoeda("10", { locale: "pt-BR", moeda: "PYG" }))).toMatch(/10$/);
  });

  it("calendário: segunda primeiro na Argentina, domingo nos Estados Unidos; as palavras são do idioma da pessoa", () => {
    empresaDe("AR");
    expect(semanaNaTela(["D", "S", "T", "Q", "Q", "S", "S"], "narrow").join("")).toBe("STQQSSD");
    expect(diasAntesDoMes(new Date(2026, 11, 1))).toBe(1);
    empresaDe("US");
    expect(modeloDaData()).toBe("mm/dd/aaaa");
    usarPessoaRegional("c1:u1");
    salvarPreferenciaRegional("idioma", "en-US");
    expect(modeloDaData()).toBe("mm/dd/yyyy");
    expect(mesesNaTela(["Jan", "Fev"], "short")).toEqual(["Jan", "Feb"]);
    expect(mesesNaTela(["JANEIRO", "FEVEREIRO"])).toEqual(["JANUARY", "FEBRUARY"]);
    expect(mesEAno(["janeiro"], 0, 2026)).toBe("January 2026");
  });
});

describe("quem decide o quê", () => {
  it("trocar o idioma não muda número, dinheiro nem data", () => {
    empresaDe("PY");
    const antes = [formatarMoeda("1500"), numeroNaTela(1234.5), diaNaTela("2026-12-05")];
    usarPessoaRegional("c1:u1");
    salvarPreferenciaRegional("idioma", "en-US");
    expect([formatarMoeda("1500"), numeroNaTela(1234.5), diaNaTela("2026-12-05")]).toEqual(antes);
  });

  it("trocar de empresa troca o formato; empresa sem perfil volta ao Real, sem herdar a anterior", () => {
    empresaDe("AU");
    expect(simboloDaEmpresa()).toBe("$");
    usarFormatoDaEmpresa(null);
    expect(simboloDaEmpresa()).toBe("R$");
    expect(window.localStorage.getItem(CHAVE_FORMATO)).toBeNull();
  });

  it("perfil incompleto ou desconhecido vira o padrão inteiro, nunca metade de cada", () => {
    for (const p of [undefined, {}, { moeda: "XYZ", locale: "en-US" }, { moeda: "USD", locale: "xx-XX" }, { moeda: "USD" }]) expect(formatoDoPerfil(p)).toBe(FORMATO_PADRAO);
  });

  it("sem internet: o aparelho abre no último formato", () => {
    empresaDe("PY");
    expect(JSON.parse(String(window.localStorage.getItem(CHAVE_FORMATO)))).toEqual({ pais: "PY", moeda: "PYG", locale: "es-PY" });
    reiniciarFormato();
    expect(formatoAtual()).toEqual({ pais: "PY", moeda: "PYG", casas: 0, locale: "es-PY" });
    window.localStorage.setItem(CHAVE_FORMATO, "{estragado");
    reiniciarFormato();
    expect(formatoAtual()).toBe(FORMATO_PADRAO);
  });

  it("o relógio de 12 ou 24 horas é da pessoa", () => {
    const d = new Date(2026, 11, 5, 14, 3);
    const hm = /** @type {const} */ ({ hour: "2-digit", minute: "2-digit" });
    usarPessoaRegional("c1:u1");
    expect(horaNaTela(d, hm)).toBe("14:03");
    salvarPreferenciaRegional("relogio", "12");
    expect(horaNaTela(d, hm)).toMatch(/^02:03/);
    expect(dataNaTela(d)).toBe("05/12/2026");
    empresaDe("US");
    expect(horaNaTela(d, hm)).toMatch(/02:03.PM/);
    salvarPreferenciaRegional("relogio", "24");
    expect(horaNaTela(d, hm)).toBe("14:03");
    expect(formatarInstante("2026-12-05T18:03:00Z", undefined, "America/Cuiaba")).toMatch(/14:03/);
  });

  it("a tela se redesenha quando o formato muda, e só então", () => {
    let montagens = 0;
    const Valor = () => {
      montagens += 1;
      return <p data-testid="v">{dinheiroNaTela(1500)}</p>;
    };
    render(<RaizDoIdioma><Valor /></RaizDoIdioma>);
    act(() => empresaDe("BR"));
    expect(montagens).toBe(1);
    act(() => empresaDe("US"));
    expect(screen.getByTestId("v").textContent).toBe("$1,500.00");
  });
});

describe("dias e horário de verão", () => {
  /** Uma data com o relógio de um lugar que muda de horário, sem depender do fuso de quem roda o teste. @param {number} utc @param {number} atraso */
  const noLugar = (utc, atraso) => /** @type {Date} */ (/** @type {unknown} */ ({ getTime: () => utc, getTimezoneOffset: () => atraso }));

  it("1 a 15 de março em Nova York são 14 dias (dividir por 24 h dava 13); 25/10 a 08/11, 14 (dava 15)", () => {
    const comeco = Date.UTC(2026, 2, 1, 5);
    expect(diasDeRelogio(noLugar(comeco, 300), noLugar(Date.UTC(2026, 2, 15, 4), 240))).toBe(14);
    expect(diasDeRelogio(noLugar(Date.UTC(2026, 9, 25, 4), 240), noLugar(Date.UTC(2026, 10, 8, 5), 300))).toBe(14);
  });

  it("onde o horário não muda, a mesma conta de antes", () => {
    expect(calcularDiasPeriodo("2026-03-01", "2026-03-15")).toBe(14);
    expect(calcularDiasPeriodo("2026-03-01", "2026-03-01")).toBe(1);
    expect(calcularDiasPeriodo(new Date(2026, 2, 1, 8), new Date(2026, 2, 3, 9))).toBe(3);
    const ontem = new Date();
    ontem.setDate(ontem.getDate() - 1);
    expect(getDiasDesde(`${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(2, "0")}-${String(ontem.getDate()).padStart(2, "0")}`)).toBe(1);
  });

  it("fusos: hora fixa, meia hora e horário de verão; nenhum repetido", () => {
    expect([horaDoFuso("America/Cuiaba", 2026), horaDoFuso("Australia/Darwin", 2026), horaDoFuso("America/Chicago", 2026)]).toEqual(["UTC−4", "UTC+9:30", "UTC−6 / UTC−5"]);
    const valores = fusosDeOutrosPaises().map((f) => f.value);
    expect(new Set(valores).size).toBe(valores.length);
    expect(valores).toContain("America/Asuncion");
    expect(valores).not.toContain("America/Cuiaba");
  });
});

describe("medidas", () => {
  it("conversões conhecidas, exatas", () => {
    expect(converterMedida(1, "ac", "ha", 8)).toBe("0.40468564");
    expect(converterMedida("450", "kg", "lb", 2)).toBe("992.08");
    expect(converterMedida(1, "gal_us", "L", 9)).toBe("3.785411784");
    expect(converterMedida(1, "gal_imp", "L", 5)).toBe("4.54609");
    expect(converterMedida(1, "mi", "km", 6)).toBe("1.609344");
    expect(converterMedida("1000", "kg_ha", "lb_ac", 2)).toBe("892.18");
    expect([converterMedida(212, "F", "C", 1), converterMedida(-40, "C", "F", 0), converterMedida(37.5, "C", "F", 1)]).toEqual(["100.0", "-40", "99.5"]);
    expect(converterMedida("0.1", "t", "kg", 0)).toBe("100");
  });

  it("ida e volta não perde o que a tela mostra", () => {
    for (const [de, para] of [["ha", "ac"], ["kg", "lb"], ["L", "gal_us"], ["m", "ft"], ["km_h", "mph"], ["C", "F"]]) {
      for (const v of ["0", "0.5", "12.34", "4425.75"]) expect(converterMedida(converterMedida(v, de, para, 8), para, de, 2)).toBe(Number(v).toFixed(2));
    }
  });

  it("não inventa equivalência: litro com quilo, unidade desconhecida e texto são recusados", () => {
    expect(() => converterMedida(1, "L", "kg")).toThrow("unidades_incompativeis");
    expect(() => converterMedida(1, "saca", "kg")).toThrow("unidade_desconhecida");
    expect(() => converterMedida("1,5", "kg", "lb")).toThrow("medida_invalida");
    expect(Object.keys(UNIDADES)).not.toEqual(expect.arrayContaining(["saca"]));
    expect([ARROBAS.BR_PESO_VIVO.kg, ARROBAS.BR_CARCACA.kg]).toEqual([30, 15]);
  });

  it("métrico no Brasil e na Austrália; imperial nos Estados Unidos; a pessoa pode trocar", () => {
    expect(medidaNaTela(1250.5, "ha")).toBe("1.250,50 ha");
    expect([distanciaNaTela(0), distanciaNaTela(999.6), distanciaNaTela(1234.5), distanciaNaTela(1234.5, { soMenor: true })]).toEqual(["0 m", "1.000 m", "1,23 km", "1.235 m"]);
    empresaDe("AU");
    expect(sistemaDeMedidas()).toBe("metrico");
    empresaDe("US");
    expect(medidaNaTela(100, "ha")).toBe("247.11 ac");
    // a régua do mapa
    expect([distanciaNaTela(0), distanciaNaTela(100), distanciaNaTela(1609.344), distanciaNaTela(3218.688, { soMenor: true })]).toEqual(["0 ft", "328 ft", "1 mi", "10,560 ft"]);
    usarPessoaRegional("c1:u1");
    salvarPreferenciaRegional("medidas", "metrico");
    expect(medidaNaTela(100, "ha")).toBe("100.00 ha");
  });
});

describe("compra de gado na moeda da empresa", () => {
  const compra = { cabecas: 3, preco_forma: "por_cabeca", preco_valor: 1000.4567, valor_frete: 10.005 };

  it("o total sai com as casas da moeda, igual na tela e no servidor", () => {
    for (const [pais, casas, total] of /** @type {const} */ ([["BR", 2, 3011.38], ["PY", 0, 3011], ["KW", 3, 3011.375]])) {
      empresaDe(pais);
      expect(contasDaCompra(compra).custo_total).toBe(total);
      expect(contasDoServidor({ ...compra, casas_moeda: casas }).custo_total).toBe(total);
    }
  });
});
