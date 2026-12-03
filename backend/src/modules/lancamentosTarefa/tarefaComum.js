/**
 * D-PROD-392 — peças comuns da tarefa: forma pública, histórico com autor, permissão na tarefa e a aplicação de uma
 * ação (usada pelo endpoint de ações e pela conversão do `status` do app antigo no PATCH).
 */

import { registrarEvento } from '../auditoria/auditService.js';
import { carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { normalizarFusoIana, agoraDoServidor, diaNoFuso } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { inserirHistorico } from './historicoLancamentoTarefaRepository.js';
import { fusoDaEmpresaDaTarefa, fusosDasEmpresas } from './lancamentoTarefaRepository.js';
import { buscarNomeDoAutor, ehResponsavelDaTarefa } from './tarefaComentarioRepository.js';
import { podeNaTarefa, tarefaSemPermissao } from './tarefaPermissoes.js';
import { ACOES, FUSO_PADRAO_TAREFA, camposDaAcao, estaAtrasada } from './tarefaRegras.js';

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */
/** @typedef {import('../../shared/auth/authContext.js').AuthContext} AuthContext */

const comoDataIso = (valor) => {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).slice(0, 10);
};

const comoDateTimeIso = (valor) => {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return valor.toISOString();
  const texto = String(valor);
  return texto.includes('T') ? texto : `${texto.slice(0, 10)}T00:00:00.000Z`;
};

