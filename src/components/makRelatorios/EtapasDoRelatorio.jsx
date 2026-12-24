import React, { useState } from "react";
import { toast } from "sonner";
import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import B1Linha from "@/components/cadastro/base1/B1Linha";
import { B1LinhaAcao } from "@/components/cadastro/base1/B1Linhas";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { useCelular } from "@/components/common/MobileSheet";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { NumeroDaRegra } from "@/components/makAutomacoes/CamposDaRegra";
import { useCondicoes } from "@/components/makAutomacoes/Condicoes";
import { Campos, Escolha, Etapa } from "@/components/makAutomacoes/PecasDaAutomacao";
import DestaquesDaColuna from "./DestaquesDaColuna";
import JanelaDaConta from "./JanelaDaConta";
import { COMPARACOES, DatasDoPeriodo, Marca, opcoesDePeriodo } from "./PecasDoRelatorio";
import SoDeUm, { separaPor } from "./SoDeUm";
import { QUANTOS, REGISTRO, agruparPor, cabeOutraColuna, camposDeColuna, camposDeGrupo, camposParaCruzar, colunasDoGrafico, contasDa, contasQueSaem, cruzarPor, daParaComparar, desenharColunas, escolherDados, fonteDo, grupoCruzado, grupoNovo, gruposVistos, incluirColuna, indicadoresQueCabem, mostrarTotal, moverColuna, mudarIndicador, mudarMeta, mudarPeriodo, opcoesDeDados, opcoesDeIndicador, opcoesDeOrdem, periodoDo, periodoDoTipo, porQueNaoCruza, renomearColuna, tirarColuna, totalDo, trocarConta, trocarGrafico, umaCorPorColuna, verColuna, virarIndicador } from "@/domain/makRelatorios/editor";
import { CONTA_PROPRIA, lerConta, operacoesPossiveis, partesPossiveis } from "@/domain/makRelatorios/conta";
import { comData } from "@/domain/makStudio/documento";
import { nomeDaComparacao, nomeDaConta, nomeDoGrafico, periodoNaTela } from "@/domain/makRelatorios/palavras";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { hojeNoFuso } from "@/lib/diaCivil";
import { confirmar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";
import { ehNumerico } from "../../../compartilhado/plataforma/index.js";
import { dataDoPeriodo } from "../../../compartilhado/plataforma/leitura.js";
import { LIMITES_DO_GRAFICO, LIMITES_RELATORIO, TIPOS_DE_GRAFICO, colunasDoIndicador, colunasDoRelatorio } from "../../../compartilhado/plataforma/relatorios/index.js";

const Mais = ICONE_DA_ACAO.novo.web;
const Tirar = ICONE_DA_ACAO.fechar.web;
const Arrastar = ICONE_DO_CONTROLE.arrastar.web;
const Seta = ICONE_DO_CONTROLE.setaAbaixo.web;
/** @typedef {{ mesa: import("./useMesaDoRelatorio").MesaDoRelatorio }} PropsDaEtapa */
/** @typedef {{ value: string, label: string }} Opcao */

/** Uma escolha vazia também tem nome, e aparece com ele. */
const NENHUM = "#nenhum";
/** As mais pedidas; outra quantidade, montada na conversa, também aparece. */
const PRIMEIRAS = Object.freeze([5, 10, 20, 50, 100]);

/** "+ alguma coisa", com a lista do que cabe. @param {{ rotulo: string, opcoes: readonly Opcao[], aoEscolher: (v: string) => void, testId: string }} props */
const Incluir = ({ rotulo, opcoes, aoEscolher, testId }) => (
  <MenuSuspenso className="mk-aut__mais" rotulo={rotulo} titulo={rotulo} alinhar="start" testId={testId} icone={<><Mais className="h-4 w-4" aria-hidden /> {rotulo}</>} menu={{ itens: opcoes.map((o) => ({ id: o.value, titulo: o.label })), aoEscolher }} />
);

/** Contas próprias e comparações que esta mudança levaria embora: só com o sim. @param {any} doc @param {any} existe @param {any[]} alteracoes */
const podeSair = async (doc, existe, alteracoes) => {
  const saem = contasQueSaem(doc, alteracoes, existe);
  return !saem.length || confirmar({ titulo: t("reports.juntarPergunta", "Mudar as linhas?"), descricao: t("reports.juntarNota", "Saem as contas que não dá para refazer: {{nomes}}.", { nomes: saem.join(", ") }), textoConfirmar: t("reports.mudarLinhas", "Mudar") });
};

/** De onde vêm as linhas. @param {PropsDaEtapa} props */
export function EtapaDados({ mesa }) {
  const { doc, existe, campos, mudar } = mesa;
  const periodo = periodoDo(doc, existe);
  const tipo = doc.periodo?.tipo ?? "";
  const comDatas = periodo.datas.length > 0;
  const comDias = comDatas && (tipo === "ultimos_dias" || tipo === "proximos_dias");
  const { naGrade, depois, janela } = useCondicoes({ condicao: doc.se, campos, onChange: (condicao) => mudar([{ op: "definir_condicao", condicao }]), testId: "relatorio-condicao" });
  const recorte = doc.recorte ?? {};
  const aceitos = separaPor((fonteDo(doc, existe)?.campos ?? []).filter((/** @type {any} */ c) => c.cadastro).map((/** @type {any} */ c) => c.id));
  // O que foi montado na conversa por outro cadastro só dá para ver e tirar.
  const recortes = Object.keys(recorte).filter((k) => !separaPor([k]).length);
  const soDe = recortes.length ? <div className="mk-rel__grupos">{recortes.map((k) => <Marca key={k} nome={t("reports.soDeUm", "Só de um: {{nome}}", { nome: String(campos.find((c) => c.id === k)?.nome ?? k) })} tirar={() => mudar([{ op: "recortar", recorte: Object.fromEntries(Object.entries(doc.recorte).filter(([x]) => x !== k)) }])} />)}</div> : null;
  const fonte = fonteDo(doc, existe);
  const porPeriodo = (/** @type {any} */ p) => mudar(mudarPeriodo(doc, comData(fonte, p), doc.comparar));
  const comparar = async (/** @type {string|null} */ com) => { const alteracoes = mudarPeriodo(doc, doc.periodo, com); if (await podeSair(doc, existe, alteracoes)) mudar(alteracoes); };
  const porData = doc.periodo ? dataDoPeriodo(fonte, doc.periodo) : null;
  const rotuloDoPeriodo = porData && periodo.datas.length > 1 ? t("reports.periodoPor", "Período, por {{data}}", { data: porData.nome }) : t("automation.periodo", "Período");
  // Sem data para escolher, o período que ficou só dá para tirar.
  const periodos = comDatas ? opcoesDePeriodo(doc.periodo) : [{ value: tipo, label: periodoNaTela(doc.periodo) }];
  return (
    <>
      <Etapa numero={1} titulo={t("reports.dados", "Dados")} nota={t("reports.deOndeVem", "de onde vem")} testId="relatorio-dados" depois={<>{soDe}{depois}</>}>
        <CampoTexto label={t("common.nome", "Nome")} value={doc.nome ?? ""} onChange={(nome) => mudar([{ op: "definir_dados", dados: { nome } }])} required keepCase maxLength={LIMITES_RELATORIO.nome} span={12} testId="relatorio-nome" />
        <Escolha label={t("automation.olhar", "Olhar")} value={doc.fonte ?? ""} onChange={(v) => mudar(escolherDados(doc, existe, v))} required span={periodo.tem ? 4 : 12} options={[...(!doc.fonte ? [{ value: "", label: t("reports.escolha", "Escolha") }] : fonte ? [] : [{ value: doc.fonte, label: t("reports.dadosQueNaoVe", "Dados que você não vê mais") }]), ...opcoesDeDados(existe)]} />
        {periodo.tem ? <Escolha label={rotuloDoPeriodo} value={tipo || NENHUM} onChange={(v) => porPeriodo(periodoDoTipo(v === NENHUM ? "" : v, doc.periodo, hojeNoFuso(undefined)))} span={4} options={[...(periodo.livre || !doc.periodo ? [{ value: NENHUM, label: t("automation.semPeriodo", "Sem período") }] : []), ...periodos]} /> : null}
        {doc.periodo && periodo.datas.length > 1 ? <Escolha label={t("reports.porQualData", "Por qual data")} value={porData?.id ?? ""} onChange={(campo) => mudar(mudarPeriodo(doc, { ...doc.periodo, campo }, doc.comparar))} span={4} options={periodo.datas.map((c) => ({ value: c.id, label: c.nome }))} /> : null}
        {doc.periodo && daParaComparar(doc, existe) ? <Escolha label={t("reports.compararCom", "Comparar com")} value={doc.comparar ?? NENHUM} onChange={(v) => void comparar(v === NENHUM ? null : v)} span={4} options={[{ value: NENHUM, label: nomeDaComparacao(null) }, ...COMPARACOES.map((c) => ({ value: c, label: nomeDaComparacao(c) }))]} /> : null}
        {comDias ? <NumeroDaRegra label={t("automation.dias", "Dias")} valor={String(doc.periodo.dias ?? "")} span={4} onChange={(v) => { if (Number(v) > 0) porPeriodo({ ...doc.periodo, dias: Math.min(Number(v), 3660) }); }} /> : null}
        {comDatas && tipo === "intervalo" ? <DatasDoPeriodo periodo={doc.periodo} onChange={porPeriodo} span={4} /> : null}
        {doc.fonte ? <SoDeUm key={doc.fonte} aceitos={aceitos} recorte={recorte} empresaId={mesa.empresaId} onChange={(r) => mudar([{ op: "recortar", recorte: r }])} testId="relatorio-so-de" span={4} /> : null}
        {naGrade}
      </Etapa>
      {janela}
    </>
  );
}

const PARTES = /** @type {const} */ (["dia", "mes", "ano"]);
const nomeDaParte = (/** @type {string} */ p) => ({ dia: () => t("reports.porDia", "por dia"), mes: () => t("reports.porMes", "por mês"), ano: () => t("reports.porAno", "por ano") })[p]?.() ?? p;

/** Uma coluna no celular: o nome, a conta e o lugar. @param {{ mesa: PropsDaEtapa["mesa"], id: string, tirar: (id: string) => Promise<boolean>, aoFechar: () => void, aoMudarConta: () => void }} props */
function JanelaDaColuna({ mesa, id, tirar, aoFechar, aoMudarConta }) {
  const celular = useCelular();
  const { doc, existe, mudar } = mesa;
  const i = doc.colunas.findIndex((/** @type {any} */ c) => c.id === id);
  const c = doc.colunas[i];
  if (!c) return null;
  const v = verColuna(doc, existe, c);
  const mover = (/** @type {number} */ para) => <button type="button" className="tb-btn tb-btn-gray" disabled={!moverColuna(doc, id, para).length || para < 0 || para >= doc.colunas.length} onClick={() => mudar(moverColuna(doc, id, para))}>{para < i ? t("reports.subir", "Subir") : t("reports.descer", "Descer")}</button>;
  return (
    <B1Janela
      aberto onFechar={aoFechar} titulo={v.campo} testId="relatorio-janela-coluna"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={() => void tirar(id).then((ok) => { if (ok) aoFechar(); })}>{t("automation.tirar", "Tirar")}</button>
          <button type="button" className="tb-btn tb-btn-green" onClick={aoFechar}>{t("automation.pronto", "Pronto")}</button>
        </>
      )}
    >
      <Campos>
        {v.editavel ? <Escolha label={t("reports.conta", "Conta")} value={v.conta || NENHUM} onChange={(x) => mudar(trocarConta(doc, existe, id, x === NENHUM ? "" : x))} span={12} options={contasDa(doc, existe, c).map((x) => ({ value: x || NENHUM, label: nomeDaConta(x) }))} /> : null}
        <CampoTexto label={t("reports.tituloDaColuna", "Título")} value={c.nome ?? ""} placeholder={v.nome} onChange={(x) => mudar(renomearColuna(doc, id, x))} keepCase maxLength={LIMITES_RELATORIO.titulo} span={12} testId="relatorio-coluna-titulo" />
      </Campos>
      <DestaquesDaColuna mesa={mesa} id={id} />
      {lerConta(c) ? <button type="button" className="mk-aut__mais" onClick={aoMudarConta} data-testid="relatorio-mudar-conta">{t("reports.mudarConta", "Mudar a conta")}</button> : null}
      {celular ? <div className="mk-rel__mover">{mover(i - 1)}{mover(i + 1)}</div> : null}
    </B1Janela>
  );
}

