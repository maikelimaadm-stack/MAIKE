/**
 * Sessão nativa MAIKE (P4.0, D-PROD-24).
 *
 * Fala com o backend criado na P3: `POST /auth/login` e `GET /auth/contexto`.
 * É a fronteira onde o token nasce, é guardado e é descartado — nenhuma tela,
 * hook ou service manipula o JWT.
 *
 * ─── O contrato de login, e o campo que ele NÃO tem ────────────────────────
 *
 * O corpo é exatamente `{login, senha}` (D-PROD-33). `cliente_id` é o que o
 * backend **devolve** depois de autenticar — nunca entra no formulário.
 *
 * Essa inversão é a regra de tenancy inteira em uma linha: se o cliente HTTP
 * pudesse enviar `cliente_id`, o tenant viria do payload, e a P3 gastou um gate
 * (`P3-TEN-SOURCE`) e cinco provas negativas para garantir que não vem. O
 * backend recusa `cliente_id` no corpo com 400 — `additionalProperties: false`
 * mais `removeAdditional: false` —, mas não é por isso que não mandamos: não
 * mandamos porque não é nosso.
 *
 * ─── Logout ────────────────────────────────────────────────────────────────
 *
 * Não existe chamada ao servidor. O JWT da P3 é **stateless**: assinado, com
 * expiração, sem registro de sessão. Não há o que invalidar do lado de lá —
 * descartar o token no navegador é o logout completo que esta arquitetura
 * permite. Revogação de verdade exige lista de invalidação ou refresh token
 * com rotação, e isso é da fase de segurança (P8), não desta fatia.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { ApiError, API_ERROR_CODES, isApiError, hasApiErrorCode } from '../_core/ApiError.js';
import {
  hasNativeToken,
  setNativeToken,
  clearNativeToken,
  descartarTokenRecusado,
  tokenLembrado,
  validadeLocalDoToken,
  geracaoDoToken,
} from '@/lib/auth/nativeTokenStorage';
import { setOfflineTenant, clearOfflineTenant, getOfflineTenant } from '@/lib/offline/offlineTenant';
import { lembrarSessaoOffline, lerSessaoOffline, esquecerSessaoOffline } from '@/lib/auth/sessaoOfflineLocal';

const RESOURCE = 'SessaoNativa';
const ctx = (operation) => ({ operation, resource: RESOURCE });

const texto = (valor) => (typeof valor === 'string' && valor.trim() ? valor.trim() : '');
/**
 * Type guard, não só predicado booleano.
 *
 * O transporte devolve `unknown` de propósito. Sem o predicado declarado, as
 * checagens abaixo continuariam corretas em runtime mas o compilador seguiria
 * vendo `unknown`, e ler qualquer campo exigiria um `any` — que é trocar
 * verificação por silêncio.
 *
 * @param {unknown} valor
 * @returns {valor is Record<string, unknown>}
 */
const ehObjeto = (valor) => Boolean(valor) && typeof valor === 'object' && !Array.isArray(valor);

/**
 * @typedef {{token: string, usuario: {id: string, login?: string, nome?: string}, cliente_id: string}} RespostaDeLogin
 * @typedef {{cliente_id: string, usuario_id: string, login: string, nome?: string, administrador_fazenda?: boolean, request_id?: string}} ContextoDeSessao
 */

/**
 * A resposta de login precisa trazer token, usuário e tenant.
 *
 * Validada em vez de assumida: resposta 200 com corpo diferente do contrato
 * — proxy que reescreve, backend de outra versão, HTML de erro com status 200 —
 * deixaria a sessão "autenticada" sem token utilizável.
 *
 * Declarada como **type guard**: o transporte devolve `unknown` de propósito, e
 * esta é a função que decide que o corpo cumpre o contrato. Sem o predicado, o
 * conhecimento existiria em runtime e não no tipo, e cada leitura de campo
 * adiante precisaria de um `any` para compilar — trocando verificação por
 * silêncio.
 *
 * @param {unknown} corpo
 * @returns {corpo is RespostaDeLogin}
 */
