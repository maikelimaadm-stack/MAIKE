/**
 * Serviço de MovimentacaoMapa (P5.5).
 */
import { exigirLotesDosDocumentos } from '../../shared/lotes/loteVivo.js';
import { exigirFatoGenericoForaDoLedger } from '../rebanhoLedger/rebanhoLedgerGuardaGenerica.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { documentoComoPublico, montarDocumento } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { exigirEmpresaDosDocumentos } from '../../shared/jsonDocument/empresaDoDocumento.js';
import { movimentoExigeCancelamento, rejeitarCamposReservados } from '../../shared/operacional/protecaoOperacional.js';
import { MARCADOR_JUNCAO_LEGADO, TIPO_JUNCAO } from './juncaoConstantes.js';
import {
  listarRegistros,
  buscarRegistro,
  inserirRegistro,
  listarHistoricoPagina,
  contarHistorico,
} from './movimentacaoMapaRepository.js';
import { normalizarLimite } from '../../shared/pagination/keysetCursor.js';
import { codificarCursorHistorico, decodificarCursorHistorico, hashDoEscopo, ORDEM_HISTORICO } from './historicoCursorV2.js';

const ENTIDADE = 'MovimentacaoMapa';
const erroNaoEncontrado = () => new AppError('MOVIMENTACAOMAPA_NOT_FOUND', 'MovimentacaoMapa não encontrado');

const semAcento = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();

/**
 * R2C-P1 (D-PROD-104): o POST genérico nunca grava junção. Recusa o tipo, o
 * legado ('Entrada' com motivo 'Junção de Lotes') e o marcador de snapshot do
 * navegador antigo. Outras entradas legítimas passam. Etapa 3B-1 (D-PROD-410):
 * o comando de junção também saiu — no modelo pasto × categoria o grupo igual
 * na mesma área já é um só.
 * @param {unknown} entrada
 */
export const rejeitarJuncaoGenerica = (entrada) => {
  if (!entrada || typeof entrada !== 'object') return;
  const e = /** @type {Record<string, unknown>} */ (entrada);
  const ehJuncao =
    semAcento(e.tipo) === semAcento(TIPO_JUNCAO) ||
    semAcento(e.motivo) === semAcento(TIPO_JUNCAO) ||
    (typeof e.observacoes === 'string' && e.observacoes.includes(MARCADOR_JUNCAO_LEGADO));
  if (ehJuncao) {
    throw new AppError('JUNCAO_SOMENTE_POR_COMANDO', 'junção de lotes não existe mais: o grupo igual no mesmo pasto já é um só (nada foi gravado)', {
      details: { comando: null },
    });
  }
};

export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarRegistros(auth.clienteId, filtros);
  return registros.map(documentoComoPublico);
};

/** Página do histórico: padrão 100, teto 200 por requisição. */
export const HISTORICO_LIMITE_PADRAO = 100;
export const HISTORICO_LIMITE_MAXIMO = 200;

const textoOuNulo = (valor) => (typeof valor === 'string' && valor.trim() ? valor.trim() : null);
const listaDeTextos = (valor) =>
  [...new Set((Array.isArray(valor) ? valor : valor == null ? [] : [valor]).map(textoOuNulo).filter(Boolean))];

/**
 * Item público do histórico: o documento + as duas datas do H2 (D-PROD-123).
 * `historico_ocorrencia` é 'YYYY-MM-DD' ou null ("não informada" — nunca uma
 * data inventada); `historico_registrado_em` é o instante real do registro.
 * Calculados no servidor a cada leitura: um valor homônimo em `dados` nunca vence.
 * @param {Record<string, any>} linha
 */
export const itemDoHistorico = (linha) => ({
  ...documentoComoPublico(linha),
  historico_ocorrencia: linha.h_ocorrencia ?? null,
  historico_ocorrencia_origem: linha.h_origem ?? null,
  historico_registrado_em: linha.h_registrado instanceof Date ? linha.h_registrado.toISOString() : linha.h_registrado ?? null,
});

