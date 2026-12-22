/**
 * Diagnóstico de integridade dos dados do cliente (D-PROD-702) — SOMENTE LEITURA.
 *
 * Roda as unidades do catálogo (`catalogoRegras.js`) e devolve achados; nunca corrige nem grava. Cada unidade tem a
 * SUA transação (REPEATABLE READ), cuja primeira instrução é `SET TRANSACTION READ ONLY`: o PostgreSQL recusa qualquer
 * escrita nela. Sem trava de linha e com tempo máximo por instrução.
 *
 * Trabalho limitado por chamada:
 *  - cada unidade roda no máximo UMA vez por chamada e devolve até `limite` achados;
 *  - antes de cada unidade confere-se o tempo da chamada (a primeira sempre roda: toda chamada anda);
 *  - o que sobrou — unidades ainda não rodadas e as que têm mais achados — vai no `proximo_cursor`.
 *
 * O cursor é assinado e amarrado ao cliente da sessão, ao filtro, ao limite e à versão do catálogo: de outro cliente ou
 * filtro, adulterado, vencido (24 h) ou de um catálogo que mudou → o mesmo 400, antes de qualquer ida ao banco.
 *
 * Unidade que falha não derruba as outras e nunca vira "sem achados": sai em `cobertura.com_erro`, e a varredura inteira
 * passa a INCONCLUSIVO (o cursor leva essa memória). Banco fora do ar não é falha de regra: sobe como erro.
 *
 * `executarDiagnostico(contexto, filtro)` não depende da rota: uma rotina, um relatório ou o assistente podem chamá-la.
 * Quem chama responde pela permissão (a rota é só do administrador).
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { criarCursorAssinado, instanteDoCursorVale } from '../../shared/pagination/cursorAssinado.js';
import { emTransacao, instrucaoCancelada } from '../../shared/prisma/transacaoConcorrente.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { agoraDoServidor } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { CATALOGO, GRAVIDADES, MODULOS } from './catalogoRegras.js';

export const LIMITE_PADRAO = 100;
export const LIMITE_MAXIMO = 500;
export const TAMANHO_MAXIMO_CURSOR = 6000;
/** Tempo da chamada (conferido entre unidades) e de cada instrução no banco. Só chamada interna e teste mudam. */
export const ORCAMENTO_PADRAO = Object.freeze({ tempoMs: 8000, instrucaoMs: 15000 });
const LEITURA = Object.freeze({ maxWait: 2000, timeout: 20000, isolationLevel: /** @type {const} */ ('RepeatableRead') });
/** Unidades com achados a mais que cabem no cursor; acima disso, as que já estão nele andam antes de abrir outra. */
const MAXIMO_A_CONTINUAR = 10;

/**
 * A transação de leitura de uma unidade: nada grava, cada instrução tem tempo máximo, plano próprio para os parâmetros e
 * sem JIT (como a reconciliação do estoque). Entrega também a hora do banco no início dela.
 * @template T @param {(tx: any, verificadoEm: Date) => Promise<T>} fn @param {number} [instrucaoMs] @returns {Promise<T>}
 */
export const emLeituraDoDiagnostico = (fn, instrucaoMs = ORCAMENTO_PADRAO.instrucaoMs) =>
  emTransacao(LEITURA, async (tx) => {
    await tx.$queryRaw`SET TRANSACTION READ ONLY`;
    const [c] = /** @type {Array<{ agora: Date }>} */ (await tx.$queryRaw`SELECT now() AS agora, set_config('statement_timeout', ${`${Math.trunc(instrucaoMs)}ms`}, true),
      set_config('plan_cache_mode', 'force_custom_plan', true), set_config('jit', 'off', true)`);
    return fn(tx, c.agora);
  });

// ─── cursor ─────────────────────────────────────────────────────────────────
const VERSAO_CURSOR = 1;
const cursorAssinado = criarCursorAssinado({ sal: 'maike-diagnostico-integridade', rotulo: 'maike-diagnostico-integridade-cursor:v1', tamanhoMaximo: TAMANHO_MAXIMO_CURSOR });
/**
 * O que viaja assinado: `i` próxima unidade a abrir; `q` [unidade, posição] das que têm mais achados; `e` as que
 * falharam; `p` as que não viram tudo; `n` achados até aqui; `c` chamadas; `t0` início da varredura; `t` esta chamada.
 * @typedef {{ v: number, i: number, q: Array<[number, string]>, e: number[], p: number[], n: number, c: number, t0: number, t: number }} Estado
 */
