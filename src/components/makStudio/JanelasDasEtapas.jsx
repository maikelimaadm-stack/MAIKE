import React, { useState } from "react";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import CondicaoDoCampo, { condicaoPronta } from "./CondicaoDoCampo";
import { Nota } from "./PecasDoStudio";
import { camposParaEtapas, criarEtapas, escolhaDeQuem, etapasNaTela, quemEscolhido, quemPodePassar, salvarEtapa, salvarPassagem } from "@/domain/makStudio/etapas";
import { camposDaCondicao, condicaoNaTela } from "@/domain/makStudio/montagem";
import { condicaoEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { t } from "@/lib/i18n";
import { LIMITES, semAcento } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {(alteracoes: any[]) => Promise<string|null>} Salvar @typedef {import("@/domain/makStudio/etapas").Passagem} Passagem */

/**
 * A moldura das três janelas: o formulário, o erro e os dois botões.
 * @param {{ titulo: string, testId: string, aoFechar: () => void, salvar: Salvar, pronto: () => { alteracoes: any[] }|{ problema: string }, children: React.ReactNode }} props
 */
function Janela({ titulo, testId, aoFechar, salvar, pronto, children }) {
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const r = pronto();
    if ("problema" in r) { setErro(r.problema); return; }
    setSalvando(true);
    const problema = await salvar(r.alteracoes);
    setSalvando(false);
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto onFechar={aoFechar} podeFechar={!salvando} titulo={titulo} testId={testId}
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form={`${testId}-form`} className="tb-btn tb-btn-green" disabled={salvando}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id={`${testId}-form`} onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>{children}</div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}

const CAMPO_NOVO = "#novo";
/** Por onde começar: um campo novo com as etapas, ou uma lista que já existe. @param {{ definicao: Record<string, any>, salvar: Salvar, aoFechar: () => void }} props */
export function JanelaDeEtapas({ definicao, salvar, aoFechar }) {
  const campos = camposParaEtapas(definicao);
  const [campo, setCampo] = useState(CAMPO_NOVO);
  const [texto, setTexto] = useState("");
  const pronto = () => {
    if (campo !== CAMPO_NOVO) return { alteracoes: criarEtapas(definicao, { campo, nomes: [] }) };
    const nomes = texto.split("\n").map((x) => x.trim()).filter(Boolean);
    if (nomes.length < 2) return { problema: t("studio.duasEtapas", "Escreva pelo menos duas etapas, uma em cada linha.") };
    if (new Set(nomes.map(semAcento)).size !== nomes.length) return { problema: t("studio.etapaRepetida", "Há duas etapas com o mesmo nome.") };
    if (nomes.length > LIMITES.opcoes || nomes.some((x) => [...x].length > LIMITES.rotulo)) return { problema: t("studio.etapaComprida", "Há um nome comprido demais, ou etapas demais.") };
    return { alteracoes: criarEtapas(definicao, { campo: "", nomes }) };
  };
  return (
    <Janela titulo={t("studio.criarEtapas", "Criar etapas")} testId="studio-janela-etapas" aoFechar={aoFechar} salvar={salvar} pronto={pronto}>
      {campos.length ? <CampoSelect label={t("studio.ondeFicamAsEtapas", "Onde ficam as etapas")} value={campo} onChange={setCampo} span={12} options={[{ value: CAMPO_NOVO, label: t("studio.numCampoNovo", "Num campo novo, Etapa") }, ...campos.map((c) => ({ value: c.id, label: t("studio.etapasNoCampo", "No campo {{campo}}", { campo: c.rotulo }) }))]} /> : null}
      {campo === CAMPO_NOVO ? <CampoTextoLongo label={t("studio.etapasUmaPorLinha", "Etapas, uma em cada linha")} value={texto} onChange={setTexto} maxLength={2000} /> : null}
      <div className="col-span-12"><Nota>{t("studio.primeiraEUltima", "Cada registro começa na primeira e termina na última. Dá para mudar depois.")}</Nota></div>
    </Janela>
  );
}

const cores = () => [
  { value: "", label: t("studio.semCor", "Sem cor") }, { value: "verde", label: t("studio.verde", "Verde") }, { value: "amarelo", label: t("studio.amarelo", "Amarelo") },
  { value: "vermelho", label: t("studio.vermelho", "Vermelho") }, { value: "azul", label: t("studio.azul", "Azul") }, { value: "cinza", label: t("studio.cinza", "Cinza") },
];
/** Uma etapa: o nome, a cor e se encerra. @param {{ definicao: Record<string, any>, id: string, salvar: Salvar, aoFechar: () => void }} props `id` vazio = etapa nova */
export function JanelaDaEtapa({ definicao, id, salvar, aoFechar }) {
  const e = /** @type {NonNullable<ReturnType<typeof etapasNaTela>>} */ (etapasNaTela(definicao));
  const atual = e.opcoes.find((o) => o.id === id);
  const [f, setF] = useState({ rotulo: String(atual?.rotulo ?? ""), cor: String(atual?.cor ?? ""), encerra: e.fim.includes(id) });
  const pronto = () => {
    const rotulo = f.rotulo.trim();
    if (!rotulo) return { problema: t("studio.escrevaONomeDaEtapa", "Escreva o nome da etapa.") };
    if (e.opcoes.some((o) => o.id !== id && semAcento(o.rotulo) === semAcento(rotulo))) return { problema: t("studio.etapaRepetida", "Há duas etapas com o mesmo nome.") };
    return { alteracoes: salvarEtapa(definicao, id, { ...f, rotulo }) };
  };
  return (
    <Janela titulo={id ? t("studio.mudarEtapa", "Mudar a etapa") : t("studio.novaEtapa", "Nova etapa")} testId="studio-janela-etapa" aoFechar={aoFechar} salvar={salvar} pronto={pronto}>
      <CampoTexto label={t("common.nome", "Nome")} value={f.rotulo} onChange={(rotulo) => setF((x) => ({ ...x, rotulo }))} keepCase required maxLength={LIMITES.rotulo} span={12} />
      <CampoSelect label={t("studio.cor", "Cor")} value={f.cor} onChange={(cor) => setF((x) => ({ ...x, cor }))} span={12} options={cores()} />
      {id === e.inicial ? null : <B1ChaveRow label={t("studio.encerraOProcesso", "Encerra o processo")} checked={f.encerra} span={12} onChange={(/** @type {boolean} */ encerra) => setF((x) => ({ ...x, encerra }))} />}
    </Janela>
  );
}

/** Uma passagem: de qual para qual, quem pode e quando. @param {{ definicao: Record<string, any>, passagem: Passagem|null, salvar: Salvar, aoFechar: () => void }} props */
export function JanelaDaPassagem({ definicao, passagem, salvar, aoFechar }) {
  const e = /** @type {NonNullable<ReturnType<typeof etapasNaTela>>} */ (etapasNaTela(definicao));
  // A condição olha o registro antes de passar, e a etapa dele já é o "de".
  const campos = camposDaCondicao(definicao).filter((c) => c.id !== e.campo);
  const escolhida = passagem?.quando === undefined ? null : condicaoNaTela(passagem.quando, campos);
  const [quando, setQuando] = useState(escolhida ?? { campo: "", op: "", valor: "" });
  // A condição que a conversa montou e esta janela não sabe mostrar fica como está.
  const [propria, setPropria] = useState(passagem?.quando !== undefined && !escolhida);
  const [comCondicao, setComCondicao] = useState(passagem?.quando !== undefined);
  const etapas = e.opcoes.filter((o) => o.inativa !== true || o.id === passagem?.de || o.id === passagem?.para).map((o) => ({ value: o.id, label: o.rotulo }));
  const deOnde = etapas.filter((o) => !e.fim.includes(o.value));
  const [f, setF] = useState({ de: passagem?.de ?? "", para: passagem?.para ?? "", quem: escolhaDeQuem(passagem) });
  const por = (/** @type {"de"|"para"|"quem"} */ k) => (/** @type {string} */ v) => setF((x) => ({ ...x, [k]: v }));
  const pronto = () => {
    if (!f.de || !f.para) return { problema: t("studio.escolhaAsEtapas", "Escolha de qual etapa para qual.") };
    const condicao = !comCondicao ? undefined : propria ? passagem?.quando : condicaoPronta(quando, campos);
    if (condicao === null) return { problema: t("studio.escolhaACondicao", "Escolha o campo e o valor da condição.") };
    return salvarPassagem(definicao, passagem, { de: f.de, para: f.para, ...quemEscolhido(f.quem), ...(condicao === undefined ? {} : { quando: condicao }) });
  };
  return (
    <Janela titulo={passagem ? t("studio.mudarPassagem", "Mudar a passagem") : t("studio.novaPassagem", "Nova passagem")} testId="studio-janela-passagem" aoFechar={aoFechar} salvar={salvar} pronto={pronto}>
      <CampoSelect label={t("studio.deEtapa", "De")} value={f.de} onChange={por("de")} span={12} options={deOnde} placeholder={t("studio.escolha", "Escolha")} required />
      <CampoSelect label={t("studio.paraEtapa", "Para")} value={f.para} onChange={por("para")} span={12} options={etapas.filter((o) => o.value !== f.de)} placeholder={t("studio.escolha", "Escolha")} required />
      <CampoSelect label={t("studio.quemPassa", "Quem pode passar")} value={f.quem} onChange={por("quem")} span={12} options={quemPodePassar(definicao)} />
      {campos.length ? <B1ChaveRow label={t("studio.comCondicao", "Só com uma condição")} checked={comCondicao} span={12} onChange={(/** @type {boolean} */ v) => { setComCondicao(v); if (!v) setPropria(false); }} /> : null}
      {comCondicao && propria ? <div className="col-span-12"><Nota>{condicaoEmPalavras(passagem?.quando, definicao.campos ?? [])}</Nota></div> : null}
      {comCondicao && !propria ? <CondicaoDoCampo escolha={quando} campos={campos} aoMudar={setQuando} /> : null}
    </Janela>
  );
}
