import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import DesenhoDoInicio from "./DesenhoDoInicio";
import { Botao, Cartao, Linha, Linhas, Nota, paradoEnquanto } from "./PecasDoStudio";
import { temInicioProprio } from "@/domain/makStudio/aplicativoNoMenu";
import { LIMITE_DE_ATALHOS, atalhoDoItem, diasNoAparelho, incluirItem, moverItem, nomeDoItem, oQuePodeEntrar, porAtalho } from "@/domain/makStudio/montarAplicativo";
import { ROTULO_DA_ACAO_OFFLINE, ROTULO_DA_PLATAFORMA, ROTULO_DO_FUNCIONAMENTO } from "@/domain/makStudio/textosDoStudio";
import { nomesDoRegistro } from "@/domain/makStudio/usoNaTela";
import { listarDoStudio } from "@/services/makStudioService";
import { ICONE_DO_MODULO } from "@/lib/icones/iconesDoSistema";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { PLATAFORMAS } from "../../../compartilhado/makStudio/aplicativo.js";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { politicaOffline } from "../../../compartilhado/makStudio/definicao.js";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";

/** @typedef {import("./useMesaDoStudio").MesaDoStudio} MesaDoStudio @typedef {(alteracoes: any[]) => Promise<boolean>} Mudar */
const ACOES = /** @type {const} */ (["consultar", "criar", "editar", "excluir", "confirmar", "anexos", "gps"]);
const uma = /** @type {any} */ ({ "--b1-colunas": 1 });

/** O nome, o ícone, o que abre primeiro e como funciona. @param {{ app: any, parado: boolean, nomes: Array<{ value: string, label: string }>, mudar: Mudar }} props */
function Dados({ app, parado, nomes, mudar }) {
  const [nome, setNome] = useState(String(app.nome ?? ""));
  useEffect(() => { setNome(String(app.nome ?? "")); }, [app.nome]);
  const dados = (/** @type {Record<string, any>} */ d) => mudar([{ op: "definir_dados", dados: d }]);
  const guardarNome = async () => {
    const novo = nome.trim();
    if (novo === app.nome || (novo && await dados({ nome: novo }))) return;
    setNome(String(app.nome ?? ""));
  };
  return (
    <Cartao titulo={t("studio.aplicativo", "Aplicativo")}>
      <form className="b1 mg-b1-form-grid" style={uma} onSubmit={(e) => { e.preventDefault(); void guardarNome(); }} onBlur={() => void guardarNome()}>
        <CampoTexto label={t("common.nome", "Nome")} value={nome} onChange={setNome} readOnly={parado} required keepCase maxLength={LIMITES.nome} span={12} testId="studio-aplicativo-nome" />
        <CampoSelect label={t("studio.icone", "Ícone")} value={app.icone ?? ""} placeholder={t("studio.semIcone", "Sem ícone")} onChange={(v) => void dados({ icone: v || null })} options={CATALOGO_DO_MAIKE.icones.map((i) => ({ value: i, label: ICONE_DO_MODULO[/** @type {keyof typeof ICONE_DO_MODULO} */ (i)]?.rotulo ?? i }))} readOnly={parado} span={12} />
        <CampoSelect label={t("studio.abrePrimeiro", "Abre primeiro")} value={app.tela_inicial ?? ""} placeholder={t("studio.inicioDoAplicativo", "Início do aplicativo")} onChange={(v) => void dados({ tela_inicial: v || null })} options={nomes} readOnly={parado} span={12} dica={app.tela_inicial && temInicioProprio(app) ? t("studio.voltarLevaAoInicio", "O Voltar leva ao início do aplicativo.") : undefined} />
        <CampoSelect label={t("studio.comoFunciona", "Como funciona")} value={app.funcionamento} onChange={(v) => void dados({ funcionamento: v })} options={Object.keys(ROTULO_DO_FUNCIONAMENTO).map((k) => ({ value: k, label: ROTULO_DO_FUNCIONAMENTO[k] }))} readOnly={parado} span={12} />
      </form>
      <Nota>{temInicioProprio(app) ? t("studio.temEntradaNoMenu", "Depois de publicado, aparece no menu, em Módulos criados, com a tela de início.") : t("studio.umItemSoNoMenu", "Com um item só, quem usa abre direto o módulo, em Módulos criados. Com mais de um item ou atalho, o aplicativo ganha a própria entrada no menu.")}</Nota>
    </Cartao>
  );
}

