/**
 * Estado de autenticação do aplicativo.
 *
 * ─── O que mudou na P4.0 (D-PROD-24) ───────────────────────────────────────
 *
 * Quem autentica o usuário passou a ser o **backend nativo MAIKE**. Antes, a
 * sessão vinha do token da Base44 lido da query string: o app perguntava
 * `auth.me()` ao SDK e, sem resposta, mandava o usuário para o login da Base44.
 *
 * Agora o app tem login próprio, JWT próprio e contexto próprio. A Base44
 * continua nesta casca em **um** ponto — as configurações públicas do app, que
 * ainda alimentam telas cujos dados não migraram. É acoplamento de dados, não
 * de autenticação, e sai quando a última capacidade migrar (P7).
 *
 * ─── O que deliberadamente NÃO existe aqui ─────────────────────────────────
 *
 * Fallback. Se o backend MAIKE não responde, o usuário vê falha de login — não
 * uma sessão Base44 de consolação. Dual-auth silenciosa transformaria "o
 * backend caiu" em "sua senha está errada", que é a pior mensagem possível:
 * manda o usuário tentar de novo para sempre e esconde o incidente de quem
 * poderia resolvê-lo.
 */

import { marcarTempoDeAbertura } from '@/lib/app/temposDeAbertura';
import { avisarServidorDeVolta } from '@/lib/app/servidorDeVolta';
import React, { createContext, useState, useContext, useEffect, useCallback, useRef } from 'react';
import { getApiErrorMessage } from '@/apis/_core/ApiError';
import {
  carregarConfiguracoesPublicas,
  entrarComSessaoNativa,
  restaurarSessaoNativaAtual,
  renovarSessaoNativaAtual,
  sairDaSessaoNativa,
  RAZOES_DE_SESSAO_DO_PRODUTO,
  sessaoNativaGuardada,
  sessaoGuardadaPassouDoPrazo,
} from '@/services/sessionService';
import { clearNativeToken } from '@/lib/auth/nativeTokenStorage';
import { isAppNativo } from '@/config/runtimeConfig';
import { resetAppQueryCache } from '@/lib/query-client';
import { limparEmpresaSelecionadaSessao } from '@/hooks/useEmpresaSelecionadaId';
import { EVENTO_SESSAO_ENCERRADA } from '@/lib/auth/sessaoEncerrada';
import { guardarAvisoDeSessaoEncerrada } from '@/services/contaService';
import { chaveDaPessoa, usarPessoaRegional } from '@/lib/regional/preferencias';
import { t } from '@/lib/i18n';

/**
 * Estados possíveis da sessão nativa (P4.0-R1).
 *
 * Discriminado em vez de dois booleanos, porque o estado que faltava —
 * "não consegui validar" — não é representável por eles. Com
 * `isAuthenticated: false` mais `isLoading: false`, a única leitura possível é
 * "deslogado", e a tela mostra o formulário de login. Foi assim que
 * indisponibilidade transitória virou pedido de senha.
 *
 * `VALIDACAO_INDISPONIVEL` é fail-closed: o aplicativo continua fechado, o
 * token continua guardado, e o usuário recebe a ação de tentar de novo.
 */
export const ESTADOS_DE_SESSAO = Object.freeze({
  CARREGANDO: 'carregando',
  AUTENTICADA: 'autenticada',
  NAO_AUTENTICADA: 'nao_autenticada',
  VALIDACAO_INDISPONIVEL: 'validacao_indisponivel',
});

/**
 * Contrato do contexto de autenticação.
 *
 * Declarado de verdade, e não como `any` implícito, por um motivo concreto: o
 * `Layout` consome `logout` num `onClick`. Com o contexto sem tipo, esse
 * `onClick` vira `any` e a catraca de tipos registra uma impressão digital nova
 * — dívida nascendo em código novo, que é exatamente o que ela existe para
 * impedir. Declarar o contrato custa este bloco e mantém a verificação viva.
 *
 * @typedef {{id: string, login?: string, nome?: string}} UsuarioDaSessao
 * @typedef {{type: string, message: string}} ErroDeAutenticacao
 * @typedef {{
 *   user: UsuarioDaSessao|null,
 *   clienteId: string|null,
 *   sessionState: string,
 *   isAuthenticated: boolean,
 *   isLoadingAuth: boolean,
 *   isLoadingPublicSettings: boolean,
 *   sessionValidationError: string|null,
 *   sessaoOffline: boolean,
 *   authError: ErroDeAutenticacao|null,
 *   appPublicSettings: object|null,
 *   entrar: (credenciais: {login: string, senha: string, lembrar?: boolean}) => Promise<object>,
 *   logout: () => void,
 *   revalidarSessao: () => Promise<void>,
 *   recarregarConfiguracoes: () => Promise<void>,
 *   encerrarValidacaoEIrParaLogin: () => void,
 * }} ValorDoAuthContext
 */

