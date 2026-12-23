/**
 * Service de sessão (P1.2 · ampliado em P1.4).
 *
 * A política de fallback offline vive aqui, não na API: `MapaGeral`,
 * `DetalhesLote` e o `Layout` chamavam o `auth.me()` do SDK direto e gravavam
 * `offline_current_user` no `localStorage`. O comportamento observável é o
 * mesmo; o que muda é quem conhece o quê.
 *
 * Desde a **P4.0** este service tem duas metades. A autenticação do aplicativo
 * é nativa — `entrarComSessaoNativa`, `restaurarSessaoNativaAtual` e
 * `sairDaSessaoNativa`, mais abaixo. O que sobrou do provider Base44 aqui é
 * leitura de usuário, permissões e configurações públicas: dados de cadastros
 * que ainda não migraram, não sessão.
 *
 * O logout da Base44 saiu junto com `redirectToLogin`: quem encerra a sessão do
 * aplicativo é `sairDaSessaoNativa`, e manter os dois lados daria a impressão
 * de que existe escolha entre eles.
 */

import {
  getCurrentUser as getCurrentUserApi,
  listUsuarios,
  listPermissoes,
  updateUsuario,
  createPermissao,
  updatePermissao,
  deletePermissao,
  getAppPublicSettings,
  verificarSessao,
  getCapacidadesDeSessao,
  RAZOES_DE_SESSAO,
  loginNativo,
  restaurarSessaoNativa,
  sessaoNativaGuardadaUtilizavel,
  sessaoNativaGuardadaVencida,
  renovarSessaoNativa,
  concluirTrocaSenhaInicialNativa,
  descartarTrocaSenhaPendenteNativa,
  alterarSenhaNativa,
  sairDosOutrosAparelhosNativo,
  logoutNativo,
} from '@/apis/session';
import { ApiError, API_ERROR_CODES } from '@/apis/_core/ApiError';
import { normalizePermissionRecord } from '@/lib/permissions';
import { getOfflineTenant } from '@/lib/offline/offlineTenant';
import { esquecerCacheDoTenant } from '@/services/mapaCacheService';
import { esquecerRespostasDoTenant } from '@/lib/offline/respostasOffline';

const OFFLINE_USER_KEY = 'offline_current_user';

const estaOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

const lerUsuarioLocal = () => {
  try {
    const bruto = localStorage.getItem(OFFLINE_USER_KEY);
    return bruto ? JSON.parse(bruto) : null;
  } catch {
    return null;
  }
};

const gravarUsuarioLocal = (usuario) => {
  try {
    localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(usuario));
  } catch {
    // Armazenamento indisponível não pode derrubar a sessão.
  }
};

/**
 * Usuário atual, com o mesmo fallback offline de antes.
 *
 * Online: lê do provider e persiste para uso offline.
 * Offline ou falha: devolve o último usuário conhecido, ou `null`.
 *
 * @returns {Promise<object|null>}
 */
export const getCurrentUser = async () => {
  if (estaOnline()) {
    try {
      const usuario = await getCurrentUserApi();
      if (usuario) gravarUsuarioLocal(usuario);
      return usuario ?? null;
    } catch {
      // Sem rede útil: cai no último usuário conhecido, como antes.
      return lerUsuarioLocal();
    }
  }
  return lerUsuarioLocal();
};

/** Último usuário conhecido, sem tocar no provider. */
export const getCachedUser = () => lerUsuarioLocal();

/**
 * Verifica a autenticação **sem** fallback offline.
 *
 * `getCurrentUser` existe para telas que precisam continuar funcionando sem
 * rede — ele engole a falha e devolve o último usuário conhecido. O
 * `AuthContext` precisa do oposto: se a chamada falhou, a sessão não está
 * autenticada, e um token expirado precisa levar à tela de login.
 *
 * A classificação vive na API (P1.4-R1). Este service **não** olha `status`,
 * `cause` nem formato de erro do provider: recebe o veredito pronto e só
 * acrescenta a política local — persistir o usuário para uso offline.
 *
 * @returns {Promise<{autenticado: boolean, usuario: object|null, precisaAutenticar: boolean}>}
 */
export const verificarAutenticacao = async () => {
  const veredito = await verificarSessao();
  if (veredito.autenticado && veredito.usuario) gravarUsuarioLocal(veredito.usuario);
  return veredito;
};

export const listarUsuarios = () => listUsuarios();
export const listarPermissoes = () => listPermissoes();

