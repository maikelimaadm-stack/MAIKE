/**
 * Serviço de LancamentoTarefa e histórico (P5.3, D-PROD-49).
 *
 * D-PROD-392 (fatia 2): o PATCH de campos não muda mais `status`, `data_inicio` nem `data_conclusao` — as transições
 * são do endpoint de ações (tarefaAcoesService). O `status` que o app antigo ainda manda no PATCH vira a ação
 * equivalente quando a transição existe; sem transição, é ignorado. Responsáveis (vários), prazo com hora, autor no
 * histórico, "atrasada", tempo trabalhado e as contagens de comentários e anexos.
 */

import { consultarMudancas } from '../../shared/sincronizacao/mudancasIncrementais.js';
import { exigirVersaoEsperada, pedidoJaAplicado, separarVersaoEsperada } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import {
  AppError,
  attachmentOwnerInvalid,
  areaNotFound,
  loteNotFound,
  tarefaComExecucao,
  tipoTarefaNotFound,
} from '../../shared/errors/AppError.js';
import { buscarTipo } from '../tiposTarefa/tipoTarefaRepository.js';
import { buscarArea } from '../areas/areaPastagemRepository.js';
import {
  listarLancamentos,
  buscarLancamento,
  inserirLancamento,
  atualizarLancamentoPorId,
  excluirLancamentoPorId,
  buscarLancamentoPorIdEmQualquerTenant,
  SELECAO_LANCAMENTO_TAREFA,
  travarLancamento,
} from './lancamentoTarefaRepository.js';
import { criarComIdDoAparelho, foiExcluidoNoHistorico, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { agoraDoServidor, diaNoFuso } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import {
  listarHistoricos,
  buscarHistorico,
  inserirHistorico,
  excluirHistoricoPorId,
  ultimoEventoDaTarefa,
} from './historicoLancamentoTarefaRepository.js';
import {
  autorDoContexto,
  comoHistoricoPublico,
  comoLancamentoPublico,
  exigirPermissaoNaTarefa,
  gravarHistoricoTx,
  projetorComFusos,
  publicaComFuso,
} from './tarefaComum.js';
import { aplicarAcaoTx } from './tarefaAcoesService.js';
import { gravarResponsaveisTx, responsaveisPedidos } from './tarefaResponsaveis.js';
import {
  ESTADO,
  ESTADOS,
  MOTIVO_CANCELAMENTO_APP_ANTIGO,
  OBSERVACAO_CONCLUSAO_APP_ANTIGO,
  acaoDoStatusAntigo,
  horaPrevistaValida,
  textoDoPrazo,
} from './tarefaRegras.js';
import { tempoTrabalhadoDosEventos } from './tempoTrabalhadoTarefa.js';
import { deOutraFazenda, exigirEmpresaDoCadastro, invalido } from '../gestao/gestaoComum.js';
import { exigirPontoSuplementacaoDaFazenda } from '../gestao/ligacoesDaFazenda.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';

export { comoLancamentoPublico, comoHistoricoPublico, tempoTrabalhadoDosEventos };

/** Nome do grupo criado sozinho quando a tarefa é lançada sem grupo (D-PROD-383: era de `tiposAtividade`, que saiu). */
const NOME_GRUPO_PADRAO_OPERACAO = 'GERAL';

const TIPOS_BASE = ['Manejo', 'Suplementação', 'Manutenção', 'Verificação', 'Sanitário', 'Outro'];
const PRIORIDADES = ['Baixa', 'Média', 'Alta', 'Urgente'];
/** D-PROD-392: + "Pausada". */
const STATUS = [...ESTADOS];
/** Eventos que o app grava à mão no histórico (PATCH com `historico_*` e POST do histórico), como antes. */
const EVENTOS_MANUAIS = [
  'Criação',
  'Edição',
  'Mudança de Local',
  'Mudança de Status',
  'Registro',
  'Conclusão',
  'Cancelamento',
  'Comentário',
];
/** Todos os eventos do histórico (D-PROD-392: os das ações, dos responsáveis, do prazo e dos anexos). */
const EVENTOS = [
  ...EVENTOS_MANUAIS,
  'Início',
  'Pausa',
  'Retomada',
  'Reabertura',
  'Responsável incluído',
  'Responsável removido',
  'Prazo alterado',
  'Anexo',
  'Anexo removido',
];

const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo;
};

const parseData = (valor) => {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  const texto = String(valor).slice(0, 10);
  return new Date(`${texto}T00:00:00.000Z`);
};

const parseDateTime = (valor) => {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  const d = new Date(String(valor));
  return Number.isNaN(d.getTime()) ? null : d;
};

