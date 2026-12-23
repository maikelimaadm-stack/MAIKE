/** "Criado em"/"Atualizado em" ordenam pela data gravada, não pelo texto (dia antes do mês). */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup } from "@testing-library/react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { GRUPOS_ATIVIDADES_COLUNAS, getGrupoAtividadeFieldValue } from "@/components/grupos-atividades/TabelaGruposAtividades";
import { TIPOS_TAREFA_COLUNAS, getTipoTarefaFieldValue } from "@/components/tipos-tarefa/TabelaTiposTarefa";
import { TIPOS_ATIVIDADE_COLUNAS, getTipoAtividadeFieldValue } from "@/components/tipos-atividade/TabelaTiposAtividade";
import { MODELOS_PROCESSO_COLUNAS, getModeloProcessoFieldValue } from "@/components/modelos-processo/TabelaModelosProcesso";

afterEach(cleanup);

const LINHAS = [
  { id: "novo", updated_date: "2026-12-02T12:00:00Z", created_date: "2026-12-02T12:00:00Z" },
  { id: "velho", updated_date: "2025-01-15T12:00:00Z", created_date: "2025-01-15T12:00:00Z" },
  { id: "sem", updated_date: null, created_date: null },
  { id: "meio", updated_date: "2026-06-20T12:00:00Z", created_date: "2026-06-20T12:00:00Z" },
];

describe("ordenar pela data do registro", () => {
  it.each([
    ["Grupos de atividade", GRUPOS_ATIVIDADES_COLUNAS, getGrupoAtividadeFieldValue],
    ["Tipos de tarefa", TIPOS_TAREFA_COLUNAS, getTipoTarefaFieldValue],
    ["Tipos de atividade", TIPOS_ATIVIDADE_COLUNAS, getTipoAtividadeFieldValue],
    ["Modelos de processo", MODELOS_PROCESSO_COLUNAS, getModeloProcessoFieldValue],
  ])("%s", (_nome, colunas, valor) => {
    localStorage.clear();
    for (const coluna of ["created_date", "updated_date"]) {
      const vista = vi.fn();
      render(<CadastroBase1Grade rows={LINHAS} columns={colunas} storageKey="x" droppableId="x" getFieldValue={valor} defaultSortKey={coluna} onDisplayChange={vista} />);
      expect(vista.mock.calls.at(-1)[0].rows.map((l) => l.id)).toEqual(["velho", "meio", "novo", "sem"]);
      cleanup();
    }
  });
});
