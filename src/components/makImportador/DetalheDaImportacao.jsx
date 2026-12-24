import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { useCelular } from "@/components/common/MobileSheet";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Campos } from "@/components/makAutomacoes/PecasDaAutomacao";
import { Botao } from "@/components/makStudio/PecasDoStudio";
import PassoColunas from "./PassoColunas";
import PassoConferir from "./PassoConferir";
import PassoGravar from "./PassoGravar";
import { SeloDaImportacao } from "./PecasDaImportacao";
import useChatDaTela from "@/hooks/useChatDaTela";
import { ROTULO_DA_SITUACAO, contado, faltaEmPalavras, perguntaDeDesfazer, seloDa, telaDoDestino } from "@/domain/makImportador/palavras";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { avisar, confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess } from "@/lib/maikeNotify";
import { usePublishMobileShell } from "@/lib/mobileShellContext";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { createPageUrl } from "@/utils";

const Desfazer = ICONE_DA_ACAO.desfazer.web;
const Fechar = ICONE_DA_ACAO.fechar.web;
const Gravar = ICONE_DA_ACAO.salvar.web;
const Mais = ICONE_DA_ACAO.maisOpcoes.web;
const Marca = ICONE_DO_CONTROLE.marcaDoRegistro.web;
const Seguir = ICONE_DO_CONTROLE.seguinte.web;
const LETRAS_DO_NOME = 80;

