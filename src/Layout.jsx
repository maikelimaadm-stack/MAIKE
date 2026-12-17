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
  LogOut, CloudDownload, ChevronDown, ChevronLeft, Search, X,
  Building2, Check, Loader2,
  CircleHelp, FileText, Hand, LifeBuoy, SunMoon, UserRound } from
"lucide-react";
import { useQuery } from "@tanstack/react-query";
import { contadorDeCopiasDoAparelho } from "@/lib/offline/copiasDoAparelho";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger } from
"@/components/ui/dropdown-menu";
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

import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import MobileModulesView from "@/components/navigation/MobileModulesView";
import { ICONE_DA_ABA, iconeDaAcao, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import NavegacaoLateral from "@/components/navigation/NavegacaoLateral";
import { useVoltar } from "@/lib/app/botaoVoltar";
import { MobileShellProvider, useMobileShellState } from "@/lib/mobileShellContext";
import { instalarTecladoDoFormulario } from "@/lib/tecladoFormulario";
import useDeslizarParaVoltar, { useDeslizarParaFechar } from "@/hooks/useDeslizarParaVoltar";
import PermissionAlertDialog from "@/components/common/PermissionAlertDialog";
import AssistenteFlutuante from "@/components/assistente/AssistenteFlutuante";
import { assistenteLigado } from "@/components/assistente/assistenteLigado";
import { DEFAULT_MENU, PAGINAS_SO_ADMINISTRADOR, PERMISSAO_CHAT_MAK_IA, flattenMenuPages, findMenuItemByUrl, getAllPages } from "@/lib/menuConfig";
import { ACTION_LABELS, canAccessModule, canAccessPage, canPerformAction, detectPermissionAction, normalizePermissionRecord } from "@/lib/permissions";
import { lerPedido, permissaoDoPedido } from "@/domain/mapa/pedidoDoEditor";
import { deveBloquearCliqueMenu } from "@/lib/menuNavigation";
import { useFilaDeEnvio } from "@/hooks/useFilaDeEnvio";
import { avisoDeSairComPendencias, pendentesAoSair } from "@/services/sairComPendencias";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyInfo } from "@/lib/maikeNotify";
import ErroDaTela from "@/components/common/ErroDaTela";

const PRIMARY_PAGE = "MapaGeral";

/**
 * Barra inferior do celular: Mapa · Módulos · Lotes · Bebedouros. "Módulos"
 * (sem url) abre a tela de módulos; o Cadastro do Mapa fica em Módulos › Mapa.
 */
// D-PROD-504: Início é a primeira aba (e a tela em que o app abre); fica sempre liberada (resumo da fazenda).
const PAGINA_INICIO = "Inicio";
// D-PROD-562: telas que não estão no menu (abrem pelo botão do usuário) com o próprio nome no topo, e não "Mapa Geral".
const TELAS_FORA_DO_MENU = /** @type {Record<string, { title: string, moduleTitle: string }>} */ ({
  MinhaConta: { title: "Minha conta", moduleTitle: "Conta" },
});
// D-PROD-565: os ícones das abas vêm da biblioteca única (`ICONE_DA_ABA`), os mesmos da barra do sistema no iPhone.
const FIXED_MOBILE_NAV_ITEMS = [
{ id: "inicio", url: PAGINA_INICIO, label: "Início", full: "Início", Icon: ICONE_DA_ABA.inicio.web },
{ id: "pec-mapa-geral", url: "MapaGeral", label: "Mapa", full: "Mapa Geral", Icon: ICONE_DA_ABA["pec-mapa-geral"].web },
{ id: "__modulos", url: null, label: "Módulos", full: "Módulos", Icon: ICONE_DA_ABA.__modulos.web },
{ id: "pec-lotes", url: "CadastroLotes", label: "Entradas", full: "Entrada de animais", Icon: ICONE_DA_ABA["pec-lotes"].web },
{ id: "pec-bebedouros", url: "Bebedouros", label: "Bebedouros", full: "Bebedouros", Icon: ICONE_DA_ABA["pec-bebedouros"].web }];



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