/** As linhas e as colunas. @param {PropsDaEtapa} props */
export function EtapaMostrar({ mesa }) {
  const celular = useCelular();
  const { doc, existe, mudar } = mesa;
  const [aberta, setAberta] = useState(/** @type {string|null} */ (null));
  const [conta, setConta] = useState(/** @type {{ id: string|null }|null} */ (null));
  const grupos = gruposVistos(doc, existe);
  const paraJuntar = doc.grupos.length < LIMITES_RELATORIO.grupos ? camposDeGrupo(doc, existe) : [];
  const nomeDoCampo = (/** @type {string} */ id) => mesa.campos.find((c) => c.id === id)?.nome ?? id;
  const ehData = (/** @type {string} */ id) => mesa.campos.find((c) => c.id === id)?.tipo === "data";
  const porGrupos = async (/** @type {any[]} */ g) => {
    const alteracoes = agruparPor(doc, existe, g);
    if (await podeSair(doc, existe, alteracoes)) mudar(alteracoes);
  };
  const porParte = (/** @type {any} */ g, /** @type {string} */ por) => porGrupos(grupos.map((x) => (x === g ? { campo: g.campo, por } : x)));
  // Um dos grupos pode virar colunas (D-PROD-841): ele sai das linhas e aparece à parte.
  const cruzado = grupoCruzado(doc);
  const deLinha = grupos.filter((g) => g !== cruzado);
  const paraCruzar = camposParaCruzar(doc, existe);
  const cruzar = async (/** @type {string} */ campo) => {
    const motivo = campo && !cruzado ? porQueNaoCruza(doc) : null;
    if (motivo) toast.info(motivo === "colunas" ? t("reports.cruzarTresNumeros", "Com uma coluna para cada, cabem até 3 números. Tire algum antes.") : t("reports.cruzarSemAcumulado", "O acumulado depende da ordem das linhas e não separa em colunas. Troque a conta dele antes."));
    else { const alteracoes = cruzarPor(doc, existe, campo); if (await podeSair(doc, existe, alteracoes)) mudar(alteracoes); }
  };
  const umaColuna = t("reports.umaColunaPara", "Uma coluna para cada");
  const paraIncluir = cabeOutraColuna(doc) ? [...camposDeColuna(doc, existe), ...(doc.grupos.length ? [{ value: QUANTOS, label: t("reports.quantosRegistros", "Quantos registros") }] : []), ...(operacoesPossiveis(partesPossiveis(doc, existe, null)).length ? [{ value: CONTA_PROPRIA, label: t("reports.contaPropriaMais", "Conta própria…") }] : [])] : [];
  const incluir = (/** @type {string} */ v) => { if (v === CONTA_PROPRIA) setConta({ id: null }); else mudar(incluirColuna(doc, existe, v)); };
  const tirar = async (/** @type {string} */ id) => {
    const { alteracoes, juntas } = tirarColuna(doc, existe, id);
    if (juntas.length && !(await confirmar({ titulo: t("reports.tirarColunaPergunta", "Tirar esta coluna?"), descricao: t("reports.tirarColunaJunto", "Sai junto o que depende dela: {{nomes}}.", { nomes: juntas.join(", ") }), textoConfirmar: t("automation.tirar", "Tirar") }))) return false;
    mudar(alteracoes);
    return true;
  };
  const janelas = (
    <>
      {aberta ? <JanelaDaColuna mesa={mesa} id={aberta} tirar={tirar} aoFechar={() => setAberta(null)} aoMudarConta={() => { setConta({ id: aberta }); setAberta(null); }} /> : null}
      {conta ? <JanelaDaConta mesa={mesa} id={conta.id} aoFechar={() => setConta(null)} /> : null}
    </>
  );
  const nota = t("reports.linhasEColunas", "as linhas e as colunas");
  const titulo = t("reports.mostrar", "Mostrar");
  const umaLinha = t("reports.umaLinhaPara", "Uma linha para cada");
  const juntarMais = t("reports.juntarPorMais", "Juntar por mais um");
  const coluna = t("reports.coluna", "Coluna");
  if (!doc.fonte) return null;
  if (celular) {
    return (
      <>
        <Etapa numero={2} titulo={titulo} testId="relatorio-mostrar">
          {grupos.length ? null : <Escolha label={umaLinha} value={REGISTRO} onChange={(v) => porGrupos([grupoNovo(doc, existe, v)])} span={12} options={[{ value: REGISTRO, label: t("reports.registro", "Registro") }, ...paraJuntar]} />}
          {deLinha.map((g, i) => (
            <React.Fragment key={g.campo}>
              <Escolha label={i ? t("reports.eParaCada", "E para cada") : umaLinha} value={g.campo} span={12} onChange={(v) => porGrupos(v === REGISTRO ? grupos.filter((x) => x !== g) : grupos.map((x) => (x === g ? grupoNovo(doc, existe, v) : x)))} options={[{ value: REGISTRO, label: grupos.length > 1 ? t("automation.tirar", "Tirar") : t("reports.registro", "Registro") }, { value: g.campo, label: nomeDoCampo(g.campo) }, ...paraJuntar]} />
              {ehData(g.campo) ? <Escolha label={t("reports.juntarDatas", "Juntar as datas")} value={g.por ?? "dia"} span={12} onChange={(v) => porParte(g, v)} options={PARTES.map((p) => ({ value: p, label: nomeDaParte(p) }))} /> : null}
            </React.Fragment>
          ))}
          {cruzado || paraCruzar.length ? <Escolha label={umaColuna} value={cruzado?.campo ?? NENHUM} span={12} onChange={(v) => cruzar(v === NENHUM ? "" : v)} options={[{ value: NENHUM, label: cruzado ? t("automation.tirar", "Tirar") : t("reports.semCruzar", "Não separar") }, ...paraCruzar]} /> : null}
          {cruzado && ehData(cruzado.campo) ? <Escolha label={t("reports.juntarDatas", "Juntar as datas")} value={cruzado.por ?? "dia"} span={12} onChange={(v) => porParte(cruzado, v)} options={PARTES.map((p) => ({ value: p, label: nomeDaParte(p) }))} /> : null}
          {doc.colunas.map((/** @type {any} */ c) => { const v = verColuna(doc, existe, c); return <B1Linha key={c.id} rotulo={v.campo} valor={v.conta ? nomeDaConta(v.conta) : " "} seta="abrir" aoTocar={() => setAberta(c.id)} testId="relatorio-coluna" />; })}
        </Etapa>
        <div className="mk-aut__depois mk-rel__incluir">
          {paraIncluir.length ? <Incluir rotulo={coluna} opcoes={paraIncluir} aoEscolher={incluir} testId="relatorio-mais-coluna" /> : null}
          {grupos.length && paraJuntar.length ? <Incluir rotulo={juntarMais} opcoes={paraJuntar} aoEscolher={(v) => porGrupos([...grupos, grupoNovo(doc, existe, v)])} testId="relatorio-mais-grupo" /> : null}
        </div>
        {janelas}
      </>
    );
  }
  const marca = (/** @type {any} */ g) => (
    <Marca key={g.campo} nome={nomeDoCampo(g.campo)} tirar={() => porGrupos(grupos.filter((x) => x !== g))}>
      {ehData(g.campo) ? <MenuSuspenso rotulo={t("reports.juntarDatas", "Juntar as datas")} alinhar="start" icone={<>{nomeDaParte(g.por ?? "dia")} <Seta size={12} aria-hidden /></>} menu={{ itens: PARTES.map((p) => ({ id: p, titulo: nomeDaParte(p), marcado: (g.por ?? "dia") === p })), aoEscolher: (p) => porParte(g, p) }} /> : null}
    </Marca>
  );
  return (
    <section className="mk-studio__cartao" data-testid="relatorio-mostrar">
      <div className="mk-studio__cab"><h3 className="mk-aut__titulo"><span className="mk-aut__numero" aria-hidden>2</span><span>{titulo}</span><small>{nota}</small></h3></div>
      <div className="mk-rel__grupos">
        <span>{umaLinha}</span>
        {deLinha.length ? deLinha.map(marca) : <b>{t("reports.registroMinusculo", "registro")}</b>}
        {paraJuntar.length ? <Incluir rotulo={grupos.length ? juntarMais : t("reports.juntarPor", "Juntar por")} opcoes={paraJuntar} aoEscolher={(v) => porGrupos([...grupos, grupoNovo(doc, existe, v)])} testId="relatorio-mais-grupo" /> : null}
        {!cruzado && paraCruzar.length ? <Incluir rotulo={umaColuna} opcoes={paraCruzar} aoEscolher={cruzar} testId="relatorio-cruzar" /> : null}
      </div>
      {cruzado ? <div className="mk-rel__grupos" data-testid="relatorio-cruzado"><span>{umaColuna}</span>{marca(cruzado)}</div> : null}
      <DragDropContext dragHandleUsageInstructions={t("settings.pressioneEspacoParaLevantarAColuna", "Pressione Espaço para levantar a coluna, use as setas para mover e Espaço para soltar. Escape cancela o arraste.")} onDragEnd={({ source, destination }) => { if (destination && destination.index !== source.index) mudar(moverColuna(doc, doc.colunas[source.index].id, destination.index)); }}>
        <Droppable droppableId="relatorio-colunas">
          {(solta) => (
            <ul ref={solta.innerRef} {...solta.droppableProps} className="mk-rel__colunas">
              {doc.colunas.map((/** @type {any} */ c, /** @type {number} */ i) => {
                const v = verColuna(doc, existe, c);
                const contas = v.editavel ? contasDa(doc, existe, c) : [];
                return (
                  <Draggable key={c.id} draggableId={c.id} index={i}>
                    {(arraste) => (
                      <li ref={arraste.innerRef} {...arraste.draggableProps} data-testid="relatorio-coluna">
                        <span {...arraste.dragHandleProps} className="mk-rel__pega" aria-label={t("settings.arrastarColuna", "Arrastar coluna {{label}}", { label: v.nome })}><Arrastar className="h-4 w-4" aria-hidden /></span>
                        <button type="button" className="mk-rel__coluna" title={t("reports.mudarTitulo", "Mudar o título")} onClick={() => setAberta(c.id)}>{c.nome && c.nome !== v.campo ? <>{c.nome} <small>{v.campo}</small></> : v.campo}</button>
                        {contas.length > 1 && v.temConta ? <Pilha valor={v.conta} contas={contas} nome={v.nome} aoEscolher={(x) => mudar(trocarConta(doc, existe, c.id, x))} /> : <small>{v.conta ? nomeDaConta(v.conta) : ""}</small>}
                        <button type="button" className="tb-btn tb-btn-icon mk-aut__tirar" aria-label={t("reports.tirarNome", "Tirar {{nome}}", { nome: v.nome })} onClick={() => void tirar(c.id)}><Tirar className="h-4 w-4" aria-hidden /></button>
                      </li>
                    )}
                  </Draggable>
                );
              })}
              {solta.placeholder}
            </ul>
          )}
        </Droppable>
      </DragDropContext>
      {paraIncluir.length ? <Incluir rotulo={coluna} opcoes={paraIncluir} aoEscolher={incluir} testId="relatorio-mais-coluna" /> : null}
      {janelas}
    </section>
  );
}
/** A conta de uma coluna. @param {{ valor: string, contas: string[], nome: string, aoEscolher: (c: string) => void }} props */
const Pilha = ({ valor, contas, nome, aoEscolher }) => (
  <MenuSuspenso className="mk-rel__conta" rotulo={t("reports.contaDe", "Conta de {{nome}}: {{conta}}", { nome, conta: nomeDaConta(valor) })} titulo={nome} testId="relatorio-conta" icone={<>{nomeDaConta(valor)} <Seta size={14} aria-hidden /></>} menu={{ itens: contas.map((c) => ({ id: c, titulo: nomeDaConta(c), marcado: c === valor })), aoEscolher }} />
);