/** @param {string} cli @param {{ empresaId: string|null, modulo: string|null, codigo: string|null, limite: number }} f @param {readonly import('./catalogoRegras.js').Unidade[]} unidades */
const amarra = (cli, f, unidades) =>
  JSON.stringify(['diagnostico-integridade', VERSAO_CURSOR, cli, f.empresaId, f.modulo, f.codigo, f.limite, unidades.map((u) => `${u.codigo}@${u.versao}`)]);
const invalido = (/** @type {string} */ field, /** @type {string} */ reason, /** @type {string} */ mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field, reason } });

/** @param {unknown} v @returns {string|null} */
const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** As unidades do filtro. Código de outro módulo ou desconhecido → 400. @param {string|null} modulo @param {string|null} codigo */
const unidadesDoFiltro = (modulo, codigo) => {
  if (modulo !== null && !MODULOS.includes(modulo)) throw invalido('modulo', 'modulo_desconhecido', 'módulo desconhecido');
  if (codigo !== null && !CATALOGO.some((u) => u.codigo === codigo)) throw invalido('codigo', 'codigo_desconhecido', 'regra desconhecida; veja a lista em /diagnostico/integridade/regras');
  const unidades = CATALOGO.filter((u) => (modulo === null || u.modulo === modulo) && (codigo === null || u.codigo === codigo));
  if (!unidades.length) throw invalido('codigo', 'codigo_de_outro_modulo', 'esta regra é de outro módulo');
  return unidades;
};

/** O banco não respondeu (sem conexão): não é a regra que falhou. @param {unknown} erro */
const semBanco = (erro) => {
  const e = /** @type {any} */ (erro);
  return e?.name === 'PrismaClientInitializationError' || e?.name === 'PrismaClientRustPanicError' || /^P1\d{3}$/.test(String(e?.code ?? ''));
};

/**
 * @param {{ auth: import('../../shared/auth/authContext.js').AuthContext, requestId?: string }} contexto  o cliente vem SÓ daqui (R11)
 * @param {{ empresaId?: string|null, modulo?: string|null, codigo?: string|null, limite?: number, cursor?: string|null }} [filtro]
 * @param {{ orcamento?: Partial<Record<keyof typeof ORCAMENTO_PADRAO, number>>, aoFalhar?: (falha: { codigo: string, motivo: string, erro: unknown }) => void,
 *   catalogo?: readonly import('./catalogoRegras.js').Unidade[] }} [opcoes]  `aoFalhar`: para o log de quem chama; `catalogo`: só teste
 */
