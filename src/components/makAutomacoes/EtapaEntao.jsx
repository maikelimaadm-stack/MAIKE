import React, { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { useCelular } from "@/components/common/MobileSheet";
import { NumeroDaRegra } from "./CamposDaRegra";
import LancamentoNoModulo from "./LancamentoNoModulo";
import { Escolha, Etapa, Segmento } from "./PecasDaAutomacao";
import TextoComCampos from "./TextoComCampos";
import { acaoServe, avisoNovo, comTipo, juntarAvisos, lancamentosPossiveis, propostaDesenhavel, propostaNova } from "@/domain/makAutomacoes/editor";
import { moduloDaOperacao } from "@/domain/makAutomacoes/lancamento";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";
import { listarRelatorios } from "@/services/makRelatoriosService";
import { lerChave } from "@/domain/makRelatorios/lista";
import { CHAVE_DOS_RELATORIOS } from "@/domain/makStudio/chaves";
import { LIMITES_AUTOMACAO } from "../../../compartilhado/plataforma/automacoes/index.js";

const Tirar = ICONE_DA_ACAO.fechar.web;
const Mais = ICONE_DA_ACAO.novo.web;
/** @typedef {import("./useMesaDaAutomacao").MesaDaAutomacao} MesaDaAutomacao */

const SEM_RELATORIO = "#sem";
/** O relatório que se abre pelo aviso: só o que vale para todos, senão quem recebe não abriria. @param {{ acao: any, mesa: MesaDaAutomacao, por: (parte: any) => void }} props */
function RelatorioDoAviso({ acao, mesa, por }) {
  const lista = useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "linhas", mesa.empresaId], queryFn: () => listarRelatorios(mesa.empresaId), staleTime: 60_000, retry: false });
  const opcoes = (lista.data ?? []).filter((l) => l.situacao === "todos").map((l) => ({ value: lerChave(l.id).id, label: l.nome }));
  const escolhido = acao.relatorio ?? "";
  if (!opcoes.length && !escolhido) return null;
  return (
    <Escolha
      label={t("automation.abrirNoAviso", "Abrir pelo aviso")} value={escolhido || SEM_RELATORIO} span={6} onChange={(v) => por({ relatorio: v === SEM_RELATORIO ? null : v })}
      options={[{ value: SEM_RELATORIO, label: t("automation.oRegistro", "O registro, quando houver") }, ...opcoes, ...(escolhido && !opcoes.some((o) => o.value === escolhido) ? [{ value: escolhido, label: lista.isPending ? t("common.carregando", "Carregando…") : t("automation.relatorioForaDoAr", "Um relatório que não está publicado") }] : [])]}
    />
  );
}

/** O aviso: o que diz, para quem e quantos. @param {{ acao: any, mesa: MesaDaAutomacao, por: (parte: any) => void }} props */
function Aviso({ acao, mesa, por }) {
  const { campos, pessoas } = mesa;
  const separado = acao.juntar === false;
  const nomeDe = (/** @type {string} */ id) => pessoas.find((p) => p.id === id)?.nome ?? t("automation.quemSaiu", "Alguém que saiu");
  return (
    <>
      <TextoComCampos label={t("automation.tituloDoAviso", "Título do aviso")} value={acao.titulo ?? ""} campos={separado ? campos : []} onChange={(titulo) => por({ titulo })} required maxLength={LIMITES_AUTOMACAO.titulo} testId="automacao-titulo" />
      <TextoComCampos label={separado ? t("automation.texto", "Texto") : t("automation.textoDeCada", "Texto de cada caso")} value={acao.texto ?? ""} campos={campos} onChange={(texto) => por({ texto })} comprido maxLength={LIMITES_AUTOMACAO.texto} testId="automacao-texto" />
      <Escolha
        label={t("automation.paraQuem", "Para quem")} value={acao.para?.quem ?? "quem_ve"} span={6} onChange={(quem) => por({ para: quem === "pessoas" ? { quem, pessoas: [] } : { quem } })}
        options={[{ value: "quem_ve", label: t("automation.quemPodeVer", "Quem pode ver estes dados") }, { value: "eu", label: t("automation.soParaMim", "Só para mim") }, { value: "pessoas", label: t("automation.escolherPessoas", "Escolher as pessoas") }]}
      />
      <Escolha
        label={t("automation.quantosAvisos", "Quantos avisos")} value={separado ? "um_por_caso" : "um_so"} span={6} onChange={(v) => por(juntarAvisos(mesa.doc, acao, v === "um_so"))}
        options={[{ value: "um_so", label: t("automation.umAvisoSo", "Um só, com a lista") }, { value: "um_por_caso", label: t("automation.umPorCaso", "Um por caso") }]}
      />
      {acao.para?.quem === "pessoas" ? (
        <B1Field label={t("automation.quemRecebe", "Quem recebe")} required span={12} hasValue={Boolean(acao.para.pessoas?.length)}>
          <B1MultiSelecao maiusculas={false} rotulo={t("automation.quemRecebe", "Quem recebe")} opcoes={[...pessoas.map((p) => ({ value: p.id, label: p.nome })), ...(acao.para.pessoas ?? []).filter((/** @type {string} */ id) => !pessoas.some((p) => p.id === id)).map((/** @type {string} */ id) => ({ value: id, label: nomeDe(id) }))]} valor={acao.para.pessoas ?? []} onChange={(v) => por({ para: { quem: "pessoas", pessoas: v } })} maximo={LIMITES_AUTOMACAO.pessoas} />
        </B1Field>
      ) : null}
      <Escolha
        label={t("automation.importancia", "Importância")} value={acao.prioridade ?? "normal"} span={6} onChange={(prioridade) => por({ prioridade })}
        options={[{ value: "normal", label: t("automation.normal", "Normal") }, { value: "alta", label: t("automation.alta", "Alta") }, { value: "critica", label: t("automation.critica", "Crítica") }]}
      />
      <RelatorioDoAviso acao={acao} mesa={mesa} por={por} />
    </>
  );
}