/** Capacidades de sessão do provider atual. */
export const capacidadesDeSessao = () => getCapacidadesDeSessao();

/**
 * Configurações públicas do app.
 *
 * Resultado discriminado: `{ok: true, value}` ou `{ok: false, reason}`, com
 * `reason` no vocabulário do produto. Nenhum erro de provider atravessa.
 *
 * @returns {ReturnType<typeof getAppPublicSettings>}
 */
export const carregarConfiguracoesPublicas = () => getAppPublicSettings();

/** Razões de recusa que a tela de login sabe tratar. */
export const RAZOES_DE_SESSAO_DO_PRODUTO = RAZOES_DE_SESSAO;

/* ─── Sessão nativa MAIKE (P4.0, D-PROD-24) ─────────────────────────────────
 *
 * Estas três funções são a autenticação **do aplicativo**. As de cima
 * continuam servindo o provider Base44 enquanto ele for a fonte de dados dos
 * cadastros ainda não migrados.
 *
 * Não existe ponte entre as duas. Um `catch` que tentasse a Base44 quando o
 * backend MAIKE falha seria dual-auth: mascararia o backend fora do ar como se
 * fosse sessão expirada, e ninguém descobriria que o serviço caiu. Ver
 * D-PROD-24, item G.
 */

/**
 * Autentica contra o backend nativo.
 *
 * Erro sobe como `ApiError` para a tela decidir a mensagem — em especial
 * `AUTH_INVALID_CREDENTIALS`, cujo texto público é o mesmo para cliente,
 * usuário ou senha errados, espelhando a resposta única do backend. Distinguir
 * os casos na tela desfaria a proteção contra enumeração que o `authService`
 * construiu com hash descartável e tempo constante.
 *
 * S04-P2: com a senha temporária devolve `{trocaSenhaObrigatoria: true}` (sem sessão).
 *
 * @param {{login: string, senha: string, lembrar?: boolean}} credenciais
 * @returns {Promise<{usuario: object, clienteId: string, trocaSenhaObrigatoria?: undefined} | {trocaSenhaObrigatoria: true, usuario?: undefined, clienteId?: undefined}>}
 */
export const entrarComSessaoNativa = async (credenciais) => {
  const resultado = await loginNativo(credenciais);
  if (resultado?.usuario && resultado?.clienteId) await trocarDonoDasCopias(resultado.clienteId, resultado.usuario).catch(() => {});
  return resultado;
};

const CHAVE_DONO_DAS_COPIAS = (/** @type {string} */ tenant) => `maike_copias_dono:${tenant}`;

/**
 * D-PROD-338 — as leituras guardadas para usar sem internet (e a cópia do mapa) são do USUÁRIO que entrou, não só do
 * cliente. Antes eram guardadas por cliente e só apagadas no "Sair": quando a sessão era recusada (senha trocada,
 * acesso vencido) nada saía, e outra pessoa que entrasse no mesmo celular via, sem internet, as listas da anterior
 * (inclusive as que só um administrador vê). Entrou outra pessoa: as cópias do cliente saem antes de ela usar o app.
 * @param {string} tenant @param {{ id?: string, login?: string, email?: string }} usuario
 */
const trocarDonoDasCopias = async (tenant, usuario) => {
  const dono = String(usuario?.id ?? usuario?.login ?? usuario?.email ?? '');
  if (!dono) return;
  let anterior = null;
  try {
    anterior = localStorage.getItem(CHAVE_DONO_DAS_COPIAS(tenant));
  } catch {
    return;
  }
  if (anterior && anterior !== dono) {
    await Promise.all([esquecerRespostasDoTenant(tenant).catch(() => {}), esquecerCacheDoTenant(tenant).catch(() => {})]);
    try {
      localStorage.removeItem(`maike_dados_offline_em:${tenant}`);
    } catch {
      // ignora
    }
  }
  try {
    localStorage.setItem(CHAVE_DONO_DAS_COPIAS(tenant), dono);
  } catch {
    // ignora
  }
};

/**
 * Troca obrigatória da senha temporária (S04-P2). Não cria sessão: no sucesso a
 * pessoa entra de novo com a senha nova. Uma tentativa por chamada.
 *
 * @param {{senhaAtual: string, novaSenha: string}} dados
 */
export const concluirTrocaSenhaInicial = (dados) => concluirTrocaSenhaInicialNativa(dados);

/** Abandona a troca obrigatória em andamento (voltar ao login). */
export const descartarTrocaSenhaPendente = () => descartarTrocaSenhaPendenteNativa();