/** O gráfico e o que ele mostra. Relatório de uma linha por registro não tem o que desenhar. @param {PropsDaEtapa} props */
function DoGrafico({ mesa: { doc, existe, mudar } }) {
  if (!doc.grupos.length) return null;
  const { tipo = "", colunas = [] } = doc.grafico ?? {};
  const cabem = TIPOS_DE_GRAFICO.filter((k) => k === tipo || colunasDoGrafico(doc, existe, k).length > 0);
  const varias = tipo && umaCorPorColuna(doc, existe, tipo);
  const opcoes = tipo ? colunasDoGrafico(doc, existe, tipo, varias && colunas.length > 1 ? colunas[0] : undefined) : [];
  const mostra = t("reports.graficoMostra", "O gráfico mostra");
  return (
    <>
      <Escolha label={t("reports.grafico", "Gráfico")} value={tipo || NENHUM} onChange={(v) => mudar(trocarGrafico(doc, existe, v === NENHUM ? "" : v))} span={4} options={[{ value: NENHUM, label: nomeDoGrafico("") }, ...cabem.map((k) => ({ value: k, label: nomeDoGrafico(k) }))]} />
      {opcoes.length > 1 ? (varias
        ? <B1Field label={mostra} span={8} hasValue><B1MultiSelecao maiusculas={false} rotulo={mostra} opcoes={opcoes} valor={colunas} onChange={(v) => mudar(desenharColunas(doc, existe, tipo, v))} maximo={LIMITES_DO_GRAFICO.series} /></B1Field>
        : <Escolha label={mostra} value={colunas[0]} onChange={(v) => mudar(desenharColunas(doc, existe, tipo, [v]))} span={8} options={opcoes} />) : null}
    </>
  );
}