const CAMPOS_LANCAMENTO = Object.freeze({
  empresa_id: (v) => textoOuNulo(v),
  titulo: (v) => textoOuNulo(v),
  descricao: (v) => textoOuNulo(v),
  tipo: (v) => textoOuNulo(v),
  tipo_tarefa_id: (v) => textoOuNulo(v),
  solicitante: (v) => textoOuNulo(v),
  data_pedido: (v) => parseData(v),
  prioridade: (v) => textoOuNulo(v),
  status: (v) => textoOuNulo(v),
  data_prevista: (v) => parseData(v),
  // D-PROD-392: "HH:MM" (a rota confere o formato; o serviço confere de novo).
  hora_prevista: (v) => (v === undefined ? undefined : v === null || v === '' ? null : String(v)),
  data_inicio: (v) => parseDateTime(v),
  data_conclusao: (v) => parseData(v),
  area_id: (v) => textoOuNulo(v),
  // Etapa 5 (D-PROD-412): a tarefa cita só o GRUPO do pasto (`posicao_id`). `lote_id` continua aceito na entrada (app
  // antigo e fila do aparelho), com o id do grupo; nunca é gravado.
  lote_id: (v) => textoOuNulo(v),
  posicao_id: (v) => textoOuNulo(v),
  ponto_suplementacao_id: (v) => textoOuNulo(v),
  coordenadas: (v) => (v === undefined ? undefined : v && typeof v === 'object' ? v : null),
  // D-PROD-392: responsavel_id/responsavel saíram daqui — acompanham o primeiro responsável (tarefaResponsaveis.js).
  responsavel_geral: (v) => textoOuNulo(v),
  observacoes: (v) => textoOuNulo(v),
  observacoes_conclusao: (v) => textoOuNulo(v),
  fotos: (v) => (v === undefined ? undefined : Array.isArray(v) ? v.map(String) : []),
  anexos_urls: (v) => (v === undefined ? undefined : Array.isArray(v) ? v.map(String) : []),
});

/** @param {Record<string, unknown>} entrada */
const camposDeLancamento = (entrada) => {
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [campo, tratar] of Object.entries(CAMPOS_LANCAMENTO)) {
    if (!Object.prototype.hasOwnProperty.call(entrada, campo)) continue;
    const valor = tratar(entrada[campo]);
    if (valor !== undefined) saida[campo] = valor;
  }
  // Etapa 5 (D-PROD-412): `lote_id` (app antigo, fila do aparelho) é o id do grupo e vira `posicao_id`; `posicao_id`
  // vale sobre ele. O `lote_id` vazio do app antigo não tira a tarefa do grupo: desde a etapa 3B-2 a tarefa lida vem
  // com `lote_id` nulo, e o app antigo devolvia esse nulo em toda edição (a tarefa perdia o grupo).
  if (Object.prototype.hasOwnProperty.call(saida, 'lote_id')) {
    if (!Object.prototype.hasOwnProperty.call(saida, 'posicao_id') && saida.lote_id) saida.posicao_id = saida.lote_id;
    delete saida.lote_id;
  }
  return saida;
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string} tipoId
 */
const resolverTipoTarefa = async (tx, clienteId, tipoId) => {
  const tipo = await buscarTipo(clienteId, tipoId, tx);
  if (!tipo) throw tipoTarefaNotFound();
  return {
    tipo_tarefa_id: tipoId,
    tipo_tarefa_nome: tipo.nome_tipo,
    grupo_atividade_id: tipo.grupo_atividade_id,
    grupo_atividade_nome: tipo.grupo_atividade_nome,
  };
};

/**
 * Etapa 5 (D-PROD-412): a tarefa fica no GRUPO do pasto (pasto × categoria), em `posicao_id`. O grupo tem de existir
 * neste tenant; id que não é grupo (por exemplo, o id de uma entrada de animais) → 404 LOTE_NOT_FOUND. `lote_id` e
 * `lote_nome` da tarefa não são mais gravados (as colunas saem numa migration própria, depois).
 * D-PROD-702: grupo de outra fazenda do mesmo cliente → 400 `grupo_de_outra_fazenda`.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string | null | undefined} posicaoId
 * @param {LigacoesDaTarefa} tarefa
 */
const resolverGrupo = async (tx, clienteId, posicaoId, tarefa) => {
  if (!posicaoId) return { posicao_id: null };
  const posicao = await tx.posicaoRebanho.findFirst({ where: { cliente_id: clienteId, id: posicaoId }, select: { id: true, empresa_id: true } });
  if (!posicao) throw loteNotFound('o grupo do pasto não foi encontrado');
  if (posicao.id !== tarefa.posicao_id && deOutraFazenda(posicao.empresa_id, tarefa.empresa_id, clienteId)) {
    throw invalido('o grupo de animais é de outra fazenda', { field: 'posicao_id', reason: 'grupo_de_outra_fazenda' });
  }
  return { posicao_id: posicao.id };
};

