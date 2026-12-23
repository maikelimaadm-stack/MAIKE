/**
 * Os módulos criados no MAK Studio vistos pelo resto da plataforma (D-PROD-741): cada um é uma fonte de dados e uma origem
 * de fatos. A lista é montada por pessoa, com a permissão dela no módulo e nos campos, relida a cada vez; só entram a
 * versão publicada para todos e os registros reais, nunca os de teste. SOMENTE LEITURA.
 */
import { EVENTOS_DO_STUDIO, assinaturaDoIndice, diaDoRegistro, fonteDoModulo, indiceDoRegistro, linhaDaFonte } from '../../../../compartilhado/makStudio/index.js';
import { ENTIDADE_DO_REGISTRO, recebe } from '../../../../compartilhado/makStudio/servico/index.js';
import { somarDias } from '../../../../compartilhado/plataforma/index.js';
import { normalizarFusoIana } from '../../modules/rebanhoLedger/rebanhoLedgerTempo.js';
import { CATALOGO } from '../../catalogoSistema/catalogoSistema.js';
import { ATRASO_PADRAO_SEGUNDOS, LIMITE_MAXIMO, LIMITE_PADRAO, codificarCursor, decodificarCursor } from '../../centralEventos/centralEventos.js';
import { lerAcesso } from './acesso.js';
import { acessoDoStudio, temTabelasDoStudio } from './acessoStudio.js';
import { studioLigadoPara } from './studioLigado.js';

const PAGINA = 2_000;
const CADASTROS = CATALOGO.cadastros.map((/** @type {any} */ c) => c.id);
/** Os tipos de fato, iguais para todo módulo. */
export const FATOS_DO_STUDIO = Object.freeze([...new Set(Object.values(EVENTOS_DO_STUDIO))]);
/** Há registro com o índice de uma versão que o montava de outro jeito? @param {any} db @param {string} cliente_id @param {any} m */
const indiceAtrasado = async (db, cliente_id, m) => {
  const usadas = (await db.registroStudio.groupBy({ by: ['versao_indice'], where: { cliente_id, definicao_id: m.id, ambiente: 'real', excluido_em: null } })).map((/** @type {any} */ x) => x.versao_indice).filter((/** @type {number} */ n) => n !== m.versao);
  if (!usadas.length) return false;
  const docs = await db.definicaoVersao.findMany({ where: { cliente_id, definicao_id: m.id, numero: { in: usadas } }, select: { documento: true } });
  return docs.length < usadas.length || docs.some((/** @type {any} */ v) => assinaturaDoIndice(v.documento) !== assinaturaDoIndice(m.documento));
};
const meiaNoite = (/** @type {string} */ dia) => new Date(`${dia}T00:00:00.000Z`);

/**
 * Os módulos que a pessoa vê nesta fazenda, com o documento em vigor. Sem fazenda (montar ou publicar, que valem para o
 * cliente inteiro), os que ela vê em alguma. @param {any} tx @param {any} contexto @param {string|null} empresaId
 */
