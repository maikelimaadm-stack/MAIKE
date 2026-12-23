import React, { useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "@/styles/mak-studio.css";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import InicioDoAplicativo from "@/components/makStudio/InicioDoAplicativo";
import UsoDoModulo from "@/components/makStudio/UsoDoModulo";
import { serveNesteAparelho } from "@/domain/makStudio/aplicativoNoMenu";
import { useAbertoNoChat } from "@/hooks/useAbertoNoChat";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { useDoStudio } from "@/hooks/useModulosCriados";
import { useQuemUsa } from "@/hooks/useQuemUsa";
import { ehAdministrador, getCachedUser } from "@/services/sessionService";
import { t } from "@/lib/i18n";
import { ondeRoda } from "@/lib/nativo/ondeRoda";
import { destinoDoModulo } from "@/domain/makImportador/palavras";
import { createPageUrl } from "@/utils";

const todosOsCriados = (/** @type {any[]} */ todos) => todos;

/**
 * D-PROD-744 — a tela de um módulo criado no MAK Studio. O endereço diz qual (`?m=<id>`; `&teste=1` usa a versão em teste, com
 * registros separados dos de verdade; `&lancar=1` já abre um lançamento novo). Uma tela só serve a todos: o que muda é a definição do módulo.
 */
export default function ModuloCriado() {
  const { search } = useLocation();
  const navegar = useNavigate();
  const parametros = new URLSearchParams(search);
  const id = parametros.get("m");
  const ambiente = parametros.has("teste") ? "teste" : "real";
  const empresaId = useEmpresaSelecionadaId();
  const { consulta: modulos } = useDoStudio({ ambiente, escolher: todosOsCriados });
  const pessoa = useQuemUsa(ambiente);
  // D-PROD-812: `?a=<id>` é o início do aplicativo; com `m`, o módulo aberto por ele, com o que ele permite sem internet.
  const achado = modulos.data?.find((d) => d.tipo === "aplicativo" && d.id === parametros.get("a")) ?? null;
  const aplicativo = achado && serveNesteAparelho(achado, ondeRoda()) ? achado : null;
  const quem = useMemo(() => (aplicativo ? { ...pessoa, aplicativo } : pessoa), [pessoa, aplicativo]);

  const modulo = modulos.data?.find((m) => m.tipo === "modulo" && m.id === id) ?? null;
  useAbertoNoChat("ModuloCriado", ambiente === "teste" ? "uso_teste" : "uso", modulo?.id);
  // Abre o lançamento uma vez só: depois disso o endereço é o da lista, e o Voltar não o abre de novo.
  const aoAbrirLancamento = useCallback(() => { const p = new URLSearchParams(search); p.delete("lancar"); navegar(`?${p}`, { replace: true }); }, [search, navegar]);
  const conta = getCachedUser();
  const montaNoStudio = conta?.mak_studio === true && ehAdministrador(conta);
  const noStudio = ambiente === "teste" && montaNoStudio
    ? <Botao rotulo={t("studio.voltarAoStudio", "Voltar ao MAK Studio")} onClick={() => navegar(`${createPageUrl("MakStudio")}?definicao=${encodeURIComponent(String(id))}`)} testId="uso-voltar-ao-studio" /> : null;
  if (modulo && empresaId) return <UsoDoModulo key={`${modulo.id}:${ambiente}:${empresaId}`} modulo={modulo} quem={quem} lancar={parametros.has("lancar")} aoAbrirLancamento={aoAbrirLancamento} acaoDoTeste={noStudio} aoImportar={montaNoStudio && ambiente === "real" ? () => navegar(`${createPageUrl("MakStudio")}?parte=importar&para=${encodeURIComponent(destinoDoModulo(modulo.id))}`) : undefined} />;
  if (!id && aplicativo && empresaId) return <InicioDoAplicativo key={`${aplicativo.id}:${ambiente}:${empresaId}`} aplicativo={aplicativo} disponiveis={modulos.data ?? []} quem={quem} />;
  // Acabou de ir para teste ou de ser publicado: a lista guardada ainda é a de antes, e a nova está chegando.
  const carregando = modulos.isLoading || modulos.isFetching;
  return (
    <CadastroWorkspace title={t("navigation.modulosCriados", "Módulos criados")} {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className="mk-studio">
        <div className="mk-studio__cartao" role="status" data-testid="uso-sem-modulo">
          <Nota>
            {carregando ? t("common.carregando", "Carregando…")
              : modulos.isError ? t("studio.naoDeuParaAbrir", "Não foi possível abrir. Confira a internet e tente de novo.")
                : id ? t("studio.moduloForaDoAlcance", "Este módulo não está disponível para você nesta fazenda.") : t("studio.aplicativoForaDoAlcance", "Este aplicativo não está disponível para você nesta fazenda ou neste aparelho.")}
          </Nota>
          {modulos.isError ? <div className="mk-studio__acoes"><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void modulos.refetch()} /></div> : null}
        </div>
      </div>
    </CadastroWorkspace>
  );
}