/**
 * D-PROD-702: pasto de outra fazenda do mesmo cliente → 400 `area_de_outra_fazenda` (o da medição de forragem).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string | null | undefined} areaId
 * @param {LigacoesDaTarefa} tarefa
 */
const resolverArea = async (tx, clienteId, areaId, tarefa) => {
  if (!areaId) return { area_id: null, area_nome: null, setor_nome: undefined };
  const area = await buscarArea(clienteId, areaId, tx);
  if (!area) throw areaNotFound();
  if (areaId !== tarefa.area_id && deOutraFazenda(area.empresa_id, tarefa.empresa_id, clienteId)) {
    throw invalido('o pasto é de outra fazenda', { field: 'area_id', reason: 'area_de_outra_fazenda' });
  }
  return { area_id: areaId, area_nome: area.nome, setor_nome: area.setor_nome };
};

/**
 * A fazenda da tarefa e o que ela já cita. O pasto, o grupo e o cocho gravados seguem aceitos na edição, porque o app
 * reenvia a tarefa inteira; só a ligação nova precisa ser da fazenda da tarefa.
 * @typedef {{empresa_id?: unknown, area_id?: unknown, posicao_id?: unknown, ponto_suplementacao_id?: unknown}} LigacoesDaTarefa
 */

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {Record<string, unknown>} campos
 * @param {LigacoesDaTarefa} tarefa
 */
const aplicarCachesDeFk = async (tx, clienteId, campos, tarefa) => {
  /** @type {Record<string, unknown>} */
  const enriquecido = { ...campos };

  if (Object.prototype.hasOwnProperty.call(campos, 'tipo_tarefa_id')) {
    Object.assign(enriquecido, await resolverTipoTarefa(tx, clienteId, String(campos.tipo_tarefa_id)));
  }

  if (Object.prototype.hasOwnProperty.call(campos, 'posicao_id')) {
    Object.assign(enriquecido, await resolverGrupo(tx, clienteId, /** @type {string|null} */ (campos.posicao_id), tarefa));
  }

  await exigirPontoSuplementacaoDaFazenda(tx, clienteId, {
    pontoId: campos.ponto_suplementacao_id, empresaId: tarefa.empresa_id, pontoAtualId: tarefa.ponto_suplementacao_id,
  });

  if (Object.prototype.hasOwnProperty.call(campos, 'area_id')) {
    const area = await resolverArea(tx, clienteId, /** @type {string|null} */ (campos.area_id), tarefa);
    Object.assign(enriquecido, area);
    if (area.setor_nome !== undefined && !Object.prototype.hasOwnProperty.call(campos, 'setor_nome')) {
      enriquecido.setor_nome = area.setor_nome;
    }
  }

  return enriquecido;
};

/** D-PROD-320: o tipo de quem lança a tarefa sem escolher um ("deixa sem e depois eu mudo"). */
export const NOME_TIPO_SEM_TIPO = 'SEM TIPO';
/** Tipo base (enum do contrato) da tarefa sem tipo. */
const TIPO_BASE_SEM_TIPO = 'Outro';
/** Fuso do dia do pedido quando a tela não manda a data (a tarefa não lê a fazenda). */
const FUSO_DO_PEDIDO = 'America/Sao_Paulo';

/** @param {unknown} erro */
const ehUnique = (erro) => /** @type {any} */ (erro)?.code === 'P2002';

/**
 * D-PROD-320 — o tipo "SEM TIPO" do cliente, no grupo padrão "GERAL" (o mesmo das operações, D-PROD-258).
 * O banco exige um tipo em toda tarefa; em vez de mudar o banco, a tarefa lançada sem tipo usa este, criado na
 * primeira vez (auditado), numa transação curta própria. Duas tarefas ao mesmo tempo: a unique do banco decide e
 * a que perde relê (o mesmo grupo e o mesmo tipo). O administrador troca pelo tipo certo depois, na edição.
 * @param {any} contexto @param {string} clienteId @returns {Promise<string>} o id do tipo
 */
