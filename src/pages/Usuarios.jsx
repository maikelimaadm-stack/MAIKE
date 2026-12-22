import React, { useCallback, useRef, useState } from "react";
import { KeyRound } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import FormularioContaAcesso, { FORMULARIO_CONTA_ACESSO_ID } from "@/components/usuarios/FormularioContaAcesso";
import DialogoNovaSenha from "@/components/usuarios/DialogoNovaSenha";
import TabelaContasAcesso, {
  CONTAS_ACESSO_COLUNAS,
  getContaAcessoFieldValue,
} from "@/components/usuarios/TabelaContasAcesso";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { getCurrentUser } from "@/services/sessionService";
import {
  listarContasAcessoPagina,
  criarContaAcesso,
  atualizarContaAcesso,
  validarPatchContaAcesso,
  contaPublica,
  contaPublicaAposAtualizar,
  ehContaPropria,
  ehTrocaDaPropriaSenha,
  redefinirSenhaContaAcesso,
  resultadoIncerto,
  descartarCredenciais,
} from "@/services/usuarioAdminService";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useAuth } from "@/lib/AuthContext";
import { t } from "@/lib/i18n";

const STORAGE_KEY = "colunas_contas_acesso_v1";

export default function Usuarios() {
  const queryClient = useQueryClient();
  const submitRef = useRef(/** @type {(data: object) => void} */ (() => {}));
  const { clienteId, user, logout } = useAuth();
  const sessaoKey = clienteId || user?.id || "anon";

  const { data: currentUser } = useQuery({
    queryKey: ["currentUser", sessaoKey],
    queryFn: () => getCurrentUser(),
  });

  // SCALE-01: página keyset do servidor (busca `q` no backend), em vez de
  // baixar o tenant inteiro e filtrar no navegador.
  const fetchPage = useCallback(
    ({ limit, cursor, q }) => listarContasAcessoPagina({ limit, cursor, q: q || undefined }),
    [],
  );

  const controller = useCadastroBase1Controller({
    storageKey: STORAGE_KEY,
    columnIds: CONTAS_ACESSO_COLUNAS.map((c) => c.id),
    queryKey: ["contasAcesso", sessaoKey, "page"],
    fetchPage,
    searchPlaceholder: t("settings.buscarContas", "Buscar contas…"),
    duplicateLabelField: "login",
    exportFileName: "contas-acesso.csv",
    exportColumns: CONTAS_ACESSO_COLUNAS,
    getExportFieldValue: getContaAcessoFieldValue,
    getRecordTitle: (/** @type {any} */ item) =>
      item?.id ? item.nome || item.login || item.email || t("settings.conta", "Conta") : t("inventory.novaConta", "Nova conta"),
    getRecordCode: (/** @type {any} */ item) => item?.login || item?.email || undefined,
    getSearchHaystack: (/** @type {any} */ conta) =>
      [conta.login, conta.email, conta.nome, conta.full_name].filter(Boolean).join(" "),
    mapSearchSuggestion: (/** @type {any} */ conta) => ({
      id: String(conta.id || conta.login || conta.email),
      label: conta.nome || conta.login || conta.email || t("settings.conta", "Conta"),
      secondary: conta.login || conta.email || undefined,
    }),
    matchRowId: (/** @type {any} */ conta, id) =>
      String(conta.id || conta.login || conta.email) === String(id),
    getRowId: (/** @type {any} */ conta) => String(conta.id || conta.login || conta.email),
    findRowById: (/** @type {any} */ rows, id) =>
      rows.find((c) => String(c.id || c.login || c.email) === String(id)),
    onSubmitRecord: (data) => submitRef.current(data),
    onRequestDeleteMutation: () => {},
  });

  const createMutation = useMutation({
    gcTime: 0,
    /** @param {object} data */
    mutationFn: (data) => criarContaAcesso(data),
    onSuccess: (criada) => {
      queryClient.invalidateQueries({ queryKey: ["contasAcesso", sessaoKey] });
      queryClient.invalidateQueries({ queryKey: ["usuarios", sessaoKey] });
      controller.recordHelpers.recordBeforeNewRef.current = null;
      if (criada?.id) {
        controller.recordHelpers.setEditingItem(contaPublica(criada));
        controller.recordHelpers.setIsEditing(false);
        controller.recordHelpers.setShowForm(true);
        controller.recordHelpers.chrome.setViewMode("record");
        controller.recordHelpers.chrome.onSelectionChange([String(criada.id)]);
      } else {
        controller.recordHelpers.closeForm();
      }
      toast.success(t("settings.contaCriada", "Conta criada!"));
    },
    onError: (error) => {
      toast.error(getApiErrorMessage(error, t("settings.naoFoiPossivelSalvarAConta", "Não foi possível salvar a conta.")));
    },
    // A senha inicial digitada não fica retida nas variables da mutação.
    onSettled: (_r, _e, data) => descartarCredenciais(data),
  });

  const updateMutation = useMutation({
    // Sem retenção: a mutação sai do MutationCache assim que termina.
    gcTime: 0,
    /** @param {{ id: string, dados: object, propriaSenha: boolean }} vars */
    mutationFn: ({ id, dados }) => {
      validarPatchContaAcesso({ ...(currentUser || {}), id: user?.id }, /** @type {any} */ (controller.editingItem), dados);
      return atualizarContaAcesso(id, dados);
    },
    onSuccess: (atualizada, { id, dados, propriaSenha }) => {
      // S04-P1-R1: a ficha guarda só campos públicos (allowlist); senha atual
      // e nova nunca ficam em estado de tela, cache ou export.
      const base = controller.editingItem?.id === id ? controller.editingItem : {};
      if (propriaSenha) {
        // O servidor já encerrou TODAS as sessões desta conta, inclusive a
        // deste pedido (época +1). A tela não pode continuar autenticada:
        // sai pelo fluxo central (token, cache e empresa limpos) e o aviso
        // fica no Toaster da raiz, que sobrevive à troca para o login.
        controller.setEditingItem(contaPublica(base));
        controller.setIsEditing(false);
        toast.success(t("settings.senhaAlteradaEntreNovamenteComANova", "Senha alterada. Entre novamente com a nova senha."));
        logout();
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["contasAcesso", sessaoKey] });
      queryClient.invalidateQueries({ queryKey: ["usuarios", sessaoKey] });
      controller.setEditingItem(contaPublicaAposAtualizar(base, id, dados, atualizada));
      controller.setIsEditing(false);
      toast.success(t("settings.contaAtualizada", "Conta atualizada!"));
    },
    onError: (error, { propriaSenha }) => {
      if (propriaSenha && resultadoIncerto(error)) {
        // Sem resposta não há como saber se a senha mudou: nada de sucesso
        // nem de logout automático. Se mudou, o servidor recusará a sessão.
        toast.error(
          t("settings.naoFoiPossivelConfirmarATrocaDe2", "Não foi possível confirmar a troca de senha. Se a mudança tiver sido aplicada, você precisará entrar novamente com a nova senha."),
        );
        return;
      }
      toast.error(getApiErrorMessage(error, t("settings.naoFoiPossivelSalvarAConta", "Não foi possível salvar a conta.")));
    },
    // Sucesso ou erro: o payload com senha não fica guardado nas variables.
    onSettled: (_r, _e, vars) => descartarCredenciais(vars?.dados),
  });

  submitRef.current = (dados) => {
    if (controller.editingItem?.id) {
      const id = controller.editingItem.id;
      // Decidido no envio, pelo ID autenticado: resposta lenta ou currentUser
      // atrasado não mudam se esta troca é da própria conta.
      updateMutation.mutate({ id, dados, propriaSenha: ehTrocaDaPropriaSenha(user?.id, id, dados) });
    } else {
      createMutation.mutate(dados);
    }
  };

  // D-PROD-534 — o administrador redefine a senha de OUTRA conta (a própria se troca em Minha conta, com a senha
  // atual). Chamada direta, sem useMutation: as senhas digitadas não ficam no MutationCache.
  const [contaRedefinir, setContaRedefinir] = useState(/** @type {{ id: string, nome?: string, login?: string } | null} */ (null));
  const [redefinindo, setRedefinindo] = useState(false);
  const [erroRedefinir, setErroRedefinir] = useState(/** @type {string|null} */ (null));
  const registroAtual = /** @type {any} */ (controller.editingItem);
  const podeRedefinirSenha =
    controller.showForm && !controller.isEditing && Boolean(registroAtual?.id) && !ehContaPropria(user?.id, registroAtual?.id);

  const confirmarRedefinir = async (/** @type {{ novaSenha: string, confirmacao: string }} */ dados) => {
    if (!contaRedefinir?.id) return;
    setRedefinindo(true);
    setErroRedefinir(null);
    try {
      await redefinirSenhaContaAcesso(contaRedefinir.id, { nova_senha: dados.novaSenha, confirmacao_senha: dados.confirmacao });
      const quem = contaRedefinir.nome || contaRedefinir.login || "a conta";
      setRedefinindo(false);
      setContaRedefinir(null);
      toast.success(t("settings.senhaDeRedefinidaOsAparelhosConectadosCom", "Senha de {{quem}} redefinida. Os aparelhos conectados com essa conta foram desconectados, e no próximo acesso a pessoa escolhe uma senha nova.", { quem }));
    } catch (error) {
      setErroRedefinir(
        resultadoIncerto(error)
          ? t("settings.naoFoiPossivelConfirmarARedefinicaoSe", "Não foi possível confirmar a redefinição. Se ela tiver sido aplicada, a conta já entra com a nova senha.")
          : getApiErrorMessage(error, t("settings.naoFoiPossivelRedefinirASenha", "Não foi possível redefinir a senha.")),
      );
      setRedefinindo(false);
    }
  };

  const saving = createMutation.isPending || updateMutation.isPending;

  const listErrorMessage = getApiErrorMessage(
    controller.listaQueryError,
    t("settings.naoFoiPossivelCarregarAsContasNativas", "Não foi possível carregar as contas nativas. Verifique se você está autenticado no MAK Gestão."),
  );

  const screenController = { ...controller, saving };

  return (
    <>
      <CadastroBase1Screen
        workspaceTitle={t("settings.usuarios", "Usuários")}
        createLabel={t("common.novo", "Novo")}
        searchPlaceholder={t("settings.buscarContas", "Buscar contas…")}
        formId={FORMULARIO_CONTA_ACESSO_ID}
        columnsForCardsToolbar={CONTAS_ACESSO_COLUNAS}
        controller={screenController}
        listErrorMessage={listErrorMessage}
        showDelete={false}
        additionalMoreActions={
          podeRedefinirSenha
            ? [{
                key: "redefinir-senha",
                label: t("settings.redefinirSenha", "Redefinir senha"),
                icon: <KeyRound className="h-4 w-4" />,
                simbolo: "key",
                onSelect: () => {
                  setErroRedefinir(null);
                  setContaRedefinir({ id: String(registroAtual.id), nome: registroAtual.nome, login: registroAtual.login });
                },
              }]
            : null
        }
        deleteDialog={{
          title: t("settings.exclusaoIndisponivel", "Exclusão indisponível"),
          descriptionOne: t("settings.contasNativasNaoPodemSerExcluidasUse", "Contas nativas não podem ser excluídas — use desativar."),
          descriptionMany: () => t("settings.contasNativasNaoPodemSerExcluidas", "Contas nativas não podem ser excluídas."),
        }}
        recordForm={
          <FormularioContaAcesso
            key={`${controller.editingItem?.id ?? "conta-nova"}-${controller.formEpoch}`}
            variant="embedded"
            toolbarActions
            readOnly={!controller.isEditing}
            isSubmitting={saving}
            initialData={controller.editingItem}
            ehPropriaConta={ehContaPropria(user?.id, controller.editingItem?.id)}
            onSubmit={controller.handleSubmit}
            onCancel={controller.cancelForm}
          />
        }
        listSlot={
          <TabelaContasAcesso
            chromeLayout
            contas={controller.visibleRows}
            currentUser={currentUser}
            onEdit={controller.handleEdit}
            isLoading={controller.isLoading}
            showConfigColunas={controller.showConfigColunas}
            setShowConfigColunas={controller.setShowConfigColunas}
            searchQuery={controller.chrome.appliedSearch}
            resetFiltersKey={controller.chrome.resetFiltersKey}
            selectedIds={controller.chrome.selectedIds}
            onSelectionChange={controller.chrome.onSelectionChange}
            onFiltersActiveChange={controller.chrome.setFiltersActive}
            viewMode={controller.chrome.viewMode === "cards" ? "cards" : "table"}
            displayLimit={controller.chromeFooter?.displayLimit}
            onListMetrics={controller.chromeFooter?.onListMetrics}
            cardFields={controller.cardsPrefs.cardFields}
            cardsPerRow={controller.cardsPrefs.cardsPerRow}
            configureColumnsAnchorRef={controller.configureColumnsAnchorRef}
            matchesSearch={controller.matchesSearch}
          />
        }
      />
      <DialogoNovaSenha
        open={contaRedefinir !== null}
        titulo={t("settings.redefinirSenha", "Redefinir senha")}
        descricao={t("settings.definaANovaSenhaDeAConta", "Defina a nova senha de {{nome}}. A conta será desconectada em todos os aparelhos e, no próximo acesso, a pessoa entra com esta senha e escolhe uma senha nova.", { nome: contaRedefinir?.nome || contaRedefinir?.login || t("settings.estaConta", "esta conta") })}
        textoConfirmar={t("settings.redefinirSenha", "Redefinir senha")}
        textoEnviando={t("settings.redefinindo", "Redefinindo…")}
        enviando={redefinindo}
        erroServidor={erroRedefinir}
        onFechar={() => { if (!redefinindo) setContaRedefinir(null); }}
        onConfirmar={confirmarRedefinir}
        testId="dialogo-redefinir-senha"
      />
    </>
  );
}