/** Os módulos e as telas do aplicativo: incluir, pôr em ordem e retirar. @param {{ app: any, mesa: MesaDoStudio, nomeDe: (i: any) => string, mudar: Mudar }} props */
function Itens({ app, mesa, nomeDe, mudar }) {
  const itens = /** @type {any[]} */ (app.itens ?? []);
  const entram = oQuePodeEntrar(app, mesa.modulos);
  const parado = mesa.guardando;
  return (
    <Cartao titulo={t("studio.itensDoAplicativo", "Módulos e telas")} testId="studio-aplicativo-itens">
      <Linhas>
        {itens.map((i, n) => (
          <Linha
            key={i.id}
            nome={nomeDe(i)}
            detalhe={i.tela ? t("studio.telaDoSistema", "Tela do sistema") : mesa.modulos.get(i.modulo)?.publicado === false ? t("studio.moduloAindaNaoPublicado", "Módulo ainda não publicado") : t("studio.modulo", "Módulo")}
            rotuloDoMenu={t("finance.opcoesDe", "Opções de {{rotulo}}", { rotulo: nomeDe(i) })}
            itens={[
              { id: "subir", titulo: t("studio.subir", "Subir"), simbolo: "arrow.up", desativado: parado || n === 0, fazer: () => void mudar(moverItem(app, i.id, -1)) },
              { id: "descer", titulo: t("studio.descer", "Descer"), simbolo: "arrow.down", desativado: parado || n === itens.length - 1, fazer: () => void mudar(moverItem(app, i.id, 1)) },
              { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, desativado: parado || itens.length === 1, fazer: () => void mudar([{ op: "remover_item", id: i.id }]) },
            ]}
            testId={`studio-item-${i.id}`}
          />
        ))}
      </Linhas>
      {entram.length ? (
        <div className="b1 mg-b1-form-grid" style={uma}>
          <CampoSelect label={t("studio.incluirNoAplicativo", "Incluir módulo ou tela")} value="" placeholder="" onChange={(v) => { if (v) void mudar(incluirItem(app, v, mesa.modulos)); }} options={entram} readOnly={parado} span={12} dica={t("studio.soModuloPublicado", "Aparecem os módulos já publicados e as telas do sistema.")} />
        </div>
      ) : null}
    </Cartao>
  );
}