export const executarDiagnostico = async (contexto, filtro = {}, opcoes = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const agora = agoraDoServidor();
  const inicio = Date.now();
  const orcamento = { ...ORCAMENTO_PADRAO, ...opcoes.orcamento };
  const limite = Number.isInteger(filtro.limite) ? Math.min(Math.max(/** @type {number} */ (filtro.limite), 1), LIMITE_MAXIMO) : LIMITE_PADRAO;
  const f = { empresaId: texto(filtro.empresaId), modulo: texto(filtro.modulo), codigo: texto(filtro.codigo), limite };
  const doFiltro = opcoes.catalogo ?? unidadesDoFiltro(f.modulo, f.codigo);
  // Com uma fazenda escolhida, a regra que não sabe de que fazenda é o registro não se aplica (e isso é dito).
  const unidades = f.empresaId === null ? doFiltro : doFiltro.filter((u) => u.porFazenda);
  const amarrado = amarra(cli, f, unidades);
  /** @type {Estado|null} */
  let anterior = null;
  if (filtro.cursor !== undefined && filtro.cursor !== null) {
    anterior = cursorAssinado.abrir(filtro.cursor, amarrado);
    if (!anterior || anterior.v !== VERSAO_CURSOR || !instanteDoCursorVale(anterior.t, agora.getTime())) {
      throw invalido('cursor', 'cursor_invalido', 'cursor do diagnóstico inválido; recomece sem cursor');
    }
  }
  if (f.empresaId !== null) await exigirEmpresaDoTenant(getPrismaClient(), cli, f.empresaId);

  const prazoMs = inicio + orcamento.tempoMs;
  let proxima = anterior?.i ?? 0;
  /** @type {Array<[number, string]>} */
  let aContinuar = anterior ? [...anterior.q] : [];
  const comErro = new Set(anterior?.e ?? []);
  const parciais = new Set(anterior?.p ?? []);
  /** Já rodaram nesta chamada. */
  const rodadas = new Set();
  /** @type {any[]} */
  const achados = [];
  /** @type {Array<{ codigo: string, motivo: string }>} */
  const errosDaChamada = [];
  /** @type {Array<{ codigo: string, motivo: string }>} */
  const parciaisDaChamada = [];
  let interrompidaPor = /** @type {null|'tempo'} */ (null);

  /** A próxima a rodar: uma nova, enquanto couber no cursor; senão, uma já começada que ainda não rodou agora. @returns {[number, string|null]|null} */
  const escolher = () => (proxima < unidades.length && aContinuar.length < MAXIMO_A_CONTINUAR ? [proxima, null] : aContinuar.find(([i]) => !rodadas.has(i)) ?? null);

  for (let vez = escolher(); vez; vez = escolher()) {
    if (rodadas.size > 0 && Date.now() >= prazoMs) {
      interrompidaPor = 'tempo';
      break;
    }
    const [indice, desde] = vez;
    const unidade = unidades[indice];
    rodadas.add(indice);
    if (desde === null) proxima = indice + 1;
    else aContinuar = aContinuar.filter(([i]) => i !== indice);
    try {
      const r = await emLeituraDoDiagnostico(async (tx, verificadoEm) => ({
        verificadoEm,
        ...(await unidade.executar(tx, { contexto, clienteId: cli, empresaId: f.empresaId, desde, limite, prazoMs, agora })),
      }), orcamento.instrucaoMs);
      const verificado_em = r.verificadoEm.toISOString();
      for (const a of r.achados) {
        achados.push({
          codigo: a.codigo, versao: unidade.versao, modulo: unidade.modulo, propriedade_id: a.empresa_id, entidade: a.entidade, registro_id: a.registro_id,
          gravidade: a.gravidade, certeza: a.certeza, motivo: a.motivo, regra: unidade.regra, esperado: a.esperado, encontrado: a.encontrado, verificado_em, recomendacao: unidade.recomendacao,
        });
      }
      if (r.proximo !== null) aContinuar.push([indice, r.proximo]);
      if (r.parcial) {
        parciais.add(indice);
        parciaisDaChamada.push({ codigo: unidade.codigo, motivo: r.parcial });
      }
    } catch (erro) {
      if (semBanco(erro)) throw erro;
      const motivo = instrucaoCancelada(erro) || (erro instanceof AppError && erro.code === 'CONCURRENCY_CONFLICT') ? 'tempo_esgotado' : 'falha_na_regra';
      comErro.add(indice);
      errosDaChamada.push({ codigo: unidade.codigo, motivo });
      opcoes.aoFalhar?.({ codigo: unidade.codigo, motivo, erro });
    }
  }

  const codigo = (/** @type {number} */ i) => unidades[i].codigo;
  const fim = proxima >= unidades.length && !aContinuar.length;
  const total = (anterior?.n ?? 0) + achados.length;
  const chamadas = (anterior?.c ?? 0) + 1;
  const t0 = anterior?.t0 ?? agora.getTime();
  const integra = fim && comErro.size === 0 && parciais.size === 0;
  return {
    cliente_id: cli,
    escopo: { empresa_id: f.empresaId, modulo: f.modulo, codigo: f.codigo, limite },
    gerado_em: agora.toISOString(),
    resumo: {
      // INCOMPLETO: continua no cursor. INCONCLUSIVO: acabou, mas alguma regra falhou ou não viu tudo (nunca "sem achados").
      situacao: !fim ? 'INCOMPLETO' : !integra ? 'INCONCLUSIVO' : total ? 'COM_ACHADOS' : 'SEM_ACHADOS',
      achados: achados.length,
      por_gravidade: Object.fromEntries(GRAVIDADES.map((g) => [g, achados.filter((a) => a.gravidade === g).length])),
    },
    cobertura: {
      completa: integra,
      regras_executadas: [...rodadas].map(codigo),
      com_erro: errosDaChamada,
      parciais: parciaisDaChamada,
      regras_com_mais_achados: aContinuar.map(([i]) => codigo(i)),
      regras_pendentes: unidades.slice(proxima).map((u) => u.codigo),
      regras_sem_fazenda: f.empresaId === null ? [] : doFiltro.filter((u) => !u.porFazenda).map((u) => u.codigo),
      interrompida_por: interrompidaPor,
      proximo_cursor: fim ? null : cursorAssinado.codificar({ v: VERSAO_CURSOR, i: proxima, q: aContinuar, e: [...comErro], p: [...parciais], n: total, c: chamadas, t0, t: agora.getTime() }, amarrado),
      varredura: { chamadas, iniciada_em: new Date(t0).toISOString(), achados: total, regras_com_erro: [...comErro].map(codigo), regras_parciais: [...parciais].map(codigo) },
    },
    achados,
  };
};
