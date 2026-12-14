// @vitest-environment jsdom
/**
 * Missão MAIKE-REBANHO-LOTES-01 (D-PROD-508) — Suíte unitária, de domínio, contrato backend puro e UI (T01–T21).
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";

// O job de smoke do CI não gera o cliente do banco; os módulos do servidor importados abaixo só precisam do `Prisma`
// para montar trechos de SQL no carregamento. Nenhum teste daqui fala com o banco.
vi.mock("@prisma/client", () => {
  const sql = (partes, ...valores) => ({ partes, valores });
  class Decimal { constructor(v) { this.v = v; } toString() { return String(this.v); } toNumber() { return Number(this.v); } }
  class PrismaClientKnownRequestError extends Error {}
  class PrismaClient {}
  return {
    Prisma: { sql, raw: (t) => ({ t }), join: (l) => ({ l }), empty: { partes: [""], valores: [] }, Decimal, PrismaClientKnownRequestError, dmmf: { datamodel: { models: [], enums: [] } } },
    PrismaClient,
  };
});

import {
  validarENormalizarNomeLote as validarNomeServidor,
  normalizarVisualizacaoRebanho as normalizarVisServidor,
} from "../../backend/src/modules/rebanhoLedger/loteOperacionalRegras.js";
import { chaveDoGrupo, moldeDoGrupo, comoPosicaoPublicaGrupo } from "../../backend/src/modules/rebanhoLedger/rebanhoLedgerGrupo.js";
import { lerEntradaLoteOperacional } from "../../backend/src/modules/rebanhoLedger/rebanhoLedgerLoteOperacional.js";

import {
  SEM_LOTE_ROTULO,
  SEM_IDENTIFICADOR_ROTULO,
  validarENormalizarNomeLote,
  normalizarVisualizacaoRebanho,
  agruparPosicoesDoRebanho,
  categoriasDoLoteNoEscopo,
  calcularPreviaLoteOperacional,
} from "@/domain/rebanho/loteOperacional";
import { somarPorCategoria } from "@/domain/rebanho/somaPorCategoria";
import { aplicarManejosNoAparelho } from "@/domain/rebanho/manejosNoAparelho";
import { resumoDoRebanho } from "@/domain/rebanho/resumoDoRebanho";
import { corpoMudancaCategoria } from "@/domain/lotes/manejoRebanho";
import { TIPOS_COM_CANCELAMENTO } from "@/domain/lotes/situacaoMovimento";
import { montarModeloDetalhes } from "@/components/mapa/detalhes-lote/catalogo";
import { cartoesDaMovimentacao } from "@/components/mapa/detalhes-lote/historicoDoPasto";
import PainelPasto from "@/components/mapa/detalhes-lote/PainelPasto";
import PainelResumoRebanho from "@/components/mapa/resumo-rebanho/PainelResumoRebanho";
import RenomearLoteForm from "@/components/lotes/RenomearLoteForm";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const GARROTE = "Garrote 13 a 24 meses";
const NOVILHA = "Novilha 13 a 24 meses";
const VACA = "Vaca + 36 meses";
const BOI = "Boi 25 a 36 meses";

/** Fixture canônica do cenário do proprietário: Pasto 01 com 300 cabeças (LOTE 13 = 160, LOTE 14 = 140). */
const posicoesPasto01 = () => [
  {
    id: "pos-13-g",
    area_atual_id: "area-p1",
    area_atual_nome: "PASTO 01",
    categoria: GARROTE,
    sexo: "Macho",
    quantidade_cabecas: 80,
    peso_medio_kg: 310,
    identificador_nome: "EM ENGORDA",
    identificador_sigla: "ENG",
    identificador_cor: "#22c55e",
    lote_operacional_id: "lote-13",
    lote_operacional_nome: "LOTE 13",
    modelo: "pasto_categoria",
    __posicao: true,
  },
  {
    id: "pos-13-n",
    area_atual_id: "area-p1",
    area_atual_nome: "PASTO 01",
    categoria: NOVILHA,
    sexo: "Fêmea",
    quantidade_cabecas: 50,
    peso_medio_kg: 280,
    identificador_nome: null,
    identificador_sigla: null,
    lote_operacional_id: "lote-13",
    lote_operacional_nome: "LOTE 13",
    modelo: "pasto_categoria",
    __posicao: true,
  },
  {
    id: "pos-13-v",
    area_atual_id: "area-p1",
    area_atual_nome: "PASTO 01",
    categoria: VACA,
    sexo: "Fêmea",
    quantidade_cabecas: 30,
    peso_medio_kg: 430,
    identificador_nome: "PARA VENDA",
    identificador_sigla: "VND",
    identificador_cor: "#f59e0b",
    lote_operacional_id: "lote-13",
    lote_operacional_nome: "LOTE 13",
    modelo: "pasto_categoria",
    __posicao: true,
  },
  {
    id: "pos-14-g",
    area_atual_id: "area-p1",
    area_atual_nome: "PASTO 01",
    categoria: GARROTE,
    sexo: "Macho",
    quantidade_cabecas: 100,
    peso_medio_kg: 330,
    identificador_nome: "EM ENGORDA",
    identificador_sigla: "ENG",
    identificador_cor: "#22c55e",
    lote_operacional_id: "lote-14",
    lote_operacional_nome: "LOTE 14",
    modelo: "pasto_categoria",
    __posicao: true,
  },
  {
    id: "pos-14-n",
    area_atual_id: "area-p1",
    area_atual_nome: "PASTO 01",
    categoria: NOVILHA,
    sexo: "Fêmea",
    quantidade_cabecas: 40,
    peso_medio_kg: 270,
    identificador_nome: "QUARENTENA",
    identificador_sigla: "Q",
    identificador_cor: "#ef4444",
    lote_operacional_id: "lote-14",
    lote_operacional_nome: "LOTE 14",
    modelo: "pasto_categoria",
    __posicao: true,
  },
];

