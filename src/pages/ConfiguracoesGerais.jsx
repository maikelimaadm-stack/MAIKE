import React, { useEffect, useMemo, useState } from "react";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { getCurrentUser, listarPermissoes, permissaoDoUsuario, ehAdministrador } from "@/services/sessionService";
import { listEmpresas, configurarVisualizacaoRebanhoEmpresa } from "@/services/empresaService";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { toast } from "sonner";
import GerenciadorIcones from "../components/configuracoes/GerenciadorIcones";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import {
  OPCOES_VISUALIZACAO_REBANHO,
  normalizarVisualizacaoRebanho,
} from "@/domain/rebanho/loteOperacional";

/**
 * Configurações Gerais — escopo P0.1 + MAIKE-REBANHO-LOTES-01.
 *
 * Mantém a configuração de ícones (`ConfiguracaoIcone`) e a organização visual
 * do rebanho no mapa por fazenda (`Empresa.visualizacao_rebanho`: Por lote,
 * Por categoria ou Por identificador), integrada à configuração existente da
 * empresa, sem sistema paralelo de configurações.
 */
export default function ConfiguracoesGerais() {
  const queryClient = useQueryClient();
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));

  useEffect(() => {
    const atualizar = () => setOnline(typeof navigator === "undefined" ? true : navigator.onLine !== false);
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, []);

  const { data: currentUser = null } = useQuery({
    queryKey: ['configuracoes-gerais-user'],
    queryFn: () => getCurrentUser(),
    staleTime: 5 * 60 * 1000
  });

  const { data: permissoes = [] } = useQuery({
    queryKey: ['configuracoes-gerais-permissoes'],
    queryFn: () => listarPermissoes(),
    staleTime: 5 * 60 * 1000
  });

  const { data: empresas = [] } = useQuery({
    queryKey: ['empresas'],
    queryFn: () => listEmpresas(),
    staleTime: 5 * 60 * 1000
  });

  // A regra de admin vive no service: era a mesma linha aqui e no Layout.
  const permissaoAtual = useMemo(
    () => permissaoDoUsuario(permissoes, currentUser?.email),
    [permissoes, currentUser?.email]
  );
  void permissaoAtual;

  const isAdmin = ehAdministrador(currentUser);

  const empresaAtual = useMemo(() => {
    const lista = Array.isArray(empresas) ? empresas : [];
    return lista.find((e) => String(e?.id) === String(empresaSelecionadaId)) ?? lista[0] ?? null;
  }, [empresas, empresaSelecionadaId]);

  const visualizacaoAtual = normalizarVisualizacaoRebanho(empresaAtual?.visualizacao_rebanho);

  const salvarVisualizacaoMutation = useMutation({
    mutationFn: async (/** @type {string} */ modo) => {
      if (!empresaAtual?.id) throw new Error('Selecione uma fazenda antes de salvar.');
      return configurarVisualizacaoRebanhoEmpresa(String(empresaAtual.id), { visualizacao_rebanho: modo });
    },
    onSuccess: (atualizada) => {
      const modoSalvo = normalizarVisualizacaoRebanho(atualizada?.visualizacao_rebanho);
      queryClient.setQueryData(['empresas'], (antigas) =>
        Array.isArray(antigas)
          ? antigas.map((e) => (String(e?.id) === String(empresaAtual?.id) ? { ...e, visualizacao_rebanho: modoSalvo } : e))
          : antigas,
      );
      void queryClient.invalidateQueries({ queryKey: ['empresas'] });
      const rotulo = OPCOES_VISUALIZACAO_REBANHO.find((o) => o.valor === modoSalvo)?.rotulo ?? modoSalvo;
      toast.success(`Organização do rebanho salva: ${rotulo}.`);
    },
    onError: (erro) => {
      const msg = /** @type {any} */ (erro)?.details?.offline
        ? 'Sem internet: conecte-se para salvar a visualização do rebanho da fazenda.'
        : getApiErrorMessage(erro, 'Não foi possível salvar a visualização do rebanho.');
      toast.error(msg);
    },
  });

  if (!isAdmin) {
    return (
      <CadastroWorkspace
        mode="list"
        title="Configurações Gerais"
        subtitle="Acesso restrito a administradores."
      >
        <Card className="shadow-sm border-amber-200 bg-amber-50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-amber-900">Acesso restrito</CardTitle>
            <CardDescription className="text-xs text-amber-700">
              As configurações do sistema são exibidas apenas para administrador.
            </CardDescription>
          </CardHeader>
        </Card>
      </CadastroWorkspace>
    );
  }

  return (
    <CadastroWorkspace
      mode="list"
      title="Configurações Gerais"
      subtitle="Ícones e parâmetros do Mapa Geral."
    >
      <div className="space-y-4 h-full overflow-y-auto">
        <section
          className="rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-950"
          data-testid="config-visualizacao-rebanho"
        >
          <div className="space-y-1 p-4 pb-3">
            <h2 className="text-sm font-semibold leading-none tracking-tight text-slate-900 dark:text-slate-100">
              Organização do rebanho no mapa
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Define como os animais de cada pasto são agrupados na consulta do mapa
              {empresaAtual?.apelido || empresaAtual?.nome ? ` (${empresaAtual.apelido || empresaAtual.nome})` : ""}.
              Altera somente a apresentação visual, sem mudar saldos ou registros.
            </p>
          </div>
          <div className="space-y-2 p-4 pt-0">
            {!online ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100" data-testid="config-visualizacao-offline">
                Sem internet: a visualização atual sincronizada continua valendo para consulta; conecte-se para alterar.
              </p>
            ) : null}
            <div className="grid gap-2 md:grid-cols-3" role="radiogroup" aria-label="Organização do rebanho no mapa">
              {OPCOES_VISUALIZACAO_REBANHO.map((opcao) => {
                const selecionada = visualizacaoAtual === opcao.valor;
                const desabilitada = !online || !empresaAtual?.id || salvarVisualizacaoMutation.isPending;
                return (
                  <button
                    key={opcao.valor}
                    type="button"
                    role="radio"
                    aria-checked={selecionada}
                    disabled={desabilitada}
                    data-testid={`opcao-visualizacao-${opcao.valor}`}
                    onClick={() => {
                      if (!selecionada && !desabilitada) salvarVisualizacaoMutation.mutate(opcao.valor);
                    }}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      selecionada
                        ? "border-emerald-600 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/30"
                        : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900"
                    } ${desabilitada ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{opcao.rotulo}</span>
                      {opcao.valor === "por_lote" ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">
                          Padrão
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-slate-600 dark:text-slate-400">
                      {opcao.descricao}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <GerenciadorIcones />

        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Regras de Ícones Mistos</CardTitle>
            <CardDescription className="text-xs">Configure ícones para áreas com múltiplas categorias</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="bg-amber-50 border border-amber-200 rounded p-3 mb-3">
              <div className="text-xs font-semibold text-amber-900 mb-1">Como funciona</div>
              <div className="text-[10px] text-amber-700 space-y-1">
                <p>Quando há múltiplos lotes de categorias diferentes na mesma área, o sistema agrupa e mostra o total de cabeças.</p>
                <p>O ícone exibido será o configurado com a categoria <strong>MISTO</strong> na seção Gerenciar Ícones acima.</p>
                <p>No gerenciador acima, adicione um ícone do tipo Lote com categoria MISTO.</p>
              </div>
            </div>

            <div className="bg-blue-50 border border-blue-200 rounded p-3">
              <div className="text-xs font-semibold text-blue-900 mb-2">Exemplo de uso</div>
              <div className="text-[10px] text-blue-700 space-y-1">
                <p>Área com 50 Bezerros + 30 Vacas = mostra 80 cabeças com ícone MISTO.</p>
                <p>Área com apenas 100 Bois = mostra 100 cabeças com o ícone específico de Boi.</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </CadastroWorkspace>
  );
}
