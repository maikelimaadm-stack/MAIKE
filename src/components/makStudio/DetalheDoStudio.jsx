import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import AbaAplicativo from "./AbaAplicativo";
import AbaCampos from "./AbaCampos";
import AbaLista from "./AbaLista";
import AbaRegras from "./AbaRegras";
import AbaVersoes from "./AbaVersoes";
import DesfazerERefazer from "./DesfazerERefazer";
import OQueFalta, { useOQueFalta } from "./OQueFalta";
import PreviaDoFormulario from "./PreviaDoFormulario";
import ProximoPasso from "./ProximoPasso";
import SeloDaSituacao from "./SeloDaSituacao";
import { Botao, Nota } from "./PecasDoStudio";
import useChatDaTela from "@/hooks/useChatDaTela";
import { usePublishMobileShell } from "@/lib/mobileShellContext";
import { temInicioProprio } from "@/domain/makStudio/aplicativoNoMenu";
import { ROTULO_DA_SITUACAO, efeitosLigados, nomeDoEfeito, quemUsaOModulo } from "@/domain/makStudio/textosDoStudio";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { avisar, confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess } from "@/lib/maikeNotify";
import { faltaTestar } from "@/services/makStudioService";
import { urlDoAplicativo, urlDoModuloCriado } from "@/lib/menuConfig";
import { cn } from "@/lib/utils";
import { createPageUrl } from "@/utils";
import { t } from "@/lib/i18n";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";

const Testar = ICONE_DA_ACAO.testar.web;
const Publicar = ICONE_DA_ACAO.publicar.web;
const ABAS = [
  { id: "previa", get rotulo() { return t("studio.previa", "Prévia"); } },
  { id: "campos", get rotulo() { return t("studio.campos", "Campos"); } },
  { id: "lista", get rotulo() { return t("studio.lista", "Lista"); } },
  { id: "regras", get rotulo() { return t("studio.regras", "Regras"); } },
  { id: "aplicativo", get rotulo() { return t("studio.aplicativo", "Aplicativo"); } },
  { id: "versoes", get rotulo() { return t("studio.versoes", "Versões"); } },
];

/**
 * O que está sendo criado ou mudado: o nome, a situação, Testar e Publicar, e as abas.
 * @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio, empresaId: string|null, usuario: { id: string, rotulo: string }, secao: string, aoMudarSecao: (id: string) => void, aoVoltar: (o?: { descartar?: boolean }) => void }} props
 */