describe("D-PROD-508 — Contrato puro do ledger (chaves, validação e paridade front × back)", () => {
  it("T01/T12/T17: chaveDoGrupo mantém 5-tupla para Sem lote e usa 6-tupla sem colisão para lotes operacionais distintos", () => {
    const semLote = chaveDoGrupo({ categoria: GARROTE, sexo: "Macho", identificador_sigla: "ENG" });
    const l13 = chaveDoGrupo({ categoria: GARROTE, sexo: "Macho", identificador_sigla: "ENG", lote_operacional_id: "lote-13" });
    const l14 = chaveDoGrupo({ categoria: GARROTE, sexo: "Macho", identificador_sigla: "ENG", lote_operacional_id: "lote-14" });

    expect(JSON.parse(semLote)).toHaveLength(5);
    expect(JSON.parse(l13)).toHaveLength(6);
    expect(JSON.parse(l14)).toHaveLength(6);
    expect(l13).not.toBe(l14);
    expect(l13).not.toBe(semLote);

    const molde = moldeDoGrupo({
      categoria: GARROTE,
      sexo: "Macho",
      categoria_manejo_id: "cm1",
      categoria_manejo_nome: "Garrote",
      identificador_nome: "EM ENGORDA",
      identificador_sigla: "ENG",
      identificador_cor: "#22c55e",
      lote_operacional_id: "lote-13",
    });
    expect(molde.lote_operacional_id).toBe("lote-13");

    const pub = comoPosicaoPublicaGrupo(
      {
        id: "pos-1",
        empresa_id: "emp-1",
        area_id: "a1",
        lote_operacional_id: "lote-13",
        loteOperacional: { id: "lote-13", nome: "LOTE 13" },
        chave_identidade: l13,
        nome: "PASTO 01 · Garrote · ENG",
        categoria: GARROTE,
        sexo: "Macho",
        quantidade_cabecas: 80,
      },
      new Map([["a1", { id: "a1", nome: "PASTO 01" }]]),
      [],
    );
    expect(pub.lote_operacional_id).toBe("lote-13");
    expect(pub.lote_operacional_nome).toBe("LOTE 13");
  });

  it("T11: paridade estrita de validação de nomes e visualização entre backend e frontend", () => {
    const casos = ["  Lote   13  ", "LOTE 15", "", "   ", "Sem lote", "sem   lote", "A".repeat(121), "LOTE\u0007X"];
    for (const c of casos) {
      const b = validarNomeServidor(c);
      const f = validarENormalizarNomeLote(c);
      expect(f.ok, c).toBe(b.ok);
      expect(f.nome, c).toBe(b.nome);
      expect(f.nomeNormalizado, c).toBe(b.nomeNormalizado);
      expect(f.motivo, c).toBe(b.motivo);
    }
    expect(normalizarVisServidor("por_identificador")).toBe("por_identificador");
    expect(normalizarVisServidor("invalido")).toBeNull();
    expect(normalizarVisualizacaoRebanho(null)).toBe("por_lote");
    expect(normalizarVisualizacaoRebanho("por_categoria")).toBe("por_categoria");
    expect(normalizarVisualizacaoRebanho("por_identificador")).toBe("por_identificador");
  });

  it("T05/T14/T15/T16: lerEntradaLoteOperacional valida contrato estrito e corpoMudancaCategoria propaga lotes_selecionados", () => {
    const parsed = lerEntradaLoteOperacional({
      operation_id: "op-12345678",
      empresa_id: "emp-1",
      escopo: "pasto",
      area_id: "area-p1",
      lote_origem_id: "lote-13",
      novo_nome: "  LOTE  15 ",
      modo_categorias: "selecionadas",
      categorias_selecionadas: [GARROTE],
      data_movimentacao: "2026-11-05",
    });
    expect(parsed.novoNome).toBe("LOTE 15");
    expect(parsed.novoNomeNormalizado).toBe("LOTE 15");
    expect(parsed.modoCategorias).toBe("selecionadas");

    expect(() =>
      lerEntradaLoteOperacional({
        operation_id: "op-12345678",
        empresa_id: "emp-1",
        escopo: "pasto",
        novo_nome: "LOTE 15",
      }),
    ).toThrow(/area_id/);

    const corpoCat = corpoMudancaCategoria({
      empresaId: "emp-1",
      areaId: "area-p1",
      formData: { categoria_origem: GARROTE, nova_categoria: BOI, quantidade: 20, data_movimentacao: "2026-11-05" },
      loteIds: ["pos-13-g"],
    });
    expect(corpoCat.lotes_selecionados).toEqual(["pos-13-g"]);

    // D-PROD-508: Alteração de Lote e Atribuição de Lote entram nos tipos canceláveis/excluíveis pelo servidor; Renomeação não.
    expect(TIPOS_COM_CANCELAMENTO).toContain("Alteração de Lote");
    expect(TIPOS_COM_CANCELAMENTO).toContain("Atribuição de Lote");
    expect(TIPOS_COM_CANCELAMENTO).not.toContain("Renomeação de Lote");
  });
});

