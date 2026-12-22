import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import "@/styles/mak-studio.css";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { BASE1_WORKSPACE_LIST_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import DetalheDoStudio from "@/components/makStudio/DetalheDoStudio";
import JanelaDeComeco from "@/components/makStudio/JanelaDeComeco";
import ListaDoStudio from "@/components/makStudio/ListaDoStudio";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import { CHAVE_DO_STUDIO, useMesaDoStudio } from "@/components/makStudio/useMesaDoStudio";
import { registrarConversaDaTela } from "@/domain/assistente/conversaDaTela";
import { cartaoDaProposta } from "@/domain/makStudio/textosDoStudio";
import useChatDaTela from "@/hooks/useChatDaTela";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { fraseDaRecusa, listarDoStudio } from "@/services/makStudioService";
import { useAuth } from "@/lib/AuthContext";
import { confirmar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";

const SEM_MODULOS = /** @type {any[]} */ ([]);
const sugestoes = () => [
  t("studio.sugestaoMadeira", "Crie um aplicativo offline de saída de madeira"),
  t("studio.sugestaoChecklist", "Crie um checklist de máquinas"),
  t("studio.sugestaoVisitas", "Crie um módulo de visitas com data, nome e motivo"),
];

/**
 * D-PROD-743 — MAK Studio: a lista do que foi criado e, aberto um item, a prévia, os campos, as regras, o aplicativo e as
 * versões. O endereço diz o que está aberto (`?definicao=<id>`, `?novo=1`), então o Voltar e o link funcionam. A conversa
 * do MAK IA muda a proposta que está na prévia; nada é gravado sem o Confirmar.
 */
export default function MakStudio() {
  const navegar = useNavigate();
  const parametros = new URLSearchParams(useLocation().search);
  const id = parametros.get("definicao");
  const novo = parametros.has("novo");
  const empresaId = useEmpresaSelecionadaId();
  const { user } = useAuth();
  const chat = useChatDaTela();
  const lista = useQuery({ queryKey: [CHAVE_DO_STUDIO, "definicoes"], queryFn: listarDoStudio });
  const linha = id ? lista.data?.linhas.find((l) => l.id === id) ?? null : null;
  const [secao, setSecao] = useState("");
  const [janela, setJanela] = useState(/** @type {"branco"|"modelo"|null} */ (null));

  const abrir = useCallback((/** @type {{ id: string }} */ l) => navegar(`?definicao=${encodeURIComponent(l.id)}`), [navegar]);
  const aoGuardar = useCallback((/** @type {string} */ feito) => { if (feito !== id) navegar(`?definicao=${encodeURIComponent(feito)}`, { replace: true }); }, [id, navegar]);
  const mesa = useMesaDoStudio({ linha, modulos: lista.data?.modulos ?? SEM_MODULOS, empresaId, aoGuardar });

  const naLista = !id && !novo;
  // A proposta nasceu com a lista aberta (pela conversa, por um modelo ou em branco): abre a tela dela.
  useEffect(() => { if (naLista && mesa.nasce) { setJanela(null); navegar("?novo=1"); } }, [naLista, mesa.nasce, navegar]);
  // Voltou para a lista pelo aparelho com a proposta aberta: ela não fica escondida atrás da lista.
  const jaAbriu = useRef(false);
  useEffect(() => {
    if (novo) jaAbriu.current = true;
    else if (naLista && jaAbriu.current) { jaAbriu.current = false; if (mesa.nasce) mesa.descartar(); }
  }, [novo, naLista, mesa.nasce]);

  // A conversa lê sempre o estado de agora, sem se registrar de novo a cada mudança.
  const atual = useRef({ mesa, secao });
  atual.current = { mesa, secao };
  useEffect(() => registrarConversaDaTela({
    sugestoes,
    nota: () => t("studio.conversaSimples", "Aqui eu ainda entendo só pedidos simples, parecidos com estes."),
    dizer: (frase) => {
      const m = atual.current.mesa;
      const r = m.dizer(frase, atual.current.secao || undefined);
      if (r.fora) return null;
      const { modulo, aplicativo, base } = m.agora();
      const mudou = r.entendi.length > 0 && Boolean(modulo || aplicativo);
      const falta = (r.proposta?.pecas ?? []).flatMap((p) => p.falta_para_publicar.map((x) => x.mensagem));
      const frases = [...r.entendi, ...r.nao_da, ...r.perguntas].map((f) => (/[.?!]$/.test(f) ? f : `${f}.`));
      return { resposta: frases.join(" ") || t("studio.naoEntendi", "Não entendi. Por enquanto entendo só pedidos simples, como \"Adicione um campo de comprador\"."), acoes: mudou ? [cartaoDaProposta({ modulo, aplicativo, base, falta })] : [] };
    },
    confirmar: () => atual.current.mesa.guardar(),
    cancelar: () => atual.current.mesa.descartar(),
  }), []);

  const voltar = async () => {
    if (mesa.pendente && !(await confirmar({ titulo: t("studio.sairSemSalvar", "Sair sem salvar?"), descricao: t("studio.sairSemSalvarNota", "As mudanças que ainda não foram guardadas se perdem."), textoConfirmar: t("common.sair", "Sair"), perigo: true }))) return;
    mesa.descartar();
    jaAbriu.current = false;
    navegar("?", { replace: true });
  };
  const comecar = (/** @type {"conversa"|"modelo"|"branco"} */ como) => {
    if (como !== "conversa") { setJanela(como); return; }
    navegar("?novo=1");
    chat.abrir();
  };

  if (naLista) {
    return (
      <>
        <ListaDoStudio abrir={abrir} comecar={comecar} />
        {janela ? <JanelaDeComeco como={janela} comecar={(fazer) => mesa.comecar(fazer)} aoFechar={() => setJanela(null)} /> : null}
      </>
    );
  }
  const erro = id ? lista.error ?? mesa.erro ?? (lista.data && !linha ? new Error("nada") : null) : null;
  if (erro || (id && (lista.isPending || mesa.carregando))) {
    return (
      <CadastroWorkspace title="MAK Studio" {...BASE1_WORKSPACE_LIST_VISUAL}>
        <div className="mk-studio">
          <div className="mk-studio__cartao" role="status">
            {erro ? (
              <>
                <Nota>{fraseDaRecusa(erro, lista.data && !linha ? t("studio.naoAcheiOModulo", "Não achei este módulo. Volte para a lista e abra de novo.") : t("studio.naoDeuParaAbrir", "Não foi possível abrir. Confira a internet e tente de novo."))}</Nota>
                <div className="mk-studio__acoes"><Botao rotulo={t("common.voltar", "Voltar")} onClick={voltar} /><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => { void lista.refetch(); if (linha) void mesa.tentarDeNovo(); }} /></div>
              </>
            ) : <Nota>{t("common.carregando", "Carregando…")}</Nota>}
          </div>
        </div>
      </CadastroWorkspace>
    );
  }
  return <DetalheDoStudio key={id ?? "novo"} mesa={mesa} empresaId={empresaId} usuario={{ id: String(user?.id ?? "eu"), rotulo: String(user?.nome || t("studio.voce", "Você")) }} secao={secao} aoMudarSecao={setSecao} aoVoltar={voltar} />;
}