/** @param {{ sugerido: string, ocupada: boolean, aoGuardar: (nome: string) => Promise<string>, aoFechar: () => void }} props */
function JanelaDoModelo({ sugerido, ocupada, aoGuardar, aoFechar }) {
  const [nome, setNome] = useState(sugerido);
  const [erro, setErro] = useState("");
  const enviar = async (/** @type {React.FormEvent} */ e) => { e.preventDefault(); if (nome.trim()) setErro(await aoGuardar(nome.trim())); };
  return (
    <B1Janela
      aberto onFechar={aoFechar} podeFechar={!ocupada} titulo={t("importer.guardarModelo", "Guardar como modelo")} testId="importacao-janela-modelo"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={ocupada}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="importacao-modelo" className="tb-btn tb-btn-green" disabled={ocupada || !nome.trim()}>{ocupada ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="importacao-modelo" onSubmit={(e) => void enviar(e)} noValidate>
        <Campos><CampoTexto label={t("common.nome", "Nome")} value={nome} onChange={setNome} required keepCase maxLength={LETRAS_DO_NOME} span={12} testId="importacao-modelo-nome" /></Campos>
        <p className="mk-studio__nota mk-imp__nota">{t("importer.modeloNota", "A próxima planilha com os mesmos títulos já vem com as colunas ligadas. O mesmo nome troca o modelo antigo.")}</p>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}

/** Uma planilha enviada, em três passos. @param {{ mesa: import("./useMesaDaImportacao").MesaDaImportacao, empresaId: string, aoVoltar: (o?: { descartar?: boolean }) => void }} props */
export default function DetalheDaImportacao({ mesa, empresaId, aoVoltar }) {
  const chat = useChatDaTela();
  const celular = useCelular();
  const navegar = useNavigate();
  const { importacao, situacao, ocupada, mexeu } = mesa;
  const [pedido, setPasso] = useState(situacao === "espera" || situacao === "venceu" ? (importacao.simulacao ? "conferir" : "colunas") : "gravar");
  const [modelo, setModelo] = useState(false);
  const { nome } = importacao.arquivo;
  const conferida = Boolean(importacao.simulacao) && !mexeu;
  const prontas = importacao.simulacao?.por_situacao.PRONTA ?? 0;
  const parada = Boolean(ocupada) || mesa.lendo;
  const rodando = ocupada === "gravar" || ocupada === "desfazer";
  // Outra pessoa pediu para mudar quem já existe, e esta não pode editar: nem confere nem grava.
  const semPoder = mesa.semPoderMudar && ["espera", "faltou"].includes(situacao);
  const comecou = situacao === "faltou" || situacao === "concluida";
  // Sem nada gravado não há o que mostrar em Gravar, e sem conferência que valha não há o que mostrar em Conferir.
  const antesDeGravar = situacao !== "cancelada" && !comecou && ocupada !== "gravar";
  const passo = antesDeGravar && pedido !== "colunas" ? (conferida ? "conferir" : "colunas") : pedido;
  usePublishMobileShell({ editing: false, pendente: rodando || (mexeu && situacao === "espera"), migalha: nome, subtitle: ROTULO_DA_SITUACAO[seloDa(importacao)], onBack: aoVoltar });

  const conferir = async () => {
    const [falta] = faltaEmPalavras(mesa.falta);
    if (falta) {
      setPasso("colunas");
      await avisar(t("importer.faltaParaConferir", "Falta para conferir"), falta);
      return;
    }
    const r = await mesa.conferir();
    if (r.ok) setPasso("conferir"); else await avisar(t("importer.naoConferiu", "Não deu para conferir"), r.mensagem ?? "");
  };
  const gravar = async () => {
    const r = await mesa.gravar();
    if (r.terminou) notifySuccess(t("importer.terminou", "Importação concluída")); else if (!r.ok) await avisar(["GRAVANDO", "CONCLUIDA"].includes(r.agora?.situacao) ? t("importer.parou", "A gravação parou") : t("importer.naoGravou", "Não deu para gravar"), r.mensagem ?? "");
  };
  const comecarAGravar = async () => {
    const mudam = importacao.simulacao?.atualizam ?? 0;
    const ok = await confirmar({ titulo: t("importer.gravarPergunta", "Gravar {{quantos}}?", { quantos: contado(importacao.destino, prontas) }), descricao: mudam ? t("importer.gravarNotaMuda", { one: "{{count}} muda quem já está no cadastro: o que a planilha traz fica no lugar do que está lá. O histórico guarda como era.", other: "{{count}} mudam quem já está no cadastro: o que a planilha traz fica no lugar do que está lá. O histórico guarda como era." }, { count: mudam }) : importacao.destino_criado ? t("importer.gravarNotaModulo", "Entram em {{nome}}. Depois disso, cada um se corrige ou se exclui na própria tela.", { nome: importacao.destino_nome }) : t("importer.gravarNota", "Entram no cadastro da fazenda. Depois disso, cada um se corrige ou se exclui na própria tela."), textoConfirmar: t("importer.gravar", "Gravar") });
    if (!ok) return;
    setPasso("gravar");
    await gravar();
  };
  const cancelar = async () => {
    const comGravadas = importacao.relatorio.gravadas > 0;
    const ok = await confirmar({
      titulo: comGravadas ? t("importer.cancelarRestoPergunta", "Cancelar o que falta?") : t("importer.cancelarPergunta", "Cancelar esta importação?"),
      descricao: comGravadas ? t("importer.cancelarRestoNota", "O que já entrou continua no cadastro. As outras linhas são descartadas.") : t("importer.cancelarNota", "Nada foi gravado. As linhas da planilha são descartadas."),
      textoConfirmar: t("importer.cancelarImportacao", "Cancelar importação"), textoCancelar: t("common.voltar", "Voltar"), perigo: true,
    });
    if (!ok) return;
    const r = await mesa.cancelar();
    if (r.ok) setPasso("gravar"); else await avisar(t("importer.naoCancelou", "Não foi cancelada"), r.mensagem ?? "");
  };
  const desfazer = async () => {
    if (!(await confirmar({ titulo: t("importer.desfazerPergunta", "Desfazer esta importação?"), descricao: perguntaDeDesfazer(importacao), textoConfirmar: t("maps.desfazer", "Desfazer"), textoCancelar: t("common.voltar", "Voltar"), perigo: true }))) return;
    setPasso("gravar");
    const r = await mesa.desfazer();
    if (r.terminou) notifySuccess(r.ficaram ? t("importer.desfezParte", "Desfeita em parte") : t("importer.desfez", "Importação desfeita")); else if (!r.ok) await avisar(t("importer.naoDesfez", "Não terminou de desfazer"), r.mensagem ?? "");
  };
  const guardarModelo = async (/** @type {string} */ comNome) => {
    const r = await mesa.guardarModelo(comNome);
    if (!r.ok) return r.mensagem ?? "";
    setModelo(false);
    notifySuccess(t("importer.modeloGuardado", "Modelo guardado"));
    return "";
  };
  const irPara = (/** @type {string} */ qual) => { if (qual === "conferir" && situacao === "espera" && !conferida) void conferir(); else setPasso(qual); };

  const passos = situacao === "cancelada" ? [] : [
    { id: "colunas", rotulo: t("importer.colunas", "Colunas"), da: true }, { id: "conferir", rotulo: t("importer.conferir", "Conferir"), da: conferida || (situacao !== "venceu" && !semPoder) },
    { id: "gravar", rotulo: t("importer.gravar", "Gravar"), da: comecou || ocupada === "gravar" },
  ];
  const botao = (/** @type {string} */ rotulo, /** @type {() => void} */ onClick, /** @type {any} */ Icone, /** @type {{ verde?: boolean, disabled?: boolean, testId: string }} */ { verde = false, disabled = parada, testId }) => <button type="button" className={`tb-btn ${verde ? "tb-btn-green" : "tb-btn-gray"}`} onClick={onClick} disabled={disabled} data-testid={testId}><Icone className="h-4 w-4" aria-hidden /> {rotulo}</button>;
  const cancelarAqui = botao(t("common.cancelar", "Cancelar"), () => void cancelar(), Fechar, { testId: "importacao-cancelar" });
  const tela = telaDoDestino(importacao.destino);
  const desfazerAqui = importacao.desfazer ? botao(t("maps.desfazer", "Desfazer"), () => void desfazer(), Desfazer, { testId: "importacao-desfazer" }) : null;
  // Três botões não cabem numa linha do celular.
  const doCelular = (
    <MenuSuspenso
      className="tb-btn tb-btn-icon" rotulo={t("common.maisOpcoes", "Mais opções")} testId="importacao-mais-opcoes" icone={<Mais className="h-4 w-4" aria-hidden />}
      menu={{ itens: [{ id: "modelo", titulo: t("importer.guardarModelo", "Guardar como modelo"), simbolo: "bookmark" }, { id: "desfazer", titulo: t("maps.desfazer", "Desfazer"), simbolo: sfDaAcao("desfazer") }], aoEscolher: (id) => (id === "modelo" ? setModelo(true) : void desfazer()) }}
    />
  );
  const acoes = rodando ? botao(mesa.pausando ? t("importer.pausando", "Pausando…") : t("importer.pausar", "Pausar"), mesa.pausar, Fechar, { disabled: mesa.pausando, testId: "importacao-pausar" })
    : situacao === "faltou" ? <>{cancelarAqui}{botao(t("importer.continuar", "Continuar"), () => { setPasso("gravar"); void gravar(); }, Gravar, { verde: true, disabled: parada || semPoder, testId: "importacao-continuar" })}</>
      : situacao === "concluida" ? <>{celular && desfazerAqui ? doCelular : <>{desfazerAqui}{botao(celular ? t("importer.guardarModeloCurto", "Guardar modelo") : t("importer.guardarModelo", "Guardar como modelo"), () => setModelo(true), Marca, { testId: "importacao-guardar-modelo" })}</>}{tela ? botao(t("importer.verEm", "Ver em {{tela}}", { tela: importacao.destino_nome }), () => navegar(createPageUrl(tela)), Seguir, { testId: "importacao-ver" }) : null}</>
        : situacao === "venceu" ? cancelarAqui
          : situacao === "cancelada" ? desfazerAqui
            : passo === "conferir" ? <>{cancelarAqui}{botao(ocupada === "conferir" ? t("importer.conferindo", "Conferindo…") : t("importer.gravarQuantos", "Gravar {{quantos}}", { quantos: contado(importacao.destino, prontas) }), () => void comecarAGravar(), Gravar, { verde: true, disabled: parada || semPoder || !prontas, testId: "importacao-gravar" })}</>
              : <>{cancelarAqui}{botao(ocupada === "conferir" ? t("importer.conferindo", "Conferindo…") : t("importer.conferir", "Conferir"), () => void conferir(), Seguir, { verde: true, disabled: parada || semPoder, testId: "importacao-conferir" })}</>;

  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className={cn("mk-studio mk-aut mk-rel mk-imp", chat.aberto && "is-com-chat")} data-testid="importacao-detalhe">
        <div className="mk-studio__topo">
          <h2 className="mk-studio__nome">{nome}</h2>
          <SeloDaImportacao situacao={seloDa(importacao)} />
          <div className="mk-studio__acoes">{acoes}</div>
        </div>
        {situacao === "venceu" ? <div className="mk-studio__aviso" role="status"><span>{t("importer.venceuNota", "Esta importação ficou aberta tempo demais. Cancele e envie a planilha de novo.")}</span></div> : null}
        {semPoder ? <div className="mk-studio__aviso" role="status" data-testid="importacao-sem-poder"><span>{t("importer.semPoderMudar", "Esta planilha muda quem já está no cadastro, e você não tem permissão para editar {{cadastro}}. Quem pode editar continua daqui.", { cadastro: importacao.destino_nome })}</span></div> : null}
        {mesa.naoLeu && passo === "colunas" ? (
          <div className="mk-studio__aviso" role="alert" data-testid="importacao-nao-leu">
            <span>{t("importer.naoLeuLugar", "Não deu para trocar, e ficou como estava. {{motivo}}", { motivo: mesa.naoLeu.mensagem })}</span>
            <Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => { if (mesa.naoLeu) void mesa.trocarLugar(mesa.naoLeu.qual); }} disabled={parada} />
          </div>
        ) : null}
        {passos.length ? (
          <div className="mk-studio__abas" role="tablist" aria-label={t("importer.passos", "Passos da importação")}>
            {passos.map((p, i) => <button key={p.id} type="button" role="tab" id={`importacao-passo-${p.id}`} aria-selected={passo === p.id} aria-controls="importacao-corpo" disabled={!p.da || (parada && p.id !== passo)} onClick={() => irPara(p.id)}>{celular ? p.rotulo : `${i + 1}. ${p.rotulo}`}</button>)}
          </div>
        ) : null}
        <div className="mk-studio__corpo" id="importacao-corpo" {...(passos.length ? { role: "tabpanel", "aria-labelledby": `importacao-passo-${passo}` } : {})}>
          {situacao !== "cancelada" && passo === "colunas" ? <PassoColunas mesa={mesa} empresaId={empresaId} /> : null}
          {situacao !== "cancelada" && passo === "conferir" ? <PassoConferir mesa={mesa} empresaId={empresaId} /> : null}
          {situacao === "cancelada" || passo === "gravar" ? <PassoGravar mesa={mesa} empresaId={empresaId} /> : null}
        </div>
      </div>
      {modelo ? <JanelaDoModelo sugerido={nome.replace(/\.[^.]+$/, "").slice(0, LETRAS_DO_NOME)} ocupada={ocupada === "modelo"} aoGuardar={guardarModelo} aoFechar={() => setModelo(false)} /> : null}
    </CadastroWorkspace>
  );
}
