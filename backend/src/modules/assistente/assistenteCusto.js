/**
 * MAK IA etapa 2 — controle de custo do assistente (D-PROD-587).
 *
 * Três peças, sem tabela nova (o uso vai no AuditLog que já existe):
 *   1. o custo de cada chamada sai do `usage` da resposta e do preço do modelo que respondeu;
 *   2. cada pergunta grava UM registro de uso (`acao = assistente.uso`, entidade `AssistenteUso`), só com
 *      números: perguntas, chamadas, tokens e custo estimado em dólar. Nunca o texto da pergunta ou da resposta;
 *   3. antes de chamar a API, dois limites: perguntas por usuário nas últimas 24 h e gasto do cliente nos
 *      últimos 30 dias. As janelas usam o relógio do banco (o mesmo do `createdAt`), nunca o do servidor.
 *
 * Os limites vêm do ambiente, com padrão conservador. `0` desliga o limite.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';

export const ACAO_USO = 'assistente.uso';
export const ENTIDADE_USO = 'AssistenteUso';

/**
 * Preço em dólar por milhão de tokens (API da Anthropic, tabela de 2026-11).
 * `cache_escrita` é a escrita de 5 minutos (1,25 × a entrada). Modelo fora da tabela usa o mais caro dela:
 * errar para cima nunca deixa o teto passar.
 * @type {Readonly<Record<string, {entrada: number, saida: number, cache_leitura: number, cache_escrita: number}>>}
 */
export const PRECOS_POR_MILHAO = Object.freeze({
  'claude-opus-5-5': { entrada: 4, saida: 20, cache_leitura: 0.2, cache_escrita: 5 },
  'claude-opus-5': { entrada: 5, saida: 25, cache_leitura: 0.5, cache_escrita: 6.25 },
  'claude-opus-4-8': { entrada: 5, saida: 25, cache_leitura: 0.5, cache_escrita: 6.25 },
  'claude-sonnet-5-5': { entrada: 2, saida: 10, cache_leitura: 0.1, cache_escrita: 2.5 },
  'claude-sonnet-5': { entrada: 2, saida: 10, cache_leitura: 0.2, cache_escrita: 2.5 },
  'claude-haiku-5-5': { entrada: 0.1, saida: 0.5, cache_leitura: 0.01, cache_escrita: 0.125 },
  'claude-fable-5-2': { entrada: 8, saida: 40, cache_leitura: 0.2, cache_escrita: 10 },
  'claude-fable-5-1': { entrada: 10, saida: 50, cache_leitura: 1, cache_escrita: 12.5 },
});

const PRECO_DESCONHECIDO = Object.values(PRECOS_POR_MILHAO).reduce((maior, p) => (p.saida > maior.saida ? p : maior));

/** @param {string|undefined|null} modelo */
export const precoDoModelo = (modelo) => {
  if (!modelo) return PRECO_DESCONHECIDO;
  // A API pode devolver o id com sufixo (por exemplo, de data); o prefixo mais longo da tabela decide.
  const chave = Object.keys(PRECOS_POR_MILHAO)
    .filter((k) => modelo === k || modelo.startsWith(`${k}-`))
    .sort((a, b) => b.length - a.length)[0];
  return chave ? PRECOS_POR_MILHAO[chave] : PRECO_DESCONHECIDO;
};

const inteiro = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);

/**
 * Soma o uso de uma resposta da API num acumulador. Resposta sem `usage` (cliente de teste) soma só a chamada.
 * @param {{chamadas: number, entrada: number, saida: number, cache_leitura: number, cache_escrita: number, custo_usd: number, modelos: string[]}} acc
 * @param {any} resposta
 */
export const somarUso = (acc, resposta) => {
  const u = resposta?.usage ?? {};
  const parte = {
    entrada: inteiro(u.input_tokens),
    saida: inteiro(u.output_tokens),
    cache_leitura: inteiro(u.cache_read_input_tokens),
    cache_escrita: inteiro(u.cache_creation_input_tokens),
  };
  const preco = precoDoModelo(resposta?.model);
  const custo =
    (parte.entrada * preco.entrada + parte.saida * preco.saida + parte.cache_leitura * preco.cache_leitura + parte.cache_escrita * preco.cache_escrita) /
    1_000_000;
  acc.chamadas += 1;
  acc.entrada += parte.entrada;
  acc.saida += parte.saida;
  acc.cache_leitura += parte.cache_leitura;
  acc.cache_escrita += parte.cache_escrita;
  acc.custo_usd += custo;
  if (resposta?.model && !acc.modelos.includes(resposta.model)) acc.modelos.push(String(resposta.model));
  return acc;
};