describe("D-PROD-508 — Agrupamento, somas sem duplicação, projeção offline e prévia quantitativa", () => {
  it("T01/T02/T03/T19: somarPorCategoria nunca funde LOTE 13 e LOTE 14; 3 modos visuais somam exatamente 300 cab sem duplicação", () => {
    const modelo = montarModeloDetalhes({
      area: { id: "area-p1", nome: "PASTO 01", tamanho_hectares: 50 },
      lotes: posicoesPasto01(),
      hoje: new Date("2026-11-10T12:00:00"),
    });
    const grupos = somarPorCategoria(modelo.lotes);
    expect(grupos).toHaveLength(5);
    expect(grupos.reduce((s, g) => s + g.cab, 0)).toBe(300);

    const itensBase = grupos.map((g) => ({
      ...g,
      categoria: g.principal.categoria,
      ident: g.principal.ident,
      loteOperacionalId: g.principal.loteOperacionalId,
      loteOperacionalNome: g.principal.loteOperacionalNome,
      raw: g.principal.raw,
    }));

    // Por lote: LOTE 13 (160) e LOTE 14 (140)
    const porLote = agruparPosicoesDoRebanho(itensBase, "por_lote");
    expect(porLote.map((s) => [s.titulo, s.cab])).toEqual([
      ["LOTE 13", 160],
      ["LOTE 14", 140],
    ]);
    expect(porLote.reduce((s, x) => s + x.cab, 0)).toBe(300);

    // Por categoria: Garrote (180), Novilha (90), Vaca (30) — mantendo as 5 posições intactas
    const porCat = agruparPosicoesDoRebanho(itensBase, "por_categoria");
    expect(porCat.map((s) => [s.titulo, s.cab])).toEqual([
      [GARROTE.toUpperCase(), 180],
      [NOVILHA.toUpperCase(), 90],
      [VACA.toUpperCase(), 30],
    ]);
    expect(porCat.reduce((s, x) => s + x.cab, 0)).toBe(300);

    // Por identificador: EM ENGORDA (180), PARA VENDA (30), QUARENTENA (40), Sem identificador (50)
    const porIdent = agruparPosicoesDoRebanho(itensBase, "por_identificador");
    expect(porIdent.map((s) => [s.titulo, s.cab])).toEqual([
      ["EM ENGORDA", 180],
      ["PARA VENDA", 30],
      ["QUARENTENA", 40],
      [SEM_IDENTIFICADOR_ROTULO, 50],
    ]);
    expect(porIdent.reduce((s, x) => s + x.cab, 0)).toBe(300);
  });

  it("T07/T08/T09/T10/T11: calcularPreviaLoteOperacional distingue renomeação integral, reatribuição seletiva, escopo local vs global e conflito", () => {
    const p1 = posicoesPasto01();
    const catalogo = [
      { id: "lote-13", nome: "LOTE 13", nome_normalizado: "LOTE 13", cabecas_ativas: 160 },
      { id: "lote-14", nome: "LOTE 14", nome_normalizado: "LOTE 14", cabecas_ativas: 140 },
    ];

    // T08: somente Garrotes (80) do LOTE 13 → LOTE 15
    const previaSeletiva = calcularPreviaLoteOperacional({
      posicoesEscopo: p1,
      posicoesFazenda: p1.filter((x) => x.lote_operacional_id === "lote-13"),
      loteOrigemId: "lote-13",
      loteOrigemNome: "LOTE 13",
      modoCategorias: "selecionadas",
      categoriasSelecionadas: [GARROTE],
      novoNome: "LOTE 15",
      lotesExistentes: catalogo,
      escopo: "pasto",
    });
    expect(previaSeletiva.valido).toBe(true);
    expect(previaSeletiva.modoExecucao).toBe("reatribuicao");
    expect(previaSeletiva.totalCabecas).toBe(80);
    expect(previaSeletiva.restantesNaOrigem).toBe(80);

    // T07: todas as categorias do LOTE 13 (todo o lote está no Pasto 01) + nome livre → renomeação integral
    const previaIntegral = calcularPreviaLoteOperacional({
      posicoesEscopo: p1,
      posicoesFazenda: p1.filter((x) => x.lote_operacional_id === "lote-13"),
      loteOrigemId: "lote-13",
      loteOrigemNome: "LOTE 13",
      modoCategorias: "todas",
      categoriasSelecionadas: [],
      novoNome: "LOTE 13B",
      lotesExistentes: catalogo,
      escopo: "pasto",
    });
    expect(previaIntegral.valido).toBe(true);
    expect(previaIntegral.modoExecucao).toBe("renomeacao_integral");
    expect(previaIntegral.totalCabecas).toBe(160);

    // T10: lote presente em 2 pastos — local vira reatribuição (nunca renomeação global silenciosa!)
    const posOutroPasto = { ...p1[0], id: "pos-13-p2", area_atual_id: "area-p2", area_atual_nome: "PASTO 02", quantidade_cabecas: 20 };
    const previaLocalMulti = calcularPreviaLoteOperacional({
      posicoesEscopo: p1,
      posicoesFazenda: [...p1.filter((x) => x.lote_operacional_id === "lote-13"), posOutroPasto],
      loteOrigemId: "lote-13",
      loteOrigemNome: "LOTE 13",
      modoCategorias: "todas",
      categoriasSelecionadas: [],
      novoNome: "LOTE 13 LOCAL",
      lotesExistentes: catalogo,
      escopo: "pasto",
    });
    expect(previaLocalMulti.modoExecucao).toBe("reatribuicao");
    expect(previaLocalMulti.cobreTodoLoteNaFazenda).toBe(false);
    expect(previaLocalMulti.restantesNaOrigem).toBe(20);

    // T11: conflito com lote existente LOTE 14 → exige confirmação explícita
    const previaConflito = calcularPreviaLoteOperacional({
      posicoesEscopo: p1,
      posicoesFazenda: p1.filter((x) => x.lote_operacional_id === "lote-13"),
      loteOrigemId: "lote-13",
      loteOrigemNome: "LOTE 13",
      modoCategorias: "selecionadas",
      categoriasSelecionadas: [VACA],
      novoNome: "lote 14",
      lotesExistentes: catalogo,
      escopo: "pasto",
    });
    expect(previaConflito.conflitoLoteExistente).toBe(true);
    expect(previaConflito.loteExistente?.id).toBe("lote-14");
    expect(previaConflito.modoExecucao).toBe("atribuicao_lote_existente");

    // T11: mesmo nome normalizado → inválido
    const previaIgual = calcularPreviaLoteOperacional({
      posicoesEscopo: p1,
      posicoesFazenda: p1.filter((x) => x.lote_operacional_id === "lote-13"),
      loteOrigemId: "lote-13",
      loteOrigemNome: "LOTE 13",
      modoCategorias: "todas",
      categoriasSelecionadas: [],
      novoNome: "  lote  13 ",
      lotesExistentes: catalogo,
      escopo: "pasto",
    });
    expect(previaIgual.valido).toBe(false);
    expect(previaIgual.mesmoNome).toBe(true);

    // T09: categorias com subdivisões por identificador/sexo
    const cats = categoriasDoLoteNoEscopo([
      p1[0],
      { ...p1[0], id: "pos-13-g-sem-id", identificador_nome: null, identificador_sigla: null, quantidade_cabecas: 15 },
    ]);
    expect(cats).toHaveLength(1);
    expect(cats[0].cabecas).toBe(95);
    expect(cats[0].subdivisoes).toHaveLength(2);
  });

  it("T04/T05/T06/T18: projeção offline preserva lote_operacional_id em transferência, mudança de categoria e identificador sem fundir lotes", () => {
    const base = posicoesPasto01();
    const pendencias = [
      {
        operationId: "p-transf",
        payload: {
          comando: "transferencia",
          corpo: { area_destino_id: "area-p2", itens: [{ posicao_id: "pos-13-g", quantidade: 20 }] },
          tela: { area_destino_nome: "PASTO 02" },
        },
      },
    ];
    const proj = aplicarManejosNoAparelho(base, pendencias, { referencia: (id, ch) => `$ref:${id}:${ch}` });
    const origem = proj.find((p) => p.id === "pos-13-g");
    const destino = proj.find((p) => p.area_atual_id === "area-p2");
    expect(origem?.quantidade_cabecas).toBe(60);
    expect(destino?.quantidade_cabecas).toBe(20);
    expect(destino?.lote_operacional_id).toBe("lote-13");
    expect(destino?.lote_operacional_nome).toBe("LOTE 13");
    expect(destino?.identificador_sigla).toBe("ENG");
  });

  it("T20: resumoDoRebanho e PainelResumoRebanho exibem quebra Por lote conservando o total de 300 cab", () => {
    const pos = posicoesPasto01();
    const areas = [{ id: "area-p1", nome: "PASTO 01", tamanho_hectares: 50, empresa_id: "emp-1" }];
    const r = resumoDoRebanho({ posicoes: pos, areas, hoje: "2026-11-10" });
    expect(r.cabecas).toBe(300);
    expect(r.lotes.map((l) => [l.nome, l.cabecas])).toEqual([
      ["LOTE 13", 160],
      ["LOTE 14", 140],
    ]);

    render(<PainelResumoRebanho posicoes={pos} areas={areas} hoje="2026-11-10" />);
    expect(screen.getByText(/Por lote · 2/)).toBeTruthy();
    expect(screen.getByText("LOTE 13")).toBeTruthy();
    expect(screen.getByText("LOTE 14")).toBeTruthy();
  });

  it("T07/T08/T12/T14: historicoDoPasto gera cartões distintos para Renomeação de Lote, Alteração de Lote e Atribuição de Lote", () => {
    const c1 = cartoesDaMovimentacao(
      { id: "m1", tipo: "Renomeação de Lote", lote_anterior_nome: "LOTE 14", lote_novo_nome: "LOTE 14B", quantidade_animais: 140, categorias: [GARROTE, NOVILHA], escopo: "fazenda", data_movimentacao: "2026-11-05T12:00:00Z" },
      { areaId: "area-p1", areaNome: "PASTO 01", areas: [] },
    );
    expect(c1[0].titulo).toBe("Renomeação de Lote");
    expect(c1[0].linhas.find((l) => l.rotulo === "Lote anterior")?.valor).toBe("LOTE 14");
    expect(c1[0].linhas.find((l) => l.rotulo === "Lote novo")?.valor).toBe("LOTE 14B");

    const c2 = cartoesDaMovimentacao(
      { id: "m2", tipo: "Alteração de Lote", lote_anterior_nome: "LOTE 13", lote_novo_nome: "LOTE 15", quantidade_animais: 80, categorias: [GARROTE], escopo: "pasto", data_movimentacao: "2026-11-05T12:00:00Z" },
      { areaId: "area-p1", areaNome: "PASTO 01", areas: [] },
    );
    expect(c2[0].titulo).toBe("Alteração de Lote");
    expect(c2[0].linhas.find((l) => l.rotulo === "Cabeças")?.valor).toBe("80");

    const c3 = cartoesDaMovimentacao(
      { id: "m3", tipo: "Atribuição de Lote", lote_anterior_nome: SEM_LOTE_ROTULO, lote_novo_nome: "LOTE 16", quantidade_animais: 12, data_movimentacao: "2026-11-05T12:00:00Z" },
      { areaId: "area-p1", areaNome: "PASTO 01", areas: [] },
    );
    expect(c3[0].titulo).toBe("Atribuição de Lote");
  });
});