/**
 * Restaura a sessão nativa depois de um reload, validando no servidor.
 *
 * **Lança** quando a validade não pôde ser determinada (P4.0-R1). Isso é
 * deliberado: rede caída não é logout, e um veredito `{autenticado: false}`
 * nesse caso seria indistinguível de credencial recusada — que foi exatamente
 * o defeito corrigido. Token recusado é descartado pela camada de sessão;
 * indisponibilidade preserva o token. Ver `nativeSessionApi.restaurarSessao`.
 *
 * @returns {Promise<{autenticado: boolean, contexto: object|null, offline?: boolean}>}
 * @throws {ApiError} indisponibilidade — a sessão não foi validada nem negada
 */
export const restaurarSessaoNativaAtual = () => restaurarSessaoNativa();

/**
 * A sessão guardada no aparelho que o app pode usar para abrir a tela antes de o servidor responder (D-PROD-401),
 * ou `null`. Não substitui a confirmação: quem abre com ela chama `restaurarSessaoNativaAtual` em seguida.
 *
 * @returns {{usuario_id: string, cliente_id: string, login?: string, nome?: string}|null}
 */
export const sessaoNativaGuardada = () => sessaoNativaGuardadaUtilizavel();

/**
 * D-PROD-692 — a sessão guardada passou do prazo máximo sem falar com o servidor? A fila de envio não é tocada.
 *
 * @returns {boolean}
 */
export const sessaoGuardadaPassouDoPrazo = () => sessaoNativaGuardadaVencida();

/**
 * Renova a sessão guardada no aparelho (D-PROD-294). Nunca lança.
 *
 * @returns {Promise<boolean>}
 */
export const renovarSessaoNativaAtual = () => renovarSessaoNativa();

/**
 * D-PROD-534 — Minha conta: troca a própria senha; as outras sessões caem e
 * esta segue com um token novo (`tokenTrocado`).
 * @param {{senhaAtual: string, novaSenha: string, confirmacao: string}} dados
 */
export const alterarMinhaSenha = (dados) => alterarSenhaNativa(dados);

/** D-PROD-534 — Minha conta: encerra as sessões dos outros aparelhos; esta segue. */
export const sairDosOutrosAparelhos = () => sairDosOutrosAparelhosNativo();

/**
 * Encerra a sessão nativa.
 *
 * Só local: o JWT da P3 é stateless e não há sessão a invalidar no servidor.
 * Também limpa o usuário offline, que é cache de tela e não pode sobreviver a
 * uma troca de usuário na mesma máquina — e, pelo mesmo motivo, o cache
 * offline do mapa que é do tenant (ícones; D-PROD-137, GET-06).
 */
export const sairDaSessaoNativa = () => {
  // Lido ANTES do descarte: `logoutNativo` apaga o marcador do tenant.
  const tenantQueSai = getOfflineTenant();
  logoutNativo();
  try {
    localStorage.removeItem(OFFLINE_USER_KEY);
    limparPermissoesLocais();
  } catch {
    // Cache local indisponível não impede o logout: o token já saiu.
  }
  // IndexedDB é assíncrono e pode faltar: o logout não espera nem falha por isso.
  esquecerCacheDoTenant(tenantQueSai).catch(() => {});
  // D-PROD-294: as leituras guardadas para usar sem internet saem junto.
  esquecerRespostasDoTenant(tenantQueSai).catch(() => {});
  try {
    if (tenantQueSai) localStorage.removeItem(`maike_dados_offline_em:${tenantQueSai}`);
  } catch {
    // ignora
  }
};

/** O login sem espaço em volta e em minúsculas, como a conta é guardada (espelho de `normalizarLoginDaPermissao`). */
const loginNormalizado = (valor) => (typeof valor === 'string' ? valor.trim().toLowerCase() : '');
const mesmoLogin = (a, b) => loginNormalizado(a) !== '' && loginNormalizado(a) === loginNormalizado(b);

/**
 * Permissão do usuário informado, ou `null`. A linha exata tem prioridade; sem ela vale a antiga gravada com outra
 * caixa ou espaço, a de menor id: a mesma escolha do servidor (`carregarAutorizacao`).
 */
export const permissaoDoUsuario = (permissoes, email) => {
  const lista = Array.isArray(permissoes) ? permissoes : [];
  if (!email) return null;
  const exata = lista.find((item) => item.user_email === email);
  if (exata) return exata;
  const antigas = lista.filter((item) => mesmoLogin(item.user_email, email));
  return antigas.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))[0] || null;
};

