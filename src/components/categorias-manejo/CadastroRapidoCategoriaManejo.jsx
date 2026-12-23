import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import CadastroRapidoSheet from "@/components/common/CadastroRapidoSheet";
import FormularioCategoriaManejo, {
  FORMULARIO_CATEGORIA_MANEJO_ID,
  getInitialFormData,
} from "@/components/categorias-manejo/FormularioCategoriaManejo";
import { atualizarCategoriaManejo, criarCategoriaManejo } from "@/services/categoriaManejoService";
import { criarSemDuplicar } from "@/lib/offline/tentativaDeCriacao";
import { useTentativaDeCriacao } from "@/hooks/useTentativaDeCriacao";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { useOpcoesCurvaGanhoCategoria } from "@/hooks/useOpcoesCurvaGanhoCategoria";
import { t } from "@/lib/i18n";

/**
 * Formulário do cadastro rápido com as curvas da fazenda (D-PROD-195). Só monta
 * com a folha aberta: as curvas não são lidas enquanto o lote só está aberto.
 * @param {{ nomeInicial: string, salvando: boolean, onSubmit: (dados: any) => void, onCancel: () => void }} props
 */
function FormularioComCurvas({ nomeInicial, salvando, onSubmit, onCancel }) {
  const { empresaId, curvas, carregando, erro } = useOpcoesCurvaGanhoCategoria();
  return (
    <FormularioCategoriaManejo
      variant="embedded"
      toolbarActions
      isEditing
      initialData={{ ...getInitialFormData(), nome: nomeInicial.toUpperCase() }}
      isSubmitting={salvando}
      onSubmit={onSubmit}
      onCancel={onCancel}
      curvasGanho={curvas}
      carregandoCurvas={carregando}
      erroCurvas={erro}
      semFazenda={!empresaId}
    />
  );
}

/**
 * "Nova categoria de manejo" aberta pelo + do campo Categoria de Manejo do Lote.
 *
 * @param {{ open: boolean, onClose: () => void, empresaId: string | null, nomeInicial?: string, onCreated: (categoria: any) => void }} props
 */
export default function CadastroRapidoCategoriaManejo({ open, onClose, empresaId, nomeInicial = "", onCreated }) {
  const queryClient = useQueryClient();
  const [salvando, setSalvando] = React.useState(false);
  const tentativa = useTentativaDeCriacao(open);

  const salvar = async (dados) => {
    setSalvando(true);
    try {
      const criada = await criarSemDuplicar(
        tentativa,
        dados,
        (id) => criarCategoriaManejo(dados, { empresaId, id }),
        (jaCriada) => atualizarCategoriaManejo(jaCriada.id, { ...dados, faixa_idade_alterada: true }, { empresaId }),
      );
      await queryClient.invalidateQueries({ queryKey: ["categorias-manejo"] });
      notifySuccess(t("common.sucesso", "Sucesso"), t("livestock.categoriaCadastrada", "Categoria cadastrada"));
      onCreated(criada);
      onClose();
    } catch (err) {
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(err, t("livestock.naoFoiPossivelCadastrarACategoria", "Não foi possível cadastrar a categoria.")));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <CadastroRapidoSheet
      open={open}
      onClose={onClose}
      title={t("livestock.novaCategoriaDeManejo", "Nova categoria de manejo")}
      formId={FORMULARIO_CATEGORIA_MANEJO_ID}
      saving={salvando}
    >
      {open ? <FormularioComCurvas nomeInicial={nomeInicial} salvando={salvando} onSubmit={salvar} onCancel={onClose} /> : null}
    </CadastroRapidoSheet>
  );
}