const comoInstanteIso = (valor) => {
  if (valor === null || valor === undefined || valor === '') return null;
  const d = valor instanceof Date ? valor : new Date(String(valor));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** O fuso válido, ou o padrão (São Paulo). @param {unknown} fuso */
export const fusoOuPadrao = (fuso) => normalizarFusoIana(fuso) || FUSO_PADRAO_TAREFA;

/**
 * Os responsáveis públicos: as linhas da tabela, na ordem de inclusão. Tarefa antiga, ainda sem linha (antes do script
 * de dados), mostra o responsável do campo antigo.
 * @param {Record<string, any>} registro
 */
const responsaveisPublicos = (registro) => {
  const linhas = Array.isArray(registro.responsaveis) ? registro.responsaveis : null;
  if (linhas && linhas.length > 0) return linhas.map((r) => ({ usuario_id: r.usuario_id, nome: r.usuario_nome ?? null }));
  if (registro.responsavel_id) return [{ usuario_id: registro.responsavel_id, nome: registro.responsavel ?? null }];
  return [];
};

/**
 * @param {Record<string, any>} registro
 * @param {{ fuso?: string|null, agora?: Date }} [opcoes] fuso da fazenda da tarefa (para "atrasada")
 */
export const comoLancamentoPublico = (registro, opcoes = {}) => ({
  id: registro.id,
  empresa_id: registro.empresa_id,
  titulo: registro.titulo,
  descricao: registro.descricao ?? null,
  tipo: registro.tipo,
  tipo_tarefa_id: registro.tipo_tarefa_id,
  tipo_tarefa_nome: registro.tipo_tarefa_nome,
  grupo_atividade_id: registro.grupo_atividade_id ?? null,
  grupo_atividade_nome: registro.grupo_atividade_nome ?? null,
  solicitante: registro.solicitante ?? null,
  data_pedido: comoDataIso(registro.data_pedido),
  setor_nome: registro.setor_nome ?? null,
  prioridade: registro.prioridade,
  status: registro.status,
  data_prevista: comoDataIso(registro.data_prevista),
  hora_prevista: registro.hora_prevista ?? null,
  data_inicio: comoDateTimeIso(registro.data_inicio),
  data_conclusao: comoDataIso(registro.data_conclusao),
  area_id: registro.area_id ?? null,
  area_nome: registro.area_nome ?? null,
  // Etapa 5 (D-PROD-412): a tarefa fica no grupo do pasto. `lote_id` sai sempre nulo (contrato de sempre); o nome do
  // grupo sai em `posicao_nome` e, para o app antigo, também em `lote_nome`.
  lote_id: null,
  posicao_id: registro.posicao_id ?? null,
  posicao_nome: registro.posicao?.nome ?? null,
  lote_nome: registro.posicao?.nome ?? null,
  ponto_suplementacao_id: registro.ponto_suplementacao_id ?? null,
  coordenadas: registro.coordenadas ?? null,
  responsavel_id: registro.responsavel_id ?? null,
  responsavel: registro.responsavel ?? null,
  responsaveis: responsaveisPublicos(registro),
  responsavel_geral: registro.responsavel_geral ?? null,
  observacoes: registro.observacoes ?? null,
  observacoes_conclusao: registro.observacoes_conclusao ?? null,
  fotos: Array.isArray(registro.fotos) ? registro.fotos : [],
  anexos_urls: Array.isArray(registro.anexos_urls) ? registro.anexos_urls : [],
  trabalhado_segundos: Number(registro.trabalhado_segundos ?? 0),
  em_andamento_desde: comoInstanteIso(registro.em_andamento_desde),
  qtd_comentarios: Number(registro._count?.comentarios ?? 0),
  qtd_anexos: Number(registro._count?.anexos ?? 0),
  atrasada: estaAtrasada(registro, opcoes.agora ?? agoraDoServidor(), fusoOuPadrao(opcoes.fuso)),
  created_date: registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date: registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

/** @param {Record<string, any>} registro */
export const comoHistoricoPublico = (registro) => ({
  id: registro.id,
  empresa_id: registro.empresa_id,
  tarefa_id: registro.tarefa_id,
  titulo_tarefa: registro.titulo_tarefa ?? null,
  evento: registro.evento,
  data_evento: comoDateTimeIso(registro.data_evento),
  status: registro.status ?? null,
  responsavel: registro.responsavel ?? null,
  descricao: registro.descricao ?? null,
  autor_id: registro.autor_id ?? null,
  autor_nome: registro.autor_nome ?? null,
  created_date: registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date: registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

/**
 * A tarefa pública com o fuso da fazenda dela (uma leitura da Empresa).
 * @param {Tx} tx @param {string} clienteId @param {Record<string, any>} registro
 */
export const publicaComFuso = async (tx, clienteId, registro) =>
  comoLancamentoPublico(registro, { fuso: await fusoDaEmpresaDaTarefa(tx, clienteId, registro.empresa_id) });

/**
 * Projeção de várias tarefas com o fuso de cada fazenda (uma leitura das Empresas do tenant).
 * @param {string} clienteId @returns {Promise<(registro: Record<string, any>) => ReturnType<typeof comoLancamentoPublico>>}
 */
export const projetorComFusos = async (clienteId) => {
  const fusos = await fusosDasEmpresas(clienteId);
  const agora = agoraDoServidor();
  return (registro) => comoLancamentoPublico(registro, { fuso: fusos.get(registro.empresa_id) ?? null, agora });
};

/**
 * Quem está fazendo: id e nome (do cadastro; sem nome, o login). Tudo do auth_context, nunca do corpo.
 * @param {Tx} tx @param {AuthContext} auth @returns {Promise<{ autor_id: string, autor_nome: string|null }>}
 */
export const autorDoContexto = async (tx, auth) => {
  const usuario = auth.usuarioId ? await buscarNomeDoAutor(tx, auth.clienteId, auth.usuarioId) : null;
  const nome = String(usuario?.nome || usuario?.login || auth.login || '').trim().slice(0, 255);
  return { autor_id: auth.usuarioId, autor_nome: nome || null };
};

/**
 * Grava uma linha do histórico da tarefa (com o autor) e a auditoria dela.
 * @param {any} contexto @param {Tx} tx @param {AuthContext} auth
 * @param {Record<string, any>} tarefa a tarefa como ficou (status, título, empresa)
 * @param {{ evento: string, descricao?: string|null, data_evento?: Date, autor: { autor_id: string, autor_nome: string|null } }} entrada
 */
export const gravarHistoricoTx = async (contexto, tx, auth, tarefa, entrada) => {
  const registro = await inserirHistorico(tx, {
    cliente_id: auth.clienteId,
    empresa_id: tarefa.empresa_id,
    tarefa_id: tarefa.id,
    titulo_tarefa: tarefa.titulo,
    evento: entrada.evento,
    data_evento: entrada.data_evento ?? new Date(),
    status: tarefa.status,
    responsavel: tarefa.responsavel ?? null,
    descricao: entrada.descricao ?? null,
    autor_id: entrada.autor.autor_id,
    autor_nome: entrada.autor.autor_nome,
  });
  await registrarEvento(
    contexto,
    { acao: 'create', entidade: 'HistoricoLancamentoTarefa', entidadeId: registro.id, dadosNovos: comoHistoricoPublico(registro) },
    tx
  );
  return registro;
};

/**
 * Confere a operação na tarefa: quem gerencia, ou o responsável (agir, comentar, anexar). Nega com 403
 * `TAREFA_SEM_PERMISSAO`. Dentro da transação: a revogação concorrente vale.
 * @param {any} contexto @param {Tx} tx @param {AuthContext} auth
 * @param {{ id: string, responsavel_id?: string|null }} tarefa @param {string} operacao
 */
export const exigirPermissaoNaTarefa = async (contexto, tx, auth, tarefa, operacao) => {
  const aut = await carregarAutorizacao(contexto, tx);
  if (podeNaTarefa(aut, operacao)) return aut;
  // Responsável: a linha da tabela; tarefa antiga, ainda sem linha, pelo campo antigo.
  const ehResponsavel =
    (await ehResponsavelDaTarefa(tx, auth.clienteId, tarefa.id, auth.usuarioId)) ||
    (Boolean(tarefa.responsavel_id) && tarefa.responsavel_id === auth.usuarioId && !(await temLinhasDeResponsavel(tx, auth.clienteId, tarefa.id)));
  if (!podeNaTarefa(aut, operacao, { ehResponsavel })) throw tarefaSemPermissao(operacao, tarefa.id);
  return aut;
};

/** @param {Tx} tx @param {string} clienteId @param {string} tarefaId */
const temLinhasDeResponsavel = async (tx, clienteId, tarefaId) =>
  (await tx.tarefaResponsavel.count({ where: { cliente_id: clienteId, tarefa_id: tarefaId } })) > 0;

/**
 * Os campos que uma ação grava, já com o dia do evento no fuso da fazenda (data de conclusão).
 * @param {Tx} tx @param {string} clienteId @param {Record<string, any>} tarefa @param {string} acao
 * @param {{ dataEvento: Date, observacao?: string|null }} p
 */
export const camposDaAcaoNaFazenda = async (tx, clienteId, tarefa, acao, { dataEvento, observacao = null }) => {
  const fuso = fusoOuPadrao(await fusoDaEmpresaDaTarefa(tx, clienteId, tarefa.empresa_id));
  return camposDaAcao(tarefa, acao, { dataEvento, diaDoEvento: diaNoFuso(dataEvento, fuso), observacao });
};

/** O nome do evento de cada ação. @param {string} acao */
export const eventoDaAcao = (acao) => ACOES[acao].evento;
