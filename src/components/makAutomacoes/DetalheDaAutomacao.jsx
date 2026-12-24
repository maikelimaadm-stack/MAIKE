import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { Botao, Nota, paradoEnquanto } from "@/components/makStudio/PecasDoStudio";
import AbaHistorico from "./AbaHistorico";
import AbaVersoesDaAutomacao from "./AbaVersoesDaAutomacao";
import EtapaEntao from "./EtapaEntao";
import EtapaQuando from "./EtapaQuando";
import EtapaSe from "./EtapaSe";
import JanelaDePublicar from "./JanelaDePublicar";
import PainelDaAutomacao from "./PainelDaAutomacao";
import { SeloDaAutomacao } from "./PecasDaAutomacao";
import { CHAVE_DAS_AUTOMACOES } from "./useMesaDaAutomacao";
import useChatDaTela from "@/hooks/useChatDaTela";
import { acertarAcoes, acompanharTexto } from "@/domain/makAutomacoes/editor";
import { situacaoDaAutomacao } from "@/domain/makAutomacoes/lista";
import { ROTULO_DA_SITUACAO } from "@/domain/makAutomacoes/palavras";
import { fraseDaRecusa, ligarAutomacao, listarAutomacoes } from "@/services/makAutomacoesService";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { avisar, confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { usePublishMobileShell } from "@/lib/mobileShellContext";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

const Simular = ICONE_DA_ACAO.testar.web;
const Ligar = ICONE_DA_ACAO.salvar.web;
const ABAS = [
  { id: "montar", get rotulo() { return t("automation.montar", "Montar"); } },
  { id: "historico", get rotulo() { return t("common.historico", "Histórico"); } },
  { id: "versoes", get rotulo() { return t("automation.versoes", "Versões"); } },
];

/**
 * Uma automação aberta: montar com a simulação ao lado, o que ela já fez e as versões.
 * @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao, empresaId: string, aoVoltar: (o?: { descartar?: boolean }) => void, aoArquivar: () => void }} props
 */
export default function DetalheDaAutomacao({ mesa, empresaId, aoVoltar, aoArquivar }) {
  const cliente = useQueryClient();
  const chat = useChatDaTela();
  const [aba, setAba] = useState("montar");
  const [publicando, setPublicando] = useState(false);
  // A que já diz quando roda se lê em palavras; as etapas só abrem para quem quer mudar.
  const [mudando, setMudando] = useState(!mesa.doc.quando || !mesa.doc.entao?.length);
  const linhas = useQuery({ queryKey: [CHAVE_DAS_AUTOMACOES, "linhas", empresaId], queryFn: () => listarAutomacoes(empresaId) });
  const linha = linhas.data?.find((l) => l.id === mesa.id) ?? null;
  // A lista não veio: o que está publicado se sabe pela própria automação; se está ligada nesta fazenda, não.
  const semLista = !linha && !linhas.isPending && Boolean(mesa.gravada) && situacaoDaAutomacao(mesa.gravada.definicao) !== "rascunho";
  const situacao = linha?.situacao ?? (semLista ? situacaoDaAutomacao(mesa.gravada.definicao) : "rascunho");
  const nome = String(mesa.doc.nome || t("automation.semNome", "Automação sem nome"));
  const ocupada = Boolean(mesa.ocupada);
  usePublishMobileShell({ editing: false, pendente: mesa.pendente && Boolean(mesa.gravada || mesa.doc.quando), migalha: nome, subtitle: ROTULO_DA_SITUACAO[situacao], onBack: aoVoltar });

  /** Muda o rascunho; quando muda o que ela olha, os textos e a categoria acompanham; quando muda a condição, só o texto que é sugestão. @param {any[]} alteracoes @param {boolean} [acertar] */
  const mudar = (alteracoes, acertar = false) => {
    const antes = mesa.doc;
    const novo = mesa.mudar(alteracoes);
    mesa.mudar(acertar ? acertarAcoes(novo, mesa.existe, antes) : acompanharTexto(novo, mesa.existe, antes));
  };
  const oQueFalta = async (/** @type {string} */ titulo) => { setAba("montar"); setMudando(true); await avisar(titulo, mesa.problemas[0].mensagem); };
  const simular = async () => {
    if (mesa.problemas.length) { await oQueFalta(t("automation.faltaParaSimular", "Falta para simular")); return; }
    setAba("montar");
    const r = await mesa.simular();
    if (!r.ok) await avisar(t("automation.naoSimulou", "Não deu para simular"), r.mensagem ?? "");
    else document.querySelector('[data-testid="automacao-simulacao"]')?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  const abrirPublicar = async () => {
    if (mesa.problemas.length) { await oQueFalta(t("automation.faltaParaPublicar", "Falta para publicar")); return; }
    // Sem saber se está ligada, publicar poderia religar o que alguém desligou.
    if (mesa.id && !linhas.data) {
      const r = await linhas.refetch();
      if (!r.data) { await avisar(t("automation.naoPublicou", "Não foi publicada"), fraseDaRecusa(r.error, t("automation.confiraAInternet", "Confira a internet e tente de novo."))); return; }
    }
    setPublicando(true);
  };
  // Quem escolheu uma pronta vê logo o que ela acharia, sem ter de pedir.
  useEffect(() => { if (!mesa.id && !mudando && !mesa.problemas.length) void mesa.simular(); }, []);
  /** A que ainda não está em uso liga num toque: o que ela faz já está escrito na tela. */
  const ligarJa = async () => { if (mesa.problemas.length) await oQueFalta(t("automation.faltaParaLigar", "Falta para ligar")); else await publicar(true); };
  const publicar = async (/** @type {boolean} */ ligar) => {
    const r = await mesa.publicar(ligar);
    setPublicando(false);
    if (r.ok) notifySuccess(ligar ? t("automation.publicadaELigada", "Publicada e ligada") : t("automation.publicada", "Publicada"), ligar ? undefined : t("automation.ligueQuandoQuiser", "Ligue quando quiser que ela comece."));
    else await avisar(t("automation.naoPublicou", "Não foi publicada"), r.mensagem ?? "");
  };
  const salvar = async () => {
    const r = await mesa.salvar();
    if (r.ok) notifySuccess(t("automation.rascunhoSalvo", "Rascunho salvo"));
    else await avisar(t("automation.naoSalvou", "Não foi salvo"), r.mensagem ?? "");
  };
  const carregarAtual = async () => {
    const ok = await confirmar({ titulo: t("reports.carregarAtualPergunta", "Carregar a versão atual?"), descricao: t("reports.carregarAtualNota", "O que você montou e não guardou se perde."), textoConfirmar: t("reports.carregar", "Carregar"), perigo: true });
    if (ok) mesa.descartar();
  };
  const trocar = async (/** @type {boolean} */ ativo) => {
    try {
      await ligarAutomacao({ id: /** @type {string} */ (mesa.id), empresaId, ativo });
    } catch (e) {
      notifyWarning(t("automation.naoDeu", "Não deu para mudar"), fraseDaRecusa(e, t("automation.confiraAInternet", "Confira a internet e tente de novo.")));
    } finally {
      await cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES] });
    }
  };

  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className={cn("mk-studio mk-aut", chat.aberto && "is-com-chat")} data-testid="automacao-detalhe">
        <div className="mk-studio__topo">
          <h2 className="mk-studio__nome">{nome}</h2>
          {situacao === "ligada" || situacao === "desligada" || (linhas.isPending && mesa.id) ? null : <SeloDaAutomacao situacao={situacao} />}
          {linha?.publicada ? <label className="mk-aut__ligada"><span>{t("automation.ligada", "Ligada")}</span><B1Switch checked={situacao === "ligada"} onChange={(/** @type {boolean} */ v) => void trocar(v)} ariaLabel={t("automation.ligarNestaFazenda", "Ligar nesta fazenda")} testId="automacao-ligar" /></label> : null}
          <div className="mk-studio__acoes">
            <button type="button" className="tb-btn tb-btn-gray" onClick={() => void simular()} disabled={ocupada} data-testid="automacao-simular"><Simular className="h-4 w-4" aria-hidden /> {mesa.ocupada === "simular" ? t("automation.simulando", "Simulando…") : t("automation.verOQueAcharia", "Ver o que acharia")}</button>
            {!linha?.publicada && !semLista ? <button type="button" className="tb-btn tb-btn-green" onClick={() => void ligarJa()} disabled={ocupada || (Boolean(mesa.id) && linhas.isPending)} data-testid="automacao-publicar"><Ligar className="h-4 w-4" aria-hidden /> {mesa.ocupada === "publicar" ? t("automation.ligando", "Ligando…") : t("automation.ligar", "Ligar")}</button>
              : mesa.pendente || !mesa.gravada?.publicacao?.igual ? <button type="button" className="tb-btn tb-btn-green" onClick={() => void abrirPublicar()} disabled={ocupada} data-testid="automacao-publicar"><Ligar className="h-4 w-4" aria-hidden /> {t("studio.atualizar", "Atualizar")}</button> : null}
          </div>
        </div>
        {linha?.erro ? <div className="mk-studio__aviso" role="status" data-testid="automacao-erro"><span>{situacao === "parou" ? t("automation.parouPor", "Ela parou: {{motivo}}", { motivo: linha.erro }) : t("automation.falhouPor", "A última vez não rodou: {{motivo}}", { motivo: linha.erro })}</span></div> : null}
        {semLista ? <div className="mk-studio__aviso" role="status" data-testid="automacao-sem-lista"><span>{t("automation.naoSeiSeLigada", "Não deu para ver se ela está ligada nesta fazenda.")}</span><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void linhas.refetch()} disabled={linhas.isFetching} /></div> : null}
        {mesa.mudouPorFora ? (
          <div className="mk-studio__aviso" role="alert" data-testid="automacao-mudou-por-fora">
            <span>{t("automation.mudouPorFora", "Esta automação mudou por fora. O que você montou continua aqui.")}</span>
            <Botao rotulo={t("common.ficarComAMinha", "Ficar com a minha")} onClick={mesa.manter} disabled={ocupada} />
            <Botao rotulo={t("reports.carregarAtual", "Carregar a versão atual")} onClick={() => void carregarAtual()} disabled={ocupada} />
          </div>
        ) : mesa.pendente && (mesa.id || mudando) ? (
          <div className="mk-studio__aviso" role="status" data-testid="automacao-pendente">
            <span>{mesa.id ? t("automation.mudancasSemSalvar", "Há mudanças que ainda não foram salvas. O que está publicado não muda.") : t("automation.aindaNaoSalva", "Esta automação ainda não foi salva.")}</span>
            {mesa.id ? <Botao rotulo={t("automation.descartar", "Descartar")} onClick={mesa.descartar} disabled={ocupada} /> : null}
            <button type="button" className="tb-btn tb-btn-green" onClick={() => void salvar()} disabled={ocupada} data-testid="automacao-salvar">{mesa.ocupada === "guardar" ? t("common.salvando", "Salvando…") : t("automation.salvarRascunho", "Salvar rascunho")}</button>
          </div>
        ) : null}
        {mesa.id ? <div className="mk-studio__abas" role="tablist" aria-label={t("automation.partesDaAutomacao", "Partes da automação")}>
          {ABAS.map((a) => <button key={a.id} type="button" role="tab" id={`automacao-aba-${a.id}`} aria-selected={aba === a.id} aria-controls="automacao-corpo" onClick={() => setAba(a.id)}>{a.rotulo}</button>)}
        </div> : null}
        <div className="mk-studio__corpo" role="tabpanel" id="automacao-corpo" aria-labelledby={`automacao-aba-${aba}`}>
          {aba === "montar" ? (
            <div className={cn("mk-aut__mesa", !mudando && "is-resumo")}>
              {mudando ? null : <div className="mk-studio__cab-acoes"><Botao rotulo={t("automation.mudarDetalhes", "Mudar")} onClick={() => setMudando(true)} testId="automacao-mudar" /></div>}
              {mudando ? <div className="mk-aut__etapas" {...paradoEnquanto(mesa.gravando)}><EtapaQuando mesa={mesa} mudar={mudar} /><EtapaSe mesa={mesa} mudar={mudar} /><EtapaEntao mesa={mesa} mudar={mudar} /></div> : null}
              <PainelDaAutomacao mesa={mesa} />
            </div>
          ) : null}
          {aba === "historico" ? <AbaHistorico andamentoId={linha?.andamento_id ?? null} empresaId={empresaId} daLista={linha ? null : linhas} /> : null}
          {aba === "versoes" ? <AbaVersoesDaAutomacao mesa={mesa} empresaId={empresaId} aoArquivar={aoArquivar} /> : null}
        </div>
      </div>
      {publicando ? <JanelaDePublicar mesa={mesa} empresaId={empresaId} ligada={!linha?.publicada || situacao === "ligada"} jaPublicada={Boolean(linha?.publicada)} aoFechar={() => setPublicando(false)} aoPublicar={(l) => void publicar(l)} /> : null}
    </CadastroWorkspace>
  );
}

/** Enquanto abre, ou quando não abriu. @param {{ erro: unknown, aoVoltar: (o?: { descartar?: boolean }) => void, tentar: () => void }} props */
export function AutomacaoFechada({ erro, aoVoltar, tentar }) {
  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className="mk-studio"><div className="mk-studio__cartao" role="status">
        {erro ? <><Nota>{fraseDaRecusa(erro, t("automation.naoAbriu", "Não foi possível abrir. Confira a internet e tente de novo."))}</Nota><div className="mk-studio__acoes"><Botao rotulo={t("common.voltar", "Voltar")} onClick={aoVoltar} /><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={tentar} /></div></> : <Nota>{t("common.carregando", "Carregando…")}</Nota>}
      </div></div>
    </CadastroWorkspace>
  );
}
