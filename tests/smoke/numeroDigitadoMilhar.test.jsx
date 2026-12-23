// @vitest-environment jsdom
/**
 * Número digitado nos campos: o ponto que separa grupos de 3 é milhar ("1.250" = 1250); fora desse lugar é o ponto do
 * teclado ("12.5" = 12,5). Valor gravado nunca passa por essa leitura sem antes ser escrito no formato do campo: abrir e
 * salvar sem mexer não muda número nenhum, no Brasil nem em empresa com ponto decimal.
 */
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EMPRESAS, NAO_SAO_NUMERO, NUMEROS_DIGITADOS, NUMEROS_GRAVADOS } from "../apoio/numerosDigitados";
import { lerDigitado, parseDecimalPtBR } from "@/domain/numeroPtBR";
import { lerNumeroLocal } from "@/lib/dinheiroDecimal";
import { decimalNoCampo, reiniciarFormato, soDecimal, usarFormatoDaEmpresa } from "@/lib/regional/formato";
import { canonicoDigitado, emEstoqueNoCampo } from "@/lib/unidadeLancamentoRegras";
import { lerHectaresDigitados } from "@/domain/areas/regrasCadastroArea";
import { camposAdministrativosAlterados, camposDaCorrecaoDeEntrada, pesoDigitado } from "@/domain/lotes/correcaoEntrada";
import { validarPasso1 } from "@/domain/suplementacao/lancamentoDoisPassos";
import { lerKg, resumoDaBatida, validarFormulacao } from "@/services/formulacaoCadastroService";
import { formularioDoRegistro } from "@/components/formulacoes/FormularioFormulacao";
import { doseDoTexto, linhaDeEnvio, linhasDosPrevistos } from "@/components/processos-area/ProdutosPrevistos";
import { decimalDeEnvio } from "@/apis/tarefas/maquinasServicoNativePort";
import { errosDasConversoes, linhasIniciaisConversao, previaDaConversao } from "@/components/produtos/UnidadesConversaoProduto";
import { conversoesDoFormulario, normalizarProduto } from "@/services/produtoService";
import { montarCsvDeProdutos, parseCsvDeProdutos } from "@/domain/produtos/csvProduto";
import { comValor, formularioDaEntrada, linhaVaziaEntrada, montarCorpoEntrada, paraCampo } from "@/lib/estoqueEntradasRegras";
import { formularioDaSaida } from "@/lib/estoqueSaidasRegras";
import { despesasDaEntrada, validarDespesas } from "@/lib/estoqueDespesasRegras";
import { corpoDaEscolha, textoDaQuantidadeDoLote } from "@/lib/estoqueLotesRegras";
import { normalizarSetor } from "@/services/setorService";
import { SETORES_COLUNAS, getSetorFieldValue } from "@/components/setores/TabelaSetores";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { casaNoFiltroColuna, operadoresParaTipo } from "@/components/cadastro/base1/cadastroColunaFiltroLogic";
import { camposDaManutencao } from "@/apis/tarefas/manutencaoBemNativePort";
import { CampoNumero } from "@/components/lancar-atividade/TelasDosItens";
import EntradaDecimal from "@/components/common/EntradaDecimal";
import FormularioSetor from "@/components/setores/FormularioSetor";
import TelaLancarManutencaoBem from "@/components/manutencao-bem/TelaLancarManutencaoBem";