const SEM_META = "sem";
/** Até quanto, ou a partir de quanto. A meta começa no zero, e quem monta escreve o valor. @param {{ rotulo: string, meta: any, casas: number, testId: string, span?: number, onChange: (meta: any) => void }} props */
const CamposDaMeta = ({ rotulo, meta, casas, testId, span = 4, onChange }) => (
  <>
    <Escolha label={rotulo} value={meta?.quando ?? SEM_META} span={span} onChange={(quando) => onChange(quando === SEM_META ? null : { valor: meta?.valor ?? "0", quando })} options={[{ value: SEM_META, label: t("reports.semMeta", "Sem meta") }, { value: "ate", label: t("reports.naoPassarDe", "Não passar de") }, { value: "a_partir", label: t("reports.chegarA", "Chegar a") }]} />
    {meta ? <NumeroDaRegra label={t("reports.valorDaMeta", "Valor da meta")} valor={meta.valor} casas={Math.min(casas, 6)} comSinal teclado="text" span={span} testId={testId} onChange={(v) => { if (v !== "") onChange({ ...meta, valor: v }); }} /> : null}
  </>
);
/** O total de uma coluna na lista de indicadores, com a meta (D-PROD-840). @param {PropsDaEtapa} props */
function DoIndicador({ mesa }) {
  const { doc, existe, mudar } = mesa;
  const ligado = Boolean(doc.indicador);
  const ligar = virarIndicador(doc, existe);
  if (!ligado && !ligar.length) return null;
  const colunas = opcoesDeIndicador(doc, existe);
  const coluna = colunasDoIndicador(doc, existe).find((c) => c.id === doc.indicador?.coluna);
  const meta = doc.indicador?.meta ?? null;
  return (
    <>
      <B1ChaveRow label={t("reports.usarComoIndicador", "Usar como indicador")} checked={ligado} span={12} onChange={(/** @type {boolean} */ v) => mudar(v ? ligar : [{ op: "definir_indicador", indicador: null }])} />
      {ligado ? (
        <>
          <Escolha label={t("reports.oTotalDe", "O total de")} value={coluna?.id ?? ""} required span={4} onChange={(v) => mudar(mudarIndicador(doc, { coluna: v }))} options={[...(coluna ? [] : [{ value: "", label: t("reports.escolha", "Escolha") }]), ...colunas]} />
          <CamposDaMeta rotulo={t("reports.meta", "Meta")} meta={meta} casas={coluna?.casas ?? 2} testId="relatorio-indicador-valor" onChange={(m) => mudar(mudarIndicador(doc, { meta: m }))} />
        </>
      ) : null}
    </>
  );
}