/**
 * D-PROD-624 — uso de uma resposta da OpenAI (Responses API). Os tokens em cache vêm DENTRO de `input_tokens`:
 *   comum = input_tokens − cached_tokens;  custo = (comum × entrada + cached × cache + output × saída) / 1e6.
 * O preço vem confirmado de fora (registro.js); sem preço a chamada nem acontece.
 * Métrica impossível (negativa, não numérica, cache maior que a entrada) não vira custo zero: conta a entrada
 * inteira pelo preço cheio e marca `pendencia` para conferir. Tentativa que falhou sem `usage` conta a estimativa
 * conservadora que vier em `estimativa` e é marcada `incerta`.
 * @param {ReturnType<typeof usoVazio>} acc
 * @param {{model?: string, usage?: any} | null | undefined} resposta
 * @param {{entrada: number, cache: number, saida: number}} preco dólar por milhão
 * @param {{entrada: number, saida: number}} [estimativa] tokens estimados quando a resposta não trouxe `usage`
 */
export const somarUsoOpenAI = (acc, resposta, preco, estimativa) => {
  const u = resposta?.usage;
  const numero = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
  let entrada;
  let cache;
  let saida;
  if (!u) {
    entrada = Math.max(0, Math.floor(estimativa?.entrada ?? 0));
    cache = 0;
    saida = Math.max(0, Math.floor(estimativa?.saida ?? 0));
    acc.incerta = true;
  } else {
    entrada = numero(u.input_tokens);
    saida = numero(u.output_tokens);
    cache = u.input_tokens_details?.cached_tokens === undefined ? 0 : numero(u.input_tokens_details.cached_tokens);
    if (entrada === null || saida === null || cache === null || cache > entrada) {
      acc.pendencia = true;
      entrada = numero(u.input_tokens) ?? Math.max(0, Math.floor(estimativa?.entrada ?? 0));
      saida = numero(u.output_tokens) ?? Math.max(0, Math.floor(estimativa?.saida ?? 0));
      cache = 0;
    }
  }
  const comum = entrada - cache;
  const custo = (comum * preco.entrada + cache * preco.cache + saida * preco.saida) / 1_000_000;
  acc.chamadas += 1;
  acc.entrada += comum;
  acc.cache_leitura += cache;
  acc.saida += saida;
  acc.custo_usd += custo;
  if (resposta?.model && !acc.modelos.includes(resposta.model)) acc.modelos.push(String(resposta.model));
  return acc;
};

export const usoVazio = () => ({ chamadas: 0, entrada: 0, saida: 0, cache_leitura: 0, cache_escrita: 0, custo_usd: 0, modelos: /** @type {string[]} */ ([]), pendencia: false, incerta: false });

/** @param {string} nome @param {number} padrao */
const numeroEnv = (nome, padrao) => {
  const bruto = process.env[nome];
  if (bruto === undefined || String(bruto).trim() === '') return padrao;
  const n = Number(bruto);
  return Number.isFinite(n) && n >= 0 ? n : padrao;
};

/**
 * Limites em vigor (lidos a cada pergunta: trocar a variável na Vercel vale no próximo deploy).
 *   ASSISTENTE_PERGUNTAS_DIA_USUARIO  perguntas por usuário em 24 h (padrão 0 = sem limite; D-PROD-611)
 *   ASSISTENTE_TETO_30D_CLIENTE_USD   gasto do cliente em 30 dias, em dólar (padrão 30)
 */
export const limitesEmVigor = () => ({
  perguntas_dia_usuario: Math.floor(numeroEnv('ASSISTENTE_PERGUNTAS_DIA_USUARIO', 0)),
  teto_30d_cliente_usd: numeroEnv('ASSISTENTE_TETO_30D_CLIENTE_USD', 30),
});

/**
 * Uso já registrado: perguntas do usuário nas últimas 24 h e gasto do cliente nos últimos 30 dias.
 * @param {{clienteId: string, usuarioId: string}} auth
 */
