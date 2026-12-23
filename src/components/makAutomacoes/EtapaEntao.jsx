import React, { useRef } from "react";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { useCelular } from "@/components/common/MobileSheet";
import { NumeroDaRegra } from "./CamposDaRegra";
import { Escolha, Etapa, Segmento } from "./PecasDaAutomacao";
import TextoComCampos from "./TextoComCampos";
import { acaoServe, avisoNovo, daParaPropor, juntarAvisos, propostaDesenhavel, propostaNova } from "@/domain/makAutomacoes/editor";
import { t } from "@/lib/i18n";
import { LIMITES_AUTOMACAO } from "../../../compartilhado/plataforma/automacoes/index.js";

/** @typedef {import("./useMesaDaAutomacao").MesaDaAutomacao} MesaDaAutomacao */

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
      <Escolha label={t("automation.tipoDaManutencao", "Tipo")} value={acao.corpo.tipo} span={6} onChange={(tipo) => noCorpo({ tipo })} options={[{ value: "PREVENTIVA", label: t("automation.preventiva", "Preventiva") }, { value: "CORRETIVA", label: t("automation.corretiva", "Corretiva") }]} />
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
  const propor = daParaPropor(doc, existe);
  const rotulo = t("automation.entao", "Então");
  const jeitos = [{ value: "avisar", label: t("automation.avisar", "Avisar") }, { value: "propor", label: t("automation.deixarPronto", "Deixar pronto"), desligada: propor || tipo === "propor" ? "" : t("automation.soComMaquina", "Só com uma lista de máquinas, para deixar uma manutenção pronta") }];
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
  const repete = doc.olhar && doc.olhar.so_do_fato !== true;
  return (
    <Etapa numero={3} titulo={rotulo} testId="automacao-entao" lado={<Segmento rotulo={rotulo} opcoes={jeitos} value={tipo} onChange={trocar} testId="automacao-acao" />} depois={tipo === "propor" ? <p className="mk-studio__nota">{t("automation.soGravaConfirmado", "Fica esperando em Lançamentos prontos. Só grava quando uma pessoa confirma.")}</p> : null}>
      {celular ? <Escolha label={t("automation.fazer", "Fazer")} value={tipo} onChange={trocar} options={jeitos.filter((j) => !j.desligada)} span={12} /> : null}
      {acoes.map((a) => (a.tipo === "avisar" ? <Aviso key={a.id} acao={a} mesa={mesa} por={por(a)} />
        : propostaDesenhavel(a) ? <Proposta key={a.id} acao={a} mesa={mesa} por={por(a)} />
          : <p key={a.id} className="mk-studio__nota col-span-12">{t("automation.lancamentoDaConversa", "{{titulo}}: {{operacao}}. Montado na conversa; os campos dele se mudam por lá.", { titulo: a.titulo, operacao: existe.operacoes[a.operacao]?.nome ?? a.operacao })}</p>))}
      {repete ? (
        <Escolha
          label={t("automation.repetir", "Repetir")} value={doc.repetir} span={6} onChange={(como) => mudar([{ op: "repetir", como }])}
          options={[{ value: "quando_comecar", label: t("automation.soCasoNovo", "Só quando aparecer caso novo") }, { value: "todo_dia", label: t("automation.todoDiaEnquantoDurar", "Todo dia, enquanto durar") }]}
        />
      ) : null}
    </Etapa>
  );
}
