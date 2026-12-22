import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Toaster } from "@/components/ui/toaster"
import MaikeSonnerToaster from "@/components/common/MaikeSonnerToaster";
import GlobalRequiredFieldsGuard from '@/components/common/GlobalRequiredFieldsGuard';
import MaikeAvisosHost from '@/components/common/MaikeAvisosHost';
import "@/styles/maike-notify.css";
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { escutarRebanhoEntreAbas } from '@/components/mapa/invalidarCachesMapa';
import { pagesConfig } from './pages.config'
import { BrowserRouter as Router, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AppRouteContent from '@/components/navigation/AppRouteContent';
import { createPageUrl } from '@/utils';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import NativeLoginForm from '@/components/auth/NativeLoginForm';
import NativeSessionUnavailable from '@/components/auth/NativeSessionUnavailable';
import DadosOffline from '@/components/offline/DadosOffline';
import AvisoDeSincronizacao from '@/components/offline/AvisoDeSincronizacao';
import AvisoDeVersao from '@/components/offline/AvisoDeVersao';
import SeloDeTeste from '@/components/app/SeloDeTeste';
import PreparoDoApp from '@/components/offline/PreparoDoApp';
import { appPrecisaPreparar } from '@/services/dadosOfflineService';
import RaizDoIdioma from '@/components/app/RaizDoIdioma';
import SplashScreen from '@/components/common/SplashScreen';
import { BootSplashProvider, useBootSplash } from '@/lib/bootSplashContext';
import { normalizeAppPathname } from '@/lib/navigation/normalizeAppPathname';
import { precarregarMapaDepoisDaPintura } from '@/lib/app/precargaDoMapa';
import RotaLegal, { paginaLegalDoPathname } from '@/pages/legais/RotaLegal';
import ErroDaTela from '@/components/common/ErroDaTela';
import JanelaVinculosHost from '@/components/vinculos/JanelaVinculosHost';

import { DESIGN_LAB_BUILD } from '@/config/runtimeConfig';
import { DESIGN_LAB_PATH, designLabDisponivel } from '@/lib/designSystem/laboratorio';
import { t } from "@/lib/i18n";
const DesignLab = DESIGN_LAB_BUILD ? lazy(() => import('@/components/design-lab/DesignLab')) : null;

const { Pages, Layout, openingPage } = pagesConfig;

const LayoutWrapper = ({ children, currentPageName }) => Layout ?
  <Layout currentPageName={currentPageName}>{children}</Layout>
  : <>{children}</>;

/** Resolve o nome PascalCase da página a partir do pathname canônico (minúsculas). */
const pageNameFromPathname = (pathname) => {
  const normalized = normalizeAppPathname(pathname);
  for (const pageName of Object.keys(Pages)) {
    if (normalized === createPageUrl(pageName)) return pageName;
  }
  return null;
};

/**
 * Shell único: o Layout monta uma vez por sessão. Antes cada `<Route>` embrulhava
 * o Layout de novo — splash, getCurrentUser e permissões repetiam a cada
 * clique no menu.
 */
const AppShell = () => {
  const location = useLocation();
  const { pathname, search, hash } = location;
  const normalizedPath = normalizeAppPathname(pathname);

  if (pathname !== normalizedPath) {
    return <Navigate to={`${normalizedPath}${search}${hash}`} replace />;
  }

  const currentPageName = pageNameFromPathname(normalizedPath);

  return (
    <LayoutWrapper currentPageName={currentPageName || 'PageNotFound'}>
      <AppRouteContent />
    </LayoutWrapper>
  );
};

const AuthenticatedApp = () => {
  const labLocation = useLocation();
  const {
    isLoadingAuth,
    isLoadingPublicSettings,
    authError,
    isAuthenticated,
    entrar,
    sessionValidationError,
    revalidarSessao,
    encerrarValidacaoEIrParaLogin,
    clienteId,
  } = useAuth();
  // D-PROD-294: no app, a primeira entrada baixa tudo ANTES de abrir o sistema.
  const [preparoConcluido, setPreparoConcluido] = useState(/** @type {string|null} */ (null));
  const concluirPreparo = useCallback(() => setPreparoConcluido(clienteId), [clienteId]);
  const { layoutBootReady, resetLayoutBoot } = useBootSplash();

  useEffect(() => {
    if (!isAuthenticated) {
      resetLayoutBoot();
    }
  }, [isAuthenticated, resetLayoutBoot]);

  const authBooting = isLoadingPublicSettings || isLoadingAuth;
  const precisaPreparar = isAuthenticated && !!clienteId && preparoConcluido !== clienteId && appPrecisaPreparar();
  const showMainApp =
    isAuthenticated && authError?.type !== 'user_not_registered';
  const showBootSplash =
    authBooting || (showMainApp && !layoutBootReady);

  // D-PROD-701: a primeira tela já apareceu: o Mapa Geral vem agora, para abrir na hora (e sem internet) depois.
  useEffect(() => {
    if (showMainApp && layoutBootReady) precarregarMapaDepoisDaPintura();
  }, [showMainApp, layoutBootReady]);

  // A ordem destes quatro ramos é o contrato da P4.0-R1, e cada posição
  // importa:
  //
  //   1. carregando                → ainda não sabemos nada
  //   2. validação indisponível    → não sabemos, e não é culpa do usuário
  //   3. não autenticado           → sabemos: precisa entrar
  //   4. autenticado               → aplicativo
  //
  // O segundo ramo é o que faltava. Sem ele, "não sabemos" caía no terceiro e
  // virava pedido de senha.

  // Indisponibilidade: o token continua guardado e o aplicativo continua
  // fechado. Nem login, nem conteúdo protegido — só a chance de tentar de novo
  // com a credencial que já existe.
  if (sessionValidationError) {
    return (
      <NativeSessionUnavailable
        mensagem={sessionValidationError}
        aoTentarNovamente={revalidarSessao}
        aoIrParaLogin={encerrarValidacaoEIrParaLogin}
      />
    );
  }

  // Sem sessão nativa válida, a superfície é o login próprio (P4.0). Não há
  // mais redirecionamento para o login da Base44: a autenticação do aplicativo
  // é do MAIKE, e mandar o usuário para fora seria autenticá-lo no provider
  // errado.
  if (!authBooting && !isAuthenticated) {
    return <NativeLoginForm entrar={entrar} onAutenticado={() => {}} />;
  }

  // Laboratório isolado, depois da validação de sessão e antes do shell de domínio.
  if (isAuthenticated && !authError && designLabDisponivel() && DesignLab && labLocation.pathname === DESIGN_LAB_PATH) {
    return <Suspense fallback={<p role="status">{t("common.carregandoDesignLab", "Carregando Design Lab…")}</p>}><DesignLab /></Suspense>;
  }

  // D-PROD-294: primeira entrada no app — prepara antes de abrir (sem splash por cima).
  if (precisaPreparar) {
    return <PreparoDoApp aoConcluir={concluirPreparo} />;
  }

  // A recusa do provider de dados legado continua tendo tela própria — ela
  // descreve o acesso do usuário às capacidades ainda não migradas, e não a
  // sessão do aplicativo.
  if (!authBooting && authError?.type === 'user_not_registered') {
    return <UserNotRegisteredError />;
  }

  // Um único SplashScreen do fim do auth até o Layout sinalizar pronto — evita
  // remontar ao trocar auth → rotas (causa do piscar pós-#135).
  return (
    <>
      <SplashScreen visible={showBootSplash} />
      {/* D-PROD-381: o selo do APK de teste (só no canal de teste) */}
      <SeloDeTeste />
      {showMainApp && <DadosOffline />}
      {showMainApp && <AvisoDeSincronizacao />}
      {/* D-PROD-331/378: a sincronização pedida pela pessoa ("Sincronizar agora"), num cartão no meio da tela. */}
      {showMainApp && <AvisoDeVersao />}
      {showMainApp && (
        <ErroDaTela>
        <Routes>
          <Route path="/" element={<Navigate to={createPageUrl(openingPage)} replace />} />
          <Route element={<AppShell />}>
            {Object.entries(Pages).map(([path, Page]) => (
              <Route
                key={path}
                path={createPageUrl(path)}
                element={<Page />}
              />
            ))}
            <Route path="*" element={<PageNotFound />} />
          </Route>
          {/* Bookmarks e links antigos usavam PascalCase antes do SSOT em minúsculas. */}
          {Object.keys(Pages).map((path) => (
            <Route
              key={`legacy-${path}`}
              path={`/${path}`}
              element={<Navigate to={createPageUrl(path)} replace />}
            />
          ))}
          <Route path="*" element={<PageNotFound />} />
        </Routes>
        </ErroDaTela>
      )}
    </>
  );
};


/**
 * Primeira decisão do roteador: as páginas legais (/privacidade, /termos, /suporte)
 * são públicas. Elas abrem antes do fluxo de sessão, sem login e sem splash de boot;
 * o resto segue pelo `AuthenticatedApp`, sem mudança.
 */
const EntradaDoRoteador = () => {
  const { pathname } = useLocation();
  if (paginaLegalDoPathname(pathname)) return <RotaLegal pathname={pathname} />;
  return <AuthenticatedApp />;
};

function App() {
  // Manejo do rebanho feito em OUTRA aba deste navegador: esta aba relê e atualiza
  // as telas na hora (D-PROD-250).
  useEffect(() => escutarRebanhoEntreAbas(queryClientInstance), []);

  return (
    <AuthProvider>
      <BootSplashProvider>
      <QueryClientProvider client={queryClientInstance}>
        <RaizDoIdioma>
          <GlobalRequiredFieldsGuard />
          <MaikeAvisosHost />
          <Router>
            <EntradaDoRoteador />
            <JanelaVinculosHost />
          </Router>
          <Toaster />
          <MaikeSonnerToaster />
        </RaizDoIdioma>
      </QueryClientProvider>
      </BootSplashProvider>
    </AuthProvider>
  )
}

export default App