/** A ordem, os totais e o que vai no alto. @param {PropsDaEtapa} props */
export function EtapaOrdem({ mesa }) {
  const celular = useCelular();
  const { doc, existe, mudar } = mesa;
  const [ordem, segunda, ...resto] = doc.ordenar;
  const opcoes = opcoesDeOrdem(doc, existe);
  const cabem = indicadoresQueCabem(doc, existe);
  const total = totalDo(doc, existe);
  /** Como se diz o sentido nesta coluna. @param {string} id */
  const sentidosDe = (id) => {
    const c = colunasDoRelatorio(doc, existe).find((x) => x.id === id);
    return !c || c.porcento || ehNumerico(c.tipo) ? [t("reports.maiorPrimeiro", "Maior primeiro"), t("reports.menorPrimeiro", "Menor primeiro")]
      : ["data", "instante"].includes(c.tipo) ? [t("reports.maisNovoPrimeiro", "Mais novo primeiro"), t("reports.maisAntigoPrimeiro", "Mais antigo primeiro")] : [t("reports.deZaA", "De Z a A"), t("reports.deAaZ", "De A a Z")];
  };
  /** Texto começa de A a Z; número e data, do maior ou mais novo. */
  const sentidoInicial = (/** @type {string} */ id) => { const c = colunasDoRelatorio(doc, existe).find((x) => x.id === id); return c && !c.porcento && !ehNumerico(c.tipo) && !["data", "instante"].includes(c.tipo) ? "cresce" : "decresce"; };
  /** Põe esta ordem no lugar `i`; sem ela, as de baixo também saem. @param {number} i @param {{ coluna: string, sentido: string }|null} nova */
  const ordenar = (i, nova) => {
    const antes = [ordem, segunda, ...resto].filter(Boolean);
    mudar([{ op: "ordenar", por: i ? [ordem, ...(nova ? [nova, ...resto.filter((/** @type {any} */ o) => o.coluna !== nova.coluna)] : [])] : nova ? [nova, ...antes.slice(1).filter((o) => o.coluna !== nova.coluna)] : [] }]);
  };
  const nomeDoIndicador = (/** @type {string} */ id) => existe.indicadores[id]?.nome ?? id;
  // Os que já têm meta; os outros ganham uma pelo "+ Meta".
  const comMeta = doc.indicadores.filter((/** @type {string} */ id) => doc.metas?.[id] && existe.indicadores[id]);
  const semMeta = doc.indicadores.filter((/** @type {string} */ id) => !doc.metas?.[id] && existe.indicadores[id]);
  if (!doc.fonte) return null;
  const indicador = t("reports.indicador", "Indicador");
  const alto = doc.indicadores.length || cabem.length ? (
    <div className="mk-rel__grupos">
      <span>{t("reports.noAlto", "No alto:")}</span>
      {doc.indicadores.map((/** @type {string} */ id) => <Marca key={id} nome={nomeDoIndicador(id)} tirar={() => mudar([{ op: "escolher_indicadores", ids: doc.indicadores.filter((/** @type {string} */ x) => x !== id) }])} />)}
      {cabem.length && doc.indicadores.length < LIMITES_RELATORIO.indicadores ? <Incluir rotulo={indicador} opcoes={cabem} aoEscolher={(v) => mudar([{ op: "escolher_indicadores", ids: [...doc.indicadores, v] }])} testId="relatorio-mais-indicador" /> : null}
      {semMeta.length ? <Incluir rotulo={t("reports.meta", "Meta")} opcoes={semMeta.map((/** @type {string} */ id) => ({ value: id, label: nomeDoIndicador(id) }))} aoEscolher={(id) => mudar(mudarMeta(doc, id, { valor: "0", quando: "ate" }))} testId="relatorio-mais-meta" /> : null}
    </div>
  ) : null;
  return (
    <Etapa numero={3} titulo={t("reports.ordemTotalEGrafico", "Ordem, total e gráfico")} testId="relatorio-ordem" depois={alto}>
      {[ordem, ...(ordem && opcoes.length > 1 ? [segunda] : [])].map((o, i) => (
        <React.Fragment key={i}>
          <Escolha
            label={i ? t("reports.depoisPor", "Depois por") : t("reports.ordenarPor", "Ordenar por")} value={o?.coluna ?? NENHUM} span={o ? 7 : 12}
            onChange={(coluna) => ordenar(i, coluna === NENHUM ? null : { coluna, sentido: sentidoInicial(coluna) })}
            options={[{ value: NENHUM, label: i ? t("reports.semSegunda", "Mais nada") : t("reports.semOrdem", "Como vier") }, ...opcoes.filter((x) => !i || x.value !== ordem.coluna)]}
          />
          {o ? <Escolha label={t("reports.sentido", "Sentido")} value={o.sentido} span={5} onChange={(sentido) => ordenar(i, { ...o, sentido })} options={sentidosDe(o.coluna).map((label, n) => ({ value: n ? "cresce" : "decresce", label }))} /> : null}
        </React.Fragment>
      ))}
      {total.cabe ? <B1ChaveRow label={t("reports.totalNoFim", "Total no fim")} checked={total.ligado} span={celular ? 12 : 4} onChange={(/** @type {boolean} */ totais) => mudar(mostrarTotal(doc, existe, totais))} /> : null}
      {doc.subtotais === true || (!doc.cruzar && gruposVistos(doc, existe).length > 1) ? <B1ChaveRow label={t("reports.subtotais", "Subtotal de cada {{nome}}", { nome: String(mesa.campos.find((c) => c.id === doc.grupos[0]?.campo)?.nome ?? "").toLowerCase() })} checked={doc.subtotais === true} span={celular ? 12 : 6} onChange={(/** @type {boolean} */ subtotais) => mudar([{ op: "mostrar", subtotais }])} /> : null}
      <Escolha label={t("reports.quantasLinhas", "Quantas linhas")} value={String(doc.limite ?? NENHUM)} onChange={(v) => mudar([{ op: "mostrar", limite: v === NENHUM ? null : Number(v) }])} span={4} options={[{ value: NENHUM, label: t("reports.todasAsLinhas", "Todas") }, ...[...new Set([...PRIMEIRAS, ...(doc.limite ? [doc.limite] : [])])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: t("reports.asPrimeiras", { one: "Só a primeira", other: "As {{count}} primeiras" }, { count: n }) }))]} />
      <DoGrafico mesa={mesa} />
      <B1ChaveRow label={t("reports.noPainelDe", "Mostrar no painel de {{nome}}", { nome: existe.fontes[doc.fonte]?.nome ?? "" })} checked={doc.painel === true} span={12} onChange={(/** @type {boolean} */ painel) => mudar([{ op: "mostrar", painel }])} />
      <DoIndicador mesa={mesa} />
      {comMeta.map((/** @type {string} */ id) => <CamposDaMeta key={id} span={6} rotulo={t("reports.metaDe", "Meta de {{nome}}", { nome: nomeDoIndicador(id) })} meta={doc.metas[id]} casas={existe.indicadores[id]?.casas ?? 2} testId={`relatorio-meta-${id}`} onChange={(m) => mudar(mudarMeta(doc, id, m))} />)}
    </Etapa>
  );
}