const respostaDeLoginValida = (corpo) =>
  ehObjeto(corpo) &&
  texto(corpo.token) !== '' &&
  ehObjeto(corpo.usuario) &&
  texto(corpo.usuario.id) !== '' &&
  texto(corpo.cliente_id) !== '';

/**
 * O contexto precisa identificar tenant e usuário.
 *
 * @param {unknown} corpo
 * @returns {corpo is ContextoDeSessao}
 */
const contextoValido = (corpo) =>
  ehObjeto(corpo) && texto(corpo.cliente_id) !== '' && texto(corpo.usuario_id) !== '';

/**
 * Descarte da sessão local: token **e** dono da fila offline, sempre juntos.
 *
 * Existe para que os dois não possam divergir. Se o token saísse sozinho, o
 * marcador de dono ficaria apontando para um cliente sem sessão; se o marcador
 * saísse sozinho, a fila daquele cliente viraria órfã — que é exatamente o
 * estado que abriu o defeito de replay cruzado da P4.1-R1.
 */
const descartarSessaoLocal = () => {
  esquecerConfirmacaoDoContexto();
  clearNativeToken();
  clearOfflineTenant();
  esquecerSessaoOffline();
};

/**
 * Autentica e ativa a sessão.
 *
 * Sequência deliberada: autentica, guarda o token, e só considera a sessão
 * válida depois de `/auth/contexto` responder. Confiar no 200 do login e pular
 * a confirmação deixaria passar um token que o próprio backend não aceita
 * — relógio fora de hora, segredo trocado entre instâncias, TTL zerado.
 *
 * Falha em qualquer ponto limpa o token: sessão pela metade é pior que sessão
 * ausente, porque a tela acha que está dentro.
 *
 * S04-P2: com a senha temporária do primeiro acesso devolve
 * `{trocaSenhaObrigatoria: true}` e NÃO abre sessão.
 *
 * @param {{login: string, senha: string, lembrar?: boolean}} credenciais
 * @returns {Promise<{usuario: object, clienteId: string, trocaSenhaObrigatoria?: undefined} | {trocaSenhaObrigatoria: true, usuario?: undefined, clienteId?: undefined}>}
 */
export const login = async (credenciais) => {
  const usuarioLogin = texto(credenciais?.login);
  const senha = typeof credenciais?.senha === 'string' ? credenciais.senha : '';
  // "Manter conectado" (D-PROD-136): sessão mais longa e guardada no aparelho.
  const lembrar = credenciais?.lembrar === true;

  if (!usuarioLogin || !senha) {
    throw new ApiError(API_ERROR_CODES.INVALID_ARGUMENT, {
      ...ctx('login'),
      details: { campos: ['login', 'senha'] },
    });
  }

  // Login, senha e o opt-in de lembrar. Nunca `cliente`, `cliente_id` nem `usuario_id`.
  const corpo = await nativeRequest(
    '/auth/login',
    { method: 'POST', body: { login: usuarioLogin, senha, lembrar } },
    ctx('login')
  );

  // S04-P2: senha temporária do primeiro acesso. NÃO é sessão: nada vai para o
  // armazenamento, o token/fila offline existentes ficam como estão, e o token
  // restrito só vive nesta memória até a troca (ou até a aba fechar).
  if (respostaDeTrocaObrigatoria(corpo)) {
    guardarEtapaDeTroca(corpo.token_troca_senha, corpo.expira_em_segundos);
    return { trocaSenhaObrigatoria: true };
  }

  if (!respostaDeLoginValida(corpo)) {
    descartarSessaoLocal();
    throw new ApiError(API_ERROR_CODES.OPERATION_FAILED, ctx('login'));
  }

  setNativeToken(corpo.token, { lembrar });

  try {
    await obterContexto({ reaproveitar: false });
  } catch (erro) {
    descartarSessaoLocal();
    throw isApiError(erro) ? erro : new ApiError(API_ERROR_CODES.OPERATION_FAILED, ctx('login'));
  }

  return {
    usuario: {
      id: corpo.usuario.id,
      login: texto(corpo.usuario.login),
      nome: texto(corpo.usuario.nome),
    },
    clienteId: corpo.cliente_id,
  };
};