if (!window.matchMedia) window.matchMedia = /** @type {any} */ ((q) => ({ matches: false, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));

/** @type {Array<'pt-BR'|'en-US'>} */
const LOCALES = ["pt-BR", "en-US"];
const naEmpresa = (/** @type {'pt-BR'|'en-US'} */ locale) => usarFormatoDaEmpresa(EMPRESAS[locale]);

beforeEach(() => {
  window.localStorage.clear();
  usarFormatoDaEmpresa(null);
  reiniciarFormato();
});
afterEach(() => {
  cleanup();
  usarFormatoDaEmpresa(null);
});

describe.each(LOCALES)("a tabela do que se digita (%s)", (locale) => {
  beforeEach(() => naEmpresa(locale));

  it.each(NUMEROS_DIGITADOS[locale])('"%s" = %s em todos os leitores do digitado', (digitado, valor, campo) => {
    expect(lerDigitado(digitado)).toBe(valor);
    expect(lerDigitado(` ${digitado} `)).toBe(valor);
    if (valor !== 0) expect(lerDigitado(`-${digitado}`)).toBe(-valor);
    // os leitores que já existiam dizem o mesmo
    expect(Number(lerNumeroLocal(digitado, undefined, { casas: 4 }).valor)).toBe(valor);
    expect(Number(canonicoDigitado(digitado))).toBe(valor);
    expect(pesoDigitado(digitado)).toBe(valor);
    expect(lerHectaresDigitados(digitado)).toBe(valor);
    if (valor > 0) expect(doseDoTexto(soDecimal(digitado))).toBe(valor);
    // o que o campo entrega à tela não tem milhar: até o leitor antigo e a porta de envio acertam
    expect(soDecimal(digitado)).toBe(campo);
    expect(textoDaQuantidadeDoLote(digitado)).toBe(campo);
    expect(parseDecimalPtBR(campo)).toBe(valor);
    expect(Number(decimalDeEnvio(campo))).toBe(valor);
  });

  it("o que não é número volta vazio, nunca um palpite", () => {
    for (const texto of NAO_SAO_NUMERO[locale]) expect([texto, lerDigitado(texto)]).toEqual([texto, null]);
    expect([null, undefined, Number.NaN, Infinity].map(lerDigitado)).toEqual([null, null, null, null]);
    expect(lerDigitado(12.5)).toBe(12.5);
  });

  it.each(NUMEROS_GRAVADOS)('o gravado "%s" vai para o campo e volta %s', (gravado, valor) => {
    expect(lerDigitado(decimalNoCampo(gravado))).toBe(valor);
    expect(lerDigitado(paraCampo(gravado))).toBe(valor);
    expect(Number(canonicoDigitado(emEstoqueNoCampo(gravado)))).toBe(valor);
    // valor que pode ser canônico continua no leitor antigo, onde o ponto sozinho é decimal (DBT-25)
    expect(parseDecimalPtBR(gravado)).toBe(valor);
  });
});

describe("o campo mostra o que a pessoa digitou e entrega o número sem milhar", () => {
  /** @param {{ Campo: any, inicial?: string, visto: (v: string) => void }} p */
  const Tela = ({ Campo, inicial = "", visto }) => {
    const [v, setV] = useState(inicial);
    visto(v);
    return (<><Campo {...(Campo === CampoNumero ? { rotulo: "Valor" } : {})} valor={v} onMudar={setV} {...(Campo === CampoNumero ? { testId: "campo" } : { "data-testid": "campo" })} /><button type="button" onClick={() => setV("7,5")}>Preencher</button></>);
  };
  it.each([["CampoNumero", CampoNumero], ["EntradaDecimal", EntradaDecimal]])("%s", (_n, Campo) => {
    const visto = vi.fn();
    render(<Tela Campo={Campo} visto={visto} />);
    const campo = /** @type {HTMLInputElement} */ (screen.getByTestId("campo"));
    /** tecla a tecla: o ponto nunca vira vírgula no meio do número */
    let digitado = "";
    for (const tecla of "1.250,50") {
      digitado += tecla;
      fireEvent.change(campo, { target: { value: digitado } });
      expect(campo.value).toBe(digitado);
    }
    expect(visto.mock.calls.at(-1)[0]).toBe("1250,50");
    fireEvent.change(campo, { target: { value: "1.250" } });
    expect([campo.value, visto.mock.calls.at(-1)[0]]).toEqual(["1.250", "1250"]);
    fireEvent.change(campo, { target: { value: "12.5kg" } });
    expect([campo.value, visto.mock.calls.at(-1)[0]]).toEqual(["12.5", "12,5"]);
    // a tela preenche: aparece o valor dela
    fireEvent.click(screen.getByRole("button", { name: "Preencher" }));
    expect(campo.value).toBe("7,5");
    fireEvent.change(campo, { target: { value: "" } });
    expect([campo.value, visto.mock.calls.at(-1)[0]]).toEqual(["", ""]);
  });
});

describe("manutenção de máquina", () => {
  it.each([["1.250", 1250], ["1.250,50", 1250.5], ["12.5", 12.5]])('mão de obra "%s" é gravada como %s', (texto, valor) => {
    const onGravar = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TelaLancarManutencaoBem registro={{ id: "m", tipo: "CORRETIVA", descricao: "X", data: "2027-06-01", data_conclusao: "2027-06-01", situacao: "CONCLUIDA", valor_mao_de_obra: "1250.0000", horas_parada: "1.125", itens: [] }} bem={{ id: "b", nome: "T", medidor_tipo: "HORIMETRO", medidor_unidade: "h" }} planos={[]} produtos={[]} depositos={[]} oficinas={null} hoje="2027-06-30" enviando={false} erro={null} onGravar={onGravar} onVoltar={() => {}} />
      </QueryClientProvider>,
    );
    fireEvent.change(screen.getByTestId("manutencao-mao-de-obra"), { target: { value: texto } });
    fireEvent.click(screen.getByRole("button", { name: /Gravar/ }));
    const corpo = camposDaManutencao(onGravar.mock.calls[0][0]);
    expect(Number(corpo.valor_mao_de_obra)).toBe(valor);
    // o campo em que ninguém mexeu volta como estava gravado
    expect(Number(corpo.horas_parada)).toBe(1.125);
  });
});

