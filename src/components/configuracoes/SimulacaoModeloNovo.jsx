import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { listarAreasDaEmpresa } from "@/services/mapaService";
import { listarCategoriasManejoDaEmpresa } from "@/services/categoriaManejoService";
import { listEmpresas } from "@/services/empresaService";
import { refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { ativarModeloNovo, mensagemDaAtivacao, resumirSimulacao, simularModeloNovo, situacaoDoModeloNovo } from "@/services/modeloNovoRebanhoService";

/**
 * Simulação do modelo novo do rebanho (pasto × categoria) — só para administrador (D-PROD-404).
 *
 * Roda no servidor a mesma conta da ativação e desfaz tudo no fim: NADA é gravado. A tela mostra os totais do
 * último dia antes e depois, por pasto, por categoria e por origem, e os avisos.
 *
 * D-PROD-406: com a simulação "Tudo confere" e a trava do servidor ligada, o administrador ativa a fazenda digitando
 * o nome dela. O servidor refaz a conta e só grava com a mesma assinatura da simulação e zero diferenças.
 */

const normal = (t) => String(t ?? "").trim().toLocaleUpperCase("pt-BR");

const numero = (n) => Number(n ?? 0).toLocaleString("pt-BR");

function TabelaComparada({ titulo, linhas }) {
  return (
    <div>
      <div className="text-xs font-semibold mb-1">{titulo}</div>
      <table className="w-full text-xs border">
        <thead className="bg-slate-50">
          <tr>
            <th className="text-left p-1">Nome</th>
            <th className="text-right p-1">Hoje</th>
            <th className="text-right p-1">Simulado</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.chave} className={l.antes !== l.depois ? "bg-red-50" : undefined}>
              <td className="p-1">{l.nome}</td>
              <td className="p-1 text-right">{numero(l.antes)}</td>
              <td className="p-1 text-right">{numero(l.depois)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ListaPorTipo({ titulo, itens }) {
  if (!itens.length) return null;
  return (
    <div>
      <div className="text-xs font-semibold mb-1">{titulo}</div>
      <ul className="text-xs list-disc pl-5">
        {itens.map((i) => (
          <li key={i.tipo}>{i.texto}: {numero(i.quantidade)}</li>
        ))}
      </ul>
    </div>
  );
}

export default function SimulacaoModeloNovo() {
  const empresaId = useEmpresaSelecionadaId();
  const [resultado, setResultado] = useState(null);
  const [erro, setErro] = useState("");
  const [rodando, setRodando] = useState(false);
  const [confirmacao, setConfirmacao] = useState("");
  const [ativando, setAtivando] = useState(false);
  const [ativada, setAtivada] = useState(false);
  const queryClient = useQueryClient();
  // O resultado é da fazenda em que foi pedido: trocar de fazenda limpa a tela e descarta a resposta que chegar depois.
  const empresaAtual = useRef(empresaId);
  useEffect(() => {
    empresaAtual.current = empresaId;
    setResultado(null);
    setErro("");
    setRodando(false);
    setConfirmacao("");
    setAtivando(false);
    setAtivada(false);
  }, [empresaId]);

  const { data: situacao = null } = useQuery({
    queryKey: ["modelo-novo-situacao", empresaId],
    queryFn: async () => /** @type {{modelo?: string|null, ativacao_ligada?: boolean}|null} */ (await situacaoDoModeloNovo(empresaId)),
    enabled: !!empresaId,
  });

  const { data: empresas = [] } = useQuery({
    queryKey: ["modelo-novo-empresas"],
    queryFn: async () => /** @type {Array<{id: string, nome?: string}>} */ (await listEmpresas()),
    enabled: !!empresaId,
  });
  const nomeDaFazenda = (empresas ?? []).find((e) => e?.id === empresaId)?.nome ?? "";
  const confirmou = !!nomeDaFazenda && normal(confirmacao) === normal(nomeDaFazenda);

  const ativar = async () => {
    if (!empresaId || !resultado?.podeAtivar || !confirmou || ativando) return;
    const pedida = empresaId;
    setAtivando(true);
    setErro("");
    try {
      await ativarModeloNovo(empresaId, resultado.assinatura);
      // O mapa guarda as posições no aparelho por até 60 s: depois da ativação, busca os grupos novos já.
      try {
        await refreshMapaCacheEntry("lotes", pedida, { force: true });
      } catch {
        /* sem rede: o mapa busca na próxima abertura */
      }
      queryClient.invalidateQueries({ queryKey: ["mapa-cache"] });
      if (empresaAtual.current !== pedida) return;
      setAtivada(true);
      setResultado(null);
      setConfirmacao("");
    } catch (e) {
      if (empresaAtual.current !== pedida) return;
      setErro(mensagemDaAtivacao(e));
      setResultado(null);
      setConfirmacao("");
    } finally {
      if (empresaAtual.current === pedida) setAtivando(false);
      queryClient.invalidateQueries({ queryKey: ["modelo-novo-situacao", pedida] });
    }
  };

  const simular = async () => {
    if (!empresaId || rodando) return;
    const pedida = empresaId;
    setRodando(true);
    setErro("");
    setResultado(null);
    try {
      const [sim, areas, categorias] = await Promise.all([
        simularModeloNovo(empresaId),
        listarAreasDaEmpresa(empresaId),
        listarCategoriasManejoDaEmpresa(empresaId).catch(() => []),
      ]);
      if (empresaAtual.current !== pedida) return;
      setResultado(resumirSimulacao(sim, areas, categorias));
    } catch (e) {
      if (empresaAtual.current !== pedida) return;
      setErro(e?.message || "Não foi possível simular agora.");
    } finally {
      if (empresaAtual.current === pedida) setRodando(false);
    }
  };

  const jaNoModeloNovo = situacao?.modelo === "pasto_categoria";

  return (
    <section className="rounded-lg border bg-white shadow-sm" data-testid="simulacao-modelo-novo">
      <div className="p-4 pb-3">
        <h3 className="text-sm font-semibold">Simulação do modelo novo do rebanho</h3>
        <p className="text-xs text-slate-500">
          Mostra como ficaria o rebanho desta fazenda agrupado por pasto e categoria. Nada é gravado.
        </p>
      </div>
      <div className="px-4 pb-4 space-y-3">
        {ativada ? (
          <div role="status" className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded p-2">
            Fazenda ativada no modelo novo. Abra o mapa de novo para ver os grupos por pasto e categoria.
          </div>
        ) : null}

        {jaNoModeloNovo ? (
          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-2">
            Esta fazenda já está no modelo novo.
          </div>
        ) : (
          <Button onClick={simular} disabled={!empresaId || rodando} size="sm">
            {rodando ? "Simulando…" : "Simular modelo novo"}
          </Button>
        )}

        {erro ? (
          <div role="alert" className="text-xs text-red-800 bg-red-50 border border-red-200 rounded p-2">{erro}</div>
        ) : null}

        {resultado ? (
          <div className="space-y-3" data-testid="simulacao-resultado">
            <div
              className={`text-xs rounded p-2 border ${resultado.podeAtivar ? "text-emerald-900 bg-emerald-50 border-emerald-200" : "text-red-900 bg-red-50 border-red-200"}`}
            >
              {resultado.podeAtivar
                ? `Tudo confere: ${numero(resultado.diasConferidos)} dias conferidos, sem nenhuma diferença.`
                : `Não pode ativar: ${numero(resultado.totalDiferencas)} diferença(s) encontrada(s).`}
            </div>
            <div className="text-xs">
              Total da fazenda{resultado.dia ? ` em ${resultado.dia.split("-").reverse().join("/")}` : ""}: hoje{" "}
              <strong>{numero(resultado.totalAntes)}</strong> cab · simulado <strong>{numero(resultado.totalDepois)}</strong> cab ·{" "}
              {numero(resultado.grupos)} grupos
            </div>
            {resultado.podeAtivar && !jaNoModeloNovo ? (
              situacao?.ativacao_ligada ? (
                <div className="rounded border border-amber-300 bg-amber-50 p-3 space-y-2" data-testid="ativacao-modelo-novo">
                  <div className="text-xs text-amber-900">
                    <strong>Ativar o modelo novo nesta fazenda.</strong> O rebanho passa a ser controlado por pasto e categoria, com a
                    origem guardada por trás. Para confirmar, digite o nome da fazenda:{" "}
                    <strong>{nomeDaFazenda || "—"}</strong>
                  </div>
                  <input
                    aria-label="Nome da fazenda para confirmar"
                    className="w-full rounded border px-2 py-1 text-sm"
                    value={confirmacao}
                    onChange={(e) => setConfirmacao(e.target.value)}
                    disabled={ativando}
                  />
                  <Button onClick={ativar} disabled={!confirmou || ativando} size="sm" variant="destructive">
                    {ativando ? "Ativando…" : "Ativar modelo novo"}
                  </Button>
                </div>
              ) : (
                <div className="text-xs text-slate-600 bg-slate-50 border rounded p-2">
                  A ativação está desligada no servidor. Ela é ligada só na hora de ativar, depois do GO escrito.
                </div>
              )
            ) : null}
            <details className="text-xs" data-testid="simulacao-detalhes">
              <summary className="cursor-pointer font-semibold">Ver os números por pasto, categoria e origem</summary>
              <div className="space-y-3 pt-2">
            <TabelaComparada titulo="Por pasto" linhas={resultado.porPasto} />
            <TabelaComparada titulo="Por categoria" linhas={resultado.porCategoria} />
            <div>
              <div className="text-xs font-semibold mb-1">Por origem (de onde vieram)</div>
              <table className="w-full text-xs border">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="text-left p-1">Entrada</th>
                    <th className="text-right p-1">Cabeças</th>
                  </tr>
                </thead>
                <tbody>
                  {resultado.porOrigem.map((o) => (
                    <tr key={o.origem_id ?? "sem"}>
                      <td className="p-1">{o.nome}</td>
                      <td className="p-1 text-right">{numero(o.cabecas)}</td>
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td className="p-1">Total</td>
                    <td className="p-1 text-right">{numero(resultado.totalPorOrigem)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <ListaPorTipo titulo="Diferenças" itens={resultado.diferencas} />
            <ListaPorTipo titulo="Avisos (não impedem a ativação)" itens={resultado.avisos} />
              </div>
            </details>
            <div className="text-[10px] text-slate-500 break-all">Código da simulação: {resultado.assinatura}</div>

          </div>
        ) : null}
      </div>
    </section>
  );
}