/**
 * Sandbox de preview (Base44): pede ao backend uma sessão já pronta — ele
 * autentica a conta de bootstrap e devolve o JWT, sem credencial nenhuma
 * saindo do servidor. A rota só existe com BASE44_PREVIEW_MODE=1; fora do
 * sandbox o backend responde erro e o login normal continua na tela.
 *
 * @returns {Promise<{usuario: {id: string, login: string, nome: string}, clienteId: string}>}
 */
export const loginDePreview = async () => {
  const corpo = await nativeRequest('/auth/preview', { method: 'POST', body: {} }, ctx('loginDePreview'));

  if (!respostaDeLoginValida(corpo)) {
    descartarSessaoLocal();
    throw new ApiError(API_ERROR_CODES.OPERATION_FAILED, ctx('loginDePreview'));
  }

  setNativeToken(corpo.token, { lembrar: false });

  try {
    await obterContexto({ reaproveitar: false });
  } catch (erro) {
    descartarSessaoLocal();
    throw isApiError(erro) ? erro : new ApiError(API_ERROR_CODES.OPERATION_FAILED, ctx('loginDePreview'));
  }

  return {
    usuario: {
      id: corpo.usuario.id,
      login: texto(corpo.usuario.login),
      nome: texto(corpo.usuario.nome),
    },
    clienteId: corpo.cliente_id,
  };
};

/**
 * ─── Troca obrigatória de senha no primeiro acesso (S04-P2, D-PROD-144) ────
 *
 * A resposta do login com a senha temporária traz só `token_troca_senha`: um
 * token de chave e escopo próprios que nenhuma API da fazenda aceita. Ele fica
 * SÓ nesta variável de módulo — nunca em `sessionStorage`/`localStorage`, URL,
 * cache de consultas ou estado de tela — e sai na conclusão, na expiração, em
 * qualquer resposta definitiva do servidor e num resultado incerto.
 */
let etapaDeTroca = /** @type {null | {token: string, expiraEm: number}} */ (null);

/**
 * @param {unknown} corpo
 * @returns {corpo is {troca_senha_obrigatoria: true, token_troca_senha: string, expira_em_segundos?: number}}
 */
const respostaDeTrocaObrigatoria = (corpo) =>
  ehObjeto(corpo) && corpo.troca_senha_obrigatoria === true && texto(corpo.token_troca_senha) !== '';

const guardarEtapaDeTroca = (token, expiraEmSegundos) => {
  const segundos = Number.isFinite(expiraEmSegundos) && expiraEmSegundos > 0 ? Math.min(expiraEmSegundos, 600) : 600;
  etapaDeTroca = { token, expiraEm: Date.now() + segundos * 1000 };
};

/** Há uma troca obrigatória em andamento (e ainda válida) nesta aba? */
export const temTrocaSenhaPendente = () => Boolean(etapaDeTroca && etapaDeTroca.expiraEm > Date.now());

/** Abandona a etapa (voltar ao login). Idempotente. */
export const descartarTrocaSenhaPendente = () => {
  etapaDeTroca = null;
};

/**
 * Conclui a troca obrigatória. Nunca cria sessão: no sucesso, a pessoa entra de
 * novo com a senha nova. UMA tentativa por chamada — sem repetição automática.
 *
 * Saídas:
 *  - sucesso → etapa descartada;
 *  - 403 senha temporária errada / 400 validação → etapa mantida (pode corrigir);
 *  - 401 (expirou, conta suspensa/inativa), 409 (já trocada) → etapa descartada;
 *  - rede/timeout/5xx → etapa descartada e o erro sobe: resultado INCERTO
 *    (o servidor pode ter gravado). Quem chama não repete.
 *
 * @param {{senhaAtual: string, novaSenha: string}} dados
 * @returns {Promise<{senhaAlterada: true}>}
 */