/** A manutenção que fica pronta: só a confirmação de uma pessoa grava. @param {{ acao: any, mesa: MesaDaAutomacao, por: (parte: any) => void }} props */
function Proposta({ acao, mesa, por }) {
  const noCorpo = (/** @type {any} */ parte) => por({ corpo: { ...acao.corpo, ...parte } });
  return (
    <>
      <TextoComCampos label={t("automation.tituloDoLancamento", "Título")} value={acao.titulo ?? ""} campos={mesa.campos} onChange={(titulo) => por({ titulo })} required maxLength={LIMITES_AUTOMACAO.titulo} testId="automacao-titulo" />
      <TextoComCampos label={t("automation.descricaoDaManutencao", "Descrição da manutenção")} value={acao.corpo.descricao.texto} campos={mesa.campos} onChange={(texto) => noCorpo({ descricao: { texto } })} required comprido maxLength={LIMITES_AUTOMACAO.texto} testId="automacao-descricao" />
      <Escolha label={t("automation.tipoDaManutencao", "Tipo")} value={acao.corpo.tipo} span={6} onChange={(tipo) => por({ corpo: comTipo(acao.corpo, tipo, mesa.campos) })} options={[{ value: "PREVENTIVA", label: t("automation.preventiva", "Preventiva") }, { value: "CORRETIVA", label: t("automation.corretiva", "Corretiva") }]} />
      <NumeroDaRegra label={t("automation.dataDaqui", "Data: daqui a quantos dias")} valor={String(acao.corpo.data.dias ?? 0)} span={6} onChange={(v) => noCorpo({ data: { hoje: true, ...(Number(v) > 0 ? { dias: Math.min(Number(v), 365) } : {}) } })} />
    </>
  );
}

