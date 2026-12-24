import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import "@/styles/mak-studio.css";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import BarraDePartes from "@/components/makStudio/BarraDePartes";
import DetalheDaExtensao from "@/components/makStudio/DetalheDaExtensao";
import DetalheDoStudio from "@/components/makStudio/DetalheDoStudio";
import JanelaDeComeco from "@/components/makStudio/JanelaDeComeco";
import InicioDoStudio from "@/components/makStudio/InicioDoStudio";
import ListaDoStudio from "@/components/makStudio/ListaDoStudio";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import { PARTES_DO_STUDIO } from "@/components/makStudio/partesDoStudio";
import { CHAVE_DO_STUDIO, useMesaDoStudio } from "@/components/makStudio/useMesaDoStudio";
import { registrarConversaDaTela } from "@/domain/assistente/conversaDaTela";
import { cadastroDoStudio } from "@/domain/makStudio/cadastrosDoStudio";
import { cartaoDaProposta } from "@/domain/makStudio/textosDoStudio";
import { useAbertoNoChat } from "@/hooks/useAbertoNoChat";
import useChatDaTela from "@/hooks/useChatDaTela";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { fraseDaRecusa, listarDoStudio } from "@/services/makStudioService";
import { useAuth } from "@/lib/AuthContext";
import { confirmar } from "@/lib/maikeConfirmar";
import AreaPermissaoExplicita from "@/components/common/PermissaoExplicita";
import { urlDoModuloCriado } from "@/lib/menuConfig";
import { createPageUrl } from "@/utils";
import { t } from "@/lib/i18n";
import { MODELOS_DO_MAIKE } from "../../compartilhado/makStudio/hospedeiro/modelos/index.js";

const SEM_MODULOS = /** @type {any[]} */ ([]);
const querSair = () => confirmar({ titulo: t("studio.sairSemSalvar", "Sair sem salvar?"), descricao: t("studio.sairSemSalvarNota", "As mudanças que ainda não foram guardadas se perdem."), textoConfirmar: t("common.sair", "Sair"), perigo: true });
const sugestoes = () => [
  t("studio.sugestaoMadeira", "Crie um aplicativo offline de saída de madeira"),
  t("studio.sugestaoChecklist", "Crie um checklist de máquinas"),
  t("studio.sugestaoVisitas", "Crie um módulo de visitas com data, nome e motivo"),
];

/** D-PROD-746 — a moldura: `?parte=<id>` abre uma das outras partes; sem ele, os módulos. */
export default function MakStudio() {
  const parametros = new URLSearchParams(useLocation().search);
  const pedida = parametros.get("parte");
  const empresaId = useEmpresaSelecionadaId();
  const parte = PARTES_DO_STUDIO.find((p) => p.id === pedida) ?? PARTES_DO_STUDIO[0];
  const relatorio = parte.id === "relatorios" ? parametros.get("relatorio") : null;
  const automacao = parte.id === "automacoes" ? parametros.get("automacao") : null;
  // `g:` é o relatório ou o painel que só a pessoa guardou: a conversa não o muda.
  const painel = parte.id === "relatorios" ? parametros.get("painel") : null;
  const montando = relatorio ?? painel;
  useAbertoNoChat("MakStudio", automacao ? "automacao" : montando?.startsWith("d:") ? (relatorio ? "relatorio" : "painel") : null, automacao ?? montando?.slice(2));
  const barra = <BarraDePartes partes={PARTES_DO_STUDIO} atual={parte.id} />;
  if (!parte.Tela) return <ModulosDoStudio barra={barra} />;
  const Area = parte.explicita ? AreaPermissaoExplicita : React.Fragment;
  return (
    <Suspense fallback={<CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}><div className="mk-studio">{barra}<Nota>{t("common.carregando", "Carregando…")}</Nota></div></CadastroWorkspace>}>
      <Area><parte.Tela barra={barra} empresaId={empresaId} /></Area>
    </Suspense>
  );
}

