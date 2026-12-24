import React from "react";
import PrimeiraTela, { AbrirOuMudar } from "./PrimeiraTela";
import useChatDaTela from "@/hooks/useChatDaTela";
import { ICONE_DA_ACAO, ICONE_DO_MODULO, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";
import { MODELOS_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/modelos/index.js";
import { modelosQueServem } from "../../../compartilhado/makStudio/modelos.js";

/** @typedef {import("@/domain/makStudio/listaDoStudio").LinhaDoStudio} LinhaDoStudio */
const [Novo, Conversa] = [ICONE_DA_ACAO.novo.web, ICONE_DA_ACAO.criarPelaConversa.web];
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
 * @param {{ linhas: LinhaDoStudio[]|undefined, barra: React.ReactNode, doModelo: (id: string) => void, comecar: (como: any) => void, abrir: (l: LinhaDoStudio) => void, usar: (l: LinhaDoStudio) => void, verTabela: () => void, erro?: React.ReactNode }} props
 */
export default function InicioDoStudio({ linhas, barra, doModelo, comecar, abrir, usar, verTabela, erro = null }) {
  const chat = useChatDaTela();
  const servem = modelosQueServem(MODELOS_DO_MAIKE, { catalogo: CATALOGO_DO_MAIKE });
  const prontos = PRIMEIROS.map((id) => servem.find((m) => m.id === id)).filter(Boolean);
  const meus = (linhas ?? []).filter((l) => l.situacao !== "arquivado");
  const Modulo = ICONE_DO_MODULO["modulos-criados"].web;
  return (
    <PrimeiraTela
      alto={barra}
      pergunta={t("studio.oQueControlar", "O que você quer controlar?")}
      nota={t("studio.escolhaUmPronto", "Escolha um pronto, mude o que quiser e já use.")}
      prontos={prontos.map((/** @type {any} */ m) => ({ id: m.id, nome: m.nome, nota: O_QUE_ANOTA[m.id]?.() ?? m.descricao, Icone: iconeDo(m) }))}
      quantos={servem.length}
      aoEscolher={doModelo}
      verTodos={() => comecar("modelo")}
      botoes={[
        { id: "branco", rotulo: t("studio.criarDoZero", "Criar do zero"), Icone: Novo, fazer: () => comecar("branco") },
        ...(chat.existe ? [{ id: "conversa", rotulo: t("studio.pedirAoMakIa", "Pedir ao MAK IA"), Icone: Conversa, fazer: () => comecar("conversa") }] : []),
      ]}
      mais={[
        { id: "arquivo", titulo: t("studio.trazerDeArquivo", "Trazer de um arquivo"), simbolo: sfDaAcao("importar"), fazer: () => comecar("arquivo") },
        { id: "cadastro", titulo: t("studio.camposNumCadastro", "Campos num cadastro"), simbolo: sfDaAcao("camposNumCadastro"), fazer: () => comecar("cadastro") },
      ]}
      titulo={t("studio.seusModulos", "Seus módulos")}
      meus={linhas ? meus.map((l) => ({ id: l.id, nome: l.nome, nota: comoEsta(l), Icone: Modulo, lado: <AbrirOuMudar nome={l.nome} pronto={l.situacao === "publicado" && Boolean(l.modulo_id)} abrir={() => usar(l)} mudar={() => abrir(l)} /> })) : null}
      erro={erro}
      verTabela={verTabela}
      testId="modulos"
    />
  );
}