/** O que ela faz: avisa, ou deixa um lançamento pronto. @param {{ mesa: MesaDaAutomacao, mudar: (alteracoes: any[], acertar?: boolean) => void }} props */
export default function EtapaEntao({ mesa, mudar }) {
  const celular = useCelular();
  const { doc, existe } = mesa;
  const acoes = /** @type {any[]} */ (doc.entao ?? []);
  const primeira = acoes[0] ?? null;
  const tipo = primeira?.tipo ?? "avisar";
  const possiveis = lancamentosPossiveis(doc, existe);
  const propor = possiveis.length > 0;
  const rotulo = t("automation.entao", "Então");
  const varias = acoes.length > 1;
  const jeitos = [{ value: "avisar", label: t("automation.avisar", "Avisar") }, { value: "propor", label: t("automation.deixarPronto", "Deixar pronto"), desligada: propor || tipo === "propor" ? "" : t("automation.soComDados", "Olhe uma lista de dados: uma de máquinas, para a manutenção, ou qualquer uma, para um módulo que você criou") }];
  const nova = (/** @type {string} */ v) => (v === "propor" ? { op: "propor", proposta: propostaNova(doc, existe) } : { op: "avisar", aviso: avisoNovo(doc, existe) });
  /** O que ela escreveu no outro jeito volta se ela voltar, enquanto ainda servir aos dados. @type {React.MutableRefObject<Record<string, any>>} */
  const deixadas = useRef({});
  const trocar = (/** @type {string} */ v) => {
    if (primeira) deixadas.current[primeira.tipo] = primeira;
    const antes = deixadas.current[v];
    const volta = antes && acaoServe(doc, existe, antes) ? (({ id: _id, tipo: _tipo, ...resto }) => (v === "propor" ? { op: "propor", proposta: resto } : { op: "avisar", aviso: resto }))(antes) : nova(v);
    mudar([...(primeira ? [{ op: "remover_acao", id: primeira.id }] : []), volta]);
  };
  const por = (/** @type {any} */ acao) => (/** @type {any} */ parte) => mudar([acao.tipo === "propor" ? { op: "propor", proposta: { id: acao.id, ...parte } } : { op: "avisar", aviso: { id: acao.id, ...parte } }]);
  const doModulo = (/** @type {any} */ a) => Boolean(moduloDaOperacao(a.operacao) && existe.operacoes[a.operacao]?.campos);
  const desenhavel = (/** @type {any} */ a) => doModulo(a) || propostaDesenhavel(a);
  /** O que está escolhido continua na lista, mesmo que os dados de agora não o ofereçam. */
  const opcoesDoPronto = (/** @type {any} */ a) => (possiveis.some((o) => o.value === a.operacao) ? possiveis : [{ value: a.operacao, label: existe.operacoes[a.operacao]?.lanca_em ?? existe.operacoes[a.operacao]?.nome ?? a.operacao }, ...possiveis]);
  const trocarPronto = (/** @type {any} */ a, /** @type {string} */ qual) => mudar([{ op: "propor", proposta: { id: a.id, ...propostaNova(doc, existe, qual) } }]);
  const repete = doc.olhar && doc.olhar.so_do_fato !== true;
  return (
    <Etapa numero={3} titulo={rotulo} testId="automacao-entao" lado={varias ? null : <Segmento rotulo={rotulo} opcoes={jeitos} value={tipo} onChange={trocar} testId="automacao-acao" />} depois={(
      <>
        {acoes.some((a) => a.tipo === "propor") ? <p className="mk-studio__nota">{t("automation.soGravaConfirmado", "Fica esperando em Lançamentos prontos. Só grava quando uma pessoa confirma.")}</p> : null}
        {primeira && acoes.length < LIMITES_AUTOMACAO.acoes ? (
          <div className="mk-aut__depois">
            <button type="button" className="mk-aut__mais" onClick={() => mudar([nova("avisar")])} data-testid="automacao-mais-aviso"><Mais className="h-4 w-4" aria-hidden /> {t("automation.outroAviso", "Outro aviso")}</button>
            {propor ? <button type="button" className="mk-aut__mais" onClick={() => mudar([nova("propor")])} data-testid="automacao-mais-pronto"><Mais className="h-4 w-4" aria-hidden /> {t("automation.lancamentoPronto", "Lançamento pronto")}</button> : null}
          </div>
        ) : null}
      </>
    )}>
      {celular && !varias ? <Escolha label={t("automation.fazer", "Fazer")} value={tipo} onChange={trocar} options={jeitos.filter((j) => !j.desligada)} span={12} /> : null}
      {acoes.map((a, i) => (
        <React.Fragment key={a.id}>
          {varias ? (
            <div className="mk-aut__acao col-span-12">
              <b>{i + 1}. {a.tipo === "propor" ? t("automation.deixarPronto", "Deixar pronto") : t("automation.avisar", "Avisar")}</b>
              <button type="button" className="tb-btn tb-btn-icon mk-aut__tirar" aria-label={t("automation.tirarAcao", "Tirar a ação {{n}}", { n: i + 1 })} onClick={() => mudar([{ op: "remover_acao", id: a.id }])}><Tirar className="h-4 w-4" aria-hidden /></button>
            </div>
          ) : null}
          {a.tipo === "avisar" ? <Aviso acao={a} mesa={mesa} por={por(a)} />
            : desenhavel(a) ? (
              <>
                {opcoesDoPronto(a).length > 1 ? <Escolha label={t("automation.oQueFicaPronto", "O que fica pronto")} value={a.operacao} span={12} onChange={(qual) => trocarPronto(a, qual)} options={opcoesDoPronto(a)} /> : null}
                {doModulo(a) ? <LancamentoNoModulo acao={a} mesa={mesa} por={por(a)} /> : <Proposta acao={a} mesa={mesa} por={por(a)} />}
              </>
            )
              : <p className="mk-studio__nota col-span-12">{t("automation.lancamentoDaConversa", "{{titulo}}: {{operacao}}. Montado na conversa; os campos dele se mudam por lá.", { titulo: a.titulo, operacao: existe.operacoes[a.operacao]?.nome ?? a.operacao })}</p>}
        </React.Fragment>
      ))}
      {repete ? (
        <Escolha
          label={t("automation.repetir", "Repetir")} value={doc.repetir} span={6} onChange={(como) => mudar([{ op: "repetir", como }])}
          options={[{ value: "quando_comecar", label: t("automation.soCasoNovo", "Só quando aparecer caso novo") }, { value: "todo_dia", label: t("automation.todoDiaEnquantoDurar", "Todo dia, enquanto durar") }]}
        />
      ) : null}
    </Etapa>
  );
}