export default function DetalheDoStudio({ mesa, empresaId, usuario, secao, aoMudarSecao, aoVoltar }) {
  const { modulo, aplicativo } = mesa;
  // Em branco não há o que ver na prévia: começa pelos campos.
  const [primeira] = useState(() => (mesa.conjunto?.linha.tipo === "aplicativo" ? "aplicativo" : modulo && !camposVivos(modulo).length ? "campos" : "previa"));
  const { aba: guardada, irParaAba: setAba } = mesa;
  const escolhida = guardada ?? primeira;
  // Só ao abrir: daqui em diante, quem troca de aba é a pessoa.
  useEffect(() => { if (guardada === null) setAba(primeira); }, []);
  const pendencias = useOQueFalta({ pecas: mesa.pecas, mesa, irParaAba: setAba });
  const chat = useChatDaTela();
  const navegar = useNavigate();
  const nome = String((modulo ?? aplicativo)?.nome ?? t("studio.novoModulo", "Novo módulo"));
  const situacao = mesa.conjunto?.linha.situacao ?? "rascunho";
  usePublishMobileShell({ editing: false, pendente: mesa.pendente, migalha: nome, subtitle: ROTULO_DA_SITUACAO[situacao], onBack: aoVoltar });
  // O aplicativo de vários módulos é aberto sozinho: quem vai para teste e se publica é ele.
  const doModulo = (mesa.conjunto?.pecas.find((p) => p.chave === "modulo") ?? mesa.conjunto?.pecas[0])?.definicao;
  const prontoParaPublicar = Boolean(mesa.conjunto && doModulo && !mesa.pendente && !["desativado", "arquivado"].includes(situacao) && !faltaTestar(mesa.conjunto) && doModulo.versao_teste !== doModulo.versao_real);
  const abas = ABAS.filter((a) => modulo || !["campos", "lista", "regras"].includes(a.id));
  // Descartou o módulo que estava nascendo: a parte dele que estava aberta deixa de existir.
  const aba = abas.some((a) => a.id === escolhida) ? escolhida : "previa";

  /** Abre o módulo já no lançamento novo. @param {string|undefined} id @param {"teste"|"real"} ambiente */
  const lancar = (id, ambiente) => { if (id) navegar(`${createPageUrl(urlDoModuloCriado(id))}${ambiente === "teste" ? "&teste=1" : ""}&lancar=1`); };
  const publicar = async (/** @type {"teste"|"todos"} */ para) => {
    if (situacao === "arquivado") {
      await avisar(t("studio.nomeArquivado", "{{nome}} está arquivado", { nome }), t("studio.arquivadoNota", "Ele saiu de uso e não recebe mais versões. Para continuar, crie um módulo novo."));
      return;
    }
    // Pôr em teste religaria a versão publicada para todo mundo; publicar a mesma versão não o religaria.
    if (situacao === "desativado") {
      await avisar(t("studio.nomeDesativado", "{{nome}} está desativado", { nome }), para === "todos" ? t("studio.ativeAntesDePublicar", "Ative em Versões e publique depois.") : t("studio.ativeAntesDeTestar", "Testar ligaria de novo a versão publicada para todos. Se é isso que você quer, ative em Versões e teste depois."));
      return;
    }
    // Tudo o que impede, de uma vez, no lugar da primeira recusa do servidor.
    if (pendencias.impedeTestar) { pendencias.abrir(); return; }
    // Publicar sem ter testado não é erro da pessoa: a tela oferece o teste, em vez de recusar.
    if (para === "todos" && (mesa.pendente || !mesa.conjunto || faltaTestar(mesa.conjunto))) {
      const testarAntes = await confirmar({
        titulo: t("studio.faltaTestar", "Falta só um teste"), textoConfirmar: t("studio.testarELancar", "Testar e lançar"),
        descricao: t("studio.faltaTestarNota", "{{nome}} já está criado. Faça um lançamento de teste, que não entra nos registros de verdade, e depois publique.", { nome }),
      });
      if (testarAntes) await publicar("teste");
      return;
    }
    if (para === "todos") {
      const efeitos = efeitosLigados(modulo).filter((x) => !mesa.efeitosLigados.includes(x.tipo));
      if (efeitos.length) {
        // D-PROD-819: o que ainda é só simulado nunca fez nada; a tela desliga e publica o resto, em vez de mandar a pessoa a Regras e pedir outro teste.
        const nomes = [...new Set(efeitos.map((x) => nomeDoEfeito(x.tipo)))].join(", ");
        const sem = await confirmar({
          titulo: t("studio.publicarSemPergunta", "Publicar sem {{nomes}}?", { nomes }), textoConfirmar: t("studio.publicarAssim", "Publicar assim"),
          descricao: `${t("studio.publicarSemNota", "Ainda é só simulado, e fica desligado neste módulo. O resto passa a valer para todas as pessoas que têm acesso a ele.")} ${quemUsaOModulo()}`,
        });
        if (!sem) return;
        const impediu = await mesa.mudar("modulo", efeitos.map((x) => ({ op: "definir_integracao", item: { ...x, ativa: false } })));
        const emTeste = impediu ? { ok: false, mensagem: impediu } : await mesa.publicar("teste");
        if (!emTeste.ok) { await avisar(t("studio.naoPubliquei", "Não foi publicado"), emTeste.mensagem ?? ""); return; }
      } else {
        const ok = await confirmar({
          titulo: t("studio.publicarPergunta", "Publicar {{nome}}?", { nome }), textoConfirmar: t("studio.publicar", "Publicar"),
          descricao: `${t("studio.publicarNota", "A versão testada passa a valer para todas as pessoas que têm acesso a ele.")} ${quemUsaOModulo()}`,
        });
        if (!ok) return;
      }
    }
    const r = await mesa.publicar(para);
    if (!r.ok) { await avisar(para === "todos" ? t("studio.naoPubliquei", "Não foi publicado") : t("studio.naoFoiParaTeste", "Não foi para teste"), r.mensagem ?? ""); return; }
    if (para === "teste" && r.emTeste) {
      notifySuccess(t("studio.emTesteAgora", "{{nome}} está em teste", { nome }));
      if (!r.saiu) lancar(r.modulo, "teste");
      return;
    }
    if (para === "teste" && !modulo && aplicativo && r.mudou && !r.saiu && temInicioProprio(aplicativo)) navegar(`${createPageUrl(urlDoAplicativo(String(mesa.conjunto?.linha.id)))}&teste=1`);
    if (r.numero == null && r.mudou) notifySuccess(para === "todos" ? t("studio.aplicativoPublicado", "Aplicativo publicado para todos") : t("studio.aplicativoEmTeste", "Aplicativo em teste"));
    else if (r.numero == null) notifySuccess(t("studio.nadaMudouDesde", "Nada mudou desde a última versão"));
    else notifySuccess(para === "todos" ? t("studio.versaoPublicada", "Versão {{numero}} publicada para todos", { numero: r.numero }) : t("studio.versaoEmTeste", "Versão {{numero}} em teste", { numero: r.numero }), para === "todos" ? t("studio.apareceNoMenu", "Ele aparece em Módulos criados, no menu.") : t("studio.abrirEmVersoes", "Para usar, abra Versões e toque em Usar em teste."));
  };
  const guardar = async () => {
    const r = await mesa.guardar();
    if (r.lancado) notifySuccess(t("studio.rascunhoSalvo", "Rascunho salvo"));
    else await avisar(t("studio.naoGuardei", "Não foi guardado"), r.mensagem ?? "");
  };

  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className={cn("mk-studio", chat.aberto && "is-com-chat")} data-testid="studio-detalhe">
        <div className="mk-studio__topo">
          <h2 className="mk-studio__nome">{nome}</h2>
          <SeloDaSituacao situacao={situacao} />
          <div className="mk-studio__acoes">
            <DesfazerERefazer mesa={mesa} />
            <button type="button" className="tb-btn tb-btn-gray" onClick={() => publicar("teste")} disabled={mesa.guardando || !(modulo ?? aplicativo)} data-testid="studio-testar">
              <Testar className="h-4 w-4" aria-hidden /> {t("studio.testar", "Testar")}
            </button>
            <button type="button" className={cn("tb-btn", prontoParaPublicar ? "tb-btn-green" : "tb-btn-gray")} onClick={() => publicar("todos")} disabled={mesa.guardando || !(modulo ?? aplicativo)} data-testid="studio-publicar">
              <Publicar className="h-4 w-4" aria-hidden /> {t("studio.publicar", "Publicar")}
            </button>
          </div>
        </div>
        {mesa.pendente && !(chat.aberto && mesa.comCartao) ? (
          <div className="mk-studio__aviso" role="status" data-testid="studio-pendente">
            <span>{t("studio.naoGuardado", "Há mudanças que ainda não foram guardadas.")}</span>
            <Botao rotulo={t("studio.descartar", "Descartar")} onClick={mesa.descartar} disabled={mesa.guardando} />
            <button type="button" className="tb-btn tb-btn-green" onClick={guardar} disabled={mesa.guardando} data-testid="studio-guardar">{mesa.guardando ? t("common.salvando", "Salvando…") : t("studio.salvarRascunho", "Salvar rascunho")}</button>
          </div>
        ) : null}
        <OQueFalta de={pendencias} comFaixa={Boolean(modulo && camposVivos(modulo).length) && situacao !== "arquivado"} />
        <ProximoPasso mesa={mesa} testar={() => void publicar("teste")} usar={(ambiente) => lancar(mesa.conjunto?.linha.modulo_id ?? undefined, ambiente)} />
        <div className="mk-studio__abas" role="tablist" aria-label={t("studio.partesDoModulo", "Partes do módulo")}>
          {abas.map((a) => <button key={a.id} type="button" role="tab" id={`studio-aba-${a.id}`} aria-selected={aba === a.id} aria-controls="studio-corpo" onClick={() => setAba(a.id)}>{a.rotulo}</button>)}
        </div>
        <div className="mk-studio__corpo" role="tabpanel" id="studio-corpo" aria-labelledby={`studio-aba-${aba}`}>
          {aba === "previa" ? (modulo
            ? <PreviaDoFormulario definicao={modulo} novos={mesa.novos} hoje={mesa.hoje} usuario={usuario} secao={secao} aoMudarSecao={aoMudarSecao} />
            : <div className="mk-studio__cartao"><Nota>{aplicativo ? t("studio.aplicativoSemModulo", "Este aplicativo junta mais de um módulo. A prévia de cada um fica no próprio módulo.") : t("studio.digaOQueCriar", "Diga na conversa o que você quer criar. A prévia aparece aqui.")}</Nota></div>) : null}
          {aba === "campos" ? <AbaCampos mesa={mesa} /> : null}
          {aba === "lista" ? <AbaLista mesa={mesa} usuario={usuario} /> : null}
          {aba === "regras" ? <AbaRegras mesa={mesa} /> : null}
          {aba === "aplicativo" ? <AbaAplicativo mesa={mesa} /> : null}
          {aba === "versoes" ? <AbaVersoes mesa={mesa} empresaId={empresaId} /> : null}
        </div>
      </div>
    </CadastroWorkspace>
  );
}