const garantirTipoSemTipo = async (contexto, clienteId) => {
  const prisma = getPrismaClient();
  const ler = async () => {
    const grupo = await prisma.grupoAtividade.findFirst({ where: { cliente_id: clienteId, nome_grupo: NOME_GRUPO_PADRAO_OPERACAO } });
    const tipo = grupo
      ? await prisma.tipoTarefa.findFirst({ where: { cliente_id: clienteId, grupo_atividade_id: grupo.id, nome_tipo: NOME_TIPO_SEM_TIPO } })
      : null;
    return { grupo, tipo };
  };
  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    const { grupo, tipo } = await ler();
    if (tipo) return tipo.id;
    try {
      return await prisma.$transaction(async (tx) => {
        let g = grupo;
        if (!g) {
          g = await tx.grupoAtividade.create({ data: { cliente_id: clienteId, nome_grupo: NOME_GRUPO_PADRAO_OPERACAO, ativo: true } });
          await registrarEvento(contexto, { acao: 'create', entidade: 'GrupoAtividade', entidadeId: g.id, dadosNovos: { id: g.id, nome_grupo: g.nome_grupo, ativo: true, origem: 'tarefa_sem_tipo' } }, tx);
        }
        const t = await tx.tipoTarefa.create({
          data: { cliente_id: clienteId, grupo_atividade_id: g.id, grupo_atividade_nome: g.nome_grupo, nome_tipo: NOME_TIPO_SEM_TIPO, ativo: true },
        });
        await registrarEvento(contexto, { acao: 'create', entidade: 'TipoTarefa', entidadeId: t.id, dadosNovos: { id: t.id, nome_tipo: t.nome_tipo, grupo_atividade_id: g.id, ativo: true, origem: 'tarefa_sem_tipo' } }, tx);
        return t.id;
      });
    } catch (erro) {
      if (!ehUnique(erro)) throw erro; // outra criou ao mesmo tempo: relê
    }
  }
  const { tipo } = await ler();
  if (tipo) return tipo.id;
  throw tipoTarefaNotFound();
};

/**
 * D-PROD-320 — o que a tela simplificada não manda mais e o servidor preenche: o tipo base ("Outro"), a data do
 * pedido (hoje) e quem pediu (quem está lançando). O tipo "SEM TIPO" vem antes (`garantirTipoSemTipo`). O que vier
 * no corpo vale.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} contexto
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth @param {Record<string, unknown>} campos
 */
const completarCriacao = async (tx, contexto, auth, campos) => {
  const completo = { ...campos };
  if (!completo.tipo) completo.tipo = TIPO_BASE_SEM_TIPO;
  if (!completo.data_pedido) completo.data_pedido = parseData(diaNoFuso(agoraDoServidor(), FUSO_DO_PEDIDO));
  if (!completo.solicitante) {
    const usuario = auth.usuarioId
      ? await tx.usuario.findFirst({ where: { cliente_id: auth.clienteId, id: auth.usuarioId }, select: { nome: true, login: true } })
      : null;
    const nome = String(usuario?.nome || usuario?.login || auth.login || '').trim().slice(0, 255);
    if (nome) completo.solicitante = nome;
  }
  return completo;
};


/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const listar = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  const [registros, publico] = await Promise.all([listarLancamentos(auth.clienteId), projetorComFusos(auth.clienteId)]);
  return registros.map(publico);
};

/**
 * D-PROD-345 — o que mudou nas tarefas desde a última sincronização do aparelho. A lista inteira traz as fotos dentro
 * de cada tarefa e crescia a cada baixa; agora vem só o que mudou.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{desde?: string, cursor?: string, limite?: number}} query
 */
export const mudancas = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  const publico = await projetorComFusos(auth.clienteId);
  return consultarMudancas({
    clienteId: auth.clienteId, query, modelo: 'lancamentoTarefa', entidadeAuditoria: 'LancamentoTarefa', publico, selecao: SELECAO_LANCAMENTO_TAREFA,
  });
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {Record<string, any>} registro
 * @param {{ evento?: string; descricao?: string | null; data_evento?: Date } | null} entradaHistorico
 * @param {{ autor_id: string, autor_nome: string|null }} autor
 */
const registrarHistoricoMapaTx = async (contexto, tx, auth, registro, entradaHistorico, autor) => {
  if (!entradaHistorico?.evento) return;
  await gravarHistoricoTx(contexto, tx, auth, registro, {
    evento: entradaHistorico.evento,
    descricao: entradaHistorico.descricao ?? null,
    data_evento: entradaHistorico.data_evento ?? new Date(),
    autor,
  });
};

/** @param {Record<string, unknown>} entrada */
const separarHistoricoMapa = (entrada) => {
  const {
    historico_evento: evento,
    historico_descricao: descricao,
    historico_data_evento: data_evento,
    ...resto
  } = entrada;
  const historico =
    typeof evento === 'string' && evento.trim()
      ? {
          evento: evento.trim(),
          descricao: typeof descricao === 'string' ? descricao : null,
          data_evento: parseDateTime(data_evento) ?? new Date(),
        }
      : null;
  return { corpo: resto, historico };
};

/** D-PROD-392: hora prevista fora de "HH:MM" (00:00–23:59) → 400. @param {Record<string, unknown>} campos */
const exigirHoraPrevista = (campos) => {
  if (campos.hora_prevista === undefined || campos.hora_prevista === null) return;
  if (!horaPrevistaValida(campos.hora_prevista)) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'hora_prevista deve ser HH:MM (00:00 a 23:59)', { details: { field: 'hora_prevista', reason: 'formato' } });
  }
};

