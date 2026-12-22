import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, ChevronRight } from "lucide-react";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { abrirDadosOffline } from "@/components/offline/DadosOffline";
import { useFilaDeEnvio } from "@/hooks/useFilaDeEnvio";
import { EVENTO_APP_ATUALIZADO, versaoDoApp } from "@/lib/app/atualizacaoAutomatica";
import { rotuloDaVersao } from "@/lib/conta/menuDaConta";
import { categoriaPedida, categoriasVisiveis } from "@/lib/configuracoes/categorias";
import { iconeDaAcao } from "@/lib/icones/iconesDoSistema";
import { abrirPaginaPublica } from "@/lib/nativo/abrirPaginaPublica";
import { useTema } from "@/lib/tema";
import MobileSheet from "@/components/common/MobileSheet";
import { Input } from "@/components/ui/input";
import { Textarea as TextareaDoUi } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { diagnosticoDoAparelho, emailDoProblema } from "@/lib/ajuda/relatarProblema";
import { estadoDaSincronizacao } from "@/lib/offline/estadoDaSincronizacao";
import { PEDIDO_APAGAR_COPIAS, apagarCopiasDoAparelho, podeApagarCopias } from "@/lib/offline/apagarCopiasDoAparelho";
import { getOfflineTenant } from "@/lib/offline/offlineTenant";
import { useEmpresaAtiva } from "@/hooks/useEmpresaAtiva";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyInfo } from "@/lib/maikeNotify";

/** @type {React.ComponentType<any>} */ const Textarea = TextareaDoUi;
import { ehAdministrador, getCurrentUser } from "@/services/sessionService";
import { createPageUrl } from "@/utils";
import { t, useIdioma } from "@/lib/i18n";
import { notifyWarning } from "@/lib/maikeNotify";

/**
 * D-PROD-650 — Configurações (Sistema, etapa 3): um lugar só para os ajustes que já existem, em categorias
 * (`src/lib/configuracoes/categorias.js`). Nada é recriado: as linhas levam à Minha conta, à Sincronização, às
 * Configurações Gerais, ao cadastro da Empresa e às páginas públicas; o tema troca aqui mesmo, como no menu da conta.
 * `?categoria=<id>` abre a tela já na categoria. Mesma lista em grupos (`mk-fm`) de Minha conta e Configurações
 * Gerais, no computador, no celular e no app (R14/R15/R16, sem peça nova).
 */
