/**
 * Os módulos criados no MAK Studio vistos pelo resto da plataforma (D-PROD-741): cada um é uma fonte de dados e uma origem
 * de fatos. A lista é montada por pessoa, com a permissão dela no módulo e nos campos, relida a cada vez; só entram a
 * versão publicada para todos e os registros reais, nunca os de teste. SOMENTE LEITURA.
 */
import { Prisma } from '@prisma/client';

import { EVENTOS_DO_STUDIO, assinaturaDoIndice, corteDaCondicao, diaDoRegistro, etapasDe, fatosDoModulo, fonteDoModulo, indiceDoRegistro, leitorDasLinhas, podeVerCampo } from '../../../../compartilhado/makStudio/index.js';
import { ENTIDADE_DO_REGISTRO, comNomesDeHoje, recebe } from '../../../../compartilhado/makStudio/servico/index.js';
import { somarDias } from '../../../../compartilhado/plataforma/index.js';
import { normalizarFusoIana } from '../../modules/rebanhoLedger/rebanhoLedgerTempo.js';
import { CATALOGO } from '../../catalogoSistema/catalogoSistema.js';
import { grandeDemais } from '../catalogoDados/leitorFonte.js';
import { LIMITE_MAXIMO, codificarCursor, decodificarCursor } from '../../centralEventos/centralEventos.js';
import { lerAcesso } from './acesso.js';
import { lancamentoDe } from './lancarNoModulo.js';
import { acessoDoStudio, temTabelasDoStudio } from './acessoStudio.js';
import { studioLigadoPara } from './studioLigado.js';

const PAGINA = 2_000;
/** Aqui só sai do banco o que o relatório usa: cabe mais do que nas outras listas (100 mil registros em 2 segundos, D-PROD-867). */
const LIMITE_DO_MODULO = 120_000;
const CADASTROS = CATALOGO.cadastros.map((/** @type {any} */ c) => c.id);
/** Há registro com o índice de uma versão que o montava de outro jeito? @param {any} db @param {string} cliente_id @param {any} m */
const indiceAtrasado = async (db, cliente_id, m) => {
  const usadas = (await db.registroStudio.groupBy({ by: ['versao_indice'], where: { cliente_id, definicao_id: m.id, ambiente: 'real', excluido_em: null } })).map((/** @type {any} */ x) => x.versao_indice).filter((/** @type {number} */ n) => n !== m.versao);
  if (!usadas.length) return false;
  const docs = await db.definicaoVersao.findMany({ where: { cliente_id, definicao_id: m.id, numero: { in: usadas } }, select: { documento: true } });
  return docs.length < usadas.length || docs.some((/** @type {any} */ v) => assinaturaDoIndice(v.documento) !== assinaturaDoIndice(m.documento));
};
const meiaNoite = (/** @type {string} */ dia) => new Date(`${dia}T00:00:00.000Z`);
/** @param {import('../../../../compartilhado/makStudio/fonte.js').CorteNoIndice} c */
const noBanco = ({ campo_id, codigo, numero, data }) => ({
  campo_id, ...(codigo ? { codigo: { in: codigo } } : {}), ...(numero ? { numero } : {}), ...(data ? { data: Object.fromEntries(Object.entries(data).map(([k, dia]) => [k, meiaNoite(dia)])) } : {}),
});

/** Cada campo do módulo que se pede ao banco leva dois argumentos; a função aceita cem. */
const CAMPOS_POR_VEZ = 50;
/**
 * Do documento guardado, só o que estas colunas usam: o resto não sai do banco. @param {any} documento @param {string[]|null} colunas
 */
const valoresPedidos = (documento, colunas) => {
  const etapa = etapasDe(documento)?.campo;
  const pedidos = colunas && documento.campos.map((/** @type {any} */ c) => String(c.id)).filter((/** @type {string} */ id) => id === etapa || colunas.some((x) => x === id || x === `${id}_nome` || x === `${id}_dia`));
  if (!pedidos || pedidos.length > CAMPOS_POR_VEZ) return Prisma.sql`valores`;
  return pedidos.length ? Prisma.sql`jsonb_build_object(${Prisma.join(pedidos.map((/** @type {string} */ id) => Prisma.sql`${id}::text, valores->${id}::text`))})` : Prisma.sql`'{}'::jsonb`;
};

/**
 * Os módulos que a pessoa vê nesta fazenda, com o documento em vigor. Sem fazenda (montar ou publicar, que valem para o
 * cliente inteiro), os que ela vê em alguma. @param {any} tx @param {any} contexto @param {string|null} empresaId
 */
