/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — a LEITURA `GET /rebanho/posicoes` no modelo novo.
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 5. `listarPosicoes` (rebanhoLedgerService) despacha
 * para cá quando a fazenda está no modelo `pasto_categoria`.
 *
 * Contrato da resposta (a tela não muda):
 *  `{ ativo: true, modo, data_corte, modelo: 'pasto_categoria', itens: [...] }`, cada item =
 *  `comoPosicaoPublicaGrupo(p, { areaNome, origens, data_entrada, sistema_produtivo })` + `projecao_peso` (o mesmo
 *  projetor de hoje) + `sem_pesar_desde` (`{ dia, pesagem }`: a última pesagem do gado ou a entrada dele), onde:
 *   - só posições de grupo (`["pc",…`) com quantidade > 0 (ou todas com `incluir_vazias=true`), na ordem área →
 *     categoria → identificador (→ sexo → categoria de manejo → id, para ser determinística);
 *   - `nome` é calculado na leitura ("Pasto · Categoria[ · Identificador]"), com o nome ATUAL da área;
 *   - `origens[]` = `[{origem_id, cabecas, numero_entrada, tipo, data_entrada, rotulo}]` — saldo > 0 por origem hoje
 *     (inclusive a origem NASCIMENTO), na ordem de desempate do proporcional (`compararOrigens`), `rotulo` pelo
 *     `rotuloDaEntrada` do cadastro;
 *   - `data_entrada` = início da ocupação contínua do grupo no pasto: o último dia em que o saldo (fim do dia) passou
 *     de 0 para > 0. Grupo vazio não ocupa o pasto → null;
 *   - `sistema_produtivo` = o da origem com mais cabeças (empate: a primeira na ordem de desempate).
 *
 * Poucas consultas para a fazenda inteira, qualquer que seja o número de grupos: as posições, os saldos por origem
 * (uma agregação), o início da ocupação (uma janela) e o projetor de peso (o mesmo de hoje).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { rotuloDaEntrada } from '../lotes/compraDaEntrada.js';
import { carregarProjetorDaEmpresa } from './pesoProjetado.js';
import { compararOrigens } from './proporcional.js';
import { comoPosicaoPublicaGrupo, identificadorNormalizado, MODELO_PASTO_CATEGORIA, nomeDoGrupo, PREFIXO_CHAVE_GRUPO } from './rebanhoLedgerGrupo.js';
import { diaDoBanco } from './rebanhoLedgerNucleo.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from './rebanhoLedgerTempo.js';

/** Tipo da origem NASCIMENTO no cadastro (`CADANIMAIS.tipo`). No rótulo aparece como "Nascimento". */
const TIPO_NASCIMENTO = 'NASCIMENTO';

/** Compara textos sem localidade (determinístico); vazio/nulo por último. */
const cmpTexto = (a, b) => {
  const x = a === null || a === undefined ? '' : String(a);
  const y = b === null || b === undefined ? '' : String(b);
  if (x === y) return 0;
  if (!x) return 1;
  if (!y) return -1;
  return x < y ? -1 : 1;
};

/** Ordem da lista: área → lote operacional (Sem lote por último) → categoria → identificador → sexo → categoria de manejo → id. */
const compararGrupos = (a, b) =>
  cmpTexto(a.area_id, b.area_id)
  || cmpTexto(a.loteOperacional?.nome ?? null, b.loteOperacional?.nome ?? null)
  || cmpTexto(a.categoria, b.categoria)
  || cmpTexto(identificadorNormalizado(a), identificadorNormalizado(b))
  || cmpTexto(a.sexo, b.sexo)
  || cmpTexto(a.categoria_manejo_id, b.categoria_manejo_id)
  || cmpTexto(a.id, b.id);

/**
 * @typedef {{ origem_id: string|null, cabecas: number, numero_entrada: string|null, tipo: string|null,
 *   data_entrada: string|null, rotulo: string|null }} OrigemDoGrupo
 */