describe("compra de gado e correção da entrada", () => {
  it("a correção lê o que está no campo como digitado e o gravado como gravado", () => {
    const lote = { quantidade_entrada: 10, peso_entrada_kg: "320.125", preco_valor: "12.500", valor_frete: 1000, tipo: "Compra" };
    const form = { quantidade_cabecas: "10", peso_medio_kg: "320,125", preco_valor: "12,5", valor_frete: "1000" };
    expect(camposDaCorrecaoDeEntrada(lote, form)).toEqual({});
    expect(camposAdministrativosAlterados(lote, form, form)).toEqual({});
    const mudado = { ...form, preco_valor: "3.200", valor_frete: "1.250,50" };
    expect(camposAdministrativosAlterados(lote, mudado, mudado)).toEqual({ preco_valor: 3200, valor_frete: 1250.5 });
  });
});

describe("cocho", () => {
  it('sobra "1.000" é mil quilos e o descarte também; "12.5" continua doze e meio', () => {
    expect(validarPasso1({ sobraKg: "1.000", destino: "MANTER" })).toMatchObject({ ok: true, campos: { sobra_medida_kg: 1000, sobra_kg: 1000 } });
    expect(validarPasso1({ sobraKg: "2.500", destino: "DESCARTE", quantidadeDestinoKg: "1.250,5", motivoDescarte: "MOLHADO" })).toMatchObject({ ok: true, campos: { sobra_descartada_kg: 1250.5, sobra_kg: 1249.5 } });
    expect(validarPasso1({ sobraKg: "12.5", destino: "MANTER" })).toMatchObject({ campos: { sobra_kg: 12.5 } });
    expect(validarPasso1({ sobraKg: "0.300", destino: "MANTER" })).toMatchObject({ campos: { sobra_kg: 0.3 } });
    expect(validarPasso1({ sobraKg: "-5", destino: "MANTER" })).toMatchObject({ ok: false, campo: "sobraKg", erro: expect.stringMatching(/negativa/) });
  });
});