export const modulosDe = async (tx, contexto, empresaId) => {
  const pessoa = await lerAcesso(contexto, tx);
  const acesso = acessoDoStudio(pessoa);
  const onde = empresaId ? [empresaId] : pessoa.empresas.map((e) => e.id);
  if (!studioLigadoPara(acesso.usuario.id) || !(await temTabelasDoStudio(tx))) return { acesso, modulos: [] };
  const cliente_id = acesso.clienteId;
  const definicoes = (await tx.definicao.findMany({ where: { cliente_id, tipo: 'modulo', situacao: 'publicado', versao_real: { not: null } }, select: { id: true, tipo: true, nome: true, situacao: true, versao: true, versao_teste: true, versao_real: true, acesso: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] }))
    .filter((/** @type {any} */ d) => onde.some((e) => recebe(d, acesso, e, 'real')) && acesso.acoesDoModulo(d.id).includes('visualizar'));
  const versoes = definicoes.length ? await tx.definicaoVersao.findMany({ where: { cliente_id, OR: definicoes.map((/** @type {any} */ d) => ({ definicao_id: d.id, numero: d.versao_real })) }, select: { definicao_id: true, numero: true, documento: true } }) : [];
  return { acesso, modulos: definicoes.map((/** @type {any} */ d) => ({ id: d.id, versao: d.versao_real, documento: versoes.find((/** @type {any} */ v) => v.definicao_id === d.id)?.documento })).filter((/** @type {any} */ m) => m.documento) };
};

/** O dia de um instante no fuso da fazenda. @param {any} db @param {string} cliente_id @param {string} id @returns {Promise<(instante: string) => string>} */
export const diaDaFazenda = async (db, cliente_id, id) => {
  const fuso = normalizarFusoIana((await db.empresa.findUnique({ where: { cliente_id_id: { cliente_id, id } }, select: { fuso_horario: true } }))?.fuso_horario) || 'UTC';
  // Um formatador só para a leitura inteira: criar um por linha custa mais que o banco.
  const relogio = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, numberingSystem: 'latn', calendar: 'gregory', year: 'numeric', month: '2-digit', day: '2-digit' });
  return (v) => relogio.format(new Date(v));
};

/**
 * As fontes `studio.<id>` de uma pessoa numa fazenda, no contrato das fontes calculadas. Os cancelados ficam de fora.
 * Não levam `exige`: a lista já é só do que ela pode ver, e a leitura só vale para o cliente e a fazenda em que nasceu.
 * Sem fazenda, servem para conferir um documento, nunca para ler. `exportavel`: ela pode tirar os registros do sistema;
 * `lancar`: o que uma automação dela pode pôr num registro novo.
 * @param {any} tx @param {any} contexto @param {string|null} empresaId
 */
