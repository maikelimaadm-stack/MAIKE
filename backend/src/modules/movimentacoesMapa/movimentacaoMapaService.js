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
import { movimentoExigeCancelamento, rejeitarCamposReservados } from '../../shared/operacional/protecaoOperacional.js';
import { MARCADOR_JUNCAO_LEGADO, TIPO_JUNCAO } from './juncaoConstantes.js';
import {
  listarRegistros,
  buscarRegistro,
  inserirRegistro,
  buscarNomesDeAreas,
  listarHistoricoPagina,
  contarHistorico,
} from './movimentacaoMapaRepository.js';
import { normalizarLimite } from '../../shared/pagination/keysetCursor.js';
import { codificarCursorHistorico, decodificarCursorHistorico, hashDoEscopo, ORDEM_HISTORICO } from './historicoCursorV2.js';

const ENTIDADE = 'MovimentacaoMapa';
const erroNaoEncontrado = () => new AppError('MOVIMENTACAOMAPA_NOT_FOUND', 'MovimentacaoMapa não encontrado');

/** Pares id → nome de área gravados no documento da movimentação. */
const CAMPOS_DE_AREA = Object.freeze([
  ['area_origem_id', 'area_origem_nome'],
  ['area_destino_id', 'area_destino_nome'],
  ['area_id', 'area_nome'],
]);

/**
 * O id da área é a fonte de verdade; o nome é cópia de leitura. O cliente
 * mandava o nome a partir de um cache local que podia não ter a área recém-
 * criada, e gravava `area_destino_nome: ""` com o id certo. Aqui o nome vem
 * do banco (mesmo tenant e empresa). Id que não resolve fica como veio: não
 * recusa histórico nem fila offline, só não inventa nome.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {Record<string, any>} documento já montado (`montarDocumento`)
 */
const comNomesDeAreaResolvidos = async (tx, clienteId, documento) => {
  const dados = documento.dados && typeof documento.dados === 'object' ? documento.dados : {};
  const ids = [
    ...new Set(
      CAMPOS_DE_AREA.map(([campoId]) => dados[campoId]).filter((id) => typeof id === 'string' && id.trim() !== '')
    ),
  ];
  if (!ids.length) return documento;
  const nomes = await buscarNomesDeAreas(tx, clienteId, documento.empresa_id, ids);
  const resolvidos = { ...dados };
  for (const [campoId, campoNome] of CAMPOS_DE_AREA) {
    const nome = nomes.get(dados[campoId]);
    if (nome) resolvidos[campoNome] = nome;
  }
  return { ...documento, dados: resolvidos };
};

const semAcento = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();

/**
 * R2C-P1 (D-PROD-104): o POST genérico nunca grava junção. Recusa o tipo, o
 * legado ('Entrada' com motivo 'Junção de Lotes') e o marcador de snapshot do
 * navegador antigo. Outras entradas legítimas passam. Etapa 3B-1 (D-PROD-408):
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
    const dados = await comNomesDeAreaResolvidos(tx, auth.clienteId, montarDocumento(auth.clienteId, entrada));
    // Lote excluído do cadastro não recebe registro novo (MAIKE-LOTES-R1).
    // PR174-R2: empresa no ledger → só comando certificado (antes de gravar/auditar).
    await exigirFatoGenericoForaDoLedger(tx, auth.clienteId, [dados], 'MovimentacaoMapa');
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

export const criarEmLote = async (contexto, registros) => {
  const auth = exigirAuthContext(contexto?.auth);
  if (!Array.isArray(registros) || registros.length === 0) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'lista vazia');
  }
  registros.forEach(rejeitarCamposReservados);
  registros.forEach(rejeitarJuncaoGenerica);
  const prisma = getPrismaClient();
  const criados = await prisma.$transaction(async (tx) => {
    const saida = [];
    for (const entrada of registros) {
      const dados = await comNomesDeAreaResolvidos(tx, auth.clienteId, montarDocumento(auth.clienteId, entrada));
      // Lote excluído do cadastro não recebe registro novo (MAIKE-LOTES-R1).
      await exigirFatoGenericoForaDoLedger(tx, auth.clienteId, [dados], 'MovimentacaoMapa');
      await exigirLotesDosDocumentos(tx, auth.clienteId, [dados.dados]);
      const registro = await inserirRegistro(tx, dados);
      saida.push(registro);
    }
    return saida;
  });
  return criados.map(documentoComoPublico);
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