/**
 * Tira do corpo os responsáveis (tratados à parte, em tarefaResponsaveis.js).
 * @param {Record<string, unknown>} corpo
 */
const semResponsaveis = (corpo) => semChaves(corpo, ['responsaveis_ids', 'responsavel_id', 'responsavel']);

/** Cópia do objeto sem as chaves. @param {Record<string, unknown>} obj @param {string[]} chaves */
const semChaves = (obj, chaves) => Object.fromEntries(Object.entries(obj).filter(([k]) => !chaves.includes(k)));

export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { id: idInformado, ...semId } = entrada ?? {};
  // D-PROD-319 (Etapa 5a): id gerado no aparelho — repetir a criação (resposta perdida, app fechado no meio)
  // devolve a mesma tarefa, sem segunda tarefa nem segundo registro no histórico.
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(idInformado),
    clienteId: auth.clienteId,
    entidade: 'LancamentoTarefa',
    buscar: async (id) => {
      const existente = await buscarLancamentoPorIdEmQualquerTenant(id);
      if (existente) {
        const { cliente_id: dono, ...publico } = existente;
        return { cliente_id: dono, registro: dono === auth.clienteId ? await publicaComFuso(/** @type {any} */ (getPrismaClient()), dono, publico) : null };
      }
      return (await foiExcluidoNoHistorico(auth.clienteId, 'LancamentoTarefa', id))
        ? { cliente_id: auth.clienteId, excluido: true, registro: null }
        : null;
    },
    criar: (id) => criarNaTransacao(contexto, auth, semId, id),
  });
  return registro;
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {Record<string, unknown>} entrada @param {string|null} idDoAparelho
 */
const criarNaTransacao = async (contexto, auth, entrada, idDoAparelho) => {
  const prisma = getPrismaClient();
  const { corpo, historico } = separarHistoricoMapa(entrada);
  const idsResponsaveis = responsaveisPedidos(corpo);
  const campos = camposDeLancamento(semResponsaveis(corpo));
  exigirHoraPrevista(campos);
  // D-PROD-392: tarefa criada já em andamento (app antigo) abre o trecho de tempo agora.
  if (campos.status === ESTADO.EM_ANDAMENTO) {
    const agora = agoraDoServidor();
    if (!campos.data_inicio) campos.data_inicio = agora;
    campos.em_andamento_desde = agora;
  }
  if (!campos.tipo_tarefa_id) campos.tipo_tarefa_id = await garantirTipoSemTipo(contexto, auth.clienteId);

  const criado = await prisma.$transaction(async (tx) => {
    const empresaId = await exigirEmpresaDoCadastro(tx, auth.clienteId, campos.empresa_id);
    const dados = await aplicarCachesDeFk(tx, auth.clienteId, await completarCriacao(tx, contexto, auth, campos), { empresa_id: empresaId });
    const inserido = await inserirLancamento(tx, {
      ...dados,
      ...(idDoAparelho ? { id: idDoAparelho } : {}),
      cliente_id: auth.clienteId,
    });
    const autor = await autorDoContexto(tx, auth);
    if (idsResponsaveis && idsResponsaveis.length > 0) {
      // Na criação, os responsáveis são parte da tarefa nova (o histórico de inclusão é só na edição).
      const { compat } = await gravarResponsaveisTx(contexto, tx, auth, inserido, idsResponsaveis, { autor, historico: false });
      await atualizarLancamentoPorId(tx, auth.clienteId, inserido.id, compat);
    }
    const registro = /** @type {Record<string, any>} */ (await buscarLancamento(auth.clienteId, inserido.id, tx));
    const publico = await publicaComFuso(tx, auth.clienteId, registro);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: 'LancamentoTarefa', entidadeId: registro.id, dadosNovos: publico },
      tx
    );
    await registrarHistoricoMapaTx(contexto, tx, auth, registro, historico, autor);
    return publico;
  });

  return criado;
};

/** Data do evento que o app antigo manda junto do status: no futuro (relógio adiantado) vale agora. @param {Date|undefined} d */
const dataDoAppAntigo = (d) => {
  const agora = agoraDoServidor();
  return d && d.getTime() <= agora.getTime() ? d : agora;
};