/** D-PROD-294: item do menu tipado (o DropdownMenuItem do ui não declara props). */
/** @type {React.ComponentType<any>} */ const ItemDoMenu = DropdownMenuItem;
/** D-PROD-462: grupo e opção do seletor de tema, tipados como o ItemDoMenu. */
/** @type {React.ComponentType<any>} */ const GrupoTema = DropdownMenuRadioGroup;
/** @type {React.ComponentType<any>} */ const OpcaoTema = DropdownMenuRadioItem;
/** @type {React.ComponentType<any>} */ const RotuloTema = DropdownMenuLabel;
/** D-PROD-564: os submenus do menu do usuário (Trocar empresa, Tema, Ajuda), tipados como o ItemDoMenu. */
/** @type {React.ComponentType<any>} */ const Submenu = DropdownMenuSub;
/** @type {React.ComponentType<any>} */ const AbreSubmenu = DropdownMenuSubTrigger;
/** @type {React.ComponentType<any>} */ const ConteudoSubmenu = DropdownMenuSubContent;
/** @type {React.ComponentType<any>} */ const OpcaoMarcada = DropdownMenuCheckboxItem;
/** @type {React.ComponentType<any>} */ const ConteudoDoMenu = DropdownMenuContent;
/** Opções do tema no menu do usuário (mesmo menu no celular e no computador). */
const OPCOES_TEMA = [
{ valor: "sistema", rotulo: "Sistema" },
{ valor: "claro", rotulo: "Claro" },
{ valor: "escuro", rotulo: "Escuro" }];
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

  const aoClicarMenu = (event, pathnameAlvo, aoFechar) => {
    if (deveBloquearCliqueMenu(location.pathname, pathnameAlvo, menuNavIntentRef.current)) {
      event.preventDefault();
      return;
    }
    menuNavIntentRef.current = { path: pathnameAlvo, at: Date.now() };
    if (typeof aoFechar === "function") aoFechar();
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
    document.documentElement.setAttribute('lang', 'pt-BR');
  }, []);

  const menuItems = DEFAULT_MENU;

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
    window.addEventListener(EVENTO_EMPRESA_SELECIONADA, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENTO_EMPRESA_SELECIONADA, sync);
      window.removeEventListener('storage', sync);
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

  const handleEmpresaChange = (empresaId) => {
    if (empresaId === empresaSelecionada) return;
    isChangingEmpresa.current = true;
    persistirEmpresaSelecionada(empresaId);
    queueMicrotask(() => {
      isChangingEmpresa.current = false;
    });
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
      if (naoEnviados > 0 && navigator.onLine !== false) notifyInfo("Enviando registros antes de sair…");
      const ficam = naoEnviados > 0 ? await pendentesAoSair() : 0;
      if (ficam > 0) {
        const ok = await confirmar({
          titulo: "Há registros não enviados",
          descricao: avisoDeSairComPendencias(ficam),
          textoConfirmar: "Sair mesmo assim",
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
    (pageId, moduleId) =>
      (!PAGINAS_SO_ADMINISTRADOR.includes(pageId) || isAdminUser) && canAccessPage(normalizedPermissions, pageId, moduleId),
    [isAdminUser, normalizedPermissions]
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
        if (!canAccessModule(normalizedPermissions, item.id) || filteredSubmenu.length === 0) return null;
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

  const currentMenuPage = React.useMemo(() => findMenuItemByUrl(menuItems, currentPageName), [menuItems, currentPageName]);
  // Só para o nome no topo: as permissões continuam olhando apenas para as telas do menu.
  const telaNoTopo = currentMenuPage || TELAS_FORA_DO_MENU[currentPageName || ""] || null;
  const firstAllowedPage = React.useMemo(() => flattenMenuPages(menuItemsFiltered)[0] || null, [menuItemsFiltered]);

  const allowedMobilePageUrls = React.useMemo(
    () => new Set([PAGINA_INICIO, ...flattenMenuPages(menuItemsFiltered).map((page) => page.url)]),
    [menuItemsFiltered]
  );

  useEffect(() => {
    menuNavIntentRef.current = null;
  }, [location.pathname]);

  useEffect(() => {
    if (!currentMenuPage || !permissoesCarregadas) return;
    const gateKey = `${location.pathname}:${currentMenuPage.id}`;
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
      "Tela bloqueada",
      "Você não tem permissão para visualizar esta tela.",
      createPageUrl(firstAllowedPage?.url || PRIMARY_PAGE)
    );
  }, [currentMenuPage, normalizedPermissions, podeVerEstaTela, firstAllowedPage, permissoesCarregadas, location.pathname]);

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
      const action = detectPermissionAction(label);
      if (!action) return;
      if (canPerformAction(normalizedPermissions, currentMenuPage.id, currentMenuPage.moduleId, action)) return;

      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }

      openPermissionDialog("Ação bloqueada", `Você não tem permissão para ${ACTION_LABELS[action]} nesta tela.`);
    };

    // D-PROD-567: a escolha no menu "⋯" da barra do sistema (iPhone) não é um clique na página: a mesma conferência,
    // pelo título do item.
    const guardaDoTopo = (/** @type {string} */ rotulo, /** @type {HTMLElement | null} */ botao) => {
      if (botao?.closest?.("[data-permissao-explicita]")) return true;
      const action = detectPermissionAction(rotulo || "");
      if (!action) return true;
      if (canPerformAction(normalizedPermissions, currentMenuPage.id, currentMenuPage.moduleId, action)) return true;
      openPermissionDialog("Ação bloqueada", `Você não tem permissão para ${ACTION_LABELS[action]} nesta tela.`);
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
  p.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
  p.categoria.toLowerCase().includes(searchTerm.toLowerCase())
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
    if (telaPedidaPelosModulos.current && telaPedidaPelosModulos.current === location.pathname) {
      telasAbertasPelosModulos.current.add(location.key);
    }
    telaPedidaPelosModulos.current = null;
  }, [location.key, location.pathname]);

  let mobileTitle = telaNoTopo?.title || (naInicio ? 'Início' : 'Mapa Geral');
  let mobileSubtitle = empresaNome;
  if (mobileMenuOpen) {
    mobileTitle = moduloAberto?.title || 'Módulos';
    mobileSubtitle = empresaNome;
  } else if (mobileRecord?.editing) {
    mobileTitle = mobileRecord.title || mobileTitle;
    // Mantém a fazenda visível quando o registro não manda subtítulo.
    mobileSubtitle = mobileRecord.subtitle || empresaNome;
  }

  // D-PROD-524: o Mapa tem o mesmo cabeçalho de cima das outras telas (título, fazenda, sincronização e usuário), com
  // ou sem Módulos aberto. Antes o cabeçalho saía do mapa e entrava de repente ao abrir o menu.

  // Voltar: registro → lista; módulo → todos os módulos; tela → telas do módulo dela.
  let mobileBack = null;
  if (mobileMenuOpen && mobileModuloId) {
    // D-PROD-565: o nome começa com "Voltar" para o iPhone desenhar o voltar do sistema (só a seta, à esquerda).
    mobileBack = { label: 'Voltar para todos os módulos', run: () => setMobileModuloId(null) };
  } else if (mobileMenuOpen) {
    mobileBack = null;
  } else if (mobileRecord) {
    mobileBack = { label: 'Voltar para a lista', run: () => mobileRecord.onBack?.() };
  } else if (!isRoot) {
    // D-PROD-548: a tela aberta pelos Módulos volta para as telas do módulo; a aberta de outro lugar (menu do
    // usuário, outra tela, uma aba) volta para a tela de onde veio. Sem tela anterior no app, vai para os Módulos.
    const chave = location.key;
    mobileBack = {
      label: 'Voltar',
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
      openPermissionDialog("Tela bloqueada", "Você não tem permissão para visualizar esta tela.");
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
    if (!mobileBack) return false;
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
  const rotuloDoTema = OPCOES_TEMA.find((o) => o.valor === tema.preferencia)?.rotulo;
  // D-PROD-529 (modelo A): o perfil no alto, num cartão só dele, leva à Minha conta; a empresa; "Sistema" e "Ajuda"
  // em grupos com os ícones de uma cor só; o Sair no meio do último cartão; e a versão embaixo. Excluir a conta fica
  // dentro da Minha conta.
  // D-PROD-564: "Trocar empresa" e "Tema" abrem um menu suspenso preso à linha, com o ✓ na escolha atual (no app do
  // iPhone, o pop-up do sistema), sem trocar de folha. As Configurações Gerais ficam só no módulo Administração.
  const itensDaConta = [
    {
      id: "grupo-perfil",
      titulo: "",
      emLinha: true,
      filhos: [{
        id: "minha-conta",
        titulo: user?.full_name || "Minha conta",
        subtitulo: "Minha conta e organização",
        avatar: user?.full_name?.charAt(0).toUpperCase() || "U",
        abre: true,
      }],
    },
    ...(empresas.length > 0
      ? [{
          id: "grupo-empresa",
          titulo: "",
          emLinha: true,
          filhos: [{
            id: "empresa",
            titulo: "Trocar empresa",
            simbolo: sfDaAcao("trocarEmpresa"),
            valor: empresaNome,
            suspenso: {
              titulo: "Trocar empresa",
              opcoes: empresas.map((empresa) => ({ id: `empresa:${empresa.id}`, rotulo: empresa.apelido || empresa.nome || "" })),
              marcado: empresaSelecionada ? `empresa:${empresaSelecionada}` : null,
            },
          }],
        }]
      : []),
    {
      id: "grupo-sistema",
      titulo: "Sistema",
      emLinha: true,
      filhos: [
        {
          id: "sincronizacao",
          titulo: "Sincronização",
          simbolo: sfDaAcao("sincronizar"),
          valor: naoEnviados > 0 ? `${naoEnviados} aguardando envio` : undefined,
          abre: true,
        },
        {
          id: "tema",
          titulo: "Tema",
          simbolo: sfDaAcao("tema"),
          valor: rotuloDoTema,
          suspenso: {
            titulo: "Tema",
            opcoes: OPCOES_TEMA.map((o) => ({ id: `tema:${o.valor}`, rotulo: o.rotulo })),
            marcado: `tema:${tema.preferencia}`,
          },
        },
      ],
    },
    {
      id: "grupo-ajuda",
      titulo: "Ajuda",
      emLinha: true,
      filhos: [
        // D-PROD-537: abrem a página pública no navegador interno do sistema, por cima da folha, que fica aberta.
        { id: "legal:privacidade", titulo: "Política de Privacidade", simbolo: sfDaAcao("privacidade"), abre: true, ficaAberta: true },
        { id: "legal:termos", titulo: "Termos de Uso", simbolo: sfDaAcao("verRegistro"), abre: true, ficaAberta: true },
        { id: "legal:suporte", titulo: "Suporte", simbolo: sfDaAcao("ajuda"), abre: true, ficaAberta: true },
      ],
    },
    { id: "grupo-sair", titulo: "", emLinha: true, filhos: [{ id: "sair", titulo: "Sair", destrutivo: true, centro: true }] },
  ];
  /** @param {string} id */
  const escolherNaConta = (id) => {
    if (id === "minha-conta") navigate(createPageUrl("MinhaConta"));
    else if (id === "sincronizacao") abrirDadosOffline();
    else if (id === "sair") void handleLogout();
    else if (id.startsWith("tema:")) tema.trocar(id.slice(5));
    else if (id.startsWith("empresa:")) {
      const escolhida = empresas.find((empresa) => String(empresa.id) === id.slice(8));
      if (escolhida) handleEmpresaChange(escolhida.id);
    }
    // páginas legais públicas (privacidade, termos, suporte): página web, não tela do app (D-PROD-537)
    else if (id.startsWith("legal:")) void abrirPaginaPublica(id.slice(6));
  };
  // D-PROD-521: o usuário abre a folha da página em todo celular (no iPhone também, no lugar do pop-up do sistema da
  // D-PROD-506), no modelo único: título à esquerda, "Concluído" à direita, pesquisa e grupos em cartões.
  // D-PROD-521: a lupa e o ⚡ saem do cabeçalho do celular; ficam na linha das ferramentas da lista, ao lado do filtro.
  // Trocar empresa é uma lista de opções como as outras (D-PROD-494): no app do iPhone, a lista do sistema; no resto
  // dos celulares, a folha da página, inteira.
  const empresaNoSistema = useListaDoSistema({
    aberta: celular && empresaSheetOpen,
    titulo: "Trocar empresa",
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
    aria-label="Conta"
    title="Conta"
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
  // D-PROD-564: no computador e no tablet, o avatar redondo no canto; o menu traz quem está na conta, a Minha conta,
  // a troca de empresa (submenu com ✓ na atual), a sincronização, o tema e a ajuda (submenus), o Sair e a versão —
  // os mesmos itens da folha do celular (R14). As Configurações Gerais ficam no módulo Administração.
  const userMenu =
  <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="mk-avatar-conta" aria-label="Conta" title={user?.full_name || "Conta"} data-testid="menu-do-usuario">
          <span aria-hidden="true">{inicialDoUsuario}</span>
        </button>
      </DropdownMenuTrigger>
      <ConteudoDoMenu align="end" className="w-60" data-testid="menu-do-usuario-conteudo">
        <DropdownMenuLabel className="text-xs">
          <div className="flex items-center gap-2">
            <span className="mk-avatar-conta mk-avatar-conta--grande" aria-hidden="true"><span>{inicialDoUsuario}</span></span>
            <span className="min-w-0">
              <span className="block truncate font-semibold">{user?.full_name}</span>
              <span className="block truncate text-slate-500 font-normal">{user?.email}</span>
            </span>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <ItemDoMenu onClick={() => navigate(createPageUrl("MinhaConta"))} className="text-xs" data-testid="conta-minha-conta">
          <UserRound className="w-3 h-3 mr-2" />
          Minha conta
        </ItemDoMenu>
        {empresas.length > 0 ?
        <Submenu>
            <AbreSubmenu className="text-xs" data-testid="conta-trocar-empresa">
              <Building2 className="w-3 h-3 mr-2" />
              <span className="min-w-0 flex-1 truncate">Trocar empresa</span>
            </AbreSubmenu>
            <ConteudoSubmenu className="w-56" data-testid="submenu-empresas">
              {empresas.map((empresa) =>
            <OpcaoMarcada
              key={empresa.id}
              checked={empresa.id === empresaSelecionada}
              onSelect={() => handleEmpresaChange(empresa.id)}
              className="text-xs"
              data-testid={`empresa-${empresa.id}`}>
                  {empresa.apelido || empresa.nome}
                </OpcaoMarcada>
            )}
            </ConteudoSubmenu>
          </Submenu> :
        null}
        <ItemDoMenu onClick={abrirDadosOffline} className="text-xs" data-testid="conta-sincronizacao">
          <CloudDownload className="w-3 h-3 mr-2" />
          Sincronização
          {naoEnviados > 0 &&
          <span className={`ml-auto rounded-full px-1.5 text-[10px] font-semibold ${filaEnvio.atencao > 0 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`} title="Aguardando envio">
              {naoEnviados}
            </span>
          }
        </ItemDoMenu>
        <Submenu>
          <AbreSubmenu className="text-xs" data-testid="conta-tema">
            <SunMoon className="w-3 h-3 mr-2" />
            <span className="min-w-0 flex-1">Tema</span>
            <span className="text-[11px] text-slate-500">{rotuloDoTema}</span>
          </AbreSubmenu>
          <ConteudoSubmenu className="w-40">
            <GrupoTema value={tema.preferencia} onValueChange={tema.trocar} data-testid="seletor-tema">
              {OPCOES_TEMA.map((o) =>
              <OpcaoTema key={o.valor} value={o.valor} className="text-xs" data-testid={`tema-${o.valor}`}>
                  {o.rotulo}
                </OpcaoTema>
              )}
            </GrupoTema>
          </ConteudoSubmenu>
        </Submenu>
        <Submenu>
          <AbreSubmenu className="text-xs" data-testid="conta-ajuda">
            <LifeBuoy className="w-3 h-3 mr-2" />
            <span className="min-w-0 flex-1">Ajuda</span>
          </AbreSubmenu>
          <ConteudoSubmenu className="w-56">
            {/* D-PROD-537: a página pública abre numa aba nova (no app, no navegador interno do sistema). */}
            <ItemDoMenu className="text-xs" data-testid="ajuda-privacidade" onSelect={() => { void abrirPaginaPublica("privacidade"); }}><Hand className="w-3 h-3 mr-2" />Política de Privacidade</ItemDoMenu>
            <ItemDoMenu className="text-xs" data-testid="ajuda-termos" onSelect={() => { void abrirPaginaPublica("termos"); }}><FileText className="w-3 h-3 mr-2" />Termos de Uso</ItemDoMenu>
            <ItemDoMenu className="text-xs" data-testid="ajuda-suporte" onSelect={() => { void abrirPaginaPublica("suporte"); }}><CircleHelp className="w-3 h-3 mr-2" />Suporte</ItemDoMenu>
          </ConteudoSubmenu>
        </Submenu>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => { void handleLogout(); }} className="text-xs text-red-600">
          <LogOut className="w-3 h-3 mr-2" />
          Sair
        </DropdownMenuItem>
        {versaoApp ?
        <div className="px-2 pb-1 pt-1.5 text-[10px] text-slate-400" data-testid="versao-do-app">
            Versão {versaoApp.apk || "-"}{versaoApp.pacote ? ` · ${String(versaoApp.pacote).slice(0, 7)}` : ""}
          </div> :
        null}
      </ConteudoDoMenu>
    </DropdownMenu>;

  return (
    <div className={`h-[calc(100*var(--mk-dvh,1dvh))] overflow-hidden bg-[#FAFCFE] safe-area-top flex flex-col`} translate="no" style={{ "--app-content-offset": appContentOffset }}>
      <style>{`
        html, body { overscroll-behavior: none; }
        button, [role="button"], a { -webkit-user-select: none; user-select: none; }
        .safe-area-top { padding-top: env(safe-area-inset-top); }
        .safe-area-bottom { padding-bottom: env(safe-area-inset-bottom); }
      `}</style>
      <header className={`mk-topnav-header bg-white flex-none relative z-30 ${mobileHeaderBorder ? "border-b border-slate-200" : "border-b border-slate-200 max-md:border-b-0"}`}>
        {mobileRecord?.editing ?
        // Registro em edição/novo: cabeçalho como as folhas — ✕ descartar, título, ✓ salvar (D-PROD-95).
        <div className="mk-mhdr mk-mhdr--edit md:hidden" ref={topoRef} aria-hidden={topoDoSistema ? true : undefined} data-topo-nativo={topoDoSistema ? "" : undefined}>
            <button type="button" className="mk-mhdr__round" onClick={() => mobileRecord.onBack?.()} aria-label="Descartar" title="Descartar">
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
            aria-label={mobileRecord.saving ? "Salvando…" : "Salvar"}
            title="Salvar">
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
            data-topo-toque={!mobileRecord?.editing && empresas.length > 0 ? "" : undefined}
            onClick={() => !mobileRecord?.editing && empresas.length > 0 && setEmpresaSheetOpen(true)}
            aria-label={mobileRecord?.editing ? mobileTitle : "Trocar empresa"}>
            <span className="mk-mhdr__title">{mobileTitle}</span>
            <span className="mk-mhdr__sub">
              {/* D-PROD-526: enquanto sincroniza, o subtítulo vira "Sincronizando · 62%". */}
              <SubtituloDoTopo><span>{mobileSubtitle}</span>
              {!mobileRecord?.editing && empresas.length > 0 ? <ChevronDown size={12} aria-hidden /> : null}</SubtituloDoTopo>
            </span>
          </button>
          {acaoDoTopo}
          <BotaoSincronizacao />
          {botaoDaConta}
        </div>}
        {/* D-PROD-526: a linha fina da sincronização, embaixo do topo, em qualquer tela. */}
        <LinhaDaSincronia />
        <div className="mk-thdr hidden md:flex lg:hidden">
          <div className="mk-thdr__titulo">
            <span className="mk-thdr__grupo">{mobileMenuOpen ? 'Menu' : telaNoTopo?.moduleTitle || (naInicio ? 'Resumo da fazenda' : 'Mapa')}</span>
            <span className="mk-thdr__tela">{mobileMenuOpen ? moduloAberto?.title || 'Módulos' : telaNoTopo?.title || (naInicio ? 'Início' : 'Mapa Geral')}</span>
          </div>
          <button type="button" className="mk-thdr__icone" onClick={() => setSearchOpen(true)} aria-label="Buscar telas" title="Buscar telas">
            <Search size={18} />
          </button>
          {empresas.length > 0 ?
          <button type="button" className="mk-thdr__empresa" onClick={() => setEmpresaSheetOpen(true)} aria-label="Trocar empresa">
              <Building2 size={16} aria-hidden />
              <span>{empresaNome}</span>
              <ChevronDown size={14} aria-hidden />
            </button> :
          null}
          <BotaoSincronizacao />
          {userMenu}
        </div>
        <div className="px-4 py-2 hidden lg:block">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img src="/brand/mak-gestao-simbolo.png" alt="MAK Gestão" className="h-9 w-9 shrink-0 object-contain" />
              <div>
                <h1 className="font-bold text-slate-900 text-base leading-tight">
                  {empresaAtual?.apelido || empresaAtual?.nome || 'MAK Gestão'}
                </h1>
                <p className="text-xs text-slate-600">Mapa Geral e Manejo</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* D-PROD-564: a troca de empresa e o recolher do menu ficam no menu lateral; aqui a busca, a
                  sincronização e o avatar. */}
              <button type="button" className="mk-topo-icone" onClick={() => setSearchOpen(true)} aria-label="Buscar telas" title="Buscar telas">
                <Search className="w-4 h-4" aria-hidden="true" />
              </button>

              <BotaoSincronizacao />
          {userMenu}
            </div>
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
              Buscar telas
            </DialogTitle>
          </DialogHeader>

          <div className="relative">
            <Search className="ds-busca-ico absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Digite para buscar paginas..."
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
                <p className="text-sm">Nenhuma pagina encontrada</p>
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
      {/* D-PROD-564: computador — o menu lateral, com os módulos que abrem e fecham (recolhe num trilho de ícones). */}
      <NavegacaoLateral
        menuItems={menuItemsFiltered}
        paginaAtualUrl={currentMenuPage?.url || null}
        moduloAtualId={moduloDaPagina}
        naInicio={naInicio}
        urlInicio={createPageUrl(PAGINA_INICIO)}
        recolhido={menuOculto}
        aoRecolher={alternarNavegacaoLateral}
        empresas={empresas}
        empresaSelecionada={empresaSelecionada}
        empresaNome={empresaNome}
        aoTrocarEmpresa={handleEmpresaChange}
        aoBuscar={() => setSearchOpen(true)}
        aoClicarMenu={aoClicarMenu} />
      {/* Tablet: barra lateral com os mesmos destinos da barra inferior do celular */}
      <nav aria-label="Navegação lateral" className="mk-rail hidden md:flex lg:hidden">
        {abasDaBarra.map((page) => {
          const Icon = page.Icon;
          if (!page.url) {
            return (
              <button
                key={page.id}
                type="button"
                onClick={() => mobileMenuOpen && !mobileModuloId ? fecharModulos() : abrirModulos(null)}
                aria-expanded={mobileMenuOpen}
                className={`mk-rail__item${mobileMenuOpen ? ' is-active' : ''}`}>
                <span className="mk-rail__ind"><Icon size={20} aria-hidden /></span>
                {page.label}
              </button>);
          }
          const ativo = !mobileMenuOpen && location.pathname === createPageUrl(page.url);
          return allowedMobilePageUrls.has(page.url) ?
          <Link
            key={page.id}
            to={createPageUrl(page.url)}
            aria-label={page.full}
            aria-current={ativo ? 'page' : undefined}
            onClick={(e) => {
              fecharModulos();
              aoClicarMenu(e, createPageUrl(page.url));
            }}
            className={`mk-rail__item${ativo ? ' is-active' : ''}`}>
              <span className="mk-rail__ind"><Icon size={20} aria-hidden /></span>
              {page.label}
            </Link> :
          <button
            key={page.id}
            type="button"
            aria-label={page.full}
            onClick={() => openPermissionDialog("Tela bloqueada", "Você não tem permissão para visualizar esta tela.")}
            className="mk-rail__item is-locked">
              <span className="mk-rail__ind"><Icon size={20} aria-hidden /></span>
              {page.label}
            </button>;
        })}
      </nav>
      <main ref={mainRef} className={`${telaMapa ? "" : "max-w-[1600px] "}mx-auto flex-1 min-h-0 w-full min-w-0 overflow-hidden md:pb-0 ${mostrarNavInferior ? "mk-main--nav pb-[calc(58px+var(--mk-tabbar-fundo))]" : "pb-0"}`}>
        <div className="relative h-full min-h-0 overflow-hidden">
          {paginaLiberada ? <ErroDaTela>{children}</ErroDaTela> : permissoesCarregadas ?
          <div role="alert" data-testid="acesso-sem-tela" className="mx-auto max-w-md p-6 text-center text-sm text-slate-700">
              {firstAllowedPage ?
            "Você não tem permissão para visualizar esta tela." :
            "Sua conta ainda não tem telas liberadas. Peça ao administrador da fazenda para configurar suas permissões em Usuários."}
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
        titulo="Conta"
        itens={itensDaConta}
        aoEscolher={escolherNaConta}
        pesquisa="Pesquisar na conta"
        testId="folha-da-conta"
        rodape={versaoApp ?
        <div className="mk-fm__nota" data-testid="versao-do-app-celular">
            Versão {versaoApp.apk || "-"}{versaoApp.pacote ? ` · ${String(versaoApp.pacote).slice(0, 7)}` : ""}
          </div> :
        null}
      />
      <MobileSheet open={empresaSheetOpen && !empresaNoSistema} onClose={() => setEmpresaSheetOpen(false)} label="Trocar empresa" title="Trocar empresa">
        <p className="mk-co__desc">A troca recarrega os registros da empresa escolhida e limpa a seleção atual.</p>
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
        aria-label="Navegação inferior"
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
            onClick={() => openPermissionDialog("Tela bloqueada", "Você não tem permissão para visualizar esta tela.")}
            className="mk-tabbar__item is-locked">
                <Icon size={18} aria-hidden />
                <span>{page.label}</span>
              </button>;

        })}
        </nav> :
      null}

      {/* D-PROD-230 — Assistente só de leitura, em todas as telas logadas (a conversa sobrevive à navegação). */}
      {assistenteLigado() && podeUsarChatMakIa ? (<AssistenteFlutuante empresaId={empresaSelecionada || null} tela={currentPageName || null} comNavInferior={mostrarNavInferior} navegar={navigate} />) : null}

      </div>);

}

export const getEmpresaSelecionada = () => lerEmpresaSelecionadaIdArmazenada(null);