export default function Configuracoes() {
  const navigate = useNavigate();
  const location = useLocation();
  const tema = useTema();
  const idioma = useIdioma();
  const fila = useFilaDeEnvio();
  const naoEnviados = (fila?.aguardando ?? 0) + (fila?.atencao ?? 0);
  const naoEnviadosNoAparelho = naoEnviados + (fila?.outrosAguardando ?? 0);
  const queryClient = useQueryClient();
  const empresaAtiva = useEmpresaAtiva();
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const atualizar = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => { window.removeEventListener("online", atualizar); window.removeEventListener("offline", atualizar); };
  }, []);
  // D-PROD-655: um estado só da sincronização, também para sessão vencida e conflito.
  const estadoSincronizacao = useMemo(() => estadoDaSincronizacao({ online, fila }), [online, fila]);

  const { data: usuario = null } = useQuery({
    queryKey: ["configuracoes-user"],
    queryFn: () => getCurrentUser(),
    staleTime: 5 * 60 * 1000,
  });

  const [versao, setVersao] = useState(/** @type {string|null} */ (null));
  useEffect(() => {
    let vivo = true;
    const ler = () => { versaoDoApp().then((v) => { if (vivo) setVersao(rotuloDaVersao(v)); }).catch(() => {}); };
    ler();
    window.addEventListener(EVENTO_APP_ATUALIZADO, ler);
    return () => { vivo = false; window.removeEventListener(EVENTO_APP_ATUALIZADO, ler); };
  }, []);

  const visiveis = useMemo(
    () => categoriasVisiveis({ administrador: ehAdministrador(usuario), temaPreferencia: tema.preferencia, idioma: idioma.idioma, naoEnviados, versao, online, naoEnviadosNoAparelho, estadoSincronizacao }),
    [usuario, tema.preferencia, idioma.idioma, naoEnviados, versao, online, naoEnviadosNoAparelho, estadoSincronizacao],
  );

  const pedida = categoriaPedida(new URLSearchParams(location.search).get("categoria"), visiveis);
  const raiz = useRef(/** @type {HTMLDivElement|null} */ (null));
  useEffect(() => {
    if (!pedida || !raiz.current) return;
    const secao = raiz.current.querySelector(`[data-categoria="${pedida}"]`);
    if (secao && typeof secao.scrollIntoView === "function") secao.scrollIntoView({ block: "start" });
  }, [pedida]);

  // D-PROD-653: "Relatar um problema" — a tela de onde a pessoa veio (pelo menu da conta) entra no diagnóstico.
  const origem = /** @type {{ telaDeOrigem?: string|null, moduloDeOrigem?: string|null } | null} */ (location.state);
  const [relato, setRelato] = useState({ aberto: false, titulo: "", descricao: "", comDiagnostico: true });
  const diagnostico = useMemo(
    () => (relato.aberto ? diagnosticoDoAparelho({ tela: origem?.telaDeOrigem, modulo: origem?.moduloDeOrigem, versao, naoEnviados }) : []),
    [relato.aberto, origem?.telaDeOrigem, origem?.moduloDeOrigem, versao, naoEnviados],
  );
  const podeEnviar = relato.titulo.trim().length >= 3 && relato.descricao.trim().length >= 5;
  const abrirEmail = () => {
    if (!podeEnviar) return;
    const endereco = emailDoProblema({ titulo: relato.titulo, descricao: relato.descricao, diagnostico: relato.comDiagnostico ? diagnostico : [] });
    window.location.href = endereco;
    setRelato({ aberto: false, titulo: "", descricao: "", comDiagnostico: true });
  };

  // D-PROD-655: apaga só as cópias para usar sem internet; a fila de envio e os rascunhos ficam.
  const apagarCopias = async () => {
    if (!podeApagarCopias({ online: navigator.onLine !== false, naoEnviados: naoEnviadosNoAparelho }).pode) return;
    if (!(await confirmar(PEDIDO_APAGAR_COPIAS))) return;
    // Carregados só aqui: a tela não precisa do serviço do mapa para abrir.
    const [{ esquecerDadosOfflineDoTenant }, { esquecerCacheDaEmpresa, esquecerCacheDoTenant }] = await Promise.all([
      import("@/services/dadosOfflineService"),
      import("@/services/mapaCacheService"),
    ]);
    const feito = await apagarCopiasDoAparelho({
      tenant: getOfflineTenant(),
      empresaId: empresaAtiva,
      esquecerDadosOffline: esquecerDadosOfflineDoTenant,
      esquecerCacheDoTenant,
      esquecerCacheDaEmpresa,
      limparLeituras: () => {
        queryClient.removeQueries({ type: "inactive" });
        void queryClient.invalidateQueries({ type: "active" });
      },
    });
    if (feito) notifyInfo(t("settings.copiasApagadas", "Cópias do aparelho apagadas. Os dados são baixados de novo quando a tela abrir."));
  };

  // D-PROD-710: o catálogo chega antes da troca; sem ele (site sem internet) a tela fica no idioma em que está.
  const trocarIdioma = async (/** @type {string} */ id) => {
    if (await idioma.trocar(id)) return;
    notifyWarning(t("settings.idiomaNaoCarregou", "Não foi possível carregar o idioma"), t("settings.idiomaSemInternet", "Confira a internet e tente de novo."));
  };

  /** @param {import("@/lib/configuracoes/categorias").LinhaDeConfiguracao} linha */
  const tocar = (linha) => {
    if (linha.tipo === "ir" && linha.destino) navigate(createPageUrl(linha.destino));
    else if (linha.tipo === "pagina" && linha.destino) void abrirPaginaPublica(linha.destino);
    else if (linha.tipo === "acao" && linha.id === "sincronizacao") abrirDadosOffline();
    else if (linha.tipo === "acao" && linha.id === "apagar-copias") void apagarCopias();
    else if (linha.tipo === "acao" && linha.id === "relatar-problema") setRelato((r) => ({ ...r, aberto: true }));
    else if (linha.tipo === "acao" && linha.id.startsWith("tema:")) tema.trocar(linha.id.slice(5));
    else if (linha.tipo === "acao" && linha.id.startsWith("idioma:")) void trocarIdioma(linha.id.slice(7));
  };

  return (
    <CadastroWorkspace mode="list" title={t("settings.configuracoes", "Configurações")} subtitle={t("settings.contaAparenciaSincronizacaoFazendaEAjuda", "Conta, aparência, sincronização, fazenda e ajuda.")}>
      <div ref={raiz} className="mk-fm mx-auto h-full w-full max-w-2xl overflow-y-auto" data-testid="configuracoes">
        {visiveis.map(({ categoria, linhas }) => {
          const Icone = iconeDaAcao(/** @type {any} */ (categoria.acao));
          const escolhaUnica = categoria.id === "aparencia" ? t("settings.tema", "Tema") : categoria.id === "regiao" ? t("settings.idioma", "Idioma") : null;
          return (
            <section
              key={categoria.id}
              className="mk-fm__secao"
              aria-label={categoria.rotulo}
              data-categoria={categoria.id}
              data-testid={`configuracoes-${categoria.id}`}>
              <div className="mk-fm__titulo">{categoria.rotulo}</div>
              <div className="mk-fm__grupo" role={escolhaUnica ? "radiogroup" : undefined} aria-label={escolhaUnica ?? undefined}>
                {linhas.map((linha) => {
                  const soInforma = linha.tipo === "info";
                  const conteudo = (
                    <>
                      <span className="mk-fm__icone" aria-hidden="true">{Icone ? <Icone /> : null}</span>
                      <span className="mk-fm__textos">
                        <span className="mk-fm__nome">{linha.titulo}</span>
                        {linha.sub ? <span className="mk-fm__sub">{linha.sub}</span> : null}
                      </span>
                      {escolhaUnica && linha.marcado ? <Check aria-hidden="true" /> : null}
                      {linha.tipo === "ir" ? <ChevronRight aria-hidden="true" /> : null}
                    </>
                  );
                  return soInforma ? (
                    <div key={linha.id} className="mk-fm__linha" style={{ cursor: "default" }} data-testid={`configuracao-${linha.id}`}>
                      {conteudo}
                    </div>
                  ) : (
                    <button
                      key={linha.id}
                      type="button"
                      className="mk-fm__linha"
                      role={escolhaUnica ? "radio" : undefined}
                      aria-checked={escolhaUnica ? Boolean(linha.marcado) : undefined}
                      data-testid={`configuracao-${linha.id}`}
                      onClick={() => tocar(linha)}>
                      {conteudo}
                    </button>
                  );
                })}
              </div>
              <p className="mk-fm__explica">{categoria.descricao}</p>
            </section>
          );
        })}
      </div>
      <MobileSheet
        open={relato.aberto}
        onClose={() => setRelato((r) => ({ ...r, aberto: false }))}
        label={t("settings.relatarUmProblema", "Relatar um problema")}
        title={t("settings.relatarUmProblema", "Relatar um problema")}
        footer={
          <Button type="button" disabled={!podeEnviar} onClick={abrirEmail} data-testid="relato-enviar">
            {t("settings.abrirNoEMail", "Abrir no e-mail")}
          </Button>
        }>
        <div className="flex flex-col gap-3 p-1" data-testid="relato">
          <label className="flex flex-col gap-1 text-sm">
            <span>{t("settings.oQueAconteceu", "O que aconteceu")}</span>
            <Input
              value={relato.titulo}
              onChange={(e) => setRelato((r) => ({ ...r, titulo: e.target.value }))}
              placeholder={t("settings.exAListaDeLotesNaoAbre", "Ex.: a lista de lotes não abre")}
              data-testid="relato-titulo"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span>{t("settings.comoAconteceu", "Como aconteceu")}</span>
            <Textarea
              value={relato.descricao}
              onChange={(e) => setRelato((r) => ({ ...r, descricao: e.target.value }))}
              rows={4}
              data-testid="relato-descricao"
            />
          </label>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              checked={relato.comDiagnostico}
              onCheckedChange={(v) => setRelato((r) => ({ ...r, comDiagnostico: v === true }))}
              data-testid="relato-com-diagnostico"
            />
            <span>{t("settings.incluirAsInformacoesTecnicasAbaixoVoceRevisa", "Incluir as informações técnicas abaixo (você revisa no e-mail antes de enviar)")}</span>
          </label>
          {relato.comDiagnostico ? (
            <ul className="mk-fm__sub" data-testid="relato-diagnostico">
              {diagnostico.map((d) => (
                <li key={d.id}>{d.rotulo}: {d.valor}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </MobileSheet>
    </CadastroWorkspace>
  );
}