/**
 * `PATCH /lancamentos-tarefa/:id` — edição dos campos (quem gerencia). Também atende o app antigo, que manda o status,
 * soma fotos e grava histórico por aqui (quem gerencia ou um responsável).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id @param {Record<string, unknown>} entrada
 */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const { corpo: corpoComFotosNovas, historico } = separarHistoricoMapa(entrada);
  const { fotos_adicionar: fotosAdicionar, ...corpoComVersao } = corpoComFotosNovas;
  const { versaoEsperada, resto: corpoBruto } = separarVersaoEsperada(corpoComVersao);
  // D-PROD-392: o PATCH não muda mais status nem as datas de execução; o status do app antigo vira ação (abaixo).
  const statusBruto = corpoBruto.status;
  const corpo = semChaves(corpoBruto, ['status', 'data_inicio', 'data_conclusao']);
  const statusPedido = typeof statusBruto === 'string' && statusBruto.trim() ? statusBruto.trim() : undefined;
  const somarFotos = Array.isArray(fotosAdicionar) && fotosAdicionar.length > 0;

  return prisma.$transaction(async (tx) => {
    // D-PROD-335/344/389: trava a tarefa antes de ler (fotos somadas, versão, status, responsáveis).
    await travarLancamento(tx, auth.clienteId, id);
    const anterior = await buscarLancamento(auth.clienteId, id, tx);
    if (!anterior) throw attachmentOwnerInvalid();

    const idsResponsaveis = responsaveisPedidos(corpo, anterior);
    const campos = camposDeLancamento(semResponsaveis(corpo));
    exigirHoraPrevista(campos);
    const acaoAntiga = statusPedido ? acaoDoStatusAntigo(anterior.status, statusPedido) : null;
    // Edição de campo (ou de responsáveis) é de quem gerencia; status, fotos e histórico, de quem age na tarefa.
    const editaCampos = Object.keys(campos).some((c) => c !== 'observacoes_conclusao') || idsResponsaveis !== null;
    await exigirPermissaoNaTarefa(contexto, tx, auth, anterior, editaCampos ? 'editar' : 'agir');

    // D-PROD-344: a edição de campos confere a versão que a pessoa viu (como no lote, D-PROD-316). Somar fotos e
    // registrar no histórico não apagam o que outra pessoa fez: não conferem.
    const pedidoDaVersao = { ...campos, ...(statusPedido ? { status: statusPedido } : {}) };
    if (Object.keys(pedidoDaVersao).length > 0) {
      await exigirVersaoEsperada(tx, { clienteId: auth.clienteId, entidade: 'LancamentoTarefa', registro: anterior, versaoEsperada, rotulo: 'A tarefa', pedido: pedidoDaVersao });
    }
    // D-PROD-342: a edição pedida já está toda na tarefa (e as fotos a somar já estão nela)?
    const fotosJaNaTarefa = !somarFotos || fotosAdicionar.every((f) => (Array.isArray(anterior.fotos) ? anterior.fotos : []).includes(String(f)));
    const repeticao = (Object.keys(pedidoDaVersao).length > 0 || somarFotos) && fotosJaNaTarefa && (Object.keys(pedidoDaVersao).length === 0 || pedidoJaAplicado(anterior, pedidoDaVersao));
    if (somarFotos) {
      // D-PROD-335: a foto tirada sem internet sobe e é SOMADA às fotos que a tarefa tem agora no servidor. Antes o
      // aparelho mandava a lista inteira lida da cópia dele: cópia antiga (ou de outra fazenda) apagava as fotos que
      // a tarefa já tinha. Com `fotos` junto, a soma é sobre ela.
      const base = Array.isArray(campos.fotos) ? campos.fotos : Array.isArray(anterior.fotos) ? anterior.fotos : [];
      campos.fotos = [...new Set([...base.map(String), ...fotosAdicionar.map(String)])];
    }
    const autor = await autorDoContexto(tx, auth);

    /** @type {Record<string, any>} */
    let atual = anterior;
    let historicoUsado = false;
    if (acaoAntiga) {
      // App antigo: o status vira a ação. A linha do histórico que ele mandou junto vale no lugar da padrão.
      const dataEvento = dataDoAppAntigo(historico?.data_evento);
      const observacao = acaoAntiga === 'concluir'
        ? (typeof campos.observacoes_conclusao === 'string' && campos.observacoes_conclusao) || OBSERVACAO_CONCLUSAO_APP_ANTIGO
        : null;
      atual = await aplicarAcaoTx(contexto, tx, auth, anterior, {
        acao: acaoAntiga,
        dataEvento,
        observacao,
        motivo: acaoAntiga === 'cancelar' ? MOTIVO_CANCELAMENTO_APP_ANTIGO : null,
        autor,
        historico: historico ? { evento: historico.evento, descricao: historico.descricao, data_evento: dataEvento } : null,
      });
      historicoUsado = Boolean(historico);
      delete campos.observacoes_conclusao;
    }

    const dados = Object.keys(campos).length > 0 ? await aplicarCachesDeFk(tx, auth.clienteId, campos, anterior) : {};
    if (idsResponsaveis !== null) {
      const { compat } = await gravarResponsaveisTx(contexto, tx, auth, atual, idsResponsaveis, { autor, historico: true });
      Object.assign(dados, compat);
    }
    // D-PROD-703: edição que não muda nada não toca a linha (a versão da tarefa e o "alterado por" do conflito ficam certos).
    // Com responsáveis no pedido a gravação sempre acontece: a lista deles mora em outra tabela e é a versão da tarefa que
    // avisa os aparelhos.
    if (Object.keys(dados).length > 0 && !(idsResponsaveis === null && pedidoJaAplicado(atual, dados))) atual = await atualizarLancamentoPorId(tx, auth.clienteId, id, dados);

    // D-PROD-392: mudou o prazo (data e/ou hora) → "Prazo alterado" (de X para Y).
    const prazoAntes = textoDoPrazo(anterior.data_prevista, anterior.hora_prevista);
    const prazoDepois = textoDoPrazo(atual.data_prevista, atual.hora_prevista);
    if (prazoAntes !== prazoDepois) {
      await gravarHistoricoTx(contexto, tx, auth, atual, { evento: 'Prazo alterado', descricao: `de ${prazoAntes} para ${prazoDepois}`, autor });
    }

    const registro = /** @type {Record<string, any>} */ (await buscarLancamento(auth.clienteId, id, tx));
    const publico = await publicaComFuso(tx, auth.clienteId, registro);
    // A ação do app antigo já gravou a própria auditoria; a edição de campos junto dela grava a sua.
    if (!acaoAntiga || Object.keys(dados).length > 0) {
      await registrarEvento(
        contexto,
        { acao: 'update', entidade: 'LancamentoTarefa', entidadeId: id, dadosAnteriores: comoLancamentoPublico(anterior), dadosNovos: publico },
        tx
      );
    }
    // D-PROD-342: a MESMA edição repetida (o celular não recebeu a resposta e mandou de novo) não grava outra linha no
    // histórico — "Conclusão" duas vezes. Um registro só de histórico (sem campos, ex.: "Registro") continua valendo.
    // D-PROD-392: status ignorado (sem transição) com a mesma linha que a última do histórico também é repetição.
    if (!historicoUsado && !repeticao && !(statusPedido && !acaoAntiga && (await mesmaLinhaQueAUltima(tx, auth.clienteId, id, historico)))) {
      await registrarHistoricoMapaTx(contexto, tx, auth, registro, historico, autor);
    }
    return publico;
  });
};