/** @type {import('react').Context<ValorDoAuthContext|null>} */
const AuthContext = createContext(/** @type {ValorDoAuthContext|null} */ (null));

/**
 * Frase por razão. Texto do produto, não do provider — nada aqui vem de
 * `error.message`.
 */
const mensagemDaRazao = (/** @type {string} */ razao) => {
  if (razao === RAZOES_DE_SESSAO_DO_PRODUTO.AUTH_REQUIRED) return t('authentication.entreNaSuaConta', 'Entre na sua conta para continuar.');
  if (razao === RAZOES_DE_SESSAO_DO_PRODUTO.USER_NOT_REGISTERED) return t('authentication.contaSemAcesso', 'Esta conta não tem acesso a este sistema.');
  return t('authentication.naoAbriuOSistema', 'Não foi possível abrir o sistema.');
};

/** D-PROD-426: as primeiras novas tentativas de confirmar a sessão, contadas desde a abertura sem servidor (ms). */
export const TENTATIVAS_RAPIDAS_MS = Object.freeze([3_000, 8_000, 15_000, 30_000]);

/** D-PROD-692: o app aberto renova a sessão no máximo uma vez por dia, na volta da pessoa a ele. */
const RENOVAR_A_CADA_MS = 24 * 3600 * 1000;

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [clienteId, setClienteId] = useState(null);
  // A anotação é necessária: sem ela o `useState` infere o literal
  // `'carregando'` do valor inicial, e toda transição vira erro de tipo.
  const [sessionState, setSessionState] = useState(
    /** @type {'carregando'|'autenticada'|'nao_autenticada'|'validacao_indisponivel'} */ (
      ESTADOS_DE_SESSAO.CARREGANDO
    )
  );
  const [sessionValidationError, setSessionValidationError] = useState(null);
  // D-PROD-294: aberto sem confirmação do servidor (sem internet), com o último
  // contexto que ele confirmou. Revalida sozinho quando a rede volta.
  const [sessaoOffline, setSessaoOffline] = useState(false);
  const revalidandoRef = useRef(false);
  /** D-PROD-426: a confirmação em segundo plano já falhou desta vez (a volta do servidor é avisada às telas). */
  const semServidorRef = useRef(false);
  /** Quando este app pediu a última renovação da sessão (D-PROD-692). */
  const renovadaEmRef = useRef(Date.now());
  /** A revalidação em segundo plano, para a abertura com a sessão guardada chamá-la (é definida mais abaixo). */
  const revalidarRef = useRef(/** @type {(() => Promise<void>) | null} */ (null));
  /** D-PROD-567: o estado atual, para o aviso de sessão encerrada valer só com a sessão aberta. */
  const sessionStateRef = useRef(sessionState);
  sessionStateRef.current = sessionState;
  const [isLoadingPublicSettings, setIsLoadingPublicSettings] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [appPublicSettings, setAppPublicSettings] = useState(null); // Contains only { id, public_settings }

  /**
   * Configurações públicas do provider de dados.
   *
   * Continua sendo Base44 e continua podendo falhar por conta própria. A falha
   * **não** bloqueia mais o login nativo: são dois eixos independentes desde a
   * P4.0, e travar a entrada do usuário porque o provider de dados legado não
   * respondeu seria acoplar de volta o que a missão acabou de separar.
   */
  const carregarConfiguracoes = useCallback(async () => {
    setIsLoadingPublicSettings(true);
    const resultado = await carregarConfiguracoesPublicas();

    if (resultado.ok) {
      setAppPublicSettings(resultado.value);
      setAuthError(null);
    } else {
      setAuthError({
        type: resultado.reason,
        message: mensagemDaRazao(resultado.reason),
      });
    }

    setIsLoadingPublicSettings(false);
  }, []);

  /**
   * Restaura a sessão nativa de um reload.
   *
   * A presença do token não basta: `restaurarSessaoNativaAtual` confirma com o
   * servidor e descarta o token quando ele não vale mais. Sem essa confirmação,
   * um token expirado deixaria a aplicação inteira montar para só falhar na
   * primeira requisição real.
   */
  const restaurarSessao = useCallback(async () => {
    setSessionValidationError(null);

    // D-PROD-401: no app, a tela abre já com a sessão guardada no aparelho (a mesma que abre sem internet) e o
    // servidor confirma por trás: confirmou, segue e renova; recusou, volta ao login; sem resposta, tenta de novo.
    const guardada = isAppNativo() ? sessaoNativaGuardada() : null;
    if (guardada) {
      const login = guardada.login ?? '';
      const nome = guardada.nome ?? '';
      setUser({ id: guardada.usuario_id, login, email: login, nome, full_name: nome });
      setClienteId(guardada.cliente_id);
      setSessaoOffline(true);
      setSessionState(ESTADOS_DE_SESSAO.AUTENTICADA);
      marcarTempoDeAbertura('sessao-guardada');
      void revalidarRef.current?.();
      return;
    }

    setSessionState(ESTADOS_DE_SESSAO.CARREGANDO);

    try {
      const veredito = await restaurarSessaoNativaAtual();
      marcarTempoDeAbertura(veredito.offline === true ? 'sessao-sem-rede' : 'sessao');

      if (veredito.autenticado && veredito.contexto) {
        const login = veredito.contexto.login ?? '';
        const nome = veredito.contexto.nome ?? '';
        setUser({ id: veredito.contexto.usuario_id, login, email: login, nome, full_name: nome });
        setClienteId(veredito.contexto.cliente_id);
        setSessaoOffline(veredito.offline === true);
        setSessionState(ESTADOS_DE_SESSAO.AUTENTICADA);
        // Com o servidor respondendo, estende a sessão guardada (D-PROD-294).
        if (veredito.offline !== true) renovarSessaoNativaAtual();
        return;
      }

      // O servidor se pronunciou: a credencial não vale. A camada de sessão já
      // descartou o token.
      setUser(null);
      setClienteId(null);
      setSessaoOffline(false);
      setSessionState(ESTADOS_DE_SESSAO.NAO_AUTENTICADA);
    } catch (erro) {
      // Não conseguimos validar. O token continua guardado — pode estar
      // perfeitamente válido, ninguém perguntou ao servidor ainda.
      //
      // O aplicativo NÃO abre: sem confirmação não há sessão. E o login também
      // não aparece: pedir senha aqui seria culpar o usuário por uma falha de
      // infraestrutura, e ele ainda perderia a credencial que tem.
      setUser(null);
      setClienteId(null);
      setSessaoOffline(false);
      // `getApiErrorMessage` só devolve texto de `ApiError`, sempre do catálogo
      // público. Nada do servidor chega à tela.
      setSessionValidationError(
        sessaoGuardadaPassouDoPrazo()
          ? t("authentication.passouDoPrazoSemInternet", "Faz tempo que este aparelho não fala com o servidor. Conecte à internet para entrar. O que está em Aguardando envio continua guardado aqui.")
          : getApiErrorMessage(erro)
      );
      setSessionState(ESTADOS_DE_SESSAO.VALIDACAO_INDISPONIVEL);
    }
  }, []);

  /**
   * Sai da tela de indisponibilidade e abre o login (token descartado).
   * Útil quando a API voltou ou quando o usuário prefere entrar de novo.
   */
  const encerrarValidacaoEIrParaLogin = useCallback(() => {
    resetAppQueryCache();
    limparEmpresaSelecionadaSessao();
    clearNativeToken();
    setUser(null);
    setClienteId(null);
    setSessionValidationError(null);
    setSessionState(ESTADOS_DE_SESSAO.NAO_AUTENTICADA);
  }, []);

  useEffect(() => {
    carregarConfiguracoes();
    restaurarSessao();
  }, [carregarConfiguracoes, restaurarSessao]);

  /**
   * D-PROD-294: aberto sem internet, revalida em segundo plano — sem tela de
   * carregamento, para não tirar a pessoa do que está fazendo. Servidor
   * confirmou: sai do modo offline e renova. Servidor recusou: volta ao login.
   * Ainda sem resposta: continua como está e tenta de novo depois.
   */
  const revalidarEmSegundoPlano = useCallback(async () => {
    if (revalidandoRef.current) return;
    revalidandoRef.current = true;
    try {
      const veredito = await restaurarSessaoNativaAtual();
      marcarTempoDeAbertura(veredito.offline === true ? 'sessao-sem-rede' : 'sessao');
      if (veredito.autenticado && veredito.contexto) {
        if (veredito.offline === true) {
          semServidorRef.current = true;
          return;
        }
        // No app: se a pessoa saiu ou trocou de conta enquanto o servidor respondia, esta resposta não vale mais.
        if (isAppNativo()) {
          const agora = sessaoNativaGuardada();
          if (!agora || agora.usuario_id !== veredito.contexto.usuario_id) return;
        }
        const login = veredito.contexto.login ?? '';
        const nome = veredito.contexto.nome ?? '';
        setUser({ id: veredito.contexto.usuario_id, login, email: login, nome, full_name: nome });
        setClienteId(veredito.contexto.cliente_id);
        setSessaoOffline(false);
        renovarSessaoNativaAtual();
        // D-PROD-426: falhou antes e agora respondeu: as listas do mapa e a fila não esperam o aviso `online`.
        if (semServidorRef.current) {
          semServidorRef.current = false;
          avisarServidorDeVolta();
        }
        return;
      }
      // O servidor recusou a sessão (a camada de sessão já descartou o token; a fila de envio continua guardada).
      // Com a sessão ainda aberta na tela, o login explica o motivo (D-PROD-567); quem já saiu não vê aviso.
      if (sessionStateRef.current === ESTADOS_DE_SESSAO.AUTENTICADA) guardarAvisoDeSessaoEncerrada();
      resetAppQueryCache();
      setUser(null);
      setClienteId(null);
      setSessaoOffline(false);
      setSessionState(ESTADOS_DE_SESSAO.NAO_AUTENTICADA);
    } catch {
      // Ainda sem servidor: fica com os dados salvos.
      semServidorRef.current = true;
    } finally {
      revalidandoRef.current = false;
    }
  }, []);

  revalidarRef.current = revalidarEmSegundoPlano;

  useEffect(() => {
    if (!sessaoOffline || typeof window === 'undefined') return undefined;
    const aoVoltarARede = () => {
      revalidarEmSegundoPlano();
    };
    window.addEventListener('online', aoVoltarARede);
    // D-PROD-426: logo depois de abrir sem servidor, tenta de novo em poucos segundos (antes só no aviso `online` ou
    // a cada minuto); depois segue de minuto em minuto.
    const tentativas = TENTATIVAS_RAPIDAS_MS.map((ms) => window.setTimeout(aoVoltarARede, ms));
    const intervalo = window.setInterval(aoVoltarARede, 60_000);
    return () => {
      window.removeEventListener('online', aoVoltarARede);
      tentativas.forEach((t) => window.clearTimeout(t));
      window.clearInterval(intervalo);
    };
  }, [sessaoOffline, revalidarEmSegundoPlano]);

  /**
   * D-PROD-692: o app que ficou aberto também respeita o prazo sem falar com o servidor. Conferido só quando a pessoa
   * volta para ele, nunca no meio de um lançamento: acabou, pergunta ao servidor; sem resposta, a tela pede internet e a
   * fila de envio continua guardada. No prazo, o app aproveita a volta para renovar a sessão.
   */
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const aoVoltarParaOApp = () => {
      if (document.visibilityState !== 'visible' || sessionStateRef.current !== ESTADOS_DE_SESSAO.AUTENTICADA) return;
      if (sessaoGuardadaPassouDoPrazo()) {
        void restaurarSessao();
        return;
      }
      if (!isAppNativo() || Date.now() - renovadaEmRef.current < RENOVAR_A_CADA_MS) return;
      renovadaEmRef.current = Date.now();
      void renovarSessaoNativaAtual();
    };
    document.addEventListener('visibilitychange', aoVoltarParaOApp);
    return () => document.removeEventListener('visibilitychange', aoVoltarParaOApp);
  }, [restaurarSessao]);

  /**
   * Entra com credenciais nativas.
   *
   * Repassa o erro em vez de engoli-lo: quem chama é o formulário, e é ele que
   * sabe transformar `ApiError` em texto na tela.
   *
   * @param {{login: string, senha: string, lembrar?: boolean}} credenciais
   */
  const entrar = useCallback(async (credenciais) => {
    // No app Android/iOS a sessão fica no aparelho até a pessoa sair (D-PROD-294).
    const resultado = await entrarComSessaoNativa(isAppNativo() ? { ...credenciais, lembrar: true } : credenciais);
    // S04-P2: senha temporária. Não há sessão: nada de usuário, tenant, cache
    // ou estado autenticado — o formulário abre a troca obrigatória.
    if (resultado?.trocaSenhaObrigatoria === true) return resultado;
    const sessao = /** @type {{usuario: any, clienteId: string}} */ (resultado);
    const login = sessao.usuario?.login ?? '';
    setUser({
      ...sessao.usuario,
      email: login || sessao.usuario?.email,
      full_name: sessao.usuario?.nome ?? '',
    });
    resetAppQueryCache();
    setClienteId(sessao.clienteId);
    setSessaoOffline(false);
    setSessionState(ESTADOS_DE_SESSAO.AUTENTICADA);
    setSessionValidationError(null);
    setAuthError(null);
    return sessao;
  }, []);

  // D-PROD-710: o idioma e a apresentação são da pessoa. Ao sair nada muda: a tela de login segue no idioma dela.
  useEffect(() => {
    usarPessoaRegional(chaveDaPessoa(clienteId, user?.id));
  }, [clienteId, user?.id]);

  /**
   * Encerra a sessão.
   *
   * Sem redirecionamento e sem ida ao servidor: o JWT é stateless, e o destino
   * depois do logout é a própria tela de login nativa, que aparece sozinha
   * quando `isAuthenticated` cai.
   */
  const logout = useCallback(() => {
    // Na hora, e não pelo relógio de 60 s do aviso de tarefa: o DadosOffline já pode ter sido desmontado, e o app pode
    // fechar antes. Sem a sessão, o Android esquece o token e o aviso de envio para de mostrar o número antigo.
    // Carregados sob demanda: importar estes módulos aqui puxaria a fila de envio para dentro do AuthContext e mudaria
    // a ordem de carga dos serviços. Nunca bloqueia nem quebra o logout (web e iPhone: nada acontece).
    void import('@/lib/app/avisoDeTarefas').then((m) => m.desligarAvisosDeTarefa()).catch(() => undefined);
    void import('@/lib/app/avisoDeEnvio').then((m) => m.zerarPendentesDoAvisoDeEnvio()).catch(() => undefined);
    sairDaSessaoNativa();
    resetAppQueryCache();
    limparEmpresaSelecionadaSessao();
    setUser(null);
    setClienteId(null);
    setSessaoOffline(false);
    setSessionValidationError(null);
    setSessionState(ESTADOS_DE_SESSAO.NAO_AUTENTICADA);
  }, []);

  /**
   * D-PROD-567: uma chamada comum voltou com a sessão recusada pelo servidor (`nativeHttpClient`). Sai neste aparelho
   * (só o local: a fila de envio continua guardada para subir no próximo login) e o login mostra "Sua sessão terminou.
   * Entre de novo.". Só com a sessão aberta: vários 401 juntos saem uma vez.
   */
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const aoEncerrar = () => {
      if (sessionStateRef.current !== ESTADOS_DE_SESSAO.AUTENTICADA) return;
      sessionStateRef.current = ESTADOS_DE_SESSAO.NAO_AUTENTICADA;
      guardarAvisoDeSessaoEncerrada();
      logout();
    };
    window.addEventListener(EVENTO_SESSAO_ENCERRADA, aoEncerrar);
    return () => window.removeEventListener(EVENTO_SESSAO_ENCERRADA, aoEncerrar);
  }, [logout]);

  return (
    <AuthContext.Provider
      value={{
        user,
        clienteId,
        sessionState,
        // Derivados do estado, nunca guardados em paralelo: dois booleanos
        // independentes foi como o quarto estado deixou de ser representável.
        isAuthenticated: sessionState === ESTADOS_DE_SESSAO.AUTENTICADA,
        isLoadingAuth: sessionState === ESTADOS_DE_SESSAO.CARREGANDO,
        isLoadingPublicSettings,
        sessionValidationError,
        sessaoOffline,
        authError,
        appPublicSettings,
        entrar,
        logout,
        // Repete a validação com o MESMO token guardado. Nunca chama
        // `/auth/login` e nunca pede senha: a credencial já existe, o que
        // faltava era o servidor responder.
        revalidarSessao: restaurarSessao,
        encerrarValidacaoEIrParaLogin,
        recarregarConfiguracoes: carregarConfiguracoes,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

/**
 * Contexto de autenticação, garantidamente presente.
 *
 * @returns {ValorDoAuthContext}
 */
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
