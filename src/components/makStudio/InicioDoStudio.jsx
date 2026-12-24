import React from "react";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { Botao, Nota } from "./PecasDoStudio";
import useChatDaTela from "@/hooks/useChatDaTela";
import { ICONE_DA_ACAO, ICONE_DO_MODULO, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";
import { MODELOS_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/modelos/index.js";
import { modelosQueServem } from "../../../compartilhado/makStudio/modelos.js";

/** @typedef {import("@/domain/makStudio/listaDoStudio").LinhaDoStudio} LinhaDoStudio */
const [Novo, Conversa, Mais] = [ICONE_DA_ACAO.novo.web, ICONE_DA_ACAO.criarPelaConversa.web, ICONE_DA_ACAO.maisOpcoes.web];
/** Os que abrem a tela, na ordem; os outros vêm em "Ver todos". */
const PRIMEIROS = ["checklist-de-maquinas", "saida-de-madeira", "ordem-de-servico", "frete", "compra-de-insumo", "visita-tecnica"];
/** O que se anota em cada um, em poucas palavras. @type {Record<string, () => string>} */
const O_QUE_ANOTA = {
  "checklist-de-maquinas": () => t("studio.anotaChecklist", "Óleo, pneus, freios e o que precisa de conserto"),
  "saida-de-madeira": () => t("studio.anotaMadeira", "Motorista, veículo, volume, valor e foto"),
  "ordem-de-servico": () => t("studio.anotaServico", "O serviço, quem faz, o prazo e o custo"),
  frete: () => t("studio.anotaFrete", "Transportador, percurso, peso e o que falta pagar"),
  "compra-de-insumo": () => t("studio.anotaCompra", "Produtos, lote, validade e total do pedido"),
  "visita-tecnica": () => t("studio.anotaVisita", "O que foi visto, a recomendação e o prazo"),
};
const iconeDo = (/** @type {any} */ m) => /** @type {any} */ (ICONE_DO_MODULO)[MODELOS_DO_MAIKE.find((x) => x.id === m.id)?.pecas[0].documento.icone ?? ""]?.web ?? ICONE_DO_MODULO["modulos-criados"].web;

/** Quanto o módulo já é usado, ou o que falta para usar. @param {LinhaDoStudio} l */
const comoEsta = (l) => {
  if (l.situacao === "publicado") return l.registros ? t("studio.quantosRegistros", { one: "{{n}} registro", other: "{{n}} registros" }, { count: l.registros, n: numeroNaTela(l.registros) }) : t("studio.nenhumRegistro", "Nenhum registro ainda");
  return l.situacao === "desativado" || l.situacao === "arquivado" ? t("studio.foraDeUso", "Fora de uso") : t("studio.faltaUsar", "Falta terminar");
};

/**
 * A primeira tela do MAK Studio: a pergunta, os prontos para escolher e, embaixo, o que a pessoa já criou.
 * @param {{ linhas: LinhaDoStudio[]|undefined, barra: React.ReactNode, doModelo: (id: string) => void, comecar: (como: any) => void, abrir: (l: LinhaDoStudio) => void, usar: (l: LinhaDoStudio) => void, verTabela: () => void }} props
 */
export default function InicioDoStudio({ linhas, barra, doModelo, comecar, abrir, usar, verTabela }) {
  const chat = useChatDaTela();
  const servem = modelosQueServem(MODELOS_DO_MAIKE, { catalogo: CATALOGO_DO_MAIKE });
  const prontos = PRIMEIROS.map((id) => servem.find((m) => m.id === id)).filter(Boolean);
  const meus = (linhas ?? []).filter((l) => l.situacao !== "arquivado");
  const Modulo = ICONE_DO_MODULO["modulos-criados"].web;
  return (
    <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
      <div className="mk-studio" data-testid="studio-inicio">
        {barra}
        <div className="mk-studio__corpo">
          <div className="mk-inicio__pergunta">
            <h2>{t("studio.oQueControlar", "O que você quer controlar?")}</h2>
            <p>{t("studio.escolhaUmPronto", "Escolha um pronto, mude o que quiser e já use.")}</p>
          </div>
          <div className="mk-inicio__prontos">
            {prontos.map((/** @type {any} */ m) => {
              const Icone = iconeDo(m);
              return (
                <button key={m.id} type="button" className="mk-inicio__pronto" onClick={() => doModelo(m.id)}>
                  <span className="mk-inicio__icone"><Icone aria-hidden /></span>
                  <span className="mk-inicio__texto"><b>{m.nome}</b><span>{O_QUE_ANOTA[m.id]?.() ?? m.descricao}</span></span>
                </button>
              );
            })}
          </div>
          <div className="mk-inicio__outros">
            <Botao rotulo={t("studio.verTodosOsProntos", "Ver os {{n}} prontos", { n: servem.length })} onClick={() => comecar("modelo")} />
            <button type="button" className="tb-btn tb-btn-gray" onClick={() => comecar("branco")}><Novo className="h-4 w-4" aria-hidden /> {t("studio.criarDoZero", "Criar do zero")}</button>
            {chat.existe ? <button type="button" className="tb-btn tb-btn-gray" onClick={() => comecar("conversa")}><Conversa className="h-4 w-4" aria-hidden /> {t("studio.pedirAoMakIa", "Pedir ao MAK IA")}</button> : null}
            <MenuSuspenso
              className="tb-btn tb-btn-icon"
              rotulo={t("studio.outrosJeitos", "Outros jeitos de começar")}
              icone={<Mais className="h-4 w-4" aria-hidden />}
              menu={{ itens: [{ id: "arquivo", titulo: t("studio.trazerDeArquivo", "Trazer de um arquivo"), simbolo: sfDaAcao("importar") }, { id: "cadastro", titulo: t("studio.camposNumCadastro", "Campos num cadastro"), simbolo: sfDaAcao("camposNumCadastro") }], aoEscolher: comecar }}
            />
          </div>
          {meus.length ? (
            <section className="mk-inicio__meus" data-testid="studio-meus">
              <div className="mk-studio__cab"><h3>{t("studio.seusModulos", "Seus módulos")}</h3><button type="button" className="mk-inicio__link" onClick={verTabela}>{t("studio.verEmTabela", "Ver em tabela")}</button></div>
              <ul className="mk-studio__linhas">
                {meus.map((l) => {
                  const pronto = l.situacao === "publicado" && l.modulo_id;
                  return (
                    <li key={l.id} className="mk-studio__linha">
                      <span className="mk-inicio__icone"><Modulo aria-hidden /></span>
                      <div className="mk-studio__texto"><b>{l.nome}</b><span>{comoEsta(l)}</span></div>
                      {pronto ? <Botao rotulo={t("studio.mudar", "Mudar")} nome={`${t("studio.mudar", "Mudar")}: ${l.nome}`} onClick={() => abrir(l)} /> : null}
                      <button type="button" className={pronto ? "tb-btn tb-btn-green" : "tb-btn tb-btn-gray"} onClick={() => (pronto ? usar(l) : abrir(l))}>{pronto ? t("studio.abrirModulo", "Abrir") : t("studio.continuar", "Continuar")}</button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : linhas ? null : <Nota>{t("common.carregando", "Carregando…")}</Nota>}
        </div>
      </div>
    </CadastroWorkspace>
  );
}
