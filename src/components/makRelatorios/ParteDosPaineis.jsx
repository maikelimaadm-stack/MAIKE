import React, { useCallback, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { AutomacaoFechada } from "@/components/makAutomacoes/DetalheDaAutomacao";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import JanelaDosArquivados from "@/components/makStudio/JanelaDosArquivados";
import { useParteAberta } from "@/components/makStudio/useParteAberta";
import DetalheDoPainel from "./DetalheDoPainel";
import FolhaDoPainel from "./FolhaDoPainel";
import MeuPainel from "./MeuPainel";
import PainelDaFonte from "./PainelDaFonte";
import { Pilula, PilulaDePeriodo } from "./PecasDoRelatorio";
import { querSair } from "./useAbrirRegistro";
import { useMesaDoPainel } from "./useMesaDoPainel";
import { CHAVE_DOS_RELATORIOS, semInternet, useMontadorDoRelatorio } from "./useMesaDoRelatorio";
import PilulaSoDe, { useNomesDoRecorte } from "./PilulaSoDe";
import { separaPor } from "./SoDeUm";
import { useIndicadoresQueVe, usePaineis, useRelatoriosDaFazenda } from "./usePaineis";
import { opcoesDeDados } from "@/domain/makRelatorios/editor";
import { aceitosDoPainel, blocosDoPainel, paraVer } from "@/domain/makRelatorios/meuPainel";
import { copiaDoDocumento } from "@/domain/makStudio/documento";
import { fraseDaRecusa, listarArquivados, trazerDeVolta } from "@/services/makPaineisService";
import { ICONE_DA_ACAO, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { t } from "@/lib/i18n";
import { painelVazio } from "../../../compartilhado/plataforma/paineis/index.js";

const Editar = ICONE_DA_ACAO.editar.web;
const Mais = ICONE_DA_ACAO.maisOpcoes.web;

/** Os módulos criados vêm primeiro: é para eles que não há outra tela com números. @param {any} existe */
const dadosDoPainel = (existe) => { const todos = opcoesDeDados(existe); const criado = (/** @type {{ value: string }} */ o) => existe.fontes[o.value].modulo === "studio"; return [...todos.filter(criado), ...todos.filter((o) => !criado(o))]; };

/** O que a folha impressa mostra. */
const CHEGAM_ANTES = ["painel", "indicadores-do-painel", "linhas", "indicadores-que-ve", "montador", "nomes-do-recorte"];

/** O painel do endereço, com a mesa dele. @param {{ chave: string|null, novo: any, empresaId: string, aoGuardar: (chave: string) => void, aoVoltar: (o?: { descartar?: boolean }) => void, aoSair: () => void, pendente: React.MutableRefObject<boolean> }} props */
function Aberto({ chave, novo, empresaId, aoGuardar, aoVoltar, aoSair, pendente }) {
  const mesa = useMesaDoPainel({ chave, novo, empresaId, aoGuardar });
  pendente.current = mesa.pendente;
  if (mesa.carregando || !mesa.doc) return <AutomacaoFechada erro={mesa.erro} aoVoltar={aoVoltar} tentar={mesa.tentarDeNovo} />;
  return <DetalheDoPainel mesa={mesa} empresaId={empresaId} aoVoltar={aoVoltar} aoSair={aoSair} />;
}

/** Um painel dela aberto para ver, no período e só da máquina, do produto ou do depósito que ela escolher agora. @param {{ linha: import("@/domain/makRelatorios/meuPainel").LinhaDoPainel, empresaId: string, alto: React.ReactNode, lado: React.ReactNode, folha: import("./FolhaDoPainel").OQueImprimir|null }} props */
function Vendo({ linha, empresaId, alto, lado, folha }) {
  const [periodo, setPeriodo] = useState(linha.documento.periodo);
  const [recorte, setRecorte] = useState(/** @type {Record<string, string>} */ ({}));
  const nomes = useNomesDoRecorte(empresaId, recorte);
  const relatorios = useRelatoriosDaFazenda(empresaId).data;
  const indicadores = useIndicadoresQueVe(empresaId).data;
  const aceitos = relatorios && indicadores ? separaPor(aceitosDoPainel(blocosDoPainel(linha.documento, relatorios, indicadores).blocos, indicadores)) : [];
  return (
    <div className="mk-pnl" data-testid="painel-aberto">
      <div className="mk-rel__pilulas">{alto}{periodo ? <PilulaDePeriodo periodo={periodo} onChange={setPeriodo} /> : null}{aceitos.length ? <PilulaSoDe aceitos={aceitos} recorte={recorte} nomes={nomes} empresaId={empresaId} onChange={setRecorte} /> : null}{lado}</div>
      <MeuPainel doc={linha.documento} empresaId={empresaId} periodo={periodo} recorte={recorte} />
      {folha ? <FolhaDoPainel folha={folha} periodo={periodo} soDe={nomes}><MeuPainel doc={linha.documento} empresaId={empresaId} periodo={periodo} recorte={recorte} /></FolhaDoPainel> : null}
    </div>
  );
}

/**
 * Os painéis: os que a pessoa montou ou recebeu (`&meu=<chave>`), e o pronto de cada lista de dados (`&de=<lista>`). Montar abre em
 * `&painel=<chave>`.
 * @param {{ alto: React.ReactNode, empresaId: string, abrir: (chave: string) => void, comecarCom: (documento: any) => void }} props
 */
export default function ParteDosPaineis({ alto, empresaId, abrir, comecarCom }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const { search } = useLocation();
  const montador = useMontadorDoRelatorio();
  const paineis = usePaineis(empresaId);
  const parte = useParteAberta({ chave: "painel", querSair });
  const [arquivados, setArquivados] = useState(false);
  const [folhaEm, setFolhaEm] = useState("");
  const aoFim = useCallback(() => setFolhaEm(""), []);
  /** Enquanto há número, lista ou nome chegando, a folha sairia pela metade. */
  const chegando = useIsFetching({ predicate: (q) => q.queryKey[0] === CHAVE_DOS_RELATORIOS && CHEGAM_ANTES.includes(String(q.queryKey[1])) }) > 0;
  /** O que ela acabou de montar é o que aparece quando volta. */
  const montado = useRef(/** @type {string|null} */ (null));
  if (parte.id) montado.current = parte.id;
  if (!parte.naLista) return <Aberto key={`${empresaId}.${parte.id ?? "novo"}`} chave={parte.id} novo={parte.nova} empresaId={empresaId} pendente={parte.pendente} aoGuardar={parte.guardou} aoVoltar={(o) => void parte.voltar(o)} aoSair={parte.paraALista} />;

  const meus = paraVer(paineis.data?.linhas ?? []);
  // O rascunho que só quem monta vê não abre para ver: vai direto para a mesa.
  const rascunhos = (paineis.data?.linhas ?? []).filter((l) => !meus.includes(l));
  const opcoes = montador.data ? dadosDoPainel(montador.data.existe) : [];
  const q = new URLSearchParams(search);
  const [pedida, meu] = [q.get("de"), q.get("meu")];
  // Sem nada no endereço, o primeiro dela; quem não tem nenhum começa pelo pronto.
  const linha = meus.find((l) => l.id === montado.current) ?? (pedida ? null : meus.find((l) => l.id === meu) ?? meus[0] ?? null);
  const fonte = pedida ?? opcoes[0]?.value ?? "";
  const nome = linha?.nome ?? opcoes.find((o) => o.value === fonte)?.label ?? "";
  const ir = (/** @type {Record<string, string>} */ o) => navegar(`?${new URLSearchParams({ parte: "relatorios", ver: "paineis", ...o })}`, { replace: true });
  const escolher = (/** @type {string} */ id) => {
    montado.current = null;
    const [de, chave] = [id.slice(0, 2), id.slice(2)]; if (de === "r:") parte.abrir(chave); else ir(de === "m:" ? { meu: chave } : { de: chave });
  };
  const novo = () => parte.comecarCom(painelVazio(t("reports.novoPainel", "Novo painel")));
  const escolha = (
    <Pilula
      rotulo={t("reports.painelDe", "Painel de")} valor={nome || t("reports.escolha", "Escolha")} testId="painel-dados" aoEscolher={escolher}
      itens={[
        ...meus.map((l) => ({ id: `m:${l.id}`, titulo: l.nome, marcado: l === linha })),
        ...rascunhos.map((l) => ({ id: `r:${l.id}`, titulo: t("reports.painelRascunho", "{{nome}} (rascunho)", { nome: l.nome }), marcado: false })),
        ...opcoes.map((o) => ({ id: `d:${o.value}`, titulo: o.label, marcado: !linha && o.value === fonte })),
      ]}
    />
  );
  const doTodos = linha?.id.startsWith("d:");
  const podeMontar = linha && (!doTodos || paineis.data?.pode.montar);
  /** Sem a lista, não se sabe se ela tem painéis: o pronto só aparece se foi ele que ela pediu. */
  const naoVeio = paineis.error && !paineis.data;
  const folha = folhaEm ? { nome, em: folhaEm, aoFim } : null;
  const mais = [
    ...(nome && podeImprimirEExportar() ? [{ id: "imprimir", titulo: t("common.imprimir", "Imprimir"), simbolo: sfDaAcao("imprimir"), desativado: chegando || Boolean(folha) }] : []),
    ...(linha ? [{ id: "duplicar", titulo: t("common.duplicar", "Duplicar"), simbolo: sfDaAcao("duplicar") }] : []),
    ...(paineis.data?.pode.publicar ? [{ id: "arquivados", titulo: t("automation.avisosArquivados", "Arquivados"), simbolo: "archivebox" }] : []),
  ];
  const lado = (
    <>
      {podeMontar ? <button type="button" className="tb-btn tb-btn-gray" onClick={() => parte.abrir(linha.id)} data-testid="painel-montar"><Editar className="h-4 w-4" aria-hidden /> {t("automation.montar", "Montar")}</button> : null}
      <Botao rotulo={t("reports.novoPainel", "Novo painel")} comMais onClick={novo} testId="painel-novo" />
      {mais.length ? <MenuSuspenso className="tb-btn tb-btn-icon" rotulo={t("common.maisOpcoes", "Mais opções")} testId="painel-mais" icone={<Mais className="h-4 w-4" aria-hidden />} menu={{ itens: mais, aoEscolher: (id) => (id === "imprimir" ? setFolhaEm(new Date().toISOString()) : id === "arquivados" ? setArquivados(true) : parte.comecarCom(copiaDoDocumento(linha?.documento))) }} /> : null}
    </>
  );
  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      {alto}
      <div className="mk-studio mk-rel">
        {naoVeio ? <div className="mk-studio__cartao" role="alert"><Nota>{fraseDaRecusa(paineis.error, semInternet())}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void paineis.refetch()} /></div> : null}
        {paineis.isPending ? <div className="mk-studio__cartao" role="status"><Nota>{t("common.carregando", "Carregando…")}</Nota></div>
          : naoVeio && !pedida ? null : linha ? <Vendo key={`${empresaId}.${linha.id}.${JSON.stringify(linha.documento.periodo)}`} linha={linha} empresaId={empresaId} alto={escolha} lado={lado} folha={folha} /> : (
            <PainelDaFonte key={`${empresaId}.${fonte}`} fonte={fonte} empresaId={empresaId} alto={escolha} lado={paineis.data ? lado : null} folha={folha} ajustar={(c) => (c.chave ? abrir(c.chave) : comecarCom({ ...c.documento, painel: true }))} />
          )}
      </div>
      {arquivados ? <JanelaDosArquivados chave={CHAVE_DOS_RELATORIOS} empresaId={empresaId} listar={listarArquivados} voltar={trazerDeVolta} frase={fraseDaRecusa} vazio={t("reports.nenhumPainelArquivado", "Nenhum painel arquivado.")} aoFechar={() => { setArquivados(false); void cliente.invalidateQueries({ queryKey: [CHAVE_DOS_RELATORIOS, "paineis"] }); }} /> : null}
    </CadastroWorkspace>
  );
}