export const usoRecente = async (auth) => {
  const prisma = getPrismaClient();
  const linhas = /** @type {Array<{perguntas_24h: bigint|number, custo_30d: unknown}>} */ (
    await prisma.$queryRaw`
      SELECT
        COUNT(*) FILTER (WHERE "usuario_id" = ${auth.usuarioId} AND "createdAt" >= now() - interval '24 hours'
          AND COALESCE("dados_novos"->>'desfecho', '') NOT IN ('voz', 'transcricao', 'realtime')) AS perguntas_24h,
        COALESCE(SUM(("dados_novos"->>'custo_usd')::numeric), 0) AS custo_30d
      FROM "AuditLog"
      WHERE "cliente_id" = ${auth.clienteId}
        AND "entidade" = ${ENTIDADE_USO}
        AND "acao" = ${ACAO_USO}
        AND "createdAt" >= now() - interval '30 days'`
  );
  const l = linhas[0] ?? { perguntas_24h: 0, custo_30d: 0 };
  return { perguntas_24h: Number(l.perguntas_24h ?? 0), custo_30d_usd: Number(l.custo_30d ?? 0) };
};

/**
 * Recusa a pergunta quando um limite já foi alcançado. Chamado ANTES da primeira chamada à API.
 * @param {{auth: any}} contexto
 */
export const conferirLimites = async (contexto) => {
  const limites = limitesEmVigor();
  if (limites.perguntas_dia_usuario === 0 && limites.teto_30d_cliente_usd === 0) return;
  const uso = await usoRecente(contexto.auth);
  if (limites.perguntas_dia_usuario > 0 && uso.perguntas_24h >= limites.perguntas_dia_usuario) {
    throw new AppError('ASSISTENTE_LIMITE_DIARIO', 'você chegou ao limite de perguntas ao assistente nas últimas 24 horas', {
      details: { limite: limites.perguntas_dia_usuario },
    });
  }
  if (limites.teto_30d_cliente_usd > 0 && uso.custo_30d_usd >= limites.teto_30d_cliente_usd) {
    throw new AppError('ASSISTENTE_TETO_MENSAL', 'o assistente chegou ao teto de gasto da conta nos últimos 30 dias');
  }
};

/**
 * Grava o uso de UMA pergunta. Só números; o texto nunca entra.
 * @param {{auth: any, requestId: string}} contexto
 * @param {ReturnType<typeof usoVazio>} uso
 * @param {{empresa_id: string, desfecho: string, provedor?: string, tempos?: { tipo: string, esforco: string, modelo?: string, ms_preparo: number, ms_ia: number, ms_ferramentas: number, ms_total: number, interpretacao?: Record<string, unknown> }}} info
 */
export const registrarUso = async (contexto, uso, info) => {
  await registrarEvento(contexto, {
    acao: ACAO_USO,
    entidade: ENTIDADE_USO,
    entidadeId: null,
    dadosNovos: {
      empresa_id: info.empresa_id,
      desfecho: info.desfecho,
      chamadas: uso.chamadas,
      entrada: uso.entrada,
      saida: uso.saida,
      cache_leitura: uso.cache_leitura,
      cache_escrita: uso.cache_escrita,
      custo_usd: Math.round(uso.custo_usd * 1_000_000) / 1_000_000,
      modelos: uso.modelos,
      // D-PROD-624: qual provedor respondeu e se o custo é uma estimativa (só quando não é o legado).
      ...(info.provedor ? { provedor: info.provedor } : {}),
      ...(uso.pendencia ? { pendencia: true } : {}),
      ...(uso.incerta ? { incerta: true } : {}),
      // D-PROD-617: tipo do pedido, raciocínio usado e tempo de cada etapa (ms).
      ...(info.tempos ? { tipo: info.tempos.tipo, esforco: info.tempos.esforco, ...(info.tempos.modelo ? { modelo: info.tempos.modelo } : {}), ms_preparo: info.tempos.ms_preparo, ms_ia: info.tempos.ms_ia, ms_ferramentas: info.tempos.ms_ferramentas, ms_total: info.tempos.ms_total } : {}),
      // D-PROD-626: classificador do P3 em sombra — só rótulos (intenção, efeito, relação, se diverge da rota atual).
      ...(info.tempos?.interpretacao ? { interpretacao: info.tempos.interpretacao } : {}),
    },
  });
};