/** O que fica no aparelho e quando sobe. @param {{ def: any, doModulo: boolean, parado: boolean, mudar: Mudar }} props `doModulo`: há um módulo aberto; senão, vale para todos os do aplicativo */
function SemInternet({ def, doModulo, parado, mudar }) {
  const offline = politicaOffline(def);
  const por = (/** @type {Record<string, any>} */ o) => void mudar([{ op: "definir_offline", offline: o }]);
  const chave = (/** @type {string} */ k, /** @type {string} */ rotulo, /** @type {string|null} */ detalhe = null) => (
    <Linha key={k} nome={rotulo} detalhe={detalhe} lado={<B1Switch checked={/** @type {any} */ (offline)[k] === true} ariaLabel={rotulo} disabled={parado} onChange={(/** @type {boolean} */ v) => por({ [k]: v })} />} />
  );
  return (
    <Cartao titulo={t("studio.semInternet", "Sem internet")} testId="studio-sem-internet">
      <Linhas>
        {doModulo ? ACOES.map((k) => chave(k, ROTULO_DA_ACAO_OFFLINE[k])) : null}
        {chave("arquivos_so_wifi", t("studio.arquivosSoNoWifi", "Fotos e documentos só no Wi-Fi"), t("studio.arquivosSoNoWifiNota", "O registro sobe e o arquivo espera. O iPhone e o computador não dizem o tipo de internet: neles, o arquivo sobe em qualquer uma."))}
      </Linhas>
      <div className="b1 mg-b1-form-grid" style={uma}>
        <CampoSelect label={t("studio.quandoEnviar", "Quando enviar")} value={offline.sincronizar} onChange={(v) => por({ sincronizar: v })} readOnly={parado} span={12} options={[{ value: "automatica", label: t("studio.sozinhoQuandoHouverSinal", "Sozinho, quando houver sinal") }, { value: "manual", label: t("studio.soComEnviarAgora", "Só quando a pessoa tocar em Enviar agora") }]} />
        {doModulo ? <CampoSelect label={t("studio.ficaNoAparelho", "O que fica no aparelho")} value={offline.dados.recorte === "usuario" ? "usuario" : "empresa"} onChange={(v) => por({ dados: { ...offline.dados, recorte: v } })} readOnly={parado} span={12} options={[{ value: "empresa", label: t("studio.osDaFazenda", "Os registros da fazenda") }, { value: "usuario", label: t("studio.soOsDaPessoa", "Só os que a pessoa lançou") }]} /> : null}
        {doModulo ? <CampoSelect label={t("studio.porQuantoTempo", "Por quanto tempo")} value={offline.dados.dias === null ? "tudo" : String(offline.dados.dias)} onChange={(v) => por({ dados: { ...offline.dados, dias: v === "tudo" ? null : Number(v) } })} readOnly={parado} span={12} options={diasNoAparelho(offline.dados.dias)} dica={t("studio.pendentesFicamSempre", "O que ainda espera alguém fica sempre, até os {{maximo}} mais novos.", { maximo: LIMITES.registrosNoAparelho })} /> : null}
      </div>
    </Cartao>
  );
}

