import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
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
import MontarOModulo from "./MontarOModulo";
import PreviaDoFormulario from "./PreviaDoFormulario";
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
const Usar = ICONE_DA_ACAO.salvar.web;
/** O nome de cada parte, o mesmo de "Mais ajustes". @type {Record<string, string>} */
const NOME_DA_PARTE = {
  get previa() { return t("studio.ajustePrevia", "Ver como fica ao preencher"); }, get campos() { return t("studio.ajusteCampos", "Ordem, partes e listas"); }, get lista() { return t("studio.ajusteLista", "O que aparece na lista"); },
  get regras() { return t("studio.ajusteRegras", "Avisos e aprovação"); }, get aplicativo() { return t("studio.ajusteAplicativo", "No celular"); }, get versoes() { return t("studio.ajusteVersoes", "Voltar ao que era antes"); },
};
/** O aplicativo que junta vários módulos não tem formulário: só estas partes. */
const DO_APLICATIVO = ["previa", "aplicativo", "versoes"];
/** @type {Record<string, string>} */
const ROTULO_NO_APLICATIVO = { get previa() { return t("studio.previa", "Prévia"); }, get aplicativo() { return t("studio.aplicativo", "Aplicativo"); }, get versoes() { return t("studio.versoes", "Versões"); } };

/**
 * O que está sendo criado ou mudado: o nome, a situação, Testar e Publicar, e as abas.
 * @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio, empresaId: string|null, usuario: { id: string, rotulo: string }, secao: string, aoMudarSecao: (id: string) => void, aoVoltar: (o?: { descartar?: boolean }) => void }} props
 */