/**
 * Saldo de hoje por (posição, origem) com saldo > 0, com o cadastro da origem — uma agregação para todas as posições.
 * @param {any} prisma
 * @param {string} clienteId
 * @param {string[]} ids
 * @returns {Promise<Map<string, Array<OrigemDoGrupo & {sistema_produtivo: string|null}>>>}
 */
const origensPorPosicao = async (prisma, clienteId, ids) => {
  /** @type {Map<string, Array<OrigemDoGrupo & {sistema_produtivo: string|null}>>} */
  const porPosicao = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return porPosicao;
  const linhas = /** @type {Array<{posicao_id: string, origem_id: string|null, saldo: number, data_entrada: Date|null, numero_entrada: string|null,
    tipo: string|null, fornecedor_nome: string|null, cidade_origem: string|null, estado_origem: string|null, sistema_produtivo: string|null}>} */ (
    await prisma.$queryRaw`
      SELECT x.posicao_id, x.origem_id, SUM(x.delta)::int AS saldo,
             l.data_entrada, l.numero_entrada, l.tipo, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo
        FROM "PartidaRebanho" x
        LEFT JOIN "CADANIMAIS" l ON l.cliente_id = x.cliente_id AND l.id = x.origem_id
       WHERE x.cliente_id = ${clienteId} AND x.posicao_id = ANY(${ids}::text[]) AND x.ativa
       GROUP BY x.posicao_id, x.origem_id, l.data_entrada, l.numero_entrada, l.tipo, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo
      HAVING SUM(x.delta) > 0`
  );
  for (const l of linhas) {
    const dataEntrada = l.data_entrada ? diaDoBanco(l.data_entrada) : null;
    const cadastrada = Boolean(l.origem_id && l.tipo !== null);
    porPosicao.get(l.posicao_id)?.push({
      origem_id: l.origem_id ?? null,
      cabecas: l.saldo,
      numero_entrada: l.numero_entrada ?? null,
      tipo: l.tipo ?? null,
      data_entrada: dataEntrada,
      rotulo: cadastrada
        ? rotuloDaEntrada({
          tipo: l.tipo === TIPO_NASCIMENTO ? 'Nascimento' : l.tipo,
          fornecedor_nome: l.fornecedor_nome,
          cidade_origem: l.cidade_origem,
          estado_origem: l.estado_origem,
          numero_entrada: l.numero_entrada,
          data_entrada: dataEntrada,
        })
        : null,
      sistema_produtivo: l.sistema_produtivo ?? null,
    });
  }
  for (const lista of porPosicao.values()) {
    lista.sort((a, b) => compararOrigens(
      { origem_id: a.origem_id ?? '', saldo: a.cabecas, data_entrada: a.data_entrada, numero_entrada: a.numero_entrada },
      { origem_id: b.origem_id ?? '', saldo: b.cabecas, data_entrada: b.data_entrada, numero_entrada: b.numero_entrada },
    ));
  }
  return porPosicao;
};

/**
 * Início da ocupação contínua de cada posição: o ÚLTIMO dia em que o saldo de fim de dia passou de ≤ 0 para > 0
 * (partidas ativas). Uma janela para todas as posições.
 * @param {any} prisma
 * @param {string} clienteId
 * @param {string[]} ids
 * @returns {Promise<Map<string, string>>} posição → AAAA-MM-DD
 */
