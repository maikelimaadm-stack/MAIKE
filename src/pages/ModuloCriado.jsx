import React, { useMemo } from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import "@/styles/mak-studio.css";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import UsoDoModulo from "@/components/makStudio/UsoDoModulo";
import { useDiaCivil } from "@/hooks/useDiaCivil";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { useModulosCriados } from "@/hooks/useModulosCriados";
import { listEmpresas } from "@/services/empresaService";
import { useAuth } from "@/lib/AuthContext";
import { t } from "@/lib/i18n";

/**
 * D-PROD-744 — a tela de um módulo criado no MAK Studio. O endereço diz qual (`?m=<id>`; `&teste=1` usa a versão em teste, com
 * registros separados dos de verdade). Uma tela só serve a todos: o que muda é a definição do módulo.
 */
export default function ModuloCriado() {
  const parametros = new URLSearchParams(useLocation().search);
  const id = parametros.get("m");
  const ambiente = parametros.has("teste") ? "teste" : "real";
  const empresaId = useEmpresaSelecionadaId();
  const { user } = useAuth();
  const modulos = useModulosCriados({ ambiente });
  const { data: empresas } = useQuery({ queryKey: ["empresas"], queryFn: () => listEmpresas(), enabled: Boolean(empresaId), staleTime: 5 * 60 * 1000 });
  const fuso = (Array.isArray(empresas) ? empresas : []).find((e) => String(e?.id) === String(empresaId))?.fuso_horario || null;
  const hoje = useDiaCivil(fuso);
  const usuarioId = String(user?.id ?? "");
  const usuario = String(user?.nome || t("studio.voce", "Você"));
  const quem = useMemo(() => ({ empresa_id: String(empresaId ?? ""), ambiente: /** @type {"teste"|"real"} */ (ambiente), hoje, usuario: { id: usuarioId, rotulo: usuario } }), [empresaId, ambiente, hoje, usuarioId, usuario]);

  const modulo = modulos.data?.find((m) => m.id === id) ?? null;
  if (modulo && empresaId) return <UsoDoModulo key={`${modulo.id}:${ambiente}:${empresaId}`} modulo={modulo} quem={quem} />;
  const carregando = modulos.isLoading;
  return (
    <CadastroWorkspace title={t("navigation.modulosCriados", "Módulos criados")} {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className="mk-studio">
        <div className="mk-studio__cartao" role="status" data-testid="uso-sem-modulo">
          <Nota>
            {carregando ? t("common.carregando", "Carregando…")
              : modulos.isError ? t("studio.naoDeuParaAbrir", "Não foi possível abrir. Confira a internet e tente de novo.")
                : t("studio.moduloForaDoAlcance", "Este módulo não está disponível para você nesta fazenda.")}
          </Nota>
          {modulos.isError ? <div className="mk-studio__acoes"><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void modulos.refetch()} /></div> : null}
        </div>
      </div>
    </CadastroWorkspace>
  );
}