describe.each(LOCALES)("abrir e salvar sem mexer não muda número (%s)", (locale) => {
  beforeEach(() => naEmpresa(locale));

  it("formulação", () => {
    const pv = { nome: "SAL", tipo: "BATELADA", produto_id: "p", base_consumo: "PV", percentual_pv_padrao: 0.3, consumo_minimo_pv: 0.125, ingredientes: [{ produto_id: "a", quantidade_kg: 12.5 }, { produto_id: "b", quantidade_kg: 1.125 }, { produto_id: "c", quantidade_kg: 1250.5 }], regras: [], ativo: true };
    const a = validarFormulacao(formularioDoRegistro(pv));
    expect(a.erros).toEqual({});
    expect(a.corpo.percentual_pv_padrao).toBe(0.3);
    expect(a.corpo.ingredientes.map((i) => i.quantidade_kg)).toEqual([12.5, 1.125, 1250.5]);
    const g = validarFormulacao(formularioDoRegistro({ ...pv, base_consumo: "G_CAB_DIA", percentual_pv_padrao: null, consumo_objetivo_g_cab_dia: 82.5 }));
    expect(g.corpo.consumo_objetivo_g_cab_dia).toBe(82.5);
    // o número da API, sem passar por texto, não é milhar
    expect(resumoDaBatida(pv.ingredientes).totalKg).toBe(1264.125);
    expect([lerKg(1.125), lerKg(0.125)]).toEqual([1.125, 0.125]);
  });

  it.each([["2.5", 2.5], ["1.125", 1.125], ["1250.5000", 1250.5]])("dose prevista %s", (gravada, valor) => {
    const linha = linhasDosPrevistos([{ produto_id: "x", dose_por_ha: gravada, unidade: "L" }])[0];
    expect(doseDoTexto(linha.dose)).toBe(valor);
    expect(Number(decimalDeEnvio(linhaDeEnvio(linha).dose_por_ha))).toBe(valor);
  });

  it("entrada, saída, despesa e conversão de unidade do estoque", () => {
    const f = formularioDaEntrada({ motivo_id: "m", motivo: "ENTRADA", data_entrada: "2026-12-01", versao: 1, itens: [{ produto_id: "p", local_estoque_id: "d", unidade: "L", unidade_estoque: "L", quantidade: "1.1250", fator_kg: "1", custo_unitario: "3.49900000", valor_total: "3.9400" }] });
    const item = montarCorpoEntrada("e", f, "op").itens[0];
    expect([Number(item.custo_unitario), Number(item.quantidade)]).toEqual([3.499, 1.125]);
    expect(lerDigitado(formularioDaSaida({ motivo_id: "m", itens: [{ produto_id: "p", local_estoque_id: "d", unidade: "KG", unidade_estoque: "KG", quantidade: "1.1250", fator_kg: "1" }] }).itens[0].quantidade)).toBe(1.125);
    const despesas = despesasDaEntrada({ despesas: [{ tipo: "FRETE", valor: "1.1250" }] });
    expect(lerDigitado(despesas[0].valor)).toBe(1.125);
    expect(validarDespesas(despesas)).toEqual({});
    const [conversao] = linhasIniciaisConversao({ unidades_conversao: [{ id: "c", sigla: "TON", operacao: "MULTIPLICA", fator: "1.125" }] });
    expect(conversoesDoFormulario([conversao]).unidades_conversao[0].fator).toBe(1.125);
  });

  it("o custo calculado pelo total volta no formato do campo (1000 unidades por 3499)", () => {
    let l = { ...linhaVaziaEntrada(), quantidade: "1000" };
    l = comValor(l, "total", "3499");
    expect(lerDigitado(l.custo)).toBe(3.499);
    expect(comValor(l, "quantidade", "2000").total).toBe("3499");
  });

  it("planilha de produtos: o que sai volta igual", () => {
    const produtos = [1500, 1.5, 1.125, 0.3, 12500.25, 0].map((n, i) => ({ nome_produto: `P${i}`, unidade_medida: "KG", estoque_minimo: n, preco_custo: n, preco_venda: 12.5 }));
    const { validos, erros } = parseCsvDeProdutos(montarCsvDeProdutos(produtos), { empresaId: "e" });
    expect(erros).toEqual([]);
    expect(validos.map((p) => [p.estoque_minimo, p.preco_custo, p.preco_venda])).toEqual(produtos.map((p) => [p.estoque_minimo, p.preco_custo, p.preco_venda]));
  });
});

describe("cadastro de produtos", () => {
  it('conversão "1 TON = 1.000 KG": a prévia e o que é gravado dizem mil', () => {
    const linha = { sigla: "TON", operacao: "MULTIPLICA", fator: "1.000", uso_compra: true, uso_venda: true };
    expect(previaDaConversao(linha, "KG")).toBe("1 TON = 1.000 KG");
    expect(errosDasConversoes([linha], "KG")).toEqual({});
    expect(conversoesDoFormulario([linha]).unidades_conversao[0].fator).toBe(1000);
    expect(conversoesDoFormulario([{ ...linha, fator: "0.001" }]).unidades_conversao[0].fator).toBe(0.001);
  });
  it("quantidade padrão por implemento e a coluna Mínimo da planilha", () => {
    expect(normalizarProduto({ quantidade_padrao: "1.500", quantidade_padrao_unidade: "L", quantidade_padrao_alterada: true })).toMatchObject({ quantidade_padrao: "1500", quantidade_padrao_unidade: "L" });
    expect(normalizarProduto({ quantidade_padrao: "12.5", quantidade_padrao_alterada: true }).quantidade_padrao).toBe("12.5");
    const planilha = "Nome;Código;Cód Barras;Categoria;Descrição;UN;Custo;Venda;Estoque;Mínimo;Obs\nMILHO;;;;;KG;1.250,50;12.5;0;1.500;";
    expect(parseCsvDeProdutos(planilha, { empresaId: "e" }).validos[0]).toMatchObject({ preco_custo: 1250.5, preco_venda: 12.5, estoque_minimo: 1500 });
  });
});