export const concluirTrocaSenhaInicial = async ({ senhaAtual, novaSenha }) => {
  if (!temTrocaSenhaPendente()) {
    etapaDeTroca = null;
    throw new ApiError(API_ERROR_CODES.TENANT_CONTEXT_REQUIRED, ctx('concluirTrocaSenhaInicial'));
  }
  const token = /** @type {{token: string}} */ (etapaDeTroca).token;
  try {
    await nativeRequest(
      '/auth/troca-senha-inicial',
      { method: 'POST', body: { senha_atual: senhaAtual, nova_senha: novaSenha }, tokenDeEtapa: token },
      ctx('concluirTrocaSenhaInicial')
    );
  } catch (erro) {
    const corrigivel =
      hasApiErrorCode(erro, API_ERROR_CODES.USUARIO_SENHA_ATUAL_INVALIDA) || hasApiErrorCode(erro, API_ERROR_CODES.INVALID_ARGUMENT);
    if (!corrigivel) etapaDeTroca = null;
    throw erro;
  }
  etapaDeTroca = null;
  return { senhaAlterada: true };
};

/**
 * Contexto derivado do token, direto do backend.
 *
 * É a prova viva de que o tenant vem da sessão: a resposta não depende de nada
 * que o navegador tenha enviado além do `Authorization`.
 *
 * @returns {Promise<ContextoDeSessao>}
 */
/**
 * D-PROD-426 — a última confirmação do servidor, reaproveitada por poucos segundos: na abertura, a sessão, o menu e o
 * Mapa Geral pediam `/auth/contexto` três vezes seguidas. Só vale para o MESMO token (saiu, entrou outra conta ou o
 * token foi renovado: pergunta de novo) e só guarda confirmação, nunca falha. O token é reconhecido pela geração dele
 * (`geracaoDoToken`, que muda a cada token gravado ou apagado): só o cliente HTTP lê o token (P4-NATIVE-HTTP-BOUNDARY).
 * @type {{ geracao: number, em: number, corpo: any } | null}
 */
let ultimaConfirmacao = null;
const CONFIRMACAO_VALE_MS = 15_000;

/** Esquece a confirmação reaproveitável (saída da conta; testes). */
export const esquecerConfirmacaoDoContexto = () => {
  ultimaConfirmacao = null;
};

/**
 * @param {boolean} reaproveitar `false` (a confirmação da sessão): pergunta sempre ao servidor e guarda a resposta
 * @returns {Promise<any>}
 */
const pedirContexto = async (reaproveitar) => {
  const temToken = hasNativeToken();
  const geracao = geracaoDoToken();
  const agora = Date.now();
  if (
    reaproveitar &&
    temToken &&
    ultimaConfirmacao &&
    ultimaConfirmacao.geracao === geracao &&
    agora - ultimaConfirmacao.em < CONFIRMACAO_VALE_MS
  ) {
    return structuredClone(ultimaConfirmacao.corpo);
  }
  const corpo = await nativeRequest('/auth/contexto', { autenticado: true }, ctx('obterContexto'));
  if (temToken && contextoValido(corpo) && hasNativeToken() && geracaoDoToken() === geracao) {
    ultimaConfirmacao = { geracao, em: Date.now(), corpo: structuredClone(corpo) };
  }
  return corpo;
};

/**
 * @param {{ reaproveitar?: boolean }} [opcoes] `reaproveitar: false` — a confirmação da sessão (`restaurarSessao`)
 *   sempre pergunta ao servidor; quem só quer saber quem está logado (o usuário do menu, das telas) reaproveita.
 */
