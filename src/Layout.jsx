import React, { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { listEmpresas } from "@/services/empresaService";
import { EVENTO_PERMISSOES_ATUALIZADAS, carregarPermissaoEfetiva, ehAdministrador, getCurrentUser, getCachedUser, usuarioEPermissaoGuardados } from "@/services/sessionService";
import { isAppNativo } from "@/config/runtimeConfig";
import { marcarTempoDeAbertura } from "@/lib/app/temposDeAbertura";
import { useAuth } from "@/lib/AuthContext";
import { useBootSplash } from "@/lib/bootSplashContext";
import {
  EVENTO_EMPRESA_SELECIONADA,
  lerEmpresaSelecionadaIdArmazenada,
  empresaParaGravar,
  persistirEmpresaSelecionada as gravarEmpresaSelecionada,
} from "@/hooks/useEmpresaSelecionadaId";
import {
  ChevronDown, ChevronLeft, Search, X,
  Building2, Check, Loader2 } from
"lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { contadorDeCopiasDoAparelho } from "@/lib/offline/copiasDoAparelho";

import { useTema } from "@/lib/tema";
import { abasParaOSistema } from "@/lib/nativo/abasNativasIos";
import { useAbasNativasIos } from "@/lib/nativo/useAbasNativasIos";
import { useTopoNativoIos } from "@/lib/nativo/useTopoNativoIos";
import { definirGuardaDoMenuDoTopo } from "@/lib/nativo/topoNativoIos";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { abrirDadosOffline } from "@/components/offline/DadosOffline";
import BotaoSincronizacao from "@/components/offline/BotaoSincronizacao";
import { LinhaDaSincronia, SubtituloDoTopo } from "@/components/offline/SincroniaNoTopo";
import FolhaDeMenu from "@/components/common/FolhaDeMenu";
import { abrirPaginaPublica } from "@/lib/nativo/abrirPaginaPublica";
import { EVENTO_APP_ATUALIZADO, versaoDoApp } from "@/lib/app/atualizacaoAutomatica";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle } from
"@/components/ui/dialog";

import MobileSheet, { useCelular, useMediaQuery } from "@/components/common/MobileSheet";
import { CONSULTAS_DE_TELA } from "@/lib/tela/faixas";
import MobileModulesView from "@/components/navigation/MobileModulesView";
import { ICONE_DA_ABA, ICONE_DO_STATUS, iconeDaAcao, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import NavegacaoLateral from "@/components/navigation/NavegacaoLateral";
import SeletorDeEmpresa from "@/components/navigation/SeletorDeEmpresa";
import { useVoltar } from "@/lib/app/botaoVoltar";
import { MobileShellProvider, useMobileShellState } from "@/lib/mobileShellContext";
import { instalarTecladoDoFormulario } from "@/lib/tecladoFormulario";
import useDeslizarParaVoltar, { useDeslizarParaFechar } from "@/hooks/useDeslizarParaVoltar";
import PermissionAlertDialog from "@/components/common/PermissionAlertDialog";
import AssistenteFlutuante from "@/components/assistente/AssistenteFlutuante";
import { assistenteLigado } from "@/components/assistente/assistenteLigado";
import { DEFAULT_MENU, MODULOS_CRIADOS, PAGINA_DE_MODULO_CRIADO, PAGINA_DO_STUDIO, PAGINAS_SO_ADMINISTRADOR, PERMISSAO_CHAT_MAK_IA, comModulosCriados, ehModuloCriado, flattenMenuPages, findMenuItemByUrl, getAllPages, urlDoCriado } from "@/lib/menuConfig";
import { ACTION_LABELS, TELA_DA_LIXEIRA, acaoDoBotaoPermitida, acaoDoRotulo, canAccessModule, canAccessPage, canPerformAction, normalizePermissionRecord } from "@/lib/permissions";
import { lerPedido, permissaoDoPedido } from "@/domain/mapa/pedidoDoEditor";
import { deveBloquearCliqueMenu } from "@/lib/menuNavigation";
import { useSairDoRegistro } from "@/hooks/useSairDoRegistro";
import { useFilaDeEnvio } from "@/hooks/useFilaDeEnvio";
import { useCriadosNoMenu } from "@/hooks/useModulosCriados";
import { avisoDeSairComPendencias, pendentesAoSair } from "@/services/sairComPendencias";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyInfo } from "@/lib/maikeNotify";
import { acaoDaEscolha, menuDaContaNoComputador, montarMenuDaConta, rotuloDaVersao } from "@/lib/conta/menuDaConta";
import MenuDaContaSuspenso from "@/components/navigation/MenuDaContaSuspenso";
import { esquecerLeiturasDaEmpresa, planoDaTrocaDeEmpresa, avisoDeTrocaEmOutraAba } from "@/lib/empresa/trocarEmpresa";
import ErroDaTela from "@/components/common/ErroDaTela";
import { idiomaAtual, t, textoEmPortugues } from "@/lib/i18n";
import { achaNaPesquisa } from "@/lib/base1/pesquisaDoModelo";
import { usarFormatoDaEmpresa } from "@/lib/regional/formato";

const PRIMARY_PAGE = "MapaGeral";
const Nuvem = ICONE_DO_STATUS.semInternet.web;

/**
 * Barra inferior do celular: Mapa · Módulos · Lotes · Bebedouros. "Módulos"
 * (sem url) abre a tela de módulos; o Cadastro do Mapa fica em Módulos › Mapa.
 */
// D-PROD-504: Início é a primeira aba (e a tela em que o app abre); fica sempre liberada (resumo da fazenda).
const PAGINA_INICIO = "Inicio";
// D-PROD-562: telas que não estão no menu (abrem pelo botão do usuário) com o próprio nome no topo, e não "Mapa Geral".
const TELAS_FORA_DO_MENU = /** @type {Record<string, { title: string, moduleTitle: string }>} */ ({
  MinhaConta: { get title() { return t("common.minhaConta", "Minha conta"); }, get moduleTitle() { return t("navigation.conta", "Conta"); } },
  // D-PROD-744: o endereço de um módulo que saiu do menu (ou que a pessoa não usa) diz ao menos onde está.
  [PAGINA_DE_MODULO_CRIADO]: { get title() { return t("navigation.modulosCriados", "Módulos criados"); }, get moduleTitle() { return t("navigation.modulosCriados", "Módulos criados"); } },
  Configuracoes: { get title() { return t("navigation.configuracoes", "Configurações"); }, get moduleTitle() { return t("navigation.conta", "Conta"); } },
});
// D-PROD-565: os ícones das abas vêm da biblioteca única (`ICONE_DA_ABA`), os mesmos da barra do sistema no iPhone.
const FIXED_MOBILE_NAV_ITEMS = [
{ id: "inicio", url: PAGINA_INICIO, get label() { return t("common.inicio", "Início"); }, get full() { return t("common.inicio", "Início"); }, Icon: ICONE_DA_ABA.inicio.web },
{ id: "pec-mapa-geral", url: "MapaGeral", get label() { return t("common.mapa", "Mapa"); }, get full() { return t("navigation.mapaGeral", "Mapa Geral"); }, Icon: ICONE_DA_ABA["pec-mapa-geral"].web },
{ id: "__modulos", url: null, get label() { return t("common.modulos", "Módulos"); }, get full() { return t("common.modulos", "Módulos"); }, Icon: ICONE_DA_ABA.__modulos.web },
{ id: "pec-lotes", url: "CadastroLotes", get label() { return t("navigation.entradas", "Entradas"); }, get full() { return t("navigation.entradaDeAnimais", "Entrada de animais"); }, Icon: ICONE_DA_ABA["pec-lotes"].web },
{ id: "pec-bebedouros", url: "Bebedouros", get label() { return t("navigation.bebedouros", "Bebedouros"); }, get full() { return t("navigation.bebedouros", "Bebedouros"); }, Icon: ICONE_DA_ABA["pec-bebedouros"].web }];