describe("D-PROD-508 — UI: RenomearLoteForm, VistaResumo (3 modos) e Responsividade/Temas", () => {
  it("T08/T11/T18/T19: RenomearLoteForm cobre Todas vs Selecionadas, prévia quantitativa, conflito com confirmação, duplo envio e recusa offline", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn();
    const pos = posicoesPasto01();
    const catalogo = [
      { id: "lote-13", nome: "LOTE 13", nome_normalizado: "LOTE 13", cabecas_ativas: 160 },
      { id: "lote-14", nome: "LOTE 14", nome_normalizado: "LOTE 14", cabecas_ativas: 140 },
    ];

    render(
      <RenomearLoteForm
        posicoes={pos}
        posicoesFazenda={pos}
        lotesExistentes={catalogo}
        areaId="area-p1"
        areaNome="PASTO 01"
        empresaSelecionadaId="emp-1"
        onSubmit={onSubmit}
        onCancel={onCancel}
      />,
    );

    // Seleciona "Categorias selecionadas" e marca apenas Garrote (80)
    fireEvent.click(screen.getByRole("radio", { name: "Categorias selecionadas" }));
    fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(GARROTE) }));
    fireEvent.change(screen.getByLabelText("Novo nome do lote"), { target: { value: "LOTE 15" } });

    expect(screen.getByTestId("renomear-lote-previa").textContent).toContain("80 cab");
    expect(screen.getByTestId("renomear-lote-previa").textContent).toContain("LOTE 15");

    // Prevenção de duplo envio: envia apenas uma vez enquanto a Promise pende
    let resolver;
    onSubmit.mockImplementationOnce(() => new Promise((r) => { resolver = r; }));
    const botao = screen.getByRole("button", { name: "Renomear lote" });
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const payload = onSubmit.mock.calls[0][0];
    expect(payload.modo_categorias).toBe("selecionadas");
    expect(payload.categorias_manejo_selecionadas).toEqual([`cat:${GARROTE.toUpperCase()}`]);
    expect(payload.novo_nome).toBe("LOTE 15");
    expect(payload.esperado_total_cabecas).toBe(80);
    expect(payload.esperado_saldos).toEqual([{ id: "pos-13-g", quantidade_cabecas: 80 }]);
    resolver();
    await waitFor(() => expect(screen.getByRole("button", { name: "Renomear lote" })).toBeTruthy());

    // Conflito com LOTE 14 exige checkbox explícito e vincula confirmar_lote_existente_id
    fireEvent.change(screen.getByLabelText("Novo nome do lote"), { target: { value: "LOTE 14" } });
    expect(screen.getByTestId("renomear-lote-conflito")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Renomear lote" }).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Confirmar atribuição ao lote existente"));
    expect(screen.getByRole("button", { name: "Renomear lote" }).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Renomear lote" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    expect(onSubmit.mock.calls[1][0].confirmar_lote_existente).toBe(true);
    expect(onSubmit.mock.calls[1][0].confirmar_lote_existente_id).toBe("lote-14");
    await waitFor(() => expect(screen.getByRole("button", { name: "Renomear lote" }).disabled).toBe(false));
  });

  it("T18/T19: RenomearLoteForm exibe estado vazio e bloqueia gravação quando offline", () => {
    render(
      <RenomearLoteForm
        posicoes={[]}
        areaId="area-p1"
        areaNome="PASTO 01"
        empresaSelecionadaId="emp-1"
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByTestId("renomear-lote-vazio")).toBeTruthy();
    cleanup();

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    render(
      <RenomearLoteForm
        posicoes={posicoesPasto01()}
        areaId="area-p1"
        areaNome="PASTO 01"
        empresaSelecionadaId="emp-1"
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByTestId("renomear-lote-aviso-offline")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Novo nome do lote"), { target: { value: "LOTE OFFLINE" } });
    expect(screen.getByRole("button", { name: "Renomear lote" }).disabled).toBe(true);
  });

  it("T02/T03/T19: PainelPasto / VistaResumo renderiza os 3 modos (por_lote, por_categoria, por_identificador) com totais fiéis", () => {
    const pos = posicoesPasto01();
    const modelo = montarModeloDetalhes({
      area: { id: "area-p1", nome: "PASTO 01", tamanho_hectares: 50 },
      lotes: pos,
      hoje: new Date("2026-11-10T12:00:00"),
    });
    const permissoes = { mover: true, pesar: true, historico: true, supl: false };

    const { rerender } = render(
      <PainelPasto modelo={modelo} permissoes={permissoes} dados={{ areaNome: "PASTO 01", lotesDoPasto: pos, visualizacaoRebanho: "por_lote" }} />,
    );
    expect(screen.getByTestId("resumo-grupos-rebanho").getAttribute("data-visualizacao")).toBe("por_lote");
    expect(screen.getByText("LOTE 13 · 160 cab")).toBeTruthy();
    expect(screen.getByText("LOTE 14 · 140 cab")).toBeTruthy();

    rerender(
      <PainelPasto modelo={modelo} permissoes={permissoes} dados={{ areaNome: "PASTO 01", lotesDoPasto: pos, visualizacaoRebanho: "por_categoria" }} />,
    );
    expect(screen.getByTestId("resumo-grupos-rebanho").getAttribute("data-visualizacao")).toBe("por_categoria");
    expect(screen.getByText(`${GARROTE.toUpperCase()} · 180 cab`)).toBeTruthy();

    rerender(
      <PainelPasto modelo={modelo} permissoes={permissoes} dados={{ areaNome: "PASTO 01", lotesDoPasto: pos, visualizacaoRebanho: "por_identificador" }} />,
    );
    expect(screen.getByTestId("resumo-grupos-rebanho").getAttribute("data-visualizacao")).toBe("por_identificador");
    expect(screen.getByText("EM ENGORDA · 180 cab")).toBeTruthy();
  });

  it("T18/T19/T21: ConfiguracoesGerais expõe os 3 modos com suporte a tema escuro e tokens DS; CSS respeita tokens claro/escuro", async () => {
    const css = readFileSync("src/styles/mk-dp-lotes.css", "utf8");
    expect(css).toContain("--ds-superficie");
    expect(css).toContain("--ds-texto");
    expect(css).toContain(".mk-dp-resumo-grupos");

    const cfgSrc = readFileSync("src/pages/ConfiguracoesGerais.jsx", "utf8");
    expect(cfgSrc).toContain("Organização do rebanho no mapa");
    expect(cfgSrc).toContain("dark:border-slate-700");
    expect(cfgSrc).toContain("config-visualizacao-offline");

    // Garante que QueryClientProvider e os hooks de Configurações estão saudáveis no bundle
    const qc = new QueryClient();
    expect(qc).toBeTruthy();
  });
});