/** Identificador canônico da conta no servidor (`Usuario.login`; `email` é só eco). */
export const loginDoUsuario = (usuario) => usuario?.login || usuario?.email || null;

/**
 * Permissão EFETIVA da sessão — o que a interface aplica (o servidor decide o mesmo, 403).
 *
 *  - administrador da fazenda (papel nativo lido do servidor) → acesso total;
 *  - senão, a linha `Permissao` da própria conta, normalizada;
 *  - sem linha → `null` = NADA liberado (antes, `permissaoMinimaNativa` dava
 *    `is_admin: true` a quem não tinha registro ou quando a leitura falhava).
 *
 * @param {object|null|undefined} usuario
 * @param {object|null|undefined} registro
 */
export const permissaoEfetiva = (usuario, registro) => {
  const login = loginDoUsuario(usuario);
  if (!login) return null;
  if (usuario?.administrador_fazenda === true) {
    return normalizePermissionRecord({
      ...(registro || {}),
      user_email: login,
      user_nome: registro?.user_nome || usuario?.nome || login,
      is_admin: true,
    });
  }
  if (!registro || !mesmoLogin(registro.user_email, login)) return null;
  return normalizePermissionRecord(registro);
};

const PERMISSAO_LOCAL_PREFIXO = 'maike_permissao_efetiva:';
/**
 * Chave do cache = tenant + login (R2). Sem tenant conhecido (usuário antigo em
 * cache), não há chave: nada é lido nem gravado — sem cache não se amplia nada.
 */
const chavePermissaoLocal = (usuario) => {
  const login = loginDoUsuario(usuario);
  const tenant = typeof usuario?.cliente_id === 'string' && usuario.cliente_id ? usuario.cliente_id : null;
  return login && tenant ? `${PERMISSAO_LOCAL_PREFIXO}${tenant}:${login}` : null;
};

const lerPermissaoLocal = (usuario) => {
  const chave = chavePermissaoLocal(usuario);
  const login = loginDoUsuario(usuario);
  if (!chave) return null;
  try {
    const bruto = localStorage.getItem(chave);
    const salvo = bruto ? JSON.parse(bruto) : null;
    // Só a linha da PRÓPRIA conta e do MESMO tenant; qualquer outra coisa é descartada.
    const mesmoTenant = !salvo?.cliente_id || salvo.cliente_id === usuario.cliente_id;
    return salvo && mesmoLogin(salvo.user_email, login) && mesmoTenant ? salvo : null;
  } catch {
    return null;
  }
};

const gravarPermissaoLocal = (usuario, registro) => {
  const chave = chavePermissaoLocal(usuario);
  if (!chave) return;
  try {
    if (registro) localStorage.setItem(chave, JSON.stringify(registro));
    else localStorage.removeItem(chave);
  } catch {
    // Armazenamento indisponível: segue sem cache (nunca amplia nada).
  }
};

const limparPermissoesLocais = () => {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PERMISSAO_LOCAL_PREFIXO)) localStorage.removeItem(k);
    }
  } catch {
    // ignora
  }
};

/** Evento disparado quando permissões foram gravadas (a sessão revalida na hora). */
export const EVENTO_PERMISSOES_ATUALIZADAS = 'maike:permissoes-atualizadas';

export const avisarPermissoesAtualizadas = () => {
  try {
    window.dispatchEvent(new Event(EVENTO_PERMISSOES_ATUALIZADAS));
  } catch {
    // sem window (testes de node): nada a avisar
  }
};

/**
 * Lê a permissão efetiva do servidor. Online: grava em cache local SÓ a linha da
 * própria conta (chave por tenant + login). Offline ou falha: usa esse cache — que é
 * apenas o último valor DADO PELO SERVIDOR, nunca mais que isso — ou `null`.
 * Nenhuma falha vira privilégio; o servidor continua sendo quem bloqueia.
 *
 * @param {object|null|undefined} usuario
 * @returns {Promise<object|null>}
 */
export const carregarPermissaoEfetiva = async (usuario) => {
  const login = loginDoUsuario(usuario);
  if (!login) return null;
  if (estaOnline()) {
    try {
      const todas = await listPermissoes();
      const registro = permissaoDoUsuario(todas, login);
      gravarPermissaoLocal(usuario, registro);
      return permissaoEfetiva(usuario, registro);
    } catch {
      // cai no cache da própria conta
    }
  }
  return permissaoEfetiva(usuario, lerPermissaoLocal(usuario));
};