export default function DetalheDoStudio({ mesa, empresaId, usuario, secao, aoMudarSecao, aoVoltar }) {
  const { modulo, aplicativo } = mesa;
  // Abre no formulário; sem módulo (a conversa ainda vazia), vale a primeira parte que existir.
  const [primeira] = useState(() => (mesa.conjunto?.linha.tipo === "aplicativo" ? "aplicativo" : "montar"));
  const { aba: guardada, irParaAba: setAba } = mesa;
  const escolhida = guardada ?? primeira;
  // Só ao abrir: daqui em diante, quem troca de aba é a pessoa.
  useEffect(() => { if (guardada === null) setAba(primeira); }, []);
  const pendencias = useOQueFalta({ pecas: mesa.pecas, mesa, irParaAba: setAba });
  const chat = useChatDaTela();
  const navegar = useNavigate();
  const nome = String((modulo ?? aplicativo)?.nome ?? t("studio.novoModulo", "Novo módulo"));
  const situacao = mesa.conjunto?.linha.situacao ?? "rascunho";
  usePublishMobileShell({ editing: false, pendente: mesa.perde, migalha: nome, subtitle: ROTULO_DA_SITUACAO[situacao], onBack: aoVoltar });
  // O aplicativo de vários módulos é aberto sozinho: quem vai para teste e se publica é ele.
  const doModulo = (mesa.conjunto?.pecas.find((p) => p.chave === "modulo") ?? mesa.conjunto?.pecas[0])?.definicao;
  /** Já está em uso como se vê aqui; ou está em uso, com mudança que ainda não chegou a quem usa. */
  const usado = Boolean(modulo && doModulo && doModulo.versao_real !== null);
  const emUso = Boolean(usado && !mesa.pendente && mesa.conjunto && !faltaTestar(mesa.conjunto) && doModulo?.versao_teste === doModulo?.versao_real && !["desativado", "arquivado"].includes(situacao));
  // O módulo é uma tela só, o formulário; o resto abre por "Mais ajustes" e volta para ela.
  const abas = modulo ? ["montar", ...Object.keys(NOME_DA_PARTE)] : DO_APLICATIVO;
  // Descartou o módulo que estava nascendo: a parte dele que estava aberta deixa de existir.
  const aba = abas.includes(escolhida) ? escolhida : abas[0];
  // Cada parte abre do começo, e não na altura em que a outra estava.
  const corpo = useRef(/** @type {HTMLDivElement|null} */ (null));
  useLayoutEffect(() => { if (corpo.current) corpo.current.scrollTop = 0; }, [aba]);

  /** Abre o módulo já no lançamento novo. @param {string|undefined} id @param {"teste"|"real"} ambiente */
  const lancar = (id, ambiente) => { if (id) navegar(`${createPageUrl(urlDoModuloCriado(id))}${ambiente === "teste" ? "&teste=1" : ""}&lancar=1`); };
  const publicar = async (/** @type {"teste"|"todos"} */ para) => {
    if (situacao === "arquivado") {
      await avisar(t("studio.nomeArquivado", "{{nome}} está arquivado", { nome }), t("studio.arquivadoNota", "Ele saiu de uso e não recebe mais versões. Para continuar, crie um módulo novo."));
      return;
    }
    // Pôr em teste religaria a versão publicada para todo mundo; publicar a mesma versão não o religaria.
    if (situacao === "desativado") {
      await avisar(t("studio.nomeDesativado", "{{nome}} está desativado", { nome }), para === "todos" ? t("studio.ativeAntesDePublicar", "Para voltar a usar, abra \"Voltar ao que era antes\" e ative.") : t("studio.ativeAntesDeTestar", "Experimentar ligaria de novo o módulo para todos. Se é isso que você quer, abra \"Voltar ao que era antes\" e ative primeiro."));
      return;
    }
    // Tudo o que impede, de uma vez, no lugar da primeira recusa do servidor.
    if (pendencias.impedeTestar) { pendencias.abrir(); return; }
    // Pôr em uso é um toque só: a conferência do teste acontece por dentro, antes.
    if (para === "todos" && (mesa.pendente || !mesa.conjunto || faltaTestar(mesa.conjunto))) {
      const conferido = await mesa.publicar("teste");
      if (!conferido.ok) { await avisar(t("studio.naoEntrouEmUso", "Não entrou em uso"), conferido.mensagem ?? ""); return; }
    }
    if (para === "todos") {
      const efeitos = efeitosLigados(modulo).filter((x) => !mesa.efeitosLigados.includes(x.tipo));
      if (efeitos.length) {
        // D-PROD-819: o que ainda é só simulado nunca fez nada; a tela desliga e publica o resto, em vez de mandar a pessoa a Regras e pedir outro teste.
        const nomes = [...new Set(efeitos.map((x) => nomeDoEfeito(x.tipo)))].join(", ");
        const sem = await confirmar({
          titulo: t("studio.usarSemPergunta", "Usar sem {{nomes}}?", { nomes }), textoConfirmar: t("studio.usarAssim", "Usar assim"),
          descricao: `${t("studio.usarSemNota", "Esta parte ainda não está ligada no MAIKE, então fica desligada neste módulo. O resto funciona.")} ${quemUsaOModulo()}`,
        });
        if (!sem) return;
        const impediu = await mesa.mudar("modulo", efeitos.map((x) => ({ op: "definir_integracao", item: { ...x, ativa: false } })));
        const emTeste = impediu ? { ok: false, mensagem: impediu } : await mesa.publicar("teste");
        if (!emTeste.ok) { await avisar(t("studio.naoEntrouEmUso", "Não entrou em uso"), emTeste.mensagem ?? ""); return; }
      } else if (usado || !modulo) {
        const ok = await confirmar({
          titulo: t("studio.atualizarPergunta", "Atualizar {{nome}}?", { nome }), textoConfirmar: t("studio.atualizar", "Atualizar"),
          descricao: `${t("studio.atualizarNota", "O que você mudou passa a valer para todas as pessoas que usam.")} ${quemUsaOModulo()}`,
        });
        if (!ok) return;
      }
    }
    const r = await mesa.publicar(para);
    if (!r.ok) { await avisar(para === "todos" ? t("studio.naoEntrouEmUso", "Não entrou em uso") : t("studio.naoFoiParaTeste", "Não foi para teste"), r.mensagem ?? ""); return; }
    if (para === "teste" && r.emTeste) {
      notifySuccess(t("studio.emTesteAgora", "Você está experimentando {{nome}}", { nome }));
      if (!r.saiu) lancar(r.modulo, "teste");
      return;
    }
    if (para === "teste" && !modulo && aplicativo && r.mudou && !r.saiu && temInicioProprio(aplicativo)) navegar(`${createPageUrl(urlDoAplicativo(String(mesa.conjunto?.linha.id)))}&teste=1`);
    if (para === "todos" && modulo && r.modulo) {
      notifySuccess(t("studio.estaEmUso", "{{nome}} está em uso", { nome }), t("studio.ficaNoMenu", "Fica no menu, em Módulos criados."));
      if (!r.saiu) lancar(r.modulo, "real");
      return;
    }
    if (r.numero == null && r.mudou) notifySuccess(para === "todos" ? t("studio.aplicativoPublicado", "Aplicativo em uso") : t("studio.aplicativoEmTeste", "Aplicativo pronto para experimentar"));
    else if (r.numero == null) notifySuccess(t("studio.nadaMudouDesde", "Nada mudou desde a última versão"));
    else notifySuccess(para === "todos" ? t("studio.versaoPublicada", "Versão {{numero}} em uso", { numero: r.numero }) : t("studio.versaoEmTeste", "Versão {{numero}} pronta para experimentar", { numero: r.numero }), para === "todos" ? t("studio.apareceNoMenu", "Ele aparece em Módulos criados, no menu.") : t("studio.abrirEmVersoes", "Para abrir, vá em Versões e toque em Experimentar."));
  };
  const guardar = async () => {
    const r = await mesa.guardar();
    if (r.lancado) notifySuccess(t("studio.salvo", "Salvo"));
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
              <Testar className="h-4 w-4" aria-hidden /> {t("studio.experimentar", "Experimentar")}
            </button>
            <button type="button" className="tb-btn tb-btn-green" onClick={() => (emUso ? lancar(String(doModulo?.id), "real") : publicar("todos"))} disabled={mesa.guardando || !(modulo ?? aplicativo)} data-testid="studio-publicar">
              <Usar className="h-4 w-4" aria-hidden /> {emUso ? t("studio.abrirELancar", "Abrir e lançar") : usado ? t("studio.atualizar", "Atualizar") : t("studio.usarAgora", "Usar agora")}
            </button>
          </div>
        </div>
        {mesa.perde && !mesa.guardando && !(chat.aberto && mesa.comCartao) ? (
          <div className="mk-studio__aviso" role="status" data-testid="studio-pendente">
            <span>{t("studio.naoGuardado", "Há mudanças que ainda não foram guardadas.")}</span>
            <Botao rotulo={t("studio.descartar", "Descartar")} onClick={mesa.descartar} />
            <button type="button" className="tb-btn tb-btn-green" onClick={guardar} data-testid="studio-guardar">{t("common.salvar", "Salvar")}</button>
          </div>
        ) : null}
        <OQueFalta de={pendencias} comFaixa={Boolean(modulo && camposVivos(modulo).length) && situacao !== "arquivado"} />
        {aba === "montar" ? <p className="mk-montar__dica">{emUso ? t("studio.emUsoToque", "Está em uso. Toque num campo para mudar.") : usado ? t("studio.mudouToque", "Para a mudança valer para quem usa, toque em Atualizar.") : t("studio.toqueParaMudar", "Toque num campo para mudar. Quando estiver do seu jeito, toque em Usar agora.")}</p> : modulo ? (
          <div className="mk-studio__cab-acoes"><Botao rotulo={t("studio.voltarAoFormulario", "Voltar ao formulário")} onClick={() => setAba("montar")} testId="studio-voltar-ao-formulario" /><h3 className="mk-montar__onde">{NOME_DA_PARTE[aba]}</h3></div>
        ) : (
          <div className="mk-studio__abas" role="tablist" aria-label={t("studio.partesDoModulo", "Partes do módulo")}>
            {abas.map((a) => <button key={a} type="button" role="tab" aria-selected={aba === a} aria-controls="studio-corpo" onClick={() => setAba(a)}>{ROTULO_NO_APLICATIVO[a]}</button>)}
          </div>
        )}
        <div className="mk-studio__corpo" id="studio-corpo" data-parte={aba} ref={corpo}>
          {aba === "montar" && modulo ? <MontarOModulo mesa={mesa} irPara={setAba} /> : null}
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