/** O que o aplicativo junta, por onde se entra, onde aparece e o que dá para fazer sem internet. @param {{ mesa: MesaDoStudio }} props */
export default function AbaAplicativo({ mesa }) {
  const { modulo, aplicativo: app } = mesa;
  const navegar = useNavigate();
  /** @param {"modulo"|"aplicativo"} tipo @returns {Mudar} */
  const em = (tipo) => async (alteracoes) => {
    const problema = await mesa.mudar(tipo, alteracoes);
    if (problema) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), problema);
    return !problema;
  };
  const guardado = mesa.conjunto?.pecas.find((p) => p.chave === "aplicativo")?.definicao.id ?? null;
  /** Na lista, o aplicativo de um módulo só é a linha do módulo; com mais, tem a dele. Quem está montando vai junto. @type {Mudar} */
  const mudarItens = async (alteracoes) => {
    if (!(await em("aplicativo")(alteracoes))) return false;
    const linha = guardado && (await listarDoStudio().catch(() => null))?.linhas.find((l) => l.aplicativo_id === guardado);
    if (linha && linha.id !== mesa.conjunto?.linha.id) {
      navegar(`?definicao=${encodeURIComponent(linha.id)}`, { replace: true });
      if (linha.tipo === "aplicativo") notifySuccess(t("studio.aplicativoComLinhaPropria", "O aplicativo agora junta mais de um módulo e tem a própria linha na lista"));
    }
    return true;
  };
  const criar = async () => {
    mesa.comecar((c, m) => c.comAplicativo(m));
    const r = await mesa.guardar();
    if (!r.lancado) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), r.mensagem);
  };
  const plataformas = /** @type {string[]} */ (app?.plataformas ?? []);
  const nomeDe = (/** @type {any} */ i) => nomeDoItem(i, mesa.modulos, modulo ? String(modulo.nome_plural ?? modulo.nome) : undefined);
  const itens = /** @type {any[]} */ (app?.itens ?? []);
  const atalhos = /** @type {any[]} */ (app?.acoes_rapidas ?? []);
  /** "Nova saída" quando o módulo está aqui; dos outros, a mesa só tem o nome. @param {any} i */
  const nomeDoAtalho = (i) => (!i.modulo ? t("studio.abrirItem", "Abrir {{nome}}", { nome: nomeDe(i) }) : modulo && (itens.length === 1 || i.modulo === mesa.conjunto?.linha.modulo_id) ? nomesDoRegistro(modulo).novo : t("studio.lancarEm", "Lançar em {{nome}}", { nome: nomeDe(i) }));
  const naPrevia = itens.map((i) => ({ id: String(i.id), nome: nomeDe(i) }));
  return (
    <>
      {app ? (
        <>
          <Dados app={app} parado={mesa.guardando} nomes={naPrevia.map((i) => ({ value: i.id, label: i.nome }))} mudar={em("aplicativo")} />
          <Itens app={app} mesa={mesa} nomeDe={nomeDe} mudar={mudarItens} />
          <Cartao titulo={t("studio.atalhos", "Atalhos")} testId="studio-aplicativo-atalhos">
            <Linhas>
              {itens.map((i) => {
                const ligado = Boolean(atalhoDoItem(app, i));
                return <Linha key={i.id} nome={nomeDoAtalho(i)} lado={<B1Switch checked={ligado} ariaLabel={nomeDoAtalho(i)} disabled={mesa.guardando || (!ligado && atalhos.length >= LIMITE_DE_ATALHOS)} onChange={(/** @type {boolean} */ v) => void em("aplicativo")(porAtalho(app, i, v))} />} />;
              })}
            </Linhas>
          </Cartao>
          <Cartao titulo={t("studio.ondeAparece", "Onde aparece")} testId="studio-aplicativo">
            <Linhas>
              {PLATAFORMAS.map((p) => (
                <Linha
                  key={p}
                  nome={ROTULO_DA_PLATAFORMA[p]}
                  lado={<B1Switch checked={plataformas.includes(p)} ariaLabel={ROTULO_DA_PLATAFORMA[p]} disabled={mesa.guardando || (plataformas.length === 1 && plataformas[0] === p)} onChange={(/** @type {boolean} */ v) => void em("aplicativo")([{ op: "definir_dados", dados: { plataformas: PLATAFORMAS.filter((x) => (x === p ? v : plataformas.includes(x))) } }])} />}
                />
              ))}
            </Linhas>
          </Cartao>
          {temInicioProprio(app) ? (
            <Cartao titulo={t("studio.previaDoInicio", "Prévia do início")} testId="studio-previa-do-inicio">
              <div {...paradoEnquanto(true)} aria-busy={undefined}>
                <DesenhoDoInicio
                  doc={app}
                  itens={naPrevia}
                  atalhos={atalhos.flatMap((a) => { const i = itens.find((x) => x.id === a.item); return i ? [{ id: a.id, item: { id: i.id, nome: nomeDe(i) }, nova: a.acao === "novo", rotulo: a.rotulo ?? nomeDoAtalho(i) }] : []; })}
                  detalhes={Object.fromEntries(itens.filter((i) => i.modulo).map((i) => [i.id, t("studio.nadaPendente", "Nada pendente")]))}
                  hoje={[]}
                />
              </div>
            </Cartao>
          ) : null}
        </>
      ) : (
        <Cartao titulo={t("studio.aplicativo", "Aplicativo")} acao={<Botao comMais rotulo={t("studio.criarOAplicativo", "Criar o aplicativo")} onClick={criar} disabled={mesa.guardando || !modulo} testId="studio-criar-aplicativo" />}>
          <Nota>{t("studio.semAplicativo", "Este módulo ainda não tem um aplicativo. Com ele, quem está no campo abre direto no lançamento.")}</Nota>
        </Cartao>
      )}
      {modulo || app ? <SemInternet def={modulo ?? app} doModulo={Boolean(modulo)} parado={mesa.guardando} mudar={em(modulo ? "modulo" : "aplicativo")} /> : null}
    </>
  );
}