const inicioDaOcupacaoPorPosicao = async (prisma, clienteId, ids) => {
  if (!ids.length) return new Map();
  const linhas = /** @type {Array<{posicao_id: string, dia: Date}>} */ (
    await prisma.$queryRaw`
      WITH por_dia AS (
        SELECT posicao_id, data_operacional AS dia, SUM(delta)::int AS s
          FROM "PartidaRebanho"
         WHERE cliente_id = ${clienteId} AND posicao_id = ANY(${ids}::text[]) AND ativa
         GROUP BY posicao_id, data_operacional
      ), acumulado AS (
        SELECT posicao_id, dia, (SUM(s) OVER (PARTITION BY posicao_id ORDER BY dia))::int AS saldo FROM por_dia
      ), viradas AS (
        SELECT posicao_id, dia, saldo, LAG(saldo, 1, 0) OVER (PARTITION BY posicao_id ORDER BY dia) AS antes FROM acumulado
      )
      SELECT DISTINCT ON (posicao_id) posicao_id, dia
        FROM viradas WHERE antes <= 0 AND saldo > 0
       ORDER BY posicao_id, dia DESC`
  );
  return new Map(linhas.map((l) => [l.posicao_id, diaDoBanco(l.dia)]));
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string, incluir_vazias?: 'true'|'false'}} query
 * @param {{ id: string, empresa_id: string, modo: string, data_corte: Date, modelo: string|null }} ativacao
 * @returns {Promise<{ativo: true, modo: string, data_corte: string, modelo: 'pasto_categoria', itens: Array<Record<string, unknown>>}>}
 */
export const listarPosicoesPastoCategoria = async (contexto, query, ativacao) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = query.empresa_id;
  const ps = await prisma.posicaoRebanho.findMany({
    where: {
      cliente_id: auth.clienteId,
      empresa_id: empresaId,
      chave_identidade: { startsWith: `["${PREFIXO_CHAVE_GRUPO}",` },
      ...(query.incluir_vazias === 'true' ? {} : { quantidade_cabecas: { gt: 0 } }),
    },
    include: { area: { select: { nome: true } }, loteOperacional: { select: { id: true, nome: true } } },
  });
  ps.sort(compararGrupos);
  const ids = ps.map((p) => p.id);
  // "Hoje" da fazenda sem trava e sem falhar (D-PROD-122), igual ao modelo de hoje: sem fuso → sem projeção.
  const [empresa, projetor, origens, ocupacao] = await Promise.all([
    prisma.empresa.findFirst({ where: { cliente_id: auth.clienteId, id: empresaId }, select: { fuso_horario: true } }),
    carregarProjetorDaEmpresa(prisma, auth.clienteId, empresaId),
    origensPorPosicao(prisma, auth.clienteId, ids),
    inicioDaOcupacaoPorPosicao(prisma, auth.clienteId, ids),
  ]);
  const fuso = normalizarFusoIana(empresa?.fuso_horario);
  const hoje = fuso ? diaNoFuso(agoraDoServidor(), fuso) : null;
  return {
    ativo: true,
    modo: ativacao.modo,
    data_corte: diaDoBanco(ativacao.data_corte),
    modelo: MODELO_PASTO_CATEGORIA,
    itens: ps.map((p) => {
      const areaNome = p.area?.nome ?? null;
      const lista = origens.get(p.id) ?? [];
      // A origem com mais cabeças; empate fica com a primeira na ordem de desempate (a lista já está nela).
      const maior = lista.reduce((m, o) => (!m || o.cabecas > m.cabecas ? o : m), /** @type {(typeof lista)[number]|null} */ (null));
      const publicas = lista.map((o) => ({
        origem_id: o.origem_id, cabecas: o.cabecas, numero_entrada: o.numero_entrada, tipo: o.tipo, data_entrada: o.data_entrada, rotulo: o.rotulo,
      }));
      return {
        ...comoPosicaoPublicaGrupo({ ...p, nome: nomeDoGrupo(areaNome, p) }, {
          areaNome,
          loteNome: p.loteOperacional?.nome ?? null,
          origens: publicas,
          data_entrada: p.quantidade_cabecas > 0 ? ocupacao.get(p.id) ?? null : null,
          sistema_produtivo: maior?.sistema_produtivo ?? null,
        }),
        projecao_peso: projetor.resumo(p.id, hoje),
        sem_pesar_desde: projetor.semPesarDesde(p.id, hoje),
      };
    }),
  };
};