export const obterContexto = async ({ reaproveitar = true } = {}) => {
  const corpo = await pedirContexto(reaproveitar);
  if (!contextoValido(corpo)) {
    throw new ApiError(API_ERROR_CODES.OPERATION_FAILED, ctx('obterContexto'));
  }

  // O dono do armazenamento offline é marcado aqui, e só aqui, porque este é o
  // único ponto em que o `cliente_id` vem **do servidor**, derivado do token
  // (P4.1-R1, D-PROD-25). Marcá-lo a partir da resposta do login seria usar um
  // campo que o corpo carrega por conveniência; marcá-lo a partir de algo que o
  // navegador escolheu seria a R11 pelo avesso.
  setOfflineTenant(corpo.cliente_id);
  // D-PROD-294: só a sessão guardada no aparelho abre sem internet.
  if (tokenLembrado()) lembrarSessaoOffline(corpo);
  else esquecerSessaoOffline();

  return corpo;
};

/**
 * Usuário atual no formato legado consumido pelo `Layout` e pelas telas de
 * permissão — derivado **só** do JWT nativo (D-PROD-44).
 *
 * O identificador de permissão legado (`email`) recebe o `login` nativo para
 * compatibilidade com telas que ainda leem `email`.
 *
 * @returns {Promise<object|null>}
 */
export const obterUsuarioAtualLegado = async () => {
  if (!hasNativeToken()) return null;
  const contexto = await obterContexto();
  const login = texto(contexto.login);
  const nome = texto(contexto.nome);
  return {
    id: contexto.usuario_id,
    login,
    email: login,
    // Nome de exibição (topo, folha da conta, Minha conta), relido do servidor.
    nome,
    full_name: nome,
    // Tenant da sessão, vindo do servidor (`/auth/contexto`): separa o cache
    // local de permissões por fazenda + conta (R2, PR #199).
    cliente_id: texto(contexto.cliente_id) || null,
    // Papel da conta na fazenda, relido do banco pelo servidor (D-PROD-77).
    // Decide só o menu; cada ação administrativa é reautorizada no backend.
    administrador_fazenda: contexto.administrador_fazenda === true,
  };
};

/**
 * Restaura a sessão de um reload, **validando** contra o servidor.
 *
 * A presença do token no `sessionStorage` não é evidência de sessão válida: ele
 * pode estar expirado, ter sido assinado por um segredo antigo ou pertencer a
 * outro ambiente. Quem decide é o backend.
 *
 * ─── Falha de autenticação ≠ falha de disponibilidade (P4.0-R1) ────────────
 *
 * A primeira versão desta função limpava o token para **qualquer** erro, e eu
 * havia escrito um comentário justificando isso — o que tornou a decisão errada
 * ainda mais difícil de enxergar, porque parecia deliberada.
 *
 * O defeito: rede caída, timeout, CORS recusado e 500 do servidor viravam
 * `{autenticado: false}`, indistinguível de "sua credencial foi recusada". Na
 * prática, um backend fora do ar por trinta segundos destruía a sessão de quem
 * estava trabalhando e exigia senha de novo — punindo o usuário por uma falha
 * de infraestrutura, e apagando a única credencial que ele tinha.
 *
 * As duas classes agora têm saídas diferentes:
 *
 *   TENANT_CONTEXT_REQUIRED → o servidor **decidiu**: a credencial não vale.
 *                             Limpa o token e devolve veredito.
 *
 *   qualquer outra falha    → o servidor **não respondeu** nada sobre a
 *                             credencial. Preserva o token e **lança**, para
 *                             que a camada de cima distinga "não consegui
 *                             validar" de "validei e foi recusada".
 *
 * Devolver `{autenticado: false}` na segunda classe seria continuar mentindo,
 * só que sem apagar o token — o chamador ainda leria como logout.
 *
 * Isto **não** é confiar no token guardado: a sessão só é considerada válida
 * com confirmação do servidor. O aplicativo continua fechado enquanto não
 * houver resposta. É fail-closed sem destruir a credencial.
 *
 * D-PROD-401: no app, com sessão guardada utilizável (`sessaoGuardadaUtilizavel`), a tela abre antes desta resposta
 * e esta função roda por trás; a recusa do servidor continua levando ao login.
 *
 * @returns {Promise<{autenticado: boolean, contexto: ContextoDeSessao|null, offline?: boolean}>}
 * @throws {ApiError} quando a validade não pôde ser determinada
 */
