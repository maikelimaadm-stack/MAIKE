import React, { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { listarAreasDaEmpresa } from "@/services/mapaService";
import { listarCategoriasManejoDaEmpresa } from "@/services/categoriaManejoService";
import { resumirSimulacao, simularModeloNovo, situacaoDoModeloNovo } from "@/services/modeloNovoRebanhoService";

/**
 * Simulação do modelo novo do rebanho (pasto × categoria) — só para administrador (D-PROD-404).
 *
 * Roda no servidor a mesma conta da ativação e desfaz tudo no fim: NADA é gravado. A tela mostra os totais do
 * último dia antes e depois, por pasto, por categoria e por origem, e os avisos. A ativação não é feita aqui:
 * ela continua pelo runbook, com o GO escrito do proprietário.
 */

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
  // O resultado é da fazenda em que foi pedido: trocar de fazenda limpa a tela e descarta a resposta que chegar depois.
  const empresaAtual = useRef(empresaId);
  useEffect(() => {
    empresaAtual.current = empresaId;
    setResultado(null);
    setErro("");
    setRodando(false);
  }, [empresaId]);

  const { data: situacao = null } = useQuery({
    queryKey: ["modelo-novo-situacao", empresaId],
    queryFn: async () => /** @type {{modelo?: string|null}|null} */ (await situacaoDoModeloNovo(empresaId)),
    enabled: !!empresaId,
  });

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
            <div className="text-[10px] text-slate-500 break-all">Código da simulação: {resultado.assinatura}</div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