/**
 * O app antigo manda de novo o mesmo status (já ignorado) com a mesma linha do histórico: ela já é a última?
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} tarefaId
 * @param {{ evento: string, descricao: string|null } | null} historico
 */
const mesmaLinhaQueAUltima = async (tx, clienteId, tarefaId, historico) => {
  if (!historico) return false;
  const ultima = await ultimoEventoDaTarefa(tx, clienteId, tarefaId);
  return Boolean(ultima) && ultima.evento === historico.evento && (ultima.descricao ?? null) === (historico.descricao ?? null);
};

/**
 * `DELETE /lancamentos-tarefa/:id` — exclusão de vez (a guarda da rota confere a permissão). D-PROD-392: só sem
 * execução (nenhum Início, Pausa, Retomada, Conclusão, Reabertura ou Cancelamento); senão 409 TAREFA_COM_EXECUCAO.
 * Os comentários, anexos e responsáveis saem junto (cascade); a auditoria registra cada um (a sincronização do
 * aparelho os tira da lista).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id
 */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  await prisma.$transaction(async (tx) => {
    await travarLancamento(tx, auth.clienteId, id);
    const anterior = await buscarLancamento(auth.clienteId, id, tx);
    if (!anterior) throw attachmentOwnerInvalid();
    if ((await vinculosQuePrendem(tx, auth.clienteId, 'LancamentoTarefa', anterior)).length) throw tarefaComExecucao(); // D-PROD-770

    const [comentarios, anexos] = await Promise.all([
      tx.comentarioTarefa.findMany({ where: { cliente_id: auth.clienteId, tarefa_id: id }, select: { id: true } }),
      tx.anexoTarefa.findMany({ where: { cliente_id: auth.clienteId, tarefa_id: id }, select: { id: true } }),
    ]);
    await guardarNaLixeira(contexto, tx, { entidade: 'LancamentoTarefa', id });
    await excluirLancamentoPorId(tx, auth.clienteId, id);

    for (const a of anexos) await registrarEvento(contexto, { acao: 'delete', entidade: 'AnexoTarefa', entidadeId: a.id, dadosAnteriores: { id: a.id, tarefa_id: id } }, tx);
    for (const c of comentarios) await registrarEvento(contexto, { acao: 'delete', entidade: 'ComentarioTarefa', entidadeId: c.id, dadosAnteriores: { id: c.id, tarefa_id: id } }, tx);
    await registrarEvento(
      contexto,
      {
        acao: 'delete',
        entidade: 'LancamentoTarefa',
        entidadeId: id,
        dadosAnteriores: comoLancamentoPublico(anterior),
      },
      tx
    );
  });
};


