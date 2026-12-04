import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  FolhaCadastroBase1,
  textoFiltrosImpressaoCadastro,
} from "@/components/cadastro/base1/ImpressaoCadastroBase1";

describe("ImpressaoCadastroBase1", () => {
  const empresa = {
    nome: "Fazenda Kaiman",
    apelido: "Kaiman I",
    endereco: "Rodovia MT-170",
    cidade: "Juína",
    estado: "MT",
  };
  const colunas = [
    { id: "selecao", label: "" },
    { id: "codigo", label: "Cód." },
    { id: "nome", label: "Nome" },
    { id: "ativo", label: "Status" },
    { id: "acoes", label: "Ações" },
  ];
  const getFieldValue = (item, colId) => String(item[colId] ?? "");

  it("renderiza modo lista com cabeçalho da empresa, colunas visíveis e total", () => {
    render(
      <FolhaCadastroBase1
        empresa={empresa}
        titulo="Marcas"
        filtrosTexto={textoFiltrosImpressaoCadastro({ busca: "Nelore", filtersActive: true, modo: "lista" })}
        modo="lista"
        colunas={colunas}
        linhas={[
          { id: "1", codigo: "M1", nome: "Nelore", ativo: "Ativo" },
          { id: "2", codigo: "", nome: "Angus", ativo: "Ativo" },
        ]}
        getFieldValue={getFieldValue}
        geradoEm="2026-12-04T12:00:00.000Z"
      />,
    );

    const folha = screen.getByTestId("relatorio-cadastro-folha");
    expect(folha.textContent).toContain("FAZENDA KAIMAN");
    expect(folha.textContent).toContain("Marcas");
    expect(folha.textContent).toContain("Busca: Nelore · Filtros aplicados na tela");
    expect(folha.textContent).toContain("Nelore");
    expect(folha.textContent).toContain("Angus");
    expect(folha.textContent).toContain("Total de registros");
    expect(folha.textContent).not.toContain("Ações");
  });

  it("renderiza modo registro com ficha Campo / Valor", () => {
    render(
      <FolhaCadastroBase1
        empresa={empresa}
        titulo="Nelore"
        filtrosTexto={textoFiltrosImpressaoCadastro({ codigo: "M1", modo: "registro" })}
        modo="registro"
        colunas={colunas}
        registro={{ id: "1", codigo: "M1", nome: "Nelore", ativo: "Ativo" }}
        getFieldValue={getFieldValue}
        geradoEm="2026-12-04T12:00:00.000Z"
      />,
    );

    const folha = screen.getByTestId("relatorio-cadastro-folha");
    expect(folha.textContent).toContain("Código: M1");
    expect(folha.textContent).toContain("Campo");
    expect(folha.textContent).toContain("Valor");
    expect(folha.textContent).toContain("M1");
  });
});