/**
 * D-PROD-743 — MAK Studio: a lista do que foi criado e, aberto um item, a prévia, os campos, as regras, o aplicativo e as
 * versões. O endereço diz o que está aberto (`?definicao=<id>`, `?novo=1`, `?cadastro=<código>` para campos que ainda vão nascer), então o Voltar e o link funcionam. A conversa
 * do MAK IA muda a proposta que está na prévia; nada é gravado sem o Confirmar.
 * @param {{ barra: React.ReactNode }} props
 */
function ModulosDoStudio({ barra }) {
  const navegar = useNavigate();
  const { search } = useLocation();
  const parametros = new URLSearchParams(search);
  const id = parametros.get("definicao");
  const novo = parametros.has("novo");
  const empresaId = useEmpresaSelecionadaId();
  const { user } = useAuth();
  const chat = useChatDaTela();
  const lista = useQuery({ queryKey: [CHAVE_DO_STUDIO, "definicoes"], queryFn: listarDoStudio });
  const pedido = parametros.get("cadastro");
  const linha = lista.data?.linhas.find((l) => (id ? l.id === id || l.aplicativo_id === id : pedido !== null && l.alvo === pedido)) ?? null;
  useAbertoNoChat("MakStudio", linha ? (linha.tipo === "modulo_e_aplicativo" ? "modulo" : linha.tipo) : pedido ? "cadastro" : null, linha?.id ?? pedido);
  const [secao, setSecao] = useState("");
  const [janela, setJanela] = useState(/** @type {"branco"|"modelo"|"cadastro"|null} */ (null));

  const abrir = useCallback((/** @type {{ id: string }} */ l) => navegar(`?definicao=${encodeURIComponent(l.id)}`), [navegar]);
  const aoGuardar = useCallback((/** @type {string} */ feito) => { if (feito !== id) navegar(`?definicao=${encodeURIComponent(feito)}`, { replace: true }); }, [id, navegar]);
  // D-PROD-749: campos num cadastro que já existe têm mesa própria; a da conversa fica de fora.
  const cadastro = cadastroDoStudio(linha?.alvo ?? pedido);
  const naLista = !id && !novo && !cadastro;
  // O Voltar do aparelho muda o endereço antes de perguntar: o que estava aberto, com mudança por guardar, espera a resposta.
  const aberta = useRef(/** @type {{ search: string, linha: typeof linha }|null} */ (null));
  const pendente = useRef(false);
  if (!naLista && !cadastro) aberta.current = { search, linha };
  const saindo = naLista && aberta.current !== null && pendente.current;
  const mesa = useMesaDoStudio({ linha: saindo ? aberta.current?.linha ?? null : cadastro ? null : linha, modulos: lista.data?.modulos ?? SEM_MODULOS, empresaId, aoGuardar });

  pendente.current = mesa.pendente;
  // A proposta nasceu com a lista aberta (pela conversa, por um modelo ou em branco): abre a tela dela.
  useEffect(() => { if (naLista && !aberta.current && mesa.nasce) { setJanela(null); navegar("?novo=1"); } }, [naLista, mesa.nasce, navegar]);
  const sair = useRef(async () => {});
  sair.current = async () => {
    const antes = aberta.current;
    if (saindo && antes && !(await querSair())) { navegar(antes.search); return; }
    aberta.current = null;
    mesa.descartar();
  };
  useEffect(() => { if (naLista && aberta.current) void sair.current(); }, [naLista]);

  // A conversa lê sempre o estado de agora, sem se registrar de novo a cada mudança.
  const atual = useRef({ mesa, secao, cadastro });
  atual.current = { mesa, secao, cadastro };
  useEffect(() => registrarConversaDaTela({
    sugestoes: () => (atual.current.cadastro ? [] : sugestoes()),
    nota: () => t("studio.conversaNaPrevia", "Pedido simples muda a prévia na hora. O resto eu monto e mostro num cartão, para você confirmar."),
    dizer: (frase) => {
      // A conversa ainda não mexe em cadastro que já existe: aqui, quem responde é o assistente de sempre.
      if (atual.current.cadastro) return null;
      const m = atual.current.mesa;
      const r = m.dizer(frase, atual.current.secao || undefined);
      if (r.fora) return null;
      const { modulo, aplicativo, base } = m.agora();
      const mudou = r.entendi.length > 0 && Boolean(modulo || aplicativo);
      const falta = (r.proposta?.pecas ?? []).flatMap((p) => p.falta_para_publicar.map((x) => x.mensagem));
      const frases = [...r.entendi, ...r.nao_da, ...r.perguntas].map((f) => (/[.?!]$/.test(f) ? f : `${f}.`));
      return { resposta: frases.join(" ") || t("studio.naoEntendi", "Não entendi. Por enquanto entendo só pedidos simples, como \"Adicione um campo de comprador\"."), acoes: mudou ? [cartaoDaProposta({ modulo, aplicativo, base, falta, ligados: m.nasce ? null : m.efeitosLigados })] : [] };
    },
    confirmar: () => atual.current.mesa.guardar(),
    cancelar: () => atual.current.mesa.descartar(),
  }), []);

  /** `descartar`: a pessoa já disse que sim, na troca de fazenda. @param {{ descartar?: boolean }} [o] */
  const voltar = async (o) => {
    if (o?.descartar !== true && mesa.pendente && !(await querSair())) return;
    mesa.descartar();
    pendente.current = false;
    navegar("?", { replace: true });
  };
  const comecar = (/** @type {"conversa"|"modelo"|"branco"|"cadastro"} */ como) => {
    if (como !== "conversa") { setJanela(como); return; }
    navegar("?novo=1");
    chat.abrir();
  };

  const escolherCadastro = (/** @type {string} */ alvo) => {
    setJanela(null);
    const existe = lista.data?.linhas.find((l) => l.alvo === alvo);
    if (existe) abrir(existe); else navegar(`?cadastro=${encodeURIComponent(alvo)}`);
  };

  if (naLista) {
    const doModelo = (/** @type {string} */ m) => mesa.comecar((c) => c.doModelo(MODELOS_DO_MAIKE.find((x) => x.id === m)));
    return (
      <>
        {parametros.has("tabela") ? <ListaDoStudio abrir={abrir} comecar={comecar} barra={barra} />
          : <InicioDoStudio linhas={lista.data?.linhas} barra={barra} doModelo={doModelo} comecar={comecar} abrir={abrir} usar={(l) => navegar(createPageUrl(urlDoModuloCriado(String(l.modulo_id))))} verTabela={() => navegar("?tabela=1")} />}
        {janela ? <JanelaDeComeco como={janela} comecar={(fazer) => mesa.comecar(fazer)} escolherCadastro={escolherCadastro} aoFechar={() => setJanela(null)} /> : null}
      </>
    );
  }
  const erro = id ? (lista.data ? null : lista.error) ?? mesa.erro ?? (lista.data && !linha ? new Error("nada") : null) : null;
  if (erro || ((id || pedido) && (lista.isPending || mesa.carregando))) {
    return (
      <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
        <div className="mk-studio">
          <div className="mk-studio__cartao" role="status">
            {erro ? (
              <>
                <Nota>{fraseDaRecusa(erro, lista.data && !linha ? t("studio.naoAcheiOModulo", "Não achei este módulo. Volte para a lista e abra de novo.") : t("studio.naoDeuParaAbrir", "Não foi possível abrir. Confira a internet e tente de novo."))}</Nota>
                <div className="mk-studio__acoes"><Botao rotulo={t("common.voltar", "Voltar")} onClick={() => void voltar()} /><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => { void lista.refetch(); if (linha) void mesa.tentarDeNovo(); }} /></div>
              </>
            ) : <Nota>{t("common.carregando", "Carregando…")}</Nota>}
          </div>
        </div>
      </CadastroWorkspace>
    );
  }
  const usuario = { id: String(user?.id ?? "eu"), rotulo: String(user?.nome || t("studio.voce", "Você")) };
  if (cadastro) return <DetalheDaExtensao key={cadastro.alvo} cadastro={cadastro} linha={linha} modulos={lista.data?.modulos ?? SEM_MODULOS} empresaId={empresaId} usuario={usuario} aoGuardar={aoGuardar} aoVoltar={() => navegar("?", { replace: true })} />;
  return <DetalheDoStudio key={id ?? "novo"} mesa={mesa} empresaId={empresaId} usuario={usuario} secao={secao} aoMudarSecao={setSecao} aoVoltar={voltar} />;
}
