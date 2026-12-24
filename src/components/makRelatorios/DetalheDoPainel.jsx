import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Campos, Escolha } from "@/components/makAutomacoes/PecasDaAutomacao";
import { Botao, Cartao, Linha, Linhas, MenuDaLinha, Nota, paradoEnquanto } from "@/components/makStudio/PecasDoStudio";
import VersoesDaDefinicao from "@/components/makStudio/VersoesDaDefinicao";
import JanelaDeIncluir from "./JanelaDeIncluir";
import MeuPainel from "./MeuPainel";
import { DatasDoPeriodo, SeloDoRelatorio, escolhaDoPeriodo, escolhasDePeriodo } from "./PecasDoRelatorio";
import { avisarQueMudouOPainel } from "./useMesaDoPainel";
import { semInternet, useMontadorDoRelatorio } from "./useMesaDoRelatorio";
import { periodoDoTipo } from "@/domain/makRelatorios/editor";
import { situacaoDo } from "@/domain/makRelatorios/lista";
import { blocosDoPainel, chaveDaParte, vizinhosDaParte } from "@/domain/makRelatorios/meuPainel";
import { excluirGuardado, fraseDaRecusa, mudarSituacao, voltarParaVersao } from "@/services/makPaineisService";
import { ICONE_DA_ACAO, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { hojeNoFuso } from "@/lib/diaCivil";
import { avisar, confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess } from "@/lib/maikeNotify";
import { usePublishMobileShell } from "@/lib/mobileShellContext";
import { t } from "@/lib/i18n";
import { LIMITES_PAINEL } from "../../../compartilhado/plataforma/paineis/index.js";

const Publicar = ICONE_DA_ACAO.publicar.web;
const SoEu = ICONE_DA_ACAO.conta.web;
const Novo = ICONE_DA_ACAO.novo.web;
const DE_CADA_UM = "de_cada_um";

/**
 * Um painel aberto para montar: o próprio painel, com os dados de agora, e o menu de cada parte.
 * @param {{ mesa: import("./useMesaDoPainel").MesaDoPainel, empresaId: string, aoVoltar: (o?: { descartar?: boolean }) => void, aoSair: () => void }} props `aoSair`: volta aos painéis sem perguntar
 */
export default function DetalheDoPainel({ mesa, empresaId, aoVoltar, aoSair }) {
  const cliente = useQueryClient();
  const montador = useMontadorDoRelatorio();
  const [aba, setAba] = useState("montar");
  const [incluindo, setIncluindo] = useState(false);
  const [titulo, setTitulo] = useState(/** @type {{ id: string|null, texto: string }|null} */ (null));
  /** As datas ao contrário ficam só na tela: a pessoa pode estar no meio de trocar as duas. */
  const [torto, setTorto] = useState(/** @type {any} */ (null));
  const { doc, mudar } = mesa;
  const { fora } = blocosDoPainel(doc, mesa.relatorios, mesa.indicadores);
  const invertido = Boolean(torto) && doc.periodo?.tipo === "intervalo";
  const { definicao = null } = mesa.gravado ?? {};
  const guardado = Boolean(mesa.gravado) && !definicao;
  const situacao = definicao ? situacaoDo(definicao) : guardado ? "so_eu" : "rascunho";
  const nome = String(doc.nome || t("reports.painelSemNome", "Painel sem nome"));
  const ocupada = Boolean(mesa.ocupada);
  usePublishMobileShell({ editing: false, pendente: mesa.pendente, migalha: nome, subtitle: t("reports.painel", "Painel"), onBack: aoVoltar });

  const semFalta = async (/** @type {boolean} */ paraTodos) => {
    // Com as datas ao contrário na tela, o que se guardaria é o período de antes.
    const [falta] = invertido ? [{ mensagem: t("reports.periodoInvertido", "O fim vem antes do começo.") }] : mesa.problemasDe(paraTodos);
    if (!falta) return true;
    setAba("montar");
    await avisar(t("reports.falta", "Falta alguma coisa"), falta.mensagem);
    return false;
  };
  const guardar = async () => {
    if (!(await semFalta(false))) return;
    const r = await mesa.guardar();
    if (r.ok) notifySuccess(t("reports.guardado", "Guardado só para você")); else await avisar(t("automation.naoSalvou", "Não foi salvo"), r.mensagem ?? "");
  };
  const publicar = async () => {
    if (!(await semFalta(true))) return;
    if (!(await confirmar({ titulo: t("reports.publicarPainel", "Publicar {{nome}} para todos?", { nome }), descricao: t("reports.publicarPainelNota", "Quem abre vê só as partes com dados que já pode ver."), textoConfirmar: t("automation.publicar", "Publicar") }))) return;
    const r = await mesa.publicar();
    if (r.ok) notifySuccess(t("reports.publicado", "Publicado para todos")); else await avisar(t("automation.naoPublicou", "Não entrou em uso"), r.mensagem ?? "");
  };
  const descartar = () => { setTorto(null); mesa.descartar(); };
  const carregarAtual = async () => {
    if (await confirmar({ titulo: t("reports.carregarAtualPergunta", "Carregar a versão atual?"), descricao: t("reports.carregarAtualNota", "O que você montou e não guardou se perde."), textoConfirmar: t("reports.carregar", "Carregar"), perigo: true })) descartar();
  };
  const excluir = async () => {
    if (!(await confirmar({ titulo: t("reports.excluirPergunta", "Excluir {{nome}}?", { nome }), descricao: t("reports.excluirPainelNota", "O painel sai da sua lista. Os relatórios dele continuam."), textoConfirmar: t("common.excluir", "Excluir"), perigo: true }))) return;
    try { await excluirGuardado(/** @type {string} */ (mesa.chave)); } catch (e) { await avisar(t("reports.naoExcluiu", "Não foi excluído"), fraseDaRecusa(e, semInternet())); return; }
    aoSair();
    await avisarQueMudouOPainel(cliente);
  };

  /** O menu de uma parte: o lugar, o jeito e tirar. @param {any} p @param {string} nomeDela */
  const acaoDe = (p, nomeDela) => {
    const { antes, depois } = vizinhosDaParte(doc, fora, p.id);
    const para = (/** @type {number} */ onde) => () => mudar([{ op: "mover_parte", id: p.id, para: onde }]);
    // Sem gráfico no relatório, só há a tabela para mostrar.
    const semGrafico = p.tipo === "relatorio" && mesa.relatorios.find((l) => l.id === chaveDaParte(p))?.grafico === false;
    const jeito = p.tipo !== "relatorio" ? [] : [
      ...(semGrafico ? [] : [p.mostra === "tabela" ? { id: "grafico", titulo: t("reports.mostrarGrafico", "Mostrar o gráfico"), fazer: () => mudar([{ op: "mudar_parte", id: p.id, parte: { mostra: "grafico" } }]) } : { id: "tabela", titulo: t("reports.mostrarTabela", "Mostrar a tabela"), fazer: () => mudar([{ op: "mudar_parte", id: p.id, parte: { mostra: "tabela" } }]) }]),
      p.largura === "inteira" ? { id: "meia", titulo: t("reports.meiaLargura", "Meia largura"), fazer: () => mudar([{ op: "mudar_parte", id: p.id, parte: { largura: "meia" } }]) } : { id: "inteira", titulo: t("reports.larguraInteira", "Largura inteira"), fazer: () => mudar([{ op: "mudar_parte", id: p.id, parte: { largura: "inteira" } }]) },
    ];
    return (
      <MenuDaLinha
        rotulo={t("reports.opcoesDe", "Opções de {{nome}}", { nome: nomeDela })}
        itens={[
          ...(p.tipo === "titulo" ? [{ id: "texto", titulo: t("reports.mudarTexto", "Mudar o texto"), simbolo: sfDaAcao("editar"), fazer: () => setTitulo({ id: p.id, texto: p.texto }) }] : []),
          ...jeito,
          ...(antes !== null ? [{ id: "antes", titulo: t("reports.moverAntes", "Mover para antes"), fazer: para(antes) }, { id: "primeiro", titulo: t("reports.moverParaOComeco", "Mover para o começo"), fazer: para(0) }] : []),
          ...(depois !== null ? [{ id: "depois", titulo: t("reports.moverDepois", "Mover para depois"), fazer: para(depois) }] : []),
          { id: "tirar", titulo: t("reports.tirarDoPainel", "Tirar do painel"), destrutivo: true, simbolo: sfDaAcao("excluir"), fazer: () => mudar([{ op: "tirar_parte", id: p.id }]) },
        ]}
      />
    );
  };
  const trocarPeriodo = (/** @type {string} */ v) => { setTorto(null); mudar([{ op: "definir_periodo", periodo: v === DE_CADA_UM ? null : periodoDoTipo(v, doc.periodo, hojeNoFuso(undefined)) }]); };
  const publicada = definicao && situacao === "todos" && mesa.gravado?.publicacao?.igual && !mesa.pendente;
  const podePublicar = mesa.pode.publicar && mesa.pode.montar && !publicada;
  const cheio = doc.partes.length >= LIMITES_PAINEL.partes;
  const abas = [{ id: "montar", rotulo: t("automation.montar", "Montar") }, ...(mesa.gravado ? [{ id: "versoes", rotulo: definicao ? t("automation.versoes", "Versões") : t("automation.uso", "Uso") }] : [])];
  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className="mk-studio mk-aut mk-rel" data-testid="painel-detalhe">
        <div className="mk-studio__topo">
          <h2 className="mk-studio__nome">{nome}</h2>
          <SeloDoRelatorio situacao={situacao} />
          <div className="mk-studio__acoes">
            {definicao && !mesa.pode.montar ? null : !guardado || mesa.pendente ? <button type="button" className="tb-btn tb-btn-gray" onClick={() => void guardar()} disabled={ocupada} data-testid="painel-guardar"><SoEu className="h-4 w-4" aria-hidden /> {mesa.ocupada === "guardar" ? t("common.salvando", "Salvando…") : t("reports.guardarParaMim", "Só para mim")}</button> : null}
            {podePublicar ? <button type="button" className="tb-btn tb-btn-gray" onClick={() => void publicar()} disabled={ocupada} data-testid="painel-publicar"><Publicar className="h-4 w-4" aria-hidden /> {mesa.ocupada === "publicar" ? t("automation.publicando", "Publicando…") : t("reports.paraTodos", "Para todos")}</button> : null}
          </div>
        </div>
        {mesa.mudouPorFora ? (
          <div className="mk-studio__aviso" role="alert" data-testid="painel-mudou-por-fora">
            <span>{t("reports.painelMudouPorFora", "Este painel mudou por fora. O que você montou continua aqui.")}</span>
            <Botao rotulo={t("common.ficarComAMinha", "Ficar com a minha")} onClick={mesa.manter} disabled={ocupada} />
            <Botao rotulo={t("reports.carregarAtual", "Carregar a versão atual")} onClick={() => void carregarAtual()} disabled={ocupada} />
          </div>
        ) : mesa.pendente && mesa.chave ? (
          <div className="mk-studio__aviso" role="status" data-testid="painel-pendente">
            <span>{t("reports.mudancasSemGuardar", "Há mudanças que ainda não foram guardadas. O que está guardado não muda.")}</span>
            <Botao rotulo={t("automation.descartar", "Descartar")} onClick={descartar} disabled={ocupada} />
          </div>
        ) : null}
        {abas.length > 1 ? <div className="mk-studio__abas" role="tablist" aria-label={t("reports.partesDoPainel", "Partes do painel")}>{abas.map((a) => <button key={a.id} type="button" role="tab" id={`painel-aba-${a.id}`} aria-selected={aba === a.id} aria-controls="painel-corpo" onClick={() => setAba(a.id)}>{a.rotulo}</button>)}</div> : null}
        <div className="mk-studio__corpo" role={abas.length > 1 ? "tabpanel" : undefined} id="painel-corpo" aria-labelledby={abas.length > 1 ? `painel-aba-${aba}` : undefined}>
          {aba === "montar" ? (
            <div className="mk-pnl" {...paradoEnquanto(mesa.gravando)}>
              <Cartao titulo={t("reports.oPainel", "O painel")}>
                <Campos>
                  <CampoTexto label={t("common.nome", "Nome")} value={doc.nome ?? ""} onChange={(/** @type {string} */ v) => mudar([{ op: "definir_dados", dados: { nome: v } }])} required keepCase maxLength={LIMITES_PAINEL.nome} span={6} testId="painel-nome" />
                  <Escolha label={t("automation.periodo", "Período")} value={escolhaDoPeriodo(doc.periodo) || DE_CADA_UM} onChange={trocarPeriodo} span={6} options={[{ value: DE_CADA_UM, label: t("reports.oDeCadaUm", "O de cada um") }, ...escolhasDePeriodo(doc.periodo)]} />
                  {doc.periodo?.tipo === "intervalo" ? <DatasDoPeriodo periodo={torto ?? doc.periodo} span={6} onChange={(periodo) => { const invertido = periodo.de > periodo.ate; setTorto(invertido ? periodo : null); if (!invertido) mudar([{ op: "definir_periodo", periodo }]); }} /> : null}
                </Campos>
                {invertido ? <p role="alert" className="mg-b1-field-msg">{t("reports.periodoInvertido", "O fim vem antes do começo.")}</p> : null}
              </Cartao>
              <div className="mk-studio__acoes">
                <Botao rotulo={t("reports.incluir", "Incluir")} comMais onClick={() => setIncluindo(true)} testId="painel-incluir" />
                <Botao rotulo={t("reports.tituloDeParte", "Título")} comMais onClick={() => setTitulo({ id: null, texto: "" })} disabled={cheio} testId="painel-incluir-titulo" />
              </div>
              {doc.partes.length ? <MeuPainel doc={doc} empresaId={empresaId} periodo={doc.periodo} acaoDe={acaoDe} /> : <div className="mk-studio__cartao"><Nota>{t("reports.painelVazio", "Toque em Incluir e escolha os relatórios e os indicadores que ficam juntos aqui.")}</Nota></div>}
            </div>
          ) : definicao ? (
            <VersoesDaDefinicao
              gravada={mesa.gravado} pendente={mesa.pendente} travada={ocupada} testId="painel-versoes" empresaId={empresaId} pode={mesa.pode} aoArquivar={aoSair} aoMudar={() => avisarQueMudouOPainel(cliente)}
              porta={{ voltar: (d, numero) => voltarParaVersao(d, numero, empresaId), situacao: (d, s) => mudarSituacao(d, s, empresaId), frase: (e) => fraseDaRecusa(e, semInternet()) }}
              textos={{
                voltar: (numero) => t("reports.voltarNota", "O rascunho passa a ser o da versão {{numero}}. O que todos abrem não muda até você publicar.", { numero }),
                tirar: t("reports.tirarDeUsoNota", "Ele some da lista de todos. Publicar de novo o traz de volta."), tirarDetalhe: t("reports.tirarDeUsoDetalhe", "Some da lista de todos e continua na sua."),
                arquivar: t("reports.arquivarPainelNota", "Ele sai da lista e não recebe mais versões. Os relatórios dele continuam."), arquivarDetalhe: t("reports.arquivarDetalhe", "Sai da lista de todos e da sua."),
              }}
            />
          ) : <Cartao titulo={t("automation.uso", "Uso")}><Linhas><Linha nome={t("reports.excluir", "Excluir")} detalhe={t("reports.soVoceAbrePainel", "Só você abre este painel.")} lado={<Botao rotulo={t("reports.excluir", "Excluir")} onClick={() => void excluir()} disabled={ocupada} testId="painel-excluir" />} /></Linhas></Cartao>}
        </div>
      </div>
      {incluindo ? <JanelaDeIncluir doc={doc} relatorios={mesa.relatorios} indicadores={mesa.indicadores} listas={mesa.listas} nomeDosDados={(f) => montador.data?.existe.fontes[f ?? ""]?.nome ?? ""} mudar={mudar} aoFechar={() => setIncluindo(false)} /> : null}
      {titulo ? (
        <B1Janela
          aberto onFechar={() => setTitulo(null)} titulo={t("reports.tituloNoPainel", "Título no painel")} testId="painel-janela-titulo"
          rodape={(
            <>
              <button type="button" className="tb-btn tb-btn-gray" onClick={() => setTitulo(null)}>{t("common.cancelar", "Cancelar")}</button>
              <button type="button" className="tb-btn tb-btn-green" disabled={!titulo.texto.trim()} onClick={() => { const texto = titulo.texto.trim(); mudar([titulo.id ? { op: "mudar_parte", id: titulo.id, parte: { texto } } : { op: "incluir_parte", parte: { tipo: "titulo", texto } }]); setTitulo(null); }}>{t("common.aplicar", "Aplicar")}</button>
            </>
          )}
        >
          <Campos><CampoTexto label={t("reports.texto", "Texto")} value={titulo.texto} onChange={(/** @type {string} */ texto) => setTitulo({ ...titulo, texto })} required keepCase maxLength={LIMITES_PAINEL.titulo} span={12} testId="painel-titulo-texto" /></Campos>
          <Nota>{t("reports.tituloNoPainelNota", "Separa o painel em partes, como Rebanho e Dinheiro. Entra no fim; mude de lugar pelo menu dele.")}</Nota>
        </B1Janela>
      ) : null}
    </CadastroWorkspace>
  );
}