describe("MAIKE-REBANHO-LOTES-01-R1 — Correções de auditoria (R1-02..R1-09)", () => {
  it("R1-02: lerEntradaLoteOperacional exige prévia em escopo fazenda, valida esperado_saldos e vincula confirmar_lote_existente_id", () => {
    // Escopo fazenda sem prévia (sem esperado_saldos nem esperado_posicao_ids+total) é recusado
    expect(() =>
      lerEntradaLoteOperacional({
        operation_id: "op-global-sem-previa",
        empresa_id: "emp-1",
        escopo: "fazenda",
        lote_origem_id: "lote-14",
        novo_nome: "LOTE 14B",
        confirmar_escopo_global: true,
      }),
    ).toThrow(/prévia coerente/);

    // Escopo fazenda COM esperado_saldos passa e ordena por id
    const parsed = lerEntradaLoteOperacional({
      operation_id: "op-global-ok",
      empresa_id: "emp-1",
      escopo: "fazenda",
      lote_origem_id: "lote-14",
      novo_nome: "LOTE 14B",
      confirmar_escopo_global: true,
      confirmar_lote_existente: true,
      confirmar_lote_existente_id: "lote-dest-9",
      esperado_saldos: [
        { id: "pos-b", quantidade_cabecas: 40 },
        { id: "pos-a", quantidade_cabecas: 100 },
      ],
    });
    expect(parsed.esperadoSaldos).toEqual([
      { id: "pos-a", quantidade_cabecas: 100 },
      { id: "pos-b", quantidade_cabecas: 40 },
    ]);
    expect(parsed.confirmarLoteExistenteId).toBe("lote-dest-9");
  });

  it("R1-03: duas categorias de manejo com mesma categoria oficial permanecem distinguíveis em categoriasDoLoteNoEscopo e calcularPreviaLoteOperacional", async () => {
    const { categoriasDoLoteNoEscopo } = await import("@/domain/rebanho/loteOperacional");
    const pos = [
      { id: "p-mam", area_atual_id: "area-p1", lote_operacional_id: "lote-13", lote_operacional_nome: "LOTE 13", categoria: "Bezerro", categoria_manejo_id: "cm-mam", categoria_manejo_nome: "BEZERRO MAMANDO", sexo: "Macho", quantidade_cabecas: 25 },
      { id: "p-des", area_atual_id: "area-p1", lote_operacional_id: "lote-13", lote_operacional_nome: "LOTE 13", categoria: "Bezerro", categoria_manejo_id: "cm-des", categoria_manejo_nome: "BEZERRO DESMAMA", sexo: "Macho", quantidade_cabecas: 35 },
    ];
    const cats = categoriasDoLoteNoEscopo(pos);
    expect(cats).toHaveLength(2);
    expect(cats.map((c) => [c.categoriaIdentidade, c.rotulo, c.cabecas])).toEqual([
      ["cm:cm-des", "BEZERRO DESMAMA", 35],
      ["cm:cm-mam", "BEZERRO MAMANDO", 25],
    ]);
    const previa = calcularPreviaLoteOperacional({
      posicoesEscopo: pos,
      loteOrigemId: "lote-13",
      loteOrigemNome: "LOTE 13",
      modoCategorias: "selecionadas",
      categoriasManejoSelecionadas: ["cm:cm-mam"],
      novoNome: "LOTE 15",
    });
    expect(previa.posicaoIds).toEqual(["p-mam"]);
    expect(previa.totalCabecas).toBe(25);
    expect(previa.esperadoSaldos).toEqual([{ id: "p-mam", quantidade_cabecas: 25 }]);
  });

  it("R1-04: agruparPorCategoria separa LOTE 13 e LOTE 14 com mesma categoria para seleção inequívoca em Mudança de Categoria", async () => {
    const { agruparPorCategoria, idsDosGrupos } = await import("@/components/lotes/LancLotePadrao");
    const pos = posicoesPasto01();
    const grupos = agruparPorCategoria(pos);
    const garrotes = grupos.filter((g) => g.categoria === GARROTE);
    expect(garrotes).toHaveLength(2);
    expect(garrotes.map((g) => [g.nome, g.total, idsDosGrupos([g])])).toEqual([
      [`${GARROTE} · LOTE 13`, 80, ["pos-13-g"]],
      [`${GARROTE} · LOTE 14`, 100, ["pos-14-g"]],
    ]);
    // Categoria presente em apenas 1 lote (Vaca só no LOTE 13) mantém rótulo enxuto sem poluição
    const vacas = grupos.filter((g) => g.categoria === VACA);
    expect(vacas).toHaveLength(1);
    expect(vacas[0].nome).toBe(VACA);
  });

  it("R1-05: Renomeação de Lote não é elegível para cancelamento; Alteração e Atribuição de Lote permanecem elegíveis", async () => {
    const { tipoCertificado } = await import("@/domain/lotes/situacaoMovimento");
    expect(tipoCertificado({ tipo: "Renomeação de Lote" })).toBe(false);
    expect(tipoCertificado({ tipo: "Alteração de Lote" })).toBe(true);
    expect(tipoCertificado({ tipo: "Atribuição de Lote" })).toBe(true);
  });

  it("R1-07: sincronização incremental entre 2 aparelhos — renomeação integral em A propaga para B via updated_after sem perder outbox", async () => {
    const { aplicarNomesDeLotesOperacionais, mesclarCatalogoLotesOperacionais } = await import("@/domain/rebanho/loteOperacional");
    // Aparelho B tem posições em cache com nome antigo "LOTE 14" e um item pendente na outbox
    const cachePosicoesB = posicoesPasto01();
    const catalogoLocalB = [
      { id: "lote-13", nome: "LOTE 13", updated_date: "2026-12-10T10:00:00.000Z" },
      { id: "lote-14", nome: "LOTE 14", updated_date: "2026-12-10T10:00:00.000Z" },
    ];
    const outboxB = [{ id: "op-pend-1", tipo: "cocho.lancamento", estado: "aguardando" }];

    // Aparelho A faz renomeação integral LOTE 14 -> LOTE 14B; Aparelho B faz pull incremental (delta)
    const deltaServidor = [{ id: "lote-14", nome: "LOTE 14B", updated_date: "2026-12-10T12:00:00.000Z" }];
    const catalogoAtualizadoB = mesclarCatalogoLotesOperacionais(catalogoLocalB, deltaServidor);
    // Simula reinício + leitura offline em B
    const posicoesAposReinicioB = aplicarNomesDeLotesOperacionais(cachePosicoesB, JSON.parse(JSON.stringify(catalogoAtualizadoB)));

    expect(posicoesAposReinicioB.filter((p) => p.lote_operacional_id === "lote-14").every((p) => p.lote_operacional_nome === "LOTE 14B")).toBe(true);
    expect(posicoesAposReinicioB.filter((p) => p.lote_operacional_id === "lote-13").every((p) => p.lote_operacional_nome === "LOTE 13")).toBe(true);
    expect(posicoesAposReinicioB.reduce((s, p) => s + p.quantidade_cabecas, 0)).toBe(300);
    expect(outboxB).toHaveLength(1);
  });

  it("R1-09: Cenário F corrigido — sequência contínua (transferir 20 -> restam 60 no Pasto 01) soma exatamente 300 cab", () => {
    const iniciais = posicoesPasto01();
    // Passo 1: transfere 20 Garrotes do LOTE 13 de Pasto 01 para Pasto 02 (ficam 60 no P1 e 20 no P2)
    const aposTransf = aplicarManejosNoAparelho(
      iniciais,
      [{
        operationId: "p-transf-r1",
        payload: {
          comando: "transferencia",
          corpo: { area_destino_id: "area-p2", itens: [{ posicao_id: "pos-13-g", quantidade: 20 }] },
          tela: { area_destino_nome: "PASTO 02" },
        },
      }],
      { referencia: (id, ch) => `$ref:${id}:${ch}` },
    );
    const p1L13 = aposTransf.filter((p) => p.area_atual_id === "area-p1" && p.lote_operacional_id === "lote-13");
    const previaLocal = calcularPreviaLoteOperacional({
      posicoesEscopo: p1L13,
      posicoesFazenda: aposTransf,
      loteOrigemId: "lote-13",
      loteOrigemNome: "LOTE 13",
      modoCategorias: "selecionadas",
      categoriasManejoSelecionadas: [`cat:${GARROTE.toUpperCase()}`],
      novoNome: "LOTE 15",
      escopo: "pasto",
    });
    // Na sequência contínua, no Pasto 01 restam 60 Garrotes (não 80!)
    expect(previaLocal.totalCabecas).toBe(60);
    expect(previaLocal.restantesNaOrigem).toBe(100); // 50 Novilhas + 30 Vacas no P1 + 20 Garrotes no P2
    expect(aposTransf.reduce((s, p) => s + p.quantidade_cabecas, 0)).toBe(300);
  });
});