export const restaurarSessao = async () => {
  if (!hasNativeToken()) return { autenticado: false, contexto: null };

  try {
    return { autenticado: true, contexto: await obterContexto({ reaproveitar: false }) };
  } catch (erro) {
    // O único caso em que o servidor se pronunciou sobre a credencial. Deixar
    // um token recusado guardado só produz um 401 por requisição até alguém
    // perceber.
    if (hasApiErrorCode(erro, API_ERROR_CODES.TENANT_CONTEXT_REQUIRED)) {
      // Só o token recusado sai. Se sobrou outro (ex.: aba velha com sessão
      // vencida e uma sessão "Manter conectado" válida), tenta com ele.
      if (descartarTokenRecusado()) return restaurarSessao();
      descartarSessaoLocal();
      return { autenticado: false, contexto: null };
    }

    // D-PROD-294: sessão guardada com "Manter conectado" (sempre, no app) abre
    // sem internet com o último contexto que o SERVIDOR confirmou, desde que o
    // token ainda não tenha vencido pelo relógio do aparelho. É só leitura dos
    // dados salvos: toda gravação continua passando pelo servidor, que recusa
    // o que o token não permitir. Quando a rede volta, a tela revalida.
    const offline = sessaoOfflineUtilizavel();
    if (offline) return { autenticado: true, contexto: offline, offline: true };

    // Indisponibilidade: o token continua onde está. Ele pode estar
    // perfeitamente válido — ninguém perguntou ao servidor ainda.
    throw isApiError(erro) ? erro : new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, ctx('restaurarSessao'));
  }
};

/**
 * Contexto para abrir sem internet, ou `null` (D-PROD-294). Exige as três
 * coisas: token guardado no aparelho, ainda no prazo pelo relógio local, e o
 * último contexto confirmado ser do mesmo tenant dono do armazenamento offline.
 *
 * @returns {ContextoDeSessao|null}
 */
const sessaoOfflineUtilizavel = () => {
  if (!tokenLembrado()) return null;
  const validade = validadeLocalDoToken();
  if (validade === null || validade <= Date.now()) return null;
  const salvo = lerSessaoOffline();
  if (!salvo || salvo.cliente_id !== getOfflineTenant()) return null;
  return salvo;
};

/**
 * A sessão guardada no aparelho que dá para usar JÁ, antes de o servidor responder (D-PROD-401): as mesmas três
 * condições da abertura sem internet (token guardado, no prazo pelo relógio do aparelho, último contexto confirmado
 * pelo servidor e do mesmo tenant). Quem abre com ela confirma com o servidor logo em seguida (`restaurarSessao`).
 *
 * @returns {ContextoDeSessao|null}
 */
export const sessaoGuardadaUtilizavel = () => (hasNativeToken() ? sessaoOfflineUtilizavel() : null);

/**
 * Renova a sessão guardada no aparelho (D-PROD-294): troca o token por um novo
 * de validade longa, para o app ficar conectado até a pessoa sair. Só roda com
 * "Manter conectado"; sessão de aba não é estendida.
 *
 * Nunca derruba a sessão: falha de rede deixa o token como está, e recusa do
 * servidor é tratada pela validação normal (`restaurarSessao`).
 *
 * @returns {Promise<boolean>} se o token foi trocado
 */