export const fontesDoStudio = async (tx, contexto, empresaId) => {
  const { acesso, modulos } = await modulosDe(tx, contexto, empresaId);
  return modulos.map((/** @type {any} */ m) => {
    const grupos = acesso.gruposDoModulo(m.id);
    const fonte = /** @type {any} */ (fonteDoModulo(m, grupos, CADASTROS));
    /** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
    const ler = async ({ tx: db, clienteId, empresaId: fazenda, periodo, recorte, limite, registros = null, hoje, condicao = null, campos = null }) => {
      if (clienteId !== acesso.clienteId || fazenda !== empresaId) throw new Error('fonte do MAK Studio lida fora do cliente ou da fazenda em que foi montada');
      const daData = periodo?.campo ?? fonte.data;
      const noIndice = m.documento.campos.some((/** @type {any} */ c) => c.id === daData && c.tipo === 'data' && (c.filtro === true || c.ordenavel === true));
      const ate = periodo && somarDias(periodo.ate, 1);
      const diaDe = await diaDaFazenda(db, clienteId, fazenda);
      const recortes = Object.entries(recorte);
      const corte = condicao ? corteDaCondicao(m.documento, condicao, hoje) : null;
      // Enquanto o índice de uma versão nova não fica pronto, quem confere é o próprio registro: mais lento, mas não falta nenhum.
      const semIndice = ((periodo && noIndice) || recortes.length > 0 || corte) && (await indiceAtrasado(db, clienteId, m));
      const daqui = { cliente_id: clienteId, definicao_id: m.id, empresa_id: fazenda, ambiente: 'real' };
      // Com o escopo inteiro também no índice: é por ele que o índice começa, e sem ele o banco varria a tabela (D-PROD-867).
      const indice = (/** @type {Record<string, any>} */ x) => ({ indice: { some: { ...daqui, ...x } } });
      const doCorte = (/** @type {any} */ c) => (c.e ? { AND: c.e.map(doCorte) } : c.ou ? { OR: c.ou.map(doCorte) } : c.situacao ? { situacao: { in: c.situacao } } : indice(noBanco(c.indice)));
      const where = {
        ...daqui, excluido_em: null,
        // Quem pede pelo código veio de outro registro: a venda continua sendo daquele cliente, mesmo cancelado.
        ...(registros ? { id: { in: registros } } : { situacao: { not: 'cancelado' } }),
        AND: semIndice ? [] : [
          ...(periodo && noIndice ? [indice({ campo_id: daData, data: { ...(periodo.de ? { gte: meiaNoite(periodo.de) } : {}), lt: meiaNoite(ate) } })] : []),
          ...recortes.map(([campo_id, codigo]) => indice({ campo_id, codigo })), ...(corte ? [doCorte(corte)] : []),
        ],
      };
      const outros = {
        lerDefinicao: (/** @type {string} */ id) => db.definicao.findFirst({ where: { cliente_id: clienteId, id }, select: { id: true, versao_teste: true, versao_real: true } }),
        lerVersoes: (/** @type {any[]} */ quais) => db.definicaoVersao.findMany({ where: { cliente_id: clienteId, OR: quais }, select: { documento: true } }),
        lerRegistros: (/** @type {string[]} */ ids) => db.registroStudio.findMany({ where: { cliente_id: clienteId, id: { in: ids } }, select: { id: true, definicao_id: true, numero: true, valores: true } }),
      };
      // Primeiro quais são, de uma vez; depois cada página pelo código, sem repetir a procura.
      const todos = await db.registroStudio.findMany({ where, select: { id: true }, orderBy: { id: 'asc' } });
      // O índice já disse o dia: cada um deles é uma linha, e o que não cabe nem se lê.
      if (!semIndice && (!periodo || noIndice) && todos.length >= limite) throw grandeDemais(fonte.nome, limite - 1);
      const lerLinha = leitorDasLinhas(m.documento, grupos, diaDe, campos);
      const soOs = valoresPedidos(m.documento, campos && [...campos, ...(daData ? [daData] : []), ...Object.keys(recorte)]);
      /** @type {any[]} */
      const linhas = [];
      for (let i = 0; i < todos.length; i += PAGINA) {
        const ids = todos.slice(i, i + PAGINA).map((/** @type {any} */ r) => r.id);
        const pagina = (await db.$queryRaw`SELECT id, numero, situacao, (${soOs})::text AS texto, criado_em, alterado_em FROM "RegistroStudio" WHERE cliente_id = ${clienteId} AND id = ANY(${ids}::text[]) ORDER BY id`)
          .map(({ texto, ...r }) => ({ ...r, valores: JSON.parse(texto) }));
        const valores = await comNomesDeHoje(outros, m.documento, 'real', pagina.map((/** @type {any} */ r) => r.valores));
        for (const [k, r] of pagina.entries()) {
          const dia = periodo ? diaDoRegistro(m.documento, r, daData, diaDe) : null;
          if (periodo && (!dia || dia >= ate || (periodo.de && dia < periodo.de))) continue;
          if (semIndice && recortes.length) {
            const doRegistro = indiceDoRegistro(m.documento, r.valores);
            if (!recortes.every(([campo_id, codigo]) => doRegistro.some((l) => l.campo_id === campo_id && l.codigo === codigo))) continue;
          }
          linhas.push({ _id: r.id, ...lerLinha({ ...r, valores: valores[k], criado_em: r.criado_em.toISOString(), alterado_em: r.alterado_em.toISOString() }) });
          if (linhas.length >= limite) return linhas;
        }
      }
      return linhas;
    };
    const fatos = fatosDoModulo(m.id, m.documento, grupos).map((f) => ({ ...f, nome: `${fonte.nome}: ${f.nome}`, modulo: 'studio', registro: fonte.id, de: fonte.nome }));
    const lancar = acesso.acoesDoModulo(m.id).includes('novo') ? { id: m.id, versao: m.versao, documento: m.documento, grupos, ...lancamentoDe(m.documento, grupos) } : null;
    // O que a pessoa vê no próprio registro: vale também para o aposentado, que um lançamento antigo ainda cita, e para o que não vai a relatório.
    const no_registro = m.documento.campos.filter((/** @type {any} */ c) => podeVerCampo(c, grupos)).map((/** @type {any} */ c) => String(c.id));
    return Object.freeze({ ...fonte, limite: LIMITE_DO_MODULO, no_registro, documento: m.documento, lancar, registro: fonte.id, fatos, exportavel: acesso.acoesDoModulo(m.id).includes('exportar'), por_registro: true, ler });
  });
};

