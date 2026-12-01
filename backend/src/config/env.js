/**
 * Configuração por ambiente.
 *
 * Uma única porta de leitura de `process.env` no backend. O resto do código
 * importa daqui — nunca lê variável de ambiente direto, pelo mesmo motivo que a
 * P1 centralizou `runtimeConfig` no frontend: variável lida em vinte lugares é
 * vinte contratos implícitos.
 *
 * Nenhum valor padrão de segredo. Ausência de segredo em produção é falha
 * dura, não fallback silencioso.
 */

import { config as carregarDotenv } from 'dotenv';

carregarDotenv();

const texto = (nome) => {
  const valor = process.env[nome];
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null;
};

const inteiro = (nome, padrao) => {
  const bruto = texto(nome);
  if (bruto === null) return padrao;
  const valor = Number.parseInt(bruto, 10);
  return Number.isFinite(valor) ? valor : padrao;
};

/**
 * Lista de origins separada por vírgula (P4.0).
 *
 * Normaliza espaços e descarta entradas vazias, para que
 * `"http://a, ,http://b,"` não vire três origins, uma delas string vazia — e
 * origin vazia comparada por igualdade casaria com um `Origin:` ausente.
 *
 * A barra final é removida porque o header `Origin` do navegador nunca a tem:
 * `http://localhost:5173/` no `.env` jamais casaria com o que chega.
 *
 * @param {string} nome
 * @returns {string[]}
 */
const listaDeOrigins = (nome) => {
  const bruto = texto(nome);
  if (bruto === null) return [];
  return bruto
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter((item) => item.length > 0);
};

/**
 * URL Postgres para o Prisma em runtime.
 *
 * A integração Supabase ↔ Vercel injeta `POSTGRES_PRISMA_URL` (pooler compatível
 * com Prisma). `DATABASE_URL` continua valendo para desenvolvimento local e
 * deploys que setam o nome canônico do projeto explicitamente.
 */
const resolverDatabaseUrl = () =>
  texto('POSTGRES_PRISMA_URL') ?? texto('DATABASE_URL') ?? texto('POSTGRES_URL');

export const env = {
  nodeEnv: texto('NODE_ENV') || 'development',
  port: inteiro('PORT', 3333),
  host: texto('HOST') || '0.0.0.0',
  databaseUrl: resolverDatabaseUrl(),
  authSecret: texto('AUTH_SECRET'),
  authTokenTtl: texto('AUTH_TOKEN_TTL') || '8h',
  /** Validade com "Manter conectado" na entrada (D-PROD-136). */
  authTokenTtlLembrar: texto('AUTH_TOKEN_TTL_LEMBRAR') || '30d',
  anexoTamanhoMaximoBytes: inteiro('ANEXO_TAMANHO_MAXIMO_BYTES', 25 * 1024 * 1024),
  /**
   * Origins do navegador autorizadas a chamar esta API (P4.0, D-PROD-24).
   *
   * Vazio significa **nenhuma origin de navegador autorizada**, não "todas".
   * Essa é a diferença entre configuração ausente virar porta fechada ou porta
   * aberta, e é o tipo de padrão que só se percebe errado depois do incidente.
   */
  frontendOrigins: listaDeOrigins('FRONTEND_ORIGINS'),
  /** Supabase project URL (server-only; nunca VITE_). */
  supabaseUrl: texto('SUPABASE_URL'),
  /** Service role — upload Storage catálogo global; nunca expor ao cliente. */
  supabaseServiceRoleKey: texto('SUPABASE_SERVICE_ROLE_KEY'),
  catalogoStorageBucket: texto('CATALOGO_STORAGE_BUCKET') || 'maike-catalogo-global',
  catalogoAssetMaxBytes: inteiro('CATALOGO_ASSET_MAX_BYTES', 512 * 1024),
  /**
   * MAIKE Admin (D-PROD-70). Chave-mestra server-only (base64, ≥ 32 bytes) do
   * segredo MFA e do CSRF; obrigatória em produção, sem valor padrão.
   */
  adminMaikeChave: texto('ADMIN_MAIKE_CHAVE'),
  /**
   * Origins do app MAIKE Admin aceitas em mutações administrativas. Vazio em
   * produção = nenhuma mutação admin (porta fechada). Fora de produção, sem a
   * variável, vale só o Vite local do admin.
   */
  adminOrigins: listaDeOrigins('ADMIN_ORIGINS'),
  /** Validade absoluta da sessão admin verificada (horas) e ociosidade (minutos). */
  adminSessaoHoras: inteiro('ADMIN_SESSAO_HORAS', 8),
  adminSessaoOciosaMinutos: inteiro('ADMIN_SESSAO_OCIOSA_MINUTOS', 30),
  /**
   * Gate de ativação da reemissão de senha temporária pelo MAIKE Admin
   * (S04-P3 PR01, D-PROD-145/R1). Fail-closed: só o literal `true` liga;
   * ausente, vazio ou qualquer outro valor = desligado. Ligar em Production é
   * operação futura, depois do S02 e com aprovação específica do proprietário.
   */
  adminReemissaoSenhaHabilitada: process.env.ADMIN_REEMISSAO_SENHA_HABILITADA === 'true',
  /**
   * Trava da ATIVAÇÃO do modelo pasto × categoria do rebanho (etapa 3A, D-PROD-400). Fail-closed: só o literal `on`
   * liga; ausente, vazio ou qualquer outro valor = desligado (409 REBANHO_MODELO_NOVO_DESLIGADO). A simulação e a
   * volta não passam por ela. Ligar em produção só com o GO escrito do proprietário, depois da etapa 4.
   */
  rebanhoModeloNovoAtivacao: texto('REBANHO_MODELO_NOVO_ATIVACAO') === 'on',
};

/** Reemissão de senha pelo MAIKE Admin ligada? Lido a cada chamada (só `=== true`). */
export const reemissaoSenhaHabilitada = () => env.adminReemissaoSenhaHabilitada === true;

/** Ativação do modelo pasto × categoria ligada? Lido a cada chamada (só `=== true`). */
export const ativacaoModeloNovoLigada = () => env.rebanhoModeloNovoAtivacao === true;

export const ehProducao = () => env.nodeEnv === 'production';

/**
 * Variáveis sem as quais o processo não pode servir requisição.
 * @returns {string[]} nomes ausentes
 */
export const variaveisObrigatoriasAusentes = () => {
  const ausentes = [];
  if (!env.databaseUrl) {
    ausentes.push('DATABASE_URL (ou POSTGRES_PRISMA_URL da integração Supabase)');
  }
  if (!env.authSecret) ausentes.push('AUTH_SECRET');
  return ausentes;
};

/** Falha dura quando falta configuração obrigatória. */
export const exigirConfiguracaoCompleta = () => {
  const ausentes = variaveisObrigatoriasAusentes();
  if (ausentes.length) {
    throw new Error(
      `configuração de ambiente incompleta: ${ausentes.join(', ')}. ` +
        'Veja .env.example. Nenhum valor padrão é assumido para segredo.'
    );
  }
};