/**
 * D-PROD-568: as abas que aparecem na barra de baixo (e no trilho do tablet): Início e Módulos sempre; as outras só
 * com permissão para a tela.
 * @template {{ id: string, url: string | null }} T
 * @param {T[]} abas
 * @param {(url: string) => boolean} temAcesso
 * @returns {T[]}
 */
export function abasVisiveis(abas, temAcesso) {
  return abas.filter((aba) => !aba.url || aba.id === "inicio" || temAcesso(aba.url));
}

/**
 * D-PROD-548: o app não tem tela anterior (link aberto direto, inclusive com o endereço corrigido por um
 * redirecionamento `replace`). No navegador o roteador guarda a posição no histórico em `history.state.idx`;
 * sem ela, a entrada inicial do roteador tem a chave `default`.
 * @param {string} chave
 */
function semTelaAnteriorNoApp(chave) {
  const idx = typeof window !== 'undefined' ? window.history?.state?.idx : undefined;
  if (typeof idx === 'number') return idx === 0;
  return chave === 'default';
}

export default function Layout(props) {
  return (
    <MobileShellProvider>
      <LayoutShell {...props} />
    </MobileShellProvider>);

}

function LayoutShell({ children, currentPageName }) {
  const { clienteId, user: usuarioDaSessao } = useAuth();
  const { markLayoutBootReady } = useBootSplash();
  const location = useLocation();
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // D-PROD-654: a casca de computador começa em 768 px (a mesma régua do `md`). Ao girar o tablet ou alargar a janela
  // com os Módulos do celular abertos, eles fecham (antes podiam ficar por cima do conteúdo até 1023 px).
  const cascaDeComputador = useMediaQuery(CONSULTAS_DE_TELA.daCascaDeComputador);
  useEffect(() => {
    if (cascaDeComputador) setMobileMenuOpen(false);
  }, [cascaDeComputador]);
  const [mobileModuloId, setMobileModuloId] = useState(null);
  const [empresaSheetOpen, setEmpresaSheetOpen] = useState(false);
  const shellMobile = useMobileShellState();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [userPermissions, setUserPermissions] = useState(null);
  // `null` em userPermissions = NADA liberado; este flag diz se a leitura já terminou.
  const [permissoesCarregadas, setPermissoesCarregadas] = useState(false);
  const [permissionDialog, setPermissionDialog] = useState({ open: false, title: "", description: "" });
  const permissionRedirectRef = useRef(null);
  const permissionGateRef = useRef(null);
  const isChangingEmpresa = useRef(false);
  const menuNavIntentRef = useRef(null);

  // D-PROD-744: os módulos criados dividem a mesma tela; qual deles está aberto vem no endereço (`?m=`; `?a=`, o início de um aplicativo).
  const criadoAberto = currentPageName === PAGINA_DE_MODULO_CRIADO ? urlDoCriado(new URLSearchParams(location.search)) : null;
  const paginaNoMenu = criadoAberto ?? currentPageName;
  // A versão em teste é outro lugar: clicar no módulo, no menu, sai dela.
  const enderecoNoMenu = criadoAberto ? `${createPageUrl(paginaNoMenu)}${new URLSearchParams(location.search).has("teste") ? "&teste=1" : ""}` : location.pathname;

  // Registro em edição com algo mexido: sair pelo menu, pelo ‹, pelo gesto ou pelo voltar do Android pergunta antes.
  const { temAlteracao, sair: sairDoRegistro } = useSairDoRegistro(shellMobile.record);
  const aoClicarMenu = (event, pathnameAlvo, aoFechar) => {
    if (deveBloquearCliqueMenu(enderecoNoMenu, pathnameAlvo, menuNavIntentRef.current)) {
      event.preventDefault();
      return;
    }
    const ir = () => {
      menuNavIntentRef.current = { path: pathnameAlvo, at: Date.now() };
      if (typeof aoFechar === "function") aoFechar();
    };
    // Abrir em outra aba não sai desta tela.
    const outraAba = Boolean(event.ctrlKey || event.metaKey || event.shiftKey);
    if (!outraAba && temAlteracao()) {
      event.preventDefault();
      void sairDoRegistro(() => {
        ir();
        navigate(pathnameAlvo);
      });
      return;
    }
    ir();
  };

  const persistirEmpresaSelecionada = React.useCallback((empresaId) => {
    setEmpresaSelecionada(empresaId);
    gravarEmpresaSelecionada(empresaId, clienteId);
  }, [clienteId]);
  const [menuOculto, setMenuOculto] = useState(() => {
    return localStorage.getItem('menu_oculto') === 'true';
  });

  // Enter = Tab nos formulários, teclado numérico nos campos de número (D-PROD-95).
  React.useEffect(() => instalarTecladoDoFormulario(), []);
  // iOS Safari só aplica :active (bolinha da chave esticando ao pressionar,
  // botões encolhendo) quando há um ouvinte de toque na página (D-PROD-102).
  // A cápsula de vidro da chave (D-PROD-103) só anima depois de um toque nela,
  // para não "pulsar" quando a tela abre.
  React.useEffect(() => {
    const nada = () => {};
    const marcarChave = (event) => {
      const chave = event.target instanceof Element ? event.target.closest('[role="switch"]') : null;
      if (chave) chave.setAttribute("data-mk-tocado", "");
    };
    document.addEventListener("touchstart", nada, { passive: true });
    document.addEventListener("pointerdown", marcarChave, true);
    return () => {
      document.removeEventListener("touchstart", nada);
      document.removeEventListener("pointerdown", marcarChave, true);
    };
  }, []);
  const mainRef = React.useRef(/** @type {HTMLElement | null} */ (null));

  // Prevenir tradução automática do navegador
  React.useEffect(() => {
    document.documentElement.setAttribute('translate', 'no');
  }, []);

  // D-PROD-744: os módulos criados no MAK Studio que esta pessoa usa entram no menu; quem diz quais são é o servidor.
  const modulosCriados = useCriadosNoMenu({ usuario: user }).data;
  const menuItems = React.useMemo(() => comModulosCriados(DEFAULT_MENU, modulosCriados), [modulosCriados]);

  const [empresaSelecionada, setEmpresaSelecionada] = useState(() =>
    lerEmpresaSelecionadaIdArmazenada(clienteId),
  );

  useEffect(() => {
    const validada = lerEmpresaSelecionadaIdArmazenada(clienteId);
    if (validada !== empresaSelecionada) {
      setEmpresaSelecionada(validada);
    }
  }, [clienteId, empresaSelecionada]);

  useEffect(() => {
    const sync = () => setEmpresaSelecionada(lerEmpresaSelecionadaIdArmazenada(clienteId));
    // D-PROD-647: a troca feita em outra aba muda esta também; avisa em vez de trocar calado.
    const deOutraAba = (/** @type {StorageEvent} */ evento) => {
      const aviso = avisoDeTrocaEmOutraAba(evento);
      sync();
      if (aviso) notifyInfo(aviso);
    };
    window.addEventListener(EVENTO_EMPRESA_SELECIONADA, sync);
    window.addEventListener('storage', deOutraAba);
    return () => {
      window.removeEventListener(EVENTO_EMPRESA_SELECIONADA, sync);
      window.removeEventListener('storage', deOutraAba);
    };
  }, [clienteId]);

  // A última leitura da lista veio do servidor (com internet e sem a cópia do aparelho)? Só ela pode trocar a
  // empresa guardada que sumiu da lista.
  const [empresasDoServidor, setEmpresasDoServidor] = useState(false);
  const {
    data: empresas = [],
    isLoading: empresasLoading,
    isSuccess: empresasLidas,
    isFetching: empresasBuscando,
  } = useQuery({
    queryKey: ['empresas'],
    queryFn: async () => {
      const copiasAntes = contadorDeCopiasDoAparelho();
      try {
        const lista = await listEmpresas();
        const online = typeof navigator === "undefined" || navigator.onLine !== false;
        setEmpresasDoServidor(online && contadorDeCopiasDoAparelho() === copiasAntes);
        return lista;
      } catch (erro) {
        setEmpresasDoServidor(false);
        throw erro;
      }
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false
  });

  // Ocultar splash global (App) assim que auth + empresas estiverem prontos — sem tempo mínimo
  useEffect(() => {
    if (!authLoading && !empresasLoading) {
      markLayoutBootReady();
    }
  }, [authLoading, empresasLoading, markLayoutBootReady]);

  const empresaAtual = React.useMemo(() => {
    if (!empresaSelecionada || !empresas.length) return null;
    return empresas.find((e) => e.id === empresaSelecionada) || null;
  }, [empresaSelecionada, empresas]);

  // D-PROD-711: a moeda e o formato de números e datas são da empresa aberta. Sem a lista na mão (carregando ou sem
  // internet) ou com uma cópia antiga, sem o campo, vale o último formato guardado no aparelho.
  useEffect(() => {
    if (empresaAtual && "formato_regional" in empresaAtual) usarFormatoDaEmpresa(empresaAtual.formato_regional);
  }, [empresaAtual]);

  // Selecionar a empresa quando não há nenhuma guardada, e trocar a guardada que sumiu da lista (excluída, ou o
  // clienteId gravado quando a lista veio vazia ou falhou), D-PROD-539. A troca só com a lista lida do servidor agora:
  // carregando, com a leitura que falhou ou com a cópia do aparelho (sem rede), a guardada fica (`empresaParaGravar`).
  useEffect(() => {
    if (isChangingEmpresa.current) return;
    const nova = empresaParaGravar({
      guardada: empresaSelecionada,
      empresas,
      listaDoServidor: empresasLidas && !empresasBuscando && empresasDoServidor,
      carregando: empresasLoading || (!empresas.length && empresasBuscando),
      clienteId,
    });
    if (nova && nova !== empresaSelecionada) persistirEmpresaSelecionada(nova);
  }, [empresaSelecionada, empresas, empresasLidas, empresasBuscando, empresasDoServidor, empresasLoading, clienteId, persistirEmpresaSelecionada]);

  // D-PROD-647: a troca de empresa (fazenda) é uma só, venha de onde vier (título do celular, folha da conta, menu do
  // avatar, menu lateral): confere o registro aberto, fecha o registro, troca, tira da memória as leituras da
  // empresa anterior e avisa o que ficou na fila (os registros na fila seguem para a fazenda em que foram feitos).
  const queryClient = useQueryClient();
  const trocandoEmpresa = useRef(false);
  const handleEmpresaChange = async (empresaId) => {
    if (!empresaId || empresaId === empresaSelecionada || trocandoEmpresa.current) return;
    trocandoEmpresa.current = true;
    try {
      const registro = shellMobile.record;
      const plano = planoDaTrocaDeEmpresa({
        registroAberto: Boolean(registro),
        registroEmEdicao: Boolean(registro?.editing || registro?.pendente),
        naoEnviados,
      });
      if (plano.confirmar) {
        const ok = await confirmar(plano.confirmar);
        if (!ok) return;
      }
      // Já confirmado aqui: a tela não pergunta de novo.
      if (plano.fecharRegistro) { if (registro?.pendente) registro.onBack?.({ descartar: true }); else registro?.onBack?.(); }
      const anterior = empresaSelecionada;
      isChangingEmpresa.current = true;
      persistirEmpresaSelecionada(empresaId);
      queueMicrotask(() => {
        isChangingEmpresa.current = false;
      });
      esquecerLeiturasDaEmpresa(queryClient, anterior);
      if (plano.aviso) notifyInfo(plano.aviso);
    } finally {
      trocandoEmpresa.current = false;
    }
  };

  useEffect(() => {
    const loadUser = async () => {
      // D-PROD-401: no app, a tela abre já com o usuário e a permissão guardados no aparelho (os últimos que o
      // servidor deu a ESTA conta, neste tenant) e a leitura do servidor, logo abaixo, atualiza por trás. Sem nada
      // guardado para usar, espera o servidor, como antes.
      if (isAppNativo()) {
        const guardados = usuarioEPermissaoGuardados({ clienteId, login: usuarioDaSessao?.login });
        if (guardados) {
          setUser(guardados.usuario);
          setUserPermissions(guardados.permissao);
          setPermissoesCarregadas(true);
          setAuthLoading(false);
          marcarTempoDeAbertura('permissao-guardada');
        }
      }
      try {
        // O fallback offline (`offline_current_user`) vive no service desde a
        // P1.2; aqui o Layout só pede o usuário atual.
        const currentUser = navigator.onLine ? await getCurrentUser() : getCachedUser();

        setUser(currentUser);

        // Permissão EFETIVA (papel real do servidor + linha da própria conta).
        // Falha de leitura nunca vira privilégio: sem dado = nada liberado.
        setUserPermissions(await carregarPermissaoEfetiva(currentUser));
        marcarTempoDeAbertura('permissao');
      } catch (error) {
        console.error("Erro ao carregar usuário:", error);
        setUser(null);
        setUserPermissions(null);
      } finally {
        setPermissoesCarregadas(true);
        setAuthLoading(false);
      }
    };
    loadUser();
  }, []);

  // Revalidação: mudança feita pelo administrador chega SEM logout — ao voltar
  // o foco, ao reconectar, a cada minuto e quando esta sessão grava permissões.
  useEffect(() => {
    if (!user) return undefined;
    let ativo = true;
    const revalidar = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const efetiva = await carregarPermissaoEfetiva(user);
      if (ativo) setUserPermissions(efetiva);
    };
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === "visible") revalidar();
    };
    window.addEventListener("focus", revalidar);
    window.addEventListener("online", revalidar);
    window.addEventListener(EVENTO_PERMISSOES_ATUALIZADAS, revalidar);
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    const intervalo = window.setInterval(revalidar, 60_000);
    return () => {
      ativo = false;
      window.removeEventListener("focus", revalidar);
      window.removeEventListener("online", revalidar);
      window.removeEventListener(EVENTO_PERMISSOES_ATUALIZADAS, revalidar);
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
      window.clearInterval(intervalo);
    };
  }, [user]);

  // Sair encerra a sessão **nativa** (P4.0). Antes isto chamava o logout da
  // Base44, que descartava o token do SDK; desde que a autenticação do
  // aplicativo é própria, era esse o token que continuaria válido — o botão
  // pareceria funcionar e a sessão sobreviveria.
  const { logout: sairDaConta } = useAuth();
  // D-PROD-462: tema claro/escuro escolhido no menu do usuário.
  const tema = useTema();
  // D-PROD-295: registros feitos sem internet que ainda não chegaram ao sistema.
  const filaEnvio = useFilaDeEnvio();
  // D-PROD-304: a versão do app (APK · pacote) no menu do usuário — dá para saber se atualizou.
  const [versaoApp, setVersaoApp] = React.useState(/** @type {{ apk: string|null, pacote: string|null }|null} */ (null));
  React.useEffect(() => {
    let vivo = true;
    versaoDoApp().then((v) => { if (vivo) setVersaoApp(v); }).catch(() => {});
    const recarregar = () => { versaoDoApp().then((v) => { if (vivo) setVersaoApp(v); }).catch(() => {}); };
    window.addEventListener(EVENTO_APP_ATUALIZADO, recarregar);
    return () => { vivo = false; window.removeEventListener(EVENTO_APP_ATUALIZADO, recarregar); };
  }, []);
  const naoEnviados = filaEnvio.aguardando + filaEnvio.atencao;
  // Toques repetidos em "Sair" enquanto a fila é conferida não abrem uma segunda conferência.
  const saindoRef = useRef(false);
  const handleLogout = React.useCallback(async () => {
    if (saindoRef.current) return;
    saindoRef.current = true;
    try {
      // D-PROD-350: confere a fila na hora (com internet, tenta enviar antes, no máximo alguns segundos) e só então
      // avisa o que ficou. A pessoa sabe que está enviando: sem retorno, parecia travado.
      if (naoEnviados > 0 && navigator.onLine !== false) notifyInfo(t("navigation.enviandoRegistrosAntesDeSair", "Enviando registros antes de sair…"));
      const ficam = naoEnviados > 0 ? await pendentesAoSair() : 0;
      if (ficam > 0) {
        const ok = await confirmar({
          titulo: t("navigation.haRegistrosNaoEnviados", "Há registros não enviados"),
          descricao: avisoDeSairComPendencias(ficam),
          textoConfirmar: t("navigation.sairMesmoAssim", "Sair mesmo assim"),
          perigo: true,
        });
        if (!ok) return;
      }
      sairDaConta();
    } finally {
      saindoRef.current = false;
    }
  }, [naoEnviados, sairDaConta]);

  const normalizedPermissions = React.useMemo(() => normalizePermissionRecord(userPermissions), [userPermissions]);
  // Papel real da conta na fazenda, vindo do servidor (D-PROD-77) — nunca `is_admin`.
  const isAdminUser = React.useMemo(() => ehAdministrador(user), [user]);
  const podeVerPagina = React.useCallback(
    (pageId, moduleId) => ehModuloCriado(pageId) ||
      (!PAGINAS_SO_ADMINISTRADOR.includes(pageId) || isAdminUser) &&
      // D-PROD-743: o MAK Studio só existe para quem o servidor ligou.
      (pageId !== PAGINA_DO_STUDIO || user?.mak_studio === true) && canAccessPage(normalizedPermissions, pageId, moduleId),
    [isAdminUser, normalizedPermissions, user]
  );

  /**
   * D-PROD-405/408: o Cadastro do Mapa abre o editor do Mapa Geral por um pedido no endereço (`MapaGeral?editor=...`:
   * o lote de pontos, o "+ Novo" e o "Editar no mapa"). Quem tem a tela Cadastro do Mapa e a ação que o pedido exige
   * (`novo` para desenhar e para o lote, `editar` para mudar um item) abre o editor mesmo sem a tela Mapa Geral — como
   * antes, quando o desenho era dentro do cadastro. O que o mapa mostra continua pelas permissões do Mapa Geral, e o
   * servidor confere cada gravação. O pedido fica no endereço enquanto o editor está aberto.
   */
  // D-PROD-595: o chat do MAK IA é uma permissão (o servidor também recusa com 403).
  const podeUsarChatMakIa = isAdminUser || canAccessPage(normalizedPermissions, PERMISSAO_CHAT_MAK_IA.tela, PERMISSAO_CHAT_MAK_IA.modulo);
  const podeVerEstaTela = React.useCallback(
    (pagina) => {
      if (podeVerPagina(pagina.id, pagina.moduleId)) return true;
      const pedido = pagina.id === "pec-mapa-geral" ? lerPedido(location.search) : null;
      return pedido !== null && podeVerPagina("pec-mapa-cadastro", pagina.moduleId)
        && (isAdminUser || canPerformAction(normalizedPermissions, "pec-mapa-cadastro", pagina.moduleId, permissaoDoPedido(pedido)));
    },
    [podeVerPagina, location.search, isAdminUser, normalizedPermissions]
  );

  const openPermissionDialog = (title, description, redirectTo = null) => {
    permissionRedirectRef.current = redirectTo;
    setPermissionDialog({ open: true, title, description });
  };

  const closePermissionDialog = (open) => {
    setPermissionDialog((prev) => ({ ...prev, open }));
    if (!open && permissionRedirectRef.current) {
      navigate(permissionRedirectRef.current);
      permissionRedirectRef.current = null;
    }
  };

  const filterMenuByPermissions = (items, parentModuleId = null) => {
    return items.
    map((item) => {
      const moduleId = parentModuleId || item.id;

      if (item.submenu?.length) {
        const filteredSubmenu = filterMenuByPermissions(item.submenu, item.id);
        // A lixeira abre o módulo dela mesmo sem ele liberado: quem exclui precisa achar o que excluiu (D-PROD-735).
        const soALixeira = filteredSubmenu.every((tela) => tela.id === TELA_DA_LIXEIRA);
        if (filteredSubmenu.length === 0 || (!soALixeira && item.id !== MODULOS_CRIADOS && !canAccessModule(normalizedPermissions, item.id))) return null;
        return { ...item, submenu: filteredSubmenu };
      }

      if (!podeVerPagina(item.id, moduleId)) return null;
      return item;
    }).
    filter(Boolean);
  };

  const menuItemsFiltered = React.useMemo(
    () => filterMenuByPermissions(menuItems),
    [menuItems, normalizedPermissions, podeVerPagina]
  );

  const currentMenuPage = React.useMemo(() => findMenuItemByUrl(menuItems, paginaNoMenu), [menuItems, paginaNoMenu]);
  // Só para o nome no topo: as permissões continuam olhando apenas para as telas do menu.
  const telaNoTopo = currentMenuPage || TELAS_FORA_DO_MENU[currentPageName || ""] || null;
  const firstAllowedPage = React.useMemo(() => flattenMenuPages(menuItemsFiltered)[0] || null, [menuItemsFiltered]);

  const allowedMobilePageUrls = React.useMemo(
    () => new Set([PAGINA_INICIO, ...flattenMenuPages(menuItemsFiltered).map((page) => page.url)]),
    [menuItemsFiltered]
  );

  useEffect(() => {
    menuNavIntentRef.current = null;
  }, [enderecoNoMenu]);

  useEffect(() => {
    if (!currentMenuPage || !permissoesCarregadas) return;
    const gateKey = `${enderecoNoMenu}:${currentMenuPage.id}`;
    if (podeVerEstaTela(currentMenuPage)) {
      permissionGateRef.current = null;
      setPermissionDialog((prev) => (prev.open ? { ...prev, open: false } : prev));
      return;
    }
    if (permissionGateRef.current === gateKey) return;
    permissionGateRef.current = gateKey;
    // Nenhuma tela liberada: não redireciona (evita laço); o conteúdo mostra o aviso.
    if (!firstAllowedPage) return;

    openPermissionDialog(
      t("navigation.telaBloqueada", "Tela bloqueada"),
      t("navigation.voceNaoTemPermissaoParaVisualizarEsta", "Você não tem permissão para visualizar esta tela."),
      createPageUrl(firstAllowedPage?.url || PRIMARY_PAGE)
    );
  }, [currentMenuPage, normalizedPermissions, podeVerEstaTela, firstAllowedPage, permissoesCarregadas, enderecoNoMenu]);

  // URL colada / refresh: a tela do menu só monta depois de a permissão ser lida
  // e se ela estiver liberada (o servidor responde 403 de qualquer forma).
  const paginaLiberada = !currentMenuPage || (permissoesCarregadas && podeVerEstaTela(currentMenuPage));

  useEffect(() => {
    if (!currentMenuPage || currentMenuPage.id === 'pec-mapa-geral') return;

    const handleBlockedActions = (event) => {
      const interactive = event.target?.closest?.("button, a, [role='button']");
      if (!interactive || interactive.closest("nav")) return;
      // D-PROD-137 (BEB-04): botão cuja visibilidade já segue a regra EXATA do
      // servidor (ex.: o "Lançar" e o formulário do bebedouro, que o servidor
      // aceita com "novo" OU "salvar"). A leitura do texto aqui exigiria uma ação
      // só e barraria quem o servidor aceita. O servidor continua decidindo (403).
      if (interactive.closest("[data-permissao-explicita]")) return;

      const label = interactive.textContent || interactive.getAttribute("aria-label") || interactive.getAttribute("title") || "";
      const action = acaoDoRotulo(label, idiomaAtual());
      if (!action) return;
      if (acaoDoBotaoPermitida(normalizedPermissions, currentMenuPage.id, currentMenuPage.moduleId, action)) return;

      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }

      openPermissionDialog(t("navigation.acaoBloqueada", "Ação bloqueada"), t("navigation.voceNaoTemPermissaoParaNestaTela", "Você não tem permissão para {{ACTION_LABELS}} nesta tela.", { ACTION_LABELS: ACTION_LABELS[action] }));
    };

    // D-PROD-567: a escolha no menu "⋯" da barra do sistema (iPhone) não é um clique na página: a mesma conferência,
    // pelo título do item.
    const guardaDoTopo = (/** @type {string} */ rotulo, /** @type {HTMLElement | null} */ botao) => {
      if (botao?.closest?.("[data-permissao-explicita]")) return true;
      const action = acaoDoRotulo(rotulo, idiomaAtual());
      if (!action) return true;
      if (acaoDoBotaoPermitida(normalizedPermissions, currentMenuPage.id, currentMenuPage.moduleId, action)) return true;
      openPermissionDialog(t("navigation.acaoBloqueada", "Ação bloqueada"), t("navigation.voceNaoTemPermissaoParaNestaTela", "Você não tem permissão para {{ACTION_LABELS}} nesta tela.", { ACTION_LABELS: ACTION_LABELS[action] }));
      return false;
    };
    const desfazerGuardaDoTopo = definirGuardaDoMenuDoTopo(guardaDoTopo);

    document.addEventListener("click", handleBlockedActions, true);
    return () => {
      document.removeEventListener("click", handleBlockedActions, true);
      desfazerGuardaDoTopo();
    };
  }, [currentMenuPage, normalizedPermissions]);

  const allPages = getAllPages(menuItemsFiltered);
  const filteredPages = searchTerm ?
  allPages.filter((p) =>
  achaNaPesquisa(p.title, searchTerm) || achaNaPesquisa(p.categoria, searchTerm)
  ) :
  allPages;

  const pagesByCategory = filteredPages.reduce((acc, page) => {
    if (!acc[page.categoria]) acc[page.categoria] = [];
    acc[page.categoria].push(page);
    return acc;
  }, {});

  const naInicio = location.pathname === createPageUrl(PAGINA_INICIO);
  const isRoot = naInicio || location.pathname === createPageUrl(PRIMARY_PAGE);
  // D-PROD-132: no celular e no tablet o Mapa Geral é a tela de entrada, sem o
  // cabeçalho do sistema por cima (a barra inferior/lateral continua navegando).
  const telaMapa = currentPageName === PRIMARY_PAGE;

  // D-PROD-564: sem o menu de cima, o conteúdo começa logo abaixo do cabeçalho (o menu agora é lateral).
  const appContentOffset = "51px";
  const alternarNavegacaoLateral = () => {
    const novoEstado = !menuOculto;
    setMenuOculto(novoEstado);
    localStorage.setItem('menu_oculto', novoEstado.toString());
  };

  // ── Shell do celular (abaixo de md) ──────────────────────────────────────
  const mobileRecord = shellMobile.record;
  const empresaNome = empresaAtual?.apelido || empresaAtual?.nome || 'MAK Gestão';
  const moduloDaPagina = currentMenuPage?.moduleId || null;
  const moduloAberto = mobileMenuOpen && mobileModuloId ?
  menuItemsFiltered.find((item) => item.id === mobileModuloId) || null :
  null;
  const abrirModulos = (moduloId = null) => {
    setMobileModuloId(moduloId);
    setMobileMenuOpen(true);
  };
  const fecharModulos = () => {
    setMobileMenuOpen(false);
    setMobileModuloId(null);
  };
  // D-PROD-548: as entradas do histórico abertas pela lista de Módulos (o voltar delas reabre o módulo).
  const telasAbertasPelosModulos = useRef(/** @type {Set<string>} */ (new Set()));
  const telaPedidaPelosModulos = useRef(/** @type {string | null} */ (null));
  useEffect(() => {
    if (telaPedidaPelosModulos.current && telaPedidaPelosModulos.current === enderecoNoMenu) {
      telasAbertasPelosModulos.current.add(location.key);
    }
    telaPedidaPelosModulos.current = null;
  }, [location.key, enderecoNoMenu]);

  const tituloSemMenu = naInicio
    ? t("common.inicio", "Início")
    : currentPageName === "PageNotFound" // o endereço que não existe (`AppShell`)
      ? t("common.paginaNaoEncontrada", "Página não encontrada")
      : t("navigation.mapaGeral", "Mapa Geral");
  let mobileTitle = telaNoTopo?.title || tituloSemMenu;
  let mobileSubtitle = empresaNome;
  if (mobileMenuOpen) {
    mobileTitle = moduloAberto?.title || t("common.modulos", "Módulos");
    mobileSubtitle = empresaNome;
  } else if (mobileRecord?.editing) {
    mobileTitle = mobileRecord.title || mobileTitle;
    // Mantém a fazenda visível quando o registro não manda subtítulo.
    mobileSubtitle = mobileRecord.subtitle || empresaNome;
  } else if (mobileRecord?.migalha) {
    // D-PROD-743: a tela aberta dentro de outra (o módulo no MAK Studio) diz o nome dela.
    mobileTitle = mobileRecord.migalha;
    mobileSubtitle = mobileRecord.subtitle || empresaNome;
  }

  // D-PROD-524: o Mapa tem o mesmo cabeçalho de cima das outras telas (título, fazenda, sincronização e usuário), com
  // ou sem Módulos aberto. Antes o cabeçalho saía do mapa e entrava de repente ao abrir o menu.

  // Voltar: registro → lista; módulo → todos os módulos; tela → telas do módulo dela.
  let mobileBack = null;
  // A tela que já pergunta ao cancelar (o movimento do estoque, as do Studio) não pergunta duas vezes.
  const voltarDoRegistro = () => {
    if (mobileRecord?.perguntaAoCancelar || mobileRecord?.pendente) mobileRecord.onBack?.();
    else void sairDoRegistro(() => mobileRecord?.onBack?.());
  };
  if (mobileMenuOpen && mobileModuloId) {
    // D-PROD-565: o nome começa com "Voltar" para o iPhone desenhar o voltar do sistema (só a seta, à esquerda).
    mobileBack = { label: t("navigation.voltarParaTodosOsModulos", "Voltar para todos os módulos"), run: () => setMobileModuloId(null) };
  } else if (mobileMenuOpen) {
    mobileBack = null;
  } else if (mobileRecord) {
    mobileBack = { label: t("navigation.voltarParaALista", "Voltar para a lista"), run: voltarDoRegistro };
  } else if (!isRoot) {
    // D-PROD-548: a tela aberta pelos Módulos volta para as telas do módulo; a aberta de outro lugar (menu do
    // usuário, outra tela, uma aba) volta para a tela de onde veio. Sem tela anterior no app, vai para os Módulos.
    const chave = location.key;
    mobileBack = {
      label: t("common.voltar", "Voltar"),
      run: () => {
        if (telasAbertasPelosModulos.current.has(chave) || semTelaAnteriorNoApp(chave)) abrirModulos(moduloDaPagina);
        else navigate(-1);
      }
    };
  }

  const mobileHeaderBorder = mobileMenuOpen || !shellMobile.listChrome || Boolean(mobileRecord?.editing);
  const mostrarNavInferior = !mobileRecord;
  // D-PROD-568: aba de tela sem permissão some da barra (Início e Módulos ficam sempre), como no app de referência.
  const abasDaBarra = React.useMemo(
    () => abasVisiveis(FIXED_MOBILE_NAV_ITEMS, (url) => allowedMobilePageUrls.has(url)),
    [allowedMobilePageUrls]
  );
  // D-PROD-480: no iPhone a barra de baixo é a do sistema, com as mesmas abas, a mesma trava e os mesmos destinos.
  const navInferiorRef = useRef(null);
  const abasDoSistema = React.useMemo(
    () => abasParaOSistema(abasDaBarra, (url) => allowedMobilePageUrls.has(url)),
    [abasDaBarra, allowedMobilePageUrls]
  );
  // Fora das telas da barra (uma tela de um módulo), a marca fica em Módulos: a barra do sistema sempre marca uma aba.
  const abaAtivaDoSistema = mobileMenuOpen ?
  "__modulos" :
  abasDaBarra.find((page) => page.url && location.pathname === createPageUrl(page.url))?.id ?? "__modulos";
  const tocarAbaDoSistema = (id) => {
    const page = FIXED_MOBILE_NAV_ITEMS.find((item) => item.id === id);
    if (!page) return;
    if (!page.url) {
      if (mobileMenuOpen && !mobileModuloId) fecharModulos();else abrirModulos(null);
      return;
    }
    if (!allowedMobilePageUrls.has(page.url)) {
      openPermissionDialog(t("navigation.telaBloqueada", "Tela bloqueada"), t("navigation.voceNaoTemPermissaoParaVisualizarEsta", "Você não tem permissão para visualizar esta tela."));
      return;
    }
    const destino = createPageUrl(page.url);
    let barrado = false;
    setMobileMenuOpen(false);
    setMobileModuloId(null);
    aoClicarMenu({ preventDefault: () => {barrado = true;} }, destino);
    if (!barrado) navigate(destino);
  };
  const barraDoSistema = useAbasNativasIos({
    ligada: mostrarNavInferior,
    itens: abasDoSistema,
    ativa: abaAtivaDoSistema,
    tema: tema.preferencia,
    ancoraRef: navInferiorRef,
    aoTocar: tocarAbaDoSistema
  });
  // Deslizar da borda esquerda = o mesmo voltar do cabeçalho (registro → lista, tela → módulo).
  useDeslizarParaVoltar({ ativo: Boolean(mobileBack), onVoltar: mobileBack?.run, alvoRef: mainRef });
  // Com uma janela aberta (lançamento, histórico, detalhes, folha), o mesmo gesto a fecha.
  useDeslizarParaFechar();
  // D-PROD-427: o voltar do Android, sem janela aberta, faz o mesmo ‹ do cabeçalho (registro → lista, tela → módulo).
  // No Mapa Geral não há para onde voltar: o app vai para o fundo.
  useVoltar(() => {
    // D-PROD-654: no tablet e no computador a casca é a de computador; o voltar do Android anda no histórico.
    // As telas do Studio perguntam elas mesmas quando o endereço muda: aqui seria a segunda vez (D-PROD-851).
    if (cascaDeComputador && temAlteracao()) {
      if (mobileRecord?.pendente) navigate(-1);
      else void sairDoRegistro(() => navigate(-1));
      return true;
    }
    if (!mobileBack || cascaDeComputador) return false;
    mobileBack.run();
    return true;
  });

  // D-PROD-482: no iPhone o topo é o do sistema. Os menus são os mesmos da página, descritos para ele.
  const topoRef = useRef(null);
  const topoDoSistema = useTopoNativoIos({ ligada: true, ancoraRef: topoRef });
  // D-PROD-495: o que abre ao tocar no usuário, no "⋯" e no nome da empresa é da página, no modelo do Design System
  // (folha de cor cheia, as mesmas linhas), igual no app do iPhone, no Android e no site no celular. No iPhone a barra
  // do sistema só mostra os botões: o toque neles volta para os botões da página.
  const celular = useCelular();
  const [contaAberta, setContaAberta] = useState(false);
  // D-PROD-649: a folha do celular, a do iPhone e o menu do avatar no computador saem do MESMO descritor
  // (`montarMenuDaConta`): perfil → empresa → Sistema (sincronização, tema) → Ajuda → Sair, e a versão embaixo
  // (D-PROD-529/564). Excluir a conta fica dentro da Minha conta; o rebanho no mapa e os ícones, no módulo Administração.
  const itensDaConta = montarMenuDaConta({
    nome: user?.full_name,
    email: user?.email,
    empresas,
    empresaSelecionada,
    empresaNome,
    naoEnviados,
    temaPreferencia: tema.preferencia,
  });
  /** @param {string} id */
  const escolherNaConta = (id) => {
    const escolha = acaoDaEscolha(id);
    if (escolha.tipo === "minha-conta") void sairDoRegistro(() => navigate(createPageUrl("MinhaConta")));
    // D-PROD-653: a tela de onde a pessoa veio vai junto (ajuda contextual e o "Relatar um problema").
    else if (escolha.tipo === "configuracoes") void sairDoRegistro(() => navigate(createPageUrl("Configuracoes") + (escolha.valor ? `?categoria=${escolha.valor}` : ""), { state: { telaDeOrigem: telaNoTopo?.title || null, moduloDeOrigem: telaNoTopo?.moduleTitle || telaNoTopo?.moduleId || null } }));
    else if (escolha.tipo === "sincronizacao") abrirDadosOffline();
    else if (escolha.tipo === "sair") void sairDoRegistro(() => void handleLogout());
    else if (escolha.tipo === "tema" && escolha.valor) tema.trocar(escolha.valor);
    else if (escolha.tipo === "empresa") {
      const escolhida = empresas.find((empresa) => String(empresa.id) === escolha.valor);
      if (escolhida) handleEmpresaChange(escolhida.id);
    }
    // páginas legais públicas (privacidade, termos, suporte): página web, não tela do app (D-PROD-537)
    else if (escolha.tipo === "pagina" && escolha.valor) void abrirPaginaPublica(escolha.valor);
  };
  const textoDaVersao = rotuloDaVersao(versaoApp);
  // D-PROD-521: o usuário abre a folha da página em todo celular (no iPhone também, no lugar do pop-up do sistema da
  // D-PROD-506), no modelo único: título à esquerda, "Concluído" à direita, pesquisa e grupos em cartões.
  // D-PROD-521: a lupa e o ⚡ saem do cabeçalho do celular; ficam na linha das ferramentas da lista, ao lado do filtro.
  // Trocar empresa é uma lista de opções como as outras (D-PROD-494): no app do iPhone, a lista do sistema; no resto
  // dos celulares, a folha da página, inteira.
  const empresaNoSistema = useListaDoSistema({
    aberta: celular && empresaSheetOpen,
    titulo: t("common.trocarEmpresa", "Trocar empresa"),
    opcoes: empresas.map((empresa) => ({
      id: String(empresa.id),
      rotulo: empresa.apelido || empresa.nome || "",
      detalhe: [empresa.cidade, empresa.uf || empresa.estado, empresa.cnpj || empresa.cpf_cnpj].filter(Boolean).join(" · ") || null,
    })),
    marcados: empresaSelecionada ? [String(empresaSelecionada)] : [],
    aoEscolher: (id) => {
      const escolhida = empresas.find((empresa) => String(empresa.id) === id);
      if (escolhida && escolhida.id !== empresaSelecionada) handleEmpresaChange(escolhida.id);
    },
    aoFechar: () => setEmpresaSheetOpen(false),
  });

  // D-PROD-568: o botão de ação da tela aberta (ex.: "+" de Nova atividade), na lista da tela, fora do registro e dos
  // Módulos. No iPhone a barra do sistema o desenha pelo símbolo.
  const acaoPublicada = !mobileMenuOpen && !shellMobile.record ? shellMobile.acaoDoTopo : null;
  const IconeDaAcaoDoTopo = acaoPublicada ? iconeDaAcao(acaoPublicada.acao) : null;
  const acaoDoTopo = acaoPublicada ?
  <button
    type="button"
    className="relative inline-flex h-11 w-11 items-center justify-center rounded-md"
    data-topo-simbolo={sfDaAcao(acaoPublicada.acao)}
    aria-label={acaoPublicada.rotulo}
    title={acaoPublicada.rotulo}
    data-testid="topo-acao-da-tela"
    onClick={() => acaoPublicada.aoTocar()}>
      {IconeDaAcaoDoTopo ? <IconeDaAcaoDoTopo size={22} aria-hidden /> : null}
    </button> :
  null;

  // Celular: o botão do usuário abre a folha da conta (D-PROD-495). No tablet e no computador, o menu de sempre.
  const botaoDaConta =
  <Button
    variant="ghost"
    size="sm"
    className="ds-botao--icone h-11 gap-2 px-1.5"
    data-topo-simbolo={sfDaAcao("conta")}
    aria-label={t("navigation.conta", "Conta")}
    title={t("navigation.conta", "Conta")}
    aria-haspopup="dialog"
    aria-expanded={contaAberta}
    data-testid="botao-da-conta"
    onClick={() => setContaAberta(true)}>
      <div className="w-8 h-8 bg-slate-200 rounded-full flex items-center justify-center">
        <span className="text-slate-700 font-semibold text-xs">
          {user?.full_name?.charAt(0).toUpperCase() || 'U'}
        </span>
      </div>
    </Button>;

  const inicialDoUsuario = user?.full_name?.charAt(0).toUpperCase() || 'U';
  // D-PROD-564/728: no computador e no tablet, a conta fica no pé do menu lateral. O menu traz só o que é da pessoa: quem
  // está na conta, Minha conta, Configurações, Ajuda e suporte, Sair e a versão. A empresa se troca no topo.
  const userMenu =
  <MenuDaContaSuspenso
    grupos={menuDaContaNoComputador(itensDaConta)}
    aoEscolher={escolherNaConta}
    inicial={inicialDoUsuario}
    tituloDoBotao={user?.full_name || t("navigation.conta", "Conta")}
    versao={textoDaVersao} />;

  return (
    <div className={`mk-shell-raiz h-[calc(100*var(--mk-dvh,1dvh))] overflow-hidden bg-[var(--ds-bg)] safe-area-top flex flex-col`} translate="no" style={{ "--app-content-offset": appContentOffset }}>
      <style>{t("navigation.htmlBodyOverscrollBehaviorNoneButtonRole", "\n        html, body { overscroll-behavior: none; }\n        button, [role=\"button\"], a { -webkit-user-select: none; user-select: none; }\n        .safe-area-top { padding-top: env(safe-area-inset-top); }\n        .safe-area-bottom { padding-bottom: env(safe-area-inset-bottom); }\n      ")}</style>
      <header className={`mk-topnav-header bg-white flex-none relative z-30 ${mobileHeaderBorder ? "border-b border-slate-200" : "border-b border-slate-200 max-md:border-b-0"}`}>
        {mobileRecord?.editing ?
        // Registro em edição/novo: cabeçalho como as folhas — ✕ descartar, título, ✓ salvar (D-PROD-95).
        <div className="mk-mhdr mk-mhdr--edit md:hidden" ref={topoRef} aria-hidden={topoDoSistema ? true : undefined} data-topo-nativo={topoDoSistema ? "" : undefined}>
            <button type="button" className="mk-mhdr__round" onClick={() => mobileRecord.onBack?.()} aria-label={t("navigation.descartar", "Descartar")} title={t("navigation.descartar", "Descartar")}>
              <X size={20} aria-hidden />
            </button>
            <div className="mk-mhdr__center">
              <span className="mk-mhdr__title">{mobileTitle}</span>
              <span className="mk-mhdr__sub"><span>{mobileSubtitle || empresaNome}</span></span>
            </div>
            <div className="mk-mhdr__acoes">
            {(mobileRecord.acoes ?? []).map((acao) =>
            <button
              key={acao.key}
              type="button"
              className="mk-mhdr__round"
              onClick={() => acao.onSelect()}
              disabled={acao.disabled}
              aria-label={acao.label}
              title={acao.label}>
                {acao.icon}
              </button>
            )}
            {mobileRecord.formId ?
          <button
            type="submit"
            form={mobileRecord.formId}
            className="mk-mhdr__round mk-mhdr__round--salvar"
            data-permissao-explicita={mobileRecord.permissaoExplicita ? "" : undefined}
            disabled={mobileRecord.saving}
            aria-label={mobileRecord.saving ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
            title={t("common.salvar", "Salvar")}>
                {mobileRecord.saving ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Check size={22} aria-hidden />}
              </button> :
          <span className="mk-mhdr__round-gap" aria-hidden />}
            </div>
          </div> :
        <div className="mk-mhdr md:hidden" ref={topoRef} aria-hidden={topoDoSistema ? true : undefined} data-topo-nativo={topoDoSistema ? "" : undefined}>
          {mobileBack ?
          <button type="button" className="mk-mhdr__back" onClick={mobileBack.run} aria-label={mobileBack.label} title={mobileBack.label}>
              <span><ChevronLeft size={18} /></span>
            </button> :
          <span className="mk-mhdr__gap" />}
          <button
            type="button"
            className="mk-mhdr__main"
            data-topo-toque={!mobileRecord?.editing && !mobileRecord?.migalha && empresas.length > 0 ? "" : undefined}
            onClick={() => !mobileRecord?.editing && !mobileRecord?.migalha && empresas.length > 0 && setEmpresaSheetOpen(true)}
            aria-label={mobileRecord?.editing || mobileRecord?.migalha ? mobileTitle : t("common.trocarEmpresa", "Trocar empresa")}>
            <span className="mk-mhdr__title">{mobileTitle}</span>
            <span className="mk-mhdr__sub">
              {/* D-PROD-526: enquanto sincroniza, o subtítulo vira "Sincronizando · 62%". */}
              <SubtituloDoTopo>{mobileRecord?.semInternet ? <Nuvem size={12} className="mk-mhdr__nuvem" aria-hidden /> : null}<span className={mobileRecord?.semInternet ? "mk-mhdr__sem-internet" : undefined}>{mobileSubtitle}</span>
              {!mobileRecord?.editing && !mobileRecord?.migalha && empresas.length > 0 ? <ChevronDown size={12} aria-hidden /> : null}</SubtituloDoTopo>
            </span>
          </button>
          {acaoDoTopo}
          <BotaoSincronizacao />
          {botaoDaConta}
        </div>}
        {/* D-PROD-526: a linha fina da sincronização, embaixo do topo, em qualquer tela. */}
        <LinhaDaSincronia />
        {/* Tablet e computador (md+): topo sem cartão, sobre o fundo da página: marca, empresa (menu suspenso) e a
            tela aberta; à direita a sincronização. A busca de telas e a conta ficam no menu lateral. */}
        <div className="mk-topo hidden md:flex" data-testid="topo-computador">
          <img src="/brand/mak-gestao-simbolo.png" alt="MAK Gestão" className="mk-topo__marca" />
          <SeletorDeEmpresa
            empresas={empresas}
            empresaSelecionada={empresaSelecionada}
            empresaNome={empresaNome}
            aoTrocarEmpresa={handleEmpresaChange} />
          {/* o título da página: no Início ele já está no conteúdo */}
          {naInicio || telaNoTopo ?
          <>
              <span className="mk-topo__divisor" aria-hidden="true">/</span>
              {naInicio ?
            <span className="mk-topo__tela" data-testid="topo-tela">{t("common.inicio", "Início")}</span> :
            mobileRecord?.migalha ?
            <>
                  <button type="button" className="mk-topo__tela" data-testid="topo-tela" onClick={voltarDoRegistro}>{telaNoTopo?.title}</button>
                  <span className="mk-topo__divisor" aria-hidden="true">/</span>
                  <h1 className="mk-topo__tela" data-testid="topo-migalha">{mobileRecord.migalha}</h1>
                </> :
            <h1 className="mk-topo__tela" data-testid="topo-tela">{telaNoTopo?.title}</h1>}
            </> :
          null}
          <div className="mk-topo__acoes">
            <BotaoSincronizacao />
          </div>
        </div>
      </header>

      <PermissionAlertDialog
        open={permissionDialog.open}
        onOpenChange={closePermissionDialog}
        title={permissionDialog.title}
        description={permissionDialog.description} />


      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <Search className="w-4 h-4 text-emerald-600" />
              {t("navigation.buscarTelas", "Buscar telas")}
            </DialogTitle>
          </DialogHeader>

          <div className="relative">
            <Search className="ds-busca-ico absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t("navigation.digiteParaBuscarPaginas", "Digite para buscar paginas...")}
              className="ds-busca pl-10 h-10 text-[13px]"
              autoFocus />

            {searchTerm &&
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-1 top-1/2 transform -translate-y-1/2 h-8 w-8"
              onClick={() => setSearchTerm("")}>

                <X className="w-4 h-4" />
              </Button>
            }
          </div>

          <div className="flex-1 overflow-auto mt-4">
            {Object.keys(pagesByCategory).length === 0 ?
            <div className="text-center py-12 text-slate-500">
                <Search className="w-12 h-12 mx-auto mb-3 opacity-50" />
                <p className="text-sm">{t("navigation.nenhumaPaginaEncontrada", "Nenhuma pagina encontrada")}</p>
              </div> :

            <div className="space-y-4">
                {Object.entries(pagesByCategory).
              sort(([a], [b]) => a.localeCompare(b)).
              map(([categoria, pages]) =>
              <div key={categoria}>
                    <h3 className="text-xs font-semibold text-slate-500 uppercase mb-2 px-2">{categoria}</h3>
                    <div className="space-y-1">
                      {pages.sort((a, b) => a.title.localeCompare(b.title)).map((page) =>
                  <Link
                    key={page.id}
                    to={createPageUrl(page.url)}
                    onClick={(e) => {
                      aoClicarMenu(e, createPageUrl(page.url), () => {
                        setSearchOpen(false);
                        setSearchTerm("");
                      });
                    }}
                    className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-[color:var(--ds-superficie-2)] rounded-md transition-colors">
                          {/* D-PROD-565: tela vai só com texto (ícone só em módulo, ação e status). */}
                          <span className="min-w-0">
                            <span className="block font-medium text-slate-900">{page.title}</span>
                            <span className="block text-xs text-slate-500">{categoria}</span>
                          </span>
                        </Link>
                  )}
                    </div>
                  </div>
              )}
              </div>
            }
          </div>
        </DialogContent>
      </Dialog>


      <div className="flex flex-1 min-h-0 min-w-0">
      {/* Tablet e computador (md+): o menu lateral, sem cartão, com os módulos que abrem e fecham */}
      <NavegacaoLateral
        menuItems={menuItemsFiltered}
        paginaAtualUrl={currentMenuPage?.url || null}
        moduloAtualId={moduloDaPagina}
        naInicio={naInicio}
        urlInicio={createPageUrl(PAGINA_INICIO)}
        recolhido={menuOculto}
        aoRecolher={alternarNavegacaoLateral}
        aoBuscar={() => setSearchOpen(true)}
        aoClicarMenu={aoClicarMenu}
        conta={userMenu} />
      <main ref={mainRef} className={`${naInicio || telaMapa ? "" : "max-w-[1600px] "}mx-auto flex-1 min-h-0 w-full min-w-0 overflow-hidden md:pb-0 ${mostrarNavInferior ? "mk-main--nav pb-[calc(58px+var(--mk-tabbar-fundo))]" : "pb-0"}`}>
        <div className="relative h-full min-h-0 overflow-hidden">
          {paginaLiberada ? <ErroDaTela>{children}</ErroDaTela> : permissoesCarregadas ?
          <div role="alert" data-testid="acesso-sem-tela" className="mx-auto max-w-md p-6 text-center text-sm text-slate-700">
              {firstAllowedPage ?
            t("navigation.voceNaoTemPermissaoParaVisualizarEsta", "Você não tem permissão para visualizar esta tela.") :
            t("navigation.suaContaAindaNaoTemTelasLiberadas", "Sua conta ainda não tem telas liberadas. Peça ao administrador da fazenda para configurar suas permissões em Usuários.")}
            </div> :
          null}
          {mobileMenuOpen ?
          <MobileModulesView
            menuItems={menuItemsFiltered}
            moduloId={mobileModuloId}
            onModulo={setMobileModuloId}
            moduloAtualId={moduloDaPagina}
            paginaAtualUrl={currentMenuPage?.url || null}
            onAbrirTela={(e, url) => {
              telaPedidaPelosModulos.current = createPageUrl(url);
              aoClicarMenu(e, createPageUrl(url));
              fecharModulos();
            }}
            onVoltar={() => (mobileModuloId ? setMobileModuloId(null) : fecharModulos())} /> :
          null}
        </div>
      </main>
      </div>

      <FolhaDeMenu
        aberta={contaAberta}
        aoFechar={() => setContaAberta(false)}
        titulo={t("navigation.conta", "Conta")}
        itens={itensDaConta}
        aoEscolher={escolherNaConta}
        pesquisa={t("navigation.pesquisarNaConta", "Pesquisar na conta")}
        testId="folha-da-conta"
        rodape={textoDaVersao ?
        <div className="mk-fm__nota" data-testid="versao-do-app-celular">
            {textoDaVersao}
          </div> :
        null}
      />
      <MobileSheet open={empresaSheetOpen && !empresaNoSistema} onClose={() => setEmpresaSheetOpen(false)} label={t("common.trocarEmpresa", "Trocar empresa")} title={t("common.trocarEmpresa", "Trocar empresa")}>
        <p className="mk-co__desc">{t("navigation.aTrocaFechaORegistroAbertoE", "A troca fecha o registro aberto e mostra os registros da empresa escolhida. O que está na fila continua indo para a empresa em que foi feito.")}</p>
        <div className="mk-co__list">
          {empresas.map((empresa) => {
            const ativa = empresa.id === empresaSelecionada;
            const detalhes = [empresa.cidade, empresa.uf || empresa.estado, empresa.cnpj || empresa.cpf_cnpj].filter(Boolean).join(' · ');
            return (
              <button
                key={empresa.id}
                type="button"
                aria-pressed={ativa}
                className={`mk-co__item${ativa ? ' is-on' : ''}`}
                onClick={() => {
                  handleEmpresaChange(empresa.id);
                  setEmpresaSheetOpen(false);
                }}>
                <Building2 size={20} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="mk-co__name">{empresa.apelido || empresa.nome}</span>
                  {detalhes ? <span className="mk-co__sub">{detalhes}</span> : null}
                </span>
                {ativa ? <Check size={18} className="text-[#15803d]" aria-hidden /> : null}
              </button>);

          })}
        </div>
      </MobileSheet>

      {/* Navegação inferior do celular — vidro, some com registro aberto */}
      {mostrarNavInferior ?
      <nav
        ref={navInferiorRef}
        aria-label={t("navigation.navegacaoInferior", "Navegação inferior")}
        aria-hidden={barraDoSistema ? true : undefined}
        className={`fixed bottom-0 inset-x-0 md:hidden z-[45] mk-tabbar${barraDoSistema ? " mk-tabbar--nativa" : ""}`}>
          {abasDaBarra.map((page) => {
          const Icon = page.Icon;
          if (!page.url) {
            return (
              <button
                key={page.id}
                type="button"
                onClick={() => mobileMenuOpen && !mobileModuloId ? fecharModulos() : abrirModulos(null)}
                aria-haspopup="dialog"
                aria-expanded={mobileMenuOpen}
                className={`mk-tabbar__item${mobileMenuOpen ? ' is-active' : ''}`}>
                  <Icon size={18} aria-hidden />
                  <span>{page.label}</span>
                </button>);

          }
          const isCurrent = !mobileMenuOpen && location.pathname === createPageUrl(page.url);
          const hasAccess = allowedMobilePageUrls.has(page.url);

          return hasAccess ?
          <Link
            key={page.id}
            to={createPageUrl(page.url)}
            aria-label={page.full}
            aria-current={isCurrent ? 'page' : undefined}
            onClick={(e) => {
              setMobileMenuOpen(false);
              setMobileModuloId(null);
              aoClicarMenu(e, createPageUrl(page.url));
            }}
            className={`mk-tabbar__item${isCurrent ? ' is-active' : ''}`}>
                <Icon size={18} aria-hidden />
                <span>{page.label}</span>
              </Link> :

          <button
            key={page.id}
            type="button"
            aria-label={page.full}
            onClick={() => openPermissionDialog(t("navigation.telaBloqueada", "Tela bloqueada"), t("navigation.voceNaoTemPermissaoParaVisualizarEsta", "Você não tem permissão para visualizar esta tela."))}
            className="mk-tabbar__item is-locked">
                <Icon size={18} aria-hidden />
                <span>{page.label}</span>
              </button>;

        })}
        </nav> :
      null}

      {/* D-PROD-230 — Assistente só de leitura, em todas as telas logadas (a conversa sobrevive à navegação). */}
      {assistenteLigado() && podeUsarChatMakIa ? (<AssistenteFlutuante empresaId={empresaSelecionada || null} tela={currentPageName || null} comNavInferior={mostrarNavInferior} navegar={(url) => void sairDoRegistro(() => navigate(url))} noStudio={podeVerPagina(PAGINA_DO_STUDIO, "administracao")} />) : null}

      </div>);

}