/**
 * A permissão efetiva pelo que está GUARDADO no aparelho (o último valor dado pelo servidor), sem ir ao servidor
 * (D-PROD-401): para o app abrir a tela já e conferir por trás com `carregarPermissaoEfetiva`. `null` quando não há
 * o que usar (conta comum sem linha guardada): aí quem chama espera o servidor.
 *
 * @param {object|null|undefined} usuario o usuário guardado (`getCachedUser`)
 * @returns {object|null}
 */
export const permissaoEfetivaGuardada = (usuario) => permissaoEfetiva(usuario, lerPermissaoLocal(usuario));

/**
 * O usuário e a permissão guardados no aparelho que servem para ESTA sessão (mesmo tenant e mesmo login), ou `null`
 * (D-PROD-401). Só o que o servidor deu por último a esta conta; nada guardado para usar = `null` = espera o servidor.
 *
 * @param {{ clienteId?: string|null, login?: string|null }} sessao
 * @returns {{ usuario: object, permissao: object }|null}
 */
export const usuarioEPermissaoGuardados = ({ clienteId, login } = {}) => {
  const usuario = lerUsuarioLocal();
  if (!usuario || !clienteId || !login) return null;
  if (usuario.cliente_id !== clienteId || loginDoUsuario(usuario) !== login) return null;
  const permissao = permissaoEfetivaGuardada(usuario);
  return permissao ? { usuario, permissao } : null;
};

/**
 * O usuário é administrador da fazenda?
 *
 * Mesma regra em `Layout` e `ConfiguracoesGerais`. Desde a D-PROD-77 vale SÓ o
 * papel lido do banco pelo servidor (`Usuario.papel_tenant`): `Permissao.is_admin`
 * é concessão de telas/menu editável e deixou de ser autoridade (D-PROD-71).
 */
export const ehAdministrador = (usuario) => usuario?.administrador_fazenda === true;

/**
 * Grava a permissão de um usuário, criando ou atualizando.
 *
 * O nome do usuário é propagado para `User.nome` quando mudou — a regra que a
 * página de Usuários montava dentro do `mutationFn`.
 *
 * @param {object} p
 * @param {object} p.dados formulário já validado pela tela
 * @param {Array<object>} p.permissoes lista atual, para achar a permissão existente
 * @param {Array<object>} p.usuarios lista atual, para achar o usuário
 * @param {string} p.userNome nome final já resolvido pela tela
 * @param {string} [p.nomeAtualUsuario] nome hoje gravado no usuário
 */
export const salvarPermissao = async ({ dados, permissoes, usuarios, userNome, nomeAtualUsuario }) => {
  const existente = permissaoDoUsuario(permissoes, dados.user_email);
  const usuario = (Array.isArray(usuarios) ? usuarios : []).find((item) => item.email === dados.user_email);

  if (usuario?.id && userNome && userNome !== nomeAtualUsuario) {
    await updateUsuario(usuario.id, { nome: userNome });
  }

  const payload = {
    user_email: dados.user_email,
    user_nome: userNome,
    modulos_permitidos: dados.modulos_permitidos || [],
    permissoes_telas: dados.permissoes_telas || [],
    mobile_menu_ids: dados.mobile_menu_ids || [],
    is_admin: !!dados.is_admin,
    mapa_geral_permissoes: dados.mapa_geral_permissoes || {},
  };

  return existente ? updatePermissao(existente.id, payload) : createPermissao(payload);
};

/**
 * Remove a permissão de um usuário.
 *
 * Remover a própria permissão é bloqueado **aqui**, não na tela: era um `if`
 * dentro do `handleDelete` de `Usuarios.jsx`, e qualquer chamador novo
 * atravessaria a regra sem perceber.
 */
export const removerPermissao = async ({ userEmail, permissoes, emailDoUsuarioAtual }) => {
  if (mesmoLogin(userEmail, emailDoUsuarioAtual)) {
    throw new ApiError(API_ERROR_CODES.PERMISSAO_SELF_DELETE_BLOCKED, {
      operation: 'removerPermissao',
      resource: 'Permissao',
      details: { motivo: 'autoexclusao' },
    });
  }

  // Todas as linhas do login: sobrando uma antiga com outra caixa, ela voltaria a valer.
  const linhas = (Array.isArray(permissoes) ? permissoes : []).filter((item) => mesmoLogin(item.user_email, userEmail));
  for (const linha of linhas) await deletePermissao(linha.id);
  return { removida: linhas.length > 0 };
};