/**
 * Histórico paginado (só leitura) — D-PROD-94; ordem por ocorrência — D-PROD-123.
 *
 * O tenant é o do token; `empresa_id` é filtro de escopo DENTRO do tenant,
 * nunca autoridade (empresa de outro tenant devolve conjunto vazio). Envelope
 * keyset com `total`, para a tela nunca afirmar completude que não tem.
 *
 * Ordem global determinística (tem_ocorrencia, ocorrência, registrado,
 * createdAt, id — tudo DESC), aplicada no SQL a TODO o conjunto filtrado: a
 * página N é sempre o pedaço N da mesma ordem, nunca uma página reordenada no
 * navegador. Cursor v2 assinado e preso ao escopo (`historicoCursorV2.js`).
 *
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} query
 */
export const listarHistorico = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const empresaId = textoOuNulo(query.empresa_id);
  if (!empresaId) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'empresa_id é obrigatório', { details: { field: 'empresa_id', reason: 'required' } });
  }
  const escopo = {
    empresaId,
    areaId: textoOuNulo(query.area_id),
    loteIds: listaDeTextos(query.lote_ids),
    lotesNomesLegado: listaDeTextos(query.lote_nomes).map((nome) => nome.toLowerCase()),
  };
  const hash = hashDoEscopo(auth.clienteId, escopo);
  const cursorBruto = textoOuNulo(query.cursor);
  const cursor = cursorBruto ? decodificarCursorHistorico(cursorBruto, hash) : null;
  const limit = normalizarLimite(query.limit, { padrao: HISTORICO_LIMITE_PADRAO, maximo: HISTORICO_LIMITE_MAXIMO });
  const filtro = { ...escopo, cursor, limit };
  const [registros, total] = await Promise.all([listarHistoricoPagina(auth.clienteId, filtro), contarHistorico(auth.clienteId, filtro)]);
  const hasMore = registros.length > limit;
  const pagina = hasMore ? registros.slice(0, limit) : registros;
  const ultimo = pagina[pagina.length - 1];
  return {
    items: pagina.map(itemDoHistorico),
    next_cursor:
      hasMore && ultimo
        ? codificarCursorHistorico({ ocorrencia: ultimo.h_ocorrencia ?? null, registrado_em: ultimo.h_registrado, createdAt: ultimo.createdAt, id: ultimo.id }, hash)
        : null,
    has_more: hasMore,
    total,
    limit,
    ordem: ORDEM_HISTORICO,
  };
};

export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  rejeitarCamposReservados(entrada);
  rejeitarJuncaoGenerica(entrada);
  const prisma = getPrismaClient();
  const criado = await prisma.$transaction(async (tx) => {
    // Sobras 3C/5 (D-PROD-416): só a renomeação informativa passa; o nome de área resolvido pelo id saiu junto com o
    // fato material (o documento informativo não leva área).
    const dados = montarDocumento(auth.clienteId, entrada);
    // PR174-R2: fato material → 409 (com ledger: só comando certificado; sem ledger: inativo), antes de gravar/auditar.
    await exigirFatoGenericoForaDoLedger(tx, auth.clienteId, [dados], 'MovimentacaoMapa');
    await exigirEmpresaDosDocumentos(tx, auth.clienteId, [dados]);
    // Lote excluído do cadastro não recebe registro novo (MAIKE-LOTES-R1).
    await exigirLotesDosDocumentos(tx, auth.clienteId, [dados.dados]);
    const registro = await inserirRegistro(tx, dados);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: ENTIDADE, entidadeId: registro.id, dadosNovos: documentoComoPublico(registro) },
      tx
    );
    return registro;
  });
  return documentoComoPublico(criado);
};

/**
 * R2A (D-PROD-99): movimento do mapa muda saldo/posição de lote. Não se reescreve
 * por PATCH — o caminho é `POST /movimentacoes-mapa/:id/cancelamento`.
 * Outro tenant continua recebendo 404 (sem revelar existência).
 */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  void entrada;
  const existente = await buscarRegistro(auth.clienteId, id);
  if (!existente) throw erroNaoEncontrado();
  throw movimentoExigeCancelamento(ENTIDADE);
};

/** R2A (D-PROD-99): idem para DELETE — nada é removido. */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const existente = await buscarRegistro(auth.clienteId, id);
  if (!existente) throw erroNaoEncontrado();
  throw movimentoExigeCancelamento(ENTIDADE);
};