/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {{ limite?: number }} [query] */
export const listarHistorico = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarHistoricos(auth.clienteId, query);
  return registros.map(comoHistoricoPublico);
};

const CAMPOS_HISTORICO = Object.freeze({
  empresa_id: (v) => textoOuNulo(v),
  tarefa_id: (v) => textoOuNulo(v),
  titulo_tarefa: (v) => textoOuNulo(v),
  evento: (v) => textoOuNulo(v),
  data_evento: (v) => parseDateTime(v),
  status: (v) => textoOuNulo(v),
  responsavel: (v) => textoOuNulo(v),
  descricao: (v) => textoOuNulo(v),
});

/** @param {Record<string, unknown>} entrada */
const camposDeHistorico = (entrada) => {
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [campo, tratar] of Object.entries(CAMPOS_HISTORICO)) {
    if (!Object.prototype.hasOwnProperty.call(entrada, campo)) continue;
    const valor = tratar(entrada[campo]);
    if (valor !== undefined) saida[campo] = valor;
  }
  return saida;
};


/**
 * `POST /historicos-lancamento-tarefa` — linha à mão no histórico (quem gerencia ou um responsável da tarefa).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {Record<string, unknown>} entrada
 */
export const criarHistorico = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  // Id gerado no aparelho (D-PROD-308): repetir a mesma linha (resposta perdida com o sinal fraco) devolve a linha já
  // gravada em vez de outra igual no histórico. Sem id do aparelho, o servidor gera o id, como antes.
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(entrada?.id),
    clienteId: auth.clienteId,
    entidade: 'HistoricoLancamentoTarefa',
    buscar: async (id) => {
      const existente = await getPrismaClient().historicoLancamentoTarefa.findUnique({ where: { id } });
      if (existente) {
        return { cliente_id: existente.cliente_id, registro: existente.cliente_id === auth.clienteId ? comoHistoricoPublico(existente) : null };
      }
      return (await foiExcluidoNoHistorico(auth.clienteId, 'HistoricoLancamentoTarefa', id))
        ? { cliente_id: auth.clienteId, excluido: true, registro: null }
        : null;
    },
    criar: (id) => criarHistoricoComId(contexto, auth, entrada, id),
  });
  return registro;
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {Record<string, unknown>} entrada @param {string|null} idDoAparelho
 */
const criarHistoricoComId = async (contexto, auth, entrada, idDoAparelho) => {
  const prisma = getPrismaClient();
  const campos = camposDeHistorico(entrada);

  const criado = await prisma.$transaction(async (tx) => {
    const tarefaId = String(campos.tarefa_id);
    const tarefa = await buscarLancamento(auth.clienteId, tarefaId, tx);
    if (!tarefa) throw attachmentOwnerInvalid();
    await exigirPermissaoNaTarefa(contexto, tx, auth, tarefa, 'comentar');
    const autor = await autorDoContexto(tx, auth);

    // D-PROD-137 (TAR-01): empresa, título e status saem da tarefa RELIDA, como no
    // caminho interno (`registrarHistoricoMapaTx`). Com `empresa_id` do corpo, o
    // evento sumia do painel da tarefa (cache por empresa) e aparecia como
    // vínculo de outra empresa. D-PROD-392: o autor vem do auth_context.
    const registro = await inserirHistorico(tx, {
      ...(idDoAparelho ? { id: idDoAparelho } : {}),
      ...campos,
      cliente_id: auth.clienteId,
      tarefa_id: tarefa.id,
      empresa_id: tarefa.empresa_id,
      titulo_tarefa: tarefa.titulo,
      status: tarefa.status,
      autor_id: autor.autor_id,
      autor_nome: autor.autor_nome,
    });
    const publico = comoHistoricoPublico(registro);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: 'HistoricoLancamentoTarefa', entidadeId: registro.id, dadosNovos: publico },
      tx
    );
    return publico;
  });

  return criado;
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id */
export const excluirHistorico = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  await prisma.$transaction(async (tx) => {
    const anterior = await buscarHistorico(auth.clienteId, id, tx);
    if (!anterior) throw attachmentOwnerInvalid();

    await guardarNaLixeira(contexto, tx, { entidade: 'HistoricoLancamentoTarefa', id });
    await excluirHistoricoPorId(tx, auth.clienteId, id);

    await registrarEvento(
      contexto,
      {
        acao: 'delete',
        entidade: 'HistoricoLancamentoTarefa',
        entidadeId: id,
        dadosAnteriores: comoHistoricoPublico(anterior),
      },
      tx
    );
  });
};

export const enumsContrato = Object.freeze({
  TIPOS_BASE,
  PRIORIDADES,
  STATUS,
  EVENTOS,
  EVENTOS_MANUAIS,
});
