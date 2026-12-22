// @vitest-environment jsdom
/**
 * D-PROD-398 (Fatia 3, Frente B) — a tela da tarefa com as ações, os comentários e o áudio.
 *
 *  TT-01 barra de ações por estado: botão grande (Iniciar / Concluir / Retomar / Reabrir), Pausar ao lado e
 *        "Cancelar tarefa" discreto; o "Registrar evento" antigo saiu (nada de `status` no PATCH)
 *  TT-02 um toque no Iniciar: "Feito" com internet; sem internet "Salvo no aparelho…" e a tela já muda
 *  TT-03 Concluir pede "O que foi feito?" (obrigatório); Pausar aceita sem motivo; Cancelar pede motivo
 *  TT-04 recusa do servidor: a mensagem dele aparece e a janela fica aberta
 *  TT-05 quem não é responsável nem gerencia: sem botões de ação, sem Editar/Excluir, sem escrever comentário
 *  TT-06 tempo trabalhado, responsáveis, prazo com hora e selo ATRASADA
 *  TT-07 comentários: autor, quando, texto, foto, áudio, "Aguardando envio"; enviar texto; excluir anexo
 *  TT-08 histórico: "Por: Fulano" e as ações na fila com "Aguardando envio"
 *  TT-09 gravador de áudio: grava, para, para sozinho em 180 s, erro sem permissão e sem suporte
 *  TT-10 comentário com áudio gravado
 *  TT-11 manifesto do Android com o microfone
 * As regras, as permissões e a API das ações são de outra frente: aqui são dublês no contrato combinado.
 * Dados sintéticos.
 */
import React from "react";
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError, API_ERROR_CODES } from "@/apis/_core/ApiError";

