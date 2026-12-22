import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "@/styles/mak-studio.css";
import "@/styles/mak-automacoes.css";
import DetalheDaAutomacao, { AutomacaoFechada } from "./DetalheDaAutomacao";
import JanelaDeProntas from "./JanelaDeProntas";
import ListaDeAutomacoes from "./ListaDeAutomacoes";
import { useMesaDaAutomacao } from "./useMesaDaAutomacao";
import useChatDaTela from "@/hooks/useChatDaTela";
import { confirmar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";
import { automacaoVazia } from "../../../compartilhado/plataforma/automacoes/index.js";

const querSair = () => confirmar({ titulo: t("automation.sairSemSalvar", "Sair sem salvar?"), descricao: t("automation.sairSemSalvarNota", "As mudanças que ainda não foram salvas se perdem."), textoConfirmar: t("common.sair", "Sair"), perigo: true });

/** A automação do endereço, com a mesa dela. @param {{ id: string|null, nova: any, empresaId: string, aoGuardar: (id: string) => void, aoVoltar: () => void, aoArquivar: () => void, pendente: React.MutableRefObject<boolean> }} props */
function Aberta({ id, nova, empresaId, aoGuardar, aoVoltar, aoArquivar, pendente }) {
  const mesa = useMesaDaAutomacao({ id, nova, empresaId, aoGuardar });
  pendente.current = mesa.pendente && Boolean(mesa.gravada || mesa.doc?.quando);
  if (mesa.carregando || !mesa.doc || !mesa.existe) return <AutomacaoFechada erro={mesa.erro} aoVoltar={aoVoltar} tentar={mesa.tentarDeNovo} />;
  return <DetalheDaAutomacao mesa={mesa} empresaId={empresaId} aoVoltar={aoVoltar} aoArquivar={aoArquivar} />;
}

/**
 * D-PROD-737 — as automações dentro do MAK Studio. O endereço diz o que está aberto (`&automacao=<id>` ou `&nova=1`), então o
 * Voltar e o link funcionam.
 * @param {{ barra: React.ReactNode, empresaId: string|null }} props `barra`: a troca de parte do Studio, que fica no alto da lista
 */
export default function ParteDeAutomacoes({ barra, empresaId }) {
  const navegar = useNavigate();
  const { search } = useLocation();
  const parametros = new URLSearchParams(search);
  const id = parametros.get("automacao");
  const [nova, setNova] = useState(/** @type {any} */ (null));
  const criando = parametros.has("nova") && nova !== null;
  const naLista = !id && !criando;
  const chat = useChatDaTela();
  const [prontas, setProntas] = useState(false);
  const pendente = useRef(false);

  const endereco = useCallback((/** @type {Record<string, string>} */ o) => {
    const p = new URLSearchParams(window.location.search || search);
    p.delete("automacao"); p.delete("nova");
    for (const [k, v] of Object.entries(o)) p.set(k, v);
    return `?${p.toString()}`;
  }, [search]);
  const irPara = useCallback((/** @type {Record<string, string>} */ o, replace = false) => navegar(endereco(o), { replace }), [navegar, endereco]);

  // O Voltar do aparelho muda o endereço antes de perguntar: a que estava aberta, com mudança por salvar, espera a resposta.
  const aberta = useRef(/** @type {{ search: string, id: string|null }|null} */ (null));
  if (!naLista) aberta.current = { search, id };
  const saindo = naLista && aberta.current !== null && pendente.current;
  const [, redesenhar] = useState(0);
  const sair = useRef(async () => {});
  sair.current = async () => {
    const antes = aberta.current;
    if (saindo && antes && !(await querSair())) { navegar(antes.search); return; }
    aberta.current = null;
    pendente.current = false;
    setNova(null);
    redesenhar((n) => n + 1);
  };
  useEffect(() => { if (naLista && aberta.current) void sair.current(); }, [naLista]);

  const comecarCom = (/** @type {any} */ documento) => { setProntas(false); setNova(documento); irPara({ nova: "1" }); };
  const comecar = (/** @type {"conversa"|"pronta"|"branco"} */ como) => {
    if (como === "conversa") chat.abrir();
    else if (como === "pronta") setProntas(true);
    else comecarCom({ ...automacaoVazia(t("automation.novaAutomacao", "Nova automação")), quando: { tipo: "horario", hora: 7 } });
  };
  const paraALista = () => { aberta.current = null; pendente.current = false; setNova(null); irPara({}, true); };
  const voltar = async () => { if (!pendente.current || (await querSair())) paraALista(); };

  if (!empresaId) return <AutomacaoFechada erro={null} aoVoltar={() => navegar(-1)} tentar={() => {}} />;
  if (!naLista || saindo) {
    const qual = saindo ? aberta.current?.id ?? null : id;
    return <Aberta key={`${empresaId}.${qual ?? "nova"}`} id={qual} nova={nova} empresaId={empresaId} pendente={pendente} aoGuardar={(feito) => irPara({ automacao: feito }, true)} aoVoltar={() => void voltar()} aoArquivar={paraALista} />;
  }
  return (
    <>
      <ListaDeAutomacoes barra={barra} empresaId={empresaId} abrir={(qual) => irPara({ automacao: qual })} comecar={comecar} />
      {prontas ? <JanelaDeProntas comecar={comecarCom} aoFechar={() => setProntas(false)} /> : null}
    </>
  );
}
