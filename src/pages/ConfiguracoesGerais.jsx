import React, { useEffect, useMemo, useState } from "react";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { getCurrentUser, ehAdministrador } from "@/services/sessionService";
import { listEmpresas, configurarVisualizacaoRebanhoEmpresa } from "@/services/empresaService";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Layers, Lock } from "lucide-react";
import { toast } from "sonner";
import GerenciadorIcones from "../components/configuracoes/GerenciadorIcones";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import {
  OPCOES_VISUALIZACAO_REBANHO,
  normalizarVisualizacaoRebanho,
} from "@/domain/rebanho/loteOperacional";
import { t, tn } from "@/lib/i18n";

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

  const { data: currentUser = null, isPending: usuarioCarregando } = useQuery({
    queryKey: ['configuracoes-gerais-user'],
    queryFn: () => getCurrentUser(),
    staleTime: 5 * 60 * 1000
  });

  const { data: empresas = [] } = useQuery({
    queryKey: ['empresas'],
    queryFn: () => listEmpresas(),
    staleTime: 5 * 60 * 1000
  });

  // A regra de admin vive no service: era a mesma linha aqui e no Layout.
  const isAdmin = ehAdministrador(currentUser);

  const empresaAtual = useMemo(() => {
    const lista = Array.isArray(empresas) ? empresas : [];
    return lista.find((e) => String(e?.id) === String(empresaSelecionadaId)) ?? lista[0] ?? null;
  }, [empresas, empresaSelecionadaId]);

  const visualizacaoAtual = normalizarVisualizacaoRebanho(empresaAtual?.visualizacao_rebanho);

  const salvarVisualizacaoMutation = useMutation({
    mutationFn: async (/** @type {string} */ modo) => {
      if (!empresaAtual?.id) throw new Error(t("settings.selecioneUmaFazendaAntesDeSalvar", "Selecione uma fazenda antes de salvar."));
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
      toast.success(t("settings.organizacaoDoRebanhoSalva", "Organização do rebanho salva: {{rotulo}}.", { rotulo }));
    },
    onError: (erro) => {
      const msg = /** @type {any} */ (erro)?.details?.offline
        ? t("settings.semInternetConecteSeParaSalvarA", "Sem internet: conecte-se para salvar a visualização do rebanho da fazenda.")
        : getApiErrorMessage(erro, t("settings.naoFoiPossivelSalvarAVisualizacaoDo", "Não foi possível salvar a visualização do rebanho."));
      toast.error(msg);
    },
  });

  // D-PROD-539: enquanto o usuário não chega, nada de "Acesso restrito" piscando para o administrador.
  if (usuarioCarregando) {
    return (
      <CadastroWorkspace mode="list" title={t("settings.configuracoesGerais", "Configurações Gerais")} subtitle={t("common.carregando", "Carregando…")}>
        {null}
      </CadastroWorkspace>
    );
  }

  if (!isAdmin) {
    return (
      <CadastroWorkspace
        mode="list"
        title={t("settings.configuracoesGerais", "Configurações Gerais")}
        subtitle={t("settings.acessoRestritoAAdministradores", "Acesso restrito a administradores.")}
      >
        {/* D-PROD-555: aviso numa linha da lista agrupada, nas cores do tema (sem caixa âmbar). */}
        <div className="mk-fm mx-auto w-full max-w-2xl">
          <section className="mk-fm__secao" aria-label={t("settings.acessoRestrito", "Acesso restrito")}>
            <div className="mk-fm__grupo">
              <div className="mk-fm__linha" style={{ cursor: "default" }}>
                <span className="mk-fm__icone" aria-hidden="true"><Lock /></span>
                <span className="mk-fm__textos">
                  <span className="mk-fm__nome">{t("settings.acessoRestrito", "Acesso restrito")}</span>
                  <span className="mk-fm__sub">{t("settings.asConfiguracoesDoSistemaSaoExibidasApenas", "As configurações do sistema são exibidas apenas para administrador.")}</span>
                </span>
              </div>
            </div>
          </section>
        </div>
      </CadastroWorkspace>
    );
  }

  return (
    <CadastroWorkspace
      mode="list"
      title={t("settings.configuracoesGerais", "Configurações Gerais")}
      subtitle={t("settings.iconesEParametrosDoMapaGeral", "Ícones e parâmetros do Mapa Geral.")}
    >
      {/* D-PROD-555: a tela é uma lista de ajustes em grupos (cartão arredondado, linhas finas), nas cores do tema. */}
      <div className="mk-fm mx-auto h-full w-full max-w-2xl overflow-y-auto">
        <section
          className="mk-fm__secao"
          aria-label={t("settings.organizacaoDoRebanhoNoMapa", "Organização do rebanho no mapa")}
          data-testid="config-visualizacao-rebanho"
        >
          <div className="mk-fm__titulo">{t("settings.organizacaoDoRebanhoNoMapa", "Organização do rebanho no mapa")}</div>
          <div className="mk-fm__grupo p-3 space-y-2">
            <p className="text-xs text-[var(--ds-texto-fraco)]">
              {t("settings.defineComoOsAnimaisDeCadaPasto", "Define como os animais de cada pasto são agrupados na consulta do mapa")}
              {tn("settings.alteraSomenteAApresentacaoVisualSemMudar", "{{valor}}. Altera somente a apresentação visual, sem mudar saldos ou registros.", { valor: empresaAtual?.apelido || empresaAtual?.nome ? ` (${empresaAtual.apelido || empresaAtual.nome})` : "" })}
            </p>
            {!online ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100" data-testid="config-visualizacao-offline">
                {t("settings.semInternetAVisualizacaoAtualSincronizadaContinua", "Sem internet: a visualização atual sincronizada continua valendo para consulta; conecte-se para alterar.")}
              </p>
            ) : null}
            <div className="grid gap-2 md:grid-cols-3" role="radiogroup" aria-label={t("settings.organizacaoDoRebanhoNoMapa", "Organização do rebanho no mapa")}>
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
                          {t("settings.padrao", "Padrão")}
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

      <section className="mk-fm__secao" aria-label={t("settings.regrasDeIconesMistos", "Regras de Ícones Mistos")}>
        <div className="mk-fm__titulo">{t("settings.regrasDeIconesMistos", "Regras de Ícones Mistos")}</div>
        <div className="mk-fm__grupo">
          <div className="mk-fm__linha" style={{ cursor: "default", alignItems: "flex-start" }}>
            <span className="mk-fm__icone" aria-hidden="true"><Info /></span>
            <div className="mk-fm__textos">
              <span className="mk-fm__nome">{t("settings.comoFunciona", "Como funciona")}</span>
            <div className="mk-fm__sub mt-1 space-y-1">
              <p>{t("settings.quandoHaMultiplosLotesDeCategoriasDiferentes", "Quando há múltiplos lotes de categorias diferentes na mesma área, o sistema agrupa e mostra o total de cabeças.")}</p>
              <p>{t("settings.oIcone", "O ícone")} <strong>{t("settings.misto", "MISTO")}</strong> {t("settings.saiProntoDoProprioSistemaPeloSexo", "sai pronto do próprio sistema, pelo sexo e pela faixa de idade da Categoria de Manejo de cada lote.")}</p>
              <p>{t("settings.naoEPrecisoCadastrarNadaNoGerenciador", "Não é preciso cadastrar nada no gerenciador acima: o ícone do lote não é mais cadastrado lá.")}</p>
            </div>
            </div>
          </div>
          <div className="mk-fm__linha" style={{ cursor: "default", alignItems: "flex-start" }}>
            <span className="mk-fm__icone" aria-hidden="true"><Layers /></span>
            <div className="mk-fm__textos">
              <span className="mk-fm__nome">{t("settings.exemploDeUso", "Exemplo de uso")}</span>
              <div className="mk-fm__sub mt-1 space-y-1">
                <p>{t("settings.areaCom50Bezerros30VacasMostra", "Área com 50 Bezerros + 30 Vacas = mostra 80 cabeças com ícone MISTO.")}</p>
                <p>{t("settings.areaComApenas100BoisMostra100", "Área com apenas 100 Bois = mostra 100 cabeças com o ícone específico de Boi.")}</p>
              </div>
            </div>
          </div>
        </div>
      </section>
      </div>
    </CadastroWorkspace>
  );
}