describe("lotes do estoque", () => {
  it('quantidade do lote "1.250" sai como 1250', () => {
    expect(corpoDaEscolha([{ id: "l", quantidade: textoDaQuantidadeDoLote("1.250") }])).toEqual([{ estoque_lote_nota_id: "l", quantidade: "1250" }]);
  });
});

describe("setores", () => {
  const setor = { nome: "RETIRO", sigla: "R", tipo: "Próprio", endereco: "X", cidade: "Y", estado: "MT" };
  const abrir = (/** @type {Record<string, any>} */ extra = {}) => {
    const onSubmit = vi.fn();
    render(<FormularioSetor initialData={{ ...setor, ...extra }} onSubmit={onSubmit} onCancel={() => {}} />);
    const [area, capacidade] = [screen.getByPlaceholderText("0,00"), screen.getByPlaceholderText("0")];
    return { onSubmit, area, capacidade, salvar: () => fireEvent.submit(screen.getByTestId("b1-form-setor")) };
  };
  it('capacidade "1.500" grava 1500 e área "1.500" grava 1500 ha', () => {
    const { onSubmit, area, capacidade, salvar } = abrir();
    fireEvent.change(area, { target: { value: "1.500" } });
    fireEvent.change(capacidade, { target: { value: "1.500" } });
    salvar();
    expect(normalizarSetor(onSubmit.mock.calls[0][0])).toMatchObject({ area_total: 1500, capacidade_animais: 1500 });
    expect(normalizarSetor({ nome: "x", area_total: "12.5", capacidade_animais: "" })).toMatchObject({ area_total: 12.5, capacidade_animais: null });
  });
  it.each(LOCALES)("área gravada com 3 casas abre e volta igual (%s)", (locale) => {
    naEmpresa(locale);
    const { onSubmit, area, salvar } = abrir({ area_total: 12.125, capacidade_animais: 1500 });
    expect(/** @type {HTMLInputElement} */ (area).value).toBe(locale === "pt-BR" ? "12,125" : "12.125");
    salvar();
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ area_total: 12.125, capacidade_animais: 1500 });
  });
  it("número ilegível fica vermelho em vez de virar vazio", () => {
    const { onSubmit, area, salvar } = abrir();
    fireEvent.change(area, { target: { value: "1.2,3" } });
    salvar();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText("Número inválido")).toBeTruthy();
  });
  it("ordena Área e Capacidade como número e oferece a comparação no filtro", () => {
    for (const coluna of ["area_total", "capacidade_animais"]) {
      const vista = vi.fn();
      render(<CadastroBase1Grade rows={[1234, 999, 12.5, 250].map((n) => ({ id: String(n), nome: String(n), area_total: n, capacidade_animais: n }))} columns={SETORES_COLUNAS} storageKey={`x-${coluna}`} droppableId="x" getFieldValue={getSetorFieldValue} defaultSortKey={coluna} referenceHeaders onDisplayChange={vista} />);
      expect(vista.mock.calls.at(-1)[0].rows.map((/** @type {any} */ r) => r[coluna])).toEqual([12.5, 250, 999, 1234]);
      cleanup();
      expect(SETORES_COLUNAS.find((c) => c.id === coluna)?.filterKind).toBe("num");
    }
    expect(operadoresParaTipo("num").map(([id]) => id)).toContain("mai");
    const maiorQue = (/** @type {string} */ v1) => (/** @type {string} */ valor) => casaNoFiltroColuna(/** @type {any} */ ({ op: "mai", v1, v2: "", valores: null }), "num", valor);
    expect(["250", "999", "1.234"].filter(maiorQue("1.000"))).toEqual(["1.234"]);
    expect(["12", "13", "100"].filter(maiorQue("12.5"))).toEqual(["13", "100"]);
  });
});
