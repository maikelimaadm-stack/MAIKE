/**
 * D-PROD-615 — máquinas do serviço: o operador é sempre um funcionário do cadastro (o servidor recusa o usuário da
 * sessão como operador) e quem conclui é sempre o usuário logado. Em produção, numa fazenda sem funcionário, a lista do
 * responsável só tinha "Você" e "Adicionar máquina" voltava "o operador não foi encontrado nesta fazenda".
 * Sem rede. Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const http = vi.hoisted(() => ({ chamadas: /** @type {any[]} */ ([]) }));
vi.mock("@/apis/_core/nativeHttpClient.js", async (orig) => ({
  ...(await orig()),
  nativeRequest: vi.fn(async (caminho, opcoes) => {
    http.chamadas.push({ caminho, opcoes });
    return { ok: true };
  }),
}));

const { opcoesDoServico, TelaAdicionarMaquina, TelaConcluirServico } = await import("@/components/lancar-atividade/maquinas-servico");
const { TEXTO_SEM_FUNCIONARIO } = await import("@/components/lancar-atividade/maquinas-servico/regrasDoServico");
const porta = await import("@/apis/tarefas/maquinasServicoNativePort.js");

afterEach(cleanup);

const USUARIO = { id: "u1", nome: "Ana Lima" };

describe("máquinas do serviço — operador é funcionário (D-PROD-615)", () => {
  it("a lista de pessoas traz só os funcionários, sem a pessoa da sessão", () => {
    const op = opcoesDoServico({ funcionarios: [{ id: "f1", nome: "João Souza" }] }, USUARIO);
    expect(op.pessoas).toEqual([{ id: "f1", rotulo: "JOÃO SOUZA", detalhe: "Funcionário" }]);
    expect(op.pessoas.some((p) => p.id.startsWith("usuario:"))).toBe(false);
  });

  it("sem funcionário na fazenda, 'Adicionar máquina' avisa onde cadastrar", () => {
    const op = opcoesDoServico({ maquinas: [{ id: "m1", nome: "Trator" }], funcionarios: [] }, USUARIO);
    render(<TelaAdicionarMaquina sub="Setor · Pasto" op={op} onConfirmar={() => {}} onVoltar={() => {}} />);
    expect(screen.getByText(TEXTO_SEM_FUNCIONARIO)).toBeTruthy();
  });

  it("com funcionário, o aviso não aparece", () => {
    const op = opcoesDoServico({ maquinas: [{ id: "m1", nome: "Trator" }], funcionarios: [{ id: "f1", nome: "João" }] }, USUARIO);
    render(<TelaAdicionarMaquina sub="Setor · Pasto" op={op} onConfirmar={() => {}} onVoltar={() => {}} />);
    expect(screen.queryByText(TEXTO_SEM_FUNCIONARIO)).toBeNull();
  });

  it("concluir: quem concluiu já vem com o usuário logado e funciona sem funcionário", () => {
    const onGravar = vi.fn();
    const op = opcoesDoServico({ funcionarios: [] }, USUARIO);
    render(
      <TelaConcluirServico
        servico={{ total: 10, alvo: 10, pct: 100 }}
        op={op}
        usuario={USUARIO}
        sub="Setor · Pasto"
        hoje="2026-12-17"
        enviando={false}
        erro={null}
        onGravar={onGravar}
        onVoltar={() => {}}
      />
    );
    expect(screen.getAllByText(/ANA LIMA/).length).toBeGreaterThan(0);
  });

  it("concluir: o corpo leva o id do usuário sem o prefixo da tela; vazio não vai", async () => {
    await porta.concluirServico({ servico_id: "s1", area_id: "a1", tipo_atividade_id: "t1", data: "2026-12-17", por_id: "usuario:u1", por_nome: "ana", observacao: "" });
    expect(http.chamadas.at(-1).opcoes.body.por_id).toBe("u1");
    expect("por_id" in porta.corpoDaConclusao({ servico_id: "s1", tipo_atividade_id: "t1", data: "2026-12-17", por_id: "" })).toBe(false);
  });
});