const modulosDe = async (tx, contexto, empresaId) => {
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

/**
 * As fontes `studio.<id>` de uma pessoa numa fazenda, no contrato das fontes calculadas. Os cancelados ficam de fora.
 * Não levam `exige`: a lista já é só do que ela pode ver, e a leitura só vale para o cliente e a fazenda em que nasceu.
 * Sem fazenda, servem para conferir um documento, nunca para ler. `exportavel`: ela pode tirar os registros do sistema.
 * @param {any} tx @param {any} contexto @param {string|null} empresaId
 */
export const fontesDoStudio = async (tx, contexto, empresaId) => {
  const { acesso, modulos } = await modulosDe(tx, contexto, empresaId);
  return modulos.map((/** @type {any} */ m) => {
    const grupos = acesso.gruposDoModulo(m.id);
    const fonte = /** @type {any} */ (fonteDoModulo(m, grupos, CADASTROS));
    /** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
    const ler = async ({ tx: db, clienteId, empresaId: fazenda, periodo, recorte, limite }) => {
      if (clienteId !== acesso.clienteId || fazenda !== empresaId) throw new Error('fonte do MAK Studio lida fora do cliente ou da fazenda em que foi montada');
      const daData = periodo?.campo ?? fonte.data;
      const noIndice = m.documento.campos.some((/** @type {any} */ c) => c.id === daData && c.tipo === 'data' && (c.filtro === true || c.ordenavel === true));
      const ate = periodo && somarDias(periodo.ate, 1);
      const fuso = normalizarFusoIana((await db.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: fazenda } }, select: { fuso_horario: true } }))?.fuso_horario) || 'UTC';
      // Um formatador só para a leitura inteira: criar um por linha custa mais que o banco.
      const relogio = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, numberingSystem: 'latn', calendar: 'gregory', year: 'numeric', month: '2-digit', day: '2-digit' });
      const diaDe = (/** @type {string} */ v) => relogio.format(new Date(v));
      const recortes = Object.entries(recorte);
      // Enquanto o índice de uma versão nova não fica pronto, quem confere é o próprio registro: mais lento, mas não falta nenhum.
      const semIndice = ((periodo && noIndice) || recortes.length > 0) && (await indiceAtrasado(db, clienteId, m));
      const where = {
        cliente_id: clienteId, definicao_id: m.id, empresa_id: fazenda, ambiente: 'real', excluido_em: null, situacao: { not: 'cancelado' },
        AND: semIndice ? [] : [
          ...(periodo && noIndice ? [{ indice: { some: { campo_id: daData, data: { ...(periodo.de ? { gte: meiaNoite(periodo.de) } : {}), lt: meiaNoite(ate) } } } }] : []),
          ...recortes.map(([campo_id, codigo]) => ({ indice: { some: { campo_id, codigo } } })),
        ],
      };
      /** @type {any[]} */
      const linhas = [];
      for (let depois = null; ;) {
        const pagina = await db.registroStudio.findMany({
          where, select: { id: true, numero: true, situacao: true, valores: true, criado_em: true, alterado_em: true }, orderBy: { id: 'asc' }, take: PAGINA, ...(depois ? { cursor: { id: depois }, skip: 1 } : {}),
        });
        for (const r of pagina) {
          const dia = periodo ? diaDoRegistro(m.documento, r, daData, diaDe) : null;
          if (periodo && (!dia || dia >= ate || (periodo.de && dia < periodo.de))) continue;
          if (semIndice && recortes.length) {
            const doRegistro = indiceDoRegistro(m.documento, r.valores);
            if (!recortes.every(([campo_id, codigo]) => doRegistro.some((l) => l.campo_id === campo_id && l.codigo === codigo))) continue;
          }
          linhas.push(linhaDaFonte(m.documento, { ...r, criado_em: r.criado_em.toISOString(), alterado_em: r.alterado_em.toISOString() }, grupos, diaDe));
          if (linhas.length >= limite) return linhas;
        }
        if (pagina.length < PAGINA) return linhas;
        depois = pagina[pagina.length - 1].id;
      }
    };
    return Object.freeze({ ...fonte, exportavel: acesso.acoesDoModulo(m.id).includes('exportar'), ler });
  });
};

/**
 * O que aconteceu nos módulos criados, no formato e com o cursor da central de eventos, mais o `modulo_id`. Lê a trilha que
 * a própria gravação deixou: não há evento sem gravação nem gravação sem evento.
 * @param {any} tx @param {any} contexto
 * @param {{ empresa_id: string, modulos?: string[]|null, tipos?: string[]|null, depois?: string|null, limite?: number, atraso_segundos?: number }} filtro
 */
export const fatosDoStudio = async (tx, contexto, { empresa_id, modulos = null, tipos = null, depois = null, limite = LIMITE_PADRAO, atraso_segundos = ATRASO_PADRAO_SEGUNDOS }) => {
  const cursor = decodificarCursor(depois);
  const { acesso, modulos: meus } = await modulosDe(tx, contexto, empresa_id);
  const ids = meus.map((/** @type {any} */ m) => m.id).filter((/** @type {string} */ id) => !modulos || modulos.includes(id));
  const acoes = FATOS_DO_STUDIO.filter((t) => !tipos || tipos.includes(t));
  if (!ids.length || !acoes.length) return { eventos: [], proximo: depois };
  const quantos = Math.min(Math.max(1, limite), LIMITE_MAXIMO);
  // Só o que já passou do atraso de segurança: quem lê pelo cursor não pula a gravação que confirmou depois.
  const linhas = await tx.$queryRaw`
    SELECT a.id, a.acao, a.entidade_id, a.usuario_id, a."createdAt" AS em, r.definicao_id
      FROM "AuditLog" a JOIN "RegistroStudio" r ON r.cliente_id = a.cliente_id AND r.id = a.entidade_id
     WHERE a.cliente_id = ${acesso.clienteId} AND a.entidade = ${ENTIDADE_DO_REGISTRO} AND a.acao = ANY(${acoes})
       AND r.empresa_id = ${empresa_id} AND r.ambiente = 'real' AND r.definicao_id = ANY(${ids})
       AND a."createdAt" <= now() - make_interval(secs => ${atraso_segundos}::int)
       AND (${cursor === null} OR (a."createdAt", a.id) > (${cursor?.t ?? new Date(0)}, ${cursor?.i ?? ''}))
     ORDER BY a."createdAt" ASC, a.id ASC LIMIT ${quantos}`;
  const ultima = linhas[linhas.length - 1];
  return {
    eventos: linhas.map((/** @type {any} */ l) => ({ id: l.id, tipo: l.acao, modulo: 'studio', modulo_id: l.definicao_id, entidade: ENTIDADE_DO_REGISTRO, entidade_id: l.entidade_id, empresa_id, usuario_id: l.usuario_id ?? null, ocorrido_em: l.em.toISOString() })),
    proximo: ultima ? codificarCursor({ t: ultima.em.toISOString(), i: ultima.id }) : depois,
    completo: linhas.length < quantos,
  };
};