export const renovar = async () => {
  if (!tokenLembrado()) return false;
  // A sessão que pediu a renovação: se ela sair (logout) ou mudar (outra conta)
  // antes da resposta, a resposta é descartada.
  const geracaoDoPedido = geracaoDoToken();
  try {
    const corpo = await nativeRequest('/auth/renovar', { method: 'POST', body: { lembrar: true }, autenticado: true }, ctx('renovar'));
    if (!ehObjeto(corpo) || texto(corpo.token) === '') return false;
    if (geracaoDoToken() !== geracaoDoPedido || !tokenLembrado()) return false;
    setNativeToken(corpo.token, { lembrar: true });
    return true;
  } catch {
    return false;
  }
};

/**
 * D-PROD-534 — grava o token novo DESTE aparelho, que o servidor devolve depois
 * de encerrar as outras sessões da conta. Mantém o "Manter conectado" que já
 * valia. Se a sessão local mudou no meio (saiu, entrou outra conta), descarta.
 * @param {unknown} corpo
 * @param {boolean} lembrar
 * @param {number} geracaoDoPedido
 * @returns {boolean} se o token foi trocado
 */
const gravarTokenDesteAparelho = (corpo, lembrar, geracaoDoPedido) => {
  if (!ehObjeto(corpo) || texto(corpo.token) === '') return false;
  if (geracaoDoToken() !== geracaoDoPedido) return false;
  setNativeToken(/** @type {string} */ (corpo.token), { lembrar });
  return true;
};

/**
 * D-PROD-534 — Minha conta: troca a própria senha (a atual é conferida no
 * servidor). As outras sessões da conta caem; esta continua com um token novo.
 * `tokenTrocado: false` quer dizer que esta sessão também precisa entrar de novo.
 * Erros sobem como vieram (quem chama decide a mensagem).
 *
 * @param {{senhaAtual: string, novaSenha: string, confirmacao: string}} dados
 * @returns {Promise<{tokenTrocado: boolean}>}
 */
export const alterarSenha = async ({ senhaAtual, novaSenha, confirmacao }) => {
  const lembrar = tokenLembrado();
  const geracao = geracaoDoToken();
  const corpo = await nativeRequest(
    '/auth/alterar-senha',
    { method: 'POST', body: { senha_atual: senhaAtual, nova_senha: novaSenha, confirmacao_senha: confirmacao, lembrar }, autenticado: true },
    ctx('alterarSenha')
  );
  return { tokenTrocado: gravarTokenDesteAparelho(corpo, lembrar, geracao) };
};

/**
 * D-PROD-534 — Minha conta: encerra as sessões dos outros aparelhos; esta
 * continua com um token novo.
 * @returns {Promise<{tokenTrocado: boolean}>}
 */
export const sairDosOutrosAparelhos = async () => {
  const lembrar = tokenLembrado();
  const geracao = geracaoDoToken();
  const corpo = await nativeRequest('/auth/sair-outros-aparelhos', { method: 'POST', body: { lembrar }, autenticado: true }, ctx('sairDosOutrosAparelhos'));
  return { tokenTrocado: gravarTokenDesteAparelho(corpo, lembrar, geracao) };
};

/**
 * Encerra a sessão local.
 *
 * Sem ida ao servidor, pelo motivo explicado no cabeçalho. Síncrono de
 * propósito: não há nada para esperar, e uma promessa aqui sugeriria que existe.
 */
export const logout = () => {
  descartarSessaoLocal();
};

/**
 * Existe token guardado? Não afirma que ele é válido — só que existe.
 *
 * Presença, nunca valor. Esta API decide **se** vale perguntar ao servidor; ela
 * não monta requisição, e por isso não tem motivo para ver o token. Quem lê o
 * valor é só o cliente HTTP, e `gate:native-api` verifica isso
 * (`P4-NATIVE-HTTP-BOUNDARY`).
 */
export const temSessaoLocal = () => hasNativeToken();