/** O começo do tipo de todo fato de módulo criado: `studio.<módulo>.<passo>` ou `studio.<módulo>.mudou.<campo>`. */
export const DO_STUDIO = 'studio.';
/** O passo no tipo do fato → a ação que a trilha guarda. */
const ACAO_DO_PASSO = Object.freeze(Object.fromEntries(Object.values(EVENTOS_DO_STUDIO).map((acao) => [acao.slice(acao.lastIndexOf('.') + 1), acao])));

/**
 * O que aconteceu nos módulos criados, no formato e com o cursor da central de eventos. Lê a trilha que a própria gravação
 * deixou: não há evento sem gravação nem gravação sem evento. Cada linha da trilha é um fato só: quando a pessoa pediu dois
 * que são a mesma gravação (alterou, e mudou a situação), sai o mais específico.
 * @param {any} tx @param {any} contexto
 * @param {{ empresa_id: string, tipos: readonly string[], ate: string, depois?: string|null, limite?: number }} filtro `ate`: o que aconteceu depois disto fica para a próxima leitura
 */
export const fatosDoStudio = async (tx, contexto, { empresa_id, tipos, ate, depois = null, limite = LIMITE_MAXIMO }) => {
  const cursor = decodificarCursor(depois);
  const { acesso, modulos: meus } = await modulosDe(tx, contexto, empresa_id);
  // De cada módulo, os passos e os campos pedidos que esta pessoa ainda vê.
  const pedidos = new Map(meus.flatMap((/** @type {any} */ m) => {
    const dele = fatosDoModulo(m.id, m.documento, acesso.gruposDoModulo(m.id)).filter((f) => tipos.includes(f.tipo));
    return dele.length ? [[m.id, { passos: dele.filter((f) => f.passo !== 'mudou').map((f) => f.passo), campos: dele.filter((f) => f.passo === 'mudou').map((f) => f.tipo.slice(f.tipo.lastIndexOf('.') + 1)) }]] : [];
  }));
  if (!pedidos.size) return { eventos: [], proximo: depois, completo: true };
  const quantos = Math.min(Math.max(1, limite), LIMITE_MAXIMO);
  const linhas = await tx.$queryRaw`
    SELECT a.id, a.acao, a.entidade_id, a.usuario_id, a."createdAt" AS em, r.definicao_id,
           CASE WHEN jsonb_typeof(a.dados_novos->'valores') = 'object' THEN ARRAY(SELECT jsonb_object_keys(a.dados_novos->'valores')) ELSE '{}' END AS campos
      FROM "AuditLog" a JOIN "RegistroStudio" r ON r.cliente_id = a.cliente_id AND r.id = a.entidade_id
     WHERE a.cliente_id = ${acesso.clienteId} AND a.entidade = ${ENTIDADE_DO_REGISTRO} AND a.acao = ANY(${Object.values(ACAO_DO_PASSO)})
       AND r.empresa_id = ${empresa_id} AND r.ambiente = 'real' AND r.definicao_id = ANY(${[...pedidos.keys()]})
       AND a."createdAt" <= ${new Date(ate)}
       AND (${cursor === null} OR (a."createdAt", a.id) > (${cursor?.t ?? new Date(0)}, ${cursor?.i ?? ''}))
     ORDER BY a."createdAt" ASC, a.id ASC LIMIT ${quantos}`;
  const ultima = linhas[linhas.length - 1];
  return {
    eventos: linhas.flatMap((/** @type {any} */ l) => {
      const { passos, campos } = /** @type {{ passos: string[], campos: string[] }} */ (pedidos.get(l.definicao_id));
      // Nascer não é mudar: o campo preenchido na criação não conta.
      const campo = l.acao === ACAO_DO_PASSO.criado ? undefined : campos.find((c) => l.campos.includes(c));
      const passo = passos.find((p) => ACAO_DO_PASSO[p] === l.acao);
      if (!campo && !passo) return [];
      return [{ id: l.id, tipo: `${DO_STUDIO}${l.definicao_id}.${campo ? `mudou.${campo}` : passo}`, modulo: 'studio', entidade: ENTIDADE_DO_REGISTRO, entidade_id: l.entidade_id, empresa_id, usuario_id: l.usuario_id ?? null, ocorrido_em: l.em.toISOString() }];
    }),
    proximo: ultima ? codificarCursor({ t: ultima.em.toISOString(), i: ultima.id }) : depois,
    completo: linhas.length < quantos,
  };
};
