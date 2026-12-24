import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { useCelular } from "@/components/common/MobileSheet";
import { Botao, Cartao, Linha, Linhas, paradoEnquanto } from "@/components/makStudio/PecasDoStudio";
import VersoesDaDefinicao from "@/components/makStudio/VersoesDaDefinicao";
import AbaVer, { useVerRelatorio } from "./AbaVer";
import { EtapaDados, EtapaMostrar, EtapaOrdem } from "./EtapasDoRelatorio";
import PainelDoRelatorio, { EmPalavras } from "./PainelDoRelatorio";
import { SeloDoRelatorio } from "./PecasDoRelatorio";
import { CHAVE_DOS_RELATORIOS, avisarQueMudou, semInternet } from "./useMesaDoRelatorio";
import useChatDaTela from "@/hooks/useChatDaTela";
import { ROTULO_DA_SITUACAO } from "@/domain/makRelatorios/palavras";
import { lerChave, oDeTodosIgual, situacaoDo } from "@/domain/makRelatorios/lista";
import { excluirGuardado, fraseDaRecusa, listarRelatorios, mudarSituacao, voltarParaVersao } from "@/services/makRelatoriosService";
import { ICONE_DA_ACAO, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { avisar, confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess } from "@/lib/maikeNotify";
import { usePublishMobileShell } from "@/lib/mobileShellContext";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

const Baixar = ICONE_DA_ACAO.exportar.web;
const Imprimir = ICONE_DA_ACAO.imprimir.web;
const Publicar = ICONE_DA_ACAO.publicar.web;
const SoEu = ICONE_DA_ACAO.conta.web;

/**
 * Um relatório aberto: ver com os dados de agora, montar com a prévia ao lado e as versões.
 * @param {{ mesa: import("./useMesaDoRelatorio").MesaDoRelatorio, empresaId: string, aoVoltar: (o?: { descartar?: boolean }) => void, aoSair: () => void }} props `aoSair`: volta à lista sem perguntar
 */
export default function DetalheDoRelatorio({ mesa, empresaId, aoVoltar, aoSair }) {
  const cliente = useQueryClient();
  const chat = useChatDaTela();
  const celular = useCelular();
  const [aba, setAba] = useState(mesa.chave || mesa.doc.fonte ? "ver" : "montar");
  const [publicando, setPublicando] = useState(false);
  const ver = useVerRelatorio({ mesa, empresaId });
  const { definicao = null } = mesa.gravado ?? {};
  const guardado = Boolean(mesa.gravado) && !definicao;
  const situacao = definicao ? situacaoDo(definicao) : guardado ? "so_eu" : "rascunho";
  const nome = String(mesa.doc.nome || t("reports.semNomeAinda", "Relatório sem nome"));
  const ocupada = Boolean(mesa.ocupada);
  // Publicar de novo o que é só dela criaria outro de todos com o mesmo nome: oferece trocar o que já existe.
  const lista = useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "linhas", empresaId], queryFn: () => listarRelatorios(empresaId), enabled: publicando && !definicao });
  const igual = definicao ? null : oDeTodosIgual(lista.data ?? [], mesa.doc);
  const [trocar, setTrocar] = useState(true);
  usePublishMobileShell({ editing: false, pendente: mesa.pendente && Boolean(mesa.gravado || mesa.doc.fonte), migalha: nome, subtitle: situacao === "todos" || situacao === "so_eu" ? t("reports.quemAbreValor", "Quem abre: {{quem}}", { quem: ROTULO_DA_SITUACAO[situacao].toLowerCase() }) : ROTULO_DA_SITUACAO[situacao], onBack: aoVoltar });
  const abas = [
    { id: "ver", rotulo: t("automation.ver", "Ver") }, { id: "montar", rotulo: t("studio.mudar", "Mudar") },
    { id: "versoes", rotulo: definicao ? t("automation.versoes", "Versões") : t("automation.uso", "Uso") },
  ].filter((a) => a.id !== "versoes" || mesa.gravado);

  const semFalta = async () => {
    if (!mesa.problemas.length) return true;
    setAba("montar");
    await avisar(t("reports.falta", "Falta alguma coisa"), mesa.problemas[0].mensagem);
    return false;
  };
  const guardar = async () => {
    if (!(await semFalta())) return;
    const r = await mesa.guardar();
    if (r.ok) notifySuccess(t("reports.guardado", "Guardado só para você")); else await avisar(t("automation.naoSalvou", "Não foi salvo"), r.mensagem ?? "");
  };
  const publicar = async () => {
    const r = await mesa.publicar(igual && trocar ? lerChave(igual.id).id : null);
    setPublicando(false);
    if (r.ok) notifySuccess(t("reports.publicado", "Publicado para todos")); else await avisar(t("automation.naoPublicou", "Não entrou em uso"), r.mensagem ?? "");
  };
  const excluir = async () => {
    const ok = await confirmar({ titulo: t("reports.excluirPergunta", "Excluir {{nome}}?", { nome }), descricao: t("reports.excluirNota", "Ele sai da sua lista. Se foi publicado para todos, o de todos continua."), textoConfirmar: t("common.excluir", "Excluir"), perigo: true });
    if (!ok) return;
    try { await excluirGuardado(/** @type {string} */ (mesa.chave)); } catch (e) { await avisar(t("reports.naoExcluiu", "Não foi excluído"), fraseDaRecusa(e, semInternet())); return; }
    aoSair();
    await avisarQueMudou(cliente);
  };

  const carregarAtual = async () => {
    const ok = await confirmar({ titulo: t("reports.carregarAtualPergunta", "Carregar a versão atual?"), descricao: t("reports.carregarAtualNota", "O que você montou e não guardou se perde."), textoConfirmar: t("reports.carregar", "Carregar"), perigo: true });
    if (ok) mesa.descartar();
  };

  const baixaAqui = podeImprimirEExportar();
  const acoesDeVer = baixaAqui ? (
    <>
      <MenuSuspenso
        className="tb-btn tb-btn-gray" rotulo={t("reports.baixar", "Baixar")} testId="relatorio-baixar" desativado={!ver.resultado || Boolean(ver.saindo)}
        icone={<><Baixar className="h-4 w-4" aria-hidden /> {ver.saindo && ver.saindo !== "imprimir" ? t("reports.baixando", "Baixando…") : t("reports.baixar", "Baixar")}</>}
        menu={{ itens: [{ id: "xlsx", titulo: t("reports.planilhaDoExcel", "Planilha do Excel"), simbolo: sfDaAcao("planilha") }, { id: "csv", titulo: t("reports.arquivoCsv", "Arquivo CSV"), simbolo: sfDaAcao("exportar") }], aoEscolher: (id) => void ver.levar(/** @type {"csv"|"xlsx"} */ (id)) }}
      />
      <button type="button" className="tb-btn tb-btn-gray" onClick={() => void ver.levar("imprimir")} disabled={!ver.resultado || Boolean(ver.saindo)} data-testid="relatorio-imprimir"><Imprimir className="h-4 w-4" aria-hidden /> {t("common.imprimir", "Imprimir")}</button>
    </>
  ) : null;
  // Guardado e sem mudança: não há o que guardar. O de todos sempre pode virar uma cópia só dela.
  const guardarAqui = !guardado || mesa.pendente ? <button type="button" className="tb-btn tb-btn-gray" onClick={() => void guardar()} disabled={ocupada} data-testid="relatorio-guardar"><SoEu className="h-4 w-4" aria-hidden /> {mesa.ocupada === "guardar" ? t("common.salvando", "Salvando…") : guardado ? t("common.salvar", "Salvar") : celular ? t("reports.soParaMim", "Só para mim") : t("reports.guardarSoParaMim", "Guardar só para mim")}</button> : null;
  const publicada = definicao && situacao === "todos" && mesa.gravado?.publicacao?.igual && !mesa.pendente;
  // Publicar o rascunho de outra pessoa não pede montar; criar ou mudar o de todos, sim.
  const podePublicar = mesa.pode.publicar && (mesa.pode.montar || Boolean(definicao && !mesa.pendente));
  const publicarAqui = podePublicar && !publicada ? <button type="button" className="tb-btn tb-btn-gray" onClick={() => void semFalta().then((ok) => { if (ok) setPublicando(true); })} disabled={ocupada} data-testid="relatorio-publicar"><Publicar className="h-4 w-4" aria-hidden /> {celular ? t("reports.paraTodos", "Para todos") : t("reports.publicarParaTodos", "Publicar para todos")}</button> : null;

  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className={cn("mk-studio mk-aut mk-rel", chat.aberto && "is-com-chat")} data-testid="relatorio-detalhe">
        <div className="mk-studio__topo">
          <h2 className="mk-studio__nome">{nome}</h2>
          <SeloDoRelatorio situacao={situacao} />
          <div className="mk-studio__acoes">{aba === "ver" && (!mesa.pendente || !mesa.chave) ? <>{mesa.chave || !celular ? acoesDeVer : null}{mesa.chave ? null : guardarAqui}{publicarAqui}</> : <>{guardarAqui}{publicarAqui}</>}</div>
        </div>
        {mesa.mudouPorFora ? (
          <div className="mk-studio__aviso" role="alert" data-testid="relatorio-mudou-por-fora">
            <span>{guardado ? t("reports.mudouPorForaSoSeu", "Este relatório mudou por fora. O que você montou continua aqui; se salvar, vale o seu.") : t("reports.mudouPorFora", "Este relatório mudou por fora. O que você montou continua aqui.")}</span>
            {guardado ? null : <Botao rotulo={t("common.ficarComAMinha", "Ficar com a minha")} onClick={mesa.manter} disabled={ocupada} />}
            <Botao rotulo={t("reports.carregarAtual", "Carregar a versão atual")} onClick={() => void carregarAtual()} disabled={ocupada} />
          </div>
        ) : mesa.pendente && mesa.chave ? (
          <div className="mk-studio__aviso" role="status" data-testid="relatorio-pendente">
            <span>{t("reports.mudancasSemGuardar", "Há mudanças que ainda não foram guardadas. O que está guardado não muda.")}</span>
            <Botao rotulo={t("automation.descartar", "Descartar")} onClick={mesa.descartar} disabled={ocupada} />
          </div>
        ) : null}
        <div className="mk-studio__abas" role="tablist" aria-label={t("reports.partesDoRelatorio", "Partes do relatório")}>
          {abas.map((a) => <button key={a.id} type="button" role="tab" id={`relatorio-aba-${a.id}`} aria-selected={aba === a.id} aria-controls="relatorio-corpo" onClick={() => setAba(a.id)}>{a.rotulo}</button>)}
        </div>
        <div className="mk-studio__corpo" role="tabpanel" id="relatorio-corpo" aria-labelledby={`relatorio-aba-${aba}`}>
          {aba === "ver" ? <AbaVer mesa={mesa} ver={ver} /> : null}
          {aba === "montar" ? <div className="mk-aut__mesa"><div className="mk-aut__etapas" {...paradoEnquanto(mesa.gravando)}><EtapaDados mesa={mesa} /><EtapaMostrar mesa={mesa} /><EtapaOrdem mesa={mesa} /></div><PainelDoRelatorio mesa={mesa} empresaId={empresaId} /></div> : null}
          {aba === "versoes" && definicao ? (
            <VersoesDaDefinicao
              gravada={mesa.gravado} pendente={mesa.pendente} travada={ocupada} testId="relatorio-versoes" empresaId={empresaId} pode={mesa.pode} aoArquivar={aoSair} aoMudar={() => avisarQueMudou(cliente)}
              porta={{ voltar: (d, numero) => voltarParaVersao(d, numero, empresaId), situacao: (d, s) => mudarSituacao(d, s, empresaId), frase: (e) => fraseDaRecusa(e, semInternet()) }}
              textos={{
                voltar: (numero) => t("reports.voltarNota", "O rascunho passa a ser o da versão {{numero}}. O que todos abrem não muda até você publicar.", { numero }),
                tirar: t("reports.tirarDeUsoNota", "Ele some da lista de todos. Publicar de novo o traz de volta."), tirarDetalhe: t("reports.tirarDeUsoDetalhe", "Some da lista de todos e continua na sua."),
                arquivar: t("reports.arquivarNota", "Ele sai da lista e não recebe mais versões. O que alguém guardou só para si continua."), arquivarDetalhe: t("reports.arquivarDetalhe", "Sai da lista de todos e da sua."),
              }}
            />
          ) : null}
          {aba === "versoes" && guardado ? <Cartao titulo={t("automation.uso", "Uso")} testId="relatorio-uso"><Linhas><Linha nome={t("reports.excluir", "Excluir")} detalhe={t("reports.soVoceAbre", "Só você abre este relatório.")} lado={<Botao rotulo={t("reports.excluir", "Excluir")} onClick={() => void excluir()} disabled={ocupada} testId="relatorio-excluir" />} /></Linhas></Cartao> : null}
        </div>
      </div>
      {publicando ? (
        <B1Janela
          aberto onFechar={() => setPublicando(false)} podeFechar={!ocupada} titulo={t("reports.publicarParaTodos", "Publicar para todos")} testId="relatorio-janela-publicar"
          rodape={(
            <>
              <button type="button" className="tb-btn tb-btn-gray" onClick={() => setPublicando(false)} disabled={ocupada}>{t("common.cancelar", "Cancelar")}</button>
              <button type="button" className="tb-btn tb-btn-green" onClick={() => void publicar()} disabled={ocupada || lista.isLoading} data-testid="relatorio-confirmar-publicar">{ocupada ? t("automation.publicando", "Publicando…") : t("automation.publicar", "Publicar")}</button>
            </>
          )}
        >
          <b className="mk-aut__nome">{nome}</b>
          <EmPalavras mesa={mesa} />
          {igual ? (
            <div className="mk-aut__ligar" data-testid="relatorio-ja-existe">
              <span><b>{t("reports.trocarOQueExiste", "Trocar o que já existe")}</b><small>{trocar ? t("reports.trocarNota", "Já há um de todos com este nome: ele passa a ser este.") : t("reports.ficamDoisNota", "Ficam dois de todos com o mesmo nome.")}</small></span>
              <B1Switch checked={trocar} onChange={setTrocar} disabled={ocupada} ariaLabel={t("reports.trocarOQueExiste", "Trocar o que já existe")} />
            </div>
          ) : null}
          <p className="mk-studio__nota">{t("reports.cadaUmVeOSeu", "Quem abre vê só os dados que já pode ver. Quem não vê esses dados não vê o relatório.")}</p>
        </B1Janela>
      ) : null}
    </CadastroWorkspace>
  );
}