const estado = vi.hoisted(() => ({
  acesso: /** @type {any} */ ({ usuarioId: "u-joao", nomeUsuario: "João", gerencia: false, podeCriar: false, podeExcluir: false }),
  atrasada: false,
}));
const api = vi.hoisted(() => ({
  executarAcaoTarefa: vi.fn(),
  listarComentariosTarefa: vi.fn(),
  comentarTarefa: vi.fn(),
  excluirAnexoTarefa: vi.fn(),
  acoesAguardandoDaTarefa: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
const atualizarTarefa = vi.hoisted(() => vi.fn());
const getMapaCachedData = vi.hoisted(() => vi.fn());
const refreshMapaCacheEntry = vi.hoisted(() => vi.fn());
const confirmarExclusao = vi.hoisted(() => vi.fn(async () => true));

// Dublê das regras no contrato da Frente A (src/lib/tarefas/regrasDaTarefa.js).
vi.mock("@/lib/tarefas/regrasDaTarefa", () => {
  const ACOES = { Pendente: ["iniciar", "cancelar"], "Em Andamento": ["pausar", "concluir", "cancelar"], Pausada: ["retomar", "concluir", "cancelar"], Concluída: ["reabrir"], Cancelada: [] };
  const ROTULOS = { iniciar: "Iniciar", pausar: "Pausar", retomar: "Retomar", concluir: "Concluir", reabrir: "Reabrir", cancelar: "Cancelar" };
  const EXIGE = { pausar: { campo: "motivo", obrigatorio: false }, concluir: { campo: "observacao", obrigatorio: true }, reabrir: { campo: "motivo", obrigatorio: true }, cancelar: { campo: "motivo", obrigatorio: true } };
  const normalizarStatus = (s) => {
    const t = String(s ?? "").trim().toLowerCase().replace(/_/g, " ");
    return { pendente: "Pendente", "em andamento": "Em Andamento", pausada: "Pausada", "concluída": "Concluída", concluida: "Concluída", cancelada: "Cancelada" }[t] ?? s;
  };
  return {
    STATUS_TAREFA: { PENDENTE: "Pendente", EM_ANDAMENTO: "Em Andamento", PAUSADA: "Pausada", CONCLUIDA: "Concluída", CANCELADA: "Cancelada" },
    ACOES_TAREFA: ["iniciar", "pausar", "retomar", "concluir", "reabrir", "cancelar"],
    normalizarStatus,
    acoesPossiveis: (s) => [...(ACOES[normalizarStatus(s)] ?? [])],
    rotuloDaAcao: (a) => ROTULOS[a] ?? "",
    exigenciaDaAcao: (a) => EXIGE[a] ?? { campo: null, obrigatorio: false },
    tempoTrabalhadoSegundos: (t, agora) => Number(t?.trabalhado_segundos ?? 0) + (t?.em_andamento_desde ? Math.max(0, Math.floor((agora - Date.parse(t.em_andamento_desde)) / 1000)) : 0),
    formatarDuracao: (s) => {
      const min = Math.floor(s / 60);
      if (min < 1) return "menos de 1 min";
      return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`;
    },
    estaAtrasada: () => estado.atrasada,
    textoDoPrazo: () => "",
    aplicarAcaoLocal: (t) => t,
  };
});
// Dublê das permissões no contrato da Frente A (src/lib/tarefas/permissoesDaTarefa.js).
vi.mock("@/lib/tarefas/permissoesDaTarefa", () => ({
  useAcessoATarefas: () => estado.acesso,
  ehMinhaTarefa: (t, id) => Boolean(id) && ((t?.responsaveis ?? []).some((r) => r.usuario_id === id) || t?.responsavel_id === id),
  podeAgirNaTarefa: (t, a) => Boolean(a?.gerencia) || (Boolean(a?.usuarioId) && ((t?.responsaveis ?? []).some((r) => r.usuario_id === a.usuarioId) || t?.responsavel_id === a.usuarioId)),
}));
vi.mock("@/services/tarefasAcoesService", () => ({
  executarAcaoTarefa: (...a) => api.executarAcaoTarefa(...a),
  listarComentariosTarefa: (...a) => api.listarComentariosTarefa(...a),
  comentarTarefa: (...a) => api.comentarTarefa(...a),
  excluirAnexoTarefa: (...a) => api.excluirAnexoTarefa(...a),
  acoesAguardandoDaTarefa: (...a) => api.acoesAguardandoDaTarefa(...a),
  // Como a API das tarefas entrega a recusa: a mensagem do servidor em `cause.message`.
  mensagemDoErroDaTarefa: (erro) => (typeof erro?.cause?.message === "string" ? erro.cause.message.charAt(0).toUpperCase() + erro.cause.message.slice(1) : ""),
}));
vi.mock("@/services/tarefasMapaService", () => ({
  atualizarTarefa: (...a) => atualizarTarefa(...a),
  excluirTarefa: vi.fn(async () => undefined),
  enviarAnexo: vi.fn(),
  excluirHistorico: vi.fn(),
  listarTodosGrupos: vi.fn(async () => []),
  listarTodosTipos: vi.fn(async () => []),
  listarUsuarios: vi.fn(async () => []),
  listarPermissoes: vi.fn(async () => []),
}));
vi.mock("@/services/mapaCacheService", () => ({
  getMapaCachedData: (...a) => getMapaCachedData(...a),
  refreshMapaCacheEntry: (...a) => refreshMapaCacheEntry(...a),
  updateMapaCachedData: vi.fn(),
}));
vi.mock("@/lib/maikeConfirmar", async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  confirmarExclusao: (...a) => confirmarExclusao(...a),
}));
vi.mock("@/lib/imagens/reduzirFoto", () => ({ reduzirFoto: async (f) => f }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/mapa/FormularioTarefaMapa", async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return { ...real, default: () => <div data-testid="formulario-tarefa" /> };
});

const { LancLoteDialogo } = await import("@/components/lotes/LancamentoLoteUi");
const { default: DetalhesTarefaMapa } = await import("@/components/mapa/DetalhesTarefaMapa");
const { default: HistoricoTarefaPanel, eventosAguardando, situacaoNaFila } = await import("@/components/mapa/HistoricoTarefaPanel");
const gravadorMod = await import("@/hooks/useGravadorDeAudio");
const useGravadorDeAudio = gravadorMod.default;

/** Largura da tela para os `matchMedia`. */
const largura = (w) => {
  window.matchMedia = /** @type {any} */ ((q) => {
    const min = /min-width:\s*(\d+)px/.exec(q);
    const max = /max-width:\s*(\d+)px/.exec(q);
    const matches = (!min || w >= Number(min[1])) && (!max || w <= Number(max[1]));
    return { matches, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
};
const original = window.matchMedia;
const online = (v) => Object.defineProperty(window.navigator, "onLine", { value: v, configurable: true });

const TAREFA = Object.freeze({
  id: "t1",
  empresa_id: "emp-1",
  titulo: "Consertar cerca",
  tipo: "Manutenção",
  status: "Pendente",
  prioridade: "Alta",
  area_nome: "Pasto 04",
  responsavel: "João",
  responsavel_id: "u-joao",
  responsaveis: [
    { usuario_id: "u-joao", nome: "João" },
    { usuario_id: "u-ana", nome: "Ana" },
  ],
  data_pedido: "2026-11-10",
  data_prevista: "2026-11-18",
  hora_prevista: null,
  data_inicio: null,
  trabalhado_segundos: 0,
  em_andamento_desde: null,
  descricao: "Três lances arrebentados.",
  updated_date: "2026-11-15T10:00:00.000Z",
});
const EM_ANDAMENTO = Object.freeze({ ...TAREFA, status: "Em Andamento", data_inicio: "2026-11-12T12:00:00.000Z", trabalhado_segundos: 3600 });

const EVENTOS = [
  { id: "ht-1", tarefa_id: "t1", evento: "Criação", descricao: "Tarefa criada.", data_evento: "2026-11-10T12:00:00.000Z", autor_nome: "Maike" },
  { id: "ht-2", tarefa_id: "t1", evento: "Início", descricao: "Começou.", data_evento: "2026-11-12T12:00:00.000Z", autor_nome: "Ana" },
];

let qc;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  online(true);
  largura(1280);
  estado.acesso = { usuarioId: "u-joao", nomeUsuario: "João", gerencia: false, podeCriar: false, podeExcluir: false };
  estado.atrasada = false;
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(toast).forEach((f) => f.mockReset());
  api.listarComentariosTarefa.mockResolvedValue([]);
  api.acoesAguardandoDaTarefa.mockResolvedValue([]);
  getMapaCachedData.mockResolvedValue([]);
  refreshMapaCacheEntry.mockResolvedValue(EVENTOS);
  confirmarExclusao.mockClear();
});
afterEach(() => {
  cleanup();
  window.matchMedia = original;
  online(true);
  vi.useRealTimers();
});

const montar = (props = {}) =>
  render(
    <QueryClientProvider client={qc}>
      <LancLoteDialogo open onOpenChange={() => {}} titulo="Detalhes da tarefa" largo somenteLeitura popupDesde="tablet">
        <DetalhesTarefaMapa tarefa={TAREFA} hoje="2026-11-15" {...props} />
      </LancLoteDialogo>
    </QueryClientProvider>,
  );
const barra = () => screen.queryByRole("group", { name: "Andamento da tarefa" });
const esperarEventos = () => screen.findByRole("list", { name: "Últimos eventos da tarefa" });
const chipStatus = () => document.querySelector(".mk-dp-cartao .mk-dp-chip")?.textContent;
const valorDaCelula = (rotulo) => {
  const dt = [...document.querySelectorAll(".mk-dp-cel__rot")].find((d) => d.textContent === rotulo);
  return dt ? /** @type {HTMLElement} */ (dt.nextElementSibling) : null;
};
/** A janela da ação (o "Detalhes da tarefa" também é um diálogo). */
const janela = (nome) => screen.findByRole("dialog", { name: nome });

describe("TT-01 barra de ações por estado", () => {
  it("Pendente: Iniciar grande e 'Cancelar tarefa' discreto; sem o 'Registrar evento' antigo", async () => {
    montar();
    await esperarEventos();
    const g = /** @type {HTMLElement} */ (barra());
    expect(within(g).getAllByRole("button").map((b) => b.textContent)).toEqual(["Iniciar", "Cancelar tarefa"]);
    expect(g.hasAttribute("data-permissao-explicita")).toBe(true);
    expect(screen.queryByRole("button", { name: "Registrar evento" })).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Registrar evento" })).toBeNull();
  });

  it("Em andamento: Concluir grande, Pausar ao lado; Pausada: Retomar e Concluir; Concluída: só Reabrir; Cancelada: nada", async () => {
    const casos = [
      [EM_ANDAMENTO, ["Concluir", "Pausar", "Cancelar tarefa"]],
      [{ ...EM_ANDAMENTO, status: "Pausada" }, ["Retomar", "Concluir", "Cancelar tarefa"]],
      [{ ...EM_ANDAMENTO, status: "Concluída" }, ["Reabrir"]],
      // grafia antiga também vale
      [{ ...EM_ANDAMENTO, status: "em_andamento" }, ["Concluir", "Pausar", "Cancelar tarefa"]],
    ];
    for (const [tarefa, botoes] of casos) {
      const r = montar({ tarefa });
      await esperarEventos();
      expect(within(/** @type {HTMLElement} */ (barra())).getAllByRole("button").map((b) => b.textContent)).toEqual(botoes);
      r.unmount();
    }
    montar({ tarefa: { ...EM_ANDAMENTO, status: "Cancelada" } });
    await esperarEventos();
    expect(barra()).toBeNull();
  });
});

describe("TT-02 um toque no Iniciar", () => {
  it("com internet: manda a ação, avisa 'Feito' e a tela muda para Em Andamento", async () => {
    const onSaved = vi.fn();
    api.executarAcaoTarefa.mockImplementation(async (t) => ({ estado: "enviado", tarefa: { ...t, status: "Em Andamento", data_inicio: "2026-11-15T12:00:00.000Z" } }));
    // Etapa 1c do SQLite (achado 2.3): o mapa relê só as tarefas e o histórico delas, não todas as camadas.
    const doMapa = [];
    const ouvirMapa = (/** @type {any} */ e) => doMapa.push(e.detail);
    window.addEventListener("atualizar-mapa", ouvirMapa);
    montar({ onSaved });
    await esperarEventos();
    await act(async () => {
      fireEvent.click(within(/** @type {HTMLElement} */ (barra())).getByRole("button", { name: "Iniciar" }));
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Feito"));
    window.removeEventListener("atualizar-mapa", ouvirMapa);
    expect(doMapa).toEqual([{ cacheKeys: ["tarefas", "historicoTarefa"], soEstas: true }]);
    expect(api.executarAcaoTarefa).toHaveBeenCalledTimes(1);
    const [tarefa, pedido] = api.executarAcaoTarefa.mock.calls[0];
    expect(tarefa.id).toBe("t1");
    expect(pedido).toEqual({ acao: "iniciar" });
    expect(atualizarTarefa).not.toHaveBeenCalled();
    await waitFor(() => expect(chipStatus()).toBe("Em Andamento"));
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: "t1", status: "Em Andamento" }));
    expect(within(/** @type {HTMLElement} */ (barra())).getAllByRole("button").map((b) => b.textContent)).toEqual(["Concluir", "Pausar", "Cancelar tarefa"]);
  });

  it("sem internet: 'Salvo no aparelho, envia quando tiver internet' e a tela já mostra o estado novo", async () => {
    online(false);
    api.executarAcaoTarefa.mockImplementation(async (t) => ({ estado: "aguardando", tarefa: { ...t, status: "Em Andamento" } }));
    montar();
    await screen.findByText("Nenhum evento registrado.");
    await act(async () => {
      fireEvent.click(within(/** @type {HTMLElement} */ (barra())).getByRole("button", { name: "Iniciar" }));
    });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Salvo no aparelho, envia quando tiver internet"));
    await waitFor(() => expect(chipStatus()).toBe("Em Andamento"));
  });
});

describe("TT-03 janelas das ações que pedem texto", () => {
  it("Concluir: 'O que foi feito?' é obrigatório; com texto manda a observação", async () => {
    api.executarAcaoTarefa.mockImplementation(async (t) => ({ estado: "enviado", tarefa: { ...t, status: "Concluída" } }));
    montar({ tarefa: EM_ANDAMENTO });
    await esperarEventos();
    await act(async () => {
      fireEvent.click(within(/** @type {HTMLElement} */ (barra())).getByRole("button", { name: "Concluir" }));
    });
    const dlg = await janela("Concluir tarefa");
    expect(within(dlg).getByText("O que foi feito?")).toBeTruthy();
    expect(within(dlg).getByRole("button", { name: "Foto" })).toBeTruthy();
    const form = /** @type {HTMLFormElement} */ (dlg.querySelector("form"));
    await act(async () => {
      fireEvent.submit(form);
    });
    expect(within(dlg).getByRole("alert").textContent).toBe("Escreva o que foi feito.");
    expect(api.executarAcaoTarefa).not.toHaveBeenCalled();
    fireEvent.change(within(dlg).getByRole("textbox"), { target: { value: "  Troquei 3 lances.  " } });
    await act(async () => {
      fireEvent.submit(form);
    });
    await waitFor(() => expect(api.executarAcaoTarefa).toHaveBeenCalledTimes(1));
    expect(api.executarAcaoTarefa.mock.calls[0][1]).toEqual({ acao: "concluir", observacao: "Troquei 3 lances." });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Concluir tarefa" })).toBeNull());
    expect(chipStatus()).toBe("Concluída");
  });

  it("Concluir com foto: a foto vai como arquivo em fotos_adicionar (vira data: só no envio)", async () => {
    api.executarAcaoTarefa.mockImplementation(async (t) => ({ estado: "enviado", tarefa: { ...t, status: "Concluída" } }));
    montar({ tarefa: EM_ANDAMENTO });
    await esperarEventos();
    await act(async () => {
      fireEvent.click(within(/** @type {HTMLElement} */ (barra())).getByRole("button", { name: "Concluir" }));
    });
    const dlg = await janela("Concluir tarefa");
    const arquivo = new File([new Uint8Array([1, 2, 3])], "cerca.jpg", { type: "image/jpeg" });
    await act(async () => {
      fireEvent.change(within(dlg).getByLabelText("Escolher foto"), { target: { files: [arquivo] } });
    });
    await waitFor(() => expect(within(dlg).getByRole("button", { name: "Tirar a foto 1" })).toBeTruthy());
    fireEvent.change(within(dlg).getByRole("textbox"), { target: { value: "Feito." } });
    await act(async () => {
      fireEvent.submit(/** @type {HTMLFormElement} */ (dlg.querySelector("form")));
    });
    await waitFor(() => expect(api.executarAcaoTarefa).toHaveBeenCalledTimes(1));
    const pedido = api.executarAcaoTarefa.mock.calls[0][1];
    expect(pedido.acao).toBe("concluir");
    expect(pedido.fotos_adicionar).toHaveLength(1);
    expect(pedido.fotos_adicionar[0]).toBeInstanceOf(Blob);
    expect(pedido.fotos_adicionar[0].type).toBe("image/jpeg");
  });

  it("Pausar: 'Por que parou? (opcional)' — sem texto vai sem motivo", async () => {
    api.executarAcaoTarefa.mockImplementation(async (t) => ({ estado: "enviado", tarefa: { ...t, status: "Pausada" } }));
    montar({ tarefa: EM_ANDAMENTO });
    await esperarEventos();
    await act(async () => {
      fireEvent.click(within(/** @type {HTMLElement} */ (barra())).getByRole("button", { name: "Pausar" }));
    });
    const dlg = await janela("Pausar tarefa");
    expect(within(dlg).getByText("Por que parou? (opcional)")).toBeTruthy();
    await act(async () => {
      fireEvent.submit(/** @type {HTMLFormElement} */ (dlg.querySelector("form")));
    });
    await waitFor(() => expect(api.executarAcaoTarefa).toHaveBeenCalledTimes(1));
    expect(api.executarAcaoTarefa.mock.calls[0][1]).toEqual({ acao: "pausar" });
    await waitFor(() => expect(chipStatus()).toBe("Pausada"));
  });

  it("Cancelar tarefa: o motivo é obrigatório", async () => {
    api.executarAcaoTarefa.mockImplementation(async (t) => ({ estado: "enviado", tarefa: { ...t, status: "Cancelada" } }));
    montar();
    await esperarEventos();
    await act(async () => {
      fireEvent.click(within(/** @type {HTMLElement} */ (barra())).getByRole("button", { name: "Cancelar tarefa" }));
    });
    const dlg = await janela("Cancelar tarefa");
    expect(within(dlg).getByText("Motivo")).toBeTruthy();
    const form = /** @type {HTMLFormElement} */ (dlg.querySelector("form"));
    await act(async () => {
      fireEvent.submit(form);
    });
    expect(within(dlg).getByRole("alert").textContent).toBe("Escreva o motivo.");
    fireEvent.change(within(dlg).getByRole("textbox"), { target: { value: "Não precisa mais" } });
    await act(async () => {
      fireEvent.submit(form);
    });
    await waitFor(() => expect(api.executarAcaoTarefa).toHaveBeenCalledTimes(1));
    expect(api.executarAcaoTarefa.mock.calls[0][1]).toEqual({ acao: "cancelar", motivo: "Não precisa mais" });
    await waitFor(() => expect(barra()).toBeNull());
  });
});

describe("TT-04 recusa do servidor", () => {
  it("a mensagem do servidor aparece e a janela continua aberta", async () => {
    // Como a API entrega a recusa: erro público com o corpo do servidor em `cause`.
    api.executarAcaoTarefa.mockRejectedValue(new ApiError(API_ERROR_CODES.OPERATION_FAILED, { cause: { code: "TAREFA_TRANSICAO_INVALIDA", message: "não dá para reabrir uma tarefa cancelada" } }));
    montar({ tarefa: { ...EM_ANDAMENTO, status: "Concluída" } });
    await esperarEventos();
    await act(async () => {
      fireEvent.click(within(/** @type {HTMLElement} */ (barra())).getByRole("button", { name: "Reabrir" }));
    });
    const dlg = await janela("Reabrir tarefa");
    fireEvent.change(within(dlg).getByRole("textbox"), { target: { value: "Caiu de novo" } });
    await act(async () => {
      fireEvent.submit(/** @type {HTMLFormElement} */ (dlg.querySelector("form")));
    });
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls[0][0]).toBe("Não dá para reabrir uma tarefa cancelada");
    expect(screen.getByRole("dialog", { name: "Reabrir tarefa" })).toBeTruthy();
    expect(chipStatus()).toBe("Concluída");
  });
});

describe("TT-05 quem pode", () => {
  it("nem responsável nem gerente: sem ações, sem Editar/Excluir, sem escrever comentário", async () => {
    estado.acesso = { usuarioId: "u-outro", nomeUsuario: "Zé", gerencia: false, podeCriar: false, podeExcluir: false };
    montar();
    await esperarEventos();
    expect(barra()).toBeNull();
    expect(screen.queryByRole("group", { name: "Ações da tarefa" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Escreva um comentário" })).toBeNull();
  });

  it("quem gerencia: ações, Editar e (com 'excluir') Excluir", async () => {
    estado.acesso = { usuarioId: "u-chefe", nomeUsuario: "Chefe", gerencia: true, podeCriar: true, podeExcluir: true };
    montar();
    await esperarEventos();
    expect(barra()).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Ações da tarefa" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Editar", "Vínculos", "Excluir"]);
    expect(screen.getByRole("textbox", { name: "Escreva um comentário" })).toBeTruthy();
  });

  it("responsável: age e comenta, mas não edita nem exclui a tarefa", async () => {
    montar();
    await esperarEventos();
    expect(barra()).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Ações da tarefa" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Escreva um comentário" })).toBeTruthy();
  });
});

describe("TT-06 o que a tela mostra", () => {
  it("responsáveis pelos nomes, prazo com hora, tempo trabalhado", async () => {
    montar({ tarefa: { ...EM_ANDAMENTO, hora_prevista: "14:00", solicitante: "Maike" } });
    await esperarEventos();
    expect(valorDaCelula("Solicitante / Responsável")?.textContent).toBe("Maike / João, Ana");
    expect(valorDaCelula("Prazo")?.textContent).toBe("18/11/2026 às 14:00");
    expect(valorDaCelula("Tempo trabalhado")?.textContent).toBe("1 h 0 min");
  });

  it("tempo trabalhado anda a cada minuto quando em andamento", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-11-15T12:10:00.000Z") });
    montar({ tarefa: { ...EM_ANDAMENTO, trabalhado_segundos: 0, em_andamento_desde: "2026-11-15T12:00:00.000Z" } });
    expect(valorDaCelula("Tempo trabalhado")?.textContent).toBe("10 min");
    await act(async () => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(valorDaCelula("Tempo trabalhado")?.textContent).toBe("11 min");
    vi.useRealTimers();
  });

  it("pendente sem início: sem tempo trabalhado", async () => {
    montar();
    await esperarEventos();
    expect(valorDaCelula("Tempo trabalhado")).toBeNull();
  });

  it("selo ATRASADA: dia do prazo passado; no dia do prazo, só depois da hora", async () => {
    const r1 = montar({ hoje: "2026-11-19" });
    await esperarEventos();
    expect(document.querySelector("[data-mk-atrasada]")?.textContent).toBe("ATRASADA");
    r1.unmount();
    // No dia do prazo, com hora: vale a hora.
    const r2 = montar({ hoje: "2026-11-18", tarefa: { ...TAREFA, hora_prevista: "14:00" } });
    await esperarEventos();
    expect(document.querySelector("[data-mk-atrasada]")).toBeNull();
    r2.unmount();
    estado.atrasada = true;
    const r3 = montar({ hoje: "2026-11-18", tarefa: { ...TAREFA, hora_prevista: "14:00" } });
    await esperarEventos();
    expect(document.querySelector("[data-mk-atrasada]")?.textContent).toBe("ATRASADA");
    r3.unmount();
    // Concluída nunca está atrasada.
    montar({ hoje: "2026-11-19", tarefa: { ...TAREFA, status: "Concluída" } });
    await esperarEventos();
    expect(document.querySelector("[data-mk-atrasada]")).toBeNull();
  });
});

describe("TT-07 comentários", () => {
  const COMENTARIOS = [
    {
      id: "c1",
      tarefa_id: "t1",
      autor_id: "u-joao",
      autor_nome: "João",
      texto: "Faltou grampo.",
      created_date: "2026-11-15T13:05:00.000Z",
      anexos: [
        { id: "an-1", tipo: "foto", url: "data:image/jpeg;base64,AAA", nome: "foto.jpg", autor_id: "u-joao" },
        { id: "an-2", tipo: "audio", url: "data:audio/webm;base64,BBB", duracao_segundos: 65, mime: "audio/webm", autor_id: "u-joao" },
      ],
    },
    { id: "c2", tarefa_id: "t1", autor_id: "u-ana", autor_nome: "Ana", texto: "Levo amanhã.", created_date: "2026-11-15T14:00:00.000Z", anexos: [{ id: "an-3", tipo: "foto", url: "data:image/jpeg;base64,CCC", autor_id: "u-ana" }] },
    { id: "c3", tarefa_id: "t1", autor_id: "u-joao", texto: "Sem internet aqui.", created_date: "2026-11-15T15:00:00.000Z", anexos: [], _aguardando: true },
  ];

  it("lista: autor, texto, foto que abre, áudio com tocador e 'Aguardando envio'", async () => {
    api.listarComentariosTarefa.mockResolvedValue(COMENTARIOS);
    montar();
    const lista = await screen.findByRole("list", { name: "Comentários da tarefa" });
    expect(api.listarComentariosTarefa).toHaveBeenCalledWith("t1");
    const itens = [...lista.querySelectorAll("[data-mk-comentario]")];
    expect(itens).toHaveLength(3);
    expect(itens[0].textContent).toContain("João");
    expect(itens[0].textContent).toContain("Faltou grampo.");
    const audio = /** @type {HTMLAudioElement} */ (itens[0].querySelector("audio"));
    expect(audio.getAttribute("src")).toBe("data:audio/webm;base64,BBB");
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(itens[0].textContent).toContain("1:05");
    expect(itens[2].textContent).toContain("Aguardando envio");
    expect(itens[2].textContent).toContain("João");
    await act(async () => {
      fireEvent.click(within(/** @type {HTMLElement} */ (itens[0])).getByRole("button", { name: "Abrir foto 1 do comentário" }));
    });
    expect(screen.getByRole("dialog", { name: "Foto da tarefa" })).toBeTruthy();
  });

  it("escrever: manda o texto, avisa e lê de novo; sem internet avisa que ficou no aparelho", async () => {
    api.comentarTarefa.mockResolvedValue({ estado: "enviado", comentario: { id: "c9" } });
    montar();
    const campo = await screen.findByRole("textbox", { name: "Escreva um comentário" });
    const enviar = screen.getByRole("button", { name: "Enviar" });
    expect(/** @type {HTMLButtonElement} */ (enviar).disabled).toBe(true);
    fireEvent.change(campo, { target: { value: " Cerca pronta " } });
    await act(async () => {
      fireEvent.click(enviar);
    });
    await waitFor(() => expect(api.comentarTarefa).toHaveBeenCalledTimes(1));
    const [tarefa, corpo] = api.comentarTarefa.mock.calls[0];
    expect(tarefa.id).toBe("t1");
    expect(corpo).toEqual({ texto: "Cerca pronta" });
    expect(toast.success).toHaveBeenCalledWith("Feito");
    await waitFor(() => expect(api.listarComentariosTarefa).toHaveBeenCalledTimes(2));
    expect(/** @type {HTMLTextAreaElement} */ (campo).value).toBe("");

    online(false);
    api.comentarTarefa.mockResolvedValue({ estado: "aguardando", comentario: { id: "c10", _aguardando: true } });
    fireEvent.change(campo, { target: { value: "Outro" } });
    await act(async () => {
      fireEvent.click(enviar);
    });
    await waitFor(() => expect(toast.success).toHaveBeenLastCalledWith("Salvo no aparelho, envia quando tiver internet"));
  });

  it("foto no comentário: vai como anexo foto com o arquivo (vira data: só no envio)", async () => {
    api.comentarTarefa.mockResolvedValue({ estado: "enviado", comentario: { id: "c9" } });
    montar();
    await screen.findByRole("textbox", { name: "Escreva um comentário" });
    const arquivo = new File([new Uint8Array([9, 9])], "cocho.png", { type: "image/png" });
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Escolher foto do comentário"), { target: { files: [arquivo] } });
    });
    await screen.findByRole("button", { name: "Tirar a foto" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    });
    await waitFor(() => expect(api.comentarTarefa).toHaveBeenCalledTimes(1));
    const corpo = api.comentarTarefa.mock.calls[0][1];
    expect(corpo.texto).toBeUndefined();
    expect(corpo.anexos).toHaveLength(1);
    expect(corpo.anexos[0]).toMatchObject({ tipo: "foto", mime: "image/png", nome: "cocho.png" });
    expect(corpo.anexos[0].arquivo).toBeInstanceOf(Blob);
    expect(corpo.anexos[0]).not.toHaveProperty("url");
  });

  it("excluir anexo: só o autor (ou quem gerencia), só com internet, com confirmação", async () => {
    api.listarComentariosTarefa.mockResolvedValue(COMENTARIOS);
    api.excluirAnexoTarefa.mockResolvedValue(undefined);
    montar();
    const lista = await screen.findByRole("list", { name: "Comentários da tarefa" });
    const itens = [...lista.querySelectorAll("[data-mk-comentario]")];
    // João vê o excluir nos anexos dele, não no da Ana; nem no comentário que ainda está no celular.
    expect(within(/** @type {HTMLElement} */ (itens[0])).getByRole("button", { name: "Excluir foto" })).toBeTruthy();
    expect(within(/** @type {HTMLElement} */ (itens[0])).getByRole("button", { name: "Excluir áudio" })).toBeTruthy();
    expect(within(/** @type {HTMLElement} */ (itens[1])).queryByRole("button", { name: "Excluir foto" })).toBeNull();
    await act(async () => {
      fireEvent.click(within(/** @type {HTMLElement} */ (itens[0])).getByRole("button", { name: "Excluir áudio" }));
    });
    await waitFor(() => expect(api.excluirAnexoTarefa).toHaveBeenCalledWith("t1", "an-2"));
    expect(confirmarExclusao).toHaveBeenCalledWith("Excluir este áudio?");
  });

  it("excluir anexo sem internet: desligado", async () => {
    online(false);
    api.listarComentariosTarefa.mockResolvedValue(COMENTARIOS);
    estado.acesso = { usuarioId: "u-chefe", nomeUsuario: "Chefe", gerencia: true, podeCriar: true, podeExcluir: true };
    montar();
    const lista = await screen.findByRole("list", { name: "Comentários da tarefa" });
    const botoes = within(lista).getAllByRole("button", { name: /^Excluir / });
    // Quem gerencia vê em todos os anexos do servidor (3), todos desligados sem internet.
    expect(botoes).toHaveLength(3);
    for (const b of botoes) expect(/** @type {HTMLButtonElement} */ (b).disabled).toBe(true);
  });
});

describe("TT-08 histórico", () => {
  it("Últimos eventos: 'Por' com o autor e as ações na fila com 'Aguardando envio'", async () => {
    api.acoesAguardandoDaTarefa.mockResolvedValue([{ operationId: "op-1", acao: "pausar", motivo: "Chuva", observacao: null, criado_em: "2026-11-15T16:00:00.000Z" }]);
    montar({ tarefa: EM_ANDAMENTO });
    await waitFor(() => expect(api.acoesAguardandoDaTarefa).toHaveBeenCalledWith("t1"));
    await waitFor(() => expect(screen.getByRole("list", { name: "Últimos eventos da tarefa" }).querySelectorAll(".mk-dp-tl__card")).toHaveLength(3));
    const cartoes = [...screen.getByRole("list", { name: "Últimos eventos da tarefa" }).querySelectorAll(".mk-dp-tl__card")];
    const linhas = (c) => [...c.querySelectorAll(".mk-dp-tl__row")].map((r) => [r.querySelector("dt")?.textContent, r.querySelector("dd")?.textContent]);
    expect(cartoes[0].querySelector(".mk-dp-tl__titulo")?.textContent).toBe("Pausa");
    expect(linhas(cartoes[0])).toEqual([
      ["Detalhe", "Chuva"],
      ["Por", "João"],
      ["Situação", "Aguardando envio"],
    ]);
    expect(cartoes[1].querySelector(".mk-dp-tl__titulo")?.textContent).toBe("Início");
    expect(linhas(cartoes[1])).toEqual([
      ["Detalhe", "Começou."],
      ["Por", "Ana"],
    ]);
    expect(cartoes[1].querySelector("svg.lucide-play")).toBeTruthy();
  });

  it("Ver histórico: as ações na fila no topo, sem Excluir; 'Por' em cada evento; a contagem é a do servidor", async () => {
    api.acoesAguardandoDaTarefa.mockResolvedValue([{ operationId: "op-1", acao: "concluir", observacao: "Feito", criado_em: "2026-11-15T16:00:00.000Z" }]);
    montar({ tarefa: EM_ANDAMENTO });
    await esperarEventos();
    await waitFor(() => expect(api.acoesAguardandoDaTarefa).toHaveBeenCalled());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ver histórico" }));
    });
    const dlg = await screen.findByRole("dialog", { name: "Histórico da Tarefa (2)" });
    const naFila = /** @type {HTMLElement} */ (dlg.querySelector("[data-mk-aguardando]"));
    expect(naFila.textContent).toContain("Aguardando envio");
    expect(naFila.textContent).toContain("Evento: Conclusão");
    expect(within(dlg).getByText("Ana")).toBeTruthy();
    expect(within(dlg).getAllByText("Por:").length).toBeGreaterThanOrEqual(2);
  });

  it("eventosAguardando: nome do evento de cada ação, a mais nova primeiro", () => {
    const ev = eventosAguardando(
      [
        { operationId: "a", acao: "iniciar", criado_em: "2026-11-15T10:00:00.000Z" },
        { operationId: "b", acao: "cancelar", motivo: "Chuva", criado_em: "2026-11-15T11:00:00.000Z" },
        // recusada pelo servidor ao subir: "Precisa de atenção"
        { operationId: "c", acao: "pausar", evento: "Pausa", data_evento: "2026-11-15T12:00:00.000Z", estado: "atencao" },
      ],
      "t1",
      "João",
    );
    expect(ev.map((e) => [e.evento, e.descricao, e._aguardando, e._isOffline, e.autor_nome, situacaoNaFila(e)])).toEqual([
      ["Pausa", "Aguardando envio", true, true, "João", "Precisa de atenção"],
      ["Cancelamento", "Chuva", true, true, "João", "Aguardando envio"],
      ["Início", "Aguardando envio", true, true, "João", "Aguardando envio"],
    ]);
  });

  it("HistoricoTarefaPanel sozinho: só a fila, sem 'Nenhum histórico encontrado.'", () => {
    render(
      <QueryClientProvider client={qc}>
        <HistoricoTarefaPanel tarefaId="t1" tarefaTitulo="Consertar cerca" historico={[]} aguardando={eventosAguardando([{ operationId: "x", acao: "retomar" }], "t1")} />
      </QueryClientProvider>,
    );
    expect(screen.queryByText("Nenhum histórico encontrado.")).toBeNull();
    expect(screen.getByText("Retomada")).toBeTruthy();
  });
});

/** Gravador falso do navegador. */
class GravadorFalso {
  static isTypeSupported(t) {
    return t === "audio/mp4";
  }
  /** @type {GravadorFalso | null} */
  static ultimo = null;
  constructor(_fluxo, opcoes) {
    this.mimeType = opcoes?.mimeType || "";
    this.state = "inactive";
    this.opcoes = opcoes;
    GravadorFalso.ultimo = this;
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["som"], { type: this.mimeType }) });
    this.onstop?.();
  }
}

const pararFaixa = vi.fn();
const instalarMicrofone = (getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: pararFaixa }] }))) => {
  window.MediaRecorder = /** @type {any} */ (GravadorFalso);
  Object.defineProperty(window.navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  return getUserMedia;
};
const tirarMicrofone = () => {
  delete (/** @type {any} */ (window)).MediaRecorder;
  Object.defineProperty(window.navigator, "mediaDevices", { configurable: true, value: undefined });
};

describe("TT-09 useGravadorDeAudio", () => {
  afterEach(() => tirarMicrofone());

  it("escolhe o primeiro tipo que o aparelho grava", () => {
    expect(gravadorMod.escolherTipoDeAudio(GravadorFalso)).toBe("audio/mp4");
    expect(gravadorMod.escolherTipoDeAudio({ isTypeSupported: (t) => t.startsWith("audio/webm") })).toBe("audio/webm;codecs=opus");
    expect(gravadorMod.escolherTipoDeAudio(undefined)).toBe("");
  });

  it("a tela fecha enquanto o celular pergunta a permissão: o microfone que chega é desligado e nada começa a gravar", async () => {
    let entregar = (_f) => {};
    instalarMicrofone(vi.fn(() => new Promise((r) => { entregar = r; })));
    pararFaixa.mockClear();
    GravadorFalso.ultimo = null;
    const { result, unmount } = renderHook(() => useGravadorDeAudio());
    let pedido;
    act(() => {
      pedido = result.current.iniciar();
    });
    unmount();
    entregar({ getTracks: () => [{ stop: pararFaixa }] });
    expect(await pedido).toBe(false);
    expect(pararFaixa).toHaveBeenCalledTimes(1);
    expect(GravadorFalso.ultimo).toBeNull();
  });

  it("grava e para: devolve o áudio (Blob, sem ler os bytes), duração, tipo e tamanho; desliga o microfone", async () => {
    instalarMicrofone();
    pararFaixa.mockClear();
    const { result } = renderHook(() => useGravadorDeAudio());
    expect(result.current.suportado).toBe(true);
    await act(async () => {
      expect(await result.current.iniciar()).toBe(true);
    });
    expect(result.current.gravando).toBe(true);
    expect(GravadorFalso.ultimo?.opcoes).toMatchObject({ mimeType: "audio/mp4" });
    let audio;
    await act(async () => {
      audio = await result.current.parar();
    });
    expect(audio).toMatchObject({ mime: "audio/mp4", tamanho_bytes: 3, duracao_segundos: 1 });
    expect(audio).not.toHaveProperty("dataUrl");
    expect(audio.blob).toBeInstanceOf(Blob);
    expect(result.current.gravando).toBe(false);
    expect(pararFaixa).toHaveBeenCalled();
  });

  it("para sozinho em maxSegundos e entrega pelo aoTerminarSozinho", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-11-15T12:00:00.000Z") });
    instalarMicrofone();
    const aoTerminarSozinho = vi.fn();
    const { result } = renderHook(() => useGravadorDeAudio({ maxSegundos: 3, aoTerminarSozinho }));
    await act(async () => {
      await result.current.iniciar();
    });
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    expect(result.current.segundos).toBe(1);
    await act(async () => {
      vi.advanceTimersByTime(2500);
    });
    vi.useRealTimers();
    await waitFor(() => expect(aoTerminarSozinho).toHaveBeenCalledTimes(1));
    expect(aoTerminarSozinho.mock.calls[0][0]).toMatchObject({ duracao_segundos: 3, mime: "audio/mp4" });
    expect(result.current.gravando).toBe(false);
  });

  it("sem permissão do microfone: 'Libere o microfone nas configurações do celular'", async () => {
    instalarMicrofone(vi.fn(async () => {
      throw Object.assign(new Error("negado"), { name: "NotAllowedError" });
    }));
    const { result } = renderHook(() => useGravadorDeAudio());
    await act(async () => {
      expect(await result.current.iniciar()).toBe(false);
    });
    expect(result.current.erro).toBe("Libere o microfone nas configurações do celular");
    expect(result.current.gravando).toBe(false);
  });

  it("aparelho sem gravador: 'Este aparelho não grava áudio aqui. Atualize o app.'", async () => {
    tirarMicrofone();
    const { result } = renderHook(() => useGravadorDeAudio());
    expect(result.current.suportado).toBe(false);
    await act(async () => {
      expect(await result.current.iniciar()).toBe(false);
    });
    expect(result.current.erro).toBe("Este aparelho não grava áudio aqui. Atualize o app.");
  });

  it("cancelar descarta (parar depois não devolve nada)", async () => {
    instalarMicrofone();
    const { result } = renderHook(() => useGravadorDeAudio());
    await act(async () => {
      await result.current.iniciar();
    });
    await act(async () => {
      result.current.cancelar();
    });
    let audio = "x";
    await act(async () => {
      audio = await result.current.parar();
    });
    expect(audio).toBeNull();
  });
});

describe("TT-10 comentário com áudio", () => {
  afterEach(() => tirarMicrofone());

  it("toca para gravar, toca para parar, o áudio entra no comentário e vai com tipo audio", async () => {
    instalarMicrofone();
    api.comentarTarefa.mockResolvedValue({ estado: "enviado", comentario: { id: "c9" } });
    montar();
    await screen.findByRole("textbox", { name: "Escreva um comentário" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Gravar áudio" }));
    });
    const parar = await screen.findByRole("button", { name: /^Parar gravação 0:0\d$/ });
    expect(screen.getByText("Gravando... toque no quadrado para parar.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(parar);
    });
    await screen.findByRole("button", { name: "Tirar o áudio" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    });
    await waitFor(() => expect(api.comentarTarefa).toHaveBeenCalledTimes(1));
    const corpo = api.comentarTarefa.mock.calls[0][1];
    expect(corpo.anexos).toHaveLength(1);
    expect(corpo.anexos[0]).toMatchObject({ tipo: "audio", mime: "audio/mp4", nome: "Áudio", tamanho_bytes: 3 });
    expect(corpo.anexos[0].duracao_segundos).toBeGreaterThanOrEqual(1);
    expect(corpo.anexos[0].arquivo).toBeInstanceOf(Blob);
    expect(corpo.anexos[0].arquivo.type).toBe("audio/mp4");
    expect(corpo.anexos[0]).not.toHaveProperty("url");
  });

  it("sem permissão: o aviso aparece na tela", async () => {
    instalarMicrofone(vi.fn(async () => {
      throw Object.assign(new Error("negado"), { name: "NotAllowedError" });
    }));
    montar();
    await screen.findByRole("textbox", { name: "Escreva um comentário" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Gravar áudio" }));
    });
    expect((await screen.findByText("Libere o microfone nas configurações do celular")).getAttribute("role")).toBe("alert");
  });
});

describe("TT-11 Android", () => {
  it("o manifesto declara o microfone (a ponte do app pede ao sistema quando a tela grava)", () => {
    const manifesto = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8");
    expect(manifesto).toMatch(/<uses-permission android:name="android\.permission\.RECORD_AUDIO" \/>/);
    expect(manifesto).toMatch(/<uses-permission android:name="android\.permission\.MODIFY_AUDIO_SETTINGS" \/>/);
  });
});
